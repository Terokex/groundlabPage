const THEME_KEY = 'groundlab_theme';

export function getSavedTheme() {
  try {
    const val = localStorage.getItem(THEME_KEY);
    return val === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme) {
  const normalized = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', normalized);
  try {
    localStorage.setItem(THEME_KEY, normalized);
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || getSavedTheme();
  return applyTheme(current === 'dark' ? 'light' : 'dark');
}

export function initTheme(toggleBtn, onChanged) {
  const initial = applyTheme(getSavedTheme());
  if (onChanged) onChanged(initial);
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      const next = toggleTheme();
      if (onChanged) onChanged(next);
    });
  }
}
