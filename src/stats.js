import './styles/theme.css';
import { initTheme } from './lib/theme.js';
import { createIconSvg } from './lib/icons.js';
import { detectRoom, renderRoomSwitcher } from './lib/room.js';

const room = detectRoom();

const SVG_NS = 'http://www.w3.org/2000/svg';
const POLL_INTERVAL_MS = 30000;

let selectedRange = '24h';
let selectedHeatmap = '30d';
let lastFetchAtMs = 0;
let isFetching = false;
let currentTimezone = 'Europe/Riga';

const els = {
  statsHeading: document.getElementById('stats-heading'),
  roomSwitcher: document.getElementById('room-switcher'),
  statsBackLink: document.getElementById('stats-back-link'),
  statusPill: document.getElementById('counter-status-pill'),
  metaLine: document.getElementById('stats-meta-line'),
  refreshBtn: document.getElementById('stats-refresh-btn'),
  refreshIcon: document.getElementById('stats-refresh-icon'),
  themeToggleBtn: document.getElementById('stats-theme-toggle'),
  themeIcon: document.getElementById('stats-theme-icon'),
  themeText: document.getElementById('stats-theme-text'),
  errorBanner: document.getElementById('stats-error'),
  kpiToday: document.getElementById('kpi-today'),
  kpiTodaySub: document.getElementById('kpi-today-sub'),
  kpiHour: document.getElementById('kpi-hour'),
  kpi24h: document.getElementById('kpi-24h'),
  kpi7d: document.getElementById('kpi-7d'),
  kpiAll: document.getElementById('kpi-all'),
  kpiLastEntry: document.getElementById('kpi-last-entry'),
  chartSummaryLine: document.getElementById('chart-summary-line'),
  chartRangeGroup: document.getElementById('chart-range-group'),
  chartContainer: document.getElementById('chart-container'),
  heatmapSummaryLine: document.getElementById('heatmap-summary-line'),
  heatmapWindowGroup: document.getElementById('heatmap-window-group'),
  heatmapContainer: document.getElementById('heatmap-container'),
  heatmapHoverReadout: document.getElementById('heatmap-hover-readout'),
  weekdayTotalLabel: document.getElementById('weekday-total-label'),
  weekdayBars: document.getElementById('weekday-bars'),
  recentCountLabel: document.getElementById('recent-count-label'),
  recentEntriesList: document.getElementById('recent-entries-list'),
  tooltip: document.getElementById('stats-tooltip'),
  facerLink: document.getElementById('stats-facer-link'),
};

function setIcon(target, name, className = 'w-3.5 h-3.5') {
  if (!target) return;
  target.replaceChildren(createIconSvg(name, className));
}

function updateThemeToggle(theme) {
  const isDark = theme === 'dark';
  setIcon(els.themeIcon, isDark ? 'sun' : 'moon', 'w-3.5 h-3.5');
  if (els.themeText) {
    els.themeText.textContent = isDark ? 'Light' : 'Dark';
  }
}

function formatNumber(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return n.toLocaleString();
}

function formatRelativeTime(tsSeconds) {
  if (typeof tsSeconds !== 'number' || !Number.isFinite(tsSeconds)) return 'No entries yet';
  const diffSec = Math.max(0, Math.round(Date.now() / 1000 - tsSeconds));
  if (diffSec < 60) return `Last entry ${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Last entry ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Last entry ${hrs}h ${mins % 60}m ago`;
  const days = Math.floor(hrs / 24);
  return `Last entry ${days}d ago`;
}

function formatEntryLocalTime(tsSeconds, tzName) {
  if (typeof tsSeconds !== 'number' || !Number.isFinite(tsSeconds)) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tzName || 'Europe/Riga',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(tsSeconds * 1000));
}

