# Pocket-AP — Theory & Architecture Guide

> **Audience**: Future engineers and AI agents continuing work on Pocket-AP.
> **Goal**: Bring **RaspAP-webgui's travel-router experience** (fast, mobile-first, multi-band Wi-Fi 4/5/6/6E hotspot + Guest/Alt SSIDs + Wi-Fi repeater + plug-and-play iOS/Android USB tethering + USB NIC WAN + TTL spoofing + hotel/airport captive portal auto-login + VPN + AdGuard Home DoH + local OpenSpeedTest + live RF/app telemetry) natively to **OpenWrt (23.05 / 24.10 / 25.12+)** across diverse routers and SBCs while maintaining **100% truthful synchronization with LuCI and OpenWrt runtime state**.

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
│       ├── usr/share/rpcd/ucode/pocket-ap           # Native ucode rpcd backend plugin (ubus object: pocket-ap v0.2.10)
│       ├── usr/libexec/pocket-ap-adguard            # Turnkey AdGuard Home configurator (RAM-scaled GOMEMLIMIT, DoH + dnsmasq)
│       ├── usr/libexec/pocket-ap-apsta              # Same-radio AP+STA channel/width alignment & hostapd recovery
│       ├── usr/libexec/pocket-ap-client-survey      # Passive 802.11 Open/OWE client survey worker (ucode + AF_PACKET)
│       ├── usr/libexec/pocket-ap-portal             # Captive Portal Login Mode & auto-restore watchdog script
│       ├── usr/libexec/pocket-ap-portal-autologin   # Hotel/Airport Captive Portal Auto-Login engine (ucode + curl)
│       ├── usr/libexec/pocket-ap-regdb              # Opt-in 6 GHz RGDB v20 NO-IR regulatory unlock + backup/restore (ucode)
│       ├── usr/libexec/pocket-ap-switch             # GL-MT3000 hardware side toggle switch handler (VPN/Wi-Fi/Reset)
│       ├── usr/libexec/pocket-ap-tether             # Plug-and-play iOS/Android USB tethering attach/detach helper
│       ├── usr/libexec/pocket-ap-ttl                # Outbound IPv4 TTL / IPv6 Hop-Limit nftables (fw4) helper
│       ├── www/cgi-bin/ost-upload                   # Zero-copy streaming upload sink for local OpenSpeedTest
│       ├── etc/init.d/pocket-ap-speedtest           # Boots RAM-scaled (12–30 MiB) OpenSpeedTest payload (hard <220 MB RAM OOM guard)
│       ├── etc/init.d/pocket-ap-portal-keepalive    # Lightweight procd 24h hotel session keep-alive watcher
│       ├── etc/init.d/pocket-ap-regdb               # Boot persistence hook for opt-in 6 GHz NO-IR unlock (START=19)
│       ├── etc/rc.button/BTN_0                      # OpenWrt procd button trigger for side toggle switch (gpio-512)
│       ├── etc/hotplug.d/iface/95-pocket-ap-portal  # Auto-probe & auto-login captive portal on wwan ifup
│       ├── etc/hotplug.d/iface/96-pocket-ap-apsta   # Auto-sync same-radio AP+STA on wwan ifup
│       ├── etc/hotplug.d/iface/97-pocket-ap-adguard # Refresh AdGuard Home filters if empty on WAN/WWAN ifup
│       ├── etc/hotplug.d/iface/98-pocket-ap-wg-route# Restore default route & flush DNS/DoH pool on WireGuard ifup/ifdown
│       ├── etc/hotplug.d/net/94-pocket-ap-usb-wan   # Plug-and-play USB Ethernet NIC WAN auto-bind (single-NIC SBCs only)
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
│           │   ├── devices.js                       # Isometric CAD SVGs auto-matched by board_name (GL-MT3000, GL-AXT1800, GL-MT6000, GL-MT2500, GL-A1300, Cudy TR3000, Netgear R6220, OpenWrt One, Banana Pi, RPi 5, RPi, generic)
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
│               ├── hotspot.js                       # Multi-band AP (PCIe/USB/Built-in badges, 6 GHz unlock, HE160/DFS), Guest & Alt SSIDs, 3-Sweep Survey, QR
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
│   ├── deploy.sh                                    # Zero-intervention multi-device deploy (flash/RAM-guarded packages, USB Wi-Fi drivers, USB WAN, AdGuard)
│   ├── uninstall.sh                                 # Cleanly remove Pocket-AP & restore dnsmasq/regdb/LuCI untouched
│   └── dev_server.py                                # Local HTTP dev server (--proxy http://192.168.1.1 or --mock)
└── test.html                                        # Offline visual gallery previewing all CAD router SVG illustrations
```

---

## 3. Code Section Goals & Contracts

### 3.1 Router-Side Backend (`openwrt/files/usr/share/rpcd/` & `usr/libexec/`)
- **Goal**: Fill the gaps that stock `luci-rpc` does not expose over ubus, while staying tiny, secure, non-blocking, and read-safe.
- **`ucode/pocket-ap`** (v0.2.10) registers the `pocket-ap` ubus object with methods:
  - `telemetry`: CPU jiffies (`/proc/stat`), CPU °C (`/sys/class/thermal/`), installed capabilities (including `speedtest` & `speedtest_payload_mb`), `install_tier` (`/etc/pocket-ap/install-tier.json` hardware tier & skipped-add-on notes), WireGuard dump, Tailscale status, landing mode, portal status, `portal_autologin` status, hardware side switch state, AP+STA status, `phy_caps` (`NL80211_CMD_GET_WIPHY` per-phy bands, `supports_6g`, `band6_no_ir`, `max_ap`), `regdb_6g` status, `ttl` config, `tether` status, and `client_survey_running` flag.
  - `regdb_6g_status` / `regdb_6g_set`: Interfaces with `/usr/libexec/pocket-ap-regdb` (`ucode` binary `RGDB` v20 parser/patcher) to safely back up `/lib/firmware/regulatory.db` to `/etc/pocket-ap/regulatory.db.orig`, clear **only** `FWDB_FLAG_NO_IR` (`0x08`) on 6 GHz (`>= 5925 MHz`) rules while preserving `NO-OUTDOOR` and stock EIRP limits, reload the kernel regdb live (`iw reg reload`), and persist across reboots/regdb updates via `/etc/init.d/pocket-ap-regdb` (strictly opt-in, off by default).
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
  - **Wireless**: Combines `uci.get('wireless')`, `luci-rpc.getWirelessDevices`, `pocket-ap.apsta_status`, `pocket-ap.telemetry.phy_caps`, and `hostapd.*`/`iwinfo.assoclist`. Classifies radio bus (`classifyRadioBus()` checks USB before PCIe so Raspberry Pi 5 RP1 USB controllers aren't mislabeled as PCIe) and filters `htmode` options to hardware-supported capabilities (`VHT` on Wi-Fi 5, `HE` on Wi-Fi 6/6E, `EHT` on Wi-Fi 7).
  - **Guest & Alt SSIDs (`saveGuestNetwork`, `saveAltSsid`)**: Provisions an isolated `br-guest` (`192.168.100.1/24`) network, DHCP pool, `guest` firewall zone (WAN-only forwarding, DNS/DHCP input rules, `isolate='1'`), and optional secondary LAN SSID (`pocket_ap_alt_*`) while respecting each phy's `max_ap` limit.
  - **3-Sweep Multi-Pass Channel Survey (`surveyRadioChannels`)**: Runs 3 complete `iwinfo.scan` + pre/post `pocket-ap.channel_survey` sweeps (no arbitrary time cutoff) to accumulate dwell-weighted average busy %, peak burst %, noise floor, and union of distinct neighbor BSSIDs.
  - **Wi-Fi Client MAC & TTL (`normalizeUnicastMac`, `normalizeTtl`, `joinWifiRepeater`, `cloneMacAddress`, `setTtlConfig`)**: Validates unicast MACs, writes `option macaddr` directly to UCI `wireless.<sta_section>` (clearing any conflicting `network.wwan.macaddr`), sets `network.wwan.sendclientid='hardware'` + `hostname='*'` when spoofing MACs, and applies per-network TTL rules cleanly.
  - **Uplinks & Clients**: Classifies Ethernet / USB Tethering / Repeater / Cellular uplinks (prioritizing active default-route interface) and merges DHCP leases, host hints, and Wi-Fi station RSSI.

### 3.3 State & Polling (`www/pocket-ap/js/state/store.js`)
- Reactive pub/sub store holding `auth`, `snapshot`, `theme`, `route`, `rollback`, and `toasts`.
- Polls every 5 seconds while visible (`document.visibilityState === 'visible'`), pauses when hidden, and avoids clobbering active form inputs via view-level `onUpdate()` and per-card draft maps.

### 3.4 UI Views (`www/pocket-ap/js/views/`)
Each view exports `{ id, title, render(container, state, ctx), onUpdate?(container, state), cleanup?() }`:
- `dashboard.js`: RaspAP 3-column topology + Local/WAN IP tabs + service/band pills + smoothed **Live Interface Throughput** SVG chart.
- `hotspot.js`: Multi-band AP cards (responsive 2/3-radio layout), `PCIe` / `USB` / `Built-in` bus badges, Operating Band switcher (`2.4 / 5 / 6 GHz`), 6 GHz PSC channels (`37 ★ PSC` default) + mandatory WPA3-SAE/OWE + 1-click **6 GHz Regulatory Unlock**, **HE160 (160 MHz)** & DFS support + collapsible **HE / VHT / HT Wi-Fi Mode Guide**, **Isolated Guest Wi-Fi** & **Extra/Alt LAN SSID** cards, **3-Sweep Multi-Pass Channel Utilization Survey**, QR codes, AP+STA resync, Bridged AP, dual-band SSID mirror.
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

## 4. Tested Hardware & Critical OpenWrt 25.12 Invariants

- **Tested Reference Hardware**:
  1. **GL.iNet GL-MT3000 (Beryl AX)** — `mediatek/filogic` (`aarch64_cortex-a53`, `mt7915e`), 512 MB RAM, ~200 MB free UBI overlay, 2.5G WAN (`eth0`) + 1G LAN (`eth1`) + USB 3.0 + `BTN_0` side switch. OpenWrt `25.12.6`.
  2. **Netgear R6220 (AC1200)** — `ramips/mt7621` (`mt7603e`/`mt76x2e`), 128 MB RAM, ~16 MB free overlay (**Tier 1 Core**: practical UI, Wi-Fi 5 `VHT80`/`HT40`, Guest/Alt SSIDs; OpenSpeedTest and AdGuard Home auto-omitted because 128 MB RAM OOM-crashes under OpenSpeedTest's 6 parallel CGI streams). OpenWrt `25.12.6`.
  3. **Raspberry Pi 5** — `bcm27xx/bcm2712`, 4 GB RAM, MediaTek MT7922 PCIe Wi-Fi 6E (`kmod-mt7921e` + `kmod-mt7922-firmware`, requires `dtparam=pciex1`, `dtoverlay=pcie-32bit-dma-pi5`, `dtoverlay=pciex1-compat-pi5,no-mip`, `coherent_pool=8M`), MediaTek MT7612U USB 3.0 Wi-Fi (`kmod-mt76x2u`), built-in `brcmfmac`, and plug-and-play USB Gigabit Ethernet NIC WAN (`r8152`). OpenWrt `25.12.5`.
- **OS**: Upstream OpenWrt `25.12.x` (Linux 6.12, `apk` package manager, `uhttpd` + `rpcd` + `ucode` + `firewall4`/nftables), backwards-compatible with `23.05`/`24.10` (`opkg`).
- **Verified Platform Invariants (DO NOT VIOLATE)**:
  1. **NEVER touch disk partitioning, `extroot`, `fstab`, `sysupgrade`, or bootloaders**:
     - Pocket-AP is strictly a userspace web UI + `rpcd` + hotplug/init suite. Never add `parted`, `fdisk`, `mkfs`, `block-mount` `extroot`, or bootloader writes to `deploy.sh` or any helper. Modifying live MBR/eMMC partition tables on `PARTUUID`-booted targets (like `mvebu` eMMC images) or copying live `overlayfs` mounts with BusyBox `tar` (which strips `trusted.overlay.*` xattrs) can render a router unbootable.
  2. **Hardware-Tiered Install & Flash/RAM Safety Floors (`deploy.sh`, `pocket-ap-adguard`, `pocket-ap-speedtest`, `pocket-ap-regdb`)**:
     - `deploy.sh` runs a read-only pre-flight probe (verifies upstream OpenWrt `uci`/`ubus`, `rw` rootfs, no active `sysupgrade`, and ≥2 MB free flash) and selects **Tier 1 (`core`, <220 MB RAM or <16 MB free flash)**, **Tier 2 (`standard`, ≥220 MB RAM & 16–49 MB free)**, or **Tier 3 (`full`, ≥220 MB RAM & ≥50 MB free)** — supporting `--dry-run` and `--tier=` overrides and persisting `/etc/pocket-ap/install-tier.json` for UI hardware limitation banners.
     - Practical travel-router core features install first; heavy add-ons (OpenSpeedTest, AdGuard Home, Top-5 USB Wi-Fi bundle) are gated by RAM and flash. Never install optional packages in a loop without re-checking `free_flash_kb` (`df -Pk /`) before **every single package** (8 MB free-flash safety floor for USB Wi-Fi drivers; ≥26 MB for Top-5 bundle; ≥10 MB for a single plugged-in match; ≥50 MB + ≥220 MB RAM for AdGuard Home).
     - `pocket-ap-speedtest` enforces a hard `<220 MB RAM` OOM refusal guard even if invoked manually (12 MiB payload + `max_requests=8` on 256 MB RAM; 30 MiB + `max_requests=12` on ≥320 MB RAM; never exceeding half of `/tmp` via POSIX `df -Pk /tmp`). On Tier 1 deploys, `deploy.sh` actively removes any stale `/www/speedtest`, `/www/cgi-bin/ost-upload`, and `/etc/init.d/pocket-ap-speedtest`.
     - `pocket-ap-adguard` scales `GOMEMLIMIT` (in **bytes!**) to total RAM (`≥450 MB` → 128 MiB, `≥220 MB` → 80 MiB, `<220 MB` → 48 MiB), keeps `work_dir` on persistent `/etc/adguardhome/work`, includes plaintext NTP bootstrap upstreams (`[/pool.ntp.org/]1.1.1.1` / `9.9.9.9`), and skips filter downloads when `<6 MB` flash remains.
     - `pocket-ap-regdb` verifies full byte-count writes before atomic `rename()` over `/lib/firmware/regulatory.db` so `ENOSPC` can never truncate firmware files.
     - `deploy.sh` runs `ucode -c` on `ucode/pocket-ap` and `jsonfilter` on `pocket-ap.json` before restarting `rpcd`, installs `/etc/rc.button/BTN_0` only on boards exposing a `|mode` GPIO slide switch, and checks `uci get network.lan.proto` before committing `network`.
  3. **Hotplug & Dropbear multi-device guards**:
     - `94-pocket-ap-usb-wan` and `deploy.sh` may ONLY auto-bind a USB Ethernet NIC to `network.wan` when `network.wan` does not exist yet, is already tagged `pocket_ap_usb_wan='1'`, or already uses a USB NIC driver — and must NEVER hijack any interface enslaved to a bridge (`br-lan`) or referenced in LAN UCI ports.
     - `deploy.sh` streams step 3 over `rssh 'sh -s' <<'REMOTE_EOF'` instead of a single command-line argv string, avoiding Dropbear's remote command-length limit (`exit 255`).
     - `pocket-ap-switch` must never invert `"unknown"` GPIO state into `"on"` (protects non-GL-MT3000 boards from accidental `reset_defaults`).
  4. **WireGuard ON→OFF route & DNS transition stability**:
     - Always enforce distinct routing metrics (`wg=5`, `wan=10`, `tethering=20`, `wwan=30`) so bringing down a `0.0.0.0/0` WireGuard tunnel never drops the underlying default route; `98-pocket-ap-wg-route` restores any missing default route and resets `dnsmasq` / AdGuard Home's upstream DoH connection pool on `ifup`/`ifdown`.
  5. **`rpcd` is single-threaded (`uloop`) & `SIGCHLD` `pclose()` ECHILD race**:
     - Never make a synchronous `ubus.call('iwinfo', 'scan', ...)` inside `/usr/share/rpcd/ucode/pocket-ap` (deadlock risk).
     - `rpcd`'s `uloop` installs a `SIGCHLD` handler that can reap short-lived child processes before `ucode`'s `fd.close()` (`pclose`) completes, causing spurious `ECHILD` / `-1` return codes on concurrent `/ubus` requests. Never use `popen()` for high-frequency read paths (`agh_status`, `telemetry`); use `ucode-mod-socket` TCP sockets, `require('uci')`, `require('nl80211')`, and direct `/sys` or file reads (`readfile`/`readlink`) instead.
  6. **OpenWrt 25.12 `dhcp_default_duid` breaks spoofed MACs without `sendclientid='hardware'`**:
     - OpenWrt 25.12 sets `network.globals.dhcp_default_duid`, causing `udhcpc` to send a static RFC 4361 Client-ID (Option 61) even after changing `wireless.<sta>.macaddr`. Always set `network.wwan.sendclientid='hardware'` (and `network.tethering.sendclientid='hardware'`), plus `hostname='*'` when spoofing MACs.
  7. **STA MAC spoofing lives in `wireless`, not `network`**: `mac80211.sh` reads `wireless.<sta>.macaddr` when creating `phyX-sta0` (`wdev_create`). Setting only `network.wwan.macaddr` does not reliably change the 802.11 STA MAC and can conflict with `netifd`.
  8. **`firewall4` (`nftables`) custom chains & interface sets**:
     - Files in `/etc/nftables.d/*.nft` are included inside `table inet fw4 { ... }` on `/etc/init.d/firewall reload`.
     - Deduplicate interface names in `oifname { ... }` sets (`nft` rejects duplicate set elements), and explicitly call `nft flush chain inet fw4 <chain> && nft delete chain inet fw4 <chain>` when disabling rules.
  9. **6 GHz Wi-Fi 6E & `mt76` / `HE160` / DFS**:
     - Linux `wireless-regdb` marks 6 GHz channels `NO-IR` for consumer cards (e.g. MT7922), blocking AP mode until the opt-in `pocket-ap-regdb` unlock clears `FWDB_FLAG_NO_IR`. 6 GHz AP mode requires WPA3-SAE or OWE + mandatory PMF (`ieee80211w='2'`) and prefers PSC channels (default Ch 37).
     - `iw dev <iface> survey dump` only continuously updates the active `in_use` channel; 3-sweep scan+survey accumulation is required for accurate off-channel utilization. On `mt7915e` (`radio1` 5 GHz), `HE160` requires a valid country code and 160 MHz-capable block; extend rollback timers to 180s for DFS CAC.
  10. **OWE Transition Mode on modern guest Wi-Fi**: Enterprise/hotel open networks commonly pair a visible open SSID (`Privacy=0`) with a hidden Enhanced Open (`OWE`, `authentication: ["owe"]`, RSN AKM `00:0F:AC:12`) BSSID advertised via WFA IE `50:6F:9A:1C`. Passive open-network client surveys must include OWE-only BSSIDs or modern iOS/Android/macOS clients will be invisible.
  11. **OpenWrt `ucode` quirks**:
      - There is **no `undefined` identifier** in `ucode` — always check `!= null` / `== null`!
      - Regex `match()` uses POSIX ERE (no `(?:...)`, no `[^\s]` — use `[^ \t\r\n]`).
      - No JS destructuring (`let { a, b } = obj` is a syntax error) and no unsigned right shift (`>>>`).
      - `ucode-mod-socket` `AF_PACKET` requires host-byte-order `protocol: 0x0003` (`ETH_P_ALL`) and an explicit `address: '00:00:00:00:00:00'` in `bind()`, plus `SOCK_NONBLOCK` to prevent blocking `recv()`.
  12. **Safe state parsing & SSH deployment**:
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

### Phase 1 — Core Foundation, Multi-Device Support & Travel Toolkit (Implemented)
- [x] Architecture & `theory.md`
- [x] Native `ucode` rpcd plugin (`pocket-ap` v0.2.9) + scoped rpcd ACL
- [x] LuCI-truthful `ubus.js` + `openwrt.js` normalization engine (dual UCI + live runtime state, 25.12 `luci-rpc.getWirelessDevices` fix, `wifi-device` + `wifi-iface` disabled sync)
- [x] RaspAP SB-Admin shell: responsive mobile drawer & topbar, Dark Mode toggle, vertical AP/RAM/Temp LEDs, multi-theme library (Pocket-AP, GNOME/Terminals, bpytop palettes)
- [x] 3-column Dashboard with dynamic orthogonal SVG bus lines, auto-matched CAD router SVG library (`devices.js` — GL-MT3000, GL-AXT1800, GL-MT6000, GL-MT2500, GL-A1300, Cudy TR3000, Netgear R6220, OpenWrt One, Banana Pi, Raspberry Pi 5, Raspberry Pi, Cisco WRT54G generic fallback), and smoothed Live Interface Throughput chart
- [x] GL.iNet-style **LuCI (Advanced)** bridge (`views/luci.js`) & safe Default Landing Page toggle
- [x] Travel Toolkit: RaspAP card-grid Wi-Fi scanner + Saved/Known profiles, per-network **Custom / Generated Client MAC** (with `sendclientid='hardware'` fix), Captive Portal redirect probe, DNS Rebind toggle, WAN/WWAN MAC cloning, Bridged AP mode, Dual-Band SSID mirroring, WireGuard `.conf` import + Firewall Kill-Switch + clean ON→OFF route/DNS transition recovery (`98-pocket-ap-wg-route` + distinct uplink metrics)
- [x] **Multi-Band Wi-Fi 4/5/6/6E, `PCIe`/`USB`/`Built-in` Badges & 6 GHz Regulatory Unlock**: Hardware-filtered `htmode` options, Operating Band switcher, 6 GHz PSC channels + WPA3-SAE/OWE enforcement, opt-in `pocket-ap-regdb` `NO-IR` unlock + boot persistence, **HE160 (160 MHz)** & DFS support (180s rollback) + interactive HE/VHT/HT Mode Guide
- [x] **Isolated Guest Wi-Fi & Extra/Alt LAN SSID**: One-click `br-guest` subnet + isolated `guest` firewall zone + QR sharing and optional secondary LAN SSID respecting per-phy `max_ap` limits
- [x] **Per-Network & USB Tethering Outbound TTL / IPv6 Hop-Limit Spoofing**: OS-grouped presets (`65` Hotspot/Carrier Bypass, `64` Hotel Direct, `63`/`127` OS − 1, `128` Windows Direct, Custom) via `firewall4` `/etc/nftables.d/95-pocket-ap-ttl.nft` + `/usr/libexec/pocket-ap-ttl`
- [x] **Plug-and-Play USB Smartphone Tethering, USB NIC WAN & Top-5 USB Wi-Fi Drivers**: Auto-installed `ipheth`/`usbmuxd`/`rndis`/`cdc_ncm`/`cdc_ether` (`95-pocket-ap-tether`), safe single-NIC USB Ethernet WAN hotplug (`94-pocket-ap-usb-wan`), and flash-guarded automatic Top-5 USB Wi-Fi driver installs (`mt76x2u`, `mt7921u`, `rtl8xxxu`, `rtw88-8822bu`, `rt2800-usb` + hardware-matched extras with an 8 MB free-flash safety floor)
- [x] **Automatic Captive Portal Login Mode + Hotel/Airport Auto-Login Helpers**: `/usr/libexec/pocket-ap-portal`, `/usr/libexec/pocket-ap-portal-autologin`, `/etc/init.d/pocket-ap-portal-keepalive`, `95-pocket-ap-portal` hotplug (multi-endpoint + RFC 8910 probing, vendor fingerprinting, safe non-CAPTCHA form/click-through auto-submit, `chmod 600` trip credentials, 24h session keep-alive)
- [x] **GL-MT3000 Physical Side Switch Integration**: `BTN_0` (`gpio-512`) via `/etc/rc.button/BTN_0` + `/usr/libexec/pocket-ap-switch`
- [x] **Same-Radio AP+STA Auto-Sync**: `/usr/libexec/pocket-ap-apsta` + `96-pocket-ap-apsta` hotplug hook
- [x] **Turnkey AdGuard Home + DoH**: `/usr/libexec/pocket-ap-adguard` + `97-pocket-ap-adguard` + direct `ucode-mod-socket` API client (`127.0.0.1:5353` + `:3000`, RAM-scaled `GOMEMLIMIT`, persistent work dir, NTP bootstrap upstreams, Cloudflare & Quad9 DoH, auto-skipped on compact flash/RAM routers)
- [x] **Local Client-to-Router Speed Test (OpenSpeedTest v2.5.4)**: `/www/speedtest/` + `/www/cgi-bin/ost-upload` + `/etc/init.d/pocket-ap-speedtest` (RAM-scaled 4–30 MiB payload) + `#speedtest` view
- [x] **UniFi-Inspired RF Telemetry & Top Destinations**: `pocket-ap.rf_stats` + `pocket-ap.destinations` (`nf_conntrack` + AdGuard Home query log + app/port attribution)
- [x] **3-Sweep Multi-Pass Channel Utilization Survey**: On-demand radio survey on Hotspot with avg/peak busy %, noise floor, neighbor APs, and cleanest channel recommendation
- [x] **Passive Open & OWE Client Survey**: Dedicated **Client Survey** view + `/usr/libexec/pocket-ap-client-survey` worker

### Phase 2 — Feasible Travel Router Extensions (Verified on OpenWrt 25.12)
- [ ] **UI Uplink Priority Ordering (Metric-Based Failover)**: Expose interactive drag/order controls for UCI `network.<iface>.metric` priority across Ethernet WAN, USB Smartphone Tethering, and Wi-Fi Repeater directly in Pocket-AP (`netifd`-native, avoids `mwan3`/`iptables-nft` conflicts with `firewall4`).
- [ ] **Policy-Based VPN Routing (`pbr`)**: Native `nftables` split tunneling (per-device or per-domain WireGuard routing/bypass) via OpenWrt `pbr` (`pbr-1.2.x` in 25.12 `apk`).
- [ ] **Wi-Fi Repeater Auto-Reconnect Priority**: Ordered Saved Wi-Fi Profiles with headless reconnect/failover across known hotel, office, and hotspot SSIDs (via `travelmate` or a lightweight `procd` loop).
- [ ] **WireGuard Server Setup & Keypair/QR Generator**: Generate X25519 keypairs via router-side `wg genkey`/`wg pubkey` (`wireguard-tools`, already installed) and render downloadable `.conf` + mobile QR codes using `utils/qr.js`.
- [ ] **Tailscale Control UI (`tailscale`)**: Surface Tailscale login URL, Exit Node picker, LAN subnet route advertisement, and MagicDNS toggle directly inside the VPN view (`tailscale` in 25.12 `apk`).
- [ ] **DNS Leak Guard (`firewall4` / `nftables`)**: Optional LAN port-53 redirect to local DNS + port-853 DoT block via `/etc/nftables.d/` so devices with hardcoded DNS cannot bypass AdGuard Home or VPN DNS.
- [ ] **SQM / Smart Queue Management (`sqm-scripts` + `cake`)**: Bufferbloat control for congested hotel, airport, and cellular uplinks (suitable up to ~300–400 Mbps on the MT7981B CPU).
- [ ] **Per-Device Internet Pause**: One-click LAN client block/unblock by MAC via `firewall4` `nftables` rules from the Connected Clients table (compatible with flow offloading).
- [ ] **Hotel Night Mode (LED Off & Radio Schedule)**: Turn off the binary GPIO status LEDs (`/sys/class/leds/blue:run`, `white:system` — `max_brightness=1`, on/off only) and/or schedule Wi-Fi radios via `cron`.
- [ ] **Config Backup & Restore**: Export/import a unified OpenWrt `sysupgrade -b` archive (including `/etc/pocket-ap/` profiles) across firmware upgrades.

### Phase 3 — Packaging & Release
- [ ] Build signed `.apk` (OpenWrt 25.12+) and `.ipk` (OpenWrt 23.05/24.10) packages via `openwrt/Makefile`.
- [ ] End-to-end headless browser smoke test suite covering both live router and mock fixtures (desktop + mobile viewports).

---

## 7. Golden Rules for Contributing Agents

1. **Never touch disks, partitions, `extroot`, `fstab`, or bootloaders.** Pocket-AP stays strictly in userspace; never automate `parted`, `fdisk`, `mkfs`, `block-mount` `extroot`, or `sysupgrade`.
2. **Always guard flash & RAM on every optional install.** Re-check `free_flash_kb` (`df -Pk /`) before every package in a loop (preserve ≥8 MB free flash headroom) and scale memory-heavy services (`GOMEMLIMIT`, speedtest RAM payload) to `/proc/meminfo`.
3. **Never trust UCI alone for live status.** Always read runtime state from `luci-rpc` / `network.interface.dump` / `iwinfo` / `hostapd.*` and reconcile against UCI.
4. **Never break LuCI or hijack built-in interfaces.** Do not modify `/www/index.html` (except via the reversible `landing_set` backup flow), `/www/cgi-bin/luci`, existing `luci-*` ACL files, or pre-existing non-USB `network.wan`/`br-lan` interfaces.
5. **Never add a mandatory build toolchain** unless explicitly approved by the user — keeping `www/pocket-ap/` pure ES modules keeps iteration instant and offline-friendly.
6. **Always use rollback (`uciApplyRollback`)** for Hotspot, Wi-Fi Client, LAN, WAN, Bridged AP, Guest/Alt SSID, and Firewall writes (and 180s for DFS / 160 MHz).
7. **Preserve existing form edits during background polling**: views with editable forms must not clobber active user input on the 5-second telemetry tick (update dynamic widgets in place via `onUpdate`, only re-render forms on explicit Refresh/Save).
8. **Never block `rpcd`'s single-threaded `uloop` or rely on `popen()` in hot polling paths**: long-running scans or monitor captures belong in the frontend or a detached `/usr/libexec/` worker; high-frequency `rpcd` telemetry reads should use `ucode-mod-socket`, `require('uci')`, `require('nl80211')`, and direct `fs` reads.
9. **Remember `ucode` ≠ JS**: no `undefined` (use `null`), no destructuring, no `>>>`, and POSIX ERE only in `match()`.
