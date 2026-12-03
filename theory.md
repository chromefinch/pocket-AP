# Pocket-AP — Theory & Architecture Guide

> **Audience**: Future engineers and AI agents continuing work on Pocket-AP.
> **Goal**: Bring **RaspAP-webgui's travel-router experience** (fast, mobile-first, hotspot + Wi-Fi repeater + tethering + VPN + AdGuard Home DoH + live RF/app telemetry) natively to **OpenWrt (23.05 / 24.10 / 25.12+)** while maintaining **100% truthful synchronization with LuCI and OpenWrt runtime state**.

---

## 1. Why Pocket-AP Exists (Core Design Principles)

1. **RaspAP Travel-Router UX, OpenWrt Engine**
   - Stock LuCI is complete and rock-solid, but engineered as a deep configuration tree rather than a pocket/hotel travel-router console.
   - RaspAP nails the travel-router mental model: visual 3-column topology (Upstream WAN/Repeater/Tethering -> Router -> Connected Clients), sidebar status LEDs (AP / RAM / CPU Temp), quick Wi-Fi client scanning & repeater join, hotspot management with QR codes, VPN kill-switch visibility, and DNS ad-blocking.
   - Pocket-AP runs **alongside LuCI** at `/pocket-ap/` without modifying or replacing LuCI at `/`.

2. **LuCI-Truthful Dual-Source State (Fixing the "Untangled" Sync Bug)**
   - A common failure mode in alternative OpenWrt UIs (such as `untangled`) is reporting stale or false status compared to LuCI. On OpenWrt 25.12 (especially GL.iNet GL-MT3000 / MediaTek Filogic), three specific bugs cause UI/LuCI divergence:
     1. **Radio vs Interface `disabled` split**: Fresh OpenWrt sets `wireless.default_radio0.disabled='1'` on the `wifi-iface` while leaving `wireless.radio0` (the `wifi-device`) *without* a `disabled` option. Reading only `wifi-device.disabled` falsely reports the AP as ON when LuCI/hostapd have it OFF; toggling only `wifi-device.disabled` fails to start the AP.
     2. **`network.wireless.status` over HTTP `/ubus` breaks on OpenWrt 25.12**: OpenWrt 25.12 migrated `network.wireless` to ucode with strict argument validation; `uhttpd-mod-ubus` injects `ubus_rpc_session` into every JSON-RPC call, causing `INVALID_ARGUMENT` or `Access denied`. **Always use `luci-rpc.getWirelessDevices` first** (which runs router-side and includes live `interfaces[]` + `iwinfo` metadata).
     3. **Config != Runtime**: UCI describes *desired* configuration, not *live* kernel/daemon state. Pocket-AP **always merges UCI config with live runtime telemetry** (`luci-rpc.getWirelessDevices`, `network.interface.dump`, `luci-rpc.getNetworkDevices`, `luci-rpc.getDHCPLeases`, `hostapd.*`, `rc.list`, `uci.changes`) and explicitly surfaces mismatches (e.g., `Config: Enabled / Runtime: Down` or uncommitted UCI changes).

3. **Zero-Build, Zero-CDN, Offline-First**
   - Travel routers are frequently configured with **no internet access** (e.g., on an airplane or before passing a hotel captive portal).
   - Pocket-AP uses **pure ES2022 Modules + Vanilla JS + Modern CSS + Inline SVG icons**. No Node.js build step, no external fonts, no CDN scripts. Any agent can edit files directly and deploy via SSH in seconds.

4. **Lockout Prevention via Native UCI Rollback**
   - Connectivity-risky changes (Hotspot AP, Wi-Fi Repeater STA, LAN IP, WAN, Bridged AP, Firewall) stage changes via `uci.set`/`uci.add`/`uci.delete` and apply via `uci.apply({ rollback: true, timeout: 90 })`.
   - The UI opens a countdown confirmation modal calling `uci.confirm`. If the user loses Wi-Fi/LAN connectivity, OpenWrt automatically rolls back to the last working config.

---

## 2. Repository & Code Section Map