function showTooltip(event, text) {
  if (!els.tooltip) return;
  els.tooltip.textContent = text;
  els.tooltip.classList.remove('hidden');
  const pad = 12;
  const rect = els.tooltip.getBoundingClientRect();
  let x = event.clientX + pad;
  let y = event.clientY - rect.height - pad;
  if (x + rect.width > window.innerWidth - 8) {
    x = Math.max(8, event.clientX - rect.width - pad);
  }
  if (y < 8) {
    y = event.clientY + pad;
  }
  els.tooltip.style.left = `${x}px`;
  els.tooltip.style.top = `${y}px`;
}

function hideTooltip() {
  if (els.tooltip) {
    els.tooltip.classList.add('hidden');
  }
}

function updateSegmentedButtons() {
  if (els.chartRangeGroup) {
    for (const btn of els.chartRangeGroup.querySelectorAll('button[data-range]')) {
      const active = btn.dataset.range === selectedRange;
      btn.classList.toggle('ws-btn-primary', active);
      btn.classList.toggle('ws-btn', !active);
    }
  }
  if (els.heatmapWindowGroup) {
    for (const btn of els.heatmapWindowGroup.querySelectorAll('button[data-heatmap]')) {
      const active = btn.dataset.heatmap === selectedHeatmap;
      btn.classList.toggle('ws-btn-primary', active);
      btn.classList.toggle('ws-btn', !active);
    }
  }
}

function renderStatusPill(runtime, isOffline, isUnconfigured = false) {
  if (!els.statusPill) return;
  els.statusPill.className =
    'inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-bold font-mono rounded-[2px] border';

  if (isUnconfigured) {
    els.statusPill.classList.add(
      'border-[var(--maybe-border)]',
      'bg-[var(--maybe-bg)]',
      'text-[var(--maybe-ink)]'
    );
    els.statusPill.textContent = 'NOT CONFIGURED';
    return;
  }

  if (isOffline || !runtime) {
    els.statusPill.classList.add(
      'border-[var(--closed-border)]',
      'bg-[var(--closed-bg)]',
      'text-[var(--closed-ink)]'
    );
    els.statusPill.textContent = 'COUNTER OFFLINE';
    return;
  }

  if (runtime.status === 'ok') {
    els.statusPill.classList.add(
      'border-[var(--open-border)]',
      'bg-[var(--open-bg)]',
      'text-[var(--open-ink)]'
    );
    els.statusPill.textContent = runtime.is_stream ? 'LIVE · STREAMING' : 'ONLINE';
  } else {
    els.statusPill.classList.add(
      'border-[var(--maybe-border)]',
      'bg-[var(--maybe-bg)]',
      'text-[var(--maybe-ink)]'
    );
    els.statusPill.textContent = `RECONNECTING (${runtime.reconnects || 0})`;
  }
}

function renderKpis(summary) {
  if (!summary) return;
  els.kpiToday.textContent = formatNumber(summary.today);
  els.kpiHour.textContent = formatNumber(summary.last_hour);
  els.kpi24h.textContent = formatNumber(summary.last_24h);
  els.kpi7d.textContent = formatNumber(summary.last_7d);
  els.kpiAll.textContent = formatNumber(summary.all_time);

  if (els.kpiTodaySub) {
    els.kpiTodaySub.textContent = `Timezone: ${summary.timezone || currentTimezone}`;
  }
  if (els.kpiLastEntry) {
    els.kpiLastEntry.textContent = summary.last_entry
      ? formatRelativeTime(summary.last_entry.ts_utc)
      : 'No entries recorded yet';
  }
}

function formatAxisLabel(label, granularity) {
  if (!label) return '';
  if (granularity === 'hour') {
    // Expected "YYYY-MM-DD HH:00"
    const parts = label.split(' ');
    return parts.length === 2 ? parts[1] : label;
  }
  // Expected "YYYY-MM-DD"
  return label.length >= 10 ? label.slice(5) : label;
}

