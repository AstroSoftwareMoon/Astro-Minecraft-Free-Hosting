// `astro` — full terminal interface. Everything the panel does, from your shell.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { PATHS, VERSION, ROOT, loadConfig, updateConfig, getConfig } from '../config.js';
import * as client from './client.js';
import { ApiError } from './client.js';

// ---------------- tiny UI kit ----------------
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const c = { violet: paint('38;5;141'), cyan: paint('36'), green: paint('32'), red: paint('31'), yellow: paint('33'), dim: paint('2'), bold: paint('1'), pink: paint('38;5;212') };
const STATE = {
  online: c.green('● online'), offline: c.dim('○ offline'), starting: c.yellow('◐ iniciando'), stopping: c.yellow('◑ apagando'),
  crashed: c.red('✖ crash'), installing: c.cyan('↓ instalando'),
};
const out = (...a) => console.log(...a);
const fail = (msg) => { console.error(`${c.red('✖')} ${msg}`); process.exit(1); };
const okMsg = (msg) => out(`${c.green('✔')} ${msg}`);

export function bytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}
const visible = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');
function table(rows, headers) {
  const all = [headers.map((h) => c.dim(h)), ...rows];
  const widths = headers.map((_, i) => Math.max(...all.map((r) => visible(r[i] ?? '').length)));
  for (const r of all) out('  ' + r.map((cell, i) => String(cell ?? '') + ' '.repeat(widths[i] - visible(cell ?? '').length)).join('   '));
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) args[k] = v;
      else if (argv[i + 1] && !argv[i + 1].startsWith('-')) args[k] = argv[++i];
      else args[k] = true;
    } else if (/^-[a-z]$/i.test(a)) {
      const k = a.slice(1);
      if (argv[i + 1] && !argv[i + 1].startsWith('-')) args[k] = argv[++i];
      else args[k] = true;
    } else args._.push(a);
  }
  return args;
}

function ask(question, { hidden = false, def } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const q = `${c.violet('?')} ${question}${def !== undefined ? c.dim(` (${def})`) : ''}: `;
    if (hidden) {
      const orig = rl._writeToOutput.bind(rl);
      rl._writeToOutput = (s) => { if (s.includes(q)) orig(s); else orig(s.replace(/[^\r\n]/g, '•')); };
    }
    rl.question(q, (ans) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(ans.trim() || (def !== undefined ? String(def) : '')); });
  });
}
const yes = async (q, def = true) => /^(s|si|sí|y|yes)$/i.test(await ask(`${q} [${def ? 'S/n' : 's/N'}]`, { def: def ? 's' : 'n' }));

// ---------------- help ----------------
const HELP = `
${c.violet(c.bold('Astro Hosting'))} ${c.dim('v' + VERSION)} — hosting de Minecraft gratis, en tu VPS o en tu PC

${c.bold('Daemon')}
  astro start [--no-panel] [--port 8080]     Inicia Astro (panel web + API). --no-panel = solo terminal
  astro setup                                 Asistente de configuración inicial
  astro status                                Estado del host y de todos los servidores
  astro doctor                                Diagnóstico (Java, Docker, puertos, disco)
  astro service install|uninstall             Arranque automático con systemd (Linux)

${c.bold('Servidores')}
  astro ls                                    Lista los servidores
  astro create <nombre> [--software paper] [--version 1.21.4] [--memory 2048] [--port 25565] --accept-eula
  astro versions <software>                   Versiones disponibles (paper, purpur, folia, fabric, vanilla, velocity)
  astro start|stop|restart|kill <servidor>    Control de energía
  astro console <servidor>                    Consola en vivo (Ctrl+C para salir sin apagar)
  astro cmd <servidor> <comando...>           Envía un comando ("say hola", "op Steve")
  astro logs <servidor> [-n 100]              Últimas líneas de la consola
  astro info <servidor>                       Detalles, recursos y red
  astro set <servidor> <clave> <valor>        Cambia memory, port, name, version, autoStart, autoRestart, jvmArgs
  astro props <servidor> [clave] [valor]      Lee/edita server.properties
  astro delete <servidor>                     Borra el servidor (pide confirmación)

${c.bold('Jugadores y plugins')}
  astro players <servidor>                    Online, OPs, whitelist, baneados
  astro player <servidor> op|deop|kick|ban|pardon|whitelist-add|whitelist-remove <jugador>
  astro plugins <servidor>                    Plugins/mods instalados
  astro plugins search <servidor> <texto> [--source modrinth|hangar|spigot]
  astro plugins install <servidor> <id> [--source modrinth]

${c.bold('Backups y tareas')}
  astro backup <servidor> [create|list|restore <archivo>|delete <archivo>]
  astro schedule <servidor> [list|add "<cron>" <acción> [payload]|del <id>]
       acciones: restart, start, stop, backup, command, broadcast   ej: astro schedule survival add "0 4 * * *" restart

${c.bold('Red: oculta tu IP y usa tu dominio')}
  astro relay [--token X] [--control-port 7000] [--ports 25565-25665]   Ejecuta un relay (en tu VPS)
  astro tunnel <servidor> <host:7000> <token> [--remote-port N] [--proxy-protocol]
  astro tunnel <servidor> off
  astro domain <servidor> <play.midominio.com> [--cloudflare] [--target IP]

${c.bold('Usuarios y acceso remoto')}
  astro user list | add <usuario> [--admin] | passwd <usuario> | del <usuario>
  astro login <https://panel.ejemplo.com>     Controla un panel remoto con una API key
  astro logout
  astro java                                  Javas detectados
  astro version
`;

