const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { resetEnvCacheForTesting } = require('../lib/env');
const store = require('../lib/store');
const printers = require('../lib/printers');
const { createAppServer } = require('../app');

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

function saveEnv(keys) {
  const saved = {};
  for (const k of keys) {
    saved[k] = process.env[k];
  }
  return saved;
}

function restoreEnv(saved) {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

function createMockCounterServer(name, allTimeCount, seenKeys) {
  const ts = Date.UTC(2026, 11, 14, 12, 15, 0) / 1000;
  return http.createServer((req, res) => {
    seenKeys.push(req.headers['x-api-key'] || '');
    const u = new URL(req.url, 'http://127.0.0.1');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (u.pathname === '/health') {
      res.end(JSON.stringify({ status: 'ok', room: name }));
      return;
    }
    if (u.pathname === '/api/summary') {
      res.end(
        JSON.stringify({
          timezone: 'Europe/Riga',
          today: allTimeCount,
          last_hour: 1,
          last_24h: allTimeCount,
          last_7d: allTimeCount,
          all_time: allTimeCount,
          last_entry: { id: 1, ts_utc: ts, reason: name, origin: 'live' },
          runtime: { status: 'ok', is_stream: true, reconnects: 0 },
        })
      );
      return;
    }
    if (u.pathname === '/api/buckets') {
      res.end(JSON.stringify({ granularity: 'hour', total: allTimeCount, buckets: [] }));
      return;
    }
    if (u.pathname === '/api/entries') {
      res.end(JSON.stringify({ count: 1, entries: [{ id: 1, ts_utc: ts, reason: name, origin: 'live' }] }));
      return;
    }
    res.end(JSON.stringify({}));
  });
}

function createMockPrusaServer(state, tempNozzle) {
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (u.pathname === '/api/v1/status') {
      res.end(
        JSON.stringify({
          printer: {
            state,
            temp_nozzle: tempNozzle,
            target_nozzle: 215,
            temp_bed: 60,
            target_bed: 60,
          },
        })
      );
      return;
    }
    if (u.pathname === '/api/v1/job') {
      res.end(JSON.stringify({ progress: 50, time_remaining: 1200, file: { name: 'test.gcode' } }));
      return;
    }
    res.end(JSON.stringify({}));
  });
}

