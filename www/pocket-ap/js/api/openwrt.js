// LuCI-Truthful OpenWrt Data Normalization & Write Workflows.
//
// Core invariant:
//   NEVER infer live operational status solely from UCI config.
//   Every radio, interface, uplink, and client merges UCI desired config
//   with live OpenWrt runtime state (`luci-rpc`, `network.interface`, `hostapd`, `iwinfo`, `rc`).

import {
  ubusCall, uciGet, uciSet, uciAdd, uciDelete, uciChanges,
  uciApply, uciApplyRollback
} from './ubus.js';
import { cidrToNetmask, isTruthy } from '../utils/dom.js';

let prevCpuSample = null;

function computeCpuPct(sample) {
  if (!sample || typeof sample.total !== 'number') return null;
  const prev = prevCpuSample;
  prevCpuSample = sample;
  if (!prev || sample.total <= prev.total) return null;
  const pct = ((sample.busy - prev.busy) / (sample.total - prev.total)) * 100;
  return Math.round(Math.min(100, Math.max(0, pct)));
}

function classifyRadioBus(path) {
  const p = String(path || '');
  if (!p) return 'Built-in';
  // Check USB first because SBCs like Raspberry Pi 5 attach xHCI USB controllers behind a PCIe bridge!
  if (/(?:\/usb\d|\.usb\/|xhci|ehci|ohci|uhci)/i.test(p)) return 'USB';
  if (/(?:\/mmc|mmc_host|wmac|\.wifi$|\/soc\/)/i.test(p)) return 'Built-in';
  if (/(?:pcie|pci\d)/i.test(p)) return 'PCIe';
  return 'Built-in';
}

function normBand(devCfg, liveRadio) {
  const b = String(devCfg?.band ?? liveRadio?.config?.band ?? '').toLowerCase();
  if (b.includes('6')) return { key: '6', label: '6 GHz', short: '6G' };
  if (b.includes('5')) return { key: '5', label: '5 GHz', short: '5G' };
  if (b.includes('2')) return { key: '24', label: '2.4 GHz', short: '2.4G' };
  const ch = Number(devCfg?.channel ?? liveRadio?.config?.channel ?? 0);
  if (ch >= 36) return { key: '5', label: '5 GHz', short: '5G' };
  if (ch > 0) return { key: '24', label: '2.4 GHz', short: '2.4G' };
  return { key: '?', label: 'Wi-Fi', short: 'Wi-Fi' };
}

function uciEncFromScan(enc) {
  if (!enc?.enabled) return 'none';
  const auth = (Array.isArray(enc.authentication) ? enc.authentication : []).map((a) => String(a).toLowerCase());
  const sae = auth.includes('sae');
  const psk = auth.includes('psk');
  if (sae && psk) return 'sae-mixed';
  if (sae) return 'sae';
  return 'psk2';
}

export function validateWifiKey(encryption, key) {
  if (!encryption || encryption === 'none' || encryption === 'owe') return '';
  if (!key || key.length < 8) return 'Wi-Fi passphrase must be at least 8 characters.';
  if (key.length > 63) return 'Wi-Fi passphrase must be at most 63 characters.';
  return '';
}

function validIpv4(ip) {
  const m = String(ip || '').trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  return m.slice(1).every((oct) => Number(oct) >= 0 && Number(oct) <= 255);
}

function validMac(mac) {
  return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(String(mac || '').trim());
}

/**
 * Normalize & validate an optional unicast MAC address (accepts `:` or `-` separators).
 * Returns '' for blank input (meaning factory MAC), or uppercase `XX:XX:XX:XX:XX:XX`.
 * Throws a user-friendly Error for malformed, all-zero, broadcast, or multicast MACs.
 */
export function normalizeUnicastMac(mac) {
  const raw = String(mac || '').trim().replace(/-/g, ':').toUpperCase();
  if (!raw) return '';
  if (!validMac(raw)) {
    throw new Error('MAC address must be in XX:XX:XX:XX:XX:XX format.');
  }
  if (raw === '00:00:00:00:00:00' || raw === 'FF:FF:FF:FF:FF:FF') {
    throw new Error('MAC address cannot be all zeros or broadcast (FF:FF:FF:FF:FF:FF).');
  }
  const firstOctet = parseInt(raw.slice(0, 2), 16);
  if ((firstOctet & 1) !== 0) {
    throw new Error('MAC address must be unicast (the first hex byte must be even, e.g. 02:..., not multicast).');
  }
  return raw;
}

/**
 * Normalize & validate an optional outbound IPv4 TTL / IPv6 Hop-Limit (0 = Off, 1..255).
 */
export function normalizeTtl(val) {
  const s = String(val ?? '').trim();
  if (!s || s === '0') return 0;
  if (!/^\d+$/.test(s)) {
    throw new Error('TTL must be a whole number between 1 and 255 (or Off).');
  }
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1 || n > 255) {
    throw new Error('TTL must be between 1 and 255.');
  }
  return n;
}

// ---- AP+STA Same-Radio Concurrency Helpers ---------------------------------

export function isDfsChannel(ch) {
  const n = Number(ch);
  return Number.isFinite(n) && n >= 52 && n <= 144;
}

export function htmodeWidthMhz(htmode) {
  const m = String(htmode || '').match(/(320|160|80|40|20)/);
  return m ? Number(m[1]) : 20;
}

export function maxWidthForChannel(band, ch) {
  const n = Number(ch);
  if (band === '24' || band === '2g') return 40;
  if (band === '5' || band === '5g') {
    if (Number.isFinite(n) && n >= 165) return 20;
    if (Number.isFinite(n) && n >= 149) return 80;
    return 80;
  }
  return 160;
}

export function extractScanWidthMhz(item) {
  const vhtW = Number(item?.vht_operation?.channel_width || 0);
  if (vhtW >= 160) return 160;
  if (vhtW === 80) return 80;
  const sec = String(item?.ht_operation?.secondary_channel_offset || '').toLowerCase();
  if (sec === 'above' || sec === 'below') return 40;
  const htW = Number(item?.ht_operation?.channel_width || 0);
  if (htW === 40) return 40;
  return 20;
}

export function pickCompatibleHtmode(currentHtmode, supportedHtmodes, band, targetWidthMhz, channel) {
  const maxLegal = maxWidthForChannel(band, channel);
  const rawTarget = Math.min(Number(targetWidthMhz) || 20, maxLegal);
  const steps = [160, 80, 40, 20];
  const width = steps.find((s) => rawTarget >= s) || 20;

  const cur = String(currentHtmode || '').toUpperCase();
  const supported = Array.isArray(supportedHtmodes) ? supportedHtmodes.map((h) => String(h).toUpperCase()) : [];

  const prefMatch = cur.match(/^(EHT|HE|VHT|HT)/);
  let prefixes = prefMatch ? [prefMatch[1], 'HE', 'VHT', 'HT'] : ['HE', 'VHT', 'HT'];
  if (band === '24' || band === '2g') {
    prefixes = prefixes.filter((p) => p !== 'VHT');
  }

  for (const pre of prefixes) {
    const w = (pre === 'HT' && width > 40) ? 40 : width;
    const cand = `${pre}${w}`;
    if (!supported.length || supported.includes(cand)) return cand;
  }

  // Fallback to highest supported mode <= target width
  const fallback = supported
    .filter((m) => htmodeWidthMhz(m) <= width)
    .sort((a, b) => htmodeWidthMhz(b) - htmodeWidthMhz(a));
  return fallback[0] || (band === '24' || band === '2g' ? 'HT20' : 'HE20');
}

function resolveFallbackCountry(wUci, liveWireless) {
  for (const sec of Object.values(wUci || {})) {
    if (sec?.['.type'] === 'wifi-device' && sec.country && sec.country !== '00') {
      return String(sec.country).trim().toUpperCase();
    }
  }
  for (const live of Object.values(liveWireless || {})) {
    const c = live?.iwinfo?.country || live?.config?.country;
    if (c && c !== '00') return String(c).trim().toUpperCase();
  }
  return '';
}

function getEnabledStaSections(wUci, radioId) {
  return Object.entries(wUci || {})
    .filter(([, s]) => s && s['.type'] === 'wifi-iface' && s.device === radioId && s.mode === 'sta' && !isTruthy(s.disabled))
    .map(([id, s]) => ({ id, ssid: s.ssid || 'Wi-Fi Client' }));
}

function radioHasEnabledStaInUci(wUci, radioId) {
  return getEnabledStaSections(wUci, radioId).length > 0;
}

function isStaLiveAssociated(liveSta, staIw) {
  if (!liveSta || !liveSta.ifname) return false;
  // Note: OpenWrt luci-rpc iwinfo.bssid often reports the local STA MAC even when disconnected!
  // Always verify carrier + active channel (nl80211) or associated SSID + channel (iwinfo).
  if (staIw) return !!(staIw.carrier && staIw.channel != null);
  return !!(liveSta.iwinfo?.ssid && liveSta.iwinfo?.channel);
}

function hasWiredOrTetherUplink(ifaceDump) {
  const list = ifaceDump?.interface ?? [];
  return list.some((i) =>
    (i.interface === 'wan' || i.interface === 'tethering') &&
    i.up &&
    Array.isArray(i['ipv4-address']) &&
    i['ipv4-address'].length > 0
  );
}

function radioHasEnabledApInUci(wUci, radioId) {
  return Object.values(wUci || {}).some(
    (s) => s && s['.type'] === 'wifi-iface' && s.device === radioId && (!s.mode || s.mode === 'ap') && !isTruthy(s.disabled)
  );
}

export function syncApSta(radioId = '', { force = false, noUci = false } = {}) {
  return ubusCall('pocket-ap', 'apsta_sync', {
    radio: radioId || '',
    force: !!force,
    no_uci: !!noUci
  });
}

// ---- Snapshot Fetch (Dual-Source Truth) ------------------------------------

