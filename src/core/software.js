// Server software providers: Paper, Purpur, Folia, Fabric, Vanilla, Velocity + custom jars.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PATHS, VERSION } from '../config.js';

export const USER_AGENT = `AstroHosting/${VERSION} (+https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting)`;

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} al consultar ${new URL(url).host}`);
  return res.json();
}

const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.value;
  const value = await fn();
  cache.set(key, { value, exp: Date.now() + ttlMs });
  return value;
}

// Compare Minecraft-like versions ("1.21.4" > "1.9")
export function compareVersions(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => (isNaN(+x) ? x : +x));
  const pb = String(b).split(/[.-]/).map((x) => (isNaN(+x) ? x : +x));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    return String(x).localeCompare(String(y));
  }
  return 0;
}
const sortDesc = (list) => [...new Set(list)].sort((a, b) => compareVersions(b, a));
const isRelease = (v) => /^\d+\.\d+(\.\d+)?$/.test(v);

// ---- PaperMC family (fill v3 API, with v2 fallback) ----
function paperProject(project) {
  return {
    async versions() {
      return cached(`${project}:versions`, 30 * 60e3, async () => {
        try {
          const data = await getJson(`https://fill.papermc.io/v3/projects/${project}`);
          const groups = data.versions || {};
          return sortDesc(Object.values(groups).flat().filter((v) => project === 'velocity' || isRelease(v)));
        } catch {
          const data = await getJson(`https://api.papermc.io/v2/projects/${project}`);
          return sortDesc(data.versions.filter((v) => project === 'velocity' || isRelease(v)));
        }
      });
    },
    async resolve(version) {
      try {
        const build = await getJson(`https://fill.papermc.io/v3/projects/${project}/versions/${encodeURIComponent(version)}/builds/latest`);
        const dl = build.downloads?.['server:default'] || Object.values(build.downloads || {})[0];
        if (!dl?.url) throw new Error('sin descarga');
        return { url: dl.url, filename: dl.name, sha256: dl.checksums?.sha256, build: String(build.id ?? '') };
      } catch {
        const data = await getJson(`https://api.papermc.io/v2/projects/${project}/versions/${encodeURIComponent(version)}/builds`);
        const builds = (data.builds || []).filter((b) => b.channel !== 'experimental');
        const b = builds.at(-1) || data.builds.at(-1);
        if (!b) throw new Error(`No hay builds de ${project} ${version}`);
        const app = b.downloads.application;
        return {
          url: `https://api.papermc.io/v2/projects/${project}/versions/${version}/builds/${b.build}/downloads/${app.name}`,
          filename: app.name,
          sha256: app.sha256,
          build: String(b.build),
        };
      }
    },
  };
}

