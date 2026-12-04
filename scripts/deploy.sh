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
  www/cgi-bin/ost-upload \
  etc/init.d/pocket-ap-speedtest \
  etc/init.d/pocket-ap-portal-keepalive \
  etc/rc.button/BTN_0 \
  etc/hotplug.d/iface/95-pocket-ap-portal \
  etc/hotplug.d/iface/96-pocket-ap-apsta \
  etc/hotplug.d/iface/97-pocket-ap-adguard \
  etc/hotplug.d/net/95-pocket-ap-tether \
  | rssh 'tar -C / -xf -'

# 3. Enforce root ownership, permissions, install/configure AdGuard Home + ucode-mod-socket + curl + USB tethering + OpenSpeedTest, and reload rpcd
rssh '
  chown root:root /usr/share/rpcd/acl.d/pocket-ap.json /usr/share/rpcd/ucode/pocket-ap /usr/libexec/pocket-ap-portal /usr/libexec/pocket-ap-portal-autologin /usr/libexec/pocket-ap-apsta /usr/libexec/pocket-ap-switch /usr/libexec/pocket-ap-adguard /usr/libexec/pocket-ap-client-survey /usr/libexec/pocket-ap-ttl /usr/libexec/pocket-ap-tether /www/cgi-bin/ost-upload /etc/init.d/pocket-ap-speedtest /etc/init.d/pocket-ap-portal-keepalive /etc/rc.button/BTN_0 /etc/hotplug.d/iface/95-pocket-ap-portal /etc/hotplug.d/iface/96-pocket-ap-apsta /etc/hotplug.d/iface/97-pocket-ap-adguard /etc/hotplug.d/net/95-pocket-ap-tether
  chmod 644 /usr/share/rpcd/acl.d/pocket-ap.json /usr/share/rpcd/ucode/pocket-ap
  chmod 755 /usr/libexec/pocket-ap-portal /usr/libexec/pocket-ap-portal-autologin /usr/libexec/pocket-ap-apsta /usr/libexec/pocket-ap-switch /usr/libexec/pocket-ap-adguard /usr/libexec/pocket-ap-client-survey /usr/libexec/pocket-ap-ttl /usr/libexec/pocket-ap-tether /www/cgi-bin/ost-upload /etc/init.d/pocket-ap-speedtest /etc/init.d/pocket-ap-portal-keepalive /etc/rc.button/BTN_0 /etc/hotplug.d/iface/95-pocket-ap-portal /etc/hotplug.d/iface/96-pocket-ap-apsta /etc/hotplug.d/iface/97-pocket-ap-adguard /etc/hotplug.d/net/95-pocket-ap-tether

  if [ ! -x /usr/bin/curl ]; then
    echo "==> Installing curl (for Hotel/Airport Captive Portal Auto-Login)..."
    if [ -x /usr/bin/apk ]; then
      apk add curl >/dev/null 2>&1 || (apk update && apk add curl) || echo "WARN: apk add curl failed (offline?)"
    elif [ -x /bin/opkg ]; then
      opkg update && opkg install curl || echo "WARN: opkg install curl failed (offline?)"
    fi
  fi

  if [ ! -f /usr/lib/ucode/socket.so ]; then
    echo "==> Installing ucode-mod-socket..."
    if [ -x /usr/bin/apk ]; then
      apk update && apk add ucode-mod-socket || echo "WARN: apk add ucode-mod-socket failed (offline?)"
    elif [ -x /bin/opkg ]; then
      opkg update && opkg install ucode-mod-socket || echo "WARN: opkg install ucode-mod-socket failed (offline?)"
    fi
  fi

  if [ ! -x /usr/bin/wg ] || [ ! -f /lib/netifd/proto/wireguard.sh ]; then
    echo "==> Installing WireGuard (kmod-wireguard, wireguard-tools, luci-proto-wireguard)..."
    if [ -x /usr/bin/apk ]; then
      apk update && apk add kmod-wireguard wireguard-tools luci-proto-wireguard || echo "WARN: apk add wireguard failed (offline?)"
    elif [ -x /bin/opkg ]; then
      opkg update && opkg install kmod-wireguard wireguard-tools luci-proto-wireguard || echo "WARN: opkg install wireguard failed (offline?)"
    fi
    modprobe wireguard 2>/dev/null || true
    echo "==> WireGuard packages freshly installed. Reboot the router once (or run /etc/init.d/network restart) so netifd registers the wireguard protocol handler."
  fi

  if [ ! -x /usr/bin/AdGuardHome ]; then
    echo "==> Installing AdGuard Home..."
    if [ -x /usr/bin/apk ]; then
      apk update && apk add adguardhome || echo "WARN: apk add adguardhome failed (offline?)"
    elif [ -x /bin/opkg ]; then
      opkg update && opkg install adguardhome || echo "WARN: opkg install adguardhome failed (offline?)"
    fi
  fi
  if [ -x /usr/bin/AdGuardHome ]; then
    echo "==> Configuring AdGuard Home (127.0.0.1:5353 + Web UI :3000)..."
    /usr/libexec/pocket-ap-adguard setup || echo "WARN: AdGuard Home setup returned non-zero"
  fi

  if [ ! -x /usr/sbin/usbmuxd ] || [ ! -d /sys/module/ipheth ] || [ ! -d /sys/module/rndis_host ] || [ ! -d /sys/module/cdc_ncm ] || [ ! -d /sys/module/cdc_ether ]; then
    echo "==> Ensuring USB Smartphone Tethering packages (iOS ipheth/usbmuxd & Android rndis/cdc_ncm/cdc_ether)..."
    if [ -x /usr/bin/apk ]; then
      apk add kmod-usb-net-ipheth usbmuxd kmod-usb-net-rndis kmod-usb-net-cdc-ncm kmod-usb-net-cdc-ether >/dev/null 2>&1 || \
        (apk update && apk add kmod-usb-net-ipheth usbmuxd kmod-usb-net-rndis kmod-usb-net-cdc-ncm kmod-usb-net-cdc-ether) || \
        echo "WARN: apk add usb tethering packages failed (offline?)"
    elif [ -x /bin/opkg ]; then
      opkg update && opkg install kmod-usb-net-ipheth usbmuxd kmod-usb-net-rndis kmod-usb-net-cdc-ncm kmod-usb-net-cdc-ether || \
        echo "WARN: opkg install usb tethering packages failed (offline?)"
    fi
    for _mod in ipheth rndis_host cdc_ncm cdc_ether; do
      modprobe "$_mod" 2>/dev/null || true
    done
  fi
  if [ -x /etc/init.d/usbmuxd ]; then
    /etc/init.d/usbmuxd enable >/dev/null 2>&1 || true
    /etc/init.d/usbmuxd start >/dev/null 2>&1 || true
  fi
  if [ -f /etc/pocket-ap/ttl.json ]; then
    /usr/libexec/pocket-ap-ttl apply >/dev/null 2>&1 || true
  fi

  echo "==> Enabling OpenSpeedTest RAM payload (/www/speedtest/)..."
  /etc/init.d/pocket-ap-speedtest enable >/dev/null 2>&1 || true
  /etc/init.d/pocket-ap-speedtest start

  /etc/init.d/rpcd restart
  sleep 1
  ubus -v list pocket-ap
'

echo ""
echo "==> Pocket-AP deployed successfully!"
echo "    Pocket-AP URL:    http://${ROUTER}/pocket-ap/"
echo "    Speed Test URL:   http://${ROUTER}/speedtest/"
echo "    AdGuard Home UI:  http://${ROUTER}:3000/"
echo "    Stock LuCI:       http://${ROUTER}/"
