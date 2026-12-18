// Client Survey View — Passive 802.11 survey of clients associated to nearby open networks.
// Selectable bands preserve active Wi-Fi connections; supports Single Sweep & Continuous modes
// with sorting by Network (SSID) and Last Heard.

import { esc, icon, renderSignalBars } from '../utils/dom.js';
import {
  fetchClientSurveyStatus, startClientSurvey, stopClientSurvey, clearClientSurvey
} from '../api/openwrt.js';
import { pushToast } from '../state/store.js';

let selectedBands = null;      // Set<string> of radioIds; null until initialized from snapshot
let surveyMode = 'single';     // 'single' | 'continuous'
let sweepDuration = 15;        // seconds for single sweep
let sortBy = 'last_seen';      // 'last_seen' | 'network' | 'signal' | 'frames' | 'mac'
let sortDir = 'desc';          // 'asc' | 'desc'
let filterSsid = '__all__';    // '__all__' or specific SSID
let searchQuery = '';
let surveyData = null;
let busyAction = false;
let pollTimer = null;
let mountRoot = null;
let latestSnap = null;

function fmtRelativeTime(unixSec, refSec) {
  if (!unixSec) return '—';
  const diff = Math.max(0, Math.round((refSec || Math.floor(Date.now() / 1000)) - unixSec));
  if (diff <= 2) return 'Just now';
  if (diff < 60) return `${diff}s ago`;
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  if (m < 60) return s ? `${m}m ${s}s ago` : `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m ago`;
}

function fmtClock(unixSec) {
  if (!unixSec) return '';
  return new Date(unixSec * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function bandShortLabel(band) {
  if (band === '5') return '5 GHz';
  if (band === '6') return '6 GHz';
  return '2.4 GHz';
}

function ensureDefaultBands(radios) {
  if (selectedBands instanceof Set) {
    // Drop any radio IDs that no longer exist
    const valid = new Set(radios.map((r) => r.id));
    for (const id of [...selectedBands]) {
      if (!valid.has(id)) selectedBands.delete(id);
    }
    return;
  }
  selectedBands = new Set();
  // By default, pick radios NOT hosting an active Hotspot AP so user's Wi-Fi connection stays untouched
  for (const r of radios) {
    if (!r.runtimeUp) selectedBands.add(r.id);
  }
  if (selectedBands.size === 0 && radios.length > 0) {
    selectedBands.add(radios[0].id);
  }
}

function sortClients(list) {
  const dir = sortDir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    if (sortBy === 'network') {
      const na = String(a.ssid || '').toLowerCase();
      const nb = String(b.ssid || '').toLowerCase();
      const cmp = na.localeCompare(nb);
      if (cmp !== 0) return cmp * dir;
      // Within same network, always show most recently heard first
      return (b.last_seen || 0) - (a.last_seen || 0);
    }
    if (sortBy === 'signal') {
      const sa = a.signal != null ? a.signal : -120;
      const sb = b.signal != null ? b.signal : -120;
      if (sa !== sb) return (sa - sb) * dir;
      return (b.last_seen || 0) - (a.last_seen || 0);
    }
    if (sortBy === 'frames') {
      const df = (a.frames || 0) - (b.frames || 0);
      if (df !== 0) return df * dir;
      return (b.last_seen || 0) - (a.last_seen || 0);
    }
    if (sortBy === 'mac') {
      return String(a.mac || '').localeCompare(String(b.mac || '')) * dir;
    }
    // Default: 'last_seen'
    const dt = (a.last_seen || 0) - (b.last_seen || 0);
    if (dt !== 0) return dt * dir;
    return String(a.ssid || '').localeCompare(String(b.ssid || ''));
  });
}