function renderBarChart(chart) {
  if (!els.chartContainer) return;
  const buckets = Array.isArray(chart && chart.buckets) ? chart.buckets : [];

  if (els.chartSummaryLine) {
    const unit = chart.total === 1 ? 'entry' : 'entries';
    const peakPart = chart.peakBucket
      ? ` · Peak: ${chart.peakBucket.count} (${chart.peakBucket.label})`
      : '';
    els.chartSummaryLine.textContent = `${formatNumber(chart.total)} ${unit} in window${peakPart}`;
  }

  if (buckets.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'py-12 text-center text-xs font-mono text-[var(--muted)]';
    empty.textContent = 'No time-bucket data available for this range.';
    els.chartContainer.replaceChildren(empty);
    return;
  }

  const W = 840;
  const H = 220;
  const padL = 42;
  const padR = 14;
  const padT = 14;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const rawMax = Math.max(1, ...buckets.map((b) => Number(b.count) || 0));
  const yMax = rawMax <= 5 ? rawMax : Math.ceil(rawMax / 5) * 5;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'w-full h-[210px] sm:h-[235px] block select-none');

  // Gridlines & Y labels
  const yTicks = [0, Math.round(yMax / 2), yMax];
  const seenTicks = new Set();
  for (const val of yTicks) {
    if (seenTicks.has(val)) continue;
    seenTicks.add(val);
    const y = padT + plotH - (val / yMax) * plotH;

    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', String(padL));
    line.setAttribute('x2', String(W - padR));
    line.setAttribute('y1', y.toFixed(1));
    line.setAttribute('y2', y.toFixed(1));
    line.setAttribute('stroke', 'var(--border)');
    line.setAttribute('stroke-width', val === 0 ? '1.2' : '0.8');
    if (val !== 0) line.setAttribute('stroke-dasharray', '3 3');
    svg.appendChild(line);

    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('x', String(padL - 7));
    text.setAttribute('y', (y + 3.5).toFixed(1));
    text.setAttribute('text-anchor', 'end');
    text.setAttribute('fill', 'var(--muted)');
    text.setAttribute('font-size', '10');
    text.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace');
    text.textContent = String(val);
    svg.appendChild(text);
  }

  const slotW = plotW / buckets.length;
  const gap = Math.min(4, Math.max(1, slotW * 0.22));
  const barW = Math.max(2, slotW - gap);
  const labelStride = Math.max(1, Math.ceil(buckets.length / 10));

  buckets.forEach((b, idx) => {
    const count = Number(b.count) || 0;
    const x = padL + idx * slotW + gap * 0.5;
    const barH = count > 0 ? Math.max(3, (count / yMax) * plotH) : 0;
    const y = padT + plotH - barH;

    // Full-height transparent hit target for easy hover even on 0-count bars
    const hit = document.createElementNS(SVG_NS, 'rect');
    hit.setAttribute('x', (padL + idx * slotW).toFixed(1));
    hit.setAttribute('y', String(padT));
    hit.setAttribute('width', slotW.toFixed(1));
    hit.setAttribute('height', String(plotH));
    hit.setAttribute('fill', 'transparent');
    hit.style.cursor = 'pointer';

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', x.toFixed(1));
    rect.setAttribute('y', (count > 0 ? y : padT + plotH - 1).toFixed(1));
    rect.setAttribute('width', barW.toFixed(1));
    rect.setAttribute('height', (count > 0 ? barH : 1).toFixed(1));
    rect.setAttribute('rx', '1.5');
    rect.setAttribute('fill', count > 0 ? 'var(--accent)' : 'var(--border)');
    rect.setAttribute('opacity', count > 0 ? '0.92' : '0.45');

    const tipText = `${b.label}: ${count} ${count === 1 ? 'entry' : 'entries'}`;
    hit.addEventListener('mouseenter', (ev) => {
      rect.setAttribute('fill', count > 0 ? 'var(--accent-hover)' : 'var(--muted)');
      rect.setAttribute('opacity', '1');
      showTooltip(ev, tipText);
    });
    hit.addEventListener('mousemove', (ev) => showTooltip(ev, tipText));
    hit.addEventListener('mouseleave', () => {
      rect.setAttribute('fill', count > 0 ? 'var(--accent)' : 'var(--border)');
      rect.setAttribute('opacity', count > 0 ? '0.92' : '0.45');
      hideTooltip();
    });

    svg.appendChild(rect);
    svg.appendChild(hit);

    if (idx % labelStride === 0 || idx === buckets.length - 1) {
      // Avoid cramming the last label right onto the previous tick
      if (idx === buckets.length - 1 && idx % labelStride !== 0 && (idx % labelStride) < labelStride / 2) {
        return;
      }
      const xLbl = document.createElementNS(SVG_NS, 'text');
      xLbl.setAttribute('x', (x + barW * 0.5).toFixed(1));
      xLbl.setAttribute('y', String(H - 9));
      xLbl.setAttribute('text-anchor', 'middle');
      xLbl.setAttribute('fill', 'var(--muted)');
      xLbl.setAttribute('font-size', '10');
      xLbl.setAttribute('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace');
      xLbl.textContent = formatAxisLabel(b.label, chart.granularity);
      svg.appendChild(xLbl);
    }
  });

  els.chartContainer.replaceChildren(svg);
}

