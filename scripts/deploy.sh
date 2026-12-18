#!/usr/bin/env bash
set -euo pipefail

ROUTER=""
USER=""
DRY_RUN=0
REQ_TIER="auto"

usage() {
  cat <<'EOF'
Usage: ./scripts/deploy.sh [options] [router_ip] [user]

Options:
  --dry-run                  Probe router hardware & print the tiered install plan without making changes
  --tier=auto|core|standard|full
                             Override automatic hardware tier detection (default: auto)
  -h, --help                 Show this help message

Hardware Install Tiers (auto-detected from RAM & free overlay flash):
  Tier 1 (core)     <220 MB RAM or <16 MB free flash
                    Practical core UI, Hotspot/Guest/Alt SSID, Repeater, MAC/TTL, Captive Portal,
                    DHCP/Diagnostics, LuCI Bridge (+ WireGuard/USB tether if flash permits).
                    Skips OpenSpeedTest (prevents OOM crashes on 128 MB routers) & AdGuard Home.
  Tier 2 (standard) >=220 MB RAM & 16–49 MB free flash
                    Everything in Core + WireGuard + USB Tethering + RAM-scaled OpenSpeedTest
                    (+ Top-5 USB Wi-Fi drivers if >=26 MB free flash). Skips AdGuard Home.
  Tier 3 (full)     >=220 MB RAM & >=50 MB free flash
                    Everything in Standard + AdGuard Home (DoH & blocklists, RAM-scaled GOMEMLIMIT).
EOF
}

for arg in "$@"; do
  case "$arg" in
    --dry-run)
      DRY_RUN=1
      ;;
    --tier=*)
      REQ_TIER="${arg#--tier=}"
      case "$REQ_TIER" in
        auto|core|standard|full) ;;
        *) echo "ERROR: invalid --tier value '$REQ_TIER' (expected auto|core|standard|full)" >&2; exit 1 ;;
      esac
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "ERROR: unknown option '$arg'" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [ -z "$ROUTER" ]; then
        ROUTER="$arg"
      elif [ -z "$USER" ]; then
        USER="$arg"
      else
        echo "ERROR: unexpected argument '$arg'" >&2
        exit 1
      fi
      ;;
  esac
done

ROUTER="${ROUTER:-192.168.1.1}"
USER="${USER:-root}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

# Use a single multiplexed SSH ControlMaster connection so password-protected
# routers prompt at most ONCE (and never conflict with piped tar streams).
CTL_SOCK="/tmp/pocket-ap-ssh-$$.sock"
PROBE_TMP="/tmp/pocket-ap-probe-$$.out"
SSH_OPTS=(
  -o StrictHostKeyChecking=accept-new
  -o ControlMaster=auto
  -o "ControlPath=${CTL_SOCK}"
  -o ControlPersist=60
)

cleanup() {
  ssh -S "${CTL_SOCK}" -O exit "${USER}@${ROUTER}" >/dev/null 2>&1 || true
  rm -f "${CTL_SOCK}" "${PROBE_TMP}"
}
trap cleanup EXIT

echo "==> Connecting to ${USER}@${ROUTER} ..."

# Open the single master SSH connection up front (supports interactive TTY,
# SSH keys, or optional SSH_PASS env var via sshpass / macOS built-in expect).
if [ -n "${SSH_PASS:-}" ]; then
  if command -v sshpass >/dev/null 2>&1; then
    SSHPASS="${SSH_PASS}" sshpass -e ssh "${SSH_OPTS[@]}" -fN "${USER}@${ROUTER}"
  elif command -v expect >/dev/null 2>&1; then
    SSH_PASS="${SSH_PASS}" CTL_SOCK="${CTL_SOCK}" TARGET="${USER}@${ROUTER}" expect -c '
      set timeout 20
      log_user 0
      spawn ssh -o StrictHostKeyChecking=accept-new -o ControlMaster=yes -o "ControlPath=$env(CTL_SOCK)" -o ControlPersist=60 -fN "$env(TARGET)"
      expect {
        -re "(?i)password:" { send -- "$env(SSH_PASS)\r"; exp_continue }
        -re "(?i)yes/no" { send -- "yes\r"; exp_continue }
        eof {}
      }
      lassign [wait] pid spawnid os_error exit_code
      exit $exit_code
    '
  else
    ssh "${SSH_OPTS[@]}" -fN "${USER}@${ROUTER}"
  fi
else
  ssh "${SSH_OPTS[@]}" -fN "${USER}@${ROUTER}"
fi

rssh() {
  ssh -o "ControlPath=${CTL_SOCK}" -o ControlMaster=no "${USER}@${ROUTER}" "$@"
}

