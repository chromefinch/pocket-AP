// Realistic offline/demo ubus mock matching GL.iNet GL-MT3000 on OpenWrt 25.12.6.
// Activated via `?mock=1` in URL or when served by `scripts/dev_server.py --mock`.

const state = {
  hostname: 'AX3000-Demo',
  landingMode: 'pocket-ap',
  wifiProfiles: [
    { ssid: 'GrandHotel_Guest', radioId: 'radio1', bandLabel: '5 GHz', encryption: 'psk2', key: 'guest2026', locked: true, bssid: 'AA:BB:CC:11:22:33', savedAt: 1795600000 },
    { ssid: 'CafeEspresso_5G', radioId: 'radio1', bandLabel: '5 GHz', encryption: 'sae-mixed', key: 'latte1234', locked: true, bssid: 'AA:BB:CC:77:88:99', savedAt: 1795500000 }
  ],
  adblockEnabled: true,
  adblockDomains: ['doubleclick.net', 'googlesyndication.com', 'ads.facebook.com', 'telemetry.example.com'],
  wireless: {
    radio0: { '.type': 'wifi-device', '.name': 'radio0', type: 'mac80211', band: '2g', channel: '6', htmode: 'HE20', country: 'US', disabled: '0' },
    default_radio0: { '.type': 'wifi-iface', '.name': 'default_radio0', device: 'radio0', network: 'lan', mode: 'ap', ssid: 'Pocket-AP-2.4G', encryption: 'sae-mixed', key: 'travelrouter123', disabled: '0', hidden: '0', isolate: '0', wmm: '1' },
    radio1: { '.type': 'wifi-device', '.name': 'radio1', type: 'mac80211', band: '5g', channel: '36', htmode: 'HE80', country: 'US', disabled: '0' },
    default_radio1: { '.type': 'wifi-iface', '.name': 'default_radio1', device: 'radio1', network: 'lan', mode: 'ap', ssid: 'Pocket-AP-5G', encryption: 'sae-mixed', key: 'travelrouter123', disabled: '0', hidden: '0', isolate: '0', wmm: '1' },
    wifinet_sta: { '.type': 'wifi-iface', '.name': 'wifinet_sta', device: 'radio1', network: 'wwan', mode: 'sta', ssid: 'GrandHotel_Guest', encryption: 'psk2', key: 'guest2026', disabled: '0' }
  },
  network: {
    loopback: { '.type': 'interface', '.name': 'loopback', device: 'lo', proto: 'static', ipaddr: '127.0.0.1/8' },
    lan: { '.type': 'interface', '.name': 'lan', device: 'br-lan', proto: 'static', ipaddr: '192.168.8.1', netmask: '255.255.255.0' },
    wan: { '.type': 'interface', '.name': 'wan', device: 'eth0', proto: 'dhcp' },
    wwan: { '.type': 'interface', '.name': 'wwan', proto: 'dhcp' },
    wg0: { '.type': 'interface', '.name': 'wg0', proto: 'wireguard', private_key: 'MOCK_PRIVATE_KEY', addresses: ['10.66.66.2/32'] }
  },
  dhcp: {
    cfg01411c: { '.type': 'dnsmasq', '.name': 'cfg01411c', domain: 'lan', local: '/lan/', rebind_protection: '1', server: ['1.1.1.1', '9.9.9.9'] },
    lan: { '.type': 'dhcp', '.name': 'lan', interface: 'lan', start: '100', limit: '150', leasetime: '12h', ignore: '0' },
    host_laptop: { '.type': 'host', '.name': 'host_laptop', name: 'Work-Laptop', mac: '00:24:27:15:5D:28', ip: '192.168.8.120' }
  },
  firewall: {
    cfg01e63d: { '.type': 'defaults', '.name': 'cfg01e63d', input: 'REJECT', output: 'ACCEPT', forward: 'REJECT' },
    cfg02dc81: { '.type': 'zone', '.name': 'cfg02dc81', name: 'lan', network: ['lan'], input: 'ACCEPT', output: 'ACCEPT', forward: 'ACCEPT' },
    cfg03dc81: { '.type': 'zone', '.name': 'cfg03dc81', name: 'wan', network: ['wan', 'wan6', 'wwan'], input: 'REJECT', output: 'ACCEPT', forward: 'DROP', masq: '1', mtu_fix: '1' }
  },
  system: {
    cfg01e48a: { '.type': 'system', '.name': 'cfg01e48a', hostname: 'AX3000-Demo', zonename: 'America/New_York', timezone: 'EST5EDT,M3.2.0,M11.1.0' }
  },
  services: {
    dnsmasq: { start: 19, enabled: true, running: true },
    firewall: { start: 19, enabled: true, running: true },
    uhttpd: { start: 50, enabled: true, running: true },
    dropbear: { start: 19, enabled: true, running: true },
    network: { start: 20, enabled: true, running: true }
  },
  rxCounter: 148200000,
  txCounter: 42600000
};

