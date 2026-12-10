import './styles/theme.css';
import { initTheme } from './lib/theme.js';
import { createIconSvg } from './lib/icons.js';

let currentData = null;
let currentCalendar = null;
let viewedMonthKey = null;
let selectedDateStr = null;
let currentCamerasSignature = '';
let activeModalCameraIndex = -1;

const els = {
  statusPrefix: document.getElementById('status-prefix'),
  statusDot: document.getElementById('status-dot'),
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
  cameraModalTitle: document.getElementById('camera-modal-title'),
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
  const labName = (site && site.name) || 'Groundlab';
  const state = status.state || (status.isOpen ? 'open' : 'closed');
  const stateWord =
    state === 'open' ? 'OPEN' : state === 'tentative' ? 'MAY BE OPEN' : 'CLOSED';

  els.statusPrefix.textContent = `${labName} is currently...`;
  els.statusHeadline.textContent = stateWord;
  document.title = `${labName} — ${stateWord}`;

  if (state === 'open') {
    els.statusHeadline.style.color = 'var(--open-ink)';
    els.statusDot.style.backgroundColor = 'var(--open-ink)';
    els.statusDot.classList.add('status-dot-live');
  } else if (state === 'tentative') {
    els.statusHeadline.style.color = 'var(--maybe-ink)';
    els.statusDot.style.backgroundColor = 'var(--maybe-dot)';
    els.statusDot.classList.add('status-dot-live');
  } else {
    els.statusHeadline.style.color = 'var(--closed-ink)';
    els.statusDot.style.backgroundColor = 'var(--closed-ink)';
    els.statusDot.classList.remove('status-dot-live');
  }

  let context = '';
  if (status.source === 'override') {
    context = status.reason;
  } else if (status.today) {
    if (status.today.status === 'tentative') {
      context =
        state === 'tentative'
          ? `Uncertain ${status.today.start}–${status.today.end}`
          : `Tentative today ${status.today.start}–${status.today.end}`;
      if (status.today.reason) context += ` · ${status.today.reason}`;
    } else if (status.today.open) {
      context = `Today ${status.today.start}–${status.today.end}`;
      if (status.today.reason) context += ` · ${status.today.reason}`;
    } else {
      context = status.today.reason ? status.today.reason : 'Closed today';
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
    const heading = document.createElement('h2');
    heading.className = 'text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--muted)] mb-1';
    heading.textContent = group.label || 'Links';
    section.appendChild(heading);

    const list = document.createElement('div');
    list.className =
      group.layout === 'grid'
        ? 'grid grid-cols-1 sm:grid-cols-2 gap-1.5'
        : 'flex flex-col gap-1.5';

    for (const item of group.items) {
      if (!isSafeUrl(item.url)) continue;
      const anchor = document.createElement('a');
      anchor.href = item.url;
      anchor.className =
        'rtu-card group rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2 text-left';

      const left = document.createElement('span');
      left.className = 'flex items-center gap-2 min-w-0';

      const iconWrap = document.createElement('span');
      iconWrap.className =
        'w-6 h-6 rounded bg-[var(--accent-tint)] text-[var(--accent)] flex items-center justify-center shrink-0';
      iconWrap.appendChild(createIconSvg(item.icon || 'link', 'w-3.5 h-3.5'));
      left.appendChild(iconWrap);

      const textWrap = document.createElement('span');
      textWrap.className = 'flex items-baseline gap-1.5 min-w-0 truncate';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'text-xs sm:text-[13px] font-semibold text-[var(--ink)] truncate';
      titleSpan.textContent = item.label;
      textWrap.appendChild(titleSpan);

      if (item.meta) {
        const metaSpan = document.createElement('span');
        metaSpan.className = 'text-[10px] font-medium text-[var(--muted)] truncate shrink-0';
        metaSpan.textContent = `· ${item.meta}`;
        textWrap.appendChild(metaSpan);
      }

      left.appendChild(textWrap);
      anchor.appendChild(left);

      const arrow = document.createElement('span');
      arrow.className =
        'text-xs font-bold text-[var(--muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition-all shrink-0';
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
    els.calendarSelectedDetail.textContent = 'Click any day to see hours or exception details.';
    return;
  }
  const hours = day.tentative
    ? `May be open (${day.start}–${day.end})`
    : day.open
      ? `Open ${day.start}–${day.end}`
      : 'Closed';
  const note = day.reason ? ` — ${day.reason}` : '';
  const todayTag = day.isToday ? ' (Today)' : '';
  els.calendarSelectedDetail.textContent = `${day.dayLabel}, ${day.dateStr}${todayTag}: ${hours}${note}`;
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
    empty.className = 'rounded bg-[var(--surface-alt)]/40 min-h-[38px] lg:min-h-0';
    els.calendarGrid.appendChild(empty);
  }

  let selectedDayObj = null;

  for (const day of days) {
    if (day.dateStr === selectedDateStr) selectedDayObj = day;

    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className =
      'rounded border px-1 py-0.5 flex flex-col justify-between text-left transition-colors cursor-pointer min-h-[38px] lg:min-h-0 overflow-hidden';
    const hoursDesc = day.tentative
      ? `May be open (${day.start}–${day.end})`
      : day.open
        ? `${day.start}–${day.end}`
        : 'Closed';
    cell.title = `${day.dayLabel}, ${day.dateStr}: ${hoursDesc}${day.reason ? ` — ${day.reason}` : ''}`;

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
      cell.style.backgroundColor = 'var(--surface)';
    }

    if (day.isToday) {
      cell.classList.add('ring-2', 'ring-[var(--accent)]');
    } else if (isSelected) {
      cell.classList.add('ring-1', 'ring-[var(--ink)]');
    }

    if (day.isPast && !day.isToday) {
      cell.style.opacity = '0.68';
    }

    const top = document.createElement('div');
    top.className = 'flex items-center justify-between gap-1 w-full';

    const num = document.createElement('span');
    num.className = 'text-[11px] font-bold leading-none';
    num.style.color = day.isToday ? 'var(--accent)' : 'var(--ink)';
    num.textContent = String(day.day);
    top.appendChild(num);

    const dot = document.createElement('span');
    dot.className = 'w-1.5 h-1.5 rounded-full shrink-0';
    dot.style.backgroundColor = isRedException
      ? 'var(--closed-ink)'
      : isYellow
        ? 'var(--maybe-dot)'
        : day.open
          ? day.isException
            ? 'var(--accent)'
            : 'var(--open-ink)'
          : 'var(--border)';
    top.appendChild(dot);

    const bottom = document.createElement('span');
    bottom.className = 'text-[9px] font-mono leading-none truncate w-full';
    bottom.style.color = isRedException
      ? 'var(--closed-ink)'
      : isYellow
        ? 'var(--maybe-ink)'
        : day.open
          ? day.isException
            ? 'var(--accent)'
            : 'var(--open-ink)'
          : 'var(--muted)';
    bottom.textContent = isYellow
      ? 'Maybe'
      : day.open
        ? `${day.start.slice(0, 5)}–${day.end.slice(0, 5)}`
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
    const res = await fetch(`/api/calendar${query}`, { cache: 'no-store' });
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

function renderCamerasIfChanged(cameras) {
  const safeCameras = Array.isArray(cameras)
    ? cameras.filter((cam) => cam && isSafeUrl(cam.src))
    : [];
  const signature = JSON.stringify(safeCameras);

  if (signature === currentCamerasSignature) {
    return;
  }
  currentCamerasSignature = signature;

  els.camerasList.innerHTML = '';
  const count = Math.max(1, safeCameras.length);
  if (window.matchMedia('(min-width: 1024px)').matches) {
    els.camerasList.style.gridTemplateRows = `repeat(${count}, minmax(0, 1fr))`;
  } else {
    els.camerasList.style.gridTemplateRows = '';
  }

  safeCameras.forEach((cam, index) => {
    const card = document.createElement('div');
    card.className =
      'rounded-lg border border-[var(--border)] bg-[var(--card)] overflow-hidden flex flex-col min-h-0 lg:h-full hover:border-[var(--accent)] transition-colors';

    const header = document.createElement('div');
    header.className =
      'px-2.5 py-1 bg-[var(--surface-alt)] border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0';

    const nameWrap = document.createElement('button');
    nameWrap.type = 'button';
    nameWrap.className =
      'flex items-center gap-1.5 min-w-0 text-left text-xs font-bold text-[var(--ink)] hover:text-[var(--accent)] transition-colors cursor-pointer';
    nameWrap.addEventListener('click', () => openCameraModal(index));

    const dot = document.createElement('span');
    dot.className = 'w-1.5 h-1.5 rounded-full bg-[var(--open-ink)] status-dot-live shrink-0';
    nameWrap.appendChild(dot);

    const nameText = document.createElement('span');
    nameText.className = 'truncate';
    nameText.textContent = cam.name;
    nameWrap.appendChild(nameText);

    header.appendChild(nameWrap);

    const actions = document.createElement('div');
    actions.className = 'flex items-center gap-0.5 shrink-0';

    const iframe = document.createElement('iframe');
    iframe.className = 'w-full h-full border-0 block';
    iframe.src = cam.src;
    iframe.title = `${cam.name} live feed`;
    iframe.allow = 'autoplay; fullscreen';

    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className =
      'p-1 rounded hover:bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--accent)] transition-colors cursor-pointer';
    reloadBtn.title = 'Reload stream';
    reloadBtn.setAttribute('aria-label', `Reload ${cam.name}`);
    reloadBtn.appendChild(createIconSvg('refresh', 'w-3.5 h-3.5'));
    reloadBtn.addEventListener('click', () => reloadIframe(iframe, cam.src));

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className =
      'p-1 rounded hover:bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--accent)] transition-colors cursor-pointer';
    expandBtn.title = 'Expand camera';
    expandBtn.setAttribute('aria-label', `Expand ${cam.name}`);
    expandBtn.appendChild(createIconSvg('expand', 'w-3.5 h-3.5'));
    expandBtn.addEventListener('click', () => openCameraModal(index));

    actions.appendChild(reloadBtn);
    actions.appendChild(expandBtn);
    header.appendChild(actions);

    const frameWrap = document.createElement('div');
    frameWrap.className = 'relative bg-black aspect-video lg:aspect-auto lg:flex-1 lg:min-h-0';
    frameWrap.appendChild(iframe);

    card.appendChild(header);
    card.appendChild(frameWrap);
    els.camerasList.appendChild(card);
  });
}

function openCameraModal(index) {
  const cams = (currentData && currentData.cameras) || [];
  if (!cams.length) return;
  activeModalCameraIndex = ((index % cams.length) + cams.length) % cams.length;
  const cam = cams[activeModalCameraIndex];
  els.cameraModalTitle.textContent = cam.name;
  els.cameraModalIframe.src = cam.src;
  els.cameraModal.classList.remove('hidden');
}

function closeCameraModal() {
  els.cameraModal.classList.add('hidden');
  els.cameraModalIframe.removeAttribute('src');
  activeModalCameraIndex = -1;
}

async function fetchAndRender() {
  try {
    const res = await fetch('/api/status', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    currentData = data;
    renderStatus(data.status, data.site);
    renderOffers(data.site);
    renderLinkGroups(data.linkGroups);
    renderCamerasIfChanged(data.cameras);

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