function renderStatusHtml() {
  const d = surveyData;
  if (!d) return '';
  if (d.available === false) {
    return `
      <div class="banner warn" style="margin-top:10px; margin-bottom:0;">
        ${icon('alert')}
        <div>
          <strong>Monitor capture helper unavailable:</strong> Install <code>ucode-mod-socket</code> (or re-run <code>deploy.sh</code>) to enable passive Client Survey.
        </div>
      </div>
    `;
  }
  if (d.error) {
    return `
      <div class="banner crit" style="margin-top:10px; margin-bottom:0;">
        ${icon('alert')}
        <div>${esc(d.error)}</div>
      </div>
    `;
  }
  if (d.running) {
    const isCont = d.mode === 'continuous';
    const pct = !isCont && d.duration_sec > 0
      ? Math.min(100, Math.max(4, Math.round((d.elapsed_sec / d.duration_sec) * 100)))
      : 100;
    const bandModes = (d.band_meta || []).map((bm) => {
      const chs = Array.isArray(bm.target_channels) && bm.target_channels.length
        ? bm.target_channels.join(',')
        : '';
      const nowCh = bm.current_channel ? `Ch ${bm.current_channel}` : 'discovering…';
      return chs
        ? `${bandShortLabel(bm.band)}: ${nowCh} (rolling ${chs})`
        : `${bandShortLabel(bm.band)}: ${nowCh}`;
    }).join(' · ');

    return `
      <div class="ch-survey-prog" style="margin-top:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="display:flex; align-items:center; gap:8px;">
            <span class="spinner spinner-sm"></span>
            <strong>${isCont ? 'Continuous Client Survey Active' : 'Single Sweep Running'}</strong>
            <span class="hint mono">
              ${isCont ? `Elapsed ${d.elapsed_sec || 0}s` : `${d.remaining_sec ?? 0}s left`}
              ${bandModes ? ` · ${esc(bandModes)}` : ''}
            </span>
          </span>
          <span class="hint mono">${(d.open_networks || []).length} open APs · ${(d.clients || []).length} clients</span>
        </div>
        ${!isCont ? `
          <div class="meter" style="margin-top:2px;">
            <div class="meter-fill" style="width:${pct}%;"></div>
          </div>
        ` : ''}
      </div>
    `;
  }
  if (d.updated_at > 0) {
    return `
      <div class="hint" style="margin-top:10px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px;">
        <span>Last survey completed (${d.mode === 'continuous' ? 'Continuous' : 'Single Sweep'} · ${d.elapsed_sec || 0}s): found <strong>${(d.open_networks || []).length}</strong> open network${(d.open_networks || []).length === 1 ? '' : 's'} and <strong>${(d.clients || []).length}</strong> active client${(d.clients || []).length === 1 ? '' : 's'}.</span>
        <span class="mono">Updated ${esc(fmtClock(d.updated_at))}</span>
      </div>
    `;
  }
  return '';
}

