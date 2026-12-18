// Dashboard View — Authentic RaspAP 3-column topology with orthogonal SVG bus connectors and live OpenWrt runtime state.

import { esc, icon, fmtUptime, fmtRate } from '../utils/dom.js';
import { renderDeviceIllustration } from '../utils/devices.js';
import { navigate } from '../state/store.js';
import { getRealtimeStats, getRfStats } from '../api/openwrt.js';

let ipTab = 'local'; // 'local' | 'public'
let selectedDev = '';
let rtPollHandle = null;
let latestRfStats = null;

function fmtMbps(mbps) {
  if (mbps == null || !Number.isFinite(mbps) || mbps <= 0) return '—';
  if (mbps >= 1000) {
    const g = mbps / 1000;
    return `${g >= 10 ? g.toFixed(0) : g.toFixed(2).replace(/\.?0+$/, '')} Gbps`;
  }
  return mbps >= 10 ? `${Math.round(mbps)} Mbps` : `${mbps.toFixed(1)} Mbps`;
}

function estimateRadioCeilingMbps(radio) {
  const w = Number(radio?.liveWidthMhz) || 20;
  if (radio?.band === '5' || radio?.band === '6') {
    if (w >= 160) return 1100;
    if (w >= 80) return 580;
    if (w >= 40) return 260;
    return 120;
  }
  return w >= 40 ? 150 : 80;
}

function computeExpectedMax(devName, snap, rfStats) {
  if (!devName || !snap) return { label: '—', sub: '', title: '' };

  // 1. Active Wi-Fi Client uplink (STA): use nl80211 expected_throughput_mbps (matches Data Usage RF Ceiling)
  const rfSta = rfStats?.sta;
  if (rfSta && rfSta.ifname === devName && rfSta.station) {
    const st = rfSta.station;
    const ceil = st.expected_throughput_mbps || (st.tx_bitrate_mbps ? st.tx_bitrate_mbps * 0.55 : null);
    if (ceil && ceil > 0) {
      const phyBits = [
        st.tx_bitrate_mbps ? `${Math.round(st.tx_bitrate_mbps)}↑` : '',
        st.rx_bitrate_mbps ? `${Math.round(st.rx_bitrate_mbps)}↓` : ''
      ].filter(Boolean).join('/');
      return {
        label: fmtMbps(ceil),
        sub: phyBits ? `PHY ${phyBits} Mbps` : 'RF ceiling',
        title: st.expected_throughput_mbps
          ? `Kernel nl80211 expected throughput ceiling (PHY ${phyBits || '—'} Mbps)`
          : `Estimated ~55% of Wi-Fi PHY rate (${phyBits || '—'} Mbps)`
      };
    }
  }
  if (snap.sta?.ifname === devName && snap.sta?.bitrate > 0) {
    const phy = snap.sta.bitrate > 10000 ? snap.sta.bitrate / 1000 : snap.sta.bitrate;
    return {
      label: fmtMbps(phy * 0.55),
      sub: `PHY ${Math.round(phy)} Mbps`,
      title: `Estimated ~55% of active Wi-Fi PHY bitrate (${Math.round(phy)} Mbps)`
    };
  }

  // 2. Local Hotspot AP interface
  const rfAp = (rfStats?.aps || []).find((a) => a && a.ifname === devName);
  if (rfAp && Array.isArray(rfAp.stations) && rfAp.stations.length > 0) {
    let bestCeil = 0;
    let bestPhy = 0;
    for (const st of rfAp.stations) {
      const c = st.expected_throughput_mbps || (st.tx_bitrate_mbps ? st.tx_bitrate_mbps * 0.55 : 0);
      if (c > bestCeil) {
        bestCeil = c;
        bestPhy = st.tx_bitrate_mbps || st.rx_bitrate_mbps || 0;
      }
    }
    if (bestCeil > 0) {
      return {
        label: fmtMbps(bestCeil),
        sub: bestPhy ? `PHY ${Math.round(bestPhy)} Mbps` : `${rfAp.stations.length} client${rfAp.stations.length === 1 ? '' : 's'}`,
        title: `Best active client RF ceiling on ${devName}`
      };
    }
  }
  const matchRadio = (snap.radios || []).find((r) => r.activeIfname === devName);
  if (matchRadio) {
    const est = estimateRadioCeilingMbps(matchRadio);
    const w = matchRadio.liveWidthMhz || 20;
    return {
      label: `~${fmtMbps(est)}`,
      sub: `${matchRadio.bandShort} ${w} MHz est.`,
      title: `Estimated single-hop Wi-Fi ceiling for ${matchRadio.bandLabel} at ${w} MHz`
    };
  }

  // 3. Wired Ethernet or Bridge interface (e.g. eth0, eth1, br-lan)
  const dev = snap.netDevs?.[devName];
  let linkSpeed = Number(dev?.link?.speed || 0);
  if (!linkSpeed && devName === 'br-lan') {
    const ports = Array.isArray(dev?.ports) ? dev.ports : [];
    for (const p of ports) {
      const sp = Number(snap.netDevs?.[p]?.link?.speed || 0);
      if (sp > linkSpeed) linkSpeed = sp;
    }
  }
  if (linkSpeed > 0 && linkSpeed < 65535) {
    const tcpMax = linkSpeed * 0.94;
    const linkLabel = linkSpeed >= 1000 ? `${(linkSpeed / 1000).toFixed(linkSpeed % 1000 === 0 ? 0 : 1)}G` : `${linkSpeed}M`;
    return {
      label: fmtMbps(tcpMax),
      sub: `${linkLabel} Ethernet`,
      title: `Practical TCP ceiling (~94%) of ${linkLabel} Ethernet link (${linkSpeed} Mbps)`
    };
  }
  // Bridge with no wired carrier: fall back to fastest active AP on LAN
  if (devName === 'br-lan') {
    const upRadio = (snap.radios || []).filter((r) => r.runtimeUp).sort((a, b) => estimateRadioCeilingMbps(b) - estimateRadioCeilingMbps(a))[0];
    if (upRadio) {
      const est = estimateRadioCeilingMbps(upRadio);
      return {
        label: `~${fmtMbps(est)}`,
        sub: `${upRadio.bandShort} AP est.`,
        title: `Estimated LAN ceiling via active ${upRadio.bandLabel} Hotspot`
      };
    }
  }

  // 4. WireGuard / tunnel: bounded by active uplink
  if (/^wg\d*/i.test(devName)) {
    const upDev = snap.sta?.ifname || snap.uplinks?.ethernet?.device;
    if (upDev && upDev !== devName) {
      const base = computeExpectedMax(upDev, snap, rfStats);
      if (base.label !== '—') {
        return { label: base.label, sub: `via ${upDev}`, title: `Bounded by active uplink (${upDev})` };
      }
    }
  }

  return { label: '—', sub: '', title: '' };
}

