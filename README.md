# Pocket-AP

**A RaspAP-inspired travel router web interface built natively for OpenWrt.**

Pocket-AP brings the clean, mobile-friendly travel router workflow of [RaspAP](https://raspap.com/) (visual uplink/client topology, sidebar status LEDs, quick Wi-Fi repeater scan & join, dual-band hotspot + QR codes, VPN, AdGuard Home DoH ad-blocking, UniFi-inspired RF & app telemetry) directly to OpenWrt routers — while staying **100% synchronized with LuCI and live OpenWrt runtime state** over native `/ubus`.

![Pocket-AP Interface](https://raw.githubusercontent.com/chromefinch/pocket-AP/refs/heads/main/pocket-AP.png)
Runs cleanly alongside LuCI at **`http://<router-ip>/pocket-ap/`** without modifying or replacing LuCI at `/`.

## Highlights

- **LuCI-Truthful Live State**: Reconciles UCI configuration with live OpenWrt runtime APIs (`luci-rpc.getWirelessDevices`, `network.interface.dump`, `luci-rpc.getNetworkDevices`, `luci-rpc.getDHCPLeases`, `hostapd.*`, `uci.changes`) so APs, uplinks, and clients always match LuCI's real status.
- **OpenWrt 25.12+ Ready**: Tested on GL.iNet GL-MT3000 (Beryl AX) running OpenWrt 25.12.6 (`apk`, `ucode`, `firewall4`), with compatibility for 23.05 / 24.10.
- **Zero-Build, Zero-CDN, Offline-First**: Pure ES Modules + vanilla JS + CSS + inline SVGs. Works with zero internet connection (ideal before hotel captive portals).
- **Lockout Protection**: Risky changes (Wi-Fi AP, Repeater, LAN IP, WAN, Firewall) apply with OpenWrt's native `uci.apply` rollback timer and an interactive confirmation modal.
- **Travel Router Feature Set**:
  - **Dashboard**: RaspAP 3-column topology (Ethernet / Repeater / Tethering / Cellular -> Router -> Wireless & Wired Clients), Local/WAN IP tabs, band & service badges, and smoothed **Live Interface Throughput** SVG chart (`luci.getRealtimeStats`).
  - **Hotspot**: Dual-band 2.4 GHz & 5 GHz AP controls, WPA3/WPA2/Open, QR code sharing, advanced radio tuning, Bridged AP mode, automatic same-radio AP+STA channel/width sync (`pocket-ap-apsta`), and on-demand **15-second Multi-Pass Channel Utilization Survey** (average busy %, peak burst markers, noise floor, neighbor APs, cleanest channel recommendation).
  - **Wi-Fi Client (Repeater)**: Live `iwinfo` scan across all radios, one-click routed `wwan` join with firewall zone setup, Saved/Known travel profiles, per-network **Custom or Generated Client MAC** (applied at the 802.11 STA layer via UCI `wireless.<sta>.macaddr`), and **Automatic Captive Portal Login Mode** (`pocket-ap-portal`) with auto-restore watchdog.
  - **Client Survey**: Passive, read-only 802.11 survey of clients connected to nearby **Open & Enhanced Open (OWE Transition Mode)** networks with selectable bands (protecting your active Wi-Fi connection), rolling open-channel discovery, toggleable **Single Sweep** / **Continuous** modes, and sorting by **Network** and **Last Heard**.
  - **DHCP Server**: Connected devices with live Wi-Fi band & signal bars, DHCP pool config, static lease reservations.
  - **Networking**: WAN (DHCP/Static/PPPoE), LAN IP/subnet, USB tethering/device detection, Ping / DNS / Traceroute diagnostics.
  - **VPN**: WireGuard interface/peer status + `.conf` importer + Firewall Kill-Switch, OpenVPN & Tailscale status/install helpers.
  - **AdGuard Home**: Turnkey AdGuard Home auto-installed and configured by `deploy.sh` (`127.0.0.1:5353` DNS behind `dnsmasq` + Web UI `:3000`, encrypted DoH via Cloudflare & Quad9, active blocklists, custom rules, and automatic Captive Portal bypass/restore integration).
  - **Data Usage**: UniFi-inspired **Wireless RF Telemetry** (uplink SNR, airtime contention, 15s rolling TX retry %, talkiest Hotspot clients) and **Top Destinations & App Bandwidth** (`nf_conntrack` + AdGuard Home query log / `dnsmasq` CNAME-chain resolution + service attribution).
  - **System**: CPU/RAM/Temp/Flash telemetry, GL-MT3000 hardware side-switch configuration (`BTN_0`), init service controls, hostname/timezone/password, live system log, reboot, plus **LuCI (Advanced)** bridge & default landing page toggle.

## Quick Start

### Deploy to your OpenWrt router
```bash
bash ./scripts/deploy.sh 192.168.1.1 root
```
`deploy.sh` installs the static SPA, rpcd ACL & `ucode` plugin, helper scripts, `ucode-mod-socket`, and configures **AdGuard Home** automatically. Then open **`http://192.168.1.1/pocket-ap/`** and sign in with your OpenWrt `root` credentials (leave password blank on a fresh OpenWrt install).

### Local Development
```bash
# Proxy /ubus to a live router for instant edit-and-refresh:
python3 scripts/dev_server.py --proxy http://192.168.1.1 --port 8080

# Or run completely offline with realistic GL-MT3000 mock data:
python3 scripts/dev_server.py --mock --port 8080
```

### Verify Against Live Router
```bash
python3 tests/test_router_ubus.py http://192.168.1.1
```

### Uninstall (leaves LuCI untouched)
```bash
bash ./scripts/uninstall.sh 192.168.1.1 root
```

## Architecture & Multi-Agent Guide

See [`theory.md`](./theory.md) for the full design philosophy, OpenWrt 25.12 & `mt76` invariants, code section contracts, and roadmap.
