import {
  apiJson,
  createLabelBadge,
  createThumbElement,
  faceThumbUrl,
  formatDateTime,
  snapshotUrl,
} from './api.js';

export function createModals({ getTimezone, showToast, onDataChanged, onJumpToArrivals }) {
  const personModal = {
    root: document.getElementById('person-modal'),
    thumb: document.getElementById('person-modal-thumb'),
    title: document.getElementById('person-modal-title'),
    idEl: document.getElementById('person-modal-id'),
    mergeBtn: document.getElementById('person-modal-merge-btn'),
    deleteBtn: document.getElementById('person-modal-delete-btn'),
    closeBtn: document.getElementById('person-modal-close'),
    form: document.getElementById('person-modal-form'),
    labelInput: document.getElementById('person-modal-label'),
    notesInput: document.getElementById('person-modal-notes'),
    encCount: document.getElementById('person-modal-enc-count'),
    encodingsGrid: document.getElementById('person-modal-encodings'),
    arrCount: document.getElementById('person-modal-arr-count'),
    viewAllBtn: document.getElementById('person-modal-view-all-arrivals'),
    arrivalsList: document.getElementById('person-modal-arrivals'),
  };

  const mergeModal = {
    root: document.getElementById('merge-modal'),
    title: document.getElementById('merge-modal-title'),
    closeBtn: document.getElementById('merge-modal-close'),
    sourcesWrap: document.getElementById('merge-modal-sources'),
    searchInput: document.getElementById('merge-modal-search'),
    candidatesWrap: document.getElementById('merge-modal-candidates'),
    summaryEl: document.getElementById('merge-modal-summary'),
    confirmBtn: document.getElementById('merge-modal-confirm'),
  };

  const snapModal = {
    root: document.getElementById('snapshot-modal'),
    title: document.getElementById('snapshot-modal-title'),
    meta: document.getElementById('snapshot-modal-meta'),
    prevBtn: document.getElementById('snapshot-modal-prev'),
    nextBtn: document.getElementById('snapshot-modal-next'),
    closeBtn: document.getElementById('snapshot-modal-close'),
    img: document.getElementById('snapshot-modal-img'),
  };

  const confirmModal = {
    root: document.getElementById('confirm-modal'),
    title: document.getElementById('confirm-modal-title'),
    message: document.getElementById('confirm-modal-message'),
    cancelBtn: document.getElementById('confirm-modal-cancel'),
    okBtn: document.getElementById('confirm-modal-ok'),
  };

  let currentPerson = null;
  let confirmResolver = null;
  let snapList = [];
  let snapIndex = 0;

  let mergeState = {
    people: [],
    allCandidates: [],
    selectedTargetId: '',
    searchTimer: null,
  };

  function confirmAction({ title = 'Confirm Action', message, confirmLabel = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
      confirmResolver = resolve;
      confirmModal.title.textContent = title;
      confirmModal.message.textContent = message;
      confirmModal.okBtn.textContent = confirmLabel;
      confirmModal.okBtn.className = danger
        ? 'ws-btn px-3 py-1.5 text-xs font-bold cursor-pointer bg-[var(--closed-bg)] border-[var(--closed-border)] text-[var(--closed-ink)]'
        : 'ws-btn-primary px-3 py-1.5 text-xs font-bold cursor-pointer';
      confirmModal.root.classList.remove('hidden');
    });
  }

  function closeConfirm(result) {
    confirmModal.root.classList.add('hidden');
    if (confirmResolver) {
      const r = confirmResolver;
      confirmResolver = null;
      r(result);
    }
  }

  confirmModal.cancelBtn.addEventListener('click', () => closeConfirm(false));
  confirmModal.okBtn.addEventListener('click', () => closeConfirm(true));
  confirmModal.root.addEventListener('click', (ev) => {
    if (ev.target === confirmModal.root) closeConfirm(false);
  });

  // --- Snapshot Lightbox ---
  function renderSnapshotSlide() {
    const item = snapList[snapIndex];
    if (!item) return;
    const tz = getTimezone();
    snapModal.title.textContent = `${item.label || 'student'} · Snapshot`;
    const conf = typeof item.confidence === 'number' ? `${Math.round(item.confidence * 100)}%` : '—';
    snapModal.meta.textContent = `${formatDateTime(item.arrived_at, tz)} · Conf: ${conf} · Source: ${item.source || '—'} (${snapIndex + 1}/${snapList.length})`;
    snapModal.img.src = snapshotUrl(item.snapshot_path);
    snapModal.prevBtn.disabled = snapList.length <= 1;
    snapModal.nextBtn.disabled = snapList.length <= 1;
  }

  function openSnapshotLightbox(items, startIndex = 0) {
    const valid = (Array.isArray(items) ? items : []).filter((a) => a && a.snapshot_path);
    if (valid.length === 0) {
      showToast('No snapshot available for this arrival.', true);
      return;
    }
    snapList = valid;
    snapIndex = Math.max(0, Math.min(valid.length - 1, startIndex));
    renderSnapshotSlide();
    snapModal.root.classList.remove('hidden');
  }

  function closeSnapshotLightbox() {
    snapModal.root.classList.add('hidden');
    snapModal.img.removeAttribute('src');
  }

  snapModal.prevBtn.addEventListener('click', () => {
    if (snapList.length <= 1) return;
    snapIndex = (snapIndex - 1 + snapList.length) % snapList.length;
    renderSnapshotSlide();
  });
  snapModal.nextBtn.addEventListener('click', () => {
    if (snapList.length <= 1) return;
    snapIndex = (snapIndex + 1) % snapList.length;
    renderSnapshotSlide();
  });
  snapModal.closeBtn.addEventListener('click', closeSnapshotLightbox);
  snapModal.root.addEventListener('click', (ev) => {
    if (ev.target === snapModal.root) closeSnapshotLightbox();
  });

  // --- Person Detail Modal ---
  function renderPersonDetail(person) {
    currentPerson = person;
    const tz = getTimezone();
    const thumbUrl = faceThumbUrl(person.thumbnail_path);
    if (thumbUrl) {
      personModal.thumb.src = thumbUrl;
      personModal.thumb.classList.remove('hidden');
    } else {
      personModal.thumb.classList.add('hidden');
    }

    personModal.title.textContent = person.label || 'student';
    personModal.idEl.textContent = `${person.id} · ${person.arrival_count ?? 0} arrivals · Last seen ${formatDateTime(person.last_seen_at, tz)}`;
    personModal.labelInput.value = person.is_labeled ? person.label || '' : '';
    personModal.notesInput.value = person.notes || '';

    const encodings = Array.isArray(person.encodings) ? person.encodings : [];
    personModal.encCount.textContent = String(encodings.length);
    if (encodings.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'col-span-full text-xs font-mono text-[var(--muted)] py-3';
      empty.textContent = 'No stored face encodings.';
      personModal.encodingsGrid.replaceChildren(empty);
    } else {
      const frag = document.createDocumentFragment();
      for (const enc of encodings) {
        const card = document.createElement('div');
        card.className = 'ws-panel p-1.5 flex flex-col gap-1 text-[10px] font-mono';

        const imgWrap = document.createElement('div');
        imgWrap.className = 'aspect-square bg-[var(--surface-alt)] rounded-[2px] overflow-hidden border border-[var(--border)] flex items-center justify-center';
        const url = faceThumbUrl(enc.thumbnail_path);
        if (url) {
          const img = document.createElement('img');
          img.src = url;
          img.alt = enc.id;
          img.className = 'w-full h-full object-cover';
          imgWrap.appendChild(img);
        } else {
          imgWrap.textContent = 'no img';
        }

        const meta = document.createElement('div');
        meta.className = 'flex items-center justify-between gap-1 text-[var(--muted)]';
        const q = typeof enc.quality_score === 'number' ? enc.quality_score.toFixed(2) : '—';
        meta.textContent = `${enc.embedding_model || 'sface'} · q:${q}`;

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'ws-btn px-1.5 py-0.5 text-[10px] font-semibold text-[var(--closed-ink)] border-[var(--closed-border)] cursor-pointer w-full';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', async () => {
          const ok = await confirmAction({
            title: 'Delete Face Encoding',
            message: `Delete encoding ${enc.id}? If this is the last encoding, future detections will register as a new person.`,
            confirmLabel: 'Delete Encoding',
            danger: true,
          });
          if (!ok) return;
          try {
            await apiJson(`/api/facer/encodings/${encodeURIComponent(enc.id)}`, { method: 'DELETE' });
            showToast('Encoding deleted.');
            await openPersonModal(person.id);
            if (onDataChanged) onDataChanged();
          } catch (err) {
            showToast(err.message, true);
          }
        });

        card.append(imgWrap, meta, delBtn);
        frag.appendChild(card);
      }
      personModal.encodingsGrid.replaceChildren(frag);
    }

    const arrivals = Array.isArray(person.recent_arrivals) ? person.recent_arrivals : [];
    personModal.arrCount.textContent = String(person.arrival_count ?? arrivals.length);
    if (arrivals.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'px-3 py-4 text-center text-xs font-mono text-[var(--muted)]';
      empty.textContent = 'No recent arrivals recorded.';
      personModal.arrivalsList.replaceChildren(empty);
    } else {
      const frag = document.createDocumentFragment();
      arrivals.forEach((arr, idx) => {
        const row = document.createElement('div');
        row.className = 'px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs';

        const left = document.createElement('div');
        left.className = 'flex items-center gap-2 min-w-0';
        const timeEl = document.createElement('span');
        timeEl.className = 'font-mono font-semibold';
        timeEl.textContent = formatDateTime(arr.arrived_at, tz);
        const metaEl = document.createElement('span');
        metaEl.className = 'font-mono text-[11px] text-[var(--muted)]';
        const conf = typeof arr.confidence === 'number' ? `${Math.round(arr.confidence * 100)}%` : '—';
        metaEl.textContent = `conf ${conf} · ${arr.source || 'live'}`;
        left.append(timeEl, metaEl);

        const actions = document.createElement('div');
        actions.className = 'flex items-center gap-1.5 shrink-0';
        if (arr.snapshot_path) {
          const snapBtn = document.createElement('button');
          snapBtn.type = 'button';
          snapBtn.className = 'ws-btn px-2 py-0.5 text-[11px] font-semibold cursor-pointer';
          snapBtn.textContent = 'Snapshot';
          snapBtn.addEventListener('click', () => {
            const withSnaps = arrivals.filter((a) => a.snapshot_path);
            const snapIdx = withSnaps.findIndex((a) => a.id === arr.id);
            openSnapshotLightbox(withSnaps, Math.max(0, snapIdx));
          });
          actions.appendChild(snapBtn);
        }

        const delArrBtn = document.createElement('button');
        delArrBtn.type = 'button';
        delArrBtn.className = 'ws-btn px-2 py-0.5 text-[11px] font-semibold text-[var(--closed-ink)] border-[var(--closed-border)] cursor-pointer';
        delArrBtn.textContent = 'Delete';
        delArrBtn.addEventListener('click', async () => {
          const ok = await confirmAction({
            title: 'Delete Arrival',
            message: `Delete arrival at ${formatDateTime(arr.arrived_at, tz)}?`,
            confirmLabel: 'Delete Arrival',
            danger: true,
          });
          if (!ok) return;
          try {
            await apiJson(`/api/facer/arrivals/${encodeURIComponent(arr.id)}`, { method: 'DELETE' });
            showToast('Arrival deleted.');
            await openPersonModal(person.id);
            if (onDataChanged) onDataChanged();
          } catch (err) {
            showToast(err.message, true);
          }
        });
        actions.appendChild(delArrBtn);

        row.append(left, actions);
        frag.appendChild(row);
      });
      personModal.arrivalsList.replaceChildren(frag);
    }
  }

  async function openPersonModal(personId) {
    if (!personId) return;
    try {
      const person = await apiJson(`/api/facer/people/${encodeURIComponent(personId)}?arrivals_limit=50`);
      renderPersonDetail(person);
      personModal.root.classList.remove('hidden');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function closePersonModal() {
    personModal.root.classList.add('hidden');
    currentPerson = null;
  }

  personModal.closeBtn.addEventListener('click', closePersonModal);
  personModal.root.addEventListener('click', (ev) => {
    if (ev.target === personModal.root) closePersonModal();
  });

  personModal.form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!currentPerson) return;
    try {
      await apiJson(`/api/facer/people/${encodeURIComponent(currentPerson.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          label: personModal.labelInput.value.trim(),
          notes: personModal.notesInput.value,
        }),
      });
      showToast('Person updated.');
      await openPersonModal(currentPerson.id);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  personModal.deleteBtn.addEventListener('click', async () => {
    if (!currentPerson) return;
    const ok = await confirmAction({
      title: 'Delete Person',
      message: `Permanently delete "${currentPerson.label}" (${currentPerson.id}) along with all encodings, thumbnails, and arrival snapshots?`,
      confirmLabel: 'Delete Person',
      danger: true,
    });
    if (!ok) return;
    try {
      await apiJson(`/api/facer/people/${encodeURIComponent(currentPerson.id)}`, { method: 'DELETE' });
      showToast('Person deleted.');
      closePersonModal();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  personModal.mergeBtn.addEventListener('click', () => {
    if (!currentPerson) return;
    const p = currentPerson;
    closePersonModal();
    openMergeModal([p]);
  });

  personModal.viewAllBtn.addEventListener('click', () => {
    if (!currentPerson) return;
    const pid = currentPerson.id;
    closePersonModal();
    if (onJumpToArrivals) onJumpToArrivals(pid);
  });

  // --- Merge Modal ---
  function renderMergeCandidates() {
    const selectedSourceIds = new Set(mergeState.people.map((p) => p.id));
    const list = mergeState.allCandidates;

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'px-3 py-4 text-center text-xs font-mono text-[var(--muted)]';
      empty.textContent = 'No matching people found.';
      mergeModal.candidatesWrap.replaceChildren(empty);
    } else {
      const frag = document.createDocumentFragment();
      for (const cand of list) {
        const row = document.createElement('label');
        const isSelected = mergeState.selectedTargetId === cand.id;
        row.className = `px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-[var(--surface-alt)] ${
          isSelected ? 'bg-[var(--accent-tint)]' : ''
        }`;

        const left = document.createElement('div');
        left.className = 'flex items-center gap-2 min-w-0';

        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'merge-target';
        radio.value = cand.id;
        radio.checked = isSelected;
        radio.className = 'accent-[var(--accent)]';
        radio.addEventListener('change', () => {
          mergeState.selectedTargetId = cand.id;
          renderMergeSummary();
          renderMergeCandidates();
        });

        const thumb = createThumbElement(cand.thumbnail_path, cand.label, 'w-7 h-7');
        const info = document.createElement('div');
        info.className = 'min-w-0';
        const nameLine = document.createElement('div');
        nameLine.className = 'font-bold truncate flex items-center gap-1.5';
        nameLine.textContent = cand.label || 'student';
        if (selectedSourceIds.has(cand.id)) {
          const tag = document.createElement('span');
          tag.className = 'text-[10px] font-mono px-1 rounded-[2px] border border-[var(--accent)] text-[var(--accent)]';
          tag.textContent = 'selected';
          nameLine.appendChild(tag);
        }
        const subLine = document.createElement('div');
        subLine.className = 'text-[10px] font-mono text-[var(--muted)] truncate';
        subLine.textContent = `${cand.id} · ${cand.arrival_count ?? 0} arrivals`;
        info.append(nameLine, subLine);

        left.append(radio, thumb, info);
        row.append(left, createLabelBadge(cand));
        frag.appendChild(row);
      }
      mergeModal.candidatesWrap.replaceChildren(frag);
    }

    renderMergeSummary();
  }

  function renderMergeSummary() {
    const targetId = mergeState.selectedTargetId;
    const sources = mergeState.people.filter((p) => p.id !== targetId);
    const valid = Boolean(targetId) && sources.length > 0;
    mergeModal.confirmBtn.disabled = !valid;
    if (!targetId) {
      mergeModal.summaryEl.textContent = 'Select a target person above.';
    } else if (sources.length === 0) {
      mergeModal.summaryEl.textContent = 'Pick a target different from the source person.';
    } else {
      const targetObj =
        mergeState.allCandidates.find((p) => p.id === targetId) ||
        mergeState.people.find((p) => p.id === targetId);
      const targetName = targetObj ? targetObj.label : targetId;
      mergeModal.summaryEl.textContent = `Merging ${sources.length} source(s) → "${targetName}"`;
    }
  }

  async function searchMergeTargets(query) {
    try {
      const res = await apiJson(
        `/api/facer/people?search=${encodeURIComponent(query || '')}&sort=arrivals_desc&limit=40`
      );
      const fetched = Array.isArray(res.items) ? res.items : [];
      const seen = new Set();
      const combined = [];
      for (const p of [...mergeState.people, ...fetched]) {
        if (p && p.id && !seen.has(p.id)) {
          seen.add(p.id);
          combined.push(p);
        }
      }
      mergeState.allCandidates = combined;
      renderMergeCandidates();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function openMergeModal(selectedPeople) {
    const list = Array.isArray(selectedPeople) ? selectedPeople.filter((p) => p && p.id) : [];
    if (list.length === 0) return;

    // Pick a sensible default target when multiple are selected (labeled > highest arrivals)
    let defaultTarget = '';
    if (list.length > 1) {
      const sorted = [...list].sort((a, b) => {
        if (Boolean(a.is_labeled) !== Boolean(b.is_labeled)) {
          return a.is_labeled ? -1 : 1;
        }
        return (b.arrival_count || 0) - (a.arrival_count || 0);
      });
      defaultTarget = sorted[0].id;
    }

    mergeState = {
      people: list,
      allCandidates: list.slice(),
      selectedTargetId: defaultTarget,
      searchTimer: null,
    };

    mergeModal.title.textContent =
      list.length === 1 ? `Merge "${list[0].label}" into...` : `Merge ${list.length} Selected People`;
    mergeModal.searchInput.value = '';

    const chipsFrag = document.createDocumentFragment();
    for (const p of list) {
      const chip = document.createElement('span');
      chip.className = 'inline-flex items-center gap-1.5 px-2 py-1 rounded-[2px] border border-[var(--border)] bg-[var(--surface-alt)] text-xs font-mono';
      chip.textContent = `${p.label || 'student'} (${p.id.slice(-6)})`;
      chipsFrag.appendChild(chip);
    }
    mergeModal.sourcesWrap.replaceChildren(chipsFrag);

    mergeModal.root.classList.remove('hidden');
    await searchMergeTargets('');
  }

  function closeMergeModal() {
    mergeModal.root.classList.add('hidden');
  }

  mergeModal.closeBtn.addEventListener('click', closeMergeModal);
  mergeModal.root.addEventListener('click', (ev) => {
    if (ev.target === mergeModal.root) closeMergeModal();
  });

  mergeModal.searchInput.addEventListener('input', () => {
    clearTimeout(mergeState.searchTimer);
    mergeState.searchTimer = setTimeout(() => {
      searchMergeTargets(mergeModal.searchInput.value.trim());
    }, 200);
  });

  mergeModal.confirmBtn.addEventListener('click', async () => {
    const targetId = mergeState.selectedTargetId;
    const sourceIds = mergeState.people.map((p) => p.id).filter((id) => id !== targetId);
    if (!targetId || sourceIds.length === 0) return;

    mergeModal.confirmBtn.disabled = true;
    try {
      if (sourceIds.length === 1) {
        await apiJson('/api/facer/people/merge', {
          method: 'POST',
          body: JSON.stringify({ source_id: sourceIds[0], target_id: targetId }),
        });
      } else {
        await apiJson('/api/facer/people/batch-merge', {
          method: 'POST',
          body: JSON.stringify({ source_ids: sourceIds, target_id: targetId }),
        });
      }
      showToast(`Merged ${sourceIds.length} person(s) successfully.`);
      closeMergeModal();
      if (onDataChanged) onDataChanged({ clearSelection: true });
    } catch (err) {
      showToast(err.message, true);
      mergeModal.confirmBtn.disabled = false;
    }
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (!confirmModal.root.classList.contains('hidden')) closeConfirm(false);
      else if (!snapModal.root.classList.contains('hidden')) closeSnapshotLightbox();
      else if (!mergeModal.root.classList.contains('hidden')) closeMergeModal();
      else if (!personModal.root.classList.contains('hidden')) closePersonModal();
    } else if (!snapModal.root.classList.contains('hidden')) {
      if (ev.key === 'ArrowLeft') snapModal.prevBtn.click();
      else if (ev.key === 'ArrowRight') snapModal.nextBtn.click();
    }
  });

  return {
    confirmAction,
    openMergeModal,
    openPersonModal,
    openSnapshotLightbox,
  };
}