function renderResultsHtml() {
  const d = surveyData;
  const openNets = d?.open_networks ?? [];
  const allClients = d?.clients ?? [];
  const refNow = Math.max(Math.floor(Date.now() / 1000), d?.updated_at || 0);

  // Aggregate open networks by SSID for filter pills
  const ssidGroups = new Map();
  for (const net of openNets) {
    const key = net.ssid || '<Hidden>';
    const cur = ssidGroups.get(key) || { ssid: key, apCount: 0, clientCount: 0, bands: new Set() };
    cur.apCount += 1;
    cur.clientCount += Number(net.client_count || 0);
    cur.bands.add(bandShortLabel(net.band));
    ssidGroups.set(key, cur);
  }
  // Ensure any client SSID is represented
  for (const c of allClients) {
    const key = c.ssid || '<Hidden>';
    if (!ssidGroups.has(key)) {
      ssidGroups.set(key, { ssid: key, apCount: 1, clientCount: 1, bands: new Set([bandShortLabel(c.band)]) });
    }
  }
  const groupList = [...ssidGroups.values()].sort((a, b) => (b.clientCount - a.clientCount) || a.ssid.localeCompare(b.ssid));

  if (filterSsid !== '__all__' && !ssidGroups.has(filterSsid)) {
    filterSsid = '__all__';
  }

  const q = searchQuery.trim().toLowerCase();
  const filtered = allClients.filter((c) => {
    const ssid = c.ssid || '<Hidden>';
    if (filterSsid !== '__all__' && ssid !== filterSsid) return false;
    if (!q) return true;
    return (
      ssid.toLowerCase().includes(q) ||
      String(c.mac || '').toLowerCase().includes(q) ||
      String(c.bssid || '').toLowerCase().includes(q)
    );
  });
  const sorted = sortClients(filtered);

  const sortArrow = (col) => (sortBy === col ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');

  const netPillsHtml = groupList.length > 0 ? `
    <div class="cs-net-pills">
      <button type="button" class="cs-net-pill ${filterSsid === '__all__' ? 'active' : ''}" data-filter-ssid="__all__">
        All Open Networks <span class="mono">(${allClients.length})</span>
      </button>
      ${groupList.map((g) => `
        <button type="button" class="cs-net-pill ${filterSsid === g.ssid ? 'active' : ''}" data-filter-ssid="${esc(g.ssid)}">
          ${icon('wifi', 'icon-sm')} ${esc(g.ssid)}
          <span class="mono">(${g.clientCount})</span>
        </button>
      `).join('')}
    </div>
  ` : '';

  const tableHtml = sorted.length === 0 ? `
    <div style="padding:28px 14px; text-align:center; color:var(--text-muted);">
      ${d?.running
        ? 'Listening passively on selected band(s) for active clients on open networks…'
        : allClients.length > 0
          ? 'No clients match the current network filter or search.'
          : openNets.length > 0
            ? `Found ${openNets.length} open AP${openNets.length === 1 ? '' : 's'} (${groupList.map((g) => esc(g.ssid)).join(', ')}), but no active client frames heard yet. Try Continuous mode or wait for traffic.`
            : 'No open-network clients surveyed yet. Select band(s) above and start a Single Sweep or Continuous survey.'}
    </div>
  ` : `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th><button type="button" class="cs-th-btn" data-sort-col="network">Network${sortArrow('network')}</button></th>
            <th><button type="button" class="cs-th-btn" data-sort-col="mac">Client MAC${sortArrow('mac')}</button></th>
            <th>Band / Ch</th>
            <th><button type="button" class="cs-th-btn" data-sort-col="signal">Signal${sortArrow('signal')}</button></th>
            <th><button type="button" class="cs-th-btn" data-sort-col="frames">Frames${sortArrow('frames')}</button></th>
            <th><button type="button" class="cs-th-btn" data-sort-col="last_seen">Last Heard${sortArrow('last_seen')}</button></th>
          </tr>
        </thead>
        <tbody>
          ${sorted.map((c) => {
            const sigHtml = c.signal != null
              ? `${renderSignalBars(c.signal)} <span class="mono">${c.signal} dBm</span>`
              : `<span class="hint" title="Only AP-to-client frames seen so far (AP signal: ${c.ap_signal ?? '—'} dBm)">AP only</span>`;
            return `
              <tr>
                <td>
                  <div style="font-weight:600; display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                    <span>${esc(c.ssid || '<Hidden>')}</span>
                    ${c.owe ? '<span class="pill info" title="Enhanced Open (OWE Transition Mode)">OWE</span>' : ''}
                  </div>
                  <div class="hint mono" style="font-size:0.72rem;">${esc(c.bssid)}</div>
                </td>
                <td>
                  <span class="mono" style="font-weight:600;">${esc(c.mac)}</span>
                  ${c.is_self ? ' <span class="pill good" style="margin-left:4px;">This Router</span>' : ''}
                  ${!c.is_self && c.randomized ? ' <span class="pill" style="margin-left:4px;" title="Locally-administered / Private Wi-Fi MAC">Private</span>' : ''}
                </td>
                <td>
                  <span class="pill">${esc(bandShortLabel(c.band))}</span>
                  <span class="hint mono" style="margin-left:4px;">Ch ${c.channel || '—'}</span>
                </td>
                <td>${sigHtml}</td>
                <td class="mono" title="Client→AP: ${c.tx_frames || 0} · AP→Client: ${c.rx_frames || 0}">
                  ${c.frames || 0}
                  <span class="hint" style="font-size:0.72rem;">(${c.tx_frames || 0}↑/${c.rx_frames || 0}↓)</span>
                </td>
                <td title="First seen: ${esc(fmtClock(c.first_seen))} · Last seen: ${esc(fmtClock(c.last_seen))}">
                  <span style="font-weight:600;">${esc(fmtRelativeTime(c.last_seen, refNow))}</span>
                  <div class="hint mono" style="font-size:0.72rem;">${esc(fmtClock(c.last_seen))}</div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  return `${netPillsHtml}${tableHtml}`;
}

function updateDynamicUi() {
  if (!mountRoot || !mountRoot.isConnected) return;
  const d = surveyData;
  const running = !!d?.running;

  const pillEl = mountRoot.querySelector('#cs-status-pill');
  if (pillEl) {
    pillEl.className = `pill ${running ? 'good' : d?.error ? 'crit' : ''}`;
    pillEl.textContent = running
      ? (d.mode === 'continuous' ? `Continuous • Live (${d.elapsed_sec || 0}s)` : `Sweeping (${d.remaining_sec ?? 0}s left)`)
      : 'Idle';
  }

  const statusMount = mountRoot.querySelector('#cs-status-mount');
  if (statusMount) statusMount.innerHTML = renderStatusHtml();

  const resultsMount = mountRoot.querySelector('#cs-results-mount');
  if (resultsMount) {
    resultsMount.innerHTML = renderResultsHtml();
    bindResultHandlers();
  }

  const countBadge = mountRoot.querySelector('#cs-count-pill');
  if (countBadge) {
    const n = (d?.clients || []).length;
    countBadge.textContent = `${n} client${n === 1 ? '' : 's'}`;
  }

  const startBtn = mountRoot.querySelector('#cs-btn-start');
  const stopBtn = mountRoot.querySelector('#cs-btn-stop');
  const clearBtn = mountRoot.querySelector('#cs-btn-clear');
  if (startBtn) {
    startBtn.style.display = running ? 'none' : '';
    startBtn.disabled = busyAction || !selectedBands || selectedBands.size === 0 || d?.available === false;
    startBtn.textContent = surveyMode === 'continuous' ? 'Start Continuous Survey' : `Run Single Sweep (${sweepDuration}s)`;
  }
  if (stopBtn) {
    stopBtn.style.display = running ? '' : 'none';
    stopBtn.disabled = busyAction;
  }
  if (clearBtn) {
    clearBtn.disabled = busyAction || running || ((d?.clients || []).length === 0 && (d?.open_networks || []).length === 0);
  }

  // Sync band checkbox disabled state while running
  mountRoot.querySelectorAll('[data-band-check]').forEach((cb) => {
    cb.disabled = running;
  });
  mountRoot.querySelectorAll('[data-cs-mode]').forEach((btn) => {
    btn.disabled = running;
    btn.classList.toggle('active', btn.dataset.csMode === surveyMode);
  });
  const durSel = mountRoot.querySelector('#cs-duration-sel');
  if (durSel) {
    durSel.disabled = running;
    durSel.style.display = surveyMode === 'single' ? '' : 'none';
  }

  // Sync toolbar sort buttons
  mountRoot.querySelectorAll('[data-quick-sort]').forEach((btn) => {
    const col = btn.dataset.quickSort;
    const isAct = sortBy === col;
    btn.classList.toggle('btn-primary', isAct);
    const arrow = isAct ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
    btn.textContent = col === 'network' ? `Network${arrow}` : `Last Heard${arrow}`;
  });
}

function bindResultHandlers() {
  if (!mountRoot) return;
  mountRoot.querySelectorAll('[data-filter-ssid]').forEach((btn) => {
    btn.onclick = () => {
      filterSsid = btn.dataset.filterSsid;
      updateDynamicUi();
    };
  });
  mountRoot.querySelectorAll('[data-sort-col]').forEach((btn) => {
    btn.onclick = () => {
      const col = btn.dataset.sortCol;
      if (sortBy === col) {
        sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        sortBy = col;
        sortDir = (col === 'network' || col === 'mac') ? 'asc' : 'desc';
      }
      updateDynamicUi();
    };
  });
}

async function pollSurvey() {
  try {
    const res = await fetchClientSurveyStatus();
    const wasRunning = !!surveyData?.running;
    surveyData = res;
    if (res?.running && res.mode) surveyMode = res.mode;
    updateDynamicUi();
    if (wasRunning && !res?.running && !res?.error) {
      stopPollLoop();
    } else if (res?.running && !pollTimer) {
      startPollLoop();
    }
  } catch { /* ignore transient poll errors */ }
}

function startPollLoop() {
  stopPollLoop();
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') pollSurvey();
  }, 1500);
}

