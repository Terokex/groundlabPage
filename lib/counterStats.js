const { syncEnv } = require('./env');
const { DEFAULT_ROOM_ID, getRoom } = require('./rooms');

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_INDEX = Object.fromEntries(WEEKDAYS.map((day, idx) => [day, idx]));

const RANGE_CONFIG = {
  '24h': { granularity: 'hour', seconds: 24 * 3600 },
  '48h': { granularity: 'hour', seconds: 48 * 3600 },
  '7d': { granularity: 'day', seconds: 7 * 86400 },
  '30d': { granularity: 'day', seconds: 30 * 86400 },
  '90d': { granularity: 'day', seconds: 90 * 86400 },
};

const HEATMAP_CONFIG = {
  '7d': 7 * 86400,
  '30d': 30 * 86400,
  '90d': 90 * 86400,
  all: null,
};

function getCounterConfig(roomId = DEFAULT_ROOM_ID) {
  syncEnv();
  const room = getRoom(roomId);
  const rawUrl = process.env[room.counterUrlEnv];
  const trimmedUrl = typeof rawUrl === 'string' ? rawUrl.trim().replace(/\/+$/, '') : '';
  const baseUrl = trimmedUrl || room.defaultCounterUrl || '';
  const apiKey = (process.env[room.counterKeyEnv] || '').trim();
  return {
    baseUrl,
    apiKey,
    configured: Boolean(baseUrl),
    envVarName: room.counterUrlEnv,
    roomName: room.defaultName,
  };
}

async function fetchCounterJson(pathname, params = {}, timeoutMs = 5000, roomId = DEFAULT_ROOM_ID) {
  const { baseUrl, apiKey, configured, envVarName, roomName } = getCounterConfig(roomId);
  if (!configured) {
    const err = new Error(
      `${roomName} counter API is not configured. Set ${envVarName} in .env on the server.`
    );
    err.statusCode = 503;
    err.unconfigured = true;
    err.unreachable = true;
    throw err;
  }
  const url = new URL(`${baseUrl}${pathname}`);
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== '') {
      url.searchParams.set(key, String(val));
    }
  }

  const headers = { Accept: 'application/json' };
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  let res;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const isTimeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    const wrapped = new Error(
      isTimeout
        ? `Counter API request timed out (${baseUrl})`
        : `Counter API unreachable (${baseUrl}): ${err.message || 'network error'}`
    );
    wrapped.statusCode = isTimeout ? 504 : 502;
    wrapped.unreachable = true;
    throw wrapped;
  }

  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    const err = new Error(
      (body && body.error) || `Counter API error (HTTP ${res.status})`
    );
    err.statusCode = res.status >= 500 ? 502 : res.status;
    err.unreachable = res.status >= 500;
    throw err;
  }

  return body;
}

function computeHeatmapStats(entries, tzName = 'Europe/Riga') {
  const matrix = Array.from({ length: 7 }, () => Array(24).fill(0));
  const weekdayTotals = Array(7).fill(0);
  const hourTotals = Array(24).fill(0);

  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: tzName,
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
  });

  let totalEntries = 0;
  for (const entry of entries || []) {
    if (!entry || typeof entry.ts_utc !== 'number' || !Number.isFinite(entry.ts_utc)) {
      continue;
    }
    const parts = formatter.formatToParts(new Date(entry.ts_utc * 1000));
    let weekdayStr = '';
    let hourNum = -1;
    for (const part of parts) {
      if (part.type === 'weekday') weekdayStr = part.value;
      if (part.type === 'hour') hourNum = Number(part.value);
    }
    const dayIdx = WEEKDAY_INDEX[weekdayStr];
    if (dayIdx === undefined || !Number.isInteger(hourNum)) continue;
    const hour = hourNum === 24 ? 0 : hourNum;
    if (hour < 0 || hour > 23) continue;

    matrix[dayIdx][hour] += 1;
    weekdayTotals[dayIdx] += 1;
    hourTotals[hour] += 1;
    totalEntries += 1;
  }

  let maxCell = 0;
  for (let d = 0; d < 7; d += 1) {
    for (let h = 0; h < 24; h += 1) {
      if (matrix[d][h] > maxCell) maxCell = matrix[d][h];
    }
  }

  let busiestDay = null;
  let busiestHour = null;
  if (totalEntries > 0) {
    let bestDayIdx = 0;
    for (let d = 1; d < 7; d += 1) {
      if (weekdayTotals[d] > weekdayTotals[bestDayIdx]) bestDayIdx = d;
    }
    busiestDay = {
      day: WEEKDAYS[bestDayIdx],
      index: bestDayIdx,
      count: weekdayTotals[bestDayIdx],
    };

    let bestHour = 0;
    for (let h = 1; h < 24; h += 1) {
      if (hourTotals[h] > hourTotals[bestHour]) bestHour = h;
    }
    busiestHour = {
      hour: bestHour,
      label: `${String(bestHour).padStart(2, '0')}:00`,
      count: hourTotals[bestHour],
    };
  }

  return {
    days: WEEKDAYS.slice(),
    matrix,
    weekdayTotals,
    hourTotals,
    maxCell,
    totalEntries,
    busiestDay,
    busiestHour,
  };
}

