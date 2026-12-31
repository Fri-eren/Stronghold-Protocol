// server/accountAdminWeb.js — the browser door to the account administration in server/accountAdmin.js.
// (i18n-ignore-file: the page is a Chinese-only operator console — docs/I18N.md)
//
// The loopback listener (listenAccountAdmin) is invisible to an operator who has no shell: a panel container offers
// one fixed public port and a file manager, nothing else. This module serves a single page on that port instead:
//
//   GET  /admin                     the page (server/webadmin/{index.html,app.js,app.css}, never under public/)
//   POST /api/account-admin/login   { token } → a session cookie, or 401 / 429
//   POST /api/account-admin/logout  clears it
//   GET  /api/account-admin/session { ok, authenticated, expiresAt } — what the page asks on load
//   *    /api/account-admin/accounts…  the routes of createAccountAdminApi, behind the cookie
//
// The credential is the same SP_ACCOUNT_ADMIN_TOKEN the loopback API uses, typed once into the page. It becomes an
// HttpOnly + Secure + SameSite=Strict cookie whose Path is the admin API (never `/`), so the game's own requests and
// pages do not carry it. Sign-in is refused outright without TLS (the Node socket itself, or `X-Forwarded-Proto:
// https` from a reverse proxy that terminates it): an operator credential never travels over plain http. The one
// exception is a direct loopback request (localhost / 127.0.0.1), so the page can be tested locally; browsers treat
// that origin as a secure context and still keep the Secure cookie. Sessions live in memory (a restart signs
// everybody out), last 12 hours and are capped.
//
// Everything that changes an account is a JSON POST/DELETE and must carry `X-SP-Admin: 1`; a browser cannot attach a
// custom header to a cross-site request without a CORS preflight this server never grants, and `Origin` (when the
// browser sends one) has to name this host. A cross-site form therefore cannot ban, delete or reset anything, even
// with the cookie attached.
//
// Failed sign-ins are counted per client address (5 in 15 minutes). The token is checked before the count refuses, so
// an attacker who guesses wrong cannot lock the operator out; a correct token always signs in.
//
// This door is opt-in (`SP_ACCOUNT_ADMIN_WEB=on`) and only exists together with the token. It is aimed at a panel
// container without a shell; where a shell exists, the loopback API remains the safer way. Run the site over HTTPS
// (see custom_docs/operations/ACCOUNTS.md).

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createAccountAdminApi, createAccountAudit } from './accountAdmin.js';
import { readCookie } from './http/account.js';
import { sendError, sendJson } from './http/common.js';
import { readJsonBody } from './http/readJson.js';
import { clientAddress, CLOSE, limitKeyOf, normalizeIp } from './net.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The page's files. Not public/: served by this handler alone, so a deployment cannot expose them statically. */
export const ADMIN_WEB_DIR = path.join(HERE, 'webadmin');
/** The admin session cookie (path-restricted, HttpOnly, SameSite=Strict). */
export const ADMIN_WEB_COOKIE = 'sp_admin';
/** How long one sign-in lasts (12 hours; a restart ends it early — sessions are in memory). */
export const ADMIN_WEB_TTL_MS = 12 * 60 * 60 * 1000;
/** Failed sign-ins per client address before the window refuses further attempts. */
export const ADMIN_LOGIN_LIMIT = 5;
export const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;
/** Upper bounds on the two in-memory maps (a public page can be poked at by anyone). */
const MAX_SESSIONS = 64;
const MAX_FAILURE_KEYS = 4096;
const MAX_BODY = 4096;
/** One announcement: 2000 characters can be several KiB in UTF-8, plus the JSON envelope. */
const MAX_ANNOUNCEMENT_BODY = 16 * 1024;

const API_PREFIX = '/api/account-admin';
const PAGE_PREFIX = '/admin';
const PAGES = Object.freeze({
  '/admin': ['index.html', 'text/html; charset=utf-8'],
  '/admin/': ['index.html', 'text/html; charset=utf-8'],
  '/admin/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/admin/app.css': ['app.css', 'text/css; charset=utf-8'],
});

const hashSecret = (value) => createHash('sha256').update(value).digest();

/** Is this a path the browser console answers? (routes.js dispatches on it.) */
export function isAccountAdminPath(rawPath) {
  return rawPath === PAGE_PREFIX || rawPath.startsWith(`${PAGE_PREFIX}/`) || rawPath.startsWith(`${API_PREFIX}/`);
}