```
pocket-ap/
├── theory.md                                     # This file: architecture invariants, section goals, roadmap
├── README.md                                     # Quick start, deploy commands, feature overview
├── openwrt/                                      # Router-side OpenWrt package & rpcd integration
│   ├── Makefile                                  # OpenWrt buildroot package definition (PKGARCH:=all)
│   └── files/
│       ├── usr/share/rpcd/acl.d/pocket-ap.json   # Scoped rpcd ACL for ubus/uci/pocket-ap
│       ├── usr/share/rpcd/ucode/pocket-ap        # Native ucode rpcd backend plugin (ubus object: pocket-ap v0.2.7)
│       ├── usr/libexec/pocket-ap-adguard         # Turnkey AdGuard Home installer/configurator (DoH + dnsmasq forward)
│       ├── usr/libexec/pocket-ap-apsta           # Same-radio AP+STA channel/width alignment & hostapd recovery
│       ├── usr/libexec/pocket-ap-client-survey   # Passive 802.11 Open/OWE client survey worker (ucode + AF_PACKET)
│       ├── usr/libexec/pocket-ap-portal          # Captive Portal Login Mode & auto-restore watchdog script
│       ├── usr/libexec/pocket-ap-switch          # GL-MT3000 hardware side toggle switch handler (VPN/Wi-Fi/Reset)
│       ├── etc/rc.button/BTN_0                   # OpenWrt procd button trigger for side toggle switch (gpio-512)
│       ├── etc/hotplug.d/iface/95-pocket-ap-portal # Auto-probe captive portal on wwan ifup
│       ├── etc/hotplug.d/iface/96-pocket-ap-apsta  # Auto-sync same-radio AP+STA on wwan ifup
│       └── etc/uci-defaults/90-pocket-ap         # Post-install hook to restart rpcd
├── www/pocket-ap/                                # Static SPA deployed to /www/pocket-ap/ on the router
│   ├── index.html                                # HTML shell, inline SVG sprite, app mount point
│   ├── styles/
│   │   ├── tokens.css                            # CSS custom properties for Light, Dark, and RaspAP themes
│   │   └── app.css                               # Layout, RaspAP sidebar LEDs, topology, charts, responsive UI
│   └── js/
│       ├── main.js                               # App bootstrap, auth check, hash router, polling scheduler
│       ├── api/
│       │   ├── ubus.js                           # Low-level JSON-RPC /ubus client, session, UCI staging/rollback
│       │   ├── openwrt.js                        # LuCI-truthful data normalization, MAC/survey/write workflows
│       │   └── mock.js                           # Realistic GL-MT3000 OpenWrt 25.12 mock backend for offline dev
│       ├── state/
│       │   └── store.js                          # Reactive pub/sub state store (snapshot, route, theme, toasts, rollback)
│       ├── utils/
│       │   ├── dom.js                            # XSS-safe HTML helpers, formatters (bytes, uptime, dBm, bars)
│       │   ├── devices.js                        # Isometric CAD SVGs keyed by OpenWrt board_name (GL-MT3000, generic)
│       │   └── qr.js                             # Zero-dependency Wi-Fi QR code SVG encoder (WIFI:T:WPA;...)
│       ├── components/
│       │   ├── sidebar.js                        # RaspAP-style sidebar with live AP/RAM/Temp LEDs & status badges
│       │   ├── topbar.js                         # Header, uncommitted UCI warning, LuCI shortcut, theme & logout
│       │   ├── portal-banner.js                  # Global active Captive Portal Login Mode countdown banner
│       │   ├── login.js                          # OpenWrt rpcd login (supports empty root password on fresh flash)
│       │   ├── rollback-modal.js                 # Interactive uci.confirm / uci.rollback countdown modal
│       │   └── toast.js                          # Toast notification manager
│       └── views/
│           ├── dashboard.js                      # 3-column travel topology + smoothed Live Interface Throughput chart
│           ├── hotspot.js                        # Dual-band AP config, 15s Channel Utilization Survey, Bridged AP, QR
│           ├── wifi-client.js                    # Travel repeater: scan, join, custom/generated MAC, profiles, portal
│           ├── client-survey.js                  # Passive Open/OWE client survey (band selector, sweep/continuous, sort)
│           ├── dhcp.js                           # Live clients (leases+ARP+Wi-Fi signal), DHCP pool, static leases
│           ├── networking.js                     # WAN/LAN/Tethering interfaces + ping/nslookup/traceroute tools
│           ├── vpn.js                            # WireGuard (.conf import/peer mgmt/kill-switch), OpenVPN, Tailscale
│           ├── adblock.js                        # AdGuard Home dashboard (DoH status, filter lists, custom rules)
│           ├── data-usage.js                     # UniFi-inspired RF telemetry + Top Destinations & App Bandwidth
│           ├── system.js                         # Board/CPU/RAM/Temp/Flash, side switch, services, logs, reboot
│           └── luci.js                           # GL.iNet-style LuCI Bridge: quick-jump tiles, iframe, default landing
├── scripts/
│   ├── deploy.sh                                 # Deploy SPA + ucode plugin + helpers + ucode-mod-socket + AdGuard Home
│   ├── uninstall.sh                              # Cleanly remove Pocket-AP & restore dnsmasq/LuCI untouched
│   └── dev_server.py                             # Local HTTP dev server (--proxy http://192.168.1.1 or --mock)
└── tests/
    └── test_router_ubus.py                       # Live integration checks against the router's /ubus + HTTP endpoints
```

