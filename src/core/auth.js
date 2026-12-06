// Authentication primitives: scrypt passwords, signed sessions, API keys, TOTP 2FA.
import crypto from 'node:crypto';
import { db, shortId } from '../db.js';
import { getConfig } from '../config.js';

// ---------- passwords ----------
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [algo, N, r, p, saltB64, hashB64] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), expected.length, {
      N: Number(N), r: Number(r), p: Number(p),
    });
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'La contraseña debe tener al menos 8 caracteres';
  if (pw.length > 256) return 'Contraseña demasiado larga';
  return null;
}

export function validateUsername(name) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_.-]{3,32}$/.test(name)) {
    return 'Usuario inválido: 3-32 caracteres (letras, números, _ . -)';
  }
  return null;
}

// ---------- signed session tokens ----------
const b64u = (buf) => Buffer.from(buf).toString('base64url');

function sign(data) {
  return crypto.createHmac('sha256', getConfig().secret).update(data).digest('base64url');
}

export function createSession(user) {
  const hours = getConfig().security.sessionHours || 72;
  const payload = { uid: user.id, sv: user.sessionVersion || 0, exp: Date.now() + hours * 3600e3, n: shortId(6) };
  const body = b64u(JSON.stringify(payload));
  return `${body}.${sign(body)}`;
}

export function verifySession(token) {
  if (!token || typeof token !== 'string') return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = sign(body);
  if (expected.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
  if (!payload.exp || payload.exp < Date.now()) return null;
  const user = db.users.find((u) => u.id === payload.uid);
  if (!user || user.disabled) return null;
  if ((user.sessionVersion || 0) !== payload.sv) return null;
  return user;
}

// ---------- API keys (for the CLI / automation) ----------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function createApiKey(userId, name) {
  const secret = 'astro_' + crypto.randomBytes(24).toString('base64url');
  const key = {
    id: shortId(10),
    userId,
    name: String(name || 'CLI').slice(0, 64),
    prefix: secret.slice(0, 12),
    hash: sha256(secret),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  db.apiKeys.push(key);
  db.save();
  return { key, secret };
}

export function verifyApiKey(secret) {
  if (!secret || !secret.startsWith('astro_')) return null;
  const h = sha256(secret);
  const key = db.apiKeys.find((k) => k.hash.length === h.length && crypto.timingSafeEqual(Buffer.from(k.hash), Buffer.from(h)));
  if (!key) return null;
  const user = db.users.find((u) => u.id === key.userId);
  if (!user || user.disabled) return null;
  key.lastUsedAt = new Date().toISOString();
  db.save();
  return user;
}

// Local CLI token: lets `astro` on the same machine talk to the daemon as a system admin.
export const SYSTEM_USER = Object.freeze({ id: 'system', username: 'system', role: 'admin', system: true });

let localToken = null;
export function setLocalToken(t) { localToken = t; }
export function verifyLocalToken(t) {
  if (!localToken || !t || t.length !== localToken.length) return false;
  return crypto.timingSafeEqual(Buffer.from(t), Buffer.from(localToken));
}

// ---------- TOTP (RFC 6238) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const c of clean) {
    value = (value << 5) | B32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

export function totp(secret, time = Date.now(), step = 30, digits = 6) {
  const counter = Math.floor(time / 1000 / step);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(code).padStart(digits, '0');
}

export function verifyTotp(secret, code, window = 1) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return false;
  for (let i = -window; i <= window; i++) {
    const candidate = totp(secret, Date.now() + i * 30000);
    if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(c))) return true;
  }
  return false;
}

// ---------- brute-force protection ----------
const attempts = new Map();
export function rateLimit(key, max = 10, windowMs = 15 * 60e3) {
  const now = Date.now();
  const entry = attempts.get(key) || { count: 0, reset: now + windowMs };
  if (now > entry.reset) { entry.count = 0; entry.reset = now + windowMs; }
  entry.count++;
  attempts.set(key, entry);
  if (attempts.size > 10000) {
    for (const [k, v] of attempts) if (v.reset < now) attempts.delete(k);
  }
  return entry.count <= max;
}
export function resetRateLimit(key) { attempts.delete(key); }

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    email: u.email || '',
    role: u.role,
    totpEnabled: !!u.totpEnabled,
    disabled: !!u.disabled,
    limits: u.limits || null,
    createdAt: u.createdAt,
    lang: u.lang || null,
    system: !!u.system,
  };
}

export function createUser({ username, password, role = 'user', email = '' }) {
  const err = validateUsername(username) || validatePassword(password);
  if (err) throw Object.assign(new Error(err), { status: 400 });
  if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    throw Object.assign(new Error('Ese usuario ya existe'), { status: 409 });
  }
  const user = {
    id: shortId(10),
    username,
    email: String(email || '').slice(0, 120),
    role: role === 'admin' ? 'admin' : 'user',
    passwordHash: hashPassword(password),
    sessionVersion: 0,
    totpEnabled: false,
    totpSecret: null,
    limits: { servers: 3, memory: 8192 },
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);
  db.save();
  return user;
}