export async function fetchSnapshot() {
  const [
    board,
    sysinfo,
    telemetry,
    liveWireless,
    uciWirelessRaw,
    ifaceDump,
    netDevs,
    dhcpLeasesRaw,
    hostHints,
    uciDhcpRaw,
    uciNetRaw,
    uciFwRaw,
    uciSysRaw,
    rcServices,
    uciChangesRaw,
    aghStatus,
    usbRaw,
    wifiProfilesRaw
  ] = await Promise.all([
    ubusCall('system', 'board').catch(() => ({})),
    ubusCall('system', 'info').catch(() => ({})),
    ubusCall('pocket-ap', 'telemetry').catch(() => null),
    // OpenWrt 25.12: ALWAYS prefer luci-rpc.getWirelessDevices over network.wireless.status!
    ubusCall('luci-rpc', 'getWirelessDevices').catch(() => ({})),
    uciGet('wireless').catch(() => ({ values: {} })),
    ubusCall('network.interface', 'dump').catch(() => ({ interface: [] })),
    ubusCall('luci-rpc', 'getNetworkDevices').catch(() => ({})),
    ubusCall('luci-rpc', 'getDHCPLeases').catch(() => ({ dhcp_leases: [], dhcp6_leases: [] })),
    ubusCall('luci-rpc', 'getHostHints').catch(() => ({})),
    uciGet('dhcp').catch(() => ({ values: {} })),
    uciGet('network').catch(() => ({ values: {} })),
    uciGet('firewall').catch(() => ({ values: {} })),
    uciGet('system').catch(() => ({ values: {} })),
    ubusCall('rc', 'list').catch(() => ({})),
    uciChanges().catch(() => ({ changes: {} })),
    ubusCall('pocket-ap', 'agh_status').catch(() => null),
    ubusCall('luci', 'getUSBDevices').catch(() => ({ devices: [] })),
    ubusCall('pocket-ap', 'wifi_profiles_get').catch(() => ({ profiles: [] }))
  ]);

  const uciWireless = uciWirelessRaw?.values ?? {};
  const uciDhcp = uciDhcpRaw?.values ?? {};
  const uciNet = uciNetRaw?.values ?? {};
  const uciFw = uciFwRaw?.values ?? {};
  const uciSys = uciSysRaw?.values ?? {};
  const ifaces = ifaceDump?.interface ?? [];

  // ---- 1. Radios, APs & STA (Merged UCI + Live Runtime) --------------------
  const uciDevices = [];
  const uciWifiIfaces = [];
  for (const [secName, sec] of Object.entries(uciWireless)) {
    if (!sec || typeof sec !== 'object') continue;
    if (sec['.type'] === 'wifi-device') uciDevices.push({ id: secName, ...sec });
    else if (sec['.type'] === 'wifi-iface') uciWifiIfaces.push({ id: secName, ...sec });
  }

  const isGuestWifiIface = (i) => !!(i && (String(i.id || '').startsWith('pocket_ap_guest_') || i.network === 'guest'));
  const isAltWifiIface = (i) => !!(i && String(i.id || '').startsWith('pocket_ap_alt_'));
  const isExtraWifiIface = (i) => isGuestWifiIface(i) || isAltWifiIface(i);

  // Collect live AP ifnames so we can query associated clients via hostapd / iwinfo
  const apstaIfaces = telemetry?.apsta?.interfaces ?? {};
  const phyCapsMap = telemetry?.phy_caps ?? {};
  const liveApIfaces = [];
  const radios = uciDevices.map((dev) => {
    const live = liveWireless?.[dev.id] ?? {};
    const band = normBand(dev, live);
    const apCfg =
      uciWifiIfaces.find((i) => i.device === dev.id && (!i.mode || i.mode === 'ap') && !isExtraWifiIface(i)) ||
      uciWifiIfaces.find((i) => i.device === dev.id && i.mode !== 'sta' && !isExtraWifiIface(i)) ||
      null;
    const staCfgOnRadio =
      uciWifiIfaces.find((i) => i.device === dev.id && i.mode === 'sta') ||
      null;

    const liveIfaces = Array.isArray(live.interfaces) ? live.interfaces : [];
    const liveAp = liveIfaces.find((i) => (i?.config?.mode || 'ap') === 'ap' && apCfg && i.section === apCfg.id) ||
                   liveIfaces.find((i) => (i?.config?.mode || 'ap') === 'ap' && !String(i.section || '').startsWith('pocket_ap_guest_') && !String(i.section || '').startsWith('pocket_ap_alt_')) ||
                   null;
    const liveStaOnRadio = liveIfaces.find((i) => i?.config?.mode === 'sta') || null;

    const apNetDev = liveAp?.ifname ? netDevs?.[liveAp.ifname] : null;
    const apIw = liveAp?.ifname ? apstaIfaces?.[liveAp.ifname] : null;
    const staIw = liveStaOnRadio?.ifname ? apstaIfaces?.[liveStaOnRadio.ifname] : null;

    const apCarrier = liveAp?.ifname
      ? (apIw ? !!apIw.carrier : (apNetDev?.link?.carrier !== undefined ? !!apNetDev.link.carrier : (apNetDev?.up !== undefined ? !!apNetDev.up : true)))
      : false;

    const radioDisabled = isTruthy(dev.disabled);
    const ifaceDisabled = apCfg ? isTruthy(apCfg.disabled) : true;
    const staEnabled = !radioDisabled && !!staCfgOnRadio && !isTruthy(staCfgOnRadio.disabled);
    const staAssociated = isStaLiveAssociated(liveStaOnRadio, staIw);
    const staChannel = staAssociated ? (staIw?.channel ?? liveStaOnRadio?.iwinfo?.channel ?? null) : null;
    const staWidthMhz = staAssociated ? (staIw?.width_mhz ?? (liveStaOnRadio?.iwinfo?.htmode ? htmodeWidthMhz(liveStaOnRadio.iwinfo.htmode) : null)) : null;
    const staIsDfs = isDfsChannel(staChannel);

    // CRITICAL LuCI-truthfulness rule: AP is only config-enabled if BOTH radio AND wifi-iface are enabled!
    const configEnabled = !radioDisabled && !ifaceDisabled && !!apCfg;
    const runtimeUp = !!live.up && !!liveAp && !!liveAp.ifname && !live.pending && apCarrier !== false;
    const sharedApSta = configEnabled && staEnabled;

    const apState = !configEnabled
      ? 'off'
      : runtimeUp
        ? 'up'
        : (sharedApSta && !staAssociated)
          ? 'waiting_sta'
          : (sharedApSta && staAssociated && !apCarrier)
            ? 'desync'
            : 'down';

    // When AP+STA share a radio and STA is not yet associated, OpenWrt intentionally pauses the AP via apsta_state.
    const inSync = apState === 'waiting_sta' ? true : (configEnabled === runtimeUp);

    const cfgHtmode = String(dev.htmode ?? live.config?.htmode ?? '');
    const cfgChannel = String(dev.channel ?? 'auto');
    const widthConflict = sharedApSta && !!staWidthMhz && htmodeWidthMhz(cfgHtmode) > staWidthMhz;
    const channelConflict = sharedApSta && !!staChannel && cfgChannel !== 'auto' && cfgChannel !== String(staChannel);
    const dfsConflict = sharedApSta && staIsDfs;

    // Track ALL active AP VIFs on this radio (Primary + Guest + Alt) for live client & SSID counts
    const radioApCfgs = uciWifiIfaces.filter((i) => i.device === dev.id && (!i.mode || i.mode === 'ap'));
    const activeSsidCount = radioDisabled
      ? 0
      : radioApCfgs.filter((i) => !isTruthy(i.disabled)).length;

    for (const li of liveIfaces) {
      if ((li?.config?.mode || 'ap') !== 'ap' || !li.ifname) continue;
      const cfgMatch = radioApCfgs.find((c) => c.id === li.section);
      const role = isGuestWifiIface(cfgMatch || { id: li.section, network: li.config?.network })
        ? 'guest'
        : isAltWifiIface(cfgMatch || { id: li.section })
          ? 'alt'
          : 'primary';
      liveApIfaces.push({
        ifname: li.ifname,
        band: band.label,
        radioId: dev.id,
        role,
        network: cfgMatch?.network || (Array.isArray(li.config?.network) ? li.config.network[0] : li.config?.network) || 'lan',
        ssid: li.iwinfo?.ssid || li.config?.ssid || cfgMatch?.ssid || ''
      });
    }

    const phyName = live.iwinfo?.phy || '';
    const phyCap = (phyName && phyCapsMap[phyName]) ? phyCapsMap[phyName] : null;
    const supportedBands = Array.isArray(phyCap?.bands) && phyCap.bands.length ? phyCap.bands : [band.key];

    return {
      id: dev.id,
      phyName,
      busType: classifyRadioBus(dev.path || live.config?.path),
      band: band.key,
      bandLabel: band.label,
      bandShort: band.short,
      supportedBands,
      supports6g: !!phyCap?.supports_6g || band.key === '6',
      band6NoIr: !!phyCap?.band6_no_ir,
      maxApCount: Number(phyCap?.max_ap || 0) || null,
      channel: cfgChannel,
      liveChannel: apIw?.channel ?? liveAp?.iwinfo?.channel ?? staChannel ?? live.config?.channel ?? dev.channel ?? '—',
      htmode: cfgHtmode,
      liveWidthMhz: apIw?.width_mhz ?? staWidthMhz ?? (cfgHtmode ? htmodeWidthMhz(cfgHtmode) : null),
      supportedHtmodes: Array.isArray(live.iwinfo?.htmodes) ? live.iwinfo.htmodes : [],
      country: String(dev.country ?? live.iwinfo?.country ?? ''),
      txpower: String(dev.txpower ?? ''),
      liveTxpower: live.iwinfo?.txpower ?? null,
      radioDisabled,
      ifaceDisabled,
      configEnabled,
      runtimeUp,
      apCarrier,
      apState,
      pending: !!live.pending,
      inSync,
      activeIfname: liveAp?.ifname || '',
      staIfname: liveStaOnRadio?.ifname || '',
      bssid: liveAp?.iwinfo?.bssid || '',
      ifaceId: apCfg?.id || '',
      ssid: apCfg?.ssid ?? '',
      liveSsid: liveAp?.iwinfo?.ssid || liveAp?.config?.ssid || '',
      encryption: apCfg?.encryption ?? 'none',
      key: apCfg?.key ?? '',
      network: apCfg?.network ?? 'lan',
      hidden: isTruthy(apCfg?.hidden),
      isolate: isTruthy(apCfg?.isolate),
      wmm: apCfg?.wmm === undefined ? true : isTruthy(apCfg.wmm),
      roaming: isTruthy(apCfg?.ieee80211r),
      clientCount: 0,
      activeSsidCount,
      sharedApSta,
      widthConflict,
      channelConflict,
      dfsConflict,
      staOnRadio: staCfgOnRadio ? {
        sectionId: staCfgOnRadio.id,
        enabled: staEnabled,
        associated: staAssociated,
        ssid: liveStaOnRadio?.iwinfo?.ssid || staCfgOnRadio.ssid || '',
        ifname: liveStaOnRadio?.ifname || '',
        channel: staChannel,
        widthMhz: staWidthMhz,
        isDfs: staIsDfs
      } : null
    };
  });

  // Query associated Wi-Fi stations across ALL active AP interfaces (Primary + Guest + Alt)
  const wifiClientMap = {}; // lowercase mac -> { band, signal, ifname, radioId, role, network, ssid }
  let guestClientCount = 0;
  let altClientCount = 0;
  await Promise.all(liveApIfaces.map(async ({ ifname, band, radioId, role, network, ssid }) => {
    let found = false;
    try {
      const h = await ubusCall(`hostapd.${ifname}`, 'get_clients');
      if (h && typeof h.clients === 'object') {
        found = true;
        let count = 0;
        for (const [mac, info] of Object.entries(h.clients)) {
          count++;
          wifiClientMap[mac.toLowerCase()] = {
            band,
            signal: Number(info?.signal ?? 0),
            ifname,
            radioId,
            role,
            network,
            ssid
          };
        }
        const r = radios.find((x) => x.id === radioId);
        if (r) r.clientCount += count;
        if (role === 'guest') guestClientCount += count;
        else if (role === 'alt') altClientCount += count;
      }
    } catch { /* fallback to iwinfo */ }

    if (!found) {
      try {
        const iw = await ubusCall('iwinfo', 'assoclist', { device: ifname });
        const list = iw?.results ?? [];
        const r = radios.find((x) => x.id === radioId);
        if (r) r.clientCount += list.length;
        if (role === 'guest') guestClientCount += list.length;
        else if (role === 'alt') altClientCount += list.length;
        for (const st of list) {
          if (!st.mac) continue;
          wifiClientMap[st.mac.toLowerCase()] = {
            band,
            signal: Number(st.signal ?? 0),
            ifname,
            radioId,
            role,
            network,
            ssid
          };
        }
      } catch { /* ignore */ }
    }
  }));

  // Normalize Guest (Isolated) & Extra / Alt LAN SSIDs
  const guestUciIfaces = uciWifiIfaces.filter((i) => (!i.mode || i.mode === 'ap') && isGuestWifiIface(i));
  const altUciIfaces = uciWifiIfaces.filter((i) => (!i.mode || i.mode === 'ap') && isAltWifiIface(i));
  const guestLiveIfaces = liveApIfaces.filter((x) => x.role === 'guest');
  const altLiveIfaces = liveApIfaces.filter((x) => x.role === 'alt');
  const primarySsidBase = radios.find((r) => r.ssid)?.ssid || 'Pocket-AP';
  const default5gId = radios.find((r) => r.band === '5')?.id || radios[0]?.id || 'radio1';
  const default24Id = radios.find((r) => r.band === '24')?.id || radios[0]?.id || 'radio0';

  const guestEnabledBands = guestUciIfaces
    .filter((i) => !isTruthy(i.disabled) && !isTruthy(uciWireless[i.device]?.disabled))
    .map((i) => i.device);
  const guestFirst = guestUciIfaces.find((i) => !isTruthy(i.disabled)) || guestUciIfaces[0] || null;
  const guestNetSec = uciNet.guest || null;
  const guestIfaceDump = ifaces.find((i) => i.interface === 'guest') || null;
  const guestSubnetIp = guestNetSec?.ipaddr || guestIfaceDump?.['ipv4-address']?.[0]?.address || '192.168.9.1';

  const altEnabledBands = altUciIfaces
    .filter((i) => !isTruthy(i.disabled) && !isTruthy(uciWireless[i.device]?.disabled))
    .map((i) => i.device);
  const altFirst = altUciIfaces.find((i) => !isTruthy(i.disabled)) || altUciIfaces[0] || null;

  const extraSsids = {
    guest: {
      configured: guestUciIfaces.length > 0 || !!guestNetSec,
      enabled: guestEnabledBands.length > 0 && !isTruthy(guestNetSec?.disabled),
      runtimeUp: guestLiveIfaces.length > 0,
      ssid: guestFirst?.ssid || `${primarySsidBase}-Guest`,
      encryption: guestFirst?.encryption || 'sae-mixed',
      key: guestFirst?.key || '',
      bands: guestEnabledBands.length ? guestEnabledBands : (guestUciIfaces.length ? guestUciIfaces.map((i) => i.device) : [default5gId]),
      hidden: isTruthy(guestFirst?.hidden),
      isolate: guestFirst ? isTruthy(guestFirst.isolate) : true,
      ip: guestSubnetIp,
      netmask: guestNetSec?.netmask || '255.255.255.0',
      clientCount: guestClientCount,
      activeIfnames: guestLiveIfaces.map((x) => x.ifname)
    },
    alt: {
      configured: altUciIfaces.length > 0,
      enabled: altEnabledBands.length > 0,
      runtimeUp: altLiveIfaces.length > 0,
      ssid: altFirst?.ssid || `${primarySsidBase}-Alt`,
      encryption: altFirst?.encryption || 'psk2',
      key: altFirst?.key || '',
      bands: altEnabledBands.length ? altEnabledBands : (altUciIfaces.length ? altUciIfaces.map((i) => i.device) : [default24Id]),
      hidden: isTruthy(altFirst?.hidden),
      isolate: altFirst ? isTruthy(altFirst.isolate) : false,
      clientCount: altClientCount,
      activeIfnames: altLiveIfaces.map((x) => x.ifname)
    }
  };

  // Repeater / Wi-Fi Client (STA) status
  const staConfigs = uciWifiIfaces.filter((i) => i.mode === 'sta');
  let liveSta = null;
  for (const [radioId, live] of Object.entries(liveWireless ?? {})) {
    const found = (live?.interfaces ?? []).find((i) => i?.config?.mode === 'sta');
    if (found) {
      liveSta = { radioId, ...found };
      break;
    }
  }
  const primaryStaCfg = staConfigs[0] || null;
  const wwanIface = ifaces.find((i) => i.interface === 'wwan') || null;
  const staDeviceId = primaryStaCfg?.device || liveSta?.radioId || '';
  const staRadio = radios.find((r) => r.id === staDeviceId) || null;
  const staIfname = liveSta?.ifname || wwanIface?.l3_device || '';
  const staApstaIw = staIfname ? apstaIfaces?.[staIfname] : null;
  const staChannel = staApstaIw?.channel ?? liveSta?.iwinfo?.channel ?? null;
  const staWidthMhz = staApstaIw?.width_mhz ?? (liveSta?.iwinfo?.htmode ? htmodeWidthMhz(liveSta.iwinfo.htmode) : null);
  const otherRadios = radios.filter((r) => r.id !== staDeviceId);
  const staLiveMac = (staIfname && netDevs?.[staIfname]?.mac) ? String(netDevs[staIfname].mac).toUpperCase() : '';
  const staCustomMac = String(primaryStaCfg?.macaddr || uciNet.wwan?.macaddr || '').trim().toUpperCase();
  const staLiveAssociated = isStaLiveAssociated(liveSta, staApstaIw);
  const staStatus = {
    configured: !!primaryStaCfg,
    sectionId: primaryStaCfg?.id || null,
    device: staDeviceId,
    band: staRadio?.band || '',
    bandLabel: staRadio?.bandLabel || '',
    ssid: liveSta?.iwinfo?.ssid || primaryStaCfg?.ssid || '',
    bssid: staLiveAssociated ? (liveSta?.iwinfo?.bssid || '') : '',
    encryption: primaryStaCfg?.encryption || 'none',
    disabled: primaryStaCfg ? isTruthy(primaryStaCfg.disabled) : true,
    associated: staLiveAssociated,
    ifname: staIfname,
    liveMac: staLiveMac,
    customMac: staCustomMac,
    signal: liveSta?.iwinfo?.signal ?? 0,
    channel: staChannel,
    widthMhz: staWidthMhz,
    isDfs: isDfsChannel(staChannel),
    bitrate: liveSta?.iwinfo?.bitrate ?? 0,
    sharedWithAp: !!staRadio?.sharedApSta,
    apStateOnRadio: staRadio?.apState || 'off',
    widthConflict: !!staRadio?.widthConflict,
    channelConflict: !!staRadio?.channelConflict,
    crossBandOptimal: !!(staRadio && !staRadio.configEnabled && otherRadios.some((r) => r.configEnabled)),
    wwanUp: !!wwanIface?.up,
    ipv4: wwanIface?.['ipv4-address']?.[0]?.address || null,
    netmask: wwanIface?.['ipv4-address']?.[0] ? cidrToNetmask(wwanIface['ipv4-address'][0].mask) : null,
    gateway: (wwanIface?.route ?? []).find((r) => r.target === '0.0.0.0')?.nexthop || null,
    uptime: wwanIface?.uptime || 0,
    ttl: Number(telemetry?.ttl?.wwan_ttl || 0)
  };

  // ---- 2. Interfaces & Travel Router Uplink Classification -----------------
  const lanIface = ifaces.find((i) => i.interface === 'lan') || null;
  const wanIface = ifaces.find((i) => i.interface === 'wan') || null;

  const tetherIface = ifaces.find((i) =>
    i.up && (
      i.interface === 'tethering' ||
      /^(usb|rndis|ncm|eth[2-9]|tether)/i.test(i.l3_device || i.device || i.interface)
    )
  ) || null;

  const cellularIface = ifaces.find((i) =>
    i.up && (
      ['qmi', 'mbim', 'ncm', '3g', 'modemmanager'].includes(i.proto) ||
      /^(wwan\d|qmimux|rmnet)/i.test(i.l3_device || i.device || '')
    )
  ) || null;

  const ethWanUp = !!(wanIface?.up && wanIface['ipv4-address']?.length);
  const repeaterUp = !!(staStatus.wwanUp && staStatus.ipv4);
  const tetherUp = !!tetherIface;
  const cellularUp = !!cellularIface;

  // Determine primary active WAN (whichever has default route 0.0.0.0)
  const defaultRouteIface =
    ifaces.find((i) => i.up && (i.route ?? []).some((r) => r.target === '0.0.0.0' && r.mask === 0)) ||
    (ethWanUp ? wanIface : tetherUp ? tetherIface : repeaterUp ? wwanIface : cellularIface || wanIface);

  const primaryUplinkType =
    (tetherIface && defaultRouteIface?.interface === tetherIface.interface) ? 'tethering' :
    defaultRouteIface?.interface === 'wwan' || (repeaterUp && !ethWanUp && !tetherUp) ? 'repeater' :
    (cellularIface && defaultRouteIface?.interface === cellularIface.interface) ? 'cellular' :
    ethWanUp ? 'ethernet' : 'none';

  const lanDev = netDevs?.[lanIface?.l3_device || 'br-lan'] || {};
  const wanDev = netDevs?.[defaultRouteIface?.l3_device || defaultRouteIface?.device || 'eth0'] || {};

  // Bridged AP detection: LAN DHCP ignored & LAN proto dhcp or bridge includes eth0
  const dhcpLan = uciDhcp.lan || {};
  const bridgedAp = isTruthy(dhcpLan.ignore) && (uciNet.lan?.proto === 'dhcp' || !ethWanUp);

  // ---- 3. Connected Clients (Leases + Host Hints + Wi-Fi Assoc) ------------
  const leases = dhcpLeasesRaw?.dhcp_leases ?? [];
  const clientByMac = new Map();

  for (const l of leases) {
    const mac = String(l.macaddr || '').toUpperCase();
    if (!mac) continue;
    const wifi = wifiClientMap[mac.toLowerCase()];
    clientByMac.set(mac, {
      mac,
      ip: l.ipaddr || '—',
      hostname: l.hostname || hostHints?.[mac]?.name || 'Unknown device',
      expires: l.expires ?? 0,
      isWifi: !!wifi,
      band: wifi ? wifi.band : 'Wired',
      signal: wifi ? wifi.signal : null,
      ifname: wifi ? wifi.ifname : 'br-lan',
      network: wifi ? wifi.network : (l.ipaddr && guestSubnetIp && l.ipaddr.split('.').slice(0, 3).join('.') === guestSubnetIp.split('.').slice(0, 3).join('.') ? 'guest' : 'lan'),
      role: wifi ? wifi.role : 'wired',
      ssid: wifi ? wifi.ssid : ''
    });
  }
  // Include any associated Wi-Fi stations that haven't taken a DHCP lease (static IP)
  for (const [macLower, wifi] of Object.entries(wifiClientMap)) {
    const mac = macLower.toUpperCase();
    if (clientByMac.has(mac)) continue;
    const hint = hostHints?.[mac] || {};
    clientByMac.set(mac, {
      mac,
      ip: hint.ipaddrs?.[0] || 'Static / Pending',
      hostname: hint.name || 'Wi-Fi Client',
      expires: 0,
      isWifi: true,
      band: wifi.band,
      signal: wifi.signal,
      ifname: wifi.ifname,
      network: wifi.network || 'lan',
      role: wifi.role || 'primary',
      ssid: wifi.ssid || ''
    });
  }

  const clients = [...clientByMac.values()].sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }));

  // Static leases from UCI dhcp
  const staticLeases = Object.entries(uciDhcp)
    .filter(([, s]) => s && s['.type'] === 'host')
    .map(([id, s]) => ({
      id,
      name: s.name || '',
      mac: Array.isArray(s.mac) ? s.mac[0] : (s.mac || ''),
      ip: s.ip || ''
    }));

  const dnsmasqSec = Object.entries(uciDhcp).find(([, s]) => s && s['.type'] === 'dnsmasq');

  // ---- 4. VPN (WireGuard + OpenVPN + Tailscale) ----------------------------
  const wgUciIfaces = Object.entries(uciNet)
    .filter(([, s]) => s && s['.type'] === 'interface' && s.proto === 'wireguard')
    .map(([name, s]) => {
      const liveIf = ifaces.find((i) => i.interface === name);
      const liveWg = telemetry?.wireguard?.interfaces?.[name] || null;
      const peers = Object.entries(uciNet)
        .filter(([, p]) => p && p['.type'] === `wireguard_${name}`)
        .map(([pid, p]) => {
          const livePeer = (liveWg?.peers ?? []).find((lp) => lp.public_key === p.public_key) || null;
          return {
            id: pid,
            description: p.description || '',
            publicKey: p.public_key || '',
            endpoint: p.endpoint_host ? `${p.endpoint_host}:${p.endpoint_port || 51820}` : (livePeer?.endpoint || ''),
            allowedIps: Array.isArray(p.allowed_ips) ? p.allowed_ips.join(', ') : (p.allowed_ips || ''),
            live: livePeer
          };
        });
      return {
        name,
        up: !!liveIf?.up,
        disabled: isTruthy(s.disabled),
        addresses: Array.isArray(s.addresses) ? s.addresses : (s.addresses ? [s.addresses] : []),
        dns: Array.isArray(s.dns) ? s.dns : (s.dns ? [s.dns] : []),
        listenPort: s.listen_port || liveWg?.listen_port || '',
        publicKey: liveWg?.public_key || '',
        peers,
        livePeers: liveWg?.peers ?? []
      };
    });

  const wgAnyUp = wgUciIfaces.some((w) => w.up);
  const tsRunning = !!telemetry?.tailscale?.running;
  const ovpnRunning = !!rcServices?.openvpn?.running;
  const vpnActive = wgAnyUp || tsRunning || ovpnRunning;
  const vpnLabel = wgAnyUp ? 'WireGuard' : tsRunning ? 'Tailscale' : ovpnRunning ? 'OpenVPN' : 'VPN';

  // ---- 5. AdGuard Home & Firewall ------------------------------------------
  const aghRunning = !!(aghStatus?.running || rcServices?.adguardhome?.running);
  const aghPortalBypassed = !!aghStatus?.portal_bypassed;
  const aghActive = !!(aghRunning && aghStatus?.dns_forwarded && aghStatus?.protection_enabled && !aghPortalBypassed);

  const fwRunning = rcServices?.firewall ? (rcServices.firewall.enabled !== false) : true;
  const fwForwardings = Object.entries(uciFw)
    .filter(([, s]) => s && s['.type'] === 'forwarding')
    .map(([id, s]) => ({ id, ...s }));
  const lanToWanFwd = fwForwardings.find((f) => f.src === 'lan' && f.dest === 'wan');
  const vpnKillSwitch = !!lanToWanFwd && (lanToWanFwd.enabled === '0' || lanToWanFwd.enabled === 0);

  const rebindProtection = dnsmasqSec?.[1]?.rebind_protection !== '0';
  const wanMacaddr = String(uciNet.wan?.macaddr || '').trim().toUpperCase();
  const wwanMacaddr = staCustomMac;

  // ---- 6. System & Telemetry -----------------------------------------------
  const mem = sysinfo?.memory ?? {};
  const memTotal = Number(mem.total || 0);
  const memAvail = Number(mem.available ?? mem.free ?? 0);
  const memUsedPct = memTotal ? Math.round(((memTotal - memAvail) / memTotal) * 100) : 0;

  const rootFs = sysinfo?.root ?? {};
  const rootTotal = Number(rootFs.total || 0);
  const rootUsed = Number(rootFs.used || 0);
  const rootUsedPct = rootTotal ? Math.round((rootUsed / rootTotal) * 100) : 0;

  const cpuUsedPct = computeCpuPct(telemetry?.cpu);
  const tempC = telemetry?.thermal?.max_c ?? null;
  const loadAvg = Array.isArray(sysinfo?.load)
    ? sysinfo.load.map((v) => (Number(v) / 65536).toFixed(2))
    : ['0.00', '0.00', '0.00'];

  const sysSectionEntry = Object.entries(uciSys).find(([, s]) => s && s['.type'] === 'system');
  const pendingChanges = uciChangesRaw?.changes ?? {};
  const pendingChangeCount = Object.values(pendingChanges).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0);

  const anyApRuntimeUp = radios.some((r) => r.runtimeUp);
  const anyApConfigEnabled = radios.some((r) => r.configEnabled);
  const anyApOutOfSync = radios.some((r) => !r.inSync);
  const band5Up = radios.some((r) => r.band === '5' && r.runtimeUp);
  const band24Up = radios.some((r) => r.band === '24' && r.runtimeUp);

  return {
    fetchedAt: Date.now(),
    pluginOnline: !!telemetry,
    pluginVersion: telemetry?.version || null,
    board: {
      model: board?.model || board?.board_name || 'OpenWrt Router',
      boardName: board?.board_name || '',
      hostname: board?.hostname || sysSectionEntry?.[1]?.hostname || 'OpenWrt',
      kernel: board?.kernel || '—',
      target: board?.release?.target || '—',
      firmware: board?.release?.description || [board?.release?.distribution, board?.release?.version].filter(Boolean).join(' ') || 'OpenWrt'
    },
    system: {
      sectionId: sysSectionEntry?.[0] || '@system[0]',
      hostname: sysSectionEntry?.[1]?.hostname || board?.hostname || 'OpenWrt',
      zonename: sysSectionEntry?.[1]?.zonename || 'UTC',
      timezone: sysSectionEntry?.[1]?.timezone || 'GMT0',
      uptimeSec: Number(sysinfo?.uptime || 0),
      loadAvg,
      cpuUsedPct,
      memTotal,
      memAvail,
      memUsedPct,
      rootTotalKb: rootTotal,
      rootUsedKb: rootUsed,
      rootUsedPct,
      tempC
    },
    capabilities: telemetry?.capabilities ?? {
      pkg_manager: 'apk',
      wireguard: wgUciIfaces.length > 0,
      openvpn: !!rcServices?.openvpn,
      tailscale: !!rcServices?.tailscale,
      adguardhome: !!rcServices?.adguardhome,
      speedtest: memTotal >= 220 * 1024 * 1024,
      speedtest_payload_mb: 0
    },
    installTier: telemetry?.install_tier ?? {
      tier: memTotal > 0 && memTotal < 220 * 1024 * 1024 ? 'core' : (rcServices?.adguardhome ? 'full' : 'standard'),
      label: memTotal > 0 && memTotal < 220 * 1024 * 1024 ? 'Tier 1 — Core (Compact Hardware)' : (rcServices?.adguardhome ? 'Tier 3 — Full' : 'Tier 2 — Standard'),
      mem_mb: Math.round(memTotal / (1024 * 1024)),
      flash_free_mb: rootTotal > 0 ? Math.round((rootTotal - rootUsed) / 1024) : null,
      installed: {
        wireguard: wgUciIfaces.length > 0,
        adguardhome: !!rcServices?.adguardhome,
        speedtest: memTotal >= 220 * 1024 * 1024
      },
      skipped_notes: []
    },
    radios,
    extraSsids,
    regdb6g: telemetry?.regdb_6g ?? {
      supported: radios.some((r) => r.supports6g),
      country: 'US',
      persist_enabled: false,
      backup_exists: false,
      phy_has_no_ir: radios.some((r) => r.band6NoIr),
      unlocked: radios.some((r) => r.supports6g && !r.band6NoIr)
    },
    hotspotSummary: {
      anyApRuntimeUp,
      anyApConfigEnabled,
      anyApOutOfSync,
      band6Up: radios.some((r) => r.band === '6' && r.runtimeUp),
      band5Up,
      band24Up,
      bridgedAp,
      primarySsid: radios.find((r) => r.runtimeUp)?.liveSsid || radios.find((r) => r.ssid)?.ssid || 'Disabled'
    },
    sta: staStatus,
    uplinks: {
      primaryType: primaryUplinkType,
      ethernet: { up: ethWanUp, ip: wanIface?.['ipv4-address']?.[0]?.address || null, proto: wanIface?.proto || uciNet.wan?.proto || 'dhcp', device: wanIface?.l3_device || uciNet.wan?.device || 'eth0' },
      repeater: { up: repeaterUp, ssid: staStatus.ssid, ip: staStatus.ipv4, signal: staStatus.signal },
      tethering: { up: tetherUp, ip: tetherIface?.['ipv4-address']?.[0]?.address || null, device: tetherIface?.l3_device || '' },
      cellular: { up: cellularUp, ip: cellularIface?.['ipv4-address']?.[0]?.address || null, device: cellularIface?.l3_device || '' }
    },
    localNet: {
      ip: lanIface?.['ipv4-address']?.[0]?.address || uciNet.lan?.ipaddr?.split('/')[0] || '192.168.1.1',
      mask: lanIface?.['ipv4-address']?.[0] ? cidrToNetmask(lanIface['ipv4-address'][0].mask) : (uciNet.lan?.netmask || '255.255.255.0'),
      prefix: lanIface?.['ipv4-address']?.[0]?.mask ?? 24,
      mac: lanDev?.mac || '—',
      device: lanIface?.l3_device || 'br-lan'
    },
    publicNet: {
      up: !!(defaultRouteIface?.up && defaultRouteIface?.['ipv4-address']?.length),
      iface: defaultRouteIface?.interface || 'wan',
      ip: defaultRouteIface?.['ipv4-address']?.[0]?.address || 'Not connected',
      mask: defaultRouteIface?.['ipv4-address']?.[0] ? cidrToNetmask(defaultRouteIface['ipv4-address'][0].mask) : '—',
      gateway: (defaultRouteIface?.route ?? []).find((r) => r.target === '0.0.0.0')?.nexthop || '—',
      mac: wanDev?.mac || '—',
      dns: defaultRouteIface?.['dns-server'] ?? [],
      ssid: primaryUplinkType === 'repeater' ? staStatus.ssid : '—'
    },
    interfaces: ifaces,
    netDevs: netDevs ?? {},
    uciNet,
    clients,
    dhcp: {
      lanSection: dhcpLan,
      dnsmasqId: dnsmasqSec?.[0] || null,
      dnsmasq: dnsmasqSec?.[1] || {},
      staticLeases
    },
    vpn: {
      active: vpnActive,
      label: vpnLabel,
      killSwitch: vpnKillSwitch,
      wireguard: wgUciIfaces,
      tailscale: telemetry?.tailscale ?? { installed: false },
      openvpnInstalled: !!(telemetry?.capabilities?.openvpn || rcServices?.openvpn),
      openvpnRunning: ovpnRunning
    },
    travel: {
      rebindProtection,
      wanMacaddr,
      wwanMacaddr,
      wifiProfiles: wifiProfilesRaw?.profiles ?? []
    },
    landing: telemetry?.landing ?? { mode: 'luci', luci_url: '/cgi-bin/luci/', pocket_ap_url: '/pocket-ap/' },
    portal: telemetry?.portal ?? { active: false, wwan_up: repeaterUp, online: false, portal_detected: false },
    portalAutoLogin: telemetry?.portal_autologin ?? {
      ok: false,
      curl_installed: false,
      helper_installed: false,
      config: {
        enabled: false,
        auto_open_portal_mode: true,
        keepalive_enabled: false,
        keepalive_interval_min: 15,
        last_name: '',
        room_number: '',
        email: '',
        access_code: '',
        custom_post_url: '',
        custom_post_body: ''
      },
      last: null
    },
    hwSwitch: telemetry?.hw_switch ?? { supported: false, position: 'unknown', action: 'none', wg_iface: 'wg0', vpn_killswitch: false, invert: false, last: { at: 0, state: '', action: '', result: '' } },
    ttl: telemetry?.ttl ?? { wwan_ttl: 0, tether_ttl: 0, active: false },
    tether: {
      ...(telemetry?.tether ?? { installed: false, kmods: {}, usbmuxd_installed: false, usbmuxd_running: false, state: 'idle', uci_disabled: false, uci_device: '', netdev: null, usb_devices: [] }),
      iface: ifaces.find((i) => i.interface === 'tethering') || tetherIface || null
    },
    clientSurveyRunning: !!telemetry?.client_survey_running,
    adblock: {
      active: aghActive,
      running: aghRunning,
      portalBypassed: aghPortalBypassed,
      agh: aghStatus || {
        installed: !!rcServices?.adguardhome,
        configured: false,
        running: aghRunning,
        dns_forwarded: false,
        portal_bypassed: false,
        auth_required: false,
        ui_port: 3000,
        dns_port: 5353,
        protection_enabled: false,
        filtering_enabled: false,
        version: '',
        stats: { num_dns_queries: 0, num_blocked_filtering: 0, blocked_pct: 0, avg_processing_time_ms: 0, top_blocked_domains: [] },
        filters: [],
        total_rules: 0,
        user_rules: []
      }
    },
    firewall: {
      active: fwRunning,
      zones: Object.entries(uciFw).filter(([, s]) => s && s['.type'] === 'zone').map(([id, s]) => ({ id, ...s }))
    },
    services: rcServices ?? {},
    usbDevices: usbRaw?.devices ?? [],
    uciChanges: {
      count: pendingChangeCount,
      raw: pendingChanges
    }
  };
}

