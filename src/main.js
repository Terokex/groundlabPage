import './styles/theme.css';
import { initTheme } from './lib/theme.js';
import { createIconSvg } from './lib/icons.js';

let currentData = null;
let currentCamerasSignature = '';
let activeModalCameraIndex = -1;

const els = {
  siteBadge: document.getElementById('site-badge'),
  siteTitle: document.getElementById('site-title'),
  regularHoursLine: document.getElementById('regular-hours-line'),
  rigaClock: document.getElementById('riga-clock'),
  statusPill: document.getElementById('status-pill'),
  statusDot: document.getElementById('status-dot'),
  statusLabel: document.getElementById('status-label'),
  statusDetail: document.getElementById('status-detail'),
  statusMobileDetail: document.getElementById('status-mobile-detail'),
  announcementBanner: document.getElementById('announcement-banner'),
  offersList: document.getElementById('offers-list'),
  linksContainer: document.getElementById('links-container'),
  camerasList: document.getElementById('cameras-list'),
  cameraCount: document.getElementById('camera-count'),
  openHoursBtn: document.getElementById('open-hours-btn'),
  calendarIconSlot: document.getElementById('calendar-icon-slot'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  themeToggleIcon: document.getElementById('theme-toggle-icon'),
  themeToggleText: document.getElementById('theme-toggle-text'),
  hoursModal: document.getElementById('hours-modal'),
  hoursModalClose: document.getElementById('hours-modal-close'),
  hoursModalSummary: document.getElementById('hours-modal-summary'),
  hoursModalWeek: document.getElementById('hours-modal-week'),
  hoursModalTz: document.getElementById('hours-modal-tz'),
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

function updateClock(timezone = 'Europe/Riga') {
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date());
    els.rigaClock.textContent = `Riga ${formatted}`;
  } catch {
    els.rigaClock.textContent = '';
  }
}

function renderStatus(status) {
  const isOpen = Boolean(status.isOpen);
  els.statusLabel.textContent = isOpen ? 'Open now' : 'Closed';

  if (isOpen) {
    els.statusPill.style.backgroundColor = 'var(--open-bg)';
    els.statusPill.style.borderColor = 'var(--open-border)';
    els.statusLabel.style.color = 'var(--open-ink)';
    els.statusDot.style.backgroundColor = 'var(--open-ink)';
    els.statusDot.classList.add('status-dot-live');
  } else {
    els.statusPill.style.backgroundColor = 'var(--closed-bg)';
    els.statusPill.style.borderColor = 'var(--closed-border)';
    els.statusLabel.style.color = 'var(--closed-ink)';
    els.statusDot.style.backgroundColor = 'var(--closed-ink)';
    els.statusDot.classList.remove('status-dot-live');
  }

  let detail = '';
  if (status.source === 'override') {
    detail = status.reason;
  } else if (status.today) {
    if (status.today.open) {
      detail = `Today ${status.today.start}–${status.today.end}`;
      if (status.today.reason) detail += ` · ${status.today.reason}`;
    } else {
      detail = status.today.reason ? status.today.reason : 'Closed today';
    }
  }

  els.statusDetail.textContent = detail;
  els.statusMobileDetail.textContent = `${isOpen ? 'Open' : 'Closed'} · ${detail}`;
  els.regularHoursLine.textContent = `Working hours: ${status.regularHoursSummary || 'Mon–Fri, 14:30–18:30'}`;

  if (status.announcement && status.announcement.enabled && status.announcement.text) {
    els.announcementBanner.textContent = status.announcement.text;
    els.announcementBanner.classList.remove('hidden');
  } else {
    els.announcementBanner.textContent = '';
    els.announcementBanner.classList.add('hidden');
  }

  updateClock(status.timezone);
}

function renderSite(site) {
  if (!site) return;
  els.siteBadge.textContent = site.badge || 'groundlab.space';
  els.siteTitle.textContent = site.title || 'Hello from GroundLAB!';

  els.offersList.innerHTML = '';
  const offers = Array.isArray(site.offers) ? site.offers : [];
  for (const offer of offers) {
    const chip = document.createElement('span');
    chip.className =
      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--surface-alt)] border border-[var(--border)] text-[var(--ink)]';
    const dot = document.createElement('span');
    dot.className = 'w-1.5 h-1.5 bg-[var(--accent)] shrink-0';
    chip.appendChild(dot);
    const label = document.createElement('span');
    label.textContent = offer;
    chip.appendChild(label);
    els.offersList.appendChild(chip);
  }
}

