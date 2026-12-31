// server/index.js — process entry & boot (DESIGN §1, §2). Plain node:http + ws, no framework: startServer() below
// wires the modules under server/http/, in this order —
//
//   http/config.js     ROOT, the served directories, the environment (PORT 3000, HOST '::' dual-stack, TRUST_PROXY auto, DEBUG),
//                      which startServer() options go to net.js / lobby.js, the console logger, the official versions
//                      this server offers (SP_VERSIONS / SP_VERSION_DEFAULT / SP_MAX_VERSION_HOSTS — versions.js below)
//   versions.js        the official versions (DESIGN §35.23, M1): each enabled one's cs, data, manifest
//                      (/cs/<cs16>/index.json) and data directory (/data/versions/<slug>/); their matches run in match
//                      hosts of their own (match/host/, kind 'version') — the pool exists when another version is
//                      enabled (the default: all four) and forks a process on the first match of one, never at boot;
//                      none when only 第二期下半 is enabled
//   http/websocket.js  session wiring (SessionRegistry → Lobby → Network) and the WebSocket at /ws (maxPayload 64 KB;
//                      refused at upgrade with 404 / 429 per network / 503; SP_WS_COMPRESSION, this fork's bounded
//                      permessage-deflate, 'on' default)
//   http/static.js     the static mounts (/ → public/, /data/, /shared/, /sim/ `.js` only), the /data.js browser
//                      (/plugins/index.json — the registry is plugins/registry.js), the vanilla content set's manifest
//                      (/cs/<cs16>/index.json — plugins/identity.js: the content hash `cs`, DESIGN §32), the visual sets
//                      of cosmetic plugins (/vs/<vs16>/…, plugins/visualSet.js) and their files (/p/<id>/<hash8>/…),
//                      the content sets of gameplay plugins (/cs/<cs16>/…, plugins/contentSets.js — DESIGN §32.6; the
//                      server owner's plugins/config.json: plugins/policy.js; a room's plugins: plugins/roomSets.js; its
//                      match then runs in that set's worker: match/host/)
//                      this fork's release/CDN asset layer (/_v/<tag>/ URLs, the per-file art manifest of
//                      tools/r2-sync.mjs, /data/resource-manifest.json for the offline preload, URL rewriting + CORS)
//   http/media.js      /media/bgm/act1 → public/assets/audio/bgm/act1.mp3 (audio addressed without its extension)
//   http/files.js      one file → response: MIME, gzip + memory cache, ETag / Last-Modified / 304, Cache-Control, ranges
//   assetVersion.js    the served release tag (/healthz `build`, public/js/ui/buildGuard.js)
//   http/buildTag.js   the build tag of the served browser runtime (/healthz `build`, public/js/ui/buildGuard.js)
//   http/routes.js     the request listener: security headers, 414 / 400 / 405, GET /healthz → JSON status (this fork:
//                      worker / memory / static-cache / socket-buffer / wire / persist diagnostics),
//                      the plugin studio (/studio/, studio/index.js —
//                      this machine and the local network only),
//                      GET /api/ping, GET /api/online (the public online-player count), GET /api/rooms/<code>/status
//                      (rate-limited, roomStatus.js), GET /api/announcement, else static
//   http/traffic.js    the traffic counters: bytes sent per category (assets / audio / code / data) and on the
//                      WebSocket, since the start (GET /healthz?traffic=1)
//   http/common.js     what every answer shares: security headers, URL split, error page, JSON replies, bare 400
//   http/boot.js       a pending update package first (update.js: old files deleted, the install verified against
//                      MANIFEST.json), banner (Local / LAN / tunnel URLs), port-in-use hint, graceful shutdown on SIGINT /
//                      SIGTERM
//
// This fork's extra wiring in startServer():
//   * SimulationPool (server/workers/pool.js): bot rehearsal, normal / 联防 headless runs and SP_VERIFY=all
//     verifications run in worker threads (SP_WORKERS etc.; 0 disables). The pool is created here and closed on close().
//   * RoomWorkerPool (server/workers/roomPool.js): opt-in room lanes (SP_ROOM_WORKERS 1..N, default 0; must not exceed
//     SP_WORKERS) — each room's simulation tasks are pinned to one lane's own queue instead of the shared one.
//   * Persister / FileStateStore (server/persist.js, server/stateFile.js): SP_STATE_FILE (default .state/server-<PORT>:
//     `.state/server-<PORT>/` sharded directory layout, `off` disables) keeps sessions, rooms and running matches across
//     restarts; restored before listening, final write on graceful shutdown. It must not sit in a public directory.
//   * Announcement reader (server/announcement.js): probe-managed announcement file by default (http/config.js);
//     SP_ANNOUNCEMENT_SOURCE=file explicitly selects SP_ANNOUNCEMENT_FILE → GET /api/announcement.
//   * Assets CDN (SP_ASSETS_CDN + .assets-manifest.json / .assets-cdn-version / CDN /_v/latest): static.js rewrites
//     art URLs to the CDN; /healthz reports the resolved release.
//   * Lobby: 同盟匹配 (matchmaking.js), the room status projection (roomStatus.js) and the persistence checkpoints
//     (lobby.onCheckpoint) live in server/lobby.js.
//
// Programmatic use (tests): `const srv = await startServer({ port: 0, quiet: true }); … await srv.close();`
// The server only auto-listens when this file is the process entry point.

