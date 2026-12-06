// Server page: hero + power controls + tabs.
import { html, raw, icon, mount, $, $$, swIcon, statePill, bytes, duration, num, ago, toast, toastErr, modal, busy, sparkline, copy, ansiToHtml, confirmDialog, prompt, formData, sw, SW } from '../ui.js';
import { GET, POST, PUT, PATCH, DELETE, live, upload } from '../api.js';
import { t } from '../i18n.js';
import { state, setCrumbs, onLeave, go } from '../app.js';
import { serverAddress } from './dashboard.js';

const TABS = [
  ['console', 'terminal', 'Consola'],
  ['files', 'folder', 'Archivos'],
  ['plugins', 'puzzle', 'Plugins'],
  ['players', 'gamepad', 'Jugadores'],
  ['backups', 'archive', 'Backups'],
  ['schedules', 'clock', 'Tareas'],
  ['network', 'shield', 'Red y dominio'],
  ['properties', 'sliders', 'Propiedades'],
  ['access', 'share', 'Acceso'],
  ['settings', 'settings', 'Ajustes'],
];

let current = null;

export async function serverView(el, id, tab = 'console') {
  const { server } = await GET(`/api/servers/${id}`);
  current = server;
  const tabName = TABS.find((x) => x[0] === tab) ? tab : 'console';
  const pluginLabel = server.software === 'fabric' ? 'Mods' : 'Plugins';
  setCrumbs(t('Servidores'), server.name);
  const addr = serverAddress(server);
  mount(el, html`
    <section class="card server-hero" style="--accent:${(SW[server.software] || SW.custom).color}">
      ${swIcon(server.software)}
      <div class="grow">
        <h1>${server.name} <span id="hero-state">${statePill(server.state)}</span></h1>
        <div class="chips">
          <span class="chip-copy" data-copy="${addr.text}" title="${t('Copiar dirección')}">${icon(addr.safe ? 'shield' : 'globe')}${addr.text}</span>
          <span class="pill">${server.softwareName} ${server.version}${server.build ? ` · #${server.build}` : ''}</span>
          <span class="pill">${server.memory >= 1024 ? (server.memory / 1024).toFixed(server.memory % 1024 ? 1 : 0) + ' GB' : server.memory + ' MB'} RAM</span>
          <span class="pill cyan">${server.runtime}</span>
          <span class="pill dim mono">${server.id}</span>
        </div>
      </div>
      <div class="power" id="power"></div>
    </section>
    <div id="task-banner"></div>
    <nav class="card tabs">${TABS.map(([k, ic, label]) => html`<a href="#/server/${id}/${k}" class="${k === tabName ? 'active' : ''}">${icon(ic)}${k === 'plugins' ? t(pluginLabel) : t(label)}</a>`)}</nav>
    <div id="tab"></div>`);
  $('.chip-copy').addEventListener('click', (e) => copy(e.currentTarget.dataset.copy));

  const renderPower = (st) => {
    const running = ['online', 'starting', 'stopping'].includes(st);
    mount($('#power'), html`
      <button class="btn success" data-p="start" ${running || st === 'installing' ? 'disabled' : ''}>${icon('play')}${t('Encender')}</button>
      <button class="btn warn" data-p="restart" ${!running ? 'disabled' : ''}>${icon('restart')}${t('Reiniciar')}</button>
      <button class="btn danger" data-p="stop" ${!running || st === 'stopping' ? 'disabled' : ''}>${icon('stop')}${t('Apagar')}</button>
      <button class="btn danger icon" data-p="kill" title="${t('Forzar (matar proceso)')}" ${!running ? 'disabled' : ''}>${icon('skull')}</button>`);
  };
  renderPower(server.state);
  $('#power').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    if (b.dataset.p === 'kill' && !(await confirmDialog({ title: t('¿Forzar apagado?'), message: t('Se matará el proceso sin guardar el mundo. Úsalo solo si el servidor no responde.'), danger: true, confirm: t('Matar') }))) return;
    busy(b, async () => {
      try { await POST(`/api/servers/${id}/power`, { action: b.dataset.p }); }
      catch (err) { toastErr(err); }
    });
  });
  const renderTask = (task) => {
    const box = $('#task-banner');
    if (!box) return;
    if (!task) return mount(box, '');
    const label = { install: t('Descargando e instalando'), backup: t('Creando backup'), restore: t('Restaurando backup') }[task.type] || task.type;
    mount(box, html`<div class="alert info" style="margin-bottom:18px"><span class="spinner"></span><div style="flex:1"><b>${label}</b> <span class="dim mono">${task.message || ''}</span>
      ${task.progress != null ? html`<div class="bar progress"><i style="width:${Math.round(task.progress * 100)}%"></i></div>` : ''}</div></div>`);
  };
  renderTask(server.stats?.task);

  live.subscribe(id);
  const offs = [
    live.on('status', ({ server: sid, state: st }) => {
      if (sid !== id) return;
      current.state = st;
      mount($('#hero-state'), statePill(st));
      renderPower(st);
    }),
    live.on('task', ({ server: sid, task }) => sid === id && renderTask(task)),
  ];
  onLeave(() => { offs.forEach((f) => f()); live.unsubscribe(id); });

  const tabEl = $('#tab');
  const views = { console: consoleTab, files: filesTab, plugins: pluginsTab, players: playersTab, backups: backupsTab, schedules: schedulesTab, network: networkTab, properties: propertiesTab, access: accessTab, settings: settingsTab };
  await views[tabName](tabEl, server);
}

// =====================================================================
// CONSOLE
// =====================================================================
async function consoleTab(el, s) {
  mount(el, html`
  <div class="console-layout">
    <div class="card terminal">
      <div class="terminal-head"><div class="dots"><i></i><i></i><i></i></div>${icon('terminal')}<span>${s.name} — console</span><span style="flex:1"></span>
        <label class="switch" style="font-size:12px"><input type="checkbox" id="autoscroll" checked><span class="track"></span><span>${t('Auto-scroll')}</span></label>
        <button class="btn ghost sm" id="clear">${t('Limpiar')}</button></div>
      <div class="terminal-out" id="out"></div>
      <form class="terminal-in" id="cmd-form"><span>›</span><input id="cmd" autocomplete="off" spellcheck="false" placeholder="${t('Escribe un comando (ej: say hola, op Steve, list)...')}"><button class="btn sm primary" type="submit">${t('Enviar')}</button></form>
    </div>
    <div class="side-stats">
      <div class="card stat"><div class="label">${icon('cpu')}CPU</div><div class="value" id="v-cpu">0%</div><canvas id="g-cpu"></canvas></div>
      <div class="card stat"><div class="label">${icon('memory')}${t('Memoria')}</div><div class="value" id="v-mem">0 B</div><canvas id="g-mem"></canvas></div>
      <div class="card stat"><div class="label">${icon('gamepad')}${t('Jugadores')}</div><div class="value" id="v-players">0</div><canvas id="g-players"></canvas></div>
      <div class="card stat"><div class="label">${icon('activity')}${t('Estado')}</div>
        <div class="stack-sm" style="margin-top:10px;font-size:13px">
          <div class="row between"><span class="muted">${t('Tiempo encendido')}</span><b id="v-up">—</b></div>
          <div class="row between"><span class="muted">TPS</span><b id="v-tps">—</b></div>
          <div class="row between"><span class="muted">${t('Disco')}</span><b id="v-disk">${bytes(s.stats?.disk)}</b></div>
          <div class="row between"><span class="muted">${t('Túnel')}</span><b id="v-tun">—</b></div>
        </div>
      </div>
    </div>
  </div>`);
  const out = $('#out');
  const MAX = 1200;
  const lineHtml = (e) => {
    const plain = e.l.replace(/\x1b\[[0-9;]*m/g, '');
    const lvl = /\b(WARN|WARNING)\]/.test(plain) ? 'lvl-warn' : /\b(ERROR|SEVERE|FATAL)\]/.test(plain) ? 'lvl-error' : '';
    return `<div class="ln src-${e.s} ${lvl}">${ansiToHtml(e.l) || '&nbsp;'}</div>`;
  };
  const append = (entries) => {
    const auto = $('#autoscroll')?.checked;
    out.insertAdjacentHTML('beforeend', entries.map(lineHtml).join(''));
    while (out.childElementCount > MAX) out.firstElementChild.remove();
    if (auto) out.scrollTop = out.scrollHeight;
  };
  const hist = { cpu: [], mem: [], players: [] };
  const renderStats = (st) => {
    if (!$('#v-cpu')) return;
    $('#v-cpu').textContent = `${(st.cpu || 0).toFixed(1)}%`;
    mount($('#v-mem'), html`${bytes(st.memory)}<small>/ ${s.memory >= 1024 ? s.memory / 1024 + ' GB' : s.memory + ' MB'}</small>`);
    mount($('#v-players'), html`${st.players || 0}<small>/ ${st.maxPlayers || '—'}</small>`);
    $('#v-up').textContent = duration(st.uptime);
    $('#v-tps').textContent = st.tps ? st.tps.toFixed(1) : '—';
    $('#v-tun').innerHTML = st.tunnel?.state && st.tunnel.state !== 'disabled' ? `<span class="pill ${st.tunnel.state}" style="height:22px">${st.tunnel.state}</span>` : `<span class="dim">${t('off')}</span>`;
    if (st.disk) $('#v-disk').textContent = bytes(st.disk);
  };
  const pushHist = (st) => {
    hist.cpu.push(st.cpu || 0); hist.mem.push(st.memory || 0); hist.players.push(st.players || 0);
    for (const k in hist) if (hist[k].length > 90) hist[k].shift();
    sparkline($('#g-cpu'), hist.cpu, { color: '#a855f7' });
    sparkline($('#g-mem'), hist.mem, { max: s.memory * 1048576, color: '#22d3ee' });
    sparkline($('#g-players'), hist.players, { color: '#ec4899' });
  };
  const offs = [
    live.on('history', (m) => {
      if (m.server !== s.id) return;
      out.innerHTML = '';
      append(m.lines);
      for (const h of m.history || []) { hist.cpu.push(h.cpu); hist.mem.push(h.mem); hist.players.push(h.players); }
      renderStats(m.stats || {});
      pushHist(m.stats || {});
    }),
    live.on('console', (m) => m.server === s.id && append([m.entry])),
    live.on('stats', (m) => { if (m.server === s.id) { renderStats(m.stats); pushHist(m.stats); } }),
  ];
  onLeave(() => offs.forEach((f) => f()));
  // Initial fill (in case the websocket history arrived before this tab mounted)
  try {
    const [{ lines }, { stats, history }] = await Promise.all([GET(`/api/servers/${s.id}/console?lines=500`), GET(`/api/servers/${s.id}/stats`)]);
    out.innerHTML = '';
    append(lines);
    for (const h of history) { hist.cpu.push(h.cpu); hist.mem.push(h.mem); hist.players.push(h.players); }
    renderStats(stats);
    pushHist(stats);
  } catch { /* ignore */ }
  if (!out.childElementCount) out.innerHTML = `<div class="ln src-astro">${esc2(t('El servidor está apagado. Pulsa Encender para iniciarlo.'))}</div>`;

  // command input with history
  const input = $('#cmd');
  const history = JSON.parse(sessionStorage.getItem('astro-cmd-hist') || '[]');
  let hi = history.length;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && hi > 0) { input.value = history[--hi]; e.preventDefault(); }
    if (e.key === 'ArrowDown') { hi = Math.min(history.length, hi + 1); input.value = history[hi] || ''; e.preventDefault(); }
  });
  $('#cmd-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    if (current.state !== 'online' && current.state !== 'starting') return toastErr(new Error(t('El servidor no está encendido')));
    live.send({ type: 'command', server: s.id, data: v });
    if (history.at(-1) !== v) history.push(v);
    sessionStorage.setItem('astro-cmd-hist', JSON.stringify(history.slice(-50)));
    hi = history.length;
    input.value = '';
  });
  $('#clear').addEventListener('click', () => { out.innerHTML = ''; });
  input.focus();
}
const esc2 = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// =====================================================================
// FILES
// =====================================================================
async function filesTab(el, s, startPath = '') {
  let cwd = startPath;
  let selected = new Set();
  mount(el, html`
  <div class="card dropzone" id="fm" data-drop="${t('Suelta los archivos para subirlos')}">
    <div class="card-head">
      <div class="crumbs-bar" id="crumbs-bar"></div>
      <div class="row wrap">
        <button class="btn sm danger hidden" id="del-sel">${icon('trash')}${t('Borrar')} (<span id="sel-n">0</span>)</button>
        <button class="btn sm" id="new-folder">${icon('folder')}${t('Carpeta')}</button>
        <button class="btn sm" id="new-file">${icon('file')}${t('Archivo')}</button>
        <label class="btn sm primary">${icon('upload')}${t('Subir')}<input type="file" id="up" multiple hidden></label>
      </div>
    </div>
    <div id="up-progress"></div>
    <div class="table-wrap"><table class="table"><thead><tr><th style="width:36px"><input type="checkbox" class="check" id="sel-all"></th><th>${t('Nombre')}</th><th>${t('Tamaño')}</th><th>${t('Modificado')}</th><th></th></tr></thead><tbody id="rows"></tbody></table></div>
  </div>
  <p class="dim" style="margin-top:12px;font-size:12.5px">${icon('info')} ${t('Arrastra archivos aquí. Los .zip se pueden descomprimir con un clic (ideal para mundos y modpacks).')}</p>`);
  const join = (name) => (cwd ? `${cwd}/${name}` : name);
  const load = async () => {
    selected = new Set();
    updateSel();
    const parts = cwd ? cwd.split('/') : [];
    mount($('#crumbs-bar'), html`<a href="javascript:void 0" data-nav="">${icon('home')}</a>${parts.map((p, i) => html`<span class="dim">/</span><a href="javascript:void 0" data-nav="${parts.slice(0, i + 1).join('/')}">${p}</a>`)}`);
    let entries;
    try { entries = (await GET(`/api/servers/${s.id}/files?path=${encodeURIComponent(cwd)}`)).entries; }
    catch (e) { toastErr(e); cwd = ''; return; }
    mount($('#rows'), entries.length ? html`
      ${cwd ? html`<tr class="file-row" data-up><td></td><td colspan="4"><div class="file-name">${icon('folder', 'folder')}..</div></td></tr>` : ''}
      ${entries.map((e) => html`
      <tr class="file-row" data-name="${e.name}" data-dir="${e.dir ? 1 : ''}" data-edit="${e.editable ? 1 : ''}">
        <td><input type="checkbox" class="check" data-sel="${e.name}"></td>
        <td><div class="file-name">${e.dir ? icon('folder', 'folder') : icon(/\.(zip|gz|tar|jar)$/i.test(e.name) ? 'archive' : e.editable ? 'fileText' : 'file')}${e.name}</div></td>
        <td class="muted">${e.dir ? '—' : bytes(e.size)}</td>
        <td class="muted">${ago(e.mtime)}</td>
        <td class="actions">
          ${/\.zip$/i.test(e.name) ? html`<button class="btn sm ghost" data-act="extract" title="${t('Descomprimir')}">${icon('box')}</button>` : ''}
          ${!e.dir ? html`<a class="btn sm ghost" href="/api/servers/${s.id}/files/download?path=${encodeURIComponent(join(e.name))}" title="${t('Descargar')}">${icon('download')}</a>` : ''}
          <button class="btn sm ghost" data-act="rename" title="${t('Renombrar')}">${icon('edit')}</button>
          <button class="btn sm ghost" data-act="delete" title="${t('Borrar')}">${icon('trash')}</button>
        </td>
      </tr>`)}` : html`${cwd ? html`<tr class="file-row" data-up><td></td><td colspan="4"><div class="file-name">${icon('folder', 'folder')}..</div></td></tr>` : ''}<tr><td colspan="5"><div class="empty" style="padding:30px">${t('Carpeta vacía')}</div></td></tr>`);
  };
  const updateSel = () => {
    $('#sel-n').textContent = selected.size;
    $('#del-sel').classList.toggle('hidden', !selected.size);
  };
  $('#crumbs-bar').addEventListener('click', (e) => { const a = e.target.closest('[data-nav]'); if (a) { cwd = a.dataset.nav; load(); } });
  $('#rows').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-sel]');
    if (!cb) return;
    cb.checked ? selected.add(cb.dataset.sel) : selected.delete(cb.dataset.sel);
    updateSel();
  });
  $('#sel-all').addEventListener('change', (e) => {
    $$('[data-sel]').forEach((cb) => { cb.checked = e.target.checked; e.target.checked ? selected.add(cb.dataset.sel) : selected.delete(cb.dataset.sel); });
    updateSel();
  });
  $('#rows').addEventListener('click', async (e) => {
    if (e.target.closest('input, a')) return;
    const row = e.target.closest('.file-row');
    if (!row) return;
    if (row.dataset.up !== undefined) { cwd = cwd.split('/').slice(0, -1).join('/'); return load(); }
    const name = row.dataset.name;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'delete') {
      if (await confirmDialog({ title: t('¿Borrar?'), message: t('Se borrará "{name}" para siempre.', { name }), danger: true, confirm: t('Borrar') })) {
        try { await POST(`/api/servers/${s.id}/files/delete`, { paths: [join(name)] }); toast(t('Borrado')); load(); } catch (err) { toastErr(err); }
      }
    } else if (act === 'rename') {
      const to = await prompt({ title: t('Renombrar'), label: t('Nuevo nombre'), value: name });
      if (to && to !== name) { try { await POST(`/api/servers/${s.id}/files/rename`, { from: join(name), to: join(to) }); load(); } catch (err) { toastErr(err); } }
    } else if (act === 'extract') {
      try { toast(t('Descomprimiendo...')); const r = await POST(`/api/servers/${s.id}/files/extract`, { path: join(name) }); toast(t('{n} archivos extraídos', { n: r.count })); load(); } catch (err) { toastErr(err); }
    } else if (row.dataset.dir) { cwd = join(name); load(); }
    else if (row.dataset.edit) openEditor(s, join(name), load);
    else toast(t('Este archivo no se puede editar; descárgalo.'), 'err');
  });
  $('#del-sel').addEventListener('click', async () => {
    if (!(await confirmDialog({ title: t('¿Borrar {n} elementos?', { n: selected.size }), message: t('Esta acción no se puede deshacer.'), danger: true, confirm: t('Borrar') }))) return;
    try { await POST(`/api/servers/${s.id}/files/delete`, { paths: [...selected].map(join) }); load(); } catch (err) { toastErr(err); }
  });
  $('#new-folder').addEventListener('click', async () => {
    const n = await prompt({ title: t('Nueva carpeta'), label: t('Nombre'), confirm: t('Crear') });
    if (n) { try { await POST(`/api/servers/${s.id}/files/mkdir`, { path: join(n) }); load(); } catch (err) { toastErr(err); } }
  });
  $('#new-file').addEventListener('click', async () => {
    const n = await prompt({ title: t('Nuevo archivo'), label: t('Nombre'), placeholder: 'config.yml', confirm: t('Crear') });
    if (n) { try { await PUT(`/api/servers/${s.id}/files/content`, { path: join(n), content: '' }); await load(); openEditor(s, join(n), load); } catch (err) { toastErr(err); } }
  });
  const doUpload = async (fileList) => {
    const prog = $('#up-progress');
    for (const f of fileList) {
      mount(prog, html`<div style="padding:12px 20px"><div class="row between"><span>${t('Subiendo')} <b>${f.name}</b></span><span id="pct">0%</span></div><div class="bar progress"><i id="pbar" style="width:0"></i></div></div>`);
      try {
        await upload(`/api/servers/${s.id}/files/upload?path=${encodeURIComponent(join(f.name))}`, f, (p) => {
          $('#pct') && ($('#pct').textContent = `${Math.round(p * 100)}%`);
          $('#pbar') && ($('#pbar').style.width = `${p * 100}%`);
        });
        toast(t('{name} subido', { name: f.name }));
      } catch (err) { toastErr(err); }
    }
    mount(prog, '');
    load();
  };
  $('#up').addEventListener('change', (e) => doUpload([...e.target.files]));
  const fm = $('#fm');
  let depth = 0;
  fm.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; fm.classList.add('drag'); });
  fm.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; fm.classList.remove('drag'); } });
  fm.addEventListener('dragover', (e) => e.preventDefault());
  fm.addEventListener('drop', (e) => { e.preventDefault(); depth = 0; fm.classList.remove('drag'); if (e.dataTransfer.files.length) doUpload([...e.dataTransfer.files]); });
  await load();
}

export async function openEditor(s, path, onSaved) {
  let content;
  try { content = (await GET(`/api/servers/${s.id}/files/content?path=${encodeURIComponent(path)}`)).content; }
  catch (e) { return toastErr(e); }
  const { root, close } = modal({
    title: path,
    size: 'xl',
    body: html`<textarea class="editor" spellcheck="false" id="ed"></textarea><p class="dim" style="margin-top:8px;font-size:12px"><span class="kbd">Ctrl</span>+<span class="kbd">S</span> ${t('para guardar')}</p>`,
    foot: html`<button class="btn" data-close>${t('Cerrar')}</button><button class="btn primary" id="ed-save">${icon('check')}${t('Guardar')}</button>`,
  });
  const ta = root.querySelector('#ed');
  ta.value = content;
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); const p = ta.selectionStart; ta.setRangeText('  ', p, ta.selectionEnd, 'end'); }
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
  });
  const save = async () => {
    try { await PUT(`/api/servers/${s.id}/files/content`, { path, content: ta.value }); toast(t('Guardado')); onSaved?.(); }
    catch (e) { toastErr(e); }
  };
  root.querySelector('#ed-save').addEventListener('click', save);
  ta.focus();
  return close;
}

// =====================================================================
// PLUGINS / MODS (one-click installer)
// =====================================================================
async function pluginsTab(el, s) {
  const info = await GET(`/api/servers/${s.id}/plugins`);
  const kind = s.software === 'fabric' ? 'mods' : 'plugins';
  let source = info.sources[0]?.id;
  let offset = 0;
  mount(el, html`
  <div class="stack">
    <div class="card">
      <div class="card-head"><h3>${icon('box')}${t('Instalados')} <span class="pill">${info.folder}/</span></h3>
        <button class="btn sm" id="open-folder">${icon('folder')}${t('Abrir carpeta')}</button></div>
      <div id="installed"></div>
    </div>
    ${info.supported ? html`
    <div class="card">
      <div class="card-head" style="flex-wrap:wrap">
        <h3>${icon('puzzle')}${kind === 'mods' ? t('Tienda de mods') : t('Tienda de plugins')}</h3>
        <div class="seg" id="sources">${info.sources.map((x) => html`<button data-src="${x.id}" class="${x.id === source ? 'active' : ''}">${x.name}</button>`)}</div>
      </div>
      <div class="card-body stack">
        <form id="search-form" class="input-group"><input class="input" id="q" placeholder="${t('Buscar: EssentialsX, LuckPerms, WorldEdit, Geyser...')}"><button class="btn primary">${icon('search')}${t('Buscar')}</button></form>
        <div class="row wrap" id="quick">${(kind === 'mods' ? ['Lithium', 'FerriteCore', 'Fabric API', 'Chunky', 'Simple Voice Chat'] : ['EssentialsX', 'LuckPerms', 'WorldEdit', 'Vault', 'Geyser', 'CoreProtect', 'ViaVersion']).map((q) => html`<button class="btn sm ghost" data-q="${q}">${q}</button>`)}</div>
        <div class="market" id="results"></div>
        <div class="row" style="justify-content:center"><button class="btn hidden" id="more">${t('Cargar más')}</button></div>
      </div>
    </div>` : html`<div class="card empty">${icon('puzzle')}<h3>${t('Sin tienda para este software')}</h3><p>${t('Sube tus plugins o mods .jar manualmente en Archivos.')}</p></div>`}
  </div>`);
  const loadInstalled = async () => {
    const r = await GET(`/api/servers/${s.id}/plugins`);
    mount($('#installed'), r.plugins.length ? html`<div class="table-wrap"><table class="table"><tbody>${r.plugins.map((p) => html`
      <tr><td><div class="file-name">${icon('puzzle')}<span class="${p.enabled ? '' : 'dim'}">${p.file.replace(/\.disabled$/, '')}</span></div></td>
      <td class="muted">${bytes(p.size)}</td>
      <td>${p.enabled ? html`<span class="pill online"><span class="dot"></span>${t('Activo')}</span>` : html`<span class="pill">${t('Desactivado')}</span>`}</td>
      <td class="actions"><button class="btn sm" data-toggle="${p.file}">${p.enabled ? t('Desactivar') : t('Activar')}</button>
      <button class="btn sm ghost" data-del="${p.file}">${icon('trash')}</button></td></tr>`)}</tbody></table></div>`
      : html`<div class="empty" style="padding:30px">${t('Todavía no hay nada instalado. ¡Busca abajo!')}</div>`);
  };
  $('#installed').addEventListener('click', async (e) => {
    const tg = e.target.closest('[data-toggle]');
    const dl = e.target.closest('[data-del]');
    try {
      if (tg) { await POST(`/api/servers/${s.id}/plugins/toggle`, { file: tg.dataset.toggle }); toast(t('Cambios aplicados; reinicia el servidor')); loadInstalled(); }
      if (dl && await confirmDialog({ title: t('¿Desinstalar?'), message: dl.dataset.del, danger: true, confirm: t('Borrar') })) {
        await POST(`/api/servers/${s.id}/plugins/delete`, { file: dl.dataset.del }); toast(t('Desinstalado')); loadInstalled();
      }
    } catch (err) { toastErr(err); }
  });
  $('#open-folder').addEventListener('click', () => { go(`/server/${s.id}/files`); setTimeout(() => {}, 0); });
  await loadInstalled();
  if (!info.supported) return;

  const search = async (append = false) => {
    const box = $('#results');
    if (!append) { offset = 0; mount(box, html`<div class="loading" style="grid-column:1/-1"><div class="spinner"></div></div>`); }
    try {
      const r = await GET(`/api/servers/${s.id}/plugins/search?source=${source}&q=${encodeURIComponent($('#q').value)}&offset=${offset}`);
      const cards = r.hits.map((p) => html`
        <div class="plugin">
          ${p.icon ? html`<img src="${p.icon}" alt="" data-name="${p.title}" loading="lazy" referrerpolicy="no-referrer">` : html`<div class="ph">${p.title.slice(0, 2)}</div>`}
          <div class="info">
            <b title="${p.title}">${p.title}</b>
            <p>${p.description || ''}</p>
            <div class="foot"><span class="dim" style="font-size:12px">${icon('download')} ${num(p.downloads)} ${p.author ? `· ${p.author}` : ''}</span>
            <button class="btn sm primary" data-install="${p.id}" ${p.external ? 'disabled title="externo"' : ''}>${icon('download')}${t('Instalar')}</button></div>
          </div>
        </div>`);
      if (append) box.insertAdjacentHTML('beforeend', html`${cards}`.value);
      else mount(box, r.hits.length ? html`${cards}` : html`<div class="empty" style="grid-column:1/-1">${t('Sin resultados')}</div>`);
      offset += r.hits.length;
      $('#more').classList.toggle('hidden', !(r.hits.length && offset < r.total));
    } catch (err) {
      mount(box, html`<div class="alert warn" style="grid-column:1/-1">${icon('alert')}<span>${err.message}</span></div>`);
    }
  };
  $('#sources').addEventListener('click', (e) => {
    const b = e.target.closest('[data-src]');
    if (!b) return;
    source = b.dataset.src;
    $$('#sources button').forEach((x) => x.classList.toggle('active', x === b));
    search();
  });
  $('#search-form').addEventListener('submit', (e) => { e.preventDefault(); search(); });
  $('#quick').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b) { $('#q').value = b.dataset.q; search(); } });
  $('#more').addEventListener('click', () => search(true));
  $('#results').addEventListener('click', (e) => {
    const b = e.target.closest('[data-install]');
    if (!b) return;
    busy(b, async () => {
      try {
        const r = await POST(`/api/servers/${s.id}/plugins/install`, { projectId: b.dataset.install, source });
        toast(t('{f} instalado. Reinicia para activarlo.', { f: r.file }));
        b.outerHTML = `<span class="pill online"><span class="dot"></span>${t('Instalado')}</span>`;
        loadInstalled();
      } catch (err) { toastErr(err); }
    });
  });
  search();
}

// =====================================================================
// PLAYERS
// =====================================================================
const head = (name, size = 40) => `https://mc-heads.net/avatar/${encodeURIComponent(name)}/${size}`;

async function playersTab(el, s) {
  const draw = async () => {
    const p = await GET(`/api/servers/${s.id}/players`);
    const online = current.state === 'online';
    mount(el, html`
    <div class="stack">
      ${!online ? html`<div class="alert warn">${icon('info')}<span>${t('El servidor está apagado: las acciones se aplicarán cuando esté encendido.')}</span></div>` : ''}
      <div class="card">
        <div class="card-head"><h3>${icon('gamepad')}${t('Conectados ahora')} <span class="pill online"><span class="dot"></span>${p.count || 0} / ${p.max || '—'}</span></h3>
          <button class="btn sm" id="refresh">${icon('restart')}${t('Actualizar')}</button></div>
        <div class="card-body">${p.online.length ? html`<div class="players-grid">${p.online.map((n) => html`
          <div class="player"><img src="${head(n)}" alt="" data-name="${n}" loading="lazy"><div class="pn">${n}<small>${p.ops.includes(n) ? '👑 OP' : t('Jugador')}</small></div>
            <div class="row" style="gap:4px">
              <button class="btn sm ghost icon" title="${p.ops.includes(n) ? 'Quitar OP' : 'Dar OP'}" data-a="${p.ops.includes(n) ? 'deop' : 'op'}" data-p="${n}">${icon('crown')}</button>
              <button class="btn sm ghost icon" title="Kick" data-a="kick" data-p="${n}">${icon('door')}</button>
              <button class="btn sm ghost icon" title="Ban" data-a="ban" data-p="${n}">${icon('ban')}</button>
            </div></div>`)}</div>` : html`<div class="empty" style="padding:24px">${t('No hay nadie conectado ahora mismo.')}</div>`}
        </div>
      </div>
      <div class="grid cols-2">
        <div class="card"><div class="card-head"><h3>${icon('crown')}${t('Operadores')}</h3></div><div class="card-body stack">
          <form class="input-group" data-add="op"><input class="input" placeholder="${t('Nombre del jugador')}" maxlength="16" required><button class="btn">${icon('plus')}OP</button></form>
          <div class="chips-list">${p.ops.length ? p.ops.map((n) => chip(n, 'deop')) : html`<span class="dim">${t('Ninguno')}</span>`}</div></div></div>
        <div class="card"><div class="card-head"><h3>${icon('shield')}Whitelist</h3>
          <div class="row"><button class="btn sm" data-cmd="whitelist on">${t('Activar')}</button><button class="btn sm ghost" data-cmd="whitelist off">${t('Desactivar')}</button></div></div>
          <div class="card-body stack">
          <form class="input-group" data-add="whitelist-add"><input class="input" placeholder="${t('Nombre del jugador')}" maxlength="16" required><button class="btn">${icon('plus')}${t('Añadir')}</button></form>
          <div class="chips-list">${p.whitelist.length ? p.whitelist.map((n) => chip(n, 'whitelist-remove')) : html`<span class="dim">${t('Vacía')}</span>`}</div></div></div>
        <div class="card"><div class="card-head"><h3>${icon('ban')}${t('Baneados')}</h3></div><div class="card-body stack">
          <form class="input-group" data-add="ban"><input class="input" placeholder="${t('Nombre del jugador')}" maxlength="16" required><button class="btn danger">${icon('ban')}Ban</button></form>
          <div class="chips-list">${p.banned.length ? p.banned.map((b) => chip(b.name, 'pardon', b.reason)) : html`<span class="dim">${t('Nadie')}</span>`}</div></div></div>
        <div class="card"><div class="card-head"><h3>${icon('history')}${t('Vistos recientemente')}</h3></div><div class="card-body">
          <div class="chips-list">${(p.recent || []).length ? p.recent.map((r) => html`<span class="name-chip" title="${ago(r.at)}"><img src="${head(r.name, 24)}" alt="" data-name="${r.name}">${r.name}<span class="dim" style="font-size:11px;padding-right:6px">${ago(r.at)}</span></span>`) : html`<span class="dim">${t('Sin datos todavía')}</span>`}</div></div></div>
      </div>
    </div>`);
    $('#refresh').addEventListener('click', draw);
  };
  const chip = (n, removeAction, title = '') => html`<span class="name-chip" title="${title}"><img src="${head(n, 24)}" alt="" data-name="${n}">${n}<button data-a="${removeAction}" data-p="${n}">${icon('x')}</button></span>`;
  const act = async (action, player) => {
    try {
      await POST(`/api/servers/${s.id}/players`, { action, player });
      toast(`${action} ${player}`);
      setTimeout(draw, 900);
    } catch (e) { toastErr(e); }
  };
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (b) {
      if (['ban', 'kick'].includes(b.dataset.a) && !(await confirmDialog({ title: `${b.dataset.a} ${b.dataset.p}?`, message: t('¿Seguro?'), danger: true, confirm: b.dataset.a }))) return;
      return act(b.dataset.a, b.dataset.p);
    }
    const c = e.target.closest('[data-cmd]');
    if (c) { try { await POST(`/api/servers/${s.id}/command`, { command: c.dataset.cmd }); toast(c.dataset.cmd); } catch (err) { toastErr(err); } }
  });
  el.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-add]');
    if (!f) return;
    e.preventDefault();
    const name = f.querySelector('input').value.trim();
    if (name) act(f.dataset.add, name);
  });
  await draw();
  const off = live.on('stats', (m) => { if (m.server === s.id && m.stats.players !== undefined && $('#refresh')) { /* soft refresh on change */ } });
  onLeave(off);
}

