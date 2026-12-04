# Pocket-AP — Theory & Architecture Guide

> **Audience**: Future engineers and AI agents continuing work on Pocket-AP.
> **Goal**: Bring **RaspAP-webgui's travel-router experience** (fast, mobile-first, dual-band Wi-Fi 6 hotspot + Wi-Fi repeater + plug-and-play iOS/Android USB tethering + TTL spoofing + hotel/airport captive portal auto-login + VPN + AdGuard Home DoH + local OpenSpeedTest + live RF/app telemetry) natively to **OpenWrt (23.05 / 24.10 / 25.12+)** while maintaining **100% truthful synchronization with LuCI and OpenWrt runtime state**.

---

## 1. Why Pocket-AP Exists (Core Design Principles)

1. **RaspAP Travel-Router UX, OpenWrt Engine**
   - Stock LuCI is complete and rock-solid, but engineered as a deep configuration tree rather than a pocket/hotel travel-router console.
   - RaspAP nails the travel-router mental model: visual 3-column topology (Upstream WAN/Tethering/Repeater -> Router -> Connected Clients), sidebar status LEDs (AP / RAM / CPU Temp), quick Wi-Fi client scanning & repeater join, hotspot management with QR codes, VPN kill-switch visibility, and DNS ad-blocking.
   - Pocket-AP runs **alongside LuCI** at `/pocket-ap/` without modifying or replacing LuCI at `/`.

2. **LuCI-Truthful Dual-Source State (Fixing the "Untangled" Sync Bug)**
   - A common failure mode in alternative OpenWrt UIs (such as `untangled`) is reporting stale or false status compared to LuCI. On OpenWrt 25.12 (especially GL.iNet GL-MT3000 / MediaTek Filogic), three specific bugs cause UI/LuCI divergence:
     1. **Radio vs Interface `disabled` split**: Fresh OpenWrt sets `wireless.default_radio0.disabled='1'` on the `wifi-iface` while leaving `wireless.radio0` (the `wifi-device`) *without* a `disabled` option. Reading only `wifi-device.disabled` falsely reports the AP as ON when LuCI/hostapd have it OFF; toggling only `wifi-device.disabled` fails to start the AP.
     2. **`network.wireless.status` over HTTP `/ubus` breaks on OpenWrt 25.12**: OpenWrt 25.12 migrated `network.wireless` to ucode with strict argument validation; `uhttpd-mod-ubus` injects `ubus_rpc_session` into every JSON-RPC call, causing `INVALID_ARGUMENT` or `Access denied`. **Always use `luci-rpc.getWirelessDevices` first** (which runs router-side and includes live `interfaces[]` + `iwinfo` metadata).
     3. **Config != Runtime**: UCI describes *desired* configuration, not *live* kernel/daemon state. Pocket-AP **always merges UCI config with live runtime telemetry** (`luci-rpc.getWirelessDevices`, `network.interface.dump`, `luci-rpc.getNetworkDevices`, `luci-rpc.getDHCPLeases`, `hostapd.*`, `rc.list`, `uci.changes`) and explicitly surfaces mismatches (e.g., `Config: Enabled / Runtime: Down` or uncommitted UCI changes).

3. **Zero-Build, Zero-CDN, Offline-First, Mobile-First**
   - Travel routers are frequently configured from a smartphone with **no internet access** (e.g., on an airplane or before passing a hotel captive portal).
   - Pocket-AP uses **pure ES2022 Modules + Vanilla JS + Modern CSS + Inline SVG icons**, with a responsive slide-over mobile drawer, compact mobile topbar, stacked mobile tables/cards, and multi-theme palettes (Pocket-AP, Terminal, bpytop). No Node.js build step, no external fonts, no CDN scripts. Any agent can edit files directly and deploy via SSH in seconds.

4. **Lockout Prevention via Native UCI Rollback**
   - Connectivity-risky changes (Hotspot AP, Wi-Fi Repeater STA, LAN IP, WAN, Bridged AP, Firewall) stage changes via `uci.set`/`uci.add`/`uci.delete` and apply via `uci.apply({ rollback: true, timeout: 90 })` — automatically extended to **180 seconds** when switching 5 GHz onto a DFS / `HE160` channel so the 60-second radar CAC completes before rollback checks.
   - The UI opens a countdown confirmation modal calling `uci.confirm`. If the user loses Wi-Fi/LAN connectivity, OpenWrt automatically rolls back to the last working config.

---

## 2. Repository & Code Section Map

