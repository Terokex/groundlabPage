import './styles/theme.css';
import { initTheme } from './lib/theme.js';
import { createIconSvg } from './lib/icons.js';

const DAY_META = [
  { key: 'mon', label: 'Monday' },
  { key: 'tue', label: 'Tuesday' },
  { key: 'wed', label: 'Wednesday' },
  { key: 'thu', label: 'Thursday' },
  { key: 'fri', label: 'Friday' },
  { key: 'sat', label: 'Saturday' },
  { key: 'sun', label: 'Sunday' },
];

const ICON_OPTIONS = [
  'camera',
  'folder',
  'table',
  'calculator',
  'link',
  'wrench',
  'book',
  'globe',
];

let stateConfig = null;
let stateStatus = null;
let toastTimer = null;

const els = {
  themeToggle: document.getElementById('admin-theme-toggle'),
  themeIcon: document.getElementById('admin-theme-icon'),
  themeText: document.getElementById('admin-theme-text'),
  logoutBtn: document.getElementById('logout-btn'),
  toast: document.getElementById('toast'),
  unconfiguredView: document.getElementById('unconfigured-view'),
  loginView: document.getElementById('login-view'),
  loginForm: document.getElementById('login-form'),
  loginPassword: document.getElementById('login-password'),
  loginError: document.getElementById('login-error'),
  adminView: document.getElementById('admin-view'),
  liveStatusBadge: document.getElementById('live-status-badge'),
  liveStatusMeta: document.getElementById('live-status-meta'),
  overrideReason: document.getElementById('override-reason'),
  overrideUntilEod: document.getElementById('override-until-eod'),
  saveAllBtn: document.getElementById('save-all-btn'),
  annEnabled: document.getElementById('ann-enabled'),
  annText: document.getElementById('ann-text'),
  autoLvHolidays: document.getElementById('auto-lv-holidays'),
  holidayYear: document.getElementById('holiday-year'),
  importHolidaysBtn: document.getElementById('import-holidays-btn'),
  excStartDate: document.getElementById('exc-start-date'),
  excEndDate: document.getElementById('exc-end-date'),
  excType: document.getElementById('exc-type'),
  excStartTime: document.getElementById('exc-start-time'),
  excEndTime: document.getElementById('exc-end-time'),
  excReason: document.getElementById('exc-reason'),
  addExceptionBtn: document.getElementById('add-exception-btn'),
  exceptionsList: document.getElementById('exceptions-list'),
  weeklyHoursList: document.getElementById('weekly-hours-list'),
  siteNameInput: document.getElementById('site-name-input'),
  addOfferBtn: document.getElementById('add-offer-btn'),
  offersEditor: document.getElementById('offers-editor'),
  linkGroupsEditor: document.getElementById('link-groups-editor'),
  addCameraBtn: document.getElementById('add-camera-btn'),
  camerasEditor: document.getElementById('cameras-editor'),
};

