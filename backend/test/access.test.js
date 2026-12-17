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
  const reservations = new Map();
  const record = { id: '7', title: 'Registro de prueba' };
  let failure;
  const repository = {
    list: async () => { if (failure) throw failure; return { rows: [record], hasNext: false, total: 1, pages: 1 }; },
    get: async () => record,
    create: async () => (writes.push('create'), record),
    update: async () => (writes.push('update'), record),
    restore: async () => (writes.push('restore'), record),
    remove: async () => { writes.push('archive'); },
  };
  const catalog = {
    movies: repository, shows: repository, seasons: repository,
    highlights: async () => [], seasonsOf: async () => [], viewingStats: async () => [],
    registerShow: async () => (writes.push('registration'), { show: record, firstSeason: record }),
    movieReservation: async (id, sub) => ({ reserved: reservations.get(sub)?.has(id) ?? false }),
    reserveMovie: async (id, sub) => {
      if (!reservations.has(sub)) reservations.set(sub, new Set());
      const movies = reservations.get(sub);
      const created = !movies.has(id);
      movies.add(id);
      return { reserved: true, created };
    },
    listReservations: async sub => [...(reservations.get(sub) ?? [])].map(id => ({ movie_id: id })),
    cancelReservation: async (id, sub) => reservations.get(sub)?.delete(id),
  };
  const server = createApp(catalog, event => events.push(event), access).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/api/';
  return {
    events, writes, url,
    fail(error) { failure = error; },
    request(path, jwt, method = 'GET') {
      return fetch(url + path, { method, headers: jwt ? { Authorization: 'Bearer ' + jwt } : {} });
    },
  };
}

test('el catálogo es público y las operaciones de administración requieren JWT y permisos', async t => {
  const access = createAccess({ issuer, audience, publicKey: keys.publicKey.export({ type: 'spki', format: 'pem' }) });
  const { request, events, writes } = await start(t, access);
  const reader = token(['read:catalog']);
  const admin = token(['read:catalog', 'manage:catalog']);

  for (const bad of [undefined, 'token-invalido', token(['read:catalog'], { exp: 1000 }),
    token(['read:catalog'], { aud: 'otra-api' }), token(['read:catalog'], { iss: 'https://otro.example/' }),
    token(['read:catalog'], {}, otherKeys.privateKey)]) {
    assert.equal((await request('auth/session', bad)).status, 401);
  }
  for (const path of ['movies', 'movies/7', 'shows', 'shows/7', 'shows/7/seasons', 'seasons', 'highlights', 'movies/7/views']) {
    assert.equal((await request(path)).status, 200, path);
  }
  const page = await request('movies');
  assert.equal(page.headers.get('x-total-count'), '1');
  assert.equal(page.headers.get('x-total-pages'), '1');
  assert.equal((await request('movies', undefined, 'POST')).status, 401);
  assert.equal((await request('movies?status=archived')).status, 401);
  assert.equal((await request('movies/7?status=archived')).status, 401);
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
  const reasons = new Set(events.filter(event => event.event === 'auth.denied').map(event => event.reason));
  for (const reason of ['missing_token', 'invalid_token', 'token_expired', 'insufficient_permission']) {
    assert.ok(reasons.has(reason), 'falta el motivo ' + reason);
  }
  assert.ok(events.some(event => event.event === 'catalog.changed' && event.user === 'test-user'));
  assert.ok(events.every(event => !JSON.stringify(event).includes(admin)), 'un evento contiene el token');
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

test('las cuentas nuevas de la SPA reciben lectura sin acceso de administración', async t => {
  const spa = 'videoteca-spa';
  const access = createAccess({ issuer, audience, publicKey: keys.publicKey.export({ type: 'spki', format: 'pem' }) }, spa);
  const { request, writes } = await start(t, access);
  const newUser = token([], { sub: 'auth0|new-user', azp: spa });
  const socialUser = token([], { sub: 'github|new-user', client_id: spa });
  for (const user of [newUser, socialUser]) {
    assert.equal((await request('movies', user)).status, 200);
    assert.deepEqual(await (await request('auth/session', user)).json(), { permissions: ['read:catalog'] });
    assert.equal((await request('movies', user, 'POST')).status, 403);
    assert.equal((await request('movies?status=archived', user)).status, 403);
  }
  for (const jwt of [token([], { sub: 'auth0|new-user', azp: 'other-spa' }),
    token([], { sub: spa + '@clients', azp: spa, gty: 'client-credentials' })]) {
    assert.deepEqual(await (await request('auth/session', jwt)).json(), { permissions: [] });
    assert.equal((await request('movies', jwt, 'POST')).status, 403);
  }
  assert.deepEqual(writes, []);
});

test('un fallo interno responde 500 sin detalles y registra la causa', async t => {
  const { request, events, fail } = await start(t, createAccess(null));
  fail(new Error('conexión rechazada por PostgreSQL'));
  const response = await request('movies');
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { message: 'No se pudo procesar la solicitud.' });
  const error = events.find(event => event.event === 'request.error');
  assert.equal(error.level, 'error');
  assert.equal(error.errorMessage, 'conexión rechazada por PostgreSQL');
  assert.match(error.stack, /Error: conexión rechazada/);
  assert.equal(error.requestId, response.headers.get('x-request-id'));
});

test('las reservas requieren una cuenta y cada usuario solo controla las propias', async t => {
  const spa = 'videoteca-spa';
  const access = createAccess({ issuer, audience, publicKey: keys.publicKey.export({ type: 'spki', format: 'pem' }) }, spa);
  const { request, events } = await start(t, access);
  const movie = 'movies/7/reservation';
  const first = token([], { sub: 'auth0|first', azp: spa });
  const second = token(['read:catalog'], { sub: 'github|second' });
  const machine = token(['read:catalog'], { sub: spa + '@clients', gty: 'client-credentials' });
  assert.equal((await request(movie, undefined, 'PUT')).status, 401);
  assert.equal((await request(movie, machine, 'PUT')).status, 403);
  assert.equal((await request(movie, first, 'PUT')).status, 201);
  assert.equal((await request(movie, first, 'PUT')).status, 200);
  assert.deepEqual(await (await request(movie, first)).json(), { reserved: true });
  assert.deepEqual(await (await request(movie, second)).json(), { reserved: false });
  assert.equal((await request(movie, second, 'DELETE')).status, 204);
  assert.deepEqual(await (await request('reservations', first)).json(), [{ movie_id: '7' }]);
  assert.deepEqual(await (await request('reservations', second)).json(), []);
  assert.equal((await request(movie, first, 'DELETE')).status, 204);
  assert.deepEqual(await (await request('reservations', first)).json(), []);
  assert.equal(events.filter(event => event.event === 'movie.reserved').length, 1);
});

test('un inicio de sesión rechazado por Auth0 queda registrado sin datos libres', async t => {
  const { events, url } = await start(t, createAccess(null));
  const send = body => fetch(url + 'auth/login-failed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await send({ error: 'access_denied', connection: 'google-oauth2' })).status, 204);
  const event = events.find(item => item.event === 'auth.login_failed');
  assert.equal(event.reason, 'access_denied');
  assert.equal(event.connection, 'google-oauth2');
  assert.equal(event.outcome, 'rejected');
  await send({ error: 'texto <script> con correo@ejemplo.com' });
  assert.equal(events.filter(item => item.event === 'auth.login_failed').at(-1).reason, 'unknown');
});