```
pocket-ap/
├── theory.md                                        # This file: architecture invariants, section goals, roadmap
├── README.md                                        # Quick start, deploy commands, feature overview
├── openwrt/                                         # Router-side OpenWrt package & rpcd integration
│   ├── Makefile                                     # OpenWrt buildroot package definition (PKGARCH:=all)
│   └── files/
│       ├── usr/share/rpcd/acl.d/pocket-ap.json      # Scoped rpcd ACL for ubus/uci/pocket-ap
│       ├── usr/share/rpcd/ucode/pocket-ap           # Native ucode rpcd backend plugin (ubus object: pocket-ap v0.2.8)
│       ├── usr/libexec/pocket-ap-adguard            # Turnkey AdGuard Home installer/configurator (DoH + dnsmasq forward)
│       ├── usr/libexec/pocket-ap-apsta              # Same-radio AP+STA channel/width alignment & hostapd recovery
│       ├── usr/libexec/pocket-ap-client-survey      # Passive 802.11 Open/OWE client survey worker (ucode + AF_PACKET)
│       ├── usr/libexec/pocket-ap-portal             # Captive Portal Login Mode & auto-restore watchdog script
│       ├── usr/libexec/pocket-ap-portal-autologin   # Hotel/Airport Captive Portal Auto-Login engine (ucode + curl)
│       ├── usr/libexec/pocket-ap-switch             # GL-MT3000 hardware side toggle switch handler (VPN/Wi-Fi/Reset)
│       ├── usr/libexec/pocket-ap-tether             # Plug-and-play iOS/Android USB tethering attach/detach helper
│       ├── usr/libexec/pocket-ap-ttl                # Outbound IPv4 TTL / IPv6 Hop-Limit nftables (fw4) helper
│       ├── www/cgi-bin/ost-upload                   # Zero-copy streaming upload sink for local OpenSpeedTest
│       ├── etc/init.d/pocket-ap-speedtest           # Boots 30 MiB RAM download payload for OpenSpeedTest
│       ├── etc/init.d/pocket-ap-portal-keepalive    # Lightweight procd 24h hotel session keep-alive watcher
│       ├── etc/rc.button/BTN_0                      # OpenWrt procd button trigger for side toggle switch (gpio-512)
│       ├── etc/hotplug.d/iface/95-pocket-ap-portal  # Auto-probe & auto-login captive portal on wwan ifup
│       ├── etc/hotplug.d/iface/96-pocket-ap-apsta   # Auto-sync same-radio AP+STA on wwan ifup
│       ├── etc/hotplug.d/iface/97-pocket-ap-adguard # Ensure AdGuard Home DNS stays wired after interface events
│       ├── etc/hotplug.d/net/95-pocket-ap-tether    # Auto-attach/detach iOS (ipheth) & Android (rndis/ncm/cdc) USB phones
│       └── etc/uci-defaults/90-pocket-ap            # Post-install hook to restart rpcd
├── www/
│   ├── speedtest/                                   # Self-hosted OpenSpeedTest v2.5.4 static bundle (/www/speedtest/)
│   └── pocket-ap/                                   # Static SPA deployed to /www/pocket-ap/ on the router
│       ├── index.html                               # HTML shell, inline SVG sprite, app mount point
│       ├── styles/
│       │   ├── tokens.css                           # CSS custom properties for Pocket-AP, Terminal & bpytop themes
│       │   └── app.css                              # Layout, RaspAP sidebar LEDs, topology, charts, mobile responsive UI
│       └── js/
│           ├── main.js                              # App bootstrap, auth check, hash router, polling scheduler
│           ├── api/
│           │   ├── ubus.js                          # Low-level JSON-RPC /ubus client, session, UCI staging/rollback
│           │   ├── openwrt.js                       # LuCI-truthful data normalization, MAC/TTL/tether/portal/survey writes
│           │   └── mock.js                          # Realistic GL-MT3000 OpenWrt 25.12 mock backend for offline dev
│           ├── state/
│           │   └── store.js                         # Reactive pub/sub state store (snapshot, route, theme, toasts, rollback)
│           ├── utils/
│           │   ├── dom.js                           # XSS-safe HTML helpers, formatters (bytes, uptime, dBm, bars)
│           │   ├── devices.js                       # Isometric CAD SVGs keyed by OpenWrt board_name (GL-MT3000, generic)
│           │   └── qr.js                            # Zero-dependency Wi-Fi QR code SVG encoder (WIFI:T:WPA;...)
│           ├── components/
│           │   ├── sidebar.js                       # RaspAP-style sidebar with live AP/RAM/Temp LEDs & mobile drawer
│           │   ├── topbar.js                        # Responsive header, uncommitted UCI warning, LuCI shortcut, theme & logout
│           │   ├── portal-banner.js                 # Global Captive Portal banner with Try Auto-Login & countdown restore
│           │   ├── login.js                         # OpenWrt rpcd login (supports empty root password on fresh flash)
│           │   ├── rollback-modal.js                # Interactive uci.confirm / uci.rollback countdown modal
│           │   └── toast.js                         # Toast notification manager
│           └── views/
│               ├── dashboard.js                     # 3-column travel topology + smoothed Live Interface Throughput chart
│               ├── hotspot.js                       # Dual-band AP, HE160/DFS + Wi-Fi Mode Guide, 15s Channel Survey, QR
│               ├── wifi-client.js                   # Travel repeater: scan, MAC/TTL per network, profiles, Auto-Login Helpers
│               ├── client-survey.js                 # Passive Open/OWE client survey (band selector, sweep/continuous, sort)
│               ├── dhcp.js                          # Live clients (leases+ARP+Wi-Fi signal), DHCP pool, static leases
│               ├── networking.js                    # USB Tethering (iOS/Android + TTL), WAN/LAN, diagnostics
│               ├── vpn.js                           # WireGuard (.conf import/peer mgmt/kill-switch), OpenVPN, Tailscale
│               ├── adblock.js                       # AdGuard Home dashboard (DoH status, filter lists, custom rules)
│               ├── data-usage.js                    # UniFi-inspired RF telemetry + Top Destinations & App Bandwidth
│               ├── speedtest.js                     # Embedded OpenSpeedTest client-to-router LAN/Wi-Fi 6 benchmark
│               ├── system.js                        # Board/CPU/RAM/Temp/Flash, side switch, services, logs, reboot
│               └── luci.js                          # GL.iNet-style LuCI Bridge: quick-jump tiles, iframe, default landing
├── scripts/
│   ├── deploy.sh                                    # Deploy SPA + speedtest + ucode plugin + helpers + packages + AdGuard
│   ├── uninstall.sh                                 # Cleanly remove Pocket-AP & restore dnsmasq/LuCI untouched
│   └── dev_server.py                                # Local HTTP dev server (--proxy http://192.168.1.1 or --mock)
└── tests/
    └── test_router_ubus.py                          # Live integration checks against the router's /ubus + HTTP endpoints
```