// =====================================================================
// BACKUPS
// =====================================================================
async function backupsTab(el, s) {
  const draw = async () => {
    const r = await GET(`/api/servers/${s.id}/backups`);
    mount(el, html`
    <div class="card">
      <div class="card-head"><h3>${icon('archive')}Backups <span class="pill">${r.backups.length} / ${r.limit}</span></h3>
        <form class="row" id="bk-form"><input class="input" name="label" placeholder="${t('Etiqueta (opcional)')}" style="width:200px;height:34px"><button class="btn primary sm" style="height:34px">${icon('plus')}${t('Crear backup')}</button></form></div>
      ${r.backups.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>${t('Archivo')}</th><th>${t('Tamaño')}</th><th>${t('Fecha')}</th><th></th></tr></thead><tbody>
        ${r.backups.map((b) => html`<tr><td><div class="file-name">${icon('archive')}<span class="mono">${b.name}</span></div></td><td class="muted">${bytes(b.size)}</td><td class="muted">${new Date(b.createdAt).toLocaleString()}</td>
          <td class="actions"><button class="btn sm" data-restore="${b.name}">${icon('history')}${t('Restaurar')}</button>
          <a class="btn sm ghost" href="/api/servers/${s.id}/backups/${encodeURIComponent(b.name)}/download">${icon('download')}</a>
          <button class="btn sm ghost" data-del="${b.name}">${icon('trash')}</button></td></tr>`)}
      </tbody></table></div>` : html`<div class="empty">${icon('archive')}<h3>${t('Sin backups')}</h3><p>${t('Crea uno ahora o programa backups automáticos en Tareas.')}</p></div>`}
      <div class="card-body" style="border-top:1px solid var(--border)"><p class="dim" style="font-size:12.5px">${icon('info')} ${t('Los backups en caliente pausan el autoguardado, guardan el mundo y comprimen todo en .tar.gz. Se conservan los últimos {n} (cámbialo en Ajustes).', { n: r.limit })}</p></div>
    </div>`);
    $('#bk-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button');
      busy(btn, async () => {
        try { await POST(`/api/servers/${s.id}/backups`, { label: e.target.label.value }); toast(t('Backup creado')); draw(); }
        catch (err) { toastErr(err); }
      });
    });
    el.querySelectorAll('[data-restore]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: t('¿Restaurar backup?'), message: t('Los archivos actuales se reemplazarán por los de {n}. El servidor debe estar apagado.', { n: b.dataset.restore }), danger: true, confirm: t('Restaurar') }))) return;
      busy(b, async () => { try { await POST(`/api/servers/${s.id}/backups/${encodeURIComponent(b.dataset.restore)}/restore`); toast(t('Backup restaurado')); } catch (err) { toastErr(err); } });
    }));
    el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: t('¿Borrar backup?'), message: b.dataset.del, danger: true, confirm: t('Borrar') }))) return;
      try { await DELETE(`/api/servers/${s.id}/backups/${encodeURIComponent(b.dataset.del)}`); draw(); } catch (err) { toastErr(err); }
    }));
  };
  await draw();
}

// =====================================================================
// SCHEDULES
// =====================================================================
const CRON_PRESETS = [
  ['0 4 * * *', 'Cada día a las 4:00'],
  ['0 */6 * * *', 'Cada 6 horas'],
  ['0 * * * *', 'Cada hora'],
  ['*/30 * * * *', 'Cada 30 minutos'],
  ['0 0 * * 0', 'Cada domingo'],
];
function describeCron(c) {
  const p = CRON_PRESETS.find(([x]) => x === c);
  return p ? t(p[1]) : c;
}

async function schedulesTab(el, s) {
  const ACTIONS = { restart: t('Reiniciar'), backup: t('Backup'), command: t('Comando'), broadcast: t('Anuncio'), start: t('Encender'), stop: t('Apagar') };
  const draw = async () => {
    const { schedules } = await GET(`/api/servers/${s.id}/schedules`);
    mount(el, html`
    <div class="grid" style="grid-template-columns:minmax(0,1fr) 360px;align-items:start">
      <div class="card">
        <div class="card-head"><h3>${icon('clock')}${t('Tareas programadas')}</h3></div>
        ${schedules.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>${t('Nombre')}</th><th>${t('Cuándo')}</th><th>${t('Acción')}</th><th>${t('Última vez')}</th><th></th></tr></thead><tbody>
          ${schedules.map((x) => html`<tr>
            <td><b>${x.name}</b>${x.payload ? html`<div class="dim mono" style="font-size:11.5px">${x.payload}</div>` : ''}</td>
            <td><code>${x.cron}</code><div class="dim" style="font-size:11.5px">${describeCron(x.cron)}</div></td>
            <td><span class="pill violet">${ACTIONS[x.action]}</span></td>
            <td class="muted" style="font-size:12.5px">${x.lastRun ? ago(x.lastRun) : '—'} ${x.lastResult && x.lastResult !== 'ok' ? html`<div style="color:#fca5a5">${x.lastResult}</div>` : ''}</td>
            <td class="actions">
              <label class="switch" title="${t('Activa')}"><input type="checkbox" data-toggle="${x.id}" ${x.enabled ? 'checked' : ''}><span class="track"></span></label>
              <button class="btn sm ghost" data-run="${x.id}" title="${t('Ejecutar ahora')}">${icon('play')}</button>
              <button class="btn sm ghost" data-del="${x.id}">${icon('trash')}</button></td></tr>`)}
        </tbody></table></div>` : html`<div class="empty">${icon('clock')}<h3>${t('Sin tareas')}</h3><p>${t('Automatiza reinicios, backups y anuncios.')}</p></div>`}
      </div>
      <form class="card card-body stack" id="sch-form">
        <h3>${icon('plus')} ${t('Nueva tarea')}</h3>
        <label class="field">${t('Nombre')}<input class="input" name="name" placeholder="${t('Reinicio diario')}"></label>
        <label class="field">${t('Acción')}<select class="input" name="action">${Object.entries(ACTIONS).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></label>
        <label class="field">${t('Cuándo')} <small>cron: min hora día mes díaSemana</small>
          <select class="input" id="preset">${CRON_PRESETS.map(([c, l]) => html`<option value="${c}">${t(l)}</option>`)}<option value="">${t('Personalizado...')}</option></select>
          <input class="input mono" name="cron" value="0 4 * * *" required></label>
        <label class="field">${t('Datos')} <small>${t('Comando, mensaje del anuncio o aviso antes de reiniciar')}</small><input class="input" name="payload" placeholder="say ¡Reinicio en 10 segundos!"></label>
        <button class="btn primary">${icon('plus')}${t('Crear tarea')}</button>
      </form>
    </div>`);
    $('#preset').addEventListener('change', (e) => { if (e.target.value) $('#sch-form').cron.value = e.target.value; else $('#sch-form').cron.focus(); });
    $('#sch-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await POST(`/api/servers/${s.id}/schedules`, formData(e.target)); toast(t('Tarea creada')); draw(); } catch (err) { toastErr(err); }
    });
    el.querySelectorAll('[data-toggle]').forEach((cb) => cb.addEventListener('change', async () => {
      try { await PATCH(`/api/servers/${s.id}/schedules/${cb.dataset.toggle}`, { enabled: cb.checked }); } catch (err) { toastErr(err); }
    }));
    el.querySelectorAll('[data-run]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
      try { await POST(`/api/servers/${s.id}/schedules/${b.dataset.run}/run`); toast(t('Tarea ejecutada')); draw(); } catch (err) { toastErr(err); }
    })));
    el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      try { await DELETE(`/api/servers/${s.id}/schedules/${b.dataset.del}`); draw(); } catch (err) { toastErr(err); }
    }));
  };
  await draw();
}

