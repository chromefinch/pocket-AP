// Lightweight reactive store for Pocket-AP UI state.

const THEME_KEY = 'pocket-ap-theme';
const LAST_DARK_KEY = 'pocket-ap-last-dark-theme';

export const THEMES = [
  // Pocket-AP Originals
  { id: 'light',           label: 'Pocket Teal',     group: 'Pocket-AP', isDark: false, swatches: ['#faf9f6', '#2b8080', '#2b8080', '#28a745'] },
  { id: 'dark',            label: 'Dark Mode',       group: 'Pocket-AP', isDark: true,  swatches: ['#131720', '#1f4d52', '#38a3a5', '#34d399'] },
  { id: 'crimson',         label: 'Crimson',         group: 'Pocket-AP', isDark: false, swatches: ['#faf9f6', '#c51a4a', '#c51a4a', '#28a745'] },
  // GNOME Edition & Terminal Emulators
  { id: 'ghostty',         label: 'Ghostty',         group: 'Terminals', isDark: true,  swatches: ['#1c1f26', '#233859', '#51a1ff', '#2ec27e'] },
  { id: 'ptyxis',          label: 'Ptyxis (GNOME)',  group: 'Terminals', isDark: true,  swatches: ['#1e1e1e', '#1c508f', '#3584e4', '#33d17a'] },
  // bpytop-Inspired Themes (aristocratos/bpytop)
  { id: 'dracula',         label: 'Dracula',         group: 'bpytop',    isDark: true,  swatches: ['#282a36', '#4d3b75', '#bd93f9', '#50fa7b'] },
  { id: 'nord',            label: 'Nord',            group: 'bpytop',    isDark: true,  swatches: ['#2e3440', '#3b526b', '#88c0d0', '#a3be8c'] },
  { id: 'gruvbox-dark',    label: 'Gruvbox Dark',    group: 'bpytop',    isDark: true,  swatches: ['#282828', '#6b4e1e', '#fabd2f', '#b8bb26'] },
  { id: 'monokai',         label: 'Monokai',         group: 'bpytop',    isDark: true,  swatches: ['#272822', '#6b1a3a', '#f92672', '#a6e22e'] },
  { id: 'solarized-dark',  label: 'Solarized Dark',  group: 'bpytop',    isDark: true,  swatches: ['#073642', '#0d545c', '#2aa198', '#859900'] },
  { id: 'ayu',             label: 'Ayu Mirage',      group: 'bpytop',    isDark: true,  swatches: ['#1f2430', '#313d54', '#ffcc66', '#bae67e'] },
  { id: 'onedark',         label: 'One Dark',        group: 'bpytop',    isDark: true,  swatches: ['#282c34', '#2b4566', '#61afef', '#98c379'] },
  { id: 'kyli0x',          label: 'Kyli0x',          group: 'bpytop',    isDark: true,  swatches: ['#1a1528', '#4d194d', '#ff2a85', '#00f5a0'] },
  { id: 'matcha-dark-sea', label: 'Matcha Dark Sea', group: 'bpytop',    isDark: true,  swatches: ['#1b2224', '#184f46', '#2eb398', '#4cd996'] },
  { id: 'dusklight',       label: 'Dusklight',       group: 'bpytop',    isDark: false, swatches: ['#f6f1ea', '#9c4a2b', '#b85c38', '#3a8756'] }
];

const THEME_MAP = new Map(THEMES.map((t) => [t.id, t]));

export function isDarkTheme(themeId) {
  return !!THEME_MAP.get(themeId)?.isDark;
}

function loadTheme() {
  const q = new URLSearchParams(location.search).get('theme');
  if (q && THEME_MAP.has(q)) return q;
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t && THEME_MAP.has(t)) return t;
  } catch { /* ignore */ }
  return 'light';
}

function loadLastDarkTheme() {
  try {
    const t = localStorage.getItem(LAST_DARK_KEY);
    if (t && THEME_MAP.get(t)?.isDark) return t;
  } catch { /* ignore */ }
  return 'dark';
}

function syncMetaThemeColor(themeId) {
  const meta = document.querySelector('meta[name="theme-color"]');
  const entry = THEME_MAP.get(themeId);
  if (meta && entry) meta.setAttribute('content', entry.swatches[1]);
}

const state = {
  auth: {
    checked: false,
    loggedIn: false,
    username: null,
    mock: false
  },
  route: (location.hash.replace(/^#/, '') || 'dashboard'),
  theme: loadTheme(),
  sidebarOpen: false,
  sidebarCollapsed: false,
  snapshot: null,
  loading: false,
  lastError: null,
  rollback: null, // { label, deadlineMs, startedAt }
  toasts: []
};

const listeners = new Set();

export function getState() {
  return state;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(reason = 'update') {
  for (const fn of listeners) {
    try { fn(state, reason); } catch (e) { console.error('[store listener]', e); }
  }
}

export function setState(patch, reason = 'update') {
  Object.assign(state, patch);
  emit(reason);
}

export function setTheme(theme) {
  const valid = THEME_MAP.has(theme) ? theme : 'light';
  state.theme = valid;
  document.documentElement.setAttribute('data-theme', valid);
  syncMetaThemeColor(valid);
  try {
    localStorage.setItem(THEME_KEY, valid);
    if (THEME_MAP.get(valid)?.isDark) {
      localStorage.setItem(LAST_DARK_KEY, valid);
    }
  } catch { /* ignore */ }
  emit('theme');
}

export function toggleDarkMode() {
  if (isDarkTheme(state.theme)) {
    setTheme('light');
  } else {
    setTheme(loadLastDarkTheme());
  }
}

export function cycleTheme() {
  const idx = THEMES.findIndex((t) => t.id === state.theme);
  const next = THEMES[(idx + 1) % THEMES.length];
  setTheme(next.id);
}

export function navigate(route) {
  const clean = (route || 'dashboard').replace(/^#/, '');
  state.sidebarOpen = false;
  if (location.hash.replace(/^#/, '') !== clean) {
    location.hash = clean;
  } else if (state.route !== clean) {
    state.route = clean;
    emit('route');
  } else {
    emit('sidebar');
  }
}

window.addEventListener('hashchange', () => {
  state.route = location.hash.replace(/^#/, '') || 'dashboard';
  state.sidebarOpen = false;
  emit('route');
});

let toastSeq = 1;
export function pushToast(message, tone = 'info', durationMs = 4200) {
  const id = toastSeq++;
  state.toasts = [...state.toasts, { id, message, tone }];
  emit('toast');
  if (durationMs > 0) {
    setTimeout(() => dismissToast(id), durationMs);
  }
}

export function dismissToast(id) {
  state.toasts = state.toasts.filter((t) => t.id !== id);
  emit('toast');
}

export function openRollback(label, timeoutSec = 90) {
  state.rollback = {
    label,
    timeoutSec,
    deadlineMs: Date.now() + timeoutSec * 1000
  };
  emit('rollback');
}

export function closeRollback() {
  state.rollback = null;
  emit('rollback');
}

// Apply persisted theme immediately on load
document.documentElement.setAttribute('data-theme', state.theme);
syncMetaThemeColor(state.theme);
