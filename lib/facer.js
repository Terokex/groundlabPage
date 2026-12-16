const { syncEnv } = require('./env');

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_INDEX = Object.fromEntries(WEEKDAYS.map((day, idx) => [day, idx]));

const RANGE_CONFIG = {
  '24h': { granularity: 'hour', hours: 24 },
  '48h': { granularity: 'hour', hours: 48 },
  '7d': { granularity: 'day', days: 7 },
  '30d': { granularity: 'day', days: 30 },
  '90d': { granularity: 'day', days: 90 },
};

const HEATMAP_CONFIG = {
  '7d': 7 * 86400,
  '30d': 30 * 86400,
  '90d': 90 * 86400,
  all: null,
};

function getFacerConfig() {
  syncEnv();
  const rawUrl = process.env.FACER_API_URL || 'http://127.0.0.1:8080';
  const baseUrl = rawUrl.trim().replace(/\/+$/, '') || 'http://127.0.0.1:8080';
  const apiKey = (process.env.FACER_API_KEY || '').trim();
  return { baseUrl, apiKey };
}

function isSafeFilename(name) {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed !== name) return false;
  if (trimmed === '.' || trimmed === '..') return false;
  if (trimmed.includes('/') || trimmed.includes('\\')) return false;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return false;
  return true;
}

function buildUpstreamUrl(baseUrl, pathname, params = {}) {
  const url = new URL(`${baseUrl}${pathname}`);
  for (const [key, val] of Object.entries(params || {})) {
    if (val !== undefined && val !== null && val !== '') {
      url.searchParams.set(key, String(val));
    }
  }
  return url;
}

async function fetchFacerJson(pathname, { method = 'GET', params = {}, body, timeoutMs = 10000 } = {}) {
  const { baseUrl, apiKey } = getFacerConfig();
  const url = buildUpstreamUrl(baseUrl, pathname, params);

  const headers = { Accept: 'application/json' };
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  const fetchOpts = {
    method,
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchOpts.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, fetchOpts);
  } catch (err) {
    const isTimeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    const wrapped = new Error(
      isTimeout
        ? `Facial Recognition API request timed out (${baseUrl})`
        : `Facial Recognition API unreachable (${baseUrl}): ${err.message || 'network error'}`
    );
    wrapped.statusCode = isTimeout ? 504 : 502;
    wrapped.unreachable = true;
    throw wrapped;
  }

  const rawText = await res.text();
  let parsed = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const detail =
      (parsed && (parsed.detail || parsed.error || parsed.message)) ||
      `Facial Recognition API error (HTTP ${res.status})`;
    const err = new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
    err.statusCode = res.status >= 500 ? 502 : res.status;
    err.unreachable = res.status >= 500;
    throw err;
  }

  return parsed;
}

async function proxyFacerBinary(
  res,
  pathname,
  {
    params = {},
    timeoutMs = 20000,
    defaultContentType = 'application/octet-stream',
    cacheControl = 'private, no-store',
    contentDisposition,
  } = {}
) {
  const { baseUrl, apiKey } = getFacerConfig();
  const url = buildUpstreamUrl(baseUrl, pathname, params);

  const headers = {};
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  let upstream;
  try {
    upstream = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const isTimeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    const wrapped = new Error(
      isTimeout
        ? `Facial Recognition API request timed out (${baseUrl})`
        : `Facial Recognition API unreachable (${baseUrl}): ${err.message || 'network error'}`
    );
    wrapped.statusCode = isTimeout ? 504 : 502;
    wrapped.unreachable = true;
    throw wrapped;
  }

  if (!upstream.ok) {
    let parsed = null;
    try {
      parsed = await upstream.json();
    } catch {
      parsed = null;
    }
    const detail =
      (parsed && (parsed.detail || parsed.error || parsed.message)) ||
      `Facial Recognition API error (HTTP ${upstream.status})`;
    const err = new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
    err.statusCode = upstream.status >= 500 ? 502 : upstream.status;
    err.unreachable = upstream.status >= 500;
    throw err;
  }

  const buf = Buffer.from(await upstream.arrayBuffer());
  const contentType = upstream.headers.get('content-type') || defaultContentType;
  const upstreamDisp = upstream.headers.get('content-disposition');
  const finalDisp = upstreamDisp || contentDisposition;

  const outHeaders = {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'Content-Length': String(buf.length),
  };
  if (finalDisp) {
    outHeaders['Content-Disposition'] = finalDisp;
  }

  res.writeHead(200, outHeaders);
  res.end(buf);
}

