// Wi-Fi Client (Travel Repeater) View — RaspAP Card-Grid Wi-Fi Manager + Saved Profiles + Hotel Captive Portal Toolkit.

import { esc, icon, fmtUptime, renderSignalBars } from '../utils/dom.js';
import {
  scanWifiNetworks, joinWifiRepeater, disconnectWifiRepeater, runDiagnostic,
  saveWifiProfiles, setDnsRebindProtection, cloneMacAddress, normalizeUnicastMac,
  normalizeTtl, setTtlConfig, startPortalMode, stopPortalMode, probePortalMode,
  savePortalAutoLoginConfig, runPortalAutoLogin, clearPortalAutoLoginTrip, syncApSta
} from '../api/openwrt.js';
import { openRollback, pushToast } from '../state/store.js';

let scanResults = [];
let scanning = false;
let scanError = '';
let portalResult = null;
let autoLoginBusy = false;
let autoLoginLatest = null;
let activeTab = 'nearby'; // 'nearby' | 'saved' | 'portal'
// Preserve unsaved Generated/Custom MAC, TTL & passphrase drafts across re-renders
const draftMacs = new Map();
const draftKeys = new Map();
const draftTtls = new Map();

const TTL_PRESETS = ['0', '65', '64', '63', '128', '127'];

function cardDraftKey(ssid, radioId) {
  return `${ssid || ''}::${radioId || ''}`;
}

function renderTtlFieldHtml(ttlNum, disabled = false) {
  const n = Number(ttlNum || 0);
  const strVal = n > 0 ? String(n) : '0';
  const isPreset = TTL_PRESETS.includes(strVal);
  const selVal = isPreset ? strVal : 'custom';
  const customVal = isPreset ? '' : strVal;
  return `
    <div class="field" style="margin-bottom:4px;">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
        <label>Client TTL</label>
        <span class="hint" data-ttl-badge style="font-size:0.72rem; ${n > 0 ? 'color:var(--accent); font-weight:600;' : ''}">${n > 0 ? `TTL ${n}` : 'Default'}</span>
      </div>
      <div class="input-row">
        <select name="ttl_preset" style="font-size:0.78rem;" ${disabled ? 'disabled' : ''}>
          <option value="0" ${selVal === '0' ? 'selected' : ''}>Off (Default pass-through)</option>
          <option value="65" ${selVal === '65' ? 'selected' : ''}>65 · iOS/Android/macOS +1 ★ Best (Hotspot)</option>
          <option value="64" ${selVal === '64' ? 'selected' : ''}>64 · macOS/Linux/iOS/Android ★ Best (Hotel)</option>
          <option value="63" ${selVal === '63' ? 'selected' : ''}>63 · macOS / Linux / iOS / Android − 1</option>
          <option value="128" ${selVal === '128' ? 'selected' : ''}>128 · Windows (10/11) Direct</option>
          <option value="127" ${selVal === '127' ? 'selected' : ''}>127 · Windows (10/11) − 1</option>
          <option value="custom" ${selVal === 'custom' ? 'selected' : ''}>Custom TTL (1–255)…</option>
        </select>
        <input type="number" name="ttl_custom" class="mono" min="1" max="255" placeholder="65" value="${esc(customVal)}" style="width:74px; flex:0 0 74px; font-size:0.78rem; display:${selVal === 'custom' ? 'block' : 'none'};" ${disabled ? 'disabled' : ''}>
      </div>
    </div>
  `;
}

function readFormTtl(form) {
  const sel = form?.querySelector('select[name="ttl_preset"]');
  const custom = form?.querySelector('input[name="ttl_custom"]');
  if (!sel) return 0;
  if (sel.value === 'custom') return normalizeTtl(custom?.value || '0');
  return normalizeTtl(sel.value);
}

function randomLocallyAdministeredMac() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  bytes[0] = (bytes[0] & 0xfe) | 0x02; // unicast + locally administered
  return [...bytes].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':');
}

