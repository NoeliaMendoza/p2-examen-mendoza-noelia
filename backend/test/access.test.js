import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { createAccess } from '../src/access.js';

const issuer = 'https://videoteca-test.example/';
const audience = 'https://videoteca-test-api';
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });

function token(permissions, claims = {}, key = keys.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = { iss: issuer, aud: audience, sub: 'test-user', iat: now, exp: now + 60, permissions, ...claims };
  const content = encode(header) + '.' + encode(payload);
  return content + '.' + sign('RSA-SHA256', Buffer.from(content), key).toString('base64url');
}

async function start(t, access) {
  const events = [];
  const writes = [];
  const record = { id: '7', title: 'Registro de prueba' };
  const repository = {
    list: async () => ({ rows: [record], hasNext: false }),
    get: async () => record,
    create: async () => (writes.push('create'), record),
    update: async () => (writes.push('update'), record),
    restore: async () => (writes.push('restore'), record),
    remove: async () => { writes.push('archive'); },
  };
  const catalog = {
    movies: repository, shows: repository, seasons: repository,
    highlights: async () => [], seasonsOf: async () => [],
    registerShow: async () => (writes.push('registration'), { show: record, firstSeason: record }),
  };
  const server = createApp(catalog, event => events.push(event), access).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/api/';
  return {
    events, writes,
    request(path, jwt, method = 'GET') {
      return fetch(url + path, { method, headers: jwt ? { Authorization: 'Bearer ' + jwt } : {} });
    },
  };
}

test('JWT RS256 y permisos en rutas de lectura y administración', async t => {
  const access = createAccess({ issuer, audience, publicKey: keys.publicKey.export({ type: 'spki', format: 'pem' }) });
  const { request, events, writes } = await start(t, access);
  const reader = token(['read:catalog']);
  const admin = token(['read:catalog', 'manage:catalog']);

  for (const bad of [undefined, 'token-invalido', token(['read:catalog'], { exp: 1000 }),
    token(['read:catalog'], { aud: 'otra-api' }), token(['read:catalog'], { iss: 'https://otro.example/' }),
    token(['read:catalog'], {}, otherKeys.privateKey)]) {
    assert.equal((await request('movies', bad)).status, 401);
  }
  assert.equal((await request('movies', reader)).status, 200);
  assert.equal((await request('movies', token([]))).status, 403);
  assert.equal((await request('movies?status=archived', reader)).status, 403);
  assert.equal((await request('movies/7?status=archived', reader)).status, 403);

  const mutations = [['movies', 'POST', 201], ['shows/7', 'PATCH', 200], ['seasons/7', 'DELETE', 204],
    ['movies/7/restore', 'PATCH', 200], ['shows/with-first-season', 'POST', 201]];
  for (const [path, method] of mutations) assert.equal((await request(path, reader, method)).status, 403);
  assert.deepEqual(writes, []);
  for (const [path, method, status] of mutations) assert.equal((await request(path, admin, method)).status, status);
  assert.deepEqual(writes, ['create', 'update', 'archive', 'restore', 'registration']);
  assert.equal((await request('movies?status=archived', admin)).status, 200);

  const session = await request('auth/session', reader);
  assert.deepEqual(await session.json(), { permissions: ['read:catalog'] });
  assert.ok(events.some(event => event.event === 'auth.session' && event.requestId === session.headers.get('x-request-id')));
  assert.ok(events.some(event => event.event === 'auth.denied' && event.status === 403));
  assert.equal((await request('auth/logout', reader, 'POST')).status, 204);
});

test('sin configurar Auth0, el catálogo local es de solo lectura', async t => {
  const { request, writes } = await start(t, createAccess(null));
  assert.equal((await request('movies')).status, 200);
  assert.equal((await request('movies?status=archived')).status, 503);
  assert.equal((await request('movies', undefined, 'POST')).status, 503);
  assert.equal((await request('auth/session')).status, 503);
  assert.deepEqual(writes, []);
});