// =====================================================================
// NETWORK: tunnel (hide IP) + custom domain
// =====================================================================
async function networkTab(el, s) {
  const draw = async () => {
    const n = await GET(`/api/servers/${s.id}/network`);
    const tun = n.tunnel || {};
    const ts = n.tunnelState || {};
    const pubAddr = tun.enabled ? `${(tun.relay || '').replace(/:\d+$/, '')}:${tun.remotePort}` : null;
    mount(el, html`
    <div class="stack">
      <div class="card card-body stack">
        <div class="row between wrap"><h2 class="row">${icon('shield')} ${t('Protege tu IP real')}</h2>
          ${tun.enabled ? html`<span class="pill ${ts.state === 'online' ? 'online' : ts.state}"><span class="dot"></span>${t('Túnel')}: ${ts.state}</span>` : html`<span class="pill crashed"><span class="dot"></span>${t('IP expuesta si abres puertos')}</span>`}</div>
        <div class="diagram">
          <div class="node">${icon('users')}<b>${t('Jugadores')}</b><span class="dim">${n.domain?.hostname || pubAddr || '—'}</span></div>
          <span class="arrow">──▶</span>
          <div class="node">${icon('cloud')}<b>Astro Relay</b><span class="dim">${t('VPS (IP pública)')}</span></div>
          <span class="arrow">◀══ ${t('túnel saliente')} ══</span>
          <div class="node hidden-ip">${icon('pc')}<b>${t('Tu PC / servidor')}</b><span class="dim">${t('IP oculta · sin abrir puertos')}</span></div>
        </div>
        <div class="option-cards">
          <div class="option-card recommended"><div class="oc-icon">${icon('shield')}</div><b>Astro Relay <span class="pill online" style="height:20px;font-size:10.5px">${t('Recomendado')}</span></b>
            <p>${t('Instala Astro en un VPS barato (o usa uno gratis) y ejecuta')} <code>astro relay</code>. ${t('Tus jugadores solo ven la IP del VPS. Soporta PROXY protocol para ver la IP real de cada jugador.')}</p></div>
          <div class="option-card"><div class="oc-icon">${icon('globe')}</div><b>playit.gg</b>
            <p>${t('Alternativa sin VPS: crea un túnel Minecraft Java en playit.gg apuntando a')} <code>127.0.0.1:${s.port}</code>. ${t('Gratis, con su propia dirección.')}</p></div>
          <div class="option-card"><div class="oc-icon">${icon('router')}</div><b>${t('Abrir puerto')} ${s.port}</b>
            <p>${t('Funciona, pero expone la IP de tu casa a cualquiera que entre: riesgo de DDoS y doxxing. Úsalo solo en un VPS.')}</p></div>
        </div>
      </div>

      <div class="grid cols-2" style="align-items:start">
        <form class="card" id="tun-form">
          <div class="card-head"><h3>${icon('zap')}Astro Tunnel</h3>${sw('enabled', tun.enabled, t('Activado'))}</div>
          <div class="card-body stack">
            ${n.defaultRelay ? html`<div class="alert info">${icon('info')}<div>${t('Hay un relay por defecto configurado:')} <code>${n.defaultRelay.host}</code> <button type="button" class="btn sm primary" id="use-default" style="margin-left:6px">${t('Usarlo')}</button></div></div>` : ''}
            <label class="field">${t('Dirección del relay')} <small>host:puerto de control</small><input class="input mono" name="relay" value="${tun.relay || ''}" placeholder="203.0.113.10:7000"></label>
            <label class="field">${t('Token del relay')}<input class="input mono" name="token" type="password" value="${tun.token || ''}" placeholder="${t('El que muestra astro relay')}" autocomplete="off"></label>
            <label class="field">${t('Puerto público en el relay')}<input class="input" name="remotePort" type="number" value="${tun.remotePort || s.port}"></label>
            ${sw('proxyProtocol', tun.proxyProtocol, t('PROXY protocol v2'), t('Envía la IP real del jugador (activa proxy-protocol en Paper/Velocity)'))}
            ${ts.error ? html`<div class="alert danger">${icon('alert')}<span>${ts.error}</span></div>` : ''}
            <button class="btn primary">${icon('check')}${t('Guardar túnel')}</button>
          </div>
        </form>

        <form class="card" id="dom-form">
          <div class="card-head"><h3>${icon('globe')}${t('Dominio personalizado')}</h3>${n.domain ? html`<button type="button" class="btn sm ghost" id="dom-del">${icon('trash')}</button>` : ''}</div>
          <div class="card-body stack">
            <label class="field">${t('Dominio')} <small>${t('ej: play.tuservidor.com')}</small><input class="input" name="hostname" value="${n.domain?.hostname || ''}" placeholder="play.midominio.com" required></label>
            <label class="field">${t('Apuntar a')} <small>${t('IP/host del relay (recomendado) o de tu VPS')}</small><input class="input mono" name="target" value="${n.domain?.target || (tun.relay || '').replace(/:\d+$/, '')}" placeholder="203.0.113.10"></label>
            <label class="field">${t('Proveedor DNS')}<select class="input" name="provider">
              <option value="cloudflare" ${n.cloudflare ? '' : 'disabled'} ${n.domain?.provider === 'cloudflare' || (!n.domain && n.cloudflare) ? 'selected' : ''}>Cloudflare — ${t('automático')}${n.cloudflare ? '' : ' (' + t('configúralo en Ajustes') + ')'}</option>
              <option value="manual" ${n.domain?.provider === 'manual' || !n.cloudflare ? 'selected' : ''}>${t('Manual — te digo qué registros crear')}</option></select></label>
            <button class="btn primary">${icon('link')}${t('Configurar dominio')}</button>
            ${n.domain ? html`<div class="sep"></div><b>${t('Registros DNS')}</b>
              <div class="table-wrap"><table class="table records"><thead><tr><th>${t('Tipo')}</th><th>${t('Nombre')}</th><th>${t('Valor')}</th></tr></thead><tbody>
              ${n.domain.manual.map((r) => html`<tr><td><span class="tag">${r.type}</span></td><td class="mono" style="font-size:12px">${r.name}</td><td>${r.value}<div class="dim" style="font-family:var(--sans);font-size:11px">${r.note}</div></td></tr>`)}
              </tbody></table></div>
              ${n.domain.provider === 'cloudflare' ? html`<div class="alert success">${icon('check')}<span>${t('Registros creados automáticamente en Cloudflare ({z}).', { z: n.domain.zone })}</span></div>` : ''}
              <div class="alert info">${icon('gamepad')}<span>${t('Tus jugadores entran con')} <b>${n.domain.hostname}</b> ${t('(sin puerto, gracias al registro SRV).')}</span></div>` : ''}
          </div>
        </form>
      </div>

      <div class="card card-body">
        <h3 style="margin-bottom:12px">${icon('pc')} ${t('Direcciones locales (misma red / LAN)')}</h3>
        <div class="chips-list">${n.local.map((a) => html`<span class="chip-copy" data-copy="${a}">${icon('copy')}${a}</span>`)}<span class="chip-copy" data-copy="127.0.0.1:${s.port}">${icon('copy')}127.0.0.1:${s.port}</span></div>
      </div>
    </div>`);
    el.querySelectorAll('[data-copy]').forEach((c) => c.addEventListener('click', () => copy(c.dataset.copy)));
    $('#use-default')?.addEventListener('click', async () => {
      try { await PUT(`/api/servers/${s.id}/tunnel`, { enabled: true, useDefaultRelay: true, remotePort: Number($('#tun-form').remotePort.value) }); toast(t('Túnel activado')); setTimeout(draw, 1200); } catch (e) { toastErr(e); }
    });
    $('#tun-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await PUT(`/api/servers/${s.id}/tunnel`, formData(e.target)); toast(t('Túnel guardado')); setTimeout(draw, 1200); } catch (err) { toastErr(err); }
    });
    $('#dom-form').addEventListener('submit', (e) => {
      e.preventDefault();
      busy(e.target.querySelector('button.primary'), async () => {
        try { await PUT(`/api/servers/${s.id}/domain`, formData(e.target)); toast(t('Dominio configurado')); draw(); } catch (err) { toastErr(err); }
      });
    });
    $('#dom-del')?.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: t('¿Quitar dominio?'), message: t('Si lo creaste con Cloudflare, se borrarán los registros.'), danger: true }))) return;
      try { await DELETE(`/api/servers/${s.id}/domain`); draw(); } catch (err) { toastErr(err); }
    });
  };
  await draw();
}

