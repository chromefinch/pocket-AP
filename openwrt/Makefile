include $(TOPDIR)/rules.mk

PKG_NAME:=pocket-ap
PKG_VERSION:=0.1.0
PKG_RELEASE:=1

PKG_MAINTAINER:=Pocket-AP Contributors
PKG_LICENSE:=GPL-3.0-or-later
PKG_ARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/pocket-ap
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=1. Collections
  TITLE:=Pocket-AP travel router web interface for OpenWrt
  DEPENDS:=+uhttpd +uhttpd-mod-ubus +rpcd +rpcd-mod-ucode +rpcd-mod-iwinfo +rpcd-mod-luci +luci-base +ucode-mod-socket +curl +kmod-wireguard +wireguard-tools +luci-proto-wireguard +kmod-usb-net-ipheth +usbmuxd +kmod-usb-net-rndis +kmod-usb-net-cdc-ncm +kmod-usb-net-cdc-ether
  PKGARCH:=all
endef

define Package/pocket-ap/description
  RaspAP-inspired travel router web interface for OpenWrt. Runs alongside LuCI
  at /pocket-ap/ using native ubus/rpcd APIs for truthful live router state.
endef

define Build/Compile
endef

define Package/pocket-ap/install
	$(INSTALL_DIR) $(1)/www/pocket-ap
	$(CP) ../www/pocket-ap/* $(1)/www/pocket-ap/
	$(INSTALL_DIR) $(1)/www/speedtest
	$(CP) ../www/speedtest/* $(1)/www/speedtest/
	$(INSTALL_DIR) $(1)/www/cgi-bin
	$(INSTALL_BIN) ./files/www/cgi-bin/ost-upload $(1)/www/cgi-bin/ost-upload
	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) ./files/etc/init.d/pocket-ap-speedtest $(1)/etc/init.d/pocket-ap-speedtest
	$(INSTALL_BIN) ./files/etc/init.d/pocket-ap-portal-keepalive $(1)/etc/init.d/pocket-ap-portal-keepalive
	$(INSTALL_BIN) ./files/etc/init.d/pocket-ap-regdb $(1)/etc/init.d/pocket-ap-regdb
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) ./files/usr/share/rpcd/acl.d/pocket-ap.json $(1)/usr/share/rpcd/acl.d/pocket-ap.json
	$(INSTALL_DIR) $(1)/usr/share/rpcd/ucode
	$(INSTALL_DATA) ./files/usr/share/rpcd/ucode/pocket-ap $(1)/usr/share/rpcd/ucode/pocket-ap
	$(INSTALL_DIR) $(1)/usr/libexec
	$(INSTALL_BIN) ./files/usr/libexec/pocket-ap-portal $(1)/usr/libexec/pocket-ap-portal
	$(INSTALL_BIN) ./files/usr/libexec/pocket-ap-portal-autologin $(1)/usr/libexec/pocket-ap-portal-autologin
	$(INSTALL_BIN) ./files/usr/libexec/pocket-ap-apsta $(1)/usr/libexec/pocket-ap-apsta
	$(INSTALL_BIN) ./files/usr/libexec/pocket-ap-switch $(1)/usr/libexec/pocket-ap-switch
	$(INSTALL_BIN) ./files/usr/libexec/pocket-ap-adguard $(1)/usr/libexec/pocket-ap-adguard
	$(INSTALL_BIN) ./files/usr/libexec/pocket-ap-client-survey $(1)/usr/libexec/pocket-ap-client-survey
	$(INSTALL_BIN) ./files/usr/libexec/pocket-ap-ttl $(1)/usr/libexec/pocket-ap-ttl
	$(INSTALL_BIN) ./files/usr/libexec/pocket-ap-tether $(1)/usr/libexec/pocket-ap-tether
	$(INSTALL_BIN) ./files/usr/libexec/pocket-ap-regdb $(1)/usr/libexec/pocket-ap-regdb
	$(INSTALL_DIR) $(1)/etc/rc.button
	$(INSTALL_BIN) ./files/etc/rc.button/BTN_0 $(1)/etc/rc.button/BTN_0
	$(INSTALL_DIR) $(1)/etc/hotplug.d/iface
	$(INSTALL_BIN) ./files/etc/hotplug.d/iface/95-pocket-ap-portal $(1)/etc/hotplug.d/iface/95-pocket-ap-portal
	$(INSTALL_BIN) ./files/etc/hotplug.d/iface/96-pocket-ap-apsta $(1)/etc/hotplug.d/iface/96-pocket-ap-apsta
	$(INSTALL_BIN) ./files/etc/hotplug.d/iface/97-pocket-ap-adguard $(1)/etc/hotplug.d/iface/97-pocket-ap-adguard
	$(INSTALL_BIN) ./files/etc/hotplug.d/iface/98-pocket-ap-wg-route $(1)/etc/hotplug.d/iface/98-pocket-ap-wg-route
	$(INSTALL_DIR) $(1)/etc/hotplug.d/net
	$(INSTALL_BIN) ./files/etc/hotplug.d/net/94-pocket-ap-usb-wan $(1)/etc/hotplug.d/net/94-pocket-ap-usb-wan
	$(INSTALL_BIN) ./files/etc/hotplug.d/net/95-pocket-ap-tether $(1)/etc/hotplug.d/net/95-pocket-ap-tether
	$(INSTALL_DIR) $(1)/etc/uci-defaults
	$(INSTALL_BIN) ./files/etc/uci-defaults/90-pocket-ap $(1)/etc/uci-defaults/90-pocket-ap
endef

$(eval $(call BuildPackage,pocket-ap))
