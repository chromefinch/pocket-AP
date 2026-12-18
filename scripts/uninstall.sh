#!/usr/bin/env bash
set -euo pipefail

ROUTER="${1:-192.168.1.1}"
USER="${2:-root}"

echo "==> Removing Pocket-AP from ${USER}@${ROUTER} (LuCI will remain untouched)..."
ssh "${USER}@${ROUTER}" '
  if [ -x /usr/libexec/pocket-ap-portal ]; then
    /usr/libexec/pocket-ap-portal stop >/dev/null 2>&1 || true
  fi
  if [ -x /etc/init.d/pocket-ap-portal-keepalive ]; then
    /etc/init.d/pocket-ap-portal-keepalive stop >/dev/null 2>&1 || true
    /etc/init.d/pocket-ap-portal-keepalive disable >/dev/null 2>&1 || true
  fi
  if [ -x /usr/libexec/pocket-ap-regdb ]; then
    /usr/libexec/pocket-ap-regdb disable >/dev/null 2>&1 || true
  fi
  if [ -x /etc/init.d/pocket-ap-regdb ]; then
    /etc/init.d/pocket-ap-regdb disable >/dev/null 2>&1 || true
  fi
  if [ -x /etc/init.d/pocket-ap-speedtest ]; then
    /etc/init.d/pocket-ap-speedtest stop >/dev/null 2>&1 || true
    /etc/init.d/pocket-ap-speedtest disable >/dev/null 2>&1 || true
  fi
  if [ -x /usr/libexec/pocket-ap-adguard ]; then
    /usr/libexec/pocket-ap-adguard disable >/dev/null 2>&1 || true
  fi
  if [ -f /etc/pocket-ap/index.html.luci-orig ]; then
    cp /etc/pocket-ap/index.html.luci-orig /www/index.html
  fi
  rm -rf /www/pocket-ap /www/speedtest /tmp/pocket-ap-speedtest
  rm -f /www/cgi-bin/ost-upload
  rm -f /etc/init.d/pocket-ap-speedtest /etc/init.d/pocket-ap-portal-keepalive /etc/init.d/pocket-ap-regdb
  rm -f /usr/share/rpcd/acl.d/pocket-ap.json
  rm -f /usr/share/rpcd/ucode/pocket-ap
  rm -f /usr/libexec/pocket-ap-portal
  rm -f /usr/libexec/pocket-ap-portal-autologin
  rm -f /usr/libexec/pocket-ap-apsta
  rm -f /usr/libexec/pocket-ap-switch
  rm -f /usr/libexec/pocket-ap-adguard
  rm -f /usr/libexec/pocket-ap-client-survey
  rm -f /usr/libexec/pocket-ap-ttl
  rm -f /usr/libexec/pocket-ap-tether
  rm -f /usr/libexec/pocket-ap-regdb
  rm -f /etc/rc.button/BTN_0
  rm -f /etc/hotplug.d/iface/95-pocket-ap-portal
  rm -f /etc/hotplug.d/iface/96-pocket-ap-apsta
  rm -f /etc/hotplug.d/iface/97-pocket-ap-adguard
  rm -f /etc/hotplug.d/iface/98-pocket-ap-wg-route
  rm -f /etc/hotplug.d/net/94-pocket-ap-usb-wan
  rm -f /etc/hotplug.d/net/95-pocket-ap-tether
  rm -f /etc/pocket-ap/install-tier.json
  if [ -f /etc/nftables.d/95-pocket-ap-ttl.nft ]; then
    rm -f /etc/nftables.d/95-pocket-ap-ttl.nft
    /etc/init.d/firewall reload >/dev/null 2>&1 || true
  fi
  nft flush chain inet fw4 pocket_ap_ttl_post >/dev/null 2>&1 || true
  nft delete chain inet fw4 pocket_ap_ttl_post >/dev/null 2>&1 || true
  rm -f /tmp/dnsmasq.*.d/pocket-ap-adblock.conf /tmp/dnsmasq.d/pocket-ap-adblock.conf
  rm -f /tmp/dnsmasq.*.d/pocket-ap-portal.conf /tmp/dnsmasq.d/pocket-ap-portal.conf
  /etc/init.d/rpcd restart
  /etc/init.d/dnsmasq reload >/dev/null 2>&1 || true
'
echo "==> Pocket-AP removed cleanly."
