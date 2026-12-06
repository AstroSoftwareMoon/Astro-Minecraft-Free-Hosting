// Minimal 5-field cron parser: "m h dom mon dow" with *, lists, ranges and steps.
const RANGES = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]];
const ALIASES = {
  '@hourly': '0 * * * *',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@weekly': '0 0 * * 0',
  '@monthly': '0 0 1 * *',
};

function parseField(field, [min, max]) {
  const set = new Set();
  for (const part of field.split(',')) {
    const [rangePart, stepPart] = part.split('/');
    const step = stepPart ? parseInt(stepPart, 10) : 1;
    if (!step || step < 1) throw new Error(`Paso inválido: ${part}`);
    let lo, hi;
    if (rangePart === '*') { lo = min; hi = max; }
    else if (rangePart.includes('-')) { [lo, hi] = rangePart.split('-').map((n) => parseInt(n, 10)); }
    else { lo = parseInt(rangePart, 10); hi = stepPart ? max : lo; }
    if ([lo, hi].some((n) => isNaN(n) || n < min || n > max) || lo > hi) throw new Error(`Valor fuera de rango: ${part}`);
    for (let v = lo; v <= hi; v += step) set.add(v === 7 && max === 7 ? 0 : v);
  }
  return set;
}

export function parseCron(expr) {
  const src = ALIASES[String(expr).trim()] || String(expr).trim();
  const parts = src.split(/\s+/);
  if (parts.length !== 5) throw new Error('La expresión cron necesita 5 campos: min hora día mes díaSemana');
  const fields = parts.map((p, i) => parseField(p, i === 4 ? [0, 7] : RANGES[i]));
  return { fields, domStar: parts[2] === '*', dowStar: parts[4] === '*' };
}

export function cronMatches(cron, date = new Date()) {
  const { fields: [m, h, dom, mon, dow], domStar, dowStar } = cron;
  if (!m.has(date.getMinutes()) || !h.has(date.getHours()) || !mon.has(date.getMonth() + 1)) return false;
  const d = dom.has(date.getDate());
  const w = dow.has(date.getDay());
  if (domStar || dowStar) return d && w;
  return d || w; // POSIX: either day field matches
}

export function nextRun(expr, from = new Date()) {
  const cron = parseCron(expr);
  const d = new Date(from);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  for (let i = 0; i < 60 * 24 * 366; i++) {
    if (cronMatches(cron, d)) return d;
    d.setMinutes(d.getMinutes() + 1);
  }
  return null;
}