// ---------------- commands ----------------
const commands = {
  async help() { out(HELP); },
  async version() { out(`astro ${VERSION} · node ${process.version} · ${os.type()} ${os.arch()}`); },

  async start(a) {
    // `astro start <server>` = power on a server; `astro start` = run the daemon
    if (a._[0]) return power('start', a._[0]);
    if (a.port) process.env.ASTRO_PORT = String(a.port);
    if (a.host) process.env.ASTRO_HOST = String(a.host);
    const { startDaemon } = await import('../daemon.js');
    await startDaemon({ panel: a['no-panel'] ? false : (a.panel ? true : undefined) });
  },
  async daemon(a) { return commands.start({ ...a, _: [] }); },
  async stop(a) { return power('stop', a._[0]); },
  async restart(a) { return power('restart', a._[0]); },
  async kill(a) { return power('kill', a._[0]); },

  async setup() {
    out(`\n${c.violet(c.bold('✦ Astro Hosting — configuración inicial'))}\n`);
    const cfg = loadConfig();
    const panel = await yes('¿Quieres el panel web? (si dices que no, se usa solo la terminal)', cfg.panel.enabled);
    const port = Number(await ask('Puerto del panel/API', { def: cfg.panel.port }));
    let runtime = cfg.runtime;
    let dockerOk = false;
    try { execFileSync('docker', ['info'], { stdio: 'ignore', timeout: 8000 }); dockerOk = true; } catch { /* no docker */ }
    if (dockerOk) runtime = (await yes('Docker detectado. ¿Aislar cada servidor en un contenedor? (recomendado en VPS)', true)) ? 'docker' : 'native';
    const memory = Number(await ask('RAM por defecto para servidores nuevos (MB)', { def: cfg.defaults.memory }));
    updateConfig({ panel: { enabled: panel, port, host: panel ? '0.0.0.0' : '127.0.0.1' }, runtime, defaults: { memory } });
    okMsg(`Configuración guardada en ${PATHS.config}`);

    const { db } = await import('../db.js');
    db.load();
    if (!db.users.length) {
      out(`\n${c.bold('Cuenta de administrador')}`);
      const username = await ask('Usuario', { def: 'admin' });
      let password = '';
      while (password.length < 8) {
        password = await ask('Contraseña (8+ caracteres)', { hidden: true });
        if (password.length < 8) out(c.red('  Demasiado corta'));
      }
      const running = client.target();
      if (running) {
        await client.post('/api/users', { username, password, role: 'admin' });
      } else {
        const auth = await import('../core/auth.js');
        const u = auth.createUser({ username, password, role: 'admin' });
        u.limits = null;
        db.flush();
      }
      okMsg(`Administrador "${username}" creado`);
    }
    out(`\nSiguiente paso: ${c.bold('astro start')}  ${c.dim('(o en Linux: sudo astro service install)')}\n`);
  },

  async status() {
    const sys = await client.get('/api/system');
    const { servers } = await client.get('/api/servers');
    const h = sys.host;
    out(`\n${c.violet(c.bold('✦ Astro Hosting'))} ${c.dim('v' + sys.version)}`);
    out(`  CPU ${c.bold(h.cpu.toFixed(0) + '%')} (${h.cpus} núcleos) · RAM ${c.bold(bytes(h.memory.total - h.memory.free))}/${bytes(h.memory.total)}${h.disk ? ` · Disco ${c.bold(bytes(h.disk.total - h.disk.free))}/${bytes(h.disk.total)}` : ''}`);
    out('');
    return listServers(servers);
  },

  async ls() { const { servers } = await client.get('/api/servers'); return listServers(servers); },
  async list(a) { return commands.ls(a); },

  async versions(a) {
    const sw = a._[0] || 'paper';
    const { versions } = await client.get(`/api/software/${sw}/versions`);
    out(`${c.bold(sw)}: ${versions.slice(0, Number(a.n) || 40).join(', ')}${versions.length > 40 ? c.dim(' ...') : ''}`);
  },

  async create(a) {
    const name = a._.join(' ') || await ask('Nombre del servidor', { def: 'Survival' });
    const software = a.software || a.s || await ask('Software (paper, purpur, folia, fabric, vanilla, velocity, custom)', { def: 'paper' });
    let version = a.version || a.v;
    if (!version && software !== 'custom') {
      const { versions } = await client.get(`/api/software/${software}/versions`);
      version = await ask('Versión', { def: versions[0] });
    }
    const memory = Number(a.memory || a.m || await ask('Memoria RAM (MB)', { def: 2048 }));
    let accept = !!a['accept-eula'];
    if (!accept && software !== 'velocity') {
      out(c.dim('  El EULA de Minecraft: https://aka.ms/MinecraftEULA'));
      accept = await yes('¿Aceptas el EULA de Minecraft?', false);
      if (!accept) fail('Sin aceptar el EULA no se puede crear el servidor');
    }
    const { server } = await client.post('/api/servers', { name, software, version, memory, port: a.port ? Number(a.port) : undefined, acceptEula: accept, autoStart: !!a['auto-start'], runtime: a.runtime });
    okMsg(`Servidor ${c.bold(server.name)} creado (id ${server.id}, puerto ${server.port}). Instalando ${server.softwareName} ${server.version}...`);
    out(`  Enciéndelo con: ${c.bold(`astro start ${server.id}`)}  ·  consola: ${c.bold(`astro console ${server.id}`)}`);
  },

  async info(a) {
    const s = await client.resolveServer(a._[0]);
    const net = await client.get(`/api/servers/${s.id}/network`);
    const st = s.stats || {};
    out(`\n${c.bold(s.name)} ${c.dim(s.id)}  ${STATE[s.state] || s.state}`);
    out(`  Software   ${s.softwareName} ${s.version}${s.build ? c.dim(` (build ${s.build})`) : ''}`);
    out(`  Recursos   CPU ${(st.cpu || 0).toFixed(0)}% · RAM ${bytes(st.memory)} / ${s.memory} MB · Disco ${bytes(st.disk)}`);
    out(`  Jugadores  ${st.players || 0}/${st.maxPlayers || '?'} ${(st.playerList || []).join(', ')}`);
    out(`  Local      ${net.local.join(', ') || '127.0.0.1:' + s.port}`);
    out(`  Túnel      ${net.tunnel?.enabled ? `${net.tunnel.relay} → puerto público ${net.tunnel.remotePort} (${net.tunnelState.state})` : c.dim('desactivado — tu IP sería visible si abres el puerto')}`);
    out(`  Dominio    ${net.domain ? c.cyan(net.domain.hostname) : c.dim('ninguno')}`);
    out(`  Opciones   autoStart=${!!s.autoStart} autoRestart=${s.autoRestart !== false} runtime=${s.runtime}\n`);
  },

  async console(a) {
    const s = await client.resolveServer(a._[0]);
    return attachConsole(s, !a['read-only']);
  },
  async attach(a) { return commands.console(a); },

  async cmd(a) {
    const s = await client.resolveServer(a._[0]);
    const command = a._.slice(1).join(' ');
    if (!command) fail('Escribe el comando. Ej: astro cmd survival say Hola');
    await client.post(`/api/servers/${s.id}/command`, { command });
    okMsg(`Enviado a ${s.name}: ${command}`);
  },

  async logs(a) {
    const s = await client.resolveServer(a._[0]);
    const { lines } = await client.get(`/api/servers/${s.id}/console?lines=${Number(a.n) || 100}`);
    for (const l of lines) out(l.l);
  },

  async set(a) {
    const s = await client.resolveServer(a._[0]);
    const [key, ...rest] = a._.slice(1);
    let value = rest.join(' ');
    if (!key) fail('Uso: astro set <servidor> <clave> <valor>');
    if (/^(true|false)$/.test(value)) value = value === 'true';
    else if (['memory', 'port', 'backupLimit', 'cpuLimit', 'javaVersion'].includes(key)) value = Number(value);
    await client.patch(`/api/servers/${s.id}`, { [key]: value });
    okMsg(`${key} = ${value}`);
  },

  async props(a) {
    const s = await client.resolveServer(a._[0]);
    const [key, ...rest] = a._.slice(1);
    if (key && rest.length) {
      const r = await client.put(`/api/servers/${s.id}/properties`, { values: { [key]: rest.join(' ') } });
      okMsg(`${key}=${rest.join(' ')}${r.restartRequired ? c.yellow('  (reinicia para aplicar)') : ''}`);
      return;
    }
    const { values } = await client.get(`/api/servers/${s.id}/properties`);
    for (const [k, v] of Object.entries(values)) if (!key || k.includes(key)) out(`  ${c.cyan(k)}=${v}`);
  },

  async delete(a) {
    const s = await client.resolveServer(a._[0]);
    const confirm = a.yes ? s.name : await ask(`${c.red('Esto borra el servidor y sus backups.')} Escribe "${s.name}" para confirmar`);
    await client.del(`/api/servers/${s.id}`, { confirm });
    okMsg(`Servidor ${s.name} eliminado`);
  },
  async rm(a) { return commands.delete(a); },

  async players(a) {
    const s = await client.resolveServer(a._[0]);
    const p = await client.get(`/api/servers/${s.id}/players`);
    out(`\n${c.bold('Online')} (${p.count || 0}/${p.max || '?'}): ${p.online.join(', ') || c.dim('nadie')}`);
    out(`${c.bold('Recientes')}: ${(p.recent || []).map((x) => x.name).join(', ') || c.dim('—')}`);
    out(`${c.bold('OPs')}: ${p.ops.join(', ') || c.dim('—')}`);
    out(`${c.bold('Whitelist')}: ${p.whitelist.join(', ') || c.dim('—')}`);
    out(`${c.bold('Baneados')}: ${p.banned.map((b) => b.name).join(', ') || c.dim('—')}\n`);
  },
  async player(a) {
    const s = await client.resolveServer(a._[0]);
    const [action, player, ...reason] = a._.slice(1);
    await client.post(`/api/servers/${s.id}/players`, { action, player, reason: reason.join(' ') });
    okMsg(`${action} ${player}`);
  },

  async plugins(a) {
    const sub = a._[0];
    if (sub === 'search') {
      const s = await client.resolveServer(a._[1]);
      const q = a._.slice(2).join(' ');
      const source = a.source || 'modrinth';
      const r = await client.get(`/api/servers/${s.id}/plugins/search?q=${encodeURIComponent(q)}&source=${source}`);
      table(r.hits.map((h) => [c.cyan(h.slug), h.title, c.dim(String(h.description || '').slice(0, 50)), `${(h.downloads / 1000).toFixed(0)}k`]), ['ID', 'NOMBRE', 'DESCRIPCIÓN', 'DESCARGAS']);
      out(c.dim(`\n  Instala con: astro plugins install ${s.id} <ID> --source ${source}`));
      return;
    }
    if (sub === 'install') {
      const s = await client.resolveServer(a._[1]);
      const r = await client.post(`/api/servers/${s.id}/plugins/install`, { projectId: a._[2], source: a.source || 'modrinth' });
      return okMsg(`Instalado ${r.file}. Reinicia el servidor para cargarlo.`);
    }
    const s = await client.resolveServer(sub);
    const r = await client.get(`/api/servers/${s.id}/plugins`);
    out(`${c.bold(r.folder + '/')}`);
    for (const p of r.plugins) out(`  ${p.enabled ? c.green('●') : c.dim('○')} ${p.file} ${c.dim(bytes(p.size))}`);
    if (!r.plugins.length) out(c.dim('  (vacío)'));
  },

  async backup(a) {
    const s = await client.resolveServer(a._[0]);
    const sub = a._[1] || 'list';
    if (sub === 'create') { out(c.dim('Creando backup...')); const r = await client.post(`/api/servers/${s.id}/backups`, { label: a.label || '' }); return okMsg(`Backup ${r.backup.name} (${bytes(r.backup.size)})`); }
    if (sub === 'restore') { await client.post(`/api/servers/${s.id}/backups/${encodeURIComponent(a._[2])}/restore`); return okMsg('Backup restaurado'); }
    if (sub === 'delete') { await client.del(`/api/servers/${s.id}/backups/${encodeURIComponent(a._[2])}`); return okMsg('Backup borrado'); }
    const { backups } = await client.get(`/api/servers/${s.id}/backups`);
    table(backups.map((b) => [b.name, bytes(b.size), new Date(b.createdAt).toLocaleString()]), ['ARCHIVO', 'TAMAÑO', 'FECHA']);
  },

  async schedule(a) {
    const s = await client.resolveServer(a._[0]);
    const sub = a._[1] || 'list';
    if (sub === 'add') {
      const [cron, action, ...payload] = a._.slice(2);
      const r = await client.post(`/api/servers/${s.id}/schedules`, { cron, action, payload: payload.join(' '), name: a.name || action });
      return okMsg(`Tarea ${r.schedule.id} creada`);
    }
    if (sub === 'del') { await client.del(`/api/servers/${s.id}/schedules/${a._[2]}`); return okMsg('Tarea borrada'); }
    const { schedules } = await client.get(`/api/servers/${s.id}/schedules`);
    table(schedules.map((x) => [x.id, x.name, c.cyan(x.cron), x.action, x.payload || '', x.enabled ? c.green('sí') : c.dim('no'), x.lastResult || '']), ['ID', 'NOMBRE', 'CRON', 'ACCIÓN', 'DATOS', 'ACTIVA', 'ÚLTIMO']);
  },

  async relay(a) {
    const { Relay } = await import('../core/tunnel/relay.js');
    const file = path.join(PATHS.home, 'relay.json');
    fs.mkdirSync(PATHS.home, { recursive: true });
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
    const token = a.token || process.env.ASTRO_RELAY_TOKEN || saved.token || crypto.randomBytes(24).toString('base64url');
    const controlPort = Number(a['control-port'] || saved.controlPort || 7000);
    const ports = String(a.ports || saved.ports || '25565-25665');
    fs.writeFileSync(file, JSON.stringify({ token, controlPort, ports }, null, 2), { mode: 0o600 });
    const relay = new Relay({ token, controlPort, ports, host: a.host || '0.0.0.0' });
    await relay.start();
    out(`\n${c.violet(c.bold('✦ Astro Relay'))} — tus jugadores se conectan aquí, tu IP real queda oculta.\n`);
    out(`  Token:            ${c.bold(token)}`);
    out(`  Puerto de control ${c.bold(controlPort)}  ·  puertos públicos ${c.bold(ports)}`);
    out(`\n  En tu PC/servidor ejecuta:`);
    out(`  ${c.cyan(`astro tunnel <servidor> <IP-de-este-VPS>:${controlPort} ${token}`)}\n`);
    out(c.dim('  Abre en el firewall del VPS el puerto de control y los puertos públicos (TCP).'));
    const stop = async () => { await relay.stop(); process.exit(0); };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  },

  async tunnel(a) {
    const s = await client.resolveServer(a._[0]);
    if (a._[1] === 'off') {
      await client.put(`/api/servers/${s.id}/tunnel`, { enabled: false });
      return okMsg('Túnel desactivado');
    }
    if (!a._[1]) {
      const n = await client.get(`/api/servers/${s.id}/network`);
      return out(n.tunnel?.enabled ? `${n.tunnel.relay} → ${n.tunnel.remotePort} (${n.tunnelState.state}${n.tunnelState.error ? ': ' + n.tunnelState.error : ''})` : 'Túnel desactivado');
    }
    const body = { enabled: true, relay: a._[1], token: a._[2], remotePort: Number(a['remote-port'] || s.port), proxyProtocol: !!a['proxy-protocol'] };
    if (a._[1] === 'default') { delete body.relay; delete body.token; body.useDefaultRelay = true; }
    await client.put(`/api/servers/${s.id}/tunnel`, body);
    okMsg(`Túnel activado. Los jugadores entran por ${c.bold((a._[1] === 'default' ? 'tu relay' : a._[1].replace(/:\d+$/, '')) + ':' + body.remotePort)}`);
    out(c.dim('  Ya NO necesitas abrir puertos en tu router. Tu IP real no se expone.'));
  },

  async domain(a) {
    const s = await client.resolveServer(a._[0]);
    if (a._[1] === 'off') { await client.del(`/api/servers/${s.id}/domain`); return okMsg('Dominio eliminado'); }
    const r = await client.put(`/api/servers/${s.id}/domain`, { hostname: a._[1], provider: a.cloudflare ? 'cloudflare' : 'manual', target: a.target });
    if (r.domain.provider === 'cloudflare') okMsg(`DNS creado en Cloudflare (${r.domain.zone}). Conecta con ${c.bold(r.domain.hostname)}`);
    else {
      out(`Crea estos registros en tu proveedor DNS:`);
      table(r.domain.manual.map((x) => [x.type, x.name, x.value, c.dim(x.note)]), ['TIPO', 'NOMBRE', 'VALOR', 'NOTA']);
    }
  },

  async user(a) {
    const sub = a._[0] || 'list';
    if (sub === 'list') {
      const { users } = await client.get('/api/users');
      return table(users.map((u) => [u.username, u.role === 'admin' ? c.pink('admin') : 'user', u.totpEnabled ? c.green('2FA') : c.dim('—'), u.servers, u.disabled ? c.red('desactivado') : '']), ['USUARIO', 'ROL', '2FA', 'SERVIDORES', '']);
    }
    if (sub === 'add') {
      const username = a._[1] || await ask('Usuario');
      const password = a.password || await ask('Contraseña', { hidden: true });
      if (!client.target()) {
        const { db } = await import('../db.js');
        loadConfig(); db.load();
        const auth = await import('../core/auth.js');
        const u = auth.createUser({ username, password, role: a.admin ? 'admin' : 'user' });
        if (a.admin) u.limits = null;
        db.flush();
        fs.rmSync(PATHS.setupToken, { force: true });
      } else {
        await client.post('/api/users', { username, password, role: a.admin ? 'admin' : 'user' });
      }
      return okMsg(`Usuario ${username} creado${a.admin ? ' (admin)' : ''}`);
    }
    const { users } = await client.get('/api/users');
    const u = users.find((x) => x.username.toLowerCase() === String(a._[1] || '').toLowerCase());
    if (!u) fail('Usuario no encontrado');
    if (sub === 'passwd') { await client.patch(`/api/users/${u.id}`, { password: a.password || await ask('Nueva contraseña', { hidden: true }) }); return okMsg('Contraseña cambiada'); }
    if (sub === 'del') { await client.del(`/api/users/${u.id}`); return okMsg('Usuario borrado'); }
    if (sub === 'admin') { await client.patch(`/api/users/${u.id}`, { role: 'admin' }); return okMsg(`${u.username} ahora es admin`); }
    if (sub === 'reset-2fa') { await client.patch(`/api/users/${u.id}`, { resetTotp: true }); return okMsg('2FA desactivado'); }
    fail(`Subcomando desconocido: ${sub}`);
  },

  async login(a) {
    const url = String(a._[0] || await ask('URL del panel (https://...)')).replace(/\/$/, '');
    out(c.dim(`  Crea una API key en ${url} → Mi cuenta → API keys`));
    const token = a.token || await ask('API key', { hidden: true });
    const res = await fetch(url + '/api/me', { headers: { Authorization: `Bearer ${token}` } }).catch((e) => fail(e.message));
    if (!res.ok) fail('API key inválida');
    const { user } = await res.json();
    fs.writeFileSync(client.REMOTE_FILE, JSON.stringify({ url, token }), { mode: 0o600 });
    okMsg(`Conectado a ${url} como ${user.username}`);
  },
  async logout() { fs.rmSync(client.REMOTE_FILE, { force: true }); okMsg('Sesión remota cerrada; se usará el daemon local'); },

  async java() {
    const { detectJava } = await import('../core/java.js');
    loadConfig();
    const list = await detectJava(true);
    if (!list.length) return out(c.yellow('No se encontró Java. Instala Java 21: https://adoptium.net'));
    table(list.map((j) => [c.bold('Java ' + j.major), j.path, c.dim(j.vendor)]), ['VERSIÓN', 'RUTA', 'RUNTIME']);
  },

  async doctor() {
    loadConfig();
    const cfg = getConfig();
    const { detectJava } = await import('../core/java.js');
    const { dockerRuntime } = await import('../core/runtimes.js');
    const { portFree } = await import('../core/instance.js');
    const check = (okv, label, hint = '') => out(`  ${okv ? c.green('✔') : c.yellow('!')} ${label}${!okv && hint ? c.dim(' — ' + hint) : ''}`);
    out(`\n${c.bold('Diagnóstico de Astro Hosting')}\n`);
    check(Number(process.versions.node.split('.')[0]) >= 18, `Node.js ${process.version}`, 'necesitas Node 18 o superior');
    const java = await detectJava(true);
    check(java.length > 0, `Java: ${java.map((j) => j.major).join(', ') || 'no encontrado'}`, 'instala Java 21 (y 17 para MC 1.18-1.20.4)');
    check(java.some((j) => j.major >= 21), 'Java 21+ (Minecraft 1.20.5 o superior)', 'sudo apt install openjdk-21-jre-headless');
    const docker = await dockerRuntime.available();
    check(docker || cfg.runtime !== 'docker', `Docker ${docker ? 'disponible' : 'no disponible'} (runtime: ${cfg.runtime})`, 'instala Docker o usa runtime native');
    const t = client.target();
    let daemonUp = false;
    if (t) { try { await client.get('/api/status'); daemonUp = true; } catch { /* down */ } }
    check(daemonUp, `Daemon ${daemonUp ? 'en marcha' : 'detenido'}`, 'astro start');
    if (!daemonUp) check(await portFree(cfg.panel.port), `Puerto del panel ${cfg.panel.port} libre`, 'otro programa lo usa; cambia panel.port');
    try {
      const s = await fs.promises.statfs(PATHS.home);
      const free = s.bavail * s.bsize;
      check(free > 5 * 1024 ** 3, `Disco libre: ${bytes(free)}`, 'menos de 5 GB libres');
    } catch { /* ignore */ }
    const mem = os.totalmem();
    check(mem > 2 * 1024 ** 3, `RAM total: ${bytes(mem)}`, 'con menos de 2 GB solo cabe un servidor pequeño');
    check(fs.existsSync(PATHS.config), `Configuración: ${PATHS.config}`, 'ejecuta astro setup');
    out(`\n  ${c.dim('Consejo: para no exponer tu IP usa un relay → astro tunnel <servidor> <vps>:7000 <token>')}\n`);
  },

  async service(a) {
    const sub = a._[0] || 'install';
    if (process.platform !== 'linux') {
      out(process.platform === 'win32'
        ? `En Windows ejecuta install.ps1 y elige "iniciar con Windows", o:\n  schtasks /Create /SC ONLOGON /TN AstroHosting /TR "\\"${process.execPath}\\" \\"${path.join(ROOT, 'bin', 'astro.js')}\\" start"`
        : 'En macOS usa: brew services o un LaunchAgent. Ver docs/INSTALL.md');
      return;
    }
    const unit = '/etc/systemd/system/astro.service';
    if (sub === 'uninstall') {
      execFileSync('systemctl', ['disable', '--now', 'astro'], { stdio: 'inherit' });
      fs.rmSync(unit, { force: true });
      return okMsg('Servicio eliminado');
    }
    const user = a.user || (fs.existsSync('/home/astro') || hasUser('astro') ? 'astro' : os.userInfo().username);
    const content = `[Unit]
Description=Astro Hosting - Minecraft server panel
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=simple
User=${user}
Environment=ASTRO_HOME=${PATHS.home}
Environment=NODE_ENV=production
ExecStart=${process.execPath} ${path.join(ROOT, 'bin', 'astro.js')} start
Restart=always
RestartSec=5
TimeoutStopSec=120
KillMode=mixed
LimitNOFILE=65535
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true

[Install]
WantedBy=multi-user.target
`;
    fs.writeFileSync(unit, content);
    execFileSync('systemctl', ['daemon-reload']);
    execFileSync('systemctl', ['enable', '--now', 'astro'], { stdio: 'inherit' });
    okMsg(`Servicio instalado y en marcha (usuario ${user}). Logs: journalctl -u astro -f`);
  },
};