// ---- Write Workflows -------------------------------------------------------

/**
 * Save Hotspot AP configuration for one radio.
 * Explicitly syncs BOTH `wifi-device.disabled` AND `wifi-iface.disabled`
 * so OpenWrt / LuCI / hostapd always agree — while NEVER disabling the
 * physical `wifi-device` if an enabled Wi-Fi Client (STA) is running on it,
 * and automatically aligning channel/htmode/country for AP+STA concurrency!
 */
function radioHasOtherEnabledIfaceInUci(wUci, radioId, excludeIfaceId = '') {
  return Object.entries(wUci || {}).some(([id, s]) =>
    s &&
    s['.type'] === 'wifi-iface' &&
    s.device === radioId &&
    id !== excludeIfaceId &&
    !isTruthy(s.disabled)
  );
}

export async function saveHotspotRadio(radio, form) {
  const targetBandKey = form.band === '6' || form.band === '6g'
    ? '6'
    : form.band === '5' || form.band === '5g'
      ? '5'
      : form.band === '24' || form.band === '2g'
        ? '24'
        : radio.band;
  const targetUciBand = targetBandKey === '6' ? '6g' : targetBandKey === '5' ? '5g' : '2g';

  let encryption = form.encryption || (targetBandKey === '6' ? 'sae' : 'sae-mixed');
  if (targetBandKey === '6') {
    if (encryption === 'none') encryption = 'owe';
    else if (encryption !== 'sae' && encryption !== 'owe') encryption = 'sae';
  }
  const keyErr = validateWifiKey(encryption, form.key);
  if (keyErr) throw new Error(keyErr);

  const [wUciRaw, liveWireless, ifaceDump] = await Promise.all([
    uciGet('wireless').catch(() => ({ values: {} })),
    ubusCall('luci-rpc', 'getWirelessDevices').catch(() => ({})),
    ubusCall('network.interface', 'dump').catch(() => ({ interface: [] }))
  ]);
  const wUci = wUciRaw?.values ?? {};
  const enabledStas = getEnabledStaSections(wUci, radio.id);
  const wiredUp = hasWiredOrTetherUplink(ifaceDump);
  let radioHasEnabledSta = enabledStas.length > 0;
  const radioHasOtherActiveIface = radioHasOtherEnabledIfaceInUci(wUci, radio.id, radio.ifaceId || `default_${radio.id}`);

  const enabled = !!form.enabled;
  if (enabled && targetBandKey === '6' && radio.band6NoIr) {
    throw new Error('6 GHz channels are currently blocked by regulatory NO-IR. Enable "6 GHz Regulatory Unlock" first, then click Save & Apply.');
  }

  // If Ethernet/USB WAN is active and this radio has a stale/disconnected Wi-Fi Client (STA),
  // disable the orphaned STA so hostapd can broadcast the AP instead of deadlocking in scanning state.
  const disabledStaleSta = [];
  if (enabled && radioHasEnabledSta && !radio.staOnRadio?.associated && wiredUp) {
    for (const sta of enabledStas) {
      await uciSet('wireless', sta.id, { disabled: '1' });
      disabledStaleSta.push({ radioId: radio.id, bandLabel: radio.bandLabel, ssid: sta.ssid });
    }
    radioHasEnabledSta = false;
  }

  // CRITICAL: Never disable the physical radio while an enabled STA, Guest AP, or Alt AP is using it!
  const devDisabled = (!enabled && !radioHasEnabledSta && !radioHasOtherActiveIface) ? '1' : '0';

  let channel = form.channel || 'auto';
  let htmode = form.htmode || radio.htmode;
  let country = (form.country && form.country.trim()) ? form.country.trim().toUpperCase() : '';
  let adjustedChannel = null;
  let adjustedHtmode = null;
  let inheritedCountry = null;
  let adjustedFor160 = false;

  if (!country && (!radio.country || radio.country === '00')) {
    const fb = resolveFallbackCountry(wUci, liveWireless);
    if (fb) {
      country = fb;
      inheritedCountry = fb;
    } else if (targetBandKey === '6') {
      country = 'US';
      inheritedCountry = 'US';
    }
  }

  // 6 GHz (Wi-Fi 6E) channel & HE-only guard
  if (targetBandKey === '6') {
    if (channel !== 'auto') {
      const chNum = Number(channel);
      if (!Number.isFinite(chNum) || chNum < 1 || chNum > 233 || (chNum - 1) % 4 !== 0) {
        channel = '37'; // Preferred Scanning Channel (6135 MHz)
        adjustedChannel = '37';
      }
    }
    if (!/^E?HE(20|40|80|160|320)$/.test(String(htmode || ''))) {
      htmode = (radio.supportedHtmodes || []).includes('HE160') ? 'HE160' : 'HE80';
      adjustedHtmode = htmode;
    }
  } else if (targetBandKey === '24' && channel !== 'auto') {
    const chNum = Number(channel);
    if (!Number.isFinite(chNum) || chNum < 1 || chNum > 14) {
      channel = 'auto';
      adjustedChannel = 'auto';
    }
  } else if (targetBandKey === '5' && channel !== 'auto') {
    const chNum = Number(channel);
    if (!Number.isFinite(chNum) || chNum < 36 || chNum > 165) {
      channel = '36';
      adjustedChannel = '36';
    }
  }

  // 5 GHz regulatory width guard: UNII-3 (Ch 149-161) is max 80 MHz, Ch 165 is 20 MHz only.
  // If user explicitly requests 160 MHz while on Ch 149-165, move to Ch 36 (160 MHz UNII-1+2A)
  // so hostapd starts cleanly instead of rejecting the config.
  if (enabled && !radioHasEnabledSta && targetBandKey === '5' && channel !== 'auto') {
    const chNum = Number(channel);
    const reqW = htmodeWidthMhz(htmode);
    if (reqW >= 160 && Number.isFinite(chNum) && chNum >= 149) {
      channel = '36';
      adjustedChannel = '36';
      adjustedFor160 = true;
    } else if (Number.isFinite(chNum) && chNum >= 165 && reqW > 20) {
      const supported = radio.supportedHtmodes?.length
        ? radio.supportedHtmodes
        : (liveWireless?.[radio.id]?.iwinfo?.htmodes ?? []);
      const safeHt = pickCompatibleHtmode(htmode, supported, targetBandKey, 20, chNum);
      if (safeHt && safeHt !== htmode) {
        htmode = safeHt;
        adjustedHtmode = safeHt;
      }
    }
  }

  if (enabled && radioHasEnabledSta) {
    const staInfo = radio.staOnRadio || {};
    const liveStaCh = staInfo.channel;
    const liveStaW = staInfo.widthMhz;
    const supported = radio.supportedHtmodes?.length
      ? radio.supportedHtmodes
      : (liveWireless?.[radio.id]?.iwinfo?.htmodes ?? []);

    if (liveStaCh && String(channel) !== String(liveStaCh)) {
      channel = String(liveStaCh);
      adjustedChannel = channel;
    }
    if (liveStaW) {
      const safeHt = pickCompatibleHtmode(htmode, supported, targetBandKey, liveStaW, liveStaCh || channel);
      if (htmodeWidthMhz(htmode) > htmodeWidthMhz(safeHt)) {
        htmode = safeHt;
        adjustedHtmode = safeHt;
      }
    }
  }

  const devPatch = {
    disabled: devDisabled,
    band: targetUciBand,
    channel,
    htmode
  };
  if (country) devPatch.country = country;

  await uciSet('wireless', radio.id, devPatch);
  if (form.txpower && String(form.txpower).trim()) {
    await uciSet('wireless', radio.id, { txpower: String(form.txpower).trim() });
  } else {
    await uciDelete('wireless', radio.id, 'txpower').catch(() => {});
  }

  const ifaceValues = {
    device: radio.id,
    mode: 'ap',
    network: radio.network || 'lan',
    disabled: enabled ? '0' : '1',
    ssid: form.ssid.trim() || 'Pocket-AP',
    encryption,
    key: (encryption === 'none' || encryption === 'owe') ? '' : form.key,
    hidden: form.hidden ? '1' : '0',
    isolate: form.isolate ? '1' : '0',
    wmm: form.wmm ? '1' : '0',
    ieee80211r: form.roaming ? '1' : '0'
  };
  if (targetBandKey === '6') {
    ifaceValues.ieee80211w = '2';
  }

  if (radio.ifaceId) {
    await uciSet('wireless', radio.ifaceId, ifaceValues);
    if (targetBandKey !== '6') {
      await uciDelete('wireless', radio.ifaceId, 'ieee80211w').catch(() => {});
    }
  } else {
    await uciAdd('wireless', 'wifi-iface', `default_${radio.id}`, ifaceValues);
  }

  // 160 MHz and DFS channels (52-144) on 5 GHz require a mandatory 60s FCC/ETSI radar CAC check.
  // 6 GHz has NO radar DFS wait!
  const needsDfsCac = !!(
    enabled &&
    targetBandKey === '5' &&
    (htmodeWidthMhz(htmode) >= 160 || isDfsChannel(channel))
  );
  const rollbackSec = needsDfsCac ? 180 : 90;

  await uciApplyRollback(rollbackSec + 5);

  // Runtime-only nudge (safe during rollback) to guard against OpenWrt 25.12 hostapd BSS-reload desync
  if (enabled && radioHasEnabledSta) {
    setTimeout(() => { syncApSta(radio.id, { noUci: true }).catch(() => {}); }, 3500);
  }

  return {
    keptRadioForSta: !enabled && radioHasEnabledSta,
    sharedWithSta: enabled && radioHasEnabledSta,
    disabledStaleSta,
    adjustedChannel,
    adjustedHtmode,
    adjustedFor160,
    inheritedCountry,
    needsDfsCac,
    rollbackSec
  };
}

