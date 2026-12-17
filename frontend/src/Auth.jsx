import { Auth0Provider, useAuth0 } from '@auth0/auth0-react';
import { useCallback, useEffect, useState } from 'react';
import { AuthContext } from './auth-context.js';
import { api } from './api.js';

const { domain, clientId, audience } = __VIDEOTECA_AUTH0__;

// Traduce los errores más comunes de Auth0 y de la API a una indicación concreta para el usuario.
function describeFailure(error) {
  const message = String(error?.message ?? error ?? '');
  if (/connection.*(not enabled|disabled)|no connections enabled/i.test(message)) {
    return 'La conexión elegida no está activada para Videoteca Web en Auth0. Actívala en Authentication y vuelve a intentarlo.';
  }
  if (/service not found|audience/i.test(message)) return 'Auth0 no reconoce la API configurada. Revisa AUTH0_AUDIENCE en el archivo .env.';
  if (/access_denied|denied|cancel/i.test(message)) return 'Auth0 rechazó el inicio de sesión: ' + message;
  if (/failed to fetch|networkerror|esta ruta no está disponible/i.test(message)) return 'La API no respondió. Comprueba que el backend esté iniciado con npm start.';
  if (/login_required|consent_required|missing refresh token/i.test(message)) return 'La sesión de Auth0 expiró. Vuelve a iniciar sesión.';
  return message || 'Error desconocido.';
}

function AuthSession({ children, returnMovie, clearReturnMovie }) {
  const { isAuthenticated, isLoading, getAccessTokenSilently, loginWithRedirect, logout, error } = useAuth0();
  const [session, setSession] = useState(null);
  const [loginFailure, setLoginFailure] = useState(null);
  const accessToken = useCallback(() => getAccessTokenSilently(), [getAccessTokenSilently]);

  // Registra en la API (y en Loki) un inicio de sesión que Auth0 rechazó al volver a la SPA.
  useEffect(() => {
    if (!error) return;
    const connection = sessionStorage.getItem('videoteca:connection') ?? undefined;
    fetch('/api/auth/login-failed', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: error.error ?? 'unknown', connection }), keepalive: true }).catch(() => {});
    sessionStorage.removeItem('videoteca:connection');
  }, [error]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const controller = new AbortController();
    accessToken().then(token => {
      if (!controller.signal.aborted) return api('auth/session', { token, signal: controller.signal });
    }).then(data => {
      if (!controller.signal.aborted) setSession(data);
    }).catch(failure => {
      if (!controller.signal.aborted) setSession({ failed: true, reason: describeFailure(failure) });
    });
    return () => controller.abort();
  }, [accessToken, isAuthenticated]);

  // extra admite login_hint (correo ya escrito) y screen_hint=signup (registro) de Auth0.
  async function signIn(connection, extra = {}, appState) {
    if (connection) sessionStorage.setItem('videoteca:connection', connection);
    setLoginFailure(null);
    try {
      await loginWithRedirect({ appState, authorizationParams: connection ? { connection, prompt: 'login', ...extra } : undefined });
    } catch (failure) {
      setLoginFailure(describeFailure(failure));
    }
  }

  async function signOut() {
    setSession(null);
    try {
      await api('auth/logout', { method: 'POST', token: await accessToken(), signal: AbortSignal.timeout(2000) });
    } catch {
      // Logout must remain available when the backend is unavailable or a token expires.
    } finally {
      try {
        await logout({ logoutParams: { returnTo: window.location.origin } });
      } catch (failure) {
        setSession({ failed: true, reason: describeFailure(failure) });
      }
    }
  }

  return <AuthContext.Provider value={{
    enabled: true, isAuthenticated, loading: isLoading || (isAuthenticated && !session),
    failed: !!error || !!loginFailure || !!session?.failed,
    failureReason: (error && describeFailure(error)) || loginFailure || session?.reason,
    permissions: session?.permissions ?? [],
    accessToken, signIn, signOut, returnMovie, clearReturnMovie,
  }}>{children}</AuthContext.Provider>;
}

export function Auth({ children }) {
  const [returnMovie, setReturnMovie] = useState(null);
  if (!domain && !clientId && !audience) return children;
  if (!domain || !clientId || !audience) {
    return <main className="sign-in"><section className="sign-in-panel"><h1>Falta configurar Auth0</h1><p>Completa AUTH0_DOMAIN, AUTH0_CLIENT_ID y AUTH0_AUDIENCE en el archivo .env de la raíz y reinicia Vite.</p></section></main>;
  }
  return <Auth0Provider domain={domain} clientId={clientId} onRedirectCallback={appState => {
    const movie = appState?.reservationMovie;
    if (typeof movie === 'string' && /^[1-9]\d{0,18}$/.test(movie)) setReturnMovie(movie);
    window.history.replaceState({}, document.title, window.location.pathname);
  }} authorizationParams={{
    redirect_uri: window.location.origin,
    audience,
    scope: 'openid profile email read:catalog manage:catalog',
  }}><AuthSession returnMovie={returnMovie} clearReturnMovie={() => setReturnMovie(null)}>{children}</AuthSession></Auth0Provider>;
}
