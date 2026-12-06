// UI toolkit: safe HTML templating, icons, toasts, modals, formatters, ANSI → HTML.
import { t } from './i18n.js';

// ---------- safe templating ----------
const RAW = Symbol('raw');
export const raw = (s) => ({ [RAW]: true, value: String(s) });
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function render(v) {
  if (v == null || v === false) return '';
  if (Array.isArray(v)) return v.map(render).join('');
  if (typeof v === 'object' && v[RAW]) return v.value;
  return esc(v);
}
export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return raw(out);
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function mount(el, tpl) { el.innerHTML = tpl.value ?? tpl; return el; }

// ---------- icons (24px stroke icons, original set) ----------
const P = {
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.4 3.5 5.2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.2 4.2-6.5 8-6.5s7 2.3 8 6.5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5Z"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
  fileText: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>',
  puzzle: '<path d="M9 4.5a2 2 0 1 1 4 0V6h3a1 1 0 0 1 1 1v3h1.5a2 2 0 1 1 0 4H17v4a1 1 0 0 1-1 1h-3.5v-1.5a2 2 0 1 0-4 0V19H5a1 1 0 0 1-1-1v-3.5h1.5a2 2 0 1 0 0-4H4V7a1 1 0 0 1 1-1h4Z"/>',
  gamepad: '<rect x="2.5" y="7" width="19" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3M15 11.5h.01M17.5 13.5h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z"/>',
  shield: '<path d="M12 3 5 6v5.5c0 4.4 3 8 7 9.5 4-1.5 7-5.1 7-9.5V6Z"/><path d="m9 12 2 2 4-4"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  play: '<path d="M7 4.5v15l12-7.5Z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  restart: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/>',
  skull: '<path d="M12 3a8 8 0 0 0-5 14.2V20h10v-2.8A8 8 0 0 0 12 3Z"/><circle cx="9" cy="11" r="1.5"/><circle cx="15" cy="11" r="1.5"/><path d="M10 20v-2M14 20v-2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 13.5l5-5 5 5M5 4h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5"/>',
  memory: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 7v10M11 7v10M15 7v10M5 20v-3M19 20v-3"/>',
  disk: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  eye: '<path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z"/><circle cx="12" cy="12" r="3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  zap: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  alert: '<path d="M12 3.5 2.5 20h19Z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  cloud: '<path d="M7 18a4.5 4.5 0 0 1-.7-8.95A6 6 0 0 1 17.8 8.5 4.75 4.75 0 0 1 17.5 18Z"/>',
  router: '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 16.5h.01M11 16.5h.01M16 13V8M12.5 6.5a5 5 0 0 1 7 0M10.5 4a8 8 0 0 1 11 0"/>',
  pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3 4v4.5h4.5M12 8v4l3 2"/>',
  crown: '<path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5Z"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  door: '<path d="M14 3H6v18h8M14 3l5 2v14l-5 2ZM11 12h.01"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/>',
  rocket: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2c.8-.8.8-2.2 0-3s-2.2-.8-3 0Z"/><path d="M9 15 6 12c1-3 3.5-6.5 7.5-8.5C16 2.3 19 2 21 3c1 2 .7 5-.5 7.5C18.5 14.5 15 17 12 18Z"/><circle cx="15" cy="9" r="1.5"/>',
  box: '<path d="M12 3 4 7v10l8 4 8-4V7Z"/><path d="m4 7 8 4 8-4M12 11v10"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4M8.2 13.2l7.6 4"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2Z"/><path d="M4 20a2 2 0 0 0 2 2h13v-4"/>',
  github: '<path d="M9 19c-4.5 1.5-4.5-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6 0C6.8 2.8 5.7 3.1 5.7 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4.3 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>',
  languages: '<path d="M4 5h8M8 3v2M5.5 5c1 3.5 3.5 6 6.5 7.5M10.5 5c-1 4-3.5 7-6.5 8.5"/><path d="m12 21 4.5-10 4.5 10M13.5 17.5h6"/>',
};
export function icon(name, cls = '') {
  return raw(`<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.info}</svg>`);
}

