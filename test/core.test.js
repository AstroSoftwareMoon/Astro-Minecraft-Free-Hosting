// Unit tests for the core building blocks. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ASTRO_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-test-'));

const { hashPassword, verifyPassword, totp, verifyTotp, generateTotpSecret, base32Encode, base32Decode } = await import('../src/core/auth.js');
const { parseCron, cronMatches, nextRun } = await import('../src/core/cron.js');
const { safeResolve } = await import('../src/core/files.js');
const { parseProperties, updatePropertiesText } = await import('../src/core/properties.js');
const { compareVersions, requiredJava } = await import('../src/core/software.js');
const { proxyV2Header } = await import('../src/core/tunnel/protocol.js');
const { parsePortRange } = await import('../src/core/tunnel/relay.js');
const { parseRelayAddress } = await import('../src/core/tunnel/agent.js');
const { manualRecords } = await import('../src/core/dns/cloudflare.js');

test('scrypt password hashing', () => {
  const h = hashPassword('correct horse battery');
  assert.ok(h.startsWith('scrypt$'));
  assert.ok(verifyPassword('correct horse battery', h));
  assert.ok(!verifyPassword('wrong', h));
  assert.ok(!verifyPassword('x', 'garbage'));
});

test('TOTP matches RFC 6238 test vector', () => {
  // RFC 6238 SHA1 secret "12345678901234567890", T=59s -> 94287082 (8 digits) -> last 6: 287082
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(totp(secret, 59 * 1000), '287082');
  assert.equal(base32Decode(secret).toString(), '12345678901234567890');
  const s = generateTotpSecret();
  assert.ok(verifyTotp(s, totp(s)));
  assert.ok(!verifyTotp(s, '000000') || totp(s) === '000000');
});

test('cron parser', () => {
  const c = parseCron('0 4 * * *');
  assert.ok(cronMatches(c, new Date(2025, 0, 1, 4, 0)));
  assert.ok(!cronMatches(c, new Date(2025, 0, 1, 4, 1)));
  assert.ok(cronMatches(parseCron('*/15 * * * *'), new Date(2025, 0, 1, 10, 45)));
  assert.ok(cronMatches(parseCron('0 0 * * 7'), new Date(2025, 0, 5, 0, 0))); // Sunday as 7
  assert.ok(cronMatches(parseCron('@daily'), new Date(2025, 5, 3, 0, 0)));
  assert.throws(() => parseCron('61 * * * *'));
  assert.throws(() => parseCron('* * *'));
  const n = nextRun('30 2 * * *', new Date(2025, 0, 1, 3, 0));
  assert.equal(n.getDate(), 2);
  assert.equal(n.getHours(), 2);
});

test('safeResolve blocks path traversal and symlink escapes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-root-'));
  fs.mkdirSync(path.join(root, 'plugins'));
  assert.equal(safeResolve(root, 'plugins/a.yml'), path.join(root, 'plugins', 'a.yml'));
  assert.equal(safeResolve(root, '../../etc/passwd'), path.join(root, 'etc', 'passwd'));
  assert.equal(safeResolve(root, '/etc/passwd'), path.join(root, 'etc', 'passwd'));
  if (process.platform !== 'win32') {
    fs.symlinkSync('/etc', path.join(root, 'evil'));
    assert.throws(() => safeResolve(root, 'evil/passwd'));
  }
});

test('server.properties round trip keeps comments', () => {
  const txt = '#comment\nmotd=Hello\nserver-port=25565\n';
  assert.deepEqual(parseProperties(txt), { motd: 'Hello', 'server-port': '25565' });
  const out = updatePropertiesText(txt, { 'server-port': 25570, pvp: false });
  assert.match(out, /^#comment/);
  assert.match(out, /server-port=25570/);
  assert.match(out, /pvp=false/);
});

test('versions & java requirements', () => {
  assert.ok(compareVersions('1.21.4', '1.9') > 0);
  assert.ok(compareVersions('1.20.4', '1.20.5') < 0);
  assert.equal(requiredJava('1.21.4'), 21);
  assert.equal(requiredJava('1.20.4'), 17);
  assert.equal(requiredJava('1.16.5'), 8);
});

test('tunnel helpers', () => {
  assert.equal(parsePortRange('25565-25567,30000').size, 4);
  assert.deepEqual(parseRelayAddress('1.2.3.4:7000'), { host: '1.2.3.4', port: 7000 });
  assert.deepEqual(parseRelayAddress('relay.example.com'), { host: 'relay.example.com', port: 7000 });
  assert.deepEqual(parseRelayAddress('[2001:db8::1]:7001'), { host: '2001:db8::1', port: 7001 });
  const v4 = proxyV2Header('::ffff:203.0.113.7', 5555, '127.0.0.1', 25565);
  assert.equal(v4.length, 28);
  assert.equal(v4[13], 0x11);
  assert.deepEqual([...v4.subarray(16, 20)], [203, 0, 113, 7]);
  const v6 = proxyV2Header('2001:db8::1', 5555, '127.0.0.1', 25565);
  assert.equal(v6.length, 52);
});

test('manual DNS records include SRV for custom ports', () => {
  const r = manualRecords({ hostname: 'play.example.com', target: '203.0.113.10', port: 30065 });
  assert.equal(r[0].type, 'A');
  assert.equal(r[1].type, 'SRV');
  assert.equal(r[1].value, '0 5 30065 play.example.com');
  assert.equal(manualRecords({ hostname: 'mc.example.com', target: '1.1.1.1', port: 25565 }).length, 1);
});
