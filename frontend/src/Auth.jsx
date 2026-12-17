import { Auth0Provider, useAuth0 } from '@auth0/auth0-react';
import { useCallback, useEffect, useState } from 'react';
import { AuthContext } from './auth-context.js';
import { api } from './api.js';

const { domain, clientId, audience } = __VIDEOTECA_AUTH0__;

function AuthSession({ children }) {
  const { isAuthenticated, isLoading, getAccessTokenSilently, loginWithRedirect, logout, error } = useAuth0();
  const [session, setSession] = useState(null);
  const [loginFailed, setLoginFailed] = useState(false);
  const accessToken = useCallback(() => getAccessTokenSilently(), [getAccessTokenSilently]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const controller = new AbortController();
    accessToken().then(token => {
      if (!controller.signal.aborted) return api('auth/session', { token, signal: controller.signal });
    }).then(data => {
      if (!controller.signal.aborted) setSession(data);
    }).catch(() => {
      if (!controller.signal.aborted) setSession({ failed: true });
    });
    return () => controller.abort();
  }, [accessToken, isAuthenticated]);

  async function signIn(connection) {
    setLoginFailed(false);
    try {
      const options = connection ? { authorizationParams: { connection, prompt: 'login' } } : undefined;
      await loginWithRedirect(options);
    } catch {
      setLoginFailed(true);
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
      } catch {
        setSession({ failed: true });
      }
    }
  }

  return <AuthContext.Provider value={{
    enabled: true, isAuthenticated, loading: isLoading || (isAuthenticated && !session),
    failed: !!error || loginFailed || session?.failed, permissions: session?.permissions ?? [],
    accessToken, signIn, signOut,
  }}>{children}</AuthContext.Provider>;
}

export function Auth({ children }) {
  if (!domain && !clientId && !audience) return children;
  if (!domain || !clientId || !audience) {
    return <main className="shell admin"><h1>Configuración de Auth0</h1><p>Completa las tres variables de Auth0 en el archivo .env de la raíz y reinicia Vite.</p></main>;
  }
  return <Auth0Provider domain={domain} clientId={clientId} authorizationParams={{
    redirect_uri: window.location.origin,
    audience,
    scope: 'openid profile email read:catalog manage:catalog',
  }}><AuthSession>{children}</AuthSession></Auth0Provider>;
}