function hasUser(name) {
  try { return fs.readFileSync('/etc/passwd', 'utf8').split('\n').some((l) => l.startsWith(name + ':')); } catch { return false; }
}

function listServers(servers) {
  if (!servers.length) return out(c.dim('  No hay servidores. Crea uno: astro create Survival --software paper --accept-eula'));
  table(servers.map((s) => {
    const st = s.stats || {};
    return [
      c.dim(s.id), c.bold(s.name), STATE[s.state] || s.state, `${s.softwareName} ${s.version}`,
      `${st.players || 0}/${st.maxPlayers || '-'}`, `${(st.cpu || 0).toFixed(0)}%`, `${bytes(st.memory)}/${s.memory}M`,
      s.tunnel?.enabled ? c.green(`túnel:${s.tunnel.remotePort}`) : `:${s.port}`,
    ];
  }), ['ID', 'NOMBRE', 'ESTADO', 'SOFTWARE', 'JUG.', 'CPU', 'RAM', 'RED']);
  out('');
}

async function power(action, ref) {
  const s = await client.resolveServer(ref);
  await client.post(`/api/servers/${s.id}/power`, { action });
  okMsg(`${{ start: 'Encendiendo', stop: 'Apagando', restart: 'Reiniciando', kill: 'Matando' }[action]} ${s.name}`);
}

