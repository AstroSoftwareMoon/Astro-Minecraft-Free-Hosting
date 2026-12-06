// REST API used by the web panel and the CLI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Router, HttpError, readJson, sendJson, parseCookies, clientIp } from './http.js';
import { db } from '../db.js';
import { getConfig, updateConfig, VERSION, PATHS } from '../config.js';
import * as auth from '../core/auth.js';
import { manager } from '../core/manager.js';
import { SOFTWARE, listSoftware } from '../core/software.js';
import { detectJava } from '../core/java.js';
import { hostStats } from '../core/stats.js';
import { dockerRuntime } from '../core/runtimes.js';
import * as files from '../core/files.js';
import { extractZip } from '../core/archive.js';
import { PROPERTY_FIELDS, writePropertiesFile } from '../core/properties.js';
import * as modrinth from '../core/modrinth.js';
import * as pluginSources from '../core/plugins.js';
import * as cloudflare from '../core/dns/cloudflare.js';
import { relayService } from '../core/relay-service.js';

export const COOKIE = 'astro_session';
export const api = new Router();
const r = api;

// ---------------- helpers ----------------
export function authenticate(req) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) {
    const token = h.slice(7).trim();
    if (auth.verifyLocalToken(token)) return { user: auth.SYSTEM_USER, via: 'local' };
    const u = auth.verifyApiKey(token);
    if (u) return { user: u, via: 'apikey' };
    return null;
  }
  const cookie = parseCookies(req.headers.cookie)[COOKIE];
  const u = auth.verifySession(cookie);
  return u ? { user: u, via: 'cookie' } : null;
}

function requireUser(ctx) {
  if (!ctx.user) throw new HttpError(401, 'Inicia sesión');
  return ctx.user;
}
function requireAdmin(ctx) {
  const u = requireUser(ctx);
  if (u.role !== 'admin') throw new HttpError(403, 'Solo administradores');
  return u;
}

function canAccess(user, rec) {
  return user.role === 'admin' || rec.ownerId === user.id || (rec.subusers || []).includes(user.id);
}
function isOwner(user, rec) {
  return user.role === 'admin' || rec.ownerId === user.id;
}

function serverFor(ctx) {
  const user = requireUser(ctx);
  const inst = manager.get(ctx.params.id);
  if (!canAccess(user, inst.record)) throw new HttpError(404, 'Servidor no encontrado');
  return inst;
}

