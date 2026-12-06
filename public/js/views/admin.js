// Admin pages: users, panel settings, audit log.
import { html, icon, mount, $, toast, toastErr, modal, busy, confirmDialog, formData, sw, ago, bytes, copy } from '../ui.js';
import { GET, POST, PATCH, DELETE } from '../api.js';
import { t } from '../i18n.js';
import { state, setCrumbs } from '../app.js';

// ---------------- users ----------------
export async function usersPage(el) {
  setCrumbs(t('Administración'), t('Usuarios'));
  const draw = async () => {
    const { users } = await GET('/api/users');
    mount(el, html`
    <div class="page-head"><div><h1>${t('Usuarios')}</h1><p>${t('Crea cuentas para tus amigos o clientes y limita cuántos servidores y RAM pueden usar.')}</p></div>
      <button class="btn primary" id="new-user">${icon('plus')}${t('Nuevo usuario')}</button></div>
    <div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th>${t('Usuario')}</th><th>${t('Rol')}</th><th>${t('Servidores')}</th><th>${t('Límites')}</th><th>2FA</th><th>${t('Creado')}</th><th></th></tr></thead>
      <tbody>${users.map((u) => html`<tr>
        <td><div class="file-name">${icon('user')}<div><b>${u.username}</b>${u.email ? html`<div class="dim" style="font-size:12px">${u.email}</div>` : ''}</div></div></td>
        <td>${u.role === 'admin' ? html`<span class="pill violet">admin</span>` : html`<span class="pill">${t('usuario')}</span>`} ${u.disabled ? html`<span class="pill crashed">${t('desactivado')}</span>` : ''}</td>
        <td>${u.servers}</td>
        <td class="muted">${u.role === 'admin' || !u.limits ? '∞' : `${u.limits.servers} srv · ${bytes(u.limits.memory * 1048576, 0)}`}</td>
        <td>${u.totpEnabled ? html`<span class="pill online"><span class="dot"></span>${t('activo')}</span>` : html`<span class="dim">—</span>`}</td>
        <td class="muted">${ago(u.createdAt)}</td>
        <td class="actions"><button class="btn sm" data-edit="${u.id}">${icon('edit')}${t('Editar')}</button>${u.id !== state.user.id ? html`<button class="btn sm ghost" data-del="${u.id}" data-name="${u.username}">${icon('trash')}</button>` : ''}</td>
      </tr>`)}</tbody></table></div></div>`);
    $('#new-user').addEventListener('click', () => userModal(null, draw));
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => userModal(users.find((u) => u.id === b.dataset.edit), draw)));
    el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: t('¿Borrar usuario?'), message: b.dataset.name, danger: true, confirm: t('Borrar') }))) return;
      try { await DELETE(`/api/users/${b.dataset.del}`); toast(t('Usuario borrado')); draw(); } catch (e) { toastErr(e); }
    }));
  };
  await draw();
}

function userModal(u, done) {
  const editing = !!u;
  const { root, close } = modal({
    title: editing ? `${t('Editar')} ${u.username}` : t('Nuevo usuario'),
    body: html`<form class="stack" id="uf">
      ${editing ? '' : html`<label class="field">${t('Usuario')}<input class="input" name="username" required minlength="3"></label>`}
      <label class="field">Email<input class="input" name="email" type="email" value="${u?.email || ''}"></label>
      <label class="field">${editing ? t('Nueva contraseña (opcional)') : t('Contraseña')}<input class="input" name="password" type="password" ${editing ? '' : 'required'} minlength="8" autocomplete="new-password"></label>
      <label class="field">${t('Rol')}<select class="input" name="role"><option value="user" ${u?.role !== 'admin' ? 'selected' : ''}>${t('Usuario — solo sus servidores')}</option><option value="admin" ${u?.role === 'admin' ? 'selected' : ''}>${t('Administrador — acceso total')}</option></select></label>
      <div class="grid cols-2">
        <label class="field">${t('Máx. servidores')}<input class="input" type="number" name="servers" min="0" value="${u?.limits?.servers ?? 3}"></label>
        <label class="field">${t('Máx. RAM total (MB)')}<input class="input" type="number" name="memory" min="0" step="512" value="${u?.limits?.memory ?? 8192}"></label>
      </div>
      ${editing ? html`${sw('disabled', u.disabled, t('Cuenta desactivada'))}${u.totpEnabled ? sw('resetTotp', false, t('Quitar 2FA'), t('Si perdió su móvil')) : ''}` : ''}
    </form>`,
    foot: html`<button class="btn" data-close>${t('Cancelar')}</button><button class="btn primary" id="uf-save">${icon('check')}${t('Guardar')}</button>`,
  });
  root.querySelector('#uf-save').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const d = formData(root.querySelector('#uf'));
    const body = { email: d.email, role: d.role, limits: { servers: d.servers, memory: d.memory } };
    if (d.password) body.password = d.password;
    try {
      if (editing) await PATCH(`/api/users/${u.id}`, { ...body, disabled: d.disabled, resetTotp: d.resetTotp });
      else await POST('/api/users', { ...body, username: d.username });
      toast(t('Guardado'));
      close();
      done();
    } catch (err) { toastErr(err); }
  }));
}