export const wifiClientView = {
  id: 'wifi-client',
  title: 'Wi-Fi Client',

  render(container, state, { refresh }) {
    const snap = state.snapshot;
    if (!snap) {
      container.innerHTML = `<div class="card"><div class="card-body">Loading Wi-Fi client status…</div></div>`;
      return;
    }

    const sta = snap.sta;
    const portal = snap.portal || { active: false };
    const portalAuto = snap.portalAutoLogin || { config: {}, last: null, curl_installed: false, helper_installed: false };
    const alCfg = portalAuto.config || {};
    const alLast = autoLoginLatest || portalAuto.last || null;
    const savedProfiles = snap.travel?.wifiProfiles ?? [];
    const ownSsids = new Set(snap.radios.map((r) => r.ssid).filter(Boolean));
    const rebindOn = snap.travel?.rebindProtection !== false;
    const radioById = new Map(snap.radios.map((r) => [r.id, r]));
    const staNeedsSync = !!(sta.sharedWithAp && (sta.apStateOnRadio === 'desync' || sta.widthConflict || sta.channelConflict));

    const findSaved = (ssid, radioId) =>
      savedProfiles.find((p) => p.ssid === ssid && (!radioId || p.radioId === radioId)) ||
      savedProfiles.find((p) => p.ssid === ssid) || null;

    container.innerHTML = `
      <!-- Active Repeater Uplink Banner Card -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">${icon('wifi')} Wi-Fi Client (Travel Repeater)</div>
          <div style="display:flex; gap:8px; align-items:center;">
            <span class="pill ${sta.wwanUp ? 'good' : sta.configured ? 'warn' : ''}" data-sta-pill>
              ${sta.wwanUp ? `Connected: ${esc(sta.ssid)}` : sta.configured ? (sta.disabled ? 'Disconnected' : 'Connecting…') : 'Idle'}
            </span>
            <button type="button" class="btn btn-sm" id="btn-scan" ${scanning ? 'disabled' : ''}>
              ${scanning ? '<span class="spinner spinner-sm"></span> Scanning…' : `${icon('refresh', 'icon-sm')} Scan Nearby`}
            </button>
          </div>
        </div>

        <div class="card-body">
          ${sta.configured ? `
            <div class="grid-2" style="margin-bottom:14px;">
              <div class="kv-box">
                <div class="kv-row"><span class="kv-k">Upstream SSID</span><span class="kv-v" data-sta-ssid>${esc(sta.ssid || '—')}</span></div>
                <div class="kv-row"><span class="kv-k">Radio / Channel</span><span class="kv-v" data-sta-radio>${esc(sta.device || '—')}${radioById.get(sta.device)?.busType ? ` [${esc(radioById.get(sta.device).busType)}]` : ''} ${sta.bandLabel ? `(${esc(sta.bandLabel)})` : ''} ${sta.channel ? `• Ch ${esc(sta.channel)}` : ''}${sta.widthMhz ? ` • ${sta.widthMhz} MHz` : ''}${sta.isDfs ? ' <span class="pill warn" style="margin-left:4px;">DFS</span>' : ''}</span></div>
                <div class="kv-row"><span class="kv-k">Signal / Mode</span><span class="kv-v" data-sta-signal>${sta.signal ? `${renderSignalBars(sta.signal)} ${sta.signal} dBm` : '—'} ${sta.crossBandOptimal ? '<span class="pill good" style="margin-left:6px;">Cross-Band</span>' : sta.sharedWithAp ? `<span class="pill ${staNeedsSync || sta.isDfs ? 'warn' : 'info'}" style="margin-left:6px;">Shared AP+STA</span>` : ''}</span></div>
              </div>
              <div class="kv-box">
                <div class="kv-row"><span class="kv-k">WWAN IPv4</span><span class="kv-v" data-sta-ip>${esc(sta.ipv4 || 'Pending DHCP')}</span></div>
                <div class="kv-row"><span class="kv-k">Gateway</span><span class="kv-v" data-sta-gw>${esc(sta.gateway || '—')}</span></div>
                <div class="kv-row"><span class="kv-k">Client MAC</span><span class="kv-v mono" style="font-size:0.84rem;" data-sta-mac>${esc(sta.liveMac || sta.customMac || '—')}${sta.customMac ? ' <span class="pill accent" style="margin-left:5px;">Custom</span>' : sta.liveMac ? ' <span class="pill" style="margin-left:5px;">Factory</span>' : ''}</span></div>
                <div class="kv-row"><span class="kv-k">Client TTL</span><span class="kv-v mono" style="font-size:0.84rem;" data-sta-ttl>${sta.ttl > 0 ? `TTL ${esc(sta.ttl)} <span class="pill accent" style="margin-left:5px;">Spoofed</span>` : 'Default <span class="pill" style="margin-left:5px;">Pass-through</span>'}</span></div>
                <div class="kv-row"><span class="kv-k">Uptime</span><span class="kv-v" data-sta-uptime>${sta.wwanUp ? esc(fmtUptime(sta.uptime)) : '—'}</span></div>
              </div>
            </div>

            ${sta.sharedWithAp && (staNeedsSync || sta.isDfs) ? `
              <div class="banner warn" style="margin-bottom:14px;">
                ${icon('alert')}
                <div style="flex:1;">
                  <strong>Same-Radio AP+STA Concurrency Notice (<code>${esc(sta.device)}</code>):</strong>
                  ${sta.apStateOnRadio === 'desync'
                    ? 'Hotspot AP link on this radio is down while Wi-Fi Client is connected. Click <strong>Resync AP+STA</strong> to recover.'
                    : sta.widthConflict
                      ? `Hotspot channel width exceeds the upstream AP (${sta.widthMhz} MHz). Click <strong>Resync AP+STA</strong> to align.`
                      : sta.isDfs
                        ? `Upstream AP is on DFS channel ${esc(sta.channel)}. For best stability, connect on the other band or a non-DFS channel.`
                        : 'Radio channel differs from upstream STA channel. Click <strong>Resync AP+STA</strong> to align.'}
                </div>
                ${staNeedsSync ? `<button type="button" class="btn btn-sm btn-primary" id="btn-sta-resync">Resync AP+STA</button>` : ''}
              </div>
            ` : ''}

            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:16px;">
              ${portal.active ? `
                <button type="button" class="btn btn-sm btn-danger" id="btn-portal-stop">Restore Protection Now</button>
              ` : `
                <button type="button" class="btn btn-sm btn-primary" id="btn-portal-start">Start Captive Portal Login Mode</button>
              `}
              <button type="button" class="btn btn-sm" id="btn-portal-check">Check Internet / Portal</button>
              <a class="btn btn-sm" href="${esc((portal.portal_url && /^https?:\/\//i.test(portal.portal_url)) ? portal.portal_url : 'http://neverssl.com/')}" target="_blank" rel="noopener noreferrer">${icon('external', 'icon-sm')} Open Hotel Login</a>
              <button type="button" class="btn btn-sm" id="btn-sta-disable" ${sta.disabled ? 'disabled' : ''}>Disconnect</button>
              <button type="button" class="btn btn-sm btn-danger" id="btn-sta-forget">Forget Active</button>
            </div>
          ` : ''}

          ${portalResult ? `
            <div class="banner ${portalResult.ok ? 'good' : portalResult.captive_suspected ? 'warn' : 'crit'}">
              <div>
                <strong>${portalResult.ok ? 'Online — No Captive Portal' : portalResult.captive_suspected ? 'Captive Portal Detected' : 'No Internet Response'}:</strong>
                ${portalResult.ok
                  ? 'Direct internet reachability verified.'
                  : (portalResult.portal_url && /^https?:\/\//i.test(portalResult.portal_url))
                    ? `Redirected to <a href="${esc(portalResult.portal_url)}" target="_blank" rel="noopener noreferrer">${esc(portalResult.portal_url)}</a>. Click <strong>Start Captive Portal Login Mode</strong> to temporarily allow hotel DNS and auto-restore once signed in.`
                    : 'Click <strong>Start Captive Portal Login Mode</strong> above to pin WWAN DNS, pause rebind/adblock temporarily, and auto-revert once signed in.'}
              </div>
            </div>
          ` : ''}

          <div class="tabs">
            <button type="button" class="tab-btn ${activeTab === 'nearby' ? 'active' : ''}" data-tab="nearby">Nearby Networks (${scanResults.length})</button>
            <button type="button" class="tab-btn ${activeTab === 'saved' ? 'active' : ''}" data-tab="saved">Known Networks (${savedProfiles.length})</button>
            <button type="button" class="tab-btn ${activeTab === 'portal' ? 'active' : ''}" data-tab="portal">Captive Portal & MAC Clone</button>
          </div>

          ${activeTab === 'nearby' || activeTab === 'saved' ? `
            <details style="margin-bottom:12px; background:var(--surface-2); border:1px solid var(--border); border-radius:var(--radius-sm); padding:8px 12px;">
              <summary style="cursor:pointer; font-size:0.82rem; font-weight:600; color:var(--text-muted); user-select:none;">
                Client TTL Guide — Which OS preset has the best chance of success?
              </summary>
              <div class="hint" style="margin-top:8px; line-height:1.5;">
                <strong>Default OS TTLs:</strong> macOS, iOS, Android, Linux, and ChromeOS all default to <code>64</code>; Windows 10/11 defaults to <code>128</code>. Every router hop subtracts <code>1</code>.<br>
                • <strong><code>65</code> (iOS / Android / macOS + 1) — ★ Best for Phone Hotspots &amp; Carriers:</strong> Your phone subtracts 1 hop, so packets hit the cellular carrier at <code>64</code> (identical to native on-device phone traffic). Pair with WireGuard VPN for maximum carrier bypass.<br>
                • <strong><code>64</code> (macOS / Linux / iOS / Android Direct) — ★ Best for Hotel / Airport Wi-Fi:</strong> Makes all devices behind Pocket-AP leave the router at uniform <code>64</code>, hiding the extra NAT hop and eliminating mixed-OS (63/127) fingerprints.<br>
                • <strong><code>63</code> (macOS / Linux / iOS / Android − 1) &amp; <code>127</code> (Windows − 1):</strong> Standard single-hop OS values; normalizes all LAN devices behind one consistent OS signature (<code>63</code> or <code>127</code>) when upstream networks expect 1 hop or block mixed TTLs.<br>
                • <strong><code>128</code> (Windows Direct):</strong> Makes all devices behind Pocket-AP appear as a single directly attached Windows PC.
              </div>
            </details>
          ` : ''}

          <!-- TAB 1: RaspAP-style Nearby Wi-Fi Card Grid -->
          ${activeTab === 'nearby' ? `
            ${scanError ? `<div class="banner crit">${esc(scanError)}</div>` : ''}
            ${scanResults.length === 0 ? `
              <p style="color:var(--text-muted);">
                ${scanning
                  ? 'Scanning 2.4 GHz and 5 GHz bands via OpenWrt iwinfo…'
                  : 'Click <strong>Scan Nearby</strong> above to discover nearby hotel, airport, or cafe Wi-Fi networks.'}
              </p>
            ` : `
              <div class="card-grid">
                ${scanResults.map((n, idx) => {
                  const isOwn = ownSsids.has(n.ssid);
                  const isConnected = sta.wwanUp && sta.ssid === n.ssid && sta.device === n.radioId;
                  const saved = findSaved(n.ssid, n.radioId);
                  const targetRadio = radioById.get(n.radioId);
                  const willShare = !!targetRadio?.configEnabled;
                  const anyOtherApOn = snap.radios.some((r) => r.id !== n.radioId && r.configEnabled);
                  const modeHint = willShare
                    ? 'Shared Radio (auto-syncs Ch & Width)'
                    : anyOtherApOn
                      ? 'Cross-Band (Optimal)'
                      : 'Dedicated Radio';
                  const dKey = cardDraftKey(n.ssid, n.radioId);
                  const macVal = draftMacs.has(dKey)
                    ? draftMacs.get(dKey)
                    : (saved?.macaddr || (isConnected ? sta.customMac : '') || '');
                  const ttlVal = draftTtls.has(dKey)
                    ? draftTtls.get(dKey)
                    : (saved?.ttl ?? (isConnected ? sta.ttl : 0) ?? 0);
                  const keyVal = draftKeys.has(dKey) ? draftKeys.get(dKey) : (saved?.key || '');
                  return `
                    <form class="wifi-card ${isConnected ? 'connected' : ''}" data-join-idx="${idx}" data-draft-key="${esc(dKey)}">
                      <div class="wifi-card-head">
                        <div class="wifi-card-ssid" title="${esc(n.ssid)}">${icon('wifi', 'icon-sm')} ${esc(n.ssid)}</div>
                        ${isConnected
                          ? '<span class="pill good">Connected</span>'
                          : isOwn
                            ? '<span class="pill warn">Own AP</span>'
                            : n.isDfs && willShare
                              ? '<span class="pill warn" title="5 GHz DFS channel on shared AP+STA radio">DFS</span>'
                              : saved
                                ? '<span class="pill accent">Saved</span>'
                                : ''}
                      </div>

                      <div class="wifi-meta-grid">
                        <div class="wifi-meta-k">Band / Ch</div><div>${esc(n.bandLabel)}${radioById.get(n.radioId)?.busType ? ` (${esc(radioById.get(n.radioId).busType)})` : ''} • Ch ${esc(n.channel)}${n.isDfs ? ' (DFS)' : ''}</div>
                        <div class="wifi-meta-k">Width</div><div>${n.widthMhz ? `${n.widthMhz} MHz` : '20 MHz'}</div>
                        <div class="wifi-meta-k">RSSI</div><div>${renderSignalBars(n.signal)} <span class="mono">${n.signal} dBm</span></div>
                        <div class="wifi-meta-k">Security</div><div>${n.locked ? esc(n.encDesc) : 'Open'}</div>
                        <div class="wifi-meta-k">Radio</div><div style="color:${willShare ? 'var(--warn)' : 'var(--good)'};">${esc(modeHint)}</div>
                      </div>

                      <div class="field" style="margin-bottom:4px;">
                        <label>Passphrase</label>
                        <div class="input-row">
                          <input type="password" name="key" autocomplete="off" value="${esc(keyVal)}" ${!n.locked || isOwn ? 'disabled' : ''} placeholder="${isOwn ? 'This router’s own hotspot' : n.locked ? 'Enter passphrase' : 'Open network'}">
                          ${n.locked && !isOwn ? `<button type="button" class="btn btn-sm btn-icon" data-eye title="Show/hide">${icon('eye', 'icon-sm')}</button>` : ''}
                        </div>
                      </div>

                      <div class="field" style="margin-bottom:4px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                          <label>Client MAC</label>
                          <span class="hint" data-mac-badge style="font-size:0.72rem; ${macVal ? 'color:var(--accent); font-weight:600;' : ''}">${macVal ? 'Custom' : 'Factory'}</span>
                        </div>
                        <div class="input-row">
                          <input type="text" name="macaddr" class="mono" style="font-size:0.78rem;" value="${esc(macVal)}" ${isOwn ? 'disabled' : ''} placeholder="Factory MAC (auto)" maxlength="17" autocomplete="off" spellcheck="false">
                          <button type="button" class="btn btn-sm" data-gen-mac ${isOwn ? 'disabled' : ''} title="Generate random locally-administered unicast MAC">Generate</button>
                          <button type="button" class="btn btn-sm btn-icon" data-clear-card-mac ${isOwn ? 'disabled' : ''} title="Reset to factory MAC" aria-label="Reset to factory MAC">&times;</button>
                        </div>
                      </div>

                      ${renderTtlFieldHtml(ttlVal, isOwn)}

                      <div class="wifi-card-actions">
                        <button type="submit" class="btn btn-sm btn-primary" ${isOwn ? 'disabled' : ''}>
                          ${isConnected ? 'Reconnect' : 'Connect'}
                        </button>
                        <button type="button" class="btn btn-sm" data-save-idx="${idx}" ${isOwn ? 'disabled' : ''}>
                          ${saved ? 'Update' : 'Save'}
                        </button>
                      </div>
                    </form>
                  `;
                }).join('')}
              </div>
            `}
          ` : ''}

          <!-- TAB 2: Saved / Known Travel Wi-Fi Profiles -->
          ${activeTab === 'saved' ? `
            ${savedProfiles.length === 0 ? `
              <p style="color:var(--text-muted);">
                No saved networks yet. Whenever you Connect or Save a network from the Nearby tab, Pocket-AP stores it here so you can jump between hotel, cafe, and office Wi-Fi in one click.
              </p>
            ` : `
              <div class="card-grid">
                ${savedProfiles.map((p, idx) => {
                  const isConnected = sta.wwanUp && sta.ssid === p.ssid;
                  const dKey = cardDraftKey(p.ssid, p.radioId);
                  const macVal = draftMacs.has(dKey) ? draftMacs.get(dKey) : (p.macaddr || '');
                  const ttlVal = draftTtls.has(dKey) ? draftTtls.get(dKey) : (p.ttl || 0);
                  return `
                    <form class="wifi-card ${isConnected ? 'connected' : ''}" data-saved-form="${idx}" data-draft-key="${esc(dKey)}">
                      <div class="wifi-card-head">
                        <div class="wifi-card-ssid">${icon('wifi', 'icon-sm')} ${esc(p.ssid)}</div>
                        <span class="pill ${isConnected ? 'good' : 'accent'}">${isConnected ? 'Active' : esc(p.bandLabel || p.radioId)}</span>
                      </div>
                      <div class="wifi-meta-grid">
                        <div class="wifi-meta-k">Radio</div><div class="mono">${esc(p.radioId)}</div>
                        ${p.channel || p.widthMhz ? `<div class="wifi-meta-k">Ch / Width</div><div>${p.channel ? `Ch ${esc(p.channel)}` : '—'}${p.widthMhz ? ` • ${p.widthMhz} MHz` : ''}</div>` : ''}
                        <div class="wifi-meta-k">Security</div><div>${p.locked ? esc(p.encryption) : 'Open'}</div>
                      </div>
                      <div class="field" style="margin-bottom:4px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                          <label>Client MAC</label>
                          <span class="hint" data-mac-badge style="font-size:0.72rem; ${macVal ? 'color:var(--accent); font-weight:600;' : ''}">${macVal ? 'Custom' : 'Factory'}</span>
                        </div>
                        <div class="input-row">
                          <input type="text" name="macaddr" class="mono" style="font-size:0.78rem;" value="${esc(macVal)}" placeholder="Factory MAC (auto)" maxlength="17" autocomplete="off" spellcheck="false">
                          <button type="button" class="btn btn-sm" data-gen-mac title="Generate random locally-administered unicast MAC">Generate</button>
                          <button type="button" class="btn btn-sm btn-icon" data-clear-card-mac title="Reset to factory MAC" aria-label="Reset to factory MAC">&times;</button>
                        </div>
                      </div>
                      ${renderTtlFieldHtml(ttlVal, false)}
                      <div class="wifi-card-actions">
                        <button type="submit" class="btn btn-sm btn-primary" data-connect-saved="${idx}">${isConnected ? 'Reconnect' : 'Connect'}</button>
                        <button type="button" class="btn btn-sm btn-danger" data-del-saved="${idx}">Delete</button>
                      </div>
                    </form>
                  `;
                }).join('')}
              </div>
            `}
          ` : ''}

          <!-- TAB 3: Hotel Captive Portal & MAC Cloning Toolkit -->
          ${activeTab === 'portal' ? `
            <div class="metric-card" style="margin-bottom:16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
              <div>
                <h4 style="margin-bottom:4px;">Automatic Captive Portal Login Mode (Recommended)</h4>
                <p class="hint" style="margin:0;">
                  One click temporarily turns off DNS Rebind Protection, routes &amp; pins <code>wwan</code> DHCP DNS (e.g. <code>${esc(portal.wwan_search || portal.wwan_dns || 'hotel guest DNS')}</code>), pauses Adblock/Kill-Switch, and runs a router-side watchdog that <strong>automatically switches everything back</strong> the moment internet connects (or after 10 minutes).
                </p>
              </div>
              <div>
                ${portal.active ? `
                  <button type="button" class="btn btn-danger" id="btn-portal-stop-tab">Restore Protection Now</button>
                ` : `
                  <button type="button" class="btn btn-primary" id="btn-portal-start-tab">Start Captive Portal Login Mode</button>
                `}
              </div>
            </div>

            <!-- Hotel & Airport Captive Portal Auto-Login Helpers -->
            <div class="metric-card" style="margin-bottom:16px;">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                <h4 style="margin:0;">Hotel &amp; Airport Captive Portal Auto-Login Helpers</h4>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  <span class="pill ${alCfg.enabled ? 'good' : ''}">Auto-Login ${alCfg.enabled ? 'ON' : 'OFF'}</span>
                  <span class="pill ${alCfg.keepalive_enabled ? 'info' : ''}">Keep-Alive ${alCfg.keepalive_enabled ? `${esc(alCfg.keepalive_interval_min || 15)}m` : 'OFF'}</span>
                  <span class="pill ${portalAuto.curl_installed ? 'good' : 'warn'}">${portalAuto.curl_installed ? 'curl Ready' : 'curl Missing'}</span>
                </div>
              </div>
              <p class="hint" style="margin-bottom:12px;">
                Detects hotel &amp; airport splash portals via multi-endpoint probing + RFC 8910 (DHCP Option 114), fingerprints the vendor (Cisco/Meraki, Aruba, Ruckus, UniFi, Nomadix, Boingo, Marriott/Hilton/IHG, etc.), and automatically submits click-through Terms &amp; Conditions or Room + Last Name / Email / Access Code forms. Portals with CAPTCHAs or payment screens are skipped safely for manual browser login.
              </p>

              <form id="portal-autologin-form">
                <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:14px;">
                  <label class="switch">
                    <input type="checkbox" name="enabled" ${alCfg.enabled ? 'checked' : ''}>
                    <span class="switch-track"></span>
                    <span><strong>Auto-Login on Wi-Fi Connect</strong> — automatically attempt portal sign-in when <code>wwan</code> connects</span>
                  </label>
                  <label class="switch">
                    <input type="checkbox" name="auto_open_portal_mode" ${alCfg.auto_open_portal_mode !== false ? 'checked' : ''}>
                    <span class="switch-track"></span>
                    <span><strong>Auto-Relax &amp; Auto-Restore Safeguards</strong> — temporarily pin hotel DNS during login, then restore AdGuard / Kill-Switch immediately once online</span>
                  </label>
                  <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
                    <label class="switch">
                      <input type="checkbox" name="keepalive_enabled" ${alCfg.keepalive_enabled ? 'checked' : ''}>
                      <span class="switch-track"></span>
                      <span><strong>Session Keep-Alive Watcher</strong> — re-check &amp; re-authenticate expired 24h hotel sessions every</span>
                    </label>
                    <select name="keepalive_interval_min" style="width:auto; min-width:96px; font-size:0.84rem;">
                      ${[5, 10, 15, 30, 60].map((m) => `<option value="${m}" ${Number(alCfg.keepalive_interval_min || 15) === m ? 'selected' : ''}>${m} min</option>`).join('')}
                    </select>
                  </div>
                </div>

                <h5 style="margin:0 0 8px 0; font-size:0.86rem; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.04em;">Trip Auto-Fill Credentials (Stored Locally on Router, chmod 600)</h5>
                <div class="form-grid" style="margin-bottom:10px;">
                  <div class="field">
                    <label>Guest Last Name / Surname</label>
                    <input type="text" name="last_name" value="${esc(alCfg.last_name || '')}" placeholder="e.g. Smith" autocomplete="off">
                  </div>
                  <div class="field">
                    <label>Hotel Room / Suite Number</label>
                    <input type="text" name="room_number" value="${esc(alCfg.room_number || '')}" placeholder="e.g. 412" autocomplete="off">
                  </div>
                  <div class="field">
                    <label>Email Address (Airports / Cafes)</label>
                    <input type="email" name="email" value="${esc(alCfg.email || '')}" placeholder="traveler@example.com" autocomplete="off">
                  </div>
                  <div class="field">
                    <label>Access / Voucher / Promo Code</label>
                    <input type="text" name="access_code" value="${esc(alCfg.access_code || '')}" placeholder="Optional hotel/flight pass code" autocomplete="off">
                  </div>
                </div>

                <details style="margin-bottom:12px; background:var(--surface-2); border:1px solid var(--border); border-radius:var(--radius-sm); padding:8px 12px;">
                  <summary style="cursor:pointer; font-size:0.82rem; font-weight:600; color:var(--text-muted); user-select:none;">
                    Advanced: Custom Repeat-Stay Portal POST Override (Optional)
                  </summary>
                  <div class="form-grid" style="margin-top:8px;">
                    <div class="field">
                      <label>Custom POST URL</label>
                      <input type="url" name="custom_post_url" class="mono" style="font-size:0.8rem;" value="${esc(alCfg.custom_post_url || '')}" placeholder="https://portal.hotel.local/login">
                    </div>
                    <div class="field">
                      <label>Custom Form Body (URL-encoded)</label>
                      <input type="text" name="custom_post_body" class="mono" style="font-size:0.8rem;" value="${esc(alCfg.custom_post_body || '')}" placeholder="buttonClicked=4&amp;err_flag=0">
                    </div>
                  </div>
                </details>

                <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; justify-content:space-between;">
                  <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    <button type="submit" class="btn btn-sm btn-primary">Save Auto-Login Settings</button>
                    <button type="button" class="btn btn-sm" id="btn-autologin-run" ${autoLoginBusy ? 'disabled' : ''}>
                      ${autoLoginBusy ? '<span class="spinner spinner-sm"></span> Running…' : 'Run Auto-Login Now'}
                    </button>
                    <button type="button" class="btn btn-sm" id="btn-autologin-dry" ${autoLoginBusy ? 'disabled' : ''}>Inspect / Dry-Run</button>
                  </div>
                  <button type="button" class="btn btn-sm btn-danger" id="btn-autologin-clear">Clear Trip Info</button>
                </div>
              </form>

              ${alLast ? `
                <div style="margin-top:14px; padding:10px 12px; background:var(--surface-2); border:1px solid var(--border); border-radius:var(--radius-sm);">
                  <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                      <strong style="font-size:0.84rem;">Last Auto-Login Activity</strong>
                      <span class="pill ${alLast.ok ? 'good' : alLast.result === 'manual_required' ? 'warn' : 'crit'}">${esc(alLast.result || (alLast.ok ? 'ok' : 'failed'))}</span>
                      ${alLast.vendor ? `<span class="pill info">${esc(alLast.vendor)}</span>` : ''}
                      ${alLast.ssid ? `<span class="pill">${esc(alLast.ssid)}</span>` : ''}
                      ${alLast.dry_run ? `<span class="pill">Dry-Run</span>` : ''}
                    </div>
                    ${alLast.portal_url && /^https?:\/\//i.test(alLast.portal_url) ? `
                      <a class="btn btn-sm" href="${esc(alLast.portal_url)}" target="_blank" rel="noopener noreferrer">${icon('external', 'icon-sm')} Open Detected Portal</a>
                    ` : ''}
                  </div>
                  <div style="font-size:0.84rem; margin-bottom:${Array.isArray(alLast.trace) && alLast.trace.length ? '6px' : '0'};">${esc(alLast.summary || '')}</div>
                  ${Array.isArray(alLast.trace) && alLast.trace.length ? `
                    <details>
                      <summary class="hint" style="cursor:pointer; user-select:none;">View step trace (${alLast.trace.length} steps)</summary>
                      <pre class="mono" style="margin:6px 0 0 0; font-size:0.75rem; white-space:pre-wrap; word-break:break-all; color:var(--text-muted);">${esc(alLast.trace.join('\n'))}</pre>
                    </details>
                  ` : ''}
                </div>
              ` : ''}

              <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border); display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span class="hint" style="font-weight:600;">Manual Portal Triggers:</span>
                <a class="btn btn-sm" href="http://neverssl.com/" target="_blank" rel="noopener noreferrer">${icon('external', 'icon-sm')} neverssl.com</a>
                <a class="btn btn-sm" href="http://captive.apple.com/hotspot-detect.html" target="_blank" rel="noopener noreferrer">${icon('external', 'icon-sm')} captive.apple.com</a>
                <a class="btn btn-sm" href="http://detectportal.firefox.com/success.txt" target="_blank" rel="noopener noreferrer">${icon('external', 'icon-sm')} detectportal.firefox.com</a>
                ${sta.gateway ? `<a class="btn btn-sm" href="http://${esc(sta.gateway)}/" target="_blank" rel="noopener noreferrer">${icon('external', 'icon-sm')} Gateway (${esc(sta.gateway)})</a>` : ''}
              </div>
            </div>

            <div class="grid-2">
              <div class="metric-card">
                <h4 style="margin-bottom:8px;">DNS Rebind Protection (Captive Portal Fix)</h4>
                <p class="hint" style="margin-bottom:12px;">
                  Many hotel and airport captive portals redirect to private IPs (<code>10.x.x.x</code> / <code>192.168.x.x</code>), which OpenWrt's default DNS rebind protection blocks. Turn this OFF temporarily while signing into a hotel portal, then turn it back ON afterwards.
                </p>
                <label class="switch">
                  <input type="checkbox" id="toggle-rebind" ${rebindOn ? 'checked' : ''}>
                  <span class="switch-track"></span>
                  <span><strong>DNS Rebind Protection: ${rebindOn ? 'Enabled (Secure)' : 'Disabled (Portal Compatible)'}</strong></span>
                </label>
              </div>

              <div class="metric-card">
                <h4 style="margin-bottom:8px;">MAC Address Cloning (Hotel / Flight Wi-Fi)</h4>
                <p class="hint" style="margin-bottom:10px;">
                  If you already authenticated on a phone or laptop, clone its MAC address onto Pocket-AP's <code>wwan</code> (repeater) or <code>wan</code> (ethernet) interface so all your travel devices share the pass.
                </p>
                <form id="mac-clone-form">
                  <div class="field">
                    <label>Target Uplink Interface</label>
                    <select name="iface" id="mac-iface">
                      <option value="wwan">Wi-Fi Repeater (wwan)${snap.travel?.wwanMacaddr ? ` — Current: ${esc(snap.travel.wwanMacaddr)}` : ''}</option>
                      <option value="wan">Ethernet WAN (wan)${snap.travel?.wanMacaddr ? ` — Current: ${esc(snap.travel.wanMacaddr)}` : ''}</option>
                    </select>
                  </div>
                  <div class="field">
                    <label>MAC Address (leave blank to restore factory MAC)</label>
                    <div class="input-row">
                      <input type="text" name="mac" id="mac-input" value="${esc(snap.travel?.wwanMacaddr || '')}" placeholder="AA:BB:CC:DD:EE:FF">
                      <button type="button" class="btn btn-sm" id="btn-rand-mac">Random</button>
                    </div>
                  </div>
                  ${snap.clients.length > 0 ? `
                    <div class="field">
                      <label>Or pick a connected device’s MAC</label>
                      <select id="mac-client-pick">
                        <option value="">— Select connected device —</option>
                        ${snap.clients.map((c) => `<option value="${esc(c.mac)}">${esc(c.hostname)} (${esc(c.mac)})</option>`).join('')}
                      </select>
                    </div>
                  ` : ''}
                  <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:10px;">
                    <button type="button" class="btn btn-sm" id="btn-clear-mac">Restore Factory</button>
                    <button type="submit" class="btn btn-sm btn-primary">Apply Cloned MAC</button>
                  </div>
                </form>
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    // Tabs
    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        this.render(container, state, { refresh });
      });
    });

    // Scan button
    container.querySelector('#btn-scan')?.addEventListener('click', async () => {
      scanning = true;
      scanError = '';
      activeTab = 'nearby';
      this.render(container, state, { refresh });
      try {
        scanResults = await scanWifiNetworks(snap.radios);
        if (!scanResults.length) scanError = 'Scan completed, but no visible SSIDs were found.';
      } catch (err) {
        scanError = err.message || 'Scan failed.';
      } finally {
        scanning = false;
        this.render(container, state, { refresh });
      }
    });

    // Eye password toggles inside RaspAP cards
    container.querySelectorAll('[data-eye]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = btn.closest('.input-row')?.querySelector('input');
        if (input) input.type = input.type === 'password' ? 'text' : 'password';
      });
    });

    // Per-card Client MAC Generate / Clear / Live Badge handlers (Nearby & Known Networks)
    const syncMacBadge = (fieldEl, labelOverride) => {
      const input = fieldEl?.querySelector('input[name="macaddr"]');
      const badge = fieldEl?.querySelector('[data-mac-badge]');
      if (!input || !badge) return;
      const val = input.value.trim();
      if (!val) {
        badge.textContent = 'Factory';
        badge.style.color = '';
        badge.style.fontWeight = '';
      } else {
        badge.textContent = labelOverride || 'Custom';
        badge.style.color = 'var(--accent)';
        badge.style.fontWeight = '600';
      }
    };
    const saveCardDraft = (el) => {
      const form = el?.closest('form[data-draft-key]');
      const dKey = form?.dataset.draftKey;
      if (!dKey) return;
      const macEl = form.querySelector('input[name="macaddr"]');
      const keyEl = form.querySelector('input[name="key"]');
      const ttlSel = form.querySelector('select[name="ttl_preset"]');
      const ttlCust = form.querySelector('input[name="ttl_custom"]');
      if (macEl) draftMacs.set(dKey, macEl.value);
      if (keyEl && !keyEl.disabled) draftKeys.set(dKey, keyEl.value);
      if (ttlSel) {
        const v = ttlSel.value === 'custom' ? Number(ttlCust?.value || 0) : Number(ttlSel.value || 0);
        draftTtls.set(dKey, Number.isFinite(v) ? v : 0);
      }
    };
    const syncTtlBadge = (fieldEl) => {
      const sel = fieldEl?.querySelector('select[name="ttl_preset"]');
      const cust = fieldEl?.querySelector('input[name="ttl_custom"]');
      const badge = fieldEl?.querySelector('[data-ttl-badge]');
      if (!sel || !badge) return;
      if (cust) cust.style.display = sel.value === 'custom' ? 'block' : 'none';
      const n = sel.value === 'custom' ? Number(cust?.value || 0) : Number(sel.value || 0);
      if (n > 0) {
        badge.textContent = `TTL ${n}`;
        badge.style.color = 'var(--accent)';
        badge.style.fontWeight = '600';
      } else {
        badge.textContent = 'Default';
        badge.style.color = '';
        badge.style.fontWeight = '';
      }
    };
    container.querySelectorAll('select[name="ttl_preset"]').forEach((sel) => {
      sel.addEventListener('change', () => {
        syncTtlBadge(sel.closest('.field'));
        saveCardDraft(sel);
      });
    });
    container.querySelectorAll('input[name="ttl_custom"]').forEach((input) => {
      input.addEventListener('input', () => {
        syncTtlBadge(input.closest('.field'));
        saveCardDraft(input);
      });
    });
    container.querySelectorAll('[data-gen-mac]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const field = btn.closest('.field');
        const input = field?.querySelector('input[name="macaddr"]');
        if (!input) return;
        input.value = randomLocallyAdministeredMac();
        saveCardDraft(input);
        syncMacBadge(field, 'Generated');
      });
    });
    container.querySelectorAll('[data-clear-card-mac]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const field = btn.closest('.field');
        const input = field?.querySelector('input[name="macaddr"]');
        if (!input) return;
        input.value = '';
        saveCardDraft(input);
        syncMacBadge(field);
      });
    });
    container.querySelectorAll('input[name="macaddr"]').forEach((input) => {
      input.addEventListener('input', () => {
        saveCardDraft(input);
        syncMacBadge(input.closest('.field'));
      });
    });
    container.querySelectorAll('form[data-draft-key] input[name="key"]').forEach((input) => {
      input.addEventListener('input', () => saveCardDraft(input));
    });

    // Resync AP+STA button
    container.querySelector('#btn-sta-resync')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Syncing…';
      try {
        const res = await syncApSta(sta.device, { force: true });
        pushToast(
          res?.action === 'noop'
            ? 'AP+STA concurrency already in sync.'
            : `Synced ${sta.device} AP+STA (${res?.action || 'ok'}).`,
          'good',
          5000
        );
        setTimeout(refresh, 2200);
      } catch (err) {
        pushToast(`Resync failed: ${err.message}`, 'crit');
        btn.disabled = false;
        btn.textContent = 'Resync AP+STA';
      }
    });

    const notifyJoinResult = (net, info) => {
      if (!info) return;
      if (info.macaddr || info.ttl) {
        const extras = [
          info.macaddr ? `MAC ${info.macaddr}` : '',
          info.ttl ? `TTL ${info.ttl}` : ''
        ].filter(Boolean).join(' · ');
        pushToast(`Connecting to "${net.ssid}" (${extras}).`, 'info', 5500);
      }
      if (info.sharedWithAp) {
        const synced = [
          info.adjustedChannel ? `Ch ${info.adjustedChannel}` : '',
          info.adjustedHtmode ? info.adjustedHtmode : ''
        ].filter(Boolean).join(' • ');
        if (info.isDfs) {
          pushToast(`Shared AP+STA on DFS Ch ${net.channel} (${synced || 'synced'}). If unstable, use the other band for Hotspot.`, 'warn', 7000);
        } else if (synced) {
          pushToast(`Auto-synced ${net.radioId} (${synced}) so Hotspot & Wi-Fi Client run cleanly together.`, 'info', 6000);
        }
      }
    };

    // Helper to upsert profile in /etc/pocket-ap/wifi-profiles.json
    const upsertProfile = async (net, key, macaddr = '', ttl = 0) => {
      const cleanMac = normalizeUnicastMac(macaddr);
      const cleanTtl = normalizeTtl(ttl);
      const next = savedProfiles.filter((p) => !(p.ssid === net.ssid && p.radioId === net.radioId));
      next.unshift({
        ssid: net.ssid,
        radioId: net.radioId,
        bandLabel: net.bandLabel,
        channel: net.channel ?? null,
        widthMhz: net.widthMhz ?? null,
        encryption: net.locked ? net.encryption : 'none',
        key: net.locked ? key : '',
        locked: !!net.locked,
        bssid: net.bssid || '',
        macaddr: cleanMac,
        ttl: cleanTtl,
        savedAt: Math.floor(Date.now() / 1000)
      });
      await saveWifiProfiles(next).catch(() => {});
    };

    // Connect from Nearby card
    container.querySelectorAll('[data-join-idx]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const net = scanResults[Number(form.dataset.joinIdx)];
        if (!net) return;
        const key = form.key.value;
        const rawMac = form.macaddr ? form.macaddr.value : '';
        const submitBtn = form.querySelector('button[type="submit"]');
        const origLabel = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Connecting…';
        try {
          const cleanMac = normalizeUnicastMac(rawMac);
          const cleanTtl = readFormTtl(form);
          const dKey = cardDraftKey(net.ssid, net.radioId);
          draftMacs.delete(dKey);
          draftKeys.delete(dKey);
          draftTtls.delete(dKey);
          await upsertProfile(net, key, cleanMac, cleanTtl);
          const info = await joinWifiRepeater(net, key, { macaddr: cleanMac, ttl: cleanTtl });
          notifyJoinResult(net, info);
          const tag = [cleanMac ? `MAC ${cleanMac}` : '', cleanTtl ? `TTL ${cleanTtl}` : ''].filter(Boolean).join(', ');
          openRollback(`Join upstream Wi-Fi "${net.ssid}"${tag ? ` (${tag})` : ''}`, 90);
          setTimeout(refresh, 3000);
        } catch (err) {
          pushToast(err.message || 'Failed to join network.', 'crit');
          submitBtn.disabled = false;
          submitBtn.textContent = origLabel;
        }
      });
    });

    // Save without immediately connecting
    container.querySelectorAll('[data-save-idx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.saveIdx);
        const net = scanResults[idx];
        const form = btn.closest('form');
        if (!net || !form) return;
        try {
          const cleanMac = normalizeUnicastMac(form.macaddr ? form.macaddr.value : '');
          const cleanTtl = readFormTtl(form);
          const dKey = cardDraftKey(net.ssid, net.radioId);
          draftMacs.delete(dKey);
          draftKeys.delete(dKey);
          draftTtls.delete(dKey);
          await upsertProfile(net, form.key.value, cleanMac, cleanTtl);
          const tag = [cleanMac ? `MAC ${cleanMac}` : '', cleanTtl ? `TTL ${cleanTtl}` : ''].filter(Boolean).join(', ');
          pushToast(`Saved "${net.ssid}"${tag ? ` (${tag})` : ''} to Known Networks.`, 'good');
          refresh();
        } catch (err) {
          pushToast(err.message || 'Invalid MAC or TTL value.', 'crit');
        }
      });
    });

    // Connect / Delete Saved profiles
    container.querySelectorAll('[data-saved-form]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const idx = Number(form.dataset.savedForm);
        const p = savedProfiles[idx];
        if (!p) return;
        const btn = form.querySelector('button[type="submit"]');
        const origLabel = btn.textContent;
        const rawMac = form.macaddr ? form.macaddr.value : (p.macaddr || '');
        btn.disabled = true;
        btn.textContent = 'Connecting…';
        try {
          const cleanMac = normalizeUnicastMac(rawMac);
          const cleanTtl = readFormTtl(form);
          const dKey = cardDraftKey(p.ssid, p.radioId);
          draftMacs.delete(dKey);
          draftTtls.delete(dKey);
          if (cleanMac !== (p.macaddr || '') || cleanTtl !== Number(p.ttl || 0)) {
            const next = savedProfiles.map((item, i) => (i === idx ? { ...item, macaddr: cleanMac, ttl: cleanTtl } : item));
            await saveWifiProfiles(next).catch(() => {});
          }
          const info = await joinWifiRepeater(p, p.key || '', { macaddr: cleanMac, ttl: cleanTtl });
          notifyJoinResult(p, info);
          const tag = [cleanMac ? `MAC ${cleanMac}` : '', cleanTtl ? `TTL ${cleanTtl}` : ''].filter(Boolean).join(', ');
          openRollback(`Switch Wi-Fi repeater to "${p.ssid}"${tag ? ` (${tag})` : ''}`, 90);
          setTimeout(refresh, 3000);
        } catch (err) {
          pushToast(err.message, 'crit');
          btn.disabled = false;
          btn.textContent = origLabel;
        }
      });
    });

    container.querySelectorAll('[data-del-saved]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.delSaved);
        const next = savedProfiles.filter((_, i) => i !== idx);
        await saveWifiProfiles(next);
        pushToast('Removed network from Known Networks.', 'info');
        refresh();
      });
    });

    // Automatic Captive Portal Login Mode Start / Stop
    const onStartPortal = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Starting…';
      try {
        const res = await startPortalMode(600);
        pushToast('Captive Portal Login Mode active! Complete hotel login — safeguards auto-restore once online.', 'warn', 6500);
        const loginUrl = (res?.portal_url && /^https?:\/\//i.test(res.portal_url)) ? res.portal_url : 'http://neverssl.com/';
        window.open(loginUrl, '_blank', 'noopener,noreferrer');
        refresh();
      } catch (err) {
        pushToast(`Failed to start portal mode: ${err.message}`, 'crit');
        btn.disabled = false;
        btn.textContent = 'Start Captive Portal Login Mode';
      }
    };
    const onStopPortal = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Restoring…';
      try {
        await stopPortalMode();
        pushToast('Captive portal exception ended — security settings restored.', 'good');
        refresh();
      } catch (err) {
        pushToast(err.message, 'crit');
        btn.disabled = false;
      }
    };
    container.querySelector('#btn-portal-start')?.addEventListener('click', onStartPortal);
    container.querySelector('#btn-portal-start-tab')?.addEventListener('click', onStartPortal);
    container.querySelector('#btn-portal-stop')?.addEventListener('click', onStopPortal);
    container.querySelector('#btn-portal-stop-tab')?.addEventListener('click', onStopPortal);

    // Captive portal probe
    container.querySelector('#btn-portal-check')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Checking…';
      try {
        await probePortalMode().catch(() => {});
        portalResult = await runDiagnostic('portal_check', '');
        refresh();
      } catch (err) {
        portalResult = { ok: false, captive_suspected: false, output: err.message };
      }
      this.render(container, state, { refresh });
    });

    // Disconnect / Forget active STA
    container.querySelector('#btn-sta-disable')?.addEventListener('click', async () => {
      try {
        await disconnectWifiRepeater(sta.sectionId, false);
        openRollback('Disconnect upstream Wi-Fi repeater', 90);
        setTimeout(refresh, 1800);
      } catch (err) {
        pushToast(err.message, 'crit');
      }
    });

    container.querySelector('#btn-sta-forget')?.addEventListener('click', async () => {
      if (!confirm(`Forget active upstream Wi-Fi "${sta.ssid}"?`)) return;
      try {
        await disconnectWifiRepeater(sta.sectionId, true);
        openRollback(`Forget upstream Wi-Fi "${sta.ssid}"`, 90);
        setTimeout(refresh, 1800);
      } catch (err) {
        pushToast(err.message, 'crit');
      }
    });

    // DNS Rebind Protection toggle
    container.querySelector('#toggle-rebind')?.addEventListener('change', async (e) => {
      const en = e.currentTarget.checked;
      try {
        await setDnsRebindProtection(snap.dhcp.dnsmasqId, en);
        pushToast(en ? 'DNS Rebind Protection enabled.' : 'DNS Rebind Protection disabled for captive portal login.', 'good');
        refresh();
      } catch (err) {
        pushToast(err.message, 'crit');
        e.currentTarget.checked = !en;
      }
    });

    // Hotel & Airport Captive Portal Auto-Login form & action buttons
    const autoForm = container.querySelector('#portal-autologin-form');
    autoForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      try {
        await savePortalAutoLoginConfig({
          enabled: f.enabled.checked,
          auto_open_portal_mode: f.auto_open_portal_mode.checked,
          keepalive_enabled: f.keepalive_enabled.checked,
          keepalive_interval_min: Number(f.keepalive_interval_min.value || 15),
          last_name: f.last_name.value,
          room_number: f.room_number.value,
          email: f.email.value,
          access_code: f.access_code.value,
          custom_post_url: f.custom_post_url?.value || '',
          custom_post_body: f.custom_post_body?.value || ''
        });
        pushToast('Hotel & Airport Auto-Login settings saved on router.', 'good');
        refresh();
      } catch (err) {
        pushToast(err.message || 'Failed to save Auto-Login settings.', 'crit');
      }
    });

    const triggerAutoLogin = async (dryRun) => {
      autoLoginBusy = true;
      this.render(container, state, { refresh });
      try {
        const res = await runPortalAutoLogin(dryRun);
        autoLoginLatest = res;
        const lvl = res?.ok ? 'good' : res?.result === 'manual_required' ? 'warn' : 'crit';
        pushToast(res?.summary || (dryRun ? 'Dry-run finished.' : 'Auto-login finished.'), lvl, 7000);
        refresh();
      } catch (err) {
        pushToast(`Auto-login failed: ${err.message}`, 'crit');
      } finally {
        autoLoginBusy = false;
        this.render(container, state, { refresh });
      }
    };
    container.querySelector('#btn-autologin-run')?.addEventListener('click', () => triggerAutoLogin(false));
    container.querySelector('#btn-autologin-dry')?.addEventListener('click', () => triggerAutoLogin(true));
    container.querySelector('#btn-autologin-clear')?.addEventListener('click', async () => {
      try {
        await clearPortalAutoLoginTrip();
        pushToast('Cleared hotel/airport trip credentials from router.', 'info');
        refresh();
      } catch (err) {
        pushToast(err.message || 'Failed to clear trip credentials.', 'crit');
      }
    });

    // MAC Clone controls
    const macInput = container.querySelector('#mac-input');
    const macIface = container.querySelector('#mac-iface');
    macIface?.addEventListener('change', () => {
      if (!macInput) return;
      macInput.value = macIface.value === 'wan' ? (snap.travel?.wanMacaddr || '') : (snap.travel?.wwanMacaddr || '');
    });
    container.querySelector('#mac-client-pick')?.addEventListener('change', (e) => {
      if (e.target.value && macInput) macInput.value = e.target.value;
    });
    container.querySelector('#btn-rand-mac')?.addEventListener('click', () => {
      if (macInput) macInput.value = randomLocallyAdministeredMac();
    });
    container.querySelector('#btn-clear-mac')?.addEventListener('click', async () => {
      if (!macIface) return;
      try {
        await cloneMacAddress(macIface.value, '');
        openRollback(`Restore factory MAC on ${macIface.value}`, 90);
        setTimeout(refresh, 1800);
      } catch (err) {
        pushToast(err.message, 'crit');
      }
    });
    container.querySelector('#mac-clone-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      try {
        await cloneMacAddress(f.iface.value, f.mac.value);
        openRollback(`Clone MAC ${f.mac.value || '(factory)'} on ${f.iface.value}`, 90);
        setTimeout(refresh, 1800);
      } catch (err) {
        pushToast(err.message, 'crit');
      }
    });
  },

  onUpdate(container, state) {
    const sta = state.snapshot?.sta;
    if (!sta) return;
    const pill = container.querySelector('[data-sta-pill]');
    if (pill) {
      pill.className = `pill ${sta.wwanUp ? 'good' : sta.configured ? 'warn' : ''}`;
      pill.textContent = sta.wwanUp
        ? `Connected: ${sta.ssid}`
        : sta.configured
          ? (sta.disabled ? 'Disconnected' : 'Connecting…')
          : 'Idle';
    }
    const ssidEl = container.querySelector('[data-sta-ssid]');
    if (ssidEl) ssidEl.textContent = sta.ssid || '—';
    const ipEl = container.querySelector('[data-sta-ip]');
    if (ipEl) ipEl.textContent = sta.ipv4 || 'Pending DHCP';
    const gwEl = container.querySelector('[data-sta-gw]');
    if (gwEl) gwEl.textContent = sta.gateway || '—';
    const macEl = container.querySelector('[data-sta-mac]');
    if (macEl) {
      macEl.innerHTML = `${esc(sta.liveMac || sta.customMac || '—')}${sta.customMac ? ' <span class="pill accent" style="margin-left:5px;">Custom</span>' : sta.liveMac ? ' <span class="pill" style="margin-left:5px;">Factory</span>' : ''}`;
    }
    const ttlEl = container.querySelector('[data-sta-ttl]');
    if (ttlEl) {
      ttlEl.innerHTML = sta.ttl > 0
        ? `TTL ${esc(sta.ttl)} <span class="pill accent" style="margin-left:5px;">Spoofed</span>`
        : 'Default <span class="pill" style="margin-left:5px;">Pass-through</span>';
    }
    const upEl = container.querySelector('[data-sta-uptime]');
    if (upEl) upEl.textContent = sta.wwanUp ? fmtUptime(sta.uptime) : '—';
    const sigEl = container.querySelector('[data-sta-signal]');
    if (sigEl) {
      const staNeedsSync = !!(sta.sharedWithAp && (sta.apStateOnRadio === 'desync' || sta.widthConflict || sta.channelConflict));
      sigEl.innerHTML = `${sta.signal ? `${renderSignalBars(sta.signal)} ${sta.signal} dBm` : '—'} ${sta.crossBandOptimal ? '<span class="pill good" style="margin-left:6px;">Cross-Band</span>' : sta.sharedWithAp ? `<span class="pill ${staNeedsSync || sta.isDfs ? 'warn' : 'info'}" style="margin-left:6px;">Shared AP+STA</span>` : ''}`;
    }
  }
};
