// server/http/config.js — where the server's settings come from. startServer() options win over the environment:
//
//   * PORT (default 3000), HOST (default '::', one dual-stack socket for IPv6 and IPv4);
//   * TRUST_PROXY ('auto' default: honour CF-Connecting-IP / X-Real-IP / X-Forwarded-For only from loopback/private
//     peers such as a local cloudflared; '1' always; '0' never) → net.js trustProxy;
//   * DEBUG → the console logger's debug level;
//   * SP_MAX_ROOMS, SP_MAX_ROOMS_PER_ADDR, SP_MAX_MATCHES_PER_ADDR, SP_MAX_CONNECTIONS and SP_MAX_CONNECTIONS_PER_ADDR
//     override the room / match / socket caps. A global cap of 0 (SP_MAX_ROOMS, SP_MAX_CONNECTIONS) rejects everything,
//     a per-network cap of 0 (the _PER_ADDR ones) is unlimited; a value that is not a non-negative integer is ignored
//     with a warning when the server starts, and an explicit startServer() option still wins over the environment;
//   * SP_VERSIONS ('all' or a comma list of shared/versions.js ids), SP_VERSION_DEFAULT and SP_MAX_VERSION_HOSTS (or the
//     `versions: { enabled, default, maxHosts }` option, which wins) → the official versions this server offers
//     (DESIGN §35.23, versionsFrom): every registry id unless one of them narrows the list (SP_VERSIONS=act2autochess
//     is 第二期下半 alone, the switch off);
//   * the served directories (public/, data/, shared/, the content packs packs/ and the plugins plugins/ of this
//     repository unless the options name others), and which startServer() options are handed on to net.js Network
//     and lobby.js Lobby.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOM_LIMIT_OPTIONS } from '../roomConfig.js';
import { PORTAL_ROOM_MODES } from './portalRoom.js';
import { ROOM_CODE_LEN } from '../../shared/constants.js';
import { DEFAULT_VERSION, VERSIONS, versionById } from '../../shared/versions.js';

/** Repository root. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const noopLog = { info() {}, warn() {}, error() {}, debug() {} };

/** startServer() options handed on to net.js Network / lobby.js Lobby (an absent one keeps that module's default). */
const NET_OPTION_KEYS = ['reconnectWindowMs', 'heartbeatMs', 'helloTimeoutMs', 'ratePerSec', 'rateBurst', 'maxConnections', 'maxOnline', 'abuseDropsPerSec',
  'maxConnectionsPerAddr', 'heavyPerSec', 'heavyBurst', 'trustProxy'];
const LOBBY_OPTION_KEYS = ['lobbyGraceMs', 'maxRooms', 'maxRoomsPerAddr', 'maxMatchesPerAddr', 'resyncMinGapMs', 'soloReconnectWindowMs',
  'versionVoteMs', 'versionRetryMs'];

/**
 * Bind address used when neither the `host` option nor `HOST` says otherwise: one dual-stack socket, so the server
 * answers IPv6 and IPv4 alike without a second listener (Node keeps `ipv6Only` off for `::`).
 * `HOST=0.0.0.0` still means IPv4 only, `HOST=127.0.0.1` still means loopback only (a reverse proxy in front).
 */
export const DEFAULT_BIND_HOST = '::';

// The probe writes public notice content here; the game never writes this directory.
export const DEFAULT_AGENT_ANNOUNCEMENT_FILE = process.platform === 'win32'
  ? path.join(ROOT, '.state', 'announcement.json') : '/var/lib/stronghold-announcement/announcement.json';

/**
 * 站点 ID（§47.3）。统一的 `SP_SITE_ID` 是唯一的站点身份：公告（panel 源）与房间分享都从它取站点，
 * 用两个不同的 ID 意味着「公告写到 A 站、房间登记到 B 站」，而两边都不会报错 —— 只会安静地各干各的。
 * 所以旧的 `SP_PORTAL_SITE_ID` 只当兼容别名，**同时出现且不同就拒绝启动**。
 * 显式的 startServer() 选项优先（它就是程序配置），这里不跟它对账。
 * @param {{ siteId?: string, announcementSiteId?: string, portalSiteId?: string }} opts
 * @param {Record<string, string | undefined>} env
 */