// =====================================================================
// PROPERTIES
// =====================================================================
const PROP_LABELS = {
  motd: 'MOTD (mensaje del día)', 'max-players': 'Jugadores máximos', gamemode: 'Modo de juego', difficulty: 'Dificultad', hardcore: 'Hardcore', pvp: 'PvP',
  'allow-flight': 'Permitir volar', 'spawn-protection': 'Protección del spawn', 'view-distance': 'Distancia de visión', 'simulation-distance': 'Distancia de simulación',
  'online-mode': 'Modo online (cuentas premium)', 'white-list': 'Whitelist', 'enforce-whitelist': 'Forzar whitelist', 'enforce-secure-profile': 'Perfil seguro (chat firmado)',
  'level-name': 'Nombre del mundo', 'level-seed': 'Semilla', 'level-type': 'Tipo de mundo', 'generate-structures': 'Generar estructuras', 'allow-nether': 'Permitir Nether',
  'spawn-monsters': 'Generar monstruos', 'enable-command-block': 'Bloques de comandos',
};
const GROUPS = { general: 'General', game: 'Juego', performance: 'Rendimiento', security: 'Seguridad', world: 'Mundo' };

async function propertiesTab(el, s) {
  if (s.software === 'velocity') {
    mount(el, html`<div class="card empty">${icon('sliders')}<h3>Velocity</h3><p>${t('Edita velocity.toml desde Archivos.')}</p><button class="btn primary" style="margin-top:14px" id="ed">${icon('edit')}velocity.toml</button></div>`);
    $('#ed').addEventListener('click', () => openEditor(s, 'velocity.toml'));
    return;
  }
  const { values, fields } = await GET(`/api/servers/${s.id}/properties`);
  if (!Object.keys(values).length) {
    mount(el, html`<div class="card empty">${icon('sliders')}<h3>${t('Aún no hay server.properties')}</h3><p>${t('Enciende el servidor una vez para generarlo.')}</p></div>`);
    return;
  }
  const input = (f) => {
    const v = values[f.key] ?? '';
    if (f.type === 'bool') return sw(f.key, v === 'true', t(PROP_LABELS[f.key] || f.key));
    if (f.type === 'select') return html`<label class="field">${t(PROP_LABELS[f.key] || f.key)}<select class="input" name="${f.key}">${f.options.map((o) => html`<option ${o === v ? 'selected' : ''}>${o}</option>`)}</select></label>`;
    return html`<label class="field">${t(PROP_LABELS[f.key] || f.key)}<input class="input" name="${f.key}" type="${f.type === 'number' ? 'number' : 'text'}" value="${v}"></label>`;
  };
  mount(el, html`
    <form id="props" class="stack">
      <div class="alert info">${icon('info')}<span>${t('Los cambios se aplican al reiniciar el servidor. El puerto se gestiona desde Ajustes.')}</span></div>
      <div class="grid cols-2">
      ${Object.entries(GROUPS).map(([g, label]) => html`
        <div class="card"><div class="card-head"><h3>${t(label)}</h3></div><div class="card-body stack">
          ${fields.filter((f) => f.group === g).map(input)}
        </div></div>`)}
      <div class="card"><div class="card-head"><h3>${t('Avanzado')}</h3></div><div class="card-body stack">
        <p class="muted">${t('Para el resto de opciones edita el archivo completo.')}</p>
        <button type="button" class="btn" id="raw">${icon('edit')}server.properties</button></div></div>
      </div>
      <div class="row" style="position:sticky;bottom:16px;justify-content:flex-end"><button class="btn primary lg">${icon('check')}${t('Guardar propiedades')}</button></div>
    </form>`);
  $('#raw').addEventListener('click', () => openEditor(s, 'server.properties'));
  $('#props').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    for (const k in d) if (typeof d[k] === 'boolean') d[k] = String(d[k]);
    try {
      const r = await PUT(`/api/servers/${s.id}/properties`, { values: d });
      toast(r.restartRequired ? t('Guardado. Reinicia para aplicar.') : t('Guardado'));
    } catch (err) { toastErr(err); }
  });
}