---

## 3. Code Section Goals & Contracts

### 3.1 Router-Side Backend (`openwrt/files/usr/share/rpcd/` & `usr/libexec/`)
- **Goal**: Fill the gaps that stock `luci-rpc` does not expose over ubus, while staying tiny, secure, non-blocking, and read-safe.
- **`ucode/pocket-ap`** (v0.2.7) registers the `pocket-ap` ubus object with methods:
  - `telemetry`: CPU jiffies (`/proc/stat`), CPU °C (`/sys/class/thermal/`), installed capabilities, WireGuard dump, Tailscale status, landing mode, portal status, hardware side switch state, AP+STA status, and `client_survey_running` flag.
  - `rf_stats`: Passive `nl80211` + `/sys/class/net/` RF telemetry for uplink `STA` (signal, noise, SNR, airtime busy/rx/tx, TX packets/retries) and local Hotspot `AP` talkiest-client ranking.
  - `channel_survey`: Reads `iw dev <iface> survey dump` (`active_ms`, `busy_ms`, `rx_ms`, `tx_ms`, `noise_dbm`, `in_use`) for a radio without calling `iwinfo.scan` from inside `rpcd`.
  - `client_survey_status` / `client_survey_start` / `client_survey_stop` / `client_survey_clear`: Manages the detached `/usr/libexec/pocket-ap-client-survey` passive monitor worker (`/tmp/pocket-ap/client-survey.{pid,json}`).
  - `destinations` / `destinations_reset` / `dns_log_set`: Aggregates `/proc/net/nf_conntrack` flows by destination IP/domain, resolving hostnames via AdGuard Home's query log (`http://127.0.0.1:3000/control/querylog`) first, falling back to `dnsmasq` CNAME-chain logs and PTR cache, with App/CIDR/port classification (YouTube, Apple Push/iCloud, Plex `32400–32409`, etc.).
  - `agh_status` / `agh_toggle` / `agh_rules_set` / `agh_refresh` / `agh_setup`: Interfaces with AdGuard Home's local REST API (`127.0.0.1:3000/control`) and `/usr/libexec/pocket-ap-adguard` (`127.0.0.1:5353` forwarding from `dnsmasq`, DoH upstream verification, filter counts, user rules).
  - `apsta_status` / `apsta_sync`: Interfaces with `/usr/libexec/pocket-ap-apsta` to keep same-radio AP+STA channel & width aligned and recover desynced `hostapd` links.
  - `portal_status` / `portal_probe` / `portal_start` / `portal_stop`: Interfaces with `/usr/libexec/pocket-ap-portal` to temporarily bypass DNS rebind protection, AdGuard Home forwarding, and VPN kill-switch during hotel portal login, then auto-restore once online.
  - `switch_get` / `switch_set`: Reads and persists GL-MT3000 side switch config (`/etc/pocket-ap/switch.json`).
  - `wifi_profiles_get` / `wifi_profiles_save`: Persists Known/Saved upstream travel Wi-Fi profiles (including optional per-network unicast `macaddr`) in `/etc/pocket-ap/wifi-profiles.json`.
  - `diag`: Whitelisted safe diagnostics (`ping`, `nslookup`, `traceroute`, `portal_check`) with strict argument sanitization.
  - `landing_get` / `landing_set`: Safely toggles `/www/index.html` between **Pocket-AP Default** and **Stock LuCI Default** (`/etc/pocket-ap/index.html.luci-orig`).
