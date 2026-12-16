import {
  apiJson,
  createLabelBadge,
  createThumbElement,
  formatDateTime,
  formatNumber,
  formatRelativeTime,
} from './api.js';
import { renderArrivalsBarChart, renderHeatmap, renderWeekdayBars } from './charts.js';

export function createOverviewTab({
  modals,
  showTooltip,
  hideTooltip,
  onStatusUpdated,
  onGoUnlabeled,
}) {
  let selectedRange = '24h';
  let selectedHeatmap = '30d';
  let selectedMetric = 'count';
  let lastData = null;
  let isLoading = false;

  const els = {
    kpiToday: document.getElementById('facer-kpi-today'),
    kpiTodaySub: document.getElementById('facer-kpi-today-sub'),
    kpiHour: document.getElementById('facer-kpi-hour'),
    kpi24h: document.getElementById('facer-kpi-24h'),
    kpi24hSub: document.getElementById('facer-kpi-24h-sub'),
    kpi7d: document.getElementById('facer-kpi-7d'),
    kpi7dSub: document.getElementById('facer-kpi-7d-sub'),
    kpiAll: document.getElementById('facer-kpi-all'),
    kpiLastArrival: document.getElementById('facer-kpi-last-arrival'),
    kpiPeople: document.getElementById('facer-kpi-people'),
    kpiLabeled: document.getElementById('facer-kpi-labeled'),
    kpiUnlabeledBtn: document.getElementById('facer-kpi-unlabeled-btn'),
    chartSummary: document.getElementById('facer-chart-summary'),
    chartMetricGroup: document.getElementById('facer-chart-metric-group'),
    chartRangeGroup: document.getElementById('facer-chart-range-group'),
    chartContainer: document.getElementById('facer-chart-container'),
    heatmapSummary: document.getElementById('facer-heatmap-summary'),
    heatmapWindowGroup: document.getElementById('facer-heatmap-window-group'),
    heatmapContainer: document.getElementById('facer-heatmap-container'),
    heatmapReadout: document.getElementById('facer-heatmap-readout'),
    weekdayTotal: document.getElementById('facer-weekday-total'),
    weekdayBars: document.getElementById('facer-weekday-bars'),
    topVisitorsLabel: document.getElementById('facer-top-visitors-label'),
    topVisitorsList: document.getElementById('facer-top-visitors-list'),
    recentCount: document.getElementById('facer-recent-count'),
    recentList: document.getElementById('facer-recent-list'),
  };

  function updateButtons() {
    if (els.chartMetricGroup) {
      for (const btn of els.chartMetricGroup.querySelectorAll('button[data-metric]')) {
        const active = btn.dataset.metric === selectedMetric;
        btn.classList.toggle('ws-btn-primary', active);
        btn.classList.toggle('ws-btn', !active);
      }
    }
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

  function renderKpis(summary) {
    if (!summary) return;
    els.kpiToday.textContent = formatNumber(summary.today);
    els.kpiTodaySub.textContent = `${formatNumber(summary.today_unique)} unique people`;
    els.kpiHour.textContent = formatNumber(summary.last_hour);
    els.kpi24h.textContent = formatNumber(summary.last_24h);
    els.kpi24hSub.textContent = `${formatNumber(summary.last_24h_unique)} unique people`;
    els.kpi7d.textContent = formatNumber(summary.last_7d);
    els.kpi7dSub.textContent = `${formatNumber(summary.last_7d_unique)} unique people`;
    els.kpiAll.textContent = formatNumber(summary.all_time);
    els.kpiLastArrival.textContent = summary.last_arrival
      ? formatRelativeTime(summary.last_arrival.arrived_at)
      : 'No arrivals yet';

    els.kpiPeople.textContent = formatNumber(summary.total_people);
    els.kpiLabeled.textContent = `${formatNumber(summary.labeled_people)} labeled`;
    els.kpiUnlabeledBtn.textContent = `${formatNumber(summary.unlabeled_people)} unlabeled`;
  }

  function renderTopVisitors(visitors, tzName) {
    const list = Array.isArray(visitors) ? visitors : [];
    els.topVisitorsLabel.textContent = list.length > 0 ? `Top ${list.length}` : 'Empty';

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'px-3.5 py-6 text-center text-xs font-mono text-[var(--muted)]';
      empty.textContent = 'No visitors recorded in this window.';
      els.topVisitorsList.replaceChildren(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    list.forEach((v, idx) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className =
        'w-full text-left px-3.5 py-2 flex items-center justify-between gap-2.5 text-xs hover:bg-[var(--surface-alt)] cursor-pointer transition-colors';

      const left = document.createElement('div');
      left.className = 'flex items-center gap-2.5 min-w-0';

      const rank = document.createElement('span');
      rank.className = 'w-5 text-[11px] font-mono font-bold text-[var(--muted)] shrink-0';
      rank.textContent = `#${idx + 1}`;

      const thumb = createThumbElement(v.thumbnail_path, v.label, 'w-8 h-8');

      const info = document.createElement('div');
      info.className = 'min-w-0';
      const nameRow = document.createElement('div');
      nameRow.className = 'font-bold truncate flex items-center gap-1.5';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'truncate';
      nameSpan.textContent = v.label || 'student';
      nameRow.append(nameSpan, createLabelBadge(v));

      const sub = document.createElement('div');
      sub.className = 'text-[10px] font-mono text-[var(--muted)] truncate';
      sub.textContent = `Last: ${formatDateTime(v.last_arrived_at, tzName)}`;
      info.append(nameRow, sub);

      left.append(rank, thumb, info);

      const countPill = document.createElement('span');
      countPill.className =
        'px-2 py-0.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] font-mono font-bold text-xs shrink-0';
      countPill.textContent = `${formatNumber(v.count)}`;

      row.append(left, countPill);
      row.addEventListener('click', () => modals.openPersonModal(v.person_id));
      frag.appendChild(row);
    });

    els.topVisitorsList.replaceChildren(frag);
  }

  function renderRecentArrivals(arrivals, tzName) {
    const list = Array.isArray(arrivals) ? arrivals : [];
    els.recentCount.textContent = list.length > 0 ? `Latest ${list.length}` : 'Empty';

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'px-3.5 py-6 text-center text-xs font-mono text-[var(--muted)]';
      empty.textContent = 'No arrivals recorded yet.';
      els.recentList.replaceChildren(empty);
      return;
    }

    const withSnapshots = list.filter((a) => a.snapshot_path);
    const frag = document.createDocumentFragment();
    for (const arr of list) {
      const row = document.createElement('div');
      row.className = 'px-3.5 py-2 flex items-center justify-between gap-2 text-xs';

      const left = document.createElement('div');
      left.className = 'flex items-center gap-2 min-w-0';

      const thumb = createThumbElement(arr.thumbnail_path, arr.label, 'w-8 h-8');
      const info = document.createElement('div');
      info.className = 'min-w-0';

      const personBtn = document.createElement('button');
      personBtn.type = 'button';
      personBtn.className = 'font-bold hover:text-[var(--accent)] truncate block text-left cursor-pointer';
      personBtn.textContent = arr.label || 'student';
      personBtn.addEventListener('click', () => modals.openPersonModal(arr.person_id));

      const timeEl = document.createElement('div');
      timeEl.className = 'text-[10px] font-mono text-[var(--muted)] truncate';
      const conf = typeof arr.confidence === 'number' ? `${Math.round(arr.confidence * 100)}%` : '—';
      timeEl.textContent = `${formatDateTime(arr.arrived_at, tzName)} · ${conf}`;

      info.append(personBtn, timeEl);
      left.append(thumb, info);

      const right = document.createElement('div');
      right.className = 'flex items-center gap-1.5 shrink-0';

      const src = document.createElement('span');
      src.className =
        'px-1.5 py-0.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] text-[10px] font-mono text-[var(--muted)]';
      src.textContent = arr.source || 'live';
      right.appendChild(src);

      if (arr.snapshot_path) {
        const snapBtn = document.createElement('button');
        snapBtn.type = 'button';
        snapBtn.className = 'ws-btn px-2 py-0.5 text-[10px] font-semibold cursor-pointer';
        snapBtn.textContent = 'Snap';
        snapBtn.addEventListener('click', () => {
          const idx = withSnapshots.findIndex((s) => s.id === arr.id);
          modals.openSnapshotLightbox(withSnapshots, Math.max(0, idx));
        });
        right.appendChild(snapBtn);
      }

      row.append(left, right);
      frag.appendChild(row);
    }

    els.recentList.replaceChildren(frag);
  }

  async function load() {
    if (isLoading) return null;
    isLoading = true;
    try {
      const qs = new URLSearchParams({ range: selectedRange, heatmap: selectedHeatmap });
      const data = await apiJson(`/api/facer/overview?${qs.toString()}`);
      lastData = data;

      renderKpis(data.summary);
      renderArrivalsBarChart({
        container: els.chartContainer,
        summaryEl: els.chartSummary,
        chart: data.chart,
        metric: selectedMetric,
        showTooltip,
        hideTooltip,
      });
      renderHeatmap({
        container: els.heatmapContainer,
        summaryEl: els.heatmapSummary,
        readoutEl: els.heatmapReadout,
        heatmap: data.heatmap,
        showTooltip,
        hideTooltip,
      });
      renderWeekdayBars({
        container: els.weekdayBars,
        totalEl: els.weekdayTotal,
        heatmap: data.heatmap,
      });
      renderTopVisitors(data.topVisitors, data.timezone);
      renderRecentArrivals(data.recentArrivals, data.timezone);

      if (onStatusUpdated) onStatusUpdated(data, null);
      return data;
    } catch (err) {
      if (onStatusUpdated) onStatusUpdated(null, err);
      throw err;
    } finally {
      isLoading = false;
    }
  }

  if (els.chartMetricGroup) {
    els.chartMetricGroup.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-metric]');
      if (!btn || btn.dataset.metric === selectedMetric) return;
      selectedMetric = btn.dataset.metric;
      updateButtons();
      if (lastData && lastData.chart) {
        renderArrivalsBarChart({
          container: els.chartContainer,
          summaryEl: els.chartSummary,
          chart: lastData.chart,
          metric: selectedMetric,
          showTooltip,
          hideTooltip,
        });
      }
    });
  }

  if (els.chartRangeGroup) {
    els.chartRangeGroup.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-range]');
      if (!btn || btn.dataset.range === selectedRange) return;
      selectedRange = btn.dataset.range;
      updateButtons();
      load().catch(() => {});
    });
  }

  if (els.heatmapWindowGroup) {
    els.heatmapWindowGroup.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-heatmap]');
      if (!btn || btn.dataset.heatmap === selectedHeatmap) return;
      selectedHeatmap = btn.dataset.heatmap;
      updateButtons();
      load().catch(() => {});
    });
  }

  if (els.kpiUnlabeledBtn) {
    els.kpiUnlabeledBtn.addEventListener('click', () => {
      if (onGoUnlabeled) onGoUnlabeled();
    });
  }

  updateButtons();

  return { load };
}
