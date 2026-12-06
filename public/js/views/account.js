// Account page: profile, password, 2FA, API keys.
import { html, icon, mount, $, toast, toastErr, modal, busy, confirmDialog, formData, ago, copy } from '../ui.js';
import { GET, POST, PATCH, DELETE } from '../api.js';
import { t, setLang, getLang } from '../i18n.js';
import { state, setCrumbs } from '../app.js';

export async function accountPage(el) {
  setCrumbs(t('Mi cuenta'));
  const { user } = await GET('/api/me');
  const { keys } = await GET('/api/me/keys');
  mount(el, html`
  <div class="page-head"><div><h1>${t('Mi cuenta')}</h1><p>${user.username} · ${user.role}</p></div></div>
  <div class="grid cols-2" style="align-items:start">
    <form class="card" id="pf"><div class="card-head"><h3>${icon('user')}${t('Perfil')}</h3></div><div class="card-body stack">
      <label class="field">Email<input class="input" name="email" type="email" value="${user.email}"></label>
      <label class="field">${t('Idioma')}<select class="input" name="lang"><option value="es" ${(user.lang || getLang()) === 'es' ? 'selected' : ''}>Español</option><option value="en" ${(user.lang || getLang()) === 'en' ? 'selected' : ''}>English</option></select></label>
      <button class="btn primary">${icon('check')}${t('Guardar')}</button></div></form>

    <form class="card" id="pw"><div class="card-head"><h3>${icon('lock')}${t('Contraseña')}</h3></div><div class="card-body stack">
      <label class="field">${t('Contraseña actual')}<input class="input" name="current" type="password" required autocomplete="current-password"></label>
      <label class="field">${t('Nueva contraseña')}<input class="input" name="next" type="password" required minlength="8" autocomplete="new-password"></label>
      <p class="dim" style="font-size:12px">${t('Cambiarla cierra la sesión en todos los demás dispositivos.')}</p>
      <button class="btn primary">${icon('check')}${t('Cambiar contraseña')}</button></div></form>

    <div class="card"><div class="card-head"><h3>${icon('shield')}${t('Verificación en dos pasos (2FA)')}</h3>${user.totpEnabled ? html`<span class="pill online"><span class="dot"></span>${t('activo')}</span>` : html`<span class="pill">${t('inactivo')}</span>`}</div>
      <div class="card-body stack">
        <p class="muted">${t('Protege tu panel con códigos de Google Authenticator, Authy, Aegis o 1Password.')}</p>
        ${user.totpEnabled ? html`<button class="btn danger" id="tfa-off">${t('Desactivar 2FA')}</button>` : html`<button class="btn primary" id="tfa-on">${icon('shield')}${t('Activar 2FA')}</button>`}
      </div></div>

    <div class="card"><div class="card-head"><h3>${icon('key')}${t('API keys (CLI y automatización)')}</h3><button class="btn sm primary" id="new-key">${icon('plus')}${t('Nueva')}</button></div>
      <div class="card-body stack">
        <p class="muted">${t('Úsalas con')} <code>astro login ${location.origin}</code> ${t('para controlar tus servidores desde cualquier terminal.')}</p>
        ${keys.length ? html`<table class="table"><tbody>${keys.map((k) => html`<tr><td><b>${k.name}</b><div class="dim mono" style="font-size:11.5px">${k.prefix}…</div></td><td class="muted" style="font-size:12px">${t('uso')}: ${k.lastUsedAt ? ago(k.lastUsedAt) : t('nunca')}</td><td class="actions"><button class="btn sm ghost" data-del="${k.id}">${icon('trash')}</button></td></tr>`)}</tbody></table>` : html`<p class="dim">${t('No tienes API keys.')}</p>`}
      </div></div>
  </div>`);

  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    try { await PATCH('/api/me', d); setLang(d.lang); state.user.lang = d.lang; toast(t('Guardado')); location.reload(); } catch (err) { toastErr(err); }
  });
  $('#pw').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await POST('/api/me/password', formData(e.target)); toast(t('Contraseña cambiada')); e.target.reset(); } catch (err) { toastErr(err); }
  });
  $('#tfa-on')?.addEventListener('click', async () => {
    const { secret, uri } = await POST('/api/me/2fa/setup');
    const { root, close } = modal({
      title: t('Activar 2FA'),
      body: html`<div class="stack">
        <p class="muted">1. ${t('En tu app de autenticación, añade una cuenta con esta clave (o pega el enlace otpauth):')}</p>
        <div class="secret">${secret.match(/.{1,4}/g).join(' ')}</div>
        <div class="row"><button class="btn sm" id="cp-secret">${icon('copy')}${t('Copiar clave')}</button><button class="btn sm" id="cp-uri">${icon('link')}${t('Copiar enlace otpauth://')}</button></div>
        <p class="muted">2. ${t('Escribe el código de 6 dígitos que muestra la app:')}</p>
        <input class="input" id="code" inputmode="numeric" maxlength="6" placeholder="123456" style="font-size:22px;letter-spacing:.35em;text-align:center">
      </div>`,
      foot: html`<button class="btn" data-close>${t('Cancelar')}</button><button class="btn primary" id="confirm">${t('Activar')}</button>`,
    });
    root.querySelector('#cp-secret').addEventListener('click', () => copy(secret));
    root.querySelector('#cp-uri').addEventListener('click', () => copy(uri));
    root.querySelector('#confirm').addEventListener('click', async () => {
      try { await POST('/api/me/2fa/enable', { code: root.querySelector('#code').value }); toast(t('2FA activado')); close(); accountPage(el); } catch (err) { toastErr(err); }
    });
  });
  $('#tfa-off')?.addEventListener('click', () => {
    const { root, close } = modal({
      title: t('Desactivar 2FA'),
      body: html`<div class="stack"><label class="field">${t('Contraseña')}<input class="input" type="password" id="p"></label><label class="field">${t('Código 2FA')}<input class="input" id="c" maxlength="6" inputmode="numeric"></label></div>`,
      foot: html`<button class="btn" data-close>${t('Cancelar')}</button><button class="btn danger" id="off">${t('Desactivar')}</button>`,
    });
    root.querySelector('#off').addEventListener('click', async () => {
      try { await POST('/api/me/2fa/disable', { password: root.querySelector('#p').value, code: root.querySelector('#c').value }); toast(t('2FA desactivado')); close(); accountPage(el); } catch (err) { toastErr(err); }
    });
  });
  $('#new-key').addEventListener('click', async () => {
    const name = window.prompt(t('Nombre de la API key (ej: Mi portátil)'), 'CLI');
    if (!name) return;
    try {
      const { secret } = await POST('/api/me/keys', { name });
      const { root } = modal({
        title: t('API key creada'),
        body: html`<div class="stack"><div class="alert warn">${icon('alert')}<span>${t('Cópiala ahora: no se volverá a mostrar.')}</span></div><div class="secret">${secret}</div>
          <div class="code-block">astro login ${location.origin}\n# ${t('pega la key cuando te la pida')}</div></div>`,
        foot: html`<button class="btn primary" id="cp">${icon('copy')}${t('Copiar')}</button>`,
      });
      root.querySelector('#cp').addEventListener('click', () => copy(secret));
      accountPage(el);
    } catch (err) { toastErr(err); }
  });
  el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: t('¿Revocar API key?'), message: t('Las herramientas que la usen dejarán de funcionar.'), danger: true, confirm: t('Revocar') }))) return;
    try { await DELETE(`/api/me/keys/${b.dataset.del}`); accountPage(el); } catch (err) { toastErr(err); }
  }));
}