function fmtSpan(firstMs, lastMs) {
  const sec = Math.max(0, Math.round((lastMs - firstMs) / 1000));
  if (sec < 5) return 'Live';
  if (sec < 60) return `-${sec}s → Now`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `-${m}m ${s}s → Now` : `-${m}m → Now`;
}

function buildSmoothPath(coords) {
  if (!coords.length) return '';
  if (coords.length === 1) return `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  if (coords.length === 2) {
    return `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)} L${coords[1].x.toFixed(1)},${coords[1].y.toFixed(1)}`;
  }
  let d = `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length - 1; i++) {
    const mx = (coords[i].x + coords[i + 1].x) / 2;
    const my = (coords[i].y + coords[i + 1].y) / 2;
    d += ` Q${coords[i].x.toFixed(1)},${coords[i].y.toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)}`;
  }
  const last = coords[coords.length - 1];
  d += ` L${last.x.toFixed(1)},${last.y.toFixed(1)}`;
  return d;
}

function buildRates(points) {
  // luci.getRealtimeStats returns [[timestamp, rx_bytes, rx_pkts, tx_bytes, tx_pkts], ...]
  if (!Array.isArray(points) || points.length < 2) return [];
  const rates = [];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    const dt = Math.max(1, Number(cur[0]) - Number(prev[0]));
    const rx = Math.max(0, (Number(cur[1]) - Number(prev[1])) / dt);
    const tx = Math.max(0, (Number(cur[3]) - Number(prev[3])) / dt);
    rates.push({ t: Number(cur[0]), rx, tx });
  }
  return rates;
}

function smoothRateSeries(vals) {
  if (vals.length < 3) return vals;
  const out = [vals[0]];
  for (let i = 1; i < vals.length - 1; i++) {
    out.push(vals[i - 1] * 0.2 + vals[i] * 0.6 + vals[i + 1] * 0.2);
  }
  out.push(vals[vals.length - 1]);
  return out;
}

