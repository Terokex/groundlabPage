import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { handleApiRequest } = require('./app.js');

function groundlabDevPlugin() {
  return {
    name: 'groundlab-dev-middleware',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url === '/skylab' || req.url === '/skylab/') {
          req.url = '/index.html';
          next();
          return;
        }
        if (
          req.url === '/admin' ||
          req.url === '/admin/' ||
          req.url === '/skylab/admin' ||
          req.url === '/skylab/admin/'
        ) {
          req.url = '/admin.html';
          next();
          return;
        }
        if (
          req.url === '/stats' ||
          req.url === '/stats/' ||
          req.url === '/skylab/stats' ||
          req.url === '/skylab/stats/'
        ) {
          req.url = '/stats.html';
          next();
          return;
        }
        if (
          req.url === '/facer' ||
          req.url === '/facer/' ||
          req.url === '/facial-recognition' ||
          req.url === '/facial-recognition/'
        ) {
          req.url = '/facer.html';
          next();
          return;
        }
        if (req.url && req.url.startsWith('/api/')) {
          try {
            const handled = await handleApiRequest(req, res);
            if (handled) return;
          } catch (err) {
            res.statusCode = err.statusCode || 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err.message || 'Internal Server Error' }));
            return;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), groundlabDevPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        admin: path.resolve(__dirname, 'admin.html'),
        stats: path.resolve(__dirname, 'stats.html'),
        facer: path.resolve(__dirname, 'facer.html'),
      },
    },
  },
  server: {
    proxy: {
      '/go2rtc': 'http://localhost:3000',
    },
  },
});
