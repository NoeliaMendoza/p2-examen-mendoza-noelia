import { useCallback, useEffect, useState } from 'react';
import { useIdentity } from './auth-context.js';

export async function api(path, { body, token, withPage = false, ...options } = {}) {
  const response = await fetch('/api/' + path, {
    ...options,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (response.status === 404 && (!data || data.message === 'Recurso no encontrado.')) {
    throw new Error('Esta ruta no está disponible. Reinicia el backend con npm start.');
  }
  if (!response.ok || data === null) throw new Error(data?.message || 'No se pudo completar la solicitud.');
  return withPage ? { data, hasNext: response.headers.get('X-Has-Next-Page') === 'true',
    total: response.headers.get('X-Total-Count'), pages: response.headers.get('X-Total-Pages') } : data;
}

export function useApi() {
  const { accessToken, isAuthenticated } = useIdentity();
  return useCallback(async (path, options) => {
    const token = isAuthenticated ? await accessToken() : undefined;
    return api(path, { ...options, token });
  }, [accessToken, isAuthenticated]);
}

export function useData(path, revision = 0, { publicRead = false } = {}) {
  const authenticatedApi = useApi();
  const request = publicRead ? api : authenticatedApi;
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    request(path, { signal: controller.signal, withPage: true }).then(result => {
      if (!controller.signal.aborted) setResult({ path, revision, ...result });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ path, revision, error: error.message });
    });
    return () => controller.abort();
  }, [request, path, revision]);
  return result?.path === path && result.revision === revision ? result : null;
}

export function listPath(type, title, page = 1, status = 'active') {
  return type + '?' + new URLSearchParams({ q: title, page, status });
}
