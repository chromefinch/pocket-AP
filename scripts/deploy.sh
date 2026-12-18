#!/usr/bin/env bash
set -euo pipefail

ROUTER="${1:-192.168.1.1}"
USER="${2:-root}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

# Use a single multiplexed SSH ControlMaster connection so password-protected
# routers prompt at most ONCE (and never conflict with piped tar streams).
CTL_SOCK="/tmp/pocket-ap-ssh-$$.sock"
SSH_OPTS=(
  -o StrictHostKeyChecking=accept-new
  -o ControlMaster=auto
  -o "ControlPath=${CTL_SOCK}"
  -o ControlPersist=60
)

cleanup() {
  ssh -S "${CTL_SOCK}" -O exit "${USER}@${ROUTER}" >/dev/null 2>&1 || true
  rm -f "${CTL_SOCK}"
}
trap cleanup EXIT

echo "==> Deploying Pocket-AP to ${USER}@${ROUTER} ..."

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

# 1. Deploy static web apps to /www/pocket-ap and /www/speedtest (never touches /www/index.html or LuCI)
rssh 'mkdir -p /www/pocket-ap /www/speedtest /www/cgi-bin /usr/share/rpcd/acl.d /usr/share/rpcd/ucode /usr/libexec /etc/hotplug.d/iface /etc/hotplug.d/net /etc/rc.button /etc/init.d'
tar -C "${ROOT_DIR}/www" -cf - pocket-ap speedtest | rssh 'rm -rf /www/pocket-ap /www/speedtest && tar -C /www -xf - && chown -R root:root /www/pocket-ap /www/speedtest'

# 2. Deploy rpcd ACL, ucode backend plugin, captive portal watchdog, AP+STA sync, AdGuard Home helper, client survey worker, TTL/tethering helpers, OpenSpeedTest CGI/init, and hardware switch handler
tar -C "${ROOT_DIR}/openwrt/files" -cf - \
  usr/share/rpcd/acl.d/pocket-ap.json \
  usr/share/rpcd/ucode/pocket-ap \
  usr/libexec/pocket-ap-portal \
  usr/libexec/pocket-ap-portal-autologin \
  usr/libexec/pocket-ap-apsta \
  usr/libexec/pocket-ap-switch \
  usr/libexec/pocket-ap-adguard \
  usr/libexec/pocket-ap-client-survey \
  usr/libexec/pocket-ap-ttl \
  usr/libexec/pocket-ap-tether \
  usr/libexec/pocket-ap-regdb \
  www/cgi-bin/ost-upload \
  etc/init.d/pocket-ap-speedtest \
  etc/init.d/pocket-ap-portal-keepalive \
  etc/init.d/pocket-ap-regdb \
  etc/rc.button/BTN_0 \
  etc/hotplug.d/iface/95-pocket-ap-portal \
  etc/hotplug.d/iface/96-pocket-ap-apsta \
  etc/hotplug.d/iface/97-pocket-ap-adguard \
  etc/hotplug.d/iface/98-pocket-ap-wg-route \
  etc/hotplug.d/net/94-pocket-ap-usb-wan \
  etc/hotplug.d/net/95-pocket-ap-tether \
  | rssh 'tar -C / -xf -'

