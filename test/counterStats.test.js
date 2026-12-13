const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { computeHeatmapStats } = require('../lib/counterStats');
const { resetEnvCacheForTesting } = require('../lib/env');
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

test('computeHeatmapStats maps UTC timestamps into Europe/Riga weekday x hour matrix', () => {
  const empty = computeHeatmapStats([], 'Europe/Riga');
  assert.equal(empty.totalEntries, 0);
  assert.equal(empty.maxCell, 0);
  assert.equal(empty.busiestDay, null);
  assert.equal(empty.busiestHour, null);
  assert.equal(empty.matrix.length, 7);
  assert.equal(empty.matrix[0].length, 24);

  // 2026-12-14 is Monday; 12:15Z -> 14:15 Europe/Riga (UTC+2)
  const mon14 = Date.UTC(2026, 11, 14, 12, 15, 0) / 1000;
  // 2026-12-14 22:30Z -> 2026-12-15 Tuesday 00:30 Europe/Riga
  const tue00 = Date.UTC(2026, 11, 14, 22, 30, 0) / 1000;

  const stats = computeHeatmapStats(
    [{ ts_utc: mon14 }, { ts_utc: mon14 + 60 }, { ts_utc: tue00 }],
    'Europe/Riga'
  );

  assert.equal(stats.totalEntries, 3);
  assert.equal(stats.matrix[0][14], 2); // Mon 14:00
  assert.equal(stats.matrix[1][0], 1);  // Tue 00:00
  assert.equal(stats.weekdayTotals[0], 2);
  assert.equal(stats.weekdayTotals[1], 1);
  assert.deepEqual(stats.busiestDay, { day: 'Mon', index: 0, count: 2 });
  assert.deepEqual(stats.busiestHour, { hour: 14, label: '14:00', count: 2 });
  assert.equal(stats.maxCell, 2);
});

test('app.js proxies /api/stats/* to COUNTER_API_URL and serves /stats', async () => {
  const seenKeys = [];
  const monTs = Date.UTC(2026, 11, 14, 12, 15, 0) / 1000;

  const mockCounter = http.createServer((req, res) => {
    seenKeys.push(req.headers['x-api-key'] || '');
    const u = new URL(req.url, 'http://127.0.0.1');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (u.pathname === '/health') {
      res.end(JSON.stringify({ status: 'ok', is_stream: true, reconnects: 0 }));
      return;
    }
    if (u.pathname === '/api/summary') {
      res.end(
        JSON.stringify({
          timezone: 'Europe/Riga',
          today: 3,
          last_hour: 1,
          last_24h: 3,
          last_7d: 5,
          all_time: 12,
          last_entry: { id: 12, ts_utc: monTs, reason: 'tripwire', origin: 'live' },
          runtime: { status: 'ok', is_stream: true, reconnects: 0 },
        })
      );
      return;
    }
    if (u.pathname === '/api/buckets') {
      res.end(
        JSON.stringify({
          granularity: u.searchParams.get('granularity') || 'hour',
          total: 3,
          buckets: [
            { label: '2026-12-14 13:00', start: '2026-12-14T13:00:00+02:00', count: 1 },
            { label: '2026-12-14 14:00', start: '2026-12-14T14:00:00+02:00', count: 2 },
          ],
        })
      );
      return;
    }
    if (u.pathname === '/api/entries') {
      res.end(
        JSON.stringify({
          count: 2,
          entries: [
            { id: 11, ts_utc: monTs - 3600, reason: 'approach', origin: 'backfill' },
            { id: 12, ts_utc: monTs, reason: 'tripwire', origin: 'live' },
          ],
        })
      );
      return;
    }
    res.end(JSON.stringify({}));
  });

  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'groundpage-dist-'));
  fs.writeFileSync(path.join(tmpDist, 'index.html'), '<html>home</html>');
  fs.writeFileSync(path.join(tmpDist, 'stats.html'), '<html>stats-page</html>');

  const counterUrl = await listen(mockCounter);
  const prevUrl = process.env.COUNTER_API_URL;
  const prevKey = process.env.COUNTER_API_KEY;
  process.env.COUNTER_API_URL = counterUrl;
  process.env.COUNTER_API_KEY = 'secret-key';
  resetEnvCacheForTesting();

  const appServer = createAppServer({ distDir: tmpDist });
  const appUrl = await listen(appServer);

  try {
    const htmlRes = await fetch(`${appUrl}/stats`);
    assert.equal(htmlRes.status, 200);
    assert.equal(await htmlRes.text(), '<html>stats-page</html>');

    const healthRes = await fetch(`${appUrl}/api/stats/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');

    const overRes = await fetch(`${appUrl}/api/stats/overview?range=24h&heatmap=30d`);
    assert.equal(overRes.status, 200);
    const over = await overRes.json();
    assert.equal(over.summary.all_time, 12);
    assert.equal(over.chart.total, 3);
    assert.equal(over.chart.peakBucket.count, 2);
    assert.equal(over.heatmap.totalEntries, 2);
    assert.equal(over.recentEntries.length, 2);
    assert.equal(over.recentEntries[0].id, 12);
    assert.ok(seenKeys.every((k) => k === 'secret-key'));

    const badRes = await fetch(`${appUrl}/api/stats/overview?range=bogus`);
    assert.equal(badRes.status, 400);

    // Simulate upstream counter offline -> 502 with unreachable: true
    await closeServer(mockCounter);
    const offlineRes = await fetch(`${appUrl}/api/stats/overview`);
    assert.equal(offlineRes.status, 502);
    const offlineBody = await offlineRes.json();
    assert.equal(offlineBody.unreachable, true);
  } finally {
    await closeServer(appServer);
    if (mockCounter.listening) await closeServer(mockCounter);
    if (prevUrl === undefined) delete process.env.COUNTER_API_URL;
    else process.env.COUNTER_API_URL = prevUrl;
    if (prevKey === undefined) delete process.env.COUNTER_API_KEY;
    else process.env.COUNTER_API_KEY = prevKey;
    resetEnvCacheForTesting();
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});