function renderHeatmap(heatmap) {
  if (!els.heatmapContainer || !heatmap) return;

  if (els.heatmapSummaryLine) {
    if (heatmap.totalEntries > 0 && heatmap.busiestDay && heatmap.busiestHour) {
      els.heatmapSummaryLine.textContent =
        `${formatNumber(heatmap.totalEntries)} entries · Peak: ${heatmap.busiestDay.day} (${heatmap.busiestDay.count}) · ${heatmap.busiestHour.label} (${heatmap.busiestHour.count})`;
    } else {
      els.heatmapSummaryLine.textContent = 'No entries in selected heatmap window';
    }
  }

  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col gap-1';

  // Hour axis row
  const headerRow = document.createElement('div');
  headerRow.className = 'grid grid-cols-[38px_repeat(24,minmax(0,1fr))] gap-1 items-center mb-0.5';
  const corner = document.createElement('span');
  headerRow.appendChild(corner);
  for (let h = 0; h < 24; h += 1) {
    const lbl = document.createElement('span');
    lbl.className = 'text-[10px] font-mono text-[var(--muted)] text-center';
    lbl.textContent = h % 3 === 0 ? String(h).padStart(2, '0') : '';
    headerRow.appendChild(lbl);
  }
  wrapper.appendChild(headerRow);

  const maxCell = Math.max(1, heatmap.maxCell || 0);
  const days = heatmap.days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  days.forEach((dayName, dIdx) => {
    const row = document.createElement('div');
    row.className = 'grid grid-cols-[38px_repeat(24,minmax(0,1fr))] gap-1 items-center';

    const dayLbl = document.createElement('span');
    dayLbl.className = 'text-[11px] font-bold font-mono text-[var(--muted)]';
    dayLbl.textContent = dayName;
    row.appendChild(dayLbl);

    const dayVals = (heatmap.matrix && heatmap.matrix[dIdx]) || [];
    for (let h = 0; h < 24; h += 1) {
      const count = Number(dayVals[h]) || 0;
      const cell = document.createElement('div');
      cell.className =
        'h-5 sm:h-6 rounded-[2px] border border-[var(--border)] transition-transform duration-75 hover:border-[var(--border-strong)] hover:scale-110 cursor-default';

      if (count > 0) {
        const ratio = count / maxCell;
        const pct = Math.round(18 + ratio * 82);
        cell.style.backgroundColor = `color-mix(in srgb, var(--accent) ${pct}%, var(--surface-alt))`;
      } else {
        cell.style.backgroundColor = 'var(--surface-alt)';
      }

      const hStr = `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59`;
      const tipText = `${dayName} ${hStr}: ${count} ${count === 1 ? 'entry' : 'entries'}`;

      cell.addEventListener('mouseenter', (ev) => {
        showTooltip(ev, tipText);
        if (els.heatmapHoverReadout) {
          els.heatmapHoverReadout.textContent = tipText;
        }
      });
      cell.addEventListener('mousemove', (ev) => showTooltip(ev, tipText));
      cell.addEventListener('mouseleave', () => {
        hideTooltip();
      });

      row.appendChild(cell);
    }

    wrapper.appendChild(row);
  });

  // Legend row
  const legend = document.createElement('div');
  legend.className = 'flex items-center justify-end gap-1.5 mt-2 text-[10px] font-mono text-[var(--muted)]';
  const lowLbl = document.createElement('span');
  lowLbl.textContent = '0';
  legend.appendChild(lowLbl);

  for (const pct of [0, 25, 50, 75, 100]) {
    const swatch = document.createElement('span');
    swatch.className = 'w-3 h-3 rounded-[2px] border border-[var(--border)] inline-block';
    swatch.style.backgroundColor =
      pct === 0
        ? 'var(--surface-alt)'
        : `color-mix(in srgb, var(--accent) ${pct}%, var(--surface-alt))`;
    legend.appendChild(swatch);
  }

  const highLbl = document.createElement('span');
  highLbl.textContent = String(heatmap.maxCell || 0);
  legend.appendChild(highLbl);
  wrapper.appendChild(legend);

  els.heatmapContainer.replaceChildren(wrapper);
}