function setSessionCookie(ctx, value, maxAgeSec) {
  const secure = ctx.req.socket.encrypted || (getConfig().panel.trustProxy && ctx.req.headers['x-forwarded-proto'] === 'https');
  ctx.res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`);
}

const ok = (res, data = { ok: true }) => sendJson(res, 200, data);
const uid = (ctx) => ctx.user?.id;

// ---------------- public / auth ----------------
r.get('/api/status', (ctx) => ok(ctx.res, {
  name: 'Astro Hosting',
  version: VERSION,
  setupRequired: db.users.length === 0,
  allowUserCreate: !!getConfig().security.allowUserServerCreation,
  authenticated: !!ctx.user,
}));

r.post('/api/setup', async (ctx) => {
  if (db.users.length > 0) throw new HttpError(409, 'El panel ya está configurado');
  const body = await readJson(ctx.req);
  const expected = fs.existsSync(PATHS.setupToken) ? fs.readFileSync(PATHS.setupToken, 'utf8').trim() : '';
  if (!expected || !auth.rateLimit('setup:' + clientIp(ctx.req), 10)) throw new HttpError(429, 'Demasiados intentos');
  const given = String(body.setupToken || '').trim();
  if (given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    throw new HttpError(403, 'Código de instalación incorrecto. Míralo en la terminal o en setup.token');
  }
  const user = auth.createUser({ username: body.username, password: body.password, email: body.email, role: 'admin' });
  user.limits = null;
  db.flush();
  fs.rmSync(PATHS.setupToken, { force: true });
  db.audit(user.id, 'setup.complete', {});
  setSessionCookie(ctx, auth.createSession(user), getConfig().security.sessionHours * 3600);
  ok(ctx.res, { user: auth.publicUser(user) });
});

r.post('/api/auth/login', async (ctx) => {
  const body = await readJson(ctx.req);
  const ip = clientIp(ctx.req, getConfig().panel.trustProxy);
  const username = String(body.username || '').toLowerCase();
  if (!auth.rateLimit(`login:${ip}`, 20) || !auth.rateLimit(`login:${ip}:${username}`, 8)) {
    throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos.');
  }
  const user = db.users.find((u) => u.username.toLowerCase() === username);
  // Always run scrypt to avoid user-enumeration timing differences.
  const valid = auth.verifyPassword(String(body.password || ''), user?.passwordHash || 'scrypt$16384$8$1$AAAA$AAAA');
  if (!user || !valid || user.disabled) {
    db.audit(user?.id || null, 'auth.failed', { username: username.slice(0, 32), ip });
    throw new HttpError(401, 'Usuario o contraseña incorrectos');
  }
  if (user.totpEnabled) {
    if (!body.totp) return ok(ctx.res, { totpRequired: true });
    if (!auth.verifyTotp(user.totpSecret, body.totp)) throw new HttpError(401, 'Código 2FA incorrecto');
  }
  auth.resetRateLimit(`login:${ip}:${username}`);
  db.audit(user.id, 'auth.login', { ip });
  setSessionCookie(ctx, auth.createSession(user), getConfig().security.sessionHours * 3600);
  ok(ctx.res, { user: auth.publicUser(user) });
});

r.post('/api/auth/logout', (ctx) => {
  setSessionCookie(ctx, '', 0);
  ok(ctx.res);
});

// ---------------- account ----------------
r.get('/api/me', (ctx) => ok(ctx.res, { user: auth.publicUser(requireUser(ctx)) }));

r.patch('/api/me', async (ctx) => {
  const user = requireUser(ctx);
  if (user.system) throw new HttpError(400, 'Usuario del sistema');
  const body = await readJson(ctx.req);
  if (body.lang && ['es', 'en'].includes(body.lang)) user.lang = body.lang;
  if (typeof body.email === 'string') user.email = body.email.slice(0, 120);
  db.save();
  ok(ctx.res, { user: auth.publicUser(user) });
});

r.post('/api/me/password', async (ctx) => {
  const user = requireUser(ctx);
  const body = await readJson(ctx.req);
  if (!auth.verifyPassword(String(body.current || ''), user.passwordHash)) throw new HttpError(403, 'La contraseña actual no es correcta');
  const e = auth.validatePassword(body.next);
  if (e) throw new HttpError(400, e);
  user.passwordHash = auth.hashPassword(body.next);
  user.sessionVersion = (user.sessionVersion || 0) + 1; // logs out every other session
  db.save();
  db.audit(user.id, 'account.password', {});
  setSessionCookie(ctx, auth.createSession(user), getConfig().security.sessionHours * 3600);
  ok(ctx.res);
});

r.post('/api/me/2fa/setup', (ctx) => {
  const user = requireUser(ctx);
  if (user.totpEnabled) throw new HttpError(400, '2FA ya está activo');
  user.totpPending = auth.generateTotpSecret();
  db.save();
  const label = encodeURIComponent(`Astro Hosting:${user.username}`);
  ok(ctx.res, { secret: user.totpPending, uri: `otpauth://totp/${label}?secret=${user.totpPending}&issuer=Astro%20Hosting` });
});

r.post('/api/me/2fa/enable', async (ctx) => {
  const user = requireUser(ctx);
  const { code } = await readJson(ctx.req);
  if (!user.totpPending || !auth.verifyTotp(user.totpPending, code)) throw new HttpError(400, 'Código incorrecto');
  user.totpSecret = user.totpPending;
  user.totpEnabled = true;
  delete user.totpPending;
  db.save();
  db.audit(user.id, 'account.2fa.enable', {});
  ok(ctx.res);
});

r.post('/api/me/2fa/disable', async (ctx) => {
  const user = requireUser(ctx);
  const { code, password } = await readJson(ctx.req);
  if (!auth.verifyPassword(String(password || ''), user.passwordHash) || !auth.verifyTotp(user.totpSecret, code)) {
    throw new HttpError(403, 'Contraseña o código incorrectos');
  }
  user.totpEnabled = false;
  user.totpSecret = null;
  db.save();
  db.audit(user.id, 'account.2fa.disable', {});
  ok(ctx.res);
});

r.get('/api/me/keys', (ctx) => {
  const user = requireUser(ctx);
  ok(ctx.res, { keys: db.apiKeys.filter((k) => k.userId === user.id).map(({ hash, ...k }) => k) });
});
r.post('/api/me/keys', async (ctx) => {
  const user = requireUser(ctx);
  if (user.system) throw new HttpError(400, 'Usa un usuario real');
  const { name } = await readJson(ctx.req);
  const { key, secret } = auth.createApiKey(user.id, name);
  db.audit(user.id, 'apikey.create', { name: key.name });
  const { hash, ...pub } = key;
  ok(ctx.res, { key: pub, secret });
});
r.delete('/api/me/keys/:kid', (ctx) => {
  const user = requireUser(ctx);
  const idx = db.apiKeys.findIndex((k) => k.id === ctx.params.kid && k.userId === user.id);
  if (idx < 0) throw new HttpError(404, 'No encontrada');
  db.apiKeys.splice(idx, 1);
  db.save();
  ok(ctx.res);
});

