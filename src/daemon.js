// The Astro daemon: manages servers, serves the panel/API, runs tunnels and the optional relay.
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { PATHS, VERSION, loadConfig, getConfig } from './config.js';
import { db } from './db.js';
import { setLocalToken } from './core/auth.js';
import { manager } from './core/manager.js';
import { relayService } from './core/relay-service.js';
import { createWebServer, listen } from './web/server.js';

const c = {
  violet: (s) => `\x1b[38;5;141m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
};

export const BANNER = `
${c.violet('    ___        __               ')}
${c.violet('   /   |  _____/ /__________     ')}
${c.violet('  / /| | / ___/ __/ ___/ __ \\   ')} ${c.bold('Astro Hosting')} ${c.dim('v' + VERSION)}
${c.violet(' / ___ |(__  ) /_/ /  / /_/ /   ')} ${c.dim('Hosting de Minecraft gratis y self-hosted')}
${c.violet('/_/  |_/____/\\__/_/   \\____/    ')}
`;

function acquireLock() {
  if (fs.existsSync(PATHS.lock)) {
    const pid = Number(fs.readFileSync(PATHS.lock, 'utf8'));
    let alive = false;
    try { process.kill(pid, 0); alive = pid !== process.pid; } catch { alive = false; }
    if (alive) throw new Error(`Astro ya se está ejecutando (pid ${pid}). Usa "astro status".`);
  }
  fs.writeFileSync(PATHS.lock, String(process.pid));
}

export async function startDaemon({ panel } = {}) {
  console.log(BANNER);
  const cfg = loadConfig();
  db.load();
  acquireLock();

  const panelEnabled = panel ?? cfg.panel.enabled;
  if (!panelEnabled && cfg.panel.host === '0.0.0.0') cfg.panel.host = '127.0.0.1'; // terminal-only: API on localhost

  // Local token for the `astro` CLI on this machine
  const cliToken = 'local_' + crypto.randomBytes(32).toString('base64url');
  fs.writeFileSync(PATHS.cliToken, JSON.stringify({ token: cliToken, port: cfg.panel.port, pid: process.pid }), { mode: 0o600 });
  setLocalToken(cliToken);

  manager.init();
  await relayService.apply();
  const web = createWebServer({ panel: panelEnabled });
  const { host, port } = await listen(web);

  const ips = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  console.log(`  ${c.green('●')} Daemon en marcha ${c.dim(`(datos: ${PATHS.home})`)}`);
  if (panelEnabled) {
    console.log(`  ${c.green('●')} Panel web:   ${c.cyan(`http://localhost:${port}`)}`);
    if (host === '0.0.0.0') for (const ip of ips) console.log(`                 ${c.cyan(`http://${ip}:${port}`)}`);
  } else {
    console.log(`  ${c.yellow('●')} Modo solo-terminal: API en ${host}:${port}. Usa ${c.bold('astro --help')}`);
  }
  console.log(`  ${c.green('●')} Servidores: ${db.servers.length}   Runtime: ${cfg.runtime}`);
  const rs = relayService.status();
  if (rs.enabled) console.log(`  ${rs.running ? c.green('●') : c.yellow('●')} Relay integrado: ${rs.running ? `puerto de control ${rs.controlPort}` : rs.error}`);

  if (db.users.length === 0) {
    const setup = fs.existsSync(PATHS.setupToken) ? fs.readFileSync(PATHS.setupToken, 'utf8').trim() : crypto.randomBytes(5).toString('hex').toUpperCase();
    fs.writeFileSync(PATHS.setupToken, setup, { mode: 0o600 });
    console.log('');
    console.log(`  ${c.yellow('★ Primer arranque')} — crea tu cuenta de administrador:`);
    console.log(`    • En el navegador, abre el panel y usa el código: ${c.bold(setup)}`);
    console.log(`    • O en la terminal:  ${c.bold('astro user add <usuario> --admin')}`);
  }
  console.log('');

  let stopping = false;
  const shutdown = async (sig) => {
    if (stopping) return;
    stopping = true;
    console.log(`\n${c.dim(`[${sig}]`)} Apagando servidores de forma segura...`);
    const force = setTimeout(() => process.exit(1), 90000);
    try {
      web.close();
      await manager.shutdown();
      await relayService.stop();
      db.flush();
    } finally {
      clearTimeout(force);
      fs.rmSync(PATHS.lock, { force: true });
      fs.rmSync(PATHS.cliToken, { force: true });
      process.exit(0);
    }
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('uncaughtException', (e) => console.error('[astro] error no controlado:', e));
  process.on('unhandledRejection', (e) => console.error('[astro] promesa rechazada:', e));
  return { web, config: getConfig() };
}