function renderWeekdayBars(heatmap) {
  if (!els.weekdayBars || !heatmap) return;
  const totals = heatmap.weekdayTotals || [];
  const days = heatmap.days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const maxVal = Math.max(1, ...totals);
  const grandTotal = heatmap.totalEntries || 0;

  if (els.weekdayTotalLabel) {
    els.weekdayTotalLabel.textContent = `${formatNumber(grandTotal)} total`;
  }

  const frag = document.createDocumentFragment();
  days.forEach((day, idx) => {
    const count = Number(totals[idx]) || 0;
    const pctOfMax = count > 0 ? Math.max(3, (count / maxVal) * 100) : 0;
    const sharePct = grandTotal > 0 ? Math.round((count / grandTotal) * 100) : 0;

    const row = document.createElement('div');
    row.className = 'grid grid-cols-[36px_minmax(0,1fr)_64px] items-center gap-2 text-xs font-mono';

    const label = document.createElement('span');
    label.className = 'font-bold text-[var(--ink)]';
    label.textContent = day;

    const track = document.createElement('div');
    track.className = 'h-3.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] overflow-hidden';

    const fill = document.createElement('div');
    fill.className = 'h-full';
    fill.style.width = `${pctOfMax.toFixed(1)}%`;
    fill.style.backgroundColor = 'var(--accent)';
    track.appendChild(fill);

    const val = document.createElement('span');
    val.className = 'text-right text-[var(--muted)]';
    val.textContent = `${count} (${sharePct}%)`;

    row.append(label, track, val);
    frag.appendChild(row);
  });

  els.weekdayBars.replaceChildren(frag);
}

function renderRecentEntries(entries, tzName) {
  if (!els.recentEntriesList) return;
  const list = Array.isArray(entries) ? entries : [];

  if (els.recentCountLabel) {
    els.recentCountLabel.textContent = list.length > 0 ? `Latest ${list.length}` : 'Empty';
  }

  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'px-3.5 py-6 text-center text-xs font-mono text-[var(--muted)]';
    empty.textContent = 'No entries recorded yet.';
    els.recentEntriesList.replaceChildren(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const entry of list) {
    const row = document.createElement('div');
    row.className = 'px-3.5 py-2 flex items-center justify-between gap-2 text-xs';

    const timeEl = document.createElement('span');
    timeEl.className = 'font-mono font-semibold text-[var(--ink)] truncate';
    timeEl.textContent = formatEntryLocalTime(entry.ts_utc, tzName);

    const tags = document.createElement('div');
    tags.className = 'flex items-center gap-1.5 shrink-0 font-mono text-[10px]';

    const reason = document.createElement('span');
    reason.className = 'px-1.5 py-0.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] text-[var(--muted)]';
    reason.textContent = entry.reason || 'entry';

    const origin = document.createElement('span');
    const isLive = (entry.origin || 'live') === 'live';
    origin.className = isLive
      ? 'px-1.5 py-0.5 rounded-[2px] border border-[var(--open-border)] bg-[var(--open-bg)] text-[var(--open-ink)] font-bold'
      : 'px-1.5 py-0.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] text-[var(--muted)]';
    origin.textContent = isLive ? 'live' : 'backfill';

    tags.append(reason, origin);
    row.append(timeEl, tags);
    frag.appendChild(row);
  }

  els.recentEntriesList.replaceChildren(frag);
}