- **`/usr/libexec/pocket-ap-client-survey`**:
  - Standalone `#!/usr/bin/ucode` worker using `ucode-mod-socket` (`AF_PACKET`, `SOCK_RAW | SOCK_NONBLOCK`, `ETH_P_ALL`) bound to temporary `pksurvey*` monitor VIFs (`flags otherbss control` + promiscuous).
  - Discovers all **Open** (`encryption.enabled == false` / Privacy=0) and **Enhanced Open / OWE** (RFC 8110, `authentication: ["owe"]` / RSN AKM `00:0F:AC:12`) BSSIDs, resolves hidden OWE Transition Mode BSSIDs to visible SSIDs via the WFA OWE Transition Mode IE (`tag 221`, OUI `50:6F:9A:1C`) and sibling-BSSID matching, then rolls through every open-network channel sorted strongest-AP-first.
  - On active AP/STA radios, rolls off-channel via non-blocking `iw dev <iface> scan trigger freq <MHz> duration 600 [ap-force] passive` (retrying on `EBUSY` so no channel is skipped) without disconnecting the active AP or STA; on idle radios, hops directly via `iw dev pksurveyN set channel <ch>`.
  - Always cleans up temporary `pksurvey*` VIFs on normal completion, error, or `SIGTERM`/`SIGINT`.
- **Graceful Degradation Contract**: Every frontend call to `pocket-ap.*` is wrapped in `.catch()` so Pocket-AP still renders core LuCI-truthful status even if only `/www/pocket-ap/` is deployed.

### 3.2 Transport & Normalization Layer (`www/pocket-ap/js/api/`)
- **`ubus.js`**: Speaks OpenWrt JSON-RPC 2.0 `/ubus`, manages `sessionStorage` auth tokens, tracks staged UCI edits for clean rollback on error, and routes `?mock=1` calls to `mock.js`.
- **`openwrt.js`** (The Truth Engine):
  - Single place where raw OpenWrt ubus/UCI payloads are normalized into clean UI models.
  - **Wireless**: Combines `uci.get('wireless')`, `luci-rpc.getWirelessDevices`, `pocket-ap.apsta_status`, and `hostapd.*`/`iwinfo.assoclist`.
  - **15-Second Channel Survey (`surveyRadioChannels`)**: Runs multi-pass `iwinfo.scan` + pre/post `pocket-ap.channel_survey` over 15 seconds to accumulate dwell-weighted average busy %, peak burst %, noise floor, and union of distinct neighbor BSSIDs.
  - **Wi-Fi Client MAC (`normalizeUnicastMac`, `joinWifiRepeater`, `cloneMacAddress`)**: Validates unicast MACs and writes `option macaddr` directly to UCI `wireless.<sta_section>` (clearing any conflicting `network.wwan.macaddr`) so `mac80211` applies the MAC at both the 802.11 radio and DHCP layers.
  - **Uplinks & Clients**: Classifies Ethernet / Repeater / USB Tethering / Cellular uplinks and merges DHCP leases, host hints, and Wi-Fi station RSSI.

### 3.3 State & Polling (`www/pocket-ap/js/state/store.js`)
- Reactive pub/sub store holding `auth`, `snapshot`, `theme`, `route`, `rollback`, and `toasts`.
- Polls every 5 seconds while visible (`document.visibilityState === 'visible'`), pauses when hidden, and avoids clobbering active form inputs via view-level `onUpdate()`.

### 3.4 UI Views (`www/pocket-ap/js/views/`)
Each view exports `{ id, title, render(container, state, ctx), onUpdate?(container, state), cleanup?() }`:
- `dashboard.js`: RaspAP 3-column topology + Local/WAN IP tabs + service/band pills + smoothed **Live Interface Throughput** SVG chart.
- `hotspot.js`: Dual-band AP cards, **15-second Multi-Pass Channel Utilization Survey** (manual trigger only, live progress + Stop button + red peak-burst ticks + 1-click channel pick), QR codes, AP+STA resync, Bridged AP, dual-band SSID mirror.
- `wifi-client.js`: Nearby Wi-Fi card grid, Known Networks saved profiles, per-network **Custom / Generated Client MAC**, Captive Portal Login Mode, DNS Rebind toggle, and WAN/WWAN MAC cloning.
- `client-survey.js`: Passive Open & OWE client survey — band selector (active Hotspot band unchecked by default), Single Sweep (`10s/15s/30s`) vs. Continuous toggle, open-SSID filter pills, sorting by **Network** and **Last Heard** (plus Signal, Frames, MAC), and live search.
- `dhcp.js`: Connected Clients table, DHCP server pool editor, static lease management.
- `networking.js`: WAN/LAN/Tethering configuration, USB devices, Ping / DNS / Traceroute diagnostics.
- `vpn.js`: WireGuard status + `.conf` importer + Firewall Kill-Switch, OpenVPN & Tailscale helpers.
- `adblock.js`: Turnkey **AdGuard Home** management (DoH verification, active filter lists, custom rules, quick link to `:3000`, Captive Portal bypass indicator).
- `data-usage.js`: UniFi-inspired **Wireless RF Telemetry** (uplink SNR, airtime contention, 15s bounded TX retry %, host overlay, talkiest local clients) + **Top Destinations & App Bandwidth** table.
- `system.js`: Hardware/firmware info, CPU/RAM/Temp/Flash meters, GL-MT3000 side switch configurator, init services, system logs, reboot.
- `luci.js`: Quick-jump tiles, embedded LuCI workspace iframe, and Default Landing Page switcher.