export function siteIdFrom(opts = {}, env = process.env) {
  const explicit = opts.siteId ?? opts.announcementSiteId ?? opts.portalSiteId;
  if (explicit != null && explicit !== '') {
    if (!/^[a-z0-9-]{1,40}$/.test(explicit)) throw new RangeError('SP_SITE_ID must be 1..40 characters of [a-z0-9-]');
    return explicit;
  }
  const primary = env.SP_SITE_ID, alias = env.SP_PORTAL_SITE_ID;
  if (primary && alias && primary !== alias)
    throw new RangeError('SP_SITE_ID and SP_PORTAL_SITE_ID are both set and differ: the announcement and the room share must use one site id');
  const value = primary || alias;
  if (value == null || value === '') return null;
  if (!/^[a-z0-9-]{1,40}$/.test(value)) throw new RangeError('SP_SITE_ID must be 1..40 characters of [a-z0-9-]');
  return value;
}

/**
 * The default source is the managed probe file. Explicit feed URLs remain compatible.
 * @param {{ announcementSource?: string, announcementFile?: string, announcementAgentFile?: string, announcementPollMs?: number,
 * announcementSiteId?: string, announcementPortalUrl?: string, announcementUrl?: string }} opts
 * @param {Record<string, string | undefined>} env
 */
export function announcementOptionsFrom(opts = {}, env = process.env) {
  const explicitUrl = opts.announcementUrl || env.SP_ANNOUNCEMENT_URL;
  const source = opts.announcementSource ?? env.SP_ANNOUNCEMENT_SOURCE ?? (explicitUrl ? 'panel' : 'agent');
  if (!['agent', 'panel', 'file'].includes(source)) throw new RangeError('SP_ANNOUNCEMENT_SOURCE must be agent, panel or file');
  const filePath = path.resolve(ROOT, source === 'agent'
    ? opts.announcementAgentFile ?? env.SP_ANNOUNCEMENT_AGENT_FILE ?? DEFAULT_AGENT_ANNOUNCEMENT_FILE
    : opts.announcementFile ?? env.SP_ANNOUNCEMENT_FILE ?? 'announcement.json');
  const pollMs = opts.announcementPollMs ?? Number(env.SP_ANNOUNCEMENT_POLL_MS || 10000);
  if (!Number.isFinite(pollMs)) throw new RangeError('invalid SP_ANNOUNCEMENT_POLL_MS');
  if (source !== 'panel') {
    // The managed file wins; `config/announcements.json` (shipped with the repo) is the default schedule it falls back to
    // when nothing was written yet — so a fresh deployment still has somewhere to put notices (shared/announcements.js).
    const fallbackFilePath = path.resolve(ROOT, 'config', 'announcements.json');
    return { filePath, pollMs, announcementUrl: null, ...(fallbackFilePath === filePath ? {} : { fallbackFilePath }),
      source: { mode: source, siteId: null } };
  }
  let url;
  if (explicitUrl) url = new URL(explicitUrl);
  else {
    const siteId = siteIdFrom(opts, env);
    if (!siteId) throw new RangeError('panel source requires a valid SP_SITE_ID or SP_ANNOUNCEMENT_URL');
    const portal = opts.announcementPortalUrl ?? env.SP_PORTAL_URL;
    if (!portal) throw new RangeError('panel source requires SP_PORTAL_URL or SP_ANNOUNCEMENT_URL');
    url = new URL('/api/announce/v1/' + siteId, portal);
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new RangeError('announcement URL must be HTTP(S) without credentials or a fragment');
  }
  return { filePath, pollMs, announcementUrl: url.href,
    source: { mode: 'panel', siteId: /^\/api\/announce\/v1\/([a-z0-9-]{1,40})$/.exec(url.pathname)?.[1] ?? null } };
}

/**
 * Where to listen: the `port` / `host` options, else PORT / HOST, else port 3000 on DEFAULT_BIND_HOST.
 * An empty host is treated as unset.
 * @param {{ port?: number, host?: string }} opts
 * @returns {{ port: number, host: string }}
 * @throws {RangeError} when the port is not an integer in 0…65535
 */
export function listenAddress(opts) {
  const port = opts.port ?? (process.env.PORT != null && process.env.PORT !== '' ? Number(process.env.PORT) : 3000);
  const host = (opts.host || process.env.HOST) || DEFAULT_BIND_HOST;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError(`invalid PORT ${port}`);
  return { port, host };
}

