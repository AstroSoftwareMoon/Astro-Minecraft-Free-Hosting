// Dashboard, server list and the "create server" wizard.
import { html, icon, mount, $, $$, swIcon, statePill, bytes, num, toast, toastErr, modal, busy, sparkline, copy, SW } from '../ui.js';
import { GET, POST, live } from '../api.js';
import { t } from '../i18n.js';
import { state, setCrumbs, onLeave, go } from '../app.js';

export function serverAddress(s) {
  if (s.domain?.hostname) return { text: s.domain.hostname + (s.domain.port && s.domain.port !== 25565 && !s.domain.provider ? ':' + s.domain.port : ''), safe: !!s.tunnel?.enabled };
  if (s.tunnel?.enabled && s.tunnel.relay) return { text: `${s.tunnel.relay.replace(/:\d+$/, '')}:${s.tunnel.remotePort || s.port}`, safe: true };
  return { text: `${location.hostname}:${s.port}`, safe: false };
}

function serverCard(s) {
  const st = s.stats || {};
  const mem = st.memory || 0;
  const memPct = Math.min(100, (mem / (s.memory * 1024 * 1024)) * 100);
  const addr = serverAddress(s);
  const running = ['online', 'starting', 'stopping'].includes(s.state);
  return html`
  <article class="card server-card" data-id="${s.id}" style="--accent:${(SW[s.software] || SW.custom).color}">
    <div class="top">
      ${swIcon(s.software)}
      <div style="min-width:0;flex:1">
        <div class="name">${s.name}</div>
        <div class="meta">${s.softwareName} ${s.version} · ${s.ownerName || ''}</div>
      </div>
      <span data-f="state">${statePill(s.state)}</span>
    </div>
    <div class="metrics">
      <div class="metric"><span>${t('Jugadores')}</span><b data-f="players">${st.players || 0}<small class="dim">/${st.maxPlayers || '—'}</small></b></div>
      <div class="metric"><span>CPU</span><b data-f="cpu">${(st.cpu || 0).toFixed(0)}%</b></div>
      <div class="metric"><span>RAM</span><b data-f="ram">${bytes(mem, 1)}</b></div>
    </div>
    <div class="bar ${memPct >= 100 && mem > s.memory * 1048576 * 1.15 ? 'warn' : ''}"><i data-f="rambar" style="width:${memPct}%"></i></div>
    <div class="address ${addr.safe ? 'safe' : ''}" title="${addr.safe ? t('IP real oculta por el túnel') : t('Conexión directa')}">
      ${icon(addr.safe ? 'shield' : 'globe')}<span>${addr.text}</span>
      <button class="btn ghost sm icon" data-copy="${addr.text}">${icon('copy')}</button>
    </div>
    <div class="row">
      ${running
        ? html`<button class="btn sm warn" data-power="restart">${icon('restart')}${t('Reiniciar')}</button><button class="btn sm danger" data-power="stop">${icon('stop')}${t('Apagar')}</button>`
        : html`<button class="btn sm success" data-power="start" ${s.state === 'installing' ? 'disabled' : ''}>${icon('play')}${t('Encender')}</button>`}
      <span style="flex:1"></span>
      <a class="btn sm ghost" href="#/server/${s.id}/console">${icon('terminal')}${t('Consola')}</a>
    </div>
  </article>`;
}

function bindCards(container, reload) {
  container.addEventListener('click', async (e) => {
    const card = e.target.closest('.server-card');
    if (!card) return;
    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) { e.stopPropagation(); return copy(copyBtn.dataset.copy); }
    const p = e.target.closest('[data-power]');
    if (p) {
      e.stopPropagation();
      return busy(p, async () => {
        try { await POST(`/api/servers/${card.dataset.id}/power`, { action: p.dataset.power }); setTimeout(reload, 400); }
        catch (err) { toastErr(err); }
      });
    }
    if (e.target.closest('a')) return;
    go(`/server/${card.dataset.id}`);
  });
}

function liveCards(container, reload) {
  const offStats = live.on('stats', ({ server, stats }) => {
    const card = container.querySelector(`.server-card[data-id="${server}"]`);
    if (!card) return;
    const s = state.servers.find((x) => x.id === server);
    card.querySelector('[data-f=players]').innerHTML = `${stats.players || 0}<small class="dim">/${stats.maxPlayers || '—'}</small>`;
    card.querySelector('[data-f=cpu]').textContent = `${(stats.cpu || 0).toFixed(0)}%`;
    card.querySelector('[data-f=ram]').textContent = bytes(stats.memory, 1);
    if (s) card.querySelector('[data-f=rambar]').style.width = `${Math.min(100, (stats.memory / (s.memory * 1048576)) * 100)}%`;
  });
  const offStatus = live.on('status', () => reload());
  const offList = live.on('servers', () => reload());
  onLeave(() => { offStats(); offStatus(); offList(); });
}