export function set6gRegdbUnlock(enabled, country = 'US') {
  return ubusCall('pocket-ap', 'regdb_6g_set', { enabled: !!enabled, country: String(country || 'US').toUpperCase() });
}

export async function toggleRadioPower(radio, enable) {
  const [wUciRaw, liveWireless, ifaceDump] = await Promise.all([
    uciGet('wireless').catch(() => ({ values: {} })),
    ubusCall('luci-rpc', 'getWirelessDevices').catch(() => ({})),
    ubusCall('network.interface', 'dump').catch(() => ({ interface: [] }))
  ]);
  const wUci = wUciRaw?.values ?? {};
  const enabledStas = getEnabledStaSections(wUci, radio.id);
  let radioHasEnabledSta = enabledStas.length > 0;
  const radioHasOtherActiveIface = radioHasOtherEnabledIfaceInUci(wUci, radio.id, radio.ifaceId || `default_${radio.id}`);

  const disabledStaleSta = [];
  if (enable && radioHasEnabledSta && !radio.staOnRadio?.associated && hasWiredOrTetherUplink(ifaceDump)) {
    for (const sta of enabledStas) {
      await uciSet('wireless', sta.id, { disabled: '1' });
      disabledStaleSta.push({ radioId: radio.id, bandLabel: radio.bandLabel, ssid: sta.ssid });
    }
    radioHasEnabledSta = false;
  }

  // CRITICAL: Only disable wifi-device when no enabled STA / Guest / Alt AP is using this radio!
  const devPatch = { disabled: (!enable && !radioHasEnabledSta && !radioHasOtherActiveIface) ? '1' : '0' };
  let adjustedChannel = null;
  let adjustedHtmode = null;

  if (enable && radioHasEnabledSta) {
    const staInfo = radio.staOnRadio || {};
    const liveStaCh = staInfo.channel;
    const liveStaW = staInfo.widthMhz;
    const supported = radio.supportedHtmodes?.length
      ? radio.supportedHtmodes
      : (liveWireless?.[radio.id]?.iwinfo?.htmodes ?? []);

    if (liveStaCh && String(radio.channel) !== String(liveStaCh)) {
      devPatch.channel = String(liveStaCh);
      adjustedChannel = devPatch.channel;
    }
    if (liveStaW) {
      const safeHt = pickCompatibleHtmode(radio.htmode, supported, radio.band, liveStaW, liveStaCh || radio.channel);
      if (htmodeWidthMhz(radio.htmode) > htmodeWidthMhz(safeHt)) {
        devPatch.htmode = safeHt;
        adjustedHtmode = safeHt;
      }
    }
    if (!radio.country || radio.country === '00') {
      const fb = resolveFallbackCountry(wUci, liveWireless);
      if (fb) devPatch.country = fb;
    }
  }

  await uciSet('wireless', radio.id, devPatch);
  if (radio.ifaceId) {
    await uciSet('wireless', radio.ifaceId, { disabled: enable ? '0' : '1' });
  }
  await uciApplyRollback(95);

  if (enable && radioHasEnabledSta) {
    setTimeout(() => { syncApSta(radio.id, { noUci: true }).catch(() => {}); }, 3500);
  }

  return {
    keptRadioForSta: !enable && radioHasEnabledSta,
    sharedWithSta: enable && radioHasEnabledSta,
    disabledStaleSta,
    adjustedChannel,
    adjustedHtmode
  };
}

