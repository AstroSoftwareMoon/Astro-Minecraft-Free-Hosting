// Astro Hosting panel — app shell, auth flow and hash router.
import { html, icon, mount, $, $$, toast, toastErr, starfield, bytes, busy, formData, installImageFallbacks } from './ui.js';
import { GET, POST, PATCH, live } from './api.js';
import { t, setLang, getLang } from './i18n.js';

export const state = { user: null, status: null, servers: [], system: null };

const root = document.getElementById('root');
let cleanup = [];
export const onLeave = (fn) => cleanup.push(fn);

// ---------------- routes ----------------
const routes = [
  { re: /^\/?$/, view: () => import('./views/dashboard.js').then((m) => m.dashboard), nav: 'dashboard' },
  { re: /^\/servers\/?$/, view: () => import('./views/dashboard.js').then((m) => m.serversPage), nav: 'servers' },
  { re: /^\/server\/(\w+)(?:\/(\w+))?\/?$/, view: () => import('./views/server.js').then((m) => m.serverView), nav: 'servers' },
  { re: /^\/users\/?$/, view: () => import('./views/admin.js').then((m) => m.usersPage), nav: 'users', admin: true },
  { re: /^\/settings\/?$/, view: () => import('./views/admin.js').then((m) => m.settingsPage), nav: 'settings', admin: true },
  { re: /^\/audit\/?$/, view: () => import('./views/admin.js').then((m) => m.auditPage), nav: 'audit', admin: true },
  { re: /^\/account\/?$/, view: () => import('./views/account.js').then((m) => m.accountPage), nav: 'account' },
];

export const go = (path) => { location.hash = '#' + path; };

async function route() {
  const path = location.hash.replace(/^#/, '') || '/';
  for (const fn of cleanup.splice(0)) { try { fn(); } catch { /* ignore */ } }
  if (!state.user) return;
  const match = routes.find((r) => r.re.test(path));
  if (!match || (match.admin && state.user.role !== 'admin')) return go('/');
  const params = path.match(match.re).slice(1);
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === match.nav));
  $('.sidebar')?.classList.remove('open');
  const content = $('#content');
  content.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
  try {
    const view = await match.view();
    await view(content, ...params);
  } catch (e) {
    mount(content, html`<div class="card empty">${icon('alert')}<h3>${t('Algo salió mal')}</h3><p>${e.message}</p></div>`);
  }
  window.scrollTo(0, 0);
}

export function setCrumbs(...parts) {
  const el = $('#crumbs');
  if (!el) return;
  mount(el, html`${parts.map((p, i) => i === parts.length - 1 ? html`<b>${p}</b>` : html`<span>${p}</span><span class="dim">/</span>`)}`);
  document.title = `${parts.at(-1)} · Astro Hosting`;
}