async function fetchArrivalsWindow(fromIso, toIso) {
  const pageSize = 5000;
  const maxPages = 10;
  const collected = [];

  for (let page = 0; page < maxPages; page += 1) {
    const res = await fetchFacerJson('/api/arrivals', {
      params: {
        from: fromIso,
        to: toIso,
        limit: pageSize,
        offset: page * pageSize,
      },
      timeoutMs: 15000,
    });
    const rows = Array.isArray(res && res.items)
      ? res.items
      : Array.isArray(res && res.arrivals)
        ? res.arrivals
        : [];
    collected.push(...rows);
    const total = typeof (res && res.total) === 'number' ? res.total : null;
    if (rows.length < pageSize) break;
    if (total !== null && collected.length >= total) break;
  }

  return collected;
}

function getLocalParts(date, tzName) {
  const dtf = new Intl.DateTimeFormat('en-GB', {
    timeZone: tzName,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== 'literal') {
      parts[part.type] = part.value;
    }
  }
  const hourNum = Number(parts.hour === '24' ? 0 : parts.hour);
  const hourStr = String(hourNum).padStart(2, '0');
  const dayKey = `${parts.year}-${parts.month}-${parts.day}`;
  return {
    dayKey,
    hourNum,
    hourBucket: `${dayKey} ${hourStr}:00`,
    weekdayShort: String(parts.weekday || '').slice(0, 3),
  };
}

function buildZeroFilledBuckets(range, tzName, nowMs) {
  const spec = RANGE_CONFIG[range] || RANGE_CONFIG['24h'];
  const buckets = [];
  const seen = new Set();

  if (spec.granularity === 'hour') {
    const startMs = nowMs - (spec.hours - 1) * 3600 * 1000;
    for (let i = 0; i < spec.hours; i += 1) {
      const t = startMs + i * 3600 * 1000;
      const label = getLocalParts(new Date(t), tzName).hourBucket;
      if (!seen.has(label)) {
        seen.add(label);
        buckets.push({ label, count: 0, peopleSet: new Set() });
      }
    }
  } else {
    // Walk by 12h steps or 24h steps from (days - 1) days ago to today in target tz
    const startMs = nowMs - (spec.days - 1) * 86400 * 1000;
    for (let i = 0; i < spec.days; i += 1) {
      const t = startMs + i * 86400 * 1000;
      const label = getLocalParts(new Date(t), tzName).dayKey;
      if (!seen.has(label)) {
        seen.add(label);
        buckets.push({ label, count: 0, peopleSet: new Set() });
      }
    }
    const todayLabel = getLocalParts(new Date(nowMs), tzName).dayKey;
    if (!seen.has(todayLabel)) {
      buckets.push({ label: todayLabel, count: 0, peopleSet: new Set() });
      if (buckets.length > spec.days) {
        buckets.shift();
      }
    }
  }

  return buckets;
}

