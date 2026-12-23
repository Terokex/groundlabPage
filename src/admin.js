import './styles/theme.css';
import { initTheme } from './lib/theme.js';
import { createIconSvg } from './lib/icons.js';
import { detectRoom, renderRoomSwitcher } from './lib/room.js';

const room = detectRoom();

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
  adminHeading: document.getElementById('admin-heading'),
  roomSwitcher: document.getElementById('room-switcher'),
  adminBackLink: document.getElementById('admin-back-link'),
  adminStatsLink: document.getElementById('admin-stats-link'),
  adminFacerLink: document.getElementById('admin-facer-link'),
  annEnabledLabel: document.getElementById('ann-enabled-label'),
  siteNameLabel: document.getElementById('site-name-label'),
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
  excAllDayWrap: document.getElementById('exc-all-day-wrap'),
  excAllDay: document.getElementById('exc-all-day'),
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
    empty.className = 'text-xs text-[var(--muted)] italic py-1';
    empty.textContent = 'No custom exceptions configured yet.';
    els.exceptionsList.appendChild(empty);
    return;
  }

  list.forEach((exc, index) => {
    const row = document.createElement('div');
    row.className =
      'flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface-alt)] text-xs';

    const left = document.createElement('div');
    left.className = 'flex flex-wrap items-center gap-2';

    const dateSpan = document.createElement('span');
    dateSpan.className = 'font-mono font-bold text-[var(--ink)]';
    dateSpan.textContent =
      exc.startDate === exc.endDate ? exc.startDate : `${exc.startDate} → ${exc.endDate}`;
    left.appendChild(dateSpan);

    const typeSpan = document.createElement('span');
    typeSpan.className =
      'px-1.5 py-0.5 rounded-[2px] border font-bold uppercase text-[10px] font-mono ' +
      (exc.type === 'custom'
        ? 'bg-[var(--open-bg)] border-[var(--open-border)] text-[var(--open-ink)]'
        : exc.type === 'tentative'
          ? 'bg-[var(--maybe-bg)] border-[var(--maybe-border)] text-[var(--maybe-ink)]'
          : 'bg-[var(--closed-bg)] border-[var(--closed-border)] text-[var(--closed-ink)]');
    typeSpan.textContent =
      exc.type === 'custom'
        ? `${exc.start}–${exc.end}`
        : exc.type === 'tentative'
          ? `Maybe · ${exc.start}–${exc.end}`
          : exc.allDay === false
            ? `Closed · ${exc.start}–${exc.end}`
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
      'ws-btn px-2 py-0.5 text-xs font-semibold hover:border-[var(--closed-ink)] hover:text-[var(--closed-ink)] cursor-pointer';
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
      'flex items-center justify-between gap-2 px-3 py-2 rounded-[3px] border border-[var(--border)] bg-[var(--surface-alt)]';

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
    startInput.className = 'ws-input px-2 py-1 text-xs font-mono disabled:opacity-45';

    const sep = document.createElement('span');
    sep.className = 'text-xs text-[var(--muted)]';
    sep.textContent = '–';

    const endInput = document.createElement('input');
    endInput.type = 'time';
    endInput.value = day.end;
    endInput.disabled = !day.open;
    endInput.className = 'ws-input px-2 py-1 text-xs font-mono disabled:opacity-45';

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
    input.className = 'ws-input flex-1 px-2.5 py-1 text-xs sm:text-sm';
    input.addEventListener('input', () => {
      offers[idx] = input.value;
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = 'Remove';
    delBtn.className =
      'ws-btn px-2.5 py-1 text-xs font-semibold hover:border-[var(--closed-ink)] hover:text-[var(--closed-ink)] cursor-pointer';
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
    box.className =
      'p-3 rounded-[3px] border border-[var(--border)] bg-[var(--surface-alt)] flex flex-col gap-2.5';

    const top = document.createElement('div');
    top.className = 'flex flex-wrap items-center justify-between gap-2';

    const labelInput = document.createElement('input');
    labelInput.type = 'text';
    labelInput.value = group.label;
    labelInput.maxLength = 60;
    labelInput.className = 'ws-input px-2.5 py-1 text-sm font-bold';
    labelInput.addEventListener('input', () => {
      group.label = labelInput.value;
    });

    const controls = document.createElement('div');
    controls.className = 'flex items-center gap-2';

    const layoutSelect = document.createElement('select');
    layoutSelect.className = 'ws-input px-2 py-1 text-xs';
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
    addBtn.className = 'ws-btn px-2.5 py-1 text-xs font-semibold cursor-pointer';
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
    itemsWrap.className = 'flex flex-col gap-1.5';

    group.items.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className =
        'grid grid-cols-1 md:grid-cols-[1.1fr_0.9fr_1.6fr_0.7fr_auto] gap-1.5 p-2 rounded-[3px] border border-[var(--border)] bg-[var(--surface)] items-center';

      const labelEl = document.createElement('input');
      labelEl.type = 'text';
      labelEl.value = item.label;
      labelEl.placeholder = 'Label';
      labelEl.className = 'ws-input px-2 py-1 text-xs';
      labelEl.addEventListener('input', () => {
        item.label = labelEl.value;
      });

      const metaEl = document.createElement('input');
      metaEl.type = 'text';
      metaEl.value = item.meta || '';
      metaEl.placeholder = 'Subtitle (optional)';
      metaEl.className = 'ws-input px-2 py-1 text-xs';
      metaEl.addEventListener('input', () => {
        item.meta = metaEl.value;
      });

      const urlEl = document.createElement('input');
      urlEl.type = 'text';
      urlEl.value = item.url;
      urlEl.placeholder = 'https://...';
      urlEl.className = 'ws-input px-2 py-1 text-xs font-mono';
      urlEl.addEventListener('input', () => {
        item.url = urlEl.value;
      });

      const iconEl = document.createElement('select');
      iconEl.className = 'ws-input px-2 py-1 text-xs';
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
      upBtn.className = 'ws-btn px-2 py-1 text-xs cursor-pointer';
      upBtn.addEventListener('click', () => {
        moveItem(group.items, idx, -1);
        renderLinkGroups();
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.textContent = '↓';
      downBtn.className = 'ws-btn px-2 py-1 text-xs cursor-pointer';
      downBtn.addEventListener('click', () => {
        moveItem(group.items, idx, 1);
        renderLinkGroups();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = '✕';
      delBtn.className =
        'ws-btn px-2 py-1 text-xs hover:border-[var(--closed-ink)] hover:text-[var(--closed-ink)] cursor-pointer';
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

function createDefaultPrinterConfig() {
  return {
    type: 'none',
    url: '',
    authType: 'digest',
    username: 'maker',
    password: '',
    apiKey: '',
    hasPassword: false,
    hasApiKey: false,
    host: '',
    port: 8883,
    serial: '',
    accessCode: '',
    hasAccessCode: false,
  };
}

async function runPrinterTest(testBtn, testResult, payload, label) {
  testBtn.disabled = true;
  testBtn.textContent = 'Testing...';
  testResult.classList.remove('hidden');
  testResult.style.color = 'var(--muted)';
  testResult.textContent = `Connecting to ${label}...`;

  try {
    const data = await apiJson(`${room.apiBase}/admin/printers/test`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const st = data.status || {};
    if (data.ok) {
      const parts = [`Connected: ${st.state || 'OK'}`];
      if (st.error) parts.push(st.error);
      if (typeof st.progress === 'number') parts.push(`${Math.round(st.progress)}%`);
      if (typeof st.tempNozzle === 'number') parts.push(`Nozzle ${Math.round(st.tempNozzle)}°C`);
      if (typeof st.tempBed === 'number') parts.push(`Bed ${Math.round(st.tempBed)}°C`);
      testResult.style.color = st.tone === 'error' ? 'var(--closed-ink)' : 'var(--open-ink)';
      testResult.textContent = parts.join(' · ');
    } else {
      testResult.style.color = 'var(--closed-ink)';
      testResult.textContent = st.error || 'Printer unreachable';
    }
  } catch (err) {
    testResult.style.color = 'var(--closed-ink)';
    testResult.textContent = err.message;
  } finally {
    testBtn.disabled = false;
    testBtn.textContent = 'Test';
  }
}

function renderCamerasEditor() {
  els.camerasEditor.innerHTML = '';
  stateConfig.cameras.forEach((cam, idx) => {
    const basePrinter = createDefaultPrinterConfig();
    if (cam.printer && typeof cam.printer === 'object') {
      Object.assign(basePrinter, cam.printer);
      if (!['none', 'prusa', 'bambu'].includes(basePrinter.type)) {
        basePrinter.type = basePrinter.url ? 'prusa' : basePrinter.host ? 'bambu' : 'none';
      }
    }
    cam.printer = basePrinter;

    const box = document.createElement('div');
    box.className =
      'flex flex-col gap-2 p-2.5 rounded-[3px] border border-[var(--border)] bg-[var(--surface-alt)]';

    const row = document.createElement('div');
    row.className = 'grid grid-cols-1 md:grid-cols-[1fr_2fr_auto] gap-2 items-center';

    const nameEl = document.createElement('input');
    nameEl.type = 'text';
    nameEl.value = cam.name;
    nameEl.placeholder = 'Printer Name';
    nameEl.className = 'ws-input px-2.5 py-1 text-xs sm:text-sm';
    nameEl.addEventListener('input', () => {
      cam.name = nameEl.value;
    });

    const srcEl = document.createElement('input');
    srcEl.type = 'text';
    srcEl.value = cam.src;
    srcEl.placeholder = '/go2rtc/stream.html?src=...';
    srcEl.className = 'ws-input px-2.5 py-1 text-xs font-mono';
    srcEl.addEventListener('input', () => {
      cam.src = srcEl.value;
    });

    const btns = document.createElement('div');
    btns.className = 'flex items-center gap-1';

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.textContent = '↑';
    upBtn.className = 'ws-btn px-2 py-1 text-xs cursor-pointer';
    upBtn.addEventListener('click', () => {
      moveItem(stateConfig.cameras, idx, -1);
      renderCamerasEditor();
    });

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.textContent = '↓';
    downBtn.className = 'ws-btn px-2 py-1 text-xs cursor-pointer';
    downBtn.addEventListener('click', () => {
      moveItem(stateConfig.cameras, idx, 1);
      renderCamerasEditor();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = 'Remove';
    delBtn.className =
      'ws-btn px-2.5 py-1 text-xs font-semibold hover:border-[var(--closed-ink)] hover:text-[var(--closed-ink)] cursor-pointer';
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
    box.appendChild(row);

    const typeBar = document.createElement('div');
    typeBar.className = 'flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]';

    const typeLabel = document.createElement('span');
    typeLabel.className = 'text-xs font-semibold text-[var(--muted)]';
    typeLabel.textContent = 'Printer Status:';

    const typeSelect = document.createElement('select');
    typeSelect.className = 'ws-input px-2 py-1 text-xs font-semibold';
    for (const [val, label] of [
      ['none', 'None (camera only)'],
      ['prusa', 'Prusa (PrusaLink)'],
      ['bambu', 'Bambu Lab (Local MQTT)'],
    ]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      opt.selected = cam.printer.type === val;
      typeSelect.appendChild(opt);
    }

    typeBar.appendChild(typeLabel);
    typeBar.appendChild(typeSelect);
    box.appendChild(typeBar);

    const printerConfigWrap = document.createElement('div');
    const testResult = document.createElement('div');
    testResult.className = 'hidden text-xs font-mono px-1';

    function renderPrinterConfig() {
      printerConfigWrap.innerHTML = '';
      testResult.classList.add('hidden');
      testResult.textContent = '';

      if (cam.printer.type === 'none') {
        printerConfigWrap.className = 'hidden';
        return;
      }

      if (cam.printer.type === 'prusa') {
        printerConfigWrap.className =
          'grid grid-cols-1 md:grid-cols-[1.4fr_0.8fr_1.4fr_auto] gap-2 items-center';

        const prusaUrlEl = document.createElement('input');
        prusaUrlEl.type = 'text';
        prusaUrlEl.value = cam.printer.url || '';
        prusaUrlEl.placeholder = 'PrusaLink URL (e.g. http://192.168.1.50)';
        prusaUrlEl.className = 'ws-input px-2.5 py-1 text-xs font-mono';
        prusaUrlEl.addEventListener('input', () => {
          cam.printer.url = prusaUrlEl.value;
        });

        const authSelect = document.createElement('select');
        authSelect.className = 'ws-input px-2 py-1 text-xs';
        for (const [val, label] of [
          ['digest', 'Digest Auth'],
          ['apiKey', 'API Key'],
          ['none', 'No Auth'],
        ]) {
          const opt = document.createElement('option');
          opt.value = val;
          opt.textContent = label;
          opt.selected = (cam.printer.authType || 'digest') === val;
          authSelect.appendChild(opt);
        }

        const credsWrap = document.createElement('div');
        credsWrap.className = 'flex items-center gap-1.5 min-w-0';

        function renderCredInputs() {
          credsWrap.innerHTML = '';
          const mode = cam.printer.authType || 'digest';
          if (mode === 'digest') {
            const userEl = document.createElement('input');
            userEl.type = 'text';
            userEl.value = cam.printer.username || 'maker';
            userEl.placeholder = 'Username (maker)';
            userEl.className = 'ws-input w-28 px-2 py-1 text-xs font-mono';
            userEl.addEventListener('input', () => {
              cam.printer.username = userEl.value;
            });

            const passEl = document.createElement('input');
            passEl.type = 'password';
            passEl.value = cam.printer.password || '';
            passEl.placeholder = cam.printer.hasPassword
              ? 'Saved (blank to keep)'
              : 'PrusaLink password';
            passEl.autocomplete = 'new-password';
            passEl.className = 'ws-input flex-1 min-w-0 px-2 py-1 text-xs font-mono';
            passEl.addEventListener('input', () => {
              cam.printer.password = passEl.value;
            });

            credsWrap.appendChild(userEl);
            credsWrap.appendChild(passEl);
          } else if (mode === 'apiKey') {
            const keyEl = document.createElement('input');
            keyEl.type = 'password';
            keyEl.value = cam.printer.apiKey || '';
            keyEl.placeholder = cam.printer.hasApiKey
              ? 'Saved API key (blank to keep)'
              : 'X-Api-Key';
            keyEl.autocomplete = 'new-password';
            keyEl.className = 'ws-input w-full px-2 py-1 text-xs font-mono';
            keyEl.addEventListener('input', () => {
              cam.printer.apiKey = keyEl.value;
            });

            credsWrap.appendChild(keyEl);
          } else {
            const noneLabel = document.createElement('span');
            noneLabel.className = 'text-xs text-[var(--muted)] italic';
            noneLabel.textContent = 'No credentials required';
            credsWrap.appendChild(noneLabel);
          }
        }

        authSelect.addEventListener('change', () => {
          cam.printer.authType = authSelect.value;
          renderCredInputs();
        });
        renderCredInputs();

        const testBtn = document.createElement('button');
        testBtn.type = 'button';
        testBtn.textContent = 'Test';
        testBtn.className = 'ws-btn px-2.5 py-1 text-xs font-semibold cursor-pointer';
        testBtn.addEventListener('click', () => {
          runPrinterTest(
            testBtn,
            testResult,
            {
              cameraId: cam.id,
              type: 'prusa',
              url: cam.printer.url,
              authType: cam.printer.authType,
              username: cam.printer.username,
              password: cam.printer.password,
              apiKey: cam.printer.apiKey,
            },
            'PrusaLink'
          );
        });

        printerConfigWrap.appendChild(prusaUrlEl);
        printerConfigWrap.appendChild(authSelect);
        printerConfigWrap.appendChild(credsWrap);
        printerConfigWrap.appendChild(testBtn);
        return;
      }

      printerConfigWrap.className =
        'grid grid-cols-1 md:grid-cols-[1.2fr_0.5fr_1.1fr_1fr_auto] gap-2 items-center';

      const hostEl = document.createElement('input');
      hostEl.type = 'text';
      hostEl.value = cam.printer.host || '';
      hostEl.placeholder = 'Printer IP / Host (e.g. 192.168.1.60)';
      hostEl.className = 'ws-input px-2.5 py-1 text-xs font-mono';
      hostEl.addEventListener('input', () => {
        cam.printer.host = hostEl.value;
      });

      const portEl = document.createElement('input');
      portEl.type = 'number';
      portEl.min = '1';
      portEl.max = '65535';
      portEl.value = String(cam.printer.port || 8883);
      portEl.placeholder = '8883';
      portEl.className = 'ws-input px-2 py-1 text-xs font-mono';
      portEl.addEventListener('input', () => {
        const parsed = Number(portEl.value);
        cam.printer.port = Number.isInteger(parsed) && parsed > 0 ? parsed : 8883;
      });

      const serialEl = document.createElement('input');
      serialEl.type = 'text';
      serialEl.value = cam.printer.serial || '';
      serialEl.placeholder = 'Serial (e.g. 01P00A...)';
      serialEl.className = 'ws-input px-2.5 py-1 text-xs font-mono';
      serialEl.addEventListener('input', () => {
        cam.printer.serial = serialEl.value;
      });

      const accessEl = document.createElement('input');
      accessEl.type = 'password';
      accessEl.value = cam.printer.accessCode || '';
      accessEl.placeholder = cam.printer.hasAccessCode
        ? 'Saved (blank to keep)'
        : 'LAN Access Code';
      accessEl.autocomplete = 'new-password';
      accessEl.className = 'ws-input px-2.5 py-1 text-xs font-mono';
      accessEl.addEventListener('input', () => {
        cam.printer.accessCode = accessEl.value;
      });

      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.textContent = 'Test';
      testBtn.className = 'ws-btn px-2.5 py-1 text-xs font-semibold cursor-pointer';
      testBtn.addEventListener('click', () => {
        runPrinterTest(
          testBtn,
          testResult,
          {
            cameraId: cam.id,
            type: 'bambu',
            host: cam.printer.host,
            port: cam.printer.port,
            serial: cam.printer.serial,
            accessCode: cam.printer.accessCode,
          },
          'Bambu Lab'
        );
      });

      printerConfigWrap.appendChild(hostEl);
      printerConfigWrap.appendChild(portEl);
      printerConfigWrap.appendChild(serialEl);
      printerConfigWrap.appendChild(accessEl);
      printerConfigWrap.appendChild(testBtn);
    }

    typeSelect.addEventListener('change', () => {
      cam.printer.type = typeSelect.value;
      renderPrinterConfig();
    });
    renderPrinterConfig();

    box.appendChild(printerConfigWrap);
    box.appendChild(testResult);

    els.camerasEditor.appendChild(box);
  });
}

function renderAllEditors() {
  renderLiveStatus();
  els.annEnabled.checked = Boolean(stateConfig.announcement.enabled);
  els.annText.value = stateConfig.announcement.text || '';
  els.autoLvHolidays.checked = stateConfig.autoCloseLatvianHolidays !== false;
  els.siteNameInput.value = stateConfig.site.name || room.label;
  renderExceptions();
  renderWeeklyHours();
  renderOffers();
  renderLinkGroups();
  renderCamerasEditor();
}

async function loadAdminData() {
  const data = await apiJson(`${room.apiBase}/admin/config`);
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
  document.title = `${room.label} Admin`;
  if (els.adminHeading) els.adminHeading.textContent = `${room.label} · Staff Admin`;
  if (els.adminBackLink) {
    els.adminBackLink.href = room.dashboardUrl;
    els.adminBackLink.textContent = `← Back to ${room.label}`;
  }
  if (els.adminStatsLink) els.adminStatsLink.href = room.statsUrl;
  if (els.adminFacerLink && !room.hasFacer) {
    els.adminFacerLink.classList.add('hidden');
  }
  if (els.annEnabledLabel) {
    els.annEnabledLabel.textContent = `Show announcement banner on the ${room.label} page`;
  }
  if (els.siteNameLabel) {
    els.siteNameLabel.textContent = `Lab Name (used in "${room.label} is currently...")`;
  }
  renderRoomSwitcher(els.roomSwitcher, room.id, 'admin');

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
      const data = await apiJson(`${room.apiBase}/admin/override`, {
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

function syncExceptionHourInputs() {
  const type = els.excType.value;
  if (type === 'closed') {
    els.excAllDayWrap.classList.remove('hidden');
    const allDay = els.excAllDay.checked;
    els.excStartTime.disabled = allDay;
    els.excEndTime.disabled = allDay;
  } else {
    els.excAllDayWrap.classList.add('hidden');
    els.excStartTime.disabled = false;
    els.excEndTime.disabled = false;
  }
}

els.excType.addEventListener('change', syncExceptionHourInputs);
els.excAllDay.addEventListener('change', syncExceptionHourInputs);

els.addExceptionBtn.addEventListener('click', () => {
  const startDate = els.excStartDate.value;
  const endDate = els.excEndDate.value || startDate;
  const type = els.excType.value;
  const allDay = type === 'closed' ? els.excAllDay.checked : false;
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
  if (!allDay && start >= end) {
    showToast('End time must be after start time.', true);
    return;
  }

  stateConfig.exceptions.push({
    id: `exc_${Date.now()}`,
    startDate,
    endDate,
    type,
    allDay,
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
    const data = await apiJson(`${room.apiBase}/admin/holidays`, {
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
    printer: createDefaultPrinterConfig(),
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
    stateConfig.site.name = els.siteNameInput.value.trim() || room.label;
    stateConfig.site.offers = stateConfig.site.offers.map((s) => s.trim()).filter(Boolean);

    const data = await apiJson(`${room.apiBase}/admin/config`, {
      method: 'PUT',
      body: JSON.stringify({ config: stateConfig }),
    });
    stateConfig = data.config;
    stateStatus = data.status;
    renderAllEditors();
    showToast(`All ${room.label} settings saved.`);
  } catch (err) {
    showToast(err.message, true);
  }
});

bootstrap();
