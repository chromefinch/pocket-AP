// AdGuard Home View — Turnkey network-wide DNS ad & tracker blocking
// with live query/block telemetry, filter list status, custom rules,
// service controls, and Travel Safeguards (Captive Portal bypass) visibility.

import { esc, icon } from '../utils/dom.js';
import {
  toggleAdguardHome,
  saveAdguardRules,
  refreshAdguardFilters,
  setupAdguardHome,
  controlService
} from '../api/openwrt.js';
import { pushToast } from '../state/store.js';

const STARTER_RULES = [
  '||metrics.icloud.com^',
  '||telemetry.microsoft.com^',
  '||ads-api.tiktok.com^',
  '||analytics.tiktok.com^',
  '||app-measurement.com^'
];

function fmtDate(iso) {
  if (!iso) return 'Pending';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '—';
  }
}

export const adblockView = {
  id: 'adblock',
  title: 'AdGuard Home',

  render(container, state, { refresh }) {
    const snap = state.snapshot;
    if (!snap) {
      container.innerHTML = `<div class="card"><div class="card-body">Loading AdGuard Home status…</div></div>`;
      return;
    }

    const ab = snap.adblock || {};
    const agh = ab.agh || {};
    const stats = agh.stats || {};
    const filters = Array.isArray(agh.filters) ? agh.filters : [];
    const topBlocked = Array.isArray(stats.top_blocked_domains) ? stats.top_blocked_domains : [];
    const userRules = Array.isArray(agh.user_rules) ? agh.user_rules : [];
    const pm = snap.capabilities?.pkg_manager === 'opkg' ? 'opkg install' : 'apk add';

    const routerHost = (window.location.hostname && window.location.hostname !== 'localhost')
      ? window.location.hostname
      : (snap.localNet?.ip || '192.168.1.1');
    const aghUiUrl = `http://${routerHost}:${agh.ui_port || 3000}/`;

    const isActive = !!ab.active;
    const isPortalBypassed = !!ab.portalBypassed;
    const statusPillCls = isPortalBypassed ? 'warn' : isActive ? 'good' : agh.running ? 'info' : '';
    const statusPillText = isPortalBypassed
      ? 'Bypassed (Captive Portal)'
      : isActive
        ? `Protecting (${Number(agh.total_rules || 0).toLocaleString()} rules)`
        : !agh.installed
          ? 'Not Installed'
          : !agh.running
            ? 'Service Stopped'
            : 'DNS Bypassed (Paused)';

    container.innerHTML = `
      <!-- Main AdGuard Home Control Card -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">
            ${icon('adblock')} AdGuard Home
            ${agh.version ? `<span class="pill">v${esc(agh.version)}</span>` : ''}
            ${agh.doh_active ? `<span class="pill good" title="Upstream DNS encrypted via DNS-over-HTTPS">DoH Encrypted</span>` : agh.dot_active ? `<span class="pill good">DoT Encrypted</span>` : ''}
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <span class="pill ${statusPillCls}">${esc(statusPillText)}</span>
            ${agh.running ? `
              <a class="btn btn-sm" href="${esc(aghUiUrl)}" target="_blank" rel="noopener noreferrer">
                ${icon('external', 'icon-sm')} Open AdGuard UI
              </a>
            ` : ''}
          </div>
        </div>

        <div class="card-body">
          ${!agh.installed ? (() => {
            const tier = snap.installTier || {};
            const memMb = tier.mem_mb || Math.round((snap.system?.memTotalBytes || 0) / (1024 * 1024));
            const flashFreeMb = tier.flash_free_mb != null
              ? tier.flash_free_mb
              : (snap.system?.rootTotalKb ? Math.round((snap.system.rootTotalKb - snap.system.rootUsedKb) / 1024) : null);
            const hwLimited = (memMb > 0 && memMb < 220) || (flashFreeMb != null && flashFreeMb < 50) || tier.tier === 'core' || tier.tier === 'standard';
            return `
              <div class="banner warn">
                ${icon('alert')}
                <div>
                  ${hwLimited ? `
                    <strong>AdGuard Home was skipped on this device (${esc(tier.label || 'Compact Hardware')}).</strong>
                    <div style="margin-top:4px;">
                      AdGuard Home requires <strong>≥220 MB RAM</strong> and <strong>≥50 MB free overlay flash</strong> (detected: ${memMb ? `${memMb} MB RAM` : 'compact RAM'}${flashFreeMb != null ? `, ${flashFreeMb} MB free flash` : ''}). Skipping it protects router stability and keeps flash headroom free for core travel-router features.
                    </div>
                  ` : `
                    <strong>AdGuard Home is not installed on this router.</strong>
                    Re-run <code>./scripts/deploy.sh</code> (with WAN connected) or install manually via <code>${esc(pm)} adguardhome</code>.
                  `}
                </div>
              </div>
            `;
          })() : ''}

          ${agh.installed && !agh.configured ? `
            <div class="banner info" style="align-items:center; justify-content:space-between; flex-wrap:wrap;">
              <div>
                <strong>AdGuard Home is installed but not initialized yet.</strong>
                Click Initialize to write the turnkey travel-router config (<code>127.0.0.1:5353</code> + encrypted DoH + 3 blocklists) and wire <code>dnsmasq</code>.
              </div>
              <button type="button" class="btn btn-primary btn-sm" id="agh-setup-btn">Initialize AdGuard Home</button>
            </div>
          ` : ''}

          ${isPortalBypassed ? `
            <div class="banner warn">
              ${icon('alert')}
              <div>
                <strong>Temporarily Bypassed by Travel Safeguards (Captive Portal Login Mode):</strong>
                LAN DNS is currently routed directly to the hotel/guest DHCP server so captive portal login pages load cleanly. AdGuard Home protection will <strong>automatically re-engage</strong> as soon as internet access is confirmed.
              </div>
            </div>
          ` : ''}

          ${agh.auth_required ? `
            <div class="banner info">
              ${icon('lock')}
              <div>
                <strong>AdGuard Home Web Authentication Enabled:</strong>
                Live query stats and custom rules are protected by your AdGuard Home login. Use <a href="${esc(aghUiUrl)}" target="_blank" rel="noopener noreferrer">Open AdGuard UI</a> to manage filters directly; DNS routing &amp; service controls below still work normally.
              </div>
            </div>
          ` : ''}

          <div style="display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; padding:4px 0 12px; border-bottom:1px solid var(--border); margin-bottom:14px;">
            <label class="switch">
              <input type="checkbox" id="agh-master-toggle" ${agh.dns_forwarded || isPortalBypassed ? 'checked' : ''} ${!agh.installed || isPortalBypassed ? 'disabled' : ''}>
              <span class="switch-track"></span>
              <span>
                <strong>Network-Wide Ad &amp; Tracker Blocking</strong>
                <div class="hint">Routes <code>dnsmasq :53</code> → AdGuard Home <code>127.0.0.1:${agh.dns_port || 5353}</code> (keeps DHCP, <code>.lan</code> hostnames &amp; Exact DNS intact).</div>
              </span>
            </label>

            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              ${agh.installed ? `
                <button type="button" class="btn btn-sm" id="agh-refresh-lists" ${!agh.running || agh.auth_required ? 'disabled' : ''}>
                  ${icon('refresh', 'icon-sm')} Update Filter Lists
                </button>
                <button type="button" class="btn btn-sm" data-agh-svc="${agh.running ? 'stop' : 'start'}">
                  ${agh.running ? 'Stop Service' : 'Start Service'}
                </button>
                <button type="button" class="btn btn-sm" data-agh-svc="restart">Restart</button>
              ` : ''}
            </div>
          </div>

          <!-- 4-Up Live Telemetry Row -->
          <div class="grid-4">
            <div class="metric-card">
              <div class="metric-label">DNS Queries (24h)</div>
              <div class="metric-val mono">${Number(stats.num_dns_queries || 0).toLocaleString()}</div>
              <div class="metric-sub">Processed via port ${agh.dns_port || 5353}</div>
            </div>
            <div class="metric-card">
              <div class="metric-label">Blocked Ads &amp; Trackers</div>
              <div class="metric-val mono">${Number(stats.num_blocked_filtering || 0).toLocaleString()} <span style="font-size:0.85rem; color:var(--accent);">(${Number(stats.blocked_pct || 0).toFixed(1)}%)</span></div>
              <div class="meter"><div class="meter-fill" style="width:${Math.min(100, Number(stats.blocked_pct || 0)).toFixed(1)}%;"></div></div>
            </div>
            <div class="metric-card">
              <div class="metric-label">Active Filter Rules</div>
              <div class="metric-val mono">${Number(agh.total_rules || 0).toLocaleString()}</div>
              <div class="metric-sub">${filters.filter((f) => f.enabled).length} active list${filters.filter((f) => f.enabled).length === 1 ? '' : 's'} + ${userRules.length} custom</div>
            </div>
            <div class="metric-card">
              <div class="metric-label">Avg Lookup &amp; Upstream</div>
              <div class="metric-val mono">${Number(stats.avg_processing_time_ms || 0).toFixed(1)} ms</div>
              <div class="metric-sub">${agh.doh_active ? 'Encrypted DoH (HTTPS)' : agh.dot_active ? 'Encrypted DoT (TLS)' : 'Plain DNS'} · ${isPortalBypassed ? 'Portal Bypass' : 'Auto-Bypass Ready'}</div>
            </div>
          </div>

          ${(agh.upstream_dns || []).length ? `
            <div style="margin-top:12px; padding:9px 12px; background:var(--surface-alt); border:1px solid var(--border); border-radius:var(--radius-sm); display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; font-size:0.8rem;">
              <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                <span class="pill ${agh.doh_active || agh.dot_active ? 'good' : ''}">${agh.doh_active ? 'DoH Upstreams' : 'Upstreams'}</span>
                ${(agh.upstream_dns || []).map((u) => `<code style="font-size:0.78rem;">${esc(u)}</code>`).join(' · ')}
              </div>
              ${(agh.upstream_stats || []).length ? `
                <div class="hint mono">
                  ${(agh.upstream_stats || []).slice(0, 3).map((s) => `${esc(s.server.replace(/^https?:\/\//, '').replace(/:443\/dns-query$/, ''))}: ${Number(s.count || 0).toLocaleString()}`).join(' · ')}
                </div>
              ` : ''}
            </div>
          ` : ''}
        </div>
        <div class="card-footer">
          <span>Travel Safeguards integration: Captive Portal Login Mode automatically bypasses AdGuard Home (<code>noresolv=0</code>) during hotel sign-in and restores it once online.</span>
          <span class="mono">Web UI: :${agh.ui_port || 3000} · DNS: 127.0.0.1:${agh.dns_port || 5353}</span>
        </div>
      </div>

      <!-- Active Filter Lists & Top Blocked Domains -->
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div class="card-title">${icon('adblock')} Active Blocklists</div>
            <span class="pill">${filters.length} lists</span>
          </div>
          <div class="card-body">
            ${filters.length ? `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Filter List</th><th>Rules</th><th>Updated</th><th>Status</th></tr></thead>
                  <tbody>
                    ${filters.map((f) => `
                      <tr>
                        <td><strong>${esc(f.name)}</strong></td>
                        <td class="mono">${Number(f.rules_count || 0).toLocaleString()}</td>
                        <td class="hint mono">${esc(fmtDate(f.last_updated))}</td>
                        <td><span class="pill ${f.enabled ? 'good' : ''}">${f.enabled ? 'Active' : 'Off'}</span></td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            ` : `<div style="color:var(--text-dim); padding:16px 0; text-align:center;">${agh.running ? 'No filter lists configured yet — click Update Filter Lists or open the AdGuard UI.' : 'Start AdGuard Home to view active filter lists.'}</div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title">${icon('chart')} Top Blocked Domains (24h)</div>
            <span class="pill">${topBlocked.length} shown</span>
          </div>
          <div class="card-body">
            ${topBlocked.length ? `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Domain</th><th style="text-align:right;">Blocked Hits</th></tr></thead>
                  <tbody>
                    ${topBlocked.map((b) => `
                      <tr>
                        <td class="mono">${esc(b.domain)}</td>
                        <td class="mono" style="text-align:right;"><strong>${Number(b.count || 0).toLocaleString()}</strong></td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            ` : `<div style="color:var(--text-dim); padding:16px 0; text-align:center;">No blocked queries recorded yet.</div>`}
          </div>
        </div>
      </div>

      <!-- Custom Filtering Rules (Synced directly to AdGuard Home) -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">${icon('sliders')} Custom Filtering Rules</div>
          <span class="pill">${userRules.length} rules</span>
        </div>
        <div class="card-body">
          <form id="agh-rules-form">
            <div class="field">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                <label for="agh-rules">Block or Allow Rules (one per line)</label>
                <button type="button" class="btn btn-sm" id="agh-add-starter">Add Common Telemetry Rules</button>
              </div>
              <textarea id="agh-rules" name="rules" rows="7" placeholder="||example-ads.com^&#10;@@||allowed-site.com^&#10;tracker.example.net" ${!agh.running || agh.auth_required ? 'disabled' : ''}>${esc(userRules.join('\n'))}</textarea>
              <div class="hint">Supports AdGuard syntax (<code>||domain.com^</code> to block, <code>@@||domain.com^</code> to allowlist) or plain domains (auto-wrapped as <code>||domain^</code>).</div>
            </div>
            <div style="margin-top:12px; display:flex; justify-content:flex-end;">
              <button type="submit" class="btn btn-primary" id="agh-save-rules" ${!agh.running || agh.auth_required ? 'disabled' : ''}>Save Custom Rules</button>
            </div>
          </form>
        </div>
      </div>
    `;

    container.querySelector('#agh-setup-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Initializing…';
      try {
        const res = await setupAdguardHome();
        if (res?.ok) {
          pushToast('AdGuard Home configured and wired to dnsmasq!', 'good');
        } else {
          pushToast(res?.error || 'AdGuard Home setup failed.', 'crit');
        }
        refresh();
      } catch (err) {
        pushToast(err.message, 'crit');
        btn.disabled = false;
        btn.textContent = 'Initialize AdGuard Home';
      }
    });

    container.querySelector('#agh-master-toggle')?.addEventListener('change', async (e) => {
      const toggle = e.currentTarget;
      const enable = toggle.checked;
      toggle.disabled = true;
      try {
        const res = await toggleAdguardHome(enable);
        if (res?.ok) {
          pushToast(enable ? 'AdGuard Home DNS filtering enabled.' : 'AdGuard Home DNS filtering bypassed (using upstream DNS).', enable ? 'good' : 'info');
        } else {
          pushToast(res?.error || 'Could not toggle AdGuard Home.', 'crit');
        }
        refresh();
      } catch (err) {
        pushToast(err.message, 'crit');
        toggle.checked = !enable;
        toggle.disabled = false;
      }
    });

    container.querySelector('#agh-refresh-lists')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Updating…';
      try {
        const res = await refreshAdguardFilters();
        pushToast(res?.ok ? `Filter lists refreshed (${Number(res.status?.total_rules || 0).toLocaleString()} total rules).` : 'Filter refresh failed.', res?.ok ? 'good' : 'warn');
        refresh();
      } catch (err) {
        pushToast(err.message, 'crit');
        btn.disabled = false;
        btn.textContent = 'Update Filter Lists';
      }
    });

    container.querySelectorAll('[data-agh-svc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await controlService('adguardhome', btn.dataset.aghSvc);
          pushToast(`Sent ${btn.dataset.aghSvc} to AdGuard Home.`, 'info');
          setTimeout(refresh, 1500);
        } catch (err) {
          pushToast(err.message, 'crit');
          btn.disabled = false;
        }
      });
    });

    container.querySelector('#agh-add-starter')?.addEventListener('click', () => {
      const ta = container.querySelector('#agh-rules');
      if (!ta) return;
      const existing = new Set(ta.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
      for (const r of STARTER_RULES) existing.add(r);
      ta.value = [...existing].join('\n');
    });

    container.querySelector('#agh-rules-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ta = container.querySelector('#agh-rules');
      const btn = container.querySelector('#agh-save-rules');
      btn.disabled = true;
      btn.textContent = 'Saving…';
      const rules = (ta?.value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      try {
        const res = await saveAdguardRules(rules);
        pushToast(res?.ok ? `Saved ${res.count} custom AdGuard Home rules.` : 'Could not save rules.', res?.ok ? 'good' : 'warn');
        refresh();
      } catch (err) {
        pushToast(err.message, 'crit');
        btn.disabled = false;
        btn.textContent = 'Save Custom Rules';
      }
    });
  },

  onUpdate(container, state, ctx) {
    // Keep live 24h query/block stats and rule counts updating on 5s polls
    // without interrupting typing inside the Custom Filtering Rules textarea.
    const activeEl = document.activeElement;
    if (activeEl && activeEl.id === 'agh-rules') return;
    this.render(container, state, ctx);
  }
};