function showToast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.style.backgroundColor = isError ? 'var(--closed-bg)' : 'var(--surface)';
  els.toast.style.borderColor = isError ? 'var(--closed-ink)' : 'var(--accent)';
  els.toast.style.color = isError ? 'var(--closed-ink)' : 'var(--ink)';
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3500);
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function renderLiveStatus() {
  if (!stateStatus) return;
  const state = stateStatus.state || (stateStatus.isOpen ? 'open' : 'closed');
  if (state === 'open') {
    els.liveStatusBadge.textContent = 'OPEN NOW';
    els.liveStatusBadge.style.backgroundColor = 'var(--open-bg)';
    els.liveStatusBadge.style.borderColor = 'var(--open-border)';
    els.liveStatusBadge.style.color = 'var(--open-ink)';
  } else if (state === 'tentative') {
    els.liveStatusBadge.textContent = 'MAY BE OPEN';
    els.liveStatusBadge.style.backgroundColor = 'var(--maybe-bg)';
    els.liveStatusBadge.style.borderColor = 'var(--maybe-border)';
    els.liveStatusBadge.style.color = 'var(--maybe-ink)';
  } else {
    els.liveStatusBadge.textContent = 'CLOSED NOW';
    els.liveStatusBadge.style.backgroundColor = 'var(--closed-bg)';
    els.liveStatusBadge.style.borderColor = 'var(--closed-border)';
    els.liveStatusBadge.style.color = 'var(--closed-ink)';
  }

  const sourceLabel =
    stateStatus.source === 'override'
      ? 'Manual override active'
      : stateStatus.source === 'exception'
        ? 'Schedule exception active today'
        : 'Following regular weekly schedule';
  const reasonPart = stateStatus.reason ? ` — ${stateStatus.reason}` : '';
  const todayPart = stateStatus.today
    ? ` (${stateStatus.today.dateStr}, ${stateStatus.today.timeStr} ${stateStatus.timezone})`
    : '';
  els.liveStatusMeta.textContent = `${sourceLabel}${reasonPart}${todayPart}`;

  if (stateConfig && stateConfig.override) {
    els.overrideReason.value = stateConfig.override.reason || '';
  }
}

