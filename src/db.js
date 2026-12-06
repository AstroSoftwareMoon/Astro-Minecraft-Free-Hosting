// Tiny crash-safe JSON document store. No native deps, works everywhere.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { PATHS, ensureDirs } from './config.js';

const EMPTY = () => ({
  version: 1,
  users: [],
  apiKeys: [],
  servers: [],
  audit: [],
});

class Store {
  constructor(file) {
    this.file = file;
    this.data = EMPTY();
    this._timer = null;
  }

  load() {
    ensureDirs();
    if (fs.existsSync(this.file)) {
      try {
        this.data = { ...EMPTY(), ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
      } catch {
        // Try the last good backup copy
        const bak = this.file + '.bak';
        if (fs.existsSync(bak)) this.data = { ...EMPTY(), ...JSON.parse(fs.readFileSync(bak, 'utf8')) };
        else throw new Error(`Database is corrupted: ${this.file}`);
      }
    }
    return this;
  }

  /** Persist immediately (atomic write + rolling backup). */
  flush() {
    clearTimeout(this._timer);
    this._timer = null;
    const json = JSON.stringify(this.data, null, 2);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, json, { mode: 0o600 });
    if (fs.existsSync(this.file)) {
      try { fs.copyFileSync(this.file, this.file + '.bak'); } catch { /* ignore */ }
    }
    fs.renameSync(tmp, this.file);
  }

  /** Debounced save — cheap to call often. */
  save() {
    if (this._timer) return;
    this._timer = setTimeout(() => this.flush(), 150);
  }

  get users() { return this.data.users; }
  get servers() { return this.data.servers; }
  get apiKeys() { return this.data.apiKeys; }

  audit(userId, action, details = {}) {
    this.data.audit.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), userId, action, details });
    if (this.data.audit.length > 2000) this.data.audit.length = 2000;
    this.save();
  }
}

export const db = new Store(PATHS.db);

export function shortId(len = 8) {
  return crypto.randomBytes(len).toString('base64url').replace(/[-_]/g, '').slice(0, len).toLowerCase().padEnd(len, '0');
}
