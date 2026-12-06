// Astro Hosting — configuration & paths
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
export const VERSION = PKG.version;

/** Where Astro keeps its data (config, database, servers, backups). */
export function resolveHome() {
  if (process.env.ASTRO_HOME) return path.resolve(process.env.ASTRO_HOME);
  if (process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0) {
    return '/var/lib/astro';
  }
  return path.join(os.homedir(), '.astro-hosting');
}

export const HOME = resolveHome();

export const PATHS = {
  home: HOME,
  config: path.join(HOME, 'config.json'),
  db: path.join(HOME, 'db.json'),
  servers: path.join(HOME, 'servers'),
  backups: path.join(HOME, 'backups'),
  cache: path.join(HOME, 'cache'),
  logs: path.join(HOME, 'logs'),
  cliToken: path.join(HOME, 'cli.token'),
  setupToken: path.join(HOME, 'setup.token'),
  lock: path.join(HOME, 'daemon.pid'),
};

const DEFAULTS = {
  panel: {
    enabled: true,
    host: '0.0.0.0',
    port: 8080,
    publicUrl: '',
    trustProxy: false,
  },
  runtime: 'native', // native | docker
  java: {}, // { "21": "/path/to/java" } — overrides auto-detection
  defaults: {
    memory: 2048,
    portRangeStart: 25565,
    portRangeEnd: 25665,
  },
  security: {
    sessionHours: 72,
    maxUploadMB: 1024,
    allowUserServerCreation: false,
  },
  relay: {
    // Default relay suggested to new servers (optional)
    host: '',
    token: '',
  },
  cloudflare: {
    apiToken: '',
  },
  secret: '',
};

function deepMerge(base, extra) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(extra || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') {
      out[k] = deepMerge(base[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function ensureDirs() {
  for (const p of [PATHS.home, PATHS.servers, PATHS.backups, PATHS.cache, PATHS.logs]) {
    fs.mkdirSync(p, { recursive: true, mode: 0o750 });
  }
}

let current = null;

export function loadConfig() {
  ensureDirs();
  let raw = {};
  if (fs.existsSync(PATHS.config)) {
    try {
      raw = JSON.parse(fs.readFileSync(PATHS.config, 'utf8'));
    } catch (e) {
      throw new Error(`config.json is not valid JSON (${PATHS.config}): ${e.message}`);
    }
  }
  current = deepMerge(DEFAULTS, raw);
  if (process.env.ASTRO_PORT) current.panel.port = Number(process.env.ASTRO_PORT);
  if (process.env.ASTRO_HOST) current.panel.host = process.env.ASTRO_HOST;
  if (process.env.ASTRO_RUNTIME) current.runtime = process.env.ASTRO_RUNTIME;
  if (!current.secret) {
    current.secret = crypto.randomBytes(48).toString('base64url');
    saveConfig(current);
  }
  return current;
}

export function getConfig() {
  return current || loadConfig();
}

export function saveConfig(cfg = current) {
  ensureDirs();
  const tmp = PATHS.config + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, PATHS.config);
  current = cfg;
  return cfg;
}

export function updateConfig(patch) {
  const cfg = deepMerge(getConfig(), patch);
  return saveConfig(cfg);
}