// =====================================================================
// ACCESS (sub-users)
// =====================================================================
async function accessTab(el, s) {
  const draw = async () => {
    const { subusers } = await GET(`/api/servers/${s.id}/subusers`);
    mount(el, html`
    <div class="grid cols-2" style="align-items:start">
      <div class="card"><div class="card-head"><h3>${icon('share')}${t('Usuarios con acceso')}</h3></div>
        <div class="card-body stack">
          <p class="muted">${t('Comparte este servidor con otros usuarios del panel: podrán usar la consola, archivos, plugins, jugadores y backups (no borrarlo).')}</p>
          <form class="input-group" id="add-sub"><input class="input" name="username" placeholder="${t('Usuario del panel')}" required><button class="btn primary">${icon('plus')}${t('Dar acceso')}</button></form>
          ${subusers.length ? html`<div class="chips-list">${subusers.map((u) => html`<span class="name-chip" style="padding-left:10px">${icon('user')} ${u.username}<button data-rm="${u.id}">${icon('x')}</button></span>`)}</div>` : html`<p class="dim">${t('Solo el dueño y los administradores tienen acceso.')}</p>`}
        </div></div>
      <div class="card"><div class="card-head"><h3>${icon('terminal')}${t('Acceso por terminal')}</h3></div>
        <div class="card-body stack">
          <p class="muted">${t('Controla este servidor desde cualquier terminal con la CLI de Astro y una API key (Mi cuenta → API keys).')}</p>
          <div class="code-block">astro login ${location.origin}
astro console ${s.id}
astro cmd ${s.id} say Hola!</div>
        </div></div>
    </div>`);
    $('#add-sub').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await POST(`/api/servers/${s.id}/subusers`, formData(e.target)); toast(t('Acceso concedido')); draw(); } catch (err) { toastErr(err); }
    });
    el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => {
      try { await DELETE(`/api/servers/${s.id}/subusers/${b.dataset.rm}`); draw(); } catch (err) { toastErr(err); }
    }));
  };
  await draw();
}