---

## 3. Code Section Goals & Contracts

### 3.1 Router-Side Backend (`openwrt/files/usr/share/rpcd/` & `usr/libexec/`)
- **Goal**: Fill the gaps that stock `luci-rpc` does not expose over ubus, while staying tiny, secure, non-blocking, and read-safe.
- **`ucode/pocket-ap`** (v0.2.8) registers the `pocket-ap` ubus object with methods:
  - `telemetry`: CPU jiffies (`/proc/stat`), CPU °C (`/sys/class/thermal/`), installed capabilities, WireGuard dump, Tailscale status, landing mode, portal status, `portal_autologin` status, hardware side switch state, AP+STA status, `ttl` config, `tether` status, and `client_survey_running` flag.
  - `ttl_get` / `ttl_set`: Persists `/etc/pocket-ap/ttl.json` (`wwan_ttl`, `tether_ttl`) and applies/cleans up `/etc/nftables.d/95-pocket-ap-ttl.nft` via `/usr/libexec/pocket-ap-ttl` inside `table inet fw4` (`chain pocket_ap_ttl_post`, `postrouting priority mangle`, rewriting both IPv4 `ip ttl set` and IPv6 `ip6 hoplimit set`).
  - `tether_status` / `tether_control`: Inspects loaded USB networking kernel drivers (`ipheth`, `rndis_host`, `cdc_ncm`, `cdc_ether`), `usbmuxd` daemon state, USB devices in `/sys/bus/usb/devices`, and netdev driver symlinks (`fs.readlink`) to detect iOS *"Trust"* / Android *"USB Tethering"* states and invoke `/usr/libexec/pocket-ap-tether` (`attach`, `detach`, `enable`, `disable`, `restart_usbmuxd`).
  - `portal_status` / `portal_probe` / `portal_start` / `portal_stop`: Interfaces with `/usr/libexec/pocket-ap-portal` to temporarily bypass DNS rebind protection, AdGuard Home forwarding, and VPN kill-switch during hotel portal login, then auto-restore once online.
  - `portal_autologin_get` / `portal_autologin_set` / `portal_autologin_run` / `portal_autologin_clear_trip`: Persists `/etc/pocket-ap/portal-autologin.json` (`chmod 600`), manages `/etc/init.d/pocket-ap-portal-keepalive`, and invokes `/usr/libexec/pocket-ap-portal-autologin` (`run` / `dry-run`).
  - `rf_stats`: Passive `nl80211` + `/sys/class/net/` RF telemetry for uplink `STA` (signal, noise, SNR, airtime busy/rx/tx, TX packets/retries) and local Hotspot `AP` talkiest-client ranking.
  - `channel_survey`: Reads `iw dev <iface> survey dump` (`active_ms`, `busy_ms`, `rx_ms`, `tx_ms`, `noise_dbm`, `in_use`) for a radio without calling `iwinfo.scan` from inside `rpcd`.
  - `client_survey_status` / `client_survey_start` / `client_survey_stop` / `client_survey_clear`: Manages the detached `/usr/libexec/pocket-ap-client-survey` passive monitor worker (`/tmp/pocket-ap/client-survey.{pid,json}`).
  - `destinations` / `destinations_reset` / `dns_log_set`: Aggregates `/proc/net/nf_conntrack` flows by destination IP/domain, resolving hostnames via AdGuard Home's query log (`http://127.0.0.1:3000/control/querylog`) first, falling back to `dnsmasq` CNAME-chain logs and timeout-bounded PTR cache with circuit breaker, with App/CIDR/port classification.
  - `agh_status` / `agh_toggle` / `agh_rules_set` / `agh_refresh` / `agh_setup`: Interfaces with AdGuard Home's local REST API (`127.0.0.1:3000/control`) via **direct `ucode-mod-socket` HTTP/1.0 TCP** (zero `popen()` forks) and UCI (`require('uci')`) plus `/usr/libexec/pocket-ap-adguard`.
  - `apsta_status` / `apsta_sync`: Interfaces with `/usr/libexec/pocket-ap-apsta` to keep same-radio AP+STA channel & width aligned and recover desynced `hostapd` links.
  - `switch_get` / `switch_set`: Reads and persists GL-MT3000 side switch config (`/etc/pocket-ap/switch.json`).
  - `wifi_profiles_get` / `wifi_profiles_save`: Persists Known/Saved upstream travel Wi-Fi profiles (including per-network unicast `macaddr` and per-network `ttl`) in `/etc/pocket-ap/wifi-profiles.json`.
  - `diag`: Whitelisted safe diagnostics (`ping`, `nslookup`, `traceroute`, `portal_check`) with strict argument sanitization.
  - `landing_get` / `landing_set`: Safely toggles `/www/index.html` between **Pocket-AP Default** and **Stock LuCI Default** (`/etc/pocket-ap/index.html.luci-orig`).
