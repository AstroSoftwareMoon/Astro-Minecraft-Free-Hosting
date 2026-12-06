// A single managed Minecraft server: install, power, console, stats, tunnel, backups.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { PATHS, getConfig } from '../config.js';
import { db } from '../db.js';
import { SOFTWARE, downloadJar, requiredJava } from './software.js';
import { pickJava } from './java.js';
import { getRuntime } from './runtimes.js';
import { readPropertiesFile, writePropertiesFile } from './properties.js';
import { pingServer } from './ping.js';
import { createTarGz, extractTarGz } from './archive.js';
import { TunnelAgent } from './tunnel/agent.js';
import { dirSize } from './files.js';

const MAX_LINES = 1500;
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

export class ServerInstance extends EventEmitter {
  constructor(record) {
    super();
    this.setMaxListeners(100);
    this.id = record.id;
    this.dir = path.join(PATHS.servers, record.id);
    this.backupDir = path.join(PATHS.backups, record.id);
    this.state = 'offline';
    this.lines = [];
    this.handle = null;
    this.stats = { cpu: 0, memory: 0, disk: 0, players: 0, maxPlayers: 0, playerList: [], uptime: 0, tps: null };
    this.history = []; // [{t,cpu,mem,players}]
    this.crashes = [];
    this.startedAt = null;
    this.tunnel = null;
    this.tunnelState = { state: 'disabled', error: null, players: 0 };
    this.task = null; // { type, progress, message }
    this.recentPlayers = [];
    fs.mkdirSync(this.dir, { recursive: true });
  }

  get record() { return db.servers.find((s) => s.id === this.id); }

  // ---------------- console ----------------
  log(line, source = 'server') {
    const text = String(line).replace(/\r/g, '');
    const entry = { t: Date.now(), s: source, l: text };
    this.lines.push(entry);
    if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
    this.emit('console', entry);
    if (source === 'server') this._parseLine(stripAnsi(text));
  }

  info(msg) { this.log(`\x1b[38;5;141m[Astro]\x1b[0m ${msg}`, 'astro'); }

  _parseLine(line) {
    if (this.state === 'starting' && (/Done \(\d+[.,]\d+s\)!/.test(line) || /Done \(.*\)! For help/.test(line) || /Listening on \/[\d.:]+/.test(line))) {
      this._setState('online');
      this.info('Servidor encendido ✔');
      setTimeout(() => this._pollPing(), 1500);
    }
    const join = line.match(/: (\w{1,16}) joined the game/);
    const left = line.match(/: (\w{1,16}) left the game/);
    if (join || left) setTimeout(() => this._pollPing(), 500);
    if (join) {
      this.recentPlayers = [{ name: join[1], at: Date.now() }, ...(this.recentPlayers || []).filter((p) => p.name !== join[1])].slice(0, 50);
      this.emit('players', this.recentPlayers);
    }
    const tps = line.match(/TPS from last 1m, 5m, 15m: \*?([\d.]+)/);
    if (tps) this.stats.tps = Number(tps[1]);
  }

  _setState(state) {
    if (this.state === state) return;
    this.state = state;
    if (state === 'online') this.startedAt = this.startedAt || Date.now();
    if (state === 'offline' || state === 'crashed') {
      this.startedAt = null;
      Object.assign(this.stats, { cpu: 0, memory: 0, players: 0, playerList: [], uptime: 0, tps: null });
    }
    this.emit('status', state);
  }

  _setTask(task) {
    this.task = task;
    this.emit('task', task);
  }

  get running() { return ['starting', 'online', 'stopping'].includes(this.state); }

