const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadEnv } = require('./lib/env');
const store = require('./lib/store');
const {
  computeStatus,
  getDateParts,
  getLatvianHolidays,
  endOfTodayRigaIso,
} = require('./lib/schedule');
const auth = require('./lib/auth');

loadEnv();

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        const err = new Error('Request body too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON payload');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function serveStaticFile(res, distDir, reqPath) {
  let targetRel = reqPath;
  if (targetRel === '/' || targetRel === '/index.html') {
    targetRel = '/index.html';
  } else if (targetRel === '/admin' || targetRel === '/admin/' || targetRel === '/admin.html') {
    targetRel = '/admin.html';
  }

  const resolvedDist = path.resolve(distDir);
  const fullPath = path.resolve(resolvedDist, `.${targetRel}`);
  if (fullPath !== resolvedDist && !fullPath.startsWith(resolvedDist + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (statErr, stat) => {
    if (statErr || !stat.isFile()) {
      if (targetRel === '/index.html' || targetRel === '/admin.html') {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Frontend bundle not built yet. Run "npm run build" first.');
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isHtml = ext === '.html';
    const isHashedAsset = targetRel.startsWith('/assets/');
    const cacheControl = isHtml
      ? 'no-cache'
      : isHashedAsset
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600';

    fs.readFile(fullPath, (readErr, data) => {
      if (readErr) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Error reading file');
        return;
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      });
      res.end(data);
    });
  });
}

function createAppServer(options = {}) {
  const distDir = options.distDir || path.join(__dirname, 'dist');
  store.ensureDataFile();

  return http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const pathname = decodeURIComponent(urlObj.pathname);
      const method = (req.method || 'GET').toUpperCase();

      if (pathname === '/api/status' && method === 'GET') {
        const config = store.readConfig();
        return sendJson(res, 200, {
          status: computeStatus(config),
          site: config.site,
          linkGroups: config.linkGroups,
          cameras: config.cameras,
        });
      }

      if (pathname === '/api/auth/me' && method === 'GET') {
        return sendJson(res, 200, {
          authenticated: auth.verifySession(req),
          configured: auth.isConfigured(),
        });
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const limit = auth.checkRateLimit(req);
        if (!limit.allowed) {
          return sendJson(
            res,
            429,
            { error: `Too many login attempts. Try again in ${limit.retryAfterSec}s.` },
            { 'Retry-After': String(limit.retryAfterSec) }
          );
        }
        const body = await readJsonBody(req);
        const result = auth.verifyPassword(body.password);
        if (result.unconfigured) {
          return sendJson(res, 503, {
            error: 'ADMIN_PASSWORD is not configured in .env on the server.',
          });
        }
        if (!result.ok) {
          auth.recordFailedLogin(limit.ip);
          return sendJson(res, 401, { error: 'Incorrect password.' });
        }
        auth.clearFailedLogins(limit.ip);
        return sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': auth.createSessionCookie(req) }
        );
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        return sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': auth.clearSessionCookie(req) }
        );
      }

      if (pathname.startsWith('/api/admin/')) {
        if (!auth.verifySession(req)) {
          return sendJson(res, 401, { error: 'Unauthorized' });
        }

        if (pathname === '/api/admin/config' && method === 'GET') {
          const config = store.readConfig();
          return sendJson(res, 200, {
            config,
            status: computeStatus(config),
          });
        }

        if (pathname === '/api/admin/config' && method === 'PUT') {
          const body = await readJsonBody(req);
          const payload = body && body.config ? body.config : body;
          const saved = store.writeConfig(payload);
          return sendJson(res, 200, {
            config: saved,
            status: computeStatus(saved),
          });
        }

        if (pathname === '/api/admin/override' && method === 'POST') {
          const body = await readJsonBody(req);
          const mode = body.mode;
          if (!['auto', 'open', 'closed'].includes(mode)) {
            return sendJson(res, 400, { error: 'Invalid override mode' });
          }
          const config = store.readConfig();
          const untilEndOfDay = Boolean(body.untilEndOfDay);
          config.override = {
            mode,
            reason: mode === 'auto' ? '' : String(body.reason || '').trim().slice(0, 200),
            expiresAt:
              mode !== 'auto' && untilEndOfDay
                ? endOfTodayRigaIso(new Date(), config.timezone)
                : null,
          };
          const saved = store.writeConfig(config);
          return sendJson(res, 200, {
            config: saved,
            status: computeStatus(saved),
          });
        }

        if (pathname === '/api/admin/holidays' && method === 'POST') {
          const body = await readJsonBody(req);
          const config = store.readConfig();
          const currentYear = getDateParts(new Date(), config.timezone).year;
          const year = body.year ? Number(body.year) : currentYear;
          if (!Number.isInteger(year) || year < 2020 || year > 2100) {
            return sendJson(res, 400, { error: 'Invalid year' });
          }

          const holidays = getLatvianHolidays(year);
          const existing = Array.isArray(config.exceptions) ? config.exceptions : [];
          let addedCount = 0;

          for (const holiday of holidays) {
            const alreadyCovered = existing.some(
              (exc) => exc.startDate <= holiday.date && holiday.date <= exc.endDate
            );
            if (!alreadyCovered) {
              existing.push({
                id: `lv_${holiday.date}`,
                startDate: holiday.date,
                endDate: holiday.date,
                type: 'closed',
                start: '14:30',
                end: '18:30',
                reason: holiday.reason,
              });
              addedCount += 1;
            }
          }

          config.exceptions = existing;
          const saved = store.writeConfig(config);
          return sendJson(res, 200, {
            addedCount,
            year,
            config: saved,
            status: computeStatus(saved),
          });
        }

        return sendJson(res, 404, { error: 'Unknown admin endpoint' });
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'Unknown API endpoint' });
      }

      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      return serveStaticFile(res, distDir, pathname);
    } catch (err) {
      const status = err.statusCode || 500;
      return sendJson(res, status, { error: err.message || 'Internal Server Error' });
    }
  });
}

if (require.main === module) {
  if (!auth.isConfigured()) {
    console.warn(
      '[groundlab] Warning: ADMIN_PASSWORD is not set in .env or environment. /admin login will be disabled until configured.'
    );
  }
  const port = Number(process.env.PORT) || 3000;
  const server = createAppServer();
  server.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
}

module.exports = { createAppServer };