/** Is this request allowed to sign in? TLS, a TLS-terminating proxy, or a browser on this machine (localhost). */
function isSecureRequest(req) {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  // An explicit proxy protocol decides: `http` in front of a public site is refused, never downgraded.
  if (forwarded) return forwarded === 'https';
  if (req.socket?.encrypted === true) return true;
  // Local testing: Chrome/Firefox treat http://localhost as a secure context and accept Secure cookies there.
  const address = String(req.socket?.remoteAddress || '');
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

/** A cookie value for the admin session (maxAgeSec 0 clears it). Always Secure: sign-in requires TLS. */
function adminCookie(sid, maxAgeSec) {
  return `${ADMIN_WEB_COOKIE}=${sid}; Path=${API_PREFIX}; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}; Secure`;
}

/**
 * Is a mutating request from this page? `Origin`, when present, must name this host; a browser's cross-site attempt
 * says so in `Sec-Fetch-Site` before any header is looked at.
 */
function sameOrigin(req) {
  if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  let parsed;
  try { parsed = new URL(String(origin)); } catch { return false; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  return parsed.host === String(req.headers.host || '');
}

/**
 * The page and its API behind a login cookie.
 * @param {{ accounts: ReturnType<typeof import('./accounts.js').createAccountStore>,
 *           network?: import('./net.js').Network | null,
 *           token: string,
 *           audit?: ReturnType<typeof createAccountAudit>,
 *           announcementAdmin?: ReturnType<typeof import('./announcementAdmin.js').createAnnouncementAdmin> | null,
 *           ipBans?: ReturnType<typeof import('./http/ipBans.js').createIpBanStore> | null,
 *           log?: object, now?: () => number,
 *           isDraining?: () => boolean,
 *           trustProxy?: 'auto' | boolean,
 *           root?: string }} deps
 * @returns {{ handles: (rawPath: string) => boolean,
 *             handle: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse,
 *                      rawPath: string, query: string) => Promise<void> } | null} null without a token
 */
export function createAccountAdminWeb({ accounts, network = null, accountData = null, token, audit = null, announcementAdmin = null,
  ipBans = null, log = console, now = Date.now, isDraining = () => false, trustProxy = 'auto', root = ADMIN_WEB_DIR }) {
  if (!token) return null;
  const expected = hashSecret(token);
  const adminAudit = audit || createAccountAudit({ file: null, log, now });
  const api = createAccountAdminApi({ accounts, network, accountData, audit: adminAudit, log, now, isDraining, actor: 'web',
    ipOf: (req) => clientAddress(req, trustProxy).ip });

  /** @type {Map<string, { expiresAt: number, ip: string }>} */
  const sessions = new Map();
  /** @type {Map<string, { count: number, firstAt: number }>} */
  const failures = new Map();
  /** @type {Map<string, Buffer>} */
  const files = new Map();

  /** The session this request's cookie names, or null (unknown / expired — an expired one is dropped). */
  const sessionOf = (req) => {
    const sid = readCookie(req.headers?.cookie, ADMIN_WEB_COOKIE);
    if (!sid) return null;
    const held = sessions.get(sid);
    if (!held) return null;
    if (held.expiresAt <= now()) { sessions.delete(sid); return null; }
    return { sid, ...held };
  };

  /** One client address's failure bucket for the current window. */
  const failureBucket = (ip) => {
    const held = failures.get(ip);
    if (held && now() - held.firstAt <= ADMIN_LOGIN_WINDOW_MS) return held;
    if (!failures.has(ip) && failures.size >= MAX_FAILURE_KEYS) failures.clear();
    const fresh = { count: 0, firstAt: now() };
    failures.set(ip, fresh);
    return fresh;
  };

  /** Read an optional JSON body; null when it already answered. */
  const bodyOf = async (req, res, maxBytes = MAX_BODY) => {
    const declared = Number(req.headers['content-length']);
    if (!(declared > 0) && !req.headers['transfer-encoding']) return {};
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
      sendJson(req, res, 415, { error: 'JSON_REQUIRED' });
      return null;
    }
    let value;
    try { value = await readJsonBody(req, { maxBytes }); }
    catch (error) {
      if (res.destroyed) return null;
      if (!req.complete) res.setHeader('Connection', 'close');
      sendJson(req, res, error.status || 400, { error: error.code || 'BAD_REQUEST' });
      return null;
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      sendJson(req, res, 400, { error: 'INVALID_BODY' });
      return null;
    }
    return value;
  };

  /** One of the page's own files, read once per process. */
  const asset = async (name) => {
    const held = files.get(name);
    if (held) return held;
    const bytes = await fs.readFile(path.join(root, name));
    files.set(name, bytes);
    return bytes;
  };

  const servePage = async (req, res, name, type) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    let bytes;
    try { bytes = await asset(name); }
    catch (error) {
      log.error?.(`[account-admin] the page file ${name} is unreadable`, error);
      return sendJson(req, res, 500, { error: 'PAGE_UNAVAILABLE' });
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length, 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  };

  const signIn = async (req, res) => {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (!sameOrigin(req)) return sendJson(req, res, 403, { error: 'ORIGIN_MISMATCH' });
    if (!isSecureRequest(req)) return sendJson(req, res, 403, { error: 'HTTPS_REQUIRED' });
    const value = await bodyOf(req, res);
    if (!value) return;
    const ip = clientAddress(req, trustProxy).ip;
    const supplied = typeof value.token === 'string' ? value.token : '';
    // The token is checked first: a correct token always signs in, so guessing wrong cannot lock the operator out.
    if (supplied && timingSafeEqual(hashSecret(supplied), expected)) {
      failures.delete(ip);
      const previous = sessionOf(req);
      if (previous) sessions.delete(previous.sid);
      if (sessions.size >= MAX_SESSIONS) {
        for (const [key, held] of sessions) if (held.expiresAt <= now()) sessions.delete(key);
        while (sessions.size >= MAX_SESSIONS) {
          const oldest = sessions.keys().next().value;
          if (oldest === undefined) break;
          sessions.delete(oldest);
        }
      }
      const sid = randomBytes(24).toString('base64url');
      const expiresAt = now() + ADMIN_WEB_TTL_MS;
      sessions.set(sid, { expiresAt, ip });
      res.setHeader('Set-Cookie', adminCookie(sid, Math.floor(ADMIN_WEB_TTL_MS / 1000)));
      await adminAudit.append({ action: 'admin.login', actor: 'web', ip });
      log.info?.(`[account-admin] web sign-in from ${ip}`);
      return sendJson(req, res, 200, { ok: true, authenticated: true, expiresAt, serverNow: now() });
    }
    const bucket = failureBucket(ip);
    bucket.count += 1;
    await adminAudit.append({ action: 'admin.login.failed', actor: 'web', ip });
    if (bucket.count > ADMIN_LOGIN_LIMIT) {
      const wait = Math.max(1, Math.ceil((bucket.firstAt + ADMIN_LOGIN_WINDOW_MS - now()) / 1000));
      res.setHeader('Retry-After', String(wait));
      return sendJson(req, res, 429, { error: 'RATE_LIMITED', retryAfterSec: wait });
    }
    return sendJson(req, res, 401, { error: 'BAD_TOKEN', attemptsLeft: ADMIN_LOGIN_LIMIT - bucket.count });
  };

  const signOut = async (req, res) => {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (String(req.headers['x-sp-admin'] || '') !== '1') return sendJson(req, res, 403, { error: 'CSRF_HEADER' });
    if (!sameOrigin(req)) return sendJson(req, res, 403, { error: 'ORIGIN_MISMATCH' });
    const held = sessionOf(req);
    if (held) {
      sessions.delete(held.sid);
      await adminAudit.append({ action: 'admin.logout', actor: 'web', ip: held.ip });
    }
    res.setHeader('Set-Cookie', adminCookie('', 0));
    return sendJson(req, res, 200, { ok: true });
  };

  /** The IP ban key of a session's latest address (IPv4 exact, IPv6 /64), or null. */
  const ipKeyOf = (addr) => {
    const ip = normalizeIp(addr);
    return ip ? limitKeyOf(ip) : null;
  };

  /** GET /ip-bans — the active network bans (automatic flood bans included). */
  const handleIpBans = async (req, res, query) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (!ipBans) return sendJson(req, res, 503, { error: 'IP_BAN_SERVICE_OFF' });
    const raw = new URLSearchParams(query).get('limit');
    const limit = raw === null ? 200 : Number(raw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500)
      return sendJson(req, res, 400, { error: 'INVALID_LIMIT', min: 1, max: 500 });
    const entries = ipBans.list().sort((a, b) => (b.bannedAt || 0) - (a.bannedAt || 0) || a.key.localeCompare(b.key));
    return sendJson(req, res, 200, { ok: true, serverNow: now(), total: entries.length, entries: entries.slice(0, limit) });
  };

  /** POST /players/<id>/ban-ip — ban the session's current IP and end every session on that network. */
  const handleIpBan = async (req, res, playerId) => {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (!ipBans) return sendJson(req, res, 503, { error: 'IP_BAN_SERVICE_OFF' });
    const value = await bodyOf(req, res);
    if (!value) return;
    let target = null;
    for (const session of network?.registry?.all?.() ?? []) {
      if (session?.playerId === playerId) { target = session; break; }
    }
    if (!target) return sendJson(req, res, 404, { error: 'PLAYER_NOT_FOUND' });
    const key = ipKeyOf(target.addr);
    if (!key) return sendJson(req, res, 400, { error: 'IP_UNAVAILABLE' });
    const durationRaw = value.durationMs;
    let durationMs = null;
    if (durationRaw != null && durationRaw !== 0 && durationRaw !== '') {
      const parsed = Number(durationRaw);
      if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 3650 * 86_400_000)
        return sendJson(req, res, 400, { error: 'INVALID_IP_BAN_DURATION', maxDays: 3650 });
      durationMs = parsed;
    }
    const reason = typeof value.reason === 'string' && value.reason.trim()
      ? value.reason.trim().slice(0, 200) : 'ADMIN_IP_BAN';
    let added;
    try { added = ipBans.ban(key, { durationMs, reason }); }
    catch (error) {
      log.error?.('[account-admin] IP ban failed', error);
      return sendJson(req, res, 400, { error: 'IP_BAN_KEY_INVALID' });
    }
    if (!added) return sendJson(req, res, 503, { error: 'IP_BAN_FULL' });
    const expiresAt = durationMs === null ? null : now() + durationMs;
    const sessionsEnded = typeof network?.endSessions === 'function'
      ? network.endSessions((session) => ipKeyOf(session?.addr) === key, CLOSE.ACCOUNT_REVOKED, 'ip banned') : 0;
    await adminAudit.append({
      action: 'player.ipban', actor: 'web',
      ip: clientAddress(req, trustProxy).ip,
      playerId: target.playerId,
      name: target.name || '',
      guest: !target.account,
      accountId: target.account?.id ?? null,
      playerIp: target.addr || null,
      key,
      durationMs,
      expiresAt,
      sessionsEnded,
      reason,
    });
    return sendJson(req, res, 200, {
      ok: true, kicked: sessionsEnded > 0, key, expiresAt, sessionsEnded, playerId: target.playerId,
    });
  };

  /** POST /ip-bans/unban — lift one IP ban and persist the list. */
  const handleIpUnban = async (req, res) => {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (!ipBans) return sendJson(req, res, 503, { error: 'IP_BAN_SERVICE_OFF' });
    const value = await bodyOf(req, res);
    if (!value) return;
    const key = typeof value.key === 'string' ? value.key.trim() : '';
    if (!key) return sendJson(req, res, 400, { error: 'IP_BAN_KEY_INVALID' });
    let removed;
    try { removed = ipBans.unban(key); }
    catch (error) {
      log.error?.('[account-admin] IP unban failed', error);
      return sendJson(req, res, 503, { error: 'IP_BAN_SAVE_FAILED', message: error.message });
    }
    if (!removed) return sendJson(req, res, 404, { error: 'IP_BAN_NOT_FOUND' });
    await adminAudit.append({
      action: 'player.ipunban', actor: 'web', ip: clientAddress(req, trustProxy).ip, key,
    });
    return sendJson(req, res, 200, { ok: true, key });
  };

  /** One online session, whether it has a QQ account or is a guest. */
  const playerView = (session) => ({
    playerId: session.playerId,
    name: session.name || '',
    guest: !session.account,
    account: session.account
      ? { id: session.account.id, name: session.account.name, tag: session.account.tag }
      : null,
    ip: session.addr && session.addr !== '?' ? session.addr : null,
    roomCode: session.roomCode || null,
    lastSeen: Number.isFinite(session.lastSeen) ? session.lastSeen : null,
    connected: session.connected === true,
  });

  /** GET /players — the live sessions (connected only), guests included. */
  const handlePlayers = async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (!network?.registry?.all) return sendJson(req, res, 503, { error: 'PLAYER_SERVICE_OFF' });
    const players = [...network.registry.all()]
      .filter((session) => session?.connected === true)
      .map(playerView)
      .sort((a, b) => (a.name || a.playerId).localeCompare(b.name || b.playerId, 'zh-Hans-CN'));
    return sendJson(req, res, 200, { ok: true, serverNow: now(), total: players.length, players });
  };

  /** POST /players/<id>/kick — end the live socket(s) of one guest or account. Not a ban. */
  const handleKick = async (req, res, playerId) => {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    if (!network?.endSessions) return sendJson(req, res, 503, { error: 'PLAYER_SERVICE_OFF' });
    const value = await bodyOf(req, res);
    if (!value) return;
    let target = null;
    for (const session of network.registry?.all?.() ?? []) {
      if (session?.playerId === playerId) { target = session; break; }
    }
    if (!target) return sendJson(req, res, 404, { error: 'PLAYER_NOT_FOUND' });
    const sessionsEnded = network.endSessions((session) => session?.playerId === playerId,
      CLOSE.ACCOUNT_REVOKED, 'kicked by operator');
    if (!sessionsEnded) return sendJson(req, res, 404, { error: 'PLAYER_NOT_FOUND' });
    await adminAudit.append({
      action: 'player.kick', actor: 'web',
      ip: clientAddress(req, trustProxy).ip,
      playerId: target.playerId,
      name: target.name || '',
      guest: !target.account,
      accountId: target.account?.id ?? null,
      playerIp: target.addr || null,
      roomCode: target.roomCode || null,
      sessionsEnded,
      ...(typeof value.reason === 'string' && value.reason
        ? { reason: value.reason.trim().slice(0, 200) } : {}),
    });
    return sendJson(req, res, 200, {
      ok: true, kicked: true, playerId: target.playerId, name: target.name || '', sessionsEnded,
    });
  };

  /** The announcement tab's API: read the current source/file and replace one legacy notice. */
  const handleAnnouncement = async (req, res) => {
    if (!announcementAdmin) return sendJson(req, res, 503, { error: 'ANNOUNCEMENT_UNAVAILABLE' });
    if (req.method === 'GET' || req.method === 'HEAD') {
      try {
        const entries = typeof announcementAdmin.entries === 'function' ? await announcementAdmin.entries() : [];
        return sendJson(req, res, 200, { ok: true, serverNow: now(), entries, ...(await announcementAdmin.get()) });
      } catch (error) {
        log.error?.('[account-admin] announcement read failed', error);
        return sendJson(req, res, error.status || 500,
          { error: error.code || 'ANNOUNCEMENT_READ_FAILED', message: error.message });
      }
    }
    // one schedule entry: 发布 / 修改 (PUT|POST ?entry=<id>) and 删除历史公告 (DELETE ?entry=<id>)
    const entryId = new URL(req.url || '/', 'http://x').searchParams.get('entry');
    if (req.method === 'DELETE') {
      if (!entryId) return sendJson(req, res, 400, { error: 'ENTRY_REQUIRED', message: '缺少要删除的公告' });
      if (typeof announcementAdmin.deleteEntry !== 'function') return sendJson(req, res, 503, { error: 'ANNOUNCEMENT_UNAVAILABLE' });
      try {
        const result = await announcementAdmin.deleteEntry(entryId);
        await adminAudit.append({ action: 'announcement.entry.delete', actor: 'web', ip: clientAddress(req, trustProxy).ip, id: entryId });
        return sendJson(req, res, 200, { ok: true, serverNow: now(), ...result });
      } catch (error) {
        if (error.status >= 500) log.error?.('[account-admin] announcement delete failed', error);
        return sendJson(req, res, error.status || 400, { error: error.code || 'ANNOUNCEMENT_DELETE_FAILED', message: error.message });
      }
    }
    if (req.method !== 'PUT' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, HEAD, PUT, POST, DELETE');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }
    const value = await bodyOf(req, res, MAX_ANNOUNCEMENT_BODY);
    if (!value) return;
    if (entryId && typeof announcementAdmin.upsertEntry === 'function') {
      try {
        const result = await announcementAdmin.upsertEntry({ ...value, id: entryId });
        await adminAudit.append({ action: 'announcement.entry.update', actor: 'web', ip: clientAddress(req, trustProxy).ip, id: entryId, title: result.entry?.title ?? null, startAt: result.entry?.startAt ?? null });
        return sendJson(req, res, 200, { ok: true, serverNow: now(), ...result });
      } catch (error) {
        if (error.status >= 500) log.error?.('[account-admin] announcement entry save failed', error);
        return sendJson(req, res, error.status || 400, { error: error.code || 'INVALID_ANNOUNCEMENT', message: error.message });
      }
    }
    try {
      const result = await announcementAdmin.save(value);
      const ip = clientAddress(req, trustProxy).ip;
      const disabled = value.enabled === false;
      await adminAudit.append({
        action: disabled ? 'announcement.disable' : 'announcement.update',
        actor: 'web', ip,
        title: result.document?.title ?? null,
        expiresAt: result.document?.expiresAt ?? null,
        displayMode: result.document?.displayMode ?? null,
        sourceMode: result.source?.mode ?? null,
      });
      return sendJson(req, res, 200, { ok: true, serverNow: now(), ...result });
    } catch (error) {
      if (error.status >= 500) log.error?.('[account-admin] announcement save failed', error);
      return sendJson(req, res, error.status || 400,
        { error: error.code || 'INVALID_ANNOUNCEMENT', message: error.message });
    }
  };

  /** The page and its own API routes; the account routes are createAccountAdminApi's. */
  async function handle(req, res, rawPath, query) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    const page = PAGES[rawPath];
    if (page) return servePage(req, res, page[0], page[1]);
    if (!rawPath.startsWith(`${API_PREFIX}/`)) {
      return sendError(req, res, 404, '页面不存在 · Not found', rawPath.length <= 200 ? rawPath : '');
    }

    const action = rawPath.slice(API_PREFIX.length);
    if (action === '/login') return signIn(req, res);
    if (action === '/logout') return signOut(req, res);

    const session = sessionOf(req);
    if (action === '/session') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
      }
      return session
        ? sendJson(req, res, 200, { ok: true, authenticated: true, expiresAt: session.expiresAt, serverNow: now() })
        : sendJson(req, res, 401, { error: 'UNAUTHORIZED' });
    }
    if (!session) return sendJson(req, res, 401, { error: 'UNAUTHORIZED' });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      // A cross-site form can carry the cookie; it cannot carry this header.
      if (String(req.headers['x-sp-admin'] || '') !== '1') return sendJson(req, res, 403, { error: 'CSRF_HEADER' });
      if (!sameOrigin(req)) return sendJson(req, res, 403, { error: 'ORIGIN_MISMATCH' });
    }
    if (action === '/ip-bans') return handleIpBans(req, res, query);
    if (action === '/ip-bans/unban') return handleIpUnban(req, res);
    if (action === '/players') return handlePlayers(req, res);
    const kick = /^\/players\/([A-Za-z0-9_-]{1,64})\/kick$/.exec(action);
    if (kick) return handleKick(req, res, kick[1]);
    const ipban = /^\/players\/([A-Za-z0-9_-]{1,64})\/ban-ip$/.exec(action);
    if (ipban) return handleIpBan(req, res, ipban[1]);
    if (action === '/announcement') return handleAnnouncement(req, res);
    if (!action.startsWith('/accounts')) return sendJson(req, res, 404, { error: 'NOT_FOUND' });

    // Every action taken through this door is attributed to `web` (createAccountAdminApi's fixed actor); the
    // client cannot spoof it with a body `actor` field, and the IP travels with it from the socket.
    const target = `/api/accounts${action.slice('/accounts'.length)}`;
    let url;
    try { url = new URL(target + (query ? `?${query}` : ''), 'http://127.0.0.1'); }
    catch { return sendJson(req, res, 400, { error: 'INVALID_URL' }); }
    await api(req, res, url);
  }

  return { handles: isAccountAdminPath, handle };
}
