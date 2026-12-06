// One-click plugin/mod installer with three sources: Modrinth, Hangar (PaperMC) and SpigotMC (via Spiget).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as modrinth from './modrinth.js';
import { USER_AGENT } from './software.js';

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`${new URL(url).host} respondió HTTP ${res.status}`);
  return res.json();
}

async function downloadTo(url, folder, filename, sha = null) {
  fs.mkdirSync(folder, { recursive: true });
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Descarga fallida (HTTP ${res.status})`);
  const type = res.headers.get('content-type') || '';
  if (type.includes('text/html')) throw new Error('Este plugin se descarga desde una web externa; instálalo a mano en Archivos');
  const name = path.basename(filename).replace(/[^\w.+-]/g, '_').replace(/(\.jar)?$/, '.jar');
  const dest = path.join(folder, name);
  const hash = sha ? crypto.createHash(sha.algo) : null;
  const body = Readable.fromWeb(res.body);
  if (hash) body.on('data', (c) => hash.update(c));
  await pipeline(body, fs.createWriteStream(dest + '.part'));
  if (hash && hash.digest('hex') !== sha.value) {
    fs.rmSync(dest + '.part', { force: true });
    throw new Error('Checksum incorrecto, descarga cancelada');
  }
  fs.renameSync(dest + '.part', dest);
  return name;
}

export const SOURCES = {
  modrinth: {
    name: 'Modrinth',
    supports: (sw) => modrinth.loadersFor(sw).length > 0,
    search: (o) => modrinth.search(o),
    install: (o) => modrinth.install(o),
  },
  hangar: {
    name: 'Hangar',
    supports: (sw) => ['paper', 'purpur', 'folia', 'velocity'].includes(sw),
    platform: (sw) => (sw === 'velocity' ? 'VELOCITY' : 'PAPER'),
    async search({ query = '', software, version, offset = 0, limit = 20 }) {
      const qs = new URLSearchParams({ limit: String(limit), offset: String(offset), platform: this.platform(software), sort: query ? '' : '-downloads' });
      if (query) qs.set('query', query);
      if (version && software !== 'velocity') qs.set('version', version);
      if (!qs.get('sort')) qs.delete('sort');
      const data = await getJson(`https://hangar.papermc.io/api/v1/projects?${qs}`);
      return {
        total: data.pagination?.count ?? data.result.length,
        hits: data.result.map((p) => ({
          id: `${p.namespace.owner}/${p.namespace.slug}`,
          slug: p.namespace.slug,
          title: p.name,
          description: p.description,
          author: p.namespace.owner,
          downloads: p.stats?.downloads ?? 0,
          icon: p.avatarUrl,
          categories: [p.category].filter(Boolean),
        })),
      };
    },
    async install({ projectId, software, version, dir }) {
      const slug = String(projectId).split('/').pop();
      const platform = this.platform(software);
      const qs = new URLSearchParams({ limit: '10', offset: '0', platform });
      if (version && software !== 'velocity') qs.set('platformVersion', version);
      const data = await getJson(`https://hangar.papermc.io/api/v1/projects/${encodeURIComponent(slug)}/versions?${qs}`);
      const v = data.result.find((x) => x.channel?.name === 'Release') || data.result[0];
      if (!v) throw new Error('No hay una versión compatible con tu servidor');
      const dl = v.downloads?.[platform];
      const url = dl?.downloadUrl || dl?.externalUrl;
      if (!url) throw new Error('Este plugin no tiene descarga directa');
      const folder = path.join(dir, 'plugins');
      const name = await downloadTo(url, folder, dl.fileInfo?.name || `${slug}-${v.name}.jar`, dl.fileInfo?.sha256Hash ? { algo: 'sha256', value: dl.fileInfo.sha256Hash } : null);
      return { file: `plugins/${name}`, version: v.name, name: slug };
    },
  },
  spigot: {
    name: 'SpigotMC',
    supports: (sw) => ['paper', 'purpur'].includes(sw),
    async search({ query = '', offset = 0, limit = 20 }) {
      const page = Math.floor(offset / limit) + 1;
      const fields = 'id,name,tag,downloads,icon,author,external,premium';
      const url = query
        ? `https://api.spiget.org/v2/search/resources/${encodeURIComponent(query)}?field=name&size=${limit}&page=${page}&sort=-downloads&fields=${fields}`
        : `https://api.spiget.org/v2/resources/free?size=${limit}&page=${page}&sort=-downloads&fields=${fields}`;
      const data = await getJson(url);
      return {
        total: data.length < limit ? offset + data.length : offset + data.length + 1,
        hits: data.filter((p) => !p.premium).map((p) => ({
          id: String(p.id),
          slug: String(p.id),
          title: p.name,
          description: p.tag,
          author: p.author?.id ? `#${p.author.id}` : '',
          downloads: p.downloads,
          icon: p.icon?.url ? `https://www.spigotmc.org/${p.icon.url}` : null,
          external: !!p.external,
          categories: [],
        })),
      };
    },
    async install({ projectId, dir }) {
      if (!/^\d+$/.test(String(projectId))) throw new Error('ID de recurso inválido');
      const info = await getJson(`https://api.spiget.org/v2/resources/${projectId}`);
      if (info.premium) throw new Error('Plugin de pago: cómpralo y súbelo manualmente');
      if (info.external) throw new Error('Este plugin se aloja fuera de SpigotMC; descárgalo desde su web y súbelo en Archivos');
      const name = await downloadTo(`https://api.spiget.org/v2/resources/${projectId}/download`, path.join(dir, 'plugins'), `${info.name}.jar`);
      return { file: `plugins/${name}`, version: info.version?.id ? String(info.version.id) : '', name: info.name };
    },
  },
};

export function sourcesFor(software) {
  return Object.entries(SOURCES).filter(([, s]) => s.supports(software)).map(([id, s]) => ({ id, name: s.name }));
}

export function getSource(id, software) {
  const s = SOURCES[id];
  if (!s || !s.supports(software)) throw Object.assign(new Error('Fuente no disponible para este software'), { status: 400 });
  return s;
}