import { LOBBY_DEFAULTS } from './lobby.js';
import { within } from './pathSafety.js';
import { initializeModeration } from './moderation/nickname.js';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { getData, loadData } from './data.js';
import { ROOT, listenAddress, bindCandidates, serveDirs, makeLogger, parseTrustProxy, parseAssetCdn, announcementOptionsFrom, roomAdminTokenFrom, accountAdminTokenFrom, accountAdminWebFrom, lobbyOptionsFrom, portalRoomOptionsFrom, siteIdFrom, versionsFrom, parseRoomCode } from './http/config.js';
import { WS_MAX_PAYLOAD, createSessionStack, attachWebSocket, parseWsOrigins } from './http/websocket.js';
import { getBotStrategy } from './match/botStrategies.js';
import { noteLlmIgnored, releaseIgnoresExternalAi, validateExternalConfig } from './match/llmGate.js';
import { siteCsp } from './http/csp.js';
import { DATA_SHIM_JS, createStaticHandler } from './http/static.js';
import { parseResourceTiers } from './resources.js';
import { createPluginRegistry } from './plugins/registry.js';
import { computeVanillaContent } from './plugins/identity.js';
import { createVisualSets } from './plugins/visualSet.js';
import { createContentSets } from './plugins/contentSets.js';
import { createPluginPolicy } from './plugins/policy.js';
import { createRoomSets } from './plugins/roomSets.js';
import { createMatchHosts } from './match/host/index.js';
import { createVersionSets } from './versions.js';
import { VERSIONS, versionById } from '../shared/versions.js';
import { t } from '../shared/i18n.js';
import { createTrustedRuntime } from './plugins/trustedRuntime.js';
import { trustedHostAllowed } from './plugins/trusted.js';
import { createStudio } from './studio/index.js';
import { MIME, COMPRESSIBLE, acceptsGzip, pickEncoding, parseRange } from './http/files.js';
import { BUILD_INPUTS, computeBuildTag, buildTag, resetBuildTag } from './http/buildTag.js';
import { createRequestHandler } from './http/routes.js';
import { publicApiLimitsFrom, apiMainlandOnlyFrom } from './http/publicApiLimit.js';
import { createIpBanStore } from './http/ipBans.js';
import { wsUpgradeLimitsFrom } from './http/wsUpgradeLimit.js';
import { createTrafficCounter } from './http/traffic.js';
import { answerClientError } from './http/common.js';
import { createEventLoopMonitor } from './health/eventLoop.js';
import { lanUrls, displayHost, isProcessEntry, runMain } from './http/boot.js';
import { Persister, restoreServerForBoot } from './persist.js';
import { FileStateStore } from './stateFile.js';
import { createRedisStore } from './redisState.js';
import { createStatusLimiter } from './roomStatus.js';
import { accountAvatarPath, createAccountStore, ACCOUNT_COOKIE } from './accounts.js';
import { createAccountDataStore } from './accountData.js';
import { createFriendStore } from './friends.js';
import { readCookie } from './http/account.js';
import { createAnnouncementReader } from './announcement.js';
import { createAnnouncementAdmin } from './announcementAdmin.js';
import { ChatLog } from './chatLog.js';
import { readAssetsCdnVersionFile, readAssetsManifestFile, VERSION_PREFIX } from './assetVersion.js';
import { SimulationPool, workerSettings } from './workers/pool.js';
import { RoomWorkerPool } from './workers/roomPool.js';
import { MatchWorkerPool } from './workers/matchPool.js';
import { assetCdnSettings, resolveAssetsCdnVersion } from '../shared/assetCdn.js';
import { parseResourcePackRoutes } from '../shared/resourcePackRoutes.js';
import { listenRoomAdmin, loadRoomConfigDocument } from './roomAdmin.js';
import { listenAccountAdmin, createAccountAudit } from './accountAdmin.js';
import { createAccountAdminWeb } from './accountAdminWeb.js';
import { saveRoomConfigDocument } from './roomConfig.js';
import { openCountryLookup, parseGeoipMode } from './geoip.js';
import { createNetBlock } from './netBlock.js';
import { parseIpSessionScope } from './foreignSessions.js';
import { cleanupRuntime } from './runtimeCleanup.js';

// The public API of this module (tests and tools import it from here); the code lives in ./http/.
export {
  ROOT, WS_MAX_PAYLOAD, DATA_SHIM_JS, MIME, COMPRESSIBLE, BUILD_INPUTS, computeBuildTag, buildTag, resetBuildTag,
  acceptsGzip, pickEncoding, parseRange, createStaticHandler, createTrafficCounter, lanUrls, parseTrustProxy, VERSION_PREFIX,
};

/**
 * Build and start the HTTP + WebSocket server.
 * @param {{
 *   port?: number, host?: string, quiet?: boolean, log?: object, wsCompression?: boolean | string,
 *   publicDir?: string, dataDir?: string, sharedDir?: string, packsDir?: string, pluginsDir?: string,
 *   announcementSource?: 'agent' | 'panel' | 'file', announcementAgentFile?: string, announcementFile?: string, announcementUrl?: string, announcementPollMs?: number,
 *   announcementSiteId?: string, announcementPortalUrl?: string,
 *   chatEnabled?: boolean, chatLogDir?: string, chatLogCompressAfterDays?: number, chatLogRetentionDays?: number,
 *   MatchClass?: Function, seedFn?: () => number,
 *   lobbyGraceMs?: number, reconnectWindowMs?: number, heartbeatMs?: number, helloTimeoutMs?: number,
 *   ratePerSec?: number, rateBurst?: number, maxConnections?: number, maxRooms?: number,
 *   maxConnectionsPerAddr?: number, maxRoomsPerAddr?: number, maxMatchesPerAddr?: number, resyncMinGapMs?: number,
 *   heavyPerSec?: number, heavyBurst?: number, trustProxy?: 'auto' | boolean, soloReconnectWindowMs?: number,
 *   workers?: number, roomWorkers?: number, workerQueue?: number, workerTimeoutMs?: number,
 *   workerPool?: SimulationPool | import('./workers/roomPool.js').RoomWorkerPool | null,
 *   roomAdminToken?: string, roomAdminPort?: number, roomAdminStateFile?: string, allowBots?: boolean, roomCreateBurst?: number, roomCreateRefillMs?: number,
 *   accounts?: boolean, accountFile?: string | null, accountAdminToken?: string, accountAdminPort?: number, accountAuditFile?: string,
 *   accountAdminWeb?: boolean,
 *   matchStartBurst?: number, matchStartRefillMs?: number,
 *   geoLiteCountryFile?: string, geoipMode?: 'country' | 'cn-only', countryLookup?: (ip: string) => string | null, maxBots?: number, maxForeignBots?: number, limitForeignSessions?: boolean, allowForeignConnections?: boolean, maxForeignSessionsPerIp?: number, ipSessionScope?: 'all' | 'foreign',
 *   assetsCdn?: string, assetsCdnVersion?: string, assetsVersionFile?: string, assetsManifestFile?: string,
 *   stateFile?: string | null, store?: object | null, resume?: boolean, saveMs?: number,
 *   versionVoteMs?: number, versionRetryMs?: number,
 *   roomCode?: string | null,
 *   studio?: boolean,
 *   matchHost?: object, versions?: { enabled?: 'all' | string[], default?: string, maxHosts?: number },
 * }} [opts]
 *   studio: the plugin studio at /studio/ (default on for this machine and the local network — SP_STUDIO=local|off;
 *   false: none);
 *   accounts: false starts the server without the QQ account service; accountFile names its JSON file (SP_ACCOUNT_FILE);
 *   accountAdminToken (SP_ACCOUNT_ADMIN_TOKEN) turns on the loopback account-admin listener (server/accountAdmin.js)
 *   on accountAdminPort (SP_ACCOUNT_ADMIN_PORT, default 3002), its audit log in accountAuditFile
 *   (SP_ACCOUNT_AUDIT_FILE); none of them with a token means no listener at all;
 *   accountAdminWeb (SP_ACCOUNT_ADMIN_WEB=on) adds the browser console at /admin (server/accountAdminWeb.js) for hosts
 *   without a shell: same token, same routes, same audit file; off by default;
 *   matchHost: options of the match hosts (server/match/host/index.js — watchdogMs, matchOptions …; tests) — the
 *   version hosts' too; versions: the official versions this server offers (http/config.js versionsFrom; DESIGN §35.23);
 *   versionVoteMs / versionRetryMs: the version vote's answer window and the guard after a declined or expired vote (tests;
 *   server/lobby.js header "Official versions");
 *   roomCode: a fixed alliance key for every new room (--room-code; four letters or digits — config.js parseRoomCode)
 * @returns {Promise<{ port: number, host: string, url: string, server: http.Server, wss: import('ws').WebSocketServer,
 *                     lobby: import('./lobby.js').Lobby, network: import('./net.js').Network,
 *                     registry: import('./net.js').SessionRegistry, packs: ReturnType<typeof createPluginRegistry>,
 *                     workerPool: SimulationPool | import('./workers/roomPool.js').RoomWorkerPool | null, store: object | null, persister: Persister | null, chatLog: ChatLog,
 *                     content: import('./plugins/identity.js').VanillaContent, visual: ReturnType<typeof createVisualSets>,
 *                     contents: ReturnType<typeof createContentSets>, hosts: ReturnType<typeof createMatchHosts>,
 *                     traffic: ReturnType<typeof createTrafficCounter>,
 *                     studio: ReturnType<typeof createStudio> | null,
 *                     versions: ReturnType<typeof createVersionSets>, versionHosts: ReturnType<typeof createMatchHosts> | null,
 *                     eventLoop: ReturnType<typeof createEventLoopMonitor> | null,
 *                     roomAdminUrl?: string | null, accountAdminUrl?: string | null, accountAdminWebUrl?: string | null,
 *                     close: () => Promise<void> }>}
 */