function renderExceptions() {
  els.exceptionsList.innerHTML = '';
  const list = (stateConfig && stateConfig.exceptions) || [];
  if (list.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'text-xs text-[var(--muted)] italic py-2';
    empty.textContent = 'No exceptions configured yet.';
    els.exceptionsList.appendChild(empty);
    return;
  }

  list.forEach((exc, index) => {
    const row = document.createElement('div');
    row.className =
      'flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] text-xs';

    const left = document.createElement('div');
    left.className = 'flex flex-wrap items-center gap-2';

    const dateSpan = document.createElement('span');
    dateSpan.className = 'font-mono font-bold text-[var(--ink)]';
    dateSpan.textContent =
      exc.startDate === exc.endDate ? exc.startDate : `${exc.startDate} → ${exc.endDate}`;
    left.appendChild(dateSpan);

    const typeSpan = document.createElement('span');
    typeSpan.className =
      'px-2 py-0.5 rounded font-bold uppercase tracking-wider text-[10px] ' +
      (exc.type === 'custom'
        ? 'bg-[var(--open-bg)] text-[var(--open-ink)]'
        : exc.type === 'tentative'
          ? 'bg-[var(--maybe-bg)] text-[var(--maybe-ink)]'
          : 'bg-[var(--closed-bg)] text-[var(--closed-ink)]');
    typeSpan.textContent =
      exc.type === 'custom'
        ? `${exc.start}–${exc.end}`
        : exc.type === 'tentative'
          ? `Maybe · ${exc.start}–${exc.end}`
          : 'Closed';
    left.appendChild(typeSpan);

    if (exc.reason) {
      const reasonSpan = document.createElement('span');
      reasonSpan.className = 'text-[var(--muted)]';
      reasonSpan.textContent = exc.reason;
      left.appendChild(reasonSpan);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className =
      'px-2.5 py-1 rounded border border-[var(--border)] hover:border-[var(--closed-ink)] hover:text-[var(--closed-ink)] font-semibold cursor-pointer';
    delBtn.textContent = 'Remove';
    delBtn.addEventListener('click', () => {
      stateConfig.exceptions.splice(index, 1);
      renderExceptions();
    });

    row.appendChild(left);
    row.appendChild(delBtn);
    els.exceptionsList.appendChild(row);
  });
}

function renderWeeklyHours() {
  els.weeklyHoursList.innerHTML = '';
  for (const { key, label } of DAY_META) {
    const day = stateConfig.weeklyHours[key];
    const row = document.createElement('div');
    row.className =
      'flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--card)]';

    const left = document.createElement('label');
    left.className = 'flex items-center gap-2 text-xs sm:text-sm font-semibold cursor-pointer';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(day.open);
    cb.className = 'w-4 h-4 accent-[var(--accent)]';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = label;
    left.appendChild(cb);
    left.appendChild(nameSpan);

    const right = document.createElement('div');
    right.className = 'flex items-center gap-1.5';
    const startInput = document.createElement('input');
    startInput.type = 'time';
    startInput.value = day.start;
    startInput.disabled = !day.open;
    startInput.className =
      'px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--ink)] disabled:opacity-45';

    const sep = document.createElement('span');
    sep.className = 'text-xs text-[var(--muted)]';
    sep.textContent = '–';

    const endInput = document.createElement('input');
    endInput.type = 'time';
    endInput.value = day.end;
    endInput.disabled = !day.open;
    endInput.className =
      'px-2 py-1 rounded border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--ink)] disabled:opacity-45';

    cb.addEventListener('change', () => {
      day.open = cb.checked;
      startInput.disabled = !day.open;
      endInput.disabled = !day.open;
    });
    startInput.addEventListener('change', () => {
      day.start = startInput.value;
    });
    endInput.addEventListener('change', () => {
      day.end = endInput.value;
    });

    right.appendChild(startInput);
    right.appendChild(sep);
    right.appendChild(endInput);

    row.appendChild(left);
    row.appendChild(right);
    els.weeklyHoursList.appendChild(row);
  }
}

function renderOffers() {
  els.offersEditor.innerHTML = '';
  const offers = stateConfig.site.offers || [];
  offers.forEach((offer, idx) => {
    const row = document.createElement('div');
    row.className = 'flex items-center gap-2';

    const input = document.createElement('input');
    input.type = 'text';
    input.value = offer;
    input.maxLength = 80;
    input.className =
      'flex-1 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] text-xs sm:text-sm text-[var(--ink)]';
    input.addEventListener('input', () => {
      offers[idx] = input.value;
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = 'Remove';
    delBtn.className =
      'px-2.5 py-1.5 rounded border border-[var(--border)] hover:border-[var(--closed-ink)] hover:text-[var(--closed-ink)] text-xs font-semibold cursor-pointer';
    delBtn.addEventListener('click', () => {
      offers.splice(idx, 1);
      renderOffers();
    });

    row.appendChild(input);
    row.appendChild(delBtn);
    els.offersEditor.appendChild(row);
  });
}

function moveItem(arr, index, delta) {
  const target = index + delta;
  if (target < 0 || target >= arr.length) return;
  const [item] = arr.splice(index, 1);
  arr.splice(target, 0, item);
}

function renderLinkGroups() {
  els.linkGroupsEditor.innerHTML = '';
  stateConfig.linkGroups.forEach((group) => {
    const box = document.createElement('div');
    box.className = 'p-4 rounded-lg border border-[var(--border)] bg-[var(--card)] flex flex-col gap-3';

    const top = document.createElement('div');
    top.className = 'flex flex-wrap items-center justify-between gap-2';

    const labelInput = document.createElement('input');
    labelInput.type = 'text';
    labelInput.value = group.label;
    labelInput.maxLength = 60;
    labelInput.className =
      'px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-sm font-bold text-[var(--ink)]';
    labelInput.addEventListener('input', () => {
      group.label = labelInput.value;
    });

    const controls = document.createElement('div');
    controls.className = 'flex items-center gap-2';

    const layoutSelect = document.createElement('select');
    layoutSelect.className =
      'px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--ink)]';
    for (const [val, text] of [
      ['grid', '2-column grid'],
      ['stack', 'Vertical stack'],
    ]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = text;
      opt.selected = group.layout === val;
      layoutSelect.appendChild(opt);
    }
    layoutSelect.addEventListener('change', () => {
      group.layout = layoutSelect.value;
    });

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.textContent = '+ Add Link';
    addBtn.className =
      'px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] text-xs font-semibold cursor-pointer';
    addBtn.addEventListener('click', () => {
      group.items.push({
        id: `link_${Date.now()}`,
        label: 'New Link',
        meta: '',
        url: 'https://',
        icon: 'link',
      });
      renderLinkGroups();
    });

    controls.appendChild(layoutSelect);
    controls.appendChild(addBtn);
    top.appendChild(labelInput);
    top.appendChild(controls);
    box.appendChild(top);

    const itemsWrap = document.createElement('div');
    itemsWrap.className = 'flex flex-col gap-2';

    group.items.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className =
        'grid grid-cols-1 md:grid-cols-[1.1fr_0.9fr_1.6fr_0.7fr_auto] gap-2 p-2.5 rounded border border-[var(--border)] bg-[var(--surface)] items-center';

      const labelEl = document.createElement('input');
      labelEl.type = 'text';
      labelEl.value = item.label;
      labelEl.placeholder = 'Label';
      labelEl.className = 'px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] text-xs text-[var(--ink)]';
      labelEl.addEventListener('input', () => {
        item.label = labelEl.value;
      });

      const metaEl = document.createElement('input');
      metaEl.type = 'text';
      metaEl.value = item.meta || '';
      metaEl.placeholder = 'Subtitle (optional)';
      metaEl.className = 'px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] text-xs text-[var(--ink)]';
      metaEl.addEventListener('input', () => {
        item.meta = metaEl.value;
      });

      const urlEl = document.createElement('input');
      urlEl.type = 'text';
      urlEl.value = item.url;
      urlEl.placeholder = 'https://...';
      urlEl.className = 'px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] text-xs font-mono text-[var(--ink)]';
      urlEl.addEventListener('input', () => {
        item.url = urlEl.value;
      });

      const iconEl = document.createElement('select');
      iconEl.className = 'px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--surface-alt)] text-xs text-[var(--ink)]';
      for (const ic of ICON_OPTIONS) {
        const opt = document.createElement('option');
        opt.value = ic;
        opt.textContent = ic;
        opt.selected = item.icon === ic;
        iconEl.appendChild(opt);
      }
      iconEl.addEventListener('change', () => {
        item.icon = iconEl.value;
      });

      const btns = document.createElement('div');
      btns.className = 'flex items-center gap-1';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.textContent = '↑';
      upBtn.className = 'px-2 py-1 rounded border border-[var(--border)] text-xs cursor-pointer';
      upBtn.addEventListener('click', () => {
        moveItem(group.items, idx, -1);
        renderLinkGroups();
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.textContent = '↓';
      downBtn.className = 'px-2 py-1 rounded border border-[var(--border)] text-xs cursor-pointer';
      downBtn.addEventListener('click', () => {
        moveItem(group.items, idx, 1);
        renderLinkGroups();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = '✕';
      delBtn.className = 'px-2 py-1 rounded border border-[var(--border)] hover:border-[var(--closed-ink)] hover:text-[var(--closed-ink)] text-xs cursor-pointer';
      delBtn.addEventListener('click', () => {
        group.items.splice(idx, 1);
        renderLinkGroups();
      });

      btns.appendChild(upBtn);
      btns.appendChild(downBtn);
      btns.appendChild(delBtn);

      row.appendChild(labelEl);
      row.appendChild(metaEl);
      row.appendChild(urlEl);
      row.appendChild(iconEl);
      row.appendChild(btns);
      itemsWrap.appendChild(row);
    });

    box.appendChild(itemsWrap);
    els.linkGroupsEditor.appendChild(box);
  });
}

function renderCamerasEditor() {
  els.camerasEditor.innerHTML = '';
  stateConfig.cameras.forEach((cam, idx) => {
    const row = document.createElement('div');
    row.className =
      'grid grid-cols-1 md:grid-cols-[1fr_2fr_auto] gap-2 p-3 rounded-lg border border-[var(--border)] bg-[var(--card)] items-center';

    const nameEl = document.createElement('input');
    nameEl.type = 'text';
    nameEl.value = cam.name;
    nameEl.placeholder = 'Printer Name';
    nameEl.className = 'px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-xs sm:text-sm text-[var(--ink)]';
    nameEl.addEventListener('input', () => {
      cam.name = nameEl.value;
    });

    const srcEl = document.createElement('input');
    srcEl.type = 'text';
    srcEl.value = cam.src;
    srcEl.placeholder = '/go2rtc/stream.html?src=...';
    srcEl.className = 'px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-xs font-mono text-[var(--ink)]';
    srcEl.addEventListener('input', () => {
      cam.src = srcEl.value;
    });

    const btns = document.createElement('div');
    btns.className = 'flex items-center gap-1';

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.textContent = '↑';
    upBtn.className = 'px-2 py-1 rounded border border-[var(--border)] text-xs cursor-pointer';
    upBtn.addEventListener('click', () => {
      moveItem(stateConfig.cameras, idx, -1);
      renderCamerasEditor();
    });

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.textContent = '↓';
    downBtn.className = 'px-2 py-1 rounded border border-[var(--border)] text-xs cursor-pointer';
    downBtn.addEventListener('click', () => {
      moveItem(stateConfig.cameras, idx, 1);
      renderCamerasEditor();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = 'Remove';
    delBtn.className = 'px-2.5 py-1 rounded border border-[var(--border)] hover:border-[var(--closed-ink)] hover:text-[var(--closed-ink)] text-xs font-semibold cursor-pointer';
    delBtn.addEventListener('click', () => {
      stateConfig.cameras.splice(idx, 1);
      renderCamerasEditor();
    });

    btns.appendChild(upBtn);
    btns.appendChild(downBtn);
    btns.appendChild(delBtn);

    row.appendChild(nameEl);
    row.appendChild(srcEl);
    row.appendChild(btns);
    els.camerasEditor.appendChild(row);
  });
}

function renderAllEditors() {
  renderLiveStatus();
  els.annEnabled.checked = Boolean(stateConfig.announcement.enabled);
  els.annText.value = stateConfig.announcement.text || '';
  els.autoLvHolidays.checked = stateConfig.autoCloseLatvianHolidays !== false;
  els.siteNameInput.value = stateConfig.site.name || 'Groundlab';
  renderExceptions();
  renderWeeklyHours();
  renderOffers();
  renderLinkGroups();
  renderCamerasEditor();
}

async function loadAdminData() {
  const data = await apiJson('/api/admin/config');
  stateConfig = data.config;
  stateStatus = data.status;

  const yearNow =
    (stateStatus && stateStatus.today && Number(stateStatus.today.dateStr.slice(0, 4))) ||
    new Date().getFullYear();
  els.holidayYear.innerHTML = '';
  for (const yr of [yearNow, yearNow + 1]) {
    const opt = document.createElement('option');
    opt.value = String(yr);
    opt.textContent = String(yr);
    els.holidayYear.appendChild(opt);
  }

  renderAllEditors();
}

function showView(viewName) {
  els.unconfiguredView.classList.add('hidden');
  els.loginView.classList.add('hidden');
  els.adminView.classList.add('hidden');
  els.logoutBtn.classList.add('hidden');

  if (viewName === 'unconfigured') {
    els.unconfiguredView.classList.remove('hidden');
  } else if (viewName === 'login') {
    els.loginView.classList.remove('hidden');
  } else if (viewName === 'admin') {
    els.adminView.classList.remove('hidden');
    els.logoutBtn.classList.remove('hidden');
  }
}

async function bootstrap() {
  initTheme(els.themeToggle, (theme) => {
    els.themeIcon.innerHTML = '';
    els.themeIcon.appendChild(createIconSvg(theme === 'dark' ? 'sun' : 'moon', 'w-3.5 h-3.5'));
    els.themeText.textContent = theme === 'dark' ? 'Light' : 'Dark';
  });

  try {
    const me = await apiJson('/api/auth/me');
    if (!me.configured) {
      showView('unconfigured');
      return;
    }
    if (!me.authenticated) {
      showView('login');
      return;
    }
    await loadAdminData();
    showView('admin');
  } catch (err) {
    showToast(err.message, true);
  }
}

els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.loginError.classList.add('hidden');
  try {
    await apiJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password: els.loginPassword.value }),
    });
    els.loginPassword.value = '';
    await loadAdminData();
    showView('admin');
  } catch (err) {
    els.loginError.textContent = err.message;
    els.loginError.classList.remove('hidden');
  }
});

els.logoutBtn.addEventListener('click', async () => {
  await apiJson('/api/auth/logout', { method: 'POST' });
  stateConfig = null;
  stateStatus = null;
  showView('login');
});

document.querySelectorAll('.override-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const mode = btn.getAttribute('data-override-mode');
    try {
      const data = await apiJson('/api/admin/override', {
        method: 'POST',
        body: JSON.stringify({
          mode,
          reason: els.overrideReason.value,
          untilEndOfDay: els.overrideUntilEod.checked,
        }),
      });
      stateConfig = data.config;
      stateStatus = data.status;
      renderLiveStatus();
      showToast(`Override updated: ${mode.toUpperCase()}`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
});

els.excType.addEventListener('change', () => {
  const needsHours = els.excType.value === 'custom' || els.excType.value === 'tentative';
  els.excStartTime.disabled = !needsHours;
  els.excEndTime.disabled = !needsHours;
});

els.addExceptionBtn.addEventListener('click', () => {
  const startDate = els.excStartDate.value;
  const endDate = els.excEndDate.value || startDate;
  const type = els.excType.value;
  const start = els.excStartTime.value || '14:30';
  const end = els.excEndTime.value || '18:30';
  const reason = els.excReason.value.trim();

  if (!startDate) {
    showToast('Select a start date for the exception.', true);
    return;
  }
  if (endDate < startDate) {
    showToast('End date must be on or after start date.', true);
    return;
  }
  if ((type === 'custom' || type === 'tentative') && start >= end) {
    showToast('End time must be after start time.', true);
    return;
  }

  stateConfig.exceptions.push({
    id: `exc_${Date.now()}`,
    startDate,
    endDate,
    type,
    start,
    end,
    reason,
  });
  stateConfig.exceptions.sort((a, b) => a.startDate.localeCompare(b.startDate));
  els.excStartDate.value = '';
  els.excEndDate.value = '';
  els.excReason.value = '';
  renderExceptions();
  showToast('Exception added (click Save All Changes to persist).');
});

els.importHolidaysBtn.addEventListener('click', async () => {
  try {
    const year = Number(els.holidayYear.value);
    const data = await apiJson('/api/admin/holidays', {
      method: 'POST',
      body: JSON.stringify({ year }),
    });
    stateConfig = data.config;
    stateStatus = data.status;
    renderAllEditors();
    showToast(`Imported ${data.addedCount} Latvian public holiday(s) for ${data.year}.`);
  } catch (err) {
    showToast(err.message, true);
  }
});

els.addOfferBtn.addEventListener('click', () => {
  stateConfig.site.offers.push('New capability');
  renderOffers();
});

els.addCameraBtn.addEventListener('click', () => {
  stateConfig.cameras.push({
    id: `cam_${Date.now()}`,
    name: 'New Printer',
    src: '/go2rtc/stream.html?src=printer&mode=mse&media=video',
  });
  renderCamerasEditor();
});

els.saveAllBtn.addEventListener('click', async () => {
  try {
    stateConfig.announcement = {
      enabled: els.annEnabled.checked,
      text: els.annText.value.trim(),
    };
    stateConfig.autoCloseLatvianHolidays = els.autoLvHolidays.checked;
    stateConfig.site.name = els.siteNameInput.value.trim() || 'Groundlab';
    stateConfig.site.offers = stateConfig.site.offers.map((s) => s.trim()).filter(Boolean);

    const data = await apiJson('/api/admin/config', {
      method: 'PUT',
      body: JSON.stringify({ config: stateConfig }),
    });
    stateConfig = data.config;
    stateStatus = data.status;
    renderAllEditors();
    showToast('All GroundLAB settings saved.');
  } catch (err) {
    showToast(err.message, true);
  }
});

bootstrap();