// ---------------- shell ----------------
function shell() {
  const u = state.user;
  const admin = u.role === 'admin';
  mount(root, html`
  <div class="app">
    <aside class="sidebar">
      <div class="brand"><img src="/img/logo.svg" alt=""><div><b>Astro <span class="grad-text">Hosting</span></b><small>${t('Panel de Minecraft')}</small></div></div>
      <nav class="nav">
        <a href="#/" data-nav="dashboard">${icon('home')}${t('Inicio')}</a>
        <a href="#/servers" data-nav="servers">${icon('server')}${t('Servidores')}<span class="count" id="nav-count">0</span></a>
        ${admin ? html`
          <div class="nav-label">${t('Administración')}</div>
          <a href="#/users" data-nav="users">${icon('users')}${t('Usuarios')}</a>
          <a href="#/settings" data-nav="settings">${icon('settings')}${t('Ajustes')}</a>
          <a href="#/audit" data-nav="audit">${icon('history')}${t('Auditoría')}</a>` : ''}
        <div class="nav-label">${t('Cuenta')}</div>
        <a href="#/account" data-nav="account">${icon('user')}${t('Mi cuenta')}</a>
        <a href="https://github.com/AstroSoftwareMoon/Astro-Minecraft-Free-Hosting#readme" target="_blank" rel="noopener">${icon('book')}${t('Documentación')}</a>
      </nav>
      <div class="sidebar-foot" id="host-foot">
        <div class="row between"><span>CPU</span><b id="hf-cpu">—</b></div><div class="host-bar"><i id="hf-cpu-bar" style="width:0"></i></div>
        <div class="row between"><span>RAM</span><b id="hf-ram">—</b></div><div class="host-bar"><i id="hf-ram-bar" style="width:0"></i></div>
        <div class="row between dim"><span>Astro v${state.status?.version || ''}</span><span id="ws-dot" title="Realtime">●</span></div>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="btn ghost icon menu-btn" id="menu-btn">${icon('menu')}</button>
        <div class="crumbs" id="crumbs"></div>
        <div class="spacer"></div>
        <button class="btn ghost sm" id="lang-btn" title="Idioma / Language">${icon('languages')}${getLang().toUpperCase()}</button>
        <a class="btn ghost sm user-btn" href="#/account">${icon('user')}<span class="uname">${u.username}</span>${admin ? html`<span class="pill violet" style="height:20px;font-size:10.5px">admin</span>` : ''}</a>
        <button class="btn ghost sm icon" id="logout-btn" title="${t('Cerrar sesión')}">${icon('logout')}</button>
      </header>
      <main class="content" id="content"></main>
    </div>
  </div>`);
  $('#menu-btn').onclick = () => $('.sidebar').classList.toggle('open');
  $('#logout-btn').onclick = logout;
  $('#lang-btn').onclick = async () => {
    const next = getLang() === 'es' ? 'en' : 'es';
    setLang(next);
    await PATCH('/api/me', { lang: next }).catch(() => {});
    shell(); route();
  };
  live.on('open', () => { $('#ws-dot') && ($('#ws-dot').style.color = '#4ade80'); });
  live.on('close', () => { $('#ws-dot') && ($('#ws-dot').style.color = '#f87171'); });
  refreshHost();
}

let hostTimer;
async function refreshHost() {
  clearInterval(hostTimer);
  const tick = async () => {
    try {
      const sys = await GET('/api/system');
      state.system = sys;
      const h = sys.host;
      const memUsed = h.memory.total - h.memory.free;
      const cpu = $('#hf-cpu');
      if (!cpu) return;
      cpu.textContent = `${h.cpu.toFixed(0)}%`;
      $('#hf-cpu-bar').style.width = `${Math.min(100, h.cpu)}%`;
      $('#hf-ram').textContent = `${bytes(memUsed)} / ${bytes(h.memory.total, 0)}`;
      $('#hf-ram-bar').style.width = `${(memUsed / h.memory.total) * 100}%`;
      const servers = await GET('/api/servers');
      state.servers = servers.servers;
      const nc = $('#nav-count');
      if (nc) nc.textContent = servers.servers.length;
      window.dispatchEvent(new CustomEvent('astro:host', { detail: sys }));
    } catch { /* offline */ }
  };
  await tick();
  hostTimer = setInterval(tick, 5000);
}

// ---------------- auth screens ----------------
function authLayout(card) {
  mount(root, html`
  <div class="auth-wrap">
    <section class="auth-hero">
      <div class="planet"></div>
      <div class="brand" style="padding:0"><img src="/img/logo.svg" alt="" style="width:46px;height:46px"><div><b style="font-size:20px">Astro <span class="grad-text">Hosting</span></b><small>v${state.status?.version || ''}</small></div></div>
      <h1>${t('Tu hosting de Minecraft,')} <span class="grad-text">${t('gratis y en tu máquina.')}</span></h1>
      <p class="lead">${t('Crea servidores Paper, Purpur, Fabric o Vanilla en segundos. Consola en vivo, plugins con un clic, backups y túneles que ocultan tu IP real.')}</p>
      <div class="features">
        <div class="feature">${icon('shield')}<div><b>${t('IP protegida')}</b><span>${t('Túnel Astro Relay: sin abrir puertos')}</span></div></div>
        <div class="feature">${icon('globe')}<div><b>${t('Tu dominio')}</b><span>${t('DNS automático con Cloudflare')}</span></div></div>
        <div class="feature">${icon('puzzle')}<div><b>${t('Plugins 1-clic')}</b><span>Modrinth · Hangar · SpigotMC</span></div></div>
        <div class="feature">${icon('terminal')}<div><b>${t('Panel o terminal')}</b><span>${t('Todo también con el comando astro')}</span></div></div>
      </div>
    </section>
    <section class="auth-side"><div class="card auth-card">${card}</div></section>
  </div>`);
}

