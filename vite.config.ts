import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ensureServerInit, handleApiRequest } from './server/index.js';
import { applyCommonSecurityHeaders, buildAppCspHeader } from './server/security.js';

function createMiddleware(isDev: boolean) {
  const cspHeader = buildAppCspHeader(isDev);
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    applyCommonSecurityHeaders(res);
    if (!(req.url || '').startsWith('/api/')) {
      res.setHeader('Content-Security-Policy', cspHeader);
    }
    void handleApiRequest(req, res, next);
  };
}

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: process.env.DISABLE_HMR !== 'true',
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  plugins: [
    react(),
    {
      name: 'nihongo-api-server',
      configureServer(server) {
        ensureServerInit();
        server.middlewares.use(createMiddleware(true));
      },
      configurePreviewServer(server) {
        ensureServerInit();
        server.middlewares.use(createMiddleware(false));
      },
    },
  ],
});