// ---------------- dashboard ----------------
export async function dashboard(el) {
  setCrumbs(t('Inicio'));
  const hour = new Date().getHours();
  const greet = hour < 12 ? t('Buenos días') : hour < 20 ? t('Buenas tardes') : t('Buenas noches');
  const canCreate = state.user.role === 'admin' || !!state.status?.allowUserCreate;
  mount(el, html`
    <div class="page-head">
      <div><h1>${greet}, <span class="grad-text">${state.user.username}</span> ✦</h1><p>${t('Este es el estado de tu hosting en tiempo real.')}</p></div>
      ${canCreate ? html`<button class="btn primary lg" id="new-btn">${icon('plus')}${t('Nuevo servidor')}</button>` : ''}
    </div>
    <div class="grid cols-4" style="margin-bottom:22px">
      <div class="card stat"><div class="label">${icon('cpu')}${t('CPU del host')}</div><div class="value" id="s-cpu">—</div><canvas id="c-cpu"></canvas></div>
      <div class="card stat"><div class="label">${icon('memory')}${t('Memoria')}</div><div class="value" id="s-ram">—</div><canvas id="c-ram"></canvas></div>
      <div class="card stat"><div class="label">${icon('disk')}${t('Disco')}</div><div class="value" id="s-disk">—</div><div class="bar"><i id="s-disk-bar" style="width:0"></i></div><p class="dim" style="margin-top:10px;font-size:12px" id="s-disk-sub"></p></div>
      <div class="card stat"><div class="label">${icon('gamepad')}${t('Servidores online')}</div><div class="value" id="s-online">—</div><p class="muted" id="s-players" style="font-size:12.5px"></p></div>
    </div>
    <div class="row between" style="margin-bottom:14px"><h2>${t('Tus servidores')}</h2><a href="#/servers" class="btn ghost sm">${t('Ver todos')}</a></div>
    <div class="servers-grid" id="grid"></div>
  `);
  const cpuHist = [], ramHist = [];
  const renderHost = (sys) => {
    const h = sys.host;
    cpuHist.push(h.cpu); ramHist.push(h.memory.total - h.memory.free);
    if (cpuHist.length > 40) { cpuHist.shift(); ramHist.shift(); }
    $('#s-cpu') && (mount($('#s-cpu'), html`${h.cpu.toFixed(0)}<small>% · ${h.cpus} ${t('núcleos')}</small>`));
    $('#s-ram') && mount($('#s-ram'), html`${bytes(h.memory.total - h.memory.free)}<small>/ ${bytes(h.memory.total, 0)}</small>`);
    if (h.disk && $('#s-disk')) {
      const used = h.disk.total - h.disk.free;
      mount($('#s-disk'), html`${bytes(used, 0)}<small>/ ${bytes(h.disk.total, 0)}</small>`);
      $('#s-disk-bar').style.width = `${(used / h.disk.total) * 100}%`;
      $('#s-disk-sub').textContent = `${bytes(h.disk.free)} ${t('libres')}`;
    }
    sparkline($('#c-cpu'), cpuHist, { max: 100, color: '#a855f7' });
    sparkline($('#c-ram'), ramHist, { max: h.memory.total, color: '#22d3ee' });
  };
  if (state.system) renderHost(state.system);
  const onHost = (e) => renderHost(e.detail);
  window.addEventListener('astro:host', onHost);
  onLeave(() => window.removeEventListener('astro:host', onHost));

  const grid = $('#grid');
  const reload = async () => {
    const { servers } = await GET('/api/servers');
    state.servers = servers;
    const online = servers.filter((s) => s.state === 'online');
    const players = online.reduce((a, s) => a + (s.stats?.players || 0), 0);
    if (!$('#s-online')) return;
    mount($('#s-online'), html`${online.length}<small>/ ${servers.length}</small>`);
    $('#s-players').textContent = `${players} ${t('jugadores conectados ahora')}`;
    mount(grid, servers.length
      ? html`${servers.slice(0, 6).map(serverCard)}${canCreate ? html`<div class="card new-card" id="new-card"><div><div class="plus">${icon('plus')}</div><b>${t('Crear servidor')}</b><p class="dim" style="margin-top:4px">Paper · Purpur · Fabric · Vanilla</p></div></div>` : ''}`
      : html`<div class="card empty" style="grid-column:1/-1">${icon('rocket')}<h3>${t('¡Lanza tu primer servidor!')}</h3><p>${t('En menos de un minuto tendrás un servidor de Minecraft funcionando.')}</p>${canCreate ? html`<button class="btn primary" style="margin-top:18px" id="new-empty">${icon('plus')}${t('Crear servidor')}</button>` : ''}</div>`);
    $('#new-card')?.addEventListener('click', () => createWizard(reload));
    $('#new-empty')?.addEventListener('click', () => createWizard(reload));
  };
  bindCards(grid, reload);
  liveCards(grid, reload);
  $('#new-btn')?.addEventListener('click', () => createWizard(reload));
  await reload();
}

