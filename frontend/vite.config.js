import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const projectRoot = fileURLToPath(new URL('../', import.meta.url));
  const env = loadEnv(mode, projectRoot, ['AUTH0_DOMAIN', 'AUTH0_CLIENT_ID', 'AUTH0_AUDIENCE']);

  return {
    plugins: [react()],
    define: {
      __VIDEOTECA_AUTH0__: JSON.stringify({
        domain: env.AUTH0_DOMAIN?.trim(),
        clientId: env.AUTH0_CLIENT_ID?.trim(),
        audience: env.AUTH0_AUDIENCE?.trim(),
      }),
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: { '/api': 'http://127.0.0.1:3001' },
    },
  };
});
