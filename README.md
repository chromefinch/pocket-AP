# Pocket-AP

A travel-router web UI for OpenWrt, inspired by [RaspAP](https://raspap.com/).

Pocket-AP runs alongside LuCI at `http://<router-ip>/pocket-ap/` without modifying or replacing LuCI at `/`. It talks directly to OpenWrt over `/ubus` so interface, wireless, and client state always match LuCI.

![Pocket-AP Interface](https://raw.githubusercontent.com/chromefinch/pocket-AP/refs/heads/main/pocket-AP.png)

## Why Pocket-AP

- **Synchronized with LuCI**: Merges UCI config with live OpenWrt runtime state (`luci-rpc`, `network.interface`, `hostapd`, `iwinfo`).
- **Offline-first & lightweight**: Plain ES modules, vanilla JS, CSS, and inline SVGs. No build step, no CDN dependencies, responsive on mobile.
- **Built-in rollback protection**: Risky network and radio changes use OpenWrt's native `uci.apply` rollback timer with an in-browser confirmation modal.
- **Tested on OpenWrt 25.12**: Verified on GL.iNet GL-MT3000 (Beryl AX), Netgear R6220 (AC1200), and Raspberry Pi 5 running upstream OpenWrt `25.12.x` (`apk`, `ucode`, `firewall4`), compatible with 23.05 and 24.10.

## Features

- **Dashboard**: Uplink-to-client topology (Ethernet, USB NIC WAN, USB tether, Wi-Fi repeater, cellular), local/WAN IP views, auto-matched CAD hardware illustrations, and live throughput graphing.
- **Hotspot**: Dual/tri-band AP controls (hardware-aware Wi-Fi 4/5/6/6E modes, operating band switcher for multi-band radios, 6 GHz PSC channels & opt-in 6 GHz `NO-IR` regulatory unlock for MT7922/Wi-Fi 6E cards, HE160/DFS guidance, `PCIe` / `USB` / `Built-in` radio badges), Isolated Guest Wi-Fi (`br-guest` subnet + strict firewall) and Extra/Alt LAN SSID, Wi-Fi QR codes, bridged AP mode, same-radio AP+STA sync, and a 3-sweep multi-pass channel utilization survey.
- **Wi-Fi Client (Repeater)**: Live network scan, saved travel profiles, per-network custom/random client MAC, per-network outbound TTL / IPv6 hop-limit spoofing (`nftables`), automatic Captive Portal Login Mode, and hotel/airport captive portal auto-login helpers with 24h session keep-alive.
- **USB Tethering, USB Wi-Fi & USB NIC WAN**: Plug-and-play iOS (`ipheth` + `usbmuxd`) and Android (`rndis`, `cdc_ncm`, `cdc_ether`) smartphone tethering with independent outbound TTL spoofing, auto-installed top-5 OpenWrt USB Wi-Fi drivers (`mt76x2u`, `mt7921u`, `rtl8xxxu`, `rtw88-8822bu`, `rt2800-usb` + hardware-matched extras on ≥26 MB free flash with a strict 8 MB free-flash safety floor), and plug-and-play USB Ethernet NIC WAN (`r8152`, ASIX, etc.) auto-attach for single-NIC boards like Raspberry Pi.
- **VPN & DNS**: WireGuard `.conf` import, firewall kill-switch, clean ON→OFF route/DNS transition recovery, OpenVPN/Tailscale status, and turnkey AdGuard Home setup (DoH, blocklists, custom rules, captive portal bypass — auto-skipped on compact flash/RAM routers).
- **Client Survey & Telemetry**: Passive Open/OWE client survey, RF stats (SNR, airtime, TX retries), top destination/app bandwidth breakdown, and a self-hosted local OpenSpeedTest (`/speedtest/`) for testing Wi-Fi / LAN throughput directly to the router.
- **System & LuCI Bridge**: CPU/RAM/thermal telemetry, GL-MT3000 hardware side-switch actions, DHCP/static leases, network diagnostics, and a quick switch between Pocket-AP and LuCI.

## Device Support & Tiered Install

> **Note:** Pocket-AP has been tested on the **GL.iNet GL-MT3000 (Beryl AX)**, **Netgear R6220 (AC1200)**, and **Raspberry Pi 5** (with MediaTek MT7922 PCIe Wi-Fi 6E, MT7612U USB 3.0 Wi-Fi, and USB Gigabit NIC WAN) running upstream OpenWrt `25.12.x`. Everything else below is untested and listed based on shared OpenWrt/platform compatibility.

Because Pocket-AP is architecture-independent (`ucode`, `ubus`, `firewall4`, vanilla JS), it runs on most routers running **upstream OpenWrt 23.05 / 24.10 / 25.12+**. `deploy.sh` probes RAM, free overlay flash, and USB/GPIO hardware up front and automatically selects a safe install tier—prioritizing practical travel-router functionality first and gating memory/flash-heavy add-ons so compact hardware cannot crash or run out of flash:

| Tier | Hardware Threshold | What Gets Installed | Skipped Add-ons (Hardware Note) |
| :--- | :--- | :--- | :--- |
| **Tier 1 — Core** (`core`) | `<220 MB RAM` or `<16 MB free flash` (min 2 MB free) | Practical core UI + `rpcd`, Hotspot/Guest/Alt SSID, Repeater, MAC/TTL, Captive Portal + Auto-Login, DHCP/Diagnostics, LuCI Bridge (+ WireGuard if ≥6 MB free, USB tether if ≥8 MB free, plugged-in USB Wi-Fi match if ≥10 MB free) | **OpenSpeedTest** (omitted on <220 MB RAM—6 parallel streams + tmpfs payload can OOM-crash 128 MB routers like the Netgear R6220), **AdGuard Home**, **Top-5 USB Wi-Fi bundle** |
| **Tier 2 — Standard** (`standard`) | `≥220 MB RAM` & `16–49 MB free flash` | Everything in Tier 1 + WireGuard + USB Tethering + RAM-scaled **OpenSpeedTest** (12–30 MiB) + **Top-5 USB Wi-Fi bundle** (if ≥26 MB free, 8 MB safety floor) | **AdGuard Home** (requires ≥50 MB free flash) |
| **Tier 3 — Full** (`full`) | `≥220 MB RAM` & `≥50 MB free flash` | Everything in Tier 2 + **AdGuard Home** (DoH & blocklists with RAM-scaled `GOMEMLIMIT`) | None (hardware-specific features like `BTN_0` slide switch and 6 GHz unlock activate only on matching hardware) |

| Device | Target / Platform | Tier / Status | Notes |
| :--- | :--- | :--- | :--- |
| **GL.iNet GL-MT3000 (Beryl AX)** | `mediatek/filogic` (`mt76`) | **Tier 3 — Tested** | Primary dev hardware (OpenWrt 25.12.6, 512 MB RAM); full support including `BTN_0` side switch, HE160, AdGuard Home & 30 MiB OpenSpeedTest |
| **Netgear R6220 (AC1200)** | `ramips/mt7621` (`mt7603e`/`mt76x2e`) | **Tier 1 — Tested** | OpenWrt 25.12.6 (128 MB RAM / 16 MB overlay); full core UI, Wi-Fi 5 (VHT80/HT40), Guest & Alt SSIDs; **hardware limitation:** OpenSpeedTest & AdGuard Home auto-omitted (128 MB RAM cannot safely sustain OpenSpeedTest's parallel streams) |
| **Raspberry Pi 5** | `bcm27xx/bcm2712` | **Tier 3 — Tested** | OpenWrt 25.12.5 (4 GB RAM); full stack (AdGuard Home, 30 MiB OpenSpeedTest, WireGuard, USB tethering), plug-and-play USB Ethernet NIC WAN (`r8152`/ASIX), PCIe Wi-Fi 6E (`mt7921e`/MT7922 + 6 GHz unlock), and USB Wi-Fi (`mt76x2u`/MT7612U) |
| **Cudy TR3000** | `mediatek/filogic` (`mt76`) | Tier 3 — Likely (untested) | Nearly identical MT7981B + Wi-Fi 6 hardware to the GL-MT3000 (256 MB RAM → 12 MiB SpeedTest / 80 MiB AdGuard limit) |
| **GL.iNet GL-MT6000 (Flint 2)** | `mediatek/filogic` (`mt76`) | Tier 3 — Likely (untested) | Same Filogic/`mt76` stack with 1 GB RAM & 8 GB eMMC |
| **OpenWrt One / Banana Pi BPI-R3 Mini** | `mediatek/filogic` (`mt76`) | Tier 3 — Likely (untested) | Same Filogic/`mt76` stack with ample RAM/flash |
| **GL.iNet GL-A1300 (Slate Plus) / GL-AXT1800** | `ipq40xx` / `qualcommax` | Tier 2/3 — Likely (untested) | Requires upstream OpenWrt 23.05+ (not stock GL.iNet 21.02/`iptables` firmware) |
| **GL.iNet GL-MT1300 (Beryl) / GL-AR750S** | `ramips` / `ath79` | Tier 1 — Likely (untested) | 128–256 MB RAM / compact flash; Tier 1 Core installs practical travel features safely while skipping heavy add-ons |
| **Raspberry Pi 4 / x86_64 (OpenWrt)** | `bcm27xx` / `x86` | Tier 3 — Likely (untested) | Full networking/VPN/tethering/AdGuard/SpeedTest + auto USB-NIC WAN; Wi-Fi features depend on Wi-Fi adapter driver |

*Hardware-specific notes: the physical side-switch handler (`BTN_0`) is specific to the GL-MT3000. On Raspberry Pi 5 with MediaTek PCIe Wi-Fi (`mt7921e`/MT7922), add `dtparam=pciex1`, `dtoverlay=pcie-32bit-dma-pi5`, and `dtoverlay=pciex1-compat-pi5,no-mip` in `/boot/config.txt` plus `coherent_pool=8M` in `/boot/cmdline.txt`. The dashboard auto-selects matching CAD-style vector illustrations by OpenWrt `board_name` for the GL-MT3000, GL-AXT1800, GL-MT6000, GL-MT2500 (Brume 2), GL-A1300/AR750S/MT1300, Cudy TR3000, Netgear R6220 (AC1200), OpenWrt One, Banana Pi, Raspberry Pi 5 (PCIe/USB-NIC build), and Raspberry Pi (falling back to a generic isometric router graphic for other boards). Stock GL.iNet vendor firmware based on older OpenWrt/`iptables` is not supported.*

## Quick Start

### Deploy to an OpenWrt router
```bash
# Auto-detect hardware tier (Core / Standard / Full) and deploy safely
bash ./scripts/deploy.sh 192.168.1.1 root

# Optional: inspect detected hardware & tier plan without changing anything
bash ./scripts/deploy.sh --dry-run 192.168.1.1 root

# Optional: force a lightweight Tier 1 (Core) install on any device
bash ./scripts/deploy.sh --tier=core 192.168.1.1 root
```
Then open `http://192.168.1.1/pocket-ap/` and sign in with your OpenWrt `root` credentials.

### Local development
```bash
# Proxy /ubus to a live router
python3 scripts/dev_server.py --proxy http://192.168.1.1 --port 8080

# Or run offline with mock GL-MT3000 data
python3 scripts/dev_server.py --mock --port 8080
```

### Uninstall
```bash
# Remove Pocket-AP cleanly (leaves LuCI untouched)
bash ./scripts/uninstall.sh 192.168.1.1 root
```

## Documentation

See [`theory.md`](./theory.md) for architecture details, OpenWrt 25.12 / `mt76` implementation notes, and the feature roadmap.

## License

Released under the [MIT License](./LICENSE). Bundled OpenSpeedTest assets in `www/speedtest/` are also MIT licensed (see [`www/speedtest/License.md`](./www/speedtest/License.md)).
