const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const {
  computeDuplicateCandidates,
  computeFacerAnalytics,
  isSafeFilename,
} = require('../lib/facer');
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

test('isSafeFilename rejects path traversal and control characters', () => {
  assert.equal(isSafeFilename('01M9WT89SR6GGR1KMZ4BN5Y3Z9.jpg'), true);
  assert.equal(isSafeFilename('snap_2026-12-15.jpg'), true);
  assert.equal(isSafeFilename(''), false);
  assert.equal(isSafeFilename('.'), false);
  assert.equal(isSafeFilename('..'), false);
  assert.equal(isSafeFilename('../secret.jpg'), false);
  assert.equal(isSafeFilename('sub/file.jpg'), false);
  assert.equal(isSafeFilename('sub\\file.jpg'), false);
  assert.equal(isSafeFilename('bad\x00.jpg'), false);
});

test('computeFacerAnalytics computes KPIs, zero-filled buckets, heatmap, and topVisitors', () => {
  // 2026-12-15 16:30:00+02:00 (Tuesday in Europe/Riga)
  const now = new Date('2026-12-15T16:30:00+02:00');
  const status = {
    stats: {
      total_people: 3,
      labeled_people: 2,
      unlabeled_people: 1,
      total_encodings: 5,
      total_arrivals: 42,
      total_snapshots: 20,
    },
  };
  const arrivals = [
    {
      id: 'a1',
      person_id: 'p1',
      label: 'Alice',
      is_labeled: 1,
      thumbnail_path: 'p1.jpg',
      arrived_at: '2026-12-15T16:10:00+02:00',
      confidence: 0.88,
      distance: 0.12,
      source: 'live',
      snapshot_path: 's1.jpg',
    },
    {
      id: 'a2',
      person_id: 'p2',
      label: 'Bob',
      is_labeled: 1,
      thumbnail_path: 'p2.jpg',
      arrived_at: '2026-12-15T16:05:00+02:00',
      confidence: 0.81,
      distance: 0.19,
      source: 'live',
      snapshot_path: null,
    },
    {
      id: 'a3',
      person_id: 'p1',
      label: 'Alice',
      is_labeled: 1,
      thumbnail_path: 'p1.jpg',
      arrived_at: '2026-12-15T14:20:00+02:00',
      confidence: 0.91,
      distance: 0.09,
      source: 'live',
      snapshot_path: 's3.jpg',
    },
    {
      id: 'a4',
      person_id: 'p3',
      label: 'student',
      is_labeled: 0,
      thumbnail_path: 'p3.jpg',
      arrived_at: '2026-12-14T10:15:00+02:00',
      confidence: 0.65,
      distance: 0.35,
      source: 'backfill',
      snapshot_path: null,
    },
  ];

  const out = computeFacerAnalytics({
    status,
    arrivals,
    range: '24h',
    heatmap: '30d',
    tz: 'Europe/Riga',
    now,
  });

  assert.equal(out.summary.today, 3);
  assert.equal(out.summary.today_unique, 2);
  assert.equal(out.summary.last_hour, 2);
  assert.equal(out.summary.last_24h, 3);
  assert.equal(out.summary.last_7d, 4);
  assert.equal(out.summary.all_time, 42);
  assert.equal(out.summary.total_people, 3);
  assert.equal(out.summary.unlabeled_people, 1);
  assert.equal(out.summary.last_arrival.id, 'a1');

  assert.equal(out.chart.granularity, 'hour');
  assert.equal(out.chart.buckets.length, 24);
  const bucket16 = out.chart.buckets.find((b) => b.label === '2026-12-15 16:00');
  assert.ok(bucket16);
  assert.equal(bucket16.count, 2);
  assert.equal(bucket16.unique_people, 2);

  // Tuesday is index 1, Monday is index 0
  assert.equal(out.heatmap.matrix[1][16], 2);
  assert.equal(out.heatmap.matrix[1][14], 1);
  assert.equal(out.heatmap.matrix[0][10], 1);
  assert.equal(out.heatmap.totalEntries, 4);

  assert.equal(out.topVisitors[0].person_id, 'p1');
  assert.equal(out.topVisitors[0].count, 2);
  assert.equal(out.recentArrivals[0].id, 'a1');
});