// Software visuals
export const SW = {
  paper: { color: 'linear-gradient(135deg,#60a5fa,#2563eb)', glyph: 'P' },
  purpur: { color: 'linear-gradient(135deg,#c084fc,#7e22ce)', glyph: 'Pu' },
  folia: { color: 'linear-gradient(135deg,#4ade80,#15803d)', glyph: 'F' },
  fabric: { color: 'linear-gradient(135deg,#fde68a,#ca8a04)', glyph: 'Fa' },
  vanilla: { color: 'linear-gradient(135deg,#6ee7b7,#047857)', glyph: 'V' },
  velocity: { color: 'linear-gradient(135deg,#67e8f9,#0e7490)', glyph: 'Ve' },
  custom: { color: 'linear-gradient(135deg,#94a3b8,#334155)', glyph: '⚙' },
};
export const swIcon = (sw, cls = 'sw-icon') => html`<div class="${cls}" style="--accent:${(SW[sw] || SW.custom).color}">${(SW[sw] || SW.custom).glyph}</div>`;

// ---------- formatters ----------
export function bytes(n, d = 1) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(Math.abs(n)) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? d : 0)} ${u[i]}`;
}
export function duration(ms) {
  if (!ms) return '—';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m ${s % 60}s`;
}
export function ago(date) {
  if (!date) return '—';
  const diff = (Date.now() - new Date(date).getTime()) / 1000;
  if (diff < 60) return t('hace un momento');
  if (diff < 3600) return t('hace {n} min', { n: Math.floor(diff / 60) });
  if (diff < 86400) return t('hace {n} h', { n: Math.floor(diff / 3600) });
  return new Date(date).toLocaleDateString();
}
export const num = (n) => new Intl.NumberFormat(undefined, { notation: n > 9999 ? 'compact' : 'standard' }).format(n || 0);

export const STATE_LABEL = () => ({
  online: t('En línea'), offline: t('Apagado'), starting: t('Iniciando'), stopping: t('Apagando'),
  crashed: t('Crasheado'), installing: t('Instalando'),
});
export const statePill = (state) => html`<span class="pill ${state}"><span class="dot"></span>${STATE_LABEL()[state] || state}</span>`;

