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
  return Array.isArray(permissions) ? permissions : [];
}

export function createAccess(settings = authSettings()) {
  const unavailable = (req, res, next) => next(new CatalogError(503, 'La administración requiere configurar Auth0.'));
  const verify = settings ? auth({ ...settings, tokenSigningAlg: 'RS256', clockTolerance: 5 }) : unavailable;
  function requirePermission(permission) {
    return (req, res, next) => {
      if (!permissionsOf(req).includes(permission)) {
        return next(new CatalogError(403, 'Tu cuenta no tiene permiso para esta operación.'));
      }
      next();
    };
  }

  const read = requirePermission(READ_CATALOG);
  const manage = requirePermission(MANAGE_CATALOG);
  return {
    verify,
    read: settings ? [verify, read] : [],
    manage: [verify, manage],
    archived(req, res, next) {
      if (req.query.status !== 'archived') return next();
      if (!settings) return unavailable(req, res, next);
      // With Auth0 configured, the read guard already verified this request.
      manage(req, res, next);
    },
  };
}