test('computeDuplicateCandidates ranks cosine similarity pairs and picks preferred target', () => {
  const people = [
    { id: 'p_unlabeled', label: 'student', is_labeled: 0, arrival_count: 10, created_at: '2026-12-01T10:00:00+02:00' },
    { id: 'p_labeled', label: 'Alice', is_labeled: 1, arrival_count: 2, created_at: '2026-12-02T10:00:00+02:00' },
    { id: 'p_other', label: 'Bob', is_labeled: 1, arrival_count: 5, created_at: '2026-12-03T10:00:00+02:00' },
  ];
  const encodings = [
    { id: 'e1', person_id: 'p_unlabeled', embedding_model: 'sface', vector: [1, 0, 0, 0] },
    { id: 'e2', person_id: 'p_labeled', embedding_model: 'sface', vector: [0.9, 0.43589, 0, 0] },
    { id: 'e3', person_id: 'p_other', embedding_model: 'sface', vector: [0, 0, 1, 0] },
  ];

  const allPairs = computeDuplicateCandidates({
    people,
    encodings,
    threshold: 0.5,
    unlabeledOnly: false,
  });
  assert.equal(allPairs.pairs.length, 1);
  assert.equal(allPairs.pairs[0].target.id, 'p_labeled');
  assert.equal(allPairs.pairs[0].source.id, 'p_unlabeled');
  assert.ok(allPairs.pairs[0].similarity > 0.89);

  const unlabeledPairs = computeDuplicateCandidates({
    people,
    encodings,
    threshold: 0.5,
    unlabeledOnly: true,
  });
  assert.equal(unlabeledPairs.pairs.length, 1);
});

