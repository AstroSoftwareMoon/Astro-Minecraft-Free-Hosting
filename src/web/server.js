// HTTP + WebSocket server for the panel and API.
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { ROOT, getConfig } from '../config.js';
import { db } from '../db.js';
import { manager } from '../core/manager.js';
import { api, authenticate } from './api.js';
import { HttpError, sendJson, serveStatic, securityHeaders } from './http.js';

const PUBLIC = path.join(ROOT, 'public');

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    return o.host === host;
  } catch { return false; }
}

export function createWebServer({ panel = true } = {}) {
  const server = http.createServer(async (req, res) => {
    securityHeaders(res);
    const url = new URL(req.url, 'http://local');
    const pathname = url.pathname;
    try {
      if (pathname.startsWith('/api/')) {
        const m = api.match(req.method, pathname);
        if (!m) throw new HttpError(404, 'Ruta no encontrada');
        if (m.notAllowed) throw new HttpError(405, 'Método no permitido');
        const session = authenticate(req);
        // CSRF protection for cookie-authenticated, state-changing requests
        if (session?.via === 'cookie' && !['GET', 'HEAD'].includes(req.method)) {
          if (req.headers['x-astro'] !== '1' || !sameOrigin(req)) throw new HttpError(403, 'Petición bloqueada (CSRF)');
        }
        const ctx = { req, res, params: m.params, query: url.searchParams, user: session?.user || null, via: session?.via };
        for (const h of m.route.handlers) await h(ctx);
        return;
      }
      if (!panel) throw new HttpError(404, 'Panel web desactivado (modo solo-terminal)');
      if (['GET', 'HEAD'].includes(req.method)) {
        if (serveStatic(PUBLIC, req, res, pathname)) return;
        if (!path.extname(pathname) && serveStatic(PUBLIC, req, res, '/index.html')) return;
      }
      throw new HttpError(404, 'No encontrado');
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error('[http]', req.method, pathname, e);
      if (!res.headersSent) sendJson(res, status, { error: e.message || 'Error interno' });
      else res.end();
    }
  });

  // ---------------- WebSocket: live console, stats & status ----------------
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://local');
    if (url.pathname !== '/ws') return socket.destroy();
    const session = authenticate(req);
    if (!session || (session.via === 'cookie' && !sameOrigin(req))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, session.user));
  });

  const clients = new Set();
  const canSee = (user, id) => {
    const rec = db.servers.find((s) => s.id === id);
    return rec && (user.role === 'admin' || rec.ownerId === user.id || (rec.subusers || []).includes(user.id));
  };

  function onConnection(ws, user) {
    const client = { ws, user, console: new Set() };
    clients.add(client);
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const send = (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
    send({ type: 'hello', user: user.username });
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      const id = String(msg.server || '');
      if (id && !canSee(user, id)) return send({ type: 'error', message: 'Sin acceso' });
      try {
        switch (msg.type) {
          case 'subscribe': {
            const inst = manager.get(id);
            client.console.add(id);
            send({ type: 'history', server: id, lines: inst.lines.slice(-500), state: inst.state, stats: inst.publicStats(), history: inst.history });
            break;
          }
          case 'unsubscribe': client.console.delete(id); break;
          case 'command': manager.get(id).command(msg.data, user.id); break;
          default: break;
        }
      } catch (e) {
        send({ type: 'error', server: id, message: e.message });
      }
    });
    ws.on('close', () => clients.delete(client));
    ws.on('error', () => clients.delete(client));
  }

  const broadcast = (id, payload, consoleOnly = false) => {
    const data = JSON.stringify(payload);
    for (const c of clients) {
      if (consoleOnly ? !c.console.has(id) : !canSee(c.user, id)) continue;
      if (c.ws.readyState === 1) c.ws.send(data);
    }
  };
  manager.on('console', (id, entry) => broadcast(id, { type: 'console', server: id, entry }, true));
  manager.on('status', (id, state) => broadcast(id, { type: 'status', server: id, state }));
  manager.on('stats', (id, stats) => broadcast(id, { type: 'stats', server: id, stats }));
  manager.on('task', (id, task) => broadcast(id, { type: 'task', server: id, task }));
  manager.on('created', (id) => broadcast(id, { type: 'servers' }));
  manager.on('deleted', () => {
    const data = JSON.stringify({ type: 'servers' });
    for (const c of clients) if (c.ws.readyState === 1) c.ws.send(data);
  });

  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!c.ws.isAlive) { c.ws.terminate(); clients.delete(c); continue; }
      c.ws.isAlive = false;
      try { c.ws.ping(); } catch { /* closed */ }
    }
  }, 30000);
  server.on('close', () => clearInterval(heartbeat));

  return server;
}

export function listen(server) {
  const { host, port } = getConfig().panel;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve({ host, port }));
  });
}