// ---------------- system ----------------
r.get('/api/system', async (ctx) => {
  const user = requireUser(ctx);
  const host = await hostStats(PATHS.home);
  const base = { version: VERSION, host: { cpu: host.cpu, cpus: host.cpus, memory: host.memory, disk: host.disk, load: host.load } };
  if (user.role !== 'admin') return ok(ctx.res, base);
  const [java, docker] = await Promise.all([detectJava(), dockerRuntime.available()]);
  ok(ctx.res, {
    ...base,
    host,
    java,
    docker,
    node: process.version,
    home: PATHS.home,
    runtime: getConfig().runtime,
    relay: relayService.status(),
    addresses: localAddresses(),
  });
});

function localAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) if (!a.internal && a.family === 'IPv4') out.push({ name, address: a.address });
  }
  return out;
}

r.get('/api/software', (ctx) => { requireUser(ctx); ok(ctx.res, { software: listSoftware() }); });
r.get('/api/software/:sw/versions', async (ctx) => {
  requireUser(ctx);
  const sw = SOFTWARE[ctx.params.sw];
  if (!sw) throw new HttpError(404, 'Software desconocido');
  try {
    ok(ctx.res, { versions: await sw.versions() });
  } catch (e) {
    throw new HttpError(502, `No se pudo obtener la lista de versiones: ${e.message}`);
  }
});

r.get('/api/settings', (ctx) => {
  requireAdmin(ctx);
  const c = getConfig();
  ok(ctx.res, {
    panel: c.panel,
    runtime: c.runtime,
    defaults: c.defaults,
    security: c.security,
    java: c.java,
    relay: { host: c.relay.host, token: c.relay.token ? '••••••••' : '' },
    cloudflare: { configured: !!c.cloudflare.apiToken },
    relayServer: { ...(c.relayServer || {}), token: c.relayServer?.token ? '••••••••' : '' },
  });
});

r.patch('/api/settings', async (ctx) => {
  const user = requireAdmin(ctx);
  const b = await readJson(ctx.req);
  const patch = {};
  if (b.runtime) patch.runtime = b.runtime === 'docker' ? 'docker' : 'native';
  if (b.defaults) patch.defaults = {
    memory: Math.max(512, Number(b.defaults.memory) || 2048),
    portRangeStart: Number(b.defaults.portRangeStart) || 25565,
    portRangeEnd: Number(b.defaults.portRangeEnd) || 25665,
  };
  if (b.security) patch.security = {
    sessionHours: Math.min(24 * 90, Math.max(1, Number(b.security.sessionHours) || 72)),
    maxUploadMB: Math.max(1, Number(b.security.maxUploadMB) || 1024),
    allowUserServerCreation: !!b.security.allowUserServerCreation,
  };
  if (b.panel) patch.panel = { publicUrl: String(b.panel.publicUrl || '').slice(0, 255), trustProxy: !!b.panel.trustProxy };
  if (b.java && typeof b.java === 'object') patch.java = Object.fromEntries(Object.entries(b.java).filter(([k, v]) => /^\d+$/.test(k) && typeof v === 'string' && v));
  if (b.relay) {
    patch.relay = { host: String(b.relay.host || '').trim() };
    if (b.relay.token && !/^•+$/.test(b.relay.token)) patch.relay.token = String(b.relay.token).trim();
  }
  if (b.cloudflare && typeof b.cloudflare.apiToken === 'string') {
    if (b.cloudflare.apiToken) {
      try { await cloudflare.verifyToken(b.cloudflare.apiToken); } catch (e) { throw new HttpError(400, e.message); }
    }
    patch.cloudflare = { apiToken: b.cloudflare.apiToken };
  }
  if (b.relayServer) {
    const cur = getConfig().relayServer || {};
    const token = b.relayServer.token && !/^•+$/.test(b.relayServer.token) ? String(b.relayServer.token) : cur.token || crypto.randomBytes(24).toString('base64url');
    if (token.length < 16) throw new HttpError(400, 'El token del relay debe tener 16+ caracteres');
    patch.relayServer = {
      enabled: !!b.relayServer.enabled,
      controlPort: Number(b.relayServer.controlPort) || 7000,
      ports: String(b.relayServer.ports || '25565-25665'),
      token,
    };
  }
  updateConfig(patch);
  if (patch.relayServer) await relayService.apply();
  db.audit(user.id, 'settings.update', { keys: Object.keys(patch) });
  ok(ctx.res);
});

r.get('/api/settings/relay-token', (ctx) => {
  requireAdmin(ctx);
  ok(ctx.res, { token: getConfig().relayServer?.token || '' });
});

