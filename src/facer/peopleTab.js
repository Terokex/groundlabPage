import {
  apiJson,
  createLabelBadge,
  createThumbElement,
  formatDateTime,
  formatNumber,
} from './api.js';

export function createPeopleTab({ modals, getTimezone, showToast, onDataChanged }) {
  const PAGE_SIZE = 24;
  let filter = 'all';
  let search = '';
  let sort = 'last_seen_desc';
  let offset = 0;
  let total = 0;
  let currentItems = [];
  const selectedMap = new Map();
  let searchTimer = null;
  let duplicatesOpen = false;

  const els = {
    filterGroup: document.getElementById('people-filter-group'),
    searchInput: document.getElementById('people-search-input'),
    sortSelect: document.getElementById('people-sort-select'),
    countMeta: document.getElementById('people-count-meta'),
    dupToggleBtn: document.getElementById('people-duplicates-toggle'),
    dupPanel: document.getElementById('people-duplicates-panel'),
    dupSummary: document.getElementById('duplicates-summary'),
    dupThresh: document.getElementById('duplicates-threshold'),
    dupThreshVal: document.getElementById('duplicates-threshold-val'),
    dupUnlabeledOnly: document.getElementById('duplicates-unlabeled-only'),
    dupScanBtn: document.getElementById('duplicates-scan-btn'),
    dupList: document.getElementById('duplicates-list'),
    batchBar: document.getElementById('people-batch-bar'),
    selectedCount: document.getElementById('people-selected-count'),
    selectAllBtn: document.getElementById('people-select-all-btn'),
    clearSelBtn: document.getElementById('people-clear-selection-btn'),
    batchMergeBtn: document.getElementById('people-batch-merge-btn'),
    batchDeleteBtn: document.getElementById('people-batch-delete-btn'),
    grid: document.getElementById('people-grid'),
    prevBtn: document.getElementById('people-prev-btn'),
    nextBtn: document.getElementById('people-next-btn'),
    pageInfo: document.getElementById('people-page-info'),
  };

  function updateFilterButtons() {
    for (const btn of els.filterGroup.querySelectorAll('button[data-filter]')) {
      const active = btn.dataset.filter === filter;
      btn.classList.toggle('ws-btn-primary', active);
      btn.classList.toggle('ws-btn', !active);
    }
  }

  function updateBatchBar() {
    const count = selectedMap.size;
    if (count === 0) {
      els.batchBar.classList.add('hidden');
      return;
    }
    els.batchBar.classList.remove('hidden');
    els.selectedCount.textContent = `${count} selected`;
    els.batchMergeBtn.textContent = count === 1 ? 'Merge Into...' : `Merge ${count} Selected...`;
  }

  function clearSelection() {
    selectedMap.clear();
    updateBatchBar();
    for (const cb of els.grid.querySelectorAll('input[data-person-select]')) {
      cb.checked = false;
    }
  }

  function renderGrid() {
    const tz = getTimezone();
    if (currentItems.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'col-span-full ws-panel py-12 text-center text-xs font-mono text-[var(--muted)]';
      empty.textContent = 'No people match the current filters.';
      els.grid.replaceChildren(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const person of currentItems) {
      const card = document.createElement('article');
      card.className = 'ws-panel p-3 flex flex-col gap-2.5';

      // Top row: checkbox + thumbnail + label/meta
      const top = document.createElement('div');
      top.className = 'flex items-start gap-2.5';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.dataset.personSelect = person.id;
      cb.checked = selectedMap.has(person.id);
      cb.className = 'mt-1 w-4 h-4 accent-[var(--accent)] cursor-pointer shrink-0';
      cb.setAttribute('aria-label', `Select ${person.label}`);
      cb.addEventListener('change', () => {
        if (cb.checked) selectedMap.set(person.id, person);
        else selectedMap.delete(person.id);
        updateBatchBar();
      });

      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'cursor-pointer shrink-0';
      thumbBtn.appendChild(createThumbElement(person.thumbnail_path, person.label, 'w-14 h-14'));
      thumbBtn.addEventListener('click', () => modals.openPersonModal(person.id));

      const info = document.createElement('div');
      info.className = 'min-w-0 flex-1';

      const titleRow = document.createElement('div');
      titleRow.className = 'flex items-center justify-between gap-1.5';
      const nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'font-bold text-sm truncate hover:text-[var(--accent)] text-left cursor-pointer';
      nameBtn.textContent = person.label || 'student';
      nameBtn.addEventListener('click', () => modals.openPersonModal(person.id));
      titleRow.append(nameBtn, createLabelBadge(person));

      const statsLine = document.createElement('div');
      statsLine.className = 'text-[11px] font-mono text-[var(--muted)] mt-0.5';
      statsLine.textContent = `${person.arrival_count ?? 0} arrivals · ${person.encoding_count ?? 0} enc`;

      const seenLine = document.createElement('div');
      seenLine.className = 'text-[10px] font-mono text-[var(--muted)] truncate';
      seenLine.textContent = `Seen: ${formatDateTime(person.last_seen_at, tz)}`;

      info.append(titleRow, statsLine, seenLine);
      top.append(cb, thumbBtn, info);

      // Inline quick-rename form
      const renameForm = document.createElement('form');
      renameForm.className = 'flex items-center gap-1.5';
      const renameInput = document.createElement('input');
      renameInput.type = 'text';
      renameInput.value = person.is_labeled ? person.label || '' : '';
      renameInput.placeholder = 'Assign name...';
      renameInput.className = 'ws-input px-2 py-1 text-xs flex-1 min-w-0';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'submit';
      saveBtn.className = 'ws-btn px-2 py-1 text-[11px] font-semibold cursor-pointer shrink-0';
      saveBtn.textContent = 'Save';
      renameForm.append(renameInput, saveBtn);

      renameForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        saveBtn.disabled = true;
        try {
          await apiJson(`/api/facer/people/${encodeURIComponent(person.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ label: renameInput.value.trim() }),
          });
          showToast('Label updated.');
          await load();
          if (onDataChanged) onDataChanged();
        } catch (err) {
          showToast(err.message, true);
        } finally {
          saveBtn.disabled = false;
        }
      });

      // Card footer actions
      const footer = document.createElement('div');
      footer.className = 'flex items-center justify-between gap-1.5 pt-1 border-t border-[var(--border)]';

      const detailBtn = document.createElement('button');
      detailBtn.type = 'button';
      detailBtn.className = 'ws-btn px-2 py-0.5 text-[11px] font-semibold cursor-pointer';
      detailBtn.textContent = 'Details';
      detailBtn.addEventListener('click', () => modals.openPersonModal(person.id));

      const rightBtns = document.createElement('div');
      rightBtns.className = 'flex items-center gap-1';

      const mergeBtn = document.createElement('button');
      mergeBtn.type = 'button';
      mergeBtn.className = 'ws-btn px-2 py-0.5 text-[11px] font-semibold cursor-pointer';
      mergeBtn.textContent = 'Merge';
      mergeBtn.addEventListener('click', () => modals.openMergeModal([person]));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ws-btn px-2 py-0.5 text-[11px] font-semibold text-[var(--closed-ink)] border-[var(--closed-border)] cursor-pointer';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        const ok = await modals.confirmAction({
          title: 'Delete Person',
          message: `Delete "${person.label}" (${person.id}) and all their encodings and arrivals?`,
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!ok) return;
        try {
          await apiJson(`/api/facer/people/${encodeURIComponent(person.id)}`, { method: 'DELETE' });
          selectedMap.delete(person.id);
          updateBatchBar();
          showToast('Person deleted.');
          await load();
          if (onDataChanged) onDataChanged();
        } catch (err) {
          showToast(err.message, true);
        }
      });

      rightBtns.append(mergeBtn, delBtn);
      footer.append(detailBtn, rightBtns);

      card.append(top, renameForm, footer);
      frag.appendChild(card);
    }

    els.grid.replaceChildren(frag);
  }

  function renderPagination() {
    const start = total === 0 ? 0 : offset + 1;
    const end = Math.min(total, offset + currentItems.length);
    els.pageInfo.textContent = `Showing ${start}–${end} of ${formatNumber(total)}`;
    els.countMeta.textContent = `${formatNumber(total)} people`;
    els.prevBtn.disabled = offset <= 0;
    els.nextBtn.disabled = offset + PAGE_SIZE >= total;
  }

  async function load() {
    const params = new URLSearchParams({
      sort,
      limit: String(PAGE_SIZE),
      offset: String(offset),
    });
    if (filter === 'labeled') params.set('labeled', 'true');
    else if (filter === 'unlabeled') params.set('unlabeled', 'true');
    if (search.trim()) params.set('search', search.trim());

    const res = await apiJson(`/api/facer/people?${params.toString()}`);
    currentItems = Array.isArray(res.items) ? res.items : [];
    total = typeof res.total === 'number' ? res.total : currentItems.length;
    renderGrid();
    renderPagination();
    updateBatchBar();
    return res;
  }

  async function scanDuplicates() {
    els.dupScanBtn.disabled = true;
    els.dupSummary.textContent = 'Scanning encodings...';
    try {
      const threshold = Number(els.dupThresh.value) || 0.34;
      const unlabeledOnly = Boolean(els.dupUnlabeledOnly.checked);
      const res = await apiJson(
        `/api/facer/people/duplicates?threshold=${threshold}&limit=40&unlabeled_only=${unlabeledOnly}`
      );
      const pairs = Array.isArray(res.pairs) ? res.pairs : [];
      els.dupSummary.textContent = `${pairs.length} candidate pair(s) (≥ ${threshold.toFixed(2)})`;

      if (pairs.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'py-4 text-center text-xs font-mono text-[var(--muted)]';
        empty.textContent = 'No duplicate candidates found at this similarity threshold.';
        els.dupList.replaceChildren(empty);
        return;
      }

      const frag = document.createDocumentFragment();
      for (const pair of pairs) {
        let src = pair.source;
        let dst = pair.target;

        const row = document.createElement('div');
        row.className = 'ws-panel p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs';

        const pairInfo = document.createElement('div');
        pairInfo.className = 'flex flex-wrap items-center gap-2 min-w-0';

        const makeChip = (p, roleLabel) => {
          const wrap = document.createElement('button');
          wrap.type = 'button';
          wrap.className = 'inline-flex items-center gap-2 px-2 py-1 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] hover:border-[var(--accent)] cursor-pointer text-left';
          wrap.appendChild(createThumbElement(p.thumbnail_path, p.label, 'w-8 h-8'));
          const txt = document.createElement('div');
          txt.className = 'min-w-0';
          const line1 = document.createElement('div');
          line1.className = 'font-bold truncate max-w-[140px]';
          line1.textContent = p.label || 'student';
          const line2 = document.createElement('div');
          line2.className = 'text-[10px] font-mono text-[var(--muted)]';
          line2.textContent = `${roleLabel} · ${p.arrival_count ?? 0} arr`;
          txt.append(line1, line2);
          wrap.appendChild(txt);
          wrap.addEventListener('click', () => modals.openPersonModal(p.id));
          return wrap;
        };

        const arrow = document.createElement('span');
        arrow.className = 'font-mono font-bold text-[var(--accent)]';
        arrow.textContent = '→';

        const simBadge = document.createElement('span');
        simBadge.className = 'px-1.5 py-0.5 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] font-mono text-[11px] font-bold';
        simBadge.textContent = `sim ${(pair.similarity * 100).toFixed(1)}%`;

        const renderChips = () => {
          pairInfo.replaceChildren(
            makeChip(src, 'Source'),
            arrow,
            makeChip(dst, 'Target'),
            simBadge
          );
        };
        renderChips();

        const actions = document.createElement('div');
        actions.className = 'flex items-center gap-1.5 shrink-0';

        const swapBtn = document.createElement('button');
        swapBtn.type = 'button';
        swapBtn.className = 'ws-btn px-2 py-1 text-[11px] font-semibold cursor-pointer';
        swapBtn.textContent = 'Swap';
        swapBtn.addEventListener('click', () => {
          const tmp = src;
          src = dst;
          dst = tmp;
          renderChips();
        });

        const mergeBtn = document.createElement('button');
        mergeBtn.type = 'button';
        mergeBtn.className = 'ws-btn-primary px-2.5 py-1 text-[11px] font-bold cursor-pointer';
        mergeBtn.textContent = 'Merge';
        mergeBtn.addEventListener('click', async () => {
          mergeBtn.disabled = true;
          try {
            await apiJson('/api/facer/people/merge', {
              method: 'POST',
              body: JSON.stringify({ source_id: src.id, target_id: dst.id }),
            });
            showToast(`Merged "${src.label}" into "${dst.label}".`);
            row.remove();
            await load();
            if (onDataChanged) onDataChanged();
          } catch (err) {
            showToast(err.message, true);
            mergeBtn.disabled = false;
          }
        });

        actions.append(swapBtn, mergeBtn);
        row.append(pairInfo, actions);
        frag.appendChild(row);
      }

      els.dupList.replaceChildren(frag);
    } catch (err) {
      els.dupSummary.textContent = err.message;
      showToast(err.message, true);
    } finally {
      els.dupScanBtn.disabled = false;
    }
  }

  els.filterGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-filter]');
    if (!btn || btn.dataset.filter === filter) return;
    filter = btn.dataset.filter;
    offset = 0;
    updateFilterButtons();
    load().catch((err) => showToast(err.message, true));
  });

  els.searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      search = els.searchInput.value;
      offset = 0;
      load().catch((err) => showToast(err.message, true));
    }, 220);
  });

  els.sortSelect.addEventListener('change', () => {
    sort = els.sortSelect.value;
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

  els.selectAllBtn.addEventListener('click', () => {
    for (const p of currentItems) {
      selectedMap.set(p.id, p);
    }
    renderGrid();
    updateBatchBar();
  });

  els.clearSelBtn.addEventListener('click', clearSelection);

  els.batchMergeBtn.addEventListener('click', () => {
    const list = Array.from(selectedMap.values());
    if (list.length === 0) return;
    modals.openMergeModal(list);
  });

  els.batchDeleteBtn.addEventListener('click', async () => {
    const ids = Array.from(selectedMap.keys());
    if (ids.length === 0) return;
    const ok = await modals.confirmAction({
      title: 'Delete Selected People',
      message: `Permanently delete ${ids.length} selected person record(s) along with all their encodings and arrivals?`,
      confirmLabel: `Delete ${ids.length} People`,
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await apiJson('/api/facer/people/batch-delete', {
        method: 'POST',
        body: JSON.stringify({ person_ids: ids }),
      });
      clearSelection();
      showToast(`Deleted ${res.deleted ? res.deleted.length : ids.length} person(s).`);
      await load();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.dupToggleBtn.addEventListener('click', () => {
    duplicatesOpen = !duplicatesOpen;
    els.dupPanel.classList.toggle('hidden', !duplicatesOpen);
    if (duplicatesOpen && els.dupList.childElementCount === 0) {
      scanDuplicates();
    }
  });

  els.dupThresh.addEventListener('input', () => {
    els.dupThreshVal.textContent = Number(els.dupThresh.value).toFixed(2);
  });

  els.dupScanBtn.addEventListener('click', scanDuplicates);

  updateFilterButtons();

  return {
    load,
    clearSelection,
    setFilter(nextFilter) {
      filter = nextFilter || 'all';
      offset = 0;
      updateFilterButtons();
    },
  };
}
