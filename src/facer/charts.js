import { formatNumber } from './api.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function formatAxisLabel(label, granularity) {
  if (!label) return '';
  if (granularity === 'hour') {
    const parts = label.split(' ');
    return parts.length === 2 ? parts[1] : label;
  }
  return label.length >= 10 ? label.slice(5) : label;
}

export function renderArrivalsBarChart({
  container,
  summaryEl,
  chart,
  metric = 'count',
  showTooltip,
  hideTooltip,
}) {
  if (!container) return;
  const buckets = Array.isArray(chart && chart.buckets) ? chart.buckets : [];

  if (summaryEl && chart) {
    if (metric === 'unique_people') {
      const unit = chart.uniquePeople === 1 ? 'person' : 'people';
      const peakPart = chart.peakUniqueBucket
        ? ` · Peak: ${chart.peakUniqueBucket.unique_people} (${chart.peakUniqueBucket.label})`
        : '';
      summaryEl.textContent = `${formatNumber(chart.uniquePeople)} unique ${unit} in window${peakPart}`;
    } else {
      const unit = chart.total === 1 ? 'arrival' : 'arrivals';
      const peakPart = chart.peakBucket
        ? ` · Peak: ${chart.peakBucket.count} (${chart.peakBucket.label})`
        : '';
      summaryEl.textContent = `${formatNumber(chart.total)} ${unit} · ${formatNumber(chart.uniquePeople)} unique${peakPart}`;
    }
  }

  if (buckets.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'py-12 text-center text-xs font-mono text-[var(--muted)]';
    empty.textContent = 'No arrival data available for this range.';
    container.replaceChildren(empty);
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

  const getVal = (b) =>
    metric === 'unique_people' ? Number(b.unique_people) || 0 : Number(b.count) || 0;

  const rawMax = Math.max(1, ...buckets.map(getVal));
  const yMax = rawMax <= 5 ? rawMax : Math.ceil(rawMax / 5) * 5;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'w-full h-[210px] sm:h-[235px] block select-none');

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
    const val = getVal(b);
    const totalCount = Number(b.count) || 0;
    const uniqueCount = Number(b.unique_people) || 0;
    const x = padL + idx * slotW + gap * 0.5;
    const barH = val > 0 ? Math.max(3, (val / yMax) * plotH) : 0;
    const y = padT + plotH - barH;

    const hit = document.createElementNS(SVG_NS, 'rect');
    hit.setAttribute('x', (padL + idx * slotW).toFixed(1));
    hit.setAttribute('y', String(padT));
    hit.setAttribute('width', slotW.toFixed(1));
    hit.setAttribute('height', String(plotH));
    hit.setAttribute('fill', 'transparent');
    hit.style.cursor = 'pointer';

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', x.toFixed(1));
    rect.setAttribute('y', (val > 0 ? y : padT + plotH - 1).toFixed(1));
    rect.setAttribute('width', barW.toFixed(1));
    rect.setAttribute('height', (val > 0 ? barH : 1).toFixed(1));
    rect.setAttribute('rx', '1.5');
    rect.setAttribute('fill', val > 0 ? 'var(--accent)' : 'var(--border)');
    rect.setAttribute('opacity', val > 0 ? '0.92' : '0.45');

    const tipText = `${b.label}: ${totalCount} ${totalCount === 1 ? 'arrival' : 'arrivals'} · ${uniqueCount} unique`;
    hit.addEventListener('mouseenter', (ev) => {
      rect.setAttribute('fill', val > 0 ? 'var(--accent-hover)' : 'var(--muted)');
      rect.setAttribute('opacity', '1');
      if (showTooltip) showTooltip(ev, tipText);
    });
    hit.addEventListener('mousemove', (ev) => {
      if (showTooltip) showTooltip(ev, tipText);
    });
    hit.addEventListener('mouseleave', () => {
      rect.setAttribute('fill', val > 0 ? 'var(--accent)' : 'var(--border)');
      rect.setAttribute('opacity', val > 0 ? '0.92' : '0.45');
      if (hideTooltip) hideTooltip();
    });

    svg.appendChild(rect);
    svg.appendChild(hit);

    if (idx % labelStride === 0 || idx === buckets.length - 1) {
      if (idx === buckets.length - 1 && idx % labelStride !== 0 && idx % labelStride < labelStride / 2) {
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

  container.replaceChildren(svg);
}

export function renderHeatmap({
  container,
  summaryEl,
  readoutEl,
  heatmap,
  showTooltip,
  hideTooltip,
}) {
  if (!container || !heatmap) return;

  if (summaryEl) {
    if (heatmap.totalEntries > 0 && heatmap.busiestDay && heatmap.busiestHour) {
      summaryEl.textContent = `${formatNumber(heatmap.totalEntries)} arrivals · Peak: ${heatmap.busiestDay.day} (${heatmap.busiestDay.count}) · ${heatmap.busiestHour.label} (${heatmap.busiestHour.count})`;
    } else {
      summaryEl.textContent = 'No arrivals in selected heatmap window';
    }
  }

  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col gap-1';

  const headerRow = document.createElement('div');
  headerRow.className = 'grid grid-cols-[38px_repeat(24,minmax(0,1fr))] gap-1 items-center mb-0.5';
  headerRow.appendChild(document.createElement('span'));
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
      const tipText = `${dayName} ${hStr}: ${count} ${count === 1 ? 'arrival' : 'arrivals'}`;

      cell.addEventListener('mouseenter', (ev) => {
        if (showTooltip) showTooltip(ev, tipText);
        if (readoutEl) readoutEl.textContent = tipText;
      });
      cell.addEventListener('mousemove', (ev) => {
        if (showTooltip) showTooltip(ev, tipText);
      });
      cell.addEventListener('mouseleave', () => {
        if (hideTooltip) hideTooltip();
      });

      row.appendChild(cell);
    }
    wrapper.appendChild(row);
  });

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

  container.replaceChildren(wrapper);
}

export function renderWeekdayBars({ container, totalEl, heatmap }) {
  if (!container || !heatmap) return;
  const totals = heatmap.weekdayTotals || [];
  const days = heatmap.days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const maxVal = Math.max(1, ...totals);
  const grandTotal = heatmap.totalEntries || 0;

  if (totalEl) {
    totalEl.textContent = `${formatNumber(grandTotal)} total`;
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

  container.replaceChildren(frag);
}