r.get('/api/audit', (ctx) => {
  requireAdmin(ctx);
  const names = Object.fromEntries(db.users.map((u) => [u.id, u.username]));
  ok(ctx.res, { entries: db.data.audit.slice(0, 300).map((e) => ({ ...e, username: names[e.userId] || e.userId || '—' })) });
});

// ---------------- users (admin) ----------------
r.get('/api/users', (ctx) => {
  requireAdmin(ctx);
  ok(ctx.res, { users: db.users.map((u) => ({ ...auth.publicUser(u), servers: db.servers.filter((s) => s.ownerId === u.id).length })) });
});
r.post('/api/users', async (ctx) => {
  const admin = requireAdmin(ctx);
  const b = await readJson(ctx.req);
  const u = auth.createUser({ username: b.username, password: b.password, role: b.role, email: b.email });
  if (b.limits) u.limits = { servers: Number(b.limits.servers) || 3, memory: Number(b.limits.memory) || 8192 };
  db.save();
  db.audit(admin.id, 'user.create', { username: u.username });
  ok(ctx.res, { user: auth.publicUser(u) });
});
r.patch('/api/users/:uid', async (ctx) => {
  const admin = requireAdmin(ctx);
  const u = db.users.find((x) => x.id === ctx.params.uid);
  if (!u) throw new HttpError(404, 'Usuario no encontrado');
  const b = await readJson(ctx.req);
  if (b.role && ['admin', 'user'].includes(b.role)) {
    if (u.role === 'admin' && b.role !== 'admin' && db.users.filter((x) => x.role === 'admin').length === 1) throw new HttpError(400, 'Debe quedar al menos un admin');
    u.role = b.role;
  }
  if ('disabled' in b && u.id !== admin.id) { u.disabled = !!b.disabled; u.sessionVersion = (u.sessionVersion || 0) + 1; }
  if (b.password) {
    const e = auth.validatePassword(b.password);
    if (e) throw new HttpError(400, e);
    u.passwordHash = auth.hashPassword(b.password);
    u.sessionVersion = (u.sessionVersion || 0) + 1;
  }
  if (b.resetTotp) { u.totpEnabled = false; u.totpSecret = null; }
  if (b.limits) u.limits = { servers: Number(b.limits.servers) || 0, memory: Number(b.limits.memory) || 0 };
  if (typeof b.email === 'string') u.email = b.email.slice(0, 120);
  db.save();
  db.audit(admin.id, 'user.update', { user: u.username });
  ok(ctx.res, { user: auth.publicUser(u) });
});
r.delete('/api/users/:uid', (ctx) => {
  const admin = requireAdmin(ctx);
  const idx = db.users.findIndex((x) => x.id === ctx.params.uid);
  if (idx < 0) throw new HttpError(404, 'Usuario no encontrado');
  const u = db.users[idx];
  if (u.id === admin.id) throw new HttpError(400, 'No puedes borrarte a ti mismo');
  if (db.servers.some((s) => s.ownerId === u.id)) throw new HttpError(400, 'Transfiere o borra primero sus servidores');
  db.users.splice(idx, 1);
  db.data.apiKeys = db.apiKeys.filter((k) => k.userId !== u.id);
  db.save();
  db.audit(admin.id, 'user.delete', { user: u.username });
  ok(ctx.res);
});

// ---------------- servers ----------------
r.get('/api/servers', (ctx) => {
  const user = requireUser(ctx);
  const names = Object.fromEntries(db.users.map((u) => [u.id, u.username]));
  ok(ctx.res, { servers: db.servers.filter((s) => canAccess(user, s)).map((s) => ({ ...manager.describe(s), ownerName: names[s.ownerId] || '—' })) });
});

r.post('/api/servers', async (ctx) => {
  const user = requireUser(ctx);
  if (user.role !== 'admin' && !getConfig().security.allowUserServerCreation) throw new HttpError(403, 'Solo un administrador puede crear servidores');
  const b = await readJson(ctx.req);
  const rec = await manager.create(b, user);
  db.audit(uid(ctx), 'server.create', { server: rec.id, name: rec.name });
  ok(ctx.res, { server: manager.describe(rec) });
});

r.get('/api/servers/:id', (ctx) => {
  const inst = serverFor(ctx);
  ok(ctx.res, { server: manager.describe(inst.record) });
});

r.patch('/api/servers/:id', async (ctx) => {
  const inst = serverFor(ctx);
  const b = await readJson(ctx.req);
  const rec = await manager.update(inst.id, b, ctx.user);
  db.audit(uid(ctx), 'server.update', { server: rec.id, keys: Object.keys(b) });
  ok(ctx.res, { server: manager.describe(rec) });
});

