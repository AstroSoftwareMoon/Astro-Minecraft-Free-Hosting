// HTTP/WebSocket client used by the CLI to talk to a local or remote Astro daemon.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PATHS } from '../config.js';

export const REMOTE_FILE = path.join(os.homedir(), '.astro-cli.json');

export function readRemote() {
  try { return JSON.parse(fs.readFileSync(REMOTE_FILE, 'utf8')); } catch { return null; }
}

export function target() {
  if (process.env.ASTRO_URL && process.env.ASTRO_TOKEN) return { url: process.env.ASTRO_URL.replace(/\/$/, ''), token: process.env.ASTRO_TOKEN, remote: true };
  const remote = readRemote();
  if (remote?.url && remote?.token && !process.env.ASTRO_LOCAL) return { ...remote, remote: true };
  try {
    const local = JSON.parse(fs.readFileSync(PATHS.cliToken, 'utf8'));
    return { url: `http://127.0.0.1:${local.port}`, token: local.token, remote: false, pid: local.pid };
  } catch (e) {
    if (e.code === 'EACCES') throw new Error(`Sin permiso para leer ${PATHS.cliToken}. Ejecuta con sudo.`);
    return null;
  }
}

export class ApiError extends Error {}

export async function call(method, url, body, { raw = false } = {}) {
  const t = target();
  if (!t) throw new ApiError('El daemon de Astro no está en marcha. Inícialo con: astro start   (o: sudo systemctl start astro)');
  let res;
  try {
    res = await fetch(t.url + url, {
      method,
      headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : (Buffer.isBuffer(body) || body instanceof ReadableStream ? body : JSON.stringify(body)),
      duplex: 'half',
    });
  } catch (e) {
    throw new ApiError(`No se pudo conectar con ${t.url} (${e.cause?.code || e.message}). ¿Está el daemon encendido?`);
  }
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `HTTP ${res.status}`);
  return data;
}

export const get = (u) => call('GET', u);
export const post = (u, b = {}) => call('POST', u, b);
export const put = (u, b = {}) => call('PUT', u, b);
export const patch = (u, b = {}) => call('PATCH', u, b);
export const del = (u, b) => call('DELETE', u, b);

/** Resolve a server by id, name or unique prefix. */
export async function resolveServer(ref) {
  if (!ref) throw new ApiError('Indica el servidor (id o nombre). Lista: astro ls');
  const { servers } = await get('/api/servers');
  const q = String(ref).toLowerCase();
  const exact = servers.find((s) => s.id === q || s.name.toLowerCase() === q);
  if (exact) return exact;
  const partial = servers.filter((s) => s.id.startsWith(q) || s.name.toLowerCase().startsWith(q));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) throw new ApiError(`"${ref}" es ambiguo: ${partial.map((s) => s.name).join(', ')}`);
  throw new ApiError(`No existe el servidor "${ref}"`);
}
