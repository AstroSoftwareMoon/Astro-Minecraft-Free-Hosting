// Detects installed Java runtimes and picks the right one for each Minecraft version.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getConfig } from '../config.js';

const run = promisify(execFile);
const isWin = process.platform === 'win32';
const exe = isWin ? 'java.exe' : 'java';

function candidateDirs() {
  const dirs = [];
  if (isWin) {
    for (const base of ['C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Java', 'C:\\Program Files\\Microsoft', 'C:\\Program Files\\Zulu', 'C:\\Program Files\\BellSoft']) {
      try { for (const d of fs.readdirSync(base)) dirs.push(path.join(base, d, 'bin')); } catch { /* none */ }
    }
  } else if (process.platform === 'darwin') {
    const base = '/Library/Java/JavaVirtualMachines';
    try { for (const d of fs.readdirSync(base)) dirs.push(path.join(base, d, 'Contents', 'Home', 'bin')); } catch { /* none */ }
    dirs.push('/opt/homebrew/opt/openjdk/bin', '/usr/local/opt/openjdk/bin');
  } else {
    for (const base of ['/usr/lib/jvm', '/opt/java', '/usr/java']) {
      try { for (const d of fs.readdirSync(base)) dirs.push(path.join(base, d, 'bin')); } catch { /* none */ }
    }
  }
  if (process.env.JAVA_HOME) dirs.unshift(path.join(process.env.JAVA_HOME, 'bin'));
  for (const p of (process.env.PATH || '').split(path.delimiter)) if (p) dirs.push(p);
  return dirs;
}

async function probe(bin) {
  try {
    const { stderr, stdout } = await run(bin, ['-version'], { timeout: 8000, env: { ...process.env, JAVA_TOOL_OPTIONS: '', _JAVA_OPTIONS: '' } });
    const out = `${stderr}\n${stdout}`;
    const m = out.match(/version "(\d+)(?:\.(\d+))?[^"]*"/);
    if (!m) return null;
    let major = Number(m[1]);
    if (major === 1) major = Number(m[2]); // 1.8 -> 8
    const vendor = (out.split('\n').find((l) => /Runtime Environment/.test(l)) || '').replace(/\(build.*$/, '').trim();
    return { major, path: bin, vendor };
  } catch {
    return null;
  }
}

let cache = null;
export async function detectJava(force = false) {
  if (cache && !force) return cache;
  const seen = new Set();
  const found = [];
  const cfgJava = getConfig().java || {};
  for (const [major, p] of Object.entries(cfgJava)) {
    const info = await probe(p);
    if (info) { found.push({ ...info, configured: true, major: Number(major) || info.major }); seen.add(fs.realpathSync.native?.(p) || p); }
  }
  for (const dir of candidateDirs()) {
    const bin = path.join(dir, exe);
    if (!fs.existsSync(bin)) continue;
    let real = bin;
    try { real = fs.realpathSync(bin); } catch { /* keep */ }
    if (seen.has(real)) continue;
    seen.add(real);
    const info = await probe(bin);
    if (info && !found.some((f) => f.major === info.major)) found.push(info);
  }
  found.sort((a, b) => a.major - b.major);
  cache = found;
  return found;
}

/** Choose the java binary for a required major version. */
export async function pickJava(required, preferredPath) {
  if (preferredPath) return { path: preferredPath, major: required };
  const list = await detectJava();
  if (!list.length) return null;
  // Smallest installed version >= required (old MC versions break on very new Java)
  const ok = list.filter((j) => j.major >= required);
  if (ok.length) return ok[0];
  return null;
}
