// Astro Relay — run this on a cheap VPS. Players connect to the VPS; traffic is forwarded through
// an outbound tunnel opened by your home PC/server. Your real IP is never revealed.
import net from 'node:net';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PROTOCOL_VERSION, hmac, safeEqual, jsonLines, send, readFirstLine } from './protocol.js';

export function parsePortRange(spec = '25565-25665') {
  const ports = new Set();
  for (const part of String(spec).split(',')) {
    const [a, b] = part.split('-').map((n) => parseInt(n, 10));
    if (isNaN(a)) continue;
    for (let p = a; p <= (isNaN(b) ? a : b); p++) if (p > 0 && p < 65536) ports.add(p);
  }
  return ports;
}

export class Relay extends EventEmitter {
  constructor({ token, host = '0.0.0.0', controlPort = 7000, ports = '25565-25665', maxPending = 256, log = console.log }) {
    super();
    if (!token || String(token).length < 16) throw new Error('El token del relay debe tener al menos 16 caracteres');
    this.token = String(token);
    this.host = host;
    this.controlPort = controlPort;
    this.allowed = parsePortRange(ports);
    this.maxPending = maxPending;
    this.log = log;
    this.tunnels = new Map(); // port -> { control, listener, name, conns }
    this.pending = new Map(); // id -> { socket, port, timer }
    this.stats = { connections: 0, bytesIn: 0, bytesOut: 0 };
  }

  start() {
    this.server = net.createServer((sock) => this._onControlSocket(sock));
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.controlPort, this.host, () => {
        this.log(`[relay] escuchando túneles en ${this.host}:${this.controlPort} · puertos públicos permitidos: ${this.allowed.size}`);
        resolve(this);
      });
    });
  }

  async _onControlSocket(sock) {
    sock.setNoDelay(true);
    sock.on('error', () => {});
    const nonce = crypto.randomBytes(16).toString('hex');
    send(sock, { t: 'hello', nonce, v: PROTOCOL_VERSION });
    let first;
    try { first = await readFirstLine(sock, 10000); } catch { sock.destroy(); return; }
    const { msg, rest } = first;
    if (msg.t === 'data') return this._onDataSocket(sock, msg, rest);
    if (msg.t !== 'auth' || !safeEqual(msg.mac, hmac(this.token, nonce))) {
      send(sock, { t: 'err', msg: 'Token inválido' });
      this.log(`[relay] autenticación fallida desde ${sock.remoteAddress}`);
      return sock.end();
    }
    const port = Number(msg.port);
    if (!this.allowed.has(port)) { send(sock, { t: 'err', msg: `Puerto ${port} no permitido en este relay` }); return sock.end(); }
    const existing = this.tunnels.get(port);
    if (existing) {
      // Same tunnel reconnecting: replace the old control connection.
      if (existing.name === msg.name) { existing.control.destroy(); this._closeTunnel(port); }
      else { send(sock, { t: 'err', msg: `El puerto ${port} ya está en uso por "${existing.name}"` }); return sock.end(); }
    }
    const listener = net.createServer((player) => this._onPlayer(port, player));
    listener.on('error', (e) => {
      send(sock, { t: 'err', msg: `No se pudo abrir el puerto ${port}: ${e.code || e.message}` });
      sock.end();
    });
    listener.listen(port, this.host, () => {
      const tunnel = { control: sock, listener, name: String(msg.name || 'server').slice(0, 64), port, since: Date.now(), players: 0 };
      this.tunnels.set(port, tunnel);
      send(sock, { t: 'ok', port });
      this.log(`[relay] túnel "${tunnel.name}" activo en el puerto ${port}`);
      this.emit('tunnel', tunnel);
      sock.resume();
      if (rest.length) sock.unshift(rest);
      jsonLines(sock, (m) => { if (m.t === 'ping') send(sock, { t: 'pong' }); });
      const hb = setInterval(() => send(sock, { t: 'ping' }), 20000);
      sock.setKeepAlive(true, 15000);
      sock.on('close', () => { clearInterval(hb); if (this.tunnels.get(port) === tunnel) this._closeTunnel(port); });
    });
  }

  _closeTunnel(port) {
    const t = this.tunnels.get(port);
    if (!t) return;
    this.tunnels.delete(port);
    try { t.listener.close(); } catch { /* ignore */ }
    this.log(`[relay] túnel "${t.name}" (puerto ${port}) desconectado`);
  }

  _onPlayer(port, player) {
    const tunnel = this.tunnels.get(port);
    if (!tunnel || this.pending.size >= this.maxPending) return player.destroy();
    player.pause();
    player.on('error', () => {});
    const id = crypto.randomBytes(12).toString('hex');
    const timer = setTimeout(() => { this.pending.delete(id); player.destroy(); }, 10000);
    this.pending.set(id, { socket: player, port, timer });
    send(tunnel.control, { t: 'conn', id, addr: player.remoteAddress, rport: player.remotePort });
  }

  _onDataSocket(sock, msg, rest) {
    const entry = this.pending.get(msg.id);
    if (!entry || !safeEqual(msg.mac, hmac(this.token, msg.id))) return sock.destroy();
    this.pending.delete(msg.id);
    clearTimeout(entry.timer);
    const player = entry.socket;
    const tunnel = this.tunnels.get(entry.port);
    this.stats.connections++;
    if (tunnel) tunnel.players++;
    if (rest.length) player.write(rest);
    sock.setNoDelay(true);
    player.setNoDelay(true);
    sock.on('data', (d) => { this.stats.bytesOut += d.length; });
    player.on('data', (d) => { this.stats.bytesIn += d.length; });
    sock.pipe(player);
    player.pipe(sock);
    sock.resume();
    player.resume();
    const close = () => { player.destroy(); sock.destroy(); };
    let closed = false;
    const onClose = () => { if (closed) return; closed = true; if (tunnel) tunnel.players--; close(); };
    sock.on('close', onClose);
    player.on('close', onClose);
    sock.on('error', close);
  }

  status() {
    return {
      controlPort: this.controlPort,
      tunnels: [...this.tunnels.values()].map((t) => ({ name: t.name, port: t.port, since: t.since, players: t.players })),
      ...this.stats,
    };
  }

  async stop() {
    for (const port of [...this.tunnels.keys()]) {
      this.tunnels.get(port)?.control.destroy();
      this._closeTunnel(port);
    }
    await new Promise((r) => this.server?.close(() => r()) ?? r());
  }
}
