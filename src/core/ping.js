// Minecraft Server List Ping (1.7+) — reads MOTD, players and version straight from the server.
import net from 'node:net';

function varint(n) {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n !== 0) b |= 0x80;
    out.push(b);
  } while (n !== 0);
  return Buffer.from(out);
}

function readVarint(buf, offset = 0) {
  let num = 0, shift = 0, pos = offset;
  while (true) {
    if (pos >= buf.length) return null;
    const b = buf[pos++];
    num |= (b & 0x7f) << shift;
    if (!(b & 0x80)) break;
    shift += 7;
    if (shift > 35) throw new Error('VarInt too big');
  }
  return { value: num, size: pos - offset };
}

const packet = (id, ...parts) => {
  const body = Buffer.concat([varint(id), ...parts]);
  return Buffer.concat([varint(body.length), body]);
};

export function pingServer(host = '127.0.0.1', port = 25565, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    const started = Date.now();
    let buf = Buffer.alloc(0);
    const done = (err, val) => { sock.destroy(); clearTimeout(t); err ? reject(err) : resolve(val); };
    const t = setTimeout(() => done(new Error('timeout')), timeout);
    sock.on('error', (e) => done(e));
    sock.on('connect', () => {
      const hostBuf = Buffer.from(host, 'utf8');
      const portBuf = Buffer.alloc(2); portBuf.writeUInt16BE(port);
      sock.write(packet(0x00, varint(767), varint(hostBuf.length), hostBuf, portBuf, varint(1)));
      sock.write(packet(0x00));
    });
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      try {
        const len = readVarint(buf);
        if (!len || buf.length < len.value + len.size) return;
        const id = readVarint(buf, len.size);
        const strLen = readVarint(buf, len.size + id.size);
        const start = len.size + id.size + strLen.size;
        const json = JSON.parse(buf.subarray(start, start + strLen.value).toString('utf8'));
        done(null, {
          latency: Date.now() - started,
          version: json.version?.name || '',
          protocol: json.version?.protocol,
          players: { online: json.players?.online ?? 0, max: json.players?.max ?? 0, sample: (json.players?.sample || []).map((p) => p.name) },
          motd: typeof json.description === 'string' ? json.description : flattenChat(json.description),
          favicon: json.favicon || null,
        });
      } catch (e) {
        done(e);
      }
    });
  });
}

function flattenChat(c) {
  if (!c) return '';
  if (typeof c === 'string') return c;
  return (c.text || '') + (c.extra || []).map(flattenChat).join('');
}