let tick = 0;

function isOff(v) {
  return v === '1' || v === 1 || v === true;
}

export function mockUbusCall(object, method, params = {}) {
  tick++;
  if (object === 'session') {
    if (method === 'login') {
      return {
        ubus_rpc_session: 'mock0000000000000000000000000001',
        timeout: 3600,
        expires: 3600,
        acls: { 'access-group': { 'pocket-ap': ['read', 'write'] } },
        data: { username: params.username || 'root' }
      };
    }
    if (method === 'access') return { access: true };
    if (method === 'get') return { values: { username: 'root' } };
    if (method === 'destroy') return {};
  }

  if (object === 'system' && method === 'board') {
    return {
      kernel: '6.12.112',
      hostname: state.system.cfg01e48a.hostname,
      system: 'ARMv8 Processor rev 4',
      model: 'GL.iNet GL-MT3000 (Mock)',
      board_name: 'glinet,gl-mt3000',
      rootfs_type: 'squashfs',
      release: {
        distribution: 'OpenWrt',
        version: '25.12.6',
        revision: 'r33311-mock',
        target: 'mediatek/filogic',
        description: 'OpenWrt 25.12.6 (Demo Mode)'
      }
    };
  }

  if (object === 'system' && method === 'info') {
    return {
      localtime: Math.floor(Date.now() / 1000),
      uptime: 18420 + tick * 5,
      load: [11800, 9400, 7200],
      memory: { total: 508645376, free: 356000000, available: 382000000, cached: 28000000, shared: 300000, buffered: 0 },
      root: { total: 209876, free: 198120, used: 11756, avail: 194000 },
      tmp: { total: 248360, free: 245000, used: 3360, avail: 245000 }
    };
  }

  if (object === 'pocket-ap') {
    if (method === 'telemetry') {
      return {
        version: '0.1.0',
        cpu: { busy: 12000 + tick * 42, total: 100000 + tick * 300 },
        thermal: { max_c: 48.2 + (tick % 4) * 0.4, zones: [{ name: 'cpu_thermal', temp_c: 48.2 }] },
        capabilities: {
          pkg_manager: 'apk',
          wireguard: true,
          openvpn: false,
          tailscale: false,
          adblock: false,
          adblock_fast: false,
          adguardhome: false,
          travelmate: false,
          vnstat: false,
          usb_tether: false,
          ping: true,
          nslookup: true,
          traceroute: true
        },
        wireguard: {
          installed: true,
          interfaces: {
            wg0: {
              public_key: 'p0cketAPDemoPublicKey9876543210abcdef123456=',
              listen_port: 51820,
              peers: [
                {
                  public_key: 'HomeServerPeerKey1234567890abcdef1234567890=',
                  endpoint: '203.0.113.42:51820',
                  allowed_ips: '0.0.0.0/0, ::/0',
                  latest_handshake: Math.floor(Date.now() / 1000) - 38,
                  rx_bytes: 94210000 + tick * 24000,
                  tx_bytes: 18400000 + tick * 6500,
                  keepalive: 25
                }
              ]
            }
          }
        },
        tailscale: { installed: false },
        landing: { mode: state.landingMode, luci_url: '/cgi-bin/luci/', pocket_ap_url: '/pocket-ap/' },
        portal: {
          active: !!state.portalActive,
          remaining_sec: state.portalActive ? 540 : 0,
          wwan_up: true,
          wwan_dns: '10.52.1.196',
          wwan_search: 'guest.hotel.local',
          online: !state.portalActive,
          portal_detected: false,
          portal_url: '',
          probe_at: Math.floor(Date.now() / 1000),
          adblock_paused: !!state.portalActive,
          killswitch_paused: false,
          route_switched: false,
          last_restored_at: 0,
          last_reason: ''
        },
        hw_switch: state.hwSwitch || {
          supported: true,
          raw_position: 'off',
          position: 'off',
          action: 'wifi',
          wg_iface: 'wg0',
          vpn_killswitch: false,
          invert: false,
          last: { at: 0, state: '', action: '', result: '' }
        },
        apsta: {
          interfaces: {
            'phy0-ap0': { ifname: 'phy0-ap0', phy: 'phy0', type: 'AP', channel: Number(state.wireless.radio0.channel) || 6, freq: 2437, width_mhz: 20, center1: 2437, carrier: !isOff(state.wireless.radio0.disabled) && !isOff(state.wireless.default_radio0.disabled), is_dfs: false },
            'phy1-ap0': { ifname: 'phy1-ap0', phy: 'phy1', type: 'AP', channel: Number(state.wireless.radio1.channel) || 36, freq: 5180, width_mhz: 20, center1: 5180, carrier: !isOff(state.wireless.radio1.disabled) && !isOff(state.wireless.default_radio1.disabled), is_dfs: false },
            'phy1-sta0': { ifname: 'phy1-sta0', phy: 'phy1', type: 'managed', channel: 36, freq: 5180, width_mhz: 20, center1: 5180, carrier: !isOff(state.wireless.radio1.disabled) && !isOff(state.wireless.wifinet_sta?.disabled), is_dfs: false }
          }
        }
      };
    }
    if (method === 'apsta_status') {
      return { interfaces: {} };
    }
    if (method === 'destinations_reset') {
      state.destOffset = tick;
      return { ok: true };
    }
    if (method === 'dns_log_set') {
      state.dnsLogEnabled = !!params.enabled;
      return { ok: true, dns_log_enabled: state.dnsLogEnabled };
    }
    if (method === 'destinations') {
      const dt = Math.max(1, tick - (state.destOffset || 0));
      const rows = [
        { ip: '142.251.155.120', dns: state.dnsLogEnabled ? 'rr3---sn-ab5l6nzy.googlevideo.com' : '', dns_source: state.dnsLogEnabled ? 'dnsmasq' : 'none', app: state.dnsLogEnabled ? 'YouTube' : 'Google / YouTube', category: state.dnsLogEnabled ? 'Streaming' : 'Web / Cloud', down_bytes: 18400000 + dt * 280000, up_bytes: 920000 + dt * 14000, down_bps: 112000, up_bps: 5600, active_flows: 3, clients: ['192.168.8.144'], ports: ['443/udp', '443/tcp'] },
        { ip: '17.248.186.71', dns: state.dnsLogEnabled ? 'gateway.icloud.com' : '', dns_source: state.dnsLogEnabled ? 'dnsmasq' : 'none', app: 'Apple / iCloud', category: 'Cloud / OS', down_bytes: 9800000 + dt * 64000, up_bytes: 4200000 + dt * 38000, down_bps: 25600, up_bps: 15200, active_flows: 4, clients: ['192.168.8.144', '192.168.8.163'], ports: ['443/udp', '443/tcp'] },
        { ip: '17.57.147.4', dns: state.dnsLogEnabled ? 'us-east-courier.push-apple.com.akadns.net' : '', dns_source: state.dnsLogEnabled ? 'dnsmasq' : 'none', app: 'Apple Push (APNs)', category: 'Cloud / OS', down_bytes: 412000 + dt * 4200, up_bytes: 345000 + dt * 3100, down_bps: 1680, up_bps: 1240, active_flows: 2, clients: ['192.168.8.144', '192.168.8.163'], ports: ['5223/tcp'] },
        { ip: '104.26.0.190', dns: state.dnsLogEnabled ? 'api.openai.com' : '', dns_source: state.dnsLogEnabled ? 'dnsmasq' : 'none', app: state.dnsLogEnabled ? 'OpenAI / ChatGPT' : 'Cloudflare', category: state.dnsLogEnabled ? 'AI' : 'CDN', down_bytes: 5400000 + dt * 42000, up_bytes: 1120000 + dt * 9500, down_bps: 16800, up_bps: 3800, active_flows: 2, clients: ['192.168.8.120'], ports: ['443/tcp'] },
        { ip: '140.82.114.4', dns: 'lb-140-82-114-4-iad.github.com', dns_source: 'ptr', app: 'GitHub', category: 'Developer', down_bytes: 3200000 + dt * 18000, up_bytes: 1850000 + dt * 12000, down_bps: 7200, up_bps: 4800, active_flows: 2, clients: ['192.168.8.120'], ports: ['443/tcp', '22/tcp'] },
        { ip: '150.171.109.116', dns: state.dnsLogEnabled ? 'teams.microsoft.com' : '', dns_source: state.dnsLogEnabled ? 'dnsmasq' : 'none', app: state.dnsLogEnabled ? 'Microsoft Teams' : 'Microsoft', category: state.dnsLogEnabled ? 'Video Call' : 'Cloud / OS', down_bytes: 2850000 + dt * 21000, up_bytes: 1410000 + dt * 11000, down_bps: 8400, up_bps: 4400, active_flows: 1, clients: ['192.168.8.120'], ports: ['443/tcp'] },
        { ip: '172.217.116.4', dns: 'lga25s71-in-f4.1e100.net', dns_source: 'ptr', app: 'Google', category: 'Web / Cloud', down_bytes: 1940000 + dt * 9000, up_bytes: 310000 + dt * 2100, down_bps: 3600, up_bps: 840, active_flows: 2, clients: ['192.168.8.120', '192.168.8.144'], ports: ['443/tcp'] },
        { ip: '151.101.65.140', dns: state.dnsLogEnabled ? 'www.reddit.com' : '', dns_source: state.dnsLogEnabled ? 'dnsmasq' : 'none', app: state.dnsLogEnabled ? 'Reddit' : 'Fastly CDN', category: state.dnsLogEnabled ? 'Social' : 'CDN', down_bytes: 1420000 + dt * 12000, up_bytes: 180000 + dt * 1200, down_bps: 4800, up_bps: 480, active_flows: 1, clients: ['192.168.8.163'], ports: ['443/tcp'] },
        { ip: '34.149.226.178', dns: '178.226.149.34.bc.googleusercontent.com', dns_source: 'ptr', app: 'Google Cloud', category: 'Cloud', down_bytes: 840000 + dt * 5000, up_bytes: 240000 + dt * 1800, down_bps: 2000, up_bps: 720, active_flows: 1, clients: ['192.168.8.120'], ports: ['443/tcp'] },
        { ip: '8.8.4.4', dns: 'dns.google', dns_source: 'ptr', app: 'Google DNS', category: 'DNS', down_bytes: 94000 + dt * 600, up_bytes: 52000 + dt * 400, down_bps: 240, up_bps: 160, active_flows: 1, clients: ['192.168.8.144'], ports: ['853/tcp'] }
      ].map((r) => ({ ...r, total_bytes: r.down_bytes + r.up_bytes, is_private: false, last_seen: Math.floor(Date.now() / 1000) }));
      const totalDown = rows.reduce((s, r) => s + r.down_bytes, 0);
      const totalUp = rows.reduce((s, r) => s + r.up_bytes, 0);
      return {
        ts: Math.floor(Date.now() / 1000),
        uptime_sec: 18420 + tick * 2.5,
        conntrack_acct: true,
        dns_log_enabled: !!state.dnsLogEnabled,
        total_flows: 94,
        tracked_ips: rows.length,
        total_down_bytes: totalDown,
        total_up_bytes: totalUp,
        destinations: rows
      };
    }
    if (method === 'rf_stats') {
      const uptimeSec = 18420 + tick * 2.5;
      const staRx = state.rxCounter + tick * 425000;
      const staTx = state.txCounter + tick * 112000;
      const staPkts = 312000 + tick * 260;
      const staRetries = 28400 + tick * 42;
      const staFailed = 412 + (tick % 4 === 0 ? 1 : 0);
      const pixelTx = 74200000 + tick * 340000;
      const pixelRx = 14800000 + tick * 82000;
      const ipadTx = 22100000 + tick * 64000;
      const ipadRx = 3100000 + tick * 11000;
      const iotTx = 1840000 + tick * 28000;
      const iotRx = 620000 + tick * 14000;
      return {
        ts: Math.floor(Date.now() / 1000),
        uptime_sec: uptimeSec,
        hosts: { total: 4 + (tick % 6 === 0 ? 1 : 0), wifi: 3, wired: 1 + (tick % 6 === 0 ? 1 : 0) },
        sta: [
          {
            ifname: 'phy1-sta0',
            phy: 'phy1',
            type: 'managed',
            ssid: 'GrandHotel_Guest',
            band: '5 GHz',
            channel: 36,
            freq: 5180,
            width_mhz: 80,
            txpower_dbm: 20,
            carrier: true,
            noise_dbm: -91,
            channel_busy_pct: 48.2,
            survey_age_sec: tick % 30,
            sysfs: {
              rx_bytes: staRx,
              tx_bytes: staTx,
              rx_packets: 428000 + tick * 310,
              tx_packets: staPkts,
              rx_dropped: 0,
              tx_dropped: 0,
              rx_errors: 0,
              tx_errors: 0
            },
            station: {
              mac: 'AA:BB:CC:11:22:33',
              rx_bytes: staRx,
              tx_bytes: staTx,
              rx_packets: 428000 + tick * 310,
              tx_packets: staPkts,
              tx_retries: staRetries,
              tx_failed: staFailed,
              beacon_loss: 0,
              rx_drop_misc: 3,
              signal_dbm: -57,
              signal_avg_dbm: -58,
              beacon_signal_avg_dbm: -58,
              noise_dbm: -91,
              snr_db: 33,
              tx_bitrate_mbps: 866.7,
              tx_bitrate_label: 'VHT-MCS 9 2x 80MHz SGI',
              rx_bitrate_mbps: 780.0,
              rx_bitrate_label: 'VHT-MCS 8 2x 80MHz',
              expected_throughput_mbps: 412.5,
              connected_time: 4120 + Math.floor(tick * 2.5),
              inactive_time_ms: 120,
              rx_duration_us: 31200000,
              tx_duration_us: 11800000
            }
          }
        ],
        ap: [
          {
            ifname: 'phy1-ap0',
            phy: 'phy1',
            type: 'AP',
            ssid: 'Pocket-AP-5G',
            band: '5 GHz',
            channel: 36,
            freq: 5180,
            width_mhz: 80,
            txpower_dbm: 20,
            carrier: true,
            noise_dbm: -92,
            channel_busy_pct: 18.4,
            survey_age_sec: tick % 30,
            sysfs: {
              rx_bytes: pixelRx + ipadRx,
              tx_bytes: pixelTx + ipadTx,
              rx_packets: 98000 + tick * 120,
              tx_packets: 184000 + tick * 290,
              rx_dropped: 0,
              tx_dropped: 0,
              rx_errors: 0,
              tx_errors: 0
            },
            stations: [
              {
                mac: '3C:28:6D:44:AA:10',
                rx_bytes: pixelRx,
                tx_bytes: pixelTx,
                rx_packets: 62000 + tick * 90,
                tx_packets: 141000 + tick * 220,
                tx_retries: 4210 + tick * 12,
                tx_failed: 14,
                beacon_loss: 0,
                rx_drop_misc: 0,
                signal_dbm: -49,
                signal_avg_dbm: -49,
                noise_dbm: -92,
                snr_db: 43,
                tx_bitrate_mbps: 1201.0,
                tx_bitrate_label: 'HE-MCS 11 2x 80MHz',
                rx_bitrate_mbps: 860.4,
                rx_bitrate_label: 'HE-MCS 9 2x 80MHz',
                expected_throughput_mbps: 642.0,
                connected_time: 3840 + Math.floor(tick * 2.5),
                inactive_time_ms: 80,
                rx_duration_us: 9400000,
                tx_duration_us: 21400000
              },
              {
                mac: 'F0:18:98:11:BC:22',
                rx_bytes: ipadRx,
                tx_bytes: ipadTx,
                rx_packets: 18400 + tick * 20,
                tx_packets: 34200 + tick * 45,
                tx_retries: 1850 + tick * 4,
                tx_failed: 6,
                beacon_loss: 0,
                rx_drop_misc: 0,
                signal_dbm: -61,
                signal_avg_dbm: -62,
                noise_dbm: -92,
                snr_db: 30,
                tx_bitrate_mbps: 433.3,
                tx_bitrate_label: 'VHT-MCS 9 1x 80MHz SGI',
                rx_bitrate_mbps: 390.0,
                rx_bitrate_label: 'VHT-MCS 8 1x 80MHz',
                expected_throughput_mbps: 238.4,
                connected_time: 2150 + Math.floor(tick * 2.5),
                inactive_time_ms: 8420,
                rx_duration_us: 2100000,
                tx_duration_us: 4800000
              }
            ]
          },
          {
            ifname: 'phy0-ap0',
            phy: 'phy0',
            type: 'AP',
            ssid: 'Pocket-AP-2.4G',
            band: '2.4 GHz',
            channel: 6,
            freq: 2437,
            width_mhz: 20,
            txpower_dbm: 20,
            carrier: true,
            noise_dbm: -88,
            channel_busy_pct: 61.5,
            survey_age_sec: tick % 30,
            sysfs: {
              rx_bytes: iotRx,
              tx_bytes: iotTx,
              rx_packets: 12100 + tick * 24,
              tx_packets: 15800 + tick * 32,
              rx_dropped: 0,
              tx_dropped: 3,
              rx_errors: 0,
              tx_errors: 0
            },
            stations: [
              {
                mac: 'DC:A6:32:77:11:90',
                rx_bytes: iotRx,
                tx_bytes: iotTx,
                rx_packets: 12100 + tick * 24,
                tx_packets: 15800 + tick * 32,
                tx_retries: 4920 + tick * 15,
                tx_failed: 82,
                beacon_loss: 0,
                rx_drop_misc: 0,
                signal_dbm: -74,
                signal_avg_dbm: -75,
                noise_dbm: -88,
                snr_db: 13,
                tx_bitrate_mbps: 13.0,
                tx_bitrate_label: 'HT-MCS 1 20MHz',
                rx_bitrate_mbps: 19.5,
                rx_bitrate_label: 'HT-MCS 2 20MHz',
                expected_throughput_mbps: 7.4,
                connected_time: 920 + Math.floor(tick * 2.5),
                inactive_time_ms: 340,
                rx_duration_us: 14200000,
                tx_duration_us: 19500000
              }
            ]
          }
        ]
      };
    }
    if (method === 'apsta_sync') {
      if (state.wireless.radio1) {
        state.wireless.radio1.channel = '36';
        state.wireless.radio1.htmode = 'HE20';
      }
      return { ok: true, action: 'reconciled_uci' };
    }
    if (method === 'switch_get') {
      return state.hwSwitch || { supported: true, position: 'off', action: 'wifi', wg_iface: 'wg0', vpn_killswitch: false, invert: false, last: { at: 0, state: '', action: '', result: '' } };
    }
    if (method === 'switch_set') {
      state.hwSwitch = {
        supported: true,
        raw_position: 'off',
        position: params.invert ? 'on' : 'off',
        action: params.action || 'none',
        wg_iface: params.wg_iface || 'wg0',
        vpn_killswitch: !!params.vpn_killswitch,
        invert: !!params.invert,
        last: { at: 0, state: '', action: '', result: '' }
      };
      return state.hwSwitch;
    }
    if (method === 'portal_start') {
      state.portalActive = true;
      return { active: true, remaining_sec: 600, portal_url: 'http://neverssl.com/' };
    }
    if (method === 'portal_stop') {
      state.portalActive = false;
      return { active: false, last_reason: 'manual' };
    }
    if (method === 'portal_probe') {
      return { active: !!state.portalActive, online: !state.portalActive, portal_detected: false };
    }
    if (method === 'wifi_profiles_get') {
      return { profiles: [...state.wifiProfiles] };
    }
    if (method === 'wifi_profiles_save') {
      state.wifiProfiles = Array.isArray(params.profiles) ? [...params.profiles] : [];
      return { ok: true, profiles: [...state.wifiProfiles] };
    }
    if (method === 'landing_get') {
      return { mode: state.landingMode, luci_url: '/cgi-bin/luci/', pocket_ap_url: '/pocket-ap/' };
    }
    if (method === 'landing_set') {
      state.landingMode = params.mode === 'pocket-ap' ? 'pocket-ap' : 'luci';
      return { ok: true, mode: state.landingMode };
    }
    if (method === 'adblock_get') {
      return { enabled: state.adblockEnabled, count: state.adblockDomains.length, domains: [...state.adblockDomains] };
    }
    if (method === 'adblock_set') {
      state.adblockEnabled = !!params.enabled;
      state.adblockDomains = Array.isArray(params.domains) ? params.domains : [];
      return { ok: true, enabled: state.adblockEnabled, count: state.adblockDomains.length, domains: [...state.adblockDomains] };
    }
    if (method === 'diag') {
      if (params.action === 'portal_check') {
        return { action: 'portal_check', ok: true, captive_suspected: false, rc: 0, output: 'success\n' };
      }
      return {
        action: params.action,
        target: params.target,
        ok: true,
        rc: 0,
        output: `PING ${params.target || '1.1.1.1'}: 56 data bytes\n64 bytes from ${params.target || '1.1.1.1'}: seq=0 ttl=57 time=14.2 ms\n64 bytes from ${params.target || '1.1.1.1'}: seq=1 ttl=57 time=13.8 ms\n--- ${params.target || '1.1.1.1'} ping statistics ---\n2 packets transmitted, 2 received, 0% packet loss`
      };
    }
  }

  if (object === 'uci') {
    if (method === 'get') {
      const cfg = state[params.config] || {};
      if (params.section) return { values: cfg[params.section] || {} };
      return { values: JSON.parse(JSON.stringify(cfg)) };
    }
    if (method === 'changes') return { changes: {} };
    if (method === 'set') {
      const cfg = (state[params.config] = state[params.config] || {});
      cfg[params.section] = { ...(cfg[params.section] || {}), ...(params.values || {}) };
      return {};
    }
    if (method === 'add') {
      const cfg = (state[params.config] = state[params.config] || {});
      const sec = params.name || `cfg_${Math.random().toString(36).slice(2, 8)}`;
      cfg[sec] = { '.type': params.type, '.name': sec, ...(params.values || {}) };
      return { section: sec };
    }
    if (method === 'delete') {
      const cfg = state[params.config] || {};
      if (params.option && cfg[params.section]) delete cfg[params.section][params.option];
      else delete cfg[params.section];
      return {};
    }
    if (['commit', 'apply', 'confirm', 'rollback', 'revert'].includes(method)) return {};
  }

  if (object === 'luci-rpc' && method === 'getWirelessDevices') {
    const out = {};
    for (const [k, s] of Object.entries(state.wireless)) {
      if (s['.type'] !== 'wifi-device') continue;
      const ifaces = [];
      for (const [ik, isec] of Object.entries(state.wireless)) {
        if (isec['.type'] === 'wifi-iface' && isec.device === k && !isOff(s.disabled) && !isOff(isec.disabled)) {
          const isSta = isec.mode === 'sta';
          ifaces.push({
            section: ik,
            ifname: isSta ? 'phy1-sta0' : (k === 'radio0' ? 'phy0-ap0' : 'phy1-ap0'),
            config: { ...isec },
            iwinfo: {
              ssid: isec.ssid,
              bssid: isSta ? 'AA:BB:CC:11:22:33' : (k === 'radio0' ? '94:83:C4:58:7E:D1' : '94:83:C4:58:7E:D2'),
              mode: isSta ? 'Client' : 'Master',
              channel: Number(s.channel) || (k === 'radio0' ? 6 : 36),
              signal: isSta ? -58 : -44,
              noise: -92,
              bitrate: isSta ? 866700 : 1201000
            }
          });
        }
      }
      out[k] = {
        up: !isOff(s.disabled),
        pending: false,
        autostart: true,
        disabled: isOff(s.disabled),
        config: { ...s },
        interfaces: ifaces,
        iwinfo: { country: s.country || 'US', phy: k === 'radio0' ? 'phy0' : 'phy1', txpower: 20 }
      };
    }
    return out;
  }

  if (object === 'network.interface' && method === 'dump') {
    const staActive = Object.values(state.wireless).some((s) => s['.type'] === 'wifi-iface' && s.mode === 'sta' && !isOff(s.disabled));
    const list = [
      {
        interface: 'lan',
        up: true,
        proto: 'static',
        device: 'br-lan',
        l3_device: 'br-lan',
        uptime: 18400,
        'ipv4-address': [{ address: state.network.lan.ipaddr || '192.168.8.1', mask: 24 }],
        route: [],
        'dns-server': []
      },
      {
        interface: 'wan',
        up: false,
        proto: 'dhcp',
        device: 'eth0',
        l3_device: 'eth0',
        uptime: 0,
        'ipv4-address': [],
        route: [],
        'dns-server': []
      }
    ];
    if (staActive) {
      list.push({
        interface: 'wwan',
        up: true,
        proto: 'dhcp',
        device: 'phy1-sta0',
        l3_device: 'phy1-sta0',
        uptime: 4120 + tick * 5,
        'ipv4-address': [{ address: '172.24.19.88', mask: 22 }],
        route: [{ target: '0.0.0.0', mask: 0, nexthop: '172.24.16.1' }],
        'dns-server': ['1.1.1.1', '9.9.9.9']
      });
    }
    if (state.network.wg0) {
      list.push({
        interface: 'wg0',
        up: true,
        proto: 'wireguard',
        device: 'wg0',
        l3_device: 'wg0',
        uptime: 4100 + tick * 5,
        'ipv4-address': [{ address: '10.66.66.2', mask: 32 }],
        route: [],
        'dns-server': []
      });
    }
    return { interface: list };
  }

  if (object === 'luci-rpc' && method === 'getNetworkDevices') {
    state.rxCounter += 42000;
    state.txCounter += 11500;
    return {
      'br-lan': { name: 'br-lan', up: true, mac: '94:83:C4:58:7E:D0', wireless: false, stats: { rx_bytes: state.txCounter, tx_bytes: state.rxCounter } },
      eth0: { name: 'eth0', up: false, mac: '94:83:C4:58:7E:CF', wireless: false, stats: { rx_bytes: 0, tx_bytes: 0 } },
      eth1: { name: 'eth1', up: true, mac: '94:83:C4:58:7E:D0', wireless: false, stats: { rx_bytes: 28000000, tx_bytes: 91000000 } },
      'phy1-sta0': { name: 'phy1-sta0', up: true, mac: '94:83:C4:58:7E:D3', wireless: true, stats: { rx_bytes: state.rxCounter, tx_bytes: state.txCounter } },
      'phy1-ap0': { name: 'phy1-ap0', up: true, mac: '94:83:C4:58:7E:D2', wireless: true, stats: { rx_bytes: 18500000, tx_bytes: 79400000 } },
      'phy0-ap0': { name: 'phy0-ap0', up: true, mac: '94:83:C4:58:7E:D1', wireless: true, stats: { rx_bytes: 5200000, tx_bytes: 14800000 } }
    };
  }

  if (object === 'luci-rpc' && method === 'getDHCPLeases') {
    return {
      dhcp_leases: [
        { expires: 38200, hostname: 'XPS-16-9640', macaddr: '00:24:27:15:5D:28', ipaddr: '192.168.8.120' },
        { expires: 41100, hostname: 'Pixel-9-Pro', macaddr: '3C:28:6D:44:AA:10', ipaddr: '192.168.8.144' },
        { expires: 35600, hostname: 'iPad-Air', macaddr: 'F0:18:98:11:BC:22', ipaddr: '192.168.8.163' }
      ],
      dhcp6_leases: []
    };
  }

  if (object === 'luci-rpc' && method === 'getHostHints') {
    return {
      '00:24:27:15:5D:28': { ipaddrs: ['192.168.8.120'], name: 'XPS-16-9640' },
      '3C:28:6D:44:AA:10': { ipaddrs: ['192.168.8.144'], name: 'Pixel-9-Pro' },
      'F0:18:98:11:BC:22': { ipaddrs: ['192.168.8.163'], name: 'iPad-Air' }
    };
  }

  if (object.startsWith('hostapd.') && method === 'get_clients') {
    if (object === 'hostapd.phy1-ap0') {
      return {
        freq: 5180,
        clients: {
          '3c:28:6d:44:aa:10': { signal: -49, authorized: true },
          'f0:18:98:11:bc:22': { signal: -61, authorized: true }
        }
      };
    }
    return { freq: 2437, clients: {} };
  }

  if (object === 'iwinfo' && method === 'scan') {
    return {
      results: [
        { ssid: 'GrandHotel_Guest', bssid: 'AA:BB:CC:11:22:33', channel: 36, signal: -54, ht_operation: { primary_channel: 36, secondary_channel_offset: 'no secondary', channel_width: 20 }, encryption: { enabled: true, authentication: ['psk'] } },
        { ssid: 'Airport_Free_WiFi', bssid: 'AA:BB:CC:44:55:66', channel: 6, signal: -62, ht_operation: { primary_channel: 6, secondary_channel_offset: 'no secondary', channel_width: 20 }, encryption: { enabled: false } },
        { ssid: 'CafeEspresso_5G', bssid: 'AA:BB:CC:77:88:99', channel: 149, signal: -69, ht_operation: { primary_channel: 149, secondary_channel_offset: 'above', channel_width: 20 }, vht_operation: { channel_width: 80 }, encryption: { enabled: true, authentication: ['sae', 'psk'] } },
        { ssid: 'ConferenceHall', bssid: 'AA:BB:CC:99:00:11', channel: 11, signal: -78, ht_operation: { primary_channel: 11, secondary_channel_offset: 'no secondary', channel_width: 20 }, encryption: { enabled: true, authentication: ['psk'] } }
      ]
    };
  }

  if (object === 'rc' && method === 'list') return state.services;
  if (object === 'luci' && method === 'getUSBDevices') return { devices: [] };
  if (object === 'luci' && method === 'getRealtimeStats') {
    const now = Math.floor(Date.now() / 1000);
    const pts = [];
    for (let i = 30; i >= 0; i--) {
      pts.push([now - i * 2, 12000000 + (30 - i) * 350000 + Math.sin(i) * 80000, 0, 3200000 + (30 - i) * 95000]);
    }
    return { result: pts };
  }
  if (object === 'luci' && (method === 'setInitAction' || method === 'setPassword')) return { result: true };
  if (object === 'log' && method === 'read') {
    return {
      log: [
        { time: Date.now() - 12000, priority: 6, msg: 'daemon.info hostapd: phy1-ap0: STA 3c:28:6d:44:aa:10 IEEE 802.11: associated' },
        { time: Date.now() - 8000, priority: 6, msg: 'daemon.info dnsmasq-dhcp[1402]: DHCPACK(br-lan) 192.168.8.144 3c:28:6d:44:aa:10 Pixel-9-Pro' },
        { time: Date.now() - 2000, priority: 6, msg: 'daemon.notice netifd: Interface "wwan" is now up (172.24.19.88)' }
      ]
    };
  }

  return {};
}
