// Astro Tunnel wire protocol.
//
//   control connection (agent -> relay, outbound only, so the home network needs NO open ports):
//     relay: {"t":"hello","nonce":"..","v":1}
//     agent: {"t":"auth","mac":HMAC(token,nonce),"port":25565,"name":"survival"}
//     relay: {"t":"ok","port":25565}  |  {"t":"err","msg":".."}
//     relay: {"t":"conn","id":"..","addr":"1.2.3.4","rport":5555}   (a player connected)
//     both : {"t":"ping"} / {"t":"pong"}
//
//   data connection (agent -> relay, one per player):
//     agent: {"t":"data","id":"..","mac":HMAC(token,id)}\n  followed by raw Minecraft bytes.
//
// Players only ever see the relay's IP. The machine running the server stays hidden.
import crypto from 'node:crypto';
import net from 'node:net';

export const PROTOCOL_VERSION = 1;

export const hmac = (token, msg) => crypto.createHmac('sha256', String(token)).update(String(msg)).digest('hex');

export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Line-delimited JSON reader for a socket. Calls onMessage(obj). */
export function jsonLines(socket, onMessage, maxLine = 64 * 1024) {
  let buf = '';
  const onData = (chunk) => {
    buf += chunk.toString('utf8');
    if (buf.length > maxLine) { socket.destroy(new Error('line too long')); return; }
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { socket.destroy(new Error('bad json')); return; }
      onMessage(msg);
    }
  };
  socket.on('data', onData);
  return () => socket.off('data', onData);
}

export const send = (socket, obj) => { if (!socket.destroyed) socket.write(JSON.stringify(obj) + '\n'); };

/** Read exactly one JSON line from a socket, returning {msg, rest} (rest = leftover bytes). */
export function readFirstLine(socket, timeoutMs = 10000, maxLine = 4096) {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const timer = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, timeoutMs);
    const cleanup = () => { clearTimeout(timer); socket.off('data', onData); socket.off('error', onErr); socket.off('close', onClose); };
    const onErr = (e) => { cleanup(); reject(e); };
    const onClose = () => { cleanup(); reject(new Error('closed')); };
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const idx = buf.indexOf(10);
      if (idx === -1) {
        if (buf.length > maxLine) { cleanup(); reject(new Error('line too long')); }
        return;
      }
      cleanup();
      socket.pause();
      try { resolve({ msg: JSON.parse(buf.subarray(0, idx).toString('utf8')), rest: buf.subarray(idx + 1) }); }
      catch (e) { reject(e); }
    };
    socket.on('data', onData);
    socket.on('error', onErr);
    socket.on('close', onClose);
  });
}

/** PROXY protocol v2 header (lets Paper/Velocity see the real player IP). */
export function proxyV2Header(srcAddr, srcPort, dstAddr = '127.0.0.1', dstPort = 25565) {
  const sig = Buffer.from([0x0d, 0x0a, 0x0d, 0x0a, 0x00, 0x0d, 0x0a, 0x51, 0x55, 0x49, 0x54, 0x0a]);
  const clean = (a) => String(a || '').replace(/^::ffff:/, '');
  const src = clean(srcAddr), dst = clean(dstAddr);
  if (net.isIPv4(src) && net.isIPv4(dst)) {
    const body = Buffer.alloc(12);
    src.split('.').forEach((o, i) => { body[i] = Number(o); });
    dst.split('.').forEach((o, i) => { body[4 + i] = Number(o); });
    body.writeUInt16BE(srcPort || 0, 8);
    body.writeUInt16BE(dstPort || 0, 10);
    return Buffer.concat([sig, Buffer.from([0x21, 0x11, 0x00, 12]), body]);
  }
  // IPv6 (or mixed): map v4 into v6
  const toV6 = (a) => {
    if (net.isIPv4(a)) a = '::ffff:' + a;
    const full = expandV6(a);
    return Buffer.from(full, 'hex');
  };
  const body = Buffer.concat([toV6(src || '::'), toV6(dst || '::'), Buffer.alloc(4)]);
  body.writeUInt16BE(srcPort || 0, 32);
  body.writeUInt16BE(dstPort || 0, 34);
  return Buffer.concat([sig, Buffer.from([0x21, 0x21, 0x00, 36]), body]);
}

function expandV6(addr) {
  let [head, tail] = addr.split('::');
  const parse = (s) => (s ? s.split(':') : []);
  let h = parse(head), t = parse(tail ?? '');
  // embedded IPv4
  const last = (tail !== undefined ? t : h).at(-1);
  if (last && last.includes('.')) {
    const o = last.split('.').map(Number);
    const repl = [((o[0] << 8) | o[1]).toString(16), ((o[2] << 8) | o[3]).toString(16)];
    if (tail !== undefined) t = [...t.slice(0, -1), ...repl]; else h = [...h.slice(0, -1), ...repl];
  }
  const missing = 8 - h.length - t.length;
  const groups = [...h, ...Array(tail !== undefined ? missing : 0).fill('0'), ...t];
  return groups.map((g) => g.padStart(4, '0')).join('');
}
