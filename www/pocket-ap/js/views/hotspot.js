// Hotspot View — Dual-band Access Point configuration, QR code sharing, and LuCI-truthful radio status.

import { esc, icon, wifiQrPayload } from '../utils/dom.js';
import { renderQrSvg } from '../utils/qr.js';
import {
  saveHotspotRadio, toggleRadioPower, mirrorDualBandHotspot,
  setBridgedApMode, syncApSta, surveyRadioChannels,
  saveGuestNetwork, removeGuestNetwork, saveAltSsid, removeAltSsid,
  set6gRegdbUnlock, disconnectWifiRepeater
} from '../api/openwrt.js';
import { openRollback, pushToast } from '../state/store.js';

const ENC_OPTIONS = [
  { v: 'sae-mixed', label: 'WPA2 / WPA3 Mixed (Recommended)' },
  { v: 'sae', label: 'WPA3-Personal (SAE)' },
  { v: 'psk2', label: 'WPA2-Personal (PSK)' },
  { v: 'none', label: 'Open (No Password)' }
];

const ENC_OPTIONS_6G = [
  { v: 'sae', label: 'WPA3-Personal (SAE · Required for 6 GHz)' },
  { v: 'owe', label: 'Enhanced Open (OWE · No Password)' }
];

const PSC_6G_CHANNELS = ['37', '5', '21', '53', '69', '85', '101', '117', '133', '149', '165', '181', '197', '213'];

const BAND_LABELS = {
  '24': '2.4 GHz (Best Range / Legacy)',
  '5':  '5 GHz (Fast · Wide Compatibility)',
  '6':  '6 GHz (Wi-Fi 6E · Zero DFS · WPA3)'
};

function encOptionsForBand(band) {
  return band === '6' ? ENC_OPTIONS_6G : ENC_OPTIONS;
}

function channelsForBand(band, current) {
  const list = band === '5'
    ? ['auto', '36', '40', '44', '48', '52', '56', '60', '64', '100', '104', '108', '112', '116', '120', '124', '128', '149', '153', '157', '161', '165']
    : band === '6'
      ? ['auto', ...PSC_6G_CHANNELS]
      : ['auto', '1', '6', '11', '2', '3', '4', '5', '7', '8', '9', '10'];
  if (current && !list.includes(String(current))) {
    const validForBand = band === '6'
      ? (Number(current) >= 1 && Number(current) <= 233)
      : band === '5'
        ? (Number(current) >= 36 && Number(current) <= 165)
        : (Number(current) >= 1 && Number(current) <= 14);
    if (validForBand) list.splice(1, 0, String(current));
  }
  return list;
}

function channelRegulatoryNote(band, ch) {
  if (ch === 'auto') return '';
  const n = Number(ch);
  if (!Number.isFinite(n)) return '';
  if (band === '6') {
    if (ch === '37') return ' · ★ PSC (Recommended · 160 MHz)';
    if (PSC_6G_CHANNELS.includes(String(ch))) return ' · ★ PSC (Fast Discovery)';
    return ' · Non-PSC';
  }
  if (band !== '5') return '';
  if (n >= 52 && n <= 128) return ' · DFS (160 MHz OK)';
  if (n >= 132 && n <= 144) return ' · DFS';
  if (n >= 36 && n <= 48) return ' · 160 MHz uses DFS';
  if (n >= 149 && n <= 161) return ' · Max 80 MHz';
  if (n >= 165) return ' · 20 MHz only';
  return '';
}

const HTMODE_META = {
  HE160: { std: 'Wi-Fi 6 (802.11ax)', width: 160, phy2x2: '~2,402 Mbps', note: 'Max throughput; spans DFS radar channels (60s startup wait)' },
  HE80:  { std: 'Wi-Fi 6 (802.11ax)', width: 80,  phy2x2: '~1,201 Mbps', note: 'Recommended for 5 GHz — fast, stable, no DFS wait on Ch 36–48 / 149–161' },
  HE40:  { std: 'Wi-Fi 6 (802.11ax)', width: 40,  phy2x2: '~574 Mbps',   note: 'Good balance of speed & low interference in busy hotels' },
  HE20:  { std: 'Wi-Fi 6 (802.11ax)', width: 20,  phy2x2: '~286 Mbps',   note: 'Best range & reliability in congested RF (recommended for 2.4 GHz)' },
  VHT160:{ std: 'Wi-Fi 5 (802.11ac)', width: 160, phy2x2: '~1,733 Mbps', note: 'Legacy Wi-Fi 5 160 MHz; spans DFS radar channels' },
  VHT80: { std: 'Wi-Fi 5 (802.11ac)', width: 80,  phy2x2: '~867 Mbps',   note: 'Legacy 5 GHz mode — use only if an older client dislikes Wi-Fi 6 (HE)' },
  VHT40: { std: 'Wi-Fi 5 (802.11ac)', width: 40,  phy2x2: '~400 Mbps',   note: 'Legacy 5 GHz 40 MHz compatibility mode' },
  VHT20: { std: 'Wi-Fi 5 (802.11ac)', width: 20,  phy2x2: '~173 Mbps',   note: 'Legacy 5 GHz 20 MHz compatibility mode' },
  HT40:  { std: 'Wi-Fi 4 (802.11n)',  width: 40,  phy2x2: '~300 Mbps',   note: 'Legacy 2.4 GHz bonded channel (often crowds neighbors)' },
  HT20:  { std: 'Wi-Fi 4 (802.11n)',  width: 20,  phy2x2: '~144 Mbps',   note: 'Legacy 2.4 GHz compatibility mode' }
};

function htmodeOptionLabel(m, supportsHe = true, band = '5') {
  const info = HTMODE_META[m];
  if (!info) return m;
  const gen = m.startsWith('HE') ? (band === '6' ? 'Wi-Fi 6E' : 'Wi-Fi 6') : m.startsWith('VHT') ? 'Wi-Fi 5' : m.startsWith('EHT') ? 'Wi-Fi 7' : 'Wi-Fi 4';
  let tag = '';
  if (band === '6' && m === 'HE160') tag = ' · Recommended (No DFS)';
  else if (band !== '6' && ((supportsHe && m === 'HE80') || (!supportsHe && m === 'VHT80'))) tag = ' · Recommended';
  else if (band !== '6' && (m === 'HE160' || m === 'VHT160')) tag = ' · Max Speed / DFS';
  return `${m} — ${gen} (${info.width} MHz, ${info.phy2x2}${tag})`;
}

function renderModeGuidanceHtml(band, htmode, channel, supported = [], band6NoIr = false) {
  const supportsHe = !supported.length || supported.some((m) => String(m).startsWith('HE'));
  const baseInfo = HTMODE_META[htmode] || {
    std: htmode?.startsWith('HE') ? (band === '6' ? 'Wi-Fi 6E (802.11ax 6 GHz)' : 'Wi-Fi 6 (802.11ax)') : htmode?.startsWith('VHT') ? 'Wi-Fi 5 (802.11ac)' : 'Wi-Fi 4 (802.11n)',
    width: Number((htmode || '').match(/\d+/)?.[0] || 20),
    phy2x2: '',
    note: ''
  };
  const info = band === '6'
    ? {
        ...baseInfo,
        std: 'Wi-Fi 6E (802.11ax · 6 GHz)',
        note: '6 GHz requires WPA3-SAE or OWE and has zero DFS radar wait — HE160 on a ★ PSC channel (e.g. Ch 37) gives instant startup and fastest phone discovery.'
      }
    : (!supportsHe && htmode === 'VHT80')
      ? { ...baseInfo, note: 'Recommended for 5 GHz Wi-Fi 5 (AC) — fast, stable, no DFS wait on Ch 36–48 / 149–161' }
      : (!supportsHe && htmode === 'HT20' && band === '24')
        ? { ...baseInfo, note: 'Recommended for 2.4 GHz — best range & lowest neighbor interference' }
        : baseInfo;
  const chNum = channel === 'auto' ? null : Number(channel);
  const is160 = info.width >= 160;
  const isDfsCh = chNum != null && chNum >= 52 && chNum <= 144;
  const bad160Ch = band === '5' && is160 && chNum != null && chNum >= 149;
  const bad165Width = band === '5' && chNum != null && chNum >= 165 && info.width > 20;
  const willUseDfs = band === '5' && (is160 || isDfsCh);

  let warnHtml = '';
  if (band === '6' && band6NoIr) {
    warnHtml = `
      <div class="banner warn" style="margin:8px 0 0; padding:9px 11px; font-size:0.8rem;">
        ${icon('alert')}
        <div>
          <strong>6 GHz Blocked by Regulatory <code>NO-IR</code>:</strong> Linux <code>wireless-regdb</code> flags US 6 GHz channels as passive-only (<code>no IR</code>), preventing MT7922/non-Intel cards from starting a 6 GHz AP. Use the <strong>6 GHz Regulatory Unlock</strong> toggle below before saving.
        </div>
      </div>
    `;
  } else if (bad160Ch) {
    warnHtml = `
      <div class="banner warn" style="margin:8px 0 0; padding:9px 11px; font-size:0.8rem;">
        ${icon('alert')}
        <div style="flex:1;">
          <strong>Ch ${esc(channel)} cannot run 160 MHz</strong> (US/FCC channels 149–161 max out at 80 MHz). On Save, Pocket-AP will switch to <strong>Ch 36</strong> (or pick Ch 36–64 / 100–128 now).
        </div>
        <button type="button" class="btn btn-sm btn-primary" id="hs-fix-160-ch">Use Ch 36</button>
      </div>
    `;
  } else if (bad165Width) {
    warnHtml = `
      <div class="banner warn" style="margin:8px 0 0; padding:9px 11px; font-size:0.8rem;">
        ${icon('alert')}
        <div><strong>Ch 165 only supports 20 MHz.</strong> Saving will cap width to 20 MHz, or choose Ch 36–48 / 149–161 for 80 MHz.</div>
      </div>
    `;
  } else if (willUseDfs) {
    warnHtml = `
      <div class="banner info" style="margin:8px 0 0; padding:9px 11px; font-size:0.8rem;">
        ${icon('alert')}
        <div>
          <strong>DFS Radar Check (~60s startup wait):</strong> ${is160 ? '160 MHz spans radar-protected DFS channels (36–64 or 100–128).' : `Channel ${esc(channel)} is a DFS channel.`}
          The 5 GHz AP will stay off the air for ~60s${channel === 'auto' ? ' (+ ~15s Auto scan; pick Ch 36 or Ch 100 for faster startup)' : ''} while scanning for radar before clients reconnect. Rollback safety timer automatically extends to <strong>180s</strong>.
        </div>
      </div>
    `;
  }

  return `
    <div class="mode-info-box">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <span><strong>${esc(htmode)}</strong> · ${esc(info.std)}</span>
        ${info.phy2x2 ? `<span class="pill accent">2×2 Max PHY: ${esc(info.phy2x2)}</span>` : ''}
      </div>
      ${info.note ? `<div class="hint" style="margin-top:3px;">${esc(info.note)}</div>` : ''}
      ${warnHtml}
    </div>
  `;
}