  // ---------------- install ----------------
  async install({ acceptEula = false, force = false } = {}) {
    const rec = this.record;
    const sw = SOFTWARE[rec.software];
    if (!sw) throw new Error(`Software desconocido: ${rec.software}`);
    if (this.running) throw new Error('Apaga el servidor antes de reinstalar');
    this._setState('installing');
    try {
      if (rec.software !== 'custom') {
        const jarPath = path.join(this.dir, 'server.jar');
        if (force || !fs.existsSync(jarPath)) {
          this.info(`Buscando ${sw.name} ${rec.version}...`);
          const info = await sw.resolve(rec.version);
          this.info(`Descargando ${info.filename}`);
          this._setTask({ type: 'install', progress: 0, message: info.filename });
          await downloadJar(info, jarPath, (got, total) => {
            this._setTask({ type: 'install', progress: total ? got / total : 0, message: info.filename });
          });
          rec.build = info.build || '';
          rec.jar = 'server.jar';
          this.info(`Descarga verificada (${sw.name} build ${rec.build || '?'})`);
        }
      }
      if (acceptEula || rec.eula) {
        fs.writeFileSync(path.join(this.dir, 'eula.txt'), `# Accepted via Astro Hosting on ${new Date().toISOString()}\n# https://aka.ms/MinecraftEULA\neula=true\n`);
        rec.eula = true;
      }
      if (rec.software === 'velocity') this._configureVelocity();
      else this.syncProperties();
      rec.installed = true;
      db.save();
      this._setTask(null);
      this._setState('offline');
      this.info('Instalación completada. ¡Listo para encender!');
    } catch (e) {
      this._setTask(null);
      this._setState('offline');
      this.info(`\x1b[31mError de instalación: ${e.message}\x1b[0m`);
      throw e;
    }
  }

  syncProperties() {
    const rec = this.record;
    if (rec.software === 'velocity') return this._configureVelocity();
    const file = path.join(this.dir, 'server.properties');
    const patch = { 'server-port': rec.port, 'query.port': rec.port };
    if (!fs.existsSync(file)) {
      Object.assign(patch, {
        motd: `§d✦ §f${rec.name} §7— §bAstro Hosting`,
        'max-players': 20,
        'enable-query': false,
        'view-distance': 10,
        'simulation-distance': 8,
      });
    }
    writePropertiesFile(file, patch);
  }

  _configureVelocity() {
    const rec = this.record;
    const file = path.join(this.dir, 'velocity.toml');
    if (fs.existsSync(file)) {
      const txt = fs.readFileSync(file, 'utf8').replace(/^bind\s*=.*$/m, `bind = "0.0.0.0:${rec.port}"`);
      fs.writeFileSync(file, txt);
    }
  }

  properties() {
    return readPropertiesFile(path.join(this.dir, 'server.properties'));
  }

  // ---------------- power ----------------
  async start() {
    const rec = this.record;
    if (this.running || this.state === 'installing') throw new Error('El servidor ya está en marcha');
    if (!rec.installed && rec.software !== 'custom') await this.install();
    if (!fs.existsSync(path.join(this.dir, rec.jar || 'server.jar'))) throw new Error(`No se encuentra ${rec.jar || 'server.jar'}. Súbelo en Archivos o reinstala.`);
    if (rec.software !== 'velocity' && !fs.existsSync(path.join(this.dir, 'eula.txt'))) {
      throw new Error('Debes aceptar el EULA de Minecraft (Ajustes → EULA) antes de encender');
    }
    this.syncProperties();
    const runtimeName = rec.runtime || getConfig().runtime;
    const runtime = getRuntime(runtimeName);
    const javaMajor = rec.javaVersion || requiredJava(rec.version, rec.software);
    let javaPath;
    if (runtime.name === 'native') {
      if (!(await portFree(rec.port))) throw new Error(`El puerto ${rec.port} ya está ocupado por otro programa`);
      const java = await pickJava(javaMajor, rec.javaPath);
      if (!java) throw new Error(`Necesitas Java ${javaMajor}+ instalado (ejecuta "astro doctor")`);
      javaPath = java.path;
      this.info(`Usando Java ${java.major} → ${java.path}`);
    } else if (!(await runtime.available())) {
      throw new Error('Docker no está disponible en esta máquina');
    }
    this._setState('starting');
    this.info(`Encendiendo ${rec.name} (${SOFTWARE[rec.software]?.name || rec.software} ${rec.version}, ${rec.memory} MB, runtime ${runtime.name})`);
    const handle = runtime.start(rec, { javaPath, javaMajor, cwd: this.dir });
    this.handle = handle;
    this.expectedStop = false;
    const onData = (buf) => {
      const text = (this._partial || '') + buf.toString('utf8');
      const parts = text.split('\n');
      this._partial = parts.pop();
      for (const p of parts) this.log(p);
    };
    handle.child.stdout.on('data', onData);
    handle.child.stderr.on('data', onData);
    handle.child.on('error', (e) => this.info(`\x1b[31mNo se pudo iniciar el proceso: ${e.message}\x1b[0m`));
    handle.child.on('close', (code) => this._onExit(code));
    this._statsTimer = setInterval(() => this._pollStats(), 2000);
    this._pingTimer = setInterval(() => this._pollPing(), 15000);
    rec.lastStartedAt = new Date().toISOString();
    db.save();
  }