function computeFacerAnalytics({
  status = {},
  arrivals = [],
  range = '24h',
  heatmap = '30d',
  tz = 'Europe/Riga',
  now = new Date(),
} = {}) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const rangeSpec = RANGE_CONFIG[range] || RANGE_CONFIG['24h'];
  const heatmapSeconds = HEATMAP_CONFIG[heatmap];
  const stats = (status && status.stats) || {};

  const parsedArrivals = [];
  for (const item of arrivals || []) {
    if (!item || !item.arrived_at) continue;
    const tsMs = Date.parse(item.arrived_at);
    if (!Number.isFinite(tsMs)) continue;
    parsedArrivals.push({ item, tsMs });
  }
  parsedArrivals.sort((a, b) => b.tsMs - a.tsMs);

  const nowParts = getLocalParts(new Date(nowMs), tz);
  const hourAgoMs = nowMs - 3600 * 1000;
  const dayAgoMs = nowMs - 86400 * 1000;
  const weekAgoMs = nowMs - 7 * 86400 * 1000;

  let todayCount = 0;
  const todayPeople = new Set();
  let lastHourCount = 0;
  let last24hCount = 0;
  const last24hPeople = new Set();
  let last7dCount = 0;
  const last7dPeople = new Set();

  const chartBuckets = buildZeroFilledBuckets(range, tz, nowMs);
  const bucketMap = new Map(chartBuckets.map((b) => [b.label, b]));
  const chartUniquePeople = new Set();

  const heatmapCutoffMs = heatmapSeconds === null || heatmapSeconds === undefined
    ? -Infinity
    : nowMs - heatmapSeconds * 1000;

  const matrix = Array.from({ length: 7 }, () => Array(24).fill(0));
  const weekdayTotals = Array(7).fill(0);
  const hourTotals = Array(24).fill(0);
  let heatmapTotal = 0;

  const visitorMap = new Map();

  for (const { item, tsMs } of parsedArrivals) {
    const pid = item.person_id || '';
    const lp = getLocalParts(new Date(tsMs), tz);

    if (lp.dayKey === nowParts.dayKey) {
      todayCount += 1;
      if (pid) todayPeople.add(pid);
    }
    if (tsMs >= hourAgoMs && tsMs <= nowMs) {
      lastHourCount += 1;
    }
    if (tsMs >= dayAgoMs && tsMs <= nowMs) {
      last24hCount += 1;
      if (pid) last24hPeople.add(pid);
    }
    if (tsMs >= weekAgoMs && tsMs <= nowMs) {
      last7dCount += 1;
      if (pid) last7dPeople.add(pid);
    }

    const bucketKey = rangeSpec.granularity === 'hour' ? lp.hourBucket : lp.dayKey;
    const bucket = bucketMap.get(bucketKey);
    if (bucket) {
      bucket.count += 1;
      if (pid) {
        bucket.peopleSet.add(pid);
        chartUniquePeople.add(pid);
      }
    }

    if (tsMs >= heatmapCutoffMs && tsMs <= nowMs) {
      const dayIdx = WEEKDAY_INDEX[lp.weekdayShort];
      if (dayIdx !== undefined && lp.hourNum >= 0 && lp.hourNum <= 23) {
        matrix[dayIdx][lp.hourNum] += 1;
        weekdayTotals[dayIdx] += 1;
        hourTotals[lp.hourNum] += 1;
        heatmapTotal += 1;
      }

      if (pid) {
        let vis = visitorMap.get(pid);
        if (!vis) {
          vis = {
            person_id: pid,
            label: item.label || 'student',
            is_labeled: Boolean(item.is_labeled),
            thumbnail_path: item.thumbnail_path || null,
            count: 0,
            first_arrived_at: item.arrived_at,
            last_arrived_at: item.arrived_at,
            _firstMs: tsMs,
            _lastMs: tsMs,
          };
          visitorMap.set(pid, vis);
        }
        vis.count += 1;
        if (tsMs < vis._firstMs) {
          vis._firstMs = tsMs;
          vis.first_arrived_at = item.arrived_at;
        }
        if (tsMs > vis._lastMs) {
          vis._lastMs = tsMs;
          vis.last_arrived_at = item.arrived_at;
        }
        if (item.label) vis.label = item.label;
        if (item.is_labeled !== undefined) vis.is_labeled = Boolean(item.is_labeled);
        if (item.thumbnail_path && !vis.thumbnail_path) vis.thumbnail_path = item.thumbnail_path;
      }
    }
  }

  let chartTotal = 0;
  let peakBucket = null;
  let peakUniqueBucket = null;
  const serializedBuckets = chartBuckets.map((b) => {
    const uniqueCount = b.peopleSet.size;
    chartTotal += b.count;
    if (b.count > 0 && (!peakBucket || b.count > peakBucket.count)) {
      peakBucket = { label: b.label, count: b.count, unique_people: uniqueCount };
    }
    if (uniqueCount > 0 && (!peakUniqueBucket || uniqueCount > peakUniqueBucket.unique_people)) {
      peakUniqueBucket = { label: b.label, count: b.count, unique_people: uniqueCount };
    }
    return {
      label: b.label,
      count: b.count,
      unique_people: uniqueCount,
    };
  });

  let maxCell = 0;
  for (let d = 0; d < 7; d += 1) {
    for (let h = 0; h < 24; h += 1) {
      if (matrix[d][h] > maxCell) maxCell = matrix[d][h];
    }
  }

  let busiestDay = null;
  let busiestHour = null;
  if (heatmapTotal > 0) {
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

  const topVisitors = Array.from(visitorMap.values())
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return b._lastMs - a._lastMs;
    })
    .slice(0, 15)
    .map(({ _firstMs, _lastMs, ...rest }) => rest);

  const recentArrivals = parsedArrivals.slice(0, 15).map(({ item }) => item);
  const lastArrival = parsedArrivals.length > 0 ? parsedArrivals[0].item : null;

  return {
    summary: {
      today: todayCount,
      today_unique: todayPeople.size,
      last_hour: lastHourCount,
      last_24h: last24hCount,
      last_24h_unique: last24hPeople.size,
      last_7d: last7dCount,
      last_7d_unique: last7dPeople.size,
      all_time: typeof stats.total_arrivals === 'number' ? stats.total_arrivals : parsedArrivals.length,
      total_people: typeof stats.total_people === 'number' ? stats.total_people : 0,
      labeled_people: typeof stats.labeled_people === 'number' ? stats.labeled_people : 0,
      unlabeled_people: typeof stats.unlabeled_people === 'number' ? stats.unlabeled_people : 0,
      total_encodings: typeof stats.total_encodings === 'number' ? stats.total_encodings : 0,
      total_snapshots: typeof stats.total_snapshots === 'number' ? stats.total_snapshots : 0,
      last_arrival: lastArrival,
    },
    chart: {
      range,
      granularity: rangeSpec.granularity,
      total: chartTotal,
      uniquePeople: chartUniquePeople.size,
      peakBucket,
      peakUniqueBucket,
      buckets: serializedBuckets,
    },
    heatmap: {
      window: heatmap,
      days: WEEKDAYS.slice(),
      matrix,
      weekdayTotals,
      hourTotals,
      maxCell,
      totalEntries: heatmapTotal,
      busiestDay,
      busiestHour,
    },
    topVisitors,
    recentArrivals,
  };
}