# 3. Enforce root ownership, permissions, auto-bind USB WAN on single-NIC SBCs, install packages (flash/RAM-aware), and reload rpcd
rssh 'sh -s' <<'REMOTE_EOF'
  chown root:root /usr/share/rpcd/acl.d/pocket-ap.json /usr/share/rpcd/ucode/pocket-ap /usr/libexec/pocket-ap-portal /usr/libexec/pocket-ap-portal-autologin /usr/libexec/pocket-ap-apsta /usr/libexec/pocket-ap-switch /usr/libexec/pocket-ap-adguard /usr/libexec/pocket-ap-client-survey /usr/libexec/pocket-ap-ttl /usr/libexec/pocket-ap-tether /usr/libexec/pocket-ap-regdb /www/cgi-bin/ost-upload /etc/init.d/pocket-ap-speedtest /etc/init.d/pocket-ap-portal-keepalive /etc/init.d/pocket-ap-regdb /etc/rc.button/BTN_0 /etc/hotplug.d/iface/95-pocket-ap-portal /etc/hotplug.d/iface/96-pocket-ap-apsta /etc/hotplug.d/iface/97-pocket-ap-adguard /etc/hotplug.d/iface/98-pocket-ap-wg-route /etc/hotplug.d/net/94-pocket-ap-usb-wan /etc/hotplug.d/net/95-pocket-ap-tether
  chmod 644 /usr/share/rpcd/acl.d/pocket-ap.json /usr/share/rpcd/ucode/pocket-ap
  chmod 755 /usr/libexec/pocket-ap-portal /usr/libexec/pocket-ap-portal-autologin /usr/libexec/pocket-ap-apsta /usr/libexec/pocket-ap-switch /usr/libexec/pocket-ap-adguard /usr/libexec/pocket-ap-client-survey /usr/libexec/pocket-ap-ttl /usr/libexec/pocket-ap-tether /usr/libexec/pocket-ap-regdb /www/cgi-bin/ost-upload /etc/init.d/pocket-ap-speedtest /etc/init.d/pocket-ap-portal-keepalive /etc/init.d/pocket-ap-regdb /etc/rc.button/BTN_0 /etc/hotplug.d/iface/95-pocket-ap-portal /etc/hotplug.d/iface/96-pocket-ap-apsta /etc/hotplug.d/iface/97-pocket-ap-adguard /etc/hotplug.d/iface/98-pocket-ap-wg-route /etc/hotplug.d/net/94-pocket-ap-usb-wan /etc/hotplug.d/net/95-pocket-ap-tether

  free_flash_kb() {
    _fk="$(df -Pk / 2>/dev/null | awk 'NR==2 { print $4 }')"
    case "$_fk" in ""|*[!0-9]*) echo 0 ;; *) echo "$_fk" ;; esac
  }

  total_mem_kb() {
    _mk="$(awk '/^MemTotal:/ { print $2; exit }' /proc/meminfo 2>/dev/null || echo 0)"
    case "$_mk" in ""|*[!0-9]*) echo 0 ;; *) echo "$_mk" ;; esac
  }

  _PKG_UPDATED=0
  pkg_update_once() {
    [ "$_PKG_UPDATED" = "1" ] && return 0
    _PKG_UPDATED=1
    if [ -x /usr/bin/apk ]; then
      apk update >/dev/null 2>&1 || true
    elif [ -x /bin/opkg ]; then
      opkg update >/dev/null 2>&1 || true
    fi
  }

  pkg_install() {
    pkg_update_once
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
          # Brief wait for DHCP lease on newly bound USB WAN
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

  # Ensure core rpcd / ubus / ucode dependencies on minimal OpenWrt builds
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
        pkg_install "$_cp" >/dev/null 2>&1 || echo "WARN: failed to install $_cp"
      done
    fi
  fi

  if [ "$_ONLINE" = "1" ] && { [ ! -x /usr/bin/wg ] || [ ! -f /lib/netifd/proto/wireguard.sh ]; }; then
    if [ "$(free_flash_kb)" -ge 4000 ]; then
      echo "==> Installing WireGuard (kmod-wireguard, wireguard-tools, luci-proto-wireguard)..."
      pkg_install kmod-wireguard wireguard-tools luci-proto-wireguard || echo "WARN: wireguard install failed"
      modprobe wireguard 2>/dev/null || true
      echo "==> WireGuard packages freshly installed. Reboot the router once (or run /etc/init.d/network restart) so netifd registers the wireguard protocol handler."
    else
      echo "==> Skipping WireGuard auto-install (low free flash: $(($(free_flash_kb) / 1024)) MB)."
    fi
  fi

  # Top 5 most popular OpenWrt USB Wi-Fi drivers (plus hardware-matched extras if plugged in)
  # Works on any USB-capable OpenWrt device (SBCs & routers) while enforcing a strict 8 MB free-flash safety floor.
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
    if [ "$_UFLASH_KB" -ge 26000 ]; then
      # Hardware-matched plugged-in adapters first, then Top 5 most common OpenWrt USB Wi-Fi drivers
      _USB_WIFI_PKGS="$_MATCH_WIFI kmod-mt76x2u kmod-mt7921u kmod-rtl8xxxu kmod-rtw88-8822bu kmod-rt2800-usb"
    elif [ "$_UFLASH_KB" -ge 10000 ] && [ -n "$_MATCH_WIFI" ]; then
      # Compact flash: install only drivers matching currently plugged-in USB Wi-Fi hardware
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
        # Re-check free flash before EVERY package so overlay can never fill to 100%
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

  if [ "$_ONLINE" = "1" ] && [ ! -x /usr/bin/AdGuardHome ]; then
    _MEM_KB="$(total_mem_kb)"
    _FLASH_KB="$(free_flash_kb)"
    if [ "$_MEM_KB" -ge 220000 ] && [ "$_FLASH_KB" -ge 50000 ]; then
      echo "==> Installing AdGuard Home..."
      pkg_install adguardhome || echo "WARN: adguardhome install failed"
    else
      echo "==> Skipping AdGuard Home auto-install (needs >=220 MB RAM & >=50 MB free flash; device has $((_MEM_KB / 1024)) MB RAM & $((_FLASH_KB / 1024)) MB free flash)."
    fi
  fi
  if [ -x /usr/bin/AdGuardHome ]; then
    echo "==> Configuring AdGuard Home (127.0.0.1:5353 + Web UI :3000)..."
    /usr/libexec/pocket-ap-adguard setup || echo "WARN: AdGuard Home setup returned non-zero"
  fi

  if [ "$_ONLINE" = "1" ] && [ -d /sys/bus/usb/devices ] && { [ ! -x /usr/sbin/usbmuxd ] || [ ! -d /sys/module/ipheth ] || [ ! -d /sys/module/rndis_host ] || [ ! -d /sys/module/cdc_ncm ] || [ ! -d /sys/module/cdc_ether ]; }; then
    if [ "$(free_flash_kb)" -ge 5000 ]; then
      echo "==> Ensuring USB Smartphone Tethering packages (iOS ipheth/usbmuxd & Android rndis/cdc_ncm/cdc_ether)..."
      pkg_install kmod-usb-net-ipheth usbmuxd kmod-usb-net-rndis kmod-usb-net-cdc-ncm kmod-usb-net-cdc-ether >/dev/null 2>&1 || \
        echo "WARN: usb tethering package install failed"
      for _mod in ipheth rndis_host cdc_ncm cdc_ether; do
        modprobe "$_mod" 2>/dev/null || true
      done
    else
      echo "==> Skipping USB Smartphone Tethering packages (low free flash: $(($(free_flash_kb) / 1024)) MB)."
    fi
  fi
  if [ -x /etc/init.d/usbmuxd ]; then
    /etc/init.d/usbmuxd enable >/dev/null 2>&1 || true
    /etc/init.d/usbmuxd start >/dev/null 2>&1 || true
  fi
  if [ -f /etc/pocket-ap/ttl.json ]; then
    /usr/libexec/pocket-ap-ttl apply >/dev/null 2>&1 || true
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
  if [ "$_MCHG" = "1" ]; then
    echo "==> Applying distinct uplink & WireGuard routing metrics (wg=5, wan=10, tethering=20, wwan=30)..."
    uci -q commit network
    ubus call network reload >/dev/null 2>&1 || true
  fi

  /etc/init.d/pocket-ap-regdb enable >/dev/null 2>&1 || true
  /etc/init.d/pocket-ap-regdb start >/dev/null 2>&1 || true

  echo "==> Enabling OpenSpeedTest RAM payload (/www/speedtest/)..."
  /etc/init.d/pocket-ap-speedtest enable >/dev/null 2>&1 || true
  /etc/init.d/pocket-ap-speedtest start

  /etc/init.d/rpcd restart
  sleep 1
  ubus -v list pocket-ap
REMOTE_EOF

echo ""
echo "==> Pocket-AP deployed successfully!"
echo "    Pocket-AP URL:    http://${ROUTER}/pocket-ap/"
echo "    Speed Test URL:   http://${ROUTER}/speedtest/"
echo "    AdGuard Home UI:  http://${ROUTER}:3000/"
echo "    Stock LuCI:       http://${ROUTER}/"
