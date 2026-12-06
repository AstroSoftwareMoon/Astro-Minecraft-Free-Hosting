// Syntax-checks every JS file (used by `npm run lint` and CI).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const roots = ['src', 'public/js', 'bin', 'test', 'scripts'];
let n = 0;
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.js')) { execFileSync(process.execPath, ['--check', p], { stdio: 'inherit' }); n++; }
  }
};
for (const r of roots) if (fs.existsSync(r)) walk(r);
console.log(`✔ ${n} archivos sin errores de sintaxis`);