/**
 * The hosts to try, in order, for a bind. Only the default is retried: a host with IPv6 switched off refuses `::`
 * with EAFNOSUPPORT / EADDRNOTAVAIL / EINVAL, and falling back to IPv4 beats not booting. An explicit HOST is literal.
 * @param {string} host a host out of listenAddress()
 * @returns {string[]}
 */
export function bindCandidates(host) {
  return host === DEFAULT_BIND_HOST ? [DEFAULT_BIND_HOST, '0.0.0.0'] : [host];
}

/**
 * The directories the static server reads (packsDir: the pack folders, pluginsDir: the plugin folders —
 * server/plugins/registry.js; default: the plugins/ folder beside packsDir, so a server given its own packs folder —
 * a test — never reads this checkout's plugins).
 * @param {{ publicDir?: string, dataDir?: string, sharedDir?: string, packsDir?: string, pluginsDir?: string }} opts
 */
export function serveDirs(opts) {
  const packsDir = opts.packsDir || path.join(ROOT, 'packs');
  return {
    publicDir: opts.publicDir || path.join(ROOT, 'public'),
    dataDir: opts.dataDir || path.join(ROOT, 'data'),
    sharedDir: opts.sharedDir || path.join(ROOT, 'shared'),
    packsDir,
    pluginsDir: opts.pluginsDir || path.join(path.dirname(path.resolve(packsDir)), 'plugins'),
  };
}

/** net.js Network options out of the startServer() options; `trustProxy` falls back to TRUST_PROXY. */
export function netOptionsFrom(opts, log = null) {
  const netOptions = {};
  for (const k of NET_OPTION_KEYS) {
    if (opts[k] != null) netOptions[k] = opts[k];
  }
  if (netOptions.trustProxy == null) netOptions.trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  applyEnvLimits(netOptions, NET_LIMIT_ENV, log);
  return netOptions;
}

/** lobby.js Lobby options out of the startServer() options. */
export function lobbyOptionsFrom(opts, env = process.env, log = null) {
  const lobbyOptions = {};
  for (const k of LOBBY_OPTION_KEYS) {
    if (opts[k] != null) lobbyOptions[k] = opts[k];
  }
  for (const [key, [name, fallback, min, max]] of Object.entries(ROOM_LIMIT_OPTIONS)) {
    const primary = key === 'maxForeignSessionsPerIp' ? 'SP_IP_MAX_SESSIONS_PER_IP' : name;
    const value = Number(opts[key] ?? env[primary] ?? env[name] ?? fallback);
    if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`${primary} must be ${min}..${max}`);
    lobbyOptions[key] = value;
  }
  for (const [key, name] of [['allowBots', 'SP_ALLOW_BOTS'], ['limitForeignSessions', 'SP_FOREIGN_SESSION_LIMIT'],
    ['allowForeignConnections', 'SP_ALLOW_FOREIGN_CONNECTIONS']]) {
    const primary = key === 'limitForeignSessions' ? 'SP_IP_SESSION_LIMIT' : name;
    const value = String(opts[key] ?? env[primary] ?? env[name] ?? 'on').trim().toLowerCase();
    if (!['1', 'true', 'on', '0', 'false', 'off'].includes(value)) throw new RangeError(`${primary} must be on or off`);
    lobbyOptions[key] = ['1', 'true', 'on'].includes(value);
  }
  applyEnvLimits(lobbyOptions, LOBBY_LIMIT_ENV, log, env);
  // Per instance only: startServer({ roomCode }) or the --room-code argument parsed by server/index.js. No environment
  // variable is read here, so a stop / restart without the argument is random again.
  const roomCode = parseRoomCode(opts.roomCode);
  if (roomCode) lobbyOptions.roomCode = roomCode;
  return lobbyOptions;
}

/**
 * One bearer token from the options / environment: 32–256 non-space ASCII characters, or null when unset.
 * @param {unknown} value @param {string} name the variable named in the error (so the fix is obvious)
 */
function bearerTokenFrom(value, name) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^[!-~]{32,256}$/.test(value)) {
    throw new RangeError(`${name} must contain 32..256 non-space ASCII characters`);
  }
  return value;
}

