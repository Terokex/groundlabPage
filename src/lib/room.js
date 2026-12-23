export const ROOMS_UI = {
  groundlab: {
    id: 'groundlab',
    label: 'Groundlab',
    apiBase: '/api',
    dashboardUrl: '/',
    adminUrl: '/admin',
    statsUrl: '/stats',
    hasFacer: true,
  },
  skylab: {
    id: 'skylab',
    label: 'Skylab',
    apiBase: '/api/skylab',
    dashboardUrl: '/skylab',
    adminUrl: '/skylab/admin',
    statsUrl: '/skylab/stats',
    hasFacer: false,
  },
};

export function detectRoom(pathname = window.location.pathname) {
  if (pathname === '/skylab' || pathname.startsWith('/skylab/')) {
    return ROOMS_UI.skylab;
  }
  return ROOMS_UI.groundlab;
}

export function renderRoomSwitcher(container, activeRoomId, page = 'dashboard') {
  if (typeof document !== 'undefined' && activeRoomId) {
    document.documentElement.setAttribute('data-room', activeRoomId);
  }
  if (!container) return;
  const pageKey =
    page === 'admin' ? 'adminUrl' : page === 'stats' ? 'statsUrl' : 'dashboardUrl';

  const items = [ROOMS_UI.groundlab, ROOMS_UI.skylab];
  const nodes = items.map((room, idx) => {
    const active = room.id === activeRoomId;
    const el = document.createElement('a');
    el.href = room[pageKey];
    el.textContent = room.label;
    const radiusClass =
      idx === 0 ? 'rounded-r-none border-r-0' : 'rounded-l-none';
    el.className = `${active ? 'ws-btn-primary' : 'ws-btn'} inline-flex items-center px-2.5 py-1 text-xs font-semibold ${radiusClass}`;
    if (active) {
      el.setAttribute('aria-current', 'page');
    }
    return el;
  });

  container.replaceChildren(...nodes);
}
