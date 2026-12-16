import { apiJson, formatDateTime, formatNumber } from './api.js';

const CURATED_CONFIG_KEYS = [
  'DOOR_ROI',
  'SFACE_MATCH_THRESHOLD',
  'SFACE_AMBIGUOUS_THRESHOLD',
  'YUNET_SCORE_THRESHOLD',
  'YUNET_HIGH_CONFIDENCE',
  'MIN_FRONTALITY_FOR_NEW_FACE',
  'CONFIRM_FRAMES',
  'ARRIVAL_ABSENCE_SECONDS',
  'DEFAULT_PERSON_LABEL',
  'LOW_LIGHT_ENHANCE',
  'MOTION_FILTER_ENABLED',
  'SNAPSHOT_RETENTION_DAYS',
  'SNAPSHOT_JPEG_QUALITY',
];

export function createSystemTab({ modals, getTimezone, showToast, onDataChanged }) {
  let initialConfig = {};
  let configSpecsByKey = new Map();

  const els = {
    statusBody: document.getElementById('system-status-body'),
    reloadCacheBtn: document.getElementById('system-reload-cache-btn'),
    roiLabel: document.getElementById('system-roi-label'),
    previewRefreshBtn: document.getElementById('system-preview-refresh-btn'),
    previewImg: document.getElementById('system-preview-img'),
    roiOverlay: document.getElementById('system-roi-overlay'),
    previewError: document.getElementById('system-preview-error'),
    dedupBtn: document.getElementById('system-dedup-btn'),
    cleanupBtn: document.getElementById('system-cleanup-btn'),
    configForm: document.getElementById('system-config-form'),
    configFields: document.getElementById('system-config-fields'),
    configStatus: document.getElementById('system-config-status'),
    configSaveBtn: document.getElementById('system-config-save-btn'),
    backfillMeta: document.getElementById('backfill-runs-meta'),
    backfillBody: document.getElementById('backfill-runs-body'),
    segmentsWrap: document.getElementById('backfill-segments-wrap'),
    segmentsTitle: document.getElementById('backfill-segments-title'),
    segmentsClose: document.getElementById('backfill-segments-close'),
    segmentsList: document.getElementById('backfill-segments-list'),
  };

  function renderStatus(statusData) {
    const live = (statusData && statusData.live) || {};
    const stats = (statusData && statusData.stats) || {};
    const rows = [
      ['Live State', live.state || 'unknown'],
      ['Device', live.device || live.active_device || '—'],
      ['Embedding Model', live.embedding_model || 'sface'],
      ['People / Encodings', `${formatNumber(stats.total_people)} / ${formatNumber(stats.total_encodings)}`],
      ['Arrivals / Snapshots', `${formatNumber(stats.total_arrivals)} / ${formatNumber(stats.total_snapshots)}`],
      ['Snapshot Retention', `${statusData?.snapshot_retention_days ?? '—'} days`],
    ];

    const frag = document.createDocumentFragment();
    for (const [k, v] of rows) {
      const box = document.createElement('div');
      box.className = 'p-2 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)]';
      const lbl = document.createElement('div');
      lbl.className = 'text-[10px] uppercase text-[var(--muted)]';
      lbl.textContent = k;
      const val = document.createElement('div');
      val.className = 'font-bold text-[var(--ink)] mt-0.5 truncate';
      val.textContent = String(v);
      box.append(lbl, val);
      frag.appendChild(box);
    }
    els.statusBody.replaceChildren(frag);
  }

  function applyRoiOverlay(roiStr) {
    els.roiLabel.textContent = `DOOR_ROI: ${roiStr || '—'}`;
    if (!roiStr) {
      els.roiOverlay.classList.add('hidden');
      return;
    }
    const parts = String(roiStr)
      .split(',')
      .map((s) => Number(s.trim()));
    if (
      parts.length === 4 &&
      parts.every((n) => Number.isFinite(n)) &&
      parts[0] >= 0 &&
      parts[0] < parts[2] &&
      parts[2] <= 1 &&
      parts[1] >= 0 &&
      parts[1] < parts[3] &&
      parts[3] <= 1
    ) {
      const [x1, y1, x2, y2] = parts;
      els.roiOverlay.style.left = `${(x1 * 100).toFixed(2)}%`;
      els.roiOverlay.style.top = `${(y1 * 100).toFixed(2)}%`;
      els.roiOverlay.style.width = `${((x2 - x1) * 100).toFixed(2)}%`;
      els.roiOverlay.style.height = `${((y2 - y1) * 100).toFixed(2)}%`;
      els.roiOverlay.classList.remove('hidden');
    } else {
      els.roiOverlay.classList.add('hidden');
    }
  }

  function refreshPreviewFrame() {
    els.previewError.classList.add('hidden');
    els.previewImg.classList.remove('hidden');
    els.previewImg.src = `/api/facer/preview-frame?t=${Date.now()}`;
  }

  els.previewImg.addEventListener('error', () => {
    els.previewImg.classList.add('hidden');
    els.roiOverlay.classList.add('hidden');
    els.previewError.classList.remove('hidden');
  });

  function renderConfigForm(configData) {
    const config = (configData && configData.config) || {};
    const specs = Array.isArray(configData && configData.specs) ? configData.specs : [];
    initialConfig = { ...config };
    configSpecsByKey = new Map(specs.map((s) => [s.key, s]));

    applyRoiOverlay(config.DOOR_ROI);

    const frag = document.createDocumentFragment();
    for (const key of CURATED_CONFIG_KEYS) {
      const spec = configSpecsByKey.get(key) || { key, type: 'str', description: '' };
      const val = config[key] !== undefined ? String(config[key]) : String(spec.default ?? '');

      const wrap = document.createElement('label');
      wrap.className = 'flex flex-col gap-1 text-xs';

      const title = document.createElement('span');
      title.className = 'font-mono font-bold text-[11px] text-[var(--ink)]';
      title.textContent = key;

      if (spec.type === 'bool') {
        const select = document.createElement('select');
        select.name = key;
        select.dataset.configKey = key;
        select.className = 'ws-input px-2 py-1 text-xs font-mono';
        for (const optVal of ['true', 'false']) {
          const opt = document.createElement('option');
          opt.value = optVal;
          opt.textContent = optVal;
          if (val.toLowerCase() === optVal) opt.selected = true;
          select.appendChild(opt);
        }
        wrap.append(title, select);
      } else {
        const specType = String(spec.type || '').toLowerCase();
        const isNumeric = ['int', 'integer', 'float', 'number'].includes(specType);
        const input = document.createElement('input');
        input.type = isNumeric ? 'number' : 'text';
        if (isNumeric) {
          input.step = specType === 'float' ? 'any' : '1';
          input.inputMode = 'numeric';
        }
        input.name = key;
        input.dataset.configKey = key;
        input.value = val;
        if (spec.default !== undefined) input.placeholder = String(spec.default);
        input.className = 'ws-input px-2 py-1 text-xs font-mono';
        wrap.append(title, input);
      }

      if (spec.description) {
        const desc = document.createElement('span');
        desc.className = 'text-[10px] text-[var(--muted)] leading-tight';
        desc.textContent = spec.description;
        wrap.appendChild(desc);
      }

      frag.appendChild(wrap);
    }

    els.configFields.replaceChildren(frag);
    els.configStatus.textContent = '';
    updateConfigDirtyState();
  }

  function collectConfigUpdates() {
    const updates = {};
    for (const input of els.configFields.querySelectorAll('[data-config-key]')) {
      const key = input.dataset.configKey;
      const val = input.value.trim();
      const orig = initialConfig[key] !== undefined ? String(initialConfig[key]).trim() : '';
      if (val !== orig) {
        updates[key] = val;
      }
    }
    return updates;
  }

  function updateConfigDirtyState() {
    const changed = Object.keys(collectConfigUpdates()).length;
    if (els.configSaveBtn) els.configSaveBtn.disabled = changed === 0;
    els.configStatus.textContent =
      changed === 0 ? 'No unsaved changes.' : `${changed} unsaved change${changed === 1 ? '' : 's'}.`;
  }

  async function loadSegments(runId, camera) {
    els.segmentsTitle.textContent = `Segments for ${camera || runId}`;
    els.segmentsWrap.classList.remove('hidden');
    els.segmentsList.textContent = 'Loading segments...';
    try {
      const res = await apiJson(
        `/api/facer/backfill/segments?run_id=${encodeURIComponent(runId)}&limit=200`
      );
      const items = Array.isArray(res.items) ? res.items : [];
      if (items.length === 0) {
        els.segmentsList.textContent = 'No segment records found for this run.';
        return;
      }
      const tz = getTimezone();
      const frag = document.createDocumentFragment();
      for (const seg of items) {
        const row = document.createElement('div');
        row.className = 'px-2 py-1 rounded-[2px] border border-[var(--border)] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-2';
        const left = document.createElement('span');
        left.className = 'truncate';
        left.textContent = `${seg.rel_path} (${formatDateTime(seg.segment_start_at, tz)})`;
        const right = document.createElement('span');
        right.className = 'text-[var(--muted)] shrink-0';
        right.textContent = `${seg.status} · ${seg.frames_sampled ?? 0} frames · ${seg.arrivals_logged ?? 0} arrivals`;
        row.append(left, right);
        frag.appendChild(row);
      }
      els.segmentsList.replaceChildren(frag);
    } catch (err) {
      els.segmentsList.textContent = err.message;
    }
  }

  function renderBackfillRuns(runsData) {
    const runs = Array.isArray(runsData && runsData.items) ? runsData.items : [];
    const total = typeof (runsData && runsData.total) === 'number' ? runsData.total : runs.length;
    els.backfillMeta.textContent = `${formatNumber(total)} run(s)`;

    if (runs.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 7;
      td.className = 'px-3 py-8 text-center text-xs font-mono text-[var(--muted)]';
      td.textContent = 'No backfill runs recorded yet.';
      tr.appendChild(td);
      els.backfillBody.replaceChildren(tr);
      return;
    }

    const tz = getTimezone();
    const frag = document.createDocumentFragment();
    for (const run of runs) {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-[var(--surface-alt)]';

      const tdCam = document.createElement('td');
      tdCam.className = 'px-3 py-2 font-mono font-bold';
      tdCam.textContent = run.camera || '—';

      const tdStatus = document.createElement('td');
      tdStatus.className = 'px-3 py-2 font-mono';
      const badge = document.createElement('span');
      const st = run.status || 'unknown';
      badge.className =
        st === 'completed'
          ? 'px-1.5 py-0.5 rounded-[2px] border border-[var(--open-border)] bg-[var(--open-bg)] text-[var(--open-ink)] text-[10px] font-bold'
          : st === 'failed'
            ? 'px-1.5 py-0.5 rounded-[2px] border border-[var(--closed-border)] bg-[var(--closed-bg)] text-[var(--closed-ink)] text-[10px] font-bold'
            : 'px-1.5 py-0.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] text-[var(--muted)] text-[10px] font-bold';
      badge.textContent = st;
      tdStatus.appendChild(badge);

      const tdStart = document.createElement('td');
      tdStart.className = 'px-3 py-2 font-mono whitespace-nowrap';
      tdStart.textContent = formatDateTime(run.started_at, tz);

      const tdSegs = document.createElement('td');
      tdSegs.className = 'px-3 py-2 font-mono';
      tdSegs.textContent = `${run.segments_processed ?? 0}/${run.segments_total ?? 0} (skip ${run.segments_skipped ?? 0}, fail ${run.segments_failed ?? 0})`;

      const tdArr = document.createElement('td');
      tdArr.className = 'px-3 py-2 font-mono';
      tdArr.textContent = String(run.arrivals_logged ?? 0);

      const tdPeople = document.createElement('td');
      tdPeople.className = 'px-3 py-2 font-mono';
      tdPeople.textContent = String(run.people_created ?? 0);

      const tdInspect = document.createElement('td');
      tdInspect.className = 'px-3 py-2 text-right';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ws-btn px-2 py-0.5 text-[11px] font-semibold cursor-pointer';
      btn.textContent = 'Segments';
      btn.addEventListener('click', () => loadSegments(run.id, run.camera));
      tdInspect.appendChild(btn);

      tr.append(tdCam, tdStatus, tdStart, tdSegs, tdArr, tdPeople, tdInspect);
      frag.appendChild(tr);
    }

    els.backfillBody.replaceChildren(frag);
  }

  async function load() {
    refreshPreviewFrame();
    const [statusData, configData, runsData] = await Promise.all([
      apiJson('/api/facer/status'),
      apiJson('/api/facer/config'),
      apiJson('/api/facer/backfill/runs?limit=25'),
    ]);
    renderStatus(statusData);
    renderConfigForm(configData);
    renderBackfillRuns(runsData);
  }

  els.previewRefreshBtn.addEventListener('click', refreshPreviewFrame);

  els.reloadCacheBtn.addEventListener('click', async () => {
    els.reloadCacheBtn.disabled = true;
    try {
      await apiJson('/api/facer/reload-cache', { method: 'POST' });
      showToast('Live face cache reloaded.');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      els.reloadCacheBtn.disabled = false;
    }
  });

  els.configFields.addEventListener('input', updateConfigDirtyState);
  els.configFields.addEventListener('change', updateConfigDirtyState);

  els.configForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const updates = collectConfigUpdates();

    if (Object.keys(updates).length === 0) {
      els.configStatus.textContent = 'No changes to save.';
      return;
    }

    els.configStatus.textContent = 'Saving...';
    if (els.configSaveBtn) els.configSaveBtn.disabled = true;
    try {
      const res = await apiJson('/api/facer/config', {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      const updatedConfig = (res && res.config) || { ...initialConfig, ...updates };
      initialConfig = { ...updatedConfig };
      applyRoiOverlay(updatedConfig.DOOR_ROI);
      updateConfigDirtyState();
      els.configStatus.textContent =
        Object.keys(updates).length === 1
          ? 'Saved 1 setting. No unsaved changes.'
          : `Saved ${Object.keys(updates).length} settings. No unsaved changes.`;
      showToast('Facial Recognition settings saved.');
    } catch (err) {
      els.configStatus.textContent = err.message;
      if (els.configSaveBtn) els.configSaveBtn.disabled = Object.keys(updates).length === 0;
      showToast(err.message, true);
    }
  });

  els.dedupBtn.addEventListener('click', async () => {
    const ok = await modals.confirmAction({
      title: 'Deduplicate Arrivals',
      message: 'Remove redundant arrivals within ARRIVAL_ABSENCE_SECONDS across all people?',
      confirmLabel: 'Deduplicate',
    });
    if (!ok) return;
    try {
      const res = await apiJson('/api/facer/arrivals/deduplicate', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      showToast(`Removed ${res.removed ?? 0} duplicate arrival(s).`);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.cleanupBtn.addEventListener('click', async () => {
    const ok = await modals.confirmAction({
      title: 'Purge Expired Snapshots',
      message: 'Delete arrival snapshot JPEGs older than SNAPSHOT_RETENTION_DAYS? Arrival rows in SQLite are preserved.',
      confirmLabel: 'Purge Snapshots',
    });
    if (!ok) return;
    try {
      const res = await apiJson('/api/facer/snapshots/cleanup', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      showToast(`Deleted ${res.deleted_files ?? 0} expired snapshot file(s).`);
      await load();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.segmentsClose.addEventListener('click', () => {
    els.segmentsWrap.classList.add('hidden');
  });

  return { load };
}
