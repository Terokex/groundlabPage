import './styles/theme.css';
import { initTheme } from './lib/theme.js';
import { createIconSvg } from './lib/icons.js';
import { detectRoom, renderRoomSwitcher } from './lib/room.js';

const room = detectRoom();
const TWO_COL_CLASSES = [
  'lg:grid-cols-[minmax(0,1fr)_minmax(320px,32vw)]',
  'xl:grid-cols-[minmax(0,1fr)_minmax(380px,480px)]',
];

let currentData = null;
let currentCalendar = null;
let viewedMonthKey = null;
let selectedDateStr = null;
let currentCamerasSignature = '';
let activeModalCameraIndex = -1;
let currentPrinterStatuses = {};
const cameraCardRefs = new Map();

const els = {
  dashboardLayoutGrid: document.getElementById('dashboard-layout-grid'),
  camerasAside: document.getElementById('cameras-aside'),
  roomSwitcher: document.getElementById('room-switcher'),
  navStatsLink: document.getElementById('nav-stats-link'),
  navAdminLink: document.getElementById('nav-admin-link'),
  statusBanner: document.getElementById('status-banner'),
  statusPrefix: document.getElementById('status-prefix'),
  statusHeadline: document.getElementById('status-headline'),
  statusContext: document.getElementById('status-context'),
  regularHoursLine: document.getElementById('regular-hours-line'),
  announcementBanner: document.getElementById('announcement-banner'),
  offersLine: document.getElementById('offers-line'),
  linksContainer: document.getElementById('links-container'),
  calendarMonthLabel: document.getElementById('calendar-month-label'),
  calendarGrid: document.getElementById('calendar-grid'),
  calendarSelectedDetail: document.getElementById('calendar-selected-detail'),
  calPrevBtn: document.getElementById('cal-prev-btn'),
  calTodayBtn: document.getElementById('cal-today-btn'),
  calNextBtn: document.getElementById('cal-next-btn'),
  camerasList: document.getElementById('cameras-list'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  themeToggleIcon: document.getElementById('theme-toggle-icon'),
  themeToggleText: document.getElementById('theme-toggle-text'),
  cameraModal: document.getElementById('camera-modal'),
  cameraModalPanel: document.getElementById('camera-modal-panel'),
  cameraModalTitle: document.getElementById('camera-modal-title'),
  cameraModalBadge: document.getElementById('camera-modal-badge'),
  cameraModalMeta: document.getElementById('camera-modal-meta'),
  cameraModalIframe: document.getElementById('camera-modal-iframe'),
  cameraModalPrev: document.getElementById('camera-modal-prev'),
  cameraModalNext: document.getElementById('camera-modal-next'),
  cameraModalReload: document.getElementById('camera-modal-reload'),
  cameraModalClose: document.getElementById('camera-modal-close'),
};

function isSafeUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function reloadIframe(iframe, baseSrc) {
  if (!iframe || !isSafeUrl(baseSrc)) return;
  try {
    const url = new URL(baseSrc, window.location.origin);
    url.searchParams.set('_r', String(Date.now()));
    iframe.src = baseSrc.startsWith('/') ? url.pathname + url.search + url.hash : url.toString();
  } catch {
    iframe.src = baseSrc;
  }
}

function renderStatus(status, site) {
  const labName = (site && site.name) || room.label;
  const state = status.state || (status.isOpen ? 'open' : 'closed');
  const stateWord =
    state === 'open' ? 'OPEN' : state === 'tentative' ? 'MAY BE OPEN' : 'CLOSED';

  els.statusPrefix.textContent = `${labName} is currently...`;
  els.statusHeadline.textContent = stateWord;
  document.title = `${labName} — ${stateWord}`;

  if (state === 'open') {
    els.statusHeadline.style.color = 'var(--open-ink)';
    els.statusBanner.style.backgroundColor = 'var(--open-bg)';
    els.statusBanner.style.borderColor = 'var(--open-border)';
    els.statusBanner.style.borderTopColor = 'var(--open-ink)';
  } else if (state === 'tentative') {
    els.statusHeadline.style.color = 'var(--maybe-ink)';
    els.statusBanner.style.backgroundColor = 'var(--maybe-bg)';
    els.statusBanner.style.borderColor = 'var(--maybe-border)';
    els.statusBanner.style.borderTopColor = 'var(--maybe-dot)';
  } else {
    els.statusHeadline.style.color = 'var(--closed-ink)';
    els.statusBanner.style.backgroundColor = 'var(--closed-bg)';
    els.statusBanner.style.borderColor = 'var(--closed-border)';
    els.statusBanner.style.borderTopColor = 'var(--closed-ink)';
  }

  let context = '';
  if (status.source === 'override') {
    context = status.reason;
  } else if (status.today) {
    context = status.today.summary || (status.today.open ? `Open ${status.today.start}–${status.today.end}` : 'Closed today');
    const note = status.reason || status.today.reason;
    if (note && !context.includes(note)) {
      context += ` · ${note}`;
    }
  }

  els.statusContext.textContent = context;
  els.regularHoursLine.textContent = `Regular hours: ${status.regularHoursSummary || 'Mon–Fri, 14:30–18:30'}`;

  if (status.announcement && status.announcement.enabled && status.announcement.text) {
    els.announcementBanner.textContent = status.announcement.text;
    els.announcementBanner.classList.remove('hidden');
  } else {
    els.announcementBanner.textContent = '';
    els.announcementBanner.classList.add('hidden');
  }
}

function renderOffers(site) {
  els.offersLine.innerHTML = '';
  const label = document.createElement('span');
  label.className = 'font-bold text-[var(--accent)] mr-1.5';
  label.textContent = 'We offer:';
  els.offersLine.appendChild(label);

  const offers = (site && Array.isArray(site.offers) && site.offers) || [];
  const text = document.createElement('span');
  text.textContent = offers.join(' · ');
  els.offersLine.appendChild(text);
}

function renderLinkGroups(linkGroups) {
  els.linksContainer.innerHTML = '';
  if (!Array.isArray(linkGroups)) return;

  for (const group of linkGroups) {
    if (!group || !Array.isArray(group.items) || group.items.length === 0) continue;

    const section = document.createElement('div');
    section.className = 'ws-panel flex flex-col flex-1 min-h-0 overflow-hidden';

    const heading = document.createElement('h2');
    heading.className = 'ws-panel-head px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-[var(--muted)] shrink-0';
    heading.textContent = group.label || 'Links';
    section.appendChild(heading);

    const list = document.createElement('div');
    list.className = 'p-2 flex flex-col gap-2 overflow-y-auto thin-scroll';

    for (const item of group.items) {
      if (!isSafeUrl(item.url)) continue;
      const anchor = document.createElement('a');
      anchor.href = item.url;
      anchor.className =
        'ws-link-row shrink-0 px-3.5 py-3 flex items-center justify-between gap-3 text-left';

      const left = document.createElement('span');
      left.className = 'flex items-center gap-3 min-w-0';

      const iconSvg = createIconSvg(item.icon || 'link', 'w-5 h-5 text-[var(--accent)] shrink-0');
      left.appendChild(iconSvg);

      const textWrap = document.createElement('span');
      textWrap.className = 'flex items-center gap-2 min-w-0 flex-wrap';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'text-base xl:text-lg font-bold text-[var(--ink)] truncate';
      titleSpan.textContent = item.label;
      textWrap.appendChild(titleSpan);

      if (item.meta) {
        const metaSpan = document.createElement('span');
        metaSpan.className =
          'text-[11px] font-mono px-1.5 py-0.5 bg-[var(--surface-alt)] border border-[var(--border)] rounded-[2px] text-[var(--muted)] shrink-0';
        metaSpan.textContent = item.meta;
        textWrap.appendChild(metaSpan);
      }

      left.appendChild(textWrap);
      anchor.appendChild(left);

      const arrow = document.createElement('span');
      arrow.className = 'text-lg font-mono font-bold text-[var(--muted)] shrink-0';
      arrow.textContent = '→';
      anchor.appendChild(arrow);

      list.appendChild(anchor);
    }

    section.appendChild(list);
    els.linksContainer.appendChild(section);
  }
}

function updateSelectedDayDetail(day) {
  if (!day) {
    els.calendarSelectedDetail.textContent = 'Click any day to inspect hours or notes.';
    return;
  }
  const hours =
    day.summary ||
    (day.tentative
      ? `May be open (${day.start}–${day.end})`
      : day.open
        ? `Open ${day.start}–${day.end}`
        : 'Closed');
  const note = day.reason && !hours.includes(day.reason) ? ` — ${day.reason}` : '';
  const todayTag = day.isToday ? ' [TODAY]' : '';
  els.calendarSelectedDetail.textContent = `${day.dayLabel} ${day.dateStr}${todayTag}: ${hours}${note}`;
}

function applyCalendarGridRows(rowCount) {
  if (window.matchMedia('(min-width: 1024px)').matches) {
    els.calendarGrid.style.gridTemplateRows = `repeat(${rowCount}, minmax(0, 1fr))`;
  } else {
    els.calendarGrid.style.gridTemplateRows = '';
  }
}

function renderCalendar(calendar) {
  if (!calendar) return;
  currentCalendar = calendar;
  viewedMonthKey = calendar.monthKey;
  els.calendarMonthLabel.textContent = calendar.monthLabel;

  const days = calendar.days || [];
  if (!selectedDateStr || !days.some((d) => d.dateStr === selectedDateStr)) {
    const todayInMonth = days.find((d) => d.isToday);
    selectedDateStr = todayInMonth ? todayInMonth.dateStr : (days[0] && days[0].dateStr) || null;
  }

  const totalCells = calendar.firstWeekdayIndex + days.length;
  const rowCount = Math.max(5, Math.ceil(totalCells / 7));
  applyCalendarGridRows(rowCount);

  els.calendarGrid.innerHTML = '';

  for (let i = 0; i < calendar.firstWeekdayIndex; i += 1) {
    const empty = document.createElement('div');
    empty.className = 'border border-transparent bg-[var(--surface-alt)] rounded-[2px] min-h-[44px] lg:min-h-0';
    els.calendarGrid.appendChild(empty);
  }

  let selectedDayObj = null;

  for (const day of days) {
    if (day.dateStr === selectedDateStr) selectedDayObj = day;

    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className =
      'rounded-[2px] border px-1.5 py-1 flex flex-col justify-between text-left cursor-pointer min-h-[44px] lg:min-h-0 overflow-hidden';
    const hoursDesc =
      day.summary ||
      (day.tentative
        ? `May be open (${day.start}–${day.end})`
        : day.open
          ? `${day.start}–${day.end}`
          : 'Closed');
    cell.title = `${day.dayLabel}, ${day.dateStr}: ${hoursDesc}${day.reason && !hoursDesc.includes(day.reason) ? ` — ${day.reason}` : ''}`;

    const isSelected = day.dateStr === selectedDateStr;
    const isRedException = !day.open && !day.tentative && day.isException;
    const isYellow = day.status === 'tentative' || day.tentative;

    if (isRedException) {
      cell.style.borderColor = isSelected ? 'var(--ink)' : 'var(--closed-border)';
      cell.style.backgroundColor = 'var(--closed-bg)';
    } else if (isYellow) {
      cell.style.borderColor = isSelected ? 'var(--ink)' : 'var(--maybe-border)';
      cell.style.backgroundColor = 'var(--maybe-bg)';
    } else if (day.open) {
      cell.style.borderColor = isSelected ? 'var(--ink)' : 'var(--open-border)';
      cell.style.backgroundColor = 'var(--open-bg)';
    } else {
      cell.style.borderColor = isSelected ? 'var(--ink)' : 'var(--border)';
      cell.style.backgroundColor = 'var(--surface-alt)';
    }

    if (day.isToday) {
      cell.style.outline = '2px solid var(--accent)';
      cell.style.outlineOffset = '-1px';
    } else if (isSelected) {
      cell.style.outline = '1px solid var(--ink)';
    }

    if (day.isPast && !day.isToday) {
      cell.style.opacity = '0.7';
    }

    const top = document.createElement('div');
    top.className = 'flex items-center justify-between gap-1 w-full';

    const num = document.createElement('span');
    num.className = 'text-xs sm:text-sm font-bold leading-none';
    num.style.color = day.isToday ? 'var(--accent)' : 'var(--ink)';
    num.textContent = String(day.day);
    top.appendChild(num);

    if (day.isToday) {
      const todayBadge = document.createElement('span');
      todayBadge.className = 'text-[9px] font-mono font-bold uppercase text-[var(--accent)]';
      todayBadge.textContent = 'NOW';
      top.appendChild(todayBadge);
    }

    const bottom = document.createElement('span');
    bottom.className = 'text-[10px] font-mono leading-none truncate w-full';
    bottom.style.color = isRedException
      ? 'var(--closed-ink)'
      : isYellow
        ? 'var(--maybe-ink)'
        : day.open
          ? 'var(--open-ink)'
          : 'var(--muted)';
    bottom.textContent = isYellow
      ? day.open
        ? 'Open/Maybe'
        : 'Maybe'
      : day.open
        ? day.openSegmentCount > 1
          ? 'Partial'
          : `${day.start.slice(0, 5)}–${day.end.slice(0, 5)}`
        : day.isHoliday
          ? 'Holiday'
          : 'Closed';

    cell.appendChild(top);
    cell.appendChild(bottom);

    cell.addEventListener('click', () => {
      selectedDateStr = day.dateStr;
      renderCalendar(currentCalendar);
    });

    els.calendarGrid.appendChild(cell);
  }

  updateSelectedDayDetail(selectedDayObj);
}

function stepMonthKey(monthKey, delta) {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

async function loadMonth(monthKey) {
  try {
    const query = monthKey ? `?month=${encodeURIComponent(monthKey)}` : '';
    const res = await fetch(`${room.apiBase}/calendar${query}`, { cache: 'no-store' });
    if (!res.ok) {
      els.calendarSelectedDetail.textContent =
        'Could not load calendar — check that the backend server is up to date.';
      return;
    }
    const cal = await res.json();
    renderCalendar(cal);
  } catch (err) {
    console.error('Failed to load month calendar:', err);
    els.calendarSelectedDetail.textContent =
      'Could not load calendar — check that the backend server is up to date.';
  }
}

function formatRemainingTime(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '';
  if (sec < 60) return '<1m';
  const totalMin = Math.round(sec / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

function formatBadgeText(st) {
  if (!st || !st.configured || !st.state) return '';
  let text = st.state;
  if (st.state === 'PRINTING' || st.state === 'PAUSED') {
    if (typeof st.progress === 'number') {
      text += ` ${Math.round(st.progress)}%`;
    }
    if (st.state === 'PRINTING' && typeof st.timeRemainingSec === 'number') {
      const rem = formatRemainingTime(st.timeRemainingSec);
      if (rem) text += ` · ${rem}`;
    }
  }
  return text;
}

function formatTempPair(actual, target) {
  if (typeof actual !== 'number' || !Number.isFinite(actual)) return null;
  const a = Math.round(actual);
  if (typeof target === 'number' && Number.isFinite(target) && target > 0) {
    return `${a}°/${Math.round(target)}°C`;
  }
  return `${a}°C`;
}

function formatTooltip(st) {
  if (!st || !st.configured) return '';
  if (!st.online) {
    return st.error ? `Offline: ${st.error}` : 'Printer offline';
  }
  const parts = [];
  const badgeText = formatBadgeText(st);
  if (badgeText) parts.push(badgeText);
  if (st.error) parts.push(st.error);
  if (st.jobName) parts.push(st.jobName);
  const noz = formatTempPair(st.tempNozzle, st.targetNozzle);
  if (noz) parts.push(`Nozzle ${noz}`);
  const bed = formatTempPair(st.tempBed, st.targetBed);
  if (bed) parts.push(`Bed ${bed}`);
  return parts.join(' · ');
}

function updateCameraModalStatus() {
  if (activeModalCameraIndex < 0 || els.cameraModal.classList.contains('hidden')) return;
  const cams = (currentData && currentData.cameras) || [];
  const cam = cams[activeModalCameraIndex];
  const st = cam && cam.id ? currentPrinterStatuses[cam.id] : null;

  if (!st || !st.configured || !st.tone) {
    delete els.cameraModalPanel.dataset.printerTone;
    els.cameraModalBadge.textContent = '';
    els.cameraModalBadge.classList.add('hidden');
    els.cameraModalMeta.innerHTML = '';
    els.cameraModalMeta.classList.add('hidden');
    return;
  }

  els.cameraModalPanel.dataset.printerTone = st.tone;
  els.cameraModalBadge.textContent = formatBadgeText(st);
  els.cameraModalBadge.classList.remove('hidden');

  els.cameraModalMeta.innerHTML = '';
  const leftSpan = document.createElement('span');
  leftSpan.className = 'truncate font-semibold';
  if (!st.online) {
    leftSpan.textContent = st.error || 'Printer unreachable';
  } else if (st.error && st.jobName) {
    leftSpan.textContent = `Job: ${st.jobName} · ${st.error}`;
  } else if (st.error) {
    leftSpan.textContent = st.error;
  } else if (st.jobName) {
    leftSpan.textContent = `Job: ${st.jobName}`;
  } else {
    leftSpan.textContent = `Status: ${st.state}`;
  }

  const rightSpan = document.createElement('span');
  rightSpan.className = 'text-[var(--muted)] shrink-0';
  const metaParts = [];
  if (st.online) {
    const noz = formatTempPair(st.tempNozzle, st.targetNozzle);
    if (noz) metaParts.push(`Nozzle ${noz}`);
    const bed = formatTempPair(st.tempBed, st.targetBed);
    if (bed) metaParts.push(`Bed ${bed}`);
    if (typeof st.progress === 'number' && (st.state === 'PRINTING' || st.state === 'PAUSED')) {
      metaParts.push(`${Math.round(st.progress)}%`);
    }
    if (st.state === 'PRINTING' && typeof st.timeRemainingSec === 'number') {
      const rem = formatRemainingTime(st.timeRemainingSec);
      if (rem) metaParts.push(`${rem} left`);
    }
  }
  rightSpan.textContent = metaParts.join(' · ');

  els.cameraModalMeta.appendChild(leftSpan);
  if (metaParts.length > 0) {
    els.cameraModalMeta.appendChild(rightSpan);
  }
  els.cameraModalMeta.classList.remove('hidden');
}

function applyPrinterStatuses(printersMap) {
  currentPrinterStatuses = printersMap && typeof printersMap === 'object' ? printersMap : {};

  for (const [camId, refs] of cameraCardRefs.entries()) {
    const st = currentPrinterStatuses[camId];
    if (!st || !st.configured || !st.tone) {
      delete refs.card.dataset.printerTone;
      refs.badge.textContent = '';
      refs.badge.classList.add('hidden');
      refs.badge.removeAttribute('title');
      refs.card.removeAttribute('title');
      refs.progressWrap.classList.add('hidden');
      refs.progressFill.style.width = '0%';
      continue;
    }

    refs.card.dataset.printerTone = st.tone;
    const badgeText = formatBadgeText(st);
    const tip = formatTooltip(st);
    refs.badge.textContent = badgeText;
    refs.badge.classList.remove('hidden');
    if (tip) {
      refs.badge.title = tip;
      refs.card.title = tip;
    } else {
      refs.badge.removeAttribute('title');
      refs.card.removeAttribute('title');
    }

    const showProgress =
      (st.state === 'PRINTING' || st.state === 'PAUSED') && typeof st.progress === 'number';
    if (showProgress) {
      refs.progressWrap.classList.remove('hidden');
      refs.progressFill.style.width = `${Math.max(0, Math.min(100, st.progress))}%`;
    } else {
      refs.progressWrap.classList.add('hidden');
      refs.progressFill.style.width = '0%';
    }
  }

  updateCameraModalStatus();
}

function renderCamerasIfChanged(cameras) {
  const safeCameras = Array.isArray(cameras)
    ? cameras.filter((cam) => cam && isSafeUrl(cam.src))
    : [];

  if (els.camerasAside && els.dashboardLayoutGrid) {
    if (safeCameras.length === 0) {
      els.camerasAside.classList.add('hidden');
      els.dashboardLayoutGrid.classList.remove(...TWO_COL_CLASSES);
    } else {
      els.camerasAside.classList.remove('hidden');
      els.dashboardLayoutGrid.classList.add(...TWO_COL_CLASSES);
    }
  }

  const signature = JSON.stringify(
    safeCameras.map((cam) => ({ id: cam.id || '', name: cam.name || '', src: cam.src || '' }))
  );

  if (signature === currentCamerasSignature) {
    return;
  }
  currentCamerasSignature = signature;

  cameraCardRefs.clear();
  els.camerasList.innerHTML = '';
  const count = Math.max(1, safeCameras.length);
  if (window.matchMedia('(min-width: 1024px)').matches) {
    els.camerasList.style.gridTemplateRows = `repeat(${count}, minmax(0, 1fr))`;
  } else {
    els.camerasList.style.gridTemplateRows = '';
  }

  safeCameras.forEach((cam, index) => {
    const camId = cam.id || `cam_${index}`;
    const card = document.createElement('div');
    card.className = 'ws-panel camera-card overflow-hidden flex flex-col min-h-0 lg:h-full';

    const header = document.createElement('div');
    header.className =
      'ws-panel-head camera-card-head px-2.5 py-1 flex items-center justify-between gap-2 shrink-0';

    const nameWrap = document.createElement('button');
    nameWrap.type = 'button';
    nameWrap.className =
      'flex items-center gap-1.5 min-w-0 text-left text-xs font-mono font-bold text-[var(--ink)] hover:text-[var(--accent)] cursor-pointer';
    nameWrap.addEventListener('click', () => openCameraModal(index));

    const nameText = document.createElement('span');
    nameText.className = 'truncate';
    nameText.textContent = `CAM ${index + 1} · ${cam.name}`;
    nameWrap.appendChild(nameText);

    header.appendChild(nameWrap);

    const actions = document.createElement('div');
    actions.className = 'flex items-center gap-1 shrink-0';

    const badge = document.createElement('span');
    badge.className = 'camera-status-pill hidden';

    const iframe = document.createElement('iframe');
    iframe.className = 'w-full h-full border-0 block';
    iframe.src = cam.src;
    iframe.title = `${cam.name} live feed`;
    iframe.allow = 'autoplay; fullscreen';

    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className = 'ws-btn px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer';
    reloadBtn.textContent = 'Reload';
    reloadBtn.setAttribute('aria-label', `Reload ${cam.name}`);
    reloadBtn.addEventListener('click', () => reloadIframe(iframe, cam.src));

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'ws-btn px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer';
    expandBtn.textContent = 'Expand';
    expandBtn.setAttribute('aria-label', `Expand ${cam.name}`);
    expandBtn.addEventListener('click', () => openCameraModal(index));

    actions.appendChild(badge);
    actions.appendChild(reloadBtn);
    actions.appendChild(expandBtn);
    header.appendChild(actions);

    const progressWrap = document.createElement('div');
    progressWrap.className = 'camera-progress-track hidden';
    const progressFill = document.createElement('div');
    progressFill.className = 'camera-progress-fill';
    progressWrap.appendChild(progressFill);

    const frameWrap = document.createElement('div');
    frameWrap.className = 'relative bg-black aspect-video lg:aspect-auto lg:flex-1 lg:min-h-0';
    frameWrap.appendChild(iframe);

    card.appendChild(header);
    card.appendChild(progressWrap);
    card.appendChild(frameWrap);
    els.camerasList.appendChild(card);

    cameraCardRefs.set(camId, { card, header, badge, progressWrap, progressFill });
  });

  applyPrinterStatuses(currentPrinterStatuses);
}

function openCameraModal(index) {
  const cams = (currentData && currentData.cameras) || [];
  if (!cams.length) return;
  activeModalCameraIndex = ((index % cams.length) + cams.length) % cams.length;
  const cam = cams[activeModalCameraIndex];
  els.cameraModalTitle.textContent = `CAM ${activeModalCameraIndex + 1} · ${cam.name}`;
  els.cameraModalIframe.src = cam.src;
  els.cameraModal.classList.remove('hidden');
  updateCameraModalStatus();
}

function closeCameraModal() {
  els.cameraModal.classList.add('hidden');
  els.cameraModalIframe.removeAttribute('src');
  delete els.cameraModalPanel.dataset.printerTone;
  els.cameraModalBadge.textContent = '';
  els.cameraModalBadge.classList.add('hidden');
  els.cameraModalMeta.innerHTML = '';
  els.cameraModalMeta.classList.add('hidden');
  activeModalCameraIndex = -1;
}

async function fetchPrinterStatuses() {
  try {
    const res = await fetch(`${room.apiBase}/printers`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.printers) {
      applyPrinterStatuses(data.printers);
    }
  } catch (err) {
    console.error('Failed to refresh printer statuses:', err);
  }
}

async function fetchAndRender() {
  try {
    const res = await fetch(`${room.apiBase}/status`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    currentData = data;
    renderStatus(data.status, data.site);
    renderOffers(data.site);
    renderLinkGroups(data.linkGroups);
    renderCamerasIfChanged(data.cameras);
    if (data.printerStatuses) {
      applyPrinterStatuses(data.printerStatuses);
    }
    fetchPrinterStatuses();

    if (data.calendar && (!viewedMonthKey || viewedMonthKey === data.calendar.monthKey)) {
      renderCalendar(data.calendar);
    } else {
      loadMonth(viewedMonthKey);
    }
  } catch (err) {
    console.error('Failed to refresh GroundLAB status:', err);
  }
}

function setupUi() {
  document.title = room.label;
  els.statusPrefix.textContent = `${room.label} is currently...`;
  if (els.navStatsLink) els.navStatsLink.href = room.statsUrl;
  if (els.navAdminLink) els.navAdminLink.href = room.adminUrl;
  if (els.linksContainer) els.linksContainer.setAttribute('aria-label', `${room.label} links`);
  renderRoomSwitcher(els.roomSwitcher, room.id, 'dashboard');

  initTheme(els.themeToggleBtn, (theme) => {
    els.themeToggleIcon.innerHTML = '';
    els.themeToggleIcon.appendChild(
      createIconSvg(theme === 'dark' ? 'sun' : 'moon', 'w-3 h-3')
    );
    els.themeToggleText.textContent = theme === 'dark' ? 'Light' : 'Dark';
  });

  els.calPrevBtn.addEventListener('click', () => {
    if (viewedMonthKey) loadMonth(stepMonthKey(viewedMonthKey, -1));
  });
  els.calNextBtn.addEventListener('click', () => {
    if (viewedMonthKey) loadMonth(stepMonthKey(viewedMonthKey, 1));
  });
  els.calTodayBtn.addEventListener('click', () => {
    selectedDateStr = null;
    loadMonth(null);
  });

  els.cameraModalClose.addEventListener('click', closeCameraModal);
  els.cameraModal.addEventListener('click', (e) => {
    if (e.target === els.cameraModal) closeCameraModal();
  });
  els.cameraModalPrev.addEventListener('click', () => {
    openCameraModal(activeModalCameraIndex - 1);
  });
  els.cameraModalNext.addEventListener('click', () => {
    openCameraModal(activeModalCameraIndex + 1);
  });
  els.cameraModalReload.addEventListener('click', () => {
    const cams = (currentData && currentData.cameras) || [];
    const cam = cams[activeModalCameraIndex];
    if (cam) reloadIframe(els.cameraModalIframe, cam.src);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeCameraModal();
    }
  });

  window.addEventListener('resize', () => {
    const cams = (currentData && currentData.cameras) || [];
    const count = Math.max(1, cams.length);
    if (window.matchMedia('(min-width: 1024px)').matches) {
      els.camerasList.style.gridTemplateRows = `repeat(${count}, minmax(0, 1fr))`;
    } else {
      els.camerasList.style.gridTemplateRows = '';
    }
    if (currentCalendar) {
      const totalCells = currentCalendar.firstWeekdayIndex + (currentCalendar.days || []).length;
      applyCalendarGridRows(Math.max(5, Math.ceil(totalCells / 7)));
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      fetchAndRender();
    }
  });

  fetchAndRender();
  setInterval(fetchAndRender, 30000);
}

setupUi();