function renderLinkGroups(linkGroups) {
  els.linksContainer.innerHTML = '';
  if (!Array.isArray(linkGroups)) return;

  for (const group of linkGroups) {
    if (!group || !Array.isArray(group.items) || group.items.length === 0) continue;

    const section = document.createElement('div');
    const heading = document.createElement('h2');
    heading.className = 'text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--muted)] mb-2';
    heading.textContent = group.label || 'Links';
    section.appendChild(heading);

    const list = document.createElement('div');
    list.className =
      group.layout === 'grid'
        ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'
        : 'flex flex-col gap-2';

    for (const item of group.items) {
      if (!isSafeUrl(item.url)) continue;
      const anchor = document.createElement('a');
      anchor.href = item.url;
      anchor.className =
        'rtu-card group rounded-lg px-3.5 py-2.5 sm:py-3 flex items-center justify-between gap-3 text-left';

      const left = document.createElement('span');
      left.className = 'flex items-center gap-3 min-w-0';

      const iconWrap = document.createElement('span');
      iconWrap.className =
        'w-8 h-8 rounded-md bg-[var(--accent-tint)] text-[var(--accent)] flex items-center justify-center shrink-0';
      iconWrap.appendChild(createIconSvg(item.icon || 'link', 'w-4 h-4'));
      left.appendChild(iconWrap);

      const textWrap = document.createElement('span');
      textWrap.className = 'flex flex-col min-w-0';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'text-sm font-semibold text-[var(--ink)] truncate';
      titleSpan.textContent = item.label;
      textWrap.appendChild(titleSpan);

      if (item.meta) {
        const metaSpan = document.createElement('span');
        metaSpan.className = 'text-[11px] font-medium text-[var(--muted)] truncate';
        metaSpan.textContent = item.meta;
        textWrap.appendChild(metaSpan);
      }

      left.appendChild(textWrap);
      anchor.appendChild(left);

      const arrow = document.createElement('span');
      arrow.className =
        'text-sm font-bold text-[var(--muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition-all shrink-0';
      arrow.textContent = '→';
      anchor.appendChild(arrow);

      list.appendChild(anchor);
    }

    section.appendChild(list);
    els.linksContainer.appendChild(section);
  }
}