r.delete('/api/servers/:id', async (ctx) => {
  const inst = serverFor(ctx);
  const b = await readJson(ctx.req);
  if (!isOwner(ctx.user, inst.record)) throw new HttpError(403, 'Solo el dueño puede borrar el servidor');
  if (b.confirm !== inst.record.name) throw new HttpError(400, 'Escribe el nombre del servidor para confirmar');
  const name = inst.record.name;
  await manager.remove(inst.id);
  db.audit(uid(ctx), 'server.delete', { server: ctx.params.id, name });
  ok(ctx.res);
});

r.post('/api/servers/:id/power', async (ctx) => {
  const inst = serverFor(ctx);
  const { action } = await readJson(ctx.req);
  switch (action) {
    case 'start': await inst.start(); break;
    case 'stop': inst.stop().catch(() => {}); break;
    case 'restart': inst.restart().catch((e) => inst.info(e.message)); break;
    case 'kill': inst.kill(); break;
    default: throw new HttpError(400, 'Acción inválida');
  }
  db.audit(uid(ctx), `server.${action}`, { server: inst.id });
  ok(ctx.res, { state: inst.state });
});

r.post('/api/servers/:id/command', async (ctx) => {
  const inst = serverFor(ctx);
  const { command } = await readJson(ctx.req);
  inst.command(command, uid(ctx));
  ok(ctx.res);
});

r.get('/api/servers/:id/console', (ctx) => {
  const inst = serverFor(ctx);
  const n = Math.min(1500, Number(ctx.query.get('lines')) || 300);
  ok(ctx.res, { lines: inst.lines.slice(-n), state: inst.state });
});

r.get('/api/servers/:id/stats', async (ctx) => {
  const inst = serverFor(ctx);
  if (!inst._diskAt || Date.now() - inst._diskAt > 30000) { inst._diskAt = Date.now(); await inst.refreshDisk().catch(() => {}); }
  ok(ctx.res, { stats: inst.publicStats(), history: inst.history });
});

r.post('/api/servers/:id/install', async (ctx) => {
  const inst = serverFor(ctx);
  const b = await readJson(ctx.req);
  if (b.acceptEula) { inst.record.eula = true; db.save(); }
  inst.install({ acceptEula: !!b.acceptEula, force: !!b.force }).catch(() => {});
  db.audit(uid(ctx), 'server.install', { server: inst.id });
  ok(ctx.res);
});

// ---------------- files ----------------
const qpath = (ctx) => ctx.query.get('path') || '';

r.get('/api/servers/:id/files', (ctx) => {
  const inst = serverFor(ctx);
  ok(ctx.res, { path: qpath(ctx), entries: files.listDir(inst.dir, qpath(ctx)) });
});
r.get('/api/servers/:id/files/content', (ctx) => {
  const inst = serverFor(ctx);
  ok(ctx.res, { content: files.readText(inst.dir, qpath(ctx)) });
});
r.put('/api/servers/:id/files/content', async (ctx) => {
  const inst = serverFor(ctx);
  const b = await readJson(ctx.req);
  files.writeText(inst.dir, b.path, b.content ?? '');
  db.audit(uid(ctx), 'file.write', { server: inst.id, path: String(b.path).slice(0, 200) });
  ok(ctx.res);
});
r.post('/api/servers/:id/files/mkdir', async (ctx) => {
  const inst = serverFor(ctx);
  files.mkdir(inst.dir, (await readJson(ctx.req)).path);
  ok(ctx.res);
});
r.post('/api/servers/:id/files/rename', async (ctx) => {
  const inst = serverFor(ctx);
  const b = await readJson(ctx.req);
  files.rename(inst.dir, b.from, b.to);
  ok(ctx.res);
});
r.post('/api/servers/:id/files/delete', async (ctx) => {
  const inst = serverFor(ctx);
  const b = await readJson(ctx.req);
  for (const p of [].concat(b.paths || [])) files.remove(inst.dir, p);
  db.audit(uid(ctx), 'file.delete', { server: inst.id, count: [].concat(b.paths || []).length });
  ok(ctx.res);
});
r.post('/api/servers/:id/files/extract', async (ctx) => {
  const inst = serverFor(ctx);
  const b = await readJson(ctx.req);
  const p = String(b.path || '');
  let count;
  if (/\.zip$/i.test(p)) count = await extractZip(inst.dir, p);
  else throw new HttpError(400, 'Solo se pueden descomprimir .zip');
  ok(ctx.res, { count });
});
r.put('/api/servers/:id/files/upload', async (ctx) => {
  const inst = serverFor(ctx);
  const dest = files.safeResolve(inst.dir, qpath(ctx));
  const max = getConfig().security.maxUploadMB * 1024 * 1024;
  const len = Number(ctx.req.headers['content-length'] || 0);
  if (len > max) throw new HttpError(413, `Archivo demasiado grande (máx ${getConfig().security.maxUploadMB} MB)`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let size = 0;
  ctx.req.on('data', (c) => { size += c.length; if (size > max) ctx.req.destroy(new Error('too big')); });
  await pipeline(ctx.req, fs.createWriteStream(dest + '.upload'));
  fs.renameSync(dest + '.upload', dest);
  db.audit(uid(ctx), 'file.upload', { server: inst.id, path: qpath(ctx).slice(0, 200), size });
  ok(ctx.res, { size });
});
r.get('/api/servers/:id/files/download', (ctx) => {
  const inst = serverFor(ctx);
  const file = files.safeResolve(inst.dir, qpath(ctx));
  const st = fs.statSync(file);
  if (!st.isFile()) throw new HttpError(400, 'No es un archivo');
  ctx.res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': st.size,
    'Content-Disposition': `attachment; filename="${path.basename(file).replace(/"/g, '')}"`,
  });
  fs.createReadStream(file).pipe(ctx.res);
});

