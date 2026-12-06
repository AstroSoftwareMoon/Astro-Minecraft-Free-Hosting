// Resource usage: per-process CPU/RAM (Linux /proc, macOS/BSD ps, Windows PowerShell) and host stats.
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const CLK_TCK = 100;
const prev = new Map();

export async function processStats(pid) {
  if (!pid) return null;
  try {
    if (process.platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      const ticks = Number(fields[11]) + Number(fields[12]); // utime + stime
      const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
      const rssKb = Number((status.match(/VmRSS:\s+(\d+)/) || [])[1] || 0);
      const now = Date.now();
      const last = prev.get(pid);
      prev.set(pid, { ticks, at: now });
      let cpu = 0;
      if (last) cpu = ((ticks - last.ticks) / CLK_TCK) / ((now - last.at) / 1000) * 100;
      return { cpu: Math.max(0, cpu), memory: rssKb * 1024 };
    }
    if (process.platform === 'win32') {
      const { stdout } = await run('powershell.exe', ['-NoProfile', '-Command',
        `$p=Get-Process -Id ${Number(pid)}; "$($p.CPU) $($p.WorkingSet64)"`], { timeout: 5000 });
      const [cpuSec, ws] = stdout.trim().split(/\s+/).map(Number);
      const now = Date.now();
      const last = prev.get(pid);
      prev.set(pid, { ticks: cpuSec, at: now });
      const cpu = last ? ((cpuSec - last.ticks) / ((now - last.at) / 1000)) * 100 : 0;
      return { cpu: Math.max(0, cpu), memory: ws || 0 };
    }
    const { stdout } = await run('ps', ['-o', '%cpu=,rss=', '-p', String(pid)], { timeout: 5000 });
    const [cpu, rss] = stdout.trim().split(/\s+/).map(Number);
    return { cpu: cpu || 0, memory: (rss || 0) * 1024 };
  } catch {
    return null;
  }
}

export function forgetPid(pid) { prev.delete(pid); }

let lastCpu = null;
function hostCpu() {
  const cpus = os.cpus();
  let idle = 0, total = 0;
  for (const c of cpus) {
    for (const v of Object.values(c.times)) total += v;
    idle += c.times.idle;
  }
  let usage = 0;
  if (lastCpu) {
    const dt = total - lastCpu.total, di = idle - lastCpu.idle;
    usage = dt > 0 ? (1 - di / dt) * 100 : 0;
  }
  lastCpu = { idle, total };
  return usage;
}

export async function hostStats(dir) {
  let disk = null;
  try {
    const s = await fs.promises.statfs(dir);
    disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
  } catch { /* statfs unsupported */ }
  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    cpus: os.cpus().length,
    cpuModel: os.cpus()[0]?.model?.trim() || '',
    cpu: hostCpu(),
    load: os.loadavg(),
    memory: { total: os.totalmem(), free: os.freemem() },
    disk,
    uptime: os.uptime(),
  };
}
