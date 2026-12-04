# Pocket-AP

A travel-router web UI for OpenWrt, inspired by [RaspAP](https://raspap.com/).

Pocket-AP runs alongside LuCI at `http://<router-ip>/pocket-ap/` without modifying or replacing LuCI at `/`. It talks directly to OpenWrt over `/ubus` so interface, wireless, and client state always match LuCI.

![Pocket-AP Interface](https://raw.githubusercontent.com/chromefinch/pocket-AP/refs/heads/main/pocket-AP.png)

## Why Pocket-AP

- **Synchronized with LuCI**: Merges UCI config with live OpenWrt runtime state (`luci-rpc`, `network.interface`, `hostapd`, `iwinfo`).
- **Offline-first & lightweight**: Plain ES modules, vanilla JS, CSS, and inline SVGs. No build step, no CDN dependencies, responsive on mobile.
- **Built-in rollback protection**: Risky network and radio changes use OpenWrt's native `uci.apply` rollback timer with an in-browser confirmation modal.
- **Tested on OpenWrt 25.12**: Developed on a GL.iNet GL-MT3000 (Beryl AX) running OpenWrt 25.12.6 (`apk`, `ucode`, `firewall4`), compatible with 23.05 and 24.10.

## Features

- **Dashboard**: Uplink-to-client topology (Ethernet, USB tether, Wi-Fi repeater, cellular), local/WAN IP views, and live throughput graphing.
- **Hotspot**: Dual-band 2.4 GHz / 5 GHz AP controls (including HE160 and DFS channels), Wi-Fi QR codes, bridged AP mode, same-radio AP+STA sync, and a 15-second multi-pass channel utilization survey.
- **Wi-Fi Client (Repeater)**: Live network scan, saved travel profiles, per-network custom/random client MAC, per-network outbound TTL / IPv6 hop-limit spoofing (`nftables`), automatic Captive Portal Login Mode, and hotel/airport captive portal auto-login helpers with 24h session keep-alive.
- **USB Smartphone Tethering**: Plug-and-play iOS (`ipheth` + `usbmuxd`) and Android (`rndis`, `cdc_ncm`, `cdc_ether`) tethering with hotplug auto-attach and independent outbound TTL spoofing.
- **VPN & DNS**: WireGuard `.conf` import and firewall kill-switch, OpenVPN/Tailscale status, and turnkey AdGuard Home setup (DoH, blocklists, custom rules, and automatic captive portal bypass).
- **Client Survey & Telemetry**: Passive Open/OWE client survey, RF stats (SNR, airtime, TX retries), top destination/app bandwidth breakdown, and a self-hosted local OpenSpeedTest (`/speedtest/`) for testing Wi-Fi / LAN throughput directly to the router.
- **System & LuCI Bridge**: CPU/RAM/thermal telemetry, GL-MT3000 hardware side-switch actions, DHCP/static leases, network diagnostics, and a quick switch between Pocket-AP and LuCI.

## Device Support

> **Note:** Pocket-AP has **only been tested on a GL.iNet GL-MT3000 (Beryl AX)** running upstream OpenWrt `25.12.6`. Everything else below is untested and listed based on shared OpenWrt/platform compatibility.

Because Pocket-AP is architecture-independent (`ucode`, `ubus`, `firewall4`, vanilla JS), it should run on most routers running **upstream OpenWrt 23.05 / 24.10 / 25.12+**. For the full feature set (AdGuard Home + 30 MiB OpenSpeedTest RAM payload + USB tethering), **≥256 MB RAM and ≥32 MB free flash** are recommended; the core web UI and `rpcd` plugin alone take <1 MB.

| Device | Target / Platform | Status | Notes |
| :--- | :--- | :--- | :--- |
| **GL.iNet GL-MT3000 (Beryl AX)** | `mediatek/filogic` (`mt76`) | **Tested** | Primary dev hardware (OpenWrt 25.12.6); full support including `BTN_0` side switch & HE160 |
| **Cudy TR3000** | `mediatek/filogic` (`mt76`) | Likely (untested) | Nearly identical MT7981B + Wi-Fi 6 hardware to the GL-MT3000 |
| **GL.iNet GL-MT6000 (Flint 2)** | `mediatek/filogic` (`mt76`) | Likely (untested) | Same Filogic/`mt76` stack with extra RAM/flash |
| **OpenWrt One / Banana Pi BPI-R3 Mini** | `mediatek/filogic` (`mt76`) | Likely (untested) | Same Filogic/`mt76` stack |
| **GL.iNet GL-A1300 (Slate Plus) / GL-AXT1800** | `ipq40xx` / `qualcommax` | Likely (untested) | Requires upstream OpenWrt 23.05+ (not stock GL.iNet 21.02/`iptables` firmware) |
| **GL.iNet GL-MT1300 (Beryl) / GL-AR750S** | `ramips` / `ath79` | Partial (untested) | Core UI should work; tight RAM/flash for AdGuard Home & OpenSpeedTest payload |
| **Raspberry Pi 4 / 5 / x86_64 (OpenWrt)** | `bcm27xx` / `x86` | Likely (untested) | Full networking/VPN/tethering/AdGuard/SpeedTest; Wi-Fi features depend on Wi-Fi adapter driver |

*Hardware-specific notes: the physical side-switch handler (`BTN_0`) is specific to the GL-MT3000. The dashboard auto-selects matching CAD-style vector illustrations by OpenWrt `board_name` for the GL-MT3000, GL-AXT1800, GL-MT6000, GL-MV1000/MT2500 (Brume), GL-A1300/AR750S/MT1300, Cudy TR3000, OpenWrt One, and Raspberry Pi (falling back to a generic isometric router graphic for other boards). Stock GL.iNet vendor firmware based on older OpenWrt/`iptables` is not supported.*

## Quick Start

### Deploy to an OpenWrt router
```bash
bash ./scripts/deploy.sh 192.168.1.1 root
```
Then open `http://192.168.1.1/pocket-ap/` and sign in with your OpenWrt `root` credentials.

### Local development
```bash
# Proxy /ubus to a live router
python3 scripts/dev_server.py --proxy http://192.168.1.1 --port 8080

# Or run offline with mock GL-MT3000 data
python3 scripts/dev_server.py --mock --port 8080
```

### Verify & uninstall
```bash
# Run live ubus/HTTP checks
python3 tests/test_router_ubus.py http://192.168.1.1

# Remove Pocket-AP (leaves LuCI untouched)
bash ./scripts/uninstall.sh 192.168.1.1 root
```

## Documentation

See [`theory.md`](./theory.md) for architecture details, OpenWrt 25.12 / `mt76` implementation notes, and the feature roadmap.