---

## 4. Target Hardware & Critical OpenWrt 25.12 / `mt76` Invariants

- **Primary Test Device**: GL.iNet GL-MT3000 (Beryl AX) — `mediatek/filogic` (`aarch64_cortex-a53`, `mt7915e`), 512 MB RAM, ~200 MB free UBI overlay.
- **OS**: OpenWrt `25.12.6` (Linux 6.12, `apk` package manager, `uhttpd` + `rpcd` + `ucode` + `firewall4`/nftables).
- **Verified Platform Invariants (DO NOT VIOLATE)**:
  1. **`rpcd` is single-threaded (`uloop`)**: Never make a synchronous `ubus.call('iwinfo', 'scan', ...)` inside `/usr/share/rpcd/ucode/pocket-ap` (deadlock risk). Trigger `iwinfo.scan` from the frontend or from a detached `/usr/libexec/` worker process.
  2. **`mt76` off-channel survey counters**: `iw dev <iface> survey dump` only continuously updates the active `in_use` channel; off-channel frequencies stay frozen until visited by a scan and reset to a fresh ~115 ms dwell on each scan. Multi-pass scan+survey accumulation is required for accurate off-channel utilization.
  3. **STA MAC spoofing lives in `wireless`, not `network`**: `mac80211.sh` reads `wireless.<sta>.macaddr` when creating `phyX-sta0` (`wdev_create`). Setting only `network.wwan.macaddr` does not reliably change the 802.11 STA MAC and can conflict with `netifd`.
  4. **OWE Transition Mode on modern guest Wi-Fi**: Enterprise/hotel open networks commonly pair a visible open SSID (`Privacy=0`) with a hidden Enhanced Open (`OWE`, `authentication: ["owe"]`, RSN AKM `00:0F:AC:12`) BSSID advertised via WFA IE `50:6F:9A:1C`. Passive open-network client surveys must include OWE-only BSSIDs or modern iOS/Android/macOS clients will be invisible.
  5. **OpenWrt `ucode` quirks**:
     - Regex `match()` uses POSIX ERE (no `(?:...)`, no `[^\s]` — use `[^ \t\r\n]`).
     - No JS destructuring (`let { a, b } = obj` is a syntax error) and no unsigned right shift (`>>>`).
     - `ucode-mod-socket` `AF_PACKET` requires host-byte-order `protocol: 0x0003` (`ETH_P_ALL`) and an explicit `address: '00:00:00:00:00:00'` in `bind()`, plus `SOCK_NONBLOCK` to prevent blocking `recv()`.
  6. **OpenWrt Dropbear SSH**: No `sftp-server` installed by default, so `scp` fails; use `scripts/deploy.sh` (`tar` piped over `ssh`).

---

## 5. Development, Deployment & Testing Workflow

```bash
# 1. Deploy to live router (SPA, ucode plugin, ACL, helpers, ucode-mod-socket, AdGuard Home)
bash ./scripts/deploy.sh 192.168.1.1 root

# 2. Local dev server proxying /ubus to live router (instant edit-refresh loop)
python3 scripts/dev_server.py --proxy http://192.168.1.1 --port 8080

# 3. Local dev server in offline mock mode (no router needed)
python3 scripts/dev_server.py --mock --port 8080

# 4. Run live integration tests against the router
python3 tests/test_router_ubus.py http://192.168.1.1
```

---

## 6. Roadmap

