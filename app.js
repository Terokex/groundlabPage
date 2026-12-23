const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadEnv } = require('./lib/env');
const { DEFAULT_ROOM_ID, ROOM_IDS } = require('./lib/rooms');
const store = require('./lib/store');
const {
  computeStatus,
  computeMonthCalendar,
  getDateParts,
  getLatvianHolidays,
  endOfTodayRigaIso,
} = require('./lib/schedule');
const auth = require('./lib/auth');
const printers = require('./lib/printers');
const counterStats = require('./lib/counterStats');
const facer = require('./lib/facer');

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
  if (
    targetRel === '/' ||
    targetRel === '/index.html' ||
    targetRel === '/skylab' ||
    targetRel === '/skylab/' ||
    targetRel === '/skylab/index.html'
  ) {
    targetRel = '/index.html';
  } else if (
    targetRel === '/admin' ||
    targetRel === '/admin/' ||
    targetRel === '/admin.html' ||
    targetRel === '/skylab/admin' ||
    targetRel === '/skylab/admin/' ||
    targetRel === '/skylab/admin.html'
  ) {
    targetRel = '/admin.html';
  } else if (
    targetRel === '/stats' ||
    targetRel === '/stats/' ||
    targetRel === '/stats.html' ||
    targetRel === '/skylab/stats' ||
    targetRel === '/skylab/stats/' ||
    targetRel === '/skylab/stats.html'
  ) {
    targetRel = '/stats.html';
  } else if (
    targetRel === '/facer' ||
    targetRel === '/facer/' ||
    targetRel === '/facer.html' ||
    targetRel === '/facial-recognition' ||
    targetRel === '/facial-recognition/' ||
    targetRel === '/facial-recognition.html'
  ) {
    targetRel = '/facer.html';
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
      if (
        targetRel === '/index.html' ||
        targetRel === '/admin.html' ||
        targetRel === '/stats.html' ||
        targetRel === '/facer.html'
      ) {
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

async function handleApiRequest(req, res) {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const pathname = decodeURIComponent(urlObj.pathname);
  const method = (req.method || 'GET').toUpperCase();

  let roomId = DEFAULT_ROOM_ID;
  let roomPath = pathname;
  if (pathname.startsWith('/api/skylab/')) {
    roomId = 'skylab';
    roomPath = `/api/${pathname.slice('/api/skylab/'.length)}`;
  }

  store.ensureDataFile(roomId);

  if (roomPath === '/api/status' && method === 'GET') {
    const config = store.readConfig(roomId);
    const now = new Date();
    const parts = getDateParts(now, config.timezone || 'Europe/Riga');
    sendJson(res, 200, {
      status: computeStatus(config, now),
      calendar: computeMonthCalendar(config, parts.year, parts.month, now),
      site: config.site,
      linkGroups: config.linkGroups,
      cameras: store.sanitizeCamerasForPublic(config.cameras),
      printerStatuses: printers.getCachedStatuses(config.cameras, roomId),
    });
    return true;
  }

  if (roomPath === '/api/printers' && method === 'GET') {
    const config = store.readConfig(roomId);
    const statuses = await printers.getFreshStatuses(config.cameras, roomId);
    sendJson(res, 200, { printers: statuses });
    return true;
  }

  if (roomPath === '/api/calendar' && method === 'GET') {
    const config = store.readConfig(roomId);
    const now = new Date();
    const parts = getDateParts(now, config.timezone || 'Europe/Riga');
    const monthParam = urlObj.searchParams.get('month');
    let year = parts.year;
    let month = parts.month;
    if (monthParam !== null && monthParam !== '') {
      const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthParam.trim());
      if (!match) {
        sendJson(res, 400, { error: 'Invalid month parameter. Expected YYYY-MM.' });
        return true;
      }
      year = Number(match[1]);
      month = Number(match[2]);
    }
    sendJson(res, 200, computeMonthCalendar(config, year, month, now));
    return true;
  }

  if (roomPath === '/api/stats/overview' && method === 'GET') {
    const config = store.readConfig(roomId);
    const range = urlObj.searchParams.get('range') || '24h';
    const heatmap = urlObj.searchParams.get('heatmap') || '30d';
    const tz = urlObj.searchParams.get('tz') || config.timezone || 'Europe/Riga';
    try {
      const payload = await counterStats.getStatsOverview({ range, heatmap, tz, roomId });
      sendJson(res, 200, payload);
    } catch (err) {
      sendJson(res, err.statusCode || 502, {
        error: err.message || 'Failed to fetch counter statistics',
        unreachable: Boolean(err.unreachable),
        unconfigured: Boolean(err.unconfigured),
      });
    }
    return true;
  }

  if (roomPath === '/api/stats/health' && method === 'GET') {
    try {
      const payload = await counterStats.getCounterHealth(roomId);
      sendJson(res, 200, payload);
    } catch (err) {
      sendJson(res, err.statusCode || 502, {
        error: err.message || 'Counter API unreachable',
        unreachable: Boolean(err.unreachable),
        unconfigured: Boolean(err.unconfigured),
      });
    }
    return true;
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    sendJson(res, 200, {
      authenticated: auth.verifySession(req),
      configured: auth.isConfigured(),
    });
    return true;
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const limit = auth.checkRateLimit(req);
    if (!limit.allowed) {
      sendJson(
        res,
        429,
        { error: `Too many login attempts. Try again in ${limit.retryAfterSec}s.` },
        { 'Retry-After': String(limit.retryAfterSec) }
      );
      return true;
    }
    const body = await readJsonBody(req);
    const result = auth.verifyPassword(body.password);
    if (result.unconfigured) {
      sendJson(res, 503, {
        error: 'ADMIN_PASSWORD is not configured in .env on the server.',
      });
      return true;
    }
    if (!result.ok) {
      auth.recordFailedLogin(limit.ip);
      sendJson(res, 401, { error: 'Incorrect password.' });
      return true;
    }
    auth.clearFailedLogins(limit.ip);
    sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': auth.createSessionCookie(req) }
    );
    return true;
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': auth.clearSessionCookie(req) }
    );
    return true;
  }

  if (roomPath.startsWith('/api/admin/')) {
    if (!auth.verifySession(req)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return true;
    }

    if (roomPath === '/api/admin/config' && method === 'GET') {
      const config = store.readConfig(roomId);
      sendJson(res, 200, {
        config: store.sanitizeConfigForAdmin(config),
        status: computeStatus(config),
      });
      return true;
    }

    if (roomPath === '/api/admin/config' && method === 'PUT') {
      const body = await readJsonBody(req);
      const payload = body && body.config ? body.config : body;
      const existing = store.readConfig(roomId);
      const merged = store.mergePreservedSecrets(payload, existing);
      const saved = store.writeConfig(merged, roomId);
      printers.invalidateAndRefresh(saved.cameras, roomId);
      sendJson(res, 200, {
        config: store.sanitizeConfigForAdmin(saved),
        status: computeStatus(saved),
      });
      return true;
    }

    if (roomPath === '/api/admin/printers/test' && method === 'POST') {
      const body = await readJsonBody(req);
      const cameraId = typeof body.cameraId === 'string' ? body.cameraId.trim() : '';
      const printerType = body.type === 'bambu' ? 'bambu' : body.type === 'none' ? 'none' : 'prusa';

      if (printerType === 'none') {
        sendJson(res, 400, { error: 'Select Prusa or Bambu Lab before testing.' });
        return true;
      }

      const existingCam = cameraId
        ? (store.readConfig(roomId).cameras || []).find((c) => c && c.id === cameraId)
        : null;
      const existingPrinter = existingCam && existingCam.printer ? existingCam.printer : {};

      if (printerType === 'bambu') {
        const host = typeof body.host === 'string' ? body.host.trim().slice(0, 128) : '';
        if (!store.isValidHost(host)) {
          sendJson(res, 400, { error: 'Enter a valid Bambu Lab printer IP or hostname.' });
          return true;
        }
        const rawPort =
          body.port !== undefined && body.port !== '' && body.port !== null
            ? Number(body.port)
            : 8883;
        if (!Number.isInteger(rawPort) || rawPort < 1 || rawPort > 65535) {
          sendJson(res, 400, { error: 'Enter a valid MQTTS port (1–65535).' });
          return true;
        }
        const serial = typeof body.serial === 'string' ? body.serial.trim().slice(0, 64) : '';
        if (!serial || !/^[A-Za-z0-9_-]+$/.test(serial)) {
          sendJson(res, 400, { error: 'Enter a valid Bambu Lab serial number.' });
          return true;
        }
        let accessCode =
          typeof body.accessCode === 'string' ? body.accessCode.trim().slice(0, 64) : '';
        if (!accessCode && existingPrinter.accessCode) {
          accessCode = existingPrinter.accessCode;
        }

        const result = await printers.testPrinterConnection(cameraId || 'test', {
          type: 'bambu',
          host,
          port: rawPort,
          serial,
          accessCode,
        });
        sendJson(res, 200, {
          ok: Boolean(result.online),
          status: result,
        });
        return true;
      }

      const url = typeof body.url === 'string' ? body.url.trim().replace(/\/+$/, '') : '';
      if (!store.isValidHttpUrl(url)) {
        sendJson(res, 400, { error: 'Enter a valid http:// or https:// PrusaLink URL.' });
        return true;
      }

      const authType = ['digest', 'apiKey', 'none'].includes(body.authType)
        ? body.authType
        : 'digest';
      const username =
        typeof body.username === 'string' && body.username.trim()
          ? body.username.trim().slice(0, 64)
          : 'maker';
      let password = typeof body.password === 'string' ? body.password.slice(0, 128) : '';
      let apiKey = typeof body.apiKey === 'string' ? body.apiKey.slice(0, 128) : '';

      if (!password && existingPrinter.password) {
        password = existingPrinter.password;
      }
      if (!apiKey && existingPrinter.apiKey) {
        apiKey = existingPrinter.apiKey;
      }

      const result = await printers.testPrinterConnection(cameraId || 'test', {
        type: 'prusa',
        url,
        authType,
        username,
        password,
        apiKey,
      });
      sendJson(res, 200, {
        ok: Boolean(result.online),
        status: result,
      });
      return true;
    }

    if (roomPath === '/api/admin/override' && method === 'POST') {
      const body = await readJsonBody(req);
      const mode = body.mode;
      if (!['auto', 'open', 'closed'].includes(mode)) {
        sendJson(res, 400, { error: 'Invalid override mode' });
        return true;
      }
      const config = store.readConfig(roomId);
      const untilEndOfDay = Boolean(body.untilEndOfDay);
      config.override = {
        mode,
        reason: mode === 'auto' ? '' : String(body.reason || '').trim().slice(0, 200),
        expiresAt:
          mode !== 'auto' && untilEndOfDay
            ? endOfTodayRigaIso(new Date(), config.timezone)
            : null,
      };
      const saved = store.writeConfig(config, roomId);
      sendJson(res, 200, {
        config: store.sanitizeConfigForAdmin(saved),
        status: computeStatus(saved),
      });
      return true;
    }

    if (roomPath === '/api/admin/holidays' && method === 'POST') {
      const body = await readJsonBody(req);
      const config = store.readConfig(roomId);
      const currentYear = getDateParts(new Date(), config.timezone).year;
      const year = body.year ? Number(body.year) : currentYear;
      if (!Number.isInteger(year) || year < 2020 || year > 2100) {
        sendJson(res, 400, { error: 'Invalid year' });
        return true;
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
      const saved = store.writeConfig(config, roomId);
      sendJson(res, 200, {
        addedCount,
        year,
        config: store.sanitizeConfigForAdmin(saved),
        status: computeStatus(saved),
      });
      return true;
    }

    sendJson(res, 404, { error: 'Unknown admin endpoint' });
    return true;
  }

  if (pathname.startsWith('/api/facer/')) {
    if (!auth.verifySession(req)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return true;
    }

    try {
      if (pathname === '/api/facer/health' && method === 'GET') {
        sendJson(res, 200, await facer.getFacerHealth());
        return true;
      }

      if (pathname === '/api/facer/status' && method === 'GET') {
        sendJson(res, 200, await facer.fetchFacerJson('/api/status'));
        return true;
      }

      if (pathname === '/api/facer/overview' && method === 'GET') {
        const config = store.readConfig();
        const range = urlObj.searchParams.get('range') || '24h';
        const heatmap = urlObj.searchParams.get('heatmap') || '30d';
        const tz = urlObj.searchParams.get('tz') || config.timezone || 'Europe/Riga';
        sendJson(res, 200, await facer.getFacerOverview({ range, heatmap, tz }));
        return true;
      }

      if (pathname === '/api/facer/people' && method === 'GET') {
        const params = {
          labeled: urlObj.searchParams.get('labeled'),
          unlabeled: urlObj.searchParams.get('unlabeled'),
          search: urlObj.searchParams.get('search'),
          sort: urlObj.searchParams.get('sort'),
          limit: urlObj.searchParams.get('limit'),
          offset: urlObj.searchParams.get('offset'),
        };
        sendJson(res, 200, await facer.fetchFacerJson('/api/people', { params }));
        return true;
      }

      if (pathname === '/api/facer/people/duplicates' && method === 'GET') {
        const rawThresh = urlObj.searchParams.get('threshold');
        const rawLimit = urlObj.searchParams.get('limit');
        const unlabeledOnly = urlObj.searchParams.get('unlabeled_only') === 'true';
        const threshold = rawThresh !== null && rawThresh !== '' ? Number(rawThresh) : 0.28;
        const limit = rawLimit !== null && rawLimit !== '' ? Number(rawLimit) : 40;
        sendJson(
          res,
          200,
          await facer.findDuplicateCandidates({ threshold, limit, unlabeledOnly })
        );
        return true;
      }

      if (pathname === '/api/facer/people/merge' && method === 'POST') {
        const body = await readJsonBody(req);
        const sourceId = typeof body.source_id === 'string' ? body.source_id.trim() : '';
        const targetId = typeof body.target_id === 'string' ? body.target_id.trim() : '';
        if (!sourceId || !targetId) {
          sendJson(res, 400, { error: 'source_id and target_id are required' });
          return true;
        }
        sendJson(
          res,
          200,
          await facer.fetchFacerJson('/api/people/merge', {
            method: 'POST',
            body: { source_id: sourceId, target_id: targetId },
          })
        );
        return true;
      }

      if (pathname === '/api/facer/people/batch-merge' && method === 'POST') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await facer.batchMergePeople(body.source_ids, body.target_id));
        return true;
      }

      if (pathname === '/api/facer/people/batch-delete' && method === 'POST') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await facer.batchDeletePeople(body.person_ids));
        return true;
      }

      const personMatch = /^\/api\/facer\/people\/([^/]+)$/.exec(pathname);
      if (personMatch) {
        const personId = personMatch[1];
        if (method === 'GET') {
          const arrivalsLimit = urlObj.searchParams.get('arrivals_limit');
          sendJson(
            res,
            200,
            await facer.fetchFacerJson(`/api/people/${encodeURIComponent(personId)}`, {
              params: { arrivals_limit: arrivalsLimit },
            })
          );
          return true;
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const payload = {
            label: typeof body.label === 'string' ? body.label : '',
          };
          if (body.notes !== undefined && body.notes !== null) {
            payload.notes = String(body.notes);
          }
          sendJson(
            res,
            200,
            await facer.fetchFacerJson(`/api/people/${encodeURIComponent(personId)}`, {
              method: 'PATCH',
              body: payload,
            })
          );
          return true;
        }
        if (method === 'DELETE') {
          sendJson(
            res,
            200,
            await facer.fetchFacerJson(`/api/people/${encodeURIComponent(personId)}`, {
              method: 'DELETE',
            })
          );
          return true;
        }
      }

      const encodingMatch = /^\/api\/facer\/encodings\/([^/]+)$/.exec(pathname);
      if (encodingMatch && method === 'DELETE') {
        const encodingId = encodingMatch[1];
        sendJson(
          res,
          200,
          await facer.fetchFacerJson(`/api/encodings/${encodeURIComponent(encodingId)}`, {
            method: 'DELETE',
          })
        );
        return true;
      }

      if (pathname === '/api/facer/arrivals' && method === 'GET') {
        const params = {
          person_id: urlObj.searchParams.get('person_id'),
          label: urlObj.searchParams.get('label'),
          is_labeled: urlObj.searchParams.get('is_labeled'),
          source: urlObj.searchParams.get('source'),
          from: urlObj.searchParams.get('from'),
          to: urlObj.searchParams.get('to'),
          min_confidence: urlObj.searchParams.get('min_confidence'),
          has_snapshot: urlObj.searchParams.get('has_snapshot'),
          limit: urlObj.searchParams.get('limit'),
          offset: urlObj.searchParams.get('offset'),
        };
        sendJson(res, 200, await facer.fetchFacerJson('/api/arrivals', { params }));
        return true;
      }

      if (pathname === '/api/facer/arrivals.csv' && method === 'GET') {
        const params = {
          person_id: urlObj.searchParams.get('person_id'),
          label: urlObj.searchParams.get('label'),
          is_labeled: urlObj.searchParams.get('is_labeled'),
          source: urlObj.searchParams.get('source'),
          from: urlObj.searchParams.get('from'),
          to: urlObj.searchParams.get('to'),
          min_confidence: urlObj.searchParams.get('min_confidence'),
          limit: urlObj.searchParams.get('limit'),
        };
        await facer.proxyFacerBinary(res, '/api/arrivals.csv', {
          params,
          defaultContentType: 'text/csv; charset=utf-8',
          contentDisposition: 'attachment; filename="arrivals.csv"',
        });
        return true;
      }

      if (pathname === '/api/facer/arrivals/deduplicate' && method === 'POST') {
        const body = await readJsonBody(req);
        sendJson(
          res,
          200,
          await facer.fetchFacerJson('/api/arrivals/deduplicate', {
            method: 'POST',
            body,
          })
        );
        return true;
      }

      const arrivalMatch = /^\/api\/facer\/arrivals\/([^/]+)$/.exec(pathname);
      if (arrivalMatch && method === 'DELETE') {
        const arrivalId = arrivalMatch[1];
        sendJson(
          res,
          200,
          await facer.fetchFacerJson(`/api/arrivals/${encodeURIComponent(arrivalId)}`, {
            method: 'DELETE',
          })
        );
        return true;
      }

      const faceMatch = /^\/api\/facer\/faces\/([^/]+)$/.exec(pathname);
      if (faceMatch && method === 'GET') {
        const filename = faceMatch[1];
        if (!facer.isSafeFilename(filename)) {
          sendJson(res, 400, { error: 'Invalid filename' });
          return true;
        }
        await facer.proxyFacerBinary(res, `/api/faces/${encodeURIComponent(filename)}`, {
          defaultContentType: 'image/jpeg',
          cacheControl: 'private, max-age=300',
        });
        return true;
      }

      const snapshotMatch = /^\/api\/facer\/snapshots\/([^/]+)$/.exec(pathname);
      if (snapshotMatch && method === 'GET') {
        const filename = snapshotMatch[1];
        if (!facer.isSafeFilename(filename)) {
          sendJson(res, 400, { error: 'Invalid filename' });
          return true;
        }
        await facer.proxyFacerBinary(res, `/api/snapshots/${encodeURIComponent(filename)}`, {
          defaultContentType: 'image/jpeg',
          cacheControl: 'private, max-age=300',
        });
        return true;
      }

      if (pathname === '/api/facer/snapshots/cleanup' && method === 'POST') {
        const body = await readJsonBody(req);
        sendJson(
          res,
          200,
          await facer.fetchFacerJson('/api/snapshots/cleanup', {
            method: 'POST',
            body,
          })
        );
        return true;
      }

      if (pathname === '/api/facer/preview-frame' && method === 'GET') {
        await facer.proxyFacerBinary(res, '/api/preview-frame', {
          params: { pos_sec: urlObj.searchParams.get('pos_sec') },
          defaultContentType: 'image/jpeg',
          cacheControl: 'private, no-store',
        });
        return true;
      }

      if (pathname === '/api/facer/config' && method === 'GET') {
        sendJson(res, 200, await facer.fetchFacerJson('/api/config'));
        return true;
      }

      if (pathname === '/api/facer/config' && method === 'PATCH') {
        const body = await readJsonBody(req);
        sendJson(
          res,
          200,
          await facer.fetchFacerJson('/api/config', {
            method: 'PATCH',
            body,
          })
        );
        return true;
      }

      if (pathname === '/api/facer/reload-cache' && method === 'POST') {
        sendJson(
          res,
          200,
          await facer.fetchFacerJson('/api/internal/reload-cache', { method: 'POST' })
        );
        return true;
      }

      if (pathname === '/api/facer/backfill/runs' && method === 'GET') {
        const params = {
          camera: urlObj.searchParams.get('camera'),
          status: urlObj.searchParams.get('status'),
          limit: urlObj.searchParams.get('limit'),
          offset: urlObj.searchParams.get('offset'),
        };
        sendJson(res, 200, await facer.fetchFacerJson('/api/backfill/runs', { params }));
        return true;
      }

      if (pathname === '/api/facer/backfill/segments' && method === 'GET') {
        const params = {
          run_id: urlObj.searchParams.get('run_id'),
          camera: urlObj.searchParams.get('camera'),
          status: urlObj.searchParams.get('status'),
          limit: urlObj.searchParams.get('limit'),
          offset: urlObj.searchParams.get('offset'),
        };
        sendJson(res, 200, await facer.fetchFacerJson('/api/backfill/segments', { params }));
        return true;
      }

      if (pathname === '/api/facer/export/json' && method === 'GET') {
        await facer.proxyFacerBinary(res, '/api/export/json', {
          params: { include_vectors: urlObj.searchParams.get('include_vectors') },
          timeoutMs: 30000,
          defaultContentType: 'application/json; charset=utf-8',
          contentDisposition: 'attachment; filename="facial-recognition-export.json"',
        });
        return true;
      }

      if (pathname === '/api/facer/export/db' && method === 'GET') {
        await facer.proxyFacerBinary(res, '/api/export/db', {
          timeoutMs: 30000,
          defaultContentType: 'application/vnd.sqlite3',
          contentDisposition: 'attachment; filename="facial_recognition.db"',
        });
        return true;
      }

      sendJson(res, 404, { error: 'Unknown Facial Recognition endpoint' });
      return true;
    } catch (err) {
      sendJson(res, err.statusCode || 502, {
        error: err.message || 'Facial Recognition API request failed',
        unreachable: Boolean(err.unreachable),
      });
      return true;
    }
  }

  if (pathname.startsWith('/api/')) {
    sendJson(res, 404, { error: 'Unknown API endpoint' });
    return true;
  }

  return false;
}

function createAppServer(options = {}) {
  const distDir = options.distDir || path.join(__dirname, 'dist');
  for (const id of ROOM_IDS) {
    store.ensureDataFile(id);
  }
  printers.startManager(() =>
    Object.fromEntries(ROOM_IDS.map((id) => [id, store.readConfig(id).cameras]))
  );

  return http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const pathname = decodeURIComponent(urlObj.pathname);
      const method = (req.method || 'GET').toUpperCase();

      if (await handleApiRequest(req, res)) {
        return;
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

module.exports = { createAppServer, handleApiRequest };
