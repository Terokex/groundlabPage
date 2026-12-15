let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

export async function apiJson(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && typeof unauthorizedHandler === 'function') {
    unauthorizedHandler();
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (HTTP ${res.status})`);
    err.status = res.status;
    err.unreachable = Boolean(data.unreachable);
    throw err;
  }
  return data;
}

export function formatNumber(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return n.toLocaleString();
}

export function formatDateTime(isoStr, tzName = 'Europe/Riga') {
  if (!isoStr) return '—';
  const ms = Date.parse(isoStr);
  if (!Number.isFinite(ms)) return String(isoStr);
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tzName || 'Europe/Riga',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export function formatRelativeTime(isoStr, prefix = 'Last arrival') {
  if (!isoStr) return 'No arrivals yet';
  const ms = Date.parse(isoStr);
  if (!Number.isFinite(ms)) return 'No arrivals yet';
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${prefix} ${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${prefix} ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${prefix} ${hrs}h ${mins % 60}m ago`;
  const days = Math.floor(hrs / 24);
  return `${prefix} ${days}d ago`;
}

export function extractFilename(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const cleaned = rawPath.replace(/\\/g, '/').trim();
  const parts = cleaned.split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : '';
}

export function faceThumbUrl(rawPath) {
  const name = extractFilename(rawPath);
  return name ? `/api/facer/faces/${encodeURIComponent(name)}` : '';
}

export function snapshotUrl(rawPath) {
  const name = extractFilename(rawPath);
  return name ? `/api/facer/snapshots/${encodeURIComponent(name)}` : '';
}

export function createThumbElement(rawPath, label, sizeClass = 'w-10 h-10') {
  const url = faceThumbUrl(rawPath);
  if (url) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = label || 'Face';
    img.loading = 'lazy';
    img.className = `${sizeClass} rounded-[2px] object-cover border border-[var(--border)] bg-[var(--surface-alt)] shrink-0`;
    return img;
  }
  const placeholder = document.createElement('div');
  placeholder.className = `${sizeClass} rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] text-[var(--muted)] flex items-center justify-center text-[10px] font-mono font-bold shrink-0`;
  placeholder.textContent = '?';
  return placeholder;
}

export function createLabelBadge(person) {
  const span = document.createElement('span');
  const isLabeled = Boolean(person && person.is_labeled);
  span.className = isLabeled
    ? 'px-1.5 py-0.5 rounded-[2px] border border-[var(--open-border)] bg-[var(--open-bg)] text-[var(--open-ink)] text-[10px] font-mono font-bold shrink-0'
    : 'px-1.5 py-0.5 rounded-[2px] border border-[var(--maybe-border)] bg-[var(--maybe-bg)] text-[var(--maybe-ink)] text-[10px] font-mono font-bold shrink-0';
  span.textContent = isLabeled ? 'labeled' : 'unlabeled';
  return span;
}