- **`/usr/libexec/pocket-ap-portal-autologin`**:
  - Standalone `#!/usr/bin/ucode` + `curl` engine supporting multi-endpoint probing (Firefox / Google 204 / Apple), RFC 8910 DHCP Option 114 (`captive_portal_uri`), HTTP + `<meta refresh>` + simple JS redirect tracing, vendor fingerprinting, hidden-field/checkbox/trip-credential form auto-submission, click-through link fallback, and 2-step confirmation handling.
  - **Hard Safety Guardrails**: Never attempts to solve or bypass CAPTCHAs / anti-bot gates (`recaptcha`, `hcaptcha`, `turnstile`, `altcha`, etc.) and never submits payment/credit-card forms — halts immediately with `result: "manual_required"` and returns the exact detected portal URL for the user to complete in their browser.
- **`/usr/libexec/pocket-ap-client-survey`**:
  - Standalone `#!/usr/bin/ucode` worker using `ucode-mod-socket` (`AF_PACKET`, `SOCK_RAW | SOCK_NONBLOCK`, `ETH_P_ALL`) bound to temporary `pksurvey*` monitor VIFs (`flags otherbss control` + promiscuous).
  - Discovers all **Open** (`encryption.enabled == false` / Privacy=0) and **Enhanced Open / OWE** (RFC 8110, `authentication: ["owe"]` / RSN AKM `00:0F:AC:12`) BSSIDs, resolves hidden OWE Transition Mode BSSIDs to visible SSIDs via the WFA OWE Transition Mode IE (`tag 221`, OUI `50:6F:9A:1C`) and sibling-BSSID matching, then rolls through every open-network channel sorted strongest-AP-first.
  - Always cleans up temporary `pksurvey*` VIFs on normal completion, error, or `SIGTERM`/`SIGINT`.
- **Graceful Degradation Contract**: Every frontend call to `pocket-ap.*` is wrapped in `.catch()` so Pocket-AP still renders core LuCI-truthful status even if only `/www/pocket-ap/` is deployed.

