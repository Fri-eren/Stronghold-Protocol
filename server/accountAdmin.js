// server/accountAdmin.js — the operator API of the QQ account service (server/accounts.js).
//
// Ban, unban, password reset and deletion, plus the list an operator searches to find the account in the first place.
// It is a second HTTP listener on **loopback only** (like the room controls in server/roomAdmin.js) with its own
// Bearer token, so it is impossible to reach from the internet and the portal Agent's room credential does not carry
// account power:
//
//   GET    /api/accounts?query=&limit=&offset=       search by id / QQ number / 编号 / 名字#编号, or part of a name or QQ
//   GET    /api/accounts/audit?limit=                the tail of the audit log (server-side, JSONL)
//   GET    /api/accounts/<id>                        one account
//   POST   /api/accounts/<id>/ban                    { reason?, until?, days? } — permanent without `until`/`days`
//   POST   /api/accounts/<id>/unban                  lift the ban (old cookies stay dead)
//   POST   /api/accounts/<id>/password               { password? } — generated when absent, answered once
//   DELETE /api/accounts/<id>                        remove the record (the QQ number becomes free again)
//
// A ban / reset / deletion also ends the account's live sessions (`Network.endSessions`): the socket closes with
// 4004 and the client stops reconnecting, so a ban takes effect on the spot instead of at the next reconnect.
// Everything the operator does is appended to an audit file (default .state/account-admin.jsonl) — never a password.
//
// The routing lives in createAccountAdminApi, which knows nothing about credentials: listenAccountAdmin wraps it in
// the loopback listener with the Bearer token, and the optional browser front end (server/accountAdminWeb.js) wraps
// the same routes in a login cookie. Two doors, one implementation.
//
// Loopback alone is not a credential: a local process, an SSH forward or a container neighbour could reach the port.
// Without `SP_ACCOUNT_ADMIN_TOKEN` the listener does not exist at all, which is the default.

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { AccountError, BAN_REASON_MAX } from './accounts.js';
import { CLOSE } from './net.js';
import { sendJson } from './http/common.js';
import { readJsonBody } from './http/readJson.js';

const MAX_BODY = 2048;
/** How much of the audit file the tail reader looks at (the newest entries). */
const AUDIT_TAIL_BYTES = 512 * 1024;
const AUDIT_TAIL_MAX = 500;
const ACCOUNT_ROUTE = /^\/api\/accounts\/([A-Za-z0-9_-]{1,64})(?:\/(ban|unban|password|progress))?$/;
/** The settle screen's LV formula (public/js/screens/settle.js — 300 experience a level, LV 60 at most): display/audit only. */
const LV_EXP = 300;
const LV_MAX = 60;
const levelOfExp = (exp) => Math.min(LV_MAX, 1 + Math.floor(Math.max(0, Number(exp) || 0) / LV_EXP));
const STATUS_OF = { ACCOUNT_NOT_FOUND: 404, WEAK_PASSWORD: 400, INVALID_UNTIL: 400 };
/** How a revoked socket is closed, per action (the client shows a different line for a ban). */
const CLOSE_REASON = Object.freeze({ ban: 'banned', password: 'password', delete: 'deleted' });

const hashSecret = (value) => createHash('sha256').update(value).digest();

function authorized(req, expected) {
  const value = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
    ? req.headers.authorization.slice(7) : '';
  const actual = hashSecret(value);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * The append-only operator log: one JSON line per action, in `.state/` beside the other private files.
 * Writes are serialized and failures are logged (once a minute) but never fail the action they describe — the ban is
 * already on disk in the account file at that point.
 * @param {{ file?: string | null, log?: object, now?: () => number }} [options]
 */
export function createAccountAudit({ file = null, log = console, now = Date.now } = {}) {
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();
  let warnedAt = -Infinity;

  const append = (entry) => {
    if (!file) return queue;
    const line = `${JSON.stringify({ at: new Date(now()).toISOString(), ...entry })}\n`;
    queue = queue.then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.appendFile(file, line, { mode: 0o600 });
    }).catch((error) => {
      if (now() - warnedAt > 60_000) {
        warnedAt = now();
        log.error?.('[account-admin] the audit log could not be written', error);
      }
    });
    return queue;
  };

  /** The newest `limit` entries (a torn last line and a partial first one are skipped). */
  const tail = async (limit = 100) => {
    if (!file) return [];
    let handle;
    try {
      handle = await fs.open(file, 'r');
      const { size } = await handle.stat();
      const length = Math.min(size, AUDIT_TAIL_BYTES);
      const start = size - length;
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, start);
      const lines = buffer.toString('utf8').split('\n');
      if (start > 0) lines.shift();
      const entries = [];
      for (const line of lines) {
        if (!line) continue;
        try { entries.push(JSON.parse(line)); } catch { /* a torn line */ }
      }
      return entries.slice(-limit);
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    } finally {
      await handle?.close().catch(() => {});
    }
  };

  return { append, tail, get file() { return file; }, drain: () => queue };
}