async function upsertUciSection(config, currentValues, type, name, values) {
  if (currentValues && currentValues[name]) {
    await uciSet(config, name, values);
  } else {
    await uciAdd(config, type, name, values);
  }
}

/**
 * Configure or toggle the Isolated Guest Network (separate `br-guest` L3 subnet,
 * dedicated DHCP pool, strict `guest` firewall zone blocking LAN & router admin,
 * and 1+ Wi-Fi AP VIFs `pocket_ap_guest_<radio>`).
 */
export async function saveGuestNetwork(radios, cfg) {
  const enabled = !!cfg.enabled;
  const ssid = String(cfg.ssid || '').trim();
  const encryption = cfg.encryption || 'sae-mixed';
  const key = encryption === 'none' ? '' : String(cfg.key || '');
  const bands = Array.isArray(cfg.bands) ? cfg.bands.filter(Boolean) : [];
  const ip = String(cfg.ip || '192.168.9.1').trim();

  if (!ssid || ssid.length > 32) {
    throw new Error('Guest SSID must be between 1 and 32 characters.');
  }
  if (enabled) {
    const keyErr = validateWifiKey(encryption, key);
    if (keyErr) throw new Error(keyErr);
    if (!bands.length) {
      throw new Error('Select at least one Wi-Fi band (2.4 GHz or 5 GHz) for the Guest network.');
    }
  }
  if (!validIpv4(ip)) {
    throw new Error('Guest Gateway IP must be a valid IPv4 address (e.g. 192.168.9.1).');
  }
  const ipParts = ip.split('.').map(Number);
  if (ipParts[3] < 1 || ipParts[3] > 254) {
    throw new Error('Guest Gateway IP host octet must be between .1 and .254.');
  }

  const [wUciRaw, netUciRaw, dhcpUciRaw, fwUciRaw, liveWireless, ifaceDump] = await Promise.all([
    uciGet('wireless').catch(() => ({ values: {} })),
    uciGet('network').catch(() => ({ values: {} })),
    uciGet('dhcp').catch(() => ({ values: {} })),
    uciGet('firewall').catch(() => ({ values: {} })),
    ubusCall('luci-rpc', 'getWirelessDevices').catch(() => ({})),
    ubusCall('network.interface', 'dump').catch(() => ({ interface: [] }))
  ]);
  const wUci = wUciRaw?.values ?? {};
  const netUci = netUciRaw?.values ?? {};
  const dhcpUci = dhcpUciRaw?.values ?? {};
  const fwUci = fwUciRaw?.values ?? {};
  const wiredUp = hasWiredOrTetherUplink(ifaceDump);

  const lanIp = String(netUci.lan?.ipaddr || '192.168.1.1');
  if (lanIp.split('.').slice(0, 3).join('.') === ipParts.slice(0, 3).join('.')) {
    throw new Error(`Guest subnet (${ipParts.slice(0, 3).join('.')}.0/24) cannot overlap with your LAN subnet (${lanIp}). Choose a different subnet like 192.168.9.1.`);
  }

  // 1. Dedicated guest bridge & static L3 interface
  await upsertUciSection('network', netUci, 'device', 'guest_dev', {
    name: 'br-guest',
    type: 'bridge',
    bridge_empty: '1'
  });
  await upsertUciSection('network', netUci, 'interface', 'guest', {
    proto: 'static',
    device: 'br-guest',
    ipaddr: ip,
    netmask: '255.255.255.0',
    disabled: enabled ? '0' : '1'
  });

  // 2. Dedicated DHCP pool on br-guest (dnsmasq localservice serves DNS to br-guest natively)
  await upsertUciSection('dhcp', dhcpUci, 'dhcp', 'guest', {
    interface: 'guest',
    start: '100',
    limit: '150',
    leasetime: '12h',
    ignore: enabled ? '0' : '1'
  });

  // 3. Strict Guest firewall isolation (WAN internet + DHCP + DNS only; blocks LAN & router UI/SSH)
  await upsertUciSection('firewall', fwUci, 'zone', 'guest_zone', {
    name: 'guest',
    network: ['guest'],
    input: 'REJECT',
    output: 'ACCEPT',
    forward: 'REJECT'
  });
  await upsertUciSection('firewall', fwUci, 'forwarding', 'guest_wan', {
    src: 'guest',
    dest: 'wan',
    enabled: enabled ? '1' : '0'
  });
  await upsertUciSection('firewall', fwUci, 'rule', 'guest_dhcp', {
    name: 'Allow-Guest-DHCP',
    src: 'guest',
    proto: ['udp'],
    dest_port: '67-68',
    target: 'ACCEPT',
    enabled: enabled ? '1' : '0'
  });
  await upsertUciSection('firewall', fwUci, 'rule', 'guest_dns', {
    name: 'Allow-Guest-DNS',
    src: 'guest',
    proto: ['tcp', 'udp'],
    dest_port: '53',
    target: 'ACCEPT',
    enabled: enabled ? '1' : '0'
  });

  // 4. Wi-Fi AP VIFs per radio
  const syncedStaRadios = [];
  const disabledStaleSta = [];
  for (const r of radios) {
    const secId = `pocket_ap_guest_${r.id}`;
    const wantOnBand = enabled && bands.includes(r.id);
    const exists = !!wUci[secId];
    if (!wantOnBand && !exists) continue;
    if (wantOnBand && r.band === '6' && r.band6NoIr) {
      throw new Error(`6 GHz (${r.id}) is blocked by regulatory NO-IR. Enable 6 GHz Regulatory Unlock first or uncheck 6 GHz.`);
    }

    if (wantOnBand) {
      const devPatch = { disabled: '0' };
      const enabledStas = getEnabledStaSections(wUci, r.id);
      let radioHasSta = enabledStas.length > 0;
      if (radioHasSta && !r.staOnRadio?.associated && wiredUp) {
        for (const sta of enabledStas) {
          await uciSet('wireless', sta.id, { disabled: '1' });
          disabledStaleSta.push({ radioId: r.id, bandLabel: r.bandLabel, ssid: sta.ssid });
        }
        radioHasSta = false;
      }
      if (!r.country || r.country === '00') {
        const fb = resolveFallbackCountry(wUci, liveWireless);
        if (fb) devPatch.country = fb;
      }
      if (radioHasSta) {
        const staInfo = r.staOnRadio || {};
        const supported = r.supportedHtmodes?.length
          ? r.supportedHtmodes
          : (liveWireless?.[r.id]?.iwinfo?.htmodes ?? []);
        if (staInfo.channel && String(r.channel) !== String(staInfo.channel)) {
          devPatch.channel = String(staInfo.channel);
        }
        if (staInfo.widthMhz) {
          const safeHt = pickCompatibleHtmode(r.htmode, supported, r.band, staInfo.widthMhz, staInfo.channel || r.channel);
          if (htmodeWidthMhz(r.htmode) > htmodeWidthMhz(safeHt)) {
            devPatch.htmode = safeHt;
          }
        }
        syncedStaRadios.push(r.id);
      }
      await uciSet('wireless', r.id, devPatch);
    } else if (!radioHasOtherEnabledIfaceInUci(wUci, r.id, secId)) {
      await uciSet('wireless', r.id, { disabled: '1' });
    }

    let bandEnc = encryption;
    if (r.band === '6') {
      if (bandEnc === 'none') bandEnc = 'owe';
      else if (bandEnc !== 'sae' && bandEnc !== 'owe') bandEnc = 'sae';
    }
    const guestIfaceVals = {
      device: r.id,
      mode: 'ap',
      network: 'guest',
      disabled: wantOnBand ? '0' : '1',
      ssid,
      encryption: bandEnc,
      key: (bandEnc === 'none' || bandEnc === 'owe') ? '' : key,
      hidden: cfg.hidden ? '1' : '0',
      isolate: cfg.isolate !== false ? '1' : '0',
      wmm: '1'
    };
    if (r.band === '6') guestIfaceVals.ieee80211w = '2';
    await upsertUciSection('wireless', wUci, 'wifi-iface', secId, guestIfaceVals);
  }

  await uciApplyRollback(95);

  for (const rid of syncedStaRadios) {
    setTimeout(() => { syncApSta(rid, { noUci: true }).catch(() => {}); }, 3500);
  }

  return { enabled, bands: enabled ? bands : [], ip, syncedStaRadios, disabledStaleSta };
}

/**
 * Completely remove the Guest Network (Wi-Fi VIFs, firewall rules/zone, DHCP pool, and bridge).
 */
export async function removeGuestNetwork(radios) {
  const [wUciRaw, netUciRaw, dhcpUciRaw, fwUciRaw] = await Promise.all([
    uciGet('wireless').catch(() => ({ values: {} })),
    uciGet('network').catch(() => ({ values: {} })),
    uciGet('dhcp').catch(() => ({ values: {} })),
    uciGet('firewall').catch(() => ({ values: {} }))
  ]);
  const wUci = wUciRaw?.values ?? {};
  const netUci = netUciRaw?.values ?? {};
  const dhcpUci = dhcpUciRaw?.values ?? {};
  const fwUci = fwUciRaw?.values ?? {};

  for (const r of radios) {
    const secId = `pocket_ap_guest_${r.id}`;
    if (wUci[secId]) {
      await uciDelete('wireless', secId).catch(() => {});
      if (!radioHasOtherEnabledIfaceInUci(wUci, r.id, secId)) {
        await uciSet('wireless', r.id, { disabled: '1' }).catch(() => {});
      }
    }
  }
  for (const fwSec of ['guest_dns', 'guest_dhcp', 'guest_wan', 'guest_zone']) {
    if (fwUci[fwSec]) await uciDelete('firewall', fwSec).catch(() => {});
  }
  if (dhcpUci.guest) await uciDelete('dhcp', 'guest').catch(() => {});
  if (netUci.guest) await uciDelete('network', 'guest').catch(() => {});
  if (netUci.guest_dev) await uciDelete('network', 'guest_dev').catch(() => {});

  await uciApplyRollback(95);
}

/**
 * Configure or toggle the Extra / Spare Alt SSID on the same LAN (`lan` / `br-lan`).
 * Useful for IoT devices, legacy WPA2-only gadgets, or a spare travel SSID.
 */
export async function saveAltSsid(radios, cfg) {
  const enabled = !!cfg.enabled;
  const ssid = String(cfg.ssid || '').trim();
  const encryption = cfg.encryption || 'psk2';
  const key = encryption === 'none' ? '' : String(cfg.key || '');
  const bands = Array.isArray(cfg.bands) ? cfg.bands.filter(Boolean) : [];

  if (!ssid || ssid.length > 32) {
    throw new Error('Alt SSID must be between 1 and 32 characters.');
  }
  if (enabled) {
    const keyErr = validateWifiKey(encryption, key);
    if (keyErr) throw new Error(keyErr);
    if (!bands.length) {
      throw new Error('Select at least one Wi-Fi band (2.4 GHz or 5 GHz) for the Extra/Alt SSID.');
    }
  }

  const [wUciRaw, liveWireless, ifaceDump] = await Promise.all([
    uciGet('wireless').catch(() => ({ values: {} })),
    ubusCall('luci-rpc', 'getWirelessDevices').catch(() => ({})),
    ubusCall('network.interface', 'dump').catch(() => ({ interface: [] }))
  ]);
  const wUci = wUciRaw?.values ?? {};
  const wiredUp = hasWiredOrTetherUplink(ifaceDump);

  const syncedStaRadios = [];
  const disabledStaleSta = [];
  for (const r of radios) {
    const secId = `pocket_ap_alt_${r.id}`;
    const wantOnBand = enabled && bands.includes(r.id);
    const exists = !!wUci[secId];
    if (!wantOnBand && !exists) continue;
    if (wantOnBand && r.band === '6' && r.band6NoIr) {
      throw new Error(`6 GHz (${r.id}) is blocked by regulatory NO-IR. Enable 6 GHz Regulatory Unlock first or uncheck 6 GHz.`);
    }

    if (wantOnBand) {
      const devPatch = { disabled: '0' };
      const enabledStas = getEnabledStaSections(wUci, r.id);
      let radioHasSta = enabledStas.length > 0;
      if (radioHasSta && !r.staOnRadio?.associated && wiredUp) {
        for (const sta of enabledStas) {
          await uciSet('wireless', sta.id, { disabled: '1' });
          disabledStaleSta.push({ radioId: r.id, bandLabel: r.bandLabel, ssid: sta.ssid });
        }
        radioHasSta = false;
      }
      if (!r.country || r.country === '00') {
        const fb = resolveFallbackCountry(wUci, liveWireless);
        if (fb) devPatch.country = fb;
      }
      if (radioHasSta) {
        const staInfo = r.staOnRadio || {};
        const supported = r.supportedHtmodes?.length
          ? r.supportedHtmodes
          : (liveWireless?.[r.id]?.iwinfo?.htmodes ?? []);
        if (staInfo.channel && String(r.channel) !== String(staInfo.channel)) {
          devPatch.channel = String(staInfo.channel);
        }
        if (staInfo.widthMhz) {
          const safeHt = pickCompatibleHtmode(r.htmode, supported, r.band, staInfo.widthMhz, staInfo.channel || r.channel);
          if (htmodeWidthMhz(r.htmode) > htmodeWidthMhz(safeHt)) {
            devPatch.htmode = safeHt;
          }
        }
        syncedStaRadios.push(r.id);
      }
      await uciSet('wireless', r.id, devPatch);
    } else if (!radioHasOtherEnabledIfaceInUci(wUci, r.id, secId)) {
      await uciSet('wireless', r.id, { disabled: '1' });
    }

    let bandEnc = encryption;
    if (r.band === '6') {
      if (bandEnc === 'none') bandEnc = 'owe';
      else if (bandEnc !== 'sae' && bandEnc !== 'owe') bandEnc = 'sae';
    }
    const altIfaceVals = {
      device: r.id,
      mode: 'ap',
      network: 'lan',
      disabled: wantOnBand ? '0' : '1',
      ssid,
      encryption: bandEnc,
      key: (bandEnc === 'none' || bandEnc === 'owe') ? '' : key,
      hidden: cfg.hidden ? '1' : '0',
      isolate: cfg.isolate ? '1' : '0',
      wmm: '1'
    };
    if (r.band === '6') altIfaceVals.ieee80211w = '2';
    await upsertUciSection('wireless', wUci, 'wifi-iface', secId, altIfaceVals);
  }

  await uciApplyRollback(95);

  for (const rid of syncedStaRadios) {
    setTimeout(() => { syncApSta(rid, { noUci: true }).catch(() => {}); }, 3500);
  }

  return { enabled, bands: enabled ? bands : [], syncedStaRadios, disabledStaleSta };
}