// ---------------- all servers ----------------
export async function serversPage(el) {
  setCrumbs(t('Servidores'));
  mount(el, html`
    <div class="page-head">
      <div><h1>${t('Servidores')}</h1><p>${t('Todos los servidores de Minecraft de este nodo.')}</p></div>
      <div class="row"><input class="input" id="filter" placeholder="${t('Buscar...')}" style="width:220px"><button class="btn primary" id="new-btn">${icon('plus')}${t('Nuevo servidor')}</button></div>
    </div>
    <div class="servers-grid" id="grid"></div>`);
  const grid = $('#grid');
  let all = [];
  const draw = () => {
    const q = $('#filter').value.toLowerCase();
    const list = all.filter((s) => !q || s.name.toLowerCase().includes(q) || s.id.includes(q) || s.software.includes(q));
    mount(grid, list.length ? html`${list.map(serverCard)}` : html`<div class="card empty" style="grid-column:1/-1">${icon('server')}<h3>${t('No hay servidores')}</h3><p>${t('Crea uno con el botón de arriba o con')} <code>astro create</code></p></div>`);
  };
  const reload = async () => { all = (await GET('/api/servers')).servers; state.servers = all; if ($('#filter')) draw(); };
  $('#filter').addEventListener('input', draw);
  $('#new-btn').addEventListener('click', () => createWizard(reload));
  bindCards(grid, reload);
  liveCards(grid, reload);
  await reload();
}