function loginView(needTotp = false, saved = {}) {
  authLayout(html`
    <div class="brand"><img src="/img/logo.svg" alt=""><div><b>Astro <span class="grad-text">Hosting</span></b><small>${t('Panel de control')}</small></div></div>
    <h2>${needTotp ? t('Verificación en dos pasos') : t('Bienvenido de vuelta')}</h2>
    <p class="muted">${needTotp ? t('Introduce el código de tu app de autenticación.') : t('Inicia sesión para administrar tus servidores.')}</p>
    <form class="stack" id="login-form">
      <div class="${needTotp ? 'hidden' : 'stack'}">
        <label class="field">${t('Usuario')}<input class="input" name="username" autocomplete="username" value="${saved.username || ''}" required></label>
        <label class="field">${t('Contraseña')}<input class="input" name="password" type="password" autocomplete="current-password" value="${saved.password || ''}" required></label>
      </div>
      ${needTotp ? html`<label class="field">${t('Código 2FA')}<input class="input" name="totp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" required style="font-size:20px;letter-spacing:.3em;text-align:center"></label>` : ''}
      <button class="btn primary lg" type="submit">${icon('rocket')}${t('Entrar')}</button>
    </form>
    <p class="dim" style="margin-top:18px;font-size:12px">${t('¿Olvidaste la contraseña? En el servidor:')} <code>astro user passwd &lt;usuario&gt;</code></p>`);
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    const data = { ...saved, ...formData(e.target) };
    await busy(btn, async () => {
      try {
        const res = await POST('/api/auth/login', data);
        if (res.totpRequired) return loginView(true, data);
        await boot();
      } catch (err) { toastErr(err); }
    });
  });
  $('#login-form input')?.focus();
}

function setupView() {
  authLayout(html`
    <div class="brand"><img src="/img/logo.svg" alt=""><div><b>Astro <span class="grad-text">Hosting</span></b><small>${t('Primer arranque')}</small></div></div>
    <h2>${t('Crea tu cuenta de administrador')}</h2>
    <p class="muted">${t('El código de instalación aparece en la terminal donde iniciaste Astro (o en el archivo setup.token).')}</p>
    <form class="stack" id="setup-form">
      <label class="field">${t('Código de instalación')}<input class="input mono" name="setupToken" required placeholder="A1B2C3D4E5" style="text-transform:uppercase;letter-spacing:.15em"></label>
      <label class="field">${t('Usuario')}<input class="input" name="username" autocomplete="username" required minlength="3" value="admin"></label>
      <label class="field">${t('Email (opcional)')}<input class="input" name="email" type="email"></label>
      <label class="field">${t('Contraseña')} <small>${t('mínimo 8 caracteres')}</small><input class="input" name="password" type="password" autocomplete="new-password" required minlength="8"></label>
      <button class="btn primary lg" type="submit">${icon('rocket')}${t('Empezar')}</button>
    </form>`);
  $('#setup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    await busy(btn, async () => {
      try {
        const d = formData(e.target);
        d.setupToken = d.setupToken.trim().toUpperCase();
        await POST('/api/setup', d);
        toast(t('¡Panel listo! Bienvenido a Astro Hosting'));
        await boot();
      } catch (err) { toastErr(err); }
    });
  });
}

async function logout() {
  await POST('/api/auth/logout').catch(() => {});
  state.user = null;
  live.close();
  clearInterval(hostTimer);
  loginView();
}
window.addEventListener('astro:logout', () => { if (state.user) { state.user = null; live.close(); loginView(); } });

installImageFallbacks();

async function boot() {
  starfield();
  state.status = await GET('/api/status');
  if (state.status.setupRequired) return setupView();
  try {
    const { user } = await GET('/api/me');
    state.user = user;
    setLang(user.lang || getLang());
  } catch {
    return loginView();
  }
  live.connect();
  shell();
  await route();
}

window.addEventListener('hashchange', route);
boot().catch((e) => mount(root, html`<div class="empty">${icon('alert')}<h3>Astro Hosting</h3><p>${e.message}</p></div>`));
