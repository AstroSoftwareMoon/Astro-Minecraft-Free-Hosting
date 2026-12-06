// Archives: tar.gz backups (via system tar, present on Linux/macOS/Windows 10+) and a
// pure-JS zip extractor so users can upload worlds/modpacks as .zip.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { safeResolve } from './files.js';

function runTar(args, cwd) {
  return new Promise((resolve, reject) => {
    const p = spawn('tar', args, { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => reject(new Error(`tar no disponible: ${e.message}`)));
    p.on('close', (code) => {
      // GNU tar exits 1 when files changed while reading (live server) — still a valid archive.
      if (code === 0 || code === 1) resolve();
      else reject(new Error(err.trim() || `tar terminó con código ${code}`));
    });
  });
}

export async function createTarGz(srcDir, destFile, exclude = []) {
  fs.mkdirSync(path.dirname(destFile), { recursive: true });
  const args = ['-czf', destFile];
  for (const e of exclude) args.push(`--exclude=${e}`);
  args.push('.');
  await runTar(args, srcDir);
  return fs.statSync(destFile).size;
}

export async function extractTarGz(file, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  await runTar(['-xzf', file], destDir);
}

/** Extract a .zip file inside `root` (path traversal-safe). Supports stored + deflate. */
export async function extractZip(root, zipRel, destRel) {
  const zipPath = safeResolve(root, zipRel);
  const destBase = safeResolve(root, destRel ?? path.posix.dirname(String(zipRel).replace(/\\/g, '/')));
  const buf = await fs.promises.readFile(zipPath);
  // Find End Of Central Directory
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('No es un ZIP válido');
  const count = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  let extracted = 0;
  const rootRel = path.relative(root, destBase);
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) throw new Error('ZIP corrupto');
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOff = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    ptr += 46 + nameLen + extraLen + commentLen;
    const target = safeResolve(root, path.posix.join(rootRel.split(path.sep).join('/'), name));
    if (name.endsWith('/')) { fs.mkdirSync(target, { recursive: true }); continue; }
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(dataStart, dataStart + compSize);
    let out;
    if (method === 0) out = data;
    else if (method === 8) out = zlib.inflateRawSync(data);
    else throw new Error(`Compresión ZIP no soportada (método ${method}) en ${name}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, out);
    extracted++;
  }
  return extracted;
}
