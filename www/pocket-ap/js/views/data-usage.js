// Data Usage & Passive Wireless RF Telemetry View
// Combines zero-probe kernel nl80211 station/survey telemetry & sysfs counters
// (Hotel WWAN STA health + Local Hotspot AP talkiest-client ranking)
// with zero-dependency SVG live throughput graphs via luci.getRealtimeStats.

import { esc, icon, fmtBytes, fmtRate, fmtUptime, renderSignalBars } from '../utils/dom.js';
import { getRealtimeStats, getRfStats, getDestinations, resetDestinations, setDnsLogEnabled } from '../api/openwrt.js';
import { pushToast } from '../state/store.js';

let selectedDev = '';
let clientSort = 'live'; // 'live' | 'total' | 'snr' | 'phy'
let destLimit = 10;      // Top X destinations (default 10)
let destMode = 'both';   // 'both' | 'app' | 'ip'
let destSort = 'total';  // 'total' | 'live'
let destIncludeLocal = false;
let destFilter = '';
let pollHandle = null;
let latestSnap = null;
let latestRf = null;
let latestDest = null;

// Rolling previous samples for passive delta calculations (zero RF probing)
let prevSample = null; // { uptimeSec, fetchedMs, staSysfs: {}, staStats: {}, apSysfs: {}, clients: {} }
let staDropTracker = {}; // ifname -> { lastConnected: number, drops: number, lastDropAt: number }
let staRetryRing = {}; // ifname -> Array<{ mac, tx_packets, tx_retries, tx_failed }> (7 samples = 6 intervals ≈ 15s)
const RETRY_RING_SAMPLES = 7;
const RETRY_MIN_PKTS = 30;

// Bounded UniFi TX retry ratio: strictly 0–100%
function boundedRetryPct(retries, pkts) {
  const r = Math.max(0, Number(retries || 0));
  const p = Math.max(0, Number(pkts || 0));
  const denom = p + r;
  return denom > 0 ? (r / denom) * 100 : 0;
}

// Rolling UniFi-style RF & host-count timeline history (72 samples ≈ 3 min @ 2.5s)
const RF_HIST_KEY = 'pocket_ap_rf_hist_v2';
const RF_HIST_MAX = 72;
const RF_HIST_MAX_AGE_MS = 10 * 60 * 1000;
let rfHistory = loadRfHistory(); // { [ifname]: Array<sample> }