/** How many sessions each account id holds right now (one per connected or resumable identity). */
function presence(network) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  const sessions = network?.registry;
  if (!sessions?.all) return counts;
  for (const session of sessions.all()) {
    const id = session?.account?.id;
    if (!id) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

/**
 * End the account's live sessions; 0 when there is no network (unit tests) or nothing matched.
 * @param {any} network
 * @param {string} accountId
 * @param {'ban' | 'password' | 'delete'} action
 */
function endSessions(network, accountId, action) {
  if (typeof network?.endSessions !== 'function') return 0;
  return network.endSessions((session) => session?.account?.id === accountId,
    CLOSE.ACCOUNT_REVOKED, CLOSE_REASON[action] || 'account revoked');
}

/**
 * The routes above, without any authentication: the caller decides who may enter (a Bearer token on loopback, a
 * login cookie on the web). `url` must already be parsed.
 * @param {{ accounts: ReturnType<typeof import('./accounts.js').createAccountStore>,
 *           network?: import('./net.js').Network | null,
 *           audit: ReturnType<typeof createAccountAudit>,
 *           log?: object, now?: () => number,
 *           isDraining?: () => boolean,
 *           actor?: string | null,
 *           ipOf?: (req: import('node:http').IncomingMessage) => string | null }} deps
 */
export function createAccountAdminApi({ accounts, network = null, accountData = null, audit, log = console, now = Date.now,
  isDraining = () => false, actor = null, ipOf = (req) => req.socket?.remoteAddress || null }) {
  /** The operator's own label (a panel field, never a credential); the token is the only credential. */
  const actorOf = (req, value) => {
    if (actor) return actor;
    const raw = (typeof value?.actor === 'string' && value.actor)
      || (typeof req.headers['x-sp-actor'] === 'string' ? req.headers['x-sp-actor'] : '');
    return raw ? raw.trim().slice(0, 64) || null : null;
  };

  return async function handleAdminRequest(req, res, url) {
    if (!accounts) return sendJson(req, res, 404, { error: 'ACCOUNT_SERVICE_OFF' });
    if (isDraining() && req.method !== 'GET' && req.method !== 'HEAD')
      return sendJson(req, res, 503, { error: 'SERVER_DRAINING' });

    /** Read an optional JSON body; null when it already answered. */
    const body = async () => {
      const declared = Number(req.headers['content-length']);
      if (!(declared > 0) && !req.headers['transfer-encoding']) return {};
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
        sendJson(req, res, 415, { error: 'JSON_REQUIRED' });
        return null;
      }
      let value;
      try { value = await readJsonBody(req, { maxBytes: MAX_BODY }); }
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

    const failed = (req2, res2, error) => {
      if (error instanceof AccountError) {
        return sendJson(req2, res2, STATUS_OF[error.code] || 400, { error: error.code });
      }
      log.error?.('[account-admin] request failed', error);
      // The store only throws here when the account file could not be written: the action did NOT happen.
      return sendJson(req2, res2, 503, { error: 'SAVE_FAILED' });
    };

    const record = (action, account, extra = {}) => {
      const entry = { action, accountId: account.id, name: account.name, tag: account.tag, qq: account.qq, ...extra };
      log.info?.(`[account-admin] ${action} ${account.name}#${account.tag} ${JSON.stringify(extra)}`);
      return audit.append(entry);
    };

    if (url.pathname === '/api/accounts') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
      }
      const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : undefined;
      const offset = url.searchParams.has('offset') ? Number(url.searchParams.get('offset')) : undefined;
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 200))
        return sendJson(req, res, 400, { error: 'INVALID_LIMIT', min: 1, max: 200 });
      if (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0))
        return sendJson(req, res, 400, { error: 'INVALID_OFFSET' });
      const page = await accounts.list({ query: url.searchParams.get('query') || '', limit, offset });
      const counts = presence(network);
      const progressOf = typeof accountData?.progressOf === 'function' ? (id) => accountData.progressOf(id) : null;
      return sendJson(req, res, 200, { serverNow: now(), ...page,
        accounts: page.accounts.map((account) => {
          const progress = progressOf ? progressOf(account.id) : null;
          return { ...account, online: counts.get(account.id) || 0, ...(progress ? { progress, level: levelOfExp(progress.exp) } : {}) };
        }) });
    }

    if (url.pathname === '/api/accounts/audit') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
      }
      const raw = url.searchParams.get('limit');
      const limit = raw === null ? 100 : Number(raw);
      if (!Number.isInteger(limit) || limit < 1 || limit > AUDIT_TAIL_MAX)
        return sendJson(req, res, 400, { error: 'INVALID_LIMIT', min: 1, max: AUDIT_TAIL_MAX });
      let entries;
      try { entries = await audit.tail(limit); }
      catch (error) {
        log.error?.('[account-admin] the audit log could not be read', error);
        return sendJson(req, res, 503, { error: 'AUDIT_UNAVAILABLE' });
      }
      return sendJson(req, res, 200, { file: audit.file, limit, entries });
    }

    const match = ACCOUNT_ROUTE.exec(url.pathname);
    if (!match) return sendJson(req, res, 404, { error: 'NOT_FOUND' });
    const [, id, action] = match;

    if (!action && (req.method === 'GET' || req.method === 'HEAD')) {
      const account = await accounts.get(id);
      if (!account) return sendJson(req, res, 404, { error: 'ACCOUNT_NOT_FOUND' });
      // The account's own lifetime experience (its 等级), when the account-data service is on.
      const progress = accountData && typeof accountData.progressOf === 'function' ? accountData.progressOf(id) : null;
      return sendJson(req, res, 200, { serverNow: now(), account: { ...account, online: presence(network).get(id) || 0,
        ...(progress ? { progress, level: levelOfExp(progress.exp) } : {}) } });
    }

    if (!action && req.method === 'DELETE') {
      const value = await body();
      if (!value) return;
      const actor = actorOf(req, value);
      try {
        const removed = await accounts.remove({ id });
        const sessionsEnded = endSessions(network, removed.id, 'delete');
        await record('account.delete', removed, { actor, ip: ipOf(req),
          sessionsEnded, ...(typeof value.reason === 'string' && value.reason
            ? { reason: value.reason.slice(0, BAN_REASON_MAX) } : {}) });
        return sendJson(req, res, 200, { deleted: true, id: removed.id, name: removed.name, tag: removed.tag,
          sessionsEnded });
      } catch (error) { return failed(req, res, error); }
    }

    if (!action) {
      res.setHeader('Allow', 'GET, HEAD, DELETE');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(req, res, 405, { error: 'METHOD_NOT_ALLOWED' });
    }

    const value = await body();
    if (!value) return;
    const actor = actorOf(req, value);

    if (action === 'ban') {
      // `days` is the panel's shorthand; `until` is the absolute deadline the API stores. Both absent = permanent.
      const days = value.days == null ? null : Number(value.days);
      if (days !== null && (!Number.isFinite(days) || days <= 0 || days > 3650))
        return sendJson(req, res, 400, { error: 'INVALID_DAYS', min: 1, max: 3650 });
      const until = value.until != null ? Number(value.until) : days === null ? null : now() + Math.round(days * 86_400_000);
      try {
        const account = await accounts.ban({ id, reason: value.reason, until, by: actor });
        const sessionsEnded = endSessions(network, id, 'ban');
        await record('account.ban', account, { actor, ip: ipOf(req), sessionsEnded,
          reason: account.banned?.reason || '', until: account.banned?.until ?? null });
        return sendJson(req, res, 200, { account, sessionsEnded });
      } catch (error) { return failed(req, res, error); }
    }

    if (action === 'unban') {
      try {
        const account = await accounts.unban({ id });
        await record('account.unban', account, { actor, ip: ipOf(req) });
        return sendJson(req, res, 200, { account });
      } catch (error) { return failed(req, res, error); }
    }

    // progress: the account's own lifetime experience (等级 = 1 + floor(exp / 300), LV 60 at most). Independent of the
    // match records by design — this is the one setting a "set the level" request changes.
    if (action === 'progress') {
      if (!accountData || typeof accountData.setProgress !== 'function')
        return sendJson(req, res, 404, { error: 'ACCOUNT_DATA_OFF' });
      const exp = Number(value.exp);
      if (!Number.isInteger(exp) || exp < 0 || exp > 1e9)
        return sendJson(req, res, 400, { error: 'INVALID_EXP', min: 0, max: 1000000000 });
      try {
        const account = await accounts.get(id);
        if (!account) return sendJson(req, res, 404, { error: 'ACCOUNT_NOT_FOUND' });
        const progress = await accountData.setProgress(id, exp);
        const level = levelOfExp(progress.exp);
        await record('account.progress', account, { actor, ip: ipOf(req), exp: progress.exp, level });
        return sendJson(req, res, 200, { account, progress, level });
      } catch (error) { return failed(req, res, error); }
    }

    // password
    try {
      const result = await accounts.resetPassword({ id, password: value.password });
      const sessionsEnded = endSessions(network, id, 'password');
      // Never the password itself: the audit log outlives the operator's session and the player's memory.
      await record('account.password', result.account, { actor, ip: ipOf(req),
        sessionsEnded, generated: result.generated });
      return sendJson(req, res, 200, { account: result.account, password: result.password,
        generated: result.generated, sessionsEnded });
    } catch (error) { return failed(req, res, error); }
  };
}