### 3.2 Transport & Normalization Layer (`www/pocket-ap/js/api/`)
- **`ubus.js`**: Speaks OpenWrt JSON-RPC 2.0 `/ubus`, manages `sessionStorage` auth tokens, tracks staged UCI edits for clean rollback on error, and routes `?mock=1` calls to `mock.js`.
- **`openwrt.js`** (The Truth Engine):
  - Single place where raw OpenWrt ubus/UCI payloads are normalized into clean UI models.
  - **Wireless**: Combines `uci.get('wireless')`, `luci-rpc.getWirelessDevices`, `pocket-ap.apsta_status`, and `hostapd.*`/`iwinfo.assoclist`.
  - **15-Second Channel Survey (`surveyRadioChannels`)**: Runs multi-pass `iwinfo.scan` + pre/post `pocket-ap.channel_survey` over 15 seconds to accumulate dwell-weighted average busy %, peak burst %, noise floor, and union of distinct neighbor BSSIDs.
  - **Wi-Fi Client MAC & TTL (`normalizeUnicastMac`, `normalizeTtl`, `joinWifiRepeater`, `cloneMacAddress`, `setTtlConfig`)**: Validates unicast MACs, writes `option macaddr` directly to UCI `wireless.<sta_section>` (clearing any conflicting `network.wwan.macaddr`), sets `network.wwan.sendclientid='hardware'` + `hostname='*'` when spoofing MACs, and applies per-network TTL rules cleanly.
  - **Uplinks & Clients**: Classifies Ethernet / USB Tethering / Repeater / Cellular uplinks (prioritizing active default-route interface) and merges DHCP leases, host hints, and Wi-Fi station RSSI.

### 3.3 State & Polling (`www/pocket-ap/js/state/store.js`)
- Reactive pub/sub store holding `auth`, `snapshot`, `theme`, `route`, `rollback`, and `toasts`.
- Polls every 5 seconds while visible (`document.visibilityState === 'visible'`), pauses when hidden, and avoids clobbering active form inputs via view-level `onUpdate()` and per-card draft maps.

### 3.4 UI Views (`www/pocket-ap/js/views/`)
Each view exports `{ id, title, render(container, state, ctx), onUpdate?(container, state), cleanup?() }`:
- `dashboard.js`: RaspAP 3-column topology + Local/WAN IP tabs + service/band pills + smoothed **Live Interface Throughput** SVG chart.
- `hotspot.js`: Dual-band AP cards, **HE160 (160 MHz)** & DFS support + collapsible **HE / VHT / HT Wi-Fi Mode Guide**, **15-second Multi-Pass Channel Utilization Survey**, QR codes, AP+STA resync, Bridged AP, dual-band SSID mirror.
- `wifi-client.js`: Nearby Wi-Fi card grid, Known Networks saved profiles, per-network **Custom / Generated Client MAC**, per-network **OS-grouped Client TTL selector + collapsible TTL Guide**, Captive Portal Login Mode, **Hotel & Airport Auto-Login Helpers** (trip credentials, dry-run/run trace, 24h keep-alive, manual trigger links), DNS Rebind toggle, and WAN/WWAN MAC cloning.
- `client-survey.js`: Passive Open & OWE client survey — band selector (active Hotspot band unchecked by default), Single Sweep (`10s/15s/30s`) vs. Continuous toggle, open-SSID filter pills, sorting by **Network** and **Last Heard**, and live search.
- `dhcp.js`: Connected Clients table, DHCP server pool editor, static lease management.
- `networking.js`: **USB Tethering** tab (live iOS/Android status, driver pills, guided Trust/USB-Tethering prompts, Detect/Enable/Disconnect/Restart-iOS-Pairing actions, USB Tethering TTL spoofing), WAN/LAN configuration, USB devices, Ping / DNS / Traceroute diagnostics.
- `vpn.js`: WireGuard status + `.conf` importer + Firewall Kill-Switch, OpenVPN & Tailscale helpers.
- `adblock.js`: Turnkey **AdGuard Home** management (DoH verification, active filter lists, custom rules, quick link to `:3000`, Captive Portal bypass indicator).
- `data-usage.js`: UniFi-inspired **Wireless RF Telemetry** + **Top Destinations & App Bandwidth** table.
- `speedtest.js`: Embedded **OpenSpeedTest v2.5.4** client-to-router local speed benchmark (`/speedtest/`).
- `system.js`: Hardware/firmware info, CPU/RAM/Temp/Flash meters, GL-MT3000 side switch configurator, init services, system logs, reboot.
- `luci.js`: Quick-jump tiles, embedded LuCI workspace iframe, and Default Landing Page switcher.

---

## 4. Target Hardware & Critical OpenWrt 25.12 / `mt76` Invariants

