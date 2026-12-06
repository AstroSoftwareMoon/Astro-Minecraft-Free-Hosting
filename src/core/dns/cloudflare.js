// Cloudflare DNS automation: creates A + SRV records so players join with "play.yourdomain.com".
// Minecraft TCP can't go through Cloudflare's orange-cloud proxy, so records are DNS-only and should
// point at your Astro Relay (VPS) — never at your home IP.
import { USER_AGENT } from '../software.js';

const API = 'https://api.cloudflare.com/client/v4';

async function cf(token, method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.success) {
    const msg = (json.errors || []).map((e) => e.message).join('; ') || `HTTP ${res.status}`;
    throw new Error(`Cloudflare: ${msg}`);
  }
  return json.result;
}

export async function verifyToken(token) {
  return cf(token, 'GET', '/user/tokens/verify');
}

export async function findZone(token, hostname) {
  const parts = hostname.toLowerCase().split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const candidate = parts.slice(i).join('.');
    const zones = await cf(token, 'GET', `/zones?name=${encodeURIComponent(candidate)}`);
    if (zones.length) return zones[0];
  }
  throw new Error(`No se encontró la zona de ${hostname} en tu cuenta de Cloudflare`);
}

async function upsert(token, zoneId, record) {
  const existing = await cf(token, 'GET', `/zones/${zoneId}/dns_records?type=${record.type}&name=${encodeURIComponent(record.name)}`);
  if (existing.length) return cf(token, 'PUT', `/zones/${zoneId}/dns_records/${existing[0].id}`, record);
  return cf(token, 'POST', `/zones/${zoneId}/dns_records`, record);
}

/**
 * Point `hostname` at `target` (IP or hostname) and add an SRV record for a non-default port.
 * Returns the created record ids.
 */
export async function configureMinecraftDomain(token, { hostname, target, port }) {
  hostname = hostname.toLowerCase().replace(/\.$/, '');
  const zone = await findZone(token, hostname);
  const isIp = /^[\d.]+$/.test(target) || target.includes(':');
  const records = [];
  let srvTarget = hostname;
  if (isIp) {
    const type = target.includes(':') ? 'AAAA' : 'A';
    records.push(await upsert(token, zone.id, { type, name: hostname, content: target, ttl: 1, proxied: false, comment: 'Astro Hosting' }));
  } else if (target.toLowerCase() !== hostname) {
    records.push(await upsert(token, zone.id, { type: 'CNAME', name: hostname, content: target, ttl: 1, proxied: false, comment: 'Astro Hosting' }));
  }
  if (Number(port) !== 25565) {
    records.push(await upsert(token, zone.id, {
      type: 'SRV',
      name: `_minecraft._tcp.${hostname}`,
      data: { priority: 0, weight: 5, port: Number(port), target: srvTarget },
      ttl: 1,
      comment: 'Astro Hosting',
    }));
  }
  return { zone: zone.name, records: records.map((r) => ({ id: r.id, type: r.type, name: r.name })) };
}

export async function removeRecords(token, zoneName, ids = []) {
  const zone = await findZone(token, zoneName);
  for (const id of ids) {
    try { await cf(token, 'DELETE', `/zones/${zone.id}/dns_records/${id}`); } catch { /* already gone */ }
  }
}

/** Records the user should create by hand (any DNS provider). */
export function manualRecords({ hostname, target, port }) {
  const isIp = /^[\d.]+$/.test(target) || String(target).includes(':');
  const out = [];
  if (isIp) out.push({ type: String(target).includes(':') ? 'AAAA' : 'A', name: hostname, value: target, note: 'Proxy desactivado (nube gris)' });
  else out.push({ type: 'CNAME', name: hostname, value: target, note: 'Proxy desactivado (nube gris)' });
  if (Number(port) !== 25565) out.push({ type: 'SRV', name: `_minecraft._tcp.${hostname}`, value: `0 5 ${port} ${hostname}`, note: 'prioridad 0 · peso 5' });
  return out;
}
