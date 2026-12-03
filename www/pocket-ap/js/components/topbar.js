// Authentic RaspAP Top Navbar (SB-Admin style) with Theme selector, Dark Mode switch, sync status, and GL.iNet-style LuCI shortcut.

import { esc, icon } from '../utils/dom.js';
import { navigate, THEMES, isDarkTheme } from '../state/store.js';

export function renderTopbar(state) {
  const snap = state.snapshot;
  const pending = snap?.uciChanges?.count || 0;
  const host = snap?.board?.hostname || '';
  const isDark = isDarkTheme(state.theme);
  const coreThemes = THEMES.filter((t) => t.group === 'Pocket-AP');
  const termThemes = THEMES.filter((t) => t.group === 'Terminals');
  const bpyThemes = THEMES.filter((t) => t.group === 'bpytop');

  return `
    <header class="topbar">
      <div class="topbar-left">
        <a href="#dashboard" class="navbar-brand" data-nav="dashboard">
          <span class="brand-badge">${icon('hotspot')}</span>
          <span class="navbar-brand-text">Pocket-AP</span>
        </a>
        <button class="btn btn-ghost btn-icon topbar-menu-btn" data-action="toggle-sidebar" title="Toggle sidebar" aria-label="Toggle sidebar">
          ${icon('menu')}
        </button>
        ${host ? `<span class="pill topbar-host-pill">${esc(host)}</span>` : ''}
        ${pending > 0 ? `
          <span class="pill warn topbar-uci-pill" title="Uncommitted UCI changes detected (e.g. from LuCI)">
            ${icon('alert', 'icon-sm')} <span>${pending}</span><span class="topbar-btn-label"> pending UCI</span>
          </span>
        ` : ''}
      </div>

      <div class="topbar-right">
        <button class="btn btn-sm" data-action="refresh" ${state.loading ? 'disabled' : ''} title="Sync live state from OpenWrt" aria-label="Sync">
          ${icon('refresh', 'icon-sm')}
          <span class="topbar-btn-label">${state.loading ? 'Syncing…' : 'Sync'}</span>
        </button>

        <button class="btn btn-sm topbar-luci-btn ${state.route === 'luci' ? 'btn-primary' : ''}" data-nav="luci" title="Open LuCI Advanced Settings" aria-label="LuCI">
          ${icon('sliders', 'icon-sm')}
          <span class="topbar-btn-label">LuCI</span>
        </button>

        <select class="topbar-theme-select" data-action="select-theme" title="Switch color theme" aria-label="Color theme">
          <optgroup label="Pocket-AP">
            ${coreThemes.map((t) => `<option value="${esc(t.id)}" ${state.theme === t.id ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
          </optgroup>
          <optgroup label="GNOME &amp; Terminals">
            ${termThemes.map((t) => `<option value="${esc(t.id)}" ${state.theme === t.id ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
          </optgroup>
          <optgroup label="bpytop Themes">
            ${bpyThemes.map((t) => `<option value="${esc(t.id)}" ${state.theme === t.id ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
          </optgroup>
        </select>

        <label class="switch topbar-dark-switch" title="Quick Toggle Light / Dark" style="margin:0 2px;">
          <input type="checkbox" data-action="toggle-dark" ${isDark ? 'checked' : ''}>
          <span class="switch-track"></span>
          ${icon(isDark ? 'sun' : 'moon', 'icon-sm')}
        </label>

        <button class="btn btn-sm btn-ghost" data-action="logout" title="Sign out (${esc(state.auth.username || 'root')})" aria-label="Sign out">
          ${icon('logout', 'icon-sm')}
        </button>
      </div>
    </header>
  `;
}

export function bindTopbarEvents(root, handlers) {
  root.querySelector('[data-action="toggle-sidebar"]')?.addEventListener('click', handlers.onToggleSidebar);
  root.querySelector('[data-action="refresh"]')?.addEventListener('click', handlers.onRefresh);
  root.querySelector('[data-action="select-theme"]')?.addEventListener('change', (e) => {
    handlers.onSelectTheme?.(e.target.value);
  });
  root.querySelector('[data-action="toggle-dark"]')?.addEventListener('change', handlers.onToggleDark);
  root.querySelector('[data-action="logout"]')?.addEventListener('click', handlers.onLogout);
  root.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      navigate(el.dataset.nav);
    });
  });
}
