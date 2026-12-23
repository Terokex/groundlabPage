const crypto = require('crypto');

const POLL_TTL_MS = 25000;
const BG_INTERVAL_MS = 30000;
const DEFAULT_STATUS_TIMEOUT_MS = 3500;
const DEFAULT_JOB_TIMEOUT_MS = 2500;

const cache = new Map();
let lastPollAt = 0;
let inFlightPromise = null;
let bgTimer = null;
let pollGeneration = 0;

function parseDigestChallenge(header) {
  if (typeof header !== 'string') return null;
  const match = /^\s*Digest\s+(.+)$/i.exec(header);
  if (!match) return null;

  const params = {};
  const attrRe = /([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]*)"|([^,\s]+))/g;
  let m;
  while ((m = attrRe.exec(match[1])) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] !== undefined ? m[2] : m[3];
    params[key] = val;
  }
  if (!params.realm || !params.nonce) return null;
  return params;
}

function hashDigest(algo, data) {
  return crypto.createHash(algo).update(data, 'utf8').digest('hex');
}

function quoteDigestValue(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function buildDigestHeader(method, uri, username, password, challenge) {
  const rawAlg = (challenge.algorithm || 'MD5').toUpperCase();
  const isSess = rawAlg.endsWith('-SESS');
  const baseAlg = rawAlg.replace(/-SESS$/, '');
  const nodeAlg = baseAlg === 'SHA-256' || baseAlg === 'SHA256' ? 'sha256' : 'md5';

  const user = username || '';
  const pass = password || '';
  const realm = challenge.realm || '';
  const nonce = challenge.nonce || '';

  const cnonce = crypto.randomBytes(8).toString('hex');
  const nc = '00000001';

  let ha1 = hashDigest(nodeAlg, `${user}:${realm}:${pass}`);
  if (isSess) {
    ha1 = hashDigest(nodeAlg, `${ha1}:${nonce}:${cnonce}`);
  }
  const ha2 = hashDigest(nodeAlg, `${method.toUpperCase()}:${uri}`);

  let qop = null;
  if (challenge.qop) {
    const qops = challenge.qop
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (qops.includes('auth')) {
      qop = 'auth';
    } else if (qops.length > 0) {
      qop = qops[0];
    }
  }

  const response = qop
    ? hashDigest(nodeAlg, `${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : hashDigest(nodeAlg, `${ha1}:${nonce}:${ha2}`);

  const parts = [
    `username="${quoteDigestValue(user)}"`,
    `realm="${quoteDigestValue(realm)}"`,
    `nonce="${quoteDigestValue(nonce)}"`,
    `uri="${quoteDigestValue(uri)}"`,
    `response="${response}"`,
  ];

  if (challenge.algorithm) {
    parts.push(`algorithm=${rawAlg}`);
  }
  if (challenge.opaque !== undefined) {
    parts.push(`opaque="${quoteDigestValue(challenge.opaque)}"`);
  }
  if (qop) {
    parts.push(`qop=${qop}`);
    parts.push(`nc=${nc}`);
    parts.push(`cnonce="${cnonce}"`);
  }

  return `Digest ${parts.join(', ')}`;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function prusaFetchJson(baseUrl, apiPath, printerCfg, timeoutMs = DEFAULT_STATUS_TIMEOUT_MS) {
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const fullUrl = `${cleanBase}${cleanPath}`;
  const authType = (printerCfg && printerCfg.authType) || 'digest';
  const baseHeaders = { Accept: 'application/json' };

  if (authType === 'apiKey' && printerCfg && printerCfg.apiKey) {
    baseHeaders['X-Api-Key'] = printerCfg.apiKey;
  }

  let res;
  try {
    res = await fetchWithTimeout(fullUrl, { method: 'GET', headers: baseHeaders }, timeoutMs);
  } catch (err) {
    const isTimeout = err && (err.name === 'AbortError' || err.code === 'ABORT_ERR');
    return {
      ok: false,
      status: 0,
      data: null,
      error: isTimeout ? 'Connection timed out' : (err && err.message) || 'Printer unreachable',
    };
  }

  if (res.status === 401 && authType === 'digest') {
    const wwwAuth = res.headers.get('www-authenticate') || '';
    const challenge = parseDigestChallenge(wwwAuth);
    if (!challenge) {
      return {
        ok: false,
        status: 401,
        data: null,
        error: 'Authentication failed (missing Digest challenge)',
      };
    }

    let requestUri = cleanPath;
    try {
      const parsed = new URL(fullUrl);
      requestUri = `${parsed.pathname}${parsed.search}`;
    } catch {
      requestUri = cleanPath;
    }

    const authHeader = buildDigestHeader(
      'GET',
      requestUri,
      printerCfg.username || 'maker',
      printerCfg.password || '',
      challenge
    );

    try {
      res = await fetchWithTimeout(
        fullUrl,
        {
          method: 'GET',
          headers: { ...baseHeaders, Authorization: authHeader },
        },
        timeoutMs
      );
    } catch (err) {
      const isTimeout = err && (err.name === 'AbortError' || err.code === 'ABORT_ERR');
      return {
        ok: false,
        status: 0,
        data: null,
        error: isTimeout ? 'Connection timed out' : (err && err.message) || 'Printer unreachable',
      };
    }
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, data: null, error: 'Authentication failed (HTTP ' + res.status + ')' };
    }
    return { ok: false, status: res.status, data: null, error: `Printer returned HTTP ${res.status}` };
  }

  try {
    const data = await res.json();
    return { ok: true, status: res.status, data, error: null };
  } catch {
    return { ok: false, status: res.status, data: null, error: 'Invalid JSON from PrusaLink' };
  }
}

function mapStateToTone(state) {
  const s = typeof state === 'string' ? state.trim().toUpperCase() : '';
  if (!s) return null;
  if (s === 'READY' || s === 'IDLE') return 'ready';
  if (s === 'PRINTING' || s === 'BUSY') return 'printing';
  if (s === 'PAUSED' || s === 'FINISHED') return 'amber';
  if (s === 'STOPPED' || s === 'ERROR' || s === 'ATTENTION' || s === 'OFFLINE') return 'error';
  return 'amber';
}

function toFiniteNumber(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function buildOfflineStatus(cameraId, errorMessage) {
  return {
    cameraId,
    configured: true,
    online: false,
    state: 'OFFLINE',
    tone: 'error',
    progress: null,
    timeRemainingSec: null,
    jobName: null,
    tempNozzle: null,
    targetNozzle: null,
    tempBed: null,
    targetBed: null,
    updatedAt: new Date().toISOString(),
    error: errorMessage || 'Printer unreachable',
  };
}

function buildUnconfiguredStatus(cameraId) {
  return {
    cameraId,
    configured: false,
    online: false,
    state: null,
    tone: null,
  };
}

async function fetchPrinterStatus(cameraId, printerCfg, options = {}) {
  if (!printerCfg || !printerCfg.url || !String(printerCfg.url).trim()) {
    return buildUnconfiguredStatus(cameraId);
  }

  const statusTimeout = options.statusTimeoutMs || DEFAULT_STATUS_TIMEOUT_MS;
  const jobTimeout = options.jobTimeoutMs || DEFAULT_JOB_TIMEOUT_MS;

  const statusResp = await prusaFetchJson(printerCfg.url, '/api/v1/status', printerCfg, statusTimeout);
  if (!statusResp.ok || !statusResp.data || typeof statusResp.data !== 'object') {
    return buildOfflineStatus(cameraId, statusResp.error);
  }

  const data = statusResp.data;
  const printerObj = data.printer && typeof data.printer === 'object' ? data.printer : {};
  const jobObj = data.job && typeof data.job === 'object' ? data.job : null;

  const rawState = typeof printerObj.state === 'string' ? printerObj.state.trim().toUpperCase() : '';
  const state = rawState || 'IDLE';
  const tone = mapStateToTone(state);

  let progress = jobObj ? toFiniteNumber(jobObj.progress) : null;
  let timeRemainingSec = jobObj ? toFiniteNumber(jobObj.time_remaining) : null;
  let jobName = null;

  const shouldFetchJob =
    Boolean(jobObj) || ['PRINTING', 'PAUSED', 'FINISHED', 'STOPPED'].includes(state);

  if (shouldFetchJob) {
    const jobResp = await prusaFetchJson(printerCfg.url, '/api/v1/job', printerCfg, jobTimeout);
    if (jobResp.ok && jobResp.data && typeof jobResp.data === 'object') {
      const jd = jobResp.data;
      const fileObj = jd.file && typeof jd.file === 'object' ? jd.file : {};
      const candidateName = fileObj.display_name || fileObj.name;
      if (typeof candidateName === 'string' && candidateName.trim()) {
        jobName = candidateName.trim();
      }
      if (progress === null) progress = toFiniteNumber(jd.progress);
      if (timeRemainingSec === null) timeRemainingSec = toFiniteNumber(jd.time_remaining);
    }
  }

  return {
    cameraId,
    configured: true,
    online: true,
    state,
    tone,
    progress: progress !== null ? Math.max(0, Math.min(100, progress)) : null,
    timeRemainingSec: timeRemainingSec !== null ? Math.max(0, timeRemainingSec) : null,
    jobName,
    tempNozzle: toFiniteNumber(printerObj.temp_nozzle),
    targetNozzle: toFiniteNumber(printerObj.target_nozzle),
    tempBed: toFiniteNumber(printerObj.temp_bed),
    targetBed: toFiniteNumber(printerObj.target_bed),
    updatedAt: new Date().toISOString(),
    error: null,
  };
}

function buildStatusMap(cameras) {
  const out = {};
  if (!Array.isArray(cameras)) return out;
  for (const cam of cameras) {
    if (!cam || !cam.id) continue;
    const configured = Boolean(cam.printer && cam.printer.url && String(cam.printer.url).trim());
    if (!configured) {
      out[cam.id] = buildUnconfiguredStatus(cam.id);
    } else if (cache.has(cam.id)) {
      out[cam.id] = cache.get(cam.id);
    } else {
      out[cam.id] = null;
    }
  }
  return out;
}

async function refreshAll(cameras) {
  if (inFlightPromise) {
    return inFlightPromise;
  }

  const gen = pollGeneration;
  const list = Array.isArray(cameras) ? cameras : [];
  inFlightPromise = (async () => {
    const activeIds = new Set();
    const tasks = [];

    for (const cam of list) {
      if (!cam || !cam.id) continue;
      activeIds.add(cam.id);
      if (cam.printer && cam.printer.url && String(cam.printer.url).trim()) {
        tasks.push(
          fetchPrinterStatus(cam.id, cam.printer).then((st) => {
            cache.set(cam.id, st);
          })
        );
      } else {
        cache.delete(cam.id);
      }
    }

    await Promise.all(tasks);

    for (const cachedId of Array.from(cache.keys())) {
      if (!activeIds.has(cachedId)) {
        cache.delete(cachedId);
      }
    }

    if (gen === pollGeneration) {
      lastPollAt = Date.now();
    }
    return buildStatusMap(list);
  })().finally(() => {
    inFlightPromise = null;
  });

  return inFlightPromise;
}

function getCachedStatuses(cameras) {
  const list = Array.isArray(cameras) ? cameras : [];
  const hasConfigured = list.some(
    (cam) => cam && cam.printer && cam.printer.url && String(cam.printer.url).trim()
  );
  if (hasConfigured && (lastPollAt === 0 || Date.now() - lastPollAt > POLL_TTL_MS)) {
    refreshAll(list).catch(() => {});
  }
  return buildStatusMap(list);
}

async function getFreshStatuses(cameras) {
  const list = Array.isArray(cameras) ? cameras : [];
  const hasConfigured = list.some(
    (cam) => cam && cam.printer && cam.printer.url && String(cam.printer.url).trim()
  );
  if (hasConfigured && (lastPollAt === 0 || Date.now() - lastPollAt > POLL_TTL_MS)) {
    await refreshAll(list);
  }
  return buildStatusMap(list);
}

function invalidateAndRefresh(cameras) {
  pollGeneration += 1;
  lastPollAt = 0;
  if (inFlightPromise) {
    inFlightPromise.then(() => refreshAll(cameras)).catch(() => {});
    return;
  }
  refreshAll(cameras).catch(() => {});
}

function startBackgroundPoller(getCamerasFn) {
  if (bgTimer) return;
  const runPoll = () => {
    try {
      const cams = getCamerasFn();
      refreshAll(cams).catch(() => {});
    } catch {
      // Ignore config read errors during background polling
    }
  };
  runPoll();
  bgTimer = setInterval(runPoll, BG_INTERVAL_MS);
  if (typeof bgTimer.unref === 'function') {
    bgTimer.unref();
  }
}

function resetCacheForTesting() {
  cache.clear();
  lastPollAt = 0;
  inFlightPromise = null;
  if (bgTimer) {
    clearInterval(bgTimer);
    bgTimer = null;
  }
}

module.exports = {
  parseDigestChallenge,
  buildDigestHeader,
  prusaFetchJson,
  mapStateToTone,
  fetchPrinterStatus,
  refreshAll,
  getCachedStatuses,
  getFreshStatuses,
  invalidateAndRefresh,
  startBackgroundPoller,
  resetCacheForTesting,
};