  _onExit(code) {
    clearInterval(this._statsTimer);
    clearInterval(this._pingTimer);
    clearTimeout(this._killTimer);
    if (this._partial) { this.log(this._partial); this._partial = ''; }
    this.handle?.cleanup?.();
    this.handle = null;
    const rec = this.record;
    if (!rec) return;
    if (this.expectedStop || code === 0) {
      this._setState('offline');
      this.info(`Servidor apagado${code ? ` (código ${code})` : ''}`);
      if (this._restartAfterStop) {
        this._restartAfterStop = false;
        setTimeout(() => this.start().catch((e) => this.info(`\x1b[31m${e.message}\x1b[0m`)), 1000);
      }
      return;
    }
    this._setState('crashed');
    this.info(`\x1b[31mEl servidor se detuvo inesperadamente (código ${code})\x1b[0m`);
    const now = Date.now();
    this.crashes = this.crashes.filter((t) => now - t < 10 * 60e3);
    this.crashes.push(now);
    if (rec.autoRestart !== false) {
      if (this.crashes.length > 3) {
        this.info('Demasiados crasheos en 10 minutos, no se reiniciará automáticamente. Revisa la consola.');
      } else {
        this.info('Reinicio automático en 5 segundos...');
        setTimeout(() => { if (this.state === 'crashed') this.start().catch((e) => this.info(`\x1b[31m${e.message}\x1b[0m`)); }, 5000);
      }
    }
  }

  stopCommand() {
    return this.record.software === 'velocity' ? 'shutdown' : 'stop';
  }

  async stop({ timeoutMs = 60000 } = {}) {
    if (!this.handle) { this._setState('offline'); return; }
    if (this.state === 'stopping') return;
    this.expectedStop = true;
    this._setState('stopping');
    this.info('Apagando servidor (guardando mundo)...');
    this.write(this.stopCommand());
    this._killTimer = setTimeout(() => {
      if (this.handle) { this.info('El servidor no respondió, forzando apagado.'); this.handle.kill(); }
    }, timeoutMs);
    await new Promise((resolve) => {
      if (!this.handle) return resolve();
      const onStatus = (s) => { if (s === 'offline' || s === 'crashed') { this.off('status', onStatus); resolve(); } };
      this.on('status', onStatus);
    });
  }

  async restart() {
    if (!this.handle) return this.start();
    this._restartAfterStop = true;
    await this.stop();
  }

  kill() {
    if (!this.handle) return;
    this.expectedStop = true;
    this.info('Matando el proceso (sin guardar).');
    this.handle.kill();
  }

  write(cmd) {
    if (!this.handle?.child?.stdin?.writable) throw new Error('El servidor no está encendido');
    this.handle.child.stdin.write(String(cmd).replace(/[\r\n]+/g, ' ') + '\n');
  }