function loadRfHistory() {
  try {
    const raw = sessionStorage.getItem(RF_HIST_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const cutoff = Date.now() - RF_HIST_MAX_AGE_MS;
    const clean = {};
    for (const [k, arr] of Object.entries(parsed)) {
      if (Array.isArray(arr)) {
        clean[k] = arr.filter((p) => p && Number(p.t) >= cutoff).slice(-RF_HIST_MAX);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveRfHistory() {
  try {
    sessionStorage.setItem(RF_HIST_KEY, JSON.stringify(rfHistory));
  } catch { /* ignore quota errors */ }
}

function fmtSpan(firstMs, lastMs) {
  const sec = Math.max(0, Math.round((lastMs - firstMs) / 1000));
  if (sec < 5) return 'Live';
  if (sec < 60) return `-${sec}s → Now`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `-${m}m ${s}s → Now` : `-${m}m → Now`;
}

// Midpoint quadratic Bezier path — silky UniFi smoothness with zero overshoot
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

// Clean step-line path for integer Host Count over time
function buildStepPath(coords) {
  if (!coords.length) return '';
  let d = `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    d += ` H${coords[i].x.toFixed(1)} V${coords[i].y.toFixed(1)}`;
  }
  return d;
}

function renderUnifiChart({
  id,
  height = 76,
  points = [],
  series = [],
  yMin = 0,
  yMax = 100,
  yFormat = (v) => String(Math.round(v)),
  warnLine = null, // { value, label, shadeAbove?: boolean }
  spikes = null,   // { values: number[], color: string, maxVal?: number }
  hosts = [],
  legend = [],
  spanLabel = 'Live',
  ariaLabel = 'Telemetry chart'
}) {
  const nRaw = points.length;
  if (!nRaw) {
    return `<div class="rf-spark-wrap"><div style="height:${height}px; display:grid; place-items:center; color:var(--text-dim); font-size:0.75rem;">Collecting samples…</div></div>`;
  }

  // Duplicate single initial sample so chart renders a crisp baseline immediately on first poll
  const dup = nRaw === 1;
  const n = dup ? 2 : nRaw;
  const normArr = (arr) => (dup ? [arr[0], arr[0]] : arr);

  const W = 360;
  const H = height;
  const padL = 32;
  const padR = 26;
  const padT = 8;
  const padB = 10;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const span = Math.max(0.001, yMax - yMin);
  const xAt = (i) => padL + (i / Math.max(1, n - 1)) * plotW;
  const yAt = (v) => {
    const clamped = Math.min(yMax, Math.max(yMin, Number(v || 0)));
    return padT + (1 - (clamped - yMin) / span) * plotH;
  };

  // Secondary right-hand Y-axis for Host Count
  const hostVals = normArr(hosts.length ? hosts : new Array(nRaw).fill(0));
  const maxHost = Math.max(2, ...hostVals.map((h) => Number(h || 0)));
  const hostAxisMax = Math.max(4, maxHost + 1);
  const yHost = (h) => padT + (1 - Math.min(hostAxisMax, Math.max(0, Number(h || 0))) / hostAxisMax) * plotH;

  const defs = [];
  const layers = [];

  // Optional UniFi severity zone tint above warning threshold
  if (warnLine && warnLine.value >= yMin && warnLine.value <= yMax) {
    const wy = yAt(warnLine.value);
    if (warnLine.shadeAbove) {
      layers.push(`<rect x="${padL}" y="${padT}" width="${plotW}" height="${Math.max(0, wy - padT).toFixed(1)}" fill="var(--warn-soft)" opacity="0.55"/>`);
    }
    layers.push(`<line x1="${padL}" y1="${wy.toFixed(1)}" x2="${W - padR}" y2="${wy.toFixed(1)}" stroke="var(--warn)" stroke-width="1" stroke-dasharray="3 3" opacity="0.7"/>`);
    if (warnLine.label) {
      layers.push(`<text x="${padL + 3}" y="${Math.max(padT + 8, wy - 2).toFixed(1)}" fill="var(--warn)" font-size="8.5" font-family="var(--font-mono)" opacity="0.9">${esc(warnLine.label)}</text>`);
    }
  }

  // Subtle horizontal reference gridlines
  const midY = (padT + baseY) / 2;
  layers.push(`<line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="var(--border)" stroke-dasharray="2 3"/>`);
  layers.push(`<line x1="${padL}" y1="${midY.toFixed(1)}" x2="${W - padR}" y2="${midY.toFixed(1)}" stroke="var(--border)" stroke-dasharray="2 3"/>`);
  layers.push(`<line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="var(--border-strong)"/>`);

  // Left Y-axis labels (primary metric)
  layers.push(`<text x="${padL - 4}" y="${padT + 7}" text-anchor="end" fill="var(--text-dim)" font-size="8.5" font-family="var(--font-mono)">${esc(yFormat(yMax))}</text>`);
  layers.push(`<text x="${padL - 4}" y="${baseY}" text-anchor="end" fill="var(--text-dim)" font-size="8.5" font-family="var(--font-mono)">${esc(yFormat(yMin))}</text>`);

  // Right Y-axis labels (Host Count scale)
  layers.push(`<text x="${W - padR + 4}" y="${padT + 7}" text-anchor="start" fill="var(--info)" font-size="8.5" font-family="var(--font-mono)" opacity="0.85">${hostAxisMax}h</text>`);
  layers.push(`<text x="${W - padR + 4}" y="${baseY}" text-anchor="start" fill="var(--info)" font-size="8.5" font-family="var(--font-mono)" opacity="0.65">0h</text>`);

  // Primary & secondary metric series
  series.forEach((s, idx) => {
    const vals = normArr(s.values);
    const coords = vals.map((v, i) => ({ x: xAt(i), y: yAt(v) }));
    const pathD = s.step ? buildStepPath(coords) : (s.smooth !== false ? buildSmoothPath(coords) : coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '));
    if (s.fill) {
      const gid = `${id}-g${idx}`;
      defs.push(`
        <linearGradient id="${esc(gid)}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${s.color}" stop-opacity="${s.fillOpacity ?? 0.28}"/>
          <stop offset="100%" stop-color="${s.color}" stop-opacity="0.02"/>
        </linearGradient>
      `);
      const areaD = `${pathD} L${coords[coords.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${coords[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;
      layers.push(`<path d="${areaD}" fill="url(#${esc(gid)})"/>`);
    }
    layers.push(`<path d="${pathD}" fill="none" stroke="${s.color}" stroke-width="${s.width ?? 2}" stroke-linecap="round" stroke-linejoin="round"${s.dashed ? ` stroke-dasharray="${s.dashed}"` : ''}${s.opacity != null ? ` opacity="${s.opacity}"` : ''}/>`);
    if (s.dot !== false) {
      const end = coords[coords.length - 1];
      layers.push(`<circle cx="${end.x.toFixed(1)}" cy="${end.y.toFixed(1)}" r="3.2" fill="${s.color}" stroke="var(--surface)" stroke-width="1.4"/>`);
    }
  });

  // Optional burst spike ticks (e.g. TX Failed bursts or AP Drop notches)
  if (spikes && Array.isArray(spikes.values)) {
    const sVals = normArr(spikes.values);
    const sMax = Math.max(1, spikes.maxVal ?? Math.max(...sVals));
    const barW = Math.max(2.5, Math.min(6, plotW / Math.max(12, n) * 0.55));
    sVals.forEach((v, i) => {
      if (!v || v <= 0) return;
      const h = spikes.fullHeight ? plotH : Math.max(6, (Math.min(v, sMax) / sMax) * (plotH * 0.72));
      const x = xAt(i) - barW / 2;
      const y = baseY - h;
      layers.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1" fill="${spikes.color}" opacity="0.88"/>`);
    });
  }

  // Host Count correlated overlay (step line on secondary right axis)
  const hostCoords = hostVals.map((h, i) => ({ x: xAt(i), y: yHost(h) }));
  const hostPath = buildStepPath(hostCoords);
  if (hosts.length) {
    const hEnd = hostCoords[hostCoords.length - 1];
    layers.push(`<path d="${hostPath}" fill="none" stroke="var(--info)" stroke-width="1.45" stroke-dasharray="3 2.5" stroke-linejoin="round" opacity="0.9"/>`);
    layers.push(`<circle cx="${hEnd.x.toFixed(1)}" cy="${hEnd.y.toFixed(1)}" r="2.6" fill="var(--info)" stroke="var(--surface)" stroke-width="1.2"/>`);
  }

  const legendHtml = legend.map((l) => `
    <span class="rf-legend-dot${l.dashed ? ' dashed' : ''}">
      <i style="background:${l.color};"></i>${esc(l.label)}
    </span>
  `).join('');

  return `
    <div class="rf-spark-wrap">
      <svg class="rf-spark-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(ariaLabel)}">
        ${defs.length ? `<defs>${defs.join('')}</defs>` : ''}
        ${layers.join('')}
      </svg>
      <div class="rf-spark-legend">
        <span class="rf-legend-items">${legendHtml}</span>
        <span>${esc(spanLabel)}</span>
      </div>
    </div>
  `;
}

function renderCombinedContentionBandwidthChart({
  points = [],
  rxVals = [],
  txVals = [],
  retryVals = [],
  failedVals = [],
  hosts = [],
  bwYMax = 10,
  retryYMax = 30,
  fmtBwTick = (v) => `${Math.round(v)}M`,
  legend = [],
  spanLabel = 'Live'
}) {
  const nRaw = points.length;
  const H = 152;
  if (!nRaw) {
    return `<div class="rf-spark-wrap"><div style="height:${H}px; display:grid; place-items:center; color:var(--text-dim); font-size:0.78rem;">Collecting samples…</div></div>`;
  }

  const dup = nRaw === 1;
  const n = dup ? 2 : nRaw;
  const normArr = (arr) => (dup ? [arr[0], arr[0]] : arr);

  const W = 720;
  const padL = 44;
  const padR = 40;
  const padT = 12;
  const padB = 12;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const xAt = (i) => padL + (i / Math.max(1, n - 1)) * plotW;
  const yBw = (v) => padT + (1 - Math.min(bwYMax, Math.max(0, Number(v || 0))) / Math.max(0.001, bwYMax)) * plotH;
  const yRetry = (v) => padT + (1 - Math.min(retryYMax, Math.max(0, Number(v || 0))) / Math.max(1, retryYMax)) * plotH;

  const hostVals = normArr(hosts.length ? hosts : new Array(nRaw).fill(0));
  const maxHost = Math.max(2, ...hostVals.map((h) => Number(h || 0)));
  const hostAxisMax = Math.max(4, maxHost + 1);
  const yHost = (h) => padT + (1 - Math.min(hostAxisMax, Math.max(0, Number(h || 0))) / hostAxisMax) * plotH;

  const rxNorm = normArr(rxVals);
  const txNorm = normArr(txVals);
  const retNorm = normArr(retryVals);
  const failNorm = normArr(failedVals);

  const rxCoords = rxNorm.map((v, i) => ({ x: xAt(i), y: yBw(v) }));
  const txCoords = txNorm.map((v, i) => ({ x: xAt(i), y: yBw(v) }));
  const retCoords = retNorm.map((v, i) => ({ x: xAt(i), y: yRetry(v) }));
  const hostCoords = hostVals.map((h, i) => ({ x: xAt(i), y: yHost(h) }));

  const rxPath = buildSmoothPath(rxCoords);
  const rxArea = `${rxPath} L${rxCoords[rxCoords.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${rxCoords[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;
  const txPath = buildSmoothPath(txCoords);
  const retPath = buildSmoothPath(retCoords);
  const retArea = `${retPath} L${retCoords[retCoords.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${retCoords[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;
  const hostPath = buildStepPath(hostCoords);

  const layers = [];

  // UniFi warning severity zone above 20% retry threshold (right axis)
  if (20 <= retryYMax) {
    const wy = yRetry(20);
    layers.push(`<rect x="${padL}" y="${padT}" width="${plotW}" height="${Math.max(0, wy - padT).toFixed(1)}" fill="var(--crit-soft)" opacity="0.45"/>`);
    layers.push(`<line x1="${padL}" y1="${wy.toFixed(1)}" x2="${W - padR}" y2="${wy.toFixed(1)}" stroke="var(--crit)" stroke-width="1" stroke-dasharray="4 3" opacity="0.55"/>`);
    layers.push(`<text x="${W - padR - 4}" y="${Math.max(padT + 9, wy - 3).toFixed(1)}" text-anchor="end" fill="var(--crit)" font-size="9.5" font-family="var(--font-mono)" opacity="0.85">20% retry warn</text>`);
  }

  // Horizontal gridlines
  const midY = (padT + baseY) / 2;
  layers.push(`<line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="var(--border)" stroke-dasharray="3 3"/>`);
  layers.push(`<line x1="${padL}" y1="${midY.toFixed(1)}" x2="${W - padR}" y2="${midY.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/>`);
  layers.push(`<line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="var(--border-strong)"/>`);

  // Left Y-axis: Bandwidth (Mbps)
  layers.push(`<text x="${padL - 6}" y="${padT + 8}" text-anchor="end" fill="var(--accent)" font-size="9.5" font-family="var(--font-mono)">${esc(fmtBwTick(bwYMax))}</text>`);
  layers.push(`<text x="${padL - 6}" y="${(midY + 3).toFixed(1)}" text-anchor="end" fill="var(--text-dim)" font-size="9" font-family="var(--font-mono)">${esc(fmtBwTick(bwYMax / 2))}</text>`);
  layers.push(`<text x="${padL - 6}" y="${baseY}" text-anchor="end" fill="var(--text-dim)" font-size="9" font-family="var(--font-mono)">0</text>`);

  // Right Y-axis: TX Retries (%)
  layers.push(`<text x="${W - padR + 6}" y="${padT + 8}" text-anchor="start" fill="var(--crit)" font-size="9.5" font-family="var(--font-mono)">${Math.round(retryYMax)}%</text>`);
  layers.push(`<text x="${W - padR + 6}" y="${(midY + 3).toFixed(1)}" text-anchor="start" fill="var(--text-dim)" font-size="9" font-family="var(--font-mono)">${Math.round(retryYMax / 2)}%</text>`);
  layers.push(`<text x="${W - padR + 6}" y="${baseY}" text-anchor="start" fill="var(--text-dim)" font-size="9" font-family="var(--font-mono)">0%</text>`);

  // Bandwidth series (RX filled teal area + TX amber line)
  layers.push(`<path d="${rxArea}" fill="url(#rf-comb-rx)"/>`);
  layers.push(`<path d="${rxPath}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`);
  layers.push(`<path d="${txPath}" fill="none" stroke="var(--warn)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`);

  // TX Retries % series (crimson subtle fill + crisp line on right axis)
  layers.push(`<path d="${retArea}" fill="url(#rf-comb-ret)"/>`);
  layers.push(`<path d="${retPath}" fill="none" stroke="var(--crit)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>`);

  // TX Failed burst ticks along baseline
  const failMax = Math.max(1, ...failNorm);
  const barW = Math.max(3, Math.min(7, plotW / Math.max(18, n) * 0.5));
  failNorm.forEach((v, i) => {
    if (!v || v <= 0) return;
    const h = Math.max(8, (Math.min(v, failMax) / failMax) * (plotH * 0.48));
    const x = xAt(i) - barW / 2;
    layers.push(`<rect x="${x.toFixed(1)}" y="${(baseY - h).toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1.2" fill="var(--crit)" opacity="0.85"/>`);
  });

  // Host Count correlated step-line (cyan dashed + inline endpoint badge)
  const hEnd = hostCoords[hostCoords.length - 1];
  const curH = hostVals[hostVals.length - 1] ?? 0;
  layers.push(`<path d="${hostPath}" fill="none" stroke="var(--info)" stroke-width="1.5" stroke-dasharray="4 3" stroke-linejoin="round" opacity="0.9"/>`);
  layers.push(`<circle cx="${hEnd.x.toFixed(1)}" cy="${hEnd.y.toFixed(1)}" r="3" fill="var(--info)" stroke="var(--surface)" stroke-width="1.3"/>`);
  layers.push(`<text x="${(hEnd.x - 6).toFixed(1)}" y="${Math.max(padT + 10, hEnd.y - 5).toFixed(1)}" text-anchor="end" fill="var(--info)" font-size="9.5" font-weight="600" font-family="var(--font-mono)">${curH}h</text>`);

  // Live endpoint dots for RX, TX, and Retries
  const rxEnd = rxCoords[rxCoords.length - 1];
  const txEnd = txCoords[txCoords.length - 1];
  const retEnd = retCoords[retCoords.length - 1];
  layers.push(`<circle cx="${rxEnd.x.toFixed(1)}" cy="${rxEnd.y.toFixed(1)}" r="3.4" fill="var(--accent)" stroke="var(--surface)" stroke-width="1.4"/>`);
  layers.push(`<circle cx="${txEnd.x.toFixed(1)}" cy="${txEnd.y.toFixed(1)}" r="3" fill="var(--warn)" stroke="var(--surface)" stroke-width="1.3"/>`);
  layers.push(`<circle cx="${retEnd.x.toFixed(1)}" cy="${retEnd.y.toFixed(1)}" r="3.4" fill="var(--crit)" stroke="var(--surface)" stroke-width="1.4"/>`);

  const legendHtml = legend.map((l) => `
    <span class="rf-legend-dot${l.dashed ? ' dashed' : ''}">
      <i style="background:${l.color};"></i>${esc(l.label)}
    </span>
  `).join('');

  return `
    <div class="rf-spark-wrap">
      <svg class="rf-spark-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Combined uplink bandwidth, TX retries, failed frames, and host count over time">
        <defs>
          <linearGradient id="rf-comb-rx" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.26"/>
            <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02"/>
          </linearGradient>
          <linearGradient id="rf-comb-ret" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--crit)" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="var(--crit)" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        ${layers.join('')}
      </svg>
      <div class="rf-spark-legend">
        <span class="rf-legend-items">${legendHtml}</span>
        <span>${esc(spanLabel)}</span>
      </div>
    </div>
  `;
}

function deltaPos(cur, prev) {
  const c = Number(cur || 0);
  const p = Number(prev || 0);
  if (!Number.isFinite(c) || !Number.isFinite(p) || c < p) return 0;
  return c - p;
}

function fmtMbps(mbps) {
  const n = Number(mbps);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `${n >= 100 ? n.toFixed(0) : n.toFixed(1)} Mbps`;
}

function fmtInactive(ms) {
  const n = Number(ms || 0);
  if (n < 1000) return `${Math.round(n)} ms`;
  if (n < 60000) return `${(n / 1000).toFixed(1)} s`;
  return `${Math.floor(n / 60000)}m ${Math.floor((n % 60000) / 1000)}s`;
}

function snrQuality(snr) {
  if (snr == null || !Number.isFinite(snr)) return { label: 'Unknown', cls: '' };
  if (snr >= 30) return { label: 'Excellent', cls: 'good' };
  if (snr >= 20) return { label: 'Good', cls: 'good' };
  if (snr >= 12) return { label: 'Fair', cls: 'warn' };
  return { label: 'Poor', cls: 'crit' };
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

function renderTrafficSvg(rates) {
  if (!rates.length) {
    return `<div style="padding:42px 0; text-align:center; color:var(--text-dim);">Waiting for realtime traffic samples…</div>`;
  }
  const W = 720, H = 200, padL = 12, padR = 12, padT = 14, padB = 22;
  const maxVal = Math.max(12500, ...rates.map((r) => Math.max(r.rx, r.tx))) * 1.12;
  const xAt = (i) => padL + (i / Math.max(1, rates.length - 1)) * (W - padL - padR);
  const yAt = (v) => padT + (1 - v / maxVal) * (H - padT - padB);

  const rxLine = rates.map((r, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(r.rx).toFixed(1)}`).join(' ');
  const txLine = rates.map((r, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(r.tx).toFixed(1)}`).join(' ');
  const baseY = (H - padB).toFixed(1);
  const rxArea = `${rxLine} L${xAt(rates.length - 1).toFixed(1)},${baseY} L${xAt(0).toFixed(1)},${baseY} Z`;

  return `
    <svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Live interface throughput">
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="var(--border)" stroke-dasharray="4 4"/>
      <line x1="${padL}" y1="${((padT + H - padB) / 2).toFixed(1)}" x2="${W - padR}" y2="${((padT + H - padB) / 2).toFixed(1)}" stroke="var(--border)" stroke-dasharray="4 4"/>
      <line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="var(--border-strong)"/>
      <path d="${rxArea}" fill="var(--accent-soft)"/>
      <path d="${rxLine}" fill="none" stroke="var(--accent)" stroke-width="2.4"/>
      <path d="${txLine}" fill="none" stroke="var(--warn)" stroke-width="2" stroke-dasharray="5 3"/>
      <text x="${padL + 4}" y="${padT + 12}" fill="var(--text-dim)" font-size="11" font-family="var(--font-mono)">Peak: ${esc(fmtRate(maxVal))}</text>
    </svg>
  `;
}

function computeRfModel(rf, snap) {
  const nowMs = Date.now();
  const uptimeSec = Number(rf?.uptime_sec || snap?.system?.uptimeSec || 0);

  let dt = null;
  if (prevSample) {
    const upDt = uptimeSec > prevSample.uptimeSec ? (uptimeSec - prevSample.uptimeSec) : 0;
    const wallDt = (nowMs - prevSample.fetchedMs) / 1000;
    dt = upDt >= 0.25 ? upDt : (wallDt >= 0.25 ? wallDt : null);
  }

  // Client lookup map from DHCP leases + host hints
  const knownByMac = new Map();
  for (const c of (snap?.clients ?? [])) {
    if (c.mac) knownByMac.set(c.mac.toUpperCase(), c);
  }

  // Next snapshot state for delta computation
  const nextSample = {
    uptimeSec,
    fetchedMs: nowMs,
    staSysfs: {},
    staStats: {},
    apSysfs: {},
    clients: {}
  };

  // ---- Part 1: STA (Hotel Uplink) ----
  const staList = (rf?.sta ?? []).map((iface) => {
    const st = iface.station || null;
    const sys = iface.sysfs || {};
    const prevSys = prevSample?.staSysfs?.[iface.ifname];
    const prevSt = prevSample?.staStats?.[iface.ifname];

    const rxBps = (dt && prevSys) ? deltaPos(sys.rx_bytes, prevSys.rx_bytes) / dt : null;
    const txBps = (dt && prevSys) ? deltaPos(sys.tx_bytes, prevSys.tx_bytes) / dt : null;
    const txDropDelta = prevSys ? deltaPos(sys.tx_dropped, prevSys.tx_dropped) : 0;
    const rxDropDelta = prevSys ? deltaPos(sys.rx_dropped, prevSys.rx_dropped) : 0;

    let liveRetryPct = null;
    let cumRetryPct = null;
    let winTxPkts = 0;
    let failedDelta = 0;
    let beaconLossDelta = 0;

    if (st) {
      cumRetryPct = boundedRetryPct(st.tx_retries, st.tx_packets);
      if (prevSt && prevSt.mac === st.mac) {
        failedDelta = deltaPos(st.tx_failed, prevSt.tx_failed);
        beaconLossDelta = deltaPos(st.beacon_loss, prevSt.beacon_loss);
      }

      // Rolling 15-second (6-interval) packet/retry ring buffer to smooth MCU stat batching
      let ring = staRetryRing[iface.ifname] || [];
      const lastRing = ring[ring.length - 1];
      if (!lastRing || lastRing.mac !== st.mac || st.tx_packets < lastRing.tx_packets) {
        ring = [];
      }
      ring.push({
        mac: st.mac,
        tx_packets: st.tx_packets || 0,
        tx_retries: st.tx_retries || 0,
        tx_failed: st.tx_failed || 0
      });
      if (ring.length > RETRY_RING_SAMPLES) {
        ring.splice(0, ring.length - RETRY_RING_SAMPLES);
      }
      staRetryRing[iface.ifname] = ring;

      if (ring.length >= 2) {
        const oldest = ring[0];
        const newest = ring[ring.length - 1];
        winTxPkts = deltaPos(newest.tx_packets, oldest.tx_packets);
        const winRet = deltaPos(newest.tx_retries, oldest.tx_retries);
        if (winTxPkts >= RETRY_MIN_PKTS) {
          liveRetryPct = boundedRetryPct(winRet, winTxPkts);
        }
      }

      // Track live link resets while user has page open
      const tr = staDropTracker[iface.ifname] || { lastConnected: st.connected_time, drops: 0, lastDropAt: 0 };
      let droppedNow = false;
      if (st.connected_time + 5 < tr.lastConnected) {
        tr.drops += 1;
        tr.lastDropAt = nowMs;
        droppedNow = true;
      }
      tr.lastConnected = st.connected_time;
      staDropTracker[iface.ifname] = tr;

      nextSample.staStats[iface.ifname] = {
        mac: st.mac,
        tx_packets: st.tx_packets,
        tx_retries: st.tx_retries,
        tx_failed: st.tx_failed,
        beacon_loss: st.beacon_loss
      };

      iface._droppedNow = droppedNow;
    }

    nextSample.staSysfs[iface.ifname] = {
      rx_bytes: sys.rx_bytes || 0,
      tx_bytes: sys.tx_bytes || 0,
      rx_dropped: sys.rx_dropped || 0,
      tx_dropped: sys.tx_dropped || 0
    };

    const ssid = iface.ssid || (snap?.sta?.ifname === iface.ifname ? snap.sta.ssid : '') || snap?.sta?.ssid || '';
    const noiseDbm = iface.noise_dbm ?? st?.noise_dbm ?? null;
    const sigAvg = st?.signal_avg_dbm ?? st?.signal_dbm ?? null;
    const snrDb = st?.snr_db ?? ((sigAvg != null && noiseDbm != null) ? (sigAvg - noiseDbm) : null);

    return {
      ...iface,
      ssid,
      noiseDbm,
      sigAvg,
      snrDb,
      rxBps,
      txBps,
      totalBps: (rxBps != null && txBps != null) ? (rxBps + txBps) : null,
      txDropDelta,
      rxDropDelta,
      liveRetryPct,
      cumRetryPct,
      winTxPkts,
      failedDelta,
      beaconLossDelta,
      sessionDrops: staDropTracker[iface.ifname]?.drops || 0
    };
  });

  // ---- Part 2: AP (Local Hotspot) & Per-Client Ranking ----
  const allClients = [];
  const apList = (rf?.ap ?? []).map((iface) => {
    const sys = iface.sysfs || {};
    const prevSys = prevSample?.apSysfs?.[iface.ifname];

    // On an AP interface: tx_bytes = AP -> Clients (Client Download), rx_bytes = Clients -> AP (Client Upload)
    const aggDownBps = (dt && prevSys) ? deltaPos(sys.tx_bytes, prevSys.tx_bytes) / dt : null;
    const aggUpBps = (dt && prevSys) ? deltaPos(sys.rx_bytes, prevSys.rx_bytes) / dt : null;
    const txDropDelta = prevSys ? deltaPos(sys.tx_dropped, prevSys.tx_dropped) : 0;
    const rxDropDelta = prevSys ? deltaPos(sys.rx_dropped, prevSys.rx_dropped) : 0;

    nextSample.apSysfs[iface.ifname] = {
      rx_bytes: sys.rx_bytes || 0,
      tx_bytes: sys.tx_bytes || 0,
      rx_dropped: sys.rx_dropped || 0,
      tx_dropped: sys.tx_dropped || 0
    };

    const stations = (iface.stations ?? []).map((st) => {
      const mac = String(st.mac || '').toUpperCase();
      const key = `${iface.ifname}__${mac}`;
      const prevC = prevSample?.clients?.[key];

      const downBps = (dt && prevC) ? deltaPos(st.tx_bytes, prevC.tx_bytes) / dt : null;
      const upBps = (dt && prevC) ? deltaPos(st.rx_bytes, prevC.rx_bytes) / dt : null;
      const totalBps = (downBps != null && upBps != null) ? (downBps + upBps) : null;

      let liveRetryPct = null;
      const cumRetryPct = boundedRetryPct(st.tx_retries, st.tx_packets);
      if (prevC) {
        const dPkts = deltaPos(st.tx_packets, prevC.tx_packets);
        const dRet = deltaPos(st.tx_retries, prevC.tx_retries);
        if (dPkts >= 15) liveRetryPct = boundedRetryPct(dRet, dPkts);
      }

      nextSample.clients[key] = {
        rx_bytes: st.rx_bytes || 0,
        tx_bytes: st.tx_bytes || 0,
        tx_packets: st.tx_packets || 0,
        tx_retries: st.tx_retries || 0
      };

      const known = knownByMac.get(mac);
      const noiseDbm = st.noise_dbm ?? iface.noise_dbm ?? null;
      const sigAvg = st.signal_avg_dbm ?? st.signal_dbm ?? null;
      const snrDb = st.snr_db ?? ((sigAvg != null && noiseDbm != null) ? (sigAvg - noiseDbm) : null);

      // Detect slow-MCS airtime hog: active traffic (>100 Kbps) on a low PHY rate (<54 Mbps)
      const phyMin = Math.min(
        st.tx_bitrate_mbps || Infinity,
        st.rx_bitrate_mbps || Infinity
      );
      const lowPhy = Number.isFinite(phyMin) && phyMin < 54;
      const isAirtimeHog = lowPhy && ((totalBps != null && totalBps > 12500) || (st.expected_throughput_mbps != null && st.expected_throughput_mbps < 20 && st.inactive_time_ms < 2000));

      const item = {
        ...st,
        mac,
        ifname: iface.ifname,
        apSsid: iface.ssid || '',
        band: iface.band || '',
        channel: iface.channel,
        hostname: known?.hostname || 'Wireless Client',
        ip: known?.ip || '—',
        downBps,
        upBps,
        totalBps,
        totalBytes: (st.tx_bytes || 0) + (st.rx_bytes || 0),
        downBytes: st.tx_bytes || 0,
        upBytes: st.rx_bytes || 0,
        noiseDbm,
        sigAvg,
        snrDb,
        liveRetryPct,
        cumRetryPct,
        lowPhy,
        isAirtimeHog
      };
      allClients.push(item);
      return item;
    });

    return {
      ...iface,
      aggDownBps,
      aggUpBps,
      txDropDelta,
      rxDropDelta,
      stations
    };
  });

  prevSample = nextSample;

  // Compute live active host count (prefers passive kernel /proc/net/arp + nl80211 from rf_stats)
  const wifiCount = allClients.length;
  const fallbackTotal = Math.max(wifiCount, snap?.clients?.length || 0);
  const hosts = rf?.hosts
    ? {
        total: Number(rf.hosts.total ?? fallbackTotal),
        wifi: Number(rf.hosts.wifi ?? wifiCount),
        wired: Number(rf.hosts.wired ?? Math.max(0, Number(rf.hosts.total ?? fallbackTotal) - Number(rf.hosts.wifi ?? wifiCount)))
      }
    : {
        total: fallbackTotal,
        wifi: wifiCount,
        wired: Math.max(0, fallbackTotal - wifiCount)
      };

  // Append rolling history point for each associated STA interface
  let histDirty = false;
  for (const sta of staList) {
    if (!sta.station) continue;
    const st = sta.station;
    const arr = (rfHistory[sta.ifname] = rfHistory[sta.ifname] || []);
    const ceilingMbps = st.expected_throughput_mbps || (st.tx_bitrate_mbps ? st.tx_bitrate_mbps * 0.55 : 0);
    const rxMbps = sta.rxBps != null ? (sta.rxBps * 8) / 1e6 : 0;
    const txMbps = sta.txBps != null ? (sta.txBps * 8) / 1e6 : 0;
    const retryPct = sta.liveRetryPct != null ? sta.liveRetryPct : (sta.cumRetryPct ?? 0);
    arr.push({
      t: nowMs,
      ceilingMbps: Number(ceilingMbps || 0),
      actualMbps: rxMbps + txMbps,
      rxMbps,
      txMbps,
      snrDb: sta.snrDb != null ? Number(sta.snrDb) : null,
      busyPct: sta.channel_busy_pct != null ? Number(sta.channel_busy_pct) : null,
      connectedTime: Number(st.connected_time || 0),
      dropped: !!sta._droppedNow,
      retryPct: Number(retryPct || 0),
      failedDelta: Number(sta.failedDelta || 0),
      hosts: hosts.total,
      wifiHosts: hosts.wifi
    });
    if (arr.length > RF_HIST_MAX) arr.splice(0, arr.length - RF_HIST_MAX);
    histDirty = true;
  }
  if (histDirty) saveRfHistory();

  return { uptimeSec, hasDelta: dt != null, hosts, staList, apList, allClients };
}

function renderHotelUplinkCard(model, snap) {
  const sta = model.staList.find((s) => s.station) || model.staList[0] || null;
  if (!sta || !sta.station) {
    const primaryType = snap?.uplinks?.primaryType || 'none';
    const altMsg = primaryType === 'ethernet'
      ? 'Currently routed over Ethernet WAN (<code>eth0</code>). When you join a hotel Wi-Fi network in <strong>Wi-Fi Client</strong>, passive WWAN RF telemetry will appear here automatically.'
      : 'No active WWAN Client (<code>STA</code>) association detected right now. Join a hotel or upstream Wi-Fi network to view live RF ceiling, noise floor, contention, and stability metrics.';
    return `
      <div class="card">
        <div class="card-header">
          <div class="card-title">${icon('wifi')} Hotel Uplink RF &amp; Link Health (WWAN STA)</div>
          <span class="pill">No Wi-Fi Uplink</span>
        </div>
        <div class="card-body">
          <div class="banner info" style="margin-bottom:0;">
            ${icon('wifi')}
            <div>${altMsg}</div>
          </div>
        </div>
      </div>
    `;
  }

  const st = sta.station;
  const hist = rfHistory[sta.ifname] || [];
  const hostSeries = hist.map((p) => p.hosts);
  const spanLabel = hist.length >= 2 ? fmtSpan(hist[0].t, hist[hist.length - 1].t) : 'Live';
  const curHosts = model.hosts?.total ?? 0;
  const hostSummary = `${curHosts} host${curHosts === 1 ? '' : 's'} (${model.hosts?.wifi ?? 0} Wi-Fi · ${model.hosts?.wired ?? 0} wired)`;

  const ceilingMbps = st.expected_throughput_mbps || (st.tx_bitrate_mbps ? st.tx_bitrate_mbps * 0.55 : null);
  const actualMbps = sta.totalBps != null ? (sta.totalBps * 8) / 1e6 : null;
  const utilPct = (actualMbps != null && ceilingMbps && ceilingMbps > 0)
    ? Math.min(100, (actualMbps / ceilingMbps) * 100)
    : 0;

  const retryPct = sta.liveRetryPct != null ? sta.liveRetryPct : (sta.cumRetryPct ?? 0);
  const retryCls = (retryPct >= 25 || (sta.failedDelta >= 10 && retryPct >= 15))
    ? 'crit'
    : (retryPct >= 10 || sta.failedDelta > 0)
      ? 'warn'
      : 'good';
  const retryColor = retryCls === 'crit' ? 'var(--crit)' : retryCls === 'warn' ? 'var(--warn)' : 'var(--accent)';
  const snrQ = snrQuality(sta.snrDb);
  const snrColor = snrQ.cls === 'crit' ? 'var(--crit)' : snrQ.cls === 'warn' ? 'var(--warn)' : 'var(--good)';

  // Bottleneck diagnosis (Metric #1 + #5)
  let ceilingDiag = 'Sampling live byte deltas…';
  if (actualMbps != null) {
    if (ceilingMbps && utilPct >= 75) {
      ceilingDiag = 'Saturating Wi-Fi hop to hotel AP';
    } else if (actualMbps >= 2 && retryPct >= 25) {
      ceilingDiag = 'RF retries limiting throughput below PHY ceiling';
    } else if (actualMbps >= 1 && ceilingMbps && utilPct < 35) {
      ceilingDiag = 'RF headroom open — slowness is upstream hotel ISP/portal';
    } else {
      ceilingDiag = 'Light traffic — full RF ceiling available';
    }
  }

  // RF / Noise diagnosis (Metric #2)
  let rfDiag = 'Clean RF environment';
  if (sta.sigAvg != null && sta.sigAvg <= -75) {
    rfDiag = 'Weak signal — distant hallway AP or wall attenuation';
  } else if (sta.noiseDbm != null && sta.noiseDbm >= -84) {
    rfDiag = `Elevated noise floor (${Math.round(sta.noiseDbm)} dBm) crushing SNR`;
  } else if (sta.channel_busy_pct != null && sta.channel_busy_pct >= 55) {
    rfDiag = `Crowded hotel channel (${Number(sta.channel_busy_pct).toFixed(1)}% airtime busy)`;
  }

  // Stability diagnosis (Metric #3)
  const uptimeGap = model.uptimeSec > 0 ? (model.uptimeSec - st.connected_time) : 0;
  const apKicked = uptimeGap > 180;
  const stabCls = sta.sessionDrops > 0 ? 'crit' : apKicked ? 'warn' : 'good';
  const stabLabel = sta.sessionDrops > 0
    ? `${sta.sessionDrops} drop${sta.sessionDrops > 1 ? 's' : ''} this view`
    : apKicked
      ? 'Reassociated'
      : 'Stable';
  const stabDiag = sta.sessionDrops > 0
    ? 'Hotel AP deauth/reassoc observed live while router stayed up'
    : apKicked
      ? 'Link younger than router uptime — prior AP kick/roam, not a reboot'
      : 'Connected continuously since boot';

  // Overall link health pill in header
  let overallCls = 'good';
  let overallLabel = 'Healthy RF Link';
  if (sta.sessionDrops > 0 || (sta.snrDb != null && sta.snrDb < 12) || retryPct >= 30) {
    overallCls = 'crit';
    overallLabel = 'Degraded / Contested';
  } else if ((sta.snrDb != null && sta.snrDb < 20) || retryPct >= 15 || (sta.channel_busy_pct != null && sta.channel_busy_pct >= 65)) {
    overallCls = 'warn';
    overallLabel = 'Noisy / Busy Airspace';
  }

  const chMeta = [
    sta.band,
    sta.channel ? `Ch ${sta.channel}` : '',
    sta.width_mhz ? `${sta.width_mhz} MHz` : ''
  ].filter(Boolean).join(' · ');

  // ---- Chart 1: RF Ceiling vs Actual Load + Hosts ----
  const ceilVals = hist.map((p) => p.ceilingMbps || 0);
  const actVals = hist.map((p) => p.actualMbps || 0);
  const ceilYMax = Math.max(20, ...ceilVals, ...actVals) * 1.15;
  const chart1Html = renderUnifiChart({
    id: 'rf-ceil',
    height: 76,
    points: hist,
    yMin: 0,
    yMax: ceilYMax,
    yFormat: (v) => `${Math.round(v)}M`,
    series: [
      { values: ceilVals, color: 'var(--text-dim)', dashed: '4 3', width: 1.5, dot: false, opacity: 0.85 },
      { values: actVals, color: 'var(--accent)', fill: true, width: 2 }
    ],
    hosts: hostSeries,
    legend: [
      { label: 'Ceiling', color: 'var(--text-dim)' },
      { label: 'Load', color: 'var(--accent)' },
      { label: `${curHosts} hosts`, color: 'var(--info)', dashed: true }
    ],
    spanLabel,
    ariaLabel: 'RF ceiling vs actual throughput and host count'
  });

  // ---- Chart 2: Signal & SNR + Hosts ----
  const snrVals = hist.map((p) => (p.snrDb != null ? p.snrDb : 0));
  const snrYMax = Math.max(50, ...snrVals) + 5;
  const chart2Html = renderUnifiChart({
    id: 'rf-snr',
    height: 76,
    points: hist,
    yMin: 0,
    yMax: snrYMax,
    yFormat: (v) => `${Math.round(v)}dB`,
    warnLine: { value: 20, label: '20dB', shadeAbove: false },
    series: [
      { values: snrVals, color: snrColor, fill: true, width: 2 }
    ],
    hosts: hostSeries,
    legend: [
      { label: 'SNR dB', color: snrColor },
      { label: `${curHosts} hosts`, color: 'var(--info)', dashed: true }
    ],
    spanLabel,
    ariaLabel: 'Uplink SNR and host count over time'
  });

  // ---- Chart 3: Uplink Stability (Continuity Ribbon + Drop Notches + Hosts) ----
  const linkUpVals = hist.map((p) => (p.dropped ? 0 : 100));
  const dropSpikes = hist.map((p) => (p.dropped ? 1 : 0));
  const chart3Html = renderUnifiChart({
    id: 'rf-stab',
    height: 76,
    points: hist,
    yMin: 0,
    yMax: 100,
    yFormat: (v) => (v >= 90 ? 'UP' : 'DROP'),
    series: [
      { values: linkUpVals, color: 'var(--good)', fill: true, fillOpacity: 0.16, width: 2, step: true }
    ],
    spikes: { values: dropSpikes, color: 'var(--crit)', maxVal: 1, fullHeight: true },
    hosts: hostSeries,
    legend: [
      { label: 'Associated', color: 'var(--good)' },
      { label: `Drops (${sta.sessionDrops})`, color: 'var(--crit)' },
      { label: `${curHosts} hosts`, color: 'var(--info)', dashed: true }
    ],
    spanLabel,
    ariaLabel: 'Uplink stability continuity and host count over time'
  });

  // ---- Combined Chart 4 & 5 (UniFi Hero): Contention, Loss & Actual Uplink Bandwidth ----
  const retryVals = hist.map((p) => p.retryPct || 0);
  const failedVals = hist.map((p) => p.failedDelta || 0);
  const rxVals = hist.map((p) => p.rxMbps || 0);
  const txVals = hist.map((p) => p.txMbps || 0);
  const retryPeak = retryVals.length ? Math.max(...retryVals) : retryPct;
  const retryAvg = retryVals.length ? (retryVals.reduce((a, b) => a + b, 0) / retryVals.length) : retryPct;
  const failedWindowTotal = failedVals.reduce((a, b) => a + b, 0);
  const retryYMax = Math.min(100, Math.max(30, Math.ceil((Math.max(retryPeak, 22) * 1.2) / 5) * 5));
  const bwYMax = Math.max(1, ...rxVals, ...txVals) * 1.2;
  const fmtBwTick = (v) => (v >= 10 ? `${Math.round(v)}M` : v >= 1 ? `${v.toFixed(1)}M` : `${Math.round(v * 1000)}K`);

  const combinedChartHtml = renderCombinedContentionBandwidthChart({
    points: hist,
    rxVals,
    txVals,
    retryVals,
    failedVals,
    hosts: hostSeries,
    bwYMax,
    retryYMax,
    fmtBwTick,
    legend: [
      { label: 'RX ↓ (left)', color: 'var(--accent)' },
      { label: 'TX ↑ (left)', color: 'var(--warn)' },
      { label: 'TX Retries % (right)', color: 'var(--crit)' },
      { label: `TX Failed bursts (${failedWindowTotal})`, color: 'var(--crit)' },
      { label: `${curHosts} hosts`, color: 'var(--info)', dashed: true }
    ],
    spanLabel
  });

  const contentionDiag = retryPct >= 25
    ? 'Heavy airtime collisions — expect latency jitter'
    : retryPct >= 10
      ? 'Moderate hotel Wi-Fi contention'
      : 'Low frame contention on uplink';
  const dropDiag = (sta.sysfs?.tx_dropped || sta.sysfs?.rx_dropped)
    ? `Queue drops: RX ${sta.sysfs.rx_dropped} / TX ${sta.sysfs.tx_dropped}`
    : 'Zero kernel queue drops';

  return `
    <div class="card">
      <div class="card-header">
        <div class="card-title">
          ${icon('wifi')} Hotel Uplink RF &amp; Link Health
          <span class="pill">${esc(sta.ifname)}</span>
          ${sta.ssid ? `<span class="pill">${esc(sta.ssid)}</span>` : ''}
        </div>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <span class="pill" title="Active LAN + Wi-Fi hosts correlated on each chart">${esc(hostSummary)}</span>
          ${chMeta ? `<span class="pill">${esc(chMeta)}</span>` : ''}
          <span class="pill ${overallCls}">${esc(overallLabel)}</span>
        </div>
      </div>
      <div class="card-body">
        <div class="rf-bento">
          <!-- Top Row: 1. RF Ceiling · 2. Signal & SNR · 3. Uplink Stability -->
          <div class="rf-bento-top">
            <!-- 1. Theoretical Bandwidth Ceiling -->
            <div class="rf-metric-card">
              <div class="rf-metric-head">
                <span class="metric-label" style="margin:0;">1. RF Ceiling</span>
                <span class="pill accent">${st.expected_throughput_mbps ? 'Expected' : 'PHY'} · ${utilPct.toFixed(0)}% used</span>
              </div>
              <div class="rf-metric-val mono">${esc(st.expected_throughput_mbps ? fmtMbps(st.expected_throughput_mbps) : fmtMbps(st.tx_bitrate_mbps))}</div>
              <div class="rf-metric-sub">
                <div>TX: <strong class="mono">${esc(fmtMbps(st.tx_bitrate_mbps))}</strong>${st.tx_bitrate_label ? ` <span class="hint">${esc(st.tx_bitrate_label)}</span>` : ''}</div>
                <div>RX: <strong class="mono">${esc(fmtMbps(st.rx_bitrate_mbps))}</strong>${st.rx_bitrate_label ? ` <span class="hint">${esc(st.rx_bitrate_label)}</span>` : ''}</div>
              </div>
              ${chart1Html}
              <div class="rf-metric-diag"><span>${esc(ceilingDiag)}</span></div>
            </div>

            <!-- 2. Noise Floor & SNR -->
            <div class="rf-metric-card">
              <div class="rf-metric-head">
                <span class="metric-label" style="margin:0;">2. Signal &amp; SNR</span>
                <span class="pill ${snrQ.cls}">${esc(snrQ.label)}</span>
              </div>
              <div class="rf-metric-val mono" style="display:flex; align-items:center; gap:8px;">
                ${sta.snrDb != null ? `${Math.round(sta.snrDb)} dB` : (sta.sigAvg != null ? `${Math.round(sta.sigAvg)} dBm` : '—')}
                ${sta.sigAvg != null ? renderSignalBars(sta.sigAvg) : ''}
              </div>
              <div class="rf-metric-sub">
                <div>Signal avg: <strong class="mono">${sta.sigAvg != null ? `${Math.round(sta.sigAvg)} dBm` : '—'}</strong> · Noise: <strong class="mono">${sta.noiseDbm != null ? `${Math.round(sta.noiseDbm)} dBm` : '—'}</strong></div>
                <div>Ch busy: <strong class="mono">${sta.channel_busy_pct != null ? `${Number(sta.channel_busy_pct).toFixed(1)}%` : '—'}</strong> <span class="hint">(survey ≥30s)</span></div>
              </div>
              ${chart2Html}
              <div class="rf-metric-diag"><span>${esc(rfDiag)}</span></div>
            </div>

            <!-- 3. Uplink Stability -->
            <div class="rf-metric-card">
              <div class="rf-metric-head">
                <span class="metric-label" style="margin:0;">3. Uplink Stability</span>
                <span class="pill ${stabCls}">${esc(stabLabel)}</span>
              </div>
              <div class="rf-metric-val mono">${esc(fmtUptime(st.connected_time))}</div>
              <div class="rf-metric-sub">
                <div>Router uptime: <strong class="mono">${esc(fmtUptime(model.uptimeSec))}</strong></div>
                <div>AP: <span class="mono">${esc(st.mac)}</span> · Idle: <span class="mono">${esc(fmtInactive(st.inactive_time_ms))}</span></div>
              </div>
              ${chart3Html}
              <div class="rf-metric-diag"><span>${esc(stabDiag)}</span></div>
            </div>
          </div>

          <!-- Bottom Full-Width Hero: Merged 4. Contention & Loss + 5. Actual Uplink Bandwidth -->
          <div class="rf-bento-bottom">
            <div class="rf-metric-card rf-featured">
              <div class="rf-metric-head">
                <span class="metric-label" style="margin:0;">4. Contention, Loss &amp; Actual Uplink Bandwidth</span>
                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                  ${sta.failedDelta > 0 ? `<span class="pill ${sta.failedDelta >= 10 ? 'crit' : 'warn'}">+${sta.failedDelta} failed</span>` : ''}
                  <span class="pill ${retryCls}" title="${sta.liveRetryPct != null ? `Bounded retries/(pkts+retries) over rolling 15s (${sta.winTxPkts} TX pkts)` : `Idle window (${sta.winTxPkts} / ${RETRY_MIN_PKTS} min pkts) — showing session average`}">${sta.liveRetryPct != null ? '15s Rolling' : 'Session Avg'}</span>
                  <span class="pill">${ceilingMbps && actualMbps != null ? `${utilPct.toFixed(0)}% of ceiling` : 'sysfs'}</span>
                </div>
              </div>
              <div class="rf-metric-kpis">
                <div style="display:flex; align-items:baseline; gap:18px; flex-wrap:wrap;">
                  <div class="rf-metric-val mono">
                    ${sta.rxBps != null ? esc(fmtRate(sta.rxBps)) : '—'} <span style="font-size:0.76rem; font-weight:500; color:var(--accent);">↓</span>
                    <span style="font-size:0.98rem; font-weight:600; color:var(--text-muted); margin-left:6px;">${sta.txBps != null ? esc(fmtRate(sta.txBps)) : '—'}</span> <span style="font-size:0.76rem; font-weight:500; color:var(--warn);">↑</span>
                  </div>
                  <div class="rf-metric-val mono" style="font-size:1.12rem; color:${retryCls === 'good' ? 'var(--text)' : retryColor};">
                    ${retryPct.toFixed(1)}% <span style="font-size:0.76rem; font-weight:500; color:var(--text-dim);">TX retries</span>
                  </div>
                </div>
                <div class="rf-kpi-strip">
                  <div class="rf-kpi-item"><span>Peak Retry</span><strong>${retryPeak.toFixed(1)}%</strong></div>
                  <div class="rf-kpi-item"><span>Avg Retry</span><strong>${retryAvg.toFixed(1)}%</strong></div>
                  <div class="rf-kpi-item"><span>TX Failed</span><strong>${Number(st.tx_failed || 0).toLocaleString()}</strong></div>
                  <div class="rf-kpi-item"><span>Beacon Loss</span><strong>${st.beacon_loss || 0}</strong></div>
                  <div class="rf-kpi-item"><span>Session ↓ / ↑</span><strong>${esc(fmtBytes(sta.sysfs?.rx_bytes))} / ${esc(fmtBytes(sta.sysfs?.tx_bytes))}</strong></div>
                  <div class="rf-kpi-item"><span>Hosts</span><strong style="color:var(--info);">${curHosts}</strong></div>
                </div>
              </div>
              ${combinedChartHtml}
              <div class="rf-metric-diag">
                <span>${esc(contentionDiag)} · ${esc(dropDiag)}</span>
                <span class="mono">${Number(st.tx_retries || 0).toLocaleString()} retries / ${Number(st.tx_packets || 0).toLocaleString()} pkts · /sys/class/net/${esc(sta.ifname)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderHotspotClientsCard(model) {
  const apCount = model.apList.length;
  const clients = [...model.allClients];

  // Rank talkiest by live rate (or total bytes on first sample / idle)
  const talkiestOrder = [...clients].sort((a, b) => {
    const la = a.totalBps ?? -1;
    const lb = b.totalBps ?? -1;
    if (lb !== la && (la > 0 || lb > 0)) return lb - la;
    return b.totalBytes - a.totalBytes;
  });
  const topClient = talkiestOrder[0] || null;
  const totalLiveBps = clients.reduce((sum, c) => sum + (c.totalBps || 0), 0);
  const maxClientBps = Math.max(1, ...clients.map((c) => c.totalBps || 0));
  const maxClientBytes = Math.max(1, ...clients.map((c) => c.totalBytes || 0));
  const airtimeHogs = clients.filter((c) => c.isAirtimeHog);

  // Apply user-selected sort
  clients.sort((a, b) => {
    if (clientSort === 'total') return b.totalBytes - a.totalBytes;
    if (clientSort === 'snr') return (a.snrDb ?? a.sigAvg ?? 999) - (b.snrDb ?? b.sigAvg ?? 999);
    if (clientSort === 'phy') return (a.tx_bitrate_mbps ?? 9999) - (b.tx_bitrate_mbps ?? 9999);
    // default 'live'
    const la = a.totalBps ?? -1;
    const lb = b.totalBps ?? -1;
    if (lb !== la && (la > 0 || lb > 0)) return lb - la;
    return b.totalBytes - a.totalBytes;
  });

  const apStripHtml = apCount > 0 ? `
    <div class="ap-radio-strip">
      ${model.apList.map((ap) => {
        const txDrops = ap.sysfs?.tx_dropped || 0;
        const rxDrops = ap.sysfs?.rx_dropped || 0;
        const dropCls = ap.txDropDelta > 0 ? 'crit' : txDrops > 0 ? 'warn' : 'good';
        const chMeta = [ap.band, ap.channel ? `Ch ${ap.channel}` : '', ap.width_mhz ? `${ap.width_mhz} MHz` : ''].filter(Boolean).join(' · ');
        return `
          <div class="ap-radio-box">
            <div class="ap-radio-head">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <strong>${esc(ap.ssid || ap.ifname)}</strong>
                <span class="mono hint">${esc(ap.ifname)}</span>
                ${chMeta ? `<span class="pill accent">${esc(chMeta)}</span>` : ''}
              </div>
              <span class="pill">${ap.stations.length} client${ap.stations.length === 1 ? '' : 's'}</span>
            </div>
            <div class="ap-radio-stats">
              <div>Aggregate: <strong class="mono">${ap.aggDownBps != null ? esc(fmtRate(ap.aggDownBps)) : '—'}</strong> ↓ / <strong class="mono">${ap.aggUpBps != null ? esc(fmtRate(ap.aggUpBps)) : '—'}</strong> ↑</div>
              <div>Noise: <strong class="mono">${ap.noise_dbm != null ? `${Math.round(ap.noise_dbm)} dBm` : '—'}</strong>${ap.channel_busy_pct != null ? ` · Busy: <strong class="mono">${Number(ap.channel_busy_pct).toFixed(1)}%</strong>` : ''}</div>
              <div>Queue Drops: <span class="pill ${dropCls}">TX ${txDrops}${ap.txDropDelta > 0 ? ` (+${ap.txDropDelta})` : ''} · RX ${rxDrops}</span></div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  ` : '';

  let spotlightHtml = '';
  if (topClient) {
    const sharePct = totalLiveBps > 0 && topClient.totalBps != null
      ? Math.round((topClient.totalBps / totalLiveBps) * 100)
      : null;
    spotlightHtml = `
      <div class="banner ${airtimeHogs.length ? 'warn' : 'info'}" style="margin-bottom:14px; align-items:center; justify-content:space-between; flex-wrap:wrap;">
        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
          ${icon('hotspot')}
          <div>
            <strong>Talkiest Client:</strong> ${esc(topClient.hostname)} <span class="mono hint">(${esc(topClient.ip !== '—' ? topClient.ip : topClient.mac)})</span>
            — <strong class="mono">${topClient.totalBps != null ? esc(fmtRate(topClient.totalBps)) : esc(fmtBytes(topClient.totalBytes) + ' session')}</strong>
            ${sharePct != null ? `<span class="pill accent">${sharePct}% of live hotspot</span>` : ''}
            ${airtimeHogs.length ? `<div class="hint" style="color:var(--warn); margin-top:2px;">Airtime alert: ${esc(airtimeHogs.map((h) => `${h.hostname} (${fmtMbps(h.tx_bitrate_mbps)})`).join(', '))} negotiating low MCS rate while active — may slow shared radio clients.</div>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  const tableHtml = clients.length === 0 ? `
    <div style="padding:26px 12px; text-align:center; color:var(--text-dim);">
      No wireless clients currently associated with your local hotspot${apCount ? ` (${esc(model.apList.map((a) => a.ifname).join(', '))})` : ''}.<br>
      <span class="hint">When phones or laptops join your hotspot, live per-MAC bandwidth, PHY ceiling, SNR, and talkiest-client ranking will appear here passively.</span>
    </div>
  ` : `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Client</th>
            <th>Live Traffic (Talkiness)</th>
            <th>PHY Ceiling &amp; Expected</th>
            <th>Signal / SNR</th>
            <th>Stability &amp; Activity</th>
          </tr>
        </thead>
        <tbody>
          ${clients.map((c) => {
            const rankIdx = talkiestOrder.findIndex((x) => x.mac === c.mac && x.ifname === c.ifname) + 1;
            const barPct = totalLiveBps > 0 && c.totalBps != null
              ? Math.min(100, (c.totalBps / maxClientBps) * 100)
              : Math.min(100, (c.totalBytes / maxClientBytes) * 100);
            const snrQ = snrQuality(c.snrDb);
            const isSleeping = c.inactive_time_ms >= 5000;
            const retryVal = c.liveRetryPct != null ? c.liveRetryPct : c.cumRetryPct;
            return `
              <tr>
                <td>
                  <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                    <span class="rank-badge ${rankIdx === 1 ? 'top' : ''}">#${rankIdx}</span>
                    <strong>${esc(c.hostname)}</strong>
                    ${c.band ? `<span class="pill">${esc(c.band)}</span>` : ''}
                    ${c.isAirtimeHog ? `<span class="pill warn" title="Low PHY MCS rate while actively passing traffic">Slow PHY</span>` : ''}
                  </div>
                  <div class="hint mono" style="margin-top:2px;">${esc(c.ip)} · ${esc(c.mac)} · ${esc(c.ifname)}</div>
                </td>
                <td style="min-width:175px;">
                  <div class="mono">
                    <strong>${c.downBps != null ? esc(fmtRate(c.downBps)) : '—'}</strong> <span class="hint">↓</span>
                    &nbsp;/&nbsp;
                    <strong>${c.upBps != null ? esc(fmtRate(c.upBps)) : '—'}</strong> <span class="hint">↑</span>
                  </div>
                  <div class="talker-bar"><div class="talker-bar-fill ${c.isAirtimeHog ? 'hog' : ''}" style="width:${barPct.toFixed(1)}%;"></div></div>
                  <div class="hint mono" style="margin-top:2px;">Total: ${esc(fmtBytes(c.downBytes))} ↓ / ${esc(fmtBytes(c.upBytes))} ↑</div>
                </td>
                <td>
                  <div class="mono">
                    <strong>${esc(fmtMbps(c.tx_bitrate_mbps))}</strong> <span class="hint">TX</span>
                    · ${esc(fmtMbps(c.rx_bitrate_mbps))} <span class="hint">RX</span>
                  </div>
                  <div class="hint mono">
                    ${c.expected_throughput_mbps ? `Expected: <strong>${esc(fmtMbps(c.expected_throughput_mbps))}</strong>` : ''}
                    ${c.tx_bitrate_label ? `${c.expected_throughput_mbps ? ' · ' : ''}${esc(c.tx_bitrate_label)}` : ''}
                  </div>
                </td>
                <td>
                  <div style="display:flex; align-items:center; gap:6px;">
                    ${c.sigAvg != null ? renderSignalBars(c.sigAvg) : ''}
                    <strong class="mono">${c.sigAvg != null ? `${c.sigAvg} dBm` : '—'}</strong>
                    ${c.snrDb != null ? `<span class="pill ${snrQ.cls}">SNR ${c.snrDb} dB</span>` : ''}
                  </div>
                  <div class="hint mono" style="margin-top:2px;">
                    Retries: ${retryVal.toFixed(1)}%${c.tx_failed > 0 ? ` · Failed: ${c.tx_failed}` : ''}
                  </div>
                </td>
                <td>
                  <div class="mono">${esc(fmtUptime(c.connected_time))}</div>
                  <div style="margin-top:2px; display:flex; align-items:center; gap:5px;">
                    <span class="pill ${isSleeping ? '' : 'good'}">${isSleeping ? 'Sleep' : 'Active'}</span>
                    <span class="hint mono">${esc(fmtInactive(c.inactive_time_ms))}</span>
                  </div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  return `
    <div class="card">
      <div class="card-header">
        <div class="card-title">
          ${icon('hotspot')} Local Hotspot (LAN AP) &amp; Talkiest Clients
          <span class="pill">${clients.length} wireless</span>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <label for="du-client-sort" style="font-size:0.8rem; opacity:0.9;">Sort:</label>
          <select id="du-client-sort" style="width:auto; min-width:155px; padding:4px 8px; font-size:0.82rem;">
            <option value="live" ${clientSort === 'live' ? 'selected' : ''}>Talkiest (Live Mbps)</option>
            <option value="total" ${clientSort === 'total' ? 'selected' : ''}>Total Session Bytes</option>
            <option value="snr" ${clientSort === 'snr' ? 'selected' : ''}>Weakest Signal / SNR</option>
            <option value="phy" ${clientSort === 'phy' ? 'selected' : ''}>Lowest PHY Rate</option>
          </select>
        </div>
      </div>
      <div class="card-body">
        ${apStripHtml}
        ${spotlightHtml}
        ${tableHtml}
      </div>
      <div class="card-footer">
        <span>Passive <code>nl80211</code> station &amp; <code>/sys/class/net/</code> counters — zero RF probing.</span>
        <span>Client ↓ Down = AP TX · Client ↑ Up = AP RX</span>
      </div>
    </div>
  `;
}

const APP_COLORS = [
  'var(--accent)',
  'var(--info)',
  'var(--good)',
  'var(--warn)',
  '#8b5cf6',
  '#ec4899',
  'var(--border-strong)'
];

function fmtPortLabel(p) {
  const s = String(p || '');
  if (s === '443/udp') return '443/QUIC';
  if (s === '443/tcp') return '443/TLS';
  if (s === '80/tcp') return '80/HTTP';
  if (s === '5223/tcp') return '5223/APNs';
  if (s === '5228/tcp') return '5228/Push';
  if (s === '853/tcp') return '853/DoT';
  if (s === '53/udp' || s === '53/tcp') return '53/DNS';
  if (s === '123/udp') return '123/NTP';
  if (s === '22/tcp') return '22/SSH';
  const mPlex = s.match(/^(3240[0-9])\//);
  if (mPlex) return `${mPlex[1]}/Plex`;
  return s;
}

function buildClientNameByIp(snap) {
  const map = new Map();
  for (const c of (snap?.clients ?? [])) {
    if (c.ip && c.ip !== '—') map.set(c.ip, c.hostname || c.ip);
  }
  if (snap?.localNet?.ip) map.set(snap.localNet.ip, snap.board?.hostname || 'Router');
  if (snap?.sta?.ipv4) map.set(snap.sta.ipv4, `${snap.board?.hostname || 'Router'} (WAN)`);
  return map;
}

function renderDestinationsBody(destData, snap) {
  if (!destData) {
    return `<div style="padding:26px 12px; text-align:center; color:var(--text-dim);">Loading active conntrack flows &amp; resolving destinations…</div>`;
  }
  if (!destData.conntrack_acct) {
    return `<div class="banner warn" style="margin-bottom:0;">${icon('alert')}<div>Kernel <code>net.netfilter.nf_conntrack_acct</code> is disabled on this router, so per-destination byte counters are unavailable.</div></div>`;
  }

  const rawRows = Array.isArray(destData.destinations) ? destData.destinations : [];
  const ipToHost = buildClientNameByIp(snap);
  const grandTotal = Math.max(1, Number(destData.total_down_bytes || 0) + Number(destData.total_up_bytes || 0));

  // Build rolled-up App summary for the UniFi-style stacked proportional bar
  const appMap = new Map();
  for (const r of rawRows) {
    const appKey = r.app || r.dns || r.ip;
    const prev = appMap.get(appKey) || {
      app: appKey,
      category: r.category || 'Other',
      down_bytes: 0,
      up_bytes: 0,
      total_bytes: 0,
      down_bps: 0,
      up_bps: 0,
      active_flows: 0,
      ips: new Set(),
      domains: new Set(),
      clients: new Set(),
      ports: new Set(),
      dns_source: 'none'
    };
    prev.down_bytes += Number(r.down_bytes || 0);
    prev.up_bytes += Number(r.up_bytes || 0);
    prev.total_bytes += Number(r.total_bytes || 0);
    prev.down_bps += Number(r.down_bps || 0);
    prev.up_bps += Number(r.up_bps || 0);
    prev.active_flows += Number(r.active_flows || 0);
    prev.ips.add(r.ip);
    if (r.dns) prev.domains.add(r.dns);
    if (r.dns_source === 'dnsmasq') prev.dns_source = 'dnsmasq';
    else if (r.dns_source === 'ptr' && prev.dns_source === 'none') prev.dns_source = 'ptr';
    for (const c of (r.clients || [])) prev.clients.add(c);
    for (const p of (r.ports || [])) prev.ports.add(p);
    appMap.set(appKey, prev);
  }

  const appRanked = [...appMap.values()].sort((a, b) => b.total_bytes - a.total_bytes);
  const appColorMap = new Map();
  appRanked.slice(0, 6).forEach((a, idx) => appColorMap.set(a.app, APP_COLORS[idx]));

  // Build App Breakdown Stacked Bar (top 6 apps + Other)
  let stackHtml = '';
  if (appRanked.length > 0) {
    const topApps = appRanked.slice(0, 6);
    const topSum = topApps.reduce((s, a) => s + a.total_bytes, 0);
    const otherBytes = Math.max(0, grandTotal - topSum);
    const segments = topApps.map((a, idx) => ({
      label: a.app,
      bytes: a.total_bytes,
      pct: Math.min(100, (a.total_bytes / grandTotal) * 100),
      color: APP_COLORS[idx]
    }));
    if (otherBytes > 0 && appRanked.length > 6) {
      segments.push({
        label: 'Other',
        bytes: otherBytes,
        pct: Math.min(100, (otherBytes / grandTotal) * 100),
        color: APP_COLORS[6]
      });
    }
    stackHtml = `
      <div class="app-stack-wrap">
        <div class="app-stack-bar" role="img" aria-label="App bandwidth share">
          ${segments.map((s) => `<div class="app-stack-seg" style="width:${Math.max(1, s.pct).toFixed(1)}%; background:${s.color};" title="${esc(s.label)}: ${esc(fmtBytes(s.bytes))} (${s.pct.toFixed(1)}%)"></div>`).join('')}
        </div>
        <div class="app-stack-legend">
          ${segments.map((s) => `
            <span class="app-swatch">
              <i class="app-swatch-dot" style="background:${s.color};"></i>
              <strong>${esc(s.label)}</strong>
              <span class="mono">${s.pct.toFixed(1)}%</span>
              <span class="hint mono">(${esc(fmtBytes(s.bytes))})</span>
            </span>
          `).join('')}
        </div>
      </div>
    `;
  }

  // Choose table items based on mode:
  //   'app'  -> Grouped by identified App / DNS domain (true App Bandwidth Usage)
  //   'ip'   -> Individual destination IPs
  //   'both' -> Individual destination IPs with full App + Resolved DNS + IP display
  let displayRows;
  if (destMode === 'app') {
    displayRows = appRanked.map((a) => ({
      isGrouped: true,
      app: a.app,
      category: a.category,
      dns: [...a.domains].slice(0, 2).join(', '),
      dnsCount: a.domains.size,
      dns_source: a.dns_source,
      ip: [...a.ips].slice(0, 2).join(', '),
      ipCount: a.ips.size,
      down_bytes: a.down_bytes,
      up_bytes: a.up_bytes,
      total_bytes: a.total_bytes,
      down_bps: a.down_bps,
      up_bps: a.up_bps,
      active_flows: a.active_flows,
      clients: [...a.clients],
      ports: [...a.ports].slice(0, 4)
    }));
  } else {
    displayRows = rawRows.map((r) => ({
      isGrouped: false,
      ...r,
      ipCount: 1,
      dnsCount: r.dns ? 1 : 0
    }));
  }

  // Apply quick filter
  const q = destFilter.trim().toLowerCase();
  if (q) {
    displayRows = displayRows.filter((r) => {
      const clientNames = (r.clients || []).map((ip) => ipToHost.get(ip) || ip).join(' ');
      const hay = `${r.app || ''} ${r.category || ''} ${r.dns || ''} ${r.ip || ''} ${clientNames} ${(r.ports || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }

  // Apply sort
  displayRows.sort((a, b) => {
    if (destSort === 'live') {
      const la = (a.down_bps || 0) + (a.up_bps || 0);
      const lb = (b.down_bps || 0) + (b.up_bps || 0);
      if (lb !== la) return lb - la;
    }
    return (b.total_bytes || 0) - (a.total_bytes || 0);
  });

  // Slice to Top X
  const topRows = displayRows.slice(0, destLimit);
  const maxRowBytes = Math.max(1, ...topRows.map((r) => r.total_bytes || 0));

  if (!topRows.length) {
    return `${stackHtml}<div style="padding:26px 12px; text-align:center; color:var(--text-dim);">No matching destinations yet.${q ? ' Try clearing the filter.' : ' Browse or stream on a connected device to populate live app & destination usage.'}</div>`;
  }

  return `
    ${stackHtml}
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>${destMode === 'app' ? 'App / Service' : destMode === 'ip' ? 'Destination IP' : 'App &amp; Destination (DNS / IP)'}</th>
            <th>Bandwidth Usage</th>
            <th>Live Rate &amp; Flows</th>
            <th>Source Hosts</th>
          </tr>
        </thead>
        <tbody>
          ${topRows.map((r, idx) => {
            const rank = idx + 1;
            const color = appColorMap.get(r.app) || 'var(--accent)';
            const sharePct = Math.min(100, ((r.total_bytes || 0) / grandTotal) * 100);
            const barPct = Math.min(100, ((r.total_bytes || 0) / maxRowBytes) * 100);
            const liveTotal = (r.down_bps || 0) + (r.up_bps || 0);
            const portsHtml = (r.ports || []).slice(0, 3).map((p) => `<span class="dns-src-tag">${esc(fmtPortLabel(p))}</span>`).join(' ');
            const srcBadge = r.dns_source === 'dnsmasq'
              ? `<span class="dns-src-tag exact" title="Exact forward DNS query from dnsmasq">DNS</span>`
              : r.dns_source === 'ptr'
                ? `<span class="dns-src-tag" title="Reverse DNS PTR lookup">PTR</span>`
                : '';

            let primaryTitle = '';
            let secondaryLine = '';
            if (destMode === 'ip') {
              primaryTitle = `<strong class="mono">${esc(r.ip)}</strong> ${r.app && r.app !== r.ip ? `<span class="pill">${esc(r.app)}</span>` : ''}`;
              secondaryLine = `${r.dns ? `<span class="mono">${esc(r.dns)}</span> ${srcBadge}` : `<span class="hint">${esc(r.category || 'Unresolved PTR')}</span>`}`;
            } else if (destMode === 'app') {
              primaryTitle = `<span class="app-pill-dot" style="background:${color};"></span><strong>${esc(r.app)}</strong> <span class="pill">${esc(r.category)}</span>`;
              const ipSummary = r.ipCount > 2 ? `${r.ip} +${r.ipCount - 2} IPs` : r.ip;
              secondaryLine = `${r.dns ? `<span class="mono">${esc(r.dns)}${r.dnsCount > 2 ? ` +${r.dnsCount - 2}` : ''}</span> ${srcBadge} · ` : ''}<span class="mono hint">${esc(ipSummary)}</span>`;
            } else {
              // 'both' mode: App badge + Resolved DNS + Exact IP
              primaryTitle = `<span class="app-pill-dot" style="background:${color};"></span><strong>${esc(r.app)}</strong> <span class="pill">${esc(r.category)}</span>`;
              secondaryLine = `${r.dns ? `<span class="mono">${esc(r.dns)}</span> ${srcBadge} · ` : ''}<span class="mono">${esc(r.ip)}</span>`;
            }

            const clientChips = (r.clients || []).slice(0, 3).map((cip) => {
              const name = ipToHost.get(cip);
              return `<span class="pill" title="${esc(cip)}">${esc(name || cip)}</span>`;
            }).join(' ');
            const extraClients = (r.clients || []).length > 3 ? ` <span class="hint">+${r.clients.length - 3}</span>` : '';

            return `
              <tr>
                <td>
                  <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
                    <span class="rank-badge ${rank === 1 ? 'top' : ''}">#${rank}</span>
                    ${primaryTitle}
                  </div>
                  <div class="hint" style="margin-top:3px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                    ${secondaryLine}
                    ${portsHtml}
                  </div>
                </td>
                <td style="min-width:185px;">
                  <div style="display:flex; justify-content:space-between; align-items:baseline; gap:8px;">
                    <strong class="mono">${esc(fmtBytes(r.total_bytes))}</strong>
                    <span class="hint mono">${sharePct.toFixed(1)}%</span>
                  </div>
                  <div class="talker-bar"><div class="talker-bar-fill" style="width:${barPct.toFixed(1)}%; background:${color};"></div></div>
                  <div class="hint mono" style="margin-top:2px;">${esc(fmtBytes(r.down_bytes))} ↓ / ${esc(fmtBytes(r.up_bytes))} ↑</div>
                </td>
                <td>
                  <div class="mono">
                    ${liveTotal > 0
                      ? `<strong>${esc(fmtRate(r.down_bps))}</strong> <span class="hint">↓</span> / <strong>${esc(fmtRate(r.up_bps))}</strong> <span class="hint">↑</span>`
                      : `<span class="hint">Idle</span>`}
                  </div>
                  <div class="hint mono" style="margin-top:2px;">
                    ${r.active_flows > 0 ? `${r.active_flows} active flow${r.active_flows === 1 ? '' : 's'}` : 'Closed (cached)'}
                  </div>
                </td>
                <td>
                  <div style="display:flex; gap:4px; flex-wrap:wrap; align-items:center;">
                    ${clientChips || '<span class="hint">—</span>'}${extraClients}
                  </div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function devRoleLabel(devName, snap, rf) {
  const staMatch = rf?.sta?.find((s) => s.ifname === devName);
  if (staMatch) return `WWAN Uplink · ${staMatch.band || 'STA'}`;
  const apMatch = rf?.ap?.find((a) => a.ifname === devName);
  if (apMatch) return `Hotspot AP · ${apMatch.band || 'AP'}`;
  if (snap?.sta?.ifname === devName) return 'WWAN Uplink (STA)';
  if (devName === 'br-lan') return 'LAN Bridge';
  if (devName === snap?.uplinks?.ethernet?.device) return 'Ethernet WAN';
  return '';
}

function renderCumulativeRows(snap, rf) {
  const devs = Object.values(snap?.netDevs || {}).filter((d) => d && d.name && d.name !== 'lo');
  return devs.map((d) => {
    const rx = d.stats?.rx_bytes || 0;
    const tx = d.stats?.tx_bytes || 0;
    const rxDrop = d.stats?.rx_dropped || 0;
    const txDrop = d.stats?.tx_dropped || 0;
    const role = devRoleLabel(d.name, snap, rf);
    return `
      <tr>
        <td class="mono">
          <strong>${esc(d.name)}</strong>
          ${role ? `<div class="hint" style="font-family:var(--font-sans);">${esc(role)}</div>` : ''}
        </td>
        <td><span class="pill ${d.up ? 'good' : ''}">${d.up ? 'UP' : 'DOWN'}</span></td>
        <td>${d.wireless ? 'Wireless' : 'Ethernet / Bridge'}</td>
        <td class="mono">${fmtBytes(rx)}</td>
        <td class="mono">${fmtBytes(tx)}</td>
        <td class="mono"><strong>${fmtBytes(rx + tx)}</strong></td>
        <td class="mono">
          ${(rxDrop > 0 || txDrop > 0)
            ? `<span class="pill warn">RX ${rxDrop} / TX ${txDrop}</span>`
            : `<span class="hint">0 / 0</span>`}
        </td>
      </tr>
    `;
  }).join('');
}

export const dataUsageView = {
  id: 'data-usage',
  title: 'Data Usage',

  cleanup() {
    if (pollHandle) {
      clearInterval(pollHandle);
      pollHandle = null;
    }
  },

  render(container, state) {
    this.cleanup();
    const snap = state.snapshot;
    latestSnap = snap;
    if (!snap) {
      container.innerHTML = `<div class="card"><div class="card-body">Loading interface traffic counters…</div></div>`;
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
      <div id="du-rf-uplink">
        <div class="card">
          <div class="card-header">
            <div class="card-title">${icon('wifi')} Hotel Uplink RF &amp; Link Health (WWAN STA)</div>
            <span class="pill">Loading…</span>
          </div>
          <div class="card-body" style="color:var(--text-dim);">Reading passive kernel station &amp; survey counters…</div>
        </div>
      </div>

      <div id="du-rf-hotspot">
        <div class="card">
          <div class="card-header">
            <div class="card-title">${icon('hotspot')} Local Hotspot (LAN AP) &amp; Talkiest Clients</div>
            <span class="pill">Loading…</span>
          </div>
          <div class="card-body" style="color:var(--text-dim);">Reading per-MAC wireless counters…</div>
        </div>
      </div>

      <div class="card" id="du-dest-card">
        <div class="card-header">
          <div class="card-title">
            ${icon('globe')} Top Destinations &amp; App Bandwidth
            <span class="pill" id="du-dest-meta">Loading…</span>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <select id="du-dest-mode" title="Display and grouping mode" style="width:auto; min-width:120px; padding:4px 8px; font-size:0.82rem;">
              <option value="both" ${destMode === 'both' ? 'selected' : ''}>Both (App + IP)</option>
              <option value="app" ${destMode === 'app' ? 'selected' : ''}>DNS / App Grouped</option>
              <option value="ip" ${destMode === 'ip' ? 'selected' : ''}>IP Addresses</option>
            </select>
            <select id="du-dest-limit" title="Number of top destinations" style="width:auto; min-width:92px; padding:4px 8px; font-size:0.82rem;">
              <option value="5" ${destLimit === 5 ? 'selected' : ''}>Top 5</option>
              <option value="10" ${destLimit === 10 ? 'selected' : ''}>Top 10</option>
              <option value="20" ${destLimit === 20 ? 'selected' : ''}>Top 20</option>
              <option value="50" ${destLimit === 50 ? 'selected' : ''}>Top 50</option>
            </select>
            <select id="du-dest-sort" title="Sort destinations" style="width:auto; min-width:118px; padding:4px 8px; font-size:0.82rem;">
              <option value="total" ${destSort === 'total' ? 'selected' : ''}>Total Volume</option>
              <option value="live" ${destSort === 'live' ? 'selected' : ''}>Live Rate</option>
            </select>
          </div>
        </div>
        <div class="card-body">
          <div class="dest-toolbar">
            <div class="dest-toolbar-group">
              <input type="text" id="du-dest-filter" class="dest-search" placeholder="Filter app, DNS, IP, host…" value="${esc(destFilter)}">
              <label class="check-row" style="font-size:0.82rem;">
                <input type="checkbox" id="du-dest-local" ${destIncludeLocal ? 'checked' : ''}>
                Include local / private IPs
              </label>
            </div>
            <div class="dest-toolbar-group">
              <button type="button" class="btn btn-sm" id="du-dest-dnslog" title="Toggle dnsmasq RAM query logging to resolve CDN/edge IPs (without PTR) to exact FQDNs">
                Exact DNS: <strong id="du-dest-dnslog-val">—</strong>
              </button>
              <button type="button" class="btn btn-sm" id="du-dest-reset" title="Reset accumulated session destination counters">
                ${icon('refresh', 'icon-sm')} Reset
              </button>
            </div>
          </div>
          <div id="du-dest-body">
            <div style="padding:26px 12px; text-align:center; color:var(--text-dim);">Loading active conntrack flows &amp; resolving destinations…</div>
          </div>
        </div>
        <div class="card-footer">
          <span>Passive <code>/proc/net/nf_conntrack</code> byte accounting + cached PTR, CIDR App ID &amp; optional <code>dnsmasq</code> forward DNS.</span>
          <span id="du-dest-foot-totals" class="mono">—</span>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">${icon('chart')} Live Interface Throughput</div>
          <div style="display:flex; gap:8px; align-items:center;">
            <label for="du-dev" style="margin:0; font-size:0.8rem; opacity:0.9;">Device:</label>
            <select id="du-dev" style="width:auto; min-width:170px; padding:4px 8px; font-size:0.82rem;">
              ${devs.map((d) => {
                const role = devRoleLabel(d.name, snap, latestRf);
                const label = role ? `${d.name} (${role})` : `${d.name} (${d.up ? 'up' : 'down'})`;
                return `<option value="${esc(d.name)}" ${d.name === selectedDev ? 'selected' : ''}>${esc(label)}</option>`;
              }).join('')}
            </select>
          </div>
        </div>
        <div class="card-body">
          <div style="display:flex; gap:18px; flex-wrap:wrap; align-items:center; margin-bottom:12px;">
            <div><span class="pill accent">RX Download</span> <strong class="mono" id="du-rx-now">—</strong></div>
            <div><span class="pill warn">TX Upload</span> <strong class="mono" id="du-tx-now">—</strong></div>
            <div id="du-ceiling-badge" style="margin-left:auto;"></div>
          </div>
          <div class="chart-wrap" id="du-chart">
            <div style="padding:42px 0; text-align:center; color:var(--text-dim);">Loading live samples for <code>${esc(selectedDev)}</code>…</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">${icon('network')} Cumulative Session Transfer (Since Boot)</div>
        </div>
        <div class="card-body">
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Status</th>
                  <th>Type</th>
                  <th>Received (RX)</th>
                  <th>Transmitted (TX)</th>
                  <th>Total</th>
                  <th>Dropped (RX / TX)</th>
                </tr>
              </thead>
              <tbody id="du-totals">
                ${renderCumulativeRows(snap, latestRf)}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const bindHotspotControls = () => {
      const sortEl = container.querySelector('#du-client-sort');
      if (sortEl) {
        sortEl.addEventListener('change', (e) => {
          clientSort = e.target.value;
          if (latestRf) {
            // Re-render hotspot table immediately without mutating delta state
            renderRfPanels(latestRf, true);
          }
        });
      }
    };

    let lastModel = null;
    const renderRfPanels = (rf, reuseModel = false) => {
      const model = (reuseModel && lastModel) ? lastModel : computeRfModel(rf, latestSnap);
      lastModel = model;

      const uplinkEl = container.querySelector('#du-rf-uplink');
      if (uplinkEl && !reuseModel) {
        uplinkEl.innerHTML = renderHotelUplinkCard(model, latestSnap);
      }
      const hotspotEl = container.querySelector('#du-rf-hotspot');
      if (hotspotEl) {
        hotspotEl.innerHTML = renderHotspotClientsCard(model);
        bindHotspotControls();
      }

      // Show RF ceiling badge next to chart pills when selected device is a STA interface
      const ceilEl = container.querySelector('#du-ceiling-badge');
      if (ceilEl) {
        const matchedSta = model.staList.find((s) => s.ifname === selectedDev && s.station);
        if (matchedSta?.station?.expected_throughput_mbps) {
          ceilEl.innerHTML = `<span class="pill info">RF Expected Ceiling: <strong class="mono">${esc(fmtMbps(matchedSta.station.expected_throughput_mbps))}</strong></span>`;
        } else if (matchedSta?.station?.tx_bitrate_mbps) {
          ceilEl.innerHTML = `<span class="pill info">RF PHY Rate: <strong class="mono">${esc(fmtMbps(matchedSta.station.tx_bitrate_mbps))}</strong></span>`;
        } else {
          ceilEl.innerHTML = '';
        }
      }
    };

    const renderDestPanel = (destData) => {
      const bodyEl = container.querySelector('#du-dest-body');
      if (bodyEl) bodyEl.innerHTML = renderDestinationsBody(destData, latestSnap);

      const metaEl = container.querySelector('#du-dest-meta');
      if (metaEl && destData) {
        metaEl.textContent = `${destData.tracked_ips || 0} dests · ${destData.total_flows || 0} flows`;
      }
      const dnsValEl = container.querySelector('#du-dest-dnslog-val');
      const dnsBtn = container.querySelector('#du-dest-dnslog');
      if (dnsValEl && destData) {
        dnsValEl.textContent = destData.dns_log_enabled ? 'ON' : 'OFF';
        if (dnsBtn) dnsBtn.classList.toggle('btn-primary', !!destData.dns_log_enabled);
      }
      const footEl = container.querySelector('#du-dest-foot-totals');
      if (footEl && destData) {
        footEl.textContent = `Tracked: ${fmtBytes(destData.total_down_bytes)} ↓ / ${fmtBytes(destData.total_up_bytes)} ↑`;
      }
    };

    const fetchDestinationsNow = () =>
      getDestinations(Math.max(destLimit, 50), destIncludeLocal)
        .then((d) => {
          if (d) {
            latestDest = d;
            renderDestPanel(d);
          }
        })
        .catch(() => {});

    const fetchAll = async () => {
      const [rtRes, rfRes, destRes] = await Promise.all([
        getRealtimeStats('interface', selectedDev).catch(() => null),
        getRfStats().catch(() => null),
        getDestinations(Math.max(destLimit, 50), destIncludeLocal).catch(() => null)
      ]);

      if (rtRes) {
        const rates = buildRates(rtRes?.result ?? []);
        const chartEl = container.querySelector('#du-chart');
        const rxEl = container.querySelector('#du-rx-now');
        const txEl = container.querySelector('#du-tx-now');
        if (chartEl) chartEl.innerHTML = renderTrafficSvg(rates);
        const last = rates[rates.length - 1];
        if (rxEl) rxEl.textContent = last ? fmtRate(last.rx) : '0 bps';
        if (txEl) txEl.textContent = last ? fmtRate(last.tx) : '0 bps';
      }

      if (rfRes) {
        latestRf = rfRes;
        renderRfPanels(rfRes, false);
      }

      if (destRes) {
        latestDest = destRes;
        renderDestPanel(destRes);
      }
    };

    // Bind Top Destinations controls (mounted once — never disturbed by 2.5s polls)
    container.querySelector('#du-dest-mode')?.addEventListener('change', (e) => {
      destMode = e.target.value;
      if (latestDest) renderDestPanel(latestDest);
    });
    container.querySelector('#du-dest-limit')?.addEventListener('change', (e) => {
      destLimit = Number(e.target.value) || 10;
      if (latestDest) renderDestPanel(latestDest);
    });
    container.querySelector('#du-dest-sort')?.addEventListener('change', (e) => {
      destSort = e.target.value;
      if (latestDest) renderDestPanel(latestDest);
    });
    container.querySelector('#du-dest-filter')?.addEventListener('input', (e) => {
      destFilter = e.target.value;
      if (latestDest) renderDestPanel(latestDest);
    });
    container.querySelector('#du-dest-local')?.addEventListener('change', (e) => {
      destIncludeLocal = !!e.target.checked;
      fetchDestinationsNow();
    });
    container.querySelector('#du-dest-reset')?.addEventListener('click', async () => {
      try {
        await resetDestinations();
        pushToast('Destination bandwidth counters reset.', 'info', 3000);
        fetchDestinationsNow();
      } catch (err) {
        pushToast(`Reset failed: ${err.message}`, 'crit');
      }
    });
    container.querySelector('#du-dest-dnslog')?.addEventListener('click', async () => {
      const next = !latestDest?.dns_log_enabled;
      const btn = container.querySelector('#du-dest-dnslog');
      if (btn) btn.disabled = true;
      try {
        const res = await setDnsLogEnabled(next);
        if (res?.ok) {
          pushToast(
            next
              ? 'Exact DNS domain tracking enabled (RAM syslog via dnsmasq). New connections will show exact FQDNs.'
              : 'Exact DNS query logging disabled.',
            next ? 'good' : 'info',
            4500
          );
          fetchDestinationsNow();
        } else {
          pushToast('Could not toggle dnsmasq query logging.', 'warn');
        }
      } catch (err) {
        pushToast(`Failed to toggle Exact DNS: ${err.message}`, 'crit');
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    container.querySelector('#du-dev')?.addEventListener('change', (e) => {
      selectedDev = e.target.value;
      // Fetch just realtime stats immediately on device switch
      getRealtimeStats('interface', selectedDev).then((rtRes) => {
        const rates = buildRates(rtRes?.result ?? []);
        const chartEl = container.querySelector('#du-chart');
        const rxEl = container.querySelector('#du-rx-now');
        const txEl = container.querySelector('#du-tx-now');
        if (chartEl) chartEl.innerHTML = renderTrafficSvg(rates);
        const last = rates[rates.length - 1];
        if (rxEl) rxEl.textContent = last ? fmtRate(last.rx) : '0 bps';
        if (txEl) txEl.textContent = last ? fmtRate(last.tx) : '0 bps';
        if (latestRf && lastModel) renderRfPanels(latestRf, true);
      }).catch(() => {});
    });

    fetchAll();
    pollHandle = setInterval(fetchAll, 2500);
  },

  onUpdate(container, state) {
    if (!state?.snapshot) return;
    latestSnap = state.snapshot;
    const totalsEl = container.querySelector('#du-totals');
    if (totalsEl) {
      totalsEl.innerHTML = renderCumulativeRows(latestSnap, latestRf);
    }
  }
};