# 0. Hardware & Safety Pre-Flight Probe (read-only; runs before modifying a single file)
rssh 'sh -s' > "${PROBE_TMP}" <<'PROBE_EOF'
  IS_OPENWRT=0
  [ -x /sbin/uci ] && [ -x /bin/ubus ] && IS_OPENWRT=1

  ROOT_RW=0
  if touch /tmp/.pocket-ap-probe 2>/dev/null; then
    rm -f /tmp/.pocket-ap-probe
  fi
  if awk '$2 == "/" && $4 ~ /(^|,)rw(,|$)/ { found=1 } END { exit !found }' /proc/mounts 2>/dev/null; then
    ROOT_RW=1
  fi

  SYSUPG_BUSY=0
  pidof sysupgrade >/dev/null 2>&1 && SYSUPG_BUSY=1

  MEM_KB="$(awk '/^MemTotal:/ { print $2; exit }' /proc/meminfo 2>/dev/null || echo 0)"
  FLASH_KB="$(df -Pk / 2>/dev/null | awk 'NR==2 { print $4 }')"
  case "$MEM_KB" in ''|*[!0-9]*) MEM_KB=0 ;; esac
  case "$FLASH_KB" in ''|*[!0-9]*) FLASH_KB=0 ;; esac

  HAS_USB=0
  [ -d /sys/bus/usb/devices ] && HAS_USB=1

  HAS_SLIDE_SW=0
  if [ -r /sys/kernel/debug/gpio ] && grep -q '|mode' /sys/kernel/debug/gpio 2>/dev/null; then
    HAS_SLIDE_SW=1
  fi

  HAS_EXISTING_SPA=0
  [ -d /www/pocket-ap ] && HAS_EXISTING_SPA=1

  BOARD_MODEL="$(cat /tmp/sysinfo/model 2>/dev/null | tr '\n\r' ' ' | sed 's/ *$//' || echo 'OpenWrt Router')"
  OPENWRT_VER="$(grep '^DISTRIB_DESCRIPTION=' /etc/openwrt_release 2>/dev/null | head -n 1 | cut -d= -f2- | tr -d '\047\042')"
  [ -z "$OPENWRT_VER" ] && OPENWRT_VER="$(grep '^PRETTY_NAME=' /etc/os-release 2>/dev/null | head -n 1 | cut -d= -f2- | tr -d '\047\042')"
  [ -z "$OPENWRT_VER" ] && OPENWRT_VER="OpenWrt"

  printf 'IS_OPENWRT=%s\nROOT_RW=%s\nSYSUPG_BUSY=%s\nMEM_KB=%s\nFLASH_KB=%s\nHAS_USB=%s\nHAS_SLIDE_SW=%s\nHAS_EXISTING_SPA=%s\nBOARD_MODEL=%s\nOPENWRT_VER=%s\n' \
    "$IS_OPENWRT" "$ROOT_RW" "$SYSUPG_BUSY" "$MEM_KB" "$FLASH_KB" "$HAS_USB" "$HAS_SLIDE_SW" "$HAS_EXISTING_SPA" "$BOARD_MODEL" "$OPENWRT_VER"
PROBE_EOF
PROBE_OUT="$(cat "${PROBE_TMP}")"

probe_val() {
  printf '%s\n' "$PROBE_OUT" | sed -n "s/^${1}=//p" | head -n 1
}

IS_OPENWRT="$(probe_val IS_OPENWRT)"
ROOT_RW="$(probe_val ROOT_RW)"
SYSUPG_BUSY="$(probe_val SYSUPG_BUSY)"
MEM_KB="$(probe_val MEM_KB)"
FLASH_KB="$(probe_val FLASH_KB)"
HAS_USB="$(probe_val HAS_USB)"
HAS_SLIDE_SW="$(probe_val HAS_SLIDE_SW)"
HAS_EXISTING_SPA="$(probe_val HAS_EXISTING_SPA)"
BOARD_MODEL="$(probe_val BOARD_MODEL)"
OPENWRT_VER="$(probe_val OPENWRT_VER)"

case "$MEM_KB" in ''|*[!0-9]*) MEM_KB=0 ;; esac
case "$FLASH_KB" in ''|*[!0-9]*) FLASH_KB=0 ;; esac
MEM_MB=$((MEM_KB / 1024))
FLASH_MB=$((FLASH_KB / 1024))

if [ "$IS_OPENWRT" != "1" ]; then
  echo "ERROR: Target ${ROUTER} does not appear to be an OpenWrt system (missing /sbin/uci or /bin/ubus). Aborting safely." >&2
  exit 1
fi
if [ "$ROOT_RW" != "1" ]; then
  echo "ERROR: Target root filesystem (/) is mounted read-only. Aborting before making any changes." >&2
  exit 1
fi
if [ "$SYSUPG_BUSY" = "1" ]; then
  echo "ERROR: Target is currently running sysupgrade. Wait for reboot and re-run deploy.sh." >&2
  exit 1
fi
if [ "$FLASH_KB" -lt 2048 ] && [ "$HAS_EXISTING_SPA" != "1" ]; then
  echo "ERROR: Insufficient free flash (${FLASH_MB} MB free; need >=2 MB for core UI). Aborting safely." >&2
  exit 1
fi

# Determine hardware capability tier (practical core first; heavy add-ons gated by RAM & flash)
if [ "$REQ_TIER" = "auto" ]; then
  if [ "$MEM_KB" -lt 220000 ] || [ "$FLASH_KB" -lt 16000 ]; then
    TIER="core"
  elif [ "$FLASH_KB" -lt 50000 ]; then
    TIER="standard"
  else
    TIER="full"
  fi
else
  TIER="$REQ_TIER"
fi

INSTALL_SPEEDTEST=0
INSTALL_ADGUARD=0
INSTALL_WIFI_BUNDLE=0
TIER_LABEL="Tier 1 — Core (Compact Hardware)"