- **Primary Test Device**: GL.iNet GL-MT3000 (Beryl AX / AX3000) — `mediatek/filogic` (`aarch64_cortex-a53`, `mt7915e`), 512 MB RAM, ~200 MB free UBI overlay, 2.5G WAN (`eth0`) + 1G LAN (`eth1`) + USB 3.0.
- **OS**: OpenWrt `25.12.6` (Linux 6.12, `apk` package manager, `uhttpd` + `rpcd` + `ucode` + `firewall4`/nftables).
- **Verified Platform Invariants (DO NOT VIOLATE)**:
  1. **`rpcd` is single-threaded (`uloop`) & `SIGCHLD` `pclose()` ECHILD race**:
     - Never make a synchronous `ubus.call('iwinfo', 'scan', ...)` inside `/usr/share/rpcd/ucode/pocket-ap` (deadlock risk).
     - `rpcd`'s `uloop` installs a `SIGCHLD` handler that can reap short-lived child processes before `ucode`'s `fd.close()` (`pclose`) completes, causing spurious `ECHILD` / `-1` return codes on concurrent `/ubus` requests. Never use `popen()` for high-frequency read paths (`agh_status`, `telemetry`); use `ucode-mod-socket` TCP sockets, `require('uci')`, and direct `/sys` or file reads (`readfile`/`readlink`) instead.
  2. **OpenWrt 25.12 `dhcp_default_duid` breaks spoofed MACs without `sendclientid='hardware'`**:
     - OpenWrt 25.12 sets `network.globals.dhcp_default_duid`, causing `udhcpc` to send a static RFC 4361 Client-ID (Option 61) even after changing `wireless.<sta>.macaddr`. Upstream hotel/router DHCP servers bind leases to Option 61 and reject or destabilize the connection! Always set `network.wwan.sendclientid='hardware'` (and `network.tethering.sendclientid='hardware'`), plus `hostname='*'` when spoofing MACs.
  3. **STA MAC spoofing lives in `wireless`, not `network`**: `mac80211.sh` reads `wireless.<sta>.macaddr` when creating `phyX-sta0` (`wdev_create`). Setting only `network.wwan.macaddr` does not reliably change the 802.11 STA MAC and can conflict with `netifd`.
  4. **AdGuard Home on OpenWrt (`GOMEMLIMIT` & NTP bootstrap)**:
     - OpenWrt's AdGuard Home init/env takes `GOMEMLIMIT` in **bytes** (`134217728` = 128 MiB — setting `96` sets a 96-byte limit and causes constant GC stalls/drops!).
     - Keep `work_dir` on persistent `/etc/adguardhome/work` and include plaintext NTP bootstrap upstreams (`[/pool.ntp.org/]1.1.1.1` / `9.9.9.9`) so DoH TLS certs don't fail on boot before NTP syncs the router clock.
  5. **`firewall4` (`nftables`) custom chains & interface sets**:
     - Files in `/etc/nftables.d/*.nft` are included inside `table inet fw4 { ... }` on `/etc/init.d/firewall reload`.
     - Deduplicate interface names in `oifname { ... }` sets (e.g., never emit both `"eth2"` and `"eth2"` — `nft` rejects duplicate set elements).
     - Removing a `.nft` file and running `firewall reload` flushes the chain's rules but can leave an empty custom chain behind; explicitly call `nft flush chain inet fw4 <chain> && nft delete chain inet fw4 <chain>` when disabling rules.
  6. **`mt76` off-channel survey counters & HE160/DFS**:
     - `iw dev <iface> survey dump` only continuously updates the active `in_use` channel; multi-pass scan+survey accumulation is required for accurate off-channel utilization.
     - On `mt7915e` (`radio1` 5 GHz), `HE160` requires a valid country code (`US`, etc.) and a 160 MHz-capable channel block (e.g., Ch 36–64 or DFS Ch 100–128); extend rollback timers to 180s for DFS CAC.
  7. **OWE Transition Mode on modern guest Wi-Fi**: Enterprise/hotel open networks commonly pair a visible open SSID (`Privacy=0`) with a hidden Enhanced Open (`OWE`, `authentication: ["owe"]`, RSN AKM `00:0F:AC:12`) BSSID advertised via WFA IE `50:6F:9A:1C`. Passive open-network client surveys must include OWE-only BSSIDs or modern iOS/Android/macOS clients will be invisible.
  8. **OpenWrt `ucode` quirks**:
     - There is **no `undefined` identifier** in `ucode` — always check `!= null` / `== null`!
     - Regex `match()` uses POSIX ERE (no `(?:...)`, no `[^\s]` — use `[^ \t\r\n]`).
     - No JS destructuring (`let { a, b } = obj` is a syntax error) and no unsigned right shift (`>>>`).
     - `ucode-mod-socket` `AF_PACKET` requires host-byte-order `protocol: 0x0003` (`ETH_P_ALL`) and an explicit `address: '00:00:00:00:00:00'` in `bind()`, plus `SOCK_NONBLOCK` to prevent blocking `recv()`.
  9. **Safe state parsing & SSH deployment**:
     - Never `source`/`.` untrusted or mutable `/tmp/*.state` files in shell scripts — use strict `read_kv()` (`grep` + trimming) and `sanitize_url()`.
     - OpenWrt Dropbear SSH has no `sftp-server` by default (`scp` fails); always deploy via `scripts/deploy.sh` (`tar` piped over `ssh`). Never run `/etc/init.d/network restart` casually when connected over the router's Wi-Fi AP.

---

