// Sandboxed file manager: every path is resolved inside the server's directory.
import fs from 'node:fs';
import path from 'node:path';

export class PathError extends Error {
  constructor(msg = 'Ruta no permitida') { super(msg); this.status = 400; }
}

/** Resolve a user-provided relative path safely inside `root` (blocks ../ and symlink escapes). */
export function safeResolve(root, rel = '') {
  const cleaned = String(rel).replace(/\\/g, '/').replace(/\0/g, '');
  const target = path.resolve(root, '.' + path.posix.normalize('/' + cleaned));
  const rootReal = fs.realpathSync(root);
  if (target !== root && !target.startsWith(root + path.sep)) throw new PathError();
  // Check the deepest existing ancestor for symlink escapes
  let probe = target;
  while (!fs.existsSync(probe) && probe !== root) probe = path.dirname(probe);
  const real = fs.realpathSync(probe);
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) throw new PathError('Enlace simbólico fuera del servidor');
  return target;
}

const EDITABLE = /\.(txt|log|json|ya?ml|properties|toml|cfg|conf|ini|sh|bat|cmd|ps1|md|js|mcmeta|csv|xml|lang|sk|mcfunction|secret|env)$/i;

export function listDir(root, rel) {
  const dir = safeResolve(root, rel);
  const st = fs.statSync(dir);
  if (!st.isDirectory()) throw new PathError('No es una carpeta');
  return fs.readdirSync(dir, { withFileTypes: true })
    .map((d) => {
      let s = null;
      try { s = fs.statSync(path.join(dir, d.name)); } catch { /* broken link */ }
      return {
        name: d.name,
        dir: d.isDirectory() || (d.isSymbolicLink() && s?.isDirectory()),
        size: s?.size ?? 0,
        mtime: s?.mtimeMs ?? 0,
        editable: !d.isDirectory() && (EDITABLE.test(d.name) || (s?.size ?? 0) < 1024 * 64 && !/\.(jar|zip|gz|dat|mca|png|jpg|db|class|lock)$/i.test(d.name)),
      };
    })
    .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
}

export function readText(root, rel, max = 5 * 1024 * 1024) {
  const file = safeResolve(root, rel);
  const st = fs.statSync(file);
  if (st.isDirectory()) throw new PathError('Es una carpeta');
  if (st.size > max) throw new PathError('Archivo demasiado grande para editar');
  return fs.readFileSync(file, 'utf8');
}

export function writeText(root, rel, content) {
  const file = safeResolve(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, String(content));
}

export function mkdir(root, rel) {
  fs.mkdirSync(safeResolve(root, rel), { recursive: true });
}

export function remove(root, rel) {
  const target = safeResolve(root, rel);
  if (target === path.resolve(root)) throw new PathError('No puedes borrar la raíz');
  fs.rmSync(target, { recursive: true, force: true });
}

export function rename(root, from, to) {
  const a = safeResolve(root, from);
  const b = safeResolve(root, to);
  if (a === path.resolve(root)) throw new PathError();
  fs.mkdirSync(path.dirname(b), { recursive: true });
  fs.renameSync(a, b);
}

export async function dirSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) {
        try { total += (await fs.promises.stat(p)).size; } catch { /* ignore */ }
      }
    }
  }
  return total;
}
