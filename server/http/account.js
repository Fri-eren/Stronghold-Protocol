// server/http/account.js — the QQ account API the title screen's 登录 / 注册 panel calls.
// (i18n-ignore-file: the answers are JSON codes, the client has the Chinese and English texts)
//
//   GET  /api/account/me        the account this browser's cookie names ({ account: null } for a guest)
//   POST /api/account/register  { name, qq, password } → 201 { ok, account } + Set-Cookie
//   POST /api/account/login     { identifier, password } (QQ number or 名字#编号) → 200 { ok, account } + Set-Cookie
//   POST /api/account/logout    clears the cookie
//
// Every mutating route is JSON-only (a cross-site form cannot send application/json without a CORS preflight, and none is
// granted) and refuses `Sec-Fetch-Site: cross-site`; the cookie itself is HttpOnly + SameSite=Lax. Failed logins are
// counted per client address, so guessing a password is slow; a successful login clears the count.

import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { AccountError, ACCOUNT_COOKIE, SESSION_TTL_MS } from '../accounts.js';
import { clientAddress } from '../net.js';
import { sendJson, sendJsonBody } from './common.js';
import { acceptsGzip } from './files.js';
import { markHttpRejection } from './rejection.js';
import { readJsonBody } from './readJson.js';

const MAX_BODY = 4096;
const FAIL_WINDOW_MS = 10 * 60 * 1000;
const FAIL_LIMIT = 10;
const gzipAsync = promisify(gzip);

async function sendAccountData(req, res, value) {
  let body = Buffer.from(JSON.stringify({ ok: true, ...value }));
  res.setHeader('Vary', 'Accept-Encoding');
  if (body.length >= 1024 && acceptsGzip(req.headers['accept-encoding'])) {
    const compressed = await gzipAsync(body, { level: 1 });
    if (compressed.length < body.length) {
      res.setHeader('Content-Encoding', 'gzip');
      body = compressed;
    }
  }
  sendJsonBody(req, res, 200, body);
}

/** Read one cookie from the request header (an empty string when absent). */
export function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    return part.slice(eq + 1).trim();
  }
  return '';
}