async function getFacerOverview({ range = '24h', heatmap = '30d', tz = 'Europe/Riga' } = {}) {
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

  const now = new Date();
  const nowMs = now.getTime();
  const rangeSeconds = rangeSpec.granularity === 'hour'
    ? rangeSpec.hours * 3600
    : rangeSpec.days * 86400;
  const heatmapSeconds = HEATMAP_CONFIG[heatmap];
  const minWindowSeconds = 7 * 86400;

  let fromIso = null;
  if (heatmapSeconds !== null) {
    const maxLookbackSec = Math.max(minWindowSeconds, rangeSeconds, heatmapSeconds);
    fromIso = new Date(nowMs - maxLookbackSec * 1000).toISOString();
  }

  const [status, arrivals] = await Promise.all([
    fetchFacerJson('/api/status'),
    fetchArrivalsWindow(fromIso, now.toISOString()),
  ]);

  const analytics = computeFacerAnalytics({
    status,
    arrivals,
    range,
    heatmap,
    tz,
    now,
  });

  return {
    ...analytics,
    live: status ? status.live : null,
    snapshot_retention_days: status ? status.snapshot_retention_days : null,
    timezone: tz,
    fetchedAt: now.toISOString(),
  };
}

function normalizeVector(vec) {
  if (!Array.isArray(vec) || vec.length === 0) return null;
  let sumSq = 0;
  const out = new Float64Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) {
    const v = Number(vec[i]);
    if (!Number.isFinite(v)) return null;
    out[i] = v;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm <= 1e-12 || !Number.isFinite(norm)) return null;
  for (let i = 0; i < out.length; i += 1) {
    out[i] /= norm;
  }
  return out;
}