/**
 * Remove the Extra / Spare Alt SSID Wi-Fi VIFs from UCI.
 */
export async function removeAltSsid(radios) {
  const wUciRaw = await uciGet('wireless').catch(() => ({ values: {} }));
  const wUci = wUciRaw?.values ?? {};

  for (const r of radios) {
    const secId = `pocket_ap_alt_${r.id}`;
    if (wUci[secId]) {
      await uciDelete('wireless', secId).catch(() => {});
      if (!radioHasOtherEnabledIfaceInUci(wUci, r.id, secId)) {
        await uciSet('wireless', r.id, { disabled: '1' }).catch(() => {});
      }
    }
  }

  await uciApplyRollback(95);
}

/**
 * Scan nearby Wi-Fi networks across all radios using `iwinfo.scan`.
 * Captures operating channel width (20/40/80/160 MHz) & DFS status for safe AP+STA concurrency.
 */
export async function scanWifiNetworks(radios) {
  const results = new Map();
  let scannedCount = 0;
  let lastErr = null;

  for (const r of radios) {
    const targets = [...new Set([r.activeIfname, r.staIfname, r.id].filter(Boolean))];
    let ok = false;
    for (const dev of targets) {
      try {
        const res = await ubusCall('iwinfo', 'scan', { device: dev });
        scannedCount++;
        ok = true;
        for (const item of res?.results ?? []) {
          const ssid = item.ssid || '';
          if (!ssid) continue;
          const ch = item.channel ?? '?';
          const entry = {
            ssid,
            bssid: item.bssid || '',
            channel: ch,
            widthMhz: extractScanWidthMhz(item),
            isDfs: isDfsChannel(ch),
            signal: Number(item.signal ?? -90),
            locked: !!item?.encryption?.enabled,
            encryption: uciEncFromScan(item.encryption),
            encDesc: item?.encryption?.description || (item?.encryption?.enabled ? 'WPA/WPA2' : 'Open'),
            radioId: r.id,
            band: r.band,
            bandLabel: r.bandLabel,
            radioHasAp: !!r.configEnabled
          };
          const key = `${ssid}__${r.id}`;
          const prev = results.get(key);
          if (!prev) {
            results.set(key, entry);
          } else if (prev.isDfs && !entry.isDfs && entry.signal >= -78 && entry.signal >= prev.signal - 15) {
            // Prefer non-DFS BSSID when signal is solid so same-radio AP+STA avoids DFS CAC failure
            results.set(key, entry);
          } else if (!prev.isDfs && entry.isDfs && prev.signal >= -78 && prev.signal >= entry.signal - 15) {
            // Keep existing non-DFS BSSID
          } else if (entry.signal > prev.signal) {
            results.set(key, entry);
          }
        }
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!ok && !lastErr) lastErr = new Error(`Could not scan ${r.id}`);
  }

  if (scannedCount === 0) {
    throw lastErr || new Error('No Wi-Fi radio responded to iwinfo.scan. Ensure rpcd-mod-iwinfo is installed and at least one radio is up.');
  }

  return [...results.values()].sort((a, b) => b.signal - a.signal);
}

/**
 * Join an upstream Wi-Fi network as a routed travel repeater (`wwan` DHCP client).
 * Automatically aligns channel, htmode (channel width), and country code when
 * sharing the radio with an active Hotspot AP so single-channel AP+STA stays stable!
 * Supports optional custom/generated client MAC (`options.macaddr` or `network.macaddr`)
 * applied directly to UCI `wireless.<sta>.macaddr` so 802.11 auth/assoc & DHCP use it.
 */
export async function joinWifiRepeater(network, key, options = {}) {
  if (network.locked) {
    const err = validateWifiKey(network.encryption, key);
    if (err) throw new Error(err);
  }
  const rawMac = options.macaddr !== undefined ? options.macaddr : (network.macaddr || '');
  const cleanMac = normalizeUnicastMac(rawMac);
  const rawTtl = options.ttl !== undefined ? options.ttl : (network.ttl || 0);
  const cleanTtl = normalizeTtl(rawTtl);

  const [netUciRaw, wUciRaw, liveWireless] = await Promise.all([
    uciGet('network').catch(() => ({ values: {} })),
    uciGet('wireless').catch(() => ({ values: {} })),
    ubusCall('luci-rpc', 'getWirelessDevices').catch(() => ({}))
  ]);
  const netUci = netUciRaw?.values ?? {};
  const wUci = wUciRaw?.values ?? {};

  // OpenWrt 25.12 sets global `dhcp_default_duid` which makes udhcpc send a static
  // MAC-independent RFC 4361 Client-ID — breaking custom/generated Client MACs by
  // causing upstream DHCP servers to re-issue the old MAC's IP (ARP/firewall conflict).
  // `sendclientid: 'hardware'` derives Option 61 from the active STA MAC, and
  // `hostname: '*'` suppresses leaking the router hostname when spoofing a custom MAC.
  const wwanCfg = { proto: 'dhcp', sendclientid: 'hardware', metric: '30' };
  if (cleanMac) {
    wwanCfg.hostname = '*';
  }
  if (!netUci.wwan) {
    await uciAdd('network', 'interface', 'wwan', wwanCfg);
  } else {
    await uciSet('network', 'wwan', wwanCfg);
    if (!cleanMac && netUci.wwan?.hostname === '*') {
      await uciDelete('network', 'wwan', 'hostname').catch(() => {});
    }
  }
  // Keep `wireless.<sta>.macaddr` as the single source of truth for the STA radio MAC
  if (netUci.wwan?.macaddr) {
    await uciDelete('network', 'wwan', 'macaddr').catch(() => {});
  }

  const devCfg = wUci[network.radioId] || {};
  const liveDev = liveWireless?.[network.radioId] || {};
  const apOnRadio = radioHasEnabledApInUci(wUci, network.radioId);

  const devPatch = { disabled: '0' };
  let adjustedChannel = null;
  let adjustedHtmode = null;
  let inheritedCountry = null;

  if (!devCfg.country || devCfg.country === '00') {
    const fb = resolveFallbackCountry(wUci, liveWireless);
    if (fb) {
      devPatch.country = fb;
      inheritedCountry = fb;
    }
  }

  // Same-radio AP+STA concurrency: align channel & cap htmode to upstream AP's width!
  if (apOnRadio) {
    const chNum = Number(network.channel);
    if (Number.isFinite(chNum) && chNum > 0) {
      if (String(devCfg.channel) !== String(chNum)) {
        devPatch.channel = String(chNum);
        adjustedChannel = devPatch.channel;
      }
    }
    const bandInfo = normBand(devCfg, liveDev);
    const supported = liveDev?.iwinfo?.htmodes ?? [];
    const targetW = Number(network.widthMhz) || 20;
    const safeHt = pickCompatibleHtmode(devCfg.htmode || liveDev?.config?.htmode, supported, bandInfo.key, targetW, chNum);
    if (safeHt && safeHt !== devCfg.htmode && htmodeWidthMhz(devCfg.htmode) > htmodeWidthMhz(safeHt)) {
      devPatch.htmode = safeHt;
      adjustedHtmode = safeHt;
    }
  }

  await uciSet('wireless', network.radioId, devPatch);

  let existingSta = null;
  for (const [id, s] of Object.entries(wUci)) {
    if (s && s['.type'] === 'wifi-iface' && s.mode === 'sta') {
      existingSta = id;
      break;
    }
  }

  const staCfg = {
    device: network.radioId,
    mode: 'sta',
    network: 'wwan',
    disabled: '0',
    ssid: network.ssid,
    encryption: network.locked ? network.encryption : 'none',
    key: network.locked ? key : ''
  };
  if (cleanMac) {
    staCfg.macaddr = cleanMac.toLowerCase();
  }
  if (existingSta) {
    await uciSet('wireless', existingSta, staCfg);
    if (!cleanMac && wUci[existingSta]?.macaddr) {
      await uciDelete('wireless', existingSta, 'macaddr').catch(() => {});
    }
  } else {
    await uciAdd('wireless', 'wifi-iface', 'pocket_wwan_sta', staCfg);
  }

  // Wire `wwan` into the masqueraded `wan` firewall zone
  const fwUci = (await uciGet('firewall'))?.values ?? {};
  const wanZone = Object.entries(fwUci).find(([, s]) => s && s['.type'] === 'zone' && s.name === 'wan');
  if (wanZone) {
    const [zoneId, z] = wanZone;
    const nets = Array.isArray(z.network) ? [...z.network] : (z.network ? [z.network] : []);
    if (!nets.includes('wwan')) {
      nets.push('wwan');
      await uciSet('firewall', zoneId, { network: nets });
    }
  }

  await uciApplyRollback(95);

  // Apply (or clear) outbound TTL/Hop-Limit spoofing for Wi-Fi Client (`wwan`)
  await setTtlConfig({ wwan_ttl: cleanTtl }).catch(() => {});

  if (apOnRadio) {
    setTimeout(() => { syncApSta(network.radioId, { noUci: true }).catch(() => {}); }, 5000);
  }

  return {
    sharedWithAp: apOnRadio,
    adjustedChannel,
    adjustedHtmode,
    inheritedCountry,
    isDfs: isDfsChannel(network.channel),
    macaddr: cleanMac,
    ttl: cleanTtl
  };
}

export async function disconnectWifiRepeater(sectionId, forget = false) {
  if (!sectionId) return;
  if (forget) {
    await uciDelete('wireless', sectionId);
  } else {
    await uciSet('wireless', sectionId, { disabled: '1' });
  }
  await uciApplyRollback(95);
}

// ---- DHCP & Static Leases --------------------------------------------------

export async function saveDhcpSettings(cfg, dnsmasqId) {
  await uciSet('dhcp', 'lan', {
    ignore: cfg.enabled ? '0' : '1',
    start: String(cfg.start || 100),
    limit: String(cfg.limit || 150),
    leasetime: cfg.leasetime || '12h'
  });

  if (dnsmasqId) {
    const servers = (cfg.dnsServers || '')
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (servers.length > 0) {
      await uciSet('dhcp', dnsmasqId, { server: servers });
    } else {
      await uciDelete('dhcp', dnsmasqId, 'server').catch(() => {});
    }
  }

  await uciApply();
}

export async function addStaticLease(name, mac, ip) {
  const cleanMac = String(mac || '').trim().toUpperCase();
  const cleanIp = String(ip || '').trim();
  if (!validMac(cleanMac)) throw new Error('MAC address must be in XX:XX:XX:XX:XX:XX format.');
  if (!validIpv4(cleanIp)) throw new Error('IPv4 address must be a valid dotted-quad address.');
  await uciAdd('dhcp', 'host', undefined, {
    name: String(name || '').trim(),
    mac: cleanMac,
    ip: cleanIp
  });
  await uciApply();
}

export async function deleteStaticLease(sectionId) {
  await uciDelete('dhcp', sectionId);
  await uciApply();
}

// ---- Networking (WAN / LAN / Bridged AP) -----------------------------------

export async function saveWanConfig(cfg) {
  const vals = {
    proto: cfg.proto || 'dhcp',
    peerdns: cfg.peerdns ? '1' : '0',
    metric: '10'
  };
  if (cfg.proto === 'static') {
    const ip = cfg.ipaddr.trim();
    const mask = cfg.netmask.trim() || '255.255.255.0';
    const gw = cfg.gateway.trim();
    if (!validIpv4(ip)) throw new Error('Static WAN IPv4 address is invalid.');
    if (!validIpv4(mask)) throw new Error('Static WAN netmask is invalid.');
    if (gw && !validIpv4(gw)) throw new Error('Static WAN gateway IPv4 is invalid.');
    vals.ipaddr = ip;
    vals.netmask = mask;
    vals.gateway = gw;
  } else if (cfg.proto === 'pppoe') {
    vals.username = cfg.username.trim();
    vals.password = cfg.password;
  }
  const dns = !cfg.peerdns ? cfg.dns.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean) : [];
  if (dns.length) vals.dns = dns;

  await uciSet('network', 'wan', vals);
  if (!dns.length) await uciDelete('network', 'wan', 'dns').catch(() => {});
  await uciApplyRollback(95);
}

export async function saveLanConfig(cfg) {
  const ip = String(cfg.ipaddr || '').trim().split('/')[0];
  const mask = String(cfg.netmask || '').trim() || '255.255.255.0';
  if (!validIpv4(ip)) throw new Error('LAN IPv4 address is invalid (e.g. 192.168.8.1).');
  if (!validIpv4(mask)) throw new Error('LAN netmask is invalid (e.g. 255.255.255.0).');
  await uciSet('network', 'lan', {
    proto: 'static',
    ipaddr: ip,
    netmask: mask
  });
  await uciApplyRollback(95);
}

// ---- WireGuard .conf Importer ----------------------------------------------

export function parseWireguardConf(text) {
  const out = { iface: {}, peers: [] };
  let cur = null;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    if (!line) continue;
    if (/^\[Interface\]$/i.test(line)) { cur = out.iface; continue; }
    if (/^\[Peer\]$/i.test(line)) { cur = {}; out.peers.push(cur); continue; }
    const idx = line.indexOf('=');
    if (idx < 0 || !cur) continue;
    const k = line.slice(0, idx).trim().toLowerCase();
    const v = line.slice(idx + 1).trim();
    cur[k] = v;
  }
  return out;
}

async function ensureUplinkMetrics(netUci) {
  const defaults = { wan: '10', tethering: '20', wwan: '30' };
  for (const [iface, defMetric] of Object.entries(defaults)) {
    const sec = netUci?.[iface];
    if (!sec || sec['.type'] !== 'interface') continue;
    const cur = Number(sec.metric);
    if (!Number.isFinite(cur) || cur <= 5) {
      await uciSet('network', iface, { metric: defMetric }).catch(() => {});
    }
  }
}