test('Skylab routes, config isolation, shared auth, stats isolation, and printer isolation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'groundpage-rooms-'));
  const tmpDist = path.join(tmpDir, 'dist');
  fs.mkdirSync(tmpDist, { recursive: true });
  fs.writeFileSync(path.join(tmpDist, 'index.html'), '<html>dashboard</html>');
  fs.writeFileSync(path.join(tmpDist, 'admin.html'), '<html>admin</html>');
  fs.writeFileSync(path.join(tmpDist, 'stats.html'), '<html>stats</html>');
  fs.writeFileSync(path.join(tmpDist, 'facer.html'), '<html>facer</html>');

  const envKeys = [
    'ENV_FILE',
    'DATA_FILE',
    'SKYLAB_DATA_FILE',
    'ADMIN_PASSWORD',
    'SESSION_SECRET',
    'COUNTER_API_URL',
    'COUNTER_API_KEY',
    'SKYLAB_COUNTER_API_URL',
    'SKYLAB_COUNTER_API_KEY',
  ];
  const savedEnv = saveEnv(envKeys);

  const glCounterKeys = [];
  const skCounterKeys = [];
  const mockGlCounter = createMockCounterServer('groundlab', 111, glCounterKeys);
  const mockSkCounter = createMockCounterServer('skylab', 222, skCounterKeys);
  const mockGlPrusa = createMockPrusaServer('IDLE', 24);
  const mockSkPrusa = createMockPrusaServer('PRINTING', 215);

  const glCounterUrl = await listen(mockGlCounter);
  const skCounterUrl = await listen(mockSkCounter);
  const glPrusaUrl = await listen(mockGlPrusa);
  const skPrusaUrl = await listen(mockSkPrusa);

  process.env.ENV_FILE = path.join(tmpDir, 'nonexistent.env');
  process.env.DATA_FILE = path.join(tmpDir, 'groundlab.json');
  process.env.SKYLAB_DATA_FILE = path.join(tmpDir, 'skylab.json');
  process.env.ADMIN_PASSWORD = 'room-test-password';
  process.env.SESSION_SECRET = 'room-test-session-secret-0123456789';
  process.env.COUNTER_API_URL = glCounterUrl;
  process.env.COUNTER_API_KEY = 'gl-key';
  delete process.env.SKYLAB_COUNTER_API_URL;
  delete process.env.SKYLAB_COUNTER_API_KEY;

  resetEnvCacheForTesting();
  store.resetCache();
  printers.resetForTesting();

  const appServer = createAppServer({ distDir: tmpDist });
  const appUrl = await listen(appServer);

  try {
    // 1. Static routes
    for (const [route, expectedBody] of [
      ['/', '<html>dashboard</html>'],
      ['/skylab', '<html>dashboard</html>'],
      ['/skylab/', '<html>dashboard</html>'],
      ['/admin', '<html>admin</html>'],
      ['/skylab/admin', '<html>admin</html>'],
      ['/skylab/admin/', '<html>admin</html>'],
      ['/stats', '<html>stats</html>'],
      ['/skylab/stats', '<html>stats</html>'],
      ['/skylab/stats/', '<html>stats</html>'],
    ]) {
      const res = await fetch(`${appUrl}${route}`);
      assert.equal(res.status, 200, `Expected 200 for ${route}`);
      assert.equal(await res.text(), expectedBody);
    }

    for (const missingRoute of ['/skylab/facer', '/skylab/facial-recognition']) {
      const res = await fetch(`${appUrl}${missingRoute}`);
      assert.equal(res.status, 404, `Expected 404 for ${missingRoute}`);
    }

    // 2. Default config separation
    const glStatus = await (await fetch(`${appUrl}/api/status`)).json();
    const skStatus = await (await fetch(`${appUrl}/api/skylab/status`)).json();
    assert.equal(glStatus.site.name, 'Groundlab');
    assert.equal(skStatus.site.name, 'Skylab');

    // 3. Shared auth
    const unauthSk = await fetch(`${appUrl}/api/skylab/admin/config`);
    assert.equal(unauthSk.status, 401);

    const loginRes = await fetch(`${appUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'room-test-password' }),
    });
    assert.equal(loginRes.status, 200);
    const cookieHeader = loginRes.headers.get('set-cookie').split(';')[0];
    const authHeaders = { Cookie: cookieHeader, 'Content-Type': 'application/json' };

    const glAdminRes = await fetch(`${appUrl}/api/admin/config`, { headers: authHeaders });
    const skAdminRes = await fetch(`${appUrl}/api/skylab/admin/config`, { headers: authHeaders });
    assert.equal(glAdminRes.status, 200);
    assert.equal(skAdminRes.status, 200);
    const glAdmin = await glAdminRes.json();
    const skAdmin = await skAdminRes.json();
    assert.equal(glAdmin.config.site.name, 'Groundlab');
    assert.equal(skAdmin.config.site.name, 'Skylab');

    // Mutate Skylab override & holidays without touching Groundlab
    const skOverrideRes = await fetch(`${appUrl}/api/skylab/admin/override`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ mode: 'closed', reason: 'Skylab event', untilEndOfDay: false }),
    });
    assert.equal(skOverrideRes.status, 200);

    const skHolidayRes = await fetch(`${appUrl}/api/skylab/admin/holidays`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ year: 2026 }),
    });
    assert.equal(skHolidayRes.status, 200);
    const skHolidayBody = await skHolidayRes.json();
    assert.ok(skHolidayBody.addedCount > 0);

    const glAfterOverride = await (await fetch(`${appUrl}/api/admin/config`, { headers: authHeaders })).json();
    assert.equal(glAfterOverride.config.override.mode, 'auto');
    assert.equal(glAfterOverride.config.exceptions.length, 0);

    // 4. Stats isolation: unset SKYLAB_COUNTER_API_URL -> 503 with unconfigured: true
    const skUnconfOver = await fetch(`${appUrl}/api/skylab/stats/overview`);
    assert.equal(skUnconfOver.status, 503);
    const skUnconfOverBody = await skUnconfOver.json();
    assert.equal(skUnconfOverBody.unconfigured, true);

    const skUnconfHealth = await fetch(`${appUrl}/api/skylab/stats/health`);
    assert.equal(skUnconfHealth.status, 503);
    const skUnconfHealthBody = await skUnconfHealth.json();
    assert.equal(skUnconfHealthBody.unconfigured, true);

    // Groundlab stats still work while Skylab stats are unconfigured
    const glOver = await fetch(`${appUrl}/api/stats/overview`);
    assert.equal(glOver.status, 200);
    assert.equal((await glOver.json()).summary.all_time, 111);

    // Now configure Skylab counter -> proxies to Skylab's counter with Skylab's key
    process.env.SKYLAB_COUNTER_API_URL = skCounterUrl;
    process.env.SKYLAB_COUNTER_API_KEY = 'sk-key';
    resetEnvCacheForTesting();

    const skConfOver = await fetch(`${appUrl}/api/skylab/stats/overview`);
    assert.equal(skConfOver.status, 200);
    assert.equal((await skConfOver.json()).summary.all_time, 222);
    assert.ok(glCounterKeys.length > 0 && glCounterKeys.every((k) => k === 'gl-key'));
    assert.ok(skCounterKeys.length > 0 && skCounterKeys.every((k) => k === 'sk-key'));

    // 5. Printer isolation: same camera ID ("firstPrinter") in both rooms
    const glUpdated = JSON.parse(JSON.stringify(glAfterOverride.config));
    glUpdated.cameras = [
      {
        id: 'firstPrinter',
        name: 'GL Prusa',
        src: '/go2rtc/stream.html?src=gl',
        printer: { type: 'prusa', url: glPrusaUrl, authType: 'none' },
      },
    ];
    const skUpdated = JSON.parse(JSON.stringify(skHolidayBody.config));
    skUpdated.cameras = [
      {
        id: 'firstPrinter',
        name: 'SK Prusa',
        src: '/go2rtc/stream.html?src=sk',
        printer: { type: 'prusa', url: skPrusaUrl, authType: 'none' },
      },
    ];

    assert.equal(
      (
        await fetch(`${appUrl}/api/admin/config`, {
          method: 'PUT',
          headers: authHeaders,
          body: JSON.stringify({ config: glUpdated }),
        })
      ).status,
      200
    );
    assert.equal(
      (
        await fetch(`${appUrl}/api/skylab/admin/config`, {
          method: 'PUT',
          headers: authHeaders,
          body: JSON.stringify({ config: skUpdated }),
        })
      ).status,
      200
    );

    const glPrintersBody = await (await fetch(`${appUrl}/api/printers`)).json();
    const skPrintersBody = await (await fetch(`${appUrl}/api/skylab/printers`)).json();

    assert.equal(glPrintersBody.printers.firstPrinter.cameraId, 'firstPrinter');
    assert.equal(glPrintersBody.printers.firstPrinter.state, 'IDLE');
    assert.equal(glPrintersBody.printers.firstPrinter.tempNozzle, 24);

    assert.equal(skPrintersBody.printers.firstPrinter.cameraId, 'firstPrinter');
    assert.equal(skPrintersBody.printers.firstPrinter.state, 'PRINTING');
    assert.equal(skPrintersBody.printers.firstPrinter.tempNozzle, 215);
  } finally {
    printers.resetForTesting();
    store.resetCache();
    await closeServer(appServer);
    if (mockGlCounter.listening) await closeServer(mockGlCounter);
    if (mockSkCounter.listening) await closeServer(mockSkCounter);
    if (mockGlPrusa.listening) await closeServer(mockGlPrusa);
    if (mockSkPrusa.listening) await closeServer(mockSkPrusa);
    restoreEnv(savedEnv);
    resetEnvCacheForTesting();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
