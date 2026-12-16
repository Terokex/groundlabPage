import './styles/theme.css';
import { initTheme } from './lib/theme.js';
import { createIconSvg } from './lib/icons.js';
import { apiJson, formatNumber, setUnauthorizedHandler } from './facer/api.js';
import { createModals } from './facer/modals.js';
import { createOverviewTab } from './facer/overviewTab.js';
import { createPeopleTab } from './facer/peopleTab.js';
import { createArrivalsTab } from './facer/arrivalsTab.js';
import { createSystemTab } from './facer/systemTab.js';

const POLL_INTERVAL_MS = 30000;
const VALID_TABS = new Set(['overview', 'people', 'arrivals', 'system']);

let activeTab = 'overview';
let currentTimezone = 'Europe/Riga';
let isAuthenticated = false;
let toastTimer = null;
let lastOverviewFetchMs = 0;

const els = {
  statusPill: document.getElementById('facer-status-pill'),
  metaLine: document.getElementById('facer-meta-line'),
  refreshBtn: document.getElementById('facer-refresh-btn'),
  refreshIcon: document.getElementById('facer-refresh-icon'),
  themeToggleBtn: document.getElementById('facer-theme-toggle'),
  themeIcon: document.getElementById('facer-theme-icon'),
  themeText: document.getElementById('facer-theme-text'),
  logoutBtn: document.getElementById('facer-logout-btn'),
  toast: document.getElementById('facer-toast'),
  unconfiguredView: document.getElementById('facer-unconfigured-view'),
  loginView: document.getElementById('facer-login-view'),
  loginForm: document.getElementById('facer-login-form'),
  loginPassword: document.getElementById('facer-login-password'),
  loginError: document.getElementById('facer-login-error'),
  workspace: document.getElementById('facer-workspace'),
  errorBanner: document.getElementById('facer-error'),
  tabBar: document.getElementById('facer-tab-bar'),
  unlabeledBadge: document.getElementById('tab-people-unlabeled-badge'),
  quickStats: document.getElementById('facer-quick-stats'),
  tooltip: document.getElementById('facer-tooltip'),
  tabPanels: {
    overview: document.getElementById('tab-overview'),
    people: document.getElementById('tab-people'),
    arrivals: document.getElementById('tab-arrivals'),
    system: document.getElementById('tab-system'),
  },
};

function setIcon(target, name, className = 'w-3.5 h-3.5') {
  if (!target) return;
  target.replaceChildren(createIconSvg(name, className));
}

function updateThemeToggle(theme) {
  const isDark = theme === 'dark';
  setIcon(els.themeIcon, isDark ? 'sun' : 'moon', 'w-3.5 h-3.5');
  if (els.themeText) els.themeText.textContent = isDark ? 'Light' : 'Dark';
}

function showToast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.style.backgroundColor = isError ? 'var(--closed-bg)' : 'var(--surface)';
  els.toast.style.borderColor = isError ? 'var(--closed-ink)' : 'var(--accent)';
  els.toast.style.color = isError ? 'var(--closed-ink)' : 'var(--ink)';
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3500);
}

function showTooltip(event, text) {
  if (!els.tooltip) return;
  els.tooltip.textContent = text;
  els.tooltip.classList.remove('hidden');
  const pad = 12;
  const rect = els.tooltip.getBoundingClientRect();
  let x = event.clientX + pad;
  let y = event.clientY - rect.height - pad;
  if (x + rect.width > window.innerWidth - 8) {
    x = Math.max(8, event.clientX - rect.width - pad);
  }
  if (y < 8) {
    y = event.clientY + pad;
  }
  els.tooltip.style.left = `${x}px`;
  els.tooltip.style.top = `${y}px`;
}

function hideTooltip() {
  if (els.tooltip) els.tooltip.classList.add('hidden');
}

function setStatusPillContent(label, { pulse = false } = {}) {
  const dot = document.createElement('span');
  dot.className = pulse ? 'facer-status-dot is-live' : 'facer-status-dot';
  els.statusPill.replaceChildren(dot, document.createTextNode(label));
}

