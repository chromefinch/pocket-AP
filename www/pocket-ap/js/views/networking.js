// Networking View — Live interfaces, Ethernet WAN, LAN subnet, USB tethering devices, and Diagnostics.

import { esc, icon, fmtUptime, fmtBytes } from '../utils/dom.js';
import {
  saveWanConfig, saveLanConfig, runDiagnostic,
  controlUsbTethering, setTtlConfig, normalizeTtl
} from '../api/openwrt.js';
import { openRollback, pushToast } from '../state/store.js';

let activeTab = 'interfaces';
let diagOutput = '';
let diagBusy = false;

const TETHER_TTL_PRESETS = ['0', '65', '64', '63', '128', '127'];

function renderTetherTab(snap) {
  const t = snap.tether || {};
  const tIface = t.iface || null;
  const tDevName = t.netdev?.device || tIface?.l3_device || tIface?.device || '';
  const tDevStats = tDevName ? snap.netDevs?.[tDevName]?.stats : null;
  const tIp = tIface?.['ipv4-address']?.[0]
    ? `${tIface['ipv4-address'][0].address}/${tIface['ipv4-address'][0].mask}`
    : null;
  const tGw = (tIface?.route ?? []).find((r) => r.target === '0.0.0.0')?.nexthop || null;
  const tUp = !!(tIface?.up && tIp);
  const kmods = t.kmods || {};
  const usbDevs = Array.isArray(t.usb_devices) && t.usb_devices.length ? t.usb_devices : (snap.usbDevices || []);

  const curTtl = Number(snap.ttl?.tether_ttl || 0);
  const ttlStr = curTtl > 0 ? String(curTtl) : '0';
  const isPreset = TETHER_TTL_PRESETS.includes(ttlStr);
  const selVal = isPreset ? ttlStr : 'custom';
  const custVal = isPreset ? '' : ttlStr;

  const statusMeta = tUp
    ? { cls: 'good', label: `Connected (${t.netdev?.kind === 'ios' ? 'iOS' : t.netdev?.kind === 'android' ? 'Android' : 'USB'})` }
    : t.state === 'awaiting_ios_trust'
      ? { cls: 'warn', label: 'iPhone Detected — Tap Trust' }
      : t.state === 'awaiting_android_tether'
        ? { cls: 'warn', label: 'Phone Detected — Enable USB Tethering' }
        : t.state === 'disabled'
          ? { cls: '', label: 'Disabled' }
          : t.netdev
            ? { cls: 'info', label: 'Obtaining DHCP…' }
            : { cls: '', label: 'Waiting for Phone' };

  return `
    <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:14px;">
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
        <span class="pill ${statusMeta.cls}">${esc(statusMeta.label)}</span>
        ${t.netdev ? `<span class="pill info mono">${esc(t.netdev.device)} · ${esc(t.netdev.driver)}</span>` : ''}
        ${curTtl > 0 ? `<span class="pill accent mono">TTL ${curTtl}</span>` : ''}
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn btn-sm btn-primary" data-tether-act="attach">Detect &amp; Connect</button>
        ${t.uci_disabled
          ? `<button type="button" class="btn btn-sm" data-tether-act="enable">Enable</button>`
          : `<button type="button" class="btn btn-sm" data-tether-act="disable">Disconnect</button>`}
        ${t.usbmuxd_installed ? `<button type="button" class="btn btn-sm" data-tether-act="restart_usbmuxd" title="Restart iOS usbmuxd daemon to re-trigger Trust prompt">Restart iOS Pairing</button>` : ''}
      </div>
    </div>

    ${!t.installed ? `
      <div class="banner warn">
        ${icon('alert')}
        <div>
          <strong>USB Tethering kernel drivers are not installed yet.</strong>
          Re-run <code>./scripts/deploy.sh</code> or install via <code>apk add kmod-usb-net-ipheth usbmuxd kmod-usb-net-rndis kmod-usb-net-cdc-ncm kmod-usb-net-cdc-ether</code>.
        </div>
      </div>
    ` : ''}

    ${t.state === 'awaiting_ios_trust' ? `
      <div class="banner info">
        ${icon('usb')}
        <div>
          <strong>Apple iPhone / iPad detected on USB!</strong>
          Unlock your iPhone, tap <strong>Trust</strong> on the "Trust This Computer?" prompt, and turn ON <strong>Settings → Personal Hotspot → Allow Others to Join</strong>. Pocket-AP will automatically bring up the <code>tethering</code> uplink as soon as the USB network link appears.
        </div>
      </div>
    ` : ''}

    ${t.state === 'awaiting_android_tether' ? `
      <div class="banner info">
        ${icon('usb')}
        <div>
          <strong>USB smartphone detected!</strong>
          On Android, open <strong>Settings → Network &amp; internet → Hotspot &amp; tethering</strong> and turn ON <strong>USB tethering</strong>. Pocket-AP will bind it automatically via hotplug.
        </div>
      </div>
    ` : ''}

    <div class="grid-2" style="margin-bottom:14px;">
      <div class="kv-box">
        <div class="kv-row"><span class="kv-k">USB Device</span><span class="kv-v mono">${esc(tDevName || 'None attached')}</span></div>
        <div class="kv-row"><span class="kv-k">Kernel Driver</span><span class="kv-v mono">${esc(t.netdev?.driver || '—')}</span></div>
        <div class="kv-row"><span class="kv-k">IPv4 Address</span><span class="kv-v mono">${esc(tIp || (t.netdev ? 'Pending DHCP' : '—'))}</span></div>
        <div class="kv-row"><span class="kv-k">Gateway</span><span class="kv-v mono">${esc(tGw || '—')}</span></div>
        <div class="kv-row"><span class="kv-k">RX / TX</span><span class="kv-v mono">${tDevStats ? `${fmtBytes(tDevStats.rx_bytes)} / ${fmtBytes(tDevStats.tx_bytes)}` : '—'}</span></div>
        <div class="kv-row"><span class="kv-k">Uptime</span><span class="kv-v">${tUp ? esc(fmtUptime(tIface.uptime)) : '—'}</span></div>
      </div>

      <div class="metric-card">
        <h4 style="margin-bottom:6px;">USB Tethering Outbound TTL (Carrier Bypass)</h4>
        <p class="hint" style="margin-bottom:10px;">
          Rewrites outbound IPv4 TTL &amp; IPv6 Hop-Limit on tethered USB uplinks via <code>nftables</code>.
          <strong>65</strong> has the highest carrier bypass success rate: your phone subtracts 1 hop, so traffic reaches the tower at <strong>64</strong> (identical to native iOS/Android on-device data).
        </p>
        <form id="tether-ttl-form">
          <div class="input-row" style="margin-bottom:10px;">
            <select id="tether-ttl-preset" name="ttl_preset">
              <option value="0" ${selVal === '0' ? 'selected' : ''}>Off (Default pass-through)</option>
              <option value="65" ${selVal === '65' ? 'selected' : ''}>65 · iOS/Android/macOS +1 ★ Best Success (Carrier)</option>
              <option value="64" ${selVal === '64' ? 'selected' : ''}>64 · macOS / Linux / iOS / Android (Direct)</option>
              <option value="63" ${selVal === '63' ? 'selected' : ''}>63 · macOS / Linux / iOS / Android − 1</option>
              <option value="128" ${selVal === '128' ? 'selected' : ''}>128 · Windows (10/11) Direct</option>
              <option value="127" ${selVal === '127' ? 'selected' : ''}>127 · Windows (10/11) − 1</option>
              <option value="custom" ${selVal === 'custom' ? 'selected' : ''}>Custom TTL (1–255)…</option>
            </select>
            <input id="tether-ttl-custom" name="ttl_custom" type="number" class="mono" min="1" max="255" placeholder="65" value="${esc(custVal)}" style="width:82px; flex:0 0 82px; display:${selVal === 'custom' ? 'block' : 'none'};">
            <button type="submit" class="btn btn-sm btn-primary">Apply</button>
          </div>
        </form>
        <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">
          <span class="pill ${kmods.ipheth ? 'good' : ''}">iOS ipheth</span>
          <span class="pill ${t.usbmuxd_running ? 'good' : t.usbmuxd_installed ? 'warn' : ''}">usbmuxd ${t.usbmuxd_running ? 'ON' : 'OFF'}</span>
          <span class="pill ${kmods.rndis ? 'good' : ''}">Android RNDIS</span>
          <span class="pill ${kmods.cdc_ncm ? 'good' : ''}">Android NCM</span>
          <span class="pill ${kmods.cdc_ether ? 'good' : ''}">CDC Ether</span>
        </div>
      </div>
    </div>

    <div>
      <h4 style="margin-bottom:8px;">Attached USB Devices (${usbDevs.length})</h4>
      ${usbDevs.length === 0 ? `
        <p class="hint">Plug an iPhone or Android smartphone into the AX3000 USB 3.0 port — Pocket-AP detects and attaches it automatically.</p>
      ` : `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Device</th><th>Type</th><th>Vendor / Product</th><th>USB Speed</th></tr></thead>
            <tbody>
              ${usbDevs.map((u) => `
                <tr>
                  <td><strong>${esc(u.product || u.name || 'USB Device')}</strong>${u.manufacturer ? ` <span class="hint">(${esc(u.manufacturer)})</span>` : ''}</td>
                  <td><span class="pill ${u.kind === 'ios' || u.kind === 'android' ? 'accent' : ''}">${esc(u.kind === 'ios' ? 'iOS' : u.kind === 'android' ? 'Android' : 'USB')}</span></td>
                  <td class="mono">${esc(u.vendor_id ? `${u.vendor_id}:${u.product_id}` : (u.vendor || u.id || '—'))}</td>
                  <td>${esc((u.speed_mbps || u.speed) ? `${u.speed_mbps || u.speed} Mbps` : '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>
  `;
}

export const networkingView = {
  id: 'networking',
  title: 'Networking',

  render(container, state, { refresh }) {
    const snap = state.snapshot;
    if (!snap) {
      container.innerHTML = `<div class="card"><div class="card-body">Loading network interfaces…</div></div>`;
      return;
    }

    const wanCfg = snap.uciNet.wan || {};
    const lanCfg = snap.uciNet.lan || {};
    const wanProto = wanCfg.proto || 'dhcp';
    const wanDns = Array.isArray(wanCfg.dns) ? wanCfg.dns.join(' ') : (wanCfg.dns || '');
    const tetherBadge = snap.uplinks?.tethering?.up
      ? ' · ON'
      : (snap.tether?.state === 'awaiting_ios_trust' || snap.tether?.state === 'awaiting_android_tether')
        ? ' · Ready'
        : '';

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">${icon('network')} Network Interfaces & Routing</div>
          <span class="pill ${snap.publicNet.up ? 'good' : 'warn'}">Primary: ${esc(snap.uplinks.primaryType)}</span>
        </div>

        <div class="card-body">
          <div class="tabs">
            <button type="button" class="tab-btn ${activeTab === 'interfaces' ? 'active' : ''}" data-tab="interfaces">Live Interfaces</button>
            <button type="button" class="tab-btn ${activeTab === 'tether' ? 'active' : ''}" data-tab="tether">USB Tethering${esc(tetherBadge)}</button>
            <button type="button" class="tab-btn ${activeTab === 'wan' ? 'active' : ''}" data-tab="wan">Ethernet WAN</button>
            <button type="button" class="tab-btn ${activeTab === 'lan' ? 'active' : ''}" data-tab="lan">LAN Subnet</button>
            <button type="button" class="tab-btn ${activeTab === 'diag' ? 'active' : ''}" data-tab="diag">Diagnostics</button>
          </div>

          ${activeTab === 'tether' ? renderTetherTab(snap) : ''}

          ${activeTab === 'interfaces' ? `
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Interface</th>
                    <th>Status</th>
                    <th>Protocol</th>
                    <th>Device</th>
                    <th>IPv4 Address</th>
                    <th>RX / TX</th>
                    <th>Uptime</th>
                  </tr>
                </thead>
                <tbody>
                  ${snap.interfaces.filter((i) => i.interface !== 'loopback').map((i) => {
                    const devName = i.l3_device || i.device || '';
                    const dev = snap.netDevs[devName];
                    const ip = i['ipv4-address']?.[0] ? `${i['ipv4-address'][0].address}/${i['ipv4-address'][0].mask}` : '—';
                    return `
                      <tr>
                        <td><strong>${esc(i.interface)}</strong></td>
                        <td><span class="pill ${i.up ? 'good' : ''}">${i.up ? 'UP' : 'DOWN'}</span></td>
                        <td class="mono">${esc(i.proto || '—')}</td>
                        <td class="mono">${esc(devName || '—')}</td>
                        <td class="mono">${esc(ip)}</td>
                        <td class="mono">${dev?.stats ? `${fmtBytes(dev.stats.rx_bytes)} / ${fmtBytes(dev.stats.tx_bytes)}` : '—'}</td>
                        <td>${i.up ? esc(fmtUptime(i.uptime)) : '—'}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>

            <div style="margin-top:18px;">
              <h4 style="margin-bottom:8px;">USB Tethering & Attached USB Devices</h4>
              ${snap.usbDevices.length === 0 ? `
                <p class="hint">No USB devices attached. Plug in an Android/iPhone tether or LTE modem to detect USB networking interfaces (install <code>kmod-usb-net-rndis</code> / <code>kmod-usb-net-ipheth</code> if needed).</p>
              ` : `
                <div class="table-wrap">
                  <table>
                    <thead><tr><th>Device</th><th>Vendor / Product</th><th>Speed</th></tr></thead>
                    <tbody>
                      ${snap.usbDevices.map((u) => `
                        <tr>
                          <td><strong>${esc(u.product || u.name || 'USB Device')}</strong></td>
                          <td class="mono">${esc(u.vendor || '')} ${esc(u.id || '')}</td>
                          <td>${esc(u.speed ? `${u.speed} Mbps` : '—')}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              `}
            </div>
          ` : ''}

          ${activeTab === 'wan' ? `
            <form id="wan-form">
              <div class="form-grid">
                <div class="field">
                  <label for="wan-proto">WAN Protocol</label>
                  <select id="wan-proto" name="proto">
                    <option value="dhcp" ${wanProto === 'dhcp' ? 'selected' : ''}>DHCP Client (Hotel / Home Ethernet)</option>
                    <option value="static" ${wanProto === 'static' ? 'selected' : ''}>Static IPv4</option>
                    <option value="pppoe" ${wanProto === 'pppoe' ? 'selected' : ''}>PPPoE</option>
                  </select>
                </div>
                <div class="field">
                  <label>DNS Mode</label>
                  <label class="check-row" style="margin-top:8px;">
                    <input type="checkbox" name="peerdns" ${wanCfg.peerdns !== '0' ? 'checked' : ''}>
                    Use DNS servers advertised by upstream WAN
                  </label>
                </div>
              </div>

              <div id="wan-static-fields" class="form-grid" style="display:${wanProto === 'static' ? 'grid' : 'none'}; margin-top:12px;">
                <div class="field"><label>Static IPv4</label><input name="ipaddr" type="text" value="${esc(wanCfg.ipaddr || '')}" placeholder="192.168.100.2"></div>
                <div class="field"><label>Netmask</label><input name="netmask" type="text" value="${esc(wanCfg.netmask || '255.255.255.0')}"></div>
                <div class="field"><label>Gateway</label><input name="gateway" type="text" value="${esc(wanCfg.gateway || '')}" placeholder="192.168.100.1"></div>
              </div>

              <div id="wan-pppoe-fields" class="form-grid" style="display:${wanProto === 'pppoe' ? 'grid' : 'none'}; margin-top:12px;">
                <div class="field"><label>PPPoE Username</label><input name="username" type="text" value="${esc(wanCfg.username || '')}"></div>
                <div class="field"><label>PPPoE Password</label><input name="password" type="password" value="${esc(wanCfg.password || '')}"></div>
              </div>

              <div class="field" style="margin-top:12px;">
                <label>Custom WAN DNS (when automatic WAN DNS is unchecked)</label>
                <input name="dns" type="text" value="${esc(wanDns)}" placeholder="1.1.1.1 9.9.9.9">
              </div>

              <div style="margin-top:16px; display:flex; justify-content:space-between; align-items:center;">
                <span class="hint">Applied with 90-second auto-rollback protection.</span>
                <button type="submit" class="btn btn-primary">Save WAN Config</button>
              </div>
            </form>
          ` : ''}

          ${activeTab === 'lan' ? `
            <div class="banner info">
              <div>
                <strong>Travel Router Tip:</strong> Many hotel networks use <code>192.168.1.0/24</code>. Setting your travel router LAN IP to a less common subnet like <code>192.168.8.1</code> or <code>10.3.141.1</code> avoids IP collisions when repeating hotel Wi-Fi!
              </div>
            </div>
            <form id="lan-form">
              <div class="form-grid">
                <div class="field">
                  <label for="lan-ip">Router LAN IPv4 Address</label>
                  <input id="lan-ip" name="ipaddr" type="text" value="${esc(snap.localNet.ip)}" required>
                </div>
                <div class="field">
                  <label for="lan-mask">LAN Netmask</label>
                  <input id="lan-mask" name="netmask" type="text" value="${esc(snap.localNet.mask || lanCfg.netmask || '255.255.255.0')}" required>
                </div>
              </div>
              <div style="margin-top:16px; display:flex; justify-content:space-between; align-items:center;">
                <span class="hint">Changing LAN IP applies with 90s auto-rollback. Reconnect at the new IP if you change it.</span>
                <button type="submit" class="btn btn-primary">Save LAN IP</button>
              </div>
            </form>
          ` : ''}

          ${activeTab === 'diag' ? `
            <form id="diag-form" style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:14px;">
              <select name="action" style="width:auto; min-width:160px;">
                <option value="ping">Ping (4 packets)</option>
                <option value="nslookup">DNS Lookup (nslookup)</option>
                <option value="traceroute">Traceroute (12 hops)</option>
                <option value="portal_check">Captive Portal Check</option>
              </select>
              <input name="target" type="text" value="1.1.1.1" placeholder="Host or IP (e.g. 1.1.1.1 or openwrt.org)" style="flex:1; min-width:200px;">
              <button type="submit" class="btn btn-primary" ${diagBusy ? 'disabled' : ''}>${diagBusy ? 'Running…' : 'Run'}</button>
            </form>
            ${diagOutput ? `<div class="log-box">${esc(diagOutput)}</div>` : `<p class="hint">Run a network diagnostic directly from the OpenWrt router.</p>`}
          ` : ''}
        </div>
      </div>
    `;

    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        this.render(container, state, { refresh });
      });
    });

    container.querySelectorAll('[data-tether-act]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const action = btn.dataset.tetherAct;
        btn.disabled = true;
        try {
          const res = await controlUsbTethering(action);
          if (res?.ok) {
            pushToast(
              action === 'attach'
                ? `USB tethering attached (${res.device || 'tethering'}).`
                : action === 'disable'
                  ? 'USB tethering disconnected.'
                  : action === 'restart_usbmuxd'
                    ? 'Restarted iOS usbmuxd pairing daemon — check your iPhone for the Trust prompt.'
                    : 'USB tethering enabled.',
              'good',
              5000
            );
          } else {
            pushToast(res?.error || 'No USB tethered smartphone found yet — check Trust / USB Tethering on your phone.', 'warn', 6000);
          }
          setTimeout(refresh, 1500);
        } catch (err) {
          pushToast(err.message || 'USB tethering action failed.', 'crit');
          btn.disabled = false;
        }
      });
    });

    const tPreset = container.querySelector('#tether-ttl-preset');
    const tCustom = container.querySelector('#tether-ttl-custom');
    tPreset?.addEventListener('change', () => {
      if (tCustom) tCustom.style.display = tPreset.value === 'custom' ? 'block' : 'none';
    });
    container.querySelector('#tether-ttl-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const val = tPreset?.value === 'custom' ? normalizeTtl(tCustom?.value || '0') : normalizeTtl(tPreset?.value || '0');
        await setTtlConfig({ tether_ttl: val });
        pushToast(val > 0 ? `USB Tethering outbound TTL set to ${val}.` : 'USB Tethering TTL spoofing disabled.', 'good');
        refresh();
      } catch (err) {
        pushToast(err.message, 'crit');
      }
    });

    container.querySelector('#wan-proto')?.addEventListener('change', (e) => {
      const p = e.target.value;
      const st = container.querySelector('#wan-static-fields');
      const pp = container.querySelector('#wan-pppoe-fields');
      if (st) st.style.display = p === 'static' ? 'grid' : 'none';
      if (pp) pp.style.display = p === 'pppoe' ? 'grid' : 'none';
    });

    container.querySelector('#wan-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      try {
        await saveWanConfig({
          proto: f.proto.value,
          peerdns: f.peerdns.checked,
          ipaddr: f.ipaddr.value,
          netmask: f.netmask.value,
          gateway: f.gateway.value,
          username: f.username.value,
          password: f.password.value,
          dns: f.dns.value
        });
        openRollback('Update Ethernet WAN configuration', 90);
        setTimeout(refresh, 1800);
      } catch (err) {
        pushToast(err.message, 'crit');
      }
    });

    container.querySelector('#lan-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      try {
        await saveLanConfig({ ipaddr: f.ipaddr.value, netmask: f.netmask.value });
        openRollback(`Change LAN IP to ${f.ipaddr.value}`, 90);
      } catch (err) {
        pushToast(err.message, 'crit');
      }
    });

    container.querySelector('#diag-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      diagBusy = true;
      diagOutput = 'Running diagnostic on router…';
      this.render(container, state, { refresh });
      try {
        const res = await runDiagnostic(f.action.value, f.target.value);
        diagOutput = res.error ? `Error: ${res.error}` : (res.output || JSON.stringify(res, null, 2));
      } catch (err) {
        diagOutput = `Failed: ${err.message}\n(Ensure the pocket-ap ucode plugin is deployed via ./scripts/deploy.sh)`;
      } finally {
        diagBusy = false;
        this.render(container, state, { refresh });
      }
    });
  },

  onUpdate(container, state, ctx) {
    if (activeTab === 'interfaces' || activeTab === 'tether') {
      const ae = document.activeElement;
      if (ae && (ae.id === 'tether-ttl-preset' || ae.id === 'tether-ttl-custom')) return;
      this.render(container, state, ctx);
    }
  }
};