function dotProduct(a, b) {
  if (!a || !b || a.length !== b.length) return -1;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    sum += a[i] * b[i];
  }
  return sum;
}

function choosePreferredTarget(personA, personB) {
  const aLabeled = Boolean(personA.is_labeled);
  const bLabeled = Boolean(personB.is_labeled);
  if (aLabeled !== bLabeled) {
    return aLabeled ? [personA, personB] : [personB, personA];
  }
  const aArr = Number(personA.arrival_count) || 0;
  const bArr = Number(personB.arrival_count) || 0;
  if (aArr !== bArr) {
    return aArr > bArr ? [personA, personB] : [personB, personA];
  }
  const aCreated = String(personA.created_at || '');
  const bCreated = String(personB.created_at || '');
  if (aCreated && bCreated && aCreated !== bCreated) {
    return aCreated <= bCreated ? [personA, personB] : [personB, personA];
  }
  return String(personA.id) <= String(personB.id) ? [personA, personB] : [personB, personA];
}

function computeDuplicateCandidates({
  people = [],
  encodings = [],
  threshold = 0.28,
  limit = 40,
  unlabeledOnly = false,
} = {}) {
  const peopleById = new Map();
  for (const p of people) {
    if (p && p.id) peopleById.set(p.id, p);
  }

  // Group normalized vectors by embedding_model -> person_id -> Float64Array[]
  const byModel = new Map();
  for (const enc of encodings) {
    if (!enc || !enc.person_id || !Array.isArray(enc.vector)) continue;
    const normVec = normalizeVector(enc.vector);
    if (!normVec) continue;
    const model = enc.embedding_model || 'sface';
    if (!byModel.has(model)) byModel.set(model, new Map());
    const personMap = byModel.get(model);
    if (!personMap.has(enc.person_id)) personMap.set(enc.person_id, []);
    personMap.get(enc.person_id).push(normVec);
  }

  const safeThreshold = Number.isFinite(Number(threshold)) ? Number(threshold) : 0.28;
  const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 40)));
  const pairs = [];

  for (const [model, personMap] of byModel.entries()) {
    const pids = Array.from(personMap.keys());
    for (let i = 0; i < pids.length; i += 1) {
      const pidA = pids[i];
      const personA = peopleById.get(pidA) || { id: pidA, label: 'student', is_labeled: 0, arrival_count: 0 };
      const vecsA = personMap.get(pidA);

      for (let j = i + 1; j < pids.length; j += 1) {
        const pidB = pids[j];
        const personB = peopleById.get(pidB) || { id: pidB, label: 'student', is_labeled: 0, arrival_count: 0 };
        if (unlabeledOnly && Boolean(personA.is_labeled) && Boolean(personB.is_labeled)) {
          continue;
        }
        const vecsB = personMap.get(pidB);

        let maxSim = -1;
        let sumSim = 0;
        let comparisons = 0;
        for (const va of vecsA) {
          for (const vb of vecsB) {
            if (va.length !== vb.length) continue;
            const sim = dotProduct(va, vb);
            if (sim > maxSim) maxSim = sim;
            sumSim += sim;
            comparisons += 1;
          }
        }

        if (comparisons > 0 && maxSim >= safeThreshold) {
          const [target, source] = choosePreferredTarget(personA, personB);
          pairs.push({
            source,
            target,
            similarity: Number(maxSim.toFixed(4)),
            avgSimilarity: Number((sumSim / comparisons).toFixed(4)),
            embedding_model: model,
          });
        }
      }
    }
  }

  pairs.sort((a, b) => b.similarity - a.similarity || b.avgSimilarity - a.avgSimilarity);
  return {
    threshold: safeThreshold,
    totalPairs: pairs.length,
    pairs: pairs.slice(0, safeLimit),
  };
}