test('app.js enforces staff auth on /api/facer/* and proxies requests with FACER_API_KEY', async () => {
  const seenKeys = [];
  const calls = [];
  const nowIso = new Date().toISOString();

  const mockFacer = http.createServer((req, res) => {
    seenKeys.push(req.headers['x-api-key'] || '');
    const u = new URL(req.url, 'http://127.0.0.1');
    calls.push(`${req.method} ${u.pathname}`);

    if (u.pathname === '/api/faces/thumb.jpg') {
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return;
    }
    if (u.pathname === '/api/snapshots/snap.jpg') {
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
      return;
    }
    if (u.pathname === '/api/export/db') {
      res.writeHead(200, {
        'Content-Type': 'application/vnd.sqlite3',
        'Content-Disposition': 'attachment; filename="facial_recognition.db"',
      });
      res.end(Buffer.from('SQLite format 3\0'));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (u.pathname === '/api/health') {
      res.end(JSON.stringify({ status: 'ok', database: 'ok', live_state: 'running' }));
      return;
    }
    if (u.pathname === '/api/status') {
      res.end(
        JSON.stringify({
          live: { enabled: true, state: 'running', device: 'cuda' },
          stats: {
            total_people: 2,
            unlabeled_people: 1,
            labeled_people: 1,
            total_encodings: 2,
            total_arrivals: 1,
            total_snapshots: 1,
          },
          snapshot_retention_days: 90,
        })
      );
      return;
    }
    if (u.pathname === '/api/arrivals') {
      res.end(
        JSON.stringify({
          items: [
            {
              id: 'arr1',
              person_id: 'p1',
              label: 'Alice',
              is_labeled: 1,
              thumbnail_path: 'thumb.jpg',
              arrived_at: nowIso,
              confidence: 0.9,
              distance: 0.1,
              snapshot_path: 'snap.jpg',
              source: 'live',
            },
          ],
          total: 1,
          limit: 5000,
          offset: 0,
        })
      );
      return;
    }
    if (u.pathname === '/api/people') {
      res.end(
        JSON.stringify({
          items: [
            { id: 'p1', label: 'Alice', is_labeled: 1, arrival_count: 1, thumbnail_path: 'thumb.jpg' },
            { id: 'p2', label: 'student', is_labeled: 0, arrival_count: 1, thumbnail_path: 'thumb.jpg' },
          ],
          total: 2,
          limit: 100,
          offset: 0,
        })
      );
      return;
    }
    if (u.pathname === '/api/encodings') {
      res.end(
        JSON.stringify({
          items: [
            { id: 'e1', person_id: 'p1', embedding_model: 'sface', vector: [1, 0, 0] },
            { id: 'e2', person_id: 'p2', embedding_model: 'sface', vector: [0.95, 0.31, 0] },
          ],
          total: 2,
        })
      );
      return;
    }
    if (u.pathname === '/api/people/p1' && req.method === 'GET') {
      res.end(JSON.stringify({ id: 'p1', label: 'Alice', is_labeled: 1, encodings: [], recent_arrivals: [] }));
      return;
    }
    if (u.pathname === '/api/people/p1' && req.method === 'PATCH') {
      res.end(JSON.stringify({ id: 'p1', label: 'Alice Updated', is_labeled: 1 }));
      return;
    }
    if (u.pathname === '/api/people/merge' && req.method === 'POST') {
      res.end(JSON.stringify({ ok: true, person: { id: 'p1', label: 'Alice' } }));
      return;
    }
    if (u.pathname === '/api/people/p2' && req.method === 'DELETE') {
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (u.pathname === '/api/config') {
      res.end(JSON.stringify({ config: { DOOR_ROI: '0.3,0.1,0.7,0.55' }, specs: [] }));
      return;
    }
    res.end(JSON.stringify({ ok: true }));
  });

  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'groundpage-facer-dist-'));
  fs.writeFileSync(path.join(tmpDist, 'index.html'), '<html>home</html>');
  fs.writeFileSync(path.join(tmpDist, 'facer.html'), '<html>facer-page</html>');

  const facerUrl = await listen(mockFacer);
  const prev = {
    FACER_API_URL: process.env.FACER_API_URL,
    FACER_API_KEY: process.env.FACER_API_KEY,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    SESSION_SECRET: process.env.SESSION_SECRET,
  };

  process.env.FACER_API_URL = facerUrl;
  process.env.FACER_API_KEY = 'facer-secret';
  process.env.ADMIN_PASSWORD = 'test-admin-password';
  process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef';
  resetEnvCacheForTesting();

  const appServer = createAppServer({ distDir: tmpDist });
  const appUrl = await listen(appServer);

  try {
    // /facer and the /facial-recognition alias both serve facer.html
    for (const route of ['/facer', '/facial-recognition']) {
      const htmlRes = await fetch(`${appUrl}${route}`);
      assert.equal(htmlRes.status, 200, `Expected 200 for ${route}`);
      assert.equal(await htmlRes.text(), '<html>facer-page</html>');
    }

    // Unauthenticated /api/facer/* must return 401
    for (const p of [
      '/api/facer/overview',
      '/api/facer/people',
      '/api/facer/faces/thumb.jpg',
      '/api/facer/config',
    ]) {
      const unauth = await fetch(`${appUrl}${p}`);
      assert.equal(unauth.status, 401, `Expected 401 for ${p}`);
    }

    // Login as staff admin
    const loginRes = await fetch(`${appUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-admin-password' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie');
    assert.ok(setCookie);
    const cookieHeader = setCookie.split(';')[0];
    const authHeaders = { Cookie: cookieHeader };

    // Overview
    const overRes = await fetch(`${appUrl}/api/facer/overview?range=24h&heatmap=30d`, {
      headers: authHeaders,
    });
    assert.equal(overRes.status, 200);
    const over = await overRes.json();
    assert.equal(over.summary.all_time, 1);
    assert.equal(over.topVisitors.length, 1);
    assert.equal(over.live.state, 'running');

    // People & Duplicates
    const dupRes = await fetch(`${appUrl}/api/facer/people/duplicates?threshold=0.5`, {
      headers: authHeaders,
    });
    assert.equal(dupRes.status, 200);
    const dupBody = await dupRes.json();
    assert.equal(dupBody.pairs.length, 1);
    assert.equal(dupBody.pairs[0].target.id, 'p1');

    // Patch person
    const patchRes = await fetch(`${appUrl}/api/facer/people/p1`, {
      method: 'PATCH',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Alice Updated' }),
    });
    assert.equal(patchRes.status, 200);

    // Batch merge
    const mergeRes = await fetch(`${appUrl}/api/facer/people/batch-merge`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ source_ids: ['p2'], target_id: 'p1' }),
    });
    assert.equal(mergeRes.status, 200);
    const mergeBody = await mergeRes.json();
    assert.equal(mergeBody.ok, true);
    assert.deepEqual(mergeBody.merged, ['p2']);

    // Batch delete
    const delRes = await fetch(`${appUrl}/api/facer/people/batch-delete`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ person_ids: ['p2'] }),
    });
    assert.equal(delRes.status, 200);

    // Binary proxies: thumbnail, snapshot, db export
    const thumbRes = await fetch(`${appUrl}/api/facer/faces/thumb.jpg`, { headers: authHeaders });
    assert.equal(thumbRes.status, 200);
    assert.equal(thumbRes.headers.get('content-type'), 'image/jpeg');

    const snapRes = await fetch(`${appUrl}/api/facer/snapshots/snap.jpg`, { headers: authHeaders });
    assert.equal(snapRes.status, 200);

    const dbRes = await fetch(`${appUrl}/api/facer/export/db`, { headers: authHeaders });
    assert.equal(dbRes.status, 200);
    assert.equal(dbRes.headers.get('content-type'), 'application/vnd.sqlite3');

    // Path traversal blocked
    const travRes = await fetch(`${appUrl}/api/facer/faces/..%5Csecret.jpg`, { headers: authHeaders });
    assert.equal(travRes.status, 400);

    assert.ok(seenKeys.length > 0);
    assert.ok(seenKeys.every((k) => k === 'facer-secret'));

    // Upstream offline -> 502 with unreachable: true
    await closeServer(mockFacer);
    const offlineRes = await fetch(`${appUrl}/api/facer/overview`, { headers: authHeaders });
    assert.equal(offlineRes.status, 502);
    const offlineBody = await offlineRes.json();
    assert.equal(offlineBody.unreachable, true);
  } finally {
    await closeServer(appServer);
    if (mockFacer.listening) await closeServer(mockFacer);
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetEnvCacheForTesting();
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});