function renderStatusPill(live, isOffline, authStateLabel = null) {
  els.statusPill.className =
    'inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-bold font-mono rounded-[2px] border';

  if (authStateLabel) {
    els.statusPill.classList.add(
      'border-[var(--border)]',
      'bg-[var(--surface-alt)]',
      'text-[var(--muted)]'
    );
    setStatusPillContent(authStateLabel);
    return;
  }

  if (isOffline || !live) {
    els.statusPill.classList.add(
      'border-[var(--closed-border)]',
      'bg-[var(--closed-bg)]',
      'text-[var(--closed-ink)]'
    );
    setStatusPillContent('RECOGNITION OFFLINE');
    return;
  }

  const st = String(live.state || '').toLowerCase();
  if (st === 'running' || st === 'streaming' || st === 'ok' || st === 'connected') {
    els.statusPill.classList.add(
      'border-[var(--open-border)]',
      'bg-[var(--open-bg)]',
      'text-[var(--open-ink)]'
    );
    setStatusPillContent(`LIVE · ${st.toUpperCase()}`, { pulse: true });
  } else {
    els.statusPill.classList.add(
      'border-[var(--maybe-border)]',
      'bg-[var(--maybe-bg)]',
      'text-[var(--maybe-ink)]'
    );
    setStatusPillContent(st ? st.toUpperCase() : 'ONLINE');
  }
}

function setErrorBanner(message) {
  if (!message) {
    els.errorBanner.classList.add('hidden');
    els.errorBanner.textContent = '';
  } else {
    els.errorBanner.textContent = message;
    els.errorBanner.classList.remove('hidden');
  }
}

