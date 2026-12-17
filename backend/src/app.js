import { randomUUID } from 'node:crypto';
import express from 'express';
import { CatalogError } from './catalog-error.js';
import { identifier, resources } from './catalog.js';
import { createEvents } from './events.js';
import { createAccess, MANAGE_CATALOG, permissionsOf, READ_CATALOG } from './access.js';

export function createApp(catalog, publish = createEvents(), access = createAccess()) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const start = performance.now();
    req.requestId = randomUUID();
    res.set('X-Request-Id', req.requestId);
    publish({ event: 'request.started', requestId: req.requestId, operation: req.method });
    res.once('finish', () => publish({
      event: 'request.finished', requestId: req.requestId,
      operation: req.method + ' ' + (req.route?.path ?? '(sin ruta)'),
      outcome: res.statusCode < 400 ? 'success' : 'error',
      status: res.statusCode, durationMs: Math.round(performance.now() - start),
    }));
    next();
  });
  const parseBody = express.json({ limit: '32kb' });

  app.get('/api/auth/session', access.verify, (req, res) => {
    const permissions = permissionsOf(req).filter(permission => permission === READ_CATALOG || permission === MANAGE_CATALOG);
    publish({ event: 'auth.session', requestId: req.requestId, operation: 'auth.session', outcome: 'success' });
    res.set('Cache-Control', 'no-store').json({ permissions });
  });
  app.post('/api/auth/logout', access.verify, (req, res) => {
    publish({ event: 'auth.logout', requestId: req.requestId, operation: 'auth.logout', outcome: 'requested' });
    res.status(204).end();
  });

  app.get('/api/highlights', ...access.read, async (req, res) => res.json(await catalog.highlights()));
  app.post('/api/shows/with-first-season', ...access.manage, parseBody, async (req, res) => {
    const result = await catalog.registerShow(req.body, ({ outcome, ...details }) => publish({
      event: 'series.registration', requestId: req.requestId, operation: 'show.create_with_first_season',
      level: outcome === 'commit' ? 'info' : outcome === 'rollback' ? 'warn' : 'error',
      outcome, ...details,
    }));
    res.status(201).json(result);
  });
  app.get('/api/shows/:id/seasons', ...access.read, async (req, res) => {
    const id = identifier(req.params.id);
    await catalog.shows.get(id);
    res.json(await catalog.seasonsOf(id));
  });

  for (const name of Object.keys(resources)) {
    const model = catalog[name];
    const path = '/api/' + name;
    app.get(path, ...access.read, access.archived, async (req, res) => {
      const { q = '', page = '1', status = 'active' } = req.query;
      if (typeof q !== 'string' || q.length > 120 || typeof page !== 'string' || !/^[1-9]\d{0,4}$/.test(page)) {
        throw new CatalogError(400, 'Usa un título de hasta 120 caracteres y una página válida.');
      }
      if (status !== 'active' && status !== 'archived') throw new CatalogError(400, 'Estado inválido.');
      const result = await model.list(q.trim(), Number(page), status === 'archived');
      res.set('X-Has-Next-Page', String(result.hasNext)).json(result.rows);
    });
    app.get(path + '/:id', ...access.read, access.archived,
      async (req, res) => res.json(await model.get(identifier(req.params.id), req.query.status === 'archived')));
    function recordChange(req, action, id) {
      publish({ event: 'catalog.changed', requestId: req.requestId,
        operation: name + '.' + action, outcome: 'success', recordId: id });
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
    if (error.status === 401 || error.status === 403) {
      const status = error.status;
      publish({ event: 'auth.denied', requestId: req.requestId, level: 'warn',
        operation: req.method + ' ' + (req.route?.path ?? '(sin ruta)'), outcome: 'denied', status });
      if (status === 401) res.set('WWW-Authenticate', 'Bearer');
      const message = status === 401 ? 'Se requiere un access token válido.' : 'Tu cuenta no tiene permiso para esta operación.';
      return res.status(status).json({ message });
    }
    const controlled = error instanceof CatalogError || ['23503', '23505'].includes(error.code)
      || ['entity.parse.failed', 'entity.too.large'].includes(error.type);
    publish({ event: 'request.error', requestId: req.requestId, level: controlled ? 'warn' : 'error',
      operation: req.method + ' ' + (req.route?.path ?? '(sin ruta)'), outcome: 'error', code: error.code });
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
