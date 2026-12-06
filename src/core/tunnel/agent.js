// Astro Tunnel agent — runs next to the Minecraft server and keeps an OUTBOUND connection to the relay.
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { hmac, jsonLines, send, readFirstLine, proxyV2Header } from './protocol.js';

export function parseRelayAddress(addr) {
  const s = String(addr || '').trim();
  const m = s.match(/^\[?([^\]]+?)\]?(?::(\d+))?$/);
  if (!m) throw new Error('Dirección de relay inválida');
  return { host: m[1], port: Number(m[2] || 7000) };
}

export class TunnelAgent extends EventEmitter {
  /**
   * @param {object} o
   * @param {string} o.relay      host:port of the relay control port
   * @param {string} o.token      shared secret
   * @param {number} o.remotePort public port to open on the relay
   * @param {number} o.localPort  local Minecraft port
   * @param {string} [o.localHost]
   * @param {boolean} [o.proxyProtocol] send PROXY v2 header with the player's real IP
   */
  constructor(o) {
    super();
    this.o = { localHost: '127.0.0.1', name: 'server', proxyProtocol: false, ...o };
    this.relay = parseRelayAddress(o.relay);
    this.state = 'idle';
    this.error = null;
    this.players = 0;
    this.stopped = false;
    this.backoff = 1000;
  }

  start() {
    this.stopped = false;
    this._connect();
    return this;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this._retry);
    this.control?.destroy();
    this._setState('stopped');
  }

  _setState(state, error = null) {
    this.state = state;
    this.error = error;
    this.emit('state', { state, error, players: this.players });
  }

  _connect() {
    if (this.stopped) return;
    this._setState('connecting');
    const sock = net.connect({ host: this.relay.host, port: this.relay.port });
    this.control = sock;
    sock.setNoDelay(true);
    sock.setKeepAlive(true, 15000);
    let authed = false;
    let lastSeen = Date.now();
    const watchdog = setInterval(() => {
      if (Date.now() - lastSeen > 65000) sock.destroy(new Error('relay sin respuesta'));
      else if (authed) send(sock, { t: 'ping' });
    }, 20000);
    sock.on('error', (e) => { this.error = e.message; });
    sock.on('close', () => {
      clearInterval(watchdog);
      if (this.stopped) return;
      this._setState('reconnecting', this.error);
      this._retry = setTimeout(() => this._connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 30000);
    });
    jsonLines(sock, (msg) => {
      lastSeen = Date.now();
      switch (msg.t) {
        case 'hello':
          send(sock, { t: 'auth', mac: hmac(this.o.token, msg.nonce), port: this.o.remotePort, name: this.o.name });
          break;
        case 'ok':
          authed = true;
          this.backoff = 1000;
          this._setState('online');
          break;
        case 'err':
          this.error = msg.msg;
          this._setState('error', msg.msg);
          // auth/config errors: retry slowly
          this.backoff = 30000;
          sock.end();
          break;
        case 'conn':
          this._openData(msg);
          break;
        case 'ping':
          send(sock, { t: 'pong' });
          break;
        default:
          break;
      }
    });
  }

  _openData({ id, addr, rport }) {
    const local = net.connect({ host: this.o.localHost, port: this.o.localPort });
    local.on('error', () => local.destroy());
    local.once('connect', () => {
      const data = net.connect({ host: this.relay.host, port: this.relay.port });
      data.setNoDelay(true);
      local.setNoDelay(true);
      data.on('error', () => { data.destroy(); local.destroy(); });
      // The relay greets every connection with "hello"; skip it, then identify this data channel.
      readFirstLine(data, 10000).then(({ rest }) => {
        send(data, { t: 'data', id, mac: hmac(this.o.token, id) });
        if (this.o.proxyProtocol) local.write(proxyV2Header(addr, rport, this.o.localHost, this.o.localPort));
        if (rest.length) local.write(rest);
        data.pipe(local);
        local.pipe(data);
        data.resume();
        this.players++;
        this.emit('state', { state: this.state, error: this.error, players: this.players });
        let done = false;
        const end = () => {
          if (done) return; done = true;
          this.players--;
          data.destroy(); local.destroy();
          this.emit('state', { state: this.state, error: this.error, players: this.players });
        };
        data.on('close', end);
        local.on('close', end);
      }).catch(() => { data.destroy(); local.destroy(); });
    });
  }
}