/** An absent secret disables private enumeration; reject weak/malformed configuration before startup. */
export function roomAdminTokenFrom(opts = {}, env = process.env) {
  return bearerTokenFrom(opts.roomAdminToken ?? env.SP_ROOM_ADMIN_TOKEN, 'SP_ROOM_ADMIN_TOKEN');
}

/**
 * The account admin listener's token (server/accountAdmin.js: ban / unban / password reset / delete). Absent → the
 * listener is not created at all, which is the default: account management is opt-in like the room controls, and its
 * credential is deliberately a separate one.
 */
export function accountAdminTokenFrom(opts = {}, env = process.env) {
  return bearerTokenFrom(opts.accountAdminToken ?? env.SP_ACCOUNT_ADMIN_TOKEN, 'SP_ACCOUNT_ADMIN_TOKEN');
}

/**
 * The browser console of the account administration (server/accountAdminWeb.js). Off by default: the loopback API is
 * the safer door, and this one listens on the game's own public port. It needs SP_ACCOUNT_ADMIN_TOKEN too.
 * @param {{ accountAdminWeb?: boolean | string }} opts
 * @param {Record<string, string | undefined>} env
 */
export function accountAdminWebFrom(opts = {}, env = process.env) {
  const raw = opts.accountAdminWeb ?? env.SP_ACCOUNT_ADMIN_WEB;
  if (raw == null || raw === '' || raw === false) return false;
  if (raw === true) return true;
  const value = String(raw).trim().toLowerCase();
  if (['on', '1', 'true', 'yes'].includes(value)) return true;
  if (['off', '0', 'false', 'no'].includes(value)) return false;
  throw new RangeError('SP_ACCOUNT_ADMIN_WEB must be on or off');
}

/** 本机 Agent 地址允许的主机名。Docker 里分开部署时 127.0.0.1 并不互通（§47.3），首版只支持同宿主机回环。 */
const LOOPBACK_HOSTS = Object.freeze(['127.0.0.1', 'localhost', '[::1]', '::1']);

/**
 * 游戏 → Agent 的本机地址（§47.3）。只允许回环上的 HTTP 根路径，且不得带用户名/密码/query/hash：
 * 这个地址是**启动配置**，浏览器永远不能指定它（§45.1），所以配置错了必须在启动时就说出来，而不是等到
 * 某个玩家点分享时才发现「原来填的是另一个站的域名」。
 * @param {string} value
 */
export function localAgentUrlFrom(value) {
  let url;
  try { url = new URL(String(value)); } catch { throw new RangeError('SP_PORTAL_AGENT_URL must be an absolute URL'); }
  if (url.protocol !== 'http:') throw new RangeError('SP_PORTAL_AGENT_URL must use http on loopback: the Agent is a local process');
  if (!LOOPBACK_HOSTS.includes(url.hostname))
    throw new RangeError('SP_PORTAL_AGENT_URL must point at a loopback address; game and Agent share the host (see §47.3 for containers)');
  if (url.username || url.password || url.search || url.hash)
    throw new RangeError('SP_PORTAL_AGENT_URL must not carry credentials, a query or a fragment');
  if (url.pathname !== '/') throw new RangeError('SP_PORTAL_AGENT_URL must be the root path: the bridge path is fixed');
  return url.href;
}

/**
 * 房间分享的三种模式（§45.1 / §46.3 / §47.3），解析成 createPortalRoomHandler 的那组选项。
 *
 *   off          —— 显式关掉。**不看**其它变量：一个曾经配好的站点把模式改成 off 之后，不该因为它还留着
 *                   旧的密钥而报「配置无效」。
 *   legacy-http  —— 游戏自己带 HMAC 签名直连中央的老路。不写模式时按「HMAC 三项齐不齐」判定，于是旧部署
 *                   升级这个版本以后行为完全不变。
 *   agent        —— 走本机 Agent 的桥接口。这种模式**不需要**中央 URL，也不需要旧 HMAC key：游戏不再
 *                   持有任何能代表本站改写公告/配置/关房的东西（§38.2 凭据分离）。
 *
 * @param {{ portalRoomMode?: string, portalUrl?: string, portalSiteId?: string, portalRoomKey?: string,
 *   portalAgentUrl?: string, portalBridgeToken?: string, siteId?: string, announcementSiteId?: string,
 *   roomAdminToken?: string }} opts
 * @param {Record<string, string | undefined>} env
 */
