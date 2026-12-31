// server/accounts.js — QQ accounts: registration, login, cookie sessions and their JSON file.
//
// The title screen's 登录 / 注册 panel (public/js/ui/accounts.js) talks to /api/account/* (http/account.js); this module
// owns the records and the credential checks.
//
//   * One QQ number → one account. Names may repeat (the panel says so), so every account also gets a four-digit 编号:
//     a player may log in with the QQ number or with 名字#编号.
//   * Passwords are scrypt-hashed with a per-account salt; neither the password nor the hash ever leaves this file
//     (the HTTP answers carry the public projection only).
//   * A session is an HMAC-signed token in an HttpOnly cookie (name, TTL and cookie flags live here too), so a restart
//     keeps players logged in without a session table and logout is just clearing the cookie.
//   * Records live in one small JSON file (default: .state/server-<PORT>/accounts.json, SP_ACCOUNT_FILE overrides);
//     writes are serialized through one promise chain, and registration/login are exclusive so two simultaneous
//     requests cannot take the same QQ number or the same 名字#编号.
//   * Administration (server/accountAdmin.js, a loopback listener with its own token): ban / unban, a password reset
//     and deletion. Each account carries a `rev` (credential revision) that its tokens name, so bumping it orphans
//     every cookie issued before a ban or a password reset — no session table, and the next login simply gets the new
//     revision. A ban also refuses login (BANNED, with the reason and expiry) and is checked when a token is read, so
//     a live cookie stops naming an account the moment the ban lands.