// =====================================================================
// SETTINGS
// =====================================================================
async function settingsTab(el, s) {
  const admin = state.user.role === 'admin';
  const users = admin ? (await GET('/api/users')).users : [];
  let versions = [];
  try { if (s.software !== 'custom') versions = (await GET(`/api/software/${s.software}/versions`)).versions; } catch { /* offline */ }
  if (versions.length && !versions.includes(s.version)) versions.unshift(s.version);
  const totalMb = Math.floor((state.system?.host?.memory?.total || 16 * 1024 ** 3) / 1048576);
  mount(el, html`
  <form id="set" class="stack">
    <div class="grid cols-2" style="align-items:start">
      <div class="card"><div class="card-head"><h3>${icon('server')}${t('General')}</h3></div><div class="card-body stack">
        <label class="field">${t('Nombre')}<input class="input" name="name" value="${s.name}" maxlength="48"></label>
        <label class="field">${t('Memoria RAM')} <b id="mem-v">${s.memory} MB</b><input type="range" name="memory" min="512" max="${Math.max(totalMb, s.memory)}" step="256" value="${s.memory}"></label>
        <label class="field">${t('Puerto')}<input class="input" type="number" name="port" value="${s.port}" min="1024" max="65535"></label>
        <label class="field">${t('Backups a conservar')}<input class="input" type="number" name="backupLimit" value="${s.backupLimit || 10}" min="1" max="100"></label>
        ${sw('autoStart', s.autoStart, t('Encender al iniciar Astro'))}
        ${sw('autoRestart', s.autoRestart !== false, t('Reiniciar automáticamente si crashea'), t('Protección anti-bucle: máximo 3 reinicios en 10 min'))}
      </div></div>
      <div class="card"><div class="card-head"><h3>${icon('cpu')}${t('Software y Java')}</h3></div><div class="card-body stack">
        ${s.software !== 'custom' ? html`<label class="field">${t('Versión')} <small>${t('Cambiarla reinstala el jar (tu mundo se conserva)')}</small>
          ${versions.length ? html`<select class="input" name="version">${versions.map((v) => html`<option ${v === s.version ? 'selected' : ''}>${v}</option>`)}</select>` : html`<input class="input" name="version" value="${s.version}">`}</label>`
          : html`<label class="field">${t('Archivo jar')}<input class="input mono" name="jar" value="${s.jar || 'server.jar'}"></label>`}
        ${sw('optimizedFlags', s.optimizedFlags !== false, t('Flags de JVM optimizados (Aikar)'), t('Mejor rendimiento del recolector de basura'))}
        <label class="field">${t('Argumentos JVM extra')}<input class="input mono" name="jvmArgs" value="${s.jvmArgs || ''}" placeholder="-Dpaper.disableChannelLimit=true"></label>
        <label class="field">${t('Versión de Java')} <small>${t('Vacío = automático según la versión de Minecraft')}</small><input class="input" type="number" name="javaVersion" value="${s.javaVersion || ''}" placeholder="auto"></label>
        <div class="row wrap"><button type="button" class="btn" id="reinstall">${icon('download')}${t('Reinstalar jar')}</button>
          ${!s.eula ? html`<button type="button" class="btn warn" id="eula">${icon('check')}${t('Aceptar EULA')}</button>` : html`<span class="pill online"><span class="dot"></span>EULA ${t('aceptado')}</span>`}</div>
      </div></div>
      ${admin ? html`<div class="card"><div class="card-head"><h3>${icon('lock')}${t('Solo administradores')}</h3></div><div class="card-body stack">
        <label class="field">${t('Dueño')}<select class="input" name="ownerId">${users.map((u) => html`<option value="${u.id}" ${u.id === s.ownerId ? 'selected' : ''}>${u.username}</option>`)}</select></label>
        <label class="field">${t('Aislamiento')}<select class="input" name="runtime"><option value="native" ${s.runtime === 'native' ? 'selected' : ''}>${t('Nativo')}</option><option value="docker" ${s.runtime === 'docker' ? 'selected' : ''}>Docker</option></select></label>
        <label class="field">${t('Límite de CPU')} <small>% (100 = 1 núcleo, 0 = sin límite, solo Docker)</small><input class="input" type="number" name="cpuLimit" value="${s.cpuLimit || 0}" min="0"></label>
        <label class="field">${t('Ruta de Java personalizada')}<input class="input mono" name="javaPath" value="${s.javaPath || ''}" placeholder="/usr/lib/jvm/java-21/bin/java"></label>
      </div></div>` : ''}
      <div class="card" style="border-color:rgba(239,68,68,.35)"><div class="card-head"><h3 style="color:#fca5a5">${icon('alert')}${t('Zona peligrosa')}</h3></div><div class="card-body stack">
        <p class="muted">${t('Borrar el servidor elimina todos sus archivos, mundos y backups. No se puede deshacer.')}</p>
        <button type="button" class="btn danger" id="del">${icon('trash')}${t('Borrar servidor')}</button>
      </div></div>
    </div>
    <div class="row" style="position:sticky;bottom:16px;justify-content:flex-end"><button class="btn primary lg">${icon('check')}${t('Guardar cambios')}</button></div>
  </form>`);
  const mem = el.querySelector('[name=memory]');
  mem.addEventListener('input', () => { $('#mem-v').textContent = `${mem.value} MB`; });
  $('#set').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    if (d.javaVersion === '') d.javaVersion = null;
    if (d.version && d.version !== s.version && !(await confirmDialog({ title: t('¿Cambiar versión?'), message: t('Se descargará {v}. Haz un backup antes: algunas actualizaciones no tienen vuelta atrás.', { v: d.version }), confirm: t('Cambiar') }))) return;
    try { await PATCH(`/api/servers/${s.id}`, d); toast(t('Cambios guardados')); go(`/server/${s.id}/settings`); location.reload(); } catch (err) { toastErr(err); }
  });
  $('#reinstall').addEventListener('click', async () => {
    if (!(await confirmDialog({ title: t('¿Reinstalar?'), message: t('Se volverá a descargar el jar del servidor. Tus mundos y configuraciones no se tocan.') }))) return;
    try { await POST(`/api/servers/${s.id}/install`, { force: true }); toast(t('Reinstalando...')); go(`/server/${s.id}/console`); } catch (err) { toastErr(err); }
  });
  $('#eula')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'EULA', message: t('¿Aceptas el EULA de Minecraft (https://aka.ms/MinecraftEULA)?'), confirm: t('Acepto') }))) return;
    try { await POST(`/api/servers/${s.id}/install`, { acceptEula: true }); toast(t('EULA aceptado')); } catch (err) { toastErr(err); }
  });
  $('#del').addEventListener('click', async () => {
    const confirm = await confirmDialog({ title: t('¿Borrar {n}?', { n: s.name }), message: t('Se borrarán todos los archivos, mundos y backups.'), danger: true, confirm: t('Borrar para siempre'), typeToConfirm: s.name });
    if (!confirm) return;
    try { await DELETE(`/api/servers/${s.id}`, { confirm }); toast(t('Servidor borrado')); go('/servers'); } catch (err) { toastErr(err); }
  });
}