/**
 * @param {{ accounts: ReturnType<typeof import('./accounts.js').createAccountStore>,
 *           network?: import('./net.js').Network | null,
 *           token: string, port?: number, auditFile?: string | null,
 *           audit?: ReturnType<typeof createAccountAudit> | null,
 *           log?: object, now?: () => number }} deps
 *   network: the live session stack (a ban ends its sessions); absent in a store-only test
 *   audit: share the browser front end's log (server/accountAdminWeb.js); otherwise one is opened on auditFile
 */
export async function listenAccountAdmin({ accounts, network = null, accountData = null, token, port = 3002, auditFile = null,
  audit = null, log = console, now = Date.now }) {
  if (!token) return null;
  const expected = hashSecret(token);
  const adminAudit = audit || createAccountAudit({ file: auditFile, log, now });
  let draining = false;
  const api = createAccountAdminApi({ accounts, network, accountData, audit: adminAudit, log, now, isDraining: () => draining });

  const server = http.createServer((req, res) => {
    Promise.resolve().then(async () => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      let url;
      try { url = new URL(req.url, 'http://127.0.0.1'); }
      catch { return sendJson(req, res, 400, { error: 'INVALID_URL' }); }
      // Route whitelist first: an unknown path is a 404 whether or not the token is right.
      if (!url.pathname.startsWith('/api/accounts')) return sendJson(req, res, 404, { error: 'NOT_FOUND' });
      if (!authorized(req, expected)) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        return sendJson(req, res, 401, { error: 'UNAUTHORIZED' });
      }
      await api(req, res, url);
    }).catch((error) => {
      log.error('[account-admin] request failed', error);
      if (!res.headersSent) sendJson(req, res, 500, { error: 'INTERNAL_ERROR' });
      else res.destroy();
    });
  });

  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const actualPort = server.address().port;
  return {
    server, port: actualPort, url: `http://127.0.0.1:${actualPort}`,
    drain: () => { draining = true; return adminAudit.drain().then(() => undefined); },
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeIdleConnections?.();
    }),
  };
}