async function fetchAllEntriesWindow(sinceTs, untilTs, roomId = DEFAULT_ROOM_ID) {
  const pageSize = 10000;
  const maxPages = 5;
  const collected = [];

  for (let page = 0; page < maxPages; page += 1) {
    const res = await fetchCounterJson(
      '/api/entries',
      {
        from: sinceTs,
        to: untilTs,
        limit: pageSize,
        offset: page * pageSize,
      },
      5000,
      roomId
    );
    const rows = Array.isArray(res && res.entries) ? res.entries : [];
    collected.push(...rows);
    if (rows.length < pageSize) break;
  }

  return collected;
}

async function getStatsOverview({
  range = '24h',
  heatmap = '30d',
  tz = 'Europe/Riga',
  roomId = DEFAULT_ROOM_ID,
} = {}) {
  const rangeSpec = RANGE_CONFIG[range];
  if (!rangeSpec) {
    const err = new Error(`Invalid range "${range}". Expected one of: ${Object.keys(RANGE_CONFIG).join(', ')}`);
    err.statusCode = 400;
    throw err;
  }
  if (!(heatmap in HEATMAP_CONFIG)) {
    const err = new Error(`Invalid heatmap "${heatmap}". Expected one of: ${Object.keys(HEATMAP_CONFIG).join(', ')}`);
    err.statusCode = 400;
    throw err;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const chartFrom = nowSec - rangeSpec.seconds;
  const heatmapSeconds = HEATMAP_CONFIG[heatmap];
  const heatmapFrom = heatmapSeconds === null ? null : nowSec - heatmapSeconds;

  const [summary, bucketsRes, heatmapEntries] = await Promise.all([
    fetchCounterJson('/api/summary', { tz }, 5000, roomId),
    fetchCounterJson(
      '/api/buckets',
      {
        granularity: rangeSpec.granularity,
        from: chartFrom,
        to: nowSec,
        tz,
      },
      5000,
      roomId
    ),
    fetchAllEntriesWindow(heatmapFrom, nowSec, roomId),
  ]);

  const buckets = Array.isArray(bucketsRes && bucketsRes.buckets) ? bucketsRes.buckets : [];
  let peakBucket = null;
  for (const b of buckets) {
    if (b && typeof b.count === 'number' && b.count > 0) {
      if (!peakBucket || b.count > peakBucket.count) {
        peakBucket = { label: b.label, start: b.start, count: b.count };
      }
    }
  }

  const heatmapStats = computeHeatmapStats(heatmapEntries, tz);
  let recentEntries = heatmapEntries.slice(-25).reverse();
  if (recentEntries.length === 0 && summary && summary.last_entry) {
    recentEntries = [summary.last_entry];
  }

  return {
    summary,
    chart: {
      range,
      granularity: rangeSpec.granularity,
      total: typeof bucketsRes.total === 'number' ? bucketsRes.total : 0,
      peakBucket,
      buckets,
    },
    heatmap: {
      window: heatmap,
      ...heatmapStats,
    },
    recentEntries,
    timezone: tz,
    fetchedAt: new Date().toISOString(),
  };
}

async function getCounterHealth(roomId = DEFAULT_ROOM_ID) {
  return fetchCounterJson('/health', {}, 5000, roomId);
}

module.exports = {
  WEEKDAYS,
  computeHeatmapStats,
  fetchCounterJson,
  getCounterConfig,
  getCounterHealth,
  getStatsOverview,
};