### Phase 1 — Core Foundation, RaspAP UI Parity & Travel Toolkit (Implemented)
- [x] Architecture & `theory.md`
- [x] Native `ucode` rpcd plugin (`pocket-ap` v0.2.7) + scoped rpcd ACL
- [x] LuCI-truthful `ubus.js` + `openwrt.js` normalization engine (dual UCI + live runtime state, 25.12 `luci-rpc.getWirelessDevices` fix, `wifi-device` + `wifi-iface` disabled sync)
- [x] RaspAP SB-Admin shell: top navbar with Dark Mode toggle, collapsible sidebar with vertical AP/RAM/Temp LEDs, 3 themes (RaspAP Teal / Dark / Crimson)
- [x] 3-column Dashboard with dynamic orthogonal SVG bus lines, custom GL-MT3000 graphic, and smoothed Live Interface Throughput chart
- [x] GL.iNet-style **LuCI (Advanced)** bridge (`views/luci.js`) & safe Default Landing Page toggle
- [x] Travel Toolkit: RaspAP card-grid Wi-Fi scanner + Saved/Known profiles, per-network **Custom / Generated Client MAC**, Captive Portal redirect probe, DNS Rebind toggle, WAN/WWAN MAC cloning, Bridged AP mode, Dual-Band SSID mirroring, WireGuard `.conf` import + Firewall Kill-Switch
- [x] **GL-MT3000 Physical Side Switch Integration**: `BTN_0` (`gpio-512`) via `/etc/rc.button/BTN_0` + `/usr/libexec/pocket-ap-switch`
- [x] **Automatic Captive Portal Login Mode**: `/usr/libexec/pocket-ap-portal` + `95-pocket-ap-portal` hotplug hook with AdGuard Home bypass/restore
- [x] **Same-Radio AP+STA Auto-Sync**: `/usr/libexec/pocket-ap-apsta` + `96-pocket-ap-apsta` hotplug hook
- [x] **Turnkey AdGuard Home + DoH**: `/usr/libexec/pocket-ap-adguard` auto-installed/configured by `deploy.sh` (`127.0.0.1:5353` + `:3000`, Cloudflare & Quad9 DoH, active filter lists)
- [x] **UniFi-Inspired RF Telemetry & Top Destinations**: `pocket-ap.rf_stats` (uplink SNR, airtime contention, 15s rolling TX retry %, talkiest clients) + `pocket-ap.destinations` (`nf_conntrack` + AdGuard Home query log + app/port attribution)
- [x] **15-Second Multi-Pass Channel Utilization Survey**: On-demand dual-band survey on Hotspot with avg/peak busy %, noise floor, neighbor APs, and cleanest channel recommendation
- [x] **Passive Open & OWE Client Survey**: Dedicated **Client Survey** view + `/usr/libexec/pocket-ap-client-survey` worker with selectable bands, rolling open-channel capture, Single Sweep / Continuous toggle, and sorting by Network & Last Heard

### Phase 2 — Power-User Extensions (Next)
- [ ] **Travelmate Auto-Failover Daemon Integration**: Hook Saved Wi-Fi Profiles into OpenWrt's `travelmate` service for headless auto-reconnect across hotels on boot.
- [ ] **In-Browser WireGuard Keypair Generator**: Generate Curve25519/X25519 keypairs + peer QR codes right in the browser for running Pocket-AP as a WireGuard server.
- [ ] **One-Click Package Installer (`apk` / `opkg`)**: Install `wireguard-tools`, `luci-proto-wireguard`, `kmod-usb-net-rndis`, `tailscale` directly from Pocket-AP UI with live output stream.

### Phase 3 — Packaging & Release
- [ ] Build signed `.apk` (OpenWrt 25.12+) and `.ipk` (OpenWrt 23.05/24.10) packages via `openwrt/Makefile`.
- [ ] End-to-end Playwright/headless browser smoke test suite covering both live router and mock fixtures.
- [ ] Optional plugin API (RaspAP-style extensible sidebar/views).

---

## 7. Golden Rules for Contributing Agents

1. **Never trust UCI alone for live status.** Always read runtime state from `luci-rpc` / `network.interface.dump` / `iwinfo` / `hostapd.*` and reconcile against UCI.
2. **Never break LuCI.** Do not modify `/www/index.html` (except via the reversible `landing_set` backup flow), `/www/cgi-bin/luci`, or existing `luci-*` ACL files.
3. **Never add a mandatory build toolchain** unless explicitly approved by the user — keeping `www/pocket-ap/` pure ES modules keeps iteration instant and offline-friendly.
4. **Always use rollback (`uciApplyRollback`)** for Hotspot, Wi-Fi Client, LAN, WAN, Bridged AP, and Firewall writes.
5. **Preserve existing form edits during background polling**: views with editable forms must not clobber active user input on the 5-second telemetry tick (update dynamic widgets in place via `onUpdate`, only re-render forms on explicit Refresh/Save).
6. **Never block `rpcd`'s single-threaded `uloop`**: long-running scans or monitor captures belong in the frontend or a detached `/usr/libexec/` worker with signal-safe cleanup.
