// server/http/avatar.js — the QQ avatar of an account, served from this origin.
// (i18n-ignore-file: the answers are JSON codes, the client has the Chinese and English texts)
//
//   GET /api/avatar/<accountId>   the Tencent qlogo picture of that account's QQ number
//
// The browser never learns the QQ number: the id is the random account handle the room state carries with a seat,
// and this server asks Tencent itself (q1.qlogo.cn, a 160 px JPEG). Answers are cacheable (the picture changes
// rarely), so a full room costs one upstream fetch per avatar in a six-hour window; a failed fetch keeps serving the
// previous copy and a 404 is remembered for a minute only. `fetchImpl` is injectable for the tests.
//
// Sizes are bounded (256 KB per image, 512 images / 24 MB in memory) and the request is refused when the account is
// unknown — the public /api/* budget (publicApiLimit.js) already counts these calls.

import { sendJson } from './common.js';

/** Where a QQ number's avatar lives (160 px square JPEG; the panel and the seat cards show it small). */
export const QQ_AVATAR_URL = (qq) => `https://q1.qlogo.cn/g?b=qq&nk=${encodeURIComponent(qq)}&s=160`;
/** How long a fetched picture counts as fresh. */
export const AVATAR_TTL_MS = 6 * 60 * 60 * 1000;
/** A stale copy is better than a broken <img>: serve it this long after a fetch failure. */
const STALE_MS = 7 * 24 * 60 * 60 * 1000;
/** How long "this account has no usable avatar" is remembered (no upstream retry storm). */
const MISS_TTL_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const MAX_BYTES = 256 * 1024;
const MAX_ENTRIES = 512;
const MAX_TOTAL_BYTES = 24 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const AVATAR_PATH = /^\/api\/avatar\/([A-Za-z0-9_-]{1,64})$/;

/**
 * @param {{ accounts: ReturnType<typeof import('../accounts.js').createAccountStore>,
 *           fetchImpl?: typeof fetch, now?: () => number, log?: object }} deps
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, rawPath: string) => Promise<void>}
 */
export function createAvatarHandler({ accounts, fetchImpl = globalThis.fetch, now = Date.now, log = console }) {
  /** @type {Map<string, { body: Buffer, type: string, at: number, bytes: number }>} */
  const cache = new Map();
  /** @type {Map<string, number>} account id → when the last fetch failed */
  const misses = new Map();
  /** @type {Map<string, Promise<{ body: Buffer, type: string } | null>>} in-flight fetches, shared by concurrent requests */
  const pending = new Map();
  let totalBytes = 0;
  let warnedAt = -Infinity;

  const forget = (id) => {
    const entry = cache.get(id);
    if (!entry) return;
    totalBytes -= entry.bytes;
    cache.delete(id);
  };
  const keep = (id, entry) => {
    forget(id);
    cache.set(id, entry);
    totalBytes += entry.bytes;
    // Oldest first: Map iteration order is insertion order and a refresh re-inserts at the end.
    for (const [key] of cache) {
      if (cache.size <= MAX_ENTRIES && totalBytes <= MAX_TOTAL_BYTES) break;
      if (key !== id) forget(key);
    }
  };
  const sweep = (at) => {
    for (const [id, entry] of cache) if (at - entry.at > STALE_MS) forget(id);
    for (const [id, at0] of misses) if (at - at0 > MISS_TTL_MS) misses.delete(id);
  };
  const warn = (message, error) => {
    const at = now();
    if (at - warnedAt < 60_000) return;
    warnedAt = at;
    log.warn?.(`[avatar] ${message}`, error?.message || error || '');
  };

  /** Fetch one picture; null when Tencent did not answer with a usable image. */
  const download = async (qq) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetchImpl(QQ_AVATAR_URL(qq), {
        signal: controller.signal, redirect: 'follow', headers: { accept: 'image/*' },
      });
      if (!response.ok) {
        try { await response.body?.cancel?.(); } catch { /* already drained */ }
        return null;
      }
      const type = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!IMAGE_TYPES.has(type)) {
        try { await response.body?.cancel?.(); } catch { /* already drained */ }
        return null;
      }
      const declared = Number(response.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > MAX_BYTES) {
        try { await response.body?.cancel?.(); } catch { /* already drained */ }
        return null;
      }
      const body = Buffer.from(await response.arrayBuffer());
      if (!body.length || body.length > MAX_BYTES) return null;
      return { body, type };
    } finally {
      clearTimeout(timer);
    }
  };

  /** The fresh copy of `id`, fetching it when needed; null when there is none to serve. */
  const resolve = async (id, qq) => {
    const at = now();
    sweep(at);
    const entry = cache.get(id);
    if (entry && at - entry.at <= AVATAR_TTL_MS) return entry;
    if (misses.has(id) && at - /** @type {number} */ (misses.get(id)) <= MISS_TTL_MS) return entry || null;
    let job = pending.get(id);
    if (!job) {
      job = download(qq)
        .then((picture) => {
          if (!picture) { misses.set(id, now()); return null; }
          misses.delete(id);
          const fresh = { ...picture, at: now(), bytes: picture.body.length };
          keep(id, fresh);
          return fresh;
        })
        .catch((error) => {
          warn(`fetch failed for ${id}`, error);
          misses.set(id, now());
          return null;
        })
        .finally(() => { pending.delete(id); });
      pending.set(id, job);
    }
    const picture = await job;
    if (picture) return picture;
    // The upstream is down or the QQ has no picture: a recent copy still beats a broken avatar.
    const stale = cache.get(id);
    return stale && now() - stale.at <= STALE_MS ? stale : null;
  };

  const send = (req, res, entry, maxAgeSec) => {
    res.writeHead(200, {
      'Content-Type': entry.type,
      'Content-Length': entry.body.length,
      'Cache-Control': `public, max-age=${maxAgeSec}`,
      'Content-Disposition': 'inline',
    });
    res.end(req.method === 'HEAD' ? undefined : entry.body);
  };

  return async function handleAvatar(req, res, rawPath) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      sendJson(req, res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED' });
      return;
    }
    const match = AVATAR_PATH.exec(rawPath);
    const qq = match ? accounts.qqOf(match[1]) : null;
    if (!qq) { sendJson(req, res, 404, { ok: false, code: 'NOT_FOUND' }); return; }
    let entry;
    try { entry = await resolve(match[1], qq); }
    catch (error) { warn('lookup failed', error); entry = null; }
    if (!entry) { sendJson(req, res, 404, { ok: false, code: 'NOT_FOUND' }); return; }
    send(req, res, entry, Math.max(60, Math.floor((AVATAR_TTL_MS - (now() - entry.at)) / 1000)));
  };
}