// ---------------- create wizard ----------------
export async function createWizard(onDone) {
  const [{ software }, users] = await Promise.all([
    GET('/api/software'),
    state.user.role === 'admin' ? GET('/api/users').catch(() => ({ users: [] })) : Promise.resolve({ users: [] }),
  ]);
  const totalMb = Math.floor((state.system?.host?.memory?.total || 8 * 1024 ** 3) / 1048576);
  let chosen = 'paper';
  const { root, close } = modal({
    title: t('Nuevo servidor'),
    size: 'wide',
    body: html`
      <form id="cw" class="stack">
        <div class="stack-sm"><b>1. ${t('Elige el software')}</b>
          <div class="sw-grid">${software.map((s) => html`
            <button type="button" class="sw-option ${s.id === chosen ? 'active' : ''}" data-sw="${s.id}">
              ${swIcon(s.id)}<b>${s.name}</b><small>${t(s.description)}</small>
            </button>`)}</div>
        </div>
        <div class="grid cols-2">
          <label class="field">2. ${t('Nombre')}<input class="input" name="name" required maxlength="48" placeholder="Survival"></label>
          <label class="field" id="ver-field">3. ${t('Versión')}<select class="input" name="version"><option>${t('Cargando...')}</option></select></label>
        </div>
        <label class="field">4. ${t('Memoria RAM')} <small>${t('Recomendado: 2-4 GB para 10-20 jugadores con plugins')}</small>
          <div class="row"><input type="range" name="memory" min="512" max="${Math.max(1024, totalMb - 512)}" step="256" value="2048" style="flex:1"><b id="ram-v" style="width:80px;text-align:right">2 GB</b></div>
          <div class="ram-presets">${[1024, 2048, 3072, 4096, 6144, 8192].filter((m) => m < totalMb).map((m) => html`<button type="button" class="btn sm" data-ram="${m}">${m / 1024} GB</button>`)}</div>
        </label>
        <div class="grid cols-2">
          <label class="field">${t('Puerto')} <small>${t('Vacío = automático')}</small><input class="input" name="port" type="number" min="1024" max="65535" placeholder="25565"></label>
          ${state.user.role === 'admin' ? html`
            <label class="field">${t('Dueño')}<select class="input" name="ownerId">${users.users.map((u) => html`<option value="${u.id}" ${u.id === state.user.id ? 'selected' : ''}>${u.username}</option>`)}</select></label>` : ''}
        </div>
        ${state.user.role === 'admin' ? html`<label class="field">${t('Aislamiento')}<select class="input" name="runtime"><option value="">${t('Por defecto del panel')}</option><option value="native">${t('Nativo (Java en el host)')}</option><option value="docker" ${state.system?.docker ? '' : 'disabled'}>${t('Docker (contenedor aislado)')}${state.system?.docker ? '' : ' — ' + t('no disponible')}</option></select></label>` : ''}
        <div class="row wrap" style="gap:22px">
          <label class="switch"><input type="checkbox" name="autoStart"><span class="track"></span><span>${t('Encender al iniciar Astro')}</span></label>
          <label class="switch"><input type="checkbox" name="autoRestart" checked><span class="track"></span><span>${t('Reiniciar si crashea')}</span></label>
        </div>
        <div class="alert info">${icon('info')}<label style="display:flex;gap:10px;align-items:flex-start;cursor:pointer"><input type="checkbox" class="check" name="acceptEula" required style="margin-top:3px"><span>${t('Acepto el')} <a href="https://aka.ms/MinecraftEULA" target="_blank" rel="noopener">EULA de Minecraft</a>. ${t('Es obligatorio para ejecutar un servidor.')}</span></label></div>
      </form>`,
    foot: html`<button class="btn" data-close>${t('Cancelar')}</button><button class="btn primary" id="cw-go">${icon('rocket')}${t('Crear servidor')}</button>`,
  });
  const form = root.querySelector('#cw');
  const ramInput = form.querySelector('[name=memory]');
  const ramLabel = root.querySelector('#ram-v');
  const syncRam = () => { ramLabel.textContent = `${(ramInput.value / 1024).toFixed(ramInput.value % 1024 ? 1 : 0)} GB`; };
  ramInput.addEventListener('input', syncRam);
  root.querySelectorAll('[data-ram]').forEach((b) => b.addEventListener('click', () => { ramInput.value = b.dataset.ram; syncRam(); }));

  const loadVersions = async () => {
    const field = root.querySelector('#ver-field');
    const sel = () => field.querySelector('[name=version]');
    if (chosen === 'custom') {
      mount(field, html`3. ${t('Versión')} <small>${t('Sube tu server.jar en Archivos después de crearlo')}</small><input class="input" name="version" placeholder="1.20.1 (Forge)" value="custom">`);
      return;
    }
    mount(field, html`3. ${t('Versión')}<select class="input" name="version"><option>${t('Cargando...')}</option></select>`);
    try {
      const { versions } = await GET(`/api/software/${chosen}/versions`);
      mount(sel(), html`${versions.map((v, i) => html`<option ${i === 0 ? 'selected' : ''}>${v}</option>`)}`);
    } catch (e) {
      mount(field, html`3. ${t('Versión')} <small class="dim">${t('Sin conexión con la API; escríbela')}</small><input class="input" name="version" placeholder="1.21.4" required>`);
    }
  };
  root.querySelectorAll('[data-sw]').forEach((b) => b.addEventListener('click', () => {
    chosen = b.dataset.sw;
    root.querySelectorAll('[data-sw]').forEach((x) => x.classList.toggle('active', x === b));
    loadVersions();
  }));
  loadVersions();

  root.querySelector('#cw-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const fd = Object.fromEntries([...form.querySelectorAll('[name]')].map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value]));
    if (!fd.name.trim()) return toastErr(new Error(t('Ponle un nombre a tu servidor')));
    if (!fd.acceptEula && chosen !== 'velocity') return toastErr(new Error(t('Debes aceptar el EULA de Minecraft')));
    try {
      const { server } = await POST('/api/servers', { ...fd, software: chosen, memory: Number(fd.memory), port: fd.port ? Number(fd.port) : undefined, runtime: fd.runtime || undefined });
      toast(t('Servidor creado. Instalando {sw}...', { sw: server.softwareName }));
      close();
      onDone?.();
      go(`/server/${server.id}/console`);
    } catch (err) { toastErr(err); }
  }));
}