// ---------------- settings ----------------
export async function settingsPage(el) {
  setCrumbs(t('Administración'), t('Ajustes'));
  const [s, sys] = await Promise.all([GET('/api/settings'), GET('/api/system')]);
  const rs = sys.relay || {};
  mount(el, html`
  <div class="page-head"><div><h1>${t('Ajustes del panel')}</h1><p>${t('Configuración global de este nodo de Astro Hosting.')}</p></div></div>
  <form id="sf" class="stack">
    <div class="grid cols-2" style="align-items:start">
      <div class="card"><div class="card-head"><h3>${icon('server')}${t('Sistema')}</h3></div><div class="card-body stack-sm" style="font-size:13px">
        <div class="row between"><span class="muted">Host</span><b>${sys.host.hostname}</b></div>
        <div class="row between"><span class="muted">${t('Sistema')}</span><span>${sys.host.platform}</span></div>
        <div class="row between"><span class="muted">CPU</span><span>${sys.host.cpuModel} · ${sys.host.cpus}</span></div>
        <div class="row between"><span class="muted">RAM</span><span>${bytes(sys.host.memory.total)}</span></div>
        <div class="row between"><span class="muted">Node.js</span><span>${sys.node}</span></div>
        <div class="row between"><span class="muted">Docker</span>${sys.docker ? html`<span class="pill online"><span class="dot"></span>${t('disponible')}</span>` : html`<span class="pill">${t('no disponible')}</span>`}</div>
        <div class="row between"><span class="muted">${t('Datos')}</span><code>${sys.home}</code></div>
        <div class="sep"></div><b>Java</b>
        ${sys.java.length ? sys.java.map((j) => html`<div class="row between"><span class="pill violet">Java ${j.major}</span><code style="font-size:11px">${j.path}</code></div>`) : html`<div class="alert warn">${icon('alert')}<span>${t('No se encontró Java. Instala Java 21 (adoptium.net) o usa Docker.')}</span></div>`}
      </div></div>

      <div class="card"><div class="card-head"><h3>${icon('sliders')}${t('General')}</h3></div><div class="card-body stack">
        <label class="field">${t('URL pública del panel')} <small>${t('ej: https://panel.midominio.com')}</small><input class="input" name="publicUrl" value="${s.panel.publicUrl}"></label>
        ${sw('trustProxy', s.panel.trustProxy, t('Detrás de un proxy (Caddy, Nginx, Cloudflare)'), t('Usa X-Forwarded-For para la IP real del visitante'))}
        <label class="field">${t('Aislamiento por defecto')}<select class="input" name="runtime"><option value="native" ${s.runtime === 'native' ? 'selected' : ''}>${t('Nativo (Java en el host)')}</option><option value="docker" ${s.runtime === 'docker' ? 'selected' : ''}>${t('Docker (un contenedor por servidor)')}</option></select></label>
        <div class="grid cols-3">
          <label class="field">${t('RAM por defecto')}<input class="input" type="number" name="memory" value="${s.defaults.memory}"></label>
          <label class="field">${t('Puerto desde')}<input class="input" type="number" name="portRangeStart" value="${s.defaults.portRangeStart}"></label>
          <label class="field">${t('hasta')}<input class="input" type="number" name="portRangeEnd" value="${s.defaults.portRangeEnd}"></label>
        </div>
      </div></div>

      <div class="card"><div class="card-head"><h3>${icon('lock')}${t('Seguridad')}</h3></div><div class="card-body stack">
        ${sw('allowUserServerCreation', s.security.allowUserServerCreation, t('Los usuarios pueden crear servidores'), t('Respetando sus límites de servidores y RAM'))}
        <div class="grid cols-2">
          <label class="field">${t('Duración de sesión (horas)')}<input class="input" type="number" name="sessionHours" value="${s.security.sessionHours}"></label>
          <label class="field">${t('Subida máxima (MB)')}<input class="input" type="number" name="maxUploadMB" value="${s.security.maxUploadMB}"></label>
        </div>
      </div></div>

      <div class="card"><div class="card-head"><h3>${icon('cloud')}Cloudflare DNS</h3>${s.cloudflare.configured ? html`<span class="pill online"><span class="dot"></span>${t('conectado')}</span>` : ''}</div><div class="card-body stack">
        <p class="muted">${t('Crea un API token con permiso')} <code>Zone → DNS → Edit</code> ${t('en dash.cloudflare.com → My Profile → API Tokens. Astro creará los registros A y SRV por ti.')}</p>
        <label class="field">API token<input class="input mono" name="cfToken" type="password" placeholder="${s.cloudflare.configured ? '•••••••• (' + t('guardado') + ')' : ''}" autocomplete="off"></label>
      </div></div>

      <div class="card"><div class="card-head"><h3>${icon('zap')}${t('Relay por defecto (para túneles)')}</h3></div><div class="card-body stack">
        <p class="muted">${t('Si tienes un VPS con')} <code>astro relay</code>${t(', guárdalo aquí y cualquier servidor podrá activar el túnel con un clic.')}</p>
        <label class="field">${t('Dirección')}<input class="input mono" name="relayHost" value="${s.relay.host}" placeholder="203.0.113.10:7000"></label>
        <label class="field">Token<input class="input mono" name="relayToken" type="password" value="${s.relay.token}" autocomplete="off"></label>
      </div></div>

      <div class="card"><div class="card-head"><h3>${icon('shield')}${t('Este nodo como relay')}</h3>${rs.running ? html`<span class="pill online"><span class="dot"></span>${t('activo')} · ${(rs.tunnels || []).length} ${t('túneles')}</span>` : ''}</div><div class="card-body stack">
        <p class="muted">${t('Si este Astro corre en un VPS, puede ser el relay que oculta la IP de las PCs de tus amigos.')}</p>
        ${sw('relayEnabled', s.relayServer.enabled, t('Activar relay integrado'))}
        <div class="grid cols-2">
          <label class="field">${t('Puerto de control')}<input class="input" type="number" name="relayControlPort" value="${s.relayServer.controlPort || 7000}"></label>
          <label class="field">${t('Puertos públicos')}<input class="input mono" name="relayPorts" value="${s.relayServer.ports || '25565-25665'}"></label>
        </div>
        ${rs.error ? html`<div class="alert danger">${icon('alert')}<span>${rs.error}</span></div>` : ''}
        ${s.relayServer.token ? html`<button type="button" class="btn sm" id="show-relay-token">${icon('eye')}${t('Ver token del relay')}</button>` : ''}
        ${(rs.tunnels || []).length ? html`<table class="table"><tbody>${rs.tunnels.map((x) => html`<tr><td class="mono">${x.name}</td><td>:${x.port}</td><td>${x.players} ${t('conexiones')}</td></tr>`)}</tbody></table>` : ''}
      </div></div>
    </div>
    <div class="row" style="position:sticky;bottom:16px;justify-content:flex-end"><button class="btn primary lg">${icon('check')}${t('Guardar ajustes')}</button></div>
  </form>`);
  $('#show-relay-token')?.addEventListener('click', async () => {
    const { token } = await GET('/api/settings/relay-token');
    modal({ title: t('Token del relay'), body: html`<div class="secret">${token}</div><p class="muted" style="margin-top:12px">${t('En la otra máquina:')}</p><div class="code-block">astro tunnel &lt;servidor&gt; ${location.hostname}:${s.relayServer.controlPort || 7000} ${token}</div>`, foot: html`<button class="btn primary" id="cp">${icon('copy')}${t('Copiar')}</button>`, onMount: (r) => r.querySelector('#cp').addEventListener('click', () => copy(token)) });
  });
  $('#sf').addEventListener('submit', (e) => {
    e.preventDefault();
    const d = formData(e.target);
    const body = {
      runtime: d.runtime,
      panel: { publicUrl: d.publicUrl, trustProxy: d.trustProxy },
      defaults: { memory: d.memory, portRangeStart: d.portRangeStart, portRangeEnd: d.portRangeEnd },
      security: { sessionHours: d.sessionHours, maxUploadMB: d.maxUploadMB, allowUserServerCreation: d.allowUserServerCreation },
      relay: { host: d.relayHost, token: d.relayToken },
      relayServer: { enabled: d.relayEnabled, controlPort: d.relayControlPort, ports: d.relayPorts },
    };
    if (d.cfToken) body.cloudflare = { apiToken: d.cfToken };
    busy(e.target.querySelector('button.primary.lg'), async () => {
      try { await PATCH('/api/settings', body); toast(t('Ajustes guardados')); settingsPage(el); } catch (err) { toastErr(err); }
    });
  });
}

// ---------------- audit ----------------
export async function auditPage(el) {
  setCrumbs(t('Administración'), t('Auditoría'));
  const { entries } = await GET('/api/audit');
  mount(el, html`
  <div class="page-head"><div><h1>${t('Registro de auditoría')}</h1><p>${t('Quién hizo qué y cuándo. Últimos 300 eventos.')}</p></div></div>
  <div class="card"><div class="table-wrap"><table class="table">
    <thead><tr><th>${t('Fecha')}</th><th>${t('Usuario')}</th><th>${t('Acción')}</th><th>${t('Detalles')}</th></tr></thead>
    <tbody>${entries.length ? entries.map((e) => html`<tr>
      <td class="muted" title="${e.at}">${new Date(e.at).toLocaleString()}</td>
      <td><b>${e.username}</b></td>
      <td><span class="pill ${e.action.includes('failed') || e.action.includes('delete') ? 'crashed' : 'violet'}">${e.action}</span></td>
      <td class="mono dim" style="font-size:12px">${Object.entries(e.details || {}).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join('  ')}</td>
    </tr>`) : html`<tr><td colspan="4"><div class="empty">${t('Sin eventos')}</div></td></tr>`}</tbody>
  </table></div></div>`);
}
