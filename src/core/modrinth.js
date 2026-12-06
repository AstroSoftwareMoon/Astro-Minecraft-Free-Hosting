// Modrinth integration: search & one-click install of plugins and mods.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import crypto from 'node:crypto';
import { USER_AGENT } from './software.js';

const API = 'https://api.modrinth.com/v2';

async function get(url) {
  const res = await fetch(API + url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Modrinth respondió HTTP ${res.status}`);
  return res.json();
}

/** Loaders accepted for each server software. Paper runs Spigot/Bukkit plugins too. */
export function loadersFor(software) {
  switch (software) {
    case 'paper': return ['paper', 'spigot', 'bukkit'];
    case 'purpur': return ['purpur', 'paper', 'spigot', 'bukkit'];
    case 'folia': return ['folia'];
    case 'fabric': return ['fabric'];
    case 'velocity': return ['velocity'];
    default: return [];
  }
}

export function contentFolder(software) {
  return software === 'fabric' ? 'mods' : 'plugins';
}

export async function search({ query = '', software, version, limit = 20, offset = 0 }) {
  const loaders = loadersFor(software);
  const facets = [];
  if (loaders.length) facets.push(loaders.map((l) => `categories:${l}`));
  if (version && software !== 'velocity') facets.push([`versions:${version}`]);
  facets.push([software === 'fabric' ? 'project_type:mod' : 'project_type:plugin']);
  if (software === 'fabric') facets.push(['server_side:required', 'server_side:optional']);
  const qs = new URLSearchParams({ query, limit: String(limit), offset: String(offset), index: query ? 'relevance' : 'downloads', facets: JSON.stringify(facets) });
  const data = await get(`/search?${qs}`);
  return {
    total: data.total_hits,
    hits: data.hits.map((h) => ({
      id: h.project_id,
      slug: h.slug,
      title: h.title,
      description: h.description,
      author: h.author,
      downloads: h.downloads,
      icon: h.icon_url,
      categories: h.display_categories || h.categories,
    })),
  };
}

export async function install({ projectId, software, version, dir }) {
  const loaders = loadersFor(software);
  const qs = new URLSearchParams();
  if (loaders.length) qs.set('loaders', JSON.stringify(loaders));
  if (version && software !== 'velocity') qs.set('game_versions', JSON.stringify([version]));
  const versions = await get(`/project/${encodeURIComponent(projectId)}/version?${qs}`);
  const v = versions.find((x) => x.version_type === 'release') || versions[0];
  if (!v) throw new Error('No hay una versión compatible con tu servidor');
  const file = v.files.find((f) => f.primary) || v.files[0];
  const folder = path.join(dir, contentFolder(software));
  fs.mkdirSync(folder, { recursive: true });
  const name = path.basename(file.filename).replace(/[^\w.+-]/g, '_');
  const dest = path.join(folder, name);
  const res = await fetch(file.url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok || !res.body) throw new Error(`Descarga fallida (HTTP ${res.status})`);
  const hash = crypto.createHash('sha512');
  const body = Readable.fromWeb(res.body);
  body.on('data', (c) => hash.update(c));
  await pipeline(body, fs.createWriteStream(dest + '.part'));
  if (file.hashes?.sha512 && hash.digest('hex') !== file.hashes.sha512) {
    fs.rmSync(dest + '.part', { force: true });
    throw new Error('Checksum incorrecto, descarga cancelada');
  }
  fs.renameSync(dest + '.part', dest);
  return { file: `${contentFolder(software)}/${name}`, version: v.version_number, name: v.name };
}