case "$TIER" in
  core)
    TIER_LABEL="Tier 1 — Core (Compact Hardware)"
    INSTALL_SPEEDTEST=0
    INSTALL_ADGUARD=0
    INSTALL_WIFI_BUNDLE=0
    ;;
  standard)
    TIER_LABEL="Tier 2 — Standard"
    [ "$MEM_KB" -ge 220000 ] && INSTALL_SPEEDTEST=1
    INSTALL_ADGUARD=0
    [ "$HAS_USB" = "1" ] && [ "$FLASH_KB" -ge 26000 ] && INSTALL_WIFI_BUNDLE=1
    ;;
  full)
    TIER_LABEL="Tier 3 — Full"
    [ "$MEM_KB" -ge 220000 ] && INSTALL_SPEEDTEST=1
    [ "$MEM_KB" -ge 220000 ] && [ "$FLASH_KB" -ge 50000 ] && INSTALL_ADGUARD=1
    [ "$HAS_USB" = "1" ] && [ "$FLASH_KB" -ge 26000 ] && INSTALL_WIFI_BUNDLE=1
    ;;
esac

# Enforce hardware safety floor even if --tier=full was forced on a 128 MB router
if [ "$REQ_TIER" != "auto" ] && [ "$MEM_KB" -lt 220000 ]; then
  echo "WARN: Device has ${MEM_MB} MB RAM (<220 MB). Downgrading to Tier 1 (Core) and keeping OpenSpeedTest/AdGuard Home disabled to prevent OOM crashes."
  TIER="core"
  TIER_LABEL="Tier 1 — Core (Compact Hardware)"
  INSTALL_SPEEDTEST=0
  INSTALL_ADGUARD=0
  INSTALL_WIFI_BUNDLE=0
fi

echo ""
echo "==> Target Hardware Pre-Flight"
echo "    Device:         ${BOARD_MODEL}"
echo "    Firmware:       ${OPENWRT_VER}"
echo "    Resources:      ${MEM_MB} MB RAM, ${FLASH_MB} MB free flash, USB=$([ "$HAS_USB" = "1" ] && echo yes || echo no), SlideSwitch=$([ "$HAS_SLIDE_SW" = "1" ] && echo yes || echo no)"
echo "    Install Tier:   ${TIER_LABEL}"
echo "    Core UI + RPC:  Enabled (Hotspot, Guest/Alt SSID, Repeater, MAC/TTL, Portal, DHCP, VPN UI, Diagnostics)"
echo "    OpenSpeedTest:  $([ "$INSTALL_SPEEDTEST" = "1" ] && echo "Enabled (RAM-scaled payload)" || echo "Skipped — requires >=220 MB RAM to prevent OOM crashes on compact routers")"
echo "    AdGuard Home:   $([ "$INSTALL_ADGUARD" = "1" ] && echo "Enabled (DoH + RAM-scaled GOMEMLIMIT)" || echo "Skipped — requires >=220 MB RAM & >=50 MB free flash")"
echo "    USB Wi-Fi Pack: $([ "$INSTALL_WIFI_BUNDLE" = "1" ] && echo "Top-5 drivers + plugged-in matches (8 MB flash floor)" || echo "Plugged-in adapter match only if >=10 MB free flash (Top-5 bundle needs >=26 MB)")"
echo ""

if [ "$DRY_RUN" = "1" ]; then
  echo "==> Dry-run complete. No changes were made to ${ROUTER}."
  exit 0
fi

echo "==> Deploying Pocket-AP (${TIER_LABEL}) to ${USER}@${ROUTER} ..."

# 1. Deploy static web apps (always /www/pocket-ap; /www/speedtest only on Tier 2/3)
rssh 'mkdir -p /www/pocket-ap /www/cgi-bin /usr/share/rpcd/acl.d /usr/share/rpcd/ucode /usr/libexec /etc/pocket-ap /etc/hotplug.d/iface /etc/hotplug.d/net /etc/rc.button /etc/init.d'
if [ "$INSTALL_SPEEDTEST" = "1" ]; then
  tar -C "${ROOT_DIR}/www" -cf - pocket-ap speedtest | rssh 'rm -rf /www/pocket-ap /www/speedtest && tar -C /www -xf - && chown -R root:root /www/pocket-ap /www/speedtest'
else
  tar -C "${ROOT_DIR}/www" -cf - pocket-ap | rssh 'rm -rf /www/pocket-ap /www/speedtest /tmp/pocket-ap-speedtest /www/cgi-bin/ost-upload /etc/init.d/pocket-ap-speedtest && tar -C /www -xf - && chown -R root:root /www/pocket-ap'
fi

# 2. Deploy rpcd ACL, ucode backend plugin, and tier-appropriate helpers/hooks
BACKEND_FILES=(
  usr/share/rpcd/acl.d/pocket-ap.json
  usr/share/rpcd/ucode/pocket-ap
  usr/libexec/pocket-ap-portal
  usr/libexec/pocket-ap-portal-autologin
  usr/libexec/pocket-ap-apsta
  usr/libexec/pocket-ap-switch
  usr/libexec/pocket-ap-adguard
  usr/libexec/pocket-ap-client-survey
  usr/libexec/pocket-ap-ttl
  usr/libexec/pocket-ap-tether
  usr/libexec/pocket-ap-regdb
  etc/init.d/pocket-ap-portal-keepalive
  etc/init.d/pocket-ap-regdb
  etc/hotplug.d/iface/95-pocket-ap-portal
  etc/hotplug.d/iface/96-pocket-ap-apsta
  etc/hotplug.d/iface/97-pocket-ap-adguard
  etc/hotplug.d/iface/98-pocket-ap-wg-route
  etc/hotplug.d/net/94-pocket-ap-usb-wan
  etc/hotplug.d/net/95-pocket-ap-tether
)
if [ "$INSTALL_SPEEDTEST" = "1" ]; then
  BACKEND_FILES+=(
    www/cgi-bin/ost-upload
    etc/init.d/pocket-ap-speedtest
  )