// ---------- toasts ----------
export function toast(message, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(type === 'ok' ? 'check' : 'alert').value}<span></span>`;
  el.querySelector('span').textContent = message;
  document.getElementById('toasts').append(el);
  setTimeout(() => { el.style.transition = 'opacity .3s, transform .3s'; el.style.opacity = '0'; el.style.transform = 'translateX(20px)'; }, 3600);
  setTimeout(() => el.remove(), 4000);
}
export const toastErr = (e) => toast(e?.message || String(e), 'err');

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast(t('Copiado al portapapeles'));
}

// ---------- modal ----------
export function modal({ title, body, foot, size = '', onMount }) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = html`<div class="modal ${size}" role="dialog" aria-modal="true">
    <div class="modal-head"><h2>${title}</h2><button class="btn ghost sm icon" data-close>${icon('x')}</button></div>
    <div class="modal-body">${body}</div>
    ${foot ? html`<div class="modal-foot">${foot}</div>` : ''}
  </div>`.value;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  bg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  document.addEventListener('keydown', onKey);
  document.body.append(bg);
  const root = bg.querySelector('.modal');
  onMount?.(root, close);
  root.querySelector('input:not([type=checkbox]):not([type=hidden]), select, textarea')?.focus();
  return { root, close };
}

export function confirmDialog({ title, message, confirm = t('Confirmar'), danger = false, typeToConfirm = null }) {
  return new Promise((resolve) => {
    const { root, close } = modal({
      title,
      body: html`<p class="muted" style="line-height:1.6">${message}</p>
        ${typeToConfirm ? html`<label class="field" style="margin-top:16px">${t('Escribe {name} para confirmar', { name: typeToConfirm })}<input class="input" data-type></label>` : ''}`,
      foot: html`<button class="btn" data-close>${t('Cancelar')}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok ${typeToConfirm ? 'disabled' : ''}>${confirm}</button>`,
    });
    let done = false;
    const okBtn = root.querySelector('[data-ok]');
    root.querySelector('[data-type]')?.addEventListener('input', (e) => { okBtn.disabled = e.target.value !== typeToConfirm; });
    okBtn.addEventListener('click', () => { done = true; close(); resolve(typeToConfirm ? root.querySelector('[data-type]').value : true); });
    const obs = new MutationObserver(() => { if (!document.body.contains(root)) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe(document.body, { childList: true });
  });
}

export function prompt({ title, label, value = '', placeholder = '', confirm = t('Guardar') }) {
  return new Promise((resolve) => {
    const { root, close } = modal({
      title,
      body: html`<label class="field">${label}<input class="input" value="${value}" placeholder="${placeholder}" data-v></label>`,
      foot: html`<button class="btn" data-close>${t('Cancelar')}</button><button class="btn primary" data-ok>${confirm}</button>`,
    });
    const input = root.querySelector('[data-v]');
    input.select();
    const submit = () => { const v = input.value.trim(); close(); resolve(v || null); };
    root.querySelector('[data-ok]').addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    const obs = new MutationObserver(() => { if (!document.body.contains(root)) { obs.disconnect(); resolve(null); } });
    obs.observe(document.body, { childList: true });
  });
}

// ---------- form helpers ----------
export function formData(form) {
  const out = {};
  for (const el of form.querySelectorAll('[name]')) {
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'number' || el.type === 'range') out[el.name] = el.value === '' ? '' : Number(el.value);
    else out[el.name] = el.value;
  }
  return out;
}
export const sw = (name, checked, label, hint = '') => html`<label class="switch"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}><span class="track"></span><span>${label}${hint ? html`<small>${hint}</small>` : ''}</span></label>`;

export async function busy(btn, fn) {
  const prev = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>';
  try { return await fn(); }
  finally { btn.disabled = false; btn.innerHTML = prev; }
}

// ---------- ANSI & Minecraft colors → HTML ----------
const ANSI16 = ['#1e1f2e', '#f87171', '#4ade80', '#facc15', '#60a5fa', '#c084fc', '#22d3ee', '#e5e7eb', '#6b7280', '#fca5a5', '#86efac', '#fde047', '#93c5fd', '#d8b4fe', '#67e8f9', '#ffffff'];
function ansi256(n) {
  if (n < 16) return ANSI16[n];
  if (n >= 232) { const v = 8 + (n - 232) * 10; return `rgb(${v},${v},${v})`; }
  n -= 16;
  const c = [0, 95, 135, 175, 215, 255];
  return `rgb(${c[Math.floor(n / 36)]},${c[Math.floor(n / 6) % 6]},${c[n % 6]})`;
}
const MC = { 0: '#000', 1: '#0000aa', 2: '#00aa00', 3: '#00aaaa', 4: '#aa0000', 5: '#aa00aa', 6: '#ffaa00', 7: '#aaaaaa', 8: '#555555', 9: '#5555ff', a: '#55ff55', b: '#55ffff', c: '#ff5555', d: '#ff55ff', e: '#ffff55', f: '#ffffff' };

export function ansiToHtml(text) {
  let out = '', color = null, bold = false, open = false;
  const parts = String(text).split(/(\x1b\[[0-9;]*m|§[0-9a-fk-or])/i);
  const openSpan = () => {
    if (open) { out += '</span>'; open = false; }
    if (color || bold) { out += `<span style="${color ? `color:${color};` : ''}${bold ? 'font-weight:700;' : ''}">`; open = true; }
  };
  for (const p of parts) {
    if (!p) continue;
    if (p.startsWith('\x1b[')) {
      const codes = p.slice(2, -1).split(';').map(Number);
      for (let i = 0; i < codes.length; i++) {
        const c = codes[i];
        if (c === 0 || Number.isNaN(c)) { color = null; bold = false; }
        else if (c === 1) bold = true;
        else if (c === 22) bold = false;
        else if (c >= 30 && c <= 37) color = ANSI16[c - 30];
        else if (c >= 90 && c <= 97) color = ANSI16[c - 82];
        else if (c === 39) color = null;
        else if (c === 38 && codes[i + 1] === 5) { color = ansi256(codes[i + 2]); i += 2; }
        else if (c === 38 && codes[i + 1] === 2) { color = `rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})`; i += 4; }
      }
      openSpan();
    } else if (/^§[0-9a-fk-or]$/i.test(p)) {
      const k = p[1].toLowerCase();
      if (MC[k]) color = MC[k]; else if (k === 'l') bold = true; else if (k === 'r') { color = null; bold = false; }
      openSpan();
    } else out += esc(p);
  }
  if (open) out += '</span>';
  return out;
}

// ---------- sparkline ----------
export function sparkline(canvas, values, { max = null, color = '#8b5cf6' } = {}) {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  if (values.length < 2) return;
  const top = max ?? Math.max(1, ...values) * 1.15;
  const step = w / (values.length - 1);
  const pts = values.map((v, i) => [i * step, h - 2 - (Math.min(v, top) / top) * (h - 6)]);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, color + '66');
  grad.addColorStop(1, color + '00');
  ctx.beginPath();
  ctx.moveTo(pts[0][0], h);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.lineTo(pts.at(-1)[0], h);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

// ---------- starfield ----------
export function starfield() {
  const c = document.getElementById('stars');
  if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = c.getContext('2d');
  let stars = [];
  const resize = () => {
    c.width = innerWidth; c.height = innerHeight;
    stars = Array.from({ length: Math.min(220, Math.floor((innerWidth * innerHeight) / 7000)) }, () => ({
      x: Math.random() * c.width, y: Math.random() * c.height, r: Math.random() * 1.2 + 0.2, a: Math.random(), s: Math.random() * 0.015 + 0.003,
    }));
  };
  resize();
  addEventListener('resize', resize);
  const tick = () => {
    ctx.clearRect(0, 0, c.width, c.height);
    for (const s of stars) {
      s.a += s.s; if (s.a > 1 || s.a < 0.1) s.s *= -1;
      ctx.globalAlpha = Math.max(0, Math.min(1, s.a));
      ctx.fillStyle = '#d8d4ff';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    requestAnimationFrame(tick);
  };
  tick();
}

// ---------- image fallbacks (player heads / plugin icons when offline) ----------
function avatarSvg(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  // 8x8 pixel-art "skin face" generated from the name
  let px = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) {
    const bit = (h >> ((y * 4 + x) % 31)) & 1;
    const light = bit ? 58 : 38;
    const fill = `hsl(${(hue + (y > 4 ? 25 : 0)) % 360},55%,${light}%)`;
    px += `<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}"/><rect x="${7 - x}" y="${y}" width="1" height="1" fill="${fill}"/>`;
  }
  px += '<rect x="2" y="3" width="1" height="1" fill="#fff"/><rect x="5" y="3" width="1" height="1" fill="#fff"/><rect x="3" y="5" width="2" height="1" fill="#2a1b3d"/>';
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges">${px}</svg>`);
}
export function installImageFallbacks() {
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img?.tagName !== 'IMG' || img.dataset.fallbackDone) return;
    img.dataset.fallbackDone = '1';
    img.src = avatarSvg(img.dataset.name || img.alt || '?');
  }, true);
}