// ---------------- properties & players ----------------
r.get('/api/servers/:id/properties', (ctx) => {
  const inst = serverFor(ctx);
  ok(ctx.res, { values: inst.properties(), fields: PROPERTY_FIELDS });
});
r.put('/api/servers/:id/properties', async (ctx) => {
  const inst = serverFor(ctx);
  const { values } = await readJson(ctx.req);
  const clean = {};
  for (const [k, v] of Object.entries(values || {})) {
    if (!/^[\w.-]{1,64}$/.test(k) || ['server-port', 'query.port', 'rcon.password'].includes(k)) continue;
    clean[k] = String(v).replace(/[\r\n]/g, ' ').slice(0, 512);
  }
  writePropertiesFile(path.join(inst.dir, 'server.properties'), clean);
  db.audit(uid(ctx), 'server.properties', { server: inst.id });
  ok(ctx.res, { restartRequired: inst.running });
});

const readJsonFile = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return []; } };

r.get('/api/servers/:id/players', (ctx) => {
  const inst = serverFor(ctx);
  ok(ctx.res, {
    online: inst.stats.playerList || [],
    recent: inst.recentPlayers || [],
    count: inst.stats.players,
    max: inst.stats.maxPlayers,
    ops: readJsonFile(path.join(inst.dir, 'ops.json')).map((p) => p.name),
    whitelist: readJsonFile(path.join(inst.dir, 'whitelist.json')).map((p) => p.name),
    banned: readJsonFile(path.join(inst.dir, 'banned-players.json')).map((p) => ({ name: p.name, reason: p.reason })),
  });
});
r.post('/api/servers/:id/players', async (ctx) => {
  const inst = serverFor(ctx);
  const { action, player, reason } = await readJson(ctx.req);
  if (!/^\w{1,16}$/.test(String(player || ''))) throw new HttpError(400, 'Nombre de jugador inválido');
  const map = {
    op: `op ${player}`, deop: `deop ${player}`, kick: `kick ${player} ${reason || ''}`, ban: `ban ${player} ${reason || ''}`,
    pardon: `pardon ${player}`, 'whitelist-add': `whitelist add ${player}`, 'whitelist-remove': `whitelist remove ${player}`,
  };
  if (!map[action]) throw new HttpError(400, 'Acción inválida');
  inst.command(map[action].replace(/[\r\n]/g, ' ').trim(), uid(ctx));
  ok(ctx.res);
});

// ---------------- backups ----------------
r.get('/api/servers/:id/backups', (ctx) => {
  const inst = serverFor(ctx);
  ok(ctx.res, { backups: inst.listBackups(), limit: inst.record.backupLimit || 10, task: inst.task });
});
r.post('/api/servers/:id/backups', async (ctx) => {
  const inst = serverFor(ctx);
  const { label } = await readJson(ctx.req);
  const b = await inst.createBackup(label);
  db.audit(uid(ctx), 'backup.create', { server: inst.id, name: b.name });
  ok(ctx.res, { backup: b });
});
r.post('/api/servers/:id/backups/:name/restore', async (ctx) => {
  const inst = serverFor(ctx);
  await inst.restoreBackup(ctx.params.name);
  db.audit(uid(ctx), 'backup.restore', { server: inst.id, name: ctx.params.name });
  ok(ctx.res);
});
r.delete('/api/servers/:id/backups/:name', (ctx) => {
  const inst = serverFor(ctx);
  inst.deleteBackup(ctx.params.name);
  db.audit(uid(ctx), 'backup.delete', { server: inst.id, name: ctx.params.name });
  ok(ctx.res);
});
r.get('/api/servers/:id/backups/:name/download', (ctx) => {
  const inst = serverFor(ctx);
  const file = inst.backupPath(ctx.params.name);
  const st = fs.statSync(file);
  ctx.res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': st.size, 'Content-Disposition': `attachment; filename="${inst.record.name.replace(/[^\w-]/g, '_')}-${ctx.params.name}"` });
  fs.createReadStream(file).pipe(ctx.res);
});

