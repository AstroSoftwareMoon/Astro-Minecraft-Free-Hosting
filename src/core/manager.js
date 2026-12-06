// ServerManager: owns every ServerInstance, validates changes, runs schedules.
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { db, shortId } from '../db.js';
import { getConfig } from '../config.js';
import { ServerInstance, portFree } from './instance.js';
import { SOFTWARE } from './software.js';
import { parseCron, cronMatches } from './cron.js';

const err = (msg, status = 400) => Object.assign(new Error(msg), { status });

export class ServerManager extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(200);
    this.instances = new Map();
  }

  init() {
    for (const rec of db.servers) this._attach(rec);
    this._cronTimer = setInterval(() => this._tick(), 1000 * 15);
    this._lastMinute = -1;
    // Auto-start servers flagged for it and bring tunnels up.
    for (const rec of db.servers) {
      const inst = this.instances.get(rec.id);
      inst.applyTunnel();
      if (rec.autoStart && rec.installed) inst.start().catch((e) => inst.info(`Auto-start falló: ${e.message}`));
    }
    this._diskTimer = setInterval(() => this.refreshDisks(), 5 * 60e3);
    this.refreshDisks();
    return this;
  }

  _attach(rec) {
    const inst = new ServerInstance(rec);
    for (const ev of ['console', 'status', 'stats', 'task']) inst.on(ev, (data) => this.emit(ev, rec.id, data));
    this.instances.set(rec.id, inst);
    return inst;
  }

  get(id) {
    const inst = this.instances.get(id);
    if (!inst) throw err('Servidor no encontrado', 404);
    return inst;
  }

  list() { return db.servers.map((r) => this.describe(r)); }

  describe(rec) {
    const inst = this.instances.get(rec.id);
    const { tunnel, ...rest } = rec;
    return {
      ...rest,
      tunnel: tunnel ? { ...tunnel, token: tunnel.token ? '••••••••' : '' } : null,
      state: inst?.state || 'offline',
      stats: inst?.publicStats() || null,
      softwareName: SOFTWARE[rec.software]?.name || rec.software,
    };
  }

  usedPorts() {
    const ports = new Set();
    for (const s of db.servers) ports.add(Number(s.port));
    return ports;
  }

  async suggestPort() {
    const { portRangeStart, portRangeEnd } = getConfig().defaults;
    const used = this.usedPorts();
    for (let p = portRangeStart; p <= portRangeEnd; p++) {
      if (!used.has(p) && (await portFree(p))) return p;
    }
    throw err('No quedan puertos libres en el rango configurado', 409);
  }

  checkLimits(user, memory, excludeId = null) {
    if (user.role === 'admin') return;
    const limits = user.limits || { servers: 3, memory: 8192 };
    const mine = db.servers.filter((s) => s.ownerId === user.id && s.id !== excludeId);
    if (!excludeId && mine.length >= limits.servers) throw err(`Límite alcanzado: máximo ${limits.servers} servidores`, 403);
    const used = mine.reduce((a, s) => a + Number(s.memory || 0), 0);
    if (used + memory > limits.memory) throw err(`Límite de RAM alcanzado (${limits.memory} MB en total)`, 403);
  }

  async create(input, user) {
    const name = String(input.name || '').trim().slice(0, 48);
    if (!name) throw err('Ponle un nombre a tu servidor');
    const software = String(input.software || 'paper');
    if (!SOFTWARE[software]) throw err('Software no soportado');
    const version = String(input.version || '').trim();
    if (!version && software !== 'custom') throw err('Elige una versión');
    const memory = Math.round(Number(input.memory) || getConfig().defaults.memory);
    if (memory < 512 || memory > 262144) throw err('Memoria fuera de rango (512 MB - 256 GB)');
    let port = input.port ? Number(input.port) : await this.suggestPort();
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw err('Puerto inválido (1024-65535)');
    if (this.usedPorts().has(port)) throw err(`El puerto ${port} ya lo usa otro servidor`, 409);
    let ownerId = user.system ? (input.ownerId || db.users.find((u) => u.role === 'admin')?.id || 'system') : user.id;
    if (user.role === 'admin' && input.ownerId) ownerId = input.ownerId;
    const owner = db.users.find((u) => u.id === ownerId);
    if (owner) this.checkLimits(owner, memory);
    if (!input.acceptEula && software !== 'velocity') throw err('Debes aceptar el EULA de Minecraft para crear el servidor');
    const rec = {
      id: shortId(8),
      name,
      ownerId,
      software,
      version: software === 'custom' ? (version || 'custom') : version,
      memory,
      port,
      cpuLimit: input.cpuLimit ? Number(input.cpuLimit) : 0,
      runtime: input.runtime === 'docker' ? 'docker' : (input.runtime === 'native' ? 'native' : getConfig().runtime),
      jar: 'server.jar',
      jvmArgs: String(input.jvmArgs || ''),
      optimizedFlags: input.optimizedFlags !== false,
      autoStart: !!input.autoStart,
      autoRestart: input.autoRestart !== false,
      eula: !!input.acceptEula,
      backupLimit: 10,
      installed: false,
      tunnel: { enabled: false, relay: '', token: '', remotePort: port, proxyProtocol: false },
      domain: null,
      schedules: [],
      createdAt: new Date().toISOString(),
    };
    db.servers.push(rec);
    db.save();
    const inst = this._attach(rec);
    this.emit('created', rec.id);
    if (software !== 'custom') {
      inst.install({ acceptEula: rec.eula }).catch(() => {});
    } else {
      if (rec.eula) inst.install({ acceptEula: true }).catch(() => {});
    }
    return rec;
  }

  async update(id, patch, user) {
    const inst = this.get(id);
    const rec = inst.record;
    const allowed = ['name', 'memory', 'port', 'jvmArgs', 'optimizedFlags', 'autoStart', 'autoRestart', 'javaVersion', 'javaPath', 'jar', 'backupLimit', 'cpuLimit', 'runtime', 'version', 'software', 'ownerId'];
    const adminOnly = ['javaPath', 'ownerId', 'runtime', 'cpuLimit'];
    const next = { ...rec };
    for (const k of allowed) {
      if (!(k in patch)) continue;
      if (adminOnly.includes(k) && user.role !== 'admin') continue;
      next[k] = patch[k];
    }
    next.name = String(next.name || '').trim().slice(0, 48) || rec.name;
    next.memory = Math.round(Number(next.memory));
    if (!(next.memory >= 512 && next.memory <= 262144)) throw err('Memoria inválida');
    next.port = Number(next.port);
    if (!Number.isInteger(next.port) || next.port < 1024 || next.port > 65535) throw err('Puerto inválido');
    if (next.port !== rec.port && this.usedPorts().has(next.port)) throw err('Ese puerto ya está en uso', 409);
    if (next.jar && !/^[\w.+-]+\.jar$/.test(next.jar)) throw err('Nombre de jar inválido');
    if (!SOFTWARE[next.software]) throw err('Software no soportado');
    next.backupLimit = Math.min(100, Math.max(1, Number(next.backupLimit) || 10));
    const owner = db.users.find((u) => u.id === next.ownerId);
    if (owner && next.memory !== rec.memory) this.checkLimits(owner, next.memory, id);
    const reinstall = next.version !== rec.version || next.software !== rec.software;
    if (reinstall && inst.running) throw err('Apaga el servidor para cambiar versión o software');
    Object.assign(rec, next);
    if (reinstall) rec.installed = false;
    db.save();
    if (!inst.running) {
      try { inst.syncProperties(); } catch { /* not installed yet */ }
    }
    if (reinstall && rec.software !== 'custom') inst.install({ force: true }).catch(() => {});
    if (patch.port && rec.tunnel?.enabled) inst.applyTunnel();
    return rec;
  }

  setTunnel(id, cfg) {
    const inst = this.get(id);
    const rec = inst.record;
    const t = { ...(rec.tunnel || {}) };
    if ('enabled' in cfg) t.enabled = !!cfg.enabled;
    if ('relay' in cfg) t.relay = String(cfg.relay || '').trim().slice(0, 255);
    if ('token' in cfg && cfg.token && !/^•+$/.test(cfg.token)) t.token = String(cfg.token).trim();
    if ('remotePort' in cfg) t.remotePort = Number(cfg.remotePort) || rec.port;
    if ('proxyProtocol' in cfg) t.proxyProtocol = !!cfg.proxyProtocol;
    if (t.enabled && (!t.relay || !t.token)) throw err('Indica la dirección del relay y su token');
    rec.tunnel = t;
    db.save();
    inst.applyTunnel();
    return t;
  }

  async remove(id) {
    const inst = this.get(id);
    await inst.destroy();
    this.instances.delete(id);
    const idx = db.servers.findIndex((s) => s.id === id);
    if (idx >= 0) db.servers.splice(idx, 1);
    db.save();
    this.emit('deleted', id);
  }

  // ---------------- schedules ----------------
  addSchedule(id, input) {
    const rec = this.get(id).record;
    const s = this._validateSchedule(input);
    s.id = crypto.randomUUID().slice(0, 8);
    rec.schedules = rec.schedules || [];
    if (rec.schedules.length >= 25) throw err('Máximo 25 tareas por servidor');
    rec.schedules.push(s);
    db.save();
    return s;
  }

  updateSchedule(id, sid, input) {
    const rec = this.get(id).record;
    const s = (rec.schedules || []).find((x) => x.id === sid);
    if (!s) throw err('Tarea no encontrada', 404);
    Object.assign(s, this._validateSchedule({ ...s, ...input }));
    db.save();
    return s;
  }

  deleteSchedule(id, sid) {
    const rec = this.get(id).record;
    rec.schedules = (rec.schedules || []).filter((x) => x.id !== sid);
    db.save();
  }

  _validateSchedule(input) {
    const actions = ['command', 'restart', 'start', 'stop', 'backup', 'broadcast'];
    const action = String(input.action);
    if (!actions.includes(action)) throw err('Acción inválida');
    const cron = String(input.cron || '').trim();
    try { parseCron(cron); } catch (e) { throw err(e.message); }
    return {
      name: String(input.name || action).slice(0, 48),
      cron,
      action,
      payload: String(input.payload || '').slice(0, 1000),
      enabled: input.enabled !== false,
      onlyWhenOnline: input.onlyWhenOnline !== false,
      lastRun: input.lastRun || null,
      lastResult: input.lastResult || null,
    };
  }

  _tick() {
    const now = new Date();
    const minuteKey = Math.floor(now.getTime() / 60000);
    if (minuteKey === this._lastMinute) return;
    this._lastMinute = minuteKey;
    for (const rec of db.servers) {
      for (const s of rec.schedules || []) {
        if (!s.enabled) continue;
        let cron;
        try { cron = parseCron(s.cron); } catch { continue; }
        if (!cronMatches(cron, now)) continue;
        this.runSchedule(rec.id, s).catch(() => {});
      }
    }
  }

  async runSchedule(id, s) {
    const inst = this.instances.get(id);
    if (!inst) return;
    const online = inst.state === 'online';
    s.lastRun = new Date().toISOString();
    try {
      if (s.onlyWhenOnline && !online && !['start', 'backup'].includes(s.action)) throw new Error('servidor apagado, omitido');
      inst.info(`Tarea programada: ${s.name}`);
      switch (s.action) {
        case 'command': inst.command(s.payload); break;
        case 'broadcast': inst.command(`say ${s.payload}`); break;
        case 'restart':
          if (online && s.payload) { inst.command(`say ${s.payload}`); await new Promise((r) => setTimeout(r, 10000)); }
          await inst.restart(); break;
        case 'start': if (!inst.running) await inst.start(); break;
        case 'stop': await inst.stop(); break;
        case 'backup': await inst.createBackup('auto'); break;
      }
      s.lastResult = 'ok';
    } catch (e) {
      s.lastResult = e.message;
    }
    db.save();
  }

  async refreshDisks() {
    for (const inst of this.instances.values()) {
      try { await inst.refreshDisk(); } catch { /* ignore */ }
    }
  }

  async shutdown() {
    clearInterval(this._cronTimer);
    clearInterval(this._diskTimer);
    const running = [...this.instances.values()].filter((i) => i.running);
    await Promise.all(running.map((i) => i.stop({ timeoutMs: 45000 }).catch(() => i.kill())));
    for (const i of this.instances.values()) i.tunnel?.stop();
  }
}

export const manager = new ServerManager();