function htmodesForBand(band, current, supported = []) {
  const preferredOrder = band === '6'
    ? ['EHT320', 'EHT160', 'HE160', 'HE80', 'HE40', 'HE20']
    : band === '5'
      ? ['EHT160', 'EHT80', 'HE80', 'HE160', 'HE40', 'HE20', 'VHT80', 'VHT160', 'VHT40', 'VHT20', 'HT40', 'HT20']
      : ['HE20', 'HE40', 'HT20', 'HT40'];
  const cleanSup = Array.isArray(supported) ? supported.filter(Boolean) : [];
  let list;
  if (cleanSup.length) {
    list = preferredOrder.filter((m) => cleanSup.includes(m));
    if (band !== '6') {
      for (const m of cleanSup) {
        if (!list.includes(m)) list.push(m);
      }
    }
    if (!list.length) list = band === '6' ? ['HE160', 'HE80', 'HE40', 'HE20'] : preferredOrder.slice(0, 4);
  } else {
    list = band === '6'
      ? ['HE160', 'HE80', 'HE40', 'HE20']
      : band === '5'
        ? ['HE80', 'HE160', 'HE40', 'HE20', 'VHT80', 'VHT40', 'VHT20']
        : ['HE20', 'HE40', 'HT20', 'HT40'];
  }
  if (current && !list.includes(current) && (band !== '6' || /^E?HE/.test(current))) list.unshift(current);
  return list;
}

let activeTab = 'basic';
let selectedRadioId = null;
let showPassword = false;
let showGuestPassword = false;
let showAltPassword = false;

// Per-radio 3-sweep channel utilization survey state & cache (manual trigger only)
const SURVEY_SWEEPS = 3;
const surveyCache = {};     // radioId -> surveyResult
const surveyActive = {};    // radioId -> { cancelled: boolean, pass: number, activeSweep: number, totalSweeps: number, progressPct: number }
const surveyError = {};     // radioId -> string
const pendingChannelPick = {}; // radioId -> string (user-clicked channel before Save)

function barHealthCls(ch) {
  const val = ch.busyPct != null ? ch.busyPct : ch.score;
  if (val >= 50 || ch.score >= 55) return 'crit';
  if (val >= 20 || ch.score >= 25) return 'warn';
  return 'good';
}