// ---------------- schedules ----------------
r.get('/api/servers/:id/schedules', (ctx) => ok(ctx.res, { schedules: serverFor(ctx).record.schedules || [] }));
r.post('/api/servers/:id/schedules', async (ctx) => {
  const inst = serverFor(ctx);
  ok(ctx.res, { schedule: manager.addSchedule(inst.id, await readJson(ctx.req)) });
});
r.patch('/api/servers/:id/schedules/:sid', async (ctx) => {
  const inst = serverFor(ctx);
  ok(ctx.res, { schedule: manager.updateSchedule(inst.id, ctx.params.sid, await readJson(ctx.req)) });
});
r.delete('/api/servers/:id/schedules/:sid', (ctx) => {
  const inst = serverFor(ctx);
  manager.deleteSchedule(inst.id, ctx.params.sid);
  ok(ctx.res);
});
r.post('/api/servers/:id/schedules/:sid/run', async (ctx) => {
  const inst = serverFor(ctx);
  const s = (inst.record.schedules || []).find((x) => x.id === ctx.params.sid);
  if (!s) throw new HttpError(404, 'Tarea no encontrada');
  await manager.runSchedule(inst.id, { ...s, onlyWhenOnline: false });
  ok(ctx.res);
});

// ---------------- plugins / mods ----------------
r.get('/api/servers/:id/plugins', (ctx) => {
  const inst = serverFor(ctx);
  const folder = modrinth.contentFolder(inst.record.software);
  const dir = path.join(inst.dir, folder);
  const list = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => /\.jar(\.disabled)?$/.test(f)).map((f) => ({ file: f, enabled: !f.endsWith('.disabled'), size: fs.statSync(path.join(dir, f)).size }))
    : [];
  ok(ctx.res, { folder, plugins: list, sources: pluginSources.sourcesFor(inst.record.software), supported: pluginSources.sourcesFor(inst.record.software).length > 0 });
});
r.get('/api/servers/:id/plugins/search', async (ctx) => {
  const inst = serverFor(ctx);
  const sw = inst.record.software;
  const source = pluginSources.getSource(ctx.query.get('source') || 'modrinth', sw);
  try {
    ok(ctx.res, await source.search({ query: ctx.query.get('q') || '', software: sw, version: inst.record.version, offset: Number(ctx.query.get('offset')) || 0 }));
  } catch (e) { throw new HttpError(502, e.message); }
});
r.post('/api/servers/:id/plugins/install', async (ctx) => {
  const inst = serverFor(ctx);
  const { projectId, source: sourceId } = await readJson(ctx.req);
  if (!/^[\w./-]{1,96}$/.test(String(projectId || '')) || String(projectId).includes('..')) throw new HttpError(400, 'Proyecto inválido');
  const source = pluginSources.getSource(sourceId || 'modrinth', inst.record.software);
  let result;
  try {
    result = await source.install({ projectId, software: inst.record.software, version: inst.record.version, dir: inst.dir });
  } catch (e) { throw new HttpError(e.status || 502, e.message); }
  inst.info(`Instalado ${result.file} (${result.version || 'última'}) desde ${source.name}. Reinicia para cargarlo.`);
  db.audit(uid(ctx), 'plugin.install', { server: inst.id, file: result.file, source: sourceId || 'modrinth' });
  ok(ctx.res, result);
});
r.post('/api/servers/:id/plugins/delete', async (ctx) => {
  const inst = serverFor(ctx);
  const { file } = await readJson(ctx.req);
  const folder = modrinth.contentFolder(inst.record.software);
  if (!/^[^/\\]+\.jar(\.disabled)?$/.test(String(file))) throw new HttpError(400, 'Archivo inválido');
  files.remove(inst.dir, `${folder}/${file}`);
  db.audit(uid(ctx), 'plugin.delete', { server: inst.id, file });
  ok(ctx.res);
});
r.post('/api/servers/:id/plugins/toggle', async (ctx) => {
  const inst = serverFor(ctx);
  const { file } = await readJson(ctx.req);
  const folder = modrinth.contentFolder(inst.record.software);
  if (!/^[^/\\]+\.jar(\.disabled)?$/.test(String(file))) throw new HttpError(400, 'Archivo inválido');
  const to = file.endsWith('.disabled') ? file.slice(0, -9) : file + '.disabled';
  files.rename(inst.dir, `${folder}/${file}`, `${folder}/${to}`);
  ok(ctx.res, { file: to });
});