export async function importWireguardProfile(ifName, confText) {
  const name = ifName.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 15) || 'wg0';
  const parsed = parseWireguardConf(confText);
  if (!parsed.iface.privatekey) throw new Error('WireGuard config is missing PrivateKey under [Interface].');

  const addresses = (parsed.iface.address || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!addresses.length) throw new Error('WireGuard config is missing Address under [Interface].');

  const ifaceVals = {
    proto: 'wireguard',
    disabled: '0',
    metric: '5',
    private_key: parsed.iface.privatekey,
    addresses
  };
  if (parsed.iface.listenport) ifaceVals.listen_port = parsed.iface.listenport;
  if (parsed.iface.mtu) ifaceVals.mtu = parsed.iface.mtu;
  const dnsList = (parsed.iface.dns || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (dnsList.length) ifaceVals.dns = dnsList;

  const netUci = (await uciGet('network'))?.values ?? {};
  await ensureUplinkMetrics(netUci);
  if (netUci[name]) {
    await uciSet('network', name, ifaceVals);
    if (!dnsList.length && netUci[name].dns) {
      await uciDelete('network', name, 'dns').catch(() => {});
    }
  } else {
    await uciAdd('network', 'interface', name, ifaceVals);
  }

  // Remove old peers for this interface before adding imported peers
  for (const [secId, sec] of Object.entries(netUci)) {
    if (sec && sec['.type'] === `wireguard_${name}`) {
      await uciDelete('network', secId).catch(() => {});
    }
  }

  for (const p of parsed.peers) {
    if (!p.publickey) continue;
    const peerVals = {
      public_key: p.publickey,
      allowed_ips: (p.allowedips || '0.0.0.0/0').split(',').map((s) => s.trim()).filter(Boolean),
      route_allowed_ips: '1',
      persistent_keepalive: p.persistentkeepalive || '25'
    };
    if (p.presharedkey) peerVals.preshared_key = p.presharedkey;
    if (p.endpoint) {
      const m = p.endpoint.match(/^\[?([^\]]+)\]?:(\d+)$/);
      if (m) { peerVals.endpoint_host = m[1]; peerVals.endpoint_port = m[2]; }
    }
    await uciAdd('network', `wireguard_${name}`, undefined, peerVals);
  }

  // Add WG interface to WAN firewall zone so LAN traffic NATs through VPN tunnel
  // (skip if already assigned to a dedicated vpn firewall zone to prevent duplicate zone membership)
  const fwUci = (await uciGet('firewall'))?.values ?? {};
  const inVpnZone = Object.values(fwUci).some((s) => {
    if (!s || s['.type'] !== 'zone' || s.name !== 'vpn') return false;
    const znets = Array.isArray(s.network) ? s.network : (s.network ? [s.network] : []);
    return znets.includes(name);
  });
  const wanZone = !inVpnZone
    ? Object.entries(fwUci).find(([, s]) => s && s['.type'] === 'zone' && s.name === 'wan')
    : null;
  if (wanZone) {
    const [zoneId, z] = wanZone;
    const nets = Array.isArray(z.network) ? [...z.network] : (z.network ? [z.network] : []);
    if (!nets.includes(name)) {
      nets.push(name);
      await uciSet('firewall', zoneId, { network: nets });
    }
  }

  await uciApplyRollback(95);
}

export async function toggleWireguardInterface(name, enable) {
  const netUci = (await uciGet('network').catch(() => ({ values: {} })))?.values ?? {};
  await ensureUplinkMetrics(netUci);
  const wgPatch = { disabled: enable ? '0' : '1' };
  const curMetric = Number(netUci?.[name]?.metric);
  if (!Number.isFinite(curMetric) || curMetric === 0 || curMetric >= 10) {
    wgPatch.metric = '5';
  }
  await uciSet('network', name, wgPatch);
  await uciApplyRollback(95);
}

export async function deleteWireguardInterface(name) {
  const [netUciRaw, fwUciRaw] = await Promise.all([
    uciGet('network').catch(() => ({ values: {} })),
    uciGet('firewall').catch(() => ({ values: {} }))
  ]);
  const netUci = netUciRaw?.values ?? {};
  const fwUci = fwUciRaw?.values ?? {};

  for (const [secId, sec] of Object.entries(netUci)) {
    if (sec && sec['.type'] === `wireguard_${name}`) {
      await uciDelete('network', secId).catch(() => {});
    }
  }
  await uciDelete('network', name);

  // Remove stale firewall zone references
  for (const [zoneId, z] of Object.entries(fwUci)) {
    if (!z || z['.type'] !== 'zone') continue;
    const nets = Array.isArray(z.network) ? z.network : (z.network ? [z.network] : []);
    if (nets.includes(name)) {
      await uciSet('firewall', zoneId, { network: nets.filter((n) => n !== name) }).catch(() => {});
    }
  }

  // If deleting the last WireGuard interface while VPN Kill-Switch is ON,
  // re-enable lan -> wan forwarding so LAN clients are not left blackholed
  const remainingWg = Object.entries(netUci).some(
    ([secId, sec]) => secId !== name && sec && sec['.type'] === 'interface' && sec.proto === 'wireguard'
  );
  if (!remainingWg) {
    for (const [fwdId, fwd] of Object.entries(fwUci)) {
      if (
        fwd &&
        fwd['.type'] === 'forwarding' &&
        fwd.src === 'lan' &&
        fwd.dest === 'wan' &&
        (fwd.enabled === '0' || fwd.enabled === 0)
      ) {
        await uciSet('firewall', fwdId, { enabled: '1' }).catch(() => {});
      }
    }
  }

  await uciApply();
}

// ---- AdGuard Home, Diagnostics, Realtime Stats & System --------------------

export function toggleAdguardHome(enabled) {
  return ubusCall('pocket-ap', 'agh_toggle', { enabled: !!enabled });
}

export function saveAdguardRules(rules) {
  return ubusCall('pocket-ap', 'agh_rules_set', { rules });
}

export function refreshAdguardFilters() {
  return ubusCall('pocket-ap', 'agh_refresh', {});
}

export function setupAdguardHome() {
  return ubusCall('pocket-ap', 'agh_setup', {});
}

export function setTtlConfig({ wwan_ttl, tether_ttl }) {
  const params = {};
  if (wwan_ttl !== undefined) params.wwan_ttl = normalizeTtl(wwan_ttl);
  if (tether_ttl !== undefined) params.tether_ttl = normalizeTtl(tether_ttl);
  return ubusCall('pocket-ap', 'ttl_set', params);
}

export function controlUsbTethering(action) {
  return ubusCall('pocket-ap', 'tether_control', { action });
}

export function runDiagnostic(action, target = '1.1.1.1') {
  return ubusCall('pocket-ap', 'diag', { action, target });
}

export function getRealtimeStats(mode = 'interface', device = 'br-lan') {
  return ubusCall('luci', 'getRealtimeStats', { mode, device });
}

export function getRfStats() {
  return ubusCall('pocket-ap', 'rf_stats', {});
}

export function getChannelSurvey(device) {
  return ubusCall('pocket-ap', 'channel_survey', { device });
}

/**
 * Conducts a 3-sweep multi-pass Channel Utilization Survey on one radio
 * (3 sequential iwinfo.scan + nl80211 survey dump passes, with no wall-clock cutoff)
 * to measure average busy %, peak sweep %, noise floor, total dwell ms, and all
 * nearby BSSIDs, then ranks the cleanest non-overlapping / non-DFS channel.
 */