import { createHmac, randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { NAME_MAX_LEN } from '../shared/constants.js';
import { isNameCardId, isNameStyleId } from '../shared/cosmetics.js';
import { sanitizeName } from './net.js';
import { isConfusableName } from './moderation/characters.js';
import { hasSensitiveNickname } from './moderation/nickname.js';

const scrypt = promisify(scryptCallback);

/** HTTP cookie the login session travels in. */
export const ACCOUNT_COOKIE = 'sp_acct';
/** How long a login session lasts (30 days); the cookie and the token carry the same expiry. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** QQ numbers: 5–12 digits, no leading zero (the range QQ itself uses). */
export const QQ_RE = /^[1-9]\d{4,11}$/;
/** Password length, in characters (the panel says 6–64). */
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 64;
/** The four-digit 编号 after a name. */
export const TAG_RE = /^\d{4}$/;
/** How long a ban reason may be, in characters. */
export const BAN_REASON_MAX = 200;
/** The admin account list's page size (default / maximum). */
export const ADMIN_PAGE_DEFAULT = 50;
export const ADMIN_PAGE_MAX = 200;

const SCRYPT = Object.freeze({ N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const KEY_BYTES = 64;
const STORE_VERSION = 1;
/** A throwaway salt: a login for an unknown identifier still pays one scrypt round, so timing does not say whether the
 *  account exists. */
const DUMMY_SALT = randomBytes(16).toString('hex');

/** A refused account operation; `code` is what the HTTP layer reports (and the client translates). */
export class AccountError extends Error {
  /**
   * @param {string} code
   * @param {{ until?: number | null, reason?: string } | null} [info] extra fields of a refusal (a ban's expiry and
   *   reason, so the panel can say more than "banned")
   */
  constructor(code, info = null) {
    super(code);
    this.name = 'AccountError';
    /** @type {string} */
    this.code = code;
    /** @type {{ until?: number | null, reason?: string } | null} */
    this.info = info;
  }
}

/** Normalize a QQ number as typed (full-width digits and spaces included); null when it is not one. */
export function normalizeQQ(raw) {
  if (typeof raw === 'number' && Number.isSafeInteger(raw)) raw = String(raw);
  if (typeof raw !== 'string') return null;
  const qq = raw.normalize('NFKC').replace(/\s+/g, '');
  return QQ_RE.test(qq) ? qq : null;
}

/**
 * The account name of a registration: the same normalization the WebSocket `hello` applies, plus the nickname
 * moderation / look-alike checks (so an account name cannot bypass them), and a hard 12-character limit instead of
 * silently truncating what the player typed.
 * @param {unknown} raw
 * @returns {{ name: string } | { error: string }}
 */
export function normalizeAccountName(raw) {
  if (typeof raw !== 'string') return { error: 'INVALID_NAME' };
  let folded;
  try { folded = raw.normalize('NFKC'); } catch { return { error: 'INVALID_NAME' }; }
  if ([...folded].length > NAME_MAX_LEN) return { error: 'INVALID_NAME' };
  const name = sanitizeName(folded);
  if (!name) return { error: 'INVALID_NAME' };
  if (hasSensitiveNickname(name) || isConfusableName(name)) return { error: 'NAME_BLOCKED' };
  return { name };
}

/** Normalize a password for hashing (full-width characters from an IME mean the same password everywhere). */
export function normalizePassword(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw;
  try { s = raw.normalize('NFKC'); } catch { /* keep as typed */ }
  const len = [...s].length;
  return len >= PASSWORD_MIN && len <= PASSWORD_MAX ? s : null;
}

/**
 * Read a login identifier: a QQ number, or 名字#编号 (the name may itself contain '#').
 * @param {unknown} raw
 * @returns {{ kind: 'qq', qq: string } | { kind: 'tag', name: string, tag: string } | null}
 */
export function parseLoginIdentifier(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.normalize('NFKC').trim();
  if (!s) return null;
  if (QQ_RE.test(s)) return { kind: 'qq', qq: s };
  const m = /^(.+)#(\d{4})$/.exec(s);
  if (!m) return null;
  const name = sanitizeName(m[1]);
  if (!name) return null;
  return { kind: 'tag', name, tag: m[2] };
}

/** The public shape of an account (what /api/account/* and the client see). */
export function publicAccount(a) {
  return {
    id: a.id, name: a.name, tag: a.tag, qq: a.qq,
    createdAt: a.createdAt, lastLoginAt: a.lastLoginAt ?? null,
    // 名片 / 名字外观 (P2): ids from shared/cosmetics.js; a record without them shows the defaults
    namecardId: a.namecardId ?? 'default', nameStyleId: a.nameStyleId ?? 'default',
  };
}

/**
 * Same-origin path of an account's QQ avatar (server/http/avatar.js): the image is proxied by this server, so the
 * QQ number never travels to another player's browser. An account id is a random handle, not a credential.
 * @param {string | null | undefined} id
 * @returns {string | null}
 */
export function accountAvatarPath(id) {
  return typeof id === 'string' && id ? `/api/avatar/${encodeURIComponent(id)}` : null;
}

/**
 * The ban in force at `at`, or null (none / already expired). An expired ban lifts by itself: no write has to happen
 * for a temporary ban to end, and the record keeps the history until the next `ban` / `unban`.
 * @param {{ ban?: { at: number, until: number | null, reason: string } | null }} account
 * @param {number} [at]
 * @returns {{ at: number, until: number | null, reason: string } | null}
 */
export function activeBan(account, at = Date.now()) {
  const ban = account?.ban;
  if (!ban || typeof ban !== 'object') return null;
  if (Number.isFinite(ban.until) && ban.until <= at) return null;
  return ban;
}

/**
 * The admin projection of an account: the public shape plus what only an operator needs (the credential revision and
 * the ban). It is served by the loopback admin listener alone — never by /api/account/*.
 * @param {any} account
 * @param {number} [at]
 */
export function adminAccount(account, at = Date.now()) {
  return { ...publicAccount(account), rev: account.rev, banned: activeBan(account, at) };
}

/** A ban as it is stored: bounded reason, an optional expiry, and who recorded it. */
function cleanBan(value) {
  if (!value || typeof value !== 'object') return null;
  const at = Number(value.at);
  if (!Number.isFinite(at) || at <= 0) return null;
  const until = value.until == null ? null : Number(value.until);
  if (until !== null && !Number.isFinite(until)) return null;
  const reason = typeof value.reason === 'string' ? value.reason.slice(0, BAN_REASON_MAX) : '';
  const by = typeof value.by === 'string' && value.by ? value.by.slice(0, 64) : null;
  return { at, until, reason, by };
}

const nameTagKey = (name, tag) => `${name}\u0000${tag}`;

async function hashPassword(password, saltHex) {
  const key = await scrypt(password, Buffer.from(saltHex, 'hex'), KEY_BYTES, SCRYPT);
  return Buffer.from(/** @type {Buffer} */ (key)).toString('hex');
}

async function verifyPassword(password, saltHex, expectedHex) {
  const got = Buffer.from(await hashPassword(password, saltHex), 'hex');
  const want = Buffer.from(expectedHex, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * The account store. Create once per server, then `await load()`; registering on an unreadable/corrupt file fails
 * loudly instead of overwriting it.
 * @param {{ file?: string | null, log?: { warn?: Function, error?: Function }, now?: () => number }} [options]
 */
export function createAccountStore({ file = null, log = console, now = Date.now } = {}) {
  /** @type {Map<string, any>} */
  const byId = new Map();
  /** @type {Map<string, any>} qq → account */
  const byQQ = new Map();
  /** @type {Map<string, any>} name\0tag → account */
  const byNameTag = new Map();
  let secret = '';
  /** @type {Promise<any> | null} */
  let loading = null;
  /** @type {Promise<any>} serializes writes and registration/login */
  let queue = Promise.resolve();

  const index = (account) => {
    byId.set(account.id, account);
    byQQ.set(account.qq, account);
    byNameTag.set(nameTagKey(account.name, account.tag), account);
  };

  const load = () => {
    if (loading) return loading;
    loading = (async () => {
      secret = randomBytes(32).toString('hex');
      if (!file) return;
      let text;
      try {
        text = await fs.readFile(file, 'utf8');
      } catch (err) {
        if (err?.code === 'ENOENT') return;
        throw err;
      }
      let doc;
      try { doc = JSON.parse(text); }
      catch {
        // Never overwrite records we cannot parse: keep the file aside, start empty, and say so.
        const aside = `${file}.bad-${Date.now()}`;
        try { await fs.rename(file, aside); } catch { /* leave it in place */ }
        log?.error?.(`[accounts] ${file} is not valid JSON; moved aside to ${aside}`);
        return;
      }
      if (!doc || typeof doc !== 'object' || !Array.isArray(doc.accounts)) {
        log?.error?.(`[accounts] ${file} has an unknown shape; starting with no accounts`);
        return;
      }
      if (typeof doc.secret === 'string' && /^[a-f0-9]{64}$/.test(doc.secret)) secret = doc.secret;
      for (const raw of doc.accounts) {
        if (!raw || typeof raw !== 'object') continue;
        const { id, name, tag, qq, salt, hash } = raw;
        if (typeof id !== 'string' || !id || byId.has(id)) continue;
        if (typeof name !== 'string' || !name) continue;
        if (typeof tag !== 'string' || !TAG_RE.test(tag)) continue;
        if (typeof qq !== 'string' || !QQ_RE.test(qq) || byQQ.has(qq)) continue;
        if (typeof salt !== 'string' || typeof hash !== 'string') continue;
        const account = {
          id, name, tag, qq, salt, hash,
          createdAt: Number(raw.createdAt) || 0,
          lastLoginAt: Number(raw.lastLoginAt) || null,
          rev: Number.isSafeInteger(raw.rev) && raw.rev >= 0 ? raw.rev : 0,
          ban: cleanBan(raw.ban),
        };
        index(account);
      }
    })().catch((err) => {
      loading = null;
      throw err;
    });
    return loading;
  };

  const save = async () => {
    if (!file) return;
    const doc = {
      version: STORE_VERSION,
      secret,
      accounts: [...byId.values()].map((a) => ({
        id: a.id, name: a.name, tag: a.tag, qq: a.qq, salt: a.salt, hash: a.hash,
        createdAt: a.createdAt, lastLoginAt: a.lastLoginAt ?? null,
        rev: a.rev, ban: a.ban ? { ...a.ban } : null,
      })),
    };
    const body = `${JSON.stringify(doc)}\n`;
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    await fs.writeFile(tmp, body, { mode: 0o600 });
    await fs.rename(tmp, file);
  };

  /** Run one mutating operation at a time (registration/login/save). */
  const exclusive = (fn) => {
    const run = queue.then(fn, fn);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  /**
   * Find a free four-digit tag for a name. Tags are only unique within one name (names may repeat), so the search is
   * over the accounts that already use it.
   */
  const freeTag = (name) => {
    for (let i = 0; i < 100; i++) {
      const tag = String(randomInt(0, 10000)).padStart(4, '0');
      if (!byNameTag.has(nameTagKey(name, tag))) return tag;
    }
    for (let tag = 0; tag < 10000; tag++) {
      const s = String(tag).padStart(4, '0');
      if (!byNameTag.has(nameTagKey(name, s))) return s;
    }
    return null;
  };

  /** Does this account answer an admin search term (already NFKC-folded and lowercased)? */
  const matchesQuery = (account, q) => {
    if (account.id.toLowerCase() === q || account.qq === q || account.tag === q) return true;
    if (`${account.name}#${account.tag}`.toLowerCase() === q) return true;
    return account.name.toLowerCase().includes(q) || account.qq.includes(q);
  };

  /** Forget every index entry of an account (deletion). */
  const dropAccount = (account) => {
    if (byId.get(account.id) === account) byId.delete(account.id);
    if (byQQ.get(account.qq) === account) byQQ.delete(account.qq);
    const key = nameTagKey(account.name, account.tag);
    if (byNameTag.get(key) === account) byNameTag.delete(key);
  };

  /**
   * Change one account and persist it. A failed write restores the record: memory never keeps a ban (or a new
   * password) that the file does not have, so a restart cannot silently undo what the panel reported as done.
   */
  const mutateAccount = async (account, apply) => {
    const before = { ...account, ban: account.ban ? { ...account.ban } : null };
    apply(account);
    try { await save(); }
    catch (error) { Object.assign(account, before); throw error; }
  };

  /** A password an operator can read out to the player: 12 characters, base64url so it survives a URL or a note. */
  const randomPassword = () => randomBytes(9).toString('base64url');

  const store = {
    get loaded() { return loading !== null; },
    get file() { return file; },
    load,

    /**
     * Register and return the public account.
     * @param {{ name: unknown, qq: unknown, password: unknown }} input
     */
    async register({ name, qq, password }) {
      const cleanName = normalizeAccountName(name);
      if (!cleanName.name) throw new AccountError(cleanName.error || 'INVALID_NAME');
      const cleanQQ = normalizeQQ(qq);
      if (!cleanQQ) throw new AccountError('INVALID_QQ');
      const cleanPassword = normalizePassword(password);
      if (!cleanPassword) throw new AccountError('WEAK_PASSWORD');
      return exclusive(async () => {
        await load();
        if (byQQ.has(cleanQQ)) throw new AccountError('QQ_TAKEN');
        const tag = freeTag(cleanName.name);
        if (!tag) throw new AccountError('NAME_FULL');
        const salt = randomBytes(16).toString('hex');
        const hash = await hashPassword(cleanPassword, salt);
        const at = now();
        const account = { id: randomBytes(12).toString('base64url'), name: cleanName.name, tag, qq: cleanQQ, salt, hash,
          createdAt: at, lastLoginAt: at, rev: 0, ban: null };
        index(account);
        try {
          await save();
        } catch (err) {
          // Do not keep a record that is not on disk: the next request would resurrect it in memory only.
          byId.delete(account.id); byQQ.delete(account.qq); byNameTag.delete(nameTagKey(account.name, account.tag));
          throw err;
        }
        return publicAccount(account);
      });
    },

    /**
     * Log in with a QQ number or 名字#编号.
     * @param {{ identifier: unknown, password: unknown }} input
     */
    async login({ identifier, password }) {
      const parsed = parseLoginIdentifier(identifier);
      const typed = typeof password === 'string' ? password : '';
      let normalized = typed;
      try { normalized = typed.normalize('NFKC'); } catch { /* as typed */ }
      if (!parsed) {
        await verifyPassword(normalized, DUMMY_SALT, '00'.repeat(KEY_BYTES));
        throw new AccountError('BAD_CREDENTIALS');
      }
      return exclusive(async () => {
        await load();
        const account = parsed.kind === 'qq'
          ? byQQ.get(parsed.qq)
          : byNameTag.get(nameTagKey(parsed.name, parsed.tag));
        if (!account) {
          await verifyPassword(normalized, DUMMY_SALT, '00'.repeat(KEY_BYTES));
          throw new AccountError('BAD_CREDENTIALS');
        }
        if (!(await verifyPassword(normalized, account.salt, account.hash))) throw new AccountError('BAD_CREDENTIALS');
        // A ban only answers someone who already knows the password: the check sits after the credential check, so a
        // banned reply never tells a stranger that this account exists.
        const ban = activeBan(account, now());
        if (ban) throw new AccountError('BANNED', { until: ban.until, reason: ban.reason });
        account.lastLoginAt = now();
        try { await save(); } catch { /* the login itself stands; the next write retries */ }
        return publicAccount(account);
      });
    },

    /**
     * The id and credential revision a session token names, or null (bad signature / expired).
     * The revision is what links a token to the account as it was issued: `ban` and `resetPassword` bump it, so the
     * tokens they revoke cannot be replayed after an unban or against the new password.
     * @param {unknown} token
     * @returns {{ id: string, rev: number } | null}
     */
    tokenClaims(token) {
      if (typeof token !== 'string' || token.length > 512 || !secret) return null;
      const dot = token.indexOf('.');
      if (dot <= 0) return null;
      const payload = token.slice(0, dot);
      const signature = token.slice(dot + 1);
      let expected;
      try { expected = createHmac('sha256', secret).update(payload).digest('base64url'); }
      catch { return null; }
      const a = Buffer.from(signature);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
      let data;
      try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); }
      catch { return null; }
      if (!data || typeof data.a !== 'string') return null;
      if (!Number.isFinite(data.e) || data.e <= now()) return null;
      // A token from before revisions were carried names revision 0, which is every account's first one.
      const rev = Number.isSafeInteger(data.v) && data.v >= 0 ? data.v : 0;
      return { id: data.a, rev };
    },

    /** The account id a session token names, or null (bad signature / expired). */
    verifyToken(token) { return store.tokenClaims(token)?.id ?? null; },

    /** A fresh signed token for this account (the cookie's value); null when the account is gone. */
    issueToken(accountId) {
      const account = typeof accountId === 'string' ? byId.get(accountId) : null;
      if (!account) return null;
      const exp = now() + SESSION_TTL_MS;
      const payload = Buffer.from(JSON.stringify({ a: account.id, e: exp, v: account.rev })).toString('base64url');
      const signature = createHmac('sha256', secret).update(payload).digest('base64url');
      return `${payload}.${signature}`;
    },

    /** The public account a token names, or null (unknown / revoked by a ban or a password reset / banned now). */
    accountFromToken(token) {
      const claims = store.tokenClaims(token);
      if (!claims) return null;
      const account = byId.get(claims.id);
      if (!account || claims.rev !== account.rev) return null;
      if (activeBan(account, now())) return null;
      return publicAccount(account);
    },

    /** The QQ number an account id names (server-internal: the avatar proxy's lookup, never sent to clients). */
    qqOf(id) {
      const account = typeof id === 'string' ? byId.get(id) : null;
      return account ? account.qq : null;
    },

    // ---- administration (server/accountAdmin.js) ---------------------------------------------------------------
    // Every one of these persists before it answers, and a failed write undoes the in-memory change: an operator who
    // reads a ban back must be able to trust that a restart still has it.

    /**
     * One page of accounts, newest first. `query` matches an id, a QQ number, a 编号 or 名字#编号 exactly, and a
     * name or QQ number as a substring (so "1234" finds the QQ numbers that end in it).
     * @param {{ query?: unknown, limit?: number, offset?: number }} [input]
     */
    async list({ query = '', limit = ADMIN_PAGE_DEFAULT, offset = 0 } = {}) {
      const q = String(query ?? '').normalize('NFKC').trim().toLowerCase().slice(0, 128);
      const size = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, ADMIN_PAGE_MAX) : ADMIN_PAGE_DEFAULT;
      const skip = Number.isSafeInteger(offset) && offset > 0 ? offset : 0;
      await load();
      const matched = [...byId.values()].filter((a) => !q || matchesQuery(a, q));
      matched.sort((a, b) => (b.createdAt - a.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const at = now();
      return { total: matched.length, limit: size, offset: skip,
        accounts: matched.slice(skip, skip + size).map((a) => adminAccount(a, at)) };
    },

    /** One account's admin record, or null. @param {unknown} id */
    async get(id) {
      await load();
      const account = typeof id === 'string' ? byId.get(id) : null;
      return account ? adminAccount(account, now()) : null;
    },

    /**
     * Ban an account until `until` (epoch ms; null = permanent). The credential revision moves, so every cookie issued
     * before now stops naming this account, and login answers BANNED with the reason and expiry.
     * @param {{ id: unknown, reason?: unknown, until?: number | null, by?: string | null }} input
     */
    async ban({ id, reason = '', until = null, by = null }) {
      const key = typeof id === 'string' ? id : '';
      const text = typeof reason === 'string' ? [...reason.trim()].slice(0, BAN_REASON_MAX).join('') : '';
      const expiry = until == null ? null : Number(until);
      if (expiry !== null && (!Number.isFinite(expiry) || expiry <= 0)) throw new AccountError('INVALID_UNTIL');
      return exclusive(async () => {
        await load();
        const account = byId.get(key);
        if (!account) throw new AccountError('ACCOUNT_NOT_FOUND');
        const at = now();
        // An expiry in the past is a typo (or a stale panel), not a ban: refuse it instead of writing a no-op that
        // still signs the player out.
        if (expiry !== null && expiry <= at) throw new AccountError('INVALID_UNTIL');
        await mutateAccount(account, (a) => {
          a.ban = { at, until: expiry, reason: text, by: typeof by === 'string' && by ? by.slice(0, 64) : null };
          a.rev = (a.rev || 0) + 1;
        });
        return adminAccount(account, at);
      });
    },

    /** Lift an account's ban (its old cookies stay dead; the player logs in again). @param {{ id: unknown }} input */
    async unban({ id }) {
      const key = typeof id === 'string' ? id : '';
      return exclusive(async () => {
        await load();
        const account = byId.get(key);
        if (!account) throw new AccountError('ACCOUNT_NOT_FOUND');
        if (account.ban) await mutateAccount(account, (a) => { a.ban = null; a.rev = (a.rev || 0) + 1; });
        return adminAccount(account, now());
      });
    },


    /**
     * 修改昵称 (2026-10-29): the display name only — the #tag stays, unless the new name+tag pair is taken, in which case
     * the account gets the next free tag for the new name (a rename must never fail because of a tag collision nobody
     * can see). Names may repeat; the pair is what the lobby and the friends list show.
     * @param {{ id: unknown, name: unknown }} input
     */
    async rename({ id, name }) {
      const key = typeof id === 'string' ? id : '';
      const clean = normalizeAccountName(name);
      if (!clean.name) throw new AccountError(clean.error || 'INVALID_NAME');
      return exclusive(async () => {
        await load();
        const account = byId.get(key);
        if (!account) throw new AccountError('ACCOUNT_NOT_FOUND');
        if (account.name === clean.name) return { account: publicAccount(account) };
        const tag = account.name !== clean.name ? freeTag(clean.name) : account.tag;
        if (!tag) throw new AccountError('NAME_FULL');
        await mutateAccount(account, (a) => { a.name = clean.name; a.tag = tag; });
        return { account: publicAccount(account) };
      });
    },

    /**
     * 修改密码 (2026-10-29): the player changes their own password; the current one must match, and every session issued
     * before the change is orphaned (the same `rev` bump resetPassword uses).
     * @param {{ id: unknown, current: unknown, next: unknown }} input
     */
    async changePassword({ id, current, next }) {
      const key = typeof id === 'string' ? id : '';
      const cleanCurrent = normalizePassword(current);
      const cleanNext = normalizePassword(next);
      if (!cleanCurrent) throw new AccountError('BAD_PASSWORD');
      if (!cleanNext) throw new AccountError('WEAK_PASSWORD');
      return exclusive(async () => {
        await load();
        const account = byId.get(key);
        if (!account) throw new AccountError('ACCOUNT_NOT_FOUND');
        if (!(await verifyPassword(cleanCurrent, account.salt, account.hash))) throw new AccountError('BAD_PASSWORD');
        const salt = randomBytes(16).toString('hex');
        const hash = await hashPassword(cleanNext, salt);
        await mutateAccount(account, (a) => { a.salt = salt; a.hash = hash; a.rev = (a.rev || 0) + 1; });
        return { account: publicAccount(account) };
      });
    },

    /**
     * 名片 / 名字外观 (P2, 2026-10-29): store the two cosmetic ids on the account. The ids are validated against
     * shared/cosmetics.js — an unknown id is refused rather than stored and never rendered. Absent fields keep their
     * current value (the picker sends only what the player changed).
     * @param {{ id: unknown, namecardId?: unknown, nameStyleId?: unknown }} input
     */
    async setCosmetics({ id, namecardId, nameStyleId }) {
      const key = typeof id === 'string' ? id : '';
      if (!isNameCardId(namecardId)) throw new AccountError('UNKNOWN_NAMECARD');
      if (!isNameStyleId(nameStyleId)) throw new AccountError('UNKNOWN_NAMESTYLE');
      return exclusive(async () => {
        await load();
        const account = byId.get(key);
        if (!account) throw new AccountError('ACCOUNT_NOT_FOUND');
        await mutateAccount(account, (a) => {
          if (typeof namecardId === 'string') a.namecardId = namecardId;
          if (typeof nameStyleId === 'string') a.nameStyleId = nameStyleId;
        });
        return { account: publicAccount(account) };
      });
    },


    /**
     * Set a new password (or generate one when `password` is absent) and orphan every session issued before it.
     * The generated password is returned once, in this answer, and never stored in clear.
     * @param {{ id: unknown, password?: unknown }} input
     */
    async resetPassword({ id, password = null }) {
      const key = typeof id === 'string' ? id : '';
      const generated = password == null || password === '';
      const clean = generated ? randomPassword() : normalizePassword(password);
      if (!clean) throw new AccountError('WEAK_PASSWORD');
      return exclusive(async () => {
        await load();
        const account = byId.get(key);
        if (!account) throw new AccountError('ACCOUNT_NOT_FOUND');
        const salt = randomBytes(16).toString('hex');
        const hash = await hashPassword(clean, salt);
        await mutateAccount(account, (a) => { a.salt = salt; a.hash = hash; a.rev = (a.rev || 0) + 1; });
        return { account: adminAccount(account), password: clean, generated };
      });
    },

    /**
     * Delete an account's record. The QQ number becomes free again (a ban is the reversible action; this one is not),
     * its tokens stop resolving and its avatar 404s.
     * @param {{ id: unknown }} input
     */
    async remove({ id }) {
      const key = typeof id === 'string' ? id : '';
      return exclusive(async () => {
        await load();
        const account = byId.get(key);
        if (!account) throw new AccountError('ACCOUNT_NOT_FOUND');
        const removed = adminAccount(account, now());
        dropAccount(account);
        try { await save(); } catch (error) { index(account); throw error; }
        return removed;
      });
    },

    /** How many accounts this server holds. */
    stats() { return { accounts: byId.size }; },
  };
  return store;
}