function stopPollLoop() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

export const clientSurveyView = {
  id: 'client-survey',
  title: 'Client Survey',

  cleanup() {
    stopPollLoop();
    mountRoot = null;
  },

  render(container, state) {
    mountRoot = container;
    const snap = state.snapshot;
    latestSnap = snap;
    if (!snap) {
      container.innerHTML = `<div class="card"><div class="card-body">Loading wireless radios…</div></div>`;
      return;
    }

    const radios = snap.radios || [];
    ensureDefaultBands(radios);

    container.innerHTML = `
      <!-- Band Selection & Mode Control Card -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">
            ${icon('radar')} Client Survey
            <span class="pill">Open Networks · Passive 802.11</span>
          </div>
          <span class="pill" id="cs-status-pill">Idle</span>
        </div>

        <div class="card-body">
          <div class="hint" style="margin-bottom:12px;">
            Discovers all nearby <strong>open &amp; Enhanced Open (OWE)</strong> BSSIDs across the selected band(s), then rolls through every channel hosting open networks to passively detect associated clients.
            Uncheck the band your device is connected to if you want zero latency impact while sweeping.
          </div>

          <!-- Selectable Radio Bands -->
          <div class="grid-2" style="margin-bottom:14px;">
            ${radios.map((rad) => {
              const checked = selectedBands.has(rad.id);
              const isAp = !!rad.runtimeUp;
              const isSta = !!rad.staOnRadio?.enabled;
              const roleBadge = isAp
                ? `<span class="pill warn">Hotspot AP · ${esc(rad.ssid || 'Active')} (${rad.clientCount} client${rad.clientCount === 1 ? '' : 's'})</span>`
                : isSta
                  ? (rad.staOnRadio.associated
                    ? `<span class="pill info">Wi-Fi Client · ${esc(rad.staOnRadio.ssid || 'Active')}</span>`
                    : `<span class="pill warn">Wi-Fi Client · Disconnected</span>`)
                  : `<span class="pill good">Idle · Full-Band Hop</span>`;
              const behaviorNote = isAp
                ? `Your Hotspot band (Ch ${esc(rad.liveChannel)}). Unchecked by default to keep Wi-Fi smooth — if checked, rolls across open channels via short off-channel passive dwells.`
                : isSta
                  ? `Shared with Wi-Fi Client (Ch ${esc(rad.liveChannel)}). Discovers all open BSSIDs on this band and rolls across their channels via short off-channel passive dwells.`
                  : `No active AP or Client on this band — discovers open BSSIDs and hops directly across their channels.`;
              return `
                <label class="cs-band-card ${checked ? 'selected' : ''}" data-band-card="${esc(rad.id)}">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                    <span style="display:flex; align-items:center; gap:8px;">
                      <input type="checkbox" data-band-check="${esc(rad.id)}" ${checked ? 'checked' : ''}>
                      <strong>${esc(rad.bandLabel)}</strong>
                      <span class="mono hint">${esc(rad.id)}</span>
                    </span>
                    ${roleBadge}
                  </div>
                  <div class="hint" style="margin-top:6px; font-size:0.78rem;">${behaviorNote}</div>
                </label>
              `;
            }).join('')}
          </div>

          <!-- Mode Toggle & Action Controls -->
          <div class="cs-controls-bar">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <div class="cs-seg" role="group" aria-label="Survey mode">
                <button type="button" class="cs-seg-btn ${surveyMode === 'single' ? 'active' : ''}" data-cs-mode="single">Single Sweep</button>
                <button type="button" class="cs-seg-btn ${surveyMode === 'continuous' ? 'active' : ''}" data-cs-mode="continuous">Continuous</button>
              </div>
              <select id="cs-duration-sel" style="width:auto; padding:6px 10px; font-size:0.84rem;${surveyMode === 'single' ? '' : ' display:none;'}" aria-label="Sweep duration">
                <option value="10" ${sweepDuration === 10 ? 'selected' : ''}>10s sweep</option>
                <option value="15" ${sweepDuration === 15 ? 'selected' : ''}>15s sweep</option>
                <option value="30" ${sweepDuration === 30 ? 'selected' : ''}>30s sweep</option>
              </select>
            </div>

            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-primary" id="cs-btn-start">
                ${surveyMode === 'continuous' ? 'Start Continuous Survey' : `Run Single Sweep (${sweepDuration}s)`}
              </button>
              <button type="button" class="btn btn-danger" id="cs-btn-stop" style="display:none;">Stop Survey</button>
              <button type="button" class="btn" id="cs-btn-clear">Clear</button>
            </div>
          </div>

          <div id="cs-status-mount"></div>
        </div>
      </div>

      <!-- Discovered Open-Network Clients Table Card -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">
            ${icon('wifi')} Open Network Clients
            <span class="pill" id="cs-count-pill">0 clients</span>
          </div>
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            <span class="hint" style="font-size:0.78rem;">Sort by:</span>
            <button type="button" class="btn btn-sm ${sortBy === 'last_seen' ? 'btn-primary' : ''}" data-quick-sort="last_seen">Last Heard ▼</button>
            <button type="button" class="btn btn-sm ${sortBy === 'network' ? 'btn-primary' : ''}" data-quick-sort="network">Network</button>
            <input type="search" id="cs-search" value="${esc(searchQuery)}" placeholder="Filter SSID or MAC…" style="width:170px; padding:5px 9px; font-size:0.82rem;">
          </div>
        </div>

        <div class="card-body" id="cs-results-mount"></div>

        <div class="card-footer">
          <span>Read-only passive 802.11 header survey — includes Open &amp; Enhanced Open (OWE) guest networks; excludes WPA2/WPA3-PSK/Enterprise.</span>
          <span>Click any column header to change sort order</span>
        </div>
      </div>
    `;

    // Band selection checkboxes
    container.querySelectorAll('[data-band-check]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.dataset.bandCheck;
        if (cb.checked) selectedBands.add(id);
        else selectedBands.delete(id);
        const card = cb.closest('[data-band-card]');
        if (card) card.classList.toggle('selected', cb.checked);
        updateDynamicUi();
      });
    });

    // Mode toggle buttons
    container.querySelectorAll('[data-cs-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        surveyMode = btn.dataset.csMode;
        updateDynamicUi();
      });
    });

    // Sweep duration selector
    container.querySelector('#cs-duration-sel')?.addEventListener('change', (e) => {
      sweepDuration = Number(e.target.value) || 15;
      updateDynamicUi();
    });

    // Quick Sort buttons (Network / Last Heard)
    container.querySelectorAll('[data-quick-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const col = btn.dataset.quickSort;
        if (sortBy === col) {
          sortDir = sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          sortBy = col;
          sortDir = col === 'network' ? 'asc' : 'desc';
        }
        updateDynamicUi();
      });
    });

    // Search filter
    container.querySelector('#cs-search')?.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      updateDynamicUi();
    });

    // Start survey
    container.querySelector('#cs-btn-start')?.addEventListener('click', async () => {
      if (selectedBands.size === 0) {
        pushToast('Select at least one Wi-Fi band to survey.', 'warn');
        return;
      }
      busyAction = true;
      updateDynamicUi();
      try {
        const res = await startClientSurvey({
          bands: [...selectedBands],
          mode: surveyMode,
          duration: sweepDuration
        });
        if (res?.ok === false && res?.error) {
          pushToast(res.error, 'crit');
        } else {
          surveyData = res;
          startPollLoop();
          pushToast(
            surveyMode === 'continuous'
              ? 'Started continuous passive client survey.'
              : `Started ${sweepDuration}s passive client sweep.`,
            'info',
            3500
          );
        }
      } catch (err) {
        pushToast(`Failed to start client survey: ${err.message}`, 'crit');
      } finally {
        busyAction = false;
        updateDynamicUi();
      }
    });

    // Stop survey
    container.querySelector('#cs-btn-stop')?.addEventListener('click', async () => {
      busyAction = true;
      updateDynamicUi();
      try {
        stopPollLoop();
        surveyData = await stopClientSurvey();
        pushToast('Client survey stopped and monitor interface cleaned up.', 'good', 3500);
      } catch (err) {
        pushToast(`Failed to stop survey: ${err.message}`, 'crit');
      } finally {
        busyAction = false;
        updateDynamicUi();
      }
    });

    // Clear results
    container.querySelector('#cs-btn-clear')?.addEventListener('click', async () => {
      busyAction = true;
      updateDynamicUi();
      try {
        filterSsid = '__all__';
        surveyData = await clearClientSurvey();
      } catch (err) {
        pushToast(`Failed to clear survey: ${err.message}`, 'crit');
      } finally {
        busyAction = false;
        updateDynamicUi();
      }
    });

    // Initial fetch of current survey state (e.g., if continuous mode is already running)
    updateDynamicUi();
    pollSurvey();
  },

  // Keep relative timestamps fresh on background poll without clobbering user inputs
  onUpdate(container, state) {
    latestSnap = state.snapshot;
    if (!pollTimer && surveyData) {
      updateDynamicUi();
    }
  }
};