function readTabFromHash() {
  const raw = window.location.hash.replace(/^#/, '').trim().toLowerCase();
  return VALID_TABS.has(raw) ? raw : 'overview';
}

let tabs = {};
let modals = null;

async function refreshActiveTab() {
  if (!isAuthenticated) return;
  els.refreshBtn.disabled = true;
  els.refreshBtn.setAttribute('aria-busy', 'true');
  els.refreshIcon.classList.add('is-spinning');
  try {
    setErrorBanner('');
    if (activeTab === 'overview') {
      await tabs.overview.load();
      lastOverviewFetchMs = Date.now();
    } else if (activeTab === 'people') {
      await tabs.people.load();
    } else if (activeTab === 'arrivals') {
      await tabs.arrivals.load();
    } else if (activeTab === 'system') {
      await tabs.system.load();
    }
  } catch (err) {
    setErrorBanner(err.message || 'Unable to reach the Facial Recognition service.');
    if (err.unreachable) {
      renderStatusPill(null, true);
    }
  } finally {
    els.refreshBtn.disabled = false;
    els.refreshBtn.removeAttribute('aria-busy');
    els.refreshIcon.classList.remove('is-spinning');
  }
}

function switchTab(nextTab, { skipLoad = false } = {}) {
  const target = VALID_TABS.has(nextTab) ? nextTab : 'overview';
  activeTab = target;
  if (window.location.hash !== `#${target}`) {
    history.replaceState(null, '', `#${target}`);
  }

  for (const btn of els.tabBar.querySelectorAll('button[data-tab]')) {
    const active = btn.dataset.tab === target;
    btn.classList.toggle('ws-btn-primary', active);
    btn.classList.toggle('ws-btn', !active);
    btn.classList.toggle('font-bold', active);
    btn.classList.toggle('font-semibold', !active);
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
  }

  for (const [key, panel] of Object.entries(els.tabPanels)) {
    panel.classList.toggle('hidden', key !== target);
  }

  if (!skipLoad && isAuthenticated) {
    refreshActiveTab();
  }
}

function showAuthView(mode) {
  isAuthenticated = mode === 'workspace';
  els.unconfiguredView.classList.toggle('hidden', mode !== 'unconfigured');
  els.loginView.classList.toggle('hidden', mode !== 'login');
  els.workspace.classList.toggle('hidden', mode !== 'workspace');
  els.logoutBtn.classList.toggle('hidden', mode !== 'workspace');
  els.refreshBtn.classList.toggle('hidden', mode !== 'workspace');

  if (mode === 'login') {
    renderStatusPill(null, false, 'SIGN IN REQUIRED');
    els.metaLine.textContent = 'Staff authentication required';
  } else if (mode === 'unconfigured') {
    renderStatusPill(null, false, 'UNCONFIGURED');
    els.metaLine.textContent = 'ADMIN_PASSWORD not configured';
  }
}

async function enterWorkspace() {
  showAuthView('workspace');
  switchTab(readTabFromHash(), { skipLoad: true });
  await refreshActiveTab();
  if (activeTab !== 'overview') {
    // Load overview in background so status pill & unlabeled badge populate
    tabs.overview.load().catch(() => {});
  }
}

async function checkAuth() {
  try {
    const me = await apiJson('/api/auth/me');
    if (!me.configured) {
      showAuthView('unconfigured');
      return;
    }
    if (!me.authenticated) {
      showAuthView('login');
      return;
    }
    await enterWorkspace();
  } catch (err) {
    showAuthView('login');
    showToast(err.message || 'Auth check failed', true);
  }
}

function initModules() {
  modals = createModals({
    getTimezone: () => currentTimezone,
    showToast,
    onDataChanged: (opts = {}) => {
      if (opts.clearSelection && tabs.people) {
        tabs.people.clearSelection();
      }
      refreshActiveTab();
      if (activeTab !== 'overview') {
        tabs.overview.load().catch(() => {});
      }
    },
    onJumpToArrivals: (personId) => {
      tabs.arrivals.setPersonFilter(personId);
      switchTab('arrivals');
    },
  });

  const overview = createOverviewTab({
    modals,
    showTooltip,
    hideTooltip,
    onStatusUpdated: (data, err) => {
      if (err) {
        renderStatusPill(null, true);
        els.metaLine.textContent = 'Facial Recognition service unreachable';
        return;
      }
      currentTimezone = data.timezone || 'Europe/Riga';
      renderStatusPill(data.live, false);
      const updated = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      els.metaLine.textContent = `Updated ${updated} · ${currentTimezone} · auto-refresh 30s`;

      const s = data.summary || {};
      const unlabeled = Number(s.unlabeled_people) || 0;
      els.unlabeledBadge.textContent = formatNumber(unlabeled);
      els.unlabeledBadge.classList.toggle('hidden', unlabeled <= 0);
      els.quickStats.textContent = `${formatNumber(s.total_people)} people · ${formatNumber(s.total_encodings)} encodings · ${formatNumber(s.total_snapshots)} snapshots`;
    },
    onGoUnlabeled: () => {
      tabs.people.setFilter('unlabeled');
      switchTab('people');
    },
  });

  const people = createPeopleTab({
    modals,
    getTimezone: () => currentTimezone,
    showToast,
    onDataChanged: () => {
      tabs.overview.load().catch(() => {});
    },
  });

  const arrivals = createArrivalsTab({
    modals,
    getTimezone: () => currentTimezone,
    showToast,
    onDataChanged: () => {
      tabs.overview.load().catch(() => {});
    },
  });

  const system = createSystemTab({
    modals,
    getTimezone: () => currentTimezone,
    showToast,
    onDataChanged: () => {
      tabs.overview.load().catch(() => {});
    },
  });

  tabs = { overview, people, arrivals, system };
}

function init() {
  initTheme(els.themeToggleBtn, updateThemeToggle);
  setIcon(els.refreshIcon, 'refresh', 'w-3.5 h-3.5');
  initModules();

  setUnauthorizedHandler(() => {
    if (isAuthenticated) {
      showAuthView('login');
      showToast('Session expired. Please sign in again.', true);
    }
  });

  els.tabBar.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-tab]');
    if (!btn || btn.dataset.tab === activeTab) return;
    switchTab(btn.dataset.tab);
  });

  els.tabBar.addEventListener('keydown', (ev) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(ev.key)) return;
    const buttons = Array.from(els.tabBar.querySelectorAll('button[data-tab]'));
    if (buttons.length === 0) return;
    ev.preventDefault();
    const currentIndex = Math.max(0, buttons.indexOf(document.activeElement));
    let nextIndex = currentIndex;
    if (ev.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    else if (ev.key === 'ArrowRight') nextIndex = (currentIndex + 1) % buttons.length;
    else if (ev.key === 'Home') nextIndex = 0;
    else if (ev.key === 'End') nextIndex = buttons.length - 1;
    const nextBtn = buttons[nextIndex];
    nextBtn.focus();
    switchTab(nextBtn.dataset.tab);
  });

  window.addEventListener('hashchange', () => {
    if (isAuthenticated) {
      switchTab(readTabFromHash());
    }
  });

  els.refreshBtn.addEventListener('click', () => {
    refreshActiveTab();
  });

  els.loginForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    els.loginError.classList.add('hidden');
    try {
      await apiJson('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ password: els.loginPassword.value }),
      });
      els.loginPassword.value = '';
      await enterWorkspace();
    } catch (err) {
      els.loginError.textContent = err.message || 'Sign in failed';
      els.loginError.classList.remove('hidden');
    }
  });

  els.logoutBtn.addEventListener('click', async () => {
    try {
      await apiJson('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    showAuthView('login');
  });

  document.addEventListener('visibilitychange', () => {
    if (
      isAuthenticated &&
      !document.hidden &&
      activeTab === 'overview' &&
      Date.now() - lastOverviewFetchMs >= POLL_INTERVAL_MS
    ) {
      refreshActiveTab();
    }
  });

  setInterval(() => {
    if (isAuthenticated && !document.hidden && activeTab === 'overview') {
      refreshActiveTab();
    }
  }, POLL_INTERVAL_MS);

  checkAuth();
}

init();