async function loadStats() {
  if (isFetching) return;
  isFetching = true;
  if (els.refreshBtn) els.refreshBtn.disabled = true;

  try {
    const qs = new URLSearchParams({
      range: selectedRange,
      heatmap: selectedHeatmap,
    });
    const res = await fetch(`${room.apiBase}/stats/overview?${qs.toString()}`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.unreachable = Boolean(data.unreachable);
      err.unconfigured = Boolean(data.unconfigured);
      throw err;
    }

    lastFetchAtMs = Date.now();
    currentTimezone = data.timezone || (data.summary && data.summary.timezone) || 'Europe/Riga';

    if (els.errorBanner) {
      els.errorBanner.classList.add('hidden');
      els.errorBanner.textContent = '';
    }

    const runtime = data.summary && data.summary.runtime;
    renderStatusPill(runtime, false);
    renderKpis(data.summary);
    renderBarChart(data.chart);
    renderHeatmap(data.heatmap);
    renderWeekdayBars(data.heatmap);
    renderRecentEntries(data.recentEntries, currentTimezone);

    if (els.metaLine) {
      const updated = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      els.metaLine.textContent = `Updated ${updated} · Polling every 30s · ${currentTimezone}`;
    }
  } catch (err) {
    const isUnconfigured = Boolean(err && err.unconfigured);
    renderStatusPill(null, true, isUnconfigured);
    if (els.errorBanner) {
      els.errorBanner.textContent = err.message || 'Unable to load statistics from groundCounter.';
      els.errorBanner.classList.remove('hidden');
    }
    if (els.metaLine) {
      els.metaLine.textContent = isUnconfigured
        ? `${room.label} counter API not configured`
        : 'Counter API unreachable — retrying every 30s';
    }
  } finally {
    isFetching = false;
    if (els.refreshBtn) els.refreshBtn.disabled = false;
  }
}

function init() {
  document.title = `${room.label} · Entry Statistics`;
  if (els.statsHeading) els.statsHeading.textContent = `${room.label} · Entry Statistics`;
  if (els.statsBackLink) {
    els.statsBackLink.href = room.dashboardUrl;
    els.statsBackLink.textContent = `← Back to ${room.label}`;
  }
  renderRoomSwitcher(els.roomSwitcher, room.id, 'stats');

  initTheme(els.themeToggleBtn, updateThemeToggle);
  setIcon(els.refreshIcon, 'refresh', 'w-3.5 h-3.5');
  updateSegmentedButtons();

  if (els.refreshBtn) {
    els.refreshBtn.addEventListener('click', () => loadStats());
  }

  if (els.chartRangeGroup) {
    els.chartRangeGroup.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-range]');
      if (!btn || btn.dataset.range === selectedRange) return;
      selectedRange = btn.dataset.range;
      updateSegmentedButtons();
      loadStats();
    });
  }

  if (els.heatmapWindowGroup) {
    els.heatmapWindowGroup.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-heatmap]');
      if (!btn || btn.dataset.heatmap === selectedHeatmap) return;
      selectedHeatmap = btn.dataset.heatmap;
      updateSegmentedButtons();
      loadStats();
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastFetchAtMs >= POLL_INTERVAL_MS) {
      loadStats();
    }
  });

  loadStats();
  if (els.facerLink && room.hasFacer) {
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.authenticated === true) {
          els.facerLink.classList.remove('hidden');
        }
      })
      .catch(() => {});
  }
  setInterval(() => {
    if (!document.hidden) {
      loadStats();
    }
  }, POLL_INTERVAL_MS);
}

init();