export function portalRoomOptionsFrom(opts = {}, env = process.env) {
  const siteId = siteIdFrom(opts, env);
  const url = opts.portalUrl ?? env.SP_PORTAL_URL ?? null;
  const key = opts.portalRoomKey ?? env.SP_PORTAL_ROOM_KEY ?? null;
  const agentUrl = opts.portalAgentUrl ?? env.SP_PORTAL_AGENT_URL ?? null;
  const bridgeToken = opts.portalBridgeToken ?? env.SP_PORTAL_BRIDGE_TOKEN ?? null;
  const raw = opts.portalRoomMode ?? env.SP_PORTAL_ROOM_MODE;
  const text = raw == null ? '' : String(raw).trim().toLowerCase();
  if (text && !PORTAL_ROOM_MODES.includes(text))
    throw new RangeError('SP_PORTAL_ROOM_MODE must be off, legacy-http or agent');
  // 「不写模式」时按**分享专用**的那几个变量判定：分享密钥，或者那个只为分享存在的旧站点别名。
  // `SP_PORTAL_URL` 不算信号 —— 它同时是公告 panel 源的基址，把它当信号会让一个只发送公告的站点直接启动
  // 失败（或者更糟：以为自己在分享，其实缺密钥）。
  const legacySignal = key || opts.portalSiteId || env.SP_PORTAL_SITE_ID;
  const mode = text || (legacySignal ? 'legacy-http' : 'off');
  if (mode === 'off') return { mode, url: null, siteId: null, key: null, agentUrl: null, bridgeToken: null };
  if (mode === 'legacy-http') {
    if (!url || !siteId || !key || !/^[a-f0-9]{64}$/.test(key))
      throw new RangeError('legacy-http share mode requires SP_PORTAL_URL, SP_SITE_ID and a 64-hex SP_PORTAL_ROOM_KEY');
    let base;
    try { base = new URL(url); } catch { throw new RangeError('SP_PORTAL_URL must be an absolute URL'); }
    if (base.username || base.password || base.search || base.hash)
      throw new RangeError('SP_PORTAL_URL must not carry credentials, a query or a fragment');
    if (base.protocol !== 'https:' && !(base.protocol === 'http:' && LOOPBACK_HOSTS.includes(base.hostname)))
      throw new RangeError('SP_PORTAL_URL must use HTTPS (HTTP allowed on loopback only)');
    return { mode, url, siteId, key, agentUrl: null, bridgeToken: null };
  }
  if (!agentUrl || !bridgeToken)
    throw new RangeError('agent share mode requires SP_PORTAL_AGENT_URL and SP_PORTAL_BRIDGE_TOKEN');
  // 桥接凭据是一把独立凭据（§38.2）：它只能读写在 Agent 手里的分享入口。与游戏自己的管理令牌相同意味着
  // 「拿到分享凭据就等于拿到关房/改配置的资格」，而那正是 agent 模式要避免的事。
  if (!/^[!-~]{32,256}$/.test(bridgeToken))
    throw new RangeError('SP_PORTAL_BRIDGE_TOKEN must be 32..256 non-space ASCII characters');
  const adminToken = opts.roomAdminToken ?? env.SP_ROOM_ADMIN_TOKEN;
  if (adminToken && adminToken === bridgeToken)
    throw new RangeError('SP_PORTAL_BRIDGE_TOKEN must differ from SP_ROOM_ADMIN_TOKEN: separate credentials (see §38.2)');
  return { mode, url: null, siteId, key: null, agentUrl: localAgentUrlFrom(agentUrl), bridgeToken };
}

/** Socket caps that SP_MAX_CONNECTIONS / SP_MAX_CONNECTIONS_PER_ADDR may override (net.js). */
const NET_LIMIT_ENV = [['maxConnections', 'SP_MAX_CONNECTIONS'], ['maxConnectionsPerAddr', 'SP_MAX_CONNECTIONS_PER_ADDR'], ['maxOnline', 'SP_MAX_ONLINE']];
/** Room / match caps that SP_MAX_ROOMS / SP_MAX_ROOMS_PER_ADDR / SP_MAX_MATCHES_PER_ADDR may override (lobby.js). */
const LOBBY_LIMIT_ENV = [['maxRooms', 'SP_MAX_ROOMS'], ['maxRoomsPerAddr', 'SP_MAX_ROOMS_PER_ADDR'], ['maxMatchesPerAddr', 'SP_MAX_MATCHES_PER_ADDR']];