function renderRadioSurveyPanel(rad) {
  const data = surveyCache[rad.id];
  const running = surveyActive[rad.id] || null;
  const err = surveyError[rad.id];
  const hasIface = !!(rad.activeIfname || rad.staIfname);
  const picked = pendingChannelPick[rad.id];

  const progressHtml = running ? `
    <div class="ch-survey-prog">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <span style="display:flex; align-items:center; gap:7px;">
          <span class="spinner spinner-sm"></span>
          <strong>Surveying ${esc(rad.bandLabel)}…</strong>
          <span class="hint mono">Sweep ${running.activeSweep || 1} / ${running.totalSweeps || SURVEY_SWEEPS}</span>
        </span>
        <button type="button" class="btn btn-sm" data-stop-survey="${esc(rad.id)}">Stop</button>
      </div>
      <div class="meter" style="margin-top:2px;">
        <div class="meter-fill" style="width:${Math.max(8, running.progressPct || 0)}%;"></div>
      </div>
    </div>
  ` : '';

  let bodyHtml = '';
  if (err && !running) {
    bodyHtml = `<div class="banner warn" style="margin:0;">${icon('alert')}<div>${esc(err)}</div></div>`;
  } else if (!hasIface) {
    bodyHtml = `<div class="hint" style="padding:24px 8px; text-align:center;">Radio is powered off. Start the ${esc(rad.bandLabel)} AP (or connect Wi-Fi Client) to run a 3-sweep channel survey.</div>`;
  } else if (!data && !running) {
    bodyHtml = `
      <div class="hint" style="padding:24px 8px; text-align:center;">
        ${rad.clientCount > 0
          ? `${rad.clientCount} wireless client${rad.clientCount === 1 ? '' : 's'} connected — click <strong>3-Sweep (${esc(rad.bandShort)})</strong> to sample average &amp; peak channel utilization.`
          : `Click <strong>3-Sweep (${esc(rad.bandShort)})</strong> to run a 3-pass channel utilization survey.`}
      </div>
    `;
  } else if (!data && running) {
    bodyHtml = `${progressHtml}<div class="hint" style="padding:22px 8px; text-align:center;">Running sweep 1 of ${SURVEY_SWEEPS} on <code>${esc(rad.activeIfname || rad.staIfname || rad.id)}</code>…</div>`;
  } else {
    const rec = data.recommended;
    const recBusy = rec?.busyPct != null ? `avg ${rec.busyPct.toFixed(0)}%` : `score ${rec?.score ?? 0}`;
    const recPeak = (rec?.peakBusyPct != null && rec.peakBusyPct > (rec.busyPct ?? 0) + 2) ? ` / peak ${rec.peakBusyPct.toFixed(0)}%` : '';
    const recNoise = rec?.noiseDbm != null ? ` · ${rec.noiseDbm} dBm noise` : '';
    const recHtml = data.staLockedChannel
      ? `
        <div class="ch-survey-rec">
          <span><strong>Locked to Ch ${data.staLockedChannel}</strong> <span class="hint">(shared with upstream Wi-Fi Client)</span></span>
          <span class="pill info">AP+STA</span>
        </div>
      `
      : rec
        ? `
          <div class="ch-survey-rec">
            <div>
              <span class="pill good">Best: Ch ${rec.channel}</span>
              <span class="hint mono" style="margin-left:6px;">${esc(recBusy)}${esc(recPeak)} · ${rec.apCount} AP${rec.apCount === 1 ? '' : 's'}${esc(recNoise)}</span>
            </div>
            <button type="button" class="btn btn-sm btn-primary" data-pick-ch="${rec.channel}" data-pick-radio="${esc(rad.id)}">
              Use Ch ${rec.channel}
            </button>
          </div>
        `
        : '';

    const barsHtml = `
      <div class="ch-bars" role="list" aria-label="${esc(rad.bandLabel)} 3-sweep channel utilization survey">
        ${data.channels.map((c) => {
          const pct = c.busyPct != null ? c.busyPct : c.score;
          const heightPct = pct > 0 ? Math.max(6, Math.min(100, pct)) : 3;
          const showPeak = c.peakBusyPct != null && c.busyPct != null && c.peakBusyPct > c.busyPct + 2;
          const peakHeightPct = showPeak ? Math.max(heightPct + 3, Math.min(100, c.peakBusyPct)) : 0;
          const cls = barHealthCls(c);
          const isRec = rec && rec.channel === c.channel && !data.staLockedChannel;
          const isCur = c.isCurrent || (picked && String(picked) === String(c.channel));
          const sweepBreakdown = Array.isArray(c.sweepBusyPcts) && c.sweepBusyPcts.length
            ? `Sweeps (${c.sweepBusyPcts.length}): ${c.sweepBusyPcts.map((v) => `${v}%`).join(' · ')}`
            : '';
          const tip = [
            `Channel ${c.channel}${c.freq ? ` (${c.freq} MHz)` : ''}`,
            c.busyPct != null ? `3-Sweep Avg: ${c.busyPct}%${c.peakBusyPct != null ? ` · Peak: ${c.peakBusyPct}%` : ''}` : `Congestion score: ${c.score}%`,
            sweepBreakdown,
            c.dwellMs > 0 ? `Total dwell: ${c.dwellMs >= 1000 ? `${(c.dwellMs / 1000).toFixed(1)}s` : `${c.dwellMs} ms`}` : '',
            c.noiseDbm != null ? `Noise floor: ${c.noiseDbm} dBm` : '',
            `Co-channel APs: ${c.apCount}${c.strongestDbm != null ? ` (strongest ${c.strongestDbm} dBm)` : ''}`,
            c.overlapCount > 0 ? `Overlapping neighbor APs (±2 ch): ${c.overlapCount}` : '',
            isRec ? 'Recommended cleanest channel' : '',
            'Click to select this channel'
          ].filter(Boolean).join('\n');
          return `
            <button type="button"
              class="ch-bar-col ${c.preferred ? 'is-pref' : ''} ${isRec ? 'is-rec' : ''} ${isCur ? 'is-cur' : ''}"
              data-pick-ch="${c.channel}"
              data-pick-radio="${esc(rad.id)}"
              title="${esc(tip)}">
              <span class="ch-bar-pct">${c.busyPct != null ? `${Math.round(c.busyPct)}%` : `${c.score}`}</span>
              <div class="ch-bar-track">
                ${showPeak ? `<div class="ch-bar-peak-range ${cls}" style="height:${peakHeightPct.toFixed(0)}%;"></div>` : ''}
                <div class="ch-bar-fill ${cls}" style="height:${heightPct.toFixed(0)}%;"></div>
              </div>
              <span class="ch-bar-num">${c.channel}${isRec ? '<span class="ch-bar-star">★</span>' : ''}</span>
              <span class="ch-bar-aps">${c.apCount}ap</span>
            </button>
          `;
        }).join('')}
      </div>
    `;

    const metaTime = new Date(data.scannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    bodyHtml = `
      ${progressHtml}
      ${recHtml}
      ${barsHtml}
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; font-size:0.72rem; color:var(--text-dim);">
        <span>${data.totalAps} neighbor APs · ${data.passes}/${data.totalSweeps || SURVEY_SWEEPS} sweep${data.passes === 1 ? '' : 's'} (${data.durationSec}s) · Click any bar to select</span>
        <span class="mono">${data.complete ? `Surveyed ${esc(metaTime)}` : 'Updating live…'}</span>
      </div>
    `;
  }

  const busCls = rad.busType === 'PCIe' ? 'accent' : rad.busType === 'USB' ? 'info' : '';
  return `
    <div class="ch-survey-panel" data-survey-panel="${esc(rad.id)}">
      <div class="ch-survey-head">
        <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
          <strong>${esc(rad.bandLabel)}</strong>
          <span class="mono hint">${esc(rad.id)}</span>
          ${rad.busType ? `<span class="pill ${busCls}" style="font-size:0.68rem; padding:1px 6px;">${esc(rad.busType)}</span>` : ''}
          <span class="pill">Now: Ch ${esc(rad.liveChannel)}</span>
        </div>
        <button type="button" class="btn btn-sm" data-survey-radio="${esc(rad.id)}" ${running || !hasIface ? 'disabled' : ''}>
          ${icon('refresh', 'icon-sm')} ${running ? `Sweep ${running.activeSweep || 1}/${running.totalSweeps || SURVEY_SWEEPS}…` : `3-Sweep (${esc(rad.bandShort)})`}
        </button>
      </div>
      ${bodyHtml}
    </div>
  `;
}

export const hotspotView = {
  id: 'hotspot',
  title: 'Hotspot',

  cleanup() {
    for (const k of Object.keys(surveyActive)) {
      if (surveyActive[k]) surveyActive[k].cancelled = true;
    }
  },

  render(container, state, { refresh }) {
    const snap = state.snapshot;
    if (!snap) {
      container.innerHTML = `<div class="card"><div class="card-body">Loading wireless radios…</div></div>`;
      return;
    }

    const radios = snap.radios;
    if (!radios.length) {
      container.innerHTML = `<div class="card"><div class="card-body">No Wi-Fi radios detected in OpenWrt UCI wireless config.</div></div>`;
      return;
    }

    if (!selectedRadioId || !radios.some((r) => r.id === selectedRadioId)) {
      selectedRadioId =
        radios.find((r) => r.busType === 'PCIe' && r.supports6g)?.id ||
        radios.find((r) => r.busType === 'PCIe')?.id ||
        radios.find((r) => r.band === '5')?.id ||
        radios[0].id;
    }
    const r = radios.find((x) => x.id === selectedRadioId) || radios[0];
    const otherRadios = radios.filter((x) => x.id !== r.id);
    const qrText = wifiQrPayload(r.ssid || 'OpenWrt', r.encryption, r.key, r.hidden);

    const statusForRadio = (rad) => {
      if (rad.apState === 'desync') return { cls: 'crit', text: 'DESYNC • AP Down' };
      if (rad.apState === 'waiting_sta') return { cls: 'warn', text: 'PAUSED • Waiting for STA' };
      if (!rad.inSync) {
        return {
          cls: 'warn',
          text: rad.configEnabled ? 'Config ON / Runtime DOWN' : 'Config OFF / Runtime UP'
        };
      }
      if (rad.runtimeUp) return { cls: 'good', text: `LIVE • ${rad.activeIfname}` };
      if (rad.staOnRadio?.enabled) {
        return rad.staOnRadio.associated
          ? { cls: 'info', text: 'AP OFF • STA Active' }
          : { cls: 'warn', text: 'AP OFF • STA Disconnected' };
      }
      return { cls: '', text: 'OFF' };
    };

    const selectedStatus = statusForRadio(r);
    const showConcurrencyBanner = !!(r.staOnRadio?.enabled);
    const needsSyncBtn = !!(r.sharedApSta && (r.apState === 'desync' || r.widthConflict || r.channelConflict));
    const extraSsids = snap.extraSsids || {
      guest: { configured: false, enabled: false, runtimeUp: false, ssid: `${r.ssid || 'Pocket-AP'}-Guest`, encryption: 'sae-mixed', key: '', bands: [r.id], hidden: false, isolate: true, ip: '192.168.9.1', clientCount: 0, activeIfnames: [] },
      alt: { configured: false, enabled: false, runtimeUp: false, ssid: `${r.ssid || 'Pocket-AP'}-Alt`, encryption: 'psk2', key: '', bands: [radios[0].id], hidden: false, isolate: false, clientCount: 0, activeIfnames: [] }
    };
    const guest = extraSsids.guest;
    const alt = extraSsids.alt;
    const extraActiveCount = (guest.enabled ? 1 : 0) + (alt.enabled ? 1 : 0);
    const guestQrText = wifiQrPayload(guest.ssid || 'Guest', guest.encryption, guest.key, guest.hidden);
    const altQrText = wifiQrPayload(alt.ssid || 'Alt', alt.encryption, alt.key, alt.hidden);

    const extraBadge = (item) => {
      if (item.runtimeUp) {
        return { cls: 'good', text: `LIVE • ${item.clientCount} client${item.clientCount === 1 ? '' : 's'}` };
      }
      if (item.enabled) return { cls: 'warn', text: 'Starting / Config ON' };
      if (item.configured) return { cls: '', text: 'Disabled' };
      return { cls: '', text: 'Not configured' };
    };
    const guestSt = extraBadge(guest);
    const altSt = extraBadge(alt);

    const busPillHtml = (rad) => {
      if (!rad?.busType) return '';
      const cls = rad.busType === 'PCIe' ? 'accent' : rad.busType === 'USB' ? 'info' : '';
      return ` <span class="pill ${cls}" style="font-size:0.68rem; padding:1px 6px;">${esc(rad.busType)}</span>`;
    };
    const radioGridStyle = radios.length > 2
      ? 'display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:14px; margin-bottom:4px;'
      : 'margin-bottom:4px;';

    container.innerHTML = `
      <!-- Radio Overview Cards (Live Runtime vs Config Truth) -->
      <div class="${radios.length > 2 ? '' : 'grid-2'}" style="${radioGridStyle}">
        ${radios.map((rad) => {
          const st = statusForRadio(rad);
          const widthLabel = rad.liveWidthMhz ? `${rad.liveWidthMhz} MHz` : (rad.htmode || 'Auto');
          return `
            <div class="card" style="cursor:pointer; ${rad.id === r.id ? 'border-color:var(--accent); box-shadow:0 0 0 2px var(--accent-soft);' : ''}" data-select-radio="${esc(rad.id)}">
              <div class="card-header">
                <div class="card-title">${icon('hotspot')} ${esc(rad.bandLabel)} (${esc(rad.id)})${busPillHtml(rad)}</div>
                <span class="pill ${st.cls}">${esc(st.text)}</span>
              </div>
              <div class="card-body" style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                <div>
                  <div style="font-weight:700; font-size:1rem;">${esc(rad.ssid || '(No SSID)')}</div>
                  <div class="hint">
                    Ch ${esc(rad.liveChannel)} • ${esc(widthLabel)}${rad.htmode ? ` (${esc(rad.htmode)})` : ''} • ${rad.clientCount} client${rad.clientCount === 1 ? '' : 's'}${rad.activeSsidCount > 1 ? ` • ${rad.activeSsidCount}/3 SSIDs` : ''}
                  </div>
                  ${rad.staOnRadio?.enabled ? `
                    <div class="hint" style="color:${!rad.staOnRadio.associated || rad.sharedApSta ? 'var(--warn)' : 'var(--accent)'}; margin-top:2px;">
                      Wi-Fi Client on this radio: <strong>${esc(rad.staOnRadio.ssid || 'Repeater')}</strong>${rad.staOnRadio.associated ? (rad.staOnRadio.channel ? ` (Ch ${esc(rad.staOnRadio.channel)}${rad.staOnRadio.widthMhz ? ` • ${rad.staOnRadio.widthMhz} MHz` : ''})` : '') : ' (Disconnected — blocks AP)'}
                    </div>
                  ` : ''}
                  ${!rad.inSync && rad.apState !== 'desync' ? `
                    <div class="hint" style="color:var(--warn);">
                      Radio disabled=${rad.radioDisabled ? '1' : '0'} • AP (${esc(rad.ifaceId || 'none')}) disabled=${rad.ifaceDisabled ? '1' : '0'}
                    </div>
                  ` : ''}
                </div>
                <div style="display:flex; gap:6px; flex-shrink:0;">
                  ${rad.sharedApSta && (rad.apState === 'desync' || rad.widthConflict || rad.channelConflict) ? `
                    <button type="button" class="btn btn-sm" data-resync-radio="${esc(rad.id)}" title="Sync AP channel & width with upstream Wi-Fi Client">Resync</button>
                  ` : ''}
                  <button type="button" class="btn btn-sm ${rad.configEnabled ? 'btn-danger' : 'btn-primary'}" data-toggle-radio="${esc(rad.id)}" data-enable="${rad.configEnabled ? '0' : '1'}">
                    ${rad.configEnabled ? 'Stop AP' : 'Start AP'}
                  </button>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      ${showConcurrencyBanner ? `
        <div class="banner ${!r.staOnRadio.associated || r.apState === 'desync' || r.widthConflict || r.dfsConflict ? 'warn' : 'info'}" style="margin-bottom:4px;">
          ${icon('alert')}
          <div style="flex:1;">
            ${!r.staOnRadio.associated ? `
              <strong>Disconnected Wi-Fi Client Blocking This Radio (${esc(r.bandLabel)} / <code>${esc(r.id)}</code>):</strong>
              Saved Wi-Fi Client <strong>${esc(r.staOnRadio.ssid || 'Wi-Fi Client')}</strong> is still enabled but <strong>not connected</strong>.
              On OpenWrt, an unassociated Wi-Fi Client keeps the radio scanning and prevents the AP on this band from broadcasting${snap.uplinks?.ethernet?.up || snap.uplinks?.tethering?.up ? ' — even when Ethernet / USB WAN is online' : ''}.
              Disable it to free <code>${esc(r.id)}</code> for full AP broadcasting.
            ` : `
              <strong>${r.sharedApSta ? 'Shared-Radio AP+STA Active' : 'Wi-Fi Client Active on This Radio'} (${esc(r.bandLabel)} / <code>${esc(r.id)}</code>):</strong>
              Upstream <strong>${esc(r.staOnRadio.ssid || 'Wi-Fi Client')}</strong> is using this radio${r.staOnRadio.channel ? ` on <strong>Ch ${esc(r.staOnRadio.channel)}</strong>` : ''}${r.staOnRadio.widthMhz ? ` (<strong>${r.staOnRadio.widthMhz} MHz</strong>)` : ''}.
              ${r.sharedApSta ? `
                Single-radio hardware locks both AP and Client to the same channel and compatible width — Pocket-AP auto-aligns these on save, and the AP pauses whenever the upstream client scans or disconnects.
              ` : `
                Disabling the AP here keeps <code>${esc(r.id)}</code> powered on for your Wi-Fi Client.
              `}
              ${r.widthConflict ? `<div style="margin-top:4px; color:var(--crit);"><strong>Channel Width Mismatch:</strong> Configured <code>${esc(r.htmode)}</code> is wider than the upstream AP (${r.staOnRadio.widthMhz} MHz), which can break AP+STA concurrency. Click <strong>Auto-Sync AP+STA</strong> to align.</div>` : ''}
              ${r.dfsConflict ? `<div style="margin-top:4px; color:var(--warn);"><strong>DFS Channel (${esc(r.staOnRadio.channel)}):</strong> Upstream AP is on a radar-protected 5 GHz DFS channel; same-radio AP hosting may be unstable.</div>` : ''}
              ${r.apState === 'desync' ? `<div style="margin-top:4px; color:var(--crit);"><strong>AP Link Down (Desync):</strong> Wi-Fi Client is connected, but <code>${esc(r.activeIfname)}</code> has no carrier. Click <strong>Auto-Sync AP+STA</strong> to recover.</div>` : ''}
              ${otherRadios.length > 0 ? `<div class="hint" style="margin-top:4px;">Tip: For maximum throughput and zero AP interruptions, run your Hotspot on <strong>${esc(otherRadios[0].bandLabel)}</strong> (<code>${esc(otherRadios[0].id)}</code>) while Wi-Fi Client uses <strong>${esc(r.bandLabel)}</strong> (Cross-Band Mode).</div>` : ''}
            `}
          </div>
          ${!r.staOnRadio.associated && r.staOnRadio.sectionId ? `
            <button type="button" class="btn btn-sm btn-primary" id="btn-hs-disable-stale-sta" data-sta-sec="${esc(r.staOnRadio.sectionId)}" data-sta-ssid="${esc(r.staOnRadio.ssid || 'Wi-Fi Client')}">Disable Wi-Fi Client</button>
          ` : needsSyncBtn ? `
            <button type="button" class="btn btn-sm btn-primary" id="btn-hs-resync" data-resync-radio="${esc(r.id)}">Auto-Sync AP+STA</button>
          ` : ''}
        </div>
      ` : ''}

      <!-- Multi-Band 3-Sweep Channel Utilization Survey -->
      <div class="card" id="hs-survey-card">
        <div class="card-header">
          <div class="card-title">
            ${icon('chart')} Channel Utilization Survey
            <span class="pill">3-Sweep Multi-Pass · ${radios.map((x) => esc(x.bandShort)).join(' / ')}</span>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <button type="button" class="btn btn-sm" id="hs-survey-all">
              ${icon('refresh', 'icon-sm')} Run 3-Sweep Survey (All Bands)
            </button>
          </div>
        </div>
        <div class="card-body">
          <div class="${radios.length > 2 ? '' : 'grid-2'}" id="hs-survey-grid" ${radios.length > 2 ? 'style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:14px;"' : ''}>
            ${radios.map((rad) => renderRadioSurveyPanel(rad)).join('')}
          </div>
        </div>
        <div class="card-footer">
          <span>Runs 3 sequential <code>nl80211</code> survey + <code>iwinfo.scan</code> sweeps. Solid bar = 3-sweep avg busy % · Translucent cap = peak sweep (hover any bar for per-sweep breakdown).</span>
          <span>★ Cleanest non-DFS / non-overlapping channel · Teal box = current</span>
        </div>
      </div>

      <!-- Selected Radio Configuration Card -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">${icon('hotspot')} Configure ${esc(r.bandLabel)} Hotspot — <code>${esc(r.id)}</code>${busPillHtml(r)}</div>
          <span class="pill ${selectedStatus.cls}">
            ${r.runtimeUp ? `Live on ${esc(r.activeIfname)} (${esc(r.bssid || 'active')})` : esc(selectedStatus.text)}
          </span>
        </div>

        <div class="card-body">
          <div class="tabs">
            <button type="button" class="tab-btn ${activeTab === 'basic' ? 'active' : ''}" data-tab="basic">Basic &amp; Security</button>
            <button type="button" class="tab-btn ${activeTab === 'advanced' ? 'active' : ''}" data-tab="advanced">Advanced Radio</button>
            <button type="button" class="tab-btn ${activeTab === 'extra' ? 'active' : ''}" data-tab="extra">
              Guest &amp; Extra SSIDs${extraActiveCount > 0 ? ` <span class="pill good" style="margin-left:4px; padding:1px 6px; font-size:0.68rem;">${extraActiveCount} ON</span>` : ''}
            </button>
            <button type="button" class="tab-btn ${activeTab === 'qr' ? 'active' : ''}" data-tab="qr">QR Code &amp; Share</button>
          </div>

          ${activeTab === 'extra' ? `
            <div class="banner info" style="margin-bottom:16px;">
              ${icon('hotspot')}
              <div style="flex:1;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                  <strong>Multi-SSID Capacity &amp; Airtime Budget</strong>
                  <span class="mono" style="font-size:0.78rem;">
                    ${radios.map((rad) => `${esc(rad.bandShort)}${rad.busType ? ` (${esc(rad.busType)})` : ''}: <strong>${rad.activeSsidCount ?? (rad.configEnabled ? 1 : 0)}/${Math.min(3, rad.maxApCount || 3)}</strong>`).join(' · ')}
                  </span>
                </div>
                <div class="hint" style="margin-top:3px;">
                  Keeping to <strong>≤ 3 SSIDs per radio</strong> (Primary + Guest + Alt) keeps beacon overhead negligible (~1–2% on 5 GHz; 0% when disabled) while avoiding airtime congestion.
                </div>
              </div>
            </div>

            <div class="grid-2" style="align-items:start;">
              <!-- Isolated Guest Network -->
              <form id="hs-guest-form" class="metric-card" style="padding:16px; display:flex; flex-direction:column; gap:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                  <div>
                    <div style="font-weight:700; font-size:0.98rem;">Isolated Guest Network</div>
                    <div class="hint">Separate subnet (<code>br-guest</code>), own DHCP pool, blocks LAN &amp; router UI/SSH.</div>
                  </div>
                  <span class="pill ${guestSt.cls}">${esc(guestSt.text)}</span>
                </div>

                <label class="switch">
                  <input type="checkbox" name="enabled" ${guest.enabled ? 'checked' : ''}>
                  <span class="switch-track"></span>
                  <span><strong>Enable Isolated Guest Wi-Fi</strong></span>
                </label>

                <div class="field">
                  <label for="hs-guest-ssid">Guest Network Name (SSID)</label>
                  <input id="hs-guest-ssid" name="ssid" type="text" maxlength="32" value="${esc(guest.ssid)}" required>
                </div>

                <div class="form-grid">
                  <div class="field">
                    <label for="hs-guest-enc">Security Mode</label>
                    <select id="hs-guest-enc" name="encryption">
                      ${ENC_OPTIONS.map((o) => `<option value="${o.v}" ${guest.encryption === o.v ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field">
                    <label for="hs-guest-ip">Guest Gateway IP (/24)</label>
                    <input id="hs-guest-ip" name="ip" type="text" value="${esc(guest.ip)}" placeholder="192.168.9.1" required>
                    <div class="hint">DHCP leases .100–.249; must differ from LAN (${esc(snap.localNet.ip)}).</div>
                  </div>
                </div>

                <div class="field">
                  <label for="hs-guest-key">Guest Passphrase</label>
                  <div class="input-row">
                    <input id="hs-guest-key" name="key" type="${showGuestPassword ? 'text' : 'password'}" value="${esc(guest.key)}" autocomplete="off" placeholder="Minimum 8 characters (blank if Open)">
                    <button type="button" class="btn btn-sm" id="hs-guest-toggle-pw">${showGuestPassword ? 'Hide' : 'Show'}</button>
                  </div>
                </div>

                <div class="field">
                  <label>Broadcast Bands</label>
                  <div style="display:flex; flex-wrap:wrap; gap:12px; padding-top:4px;">
                    ${radios.map((rad) => `
                      <label class="check-row">
                        <input type="checkbox" name="bands" value="${esc(rad.id)}" ${guest.bands.includes(rad.id) ? 'checked' : ''}>
                        <span>${esc(rad.bandLabel)} <span class="hint mono">(${esc(rad.id)}${rad.busType ? ` · ${esc(rad.busType)}` : ''}${rad.maxApCount === 1 ? ' · 1 AP max' : ''}${rad.staOnRadio?.enabled ? ' · STA' : ''})</span></span>
                      </label>
                    `).join('')}
                  </div>
                </div>

                <div style="display:flex; flex-direction:column; gap:6px;">
                  <label class="check-row"><input type="checkbox" name="isolate" ${guest.isolate ? 'checked' : ''}> AP Client Isolation (prevent guests from seeing each other)</label>
                  <label class="check-row"><input type="checkbox" name="hidden" ${guest.hidden ? 'checked' : ''}> Hide Guest SSID from broadcast</label>
                </div>

                ${guest.enabled ? `
                  <div style="display:flex; align-items:center; gap:12px; padding:10px; background:var(--surface); border:1px solid var(--border); border-radius:var(--radius-sm);">
                    <div class="qr-box" style="padding:6px; flex-shrink:0;">${renderQrSvg(guestQrText, 108)}</div>
                    <div style="font-size:0.8rem;">
                      <div style="font-weight:700; margin-bottom:2px;">Scan to Join ${esc(guest.ssid)}</div>
                      <div class="hint">Subnet: <code>${esc(guest.ip)}/24</code></div>
                      <div class="hint">DNS &amp; AdGuard: Allowed · LAN &amp; Admin: Blocked</div>
                      ${guest.activeIfnames?.length ? `<div class="hint mono">Live: ${esc(guest.activeIfnames.join(', '))}</div>` : ''}
                    </div>
                  </div>
                ` : ''}

                <div style="margin-top:auto; padding-top:10px; border-top:1px solid var(--border); display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                  ${guest.configured
                    ? `<button type="button" class="btn btn-sm btn-danger" id="hs-guest-remove">Remove Guest</button>`
                    : `<span class="hint">Firewall &amp; DHCP auto-created</span>`}
                  <button type="submit" class="btn btn-primary btn-sm" id="hs-guest-save">Save &amp; Apply Guest</button>
                </div>
              </form>

              <!-- Extra / Spare Alt LAN SSID -->
              <form id="hs-alt-form" class="metric-card" style="padding:16px; display:flex; flex-direction:column; gap:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                  <div>
                    <div style="font-weight:700; font-size:0.98rem;">Extra / Alt LAN SSID</div>
                    <div class="hint">Same LAN (<code>${esc(snap.localNet.ip)}</code>) — great for WPA2-only / IoT gear or a spare band.</div>
                  </div>
                  <span class="pill ${altSt.cls}">${esc(altSt.text)}</span>
                </div>

                <label class="switch">
                  <input type="checkbox" name="enabled" ${alt.enabled ? 'checked' : ''}>
                  <span class="switch-track"></span>
                  <span><strong>Enable Extra / Alt LAN Wi-Fi</strong></span>
                </label>

                <div class="field">
                  <label for="hs-alt-ssid">Alt Network Name (SSID)</label>
                  <input id="hs-alt-ssid" name="ssid" type="text" maxlength="32" value="${esc(alt.ssid)}" required>
                </div>

                <div class="field">
                  <label for="hs-alt-enc">Security Mode</label>
                  <select id="hs-alt-enc" name="encryption">
                    ${ENC_OPTIONS.map((o) => `<option value="${o.v}" ${alt.encryption === o.v ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
                  </select>
                  <div class="hint">WPA2-Personal (PSK) maximizes compatibility with older IoT &amp; travel gadgets.</div>
                </div>

                <div class="field">
                  <label for="hs-alt-key">Alt Passphrase</label>
                  <div class="input-row">
                    <input id="hs-alt-key" name="key" type="${showAltPassword ? 'text' : 'password'}" value="${esc(alt.key)}" autocomplete="off" placeholder="Minimum 8 characters (blank if Open)">
                    <button type="button" class="btn btn-sm" id="hs-alt-toggle-pw">${showAltPassword ? 'Hide' : 'Show'}</button>
                  </div>
                </div>

                <div class="field">
                  <label>Broadcast Bands</label>
                  <div style="display:flex; flex-wrap:wrap; gap:12px; padding-top:4px;">
                    ${radios.map((rad) => `
                      <label class="check-row">
                        <input type="checkbox" name="bands" value="${esc(rad.id)}" ${alt.bands.includes(rad.id) ? 'checked' : ''}>
                        <span>${esc(rad.bandLabel)} <span class="hint mono">(${esc(rad.id)}${rad.busType ? ` · ${esc(rad.busType)}` : ''}${rad.maxApCount === 1 ? ' · 1 AP max' : ''}${rad.staOnRadio?.enabled ? ' · STA' : ''})</span></span>
                      </label>
                    `).join('')}
                  </div>
                </div>

                <div style="display:flex; flex-direction:column; gap:6px;">
                  <label class="check-row"><input type="checkbox" name="isolate" ${alt.isolate ? 'checked' : ''}> AP Client Isolation (block wireless peer-to-peer on this SSID)</label>
                  <label class="check-row"><input type="checkbox" name="hidden" ${alt.hidden ? 'checked' : ''}> Hide Alt SSID from broadcast</label>
                </div>

                ${alt.enabled ? `
                  <div style="display:flex; align-items:center; gap:12px; padding:10px; background:var(--surface); border:1px solid var(--border); border-radius:var(--radius-sm);">
                    <div class="qr-box" style="padding:6px; flex-shrink:0;">${renderQrSvg(altQrText, 108)}</div>
                    <div style="font-size:0.8rem;">
                      <div style="font-weight:700; margin-bottom:2px;">Scan to Join ${esc(alt.ssid)}</div>
                      <div class="hint">Network: Main LAN (<code>br-lan</code>)</div>
                      <div class="hint">Shares LAN DHCP, mDNS, &amp; local devices</div>
                      ${alt.activeIfnames?.length ? `<div class="hint mono">Live: ${esc(alt.activeIfnames.join(', '))}</div>` : ''}
                    </div>
                  </div>
                ` : ''}

                <div style="margin-top:auto; padding-top:10px; border-top:1px solid var(--border); display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                  ${alt.configured
                    ? `<button type="button" class="btn btn-sm btn-danger" id="hs-alt-remove">Remove Alt SSID</button>`
                    : `<span class="hint">Bridged onto main LAN</span>`}
                  <button type="submit" class="btn btn-primary btn-sm" id="hs-alt-save">Save &amp; Apply Alt SSID</button>
                </div>
              </form>
            </div>
          ` : `
          <form id="hotspot-form">
            <div style="display:${activeTab === 'basic' ? 'block' : 'none'}">
              <div class="field" style="margin-bottom:16px;">
                <label class="switch">
                  <input type="checkbox" name="enabled" ${r.configEnabled ? 'checked' : ''}>
                  <span class="switch-track"></span>
                  <span><strong>Enable ${esc(r.bandLabel)} Access Point</strong> (updates both <code>${esc(r.id)}</code> and <code>${esc(r.ifaceId || 'default_' + r.id)}</code>)</span>
                </label>
              </div>

              <div class="form-grid">
                ${(r.supportedBands?.length || 0) > 1 ? `
                  <div class="field">
                    <label for="hs-band">Operating Band</label>
                    <select id="hs-band" name="band">
                      ${r.supportedBands.map((b) => `<option value="${esc(b)}" ${r.band === b ? 'selected' : ''}>${esc(BAND_LABELS[b] || `${b} GHz`)}</option>`).join('')}
                    </select>
                    <div class="hint">This radio supports multiple bands (one active at a time).</div>
                  </div>
                ` : ''}
                <div class="field">
                  <label for="hs-ssid">Network Name (SSID)</label>
                  <input id="hs-ssid" name="ssid" type="text" maxlength="32" value="${esc(r.ssid)}" required>
                </div>
                <div class="field">
                  <label for="hs-enc">Security Mode</label>
                  <select id="hs-enc" name="encryption">
                    ${encOptionsForBand(r.band).map((o) => `<option value="${o.v}" ${r.encryption === o.v ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="hs-key">Wi-Fi Passphrase</label>
                  <div class="input-row">
                    <input id="hs-key" name="key" type="${showPassword ? 'text' : 'password'}" value="${esc(r.key)}" autocomplete="off" placeholder="Minimum 8 characters">
                    <button type="button" class="btn btn-sm" id="hs-toggle-pw">${showPassword ? 'Hide' : 'Show'}</button>
                  </div>
                </div>
                <div class="field">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                    <label for="hs-ch">Channel</label>
                    ${surveyCache[r.id]?.recommended && !surveyCache[r.id]?.staLockedChannel
                      ? `<span class="hint" style="color:var(--good); font-weight:600;">Recommended: Ch ${surveyCache[r.id].recommended.channel}</span>`
                      : ''}
                  </div>
                  <div class="input-row">
                    <select id="hs-ch" name="channel">
                      ${channelsForBand(r.band, pendingChannelPick[r.id] || r.channel).map((ch) => {
                        const effectiveCh = pendingChannelPick[r.id] || r.channel;
                        const sv = surveyCache[r.id]?.channels?.find((x) => String(x.channel) === String(ch));
                        const recCh = surveyCache[r.id]?.recommended?.channel;
                        const extra = sv
                          ? ` — ${sv.busyPct != null ? `avg ${Math.round(sv.busyPct)}%` : `score ${sv.score}`}${sv.peakBusyPct != null && sv.peakBusyPct > (sv.busyPct ?? 0) + 4 ? `/pk ${Math.round(sv.peakBusyPct)}%` : ''}, ${sv.apCount} AP${sv.apCount === 1 ? '' : 's'}${recCh === sv.channel ? ' ★ Best' : ''}`
                          : channelRegulatoryNote(r.band, ch);
                        return `<option value="${esc(ch)}" ${String(effectiveCh) === String(ch) ? 'selected' : ''}>${ch === 'auto' ? 'Auto' : `Channel ${ch}${extra}`}</option>`;
                      }).join('')}
                    </select>
                    <button type="button" class="btn btn-sm" id="hs-ch-survey-btn" data-survey-radio="${esc(r.id)}" title="Run 3-sweep channel utilization survey on ${esc(r.bandLabel)}" ${surveyActive[r.id] || !(r.activeIfname || r.staIfname) ? 'disabled' : ''}>
                      ${surveyActive[r.id] ? `${surveyActive[r.id].activeSweep || 1}/${surveyActive[r.id].totalSweeps || SURVEY_SWEEPS}` : 'Survey'}
                    </button>
                  </div>
                </div>
                <div class="field">
                  <label for="hs-ht">Wi-Fi Standard &amp; Channel Width (HE / VHT / HT)</label>
                  <select id="hs-ht" name="htmode">
                    ${htmodesForBand(r.band, r.htmode, r.supportedHtmodes).map((m) => `<option value="${esc(m)}" ${r.htmode === m ? 'selected' : ''}>${esc(htmodeOptionLabel(m, !r.supportedHtmodes?.length || r.supportedHtmodes.some((x) => String(x).startsWith('HE')), r.band))}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="hs-country">Country Code (Regulatory Domain)</label>
                  <input id="hs-country" name="country" type="text" maxlength="2" value="${esc(r.country === '00' ? '' : r.country)}" placeholder="e.g. US, GB, DE, JP">
                  <div class="hint">Set your current country so legal 5 GHz, 6 GHz &amp; 160 MHz channels unlock properly.</div>
                </div>
              </div>

              <div id="hs-mode-info" style="margin-top:10px;">
                ${renderModeGuidanceHtml(r.band, r.htmode, pendingChannelPick[r.id] || r.channel, r.supportedHtmodes, r.band6NoIr)}
              </div>

              ${r.supports6g ? `
                <div class="metric-card" style="margin-top:12px; padding:12px 14px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                    <div style="flex:1; min-width:220px;">
                      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <strong>Wi-Fi 6E / 6 GHz Regulatory Unlock (Clear <code>NO-IR</code>)</strong>
                        <span class="pill ${snap.regdb6g?.unlocked ? 'good' : 'warn'}">
                          ${snap.regdb6g?.unlocked ? '6 GHz Unlocked' : 'Blocked by NO-IR'}
                        </span>
                        ${snap.regdb6g?.persist_enabled ? `<span class="pill accent">Survives Reboots &amp; Updates</span>` : ''}
                      </div>
                      <div class="hint" style="margin-top:4px;">
                        Upstream Linux <code>wireless-regdb</code> marks US 6 GHz channels as <code>NO-IR</code> (passive-only), blocking non-Intel Wi-Fi 6E/7 cards (MT7922 / MT7925) from starting a 6 GHz AP or connecting on 6 GHz.
                        This patches only the <code>NO-IR</code> bit on 6 GHz while keeping <code>NO-OUTDOOR</code> and stock power limits intact, backed up at <code>/etc/pocket-ap/regulatory.db.orig</code>. Indoor use only; verify local regulations.
                      </div>
                    </div>
                    <div style="display:flex; gap:8px; flex-shrink:0;">
                      ${snap.regdb6g?.unlocked ? `
                        <button type="button" class="btn btn-sm" id="hs-6g-regdb-toggle" data-enable="0">Restore Original regdb</button>
                      ` : `
                        <button type="button" class="btn btn-sm btn-primary" id="hs-6g-regdb-toggle" data-enable="1">Enable 6 GHz Unlock</button>
                      `}
                    </div>
                  </div>
                </div>
              ` : ''}

              <details class="mode-guide-details" style="margin-top:10px;">
                <summary>What do HE, VHT, HT &amp; Channel Widths (20–160 MHz) mean?</summary>
                <div class="mode-guide-body">
                  <div class="mode-guide-grid">
                    <div>
                      <strong>HE (High Efficiency · Wi-Fi 6 / 802.11ax)</strong>
                      <p class="hint">Best choice for GL-MT3000. Supports OFDMA, 1024-QAM, lower latency, and better phone battery life — while remaining 100% backward-compatible with older Wi-Fi 5/4 devices.</p>
                    </div>
                    <div>
                      <strong>VHT (Very High Throughput · Wi-Fi 5 / 802.11ac)</strong>
                      <p class="hint">5 GHz legacy standard (256-QAM). Only needed if an older Wi-Fi 5 client has driver bugs with Wi-Fi 6 (HE) beacons.</p>
                    </div>
                    <div>
                      <strong>HT (High Throughput · Wi-Fi 4 / 802.11n)</strong>
                      <p class="hint">Older 2.4 GHz / 5 GHz standard (20/40 MHz max). Use only for very old IoT devices if needed.</p>
                    </div>
                    <div>
                      <strong>Channel Widths &amp; 160 MHz DFS Rules</strong>
                      <p class="hint">Wider channels double peak speed (<code>20→40→80→160 MHz</code>), but occupy more spectrum. In US/FCC 5 GHz, <strong>HE160</strong> only works on <strong>Ch 36–64</strong> or <strong>Ch 100–128</strong> (never Ch 149–165) and requires a mandatory <strong>60-second DFS radar check</strong> before the AP comes online.</p>
                    </div>
                  </div>
                </div>
              </details>
            </div>

            <div style="display:${activeTab === 'advanced' ? 'block' : 'none'}">
              <div class="form-grid">
                <div class="field">
                  <label for="hs-tx">Transmit Power (dBm)</label>
                  <input id="hs-tx" name="txpower" type="number" min="1" max="30" value="${esc(r.txpower)}" placeholder="Leave blank for driver max${r.liveTxpower != null ? ` (${r.liveTxpower} dBm)` : ''}">
                </div>
                <div class="field">
                  <label>Wireless Features</label>
                  <div style="display:flex; flex-direction:column; gap:8px; padding-top:4px;">
                    <label class="check-row"><input type="checkbox" name="hidden" ${r.hidden ? 'checked' : ''}> Hide SSID from broadcast</label>
                    <label class="check-row"><input type="checkbox" name="isolate" ${r.isolate ? 'checked' : ''}> AP Client Isolation (block client-to-client traffic)</label>
                    <label class="check-row"><input type="checkbox" name="wmm" ${r.wmm ? 'checked' : ''}> WMM (Wi-Fi Multimedia / QoS)</label>
                    <label class="check-row"><input type="checkbox" name="roaming" ${r.roaming ? 'checked' : ''}> 802.11r Fast Transition Roaming</label>
                  </div>
                </div>
              </div>

              <div style="margin-top:16px; padding-top:14px; border-top:1px solid var(--border); display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:14px;">
                <div class="metric-card">
                  <div style="font-weight:700; margin-bottom:6px;">Bridged AP Mode</div>
                  <p class="hint" style="margin-bottom:10px;">
                    In <strong>Routed Travel Mode</strong> (default), Pocket-AP runs its own NAT firewall &amp; DHCP server. Enable <strong>Bridged AP</strong> only when plugging LAN into an existing trusted network.
                  </p>
                  <label class="switch">
                    <input type="checkbox" id="hs-bridged-toggle" ${snap.hotspotSummary.bridgedAp ? 'checked' : ''}>
                    <span class="switch-track"></span>
                    <span><strong>Bridged AP: ${snap.hotspotSummary.bridgedAp ? 'Enabled' : 'Disabled (Routed)'}</strong></span>
                  </label>
                </div>

                ${radios.length > 1 ? `
                  <div class="metric-card">
                    <div style="font-weight:700; margin-bottom:6px;">Sync Dual-Band Travel SSID</div>
                    <p class="hint" style="margin-bottom:10px;">
                      Copy <strong>${esc(r.ssid || 'this radio')}</strong>’s SSID, passphrase, encryption, and power state to all other radios so devices seamlessly roam between 2.4 GHz and 5 GHz.
                    </p>
                    <button type="button" class="btn btn-sm" id="hs-mirror-bands">Mirror ${esc(r.bandShort)} Settings to All Bands</button>
                  </div>
                ` : ''}
              </div>
            </div>

            <div style="display:${activeTab === 'qr' ? 'block' : 'none'}">
              <div style="display:flex; flex-wrap:wrap; gap:20px; align-items:center;">
                <div class="qr-box">${renderQrSvg(qrText, 180)}</div>
                <div>
                  <h3 style="margin-bottom:6px;">Scan to Join ${esc(r.ssid || 'Hotspot')}</h3>
                  <p style="color:var(--text-muted); font-size:0.86rem;">
                    Point your phone or tablet camera at this code to connect directly to the ${esc(r.bandLabel)} travel hotspot.
                  </p>
                  <div class="kv-box" style="max-width:340px;">
                    <div class="kv-row"><span class="kv-k">SSID</span><span class="kv-v">${esc(r.ssid || '—')}</span></div>
                    <div class="kv-row"><span class="kv-k">Security</span><span class="kv-v">${esc(r.encryption)}</span></div>
                    <div class="kv-row"><span class="kv-k">Band</span><span class="kv-v">${esc(r.bandLabel)}</span></div>
                  </div>
                </div>
              </div>
            </div>

            ${activeTab !== 'qr' ? `
              <div style="margin-top:18px; padding-top:14px; border-top:1px solid var(--border); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                <span class="hint">Changes apply with OpenWrt's 90-second auto-rollback safety timer.</span>
                <button type="submit" class="btn btn-primary" id="hs-save">Save & Apply Settings</button>
              </div>
            ` : ''}
          </form>
          `}
        </div>
      </div>
    `;

    // Radio selector cards
    container.querySelectorAll('[data-select-radio]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-toggle-radio], [data-resync-radio]')) return;
        selectedRadioId = card.dataset.selectRadio;
        this.render(container, state, { refresh });
      });
    });

    // Resync AP+STA buttons
    container.querySelectorAll('[data-resync-radio]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const radioId = btn.dataset.resyncRadio;
        btn.disabled = true;
        const orig = btn.textContent;
        btn.textContent = 'Syncing…';
        try {
          const res = await syncApSta(radioId, { force: true });
          const msg = res?.action === 'reconciled_uci'
            ? `Synced ${radioId} channel & width to match upstream Wi-Fi Client.`
            : res?.action === 'nudged'
              ? `Recovered ${radioId} Hotspot AP link via hostapd resync.`
              : res?.action === 'restarted_radio'
                ? `Restarted ${radioId} to recover AP+STA link.`
                : `${radioId} AP+STA already in sync.`;
          pushToast(msg, 'good', 5000);
          setTimeout(refresh, 2200);
        } catch (err) {
          pushToast(`AP+STA resync failed: ${err.message}`, 'crit');
          btn.disabled = false;
          btn.textContent = orig;
        }
      });
    });

    // Quick Start / Stop AP buttons
    container.querySelectorAll('[data-toggle-radio]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const target = radios.find((x) => x.id === btn.dataset.toggleRadio);
        if (!target) return;
        const enable = btn.dataset.enable === '1';
        btn.disabled = true;
        btn.textContent = enable ? 'Starting…' : 'Stopping…';
        try {
          const info = await toggleRadioPower(target, enable);
          if (info?.disabledStaleSta?.length) {
            const names = info.disabledStaleSta.map((x) => x.ssid).join(', ');
            pushToast(`Auto-disabled disconnected Wi-Fi Client (${names}) since wired WAN is active so ${target.bandLabel} AP can broadcast.`, 'info', 6500);
          } else if (info?.keptRadioForSta) {
            pushToast(`Stopped ${target.bandLabel} AP (kept ${target.id} active for Wi-Fi Client).`, 'info', 5500);
          } else if (info?.adjustedChannel || info?.adjustedHtmode) {
            const bits = [
              info.adjustedChannel ? `Ch ${info.adjustedChannel}` : '',
              info.adjustedHtmode ? info.adjustedHtmode : ''
            ].filter(Boolean).join(' • ');
            pushToast(`Aligned ${target.id} (${bits}) to match active Wi-Fi Client.`, 'info', 6000);
          }
          openRollback(`${enable ? 'Enable' : 'Disable'} ${target.bandLabel} Hotspot (${target.id})`, 90);
          setTimeout(refresh, 2200);
        } catch (err) {
          pushToast(`Failed to toggle ${target.id}: ${err.message}`, 'crit');
          btn.disabled = false;
        }
      });
    });

    // Tabs
    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        this.render(container, state, { refresh });
      });
    });

    // Show/hide password
    container.querySelector('#hs-toggle-pw')?.addEventListener('click', () => {
      showPassword = !showPassword;
      const input = container.querySelector('#hs-key');
      const btn = container.querySelector('#hs-toggle-pw');
      if (input) input.type = showPassword ? 'text' : 'password';
      if (btn) btn.textContent = showPassword ? 'Hide' : 'Show';
    });

    container.querySelector('#hs-guest-toggle-pw')?.addEventListener('click', () => {
      showGuestPassword = !showGuestPassword;
      const input = container.querySelector('#hs-guest-key');
      const btn = container.querySelector('#hs-guest-toggle-pw');
      if (input) input.type = showGuestPassword ? 'text' : 'password';
      if (btn) btn.textContent = showGuestPassword ? 'Hide' : 'Show';
    });

    container.querySelector('#hs-alt-toggle-pw')?.addEventListener('click', () => {
      showAltPassword = !showAltPassword;
      const input = container.querySelector('#hs-alt-key');
      const btn = container.querySelector('#hs-alt-toggle-pw');
      if (input) input.type = showAltPassword ? 'text' : 'password';
      if (btn) btn.textContent = showAltPassword ? 'Hide' : 'Show';
    });

    // Guest Network Save & Remove
    container.querySelector('#hs-guest-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      const btn = container.querySelector('#hs-guest-save');
      btn.disabled = true;
      btn.textContent = 'Applying…';
      try {
        const bands = [...f.querySelectorAll('input[name="bands"]:checked')].map((el) => el.value);
        const res = await saveGuestNetwork(radios, {
          enabled: f.enabled.checked,
          ssid: f.ssid.value,
          encryption: f.encryption.value,
          key: f.key.value,
          ip: f.ip.value,
          bands,
          isolate: f.isolate.checked,
          hidden: f.hidden.checked
        });
        if (res?.disabledStaleSta?.length) {
          const names = res.disabledStaleSta.map((x) => `${x.ssid} (${x.bandLabel})`).join(', ');
          pushToast(`Auto-disabled disconnected Wi-Fi Client ${names} since wired WAN is active.`, 'info', 6500);
        }
        openRollback(
          res.enabled ? `Enable Isolated Guest Network (${f.ssid.value.trim()})` : 'Disable Isolated Guest Network',
          90
        );
        setTimeout(refresh, 2400);
      } catch (err) {
        pushToast(err.message || 'Failed to save Guest network.', 'crit');
        btn.disabled = false;
        btn.textContent = 'Save & Apply Guest';
      }
    });

    container.querySelector('#hs-guest-remove')?.addEventListener('click', async (e) => {
      if (!confirm('Remove the Guest Wi-Fi SSID, br-guest subnet, DHCP pool, and Guest firewall rules?')) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Removing…';
      try {
        await removeGuestNetwork(radios);
        openRollback('Remove Isolated Guest Network', 90);
        setTimeout(refresh, 2400);
      } catch (err) {
        pushToast(err.message || 'Failed to remove Guest network.', 'crit');
        btn.disabled = false;
        btn.textContent = 'Remove Guest';
      }
    });

    // Extra / Alt LAN SSID Save & Remove
    container.querySelector('#hs-alt-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      const btn = container.querySelector('#hs-alt-save');
      btn.disabled = true;
      btn.textContent = 'Applying…';
      try {
        const bands = [...f.querySelectorAll('input[name="bands"]:checked')].map((el) => el.value);
        const res = await saveAltSsid(radios, {
          enabled: f.enabled.checked,
          ssid: f.ssid.value,
          encryption: f.encryption.value,
          key: f.key.value,
          bands,
          isolate: f.isolate.checked,
          hidden: f.hidden.checked
        });
        if (res?.disabledStaleSta?.length) {
          const names = res.disabledStaleSta.map((x) => `${x.ssid} (${x.bandLabel})`).join(', ');
          pushToast(`Auto-disabled disconnected Wi-Fi Client ${names} since wired WAN is active.`, 'info', 6500);
        }
        openRollback(
          res.enabled ? `Enable Alt LAN SSID (${f.ssid.value.trim()})` : 'Disable Alt LAN SSID',
          90
        );
        setTimeout(refresh, 2400);
      } catch (err) {
        pushToast(err.message || 'Failed to save Alt SSID.', 'crit');
        btn.disabled = false;
        btn.textContent = 'Save & Apply Alt SSID';
      }
    });

    container.querySelector('#hs-alt-remove')?.addEventListener('click', async (e) => {
      if (!confirm('Remove the Extra / Alt LAN SSID?')) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Removing…';
      try {
        await removeAltSsid(radios);
        openRollback('Remove Extra / Alt LAN SSID', 90);
        setTimeout(refresh, 2400);
      } catch (err) {
        pushToast(err.message || 'Failed to remove Alt SSID.', 'crit');
        btn.disabled = false;
        btn.textContent = 'Remove Alt SSID';
      }
    });

    // Bridged AP toggle & Dual-Band Mirror
    container.querySelector('#hs-bridged-toggle')?.addEventListener('change', async (e) => {
      const enable = e.currentTarget.checked;
      try {
        await setBridgedApMode(enable);
        openRollback(enable ? 'Enable Bridged AP mode' : 'Restore Routed Travel AP mode', 90);
        setTimeout(refresh, 2000);
      } catch (err) {
        pushToast(err.message, 'crit');
        e.currentTarget.checked = !enable;
      }
    });

    container.querySelector('#hs-mirror-bands')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Mirroring…';
      try {
        const res = await mirrorDualBandHotspot(r, radios);
        const disabledList = res?.disabledStaleSta || [];
        if (disabledList.length) {
          const names = disabledList.map((x) => `${x.ssid} (${x.bandLabel})`).join(', ');
          pushToast(`Auto-disabled disconnected Wi-Fi Client ${names} so all mirrored AP bands can broadcast.`, 'info', 7000);
        }
        if (res?.skipped6gNoIr?.length) {
          pushToast(`Skipped 6 GHz (${res.skipped6gNoIr.join(', ')}) because regulatory NO-IR is active — enable 6 GHz Unlock first.`, 'warn', 7000);
        }
        openRollback(`Mirror ${r.ssid} across all Wi-Fi bands`, 90);
        setTimeout(refresh, 2000);
      } catch (err) {
        pushToast(err.message, 'crit');
        btn.disabled = false;
        btn.textContent = `Mirror ${r.bandShort} Settings to All Bands`;
      }
    });

    container.querySelector('#btn-hs-disable-stale-sta')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const secId = btn.dataset.staSec;
      const ssid = btn.dataset.staSsid || 'Wi-Fi Client';
      btn.disabled = true;
      btn.textContent = 'Disabling…';
      try {
        await disconnectWifiRepeater(secId, false);
        openRollback(`Disable disconnected Wi-Fi Client (${ssid})`, 90);
        setTimeout(refresh, 2000);
      } catch (err) {
        pushToast(err.message || 'Failed to disable Wi-Fi Client.', 'crit');
        btn.disabled = false;
        btn.textContent = 'Disable Wi-Fi Client';
      }
    });

    // 6 GHz Regulatory Unlock (NO-IR) toggle
    container.querySelector('#hs-6g-regdb-toggle')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const enable = btn.dataset.enable === '1';
      const countryVal = (container.querySelector('#hs-country')?.value || r.country || 'US').trim().toUpperCase() || 'US';
      btn.disabled = true;
      btn.textContent = enable ? 'Unlocking 6 GHz…' : 'Restoring…';
      try {
        const res = await set6gRegdbUnlock(enable, countryVal);
        if (!res?.ok) throw new Error(res?.error || 'Failed to update regulatory.db');
        pushToast(
          enable
            ? `6 GHz unlocked for ${res.country || countryVal} (NO-IR cleared live; persisted across reboots). You can now select 6 GHz & Save.`
            : `Restored original OpenWrt regulatory.db for ${res.country || countryVal}.`,
          enable ? 'good' : 'info',
          6000
        );
        refresh();
      } catch (err) {
        pushToast(`6 GHz regulatory update failed: ${err.message}`, 'crit');
        btn.disabled = false;
        btn.textContent = enable ? 'Enable 6 GHz Unlock' : 'Restore Original regdb';
      }
    });

    // Live HE/VHT/HT, Band Switch & 160 MHz DFS guidance updater
    const currentBandVal = () => container.querySelector('#hs-band')?.value || r.band;
    const syncModeGuidance = () => {
      const box = container.querySelector('#hs-mode-info');
      const chEl = container.querySelector('#hs-ch');
      const htEl = container.querySelector('#hs-ht');
      if (!box || !chEl || !htEl) return;
      box.innerHTML = renderModeGuidanceHtml(currentBandVal(), htEl.value, chEl.value, r.supportedHtmodes, r.band6NoIr);
      box.querySelector('#hs-fix-160-ch')?.addEventListener('click', () => {
        chEl.value = '36';
        pendingChannelPick[r.id] = '36';
        syncModeGuidance();
        pushToast('Switched Channel to 36 (supports HE160 with 60s DFS check). Click Save & Apply.', 'info', 5000);
      });
    };

    // Dynamically update Security, Channel, and Width options when switching Operating Band on a multi-band radio
    container.querySelector('#hs-band')?.addEventListener('change', () => {
      const b = currentBandVal();
      const encEl = container.querySelector('#hs-enc');
      const chEl = container.querySelector('#hs-ch');
      const htEl = container.querySelector('#hs-ht');
      const supportsHe = !r.supportedHtmodes?.length || r.supportedHtmodes.some((x) => String(x).startsWith('HE'));
      if (encEl) {
        const opts = encOptionsForBand(b);
        const keep = opts.some((o) => o.v === encEl.value) ? encEl.value : opts[0].v;
        encEl.innerHTML = opts.map((o) => `<option value="${o.v}" ${keep === o.v ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
      }
      if (chEl) {
        const defCh = b === '6' ? '37' : b === '5' ? '36' : 'auto';
        const chs = channelsForBand(b, defCh);
        chEl.innerHTML = chs.map((ch) => `<option value="${esc(ch)}" ${String(defCh) === String(ch) ? 'selected' : ''}>${ch === 'auto' ? 'Auto' : `Channel ${ch}${channelRegulatoryNote(b, ch)}`}</option>`).join('');
      }
      if (htEl) {
        const modes = htmodesForBand(b, null, r.supportedHtmodes);
        const defHt = b === '6'
          ? (modes.includes('HE160') ? 'HE160' : modes[0])
          : b === '5'
            ? (modes.includes('HE80') ? 'HE80' : modes.includes('VHT80') ? 'VHT80' : modes[0])
            : (modes.includes('HE20') ? 'HE20' : 'HT20');
        htEl.innerHTML = modes.map((m) => `<option value="${esc(m)}" ${defHt === m ? 'selected' : ''}>${esc(htmodeOptionLabel(m, supportsHe, b))}</option>`).join('');
      }
      syncModeGuidance();
    });

    container.querySelector('#hs-ht')?.addEventListener('change', syncModeGuidance);
    container.querySelector('#hs-ch')?.addEventListener('change', syncModeGuidance);
    syncModeGuidance();

    // Form submit
    container.querySelector('#hotspot-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      const btn = container.querySelector('#hs-save');
      btn.disabled = true;
      btn.textContent = 'Applying…';
      try {
        const info = await saveHotspotRadio(r, {
          enabled: f.enabled.checked,
          band: f.band ? f.band.value : r.band,
          ssid: f.ssid.value,
          encryption: f.encryption.value,
          key: f.key.value,
          channel: f.channel.value,
          htmode: f.htmode.value,
          country: f.country.value,
          txpower: f.txpower.value,
          hidden: f.hidden.checked,
          isolate: f.isolate.checked,
          wmm: f.wmm.checked,
          roaming: f.roaming.checked
        });
        delete pendingChannelPick[r.id];
        if (info?.disabledStaleSta?.length) {
          const names = info.disabledStaleSta.map((x) => x.ssid).join(', ');
          pushToast(`Auto-disabled disconnected Wi-Fi Client (${names}) since wired WAN is active so ${r.bandLabel} AP can broadcast.`, 'info', 6500);
        } else if (info?.keptRadioForSta) {
          pushToast(`Disabled ${r.bandLabel} AP while keeping ${r.id} up for Wi-Fi Client.`, 'info', 5500);
        } else if (info?.adjustedFor160) {
          pushToast(`Switched ${r.id} to Channel ${info.adjustedChannel} for 160 MHz (US/FCC Ch 149–165 max out at 80 MHz).`, 'info', 7000);
        } else if (info?.adjustedChannel || info?.adjustedHtmode) {
          const bits = [
            info.adjustedChannel ? `Ch ${info.adjustedChannel}` : '',
            info.adjustedHtmode ? info.adjustedHtmode : ''
          ].filter(Boolean).join(' • ');
          pushToast(`Auto-synced ${r.id} (${bits}) for same-radio AP+STA stability.`, 'info', 6000);
        }
        if (info?.needsDfsCac) {
          pushToast('DFS radar check running (~60s). 5 GHz Wi-Fi will briefly go offline before reconnecting — rollback extended to 180s.', 'warn', 9000);
        }
        openRollback(`Update ${r.bandLabel} Hotspot (${r.id})`, info?.rollbackSec || 90);
        setTimeout(refresh, info?.needsDfsCac ? 4000 : 2200);
      } catch (err) {
        pushToast(err.message || 'Failed to save hotspot configuration.', 'crit');
        btn.disabled = false;
        btn.textContent = 'Save & Apply Settings';
      }
    });
    // ---- 15-Second Channel Utilization Survey Handlers (On Demand) ----
    const updateSurveyGridUi = () => {
      if (!container.isConnected) return;
      const curR = radios.find((x) => x.id === selectedRadioId) || radios[0];
      const gridEl = container.querySelector('#hs-survey-grid');
      if (gridEl) {
        gridEl.innerHTML = radios.map((rad) => renderRadioSurveyPanel(rad)).join('');
        bindSurveyButtons();
      }
      // Enrich Channel <select> options for the selected radio without disturbing other form fields
      const chSel = container.querySelector('#hs-ch');
      if (chSel && surveyCache[curR.id]) {
        const curVal = chSel.value;
        const recCh = surveyCache[curR.id]?.recommended?.channel;
        chSel.innerHTML = channelsForBand(curR.band, curVal).map((ch) => {
          const sv = surveyCache[curR.id]?.channels?.find((x) => String(x.channel) === String(ch));
          const extra = sv
            ? ` — ${sv.busyPct != null ? `avg ${Math.round(sv.busyPct)}%` : `score ${sv.score}`}${sv.peakBusyPct != null && sv.peakBusyPct > (sv.busyPct ?? 0) + 4 ? `/pk ${Math.round(sv.peakBusyPct)}%` : ''}, ${sv.apCount} AP${sv.apCount === 1 ? '' : 's'}${recCh === sv.channel ? ' ★ Best' : ''}`
            : channelRegulatoryNote(curR.band, ch);
          return `<option value="${esc(ch)}" ${String(curVal) === String(ch) ? 'selected' : ''}>${ch === 'auto' ? 'Auto' : `Channel ${ch}${extra}`}</option>`;
        }).join('');
      }
      const inlineBtn = container.querySelector('#hs-ch-survey-btn');
      if (inlineBtn) {
        inlineBtn.disabled = !!surveyActive[curR.id] || !(curR.activeIfname || curR.staIfname);
        inlineBtn.textContent = surveyActive[curR.id]
          ? `${surveyActive[curR.id].activeSweep || 1}/${surveyActive[curR.id].totalSweeps || SURVEY_SWEEPS}`
          : 'Survey';
      }
    };

    const runSurvey = async (rad) => {
      if (!rad || surveyActive[rad.id]) return;
      if (!(rad.activeIfname || rad.staIfname)) return;
      const runState = { cancelled: false, pass: 0, activeSweep: 1, totalSweeps: SURVEY_SWEEPS, progressPct: 10 };
      surveyActive[rad.id] = runState;
      delete surveyError[rad.id];
      updateSurveyGridUi();
      try {
        const result = await surveyRadioChannels(rad, {
          sweeps: SURVEY_SWEEPS,
          isCancelled: () => runState.cancelled,
          onProgress: (partial, meta) => {
            if (partial) surveyCache[rad.id] = partial;
            runState.pass = meta.pass;
            runState.activeSweep = meta.activeSweep || runState.activeSweep;
            runState.totalSweeps = meta.totalSweeps || SURVEY_SWEEPS;
            runState.progressPct = meta.progressPct;
            updateSurveyGridUi();
          }
        });
        surveyCache[rad.id] = result;
        if (result.recommended && !runState.cancelled) {
          pushToast(
            `${rad.bandLabel} 3-sweep survey complete (${result.passes} sweeps, ${result.totalAps} APs): cleanest is Ch ${result.recommended.channel}${result.recommended.busyPct != null ? ` (avg ${Math.round(result.recommended.busyPct)}% busy)` : ''}.`,
            'good',
            5000
          );
        }
      } catch (err) {
        surveyError[rad.id] = err.message || 'Channel survey failed.';
        pushToast(`${rad.bandLabel} survey failed: ${err.message}`, 'crit');
      } finally {
        delete surveyActive[rad.id];
        updateSurveyGridUi();
      }
    };

    const bindSurveyButtons = () => {
      container.querySelectorAll('[data-survey-radio]').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const target = radios.find((x) => x.id === btn.dataset.surveyRadio);
          if (target) runSurvey(target);
        };
      });
      container.querySelectorAll('[data-stop-survey]').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const st = surveyActive[btn.dataset.stopSurvey];
          if (st) st.cancelled = true;
        };
      });
      container.querySelectorAll('[data-pick-ch]').forEach((btn) => {
        btn.onclick = () => {
          const ch = btn.dataset.pickCh;
          const radioId = btn.dataset.pickRadio;
          const target = radios.find((x) => x.id === radioId);
          if (!target) return;
          pendingChannelPick[radioId] = String(ch);
          if (selectedRadioId !== radioId || activeTab !== 'basic') {
            selectedRadioId = radioId;
            activeTab = 'basic';
            this.render(container, state, { refresh });
          } else {
            const chSel = container.querySelector('#hs-ch');
            if (chSel) {
              if (![...chSel.options].some((o) => o.value === String(ch))) {
                const opt = document.createElement('option');
                opt.value = String(ch);
                opt.textContent = `Channel ${ch}`;
                chSel.appendChild(opt);
              }
              chSel.value = String(ch);
            }
            syncModeGuidance();
            updateSurveyGridUi();
          }
          pushToast(`Selected Channel ${ch} for ${target.bandLabel} — click Save & Apply Settings to switch.`, 'info', 4000);
          container.querySelector('#hs-ch')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
      });
    };

    bindSurveyButtons();

    container.querySelector('#hs-survey-all')?.addEventListener('click', () => {
      for (const rad of radios) {
        if (rad.activeIfname || rad.staIfname) runSurvey(rad);
      }
    });
  },

  // Do not clobber form inputs during 5s background polling!
  onUpdate() {}
};