  command(cmd, by) {
    const c = String(cmd || '').trim();
    if (!c) return;
    if (c.length > 4096) throw new Error('Comando demasiado largo');
    this.log(`\x1b[38;5;245m> ${c}\x1b[0m`, 'input');
    this.write(c.replace(/^\//, ''));
    if (by) db.audit(by, 'server.command', { server: this.id, command: c.slice(0, 200) });
  }

  // ---------------- stats ----------------
  async _pollStats() {
    if (!this.handle) return;
    const s = await this.handle.stats?.();
    if (s) {
      this.stats.cpu = Math.round(s.cpu * 10) / 10;
      this.stats.memory = s.memory;
    }
    this.stats.uptime = this.startedAt ? Date.now() - this.startedAt : 0;
    this.history.push({ t: Date.now(), cpu: this.stats.cpu, mem: this.stats.memory, players: this.stats.players });
    if (this.history.length > 180) this.history.shift();
    this.emit('stats', this.publicStats());
  }

  async _pollPing() {
    if (this.state !== 'online') return;
    try {
      const r = await pingServer('127.0.0.1', this.record.port, 3000);
      this.stats.players = r.players.online;
      this.stats.maxPlayers = r.players.max;
      this.stats.playerList = r.players.sample;
      this.stats.motd = r.motd;
      this.stats.latency = r.latency;
      this.emit('stats', this.publicStats());
    } catch { /* not ready / velocity */ }
  }

  async refreshDisk() {
    this.stats.disk = await dirSize(this.dir);
    return this.stats.disk;
  }

  publicStats() {
    return { ...this.stats, state: this.state, tunnel: this.tunnelState, task: this.task };
  }

  // ---------------- tunnel ----------------
  applyTunnel() {
    const t = this.record.tunnel;
    if (this.tunnel) { this.tunnel.stop(); this.tunnel = null; }
    if (!t?.enabled || !t.relay || !t.token) {
      this.tunnelState = { state: 'disabled', error: null, players: 0 };
      this.emit('stats', this.publicStats());
      return;
    }
    try {
      this.tunnel = new TunnelAgent({
        relay: t.relay,
        token: t.token,
        remotePort: Number(t.remotePort || this.record.port),
        localPort: this.record.port,
        name: this.record.id,
        proxyProtocol: !!t.proxyProtocol,
      });
    } catch (e) {
      this.tunnelState = { state: 'error', error: e.message, players: 0 };
      return;
    }
    this.tunnel.on('state', (st) => {
      const changed = st.state !== this.tunnelState.state;
      this.tunnelState = st;
      if (changed) this.info(`Túnel: ${st.state}${st.error ? ` — ${st.error}` : ''}`);
      this.emit('stats', this.publicStats());
    });
    this.tunnel.start();
  }

  // ---------------- backups ----------------
  listBackups() {
    if (!fs.existsSync(this.backupDir)) return [];
    return fs.readdirSync(this.backupDir)
      .filter((f) => f.endsWith('.tar.gz'))
      .map((f) => {
        const st = fs.statSync(path.join(this.backupDir, f));
        return { name: f, size: st.size, createdAt: st.mtime.toISOString() };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createBackup(label = '') {
    if (this.task?.type === 'backup') throw new Error('Ya hay un backup en curso');
    const safe = String(label).replace(/[^\w-]/g, '').slice(0, 32);
    const name = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}${safe ? '_' + safe : ''}.tar.gz`;
    const dest = path.join(this.backupDir, name);
    this._setTask({ type: 'backup', progress: null, message: name });
    const live = this.state === 'online';
    try {
      if (live) {
        this.info('Backup en caliente: pausando guardado automático...');
        this.write('save-off');
        this.write('save-all flush');
        await new Promise((r) => setTimeout(r, 3000));
      }
      const size = await createTarGz(this.dir, dest, ['./cache', './logs/*.gz', './*.part']);
      this.info(`Backup creado: ${name} (${(size / 1024 / 1024).toFixed(1)} MB)`);
      this._rotateBackups();
      return { name, size };
    } catch (e) {
      fs.rmSync(dest, { force: true });
      throw e;
    } finally {
      if (live && this.handle) this.write('save-on');
      this._setTask(null);
    }
  }

  _rotateBackups() {
    const keep = Number(this.record.backupLimit || 10);
    const list = this.listBackups();
    for (const b of list.slice(keep)) fs.rmSync(path.join(this.backupDir, b.name), { force: true });
  }

  backupPath(name) {
    if (!/^[\w.-]+\.tar\.gz$/.test(name)) throw Object.assign(new Error('Nombre de backup inválido'), { status: 400 });
    const p = path.join(this.backupDir, name);
    if (!fs.existsSync(p)) throw Object.assign(new Error('Backup no encontrado'), { status: 404 });
    return p;
  }

  async restoreBackup(name) {
    if (this.running) throw new Error('Apaga el servidor antes de restaurar un backup');
    const file = this.backupPath(name);
    this._setTask({ type: 'restore', progress: null, message: name });
    try {
      // Safety net: keep the current files until extraction succeeds
      const old = this.dir + '.restore-old';
      fs.rmSync(old, { recursive: true, force: true });
      fs.renameSync(this.dir, old);
      fs.mkdirSync(this.dir, { recursive: true });
      try {
        await extractTarGz(file, this.dir);
        fs.rmSync(old, { recursive: true, force: true });
      } catch (e) {
        fs.rmSync(this.dir, { recursive: true, force: true });
        fs.renameSync(old, this.dir);
        throw e;
      }
      this.info(`Backup ${name} restaurado`);
    } finally {
      this._setTask(null);
    }
  }

  deleteBackup(name) {
    fs.rmSync(this.backupPath(name), { force: true });
  }

  async destroy() {
    if (this.running) {
      this.kill();
      await new Promise((r) => setTimeout(r, 1500));
    }
    this.tunnel?.stop();
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.rmSync(this.backupDir, { recursive: true, force: true });
    this.removeAllListeners();
  }
}

export function portFree(port, host = '0.0.0.0') {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, host, () => srv.close(() => resolve(true)));
  });
}
