// Process runtimes: "native" (java directly on the host) and "docker" (isolated container per server).
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import { processStats, forgetPid } from './stats.js';

const run = promisify(execFile);

export const AIKAR_FLAGS = [
  '-XX:+UseG1GC', '-XX:+ParallelRefProcEnabled', '-XX:MaxGCPauseMillis=200', '-XX:+UnlockExperimentalVMOptions',
  '-XX:+DisableExplicitGC', '-XX:+AlwaysPreTouch', '-XX:G1NewSizePercent=30', '-XX:G1MaxNewSizePercent=40',
  '-XX:G1HeapRegionSize=8M', '-XX:G1ReservePercent=20', '-XX:G1HeapWastePercent=5', '-XX:G1MixedGCCountTarget=4',
  '-XX:InitiatingHeapOccupancyPercent=15', '-XX:G1MixedGCLiveThresholdPercent=90', '-XX:G1RSetUpdatingPauseTimePercent=5',
  '-XX:SurvivorRatio=32', '-XX:+PerfDisableSharedMem', '-XX:MaxTenuringThreshold=1',
  '-Dusing.aikars.flags=https://mcflags.emc.gs', '-Daikars.new.flags=true',
];

export function buildJavaArgs(server) {
  const mem = Math.max(512, Number(server.memory) || 1024);
  const args = [];
  if (server.optimizedFlags !== false) args.push(`-Xms${mem}M`, `-Xmx${mem}M`, ...AIKAR_FLAGS);
  else args.push(`-Xms${Math.min(512, mem)}M`, `-Xmx${mem}M`);
  if (server.jvmArgs) args.push(...String(server.jvmArgs).split(/\s+/).filter(Boolean));
  args.push('-Dfile.encoding=UTF-8', '-jar', server.jar || 'server.jar');
  if (server.software !== 'velocity') args.push('nogui');
  return args;
}

// Avoid the panel's own JAVA_TOOL_OPTIONS / proxies leaking into game servers
function cleanEnv() {
  const env = { ...process.env };
  for (const k of ['JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'ASTRO_SECRET']) delete env[k];
  return env;
}

export const nativeRuntime = {
  name: 'native',
  async available() { return true; },
  start(server, { javaPath, cwd }) {
    const child = spawn(javaPath, buildJavaArgs(server), {
      cwd,
      env: cleanEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    return {
      child,
      pid: child.pid,
      kill: () => { try { child.kill('SIGKILL'); } catch { /* gone */ } },
      stats: () => processStats(child.pid),
      cleanup: () => forgetPid(child.pid),
    };
  },
};

export const dockerRuntime = {
  name: 'docker',
  async available() {
    try { await run('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 8000 }); return true; } catch { return false; }
  },
  image(javaMajor) {
    const v = [8, 11, 17, 21, 25].find((x) => x >= javaMajor) || 21;
    return `eclipse-temurin:${v}-jre`;
  },
  start(server, { cwd, javaMajor }) {
    const name = `astro-${server.id}`;
    const mem = Math.max(512, Number(server.memory) || 1024);
    const args = [
      'run', '--rm', '-i', '--name', name,
      '--memory', `${Math.round(mem * 1.25 + 256)}m`,
      '--pids-limit', '2048',
      '--security-opt', 'no-new-privileges',
      '--cap-drop', 'ALL',
      '-p', `${server.port}:${server.port}/tcp`,
      '-p', `${server.port}:${server.port}/udp`,
      '-v', `${cwd}:/data`,
      '-w', '/data',
      '-e', 'TZ=' + (process.env.TZ || 'UTC'),
    ];
    if (server.cpuLimit) args.push('--cpus', String(Math.max(0.1, Number(server.cpuLimit) / 100)));
    if (typeof process.getuid === 'function') args.push('--user', `${process.getuid()}:${process.getgid()}`);
    for (const extra of server.extraPorts || []) args.push('-p', `${extra}:${extra}`);
    args.push(this.image(javaMajor), 'java', ...buildJavaArgs(server));
    const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    return {
      child,
      pid: child.pid,
      container: name,
      kill: () => { run('docker', ['kill', name]).catch(() => {}); try { child.kill('SIGKILL'); } catch { /* gone */ } },
      stats: async () => {
        try {
          const { stdout } = await run('docker', ['stats', '--no-stream', '--format', '{{.CPUPerc}};{{.MemUsage}}', name], { timeout: 8000 });
          const [cpu, mem] = stdout.trim().split(';');
          return { cpu: parseFloat(cpu) || 0, memory: parseSize(mem.split('/')[0]) };
        } catch { return null; }
      },
      cleanup: () => {},
    };
  },
};

function parseSize(s) {
  const m = String(s).trim().match(/([\d.]+)\s*([KMGT]?i?B)/i);
  if (!m) return 0;
  const mult = { B: 1, KB: 1e3, KIB: 1024, MB: 1e6, MIB: 1024 ** 2, GB: 1e9, GIB: 1024 ** 3, TB: 1e12, TIB: 1024 ** 4 }[m[2].toUpperCase()] || 1;
  return Number(m[1]) * mult;
}

export function getRuntime(name) {
  return name === 'docker' ? dockerRuntime : nativeRuntime;
}

export const HOST_MEMORY_MB = Math.floor(os.totalmem() / 1024 / 1024);