async function fetchAllPeople() {
  const limit = 1000;
  const collected = [];
  for (let page = 0; page < 10; page += 1) {
    const res = await fetchFacerJson('/api/people', {
      params: { limit, offset: page * limit },
    });
    const rows = Array.isArray(res && res.items) ? res.items : [];
    collected.push(...rows);
    if (rows.length < limit || (typeof res.total === 'number' && collected.length >= res.total)) {
      break;
    }
  }
  return collected;
}

async function fetchAllEncodingsWithVectors() {
  const limit = 1000;
  const collected = [];
  for (let page = 0; page < 20; page += 1) {
    const res = await fetchFacerJson('/api/encodings', {
      params: { include_vectors: true, limit, offset: page * limit },
      timeoutMs: 20000,
    });
    const rows = Array.isArray(res && res.items) ? res.items : [];
    collected.push(...rows);
    if (rows.length < limit || (typeof res.total === 'number' && collected.length >= res.total)) {
      break;
    }
  }
  return collected;
}

async function findDuplicateCandidates({ threshold = 0.28, limit = 40, unlabeledOnly = false } = {}) {
  const [people, encodings] = await Promise.all([
    fetchAllPeople(),
    fetchAllEncodingsWithVectors(),
  ]);
  return computeDuplicateCandidates({ people, encodings, threshold, limit, unlabeledOnly });
}

async function batchMergePeople(sourceIds, targetId) {
  const target = typeof targetId === 'string' ? targetId.trim() : '';
  if (!target) {
    const err = new Error('target_id is required');
    err.statusCode = 400;
    throw err;
  }
  const uniqueSources = Array.from(
    new Set(
      (Array.isArray(sourceIds) ? sourceIds : [])
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => id && id !== target)
    )
  );
  if (uniqueSources.length === 0) {
    const err = new Error('At least one source_id distinct from target_id is required');
    err.statusCode = 400;
    throw err;
  }

  const merged = [];
  const failed = [];
  for (const sourceId of uniqueSources) {
    try {
      await fetchFacerJson('/api/people/merge', {
        method: 'POST',
        body: { source_id: sourceId, target_id: target },
      });
      merged.push(sourceId);
    } catch (err) {
      failed.push({ id: sourceId, error: err.message || 'Merge failed' });
    }
  }

  let targetPerson = null;
  if (merged.length > 0) {
    try {
      targetPerson = await fetchFacerJson(`/api/people/${encodeURIComponent(target)}`);
    } catch {
      targetPerson = null;
    }
  }

  return {
    ok: failed.length === 0,
    target_id: target,
    merged,
    failed,
    person: targetPerson,
  };
}

async function batchDeletePeople(personIds) {
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(personIds) ? personIds : [])
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter(Boolean)
    )
  );
  if (uniqueIds.length === 0) {
    const err = new Error('At least one person_id is required');
    err.statusCode = 400;
    throw err;
  }

  const deleted = [];
  const failed = [];
  for (const pid of uniqueIds) {
    try {
      await fetchFacerJson(`/api/people/${encodeURIComponent(pid)}`, {
        method: 'DELETE',
      });
      deleted.push(pid);
    } catch (err) {
      failed.push({ id: pid, error: err.message || 'Delete failed' });
    }
  }

  return {
    ok: failed.length === 0,
    deleted,
    failed,
  };
}

async function getFacerHealth() {
  return fetchFacerJson('/api/health', { timeoutMs: 5000 });
}

module.exports = {
  WEEKDAYS,
  computeDuplicateCandidates,
  computeFacerAnalytics,
  batchDeletePeople,
  batchMergePeople,
  fetchArrivalsWindow,
  fetchFacerJson,
  findDuplicateCandidates,
  getFacerConfig,
  getFacerHealth,
  getFacerOverview,
  isSafeFilename,
  proxyFacerBinary,
};