export async function startServer(opts = {}) {
  const publicApiLimits = publicApiLimitsFrom(opts.publicApiLimits);
  const wsUpgradeLimits = wsUpgradeLimitsFrom(opts.wsUpgradeLimits);
  const apiMainlandOnly = apiMainlandOnlyFrom(opts.httpApiMainlandOnly ?? process.env.SP_HTTP_API_CN_ONLY);
  initializeModeration();
  const { port, host } = listenAddress(opts);
  const ipSessionScope = parseIpSessionScope(opts.ipSessionScope ?? process.env.SP_IP_SESSION_SCOPE);
  const log = opts.log || makeLogger(!!opts.quiet);
  // A release ignores external-AI settings (one log line) and keeps the built-in bot (§35.66).
  // An unknown strategy id still fails here, before data is loaded or the port is opened.
  if (releaseIgnoresExternalAi()) noteLlmIgnored(log);
  try {
    const strategy = getBotStrategy(process.env.SP_BOT_STRATEGY);
    if (strategy.id === 'external') validateExternalConfig();
  } catch (cause) {
    throw new Error(`Invalid SP_BOT_STRATEGY: ${cause.message}. Unset SP_BOT_STRATEGY to use the original bot (legacy).`, { cause });
  }
  const announcementOptions = announcementOptionsFrom(opts);
  const roomAdminToken = roomAdminTokenFrom(opts);
  // 账号管理（server/accountAdmin.js）：独立的回环监听与独立的凭据，默认不存在。
  const accountAdminToken = accountAdminTokenFrom(opts);
  // 网页管理页（server/accountAdminWeb.js）：给「只有面板、没有 shell」的环境用，默认关闭。
  const accountAdminWebEnabled = accountAdminWebFrom(opts);
  if (accountAdminWebEnabled && !accountAdminToken)
    throw new Error('SP_ACCOUNT_ADMIN_WEB=on 需要同时设置 SP_ACCOUNT_ADMIN_TOKEN（网页登录用的就是它）');
  // 分享模式与它的本机凭据（§47.3）。放在启动时校验：填错一个字节不该等到某个玩家点分享才暴露。
  const portalRoom = portalRoomOptionsFrom(opts);
  const siteId = siteIdFrom(opts);
  const { publicDir, dataDir, sharedDir, packsDir, pluginsDir } = serveDirs(opts);
  const ipBanFile = path.resolve(opts.ipBanFile ?? process.env.SP_HTTP_BAN_FILE ?? path.join(ROOT, '.state', 'http-ip-bans.jsonl'));
  for (const root of [publicDir, dataDir, sharedDir, packsDir]) {
    if (within(root, ipBanFile)) throw new Error('SP_HTTP_BAN_FILE cannot be in a public static directory');
  }
  const ipBans = createIpBanStore({ file: ipBanFile, log });
  const simDir = path.join(ROOT, 'server', 'sim');
  const lobbyOptions = lobbyOptionsFrom(opts);
  const geoLiteFile = opts.geoLiteCountryFile ?? process.env.SP_GEOLITE_COUNTRY_DB;
  const geoipMode = parseGeoipMode(opts.geoipMode ?? process.env.SP_GEOIP_MODE);
  const netBlockMode = opts.netBlockMode ?? process.env.SP_NET_BLOCK;
  let countryLookup = opts.countryLookup ?? null;
  if (countryLookup !== null && typeof countryLookup !== 'function') throw new TypeError('countryLookup must be a function');
  if (!countryLookup && geoLiteFile) {
    const file = path.resolve(geoLiteFile);
    for (const root of [publicDir, dataDir, sharedDir, packsDir]) {
      if (within(root, file))
        throw new Error('SP_GEOLITE_COUNTRY_DB cannot be in a public static directory');
    }
    countryLookup = await openCountryLookup(file, { mode: geoipMode });
    log.info(`[geoip] country database loaded in ${geoipMode} mode`);
    if (geoipMode === 'cn-only') log.warn('[geoip] mainland-only IPv4 mode: unmatched IPv6 addresses remain unknown and are not restricted as foreign');
  }
  // 明确名单（server/netBlock.js）：默认开启，只有逐条 IP（ASN/国家两层 2026-10-27 按用户要求移除，见该文件开头）；
  // 要彻底关掉用 SP_NET_BLOCK=off。
  const netBlock = createNetBlock({ mode: netBlockMode, log });
  // API-only default: use the bundled global database without enabling/changing gameplay GeoIP gates.
  let apiCountryLookup = countryLookup;
  if (apiMainlandOnly && !apiCountryLookup) {
    try { apiCountryLookup = await openCountryLookup(path.join(ROOT, 'geoip', 'GeoLite2-Country.mmdb')); }
    catch (error) { log.error('[http] API mainland-only database unavailable; public API requests will return 503', error); }
  }
  log.info(`[http] API mainland-only: ${apiMainlandOnly ? (apiCountryLookup ? 'on' : 'database unavailable') : 'off'}; permanent ban after ${publicApiLimits.banThreshold} requests/${publicApiLimits.banWindowMs}ms`);
  log.info(`[ws] upgrade ban: after ${wsUpgradeLimits.threshold} attempts/${wsUpgradeLimits.windowMs}ms, ban for ${wsUpgradeLimits.banMs}ms`);
  log.info(`[bots] total AI population limit: ${lobbyOptions.maxBots}`);
  if (countryLookup) log.info(`[geoip] foreign AI population limit enabled: ${lobbyOptions.maxForeignBots}`);
  else log.warn('[geoip] no country database configured; foreign AI limit is disabled, total AI limit remains active');
  const roomAdminStateFile = path.resolve(opts.roomAdminStateFile ?? process.env.SP_ROOM_ADMIN_STATE_FILE ?? path.join(ROOT, '.state', 'room-admin.json'));
  for (const root of [publicDir, dataDir, sharedDir, packsDir]) {
    if (within(root, roomAdminStateFile))
      throw new Error('SP_ROOM_ADMIN_STATE_FILE 不能位于公开静态目录');
  }
  // 账号管理监听（server/accountAdmin.js）：独立的端口与审计日志，只在设置了凭据时才存在。
  const accountAdminPort = Number(opts.accountAdminPort ?? process.env.SP_ACCOUNT_ADMIN_PORT ?? 3002);
  if (!Number.isInteger(accountAdminPort) || accountAdminPort < 0 || accountAdminPort > 65535)
    throw new RangeError('SP_ACCOUNT_ADMIN_PORT must be 0..65535');
  const accountAuditFile = path.resolve(opts.accountAuditFile ?? process.env.SP_ACCOUNT_AUDIT_FILE
    ?? path.join(ROOT, '.state', 'account-admin.jsonl'));
  for (const root of [publicDir, dataDir, sharedDir, packsDir]) {
    if (within(root, accountAuditFile)) throw new Error('SP_ACCOUNT_AUDIT_FILE 不能位于公开静态目录');
  }
  let roomConfig = null;
  if (roomAdminToken) {
    try { roomConfig = await loadRoomConfigDocument(roomAdminStateFile); }
    catch (error) { log.error('[room-admin] saved room limit unavailable; using startup configuration', error); }
    // v1 → v2 迁移（§43.2）：读出来就按第 1 版落成 v2。不这么做的话，旧文件会一直停在「被兼容读取」的
    // 状态 —— 每次启动都读一遍旧格式，而第一次改动才写新格式，中间任何一个只读的排查都得自己换算。
    if (roomConfig?.migrated) {
      try { await saveRoomConfigDocument(roomAdminStateFile, roomConfig); }
      catch (error) { log.error('[room-admin] room config migration to v2 failed; the old file stays readable', error); }
    }
  }
  const savedRoomConfig = roomConfig?.values ?? null;
  lobbyOptions.maxRooms = opts.maxRooms ?? savedRoomConfig?.maxRooms ?? lobbyOptions.maxRooms ?? LOBBY_DEFAULTS.maxRooms;
  if (opts.allowBots == null && typeof savedRoomConfig?.allowBots === 'boolean') lobbyOptions.allowBots = savedRoomConfig.allowBots;
  if (opts.limitForeignSessions == null && typeof savedRoomConfig?.limitForeignSessions === 'boolean')
    lobbyOptions.limitForeignSessions = savedRoomConfig.limitForeignSessions;
  if (opts.allowForeignConnections == null && typeof savedRoomConfig?.allowForeignConnections === 'boolean')
    lobbyOptions.allowForeignConnections = savedRoomConfig.allowForeignConnections;
  if (opts.maxForeignSessionsPerIp == null && Number.isSafeInteger(savedRoomConfig?.maxForeignSessionsPerIp))
    lobbyOptions.maxForeignSessionsPerIp = savedRoomConfig.maxForeignSessionsPerIp;
  log.info(`[sessions] ${ipSessionScope} IP limit: ${lobbyOptions.limitForeignSessions ? lobbyOptions.maxForeignSessionsPerIp : 'off'}, GeoIP ${countryLookup ? 'ready' : 'unavailable'}`);
  if (lobbyOptions.limitForeignSessions && ipSessionScope === 'foreign' && !countryLookup)
    log.warn('[sessions] foreign scope needs a GeoIP country database; session quota is inactive until configured');
  log.info(`[connections] foreign access: ${lobbyOptions.allowForeignConnections ? 'allowed' : 'blocked when GeoIP identifies a foreign source'}`);
  // 分享模式的启动自述：排障的第一件事就是「这个站点是哪种模式、往哪里发」，而这两件事都只来自启动配置。
  log.info(`[portal] site ${siteId ?? 'unset'} · room share ${portalRoom.mode}` +
    (portalRoom.mode === 'agent' ? ` via ${portalRoom.agentUrl}` : portalRoom.mode === 'legacy-http' ? ` to ${new URL('/api/rooms/from-game', portalRoom.url).origin}` : ''));
  const chatLog = new ChatLog({ dir: opts.chatLogDir ?? process.env.SP_CHAT_LOG_DIR,
    compressAfterDays: opts.chatLogCompressAfterDays ?? process.env.SP_CHAT_LOG_COMPRESS_AFTER_DAYS,
    retentionDays: opts.chatLogRetentionDays ?? process.env.SP_CHAT_LOG_RETENTION_DAYS,
    publicDirs: [publicDir, dataDir, sharedDir, packsDir], log });

  // The process-wide singleton serves the default data dir; a custom dir (tests) gets its own copy.
  const data = opts.dataDir ? loadData(dataDir, { log }) : getData({ dir: dataDir, log });
  // The shared CPU pool is owned by startServer (opts.workerPool injects one, tests share it); 0 threads disable it.
  const workerConfig = workerSettings();
  for (const [option, key] of [['workers', 'size'], ['workerQueue', 'maxQueue'], ['workerTimeoutMs', 'timeoutMs']]) {
    if (opts[option] != null) workerConfig[key] = opts[option];
  }
  const ownsWorkerPool = opts.workerPool === undefined;
  if (!Number.isInteger(workerConfig.size) || workerConfig.size < 0 || workerConfig.size > 32) {
    throw new RangeError('workers must be 0..32');
  }
  // Opt-in room lanes (server/workers/roomPool.js): SP_ROOM_WORKERS / opts.roomWorkers, 0 keeps the plain shared pool.
  const rawRoomWorkers = opts.roomWorkers ?? process.env.SP_ROOM_WORKERS;
  const roomWorkers = rawRoomWorkers == null || String(rawRoomWorkers).trim() === '' ? 0 : Number(rawRoomWorkers);
  if (!Number.isInteger(roomWorkers) || roomWorkers < 0 || roomWorkers > 32) throw new RangeError('roomWorkers must be 0..32');
  if (roomWorkers > workerConfig.size) throw new RangeError('roomWorkers cannot exceed workers');
  const workerPool = ownsWorkerPool ? (workerConfig.size > 0
    ? (roomWorkers > 0
      ? new RoomWorkerPool({ data, lanes: roomWorkers, totalWorkers: workerConfig.size,
        maxQueue: workerConfig.maxQueue, timeoutMs: workerConfig.timeoutMs })
      : new SimulationPool({ data, ...workerConfig }))
    : null) : opts.workerPool;
  // the vanilla content hash `cs` (DESIGN §32): the bytes of the served sim, shared code and game data, read once now —
  // like the data the matches use and the build tag below
  const content = computeVanillaContent({ simDir, sharedDir, dataDir, shim: DATA_SHIM_JS, log });
  log.info(`[content] vanilla ${content.cs.slice(0, 16)} (${Object.keys(content.simFiles).length} code files, ${Object.keys(content.data).length} data files)`);
  // language packs and plugins (docs/PACKS.md, docs/PLUGINS.md): scanned now — the start log names them — and again
  // whenever their folders change
  const scriptMode = process.env.SP_PLUGIN_SCRIPTS;
  // 生产侧插件/语言包扫描在后台线程里做（服务器/workers/pluginScan.js，取自 xinhai）；首次扫描在这里等一次，
  // 之后所有同步 refresh() 都读快照并在过期时触发后台重扫。
  const packs = createPluginRegistry({ publicDir, dataDir, packsDir, pluginsDir }, { log, scriptHost:host, scriptMode, background: true });
  try { await packs.refreshAsync(true); } catch (e) { log.warn?.(`[packs] 首次后台扫描失败：${e?.message || e}`); }
  packs.refresh(true);
  // the visual sets of the cosmetic plugins (DESIGN §32 P1a): what a room's host switches on, served at /vs/ and /p/
  const visual = createVisualSets({ registry: packs, log });
  // the server owner's policy (plugins/config.json), the content sets of the gameplay plugins (served at /cs/<cs16>/…),
  // what a room's plugins make of both, and the match hosts a room with gameplay plugins plays in (DESIGN §32.6)
  const policy = createPluginPolicy({ pluginsDir, log });
  const contents = createContentSets({ registry: packs, vanillaData: data, log, maxSets: () => policy.get().maxSets });
  const roomSets = createRoomSets({ registry: packs, visual, contents, policy });
  // a child process per content set; SP_MATCH_HOST=worker asks for a worker thread instead (match/host/index.js header:
  // an out-of-memory abort in a worker thread ends the whole server)
  const transport = String(process.env.SP_MATCH_HOST || '').trim().toLowerCase() === 'worker' ? 'worker' : 'process';
  const hosts = createMatchHosts({ contents, log, options: { transport, maxWorkers: Math.max(1, policy.get().maxSets), ...(opts.matchHost || {}) } });
  // 对局线程池（server/workers/matchPool.js，取自 xinhai）：SP_MATCH_WORKERS / opts.matchWorkers，默认 0 —— 0 时对局
  // 仍全部在主线程，行为与以前完全一致；>0 时无插件的对局整局跑在 lane 线程里（含计时器、AI、状态），主线程只转发帧。
  const rawMatchWorkers = opts.matchWorkers ?? process.env.SP_MATCH_WORKERS;
  const matchWorkers = rawMatchWorkers == null || String(rawMatchWorkers).trim() === '' ? 0 : Number(rawMatchWorkers);
  if (!Number.isInteger(matchWorkers) || matchWorkers < 0 || matchWorkers > 32) throw new RangeError('matchWorkers must be 0..32');
  const matchWorkerPool = matchWorkers > 0 ? new MatchWorkerPool({ data, lanes: matchWorkers, log }) : null;
  // the official versions (DESIGN §35.23, M1): which ones (the option, else SP_VERSIONS …), their content, and — only
  // when one beyond 第二期下半 is enabled — the match hosts their rooms play in (counted apart from the plugin hosts)
  const versionCfg = versionsFrom(opts, log);
  const versions = createVersionSets({ enabled: versionCfg.enabled, defaultId: versionCfg.default, dataDir, vanilla: content, defaultData: data, log });
  // (the test options of matchHost apply to both pools, but never the version pool's kind or its own SP_MAX_VERSION_HOSTS)
  const versionHosts = versions.nonDefault.length
    ? createMatchHosts({ contents: versions, log, options: { transport, ...(opts.matchHost || {}), kind: 'version', maxWorkers: Math.max(1, versionCfg.maxHosts) } })
    : null;
  log.info(`[versions] enabled: ${versions.ids.map((id) => `${id} (${t(/** @type {any} */ (versionById(id)).label)}${id === versions.defaultId ? ', default' : ''})`).join(', ')}`);
  // 上游把「每房间的模拟池」叫 simPool（server/workers/roomPool.js 的工厂在上游才有）：本分支的池就是 workerPool
  // （SimulationPool，或开了 SP_ROOM_WORKERS 的 RoomWorkerPool），两个名字指向同一个实例，lobby 两处都能取到。
  const simPool = workerPool;
  const { registry, lobby, network } = createSessionStack({ ...opts, ...lobbyOptions, ipSessionScope, countryLookup, workerPool, matchWorkerPool, simPool, netBlock },
    { data, log, chatLog, content, plugins: roomSets, hosts, versions, versionHosts });
  // 一条对局线程挂了：让 lobby 把它手上的对局结束掉（房间回大厅），而不是留一个不会应答的对局
  if (matchWorkerPool) matchWorkerPool.onLaneFailure = (error, lost) => lobby.handleLaneFailure(error, lost);
  // Main-thread event-loop delay sampling (server/health/eventLoop.js): opt-in with SP_LOOP_SAMPLE=1, no worker pool involved, and a
  // LOCAL log line per window (`[loop] p50=… p95=… p99=… max=… cpu=… mem=… rooms=… humans=… phase=…`) — deliberately not
  // part of /healthz. This is what tells an operator whether a stall is the rehearsal / battle slice or something else.
  const eventLoop = createEventLoopMonitor({
    log,
    windowMs: opts.loopSample?.windowMs,
    counts: () => {
      const s = lobby.stats();
      const phases = new Set();
      let rehearsals = 0;
      for (const room of lobby.rooms.values()) {
        if (room.match?.phase) phases.add(room.match.phase);
        rehearsals += room.match?._rehearsalTasks?.size || 0;
      }
      return { rooms: s.rooms, matches: s.matches, humans: s.humans, spectators: s.spectators,
        phase: [...phases].sort().join('+') || 'idle', rehearsals };
    },
  });
  // the plugin studio (DESIGN §32.9): its page and API for this machine and the local network; it watches plugins/ only
  // once it is used (hot reload), and rooms whose host is the author or alone follow a plugin's changes by themselves
  const studio = opts.studio === false ? null : createStudio({ publicDir, pluginsDir, dataDir, registry: packs, lobby, sessions: registry, log, fetch: opts.fetch });
  const trustedRuntime = await createTrustedRuntime({registry:packs,log});
  lobby.trustedRuntime = trustedRuntime;
  // The tag is per process (see buildTag): read the browser runtime once, here, not on every /healthz.
  resetBuildTag();
  buildTag(ROOT, { servedVersionDirs: versions.servedDirs() });
  const release = (extra = {}) => cleanupRuntime({ lobby, network, chatLog, workerPool, ownsWorkerPool, matchWorkerPool, log, ...extra });

  // The per-file art manifest (`.assets-manifest.json`, shipped by tools/r2-sync.mjs and committed
  // with the release) supersedes the release-tag lookup: with it, art URLs carry a per-file `?v=`
  // query and no version is needed. Without it the legacy chain applies — the repo's
  // `.assets-cdn-version` (travels with `git pull`), then the CDN's own `/_v/latest` publication —
  // and a CDN without either simply stays unversioned.
  const cdnBase = opts.assetsCdn ?? process.env.SP_ASSETS_CDN;
  const assetsManifest = cdnBase ? readAssetsManifestFile(opts.assetsManifestFile) : null;
  let cdnVersion = '';
  if (cdnBase && !assetsManifest) {
    cdnVersion = opts.assetsCdnVersion ?? process.env.SP_ASSETS_CDN_VERSION;
    if (!cdnVersion) {
      cdnVersion = readAssetsCdnVersionFile(opts.assetsVersionFile);
      if (cdnVersion) log.info(`assets CDN ${cdnBase} release ${cdnVersion} (from the version file)`);
      else {
        cdnVersion = await resolveAssetsCdnVersion(cdnBase);
        log.info(cdnVersion ? `assets CDN ${cdnBase} release ${cdnVersion} (from /_v/latest)` : `assets CDN ${cdnBase} publishes no release tag, serving unversioned URLs`);
      }
    }
  }
  const cdn = assetCdnSettings(cdnBase, cdnVersion);
  if (assetsManifest) log.info(`assets CDN ${cdnBase} manifest ${assetsManifest.tag} (${Object.keys(assetsManifest.hashes).length} files, per-file ?v= busting)`);

  // xinhai 的 static.js 只认「原样拼在 /assets/ 前的 CDN 基址」，与其 parseAssetCdn 同一套语义（本分支直接复用）
  // 静态服务与 CDN 由 server/http/static.js（取自 xinhai 分支）负责：它按 cdnBase / dataCdnBase 改写数据与清单里的素材地址，
  // 并在请求时生成 /js/asset-cdn.js（客户端 CDN 模块）。我们自己的 cdn/assetsManifest 只留给 /metrics 与日志。
  // SP_RESOURCE_TIERS=essential publishes only 必备资源 in /data/resource-manifest.json: players can preload, export
  // and import essential files only. Deployment resource packages are independent of this switch (a server with
  // SP_RESOURCE_PACKAGES=on still offers essential.zip/recommend.zip/full.zip from its CDN), so an essential-only
  // server still downloads its 仅必备 package from the CDN. Runtime asset requests are untouched — the game still
  // fetches the skin models/voices it needs to render.
  const resourceTiers = parseResourceTiers(opts.resourceTiers ?? process.env.SP_RESOURCE_TIERS);
  if (resourceTiers) log.info(`[resources] distribution limited to tiers ${resourceTiers.join(',')} (SP_RESOURCE_TIERS)`);
  const serveStatic = createStaticHandler({ publicDir, dataDir, sharedDir, simDir, packsDir, pluginsDir, packs, content, visual, contents, log,
    cdnBase: parseAssetCdn(cdn.base || cdnBase), dataCdnBase: parseAssetCdn(opts.dataCdn ?? process.env.SP_DATA_CDN),
    resourcePackRoutes: parseResourcePackRoutes(opts.resourcePackRoutes ?? process.env.SP_RESOURCE_PACK_ROUTES),
    resourceTiers,
    assetsManifest,
    clientBuild: opts.clientBuild ?? !process.argv.includes('--source-client'),
    versions });

  // Persistence: SP_STATE_FILE (a directory → the sharded layout, a .json path → the single file, 'off' → memory only).
  const stateFile = opts.stateFile !== undefined ? opts.stateFile : process.env.SP_STATE_FILE;
  if (stateFile && stateFile !== 'off') {
    const absoluteState = path.resolve(stateFile);
    for (const root of [publicDir, dataDir, sharedDir]) {
      if (within(root, absoluteState)) {
        await release();
        throw new Error('SP_STATE_FILE 不能位于公开静态目录，建议使用 .state/ 或私有数据目录');
      }
    }
  }
  // Redis（SP_REDIS_URL / REDIS_URL）优先于文件：它在 xinhai 那边是「可选持久化」，连不上就退回内存运行。
  const redisStore = opts.store === undefined ? createRedisStore({ env: opts.env ?? process.env, log }) : null;
  const store = opts.store !== undefined ? opts.store : redisStore ?? (stateFile && stateFile !== 'off'
    ? new FileStateStore({ file: stateFile, log }) : null);
  if (redisStore) log.info(`[persist] Redis 存储 ${redisStore.label}（键 ${redisStore.prefix}index / runtime / cp:<房间码>）`);
  const persister = store ? new Persister({ store, registry, lobby, log, saveMs: opts.saveMs ?? process.env.SP_STATE_SAVE_MS }) : null;
  try {
    if (store) {
      const doc = await store.load();
      // 启动读失败（Redis 没起来 / 内容不是状态文档）：先别写，否则会把没读回来的那份覆盖掉。
      // 之后每轮写之前都会重读一次（Persister.retryLoad），读到了再恢复、再写。
      if (!doc && opts.resume !== false && ['unavailable', 'invalid'].includes(store.loadState)) {
        persister.deferLoad();
        log.warn(`[persist] 存档未能读取（${store.loadState}）：在读到之前不会写回，避免覆盖`);
      }
      if (doc && opts.resume !== false) {
        // 对局在线程池里（SP_MATCH_WORKERS）时，恢复也算在后台线程里做完再监听端口
        const stats = await restoreServerForBoot({ doc, registry, lobby, log });
        if (!stats.ok) throw new Error(`状态格式不兼容 (${stats.reason})，已保留状态文件，请恢复备份或显式选择新的 SP_STATE_FILE`);
        log.info(`[persist] restored ${stats.sessions} sessions, ${stats.rooms} rooms, ${stats.matches} matches`);
      }
    }
  } catch (err) {
    await release({ persister, store });
    throw err;
  }

  const allowNickname = createStatusLimiter({ trustProxy: parseTrustProxy(opts.trustProxy ?? process.env.TRUST_PROXY) });
  const allowStatus = createStatusLimiter({ trustProxy: parseTrustProxy(opts.trustProxy ?? process.env.TRUST_PROXY) });
  // QQ accounts (server/accounts.js, the title screen's 登录 / 注册 panel). The file sits beside the game's own state
  // unless SP_ACCOUNT_FILE / opts.accountFile names one; `accounts: false` starts the server without the service.
  const accountFile = opts.accountFile !== undefined || process.env.SP_ACCOUNT_FILE
    ? path.resolve(opts.accountFile ?? process.env.SP_ACCOUNT_FILE)
    : opts.accounts === false ? null
      : stateFile && stateFile !== 'off'
        ? (/\.json$/i.test(stateFile)
          ? path.join(path.dirname(path.resolve(stateFile)), 'accounts.json')
          : path.join(path.resolve(stateFile), 'accounts.json'))
        : path.join(ROOT, '.state', `server-${port || 3000}`, 'accounts.json');
  if (accountFile) {
    for (const root of [publicDir, dataDir, sharedDir, packsDir]) {
      if (within(root, accountFile)) {
        await release({ persister, store });
        throw new Error('SP_ACCOUNT_FILE cannot be in a public static directory');
      }
    }
    // 审计日志是追加的 JSONL，账号文件是一份 JSON 文档：写进同一个文件会让下次启动读不懂（并把账号挪走）。
    if (path.resolve(accountFile) === accountAuditFile) {
      await release({ persister, store });
      throw new Error('SP_ACCOUNT_AUDIT_FILE 不能与 SP_ACCOUNT_FILE 是同一个文件');
    }
  }
  const accounts = accountFile ? createAccountStore({ file: accountFile, log }) : null;
  /** Account history is an opt-in service independent of accounts and room recovery. */
  let accountData = null;
  if (accounts && opts.saveMatchHistory === true) {
    const dataFile = opts.accountDataFile !== undefined || process.env.SP_ACCOUNT_DATA_FILE
      ? path.resolve(opts.accountDataFile ?? process.env.SP_ACCOUNT_DATA_FILE)
      : path.join(path.dirname(accountFile), 'account-data.json');
    if ([publicDir, dataDir, sharedDir, packsDir].some((root) => within(root, dataFile) || within(root, `${dataFile}.changes`))
      || [accountFile, accountAuditFile, stateFile && path.resolve(stateFile)].includes(dataFile)) {
      await release({ persister, store });
      throw new Error('SP_ACCOUNT_DATA_FILE must use a separate private path');
    }
    accountData = createAccountDataStore({ file: dataFile, log });
    try { await accountData.load(); }
    catch (err) { await release({ persister, store }); throw err; }
    log.info('[accounts] online match history enabled');
  }
  /** 好友 / 申请 / 黑名单 (server/friends.js, P3), beside accounts.json. */
  let friends = null;
  if (accounts) {
    const friendsFile = opts.friendsFile !== undefined || process.env.SP_FRIENDS_FILE
      ? path.resolve(opts.friendsFile ?? process.env.SP_FRIENDS_FILE)
      : path.join(path.dirname(accountFile), 'friends.json');
    friends = createFriendStore({ file: friendsFile, log });
    try { await friends.load(); }
    catch (err) { await release({ persister, store }); throw err; }
  }
  if (accounts) {
    try { await accounts.load(); }
    catch (err) { await release({ persister, store }); throw err; }
    // QQ login binds to the WebSocket session here: the upgrade's HttpOnly cookie names the account, and its #编号 and
    // avatar then travel with the player's room seat (net.js onHelloMsg → lobby seats). No cookie: a guest.
    network.identifyAccount = (req) => {
      const token = readCookie(req?.headers?.cookie, ACCOUNT_COOKIE);
      const account = token ? accounts.accountFromToken(token) : null;
      return account ? { id: account.id, name: account.name, tag: account.tag, avatar: accountAvatarPath(account.id), namecardId: account.namecardId, nameStyleId: account.nameStyleId } : null;
    };
  }
  // 一个审计日志，两个入口（回环 API 与网页管理页）：谁做了什么只写一份，免得两边各读一半。
  const accountAudit = accounts && accountAdminToken ? createAccountAudit({ file: accountAuditFile, log }) : null;
  // The announcement reader must exist before the console so the console can show the current notice and reload it.
  const readAnnouncement = createAnnouncementReader({ ...announcementOptions, log });
  log.info(`[announcement] ${announcementOptions.source.mode} ${announcementOptions.announcementUrl || announcementOptions.filePath}`);
  const announcementAdmin = createAnnouncementAdmin({
    source: announcementOptions.source,
    filePath: announcementOptions.filePath,
    read: readAnnouncement,
    reload: readAnnouncement.reload,
    delivery: readAnnouncement.delivery,
  });
  // 网页管理页：只在显式打开且拿到账号存储时才存在；和回环 API 共用同一套路由、同一个审计日志。
  const accountAdminWeb = accounts && accountAdminToken && accountAdminWebEnabled
    ? createAccountAdminWeb({ accounts, network, accountData, token: accountAdminToken, audit: accountAudit, announcementAdmin, ipBans, log,
      trustProxy: network.opts.trustProxy })
    : null;
  if (accountAdminWebEnabled && !accountAdminWeb) log.warn('[account-admin] SP_ACCOUNT_ADMIN_WEB=on 但账号服务未启用，管理页不会出现');
  const allowAccount = createStatusLimiter({ trustProxy: parseTrustProxy(opts.trustProxy ?? process.env.TRUST_PROXY) });
  const startedAt = Date.now();
  // Game boot id (lobby share / 联机站, docs/design/portal-agent-wss.md §46.3): a fresh value on every process start.
  // The room instance id survives a restart, so "the same roomId" alone cannot tell a probe whether an observation it
  // still holds predates the restart — this can, and the Agent reports it with every room observation.
  const gameBootId = randomUUID();
  // createStaticHandler already computes the authoritative 16-character release
  // tag. The legacy buildTag exports remain compatibility helpers only.

  // Every response's body bytes and every WebSocket's wire/payload bytes count here (upstream 0.2.6); the snapshot is
  // reachable through GET /healthz?traffic=1 for a loopback or private-network client only (http/routes.js).
  // Deployment-only resource packages (SP_RESOURCE_PACKAGES=on): the client prefetches whole ZIPs from this CDN and
  // imports them itself, so players never download/import by hand. Off by default — a normal/dev server keeps the
  // per-file preload and the manual ZIP section.
  const resourcePackages = (() => {
    const mode = String(process.env.SP_RESOURCE_PACKAGES ?? '').trim().toLowerCase();
    if (!['on', '1', 'true'].includes(mode)) return null;
    const base = String(process.env.SP_RESOURCE_PACKAGE_BASE || 'https://cdn.friere.fun').trim().replace(/\/+$/, '');
    return { base, urls: {
      essential: `${base}/essential.zip`,
      recommend: `${base}/recommend.zip`,
      full: `${base}/full.zip`,
    } };
  })();
  const traffic = createTrafficCounter();
  const server = http.createServer(createRequestHandler({
    friends,
    serveStatic, csp: process.env.SP_CSP === 'off' ? null : siteCsp(publicDir, serveStatic.transformPage, cdn.base, resourcePackages ? [resourcePackages.base] : []),
    health: { startedAt, gameBootId, network, registry, lobby, workerPool, matchWorkers: matchWorkerPool, persister, store, serveStatic, cdn, assetsManifest, chatLog, traffic, content, trusted: trustedRuntime?.health, versions, versionHosts },
    log, allowStatus, allowNickname, publicApiLimits, ipBans, apiMainlandOnly, apiCountryLookup,
    accounts, accountData, resourcePackages, allowAccount,
    accountAdminWeb,
    readAnnouncement, announcementSource: announcementOptions.source,
    portalRoom, studio, trustedRuntime, trustProxy: network.opts.trustProxy,
  }));
  server.on('clientError', answerClientError);
  const wss = attachWebSocket(server, { network, log, traffic, ipBans, wsUpgradeLimits,
    isIpBanned: (req) => ipBans.isBanned(req, network.opts.trustProxy),
    wsCompression: opts.wsCompression ?? process.env.SP_WS_COMPRESSION,
    wsOrigins: parseWsOrigins(opts.wsOrigins ?? process.env.SP_WS_ORIGINS) });

  // The address actually bound. The default may fall back to IPv4; the returned host and url follow that.
  let boundHost, roomAdmin = null, accountAdmin = null;
  try {
    // A host with IPv6 switched off refuses '::'. Fall back to IPv4 rather than not booting. Only the default is
    // retried: an explicit HOST is literal (server/http/config.js bindCandidates).
    let bound = null;
    let lastError = null;
    const candidates = bindCandidates(host);
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      try {
        await new Promise((resolve, reject) => {
          const onError = (e) => { server.off('listening', onListening); reject(e); };
          const onListening = () => { server.off('error', onError); resolve(); };
          server.once('error', onError);
          server.once('listening', onListening);
          server.listen(port, candidate);
        });
        bound = candidate;
        break;
      } catch (e) {
        lastError = e;
        const retry = ['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'EINVAL'].includes(e.code) && i < candidates.length - 1;
        if (!retry) break;
        log.warn(`[boot] cannot bind ${candidate} (${e.code}) — falling back to IPv4 only`);
      }
    }
    if (bound === null) throw lastError;
    boundHost = bound;
    try {
      roomAdmin = await listenRoomAdmin({ lobby, registry, token: roomAdminToken, gameBootId, roomConfig, chatLog,
        port: opts.roomAdminPort ?? (process.env.SP_ROOM_ADMIN_PORT ? Number(process.env.SP_ROOM_ADMIN_PORT) : 3001),
        stateFile: roomAdminStateFile, log });
    } catch (error) { log.error('[room-admin] loopback API unavailable; game service remains online', error); }
    // 账号管理（封禁 / 解封 / 重置密码 / 删除）：独立的回环监听、独立的凭据。没设 token 时 listenAccountAdmin 返回
    // null，端口根本不会被打开。起不来也只是没有管理面，游戏与登录照常。
    try {
      accountAdmin = await listenAccountAdmin({ accounts, network, accountData, token: accountAdminToken, port: accountAdminPort,
        auditFile: accountAuditFile, audit: accountAudit, log });
      if (accountAdmin) log.info(`[account-admin] loopback API on ${accountAdmin.url}; audit ${accountAuditFile}`);
      if (accountAdminWeb) log.info('[account-admin] browser console at /admin (SP_ACCOUNT_ADMIN_WEB=on; sign in with SP_ACCOUNT_ADMIN_TOKEN)');
    } catch (error) { log.error('[account-admin] loopback API unavailable; the game and account service remain online', error); }
    // Check the kernel's address too: aliases/DNS and bind fallback cannot weaken the owner gate.
    const actual = server.address();
    const scriptHost = actual && typeof actual === 'object' ? actual.address : '';
    packs.setScriptHost(scriptHost);
    // Test rooms stay off until the bound address is known (server/testMode.js, Lobby.setTestHost): an empty host
    // fails closed, so a server about to bind 0.0.0.0 never briefly accepts them.
    const testGate = lobby.setTestHost(scriptHost);
    if (testGate.warn) log.warn(`[test-mode] ${testGate.warn}`);
    else if (testGate.enabled) log.info('[test-mode] test rooms enabled');
    if (!trustedHostAllowed(scriptHost, scriptMode)) {
      lobby.trustedRuntime = null;
      await trustedRuntime?.close();
    }
  } catch (e) {
    network.close(); // stop heartbeat/sweep timers of the half-built server
    hosts.close();
    versionHosts?.close();
    studio?.close();
    eventLoop?.close();
    await simPool?.close();
    await trustedRuntime?.close();
    await release({ persister, store, server, wss, roomAdmin, accountAdmin });
    throw e;
  }
  server.on('error', (e) => log.error('[http] server error', e));
  persister?.start();
  chatLog.start();
  if (Array.isArray(workerPool?.lanes)) {
    const threads = workerPool.lanes.reduce((n, lane) => n + lane.pool.size, 0);
    log.info(`[workers] ${workerPool.lanes.length} room lanes over ${threads} threads, queue ${workerPool.lanes[0].pool.maxQueue}, timeout ${workerPool.lanes[0].pool.timeoutMs} ms (lazy start; /healthz workers.kind room-lanes)`);
  } else if (workerPool) {
    log.info(`[workers] ${workerPool.size} threads, queue ${workerPool.maxQueue}, timeout ${workerPool.timeoutMs} ms (lazy start)`);
  }
  if (matchWorkerPool) {
    log.info(`[workers] ${matchWorkers} match lanes: 无插件的对局整局跑在线程里，应答超时 ${matchWorkerPool.timeoutMs} ms`);
  }
  // started only once the server is listening: the first window then reports real counts, not a half-built hall
  eventLoop?.start();

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const url = `http://${displayHost(boundHost)}:${actualPort}`;

  let closing = null;
  async function close() {
    if (closing) return closing;
    closing = (async () => {
      try {
        network.beginDrain();
        lobby.beginDrain();
        await roomAdmin?.drain();
        await accountAdmin?.drain();
      try { hosts.close(); } catch (e) { log.error('[shutdown] match hosts', e); }
      try { versionHosts?.close(); } catch (e) { log.error('[shutdown] version hosts', e); }
      // after the lobby: every room is gone, so no rehearsal can still be waiting on a thread
      try { await simPool?.close(); } catch (e) { log.error('[shutdown] simulation pool', e); }
      eventLoop?.close();
      studio?.close();
      await trustedRuntime?.close();
        if (persister) {
          const saved = await persister.shutdown('shutdown');
          if (!saved) log.error('[persist] final state was NOT saved; check the state directory permissions and disk space');
        }
      } finally {
        await release({ persister, store, server, wss, roomAdmin, accountAdmin });
        try { await accountData?.flush(); }
        catch (err) { log.error('[shutdown] account data could not be saved', err); }
      }
    })();
    return closing;
  }

  return { port: actualPort, host: boundHost, url, roomAdminUrl: roomAdmin?.url || null, accountAdminUrl: accountAdmin?.url || null,
    accountAdminWebUrl: accountAdminWeb ? '/admin' : null, server, wss, lobby, network, registry, packs, content, visual, contents, hosts,
    versions, versionHosts, eventLoop, simPool, workerPool, matchWorkerPool, store, persister, chatLog, traffic, studio, close };
}

