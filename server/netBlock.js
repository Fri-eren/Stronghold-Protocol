// server/netBlock.js — 明确的网络屏蔽名单：逐条 IP，默认开启。
// (i18n-ignore-file: the list and its startup line are operator diagnostics; a blocked player receives the existing
//  foreign-gate error verbatim (server/http/websocket.js) — docs/I18N.md)
//
// 2026-10-27: the ASN and country layers were removed on the owner's request. They could never fire on a stock install —
// the server ships only `geoip/GeoLite2-Country.mmdb` (used by the HTTP "mainland only" API gate), not the ASN
// database, and the country database was only opened for netblock when SP_GEOLITE_COUNTRY_DB was set — so every start
// printed "ASN 库不可用 / 国家库不可用" warnings while 133 ASN rules and TW/VE/EC stayed inert. The per-IP list below is
// the bucket that does work: it is an explicit enumeration of scan sources, checked before any lookup.
//
// SP_NET_BLOCK=off turns the whole list off (environment or the `netBlockMode` startServer option).

/** 逐条屏蔽的地址（用户 2026-10-17 提供的扫描源）。IPv6 会做一次规范化再比较。 */
export const BLOCK_IPS = new Set(/** @type {string[]} */ ([
  '42.200.176.21', '60.249.21.30', '67.220.82.10', '86.53.110.15', '89.34.167.181', '103.218.173.218',
  '119.205.235.58', '123.111.169.70', '130.94.29.155', '131.186.26.94', '144.24.78.206', '147.90.229.163',
  '152.69.229.110', '158.247.220.241', '193.122.119.241', '195.133.38.112', '209.9.201.182', '213.1.145.4',
  '216.36.80.137', '216.167.13.196', '219.76.13.166', '219.76.13.167', '219.76.13.169', '219.76.13.177',
  '219.76.13.181', '132.226.172.115', '186.24.19.97', '200.71.151.81', '45.8.186.219', '104.251.236.24',
  '186.24.59.217', '200.35.115.41', '186.24.48.145', '116.206.178.146', '124.223.31.113', '200.35.71.169',
  '200.35.71.113', '103.91.208.74', '186.24.49.178', '146.56.161.138', '152.175.8.45', '186.24.16.65',
  '186.24.252.193', '163.61.30.46', '186.24.49.154', '186.166.207.249', '200.35.105.65', '114.66.6.159',
  '45.195.74.119', '200.71.155.155', '186.24.57.38', '200.71.154.25', '42.193.180.64', '43.161.229.11',
  '186.24.57.97', '43.142.51.107', '200.35.88.105', '186.24.56.153', '154.40.61.235', '186.24.252.161',
  '186.24.32.9', '186.24.0.241', '200.35.77.201', '186.24.49.218', '172.104.41.15', '200.35.77.33',
  '131.186.41.182', '146.56.102.6', '187.130.148.181', '186.24.62.241', '43.153.185.228', '201.96.79.201',
  '43.161.241.173', '154.12.21.86', '187.143.224.145', '209.248.1.17', '187.157.80.81', '42.193.21.113',
  '58.187.79.213', '159.75.43.39', '45.205.31.134', '118.170.87.153', '79.124.40.158', '154.219.110.142',
]));

/** SP_NET_BLOCK：on（默认）| off。列表本身不通过环境变量改，改名单就是改这个文件。 */
export function parseNetBlockMode(value = 'on') {
  const mode = String(value ?? '').trim().toLowerCase();
  if (mode === '') return true;
  if (['1', 'true', 'on'].includes(mode)) return true;
  if (['0', 'false', 'off'].includes(mode)) return false;
  throw new RangeError(`SP_NET_BLOCK must be on or off (got ${value})`);
}

/** Canonicalize the way server/foreignSessions.js keys addresses, so `::ffff:` spellings cannot slip past a literal. */
export function normalizeBlockIp(value) {
  if (typeof value !== 'string') return null;
  const ip = value.trim();
  if (!ip) return null;
  if (ip.includes(':')) {
    // IPv4-mapped forms (`::ffff:1.2.3.4` and `::ffff:0102:0304`) are compared as the plain IPv4 address,
    // otherwise a dual-stack peer could dodge a listed literal by presenting the mapped spelling.
    const dotted = /^(?:::ffff:|::)(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
    if (dotted) return dotted[1];
    let canonical;
    try { canonical = new URL(`http://[${ip}]/`).hostname.replace(/^\[(.*)\]$/, '$1'); } catch { return null; }
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(canonical);
    if (hex) {
      const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16);
      return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
    }
    return canonical;
  }
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip) ? ip : null;
}

/**
 * The address list. One instance per server; `check()` runs on the connection path and does no I/O.
 */
export class NetBlock {
  /** @param {{ enabled?: boolean, ips?: Iterable<string> }} init */
  constructor({ enabled = true, ips = BLOCK_IPS } = {}) {
    this.enabled = enabled;
    this.ips = new Set([...ips].map(normalizeBlockIp).filter(Boolean));
    // kept for the existing health/admin shape; the ASN and country layers no longer exist
    this.counts = { blocked: 0, byIp: 0, byCountry: 0, byAsn: 0, asnMisses: 0, asnErrors: 0, countryMisses: 0, countryErrors: 0 };
  }

  /**
   * @param {string | null | undefined} rawIp
   * @returns {{ blocked: boolean, reason: 'ip' | null, ip: string | null, asn: null, country: null }}
   */
  check(rawIp) {
    const result = { blocked: false, reason: null, ip: null, asn: null, country: null };
    if (!this.enabled) return result;
    const ip = normalizeBlockIp(rawIp);
    if (!ip) return result;
    result.ip = ip;
    if (this.ips.has(ip)) {
      result.blocked = true; result.reason = 'ip'; this.counts.blocked++; this.counts.byIp++;
    }
    return result;
  }

  stats() {
    return { enabled: this.enabled, ips: this.ips.size, ...this.counts };
  }
}

/**
 * 从 startServer() 选项 / 环境变量建一份名单。
 * @param {{ mode?: string | boolean, ips?: Iterable<string>, log?: { info: Function } }} init
 */
export function createNetBlock({ mode = 'on', ips = BLOCK_IPS, log = console } = {}) {
  const enabled = typeof mode === 'boolean' ? mode : parseNetBlockMode(mode);
  const block = new NetBlock({ enabled, ips });
  if (enabled) log.info?.(`[netblock] on: ${block.ips.size} IP`);
  return block;
}
