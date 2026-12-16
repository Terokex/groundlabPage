import {
  apiJson,
  createLabelBadge,
  createThumbElement,
  formatDateTime,
  formatNumber,
} from './api.js';

export function createArrivalsTab({ modals, getTimezone, showToast, onDataChanged }) {
  const PAGE_SIZE = 50;
  let offset = 0;
  let total = 0;
  let currentItems = [];

  const els = {
    form: document.getElementById('arrivals-filter-form'),
    labelInput: document.getElementById('arrivals-filter-label'),
    personInput: document.getElementById('arrivals-filter-person'),
    labeledSelect: document.getElementById('arrivals-filter-labeled'),
    sourceInput: document.getElementById('arrivals-filter-source'),
    fromInput: document.getElementById('arrivals-filter-from'),
    toInput: document.getElementById('arrivals-filter-to'),
    snapshotCheck: document.getElementById('arrivals-filter-snapshot'),
    confInput: document.getElementById('arrivals-filter-conf'),
    resetBtn: document.getElementById('arrivals-filter-reset'),
    totalMeta: document.getElementById('arrivals-total-meta'),
    activeFilters: document.getElementById('arrivals-active-filters'),
    dedupBtn: document.getElementById('arrivals-dedup-btn'),
    csvLink: document.getElementById('arrivals-csv-link'),
    tbody: document.getElementById('arrivals-table-body'),
    prevBtn: document.getElementById('arrivals-prev-btn'),
    nextBtn: document.getElementById('arrivals-next-btn'),
    pageInfo: document.getElementById('arrivals-page-info'),
  };

  function buildFilterParams({ includePaging = true } = {}) {
    const qs = new URLSearchParams();
    const label = els.labelInput.value.trim();
    const personId = els.personInput.value.trim();
    const isLabeled = els.labeledSelect.value;
    const source = els.sourceInput.value.trim();
    const from = els.fromInput.value;
    const to = els.toInput.value;
    const minConf = els.confInput.value.trim();

    if (label) qs.set('label', label);
    if (personId) qs.set('person_id', personId);
    if (isLabeled) qs.set('is_labeled', isLabeled);
    if (source) qs.set('source', source);
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    if (minConf !== '') qs.set('min_confidence', minConf);
    if (els.snapshotCheck.checked) qs.set('has_snapshot', 'true');

    if (includePaging) {
      qs.set('limit', String(PAGE_SIZE));
      qs.set('offset', String(offset));
    }
    return qs;
  }

  function updateCsvLink() {
    const qs = buildFilterParams({ includePaging: false });
    qs.delete('has_snapshot');
    const query = qs.toString();
    els.csvLink.href = query ? `/api/facer/arrivals.csv?${query}` : '/api/facer/arrivals.csv';
  }

  function updateFilterBadge() {
    if (!els.activeFilters) return;
    const active = [
      els.labelInput.value.trim(),
      els.personInput.value.trim(),
      els.labeledSelect.value,
      els.sourceInput.value.trim(),
      els.fromInput.value,
      els.toInput.value,
      els.confInput.value.trim(),
      els.snapshotCheck.checked ? '1' : '',
    ].filter(Boolean).length;
    els.activeFilters.textContent = `${active} active filter${active === 1 ? '' : 's'}`;
    els.activeFilters.classList.toggle('hidden', active === 0);
  }

  function renderTable() {
    const tz = getTimezone();
    if (currentItems.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 6;
      td.className = 'px-3 py-10 text-center text-xs font-mono text-[var(--muted)]';
      td.textContent = 'No arrivals match the current filters.';
      tr.appendChild(td);
      els.tbody.replaceChildren(tr);
      return;
    }

    const withSnapshots = currentItems.filter((a) => a.snapshot_path);
    const frag = document.createDocumentFragment();

    for (const arr of currentItems) {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-[var(--surface-alt)]';

      // Person cell
      const tdPerson = document.createElement('td');
      tdPerson.className = 'px-3 py-2';
      const personWrap = document.createElement('div');
      personWrap.className = 'flex items-center gap-2 min-w-0';
      personWrap.appendChild(createThumbElement(arr.thumbnail_path, arr.label, 'w-8 h-8'));
      const pInfo = document.createElement('div');
      pInfo.className = 'min-w-0';
      const nameRow = document.createElement('div');
      nameRow.className = 'flex items-center gap-1.5';
      const nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'font-bold hover:text-[var(--accent)] truncate cursor-pointer text-left';
      nameBtn.textContent = arr.label || 'student';
      nameBtn.addEventListener('click', () => modals.openPersonModal(arr.person_id));
      nameRow.append(nameBtn, createLabelBadge(arr));

      const pidLine = document.createElement('div');
      pidLine.className = 'text-[10px] font-mono text-[var(--muted)] truncate';
      pidLine.textContent = arr.person_id;
      pInfo.append(nameRow, pidLine);
      personWrap.appendChild(pInfo);
      tdPerson.appendChild(personWrap);

      // Arrived At
      const tdTime = document.createElement('td');
      tdTime.className = 'px-3 py-2 font-mono whitespace-nowrap';
      tdTime.textContent = formatDateTime(arr.arrived_at, tz);

      // Confidence
      const tdConf = document.createElement('td');
      tdConf.className = 'px-3 py-2 font-mono';
      tdConf.textContent =
        typeof arr.confidence === 'number' ? `${(arr.confidence * 100).toFixed(1)}%` : '—';

      // Distance
      const tdDist = document.createElement('td');
      tdDist.className = 'px-3 py-2 font-mono text-[var(--muted)]';
      tdDist.textContent = typeof arr.distance === 'number' ? arr.distance.toFixed(3) : '—';

      // Source
      const tdSrc = document.createElement('td');
      tdSrc.className = 'px-3 py-2 font-mono';
      const srcPill = document.createElement('span');
      srcPill.className =
        'px-1.5 py-0.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] text-[10px]';
      srcPill.textContent = arr.source || 'live';
      tdSrc.appendChild(srcPill);

      // Actions
      const tdAct = document.createElement('td');
      tdAct.className = 'px-3 py-2 text-right whitespace-nowrap';
      const actWrap = document.createElement('div');
      actWrap.className = 'inline-flex items-center gap-1.5';

      if (arr.snapshot_path) {
        const snapBtn = document.createElement('button');
        snapBtn.type = 'button';
        snapBtn.className = 'ws-btn px-2 py-0.5 text-[11px] font-semibold cursor-pointer';
        snapBtn.textContent = 'Snapshot';
        snapBtn.addEventListener('click', () => {
          const idx = withSnapshots.findIndex((s) => s.id === arr.id);
          modals.openSnapshotLightbox(withSnapshots, Math.max(0, idx));
        });
        actWrap.appendChild(snapBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ws-btn px-2 py-0.5 text-[11px] font-semibold text-[var(--closed-ink)] border-[var(--closed-border)] cursor-pointer';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        const ok = await modals.confirmAction({
          title: 'Delete Arrival',
          message: `Delete arrival for "${arr.label}" at ${formatDateTime(arr.arrived_at, tz)}?`,
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!ok) return;
        try {
          await apiJson(`/api/facer/arrivals/${encodeURIComponent(arr.id)}`, { method: 'DELETE' });
          showToast('Arrival deleted.');
          await load();
          if (onDataChanged) onDataChanged();
        } catch (err) {
          showToast(err.message, true);
        }
      });
      actWrap.appendChild(delBtn);
      tdAct.appendChild(actWrap);

      tr.append(tdPerson, tdTime, tdConf, tdDist, tdSrc, tdAct);
      frag.appendChild(tr);
    }

    els.tbody.replaceChildren(frag);
  }

  function renderPagination() {
    const start = total === 0 ? 0 : offset + 1;
    const end = Math.min(total, offset + currentItems.length);
    els.pageInfo.textContent = `Showing ${start}–${end} of ${formatNumber(total)}`;
    els.totalMeta.textContent = `${formatNumber(total)} arrival(s)`;
    els.prevBtn.disabled = offset <= 0;
    els.nextBtn.disabled = offset + PAGE_SIZE >= total;
  }

  async function load() {
    updateCsvLink();
    updateFilterBadge();
    const qs = buildFilterParams({ includePaging: true });
    const res = await apiJson(`/api/facer/arrivals?${qs.toString()}`);
    currentItems = Array.isArray(res.items) ? res.items : [];
    total = typeof res.total === 'number' ? res.total : currentItems.length;
    renderTable();
    renderPagination();
    return res;
  }

  els.form.addEventListener('input', updateFilterBadge);

  els.form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    offset = 0;
    load().catch((err) => showToast(err.message, true));
  });

  els.snapshotCheck.addEventListener('change', () => {
    offset = 0;
    load().catch((err) => showToast(err.message, true));
  });

  els.confInput.addEventListener('change', () => {
    offset = 0;
    load().catch((err) => showToast(err.message, true));
  });

  els.resetBtn.addEventListener('click', () => {
    els.labelInput.value = '';
    els.personInput.value = '';
    els.labeledSelect.value = '';
    els.sourceInput.value = '';
    els.fromInput.value = '';
    els.toInput.value = '';
    els.snapshotCheck.checked = false;
    els.confInput.value = '';
    offset = 0;
    load().catch((err) => showToast(err.message, true));
  });

  els.prevBtn.addEventListener('click', () => {
    if (offset <= 0) return;
    offset = Math.max(0, offset - PAGE_SIZE);
    load().catch((err) => showToast(err.message, true));
  });

  els.nextBtn.addEventListener('click', () => {
    if (offset + PAGE_SIZE >= total) return;
    offset += PAGE_SIZE;
    load().catch((err) => showToast(err.message, true));
  });

  els.dedupBtn.addEventListener('click', async () => {
    const pid = els.personInput.value.trim() || null;
    const ok = await modals.confirmAction({
      title: 'Deduplicate Arrivals',
      message: pid
        ? `Remove redundant arrivals within the absence cooldown for person ${pid}?`
        : 'Remove redundant arrivals within the configured absence cooldown across all people?',
      confirmLabel: 'Deduplicate',
    });
    if (!ok) return;
    try {
      const res = await apiJson('/api/facer/arrivals/deduplicate', {
        method: 'POST',
        body: JSON.stringify(pid ? { person_id: pid } : {}),
      });
      showToast(`Removed ${res.removed ?? 0} duplicate arrival(s).`);
      await load();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  return {
    load,
    setPersonFilter(personId) {
      els.personInput.value = personId || '';
      offset = 0;
    },
  };
}