function renderTrafficSvg(rates) {
  if (!rates.length) {
    return `<div style="padding:42px 0; text-align:center; color:var(--text-dim);">Waiting for realtime traffic samples…</div>`;
  }
  const dup = rates.length === 1;
  const pts = dup ? [rates[0], rates[0]] : rates;
  const rxRaw = pts.map((r) => r.rx);
  const txRaw = pts.map((r) => r.tx);
  const rxSmoothed = smoothRateSeries(rxRaw);
  const txSmoothed = smoothRateSeries(txRaw);

  const rxPeak = Math.max(0, ...rxRaw);
  const txPeak = Math.max(0, ...txRaw);
  const maxVal = Math.max(12500, ...rxSmoothed, ...txSmoothed) * 1.15;

  const W = 720, H = 188, padL = 62, padR = 14, padT = 12, padB = 12;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;
  const midY = (padT + baseY) / 2;

  const xAt = (i) => padL + (i / Math.max(1, pts.length - 1)) * plotW;
  const yAt = (v) => padT + (1 - Math.min(maxVal, Math.max(0, v)) / Math.max(1, maxVal)) * plotH;

  const rxCoords = rxSmoothed.map((v, i) => ({ x: xAt(i), y: yAt(v) }));
  const txCoords = txSmoothed.map((v, i) => ({ x: xAt(i), y: yAt(v) }));

  const rxPath = buildSmoothPath(rxCoords);
  const txPath = buildSmoothPath(txCoords);
  const rxArea = `${rxPath} L${rxCoords[rxCoords.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${rxCoords[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;
  const txArea = `${txPath} L${txCoords[txCoords.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${txCoords[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;

  const rxEnd = rxCoords[rxCoords.length - 1];
  const txEnd = txCoords[txCoords.length - 1];
  const spanLabel = rates.length >= 2 ? fmtSpan(rates[0].t * 1000, rates[rates.length - 1].t * 1000) : 'Live';

  return `
    <svg class="chart-svg" style="height:188px;" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Live interface throughput">
      <defs>
        <linearGradient id="dash-rt-rx" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02"/>
        </linearGradient>
        <linearGradient id="dash-rt-tx" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--warn)" stop-opacity="0.16"/>
          <stop offset="100%" stop-color="var(--warn)" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="var(--border)" stroke-dasharray="3 3"/>
      <line x1="${padL}" y1="${midY.toFixed(1)}" x2="${W - padR}" y2="${midY.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/>
      <line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="var(--border-strong)"/>
      <text x="${padL - 6}" y="${padT + 8}" text-anchor="end" fill="var(--text-dim)" font-size="9.5" font-family="var(--font-mono)">${esc(fmtRate(maxVal))}</text>
      <text x="${padL - 6}" y="${(midY + 3).toFixed(1)}" text-anchor="end" fill="var(--text-dim)" font-size="9" font-family="var(--font-mono)">${esc(fmtRate(maxVal / 2))}</text>
      <text x="${padL - 6}" y="${baseY}" text-anchor="end" fill="var(--text-dim)" font-size="9" font-family="var(--font-mono)">0 bps</text>
      <path d="${rxArea}" fill="url(#dash-rt-rx)"/>
      <path d="${txArea}" fill="url(#dash-rt-tx)"/>
      <path d="${rxPath}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="${txPath}" fill="none" stroke="var(--warn)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${rxEnd.x.toFixed(1)}" cy="${rxEnd.y.toFixed(1)}" r="3.4" fill="var(--accent)" stroke="var(--surface)" stroke-width="1.4"/>
      <circle cx="${txEnd.x.toFixed(1)}" cy="${txEnd.y.toFixed(1)}" r="3.1" fill="var(--warn)" stroke="var(--surface)" stroke-width="1.3"/>
    </svg>
    <div class="rf-spark-legend">
      <span class="rf-legend-items">
        <span class="rf-legend-dot"><i style="background:var(--accent);"></i>RX Peak: ${esc(fmtRate(rxPeak))}</span>
        <span class="rf-legend-dot"><i style="background:var(--warn);"></i>TX Peak: ${esc(fmtRate(txPeak))}</span>
      </span>
      <span>${esc(spanLabel)}</span>
    </div>
  `;
}

function dashDevLabel(devName, snap) {
  if (snap?.sta?.ifname === devName) return `${devName} (WWAN Uplink · ${snap.sta.bandShort || snap.sta.bandLabel || 'STA'})`;
  const apRadio = (snap?.radios ?? []).find((r) => r.activeIfname === devName);
  if (apRadio) return `${devName} (Hotspot · ${apRadio.bandLabel || apRadio.bandShort})`;
  if (devName === 'br-lan') return `${devName} (LAN Bridge)`;
  if (devName === snap?.uplinks?.ethernet?.device) return `${devName} (Ethernet WAN)`;
  const d = snap?.netDevs?.[devName];
  return `${devName} (${d?.up ? 'up' : 'down'})`;
}

function renderLeftBusSvg(uplinks) {
  // 4 left rows aligned to .topo-endpoint icon centers -> converge on x=55 -> router at y=174, x=110
  const ys = [
    { key: 'ethernet', y: 28, on: !!uplinks.ethernet.up },
    { key: 'repeater', y: 125, on: !!uplinks.repeater.up },
    { key: 'tethering', y: 223, on: !!uplinks.tethering.up },
    { key: 'cellular', y: 320, on: !!uplinks.cellular.up }
  ];
  const anyOn = ys.some((r) => r.on);

  // Dashed background skeleton (exact RaspAP dashed.svg geometry)
  const baseLines = `
    <line x1="55" y1="28" x2="55" y2="320" stroke="var(--line-inactive)" stroke-width="2.5" stroke-dasharray="6 4"/>
    ${ys.map((r) => `<line x1="0" y1="${r.y}" x2="55" y2="${r.y}" stroke="var(--line-inactive)" stroke-width="2.5" stroke-dasharray="6 4"/>`).join('')}
    <line x1="55" y1="174" x2="110" y2="174" stroke="var(--line-inactive)" stroke-width="2.5" stroke-dasharray="6 4"/>
  `;

  // Solid active overlay for each live upstream link
  const activeLines = ys.filter((r) => r.on).map((r) => `
    <path d="M0 ${r.y} H55 V174 H110" fill="none" stroke="var(--line-active)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
  `).join('');

  return `
    <svg class="topo-bus" viewBox="0 0 110 348" preserveAspectRatio="none" aria-hidden="true">
      ${baseLines}
      ${activeLines}
      ${anyOn ? `<circle cx="107" cy="174" r="4" fill="var(--line-active)"/>` : ''}
    </svg>
  `;
}

function renderRightBusSvg(wifiActive, wiredActive) {
  // Router at x=0, y=174 -> spine x=55 -> top y=87 (wireless), bottom y=261 (wired)
  const anyOn = wifiActive || wiredActive;
  const baseLines = `
    <line x1="0" y1="174" x2="55" y2="174" stroke="var(--line-inactive)" stroke-width="2.5" stroke-dasharray="6 4"/>
    <line x1="55" y1="87" x2="55" y2="261" stroke="var(--line-inactive)" stroke-width="2.5" stroke-dasharray="6 4"/>
    <line x1="55" y1="87" x2="110" y2="87" stroke="var(--line-inactive)" stroke-width="2.5" stroke-dasharray="6 4"/>
    <line x1="55" y1="261" x2="110" y2="261" stroke="var(--line-inactive)" stroke-width="2.5" stroke-dasharray="6 4"/>
  `;
  const activeLines = `
    ${wifiActive ? `<path d="M0 174 H55 V87 H110" fill="none" stroke="var(--line-active)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
    ${wiredActive ? `<path d="M0 174 H55 V261 H110" fill="none" stroke="var(--line-active)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
    ${anyOn ? `<circle cx="3" cy="174" r="4" fill="var(--line-active)"/>` : ''}
  `;
  return `
    <svg class="topo-bus" viewBox="0 0 110 348" preserveAspectRatio="none" aria-hidden="true">
      ${baseLines}
      ${activeLines}
    </svg>
  `;
}

export const dashboardView = {
  id: 'dashboard',
  title: 'Dashboard',

  cleanup() {
    if (rtPollHandle) {
      clearInterval(rtPollHandle);
      rtPollHandle = null;
    }
  },

  renderTop(snap) {
    const wifiClients = snap.clients.filter((c) => c.isWifi);
    const wiredClients = snap.clients.filter((c) => !c.isWifi);
    const hs = snap.hotspotSummary;
    const up = snap.uplinks;

    const ipDetails = ipTab === 'local'
      ? `
        <div>IP Address: <a href="#dhcp" data-go="dhcp">${esc(snap.localNet.ip)}</a></div>
        <div>Netmask: <a href="#dhcp" data-go="dhcp">${esc(snap.localNet.mask)}</a></div>
        <div>MAC Address: <strong>${esc(snap.localNet.mac)}</strong></div>
        <div>SSID: <a href="#hotspot" data-go="hotspot">${esc(hs.primarySsid)}</a></div>
      `
      : `
        <div>Uplink IP: <a href="#networking" data-go="networking">${esc(snap.publicNet.ip)}</a></div>
        <div>Netmask: <strong>${esc(snap.publicNet.mask)}</strong></div>
        <div>Gateway: <strong>${esc(snap.publicNet.gateway)}</strong></div>
        <div>Upstream SSID: <a href="#wifi-client" data-go="wifi-client">${esc(snap.publicNet.ssid)}</a></div>
      `;

    return `
      ${hs.anyApOutOfSync ? `
        <div class="banner warn">
          ${icon('alert')}
          <div>
            <strong>Hotspot Config vs Live State Mismatch:</strong>
            UCI wireless settings differ from live <code>hostapd</code> state. Open <a href="#hotspot" data-go="hotspot">Hotspot</a> to reconcile.
          </div>
        </div>
      ` : ''}

      <!-- RaspAP Signature Dashboard Card -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">${icon('dashboard')} Dashboard</div>
          <div style="display:flex; gap:8px; align-items:center;">
            <span class="pill ${snap.publicNet.up ? 'good' : 'warn'}">
              ${snap.publicNet.up ? `Online (${esc(up.primaryType)})` : 'No WAN Uplink'}
            </span>
            <button type="button" class="btn btn-sm" id="dash-refresh">${icon('refresh', 'icon-sm')} Refresh</button>
          </div>
        </div>

        <div class="card-body">
          <div class="raspap-topo">
            <!-- LEFT: Upstream Connections -->
            <div class="topo-side">
              <a href="#networking" class="topo-endpoint left ${up.ethernet.up ? 'active' : ''}" data-go="networking">
                <div>
                  <div class="topo-endpoint-label">Ethernet</div>
                  <div class="topo-endpoint-sub">${up.ethernet.up ? esc(up.ethernet.ip) : esc(up.ethernet.device)}</div>
                </div>
                <div class="topo-endpoint-icon">${icon('ethernet')}</div>
              </a>

              <a href="#wifi-client" class="topo-endpoint left ${up.repeater.up ? 'active' : ''}" data-go="wifi-client">
                <div>
                  <div class="topo-endpoint-label">Repeater</div>
                  <div class="topo-endpoint-sub">${up.repeater.up ? esc(up.repeater.ssid) : (snap.sta.configured ? 'Configured' : 'Scan Wi-Fi')}</div>
                </div>
                <div class="topo-endpoint-icon">${icon('wifi')}</div>
              </a>

              <a href="#networking" class="topo-endpoint left ${up.tethering.up ? 'active' : ''}" data-go="networking">
                <div>
                  <div class="topo-endpoint-label">Tethering</div>
                  <div class="topo-endpoint-sub">${up.tethering.up ? esc(up.tethering.ip) : 'USB Phone'}</div>
                </div>
                <div class="topo-endpoint-icon">${icon('usb')}</div>
              </a>

              <a href="#networking" class="topo-endpoint left ${up.cellular.up ? 'active' : ''}" data-go="networking">
                <div>
                  <div class="topo-endpoint-label">Cellular</div>
                  <div class="topo-endpoint-sub">${up.cellular.up ? esc(up.cellular.ip) : 'LTE / 5G'}</div>
                </div>
                <div class="topo-endpoint-icon">${icon('cell')}</div>
              </a>
            </div>

            <!-- LEFT ORTHOGONAL BUS -->
            ${renderLeftBusSvg(up)}

            <!-- CENTER DEVICE HUB (Exact RaspAP Structure) -->
            <div class="center-device">
              <a href="#system" data-go="system" class="device-svg-wrap" title="System Info">
                ${renderDeviceIllustration(snap.board, { online: snap.publicNet.up, apUp: hs.anyApRuntimeUp })}
              </a>
              <div>
                <div class="device-label"><a href="#system" data-go="system" style="color:inherit;">${esc(snap.board.model)}</a></div>
                <div class="device-sub">${esc(snap.board.firmware)} • Up ${esc(fmtUptime(snap.system.uptimeSec))}</div>
              </div>

              <div class="ip-info-toggle" role="tablist">
                <button type="button" class="${ipTab === 'public' ? 'active' : ''}" data-iptab="public">Public</button>
                <button type="button" class="${ipTab === 'local' ? 'active' : ''}" data-iptab="local">Local</button>
              </div>

              <div class="center-kv">${ipDetails}</div>

              <div class="device-status-row">
                <a href="#hotspot" class="status-item ${hs.anyApOutOfSync ? 'warn' : hs.anyApRuntimeUp ? 'active' : ''}" data-go="hotspot">
                  ${icon('hotspot', 'icon-lg')}
                  <span>AP</span>
                </a>
                <a href="#hotspot" class="status-item ${hs.bridgedAp ? 'active' : ''}" data-go="hotspot">
                  ${icon('bridge', 'icon-lg')}
                  <span>Bridged</span>
                </a>
                <a href="#adblock" class="status-item ${snap.adblock.portalBypassed ? 'warn' : snap.adblock.active ? 'active' : ''}" data-go="adblock">
                  ${icon('adblock', 'icon-lg')}
                  <span>AdGuard</span>
                </a>
                <a href="#vpn" class="status-item ${snap.vpn.active ? 'active' : ''}" data-go="vpn">
                  ${icon('vpn', 'icon-lg')}
                  <span>${esc(snap.vpn.label)}</span>
                </a>
                <a href="#networking" class="status-item ${snap.firewall.active ? 'active' : ''}" data-go="networking">
                  ${icon('flame', 'icon-lg')}
                  <span>Firewall</span>
                </a>
              </div>

              <div class="wifi-bands">
                ${snap.radios?.some((x) => x.supports6g) ? `<a href="#hotspot" class="band ${hs.band6Up ? 'active' : ''}" data-go="hotspot">6G</a>` : ''}
                <a href="#hotspot" class="band ${hs.band5Up ? 'active' : ''}" data-go="hotspot">5G</a>
                <a href="#hotspot" class="band ${hs.band24Up ? 'active' : ''}" data-go="hotspot">2.4G</a>
              </div>

              <!-- Mobile Compact Summary -->
              <div class="clients-mobile">
                <a href="#wifi-client" class="mobile-bubble" data-go="wifi-client" title="Uplink: ${esc(up.primaryType)}">
                  ${icon('globe', 'icon-lg')}
                  <span class="mobile-bubble-badge">${snap.publicNet.up ? 'ON' : '—'}</span>
                </a>
                <a href="#dhcp" class="mobile-bubble" data-go="dhcp" title="Connected Clients">
                  ${icon('laptop', 'icon-lg')}
                  <span class="mobile-bubble-badge">${snap.clients.length}</span>
                </a>
              </div>
            </div>

            <!-- RIGHT ORTHOGONAL BUS -->
            ${renderRightBusSvg(wifiClients.length > 0, wiredClients.length > 0)}

            <!-- RIGHT: Connected Clients -->
            <div class="topo-side topo-side-right">
              <a href="#dhcp" class="topo-endpoint right ${wifiClients.length > 0 ? 'active' : ''}" data-go="dhcp">
                <div class="topo-endpoint-icon">${icon('wifi')}</div>
                <div>
                  <div class="topo-endpoint-label">${wifiClients.length} Wireless</div>
                  <div class="topo-endpoint-sub">${wifiClients.length > 0 ? esc(wifiClients[0].hostname) : (hs.anyApRuntimeUp ? 'Hotspot ready' : 'AP stopped')}</div>
                </div>
              </a>

              <a href="#dhcp" class="topo-endpoint right ${wiredClients.length > 0 ? 'active' : ''}" data-go="dhcp">
                <div class="topo-endpoint-icon">${icon('laptop')}</div>
                <div>
                  <div class="topo-endpoint-label">${wiredClients.length} Wired</div>
                  <div class="topo-endpoint-sub">${wiredClients.length > 0 ? esc(wiredClients[0].hostname) : 'LAN Ethernet'}</div>
                </div>
              </a>
            </div>
          </div>
        </div>

        <div class="card-footer">
          <span>
            Live OpenWrt state via <code>luci-rpc</code> + <code>uci</code> —
            ${snap.radios.map((r) => {
              const st = r.runtimeUp
                ? `UP (Ch ${esc(r.liveChannel)}${r.liveWidthMhz ? ` • ${r.liveWidthMhz}MHz` : ''})`
                : r.apState === 'waiting_sta'
                  ? 'PAUSED (Waiting for STA)'
                  : r.apState === 'desync'
                    ? 'DESYNC (AP Down)'
                    : r.staOnRadio?.enabled
                      ? (r.staOnRadio.associated
                        ? `STA Only (Ch ${esc(r.staOnRadio.channel || r.liveChannel)})`
                        : 'STA Disconnected')
                      : 'OFF';
              return `${esc(r.bandShort)}: <strong>${st}</strong>`;
            }).join(' · ')}
          </span>
          <span>Updated ${new Date(snap.fetchedAt).toLocaleTimeString()}</span>
        </div>
      </div>

      <!-- Compact Telemetry Row -->
      <div class="grid-4" style="margin-bottom:18px;">
        <div class="metric-card">
          <div class="metric-label">Memory Used</div>
          <div class="metric-val">${snap.system.memUsedPct}%</div>
          <div class="metric-sub">${Math.round((snap.system.memTotal - snap.system.memAvail) / 1048576)} / ${Math.round(snap.system.memTotal / 1048576)} MB</div>
          <div class="meter"><div class="meter-fill ${snap.system.memUsedPct >= 85 ? 'crit' : snap.system.memUsedPct >= 70 ? 'warn' : ''}" style="width:${snap.system.memUsedPct}%"></div></div>
        </div>
        <div class="metric-card">
          <div class="metric-label">CPU Load</div>
          <div class="metric-val">${snap.system.cpuUsedPct != null ? `${snap.system.cpuUsedPct}%` : esc(snap.system.loadAvg[0])}</div>
          <div class="metric-sub">1m/5m/15m: ${esc(snap.system.loadAvg.join(' / '))}</div>
          <div class="meter"><div class="meter-fill" style="width:${snap.system.cpuUsedPct ?? Math.min(100, Number(snap.system.loadAvg[0]) * 50)}%"></div></div>
        </div>
        <div class="metric-card">
          <div class="metric-label">CPU Temp</div>
          <div class="metric-val">${snap.system.tempC != null ? `${snap.system.tempC.toFixed(1)} °C` : 'N/A'}</div>
          <div class="metric-sub">${snap.pluginOnline ? 'Hardware thermal sensor' : 'ucode plugin inactive'}</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Travel Safeguards</div>
          <div class="metric-val">${snap.portal?.active ? 'Portal Mode' : snap.vpn.killSwitch ? 'Kill-Switch' : snap.travel.rebindProtection ? 'Protected' : 'Relaxed'}</div>
          <div class="metric-sub">Rebind: ${snap.travel.rebindProtection ? 'On' : 'Off'} · AdGuard: ${snap.adblock.portalBypassed ? 'Bypassed (Portal)' : snap.adblock.active ? 'Active' : 'Off'}</div>
        </div>
      </div>
    `;
  },

  bindTopEvents(topEl, state, { refresh }) {
    topEl.querySelector('#dash-refresh')?.addEventListener('click', refresh);
    topEl.querySelectorAll('[data-iptab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ipTab = btn.dataset.iptab;
        topEl.innerHTML = this.renderTop(state.snapshot);
        this.bindTopEvents(topEl, state, { refresh });
      });
    });
    topEl.querySelectorAll('[data-go]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        navigate(el.dataset.go);
      });
    });
  },

  render(container, state, ctx) {
    this.cleanup();
    const snap = state.snapshot;
    if (!snap) {
      container.innerHTML = `<div class="card"><div class="card-body">Loading live router status from OpenWrt…</div></div>`;
      return;
    }

    const devs = Object.values(snap.netDevs || {}).filter((d) => d && d.name && d.name !== 'lo');
    if (!selectedDev || !devs.some((d) => d.name === selectedDev)) {
      selectedDev = devs.find((d) => d.name === snap.sta?.ifname && d.up)?.name ||
                    devs.find((d) => d.name === snap.publicNet?.iface)?.name ||
                    devs.find((d) => d.name === 'br-lan')?.name ||
                    devs[0]?.name || 'br-lan';
    }

    container.innerHTML = `
      <div id="dash-top-mount">${this.renderTop(snap)}</div>

      <!-- Live Interface Throughput (Moved from Data Usage) -->
      <div class="card" id="dash-rt-card">
        <div class="card-header">
          <div class="card-title">${icon('chart')} Live Interface Throughput</div>
          <div style="display:flex; gap:8px; align-items:center;">
            <label for="dash-rt-dev" style="margin:0; font-size:0.8rem; opacity:0.9;">Device:</label>
            <select id="dash-rt-dev" style="width:auto; min-width:170px; padding:4px 8px; font-size:0.82rem;">
              ${devs.map((d) => `<option value="${esc(d.name)}" ${d.name === selectedDev ? 'selected' : ''}>${esc(dashDevLabel(d.name, snap))}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="card-body">
          <div style="display:flex; gap:18px; flex-wrap:wrap; align-items:center; margin-bottom:12px;">
            <div><span class="pill accent">RX Download</span> <strong class="mono" id="dash-rt-rx">—</strong></div>
            <div><span class="pill warn">TX Upload</span> <strong class="mono" id="dash-rt-tx">—</strong></div>
            <div id="dash-rt-max-wrap" style="margin-left:auto; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <span class="pill">Expected Max</span>
              <strong class="mono" id="dash-rt-max">—</strong>
              <span class="hint" id="dash-rt-max-sub" style="font-size:0.76rem;"></span>
            </div>
          </div>
          <div class="chart-wrap" id="dash-rt-chart">
            <div style="padding:42px 0; text-align:center; color:var(--text-dim);">Loading live samples for <code>${esc(selectedDev)}</code>…</div>
          </div>
        </div>
      </div>
    `;

    const topMount = container.querySelector('#dash-top-mount');
    if (topMount) this.bindTopEvents(topMount, state, ctx);

    let currentSnap = snap;
    const renderExpectedMax = () => {
      const info = computeExpectedMax(selectedDev, currentSnap, latestRfStats);
      const maxEl = container.querySelector('#dash-rt-max');
      const subEl = container.querySelector('#dash-rt-max-sub');
      const wrapEl = container.querySelector('#dash-rt-max-wrap');
      if (maxEl) maxEl.textContent = info.label;
      if (subEl) subEl.textContent = info.sub ? `(${info.sub})` : '';
      if (wrapEl && info.title) wrapEl.title = info.title;
    };

    const fetchChart = async () => {
      try {
        const [res, rf] = await Promise.all([
          getRealtimeStats('interface', selectedDev),
          getRfStats().catch(() => null)
        ]);
        if (rf) latestRfStats = rf;
        const rates = buildRates(res?.result ?? []);
        const chartEl = container.querySelector('#dash-rt-chart');
        const rxEl = container.querySelector('#dash-rt-rx');
        const txEl = container.querySelector('#dash-rt-tx');
        if (chartEl) chartEl.innerHTML = renderTrafficSvg(rates);
        const last = rates[rates.length - 1];
        if (rxEl) rxEl.textContent = last ? fmtRate(last.rx) : '0 bps';
        if (txEl) txEl.textContent = last ? fmtRate(last.tx) : '0 bps';
        renderExpectedMax();
      } catch { /* ignore transient error */ }
    };

    renderExpectedMax();

    container.querySelector('#dash-rt-dev')?.addEventListener('change', (e) => {
      selectedDev = e.target.value;
      renderExpectedMax();
      fetchChart();
    });

    fetchChart();
    rtPollHandle = setInterval(fetchChart, 2500);
    container._updateDashSnap = (nextSnap) => {
      currentSnap = nextSnap;
      renderExpectedMax();
    };
  },

  onUpdate(container, state, ctx) {
    if (!state?.snapshot) return;
    if (typeof container._updateDashSnap === 'function') {
      container._updateDashSnap(state.snapshot);
    }
    const topMount = container.querySelector('#dash-top-mount');
    if (topMount) {
      topMount.innerHTML = this.renderTop(state.snapshot);
      this.bindTopEvents(topMount, state, ctx);
    } else {
      this.render(container, state, ctx);
    }
  }
};