/**
 * The `--room-code ABCD` / `--room-code=ABCD` argument of this process entry, or null when it is absent. The value is
 * read once at startup and lives only in this server instance: there is no environment variable and nothing is
 * persisted, so stopping the server and starting it again without the argument is random again. A missing or invalid
 * value throws (the boot helper reports it and exits) instead of silently starting random.
 * @param {string[]} [argv]
 * @returns {string | null}
 */
export function roomCodeFromArgv(argv = process.argv.slice(2)) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--room-code') {
      const v = argv[i + 1];
      if (v == null || v.startsWith('-') || !v.trim()) throw new RangeError('--room-code needs 4 letters or digits');
      return parseRoomCode(v);
    }
    if (a.startsWith('--room-code=')) {
      const v = a.slice('--room-code='.length);
      if (!v.trim()) throw new RangeError('--room-code needs 4 letters or digits');
      return parseRoomCode(v);
    }
  }
  return null;
}

// `node server/index.js` / npm start: listen, print the banner, stop on SIGINT / SIGTERM (http/boot.js).
// This installation opens 第三期下 by default and keeps every other official version in the lobby's 版本 switch; the
// reusable startServer API keeps explicit version support for tests/tools.
export const SITE_VERSIONS = Object.freeze({
  // Every registry id of shared/versions.js, in its order. act2autochess (第二期下半「卫戍协议：盟约 · 下半」) has dir ''
  // because the vanilla root data/*.json is its build, but it is a switch entry like the others: an id left out here is
  // missing from welcome.versions and its rooms are refused (versionsFrom → createVersionSets).
  enabled: Object.freeze(VERSIONS.map(({ id }) => id)),
  default: 'act3autochess@V3_1_1',
});
if (isProcessEntry(import.meta.url)) {
  runMain(() => startServer({
    versions: SITE_VERSIONS,
    stateFile: process.env.SP_STATE_FILE ?? path.join(ROOT, '.state', `server-${process.env.PORT || 3000}`),
    roomCode: roomCodeFromArgv(),
    saveMatchHistory: process.argv.slice(2).includes('--save-match-history'),
  }));
}
