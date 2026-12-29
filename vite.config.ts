import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { handleApiRequest } from './src/server/api.ts';

function codemoApiPlugin(): Plugin {
  return {
    name: 'codemo-studio-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) {
          next();
          return;
        }
        handleApiRequest(req, res).catch((err) => {
          console.error('[CodemoStudio API Error]', err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Internal Server Error' }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), codemoApiPlugin()],
  server: {
    port: 3000,
  },
});