fi
if [ "$HAS_SLIDE_SW" = "1" ]; then
  BACKEND_FILES+=(
    etc/rc.button/BTN_0
  )
fi

tar -C "${ROOT_DIR}/openwrt/files" -cf - "${BACKEND_FILES[@]}" | rssh 'tar -C / -xf -'

# 3. Enforce permissions, auto-bind USB WAN on single-NIC SBCs, install tier-matched packages, record hardware tier manifest, and reload rpcd
{
  printf "POCKET_AP_TIER='%s'\n" "$TIER"
  printf "POCKET_AP_TIER_LABEL='%s'\n" "$TIER_LABEL"
  printf "POCKET_AP_INSTALL_SPEEDTEST='%s'\n" "$INSTALL_SPEEDTEST"
  printf "POCKET_AP_INSTALL_ADGUARD='%s'\n" "$INSTALL_ADGUARD"
  printf "POCKET_AP_INSTALL_WIFI_BUNDLE='%s'\n" "$INSTALL_WIFI_BUNDLE"
  printf "POCKET_AP_HAS_SLIDE_SW='%s'\n" "$HAS_SLIDE_SW"
  cat <<'REMOTE_EOF'
  for _f in \
    /usr/share/rpcd/acl.d/pocket-ap.json \
    /usr/share/rpcd/ucode/pocket-ap \
    /usr/libexec/pocket-ap-portal \
    /usr/libexec/pocket-ap-portal-autologin \
    /usr/libexec/pocket-ap-apsta \
    /usr/libexec/pocket-ap-switch \
    /usr/libexec/pocket-ap-adguard \
    /usr/libexec/pocket-ap-client-survey \
    /usr/libexec/pocket-ap-ttl \
    /usr/libexec/pocket-ap-tether \
    /usr/libexec/pocket-ap-regdb \
    /www/cgi-bin/ost-upload \
    /etc/init.d/pocket-ap-speedtest \
    /etc/init.d/pocket-ap-portal-keepalive \
    /etc/init.d/pocket-ap-regdb \
    /etc/rc.button/BTN_0 \
    /etc/hotplug.d/iface/95-pocket-ap-portal \
    /etc/hotplug.d/iface/96-pocket-ap-apsta \
    /etc/hotplug.d/iface/97-pocket-ap-adguard \
    /etc/hotplug.d/iface/98-pocket-ap-wg-route \
    /etc/hotplug.d/net/94-pocket-ap-usb-wan \
    /etc/hotplug.d/net/95-pocket-ap-tether; do
    [ -e "$_f" ] || continue
    chown root:root "$_f"
  done
  chmod 644 /usr/share/rpcd/acl.d/pocket-ap.json /usr/share/rpcd/ucode/pocket-ap
  for _x in \
    /usr/libexec/pocket-ap-portal \
    /usr/libexec/pocket-ap-portal-autologin \
    /usr/libexec/pocket-ap-apsta \
    /usr/libexec/pocket-ap-switch \
    /usr/libexec/pocket-ap-adguard \
    /usr/libexec/pocket-ap-client-survey \
    /usr/libexec/pocket-ap-ttl \
    /usr/libexec/pocket-ap-tether \
    /usr/libexec/pocket-ap-regdb \
    /www/cgi-bin/ost-upload \
    /etc/init.d/pocket-ap-speedtest \
    /etc/init.d/pocket-ap-portal-keepalive \
    /etc/init.d/pocket-ap-regdb \
    /etc/rc.button/BTN_0 \
    /etc/hotplug.d/iface/95-pocket-ap-portal \
    /etc/hotplug.d/iface/96-pocket-ap-apsta \
    /etc/hotplug.d/iface/97-pocket-ap-adguard \
    /etc/hotplug.d/iface/98-pocket-ap-wg-route \
    /etc/hotplug.d/net/94-pocket-ap-usb-wan \
    /etc/hotplug.d/net/95-pocket-ap-tether; do
    [ -e "$_x" ] && chmod 755 "$_x"
  done

  # Clean up stale speedtest init symlinks if omitted on Tier 1 hardware
  if [ "$POCKET_AP_INSTALL_SPEEDTEST" != "1" ]; then
    rm -f /etc/rc.d/S*pocket-ap-speedtest /etc/rc.d/K*pocket-ap-speedtest /tmp/pocket-ap-speedtest/downloading 2>/dev/null || true
    rmdir /tmp/pocket-ap-speedtest 2>/dev/null || true
  fi

  free_flash_kb() {
    _fk="$(df -Pk / 2>/dev/null | awk 'NR==2 { print $4 }')"
    case "$_fk" in ""|*[!0-9]*) echo 0 ;; *) echo "$_fk" ;; esac
  }

  total_mem_kb() {
    _mk="$(awk '/^MemTotal:/ { print $2; exit }' /proc/meminfo 2>/dev/null || echo 0)"
    case "$_mk" in ""|*[!0-9]*) echo 0 ;; *) echo "$_mk" ;; esac
  }

  _PKG_UPDATED=0
  _PKG_UPDATE_OK=0
  pkg_update_once() {
    [ "$_PKG_UPDATED" = "1" ] && return 0
    _PKG_UPDATED=1
    if [ -x /usr/bin/apk ]; then
      apk update >/dev/null 2>&1 && _PKG_UPDATE_OK=1 || _PKG_UPDATE_OK=0
    elif [ -x /bin/opkg ]; then
      opkg update >/dev/null 2>&1 && _PKG_UPDATE_OK=1 || _PKG_UPDATE_OK=0
    fi
    if [ "$_PKG_UPDATE_OK" != "1" ]; then
      echo "==> Package repo unreachable right now — skipping optional package downloads cleanly."
    fi
  }

  pkg_install() {
    pkg_update_once
    [ "$_PKG_UPDATE_OK" = "1" ] || return 1
    if [ -x /usr/bin/apk ]; then
      apk add "$@"
    elif [ -x /bin/opkg ]; then
      opkg install "$@"
    else
      return 1
    fi
  }

  # On single-port SBCs (e.g. Raspberry Pi) without a configured network.wan, auto-bind a plugged-in wired USB NIC as WAN
  # BEFORE checking internet so a fresh SBC installs everything in a single pass.
  if ! uci -q get network.wan >/dev/null 2>&1; then
    _LAN_PORTS="$(uci -q show network 2>/dev/null | grep -E '\.(ports|device)=' || true)"
    for _np in /sys/class/net/*; do
      _nd="$(basename "$_np")"
      case "$_nd" in lo|eth0|wan|lan*|br-*|phy*|wlan*|wg*|tailscale*) continue ;; esac
      # Never hijack a NIC already enslaved to a bridge (e.g. br-lan) or referenced in UCI
      [ -e "$_np/master" ] && continue
      case "$_LAN_PORTS" in *"'$_nd'"*|*" $_nd "*|*"=$_nd"*) continue ;; esac
      _ndrv="$(basename "$(readlink "$_np/device/driver" 2>/dev/null)" 2>/dev/null || true)"
      case "$_ndrv" in
        r8152|ax88179_178a|asix|lan78xx|smsc95xx|aqc111|rtl8150|sr9700|dm9601)
          echo "==> Auto-binding USB Ethernet NIC ${_nd} (${_ndrv}) as network.wan..."
          uci -q set network.wan=interface
          uci -q set "network.wan.device=${_nd}"
          uci -q set network.wan.proto=dhcp
          uci -q set network.wan.metric=10
          uci -q set network.wan.pocket_ap_usb_wan=1
          uci -q set network.wan6=interface
          uci -q set "network.wan6.device=${_nd}"
          uci -q set network.wan6.proto=dhcpv6
          uci -q commit network
          ubus call network reload >/dev/null 2>&1 || true
          ifup wan >/dev/null 2>&1 || true
          _w=0
          while [ "$_w" -lt 6 ]; do
            ip route 2>/dev/null | grep -q "^default " && break
            sleep 1
            _w=$((_w + 1))
          done
          break
          ;;
      esac
    done
  fi

  # Fast online check so offline routers do not stall on multiple apk/opkg timeouts
  _ONLINE=0
  if ip route 2>/dev/null | grep -q "^default "; then
    if ping -c 1 -W 2 1.1.1.1 >/dev/null 2>&1 || ping -c 1 -W 2 downloads.openwrt.org >/dev/null 2>&1; then
      _ONLINE=1
    fi
  fi
  if [ "$_ONLINE" != "1" ]; then
    echo "==> Router has no internet uplink right now — skipping optional package installs (re-run deploy.sh once WAN is connected)."
  fi

  # --- PRACTICAL CORE PACKAGES FIRST (all tiers) ---
  if [ "$_ONLINE" = "1" ]; then
    _CORE_MISSING=""
    [ ! -f /usr/lib/uhttpd_ubus.so ] && _CORE_MISSING="$_CORE_MISSING uhttpd-mod-ubus"
    [ ! -f /usr/lib/rpcd/ucode.so ] && _CORE_MISSING="$_CORE_MISSING rpcd-mod-ucode"
    [ ! -f /usr/lib/rpcd/iwinfo.so ] && _CORE_MISSING="$_CORE_MISSING rpcd-mod-iwinfo"
    [ ! -f /usr/lib/rpcd/luci.so ] && _CORE_MISSING="$_CORE_MISSING rpcd-mod-luci"
    [ ! -f /usr/lib/ucode/socket.so ] && _CORE_MISSING="$_CORE_MISSING ucode-mod-socket"
    [ ! -x /usr/bin/curl ] && _CORE_MISSING="$_CORE_MISSING curl"
    if [ -n "$_CORE_MISSING" ]; then
      echo "==> Installing core RPC/helper packages (${_CORE_MISSING# })..."
      for _cp in $_CORE_MISSING; do
        if [ "$(free_flash_kb)" -lt 2048 ]; then
          echo "WARN: stopping core package installs (<2 MB free flash left)."
          break
        fi
        pkg_install "$_cp" >/dev/null 2>&1 || echo "WARN: failed to install $_cp"
      done
    fi
  fi

  # Practical networking #1: WireGuard VPN (needs >=6 MB free flash)
  if [ "$_ONLINE" = "1" ] && { [ ! -x /usr/bin/wg ] || [ ! -f /lib/netifd/proto/wireguard.sh ]; }; then
    if [ "$(free_flash_kb)" -ge 6000 ]; then
      echo "==> Installing WireGuard (kmod-wireguard, wireguard-tools, luci-proto-wireguard)..."
      pkg_install kmod-wireguard wireguard-tools luci-proto-wireguard || echo "WARN: wireguard install failed"
      modprobe wireguard 2>/dev/null || true
      echo "==> WireGuard packages freshly installed. Reboot once (or reload network) so netifd registers the wireguard handler."
    else
      echo "==> Skipping WireGuard auto-install (low free flash: $(($(free_flash_kb) / 1024)) MB; needs >=6 MB)."
    fi
  fi

  # Practical networking #2: USB Smartphone Tethering (needs USB bus & >=8 MB free flash)
  if [ "$_ONLINE" = "1" ] && [ -d /sys/bus/usb/devices ] && { [ ! -x /usr/sbin/usbmuxd ] || [ ! -d /sys/module/ipheth ] || [ ! -d /sys/module/rndis_host ] || [ ! -d /sys/module/cdc_ncm ] || [ ! -d /sys/module/cdc_ether ]; }; then
    if [ "$(free_flash_kb)" -ge 8000 ]; then
      echo "==> Ensuring USB Smartphone Tethering packages (iOS ipheth/usbmuxd & Android rndis/cdc_ncm/cdc_ether)..."
      pkg_install kmod-usb-net-ipheth usbmuxd kmod-usb-net-rndis kmod-usb-net-cdc-ncm kmod-usb-net-cdc-ether >/dev/null 2>&1 || \
        echo "WARN: usb tethering package install failed"
      for _mod in ipheth rndis_host cdc_ncm cdc_ether; do
        modprobe "$_mod" 2>/dev/null || true
      done
    else
      echo "==> Skipping USB Smartphone Tethering packages (low free flash: $(($(free_flash_kb) / 1024)) MB; needs >=8 MB)."
    fi
  fi
  if [ -x /etc/init.d/usbmuxd ]; then
    /etc/init.d/usbmuxd enable >/dev/null 2>&1 || true
    /etc/init.d/usbmuxd start >/dev/null 2>&1 || true
  fi
  if [ -f /etc/pocket-ap/ttl.json ]; then
    /usr/libexec/pocket-ap-ttl apply >/dev/null 2>&1 || true
  fi

  # Practical networking #3: USB Wi-Fi drivers (hardware-matched first; Top-5 bundle on Tier 2/3 with >=26 MB free flash & 8 MB safety floor)
  _WIFI_BUNDLE_DONE=0
  if [ "$_ONLINE" = "1" ] && [ -d /sys/bus/usb/devices ]; then
    _UFLASH_KB="$(free_flash_kb)"
    _MATCH_WIFI=""
    for _ud in /sys/bus/usb/devices/*; do
      [ -f "$_ud/idVendor" ] || continue
      _uvid="$(cat "$_ud/idVendor" 2>/dev/null || true)"
      _upid="$(cat "$_ud/idProduct" 2>/dev/null || true)"
      case "${_uvid}:${_upid}" in
        0bda:818b|0bda:8179|0bda:8176|0bda:8178|0bda:f179|2357:0109|2357:010c)
          _MATCH_WIFI="$_MATCH_WIFI kmod-rtl8xxxu" ;;
        148f:761a|148f:7610|0e8d:7610|0e8d:7630|0e8d:7650|2357:0105)
          _MATCH_WIFI="$_MATCH_WIFI kmod-mt76x0u" ;;
        0e8d:7612|0846:9053|0e8d:7632)
          _MATCH_WIFI="$_MATCH_WIFI kmod-mt76x2u" ;;
        0e8d:7961|0e8d:7922|0e8d:7925|0846:9060)
          _MATCH_WIFI="$_MATCH_WIFI kmod-mt7921u" ;;
        0bda:b812|0bda:b82c|2357:0115|2357:012d|2357:0138|7392:b822)
          _MATCH_WIFI="$_MATCH_WIFI kmod-rtw88-8822bu" ;;
        148f:5370|148f:3070|148f:5572|148f:3572)
          _MATCH_WIFI="$_MATCH_WIFI kmod-rt2800-usb" ;;
        0cf3:9271|0cf3:7015|0cf3:1006)
          _MATCH_WIFI="$_MATCH_WIFI kmod-ath9k-htc" ;;
        0bda:c811|0bda:c820|0bda:c821|0bda:b82b)
          _MATCH_WIFI="$_MATCH_WIFI kmod-rtw88-8821cu" ;;
        0bda:8812|0bda:881a|2357:0101|2357:0103)
          _MATCH_WIFI="$_MATCH_WIFI kmod-rtw88-8812au" ;;
      esac
    done

    _USB_WIFI_PKGS=""
    if [ "$POCKET_AP_INSTALL_WIFI_BUNDLE" = "1" ] && [ "$_UFLASH_KB" -ge 26000 ]; then
      _USB_WIFI_PKGS="$_MATCH_WIFI kmod-mt76x2u kmod-mt7921u kmod-rtl8xxxu kmod-rtw88-8822bu kmod-rt2800-usb"
      _WIFI_BUNDLE_DONE=1
    elif [ "$_UFLASH_KB" -ge 10000 ] && [ -n "$_MATCH_WIFI" ]; then
      _USB_WIFI_PKGS="$_MATCH_WIFI"
    else
      echo "==> Skipping USB Wi-Fi driver bundle (needs >=26 MB free flash; device has $((_UFLASH_KB / 1024)) MB free)."
    fi

    _NEED_WIFI=""
    for _wp in $_USB_WIFI_PKGS; do
      case " $_NEED_WIFI " in *" $_wp "*) continue ;; esac
      _wmod=""
      case "$_wp" in
        kmod-mt76x2u)       _wmod="mt76x2u" ;;
        kmod-mt7921u)       _wmod="mt7921u" ;;
        kmod-rtl8xxxu)      _wmod="rtl8xxxu" ;;
        kmod-rtw88-8822bu)  _wmod="rtw88_8822bu" ;;
        kmod-rt2800-usb)    _wmod="rt2800usb" ;;
        kmod-mt76x0u)       _wmod="mt76x0u" ;;
        kmod-ath9k-htc)     _wmod="ath9k_htc" ;;
        kmod-rtw88-8821cu)  _wmod="rtw88_8821cu" ;;
        kmod-rtw88-8812au)  _wmod="rtw88_8812au" ;;
      esac
      if [ -n "$_wmod" ] && [ ! -d "/sys/module/${_wmod}" ] && ! ls /lib/modules/*/"${_wmod}".ko* >/dev/null 2>&1; then
        _NEED_WIFI="$_NEED_WIFI $_wp"
      fi
    done

    if [ -n "$_NEED_WIFI" ]; then
      echo "==> Installing USB Wi-Fi drivers (${_NEED_WIFI# })..."
      for _wp in $_NEED_WIFI; do
        if [ "$(free_flash_kb)" -lt 8192 ]; then
          echo "==> Stopping USB Wi-Fi driver installs to preserve >=8 MB free flash headroom ($(($(free_flash_kb) / 1024)) MB left)."
          break
        fi
        pkg_install "$_wp" >/dev/null 2>&1 || echo "WARN: optional USB Wi-Fi driver $_wp unavailable"
      done
      for _wmod in mt76x2u mt7921u rtl8xxxu rtw88_8822bu rt2800usb mt76x0u ath9k_htc rtw88_8821cu rtw88_8812au; do
        modprobe "$_wmod" 2>/dev/null || true
      done
      sleep 1
      wifi config >/dev/null 2>&1 || true
    fi
  fi

  # --- OPTIONAL ADD-ONS (Tier 2 / Tier 3 only) ---

  # Add-on #1: AdGuard Home (Tier 3 Full: >=220 MB RAM & >=50 MB free flash)
  if [ "$POCKET_AP_INSTALL_ADGUARD" = "1" ] && [ "$_ONLINE" = "1" ] && [ ! -x /usr/bin/AdGuardHome ]; then
    _MEM_KB="$(total_mem_kb)"
    _FLASH_KB="$(free_flash_kb)"
    if [ "$_MEM_KB" -ge 220000 ] && [ "$_FLASH_KB" -ge 50000 ]; then
      echo "==> Installing AdGuard Home (Tier 3 add-on)..."
      pkg_install adguardhome || echo "WARN: adguardhome install failed"
    else
      echo "==> Skipping AdGuard Home auto-install (needs >=220 MB RAM & >=50 MB free flash; device has $((_MEM_KB / 1024)) MB RAM & $((_FLASH_KB / 1024)) MB free flash)."
    fi
  fi
  if [ -x /usr/bin/AdGuardHome ]; then
    echo "==> Configuring AdGuard Home (127.0.0.1:5353 + Web UI :3000)..."
    /usr/libexec/pocket-ap-adguard setup || echo "WARN: AdGuard Home setup returned non-zero"
  fi

  # Ensure distinct uplink/WireGuard routing metrics (wg=5, wan=10, tethering=20, wwan=30)
  # so disabling a 0.0.0.0/0 WireGuard tunnel never clobbers the underlying default route.
  _MCHG=0
  for _pair in wan:10 tethering:20 wwan:30; do
    _if="${_pair%%:*}"
    _m="${_pair##*:}"
    if uci -q get "network.${_if}" >/dev/null 2>&1; then
      _cm="$(uci -q get "network.${_if}.metric" 2>/dev/null || echo 0)"
      case "$_cm" in ""|*[!0-9]*) _cm=0 ;; esac
      if [ "$_cm" -le 5 ]; then
        uci -q set "network.${_if}.metric=${_m}"
        _MCHG=1
      fi
    fi
  done
  for _wgif in $(uci -q show network | sed -nE "s/^network\.([^.=]+)\.proto=.wireguard.$/\1/p"); do
    _wm="$(uci -q get "network.${_wgif}.metric" 2>/dev/null || echo 0)"
    case "$_wm" in ""|*[!0-9]*) _wm=0 ;; esac
    if [ "$_wm" -eq 0 ] || [ "$_wm" -ge 10 ]; then
      uci -q set "network.${_wgif}.metric=5"
      _MCHG=1
    fi
  done
  if [ "$_MCHG" = "1" ] && uci -q get network.lan.proto >/dev/null 2>&1; then
    echo "==> Applying distinct uplink & WireGuard routing metrics (wg=5, wan=10, tethering=20, wwan=30)..."
    uci -q commit network
    ubus call network reload >/dev/null 2>&1 || true
  fi

  /etc/init.d/pocket-ap-regdb enable >/dev/null 2>&1 || true
  /etc/init.d/pocket-ap-regdb start >/dev/null 2>&1 || true

  # Add-on #2: OpenSpeedTest (Tier 2/3: requires >=220 MB RAM to avoid OOM crashes on 128 MB routers)
  if [ "$POCKET_AP_INSTALL_SPEEDTEST" = "1" ] && [ -x /etc/init.d/pocket-ap-speedtest ]; then
    echo "==> Enabling OpenSpeedTest RAM payload (/www/speedtest/)..."
    /etc/init.d/pocket-ap-speedtest enable >/dev/null 2>&1 || true
    /etc/init.d/pocket-ap-speedtest start
  else
    echo "==> OpenSpeedTest skipped on ${POCKET_AP_TIER_LABEL} (requires >=220 MB RAM; parallel streams can OOM-crash 128 MB routers)."
  fi

  # Write hardware tier & limitation manifest for Pocket-AP UI visibility
  _FIN_MEM_MB="$(($(total_mem_kb) / 1024))"
  _FIN_FLASH_MB="$(($(free_flash_kb) / 1024))"
  _HAS_WG=false; { [ -x /usr/bin/wg ] || [ -f /lib/netifd/proto/wireguard.sh ]; } && _HAS_WG=true
  _HAS_TETH=false; { [ -d /sys/module/ipheth ] || [ -d /sys/module/rndis_host ] || [ -d /sys/module/cdc_ncm ] || [ -d /sys/module/cdc_ether ] || [ -x /usr/sbin/usbmuxd ]; } && _HAS_TETH=true
  _HAS_ST=false; [ "$POCKET_AP_INSTALL_SPEEDTEST" = "1" ] && [ -f /www/speedtest/index.html ] && _HAS_ST=true
  _HAS_AGH=false; [ -x /usr/bin/AdGuardHome ] && _HAS_AGH=true
  _HAS_WFB=false; [ "$_WIFI_BUNDLE_DONE" = "1" ] && _HAS_WFB=true

  _NOTES=""
  add_note() {
    if [ -n "$_NOTES" ]; then
      _NOTES="${_NOTES},\"$1\""
    else
      _NOTES="\"$1\""
    fi
  }
  if [ "$_HAS_ST" != "true" ]; then
    add_note "OpenSpeedTest omitted: requires >=220 MB RAM (device has ${_FIN_MEM_MB} MB RAM; 6 parallel HTTP streams + tmpfs payload can OOM-crash 128 MB routers)."
  fi
  if [ "$_HAS_AGH" != "true" ]; then
    add_note "AdGuard Home omitted: requires >=220 MB RAM & >=50 MB free flash (device has ${_FIN_MEM_MB} MB RAM, ${_FIN_FLASH_MB} MB free flash)."
  fi
  if [ -d /sys/bus/usb/devices ] && [ "$_HAS_WFB" != "true" ]; then
    add_note "Top-5 USB Wi-Fi driver bundle omitted: requires >=26 MB free flash (plugged-in adapters still auto-match when >=10 MB free)."
  fi
  if [ "$POCKET_AP_HAS_SLIDE_SW" != "1" ]; then
    add_note "Hardware side-switch (BTN_0) handler omitted: no GPIO slide switch detected on this board."
  fi

  mkdir -p /etc/pocket-ap
  cat > /etc/pocket-ap/install-tier.json <<TIER_EOF
{
  "tier": "${POCKET_AP_TIER}",
  "label": "${POCKET_AP_TIER_LABEL}",
  "mem_mb": ${_FIN_MEM_MB},
  "flash_free_mb": ${_FIN_FLASH_MB},
  "installed": {
    "wireguard": ${_HAS_WG},
    "usb_tether": ${_HAS_TETH},
    "usb_wifi_bundle": ${_HAS_WFB},
    "speedtest": ${_HAS_ST},
    "adguardhome": ${_HAS_AGH}
  },
  "skipped_notes": [${_NOTES}]
}
TIER_EOF
  chmod 644 /etc/pocket-ap/install-tier.json

  # Pre-restart syntax validation so a broken plugin/ACL can never take down rpcd or LuCI
  if command -v ucode >/dev/null 2>&1; then
    ucode -c /usr/share/rpcd/ucode/pocket-ap >/dev/null 2>&1 || {
      echo "ERROR: ucode syntax check failed for /usr/share/rpcd/ucode/pocket-ap!" >&2
      exit 1
    }
  fi
  if command -v jsonfilter >/dev/null 2>&1; then
    jsonfilter -i /usr/share/rpcd/acl.d/pocket-ap.json -e '@["pocket-ap"]' >/dev/null 2>&1 || {
      echo "ERROR: invalid JSON in /usr/share/rpcd/acl.d/pocket-ap.json!" >&2
      exit 1
    }
  fi

  /etc/init.d/rpcd restart
  sleep 1
  ubus -v list pocket-ap
REMOTE_EOF
} | rssh 'sh -s'

echo ""
echo "==> Pocket-AP deployed successfully (${TIER_LABEL})!"
echo "    Pocket-AP URL:    http://${ROUTER}/pocket-ap/"
if [ "$INSTALL_SPEEDTEST" = "1" ]; then
  echo "    Speed Test URL:   http://${ROUTER}/speedtest/"
else
  echo "    Speed Test:       Disabled (hardware note: requires >=220 MB RAM; skipped to prevent OOM crashes)"
fi
if [ "$INSTALL_ADGUARD" = "1" ]; then
  echo "    AdGuard Home UI:  http://${ROUTER}:3000/"
else
  echo "    AdGuard Home:     Skipped (hardware note: requires >=220 MB RAM & >=50 MB free flash)"
fi
echo "    Stock LuCI:       http://${ROUTER}/"