// ---------------- network: tunnel & domain ----------------
r.get('/api/servers/:id/network', (ctx) => {
  const inst = serverFor(ctx);
  const rec = inst.record;
  const cfg = getConfig();
  ok(ctx.res, {
    port: rec.port,
    local: localAddresses().map((a) => `${a.address}:${rec.port}`),
    tunnel: { ...(rec.tunnel || {}), token: rec.tunnel?.token ? '••••••••' : '' },
    tunnelState: inst.tunnelState,
    defaultRelay: cfg.relay.host ? { host: cfg.relay.host, hasToken: !!cfg.relay.token } : null,
    domain: rec.domain,
    cloudflare: !!cfg.cloudflare.apiToken,
  });
});

r.put('/api/servers/:id/tunnel', async (ctx) => {
  const inst = serverFor(ctx);
  const b = await readJson(ctx.req);
  if (b.useDefaultRelay) {
    const cfg = getConfig();
    if (!cfg.relay.host || !cfg.relay.token) throw new HttpError(400, 'No hay un relay por defecto configurado');
    b.relay = cfg.relay.host; b.token = cfg.relay.token;
  }
  const t = manager.setTunnel(inst.id, b);
  db.audit(uid(ctx), 'tunnel.update', { server: inst.id, enabled: t.enabled });
  ok(ctx.res, { tunnel: { ...t, token: t.token ? '••••••••' : '' } });
});

r.put('/api/servers/:id/domain', async (ctx) => {
  const inst = serverFor(ctx);
  const rec = inst.record;
  const b = await readJson(ctx.req);
  const hostname = String(b.hostname || '').trim().toLowerCase();
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(hostname)) throw new HttpError(400, 'Dominio inválido');
  let target = String(b.target || '').trim();
  const port = rec.tunnel?.enabled ? Number(rec.tunnel.remotePort || rec.port) : rec.port;
  if (!target && rec.tunnel?.enabled) target = rec.tunnel.relay.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (!target) throw new HttpError(400, 'Indica la IP o host de destino (recomendado: tu relay)');
  if (!/^[\w.:-]{1,253}$/.test(target)) throw new HttpError(400, 'Destino inválido');
  const domain = { hostname, target, port, provider: b.provider === 'cloudflare' ? 'cloudflare' : 'manual', records: [], updatedAt: new Date().toISOString() };
  if (domain.provider === 'cloudflare') {
    const token = getConfig().cloudflare.apiToken;
    if (!token) throw new HttpError(400, 'Configura tu token de Cloudflare en Ajustes');
    try {
      const res = await cloudflare.configureMinecraftDomain(token, { hostname, target, port });
      domain.zone = res.zone;
      domain.records = res.records;
    } catch (e) { throw new HttpError(502, e.message); }
  }
  domain.manual = cloudflare.manualRecords({ hostname, target, port });
  rec.domain = domain;
  db.save();
  db.audit(uid(ctx), 'domain.update', { server: inst.id, hostname });
  ok(ctx.res, { domain });
});

r.delete('/api/servers/:id/domain', async (ctx) => {
  const inst = serverFor(ctx);
  const d = inst.record.domain;
  if (d?.provider === 'cloudflare' && d.records?.length && getConfig().cloudflare.apiToken) {
    await cloudflare.removeRecords(getConfig().cloudflare.apiToken, d.zone, d.records.map((x) => x.id)).catch(() => {});
  }
  inst.record.domain = null;
  db.save();
  ok(ctx.res);
});

// ---------------- sub-users (share a server with other panel users) ----------------
r.get('/api/servers/:id/subusers', (ctx) => {
  const inst = serverFor(ctx);
  const ids = inst.record.subusers || [];
  ok(ctx.res, { subusers: db.users.filter((u) => ids.includes(u.id)).map((u) => ({ id: u.id, username: u.username })) });
});
r.post('/api/servers/:id/subusers', async (ctx) => {
  const inst = serverFor(ctx);
  if (!isOwner(ctx.user, inst.record)) throw new HttpError(403, 'Solo el dueño puede compartir el servidor');
  const { username } = await readJson(ctx.req);
  const u = db.users.find((x) => x.username.toLowerCase() === String(username || '').toLowerCase());
  if (!u) throw new HttpError(404, 'Ese usuario no existe en el panel');
  if (u.id === inst.record.ownerId) throw new HttpError(400, 'Es el dueño del servidor');
  inst.record.subusers = [...new Set([...(inst.record.subusers || []), u.id])];
  db.save();
  db.audit(uid(ctx), 'subuser.add', { server: inst.id, user: u.username });
  ok(ctx.res);
});
r.delete('/api/servers/:id/subusers/:uid', (ctx) => {
  const inst = serverFor(ctx);
  if (!isOwner(ctx.user, inst.record)) throw new HttpError(403, 'Solo el dueño puede quitar acceso');
  inst.record.subusers = (inst.record.subusers || []).filter((x) => x !== ctx.params.uid);
  db.save();
  ok(ctx.res);
});