export const SOFTWARE = {
  paper: {
    name: 'Paper', kind: 'plugins', loader: 'paper', color: '#3b82f6',
    description: 'Rápido, estable y compatible con plugins Bukkit/Spigot. Recomendado.',
    ...paperProject('paper'),
  },
  purpur: {
    name: 'Purpur', kind: 'plugins', loader: 'purpur', color: '#a855f7',
    description: 'Fork de Paper con cientos de opciones extra de configuración.',
    async versions() {
      return cached('purpur:versions', 30 * 60e3, async () => sortDesc((await getJson('https://api.purpurmc.org/v2/purpur')).versions));
    },
    async resolve(version) {
      const info = await getJson(`https://api.purpurmc.org/v2/purpur/${encodeURIComponent(version)}/latest`);
      return {
        url: `https://api.purpurmc.org/v2/purpur/${encodeURIComponent(version)}/latest/download`,
        filename: `purpur-${version}-${info.build}.jar`,
        md5: info.md5,
        build: String(info.build),
      };
    },
  },
  folia: {
    name: 'Folia', kind: 'plugins', loader: 'folia', color: '#22c55e',
    description: 'Paper multihilo por regiones, para servidores muy grandes.',
    ...paperProject('folia'),
  },
  fabric: {
    name: 'Fabric', kind: 'mods', loader: 'fabric', color: '#eab308',
    description: 'Cargador de mods ligero y moderno.',
    async versions() {
      return cached('fabric:versions', 30 * 60e3, async () => {
        const games = await getJson('https://meta.fabricmc.net/v2/versions/game');
        return games.filter((g) => g.stable).map((g) => g.version);
      });
    },
    async resolve(version) {
      const [loaders, installers] = await Promise.all([
        getJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(version)}`),
        getJson('https://meta.fabricmc.net/v2/versions/installer'),
      ]);
      const loader = (loaders.find((l) => l.loader.stable) || loaders[0])?.loader.version;
      const installer = (installers.find((i) => i.stable) || installers[0])?.version;
      if (!loader || !installer) throw new Error(`Fabric no soporta ${version}`);
      return {
        url: `https://meta.fabricmc.net/v2/versions/loader/${version}/${loader}/${installer}/server/jar`,
        filename: `fabric-server-${version}-${loader}.jar`,
        build: loader,
      };
    },
  },
  vanilla: {
    name: 'Vanilla', kind: 'none', loader: 'minecraft', color: '#10b981',
    description: 'El servidor oficial de Mojang, sin modificaciones.',
    async manifest() {
      return cached('vanilla:manifest', 30 * 60e3, () => getJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'));
    },
    async versions() {
      const m = await this.manifest();
      return m.versions.filter((v) => v.type === 'release').map((v) => v.id);
    },
    async resolve(version) {
      const m = await this.manifest();
      const entry = m.versions.find((v) => v.id === version);
      if (!entry) throw new Error(`Versión vanilla desconocida: ${version}`);
      const meta = await getJson(entry.url);
      const server = meta.downloads?.server;
      if (!server) throw new Error(`La versión ${version} no tiene servidor oficial`);
      return { url: server.url, filename: `minecraft_server.${version}.jar`, sha1: server.sha1, build: version };
    },
  },
  velocity: {
    name: 'Velocity', kind: 'proxy', loader: 'velocity', color: '#06b6d4',
    description: 'Proxy moderno para conectar varios servidores (network).',
    ...paperProject('velocity'),
  },
  custom: {
    name: 'Custom JAR', kind: 'custom', loader: null, color: '#64748b',
    description: 'Sube tu propio server.jar (Forge, NeoForge, Spigot, Mohist...).',
    async versions() { return ['custom']; },
    async resolve() { return null; },
  },
};

export function listSoftware() {
  return Object.entries(SOFTWARE).map(([id, s]) => ({ id, name: s.name, kind: s.kind, color: s.color, description: s.description }));
}

/** Download a file verifying its checksum, using a shared cache. */
export async function downloadJar(info, dest, onProgress) {
  const cacheDir = path.join(PATHS.cache, 'jars');
  fs.mkdirSync(cacheDir, { recursive: true });
  const cacheFile = path.join(cacheDir, (info.sha256 || info.sha1 || info.md5 || '') ? `${info.sha256 || info.sha1 || info.md5}.jar` : path.basename(info.filename));
  if (!(info.sha256 || info.sha1 || info.md5) || !fs.existsSync(cacheFile)) {
    const res = await fetch(info.url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`Descarga fallida (HTTP ${res.status})`);
    const total = Number(res.headers.get('content-length')) || 0;
    const tmp = cacheFile + '.part';
    const hashers = { sha256: crypto.createHash('sha256'), sha1: crypto.createHash('sha1'), md5: crypto.createHash('md5') };
    let got = 0, lastReport = 0;
    const body = Readable.fromWeb(res.body);
    body.on('data', (chunk) => {
      got += chunk.length;
      for (const h of Object.values(hashers)) h.update(chunk);
      if (onProgress && Date.now() - lastReport > 400) { lastReport = Date.now(); onProgress(got, total); }
    });
    await pipeline(body, fs.createWriteStream(tmp));
    for (const algo of ['sha256', 'sha1', 'md5']) {
      if (info[algo]) {
        const digest = hashers[algo].digest('hex');
        if (digest.toLowerCase() !== String(info[algo]).toLowerCase()) {
          fs.rmSync(tmp, { force: true });
          throw new Error(`Checksum ${algo} no coincide — descarga corrupta`);
        }
      }
    }
    fs.renameSync(tmp, cacheFile);
    onProgress?.(got, total || got);
  }
  fs.copyFileSync(cacheFile, dest);
  return dest;
}

/** Java version Mojang requires for a given Minecraft version. */
export function requiredJava(mcVersion, software) {
  if (software === 'velocity') return 21;
  const v = String(mcVersion);
  if (!/^\d/.test(v)) return 21;
  if (compareVersions(v, '1.20.5') >= 0) return 21;
  if (compareVersions(v, '1.18') >= 0) return 17;
  if (compareVersions(v, '1.17') >= 0) return 16;
  return 8;
}