## 5. Development, Deployment & Testing Workflow

```bash
# 1. Deploy to live router (SPA, OpenSpeedTest, ucode plugin, ACL, helpers, packages, AdGuard Home)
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
- [x] Native `ucode` rpcd plugin (`pocket-ap` v0.2.8) + scoped rpcd ACL
- [x] LuCI-truthful `ubus.js` + `openwrt.js` normalization engine (dual UCI + live runtime state, 25.12 `luci-rpc.getWirelessDevices` fix, `wifi-device` + `wifi-iface` disabled sync)
- [x] RaspAP SB-Admin shell: responsive mobile drawer & topbar, Dark Mode toggle, vertical AP/RAM/Temp LEDs, multi-theme library (Pocket-AP, GNOME/Terminals, bpytop palettes)
- [x] 3-column Dashboard with dynamic orthogonal SVG bus lines, custom GL-MT3000 graphic, and smoothed Live Interface Throughput chart
- [x] GL.iNet-style **LuCI (Advanced)** bridge (`views/luci.js`) & safe Default Landing Page toggle
- [x] Travel Toolkit: RaspAP card-grid Wi-Fi scanner + Saved/Known profiles, per-network **Custom / Generated Client MAC** (with `sendclientid='hardware'` fix), Captive Portal redirect probe, DNS Rebind toggle, WAN/WWAN MAC cloning, Bridged AP mode, Dual-Band SSID mirroring, WireGuard `.conf` import + Firewall Kill-Switch
- [x] **HE160 (160 MHz Wi-Fi 6) & DFS Support + Wi-Fi Mode Guide**: Extended 180s rollback for DFS CAC + interactive HE/VHT/HT guidance on Hotspot
- [x] **Per-Network & USB Tethering Outbound TTL / IPv6 Hop-Limit Spoofing**: OS-grouped presets (`65` Hotspot/Carrier Bypass, `64` Hotel Direct, `63`/`127` OS − 1, `128` Windows Direct, Custom) via `firewall4` `/etc/nftables.d/95-pocket-ap-ttl.nft` + `/usr/libexec/pocket-ap-ttl`
- [x] **Plug-and-Play USB Smartphone Tethering (iOS & Android)**: Auto-installed `kmod-usb-net-ipheth` + `usbmuxd` + `rndis`/`cdc_ncm`/`cdc_ether`, hotplug auto-attach (`95-pocket-ap-tether`), and **Networking → USB Tethering** UI
- [x] **Automatic Captive Portal Login Mode + Hotel/Airport Auto-Login Helpers**: `/usr/libexec/pocket-ap-portal`, `/usr/libexec/pocket-ap-portal-autologin`, `/etc/init.d/pocket-ap-portal-keepalive`, `95-pocket-ap-portal` hotplug (multi-endpoint + RFC 8910 probing, vendor fingerprinting, safe non-CAPTCHA form/click-through auto-submit, `chmod 600` trip credentials, 24h session keep-alive)
- [x] **GL-MT3000 Physical Side Switch Integration**: `BTN_0` (`gpio-512`) via `/etc/rc.button/BTN_0` + `/usr/libexec/pocket-ap-switch`
- [x] **Same-Radio AP+STA Auto-Sync**: `/usr/libexec/pocket-ap-apsta` + `96-pocket-ap-apsta` hotplug hook
- [x] **Turnkey AdGuard Home + DoH**: `/usr/libexec/pocket-ap-adguard` + `97-pocket-ap-adguard` + direct `ucode-mod-socket` API client (`127.0.0.1:5353` + `:3000`, `GOMEMLIMIT=128MiB`, persistent work dir, NTP bootstrap upstreams, Cloudflare & Quad9 DoH)
- [x] **Local Client-to-Router Speed Test (OpenSpeedTest v2.5.4)**: `/www/speedtest/` + `/www/cgi-bin/ost-upload` + `/etc/init.d/pocket-ap-speedtest` (30 MiB RAM payload) + `#speedtest` view
- [x] **UniFi-Inspired RF Telemetry & Top Destinations**: `pocket-ap.rf_stats` + `pocket-ap.destinations` (`nf_conntrack` + AdGuard Home query log + app/port attribution)
- [x] **15-Second Multi-Pass Channel Utilization Survey**: On-demand dual-band survey on Hotspot with avg/peak busy %, noise floor, neighbor APs, and cleanest channel recommendation
- [x] **Passive Open & OWE Client Survey**: Dedicated **Client Survey** view + `/usr/libexec/pocket-ap-client-survey` worker