/**
 * One limit out of the environment: an empty or absent value keeps `fallback`; an unusable one warns and keeps it too,
 * because a typo must never silently drop a protection. '0' is meaningful, not junk: on a global cap it rejects
 * everything, on a per-network cap it is unlimited.
 * @param {string | undefined} raw @param {number | null} fallback @param {string} name @param {any} [log]
 * @returns {number | null}
 */
export function parseEnvLimit(raw, fallback, name, log = null) {
  const s = String(raw ?? '').trim();
  if (s === '') return fallback;
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < 0 || n > 1_000_000) {
    log?.warn?.(`[http] ${name}=${s} ignored: a non-negative integer is required, keeping the default`);
    return fallback;
  }
  return n;
}

/** Fills each cap from its SP_MAX_* variable unless an explicit startServer() option already set it. */
function applyEnvLimits(target, table, log = null, env = process.env) {
  for (const [key, envName] of table) {
    if (target[key] != null) continue;
    const v = parseEnvLimit(env[envName], null, envName, log);
    if (v != null) target[key] = v;
  }
}

/**
 * The asset index options out of the startServer() options and the environment, or null for none: `assetIndex: false`
 * or SP_ASSET_INDEX=0 / off / false / no switches it off; `assetIndex: { cacheFile, delayMs }` overrides the defaults.
 * The hashes persist in .cache/asset-hashes.json only for the repository's own public/ (a test's temporary folder keeps
 * them in memory).
 * @param {{ assetIndex?: boolean | { cacheFile?: string | null, delayMs?: number } }} opts
 * @param {string} publicDir
 * @returns {{ cacheFile: string | null, delayMs?: number } | null}
 */
export function assetIndexOptionsFrom(opts, publicDir) {
  if (opts.assetIndex === false) return null;
  const env = String(process.env.SP_ASSET_INDEX ?? '').trim().toLowerCase();
  if (opts.assetIndex == null && ['0', 'off', 'false', 'no'].includes(env)) return null;
  const o = typeof opts.assetIndex === 'object' && opts.assetIndex ? opts.assetIndex : {};
  const own = path.resolve(publicDir) === path.join(ROOT, 'public');
  const cacheFile = o.cacheFile !== undefined ? o.cacheFile : (own ? path.join(ROOT, '.cache', 'asset-hashes.json') : null);
  return { cacheFile, ...(Number.isFinite(o.delayMs) ? { delayMs: o.delayMs } : {}) };
}

/**
 * A fixed alliance key passed to one server instance: four letters or digits, upper-cased, or null for the random
 * code every room gets. `--room-code` (server/index.js) and startServer({ roomCode }) share this parser; a blank value
 * means random. Anything else is refused at boot instead of silently falling back to random — a private server that
 * expects the same key should not start with a different one. There is no environment variable: the value lives only
 * in the process that was started with it, so stopping the server ends it.
 * @param {unknown} v
 * @returns {string | null}
 * @throws {RangeError} a value that is neither blank nor ROOM_CODE_LEN letters or digits
 */
export function parseRoomCode(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const code = s.toUpperCase();
  if (code.length !== ROOM_CODE_LEN || !/^[A-Z0-9]+$/.test(code)) {
    throw new RangeError(`invalid fixed alliance key: use ${ROOM_CODE_LEN} letters or digits (A-Z, 0-9)`);
  }
  return code;
}

/**
 * The official versions this server offers (DESIGN §35.23): the `versions` option, else SP_VERSIONS ('all' or a comma
 * list of registry ids), SP_VERSION_DEFAULT and SP_MAX_VERSION_HOSTS. Nothing set enables every registry id (the lobby
 * switch on; the default version stays act2autochess). SP_VERSIONS or `versions.enabled` narrows that list —
 * SP_VERSIONS=act2autochess is 第二期下半 alone, the switch off. An unknown id is warned about and dropped; nothing left
 * keeps act2autochess alone; a default that is not enabled is warned about and replaced by the first enabled id in
 * registry order. `enabled` comes out in registry order. `maxHosts` caps the version match hosts (server/match/host,
 * kind 'version' — forked on the first match of a version, never at boot): by default one per enabled non-default
 * version, and at least 1 whenever there is one.
 * @param {{ versions?: { enabled?: 'all' | string[], default?: string, maxHosts?: number } }} opts
 * @param {{ warn?: (m: string) => void } | null} [log]
 * @returns {{ enabled: string[], default: string, maxHosts: number }}
 */
