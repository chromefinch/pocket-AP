#!/usr/bin/env bash
set -euo pipefail

ROUTER="${1:-192.168.1.1}"
USER="${2:-root}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "==> Deploying Pocket-AP to ${USER}@${ROUTER} ..."

# 1. Deploy static web app to /www/pocket-ap (never touches /www/index.html or LuCI)
ssh -o StrictHostKeyChecking=accept-new "${USER}@${ROUTER}" 'mkdir -p /www/pocket-ap /usr/share/rpcd/acl.d /usr/share/rpcd/ucode /usr/libexec /etc/hotplug.d/iface /etc/rc.button'
tar -C "${ROOT_DIR}/www" -cf - pocket-ap | ssh "${USER}@${ROUTER}" 'rm -rf /www/pocket-ap && tar -C /www -xf - && chown -R root:root /www/pocket-ap'

# 2. Deploy rpcd ACL, ucode backend plugin, captive portal watchdog, AP+STA sync, AdGuard Home helper, client survey worker, and hardware switch handler
tar -C "${ROOT_DIR}/openwrt/files" -cf - \
  usr/share/rpcd/acl.d/pocket-ap.json \
  usr/share/rpcd/ucode/pocket-ap \
  usr/libexec/pocket-ap-portal \
  usr/libexec/pocket-ap-apsta \
  usr/libexec/pocket-ap-switch \
  usr/libexec/pocket-ap-adguard \
  usr/libexec/pocket-ap-client-survey \
  etc/rc.button/BTN_0 \
  etc/hotplug.d/iface/95-pocket-ap-portal \
  etc/hotplug.d/iface/96-pocket-ap-apsta \
  | ssh "${USER}@${ROUTER}" 'tar -C / -xf -'

# 3. Enforce root ownership, permissions, install/configure AdGuard Home + ucode-mod-socket, and reload rpcd
ssh "${USER}@${ROUTER}" '
  chown root:root /usr/share/rpcd/acl.d/pocket-ap.json /usr/share/rpcd/ucode/pocket-ap /usr/libexec/pocket-ap-portal /usr/libexec/pocket-ap-apsta /usr/libexec/pocket-ap-switch /usr/libexec/pocket-ap-adguard /usr/libexec/pocket-ap-client-survey /etc/rc.button/BTN_0 /etc/hotplug.d/iface/95-pocket-ap-portal /etc/hotplug.d/iface/96-pocket-ap-apsta
  chmod 644 /usr/share/rpcd/acl.d/pocket-ap.json /usr/share/rpcd/ucode/pocket-ap
  chmod 755 /usr/libexec/pocket-ap-portal /usr/libexec/pocket-ap-apsta /usr/libexec/pocket-ap-switch /usr/libexec/pocket-ap-adguard /usr/libexec/pocket-ap-client-survey /etc/rc.button/BTN_0 /etc/hotplug.d/iface/95-pocket-ap-portal /etc/hotplug.d/iface/96-pocket-ap-apsta

  if [ ! -f /usr/lib/ucode/socket.so ]; then
    echo "==> Installing ucode-mod-socket..."
    if [ -x /usr/bin/apk ]; then
      apk update && apk add ucode-mod-socket || echo "WARN: apk add ucode-mod-socket failed (offline?)"
    elif [ -x /bin/opkg ]; then
      opkg update && opkg install ucode-mod-socket || echo "WARN: opkg install ucode-mod-socket failed (offline?)"
    fi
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

  /etc/init.d/rpcd restart
  sleep 1
  ubus -v list pocket-ap
'

echo ""
echo "==> Pocket-AP deployed successfully!"
echo "    Pocket-AP URL:    http://${ROUTER}/pocket-ap/"
echo "    AdGuard Home UI:  http://${ROUTER}:3000/"
echo "    Stock LuCI:       http://${ROUTER}/"