/** The cookie header value for a login session (maxAgeSec 0 clears it). */
export function sessionCookie(req, token, maxAgeSec) {
  const secure = req.socket?.encrypted === true
    || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https';
  return `${ACCOUNT_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
}

const STATUS_OF = {
  INVALID_NAME: 400,
  INVALID_QQ: 400,
  WEAK_PASSWORD: 400,
  NAME_BLOCKED: 422,
  BAD_CREDENTIALS: 401,
  BANNED: 403,
  QQ_TAKEN: 409,
  NAME_FULL: 409,
  RATE_LIMITED: 429,
};

/**
 * @param {{ accounts: ReturnType<typeof import('../accounts.js').createAccountStore>,
 *           allow?: ((req: import('node:http').IncomingMessage) => boolean) | null,
 *           trustProxy?: 'auto' | boolean, log?: object,
 *           now?: () => number }} deps
 */
export function createAccountHandler({ accounts, accountData = null, allow = null, trustProxy = 'auto', log = console, now = Date.now }) {
  /** @type {Map<string, { count: number, at: number }>} client address → failed logins */
  const fails = new Map();

  const tooMany = (req) => {
    const at = now();
    for (const [key, entry] of fails) if (at - entry.at > FAIL_WINDOW_MS) fails.delete(key);
    const key = clientAddress(req, trustProxy).ip;
    const entry = fails.get(key);
    return !!entry && entry.count >= FAIL_LIMIT;
  };
  const noteFail = (req) => {
    const key = clientAddress(req, trustProxy).ip;
    const entry = fails.get(key);
    const at = now();
    if (!entry || at - entry.at > FAIL_WINDOW_MS) fails.set(key, { count: 1, at });
    else { entry.count++; entry.at = at; }
  };
  const clearFails = (req) => { fails.delete(clientAddress(req, trustProxy).ip); };

  const refuse = (req, res, status, code, info = null) => {
    if (!req.complete) { res.setHeader('Connection', 'close'); req.resume(); }
    if (status === 429) { markHttpRejection(req, res, 'RATE_LIMITED'); res.setHeader('Retry-After', '60'); }
    // `info` only ever carries a ban's expiry and reason (AccountError.info): a refusal the player has to understand.
    sendJson(req, res, status, { ok: false, code, ...(info || {}) });
  };

  /** JSON-only, same-origin body read; returns null when it already answered. */
  const body = async (req, res, maxBytes = MAX_BODY) => {
    if (req.headers['sec-fetch-site'] === 'cross-site') { refuse(req, res, 403, 'FORBIDDEN'); return null; }
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) { refuse(req, res, 415, 'JSON_REQUIRED'); return null; }
    if (Number(req.headers['content-length']) > maxBytes) { refuse(req, res, 413, 'BODY_TOO_LARGE'); return null; }
    try {
      return await readJsonBody(req, { maxBytes });
    } catch (error) {
      if (!res.destroyed) refuse(req, res, Number(error?.status) || 400, 'BAD_REQUEST');
      return null;
    }
  };

  const sendAccount = (req, res, status, account, token) => {
    if (token) res.setHeader('Set-Cookie', sessionCookie(req, token, Math.floor(SESSION_TTL_MS / 1000)));
    sendJson(req, res, status, { ok: true, account, ...(accountData ? { matchHistory: true } : {}) });
  };

  const fail = (req, res, error, code = 'INTERNAL') => {
    if (error instanceof AccountError) {
      if (error.code === 'BAD_CREDENTIALS') noteFail(req);
      const status = STATUS_OF[error.code] || 400;
      refuse(req, res, status, error.code, error.info);
      return;
    }
    log.error?.('[accounts] request failed', error);
    refuse(req, res, 500, code);
  };

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string} rawPath
   * @param {string} [query]
   */
  return async function handleAccount(req, res, rawPath, query = '') {
    if (!accounts) { sendJson(req, res, 404, { ok: false, code: 'ACCOUNT_SERVICE_OFF' }); return; }
    if (allow && !allow(req)) { refuse(req, res, 429, 'RATE_LIMITED'); return; }
    const isGet = req.method === 'GET' || req.method === 'HEAD';

    if (rawPath === '/api/account/me') {
      if (!isGet) { res.setHeader('Allow', 'GET, HEAD'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }
      const token = readCookie(req.headers.cookie, ACCOUNT_COOKIE);
      const account = token ? accounts.accountFromToken(token) : null;
      if (token && !account) res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
      sendAccount(req, res, 200, account);
      return;
    }

    // ---- opt-in account match history and likes (server/accountData.js) ----
    if (rawPath === '/api/account/data' || rawPath === '/api/account/likes') {
      const token = readCookie(req.headers.cookie, ACCOUNT_COOKIE);
      const account = token ? accounts.accountFromToken(token) : null;
      if (!account) { res.setHeader('Set-Cookie', sessionCookie(req, '', 0)); refuse(req, res, 401, 'AUTH_REQUIRED'); return; }
      if (!accountData) { sendJson(req, res, 404, { ok: false, code: 'ACCOUNT_DATA_OFF' }); return; }
      const expectedAccount = req.headers['x-sp-account'];
      if (expectedAccount && expectedAccount !== account.id) { refuse(req, res, 409, 'ACCOUNT_CHANGED'); return; }
      if (rawPath === '/api/account/data') {
        if (isGet) {
          const params = new URLSearchParams(query);
          const out = params.get('sync') === '1'
            ? accountData.sync(account.id, { records: params.get('records'),
              keys: params.has('keys') ? new Set(params.get('keys').split(',').slice(0, 20)) : null })
            : accountData.get(account.id);
          try { await sendAccountData(req, res, out); }
          catch (error) { fail(req, res, error); }
          return;
        }
        if (req.method !== 'PUT') { res.setHeader('Allow', 'GET, HEAD, PUT'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }
        const value = await body(req, res, 8 * 1024 * 1024);
        if (!value) return;
        try {
          const out = await accountData.update(account.id, {
            records: Array.isArray(value.records) ? value.records : undefined,
            // 'replace' = this list is the account's whole history (清空战绩 / a full re-sync); absent = merge by id,
            // which is what a delta upload (the normal case) sends.
            mode: value.mode === 'replace' ? 'replace' : null,
          });
          // Delta clients already have what they uploaded and only need the small acknowledgement.
          if (value.echo === false) {
            const { records, ...rest } = out;
            sendJson(req, res, 200, { ok: true, ...rest, count: records.length });
          } else await sendAccountData(req, res, out);
        } catch (error) { fail(req, res, error); }
        return;
      }
      // /api/account/likes
      if (isGet) {
        const record = new URLSearchParams(query || '').get('record') || '';
        const out = accountData.likesOf(record, account.id);
        if (!out.ok) { refuse(req, res, 404, out.code); return; }
        sendJson(req, res, 200, { ok: true, counts: out.counts, mine: out.mine });
        return;
      }
      if (req.method !== 'POST') { res.setHeader('Allow', 'GET, HEAD, POST'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }
      const value = await body(req, res);
      if (!value) return;
      try {
        const out = await accountData.like(String(value.record || ''), account.id, String(value.playerId || ''));
        if (!out.ok) { refuse(req, res, 404, out.code); return; }
        sendJson(req, res, 200, { ok: true, counts: out.counts, mine: out.mine });
      } catch (error) { fail(req, res, error); }
      return;
    }

    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }

    if (rawPath === '/api/account/logout') {
      res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
      sendJson(req, res, 200, { ok: true });
      return;
    }


    // ---- 名片 / 名字外观 (P2, 2026-10-29): ids only, validated against shared/cosmetics.js ----
    if (rawPath === '/api/account/cosmetics') {
      if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }
      const token = readCookie(req.headers.cookie, ACCOUNT_COOKIE);
      const account = token ? accounts.accountFromToken(token) : null;
      if (!account) { res.setHeader('Set-Cookie', sessionCookie(req, '', 0)); refuse(req, res, 401, 'AUTH_REQUIRED'); return; }
      const value = await body(req, res);
      if (!value) return;
      try {
        const out = await accounts.setCosmetics({ id: account.id, namecardId: value.namecardId, nameStyleId: value.nameStyleId });
        sendAccount(req, res, 200, out.account);
      } catch (error) { fail(req, res, error); }
      return;
    }

    // ---- 修改昵称 / 修改密码 (2026-10-29): the player edits their own account; the cookie names the account, never the body ----
    if (rawPath === '/api/account/rename' || rawPath === '/api/account/password') {
      if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }
      const token = readCookie(req.headers.cookie, ACCOUNT_COOKIE);
      const account = token ? accounts.accountFromToken(token) : null;
      if (!account) { res.setHeader('Set-Cookie', sessionCookie(req, '', 0)); refuse(req, res, 401, 'AUTH_REQUIRED'); return; }
      const value = await body(req, res);
      if (!value) return;
      try {
        if (rawPath === '/api/account/rename') {
          const out = await accounts.rename({ id: account.id, name: value.name });
          sendAccount(req, res, 200, out.account);
          return;
        }
        const out = await accounts.changePassword({ id: account.id, current: value.current, next: value.next });
        // the password change orphans every older session, including this one: hand the player a fresh cookie
        sendAccount(req, res, 200, out.account, accounts.issueToken(account.id));
        return;
      } catch (error) { fail(req, res, error); }
      return;
    }

    if (rawPath === '/api/account/register') {
      const value = await body(req, res);
      if (!value) return;
      try {
        const account = await accounts.register({ name: value.name, qq: value.qq, password: value.password });
        sendAccount(req, res, 201, account, accounts.issueToken(account.id));
      } catch (error) { fail(req, res, error); }
      return;
    }

    if (rawPath === '/api/account/login') {
      if (tooMany(req)) { refuse(req, res, 429, 'RATE_LIMITED'); return; }
      const value = await body(req, res);
      if (!value) return;
      try {
        const account = await accounts.login({ identifier: value.identifier, password: value.password });
        clearFails(req);
        sendAccount(req, res, 200, account, accounts.issueToken(account.id));
      } catch (error) { fail(req, res, error); }
      return;
    }

    sendJson(req, res, 404, { ok: false, code: 'NOT_FOUND' });
  };
}
