// LAN / Wi-Fi Speed Test View — Embedded OpenSpeedTest hosted directly on the router.
// Clients can also visit http://<router>/speedtest/ directly without logging into Pocket-AP.

import { esc, icon } from '../utils/dom.js';
import { pushToast } from '../state/store.js';

export const speedtestView = {
  id: 'speedtest',
  title: 'Speed Test',

  render(container, state) {
    const snap = state.snapshot;
    const host = (window.location.hostname && window.location.hostname !== 'localhost')
      ? window.location.host
      : (snap?.localNet?.ip || '192.168.1.1');
    const proto = window.location.protocol === 'https:' ? 'https:' : 'http:';
    const directUrl = `${proto}//${host}/speedtest/`;
    const routerName = snap?.board?.hostname || 'Router';
    const routerModel = snap?.board?.model || routerName;
    const stSupported = snap?.capabilities?.speedtest !== false;
    const payloadMb = snap?.capabilities?.speedtest_payload_mb || 30;
    const memMb = snap?.installTier?.mem_mb || Math.round((snap?.system?.memTotalBytes || 0) / (1024 * 1024));
    const tierLabel = snap?.installTier?.label || 'Tier 1 — Core (Compact Hardware)';
    const activeAps = (snap?.radios || [])
      .filter((r) => r.runtimeUp)
      .map((r) => `${r.bandLabel} Ch ${r.liveChannel || r.channel} (${r.liveHtmode || r.htmode})`)
      .join(' · ');

    if (!stSupported) {
      container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title">
              ${icon('speed')} LAN / Wi-Fi Speed Test
              <span class="pill warn">Hardware Limitation</span>
            </div>
            <span class="pill">${esc(tierLabel)}</span>
          </div>
          <div class="card-body">
            <div class="banner warn" style="margin-bottom:14px;">
              ${icon('alert')}
              <div>
                <strong>OpenSpeedTest is disabled on this device to protect router stability.</strong>
                <div style="margin-top:4px;">
                  OpenSpeedTest runs up to 6 parallel HTTP download/upload streams against an in-RAM payload, which can exhaust memory and crash compact routers with &lt;220 MB RAM (such as 128 MB devices like the Netgear R6220).
                </div>
              </div>
            </div>
            <div class="kv-box">
              <div class="kv-row"><span class="kv-k">Detected Hardware</span><span class="kv-v">${esc(routerModel)}</span></div>
              <div class="kv-row"><span class="kv-k">Total RAM</span><span class="kv-v">${memMb ? `${memMb} MB` : 'Unknown'} (requires ≥220 MB RAM)</span></div>
              <div class="kv-row"><span class="kv-k">Install Tier</span><span class="kv-v">${esc(tierLabel)}</span></div>
              <div class="kv-row"><span class="kv-k">Recommended Alternative</span><span class="kv-v">Use a lightweight single-stream test (e.g. <code>iperf3</code> on a LAN host) or an external speed test.</span></div>
            </div>
          </div>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">
            ${icon('speed')} LAN / Wi-Fi Speed Test
            <span class="pill accent">OpenSpeedTest</span>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" id="btn-st-copy">Copy Client URL</button>
            <button type="button" class="btn btn-sm" id="btn-st-reload">${icon('refresh', 'icon-sm')} Reset</button>
            <a class="btn btn-sm btn-primary" href="${esc(directUrl)}" target="_blank" rel="noopener noreferrer">
              ${icon('external', 'icon-sm')} Open Fullscreen
            </a>
          </div>
        </div>
        <div class="card-body">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px; padding:8px 12px; background:var(--surface-alt); border:1px solid var(--border); border-radius:var(--radius-sm); font-size:0.82rem;">
            <div>
              <strong>Direct Client Link (no login required):</strong>
              <a href="${esc(directUrl)}" target="_blank" rel="noopener noreferrer" class="mono">${esc(directUrl)}</a>
            </div>
            <div class="hint">
              Target: <strong>${esc(routerName)}</strong>${activeAps ? ` · ${esc(activeAps)}` : ''} · RAM payload (${payloadMb} MiB)
            </div>
          </div>

          <iframe
            id="ost-frame"
            class="ost-frame"
            src="/speedtest/"
            title="OpenSpeedTest — ${esc(routerName)}"
          ></iframe>
        </div>
        <div class="card-footer">
          <span>Measures local Wi-Fi / Ethernet throughput between your client device and <code>${esc(routerName)}</code> (does not consume WAN/hotel data).</span>
          <span class="mono">GET /speedtest/downloading · POST /cgi-bin/ost-upload</span>
        </div>
      </div>
    `;

    container.querySelector('#btn-st-copy')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(directUrl);
        pushToast(`Copied ${directUrl}`, 'good');
      } catch {
        pushToast(directUrl, 'info', 5000);
      }
    });

    container.querySelector('#btn-st-reload')?.addEventListener('click', () => {
      const frame = container.querySelector('#ost-frame');
      if (frame) frame.src = `/speedtest/?t=${Date.now()}`;
    });
  },

  // Never re-render on 5s background polls so an active speed test is never interrupted
  onUpdate() {}
};
