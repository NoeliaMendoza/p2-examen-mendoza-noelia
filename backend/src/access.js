import { auth } from 'express-oauth2-jwt-bearer';
import { CatalogError } from './catalog-error.js';

export const READ_CATALOG = 'read:catalog';
export const MANAGE_CATALOG = 'manage:catalog';

function authSettings() {
  const domain = process.env.AUTH0_DOMAIN?.trim();
  const audience = process.env.AUTH0_AUDIENCE?.trim();
  if (!domain && !audience) return null;
  if (!domain || !audience || !/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z\d-]+$/i.test(domain)) {
    throw new Error('Configura AUTH0_DOMAIN (solo el dominio) y AUTH0_AUDIENCE en el archivo .env de la raíz.');
  }
  return { issuerBaseURL: 'https://' + domain + '/', audience };
}

export function permissionsOf(req) {
  const permissions = req.auth?.payload?.permissions;
  const assigned = Array.isArray(permissions) ? permissions : [];
  return req.defaultCatalogReader && !assigned.includes(READ_CATALOG) ? [...assigned, READ_CATALOG] : assigned;
}

export function createAccess(settings = authSettings(), spaClientId = process.env.AUTH0_CLIENT_ID?.trim()) {
  const unavailable = (req, res, next) => next(new CatalogError(503, 'La administración requiere configurar Auth0.'));
  const verifyJwt = settings ? auth({ ...settings, tokenSigningAlg: 'RS256', clockTolerance: 5 }) : unavailable;
  function verify(req, res, next) {
    return verifyJwt(req, res, error => {
      if (error) return next(error);
      const { sub, azp, client_id: clientId, gty } = req.auth.payload;
      // Default reader applies only to a user authenticated through our SPA.
      req.defaultCatalogReader = Boolean(spaClientId && (azp ?? clientId) === spaClientId
        && /^(auth0|google-oauth2|github)\|[^\s]+$/.test(sub ?? '')
        && gty !== 'client-credentials');
      next();
    });
  }
  function requirePermission(permission) {
    return (req, res, next) => {
      if (!permissionsOf(req).includes(permission)) {
        return next(new CatalogError(403, 'Tu cuenta no tiene permiso para esta operación.'));
      }
      next();
    };
  }

  const manage = requirePermission(MANAGE_CATALOG);
  return {
    verify,
    manage: [verify, manage],
    reserve: [verify, (req, res, next) => {
      const { sub, gty } = req.auth.payload;
      const permissions = permissionsOf(req);
      if (typeof sub !== 'string' || !sub || gty === 'client-credentials' || sub.endsWith('@clients') ||
          !permissions.some(permission => permission === READ_CATALOG || permission === MANAGE_CATALOG)) {
        return next(new CatalogError(403, 'Tu cuenta no tiene permiso para reservar.'));
      }
      next();
    }],
    archived(req, res, next) {
      if (req.query.status !== 'archived') return next();
      return verify(req, res, error => error ? next(error) : manage(req, res, next));
    },
  };
}
