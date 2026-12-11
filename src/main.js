import './styles/theme.css';

let currentCalendar = null;
let viewedMonthKey = null;
let selectedDateStr = null;
let currentCamerasSignature = '';

const els = {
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
  calNextBtn: document.getElementById('cal-next-btn'),
  camerasList: document.getElementById('cameras-list'),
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
  } else if (state === 'tentative') {
    els.statusHeadline.style.color = 'var(--maybe-ink)';
  } else {
    els.statusHeadline.style.color = 'var(--closed-ink)';
  }

  let context = '';
  if (status.source === 'override') {
    context = status.reason;
  } else if (status.today) {
    context =
      status.today.summary ||
      (status.today.open ? `Open ${status.today.start}–${status.today.end}` : 'Closed today');
    const note = status.reason || status.today.reason;
    if (note && !context.includes(note)) {
      context += ` · ${note}`;
    }
  }

  els.statusContext.textContent = context;
  els.regularHoursLine.textContent = `(usually ${status.regularHoursSummary || 'Mon–Fri, 14:30–18:30'})`;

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
  label.className = 'text-[var(--orange)] font-medium mr-1.5';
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
    if (!group || !Array.isArray(group.items)) continue;
    for (const item of group.items) {
      if (!item || !isSafeUrl(item.url)) continue;
      const anchor = document.createElement('a');
      anchor.href = item.url;
      anchor.className = 'lab-link-btn px-3.5 py-2 text-sm sm:text-base font-medium inline-flex items-baseline gap-1.5';

      const titleSpan = document.createElement('span');
      titleSpan.textContent = item.label;
      anchor.appendChild(titleSpan);

      if (item.meta) {
        const metaSpan = document.createElement('span');
        metaSpan.className = 'lab-link-meta text-xs';
        metaSpan.textContent = `(${item.meta})`;
        anchor.appendChild(metaSpan);
      }

      els.linksContainer.appendChild(anchor);
    }
  }
}

function updateSelectedDayDetail(day) {
  if (!day) {
    els.calendarSelectedDetail.textContent = 'Click a day to see full hours or notes.';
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
  const todayTag = day.isToday ? ' (today)' : '';
  els.calendarSelectedDetail.textContent = `${day.dayLabel} ${day.dateStr}${todayTag}: ${hours}${note}`;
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

  const cells = [];
  for (let i = 0; i < calendar.firstWeekdayIndex; i += 1) {
    cells.push(null);
  }
  for (const day of days) {
    cells.push(day);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  els.calendarGrid.innerHTML = '';
  let selectedDayObj = null;

  for (let r = 0; r < cells.length; r += 7) {
    const tr = document.createElement('tr');
    for (let c = 0; c < 7; c += 1) {
      const day = cells[r + c];
      const td = document.createElement('td');

      if (!day) {
        td.style.backgroundColor = 'var(--bg)';
        tr.appendChild(td);
        continue;
      }

      if (day.dateStr === selectedDateStr) selectedDayObj = day;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'w-full h-full min-h-[46px] lg:min-h-0 px-1.5 py-1 flex flex-col justify-between text-left cursor-pointer';

      const hoursDesc =
        day.summary ||
        (day.tentative
          ? `May be open (${day.start}–${day.end})`
          : day.open
            ? `${day.start}–${day.end}`
            : 'Closed');
      btn.title = `${day.dayLabel}, ${day.dateStr}: ${hoursDesc}${day.reason && !hoursDesc.includes(day.reason) ? ` — ${day.reason}` : ''}`;

      const isSelected = day.dateStr === selectedDateStr;
      const isRedException = !day.open && !day.tentative && day.isException;
      const isYellow = day.status === 'tentative' || day.tentative;

      if (isRedException) {
        td.style.backgroundColor = 'var(--closed-bg)';
      } else if (isYellow) {
        td.style.backgroundColor = 'var(--maybe-bg)';
      } else if (day.open) {
        td.style.backgroundColor = 'var(--open-bg)';
      } else {
        td.style.backgroundColor = 'var(--bg)';
      }

      if (day.isToday) {
        btn.style.outline = '2px solid var(--orange)';
        btn.style.outlineOffset = '-2px';
      } else if (isSelected) {
        btn.style.outline = '1px solid var(--ink)';
        btn.style.outlineOffset = '-1px';
      }

      if (day.isPast && !day.isToday) {
        btn.style.opacity = '0.6';
      }

      const numSpan = document.createElement('span');
      numSpan.className = 'text-xs sm:text-sm font-semibold leading-none';
      numSpan.style.color = day.isToday ? 'var(--orange)' : 'var(--ink)';
      numSpan.textContent = String(day.day);

      const statusSpan = document.createElement('span');
      statusSpan.className = 'text-[10px] sm:text-[11px] font-mono leading-none truncate w-full mt-1';

      if (isRedException) {
        statusSpan.style.color = 'var(--closed-ink)';
        statusSpan.textContent = day.isHoliday ? 'Holiday' : 'Closed';
      } else if (isYellow) {
        statusSpan.style.color = 'var(--maybe-ink)';
        statusSpan.textContent = day.open ? 'Open/Maybe' : 'Maybe';
      } else if (day.open) {
        statusSpan.style.color = 'var(--open-ink)';
        statusSpan.textContent = day.openSegmentCount > 1 ? 'Partial' : day.start.slice(0, 5);
      } else {
        statusSpan.style.color = 'var(--muted)';
        statusSpan.textContent = '–';
      }

      btn.appendChild(numSpan);
      btn.appendChild(statusSpan);
      btn.addEventListener('click', () => {
        selectedDateStr = day.dateStr;
        renderCalendar(currentCalendar);
      });

      td.appendChild(btn);
      tr.appendChild(td);
    }
    els.calendarGrid.appendChild(tr);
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

  safeCameras.forEach((cam) => {
    const wrap = document.createElement('div');
    wrap.className = 'flex flex-col min-h-0 lg:h-full';

    const label = document.createElement('div');
    label.className = 'text-xs font-medium text-[var(--muted)] mb-1 truncate shrink-0';
    label.textContent = cam.name;

    const frameWrap = document.createElement('div');
    frameWrap.className =
      'relative bg-black border border-[var(--line)] rounded-[3px] overflow-hidden aspect-video lg:aspect-auto lg:flex-1 lg:min-h-0';

    const iframe = document.createElement('iframe');
    iframe.className = 'w-full h-full border-0 block';
    iframe.src = cam.src;
    iframe.title = `${cam.name} live feed`;
    iframe.allow = 'autoplay; fullscreen';

    frameWrap.appendChild(iframe);
    wrap.appendChild(label);
    wrap.appendChild(frameWrap);
    els.camerasList.appendChild(wrap);
  });
}

async function fetchAndRender() {
  try {
    const res = await fetch('/api/status', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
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
  els.calPrevBtn.addEventListener('click', () => {
    if (viewedMonthKey) loadMonth(stepMonthKey(viewedMonthKey, -1));
  });
  els.calNextBtn.addEventListener('click', () => {
    if (viewedMonthKey) loadMonth(stepMonthKey(viewedMonthKey, 1));
  });

  window.addEventListener('resize', () => {
    const count = Math.max(1, els.camerasList.children.length);
    if (window.matchMedia('(min-width: 1024px)').matches) {
      els.camerasList.style.gridTemplateRows = `repeat(${count}, minmax(0, 1fr))`;
    } else {
      els.camerasList.style.gridTemplateRows = '';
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