### Phase 2 — High-Impact Travel Router Extensions (AX3000 Backlog)
- [ ] **Multi-WAN Failover & Priority Ordering (`mwan3`)**: Automatic failover priority (Ethernet WAN → USB Smartphone Tethering → Wi-Fi Repeater) with health probes and instant recovery when an uplink drops.
- [ ] **Policy-Based VPN Routing (Split Tunneling)**: Per-device, per-domain, or per-subnet VPN routing policies (e.g., route work laptop/streaming box through WireGuard while local hotel/banking/IoT devices bypass directly to WAN).
- [ ] **One-Click Isolated Guest Wi-Fi Network**: Dedicated Guest SSID on a separate `guest` firewall zone/subnet with AP client isolation, LAN access blocked, optional bandwidth cap, and instant QR code sharing.
- [ ] **Wi-Fi Repeater Auto-Failover (`travelmate` / Known Network Priority)**: Ordered Saved Wi-Fi Profiles with automatic boot/dropover reconnection across known hotel, office, and hotspot SSIDs.
- [ ] **WireGuard Server & In-Browser Keypair / QR Generator**: Generate Curve25519/X25519 keypairs + downloadable `.conf` and mobile QR codes right in the browser to run Pocket-AP as a portable VPN server.
- [ ] **Tailscale Full UI (Exit Node & Subnet Router)**: Interactive Tailscale login URL, Exit Node selector, LAN subnet route advertisement, and MagicDNS toggle directly inside the VPN view.
- [ ] **DNS Leak Guard (Transparent DNS Interception)**: Optional `nftables` redirect of port 53 (and port 853 DoT block) on LAN so devices with hardcoded `8.8.8.8` / `1.1.1.1` cannot bypass AdGuard Home or VPN DNS.
- [ ] **SQM / Smart Queue Management (`cake`)**: One-click bufferbloat control for congested hotel, airport, and cellular uplinks so video calls and SSH stay responsive under heavy downloads/uploads.
- [ ] **Per-Device Bandwidth Limits & Instant Pause**: Pause internet access or apply per-client upload/download caps (`nftables` / `tc`) directly from the DHCP / Connected Clients table.
- [ ] **USB 3.0 Travel NAS & Media Drop (`ksmbd` / SFTP / MiniDLNA / WebDAV)**: Auto-mount USB flash drives or portable SSDs on the AX3000 USB 3.0 port for local movie streaming and offline file transfer between travel devices.
- [ ] **Hotel Night Mode (LED Dimming / Radio Schedules)**: Automatically turn off or dim the AX3000 status LED (and optionally schedule Wi-Fi radios) during sleeping hours.
- [ ] **Tor Transparent Proxy Profile (Optional)**: Route selected LAN devices or a dedicated privacy SSID over Tor via `tor` + `nftables`.
- [ ] **Travel Config Backup / Restore & One-Click Package Helper (`apk` / `opkg`)**: Export/import a unified backup archive of UCI + `/etc/pocket-ap/` profiles across OpenWrt sysupgrades, and install optional packages (`mwan3`, `sqm-scripts`, `ksmbd-server`, `tailscale`, `tor`) from the UI with live output streaming.

### Phase 3 — Packaging & Release
- [ ] Build signed `.apk` (OpenWrt 25.12+) and `.ipk` (OpenWrt 23.05/24.10) packages via `openwrt/Makefile`.
- [ ] End-to-end Playwright/headless browser smoke test suite covering both live router and mock fixtures (desktop + mobile viewports).
- [ ] Optional plugin API (RaspAP-style extensible sidebar/views).

---

## 7. Golden Rules for Contributing Agents

1. **Never trust UCI alone for live status.** Always read runtime state from `luci-rpc` / `network.interface.dump` / `iwinfo` / `hostapd.*` and reconcile against UCI.
2. **Never break LuCI.** Do not modify `/www/index.html` (except via the reversible `landing_set` backup flow), `/www/cgi-bin/luci`, or existing `luci-*` ACL files.
3. **Never add a mandatory build toolchain** unless explicitly approved by the user — keeping `www/pocket-ap/` pure ES modules keeps iteration instant and offline-friendly.
4. **Always use rollback (`uciApplyRollback`)** for Hotspot, Wi-Fi Client, LAN, WAN, Bridged AP, and Firewall writes (and 180s for DFS / 160 MHz).
5. **Preserve existing form edits during background polling**: views with editable forms must not clobber active user input on the 5-second telemetry tick (update dynamic widgets in place via `onUpdate`, only re-render forms on explicit Refresh/Save).
6. **Never block `rpcd`'s single-threaded `uloop` or rely on `popen()` in hot polling paths**: long-running scans or monitor captures belong in the frontend or a detached `/usr/libexec/` worker; high-frequency `rpcd` telemetry reads should use `ucode-mod-socket`, `require('uci')`, and direct `fs` reads.
7. **Remember `ucode` ≠ JS**: no `undefined` (use `null`), no destructuring, no `>>>`, and POSIX ERE only in `match()`.
