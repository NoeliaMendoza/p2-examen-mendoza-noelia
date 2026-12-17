import { randomUUID } from 'node:crypto';
import express from 'express';
import { CatalogError } from './catalog-error.js';
import { identifier, resources } from './catalog.js';
import { createEvents } from './events.js';
import { createAccess, MANAGE_CATALOG, permissionsOf, READ_CATALOG } from './access.js';

// Identificador estable del usuario autenticado (claim "sub" del JWT), sin datos del token.
function userOf(req) {
  return req.auth?.payload?.sub;
}

function operationOf(req) {
  return req.method + ' ' + (req.route?.path ?? req.path);
}

// Clasifica el rechazo de express-oauth2-jwt-bearer sin registrar el token.
function denialReason(error) {
  if (error.status === 403) return 'insufficient_permission';
  if (error.code === 'invalid_token') return /"exp" claim/.test(error.message) ? 'token_expired' : 'invalid_token';
  if (error.code === 'invalid_request') return 'invalid_request';
  return 'missing_token';
}

export function createApp(catalog, publish = createEvents(), access = createAccess()) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const start = performance.now();
    req.requestId = randomUUID();
    res.set('X-Request-Id', req.requestId);
    publish({ event: 'request.started', requestId: req.requestId, operation: operationOf(req), path: req.path });
    res.once('finish', () => publish({
      event: 'request.finished', requestId: req.requestId,
      operation: operationOf(req), path: req.path, user: userOf(req),
      outcome: res.statusCode < 400 ? 'success' : 'error',
      status: res.statusCode, durationMs: Math.round(performance.now() - start),
    }));
    next();
  });
  const parseBody = express.json({ limit: '32kb' });

  app.get('/api/auth/session', access.verify, (req, res) => {
    const permissions = permissionsOf(req).filter(permission => permission === READ_CATALOG || permission === MANAGE_CATALOG);
    publish({ event: 'auth.session', requestId: req.requestId, operation: 'auth.session', outcome: 'success',
      user: userOf(req), permissions });
    res.set('Cache-Control', 'no-store').json({ permissions });
  });
  // Auth0 rechaza algunos inicios de sesión antes de emitir un token y devuelve el error a la SPA.
  // La SPA informa solo el código OAuth y la conexión para que el rechazo quede registrado en Loki.
  app.post('/api/auth/login-failed', express.json({ limit: '1kb' }), (req, res) => {
    const { error, connection } = req.body ?? {};
    const clean = value => typeof value === 'string' && /^[a-z0-9_|-]{1,64}$/i.test(value) ? value : undefined;
    publish({ event: 'auth.login_failed', requestId: req.requestId, level: 'warn', operation: 'auth.login',
      outcome: 'rejected', reason: clean(error) ?? 'unknown', connection: clean(connection) });
    res.status(204).end();
  });
  app.post('/api/auth/logout', access.verify, (req, res) => {
    publish({ event: 'auth.logout', requestId: req.requestId, operation: 'auth.logout', outcome: 'requested', user: userOf(req) });
    res.status(204).end();
  });

  app.get('/api/highlights', async (req, res) => res.json(await catalog.highlights()));
  app.get('/api/reservations', ...access.reserve, async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await catalog.listReservations(userOf(req)));
  });
  app.get('/api/movies/:id/reservation', ...access.reserve, async (req, res) => {
    const status = await catalog.movieReservation(identifier(req.params.id), userOf(req));
    res.set('Cache-Control', 'no-store').json(status);
  });
  app.put('/api/movies/:id/reservation', ...access.reserve, async (req, res) => {
    const movieId = identifier(req.params.id);
    const { reserved, created } = await catalog.reserveMovie(movieId, userOf(req));
    if (created) publish({ event: 'movie.reserved', requestId: req.requestId, operation: 'movie.reserve',
      outcome: 'success', recordId: movieId, user: userOf(req) });
    res.set('Cache-Control', 'no-store').status(created ? 201 : 200).json({ reserved });
  });
  app.delete('/api/movies/:id/reservation', ...access.reserve, async (req, res) => {
    await catalog.cancelReservation(identifier(req.params.id), userOf(req));
    res.status(204).end();
  });
  app.post('/api/shows/with-first-season', ...access.manage, parseBody, async (req, res) => {
    const result = await catalog.registerShow(req.body, ({ outcome, ...details }) => publish({
      event: 'series.registration', requestId: req.requestId, operation: 'show.create_with_first_season',
      level: outcome === 'commit' ? 'info' : outcome === 'rollback' ? 'warn' : 'error',
      outcome, user: userOf(req), ...details,
    }));
    res.status(201).json(result);
  });
  for (const type of ['movies', 'shows']) {
    app.get('/api/' + type + '/:id/views', async (req, res) => {
      const id = identifier(req.params.id);
      await catalog[type].get(id);
      res.json(await catalog.viewingStats(type, id));
    });
  }
  app.get('/api/shows/:id/seasons', async (req, res) => {
    const id = identifier(req.params.id);
    await catalog.shows.get(id);
    res.json(await catalog.seasonsOf(id));
  });

  for (const name of Object.keys(resources)) {
    const model = catalog[name];
    const path = '/api/' + name;
    app.get(path, access.archived, async (req, res) => {
      const { q = '', page = '1', status = 'active' } = req.query;
      if (typeof q !== 'string' || q.length > 120 || typeof page !== 'string' || !/^[1-9]\d{0,4}$/.test(page)) {
        throw new CatalogError(400, 'Usa un título de hasta 120 caracteres y una página válida.');
      }
      if (status !== 'active' && status !== 'archived') throw new CatalogError(400, 'Estado inválido.');
      const result = await model.list(q.trim(), Number(page), status === 'archived');
      res.set({ 'X-Has-Next-Page': String(result.hasNext), 'X-Total-Count': String(result.total),
        'X-Total-Pages': String(result.pages) }).json(result.rows);
    });
    app.get(path + '/:id', access.archived,
      async (req, res) => res.json(await model.get(identifier(req.params.id), req.query.status === 'archived')));
    function recordChange(req, action, id) {
      publish({ event: 'catalog.changed', requestId: req.requestId,
        operation: name + '.' + action, outcome: 'success', recordId: id, user: userOf(req) });
    }

    app.post(path, ...access.manage, parseBody, async (req, res) => {
      const record = await model.create(req.body);
      recordChange(req, 'create', record.id);
      res.status(201).json(record);
    });
    app.patch(path + '/:id', ...access.manage, parseBody, async (req, res) => {
      const record = await model.update(identifier(req.params.id), req.body);
      recordChange(req, 'update', record.id);
      res.json(record);
    });
    app.patch(path + '/:id/restore', ...access.manage, async (req, res) => {
      const record = await model.restore(identifier(req.params.id));
      recordChange(req, 'restore', record.id);
      res.json(record);
    });
    app.delete(path + '/:id', ...access.manage, async (req, res) => {
      const id = identifier(req.params.id);
      await model.remove(id);
      recordChange(req, 'archive', id);
      res.status(204).end();
    });
  }

  app.use((req, res) => res.status(404).json({ message: 'Recurso no encontrado.' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const authError = error.status === 401 || error.status === 403
      || (error.status === 400 && error.code === 'invalid_request');
    if (authError) {
      const status = error.status;
      const reason = denialReason(error);
      publish({ event: 'auth.denied', requestId: req.requestId, level: 'warn', operation: operationOf(req),
        outcome: 'denied', status, reason, user: userOf(req) });
      if (status === 401) res.set('WWW-Authenticate', 'Bearer');
      const message = {
        400: 'La solicitud de autenticación está mal formada.',
        401: reason === 'token_expired' ? 'El access token ha caducado.' : 'Se requiere un access token válido.',
        403: 'Tu cuenta no tiene permiso para esta operación.',
      }[status];
      return res.status(status).json({ message });
    }
    const controlled = error instanceof CatalogError || ['23503', '23505'].includes(error.code)
      || ['entity.parse.failed', 'entity.too.large'].includes(error.type);
    // Se registran nombre, mensaje y pila para investigar el fallo. El campo "detail" de PostgreSQL
    // se omite porque puede contener valores de las filas, y el cliente solo recibe un mensaje genérico.
    publish({ event: 'request.error', requestId: req.requestId, level: controlled ? 'warn' : 'error',
      operation: operationOf(req), outcome: 'error', user: userOf(req),
      status: error instanceof CatalogError ? error.status : undefined,
      errorName: error.name, errorMessage: error.message, code: error.code, constraint: error.constraint,
      stack: controlled ? undefined : error.stack });
    if (error instanceof CatalogError) return res.status(error.status).json({ message: error.message });
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
      return res.status(400).json({ message: 'El cuerpo JSON es inválido o supera el tamaño permitido.' });
    }
    if (error.code === '23505') return res.status(409).json({ message: 'Ya existe un registro con ese valor único.' });
    if (error.code === '23503') {
      return res.status(409).json({ message: 'La serie seleccionada no existe.' });
    }
    res.status(500).json({ message: 'No se pudo procesar la solicitud.' });
  });
  return app;
}