async function attachConsole(server, interactive) {
  const { default: WebSocket } = await import('ws');
  const t = client.target();
  const ws = new WebSocket(t.url.replace(/^http/, 'ws') + '/ws', { headers: { Authorization: `Bearer ${t.token}` } });
  out(c.dim(`── consola de ${server.name} · escribe comandos · Ctrl+C para salir (el servidor sigue encendido) ──`));
  let rl;
  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'subscribe', server: server.id }));
    if (interactive) {
      rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: c.violet('› ') });
      rl.on('line', (line) => {
        if (line.trim()) ws.send(JSON.stringify({ type: 'command', server: server.id, data: line }));
        rl.prompt();
      });
      rl.on('SIGINT', () => { ws.close(); rl.close(); process.exit(0); });
    }
  });
  const print = (text) => {
    if (rl) { readline.clearLine(process.stdout, 0); readline.cursorTo(process.stdout, 0); }
    out(text);
    rl?.prompt(true);
  };
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw);
    if (msg.type === 'history') { for (const l of msg.lines) print(l.l); print(c.dim(`── estado: ${msg.state} ──`)); }
    else if (msg.type === 'console') print(msg.entry.l);
    else if (msg.type === 'status') print(c.dim(`── estado: ${msg.state} ──`));
    else if (msg.type === 'error') print(c.red(msg.message));
  });
  ws.on('close', () => { out(c.dim('\n── desconectado ──')); process.exit(0); });
  ws.on('error', (e) => fail(e.message));
}

export async function main(argv) {
  const args = parseArgs(argv);
  let cmd = args._.shift() || 'help';
  if (args.help || args.h) cmd = 'help';
  if (args.version && cmd === 'help') cmd = 'version';
  const aliases = { '-v': 'version', '--version': 'version', ps: 'ls', on: 'start', off: 'stop', run: 'cmd', exec: 'cmd' };
  cmd = aliases[cmd] || cmd;
  const fn = commands[cmd];
  if (!fn) fail(`Comando desconocido "${cmd}". Usa: astro help`);
  try {
    await fn(args);
  } catch (e) {
    if (e instanceof ApiError || e.status) fail(e.message);
    fail(e.stack || e.message);
  }
}