export function versionsFrom(opts, log = null) {
  const o = opts.versions && typeof opts.versions === 'object' ? opts.versions : {};
  const envList = String(process.env.SP_VERSIONS ?? '').trim();
  /** @type {unknown} */
  let wanted = o.enabled ?? (envList === '' ? null : (envList.toLowerCase() === 'all' ? 'all' : envList.split(',')));
  // Nothing set: every official version (registry order). A set list, including one id, narrows it.
  if (wanted == null) wanted = 'all';
  let ids;
  if (wanted === 'all') ids = VERSIONS.map((v) => v.id);
  else {
    const list = Array.isArray(wanted) ? wanted : [wanted];
    ids = [];
    for (const raw of list) {
      const id = String(raw ?? '').trim();
      if (id === '') continue;
      if (!versionById(id)) log?.warn?.(`[versions] unknown version "${id}" ignored (shared/versions.js lists ${VERSIONS.map((v) => v.id).join(', ')})`);
      else if (!ids.includes(id)) ids.push(id);
    }
  }
  if (!ids.length) {
    log?.warn?.(`[versions] no known version enabled, keeping ${DEFAULT_VERSION}`);
    ids = [DEFAULT_VERSION];
  }
  const enabled = VERSIONS.map((v) => v.id).filter((id) => ids.includes(id));
  const envDefault = String(process.env.SP_VERSION_DEFAULT ?? '').trim();
  const want = o.default != null ? String(o.default).trim() : (envDefault || null);
  let def = want ?? (enabled.includes(DEFAULT_VERSION) ? DEFAULT_VERSION : enabled[0]);
  if (!enabled.includes(def)) {
    log?.warn?.(`[versions] default version "${def}" is not enabled, using ${enabled[0]}`);
    def = enabled[0];
  }
  const nonDefault = enabled.filter((id) => id !== DEFAULT_VERSION).length;
  let maxHosts = Number.isSafeInteger(o.maxHosts) && /** @type {number} */ (o.maxHosts) >= 0 ? /** @type {number} */ (o.maxHosts)
    : parseEnvLimit(process.env.SP_MAX_VERSION_HOSTS, nonDefault, 'SP_MAX_VERSION_HOSTS', log) ?? nonDefault;
  if (nonDefault > 0 && maxHosts < 1) {
    log?.warn?.(`[versions] maxHosts ${maxHosts} raised to 1: ${nonDefault} non-default version(s) need a match host`);
    maxHosts = 1;
  }
  return { enabled, default: def, maxHosts };
}

/** TRUST_PROXY env → net.js trustProxy ('auto' unless explicitly on/off). @param {string | undefined} v */
/**
 * 取自 xinhai-ai/Stronghold-Protocol（同许可证）：静态层只认「原样拼在 /assets/ 前的基址」—— 取走尾斜杠，
 * 非 http(s)/根路径的值当作未配置（返回空串）。与 server/index.js 的 CDN 分发、shared/cdn.js 的拼址保持一致。
 * @param {unknown} v
 * @returns {string}
 */
export function parseAssetCdn(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (!/^(https?:\/\/|\/)/i.test(s)) return '';
  return s.replace(/\/+$/, '');
}

export function parseTrustProxy(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'on', 'always'].includes(s)) return true;
  if (['0', 'false', 'no', 'off', 'never'].includes(s)) return false;
  return 'auto';
}

/** The console logger (`quiet` → silent; debug lines only with DEBUG set). */
export function makeLogger(quiet) {
  if (quiet) return noopLog;
  return {
    info: (...a) => console.log(...a),
    warn: (...a) => console.warn(...a),
    error: (...a) => console.error(...a),
    debug: process.env.DEBUG ? (...a) => console.debug(...a) : () => {},
  };
}