function renderCamerasIfChanged(cameras) {
  const safeCameras = Array.isArray(cameras)
    ? cameras.filter((cam) => cam && isSafeUrl(cam.src))
    : [];
  const signature = JSON.stringify(safeCameras);

  els.cameraCount.textContent = `${safeCameras.length} ${safeCameras.length === 1 ? 'feed' : 'feeds'}`;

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
      'px-2.5 py-1.5 bg-[var(--surface-alt)] border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0';

    const nameWrap = document.createElement('button');
    nameWrap.type = 'button';
    nameWrap.className =
      'flex items-center gap-2 min-w-0 text-left text-xs font-bold text-[var(--ink)] hover:text-[var(--accent)] transition-colors cursor-pointer';
    nameWrap.addEventListener('click', () => openCameraModal(index));

    const dot = document.createElement('span');
    dot.className = 'w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0';
    nameWrap.appendChild(dot);

    const nameText = document.createElement('span');
    nameText.className = 'truncate';
    nameText.textContent = cam.name;
    nameWrap.appendChild(nameText);

    header.appendChild(nameWrap);

    const actions = document.createElement('div');
    actions.className = 'flex items-center gap-1 shrink-0';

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

function renderHoursModal() {
  if (!currentData || !currentData.status) return;
  const status = currentData.status;

  els.hoursModalSummary.innerHTML = '';
  const summaryTop = document.createElement('div');
  summaryTop.className = 'flex items-center justify-between gap-2 font-bold';
  const statusSpan = document.createElement('span');
  statusSpan.style.color = status.isOpen ? 'var(--open-ink)' : 'var(--closed-ink)';
  statusSpan.textContent = status.isOpen ? 'Currently OPEN' : 'Currently CLOSED';
  const todaySpan = document.createElement('span');
  todaySpan.className = 'text-xs text-[var(--muted)] font-mono';
  todaySpan.textContent = status.today ? `${status.today.dateStr} · ${status.today.timeStr}` : '';
  summaryTop.appendChild(statusSpan);
  summaryTop.appendChild(todaySpan);
  els.hoursModalSummary.appendChild(summaryTop);

  if (status.reason) {
    const reasonP = document.createElement('p');
    reasonP.className = 'mt-1 text-xs text-[var(--accent)] font-semibold';
    reasonP.textContent = status.source === 'override' ? `Manual override: ${status.reason}` : `Note: ${status.reason}`;
    els.hoursModalSummary.appendChild(reasonP);
  }

  const regP = document.createElement('p');
  regP.className = 'mt-1 text-xs text-[var(--muted)]';
  regP.textContent = `Regular hours: ${status.regularHoursSummary}`;
  els.hoursModalSummary.appendChild(regP);

  els.hoursModalWeek.innerHTML = '';
  for (const day of status.weekSchedule || []) {
    const row = document.createElement('div');
    row.className =
      'flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-xs sm:text-sm ' +
      (day.isToday
        ? 'border-[var(--accent)] bg-[var(--accent-tint)] font-semibold'
        : 'border-[var(--border)] bg-[var(--card)]');

    const left = document.createElement('div');
    left.className = 'flex items-center gap-2 min-w-0';

    const dayName = document.createElement('span');
    dayName.className = 'w-9 font-bold shrink-0';
    dayName.textContent = day.dayLabel;
    left.appendChild(dayName);

    const dateSpan = document.createElement('span');
    dateSpan.className = 'font-mono text-xs text-[var(--muted)] shrink-0';
    dateSpan.textContent = day.dateStr;
    left.appendChild(dateSpan);

    if (day.isToday) {
      const tag = document.createElement('span');
      tag.className =
        'px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[var(--accent)] text-[var(--accent-ink)] rounded';
      tag.textContent = 'Today';
      left.appendChild(tag);
    }

    if (day.isException) {
      const excTag = document.createElement('span');
      excTag.className =
        'px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border border-[var(--accent-border)] text-[var(--accent)] rounded truncate max-w-[160px]';
      excTag.textContent = day.reason || 'Exception';
      left.appendChild(excTag);
    }

    const right = document.createElement('span');
    right.className = 'font-mono text-xs shrink-0';
    right.style.color = day.open ? 'var(--open-ink)' : 'var(--muted)';
    right.textContent = day.open ? `${day.start}–${day.end}` : 'Closed';

    row.appendChild(left);
    row.appendChild(right);
    els.hoursModalWeek.appendChild(row);
  }

  els.hoursModalTz.textContent = `Timezone: ${status.timezone || 'Europe/Riga'}`;
}

function openHoursModal() {
  renderHoursModal();
  els.hoursModal.classList.remove('hidden');
}

function closeHoursModal() {
  els.hoursModal.classList.add('hidden');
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
    renderStatus(data.status);
    renderSite(data.site);
    renderLinkGroups(data.linkGroups);
    renderCamerasIfChanged(data.cameras);
    if (!els.hoursModal.classList.contains('hidden')) {
      renderHoursModal();
    }
  } catch (err) {
    console.error('Failed to refresh GroundLAB status:', err);
  }
}

function setupUi() {
  els.calendarIconSlot.appendChild(createIconSvg('calendar', 'w-3.5 h-3.5'));

  initTheme(els.themeToggleBtn, (theme) => {
    els.themeToggleIcon.innerHTML = '';
    els.themeToggleIcon.appendChild(
      createIconSvg(theme === 'dark' ? 'sun' : 'moon', 'w-3.5 h-3.5')
    );
    els.themeToggleText.textContent = theme === 'dark' ? 'Light' : 'Dark';
  });

  els.statusPill.addEventListener('click', openHoursModal);
  els.openHoursBtn.addEventListener('click', openHoursModal);
  els.hoursModalClose.addEventListener('click', closeHoursModal);
  els.hoursModal.addEventListener('click', (e) => {
    if (e.target === els.hoursModal) closeHoursModal();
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
      closeHoursModal();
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
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      fetchAndRender();
    }
  });

  fetchAndRender();
  setInterval(fetchAndRender, 30000);
  setInterval(() => {
    if (currentData && currentData.status) {
      updateClock(currentData.status.timezone);
    }
  }, 15000);
}

setupUi();
