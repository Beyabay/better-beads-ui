const KEY = 'beads-ui.theme';

/** The colour of the browser's own bars on a phone, per theme. */
const BAR_COLORS = { light: '#dccbd0', dark: '#2a2029' };

/**
 * @param {'light' | 'dark'} theme
 */
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', BAR_COLORS[theme]);
  const input = /** @type {HTMLInputElement | null} */ (
    document.getElementById('theme-switch')
  );
  if (input) {
    input.checked = theme === 'dark';
  }
}

/**
 * Follow the theme of the system until somebody picks one.
 */
export function initTheme() {
  const system = window.matchMedia?.('(prefers-color-scheme: dark)');
  const update = () => {
    const saved = window.localStorage.getItem(KEY);
    const is_dark = saved ? saved === 'dark' : Boolean(system?.matches);
    applyTheme(is_dark ? 'dark' : 'light');
  };
  update();
  system?.addEventListener('change', update);
  document.getElementById('theme-switch')?.addEventListener('change', (ev) => {
    const { checked } = /** @type {HTMLInputElement} */ (ev.target);
    pickTheme(checked ? 'dark' : 'light');
  });
}

/**
 * @param {'light' | 'dark'} theme
 */
export function pickTheme(theme) {
  window.localStorage.setItem(KEY, theme);
  applyTheme(theme);
}

export function toggleTheme() {
  const is_dark =
    document.documentElement.getAttribute('data-theme') === 'dark';
  pickTheme(is_dark ? 'light' : 'dark');
}
