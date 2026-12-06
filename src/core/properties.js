// server.properties parser/serializer that preserves comments and order.
import fs from 'node:fs';

export function parseProperties(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const idx = line.search(/[=:]/);
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim().replace(/\\(.)/g, '$1');
    out[key] = value;
  }
  return out;
}

const escapeValue = (v) => String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n');

export function updatePropertiesText(text, patch) {
  const lines = String(text || '').split(/\r?\n/);
  const done = new Set();
  const result = lines.map((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return raw;
    const idx = line.search(/[=:]/);
    if (idx === -1) return raw;
    const key = line.slice(0, idx).trim();
    if (key in patch) {
      done.add(key);
      return `${key}=${escapeValue(patch[key])}`;
    }
    return raw;
  });
  for (const [k, v] of Object.entries(patch)) if (!done.has(k)) result.push(`${k}=${escapeValue(v)}`);
  while (result.length && result.at(-1) === '') result.pop();
  return result.join('\n') + '\n';
}

export function readPropertiesFile(file) {
  if (!fs.existsSync(file)) return {};
  return parseProperties(fs.readFileSync(file, 'utf8'));
}

export function writePropertiesFile(file, patch) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '#Minecraft server properties (managed by Astro Hosting)\n';
  fs.writeFileSync(file, updatePropertiesText(text, patch));
}

// Friendly metadata for the panel's properties editor
export const PROPERTY_FIELDS = [
  { key: 'motd', type: 'text', group: 'general' },
  { key: 'max-players', type: 'number', group: 'general' },
  { key: 'gamemode', type: 'select', options: ['survival', 'creative', 'adventure', 'spectator'], group: 'game' },
  { key: 'difficulty', type: 'select', options: ['peaceful', 'easy', 'normal', 'hard'], group: 'game' },
  { key: 'hardcore', type: 'bool', group: 'game' },
  { key: 'pvp', type: 'bool', group: 'game' },
  { key: 'allow-flight', type: 'bool', group: 'game' },
  { key: 'spawn-protection', type: 'number', group: 'game' },
  { key: 'view-distance', type: 'number', group: 'performance' },
  { key: 'simulation-distance', type: 'number', group: 'performance' },
  { key: 'online-mode', type: 'bool', group: 'security' },
  { key: 'white-list', type: 'bool', group: 'security' },
  { key: 'enforce-whitelist', type: 'bool', group: 'security' },
  { key: 'enforce-secure-profile', type: 'bool', group: 'security' },
  { key: 'level-name', type: 'text', group: 'world' },
  { key: 'level-seed', type: 'text', group: 'world' },
  { key: 'level-type', type: 'text', group: 'world' },
  { key: 'generate-structures', type: 'bool', group: 'world' },
  { key: 'allow-nether', type: 'bool', group: 'world' },
  { key: 'spawn-monsters', type: 'bool', group: 'world' },
  { key: 'enable-command-block', type: 'bool', group: 'world' },
];
