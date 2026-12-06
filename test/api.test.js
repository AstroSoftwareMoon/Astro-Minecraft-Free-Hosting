// API integration test: boots the HTTP server in-process and exercises auth, users and security.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ASTRO_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-api-'));
const { loadConfig, PATHS } = await import('../src/config.js');
const { db } = await import('../src/db.js');
const { createWebServer } = await import('../src/web/server.js');
const { setLocalToken } = await import('../src/core/auth.js');

let server, base;
before(async () => {
  loadConfig();
  db.load();
  setLocalToken('local_test_token_value_123456');
  fs.writeFileSync(PATHS.setupToken, 'ABCDEF1234');
  server = createWebServer({ panel: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const req = (method, url, body, headers = {}) => fetch(base + url, {
  method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined,
});

test('first-run setup requires the setup code', async () => {
  let r = await req('GET', '/api/status');
  assert.equal((await r.json()).setupRequired, true);
  r = await req('POST', '/api/setup', { setupToken: 'WRONG00000', username: 'admin', password: 'password123' });
  assert.equal(r.status, 403);
  r = await req('POST', '/api/setup', { setupToken: 'ABCDEF1234', username: 'admin', password: 'password123' });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  r = await req('POST', '/api/setup', { setupToken: 'ABCDEF1234', username: 'x', password: 'password123' });
  assert.equal(r.status, 409);
});

test('login, CSRF protection and roles', async () => {
  let r = await req('POST', '/api/auth/login', { username: 'admin', password: 'nope' });
  assert.equal(r.status, 401);
  r = await req('POST', '/api/auth/login', { username: 'admin', password: 'password123' });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  r = await req('GET', '/api/me', null, { Cookie: cookie });
  assert.equal((await r.json()).user.username, 'admin');
  // Mutations with a cookie but without the X-Astro header are rejected
  r = await req('POST', '/api/users', { username: 'bob', password: 'password123' }, { Cookie: cookie });
  assert.equal(r.status, 403);
  r = await req('POST', '/api/users', { username: 'bob', password: 'password123' }, { Cookie: cookie, 'X-Astro': '1' });
  assert.equal(r.status, 200);
  // Bob can't see admin pages
  r = await req('POST', '/api/auth/login', { username: 'bob', password: 'password123' });
  const bob = r.headers.get('set-cookie').split(';')[0];
  r = await req('GET', '/api/users', null, { Cookie: bob });
  assert.equal(r.status, 403);
  r = await req('POST', '/api/servers', { name: 'x' }, { Cookie: bob, 'X-Astro': '1' });
  assert.equal(r.status, 403);
});

test('local CLI token and API keys', async () => {
  let r = await req('GET', '/api/servers', null, { Authorization: 'Bearer local_test_token_value_123456' });
  assert.equal(r.status, 200);
  r = await req('GET', '/api/servers', null, { Authorization: 'Bearer astro_invalid' });
  assert.equal(r.status, 401);
  r = await req('POST', '/api/auth/login', { username: 'admin', password: 'password123' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  r = await req('POST', '/api/me/keys', { name: 'ci' }, { Cookie: cookie, 'X-Astro': '1' });
  const { secret } = await r.json();
  r = await req('GET', '/api/me', null, { Authorization: `Bearer ${secret}` });
  assert.equal((await r.json()).user.username, 'admin');
});

test('server creation requires the EULA and validates input', async () => {
  const auth = { Authorization: 'Bearer local_test_token_value_123456' };
  let r = await req('POST', '/api/servers', { name: 'Test', software: 'custom', memory: 1024 }, auth);
  assert.equal(r.status, 400);
  r = await req('POST', '/api/servers', { name: 'Test', software: 'custom', memory: 1024, port: 25999, acceptEula: true }, auth);
  assert.equal(r.status, 200);
  const { server: s } = await r.json();
  r = await req('POST', '/api/servers', { name: 'Dup', software: 'custom', memory: 1024, port: 25999, acceptEula: true }, auth);
  assert.equal(r.status, 409);
  // File manager is sandboxed
  r = await req('PUT', `/api/servers/${s.id}/files/content`, { path: '../../escape.txt', content: 'x' }, auth);
  assert.equal(r.status, 200);
  assert.ok(fs.existsSync(path.join(PATHS.servers, s.id, 'escape.txt')));
  r = await req('GET', `/api/servers/${s.id}/files?path=`, null, auth);
  assert.ok((await r.json()).entries.some((e) => e.name === 'escape.txt'));
  r = await req('DELETE', `/api/servers/${s.id}`, { confirm: 'Test' }, auth);
  assert.equal(r.status, 200);
});

test('security headers are set', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
});
