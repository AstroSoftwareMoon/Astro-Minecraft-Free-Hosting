// End-to-end test of Astro Tunnel: relay + agent + a fake game server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { Relay } from '../src/core/tunnel/relay.js';
import { TunnelAgent } from '../src/core/tunnel/agent.js';

const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const waitFor = async (fn, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error('timeout'); };

test('players reach the server through the relay, with PROXY v2 and token auth', async () => {
  const [gamePort, controlPort, publicPort] = await Promise.all([freePort(), freePort(), freePort()]);
  let lastHeader = null;
  const game = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    let headerDone = false;
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!headerDone) {
        if (buf.length < 28) return;
        lastHeader = buf.subarray(0, 12);
        buf = buf.subarray(28);
        headerDone = true;
      }
      if (buf.length) { sock.write('echo:' + buf.toString()); buf = Buffer.alloc(0); }
    });
  });
  await new Promise((r) => game.listen(gamePort, '127.0.0.1', r));
  const relay = new Relay({ token: 'super-secret-token-123', host: '127.0.0.1', controlPort, ports: String(publicPort), log: () => {} });
  await relay.start();
  const agent = new TunnelAgent({ relay: `127.0.0.1:${controlPort}`, token: 'super-secret-token-123', remotePort: publicPort, localPort: gamePort, proxyProtocol: true }).start();
  await waitFor(() => agent.state === 'online');

  const reply = await new Promise((resolve, reject) => {
    const c = net.connect(publicPort, '127.0.0.1', () => c.write('hello'));
    c.on('data', (d) => { resolve(d.toString()); c.end(); });
    c.on('error', reject);
  });
  assert.equal(reply, 'echo:hello');
  assert.equal(lastHeader.toString('hex'), '0d0a0d0a000d0a515549540a');

  // A wrong token must be rejected
  const bad = new TunnelAgent({ relay: `127.0.0.1:${controlPort}`, token: 'wrong-token-xxxxxxxxx', remotePort: publicPort, localPort: gamePort }).start();
  await waitFor(() => bad.error === 'Token inválido');
  bad.stop();

  agent.stop();
  await relay.stop();
  game.close();
});