export async function surveyRadioChannels(radio, { sweeps = 3, onProgress = null, isCancelled = null } = {}) {
  const totalSweeps = Math.max(1, Math.min(10, Number(sweeps) || 3));
  const targets = [...new Set([radio.activeIfname, radio.staIfname, radio.id].filter(Boolean))];
  if (!targets.length) {
    throw new Error(`${radio.bandLabel} (${radio.id}) has no active interface to survey.`);
  }

  const is5g = radio.band === '5';
  const is6g = radio.band === '6';
  const candidateList = is5g
    ? [36, 40, 44, 48, 149, 153, 157, 161, 165]
    : is6g
      ? [1, 5, 9, 13, 17, 21]
      : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const preferredSet = new Set(is5g ? [36, 40, 44, 48, 149, 153, 157, 161, 165] : is6g ? candidateList : [1, 6, 11]);
  const ownBssid = String(radio.bssid || '').toUpperCase();
  const liveCh = Number(radio.liveChannel);

  // Per-channel accumulators across the 3 sweeps
  const acc = new Map();
  for (const ch of candidateList) {
    acc.set(ch, {
      freq: null,
      totalTimeMs: 0,
      sweepBusyPcts: [],
      noiseSamples: []
    });
  }
  const seenAps = new Map(); // BSSID -> { bssid, ssid, channel, signal }

  let device = null;
  let lastErr = null;
  let pass = 0;
  const startMs = Date.now();

  const buildSnapshot = (elapsedMs, done = false) => {
    const neighborAps = [...seenAps.values()];
    const channels = candidateList.map((ch) => {
      const a = acc.get(ch);
      const samples = a.sweepBusyPcts;
      const avgBusy = samples.length
        ? Number((samples.reduce((x, y) => x + y, 0) / samples.length).toFixed(1))
        : null;
      const peakBusy = samples.length
        ? Number(Math.max(...samples).toFixed(1))
        : null;
      const noiseDbm = a.noiseSamples.length
        ? Math.round(a.noiseSamples.reduce((x, y) => x + y, 0) / a.noiseSamples.length)
        : null;

      const coAps = neighborAps.filter((ap) => ap.channel === ch);
      const overlapAps = (!is5g && !is6g)
        ? neighborAps.filter((ap) => {
            const diff = Math.abs(ap.channel - ch);
            return diff > 0 && diff <= 2;
          })
        : [];
      const strongestDbm = coAps.length
        ? Math.max(...coAps.map((ap) => ap.signal))
        : null;

      // Combined congestion score (0 = empty, 100 = saturated): weighs 3-sweep avg + peak + neighbors
      const apPenalty = coAps.length * 4 + overlapAps.length * 2.5 + (strongestDbm != null && strongestDbm > -78 ? (strongestDbm + 78) * 0.55 : 0);
      const rawScore = avgBusy != null
        ? (avgBusy * 0.65) + ((peakBusy ?? avgBusy) * 0.20) + Math.min(30, apPenalty * 0.55)
        : Math.min(100, apPenalty * 1.4);
      const score = Math.round(Math.min(100, Math.max(0, rawScore)));

      return {
        channel: ch,
        freq: a.freq,
        busyPct: avgBusy,
        peakBusyPct: peakBusy,
        sweepBusyPcts: samples.map((v) => Math.round(v)),
        dwellMs: Math.round(a.totalTimeMs),
        noiseDbm,
        apCount: coAps.length,
        overlapCount: overlapAps.length,
        strongestDbm,
        score,
        preferred: preferredSet.has(ch),
        isDfs: isDfsChannel(ch),
        isCurrent: Number.isFinite(liveCh) && liveCh === ch
      };
    });

    const ranked = channels
      .filter((c) => c.preferred && !c.isDfs)
      .sort((a, b) => (a.score - b.score) || ((a.busyPct ?? 99) - (b.busyPct ?? 99)) || (a.apCount - b.apCount));
    const recommended = ranked[0] || channels[0] || null;

    return {
      radioId: radio.id,
      band: radio.band,
      bandLabel: radio.bandLabel,
      bandShort: radio.bandShort,
      device: device || targets[0],
      scannedAt: Date.now(),
      durationSec: Math.max(1, Math.round(elapsedMs / 1000)),
      passes: pass,
      totalSweeps,
      complete: done,
      totalAps: neighborAps.length,
      channels,
      recommended,
      staLockedChannel: (radio.sharedApSta && radio.staOnRadio?.channel) ? Number(radio.staOnRadio.channel) : null
    };
  };

  const runOnePass = async () => {
    let scanResults = [];
    let preSurvey = null;
    let postSurvey = null;

    if (!device) {
      for (const dev of targets) {
        try {
          preSurvey = await getChannelSurvey(dev).catch(() => null);
          const scanRes = await ubusCall('iwinfo', 'scan', { device: dev });
          scanResults = Array.isArray(scanRes?.results) ? scanRes.results : [];
          postSurvey = await getChannelSurvey(dev).catch(() => null);
          device = dev;
          break;
        } catch (e) {
          lastErr = e;
        }
      }
      if (!device) {
        throw lastErr || new Error(`Could not survey ${radio.bandLabel} (${radio.id}). Ensure radio is powered on.`);
      }
    } else {
      preSurvey = await getChannelSurvey(device).catch(() => null);
      const scanRes = await ubusCall('iwinfo', 'scan', { device });
      scanResults = Array.isArray(scanRes?.results) ? scanRes.results : [];
      postSurvey = await getChannelSurvey(device).catch(() => null);
    }

    pass++;

    // Merge newly observed BSSIDs across sweeps (retaining strongest signal)
    for (const ap of scanResults) {
      const ch = Number(ap?.channel);
      if (!Number.isFinite(ch) || ch <= 0) continue;
      if (is5g && ch < 36) continue;
      if (is6g && !(ap.band === 6 || ap.mhz >= 5925)) continue;
      if (!is5g && !is6g && !(ch >= 1 && ch <= 14 && (!ap.mhz || ap.mhz < 3000))) continue;
      const bssid = String(ap.bssid || '').toUpperCase();
      if (ownBssid && bssid === ownBssid) continue;
      const key = bssid || `${ch}:${ap.ssid || ''}`;
      const sig = Number(ap.signal ?? -95);
      const prev = seenAps.get(key);
      if (!prev || sig > prev.signal) {
        seenAps.set(key, { bssid, ssid: ap.ssid || '', channel: ch, signal: sig });
      }
    }

    // Extract one clean utilization sample per channel for this sweep
    const preByCh = new Map();
    for (const s of (preSurvey?.channels ?? [])) preByCh.set(Number(s.channel), s);
    const postByCh = new Map();
    for (const s of (postSurvey?.channels ?? [])) postByCh.set(Number(s.channel), s);

    for (const ch of candidateList) {
      const a = acc.get(ch);
      const post = postByCh.get(ch);
      const pre = preByCh.get(ch);
      if (!post) continue;
      if (post.freq) a.freq = post.freq;
      if (post.noise_dbm != null) a.noiseSamples.push(Number(post.noise_dbm));

      let passTime = 0;
      let passBusy = 0;
      const isCumulative = !!(post.in_use || post.time_ms > 500);
      if (isCumulative) {
        // Active in-use channel (cumulative uptime counter): ONLY accept positive delta —
        // never fall through and mix lifetime counters into per-sweep samples.
        if (pre && post.time_ms > pre.time_ms && post.busy_ms >= pre.busy_ms) {
          passTime = post.time_ms - pre.time_ms;
          passBusy = post.busy_ms - pre.busy_ms;
        }
      } else if (post.time_ms > 0) {
        // Per-scan reset driver (e.g. MediaTek mt76 off-channel ~80–125 ms dwell):
        // skip if identical to pre-scan on pass > 1 only when counters didn't change?
        // Note: mt76 frequently visits each channel for the exact same ~115ms with 0ms busy
        // on quiet 5 GHz channels, so reading post directly is accurate after iwinfo.scan.
        passTime = post.time_ms;
        passBusy = Math.min(post.time_ms, Math.max(0, post.busy_ms || 0));
      }

      if (passTime > 0) {
        a.totalTimeMs += passTime;
        const sweepPct = Math.min(100, Math.max(0, (passBusy * 100) / passTime));
        a.sweepBusyPcts.push(sweepPct);
      }
    }
  };

  // Run exactly `totalSweeps` passes (default: 3 sweeps) with live progress updates
  for (let s = 1; s <= totalSweeps; s++) {
    if (isCancelled?.()) break;
    if (onProgress) {
      onProgress(null, {
        pass,
        activeSweep: s,
        totalSweeps,
        elapsedMs: Date.now() - startMs,
        progressPct: Math.min(96, Math.round(((s - 0.6) / totalSweeps) * 100))
      });
    }
    await runOnePass();
    const elapsed = Date.now() - startMs;
    const done = s >= totalSweeps || !!isCancelled?.();
    if (onProgress) {
      onProgress(buildSnapshot(elapsed, done), {
        pass,
        activeSweep: s,
        totalSweeps,
        elapsedMs: elapsed,
        progressPct: Math.min(100, Math.round((pass / totalSweeps) * 100))
      });
    }
    if (done) break;

    // Brief 800ms breather between sweeps so active Wi-Fi clients stay snappy
    const pauseUntil = Date.now() + 800;
    while (Date.now() < pauseUntil) {
      if (isCancelled?.()) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  return buildSnapshot(Date.now() - startMs, true);
}

export function getDestinations(limit = 10, includeLocal = false) {
  return ubusCall('pocket-ap', 'destinations', { limit, include_local: !!includeLocal });
}

export function resetDestinations() {
  return ubusCall('pocket-ap', 'destinations_reset', {});
}

export function setDnsLogEnabled(enabled) {
  return ubusCall('pocket-ap', 'dns_log_set', { enabled: !!enabled });
}

export async function saveSystemSettings(sectionId, cfg) {
  await uciSet('system', sectionId, {
    hostname: cfg.hostname.trim() || 'OpenWrt',
    zonename: cfg.zonename.trim() || 'UTC',
    timezone: cfg.timezone.trim() || 'GMT0'
  });
  await uciApply();
}

export function changeRootPassword(password) {
  return ubusCall('luci', 'setPassword', { username: 'root', password });
}

export function controlService(name, action) {
  return ubusCall('luci', 'setInitAction', { name, action });
}

export async function readSystemLog(lines = 80) {
  const res = await ubusCall('log', 'read', { lines, oneshot: true }).catch(() => null);
  return res?.log ?? [];
}

export function rebootRouter() {
  return ubusCall('system', 'reboot', {});
}

// ---- Travel Router Enhancements (Saved Wi-Fi, Captive Portal, MAC Clone, Bridged AP, Kill-Switch, LuCI Landing) ---

export function saveWifiProfiles(profiles) {
  return ubusCall('pocket-ap', 'wifi_profiles_save', { profiles });
}

// ---- Passive Open-Network Client Survey ------------------------------------

export function fetchClientSurveyStatus() {
  return ubusCall('pocket-ap', 'client_survey_status', {});
}

export function startClientSurvey({ bands = [], mode = 'single', duration = 15 } = {}) {
  return ubusCall('pocket-ap', 'client_survey_start', { bands, mode, duration });
}

export function stopClientSurvey() {
  return ubusCall('pocket-ap', 'client_survey_stop', {});
}

export function clearClientSurvey() {
  return ubusCall('pocket-ap', 'client_survey_clear', {});
}

export function setLandingMode(mode) {
  return ubusCall('pocket-ap', 'landing_set', { mode });
}

export function startPortalMode(timeout = 600) {
  return ubusCall('pocket-ap', 'portal_start', { timeout });
}

export function stopPortalMode() {
  return ubusCall('pocket-ap', 'portal_stop', {});
}

export function probePortalMode() {
  return ubusCall('pocket-ap', 'portal_probe', {});
}

export function savePortalAutoLoginConfig(cfg = {}) {
  return ubusCall('pocket-ap', 'portal_autologin_set', {
    enabled: !!cfg.enabled,
    auto_open_portal_mode: cfg.auto_open_portal_mode !== false,
    keepalive_enabled: !!cfg.keepalive_enabled,
    keepalive_interval_min: Math.max(5, Math.min(60, Number(cfg.keepalive_interval_min || 15))),
    last_name: String(cfg.last_name || '').trim(),
    room_number: String(cfg.room_number || '').trim(),
    email: String(cfg.email || '').trim(),
    access_code: String(cfg.access_code || '').trim(),
    custom_post_url: String(cfg.custom_post_url || '').trim(),
    custom_post_body: String(cfg.custom_post_body || '').trim()
  });
}

export function runPortalAutoLogin(dryRun = false) {
  return ubusCall('pocket-ap', 'portal_autologin_run', { dry_run: !!dryRun });
}

export function clearPortalAutoLoginTrip() {
  return ubusCall('pocket-ap', 'portal_autologin_clear_trip', {});
}

export function saveSwitchConfig(cfg) {
  return ubusCall('pocket-ap', 'switch_set', {
    action: cfg.action || 'none',
    wg_iface: cfg.wg_iface || 'wg0',
    vpn_killswitch: !!cfg.vpn_killswitch,
    invert: !!cfg.invert
  });
}

export async function setDnsRebindProtection(dnsmasqId, enabled) {
  if (!dnsmasqId) throw new Error('dnsmasq UCI section not found');
  await uciSet('dhcp', dnsmasqId, { rebind_protection: enabled ? '1' : '0' });
  await uciApply();
}

export async function cloneMacAddress(ifaceName, mac) {
  const clean = normalizeUnicastMac(mac);
  const target = ifaceName === 'wwan' ? 'wwan' : 'wan';
  const [netUciRaw, wUciRaw] = await Promise.all([
    uciGet('network').catch(() => ({ values: {} })),
    target === 'wwan' ? uciGet('wireless').catch(() => ({ values: {} })) : Promise.resolve({ values: {} })
  ]);
  const netUci = netUciRaw?.values ?? {};
  const wUci = wUciRaw?.values ?? {};

  const dhcpPatch = { sendclientid: 'hardware' };
  if (clean) dhcpPatch.hostname = '*';

  if (!netUci[target]) {
    await uciAdd('network', 'interface', target, { proto: 'dhcp', ...dhcpPatch });
  } else {
    await uciSet('network', target, dhcpPatch);
    if (!clean && netUci[target]?.hostname === '*') {
      await uciDelete('network', target, 'hostname').catch(() => {});
    }
  }

  if (target === 'wwan') {
    const staEntry = Object.entries(wUci).find(([, s]) => s && s['.type'] === 'wifi-iface' && s.mode === 'sta');
    if (staEntry) {
      const [staId] = staEntry;
      if (clean) {
        await uciSet('wireless', staId, { macaddr: clean.toLowerCase() });
      } else {
        await uciDelete('wireless', staId, 'macaddr').catch(() => {});
      }
      if (netUci.wwan?.macaddr) {
        await uciDelete('network', 'wwan', 'macaddr').catch(() => {});
      }
    } else if (clean) {
      await uciSet('network', 'wwan', { macaddr: clean.toLowerCase() });
    } else {
      await uciDelete('network', 'wwan', 'macaddr').catch(() => {});
    }
  } else if (clean) {
    await uciSet('network', target, { macaddr: clean.toLowerCase() });
  } else {
    await uciDelete('network', target, 'macaddr').catch(() => {});
  }

  await uciApplyRollback(95);
}

export async function mirrorDualBandHotspot(sourceRadio, allRadios) {
  const [wUciRaw, liveWireless] = await Promise.all([
    uciGet('wireless').catch(() => ({ values: {} })),
    ubusCall('luci-rpc', 'getWirelessDevices').catch(() => ({}))
  ]);
  const wUci = wUciRaw?.values ?? {};
  const fallbackCountry = resolveFallbackCountry(wUci, liveWireless);
  const sharedToNudge = [];
  const disabledStaleSta = [];
  const skipped6gNoIr = [];

  for (const r of allRadios) {
    if (r.id === sourceRadio.id) continue;
    const enable = !!sourceRadio.configEnabled;
    if (enable && r.band === '6' && r.band6NoIr) {
      skipped6gNoIr.push(r.id);
      continue;
    }
    const enabledStas = getEnabledStaSections(wUci, r.id);
    let hasSta = enabledStas.length > 0;

    // On OpenWrt, an enabled but UNASSOCIATED Wi-Fi Client (e.g., an old hotel network left enabled
    // while the router is now using Ethernet/USB WAN) locks the radio in scanning state and prevents
    // the mirrored AP on that band from broadcasting (`hostapd: handle_probe_req: send failed`).
    // Automatically disable stale/unassociated STAs on target radios when mirroring an enabled AP!
    if (enable && hasSta && !r.staOnRadio?.associated) {
      for (const sta of enabledStas) {
        await uciSet('wireless', sta.id, { disabled: '1' });
        disabledStaleSta.push({ radioId: r.id, bandLabel: r.bandLabel, ssid: sta.ssid });
      }
      hasSta = false;
    }

    const radioHasOtherActiveIface = radioHasOtherEnabledIfaceInUci(wUci, r.id, r.ifaceId || `default_${r.id}`);
    const devPatch = { disabled: (!enable && !hasSta && !radioHasOtherActiveIface) ? '1' : '0' };

    if ((!r.country || r.country === '00') && fallbackCountry) {
      devPatch.country = fallbackCountry;
    }

    if (enable && hasSta) {
      sharedToNudge.push(r.id);
      const staInfo = r.staOnRadio || {};
      const supported = r.supportedHtmodes?.length
        ? r.supportedHtmodes
        : (liveWireless?.[r.id]?.iwinfo?.htmodes ?? []);
      if (staInfo.channel && String(r.channel) !== String(staInfo.channel)) {
        devPatch.channel = String(staInfo.channel);
      }
      if (staInfo.widthMhz) {
        const safeHt = pickCompatibleHtmode(r.htmode, supported, r.band, staInfo.widthMhz, staInfo.channel || r.channel);
        if (htmodeWidthMhz(r.htmode) > htmodeWidthMhz(safeHt)) {
          devPatch.htmode = safeHt;
        }
      }
    }

    await uciSet('wireless', r.id, devPatch);

    let targetEnc = sourceRadio.encryption || (r.band === '6' ? 'sae' : 'sae-mixed');
    if (r.band === '6') {
      if (targetEnc === 'none') targetEnc = 'owe';
      else if (targetEnc !== 'sae' && targetEnc !== 'owe') targetEnc = 'sae';
    }
    const vals = {
      device: r.id,
      mode: 'ap',
      network: sourceRadio.network || 'lan',
      disabled: enable ? '0' : '1',
      ssid: sourceRadio.ssid,
      encryption: targetEnc,
      key: (targetEnc === 'none' || targetEnc === 'owe') ? '' : sourceRadio.key,
      hidden: sourceRadio.hidden ? '1' : '0',
      isolate: sourceRadio.isolate ? '1' : '0',
      wmm: sourceRadio.wmm !== false ? '1' : '0',
      ieee80211r: sourceRadio.roaming ? '1' : '0'
    };
    if (r.band === '6') {
      vals.ieee80211w = '2';
    }
    if (r.ifaceId) {
      await uciSet('wireless', r.ifaceId, vals);
      if (r.band !== '6') {
        await uciDelete('wireless', r.ifaceId, 'ieee80211w').catch(() => {});
      }
    } else {
      await uciAdd('wireless', 'wifi-iface', `default_${r.id}`, vals);
    }
  }
  await uciApplyRollback(95);

  for (const radioId of sharedToNudge) {
    setTimeout(() => { syncApSta(radioId, { noUci: true }).catch(() => {}); }, 3500);
  }

  return { disabledStaleSta, skipped6gNoIr };
}

export async function setBridgedApMode(enable) {
  // Bridged AP: disable LAN DHCP server so upstream router assigns IPs;
  // Routed AP: re-enable LAN DHCP server.
  await uciSet('dhcp', 'lan', { ignore: enable ? '1' : '0' });
  await uciSet('network', 'lan', { proto: enable ? 'dhcp' : 'static' });
  await uciApplyRollback(95);
}

export async function setVpnKillSwitch(enable, wgIfaceName) {
  const fwUci = (await uciGet('firewall'))?.values ?? {};
  const fwZones = Object.entries(fwUci).filter(([, s]) => s && s['.type'] === 'zone');
  const fwFwds = Object.entries(fwUci).filter(([, s]) => s && s['.type'] === 'forwarding');
  const lanToWan = fwFwds.find(([, f]) => f.src === 'lan' && f.dest === 'wan');

  if (enable) {
    if (!wgIfaceName) throw new Error('Configure a WireGuard interface before enabling the VPN Kill-Switch.');
    // Remove WG interface from `wan` zone if present so firewall4 has unambiguous zone membership
    const wanZone = fwZones.find(([, z]) => z.name === 'wan');
    if (wanZone) {
      const [wzid, wz] = wanZone;
      const wnets = Array.isArray(wz.network) ? wz.network : (wz.network ? [wz.network] : []);
      if (wnets.includes(wgIfaceName)) {
        await uciSet('firewall', wzid, { network: wnets.filter((n) => n !== wgIfaceName) });
      }
    }
    // Ensure dedicated `vpn` firewall zone exists for WireGuard
    let vpnZone = fwZones.find(([, z]) => z.name === 'vpn');
    if (!vpnZone) {
      await uciAdd('firewall', 'zone', undefined, {
        name: 'vpn',
        network: [wgIfaceName],
        input: 'REJECT',
        output: 'ACCEPT',
        forward: 'REJECT',
        masq: '1',
        mtu_fix: '1'
      });
    } else {
      const [zid, z] = vpnZone;
      const nets = Array.isArray(z.network) ? [...z.network] : (z.network ? [z.network] : []);
      if (!nets.includes(wgIfaceName)) {
        nets.push(wgIfaceName);
        await uciSet('firewall', zid, { network: nets });
      }
    }
    const lanToVpn = fwFwds.find(([, f]) => f.src === 'lan' && f.dest === 'vpn');
    if (!lanToVpn) {
      await uciAdd('firewall', 'forwarding', undefined, { src: 'lan', dest: 'vpn' });
    }
    if (lanToWan) {
      await uciSet('firewall', lanToWan[0], { enabled: '0' });
    }
  } else {
    if (lanToWan) {
      await uciSet('firewall', lanToWan[0], { enabled: '1' });
    }
  }
  await uciApplyRollback(95);
}
