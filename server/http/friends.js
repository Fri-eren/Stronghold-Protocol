// server/http/friends.js — 好友 / 申请 / 黑名单 API (P3, 2026-10-29).
//
//   GET  /api/friends               → my lists, every row projected to what a friend card needs
//   GET  /api/friends/search?q=     → accounts matching a name / 名字#编号 / QQ, with my relation to each
//   POST /api/friends/request|accept|decline|remove|block|unblock   body { id }
//
// The cookie names the caller (as in http/account.js); the body never carries an owner id.

import { readCookie, sessionCookie } from './account.js';
import { ACCOUNT_COOKIE } from '../accounts.js';
import { FriendError } from '../friends.js';
import { send } from '../net.js';

const MAX_BODY = 4 * 1024;

function sendJson(req, res, status, body) {
  const raw = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(raw));
  if (req.method === 'HEAD') res.end();
  else res.end(raw);
}

function refuse(req, res, status, code) {
  sendJson(req, res, status, { ok: false, code });
}

async function readBody(req, res) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) { refuse(req, res, 413, 'BODY_TOO_LARGE'); return null; }
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { refuse(req, res, 400, 'BAD_JSON'); return null; }
}

/** The friend-card projection of one account id (a deleted account keeps a stub row, never an empty hole). */
async function project(accounts, id) {
  const account = await accounts.get(id);
  if (!account) return { id, name: null, tag: null, avatar: null, gone: true };
  return { id, name: account.name, tag: account.tag, qq: null,
    avatar: `/api/avatar/${encodeURIComponent(id)}`,
    namecardId: account.namecardId ?? 'default', nameStyleId: account.nameStyleId ?? 'default' };
}

const STATUS_OF = { FRIEND_SELF: 400, FRIEND_BLOCKED: 403, BAD_ROOM_CODE: 400, ALREADY_FRIENDS: 409, ALREADY_REQUESTED: 409,
  NO_REQUEST: 404, FRIEND_LIST_FULL: 409, ACCOUNT_NOT_FOUND: 404 };

/**
 * @param {{ accounts: any, friends: any, allow?: ((req: any) => boolean) | null, log?: any }} options
 */
export function createFriendsHandler({ accounts, friends, registry = null, allow = null, log = console }) {
  /** The account ids of friends who are connected right now (online count + the row's dot). */
  const onlineIds = () => {
    const ids = new Set();
    if (!registry || !registry.byPlayerId) return ids;
    for (const session of registry.byPlayerId.values()) {
      if (session && session.connected && session.account && session.account.id) ids.add(session.account.id);
    }
    return ids;
  };
  /** A match playerId → that session's account id (the settlement only knows the match id). */
  const accountOfPlayer = (playerId) => {
    if (!registry || !playerId) return null;
    const session = registry.byId ? registry.byId(playerId) : registry.byPlayerId?.get(playerId);
    return session?.account?.id || null;
  };
  const caller = (req) => {
    const token = readCookie(req.headers.cookie, ACCOUNT_COOKIE);
    return token ? accounts.accountFromToken(token) : null;
  };
  /** The projected lists (the shape both GET and every POST answer with). */
  const payload = async (id) => {
    const lists = friends.list(id);
    const online = onlineIds();
    const mark = (row) => ({ ...row, online: online.has(row.id) });
    return { likes: lists.likes,
      friends: await Promise.all(lists.friends.map(async (row) => mark(await project(accounts, row)))),
      incoming: await Promise.all(lists.incoming.map(async (row) => ({ ...(await project(accounts, row.id)), at: row.at }))),
      outgoing: await Promise.all(lists.outgoing.map(async (row) => ({ ...(await project(accounts, row.id)), at: row.at }))),
      blocked: await Promise.all(lists.blocked.map((other) => project(accounts, other))),
      // 邀请好友进房 (2026-10-29): live invites only, each with the inviter's friend card
      invites: await Promise.all(friends.invites(id).map(async (row) => ({ ...(await project(accounts, row.from)), code: row.code, at: row.at }))) };
  };
  /**
   * 好友邀请推送 (2026-10-29): one `friends.invite` frame to every live socket of the invited account, so the popup
   * appears at once instead of on the next poll. A closed socket is simply skipped — the invite still waits in
   * GET /api/friends/invites, which stays as the fallback.
   */
  const pushInvite = (toAccountId, payload) => {
    if (!registry || !registry.byPlayerId) return 0;
    let sent = 0;
    for (const session of registry.byPlayerId.values()) {
      if (!session || !session.connected || !session.ws || session.account?.id !== toAccountId) continue;
      try { send(session.ws, { t: 'friends.invite', ...payload }); sent += 1; } catch { /* a half-closed socket */ }
    }
    return sent;
  };
  const fail = (req, res, error) => {
    if (error instanceof FriendError) { refuse(req, res, STATUS_OF[error.code] || 400, error.code); return; }
    log.warn?.('[friends] request failed', error);
    refuse(req, res, 500, 'INTERNAL');
  };

  return async function handleFriends(req, res, rawPath, query = '') {
    if (!accounts || !friends) { refuse(req, res, 404, 'FRIEND_SERVICE_OFF'); return; }
    if (allow && !allow(req)) { refuse(req, res, 429, 'RATE_LIMITED'); return; }
    const me = caller(req);
    if (!me) { res.setHeader('Set-Cookie', sessionCookie(req, '', 0)); refuse(req, res, 401, 'AUTH_REQUIRED'); return; }
    const isGet = req.method === 'GET' || req.method === 'HEAD';

    if (rawPath === '/api/friends' || rawPath === '/api/friends/') {
      if (!isGet) { res.setHeader('Allow', 'GET, HEAD'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }
      sendJson(req, res, 200, { ok: true, ...(await payload(me.id)) });
      return;
    }

    // 邀请轮询 (2026-10-29): the cheapest read the client polls for the 好友邀请 popup — the inviter's card plus the code.
    if (rawPath === '/api/friends/invites') {
      if (!isGet) { res.setHeader('Allow', 'GET, HEAD'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }
      const rows = friends.invites(me.id);
      sendJson(req, res, 200, { ok: true, invites: await Promise.all(rows.map(async (row) => ({
        ...(await project(accounts, row.from)), code: row.code, at: row.at }))) });
      return;
    }

    if (rawPath === '/api/friends/search') {
      if (!isGet) { res.setHeader('Allow', 'GET, HEAD'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }
      const q = String(new URLSearchParams(query || '').get('q') || '').slice(0, 64);
      if (!q.trim()) { sendJson(req, res, 200, { ok: true, results: [] }); return; }
      const found = await accounts.list({ query: q, limit: 12 });
      const mine = friends.list(me.id);
      const relation = (id) => id === me.id ? 'self'
        : mine.friends.includes(id) ? 'friend'
          : mine.incoming.some((r) => r.id === id) ? 'incoming'
            : mine.outgoing.some((r) => r.id === id) ? 'outgoing'
              : mine.blocked.includes(id) ? 'blocked' : 'none';
      const results = [];
      for (const account of found.accounts) {
        results.push({ ...(await project(accounts, account.id)), relation: relation(account.id) });
      }
      sendJson(req, res, 200, { ok: true, results });
      return;
    }

    // Room invitations use { id, code }, and dismissal can identify a specific invitation with { id, code, at }.
    if (rawPath === '/api/friends/invite' || rawPath === '/api/friends/uninvite') {
      if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }
      const value = await readBody(req, res);
      if (!value) return;
      const other = typeof value.id === 'string' ? value.id : '';
      if (!other) { refuse(req, res, 400, 'FRIEND_TARGET_REQUIRED'); return; }
      try {
        if (rawPath === '/api/friends/invite') {
          if (!(await accounts.get(other))) { refuse(req, res, 404, 'ACCOUNT_NOT_FOUND'); return; }
          const at = Date.now();
          await friends.invite(me.id, other, value.code, at);
          pushInvite(other, { code: String(value.code || '').trim().toUpperCase().slice(0, 12), at,
            from: { id: me.id, name: me.name, tag: me.tag } });
        } else await friends.dropInvite(me.id, other, {
          code: typeof value.code === 'string' ? value.code : undefined,
          at: Number.isFinite(value.at) ? value.at : undefined,
        });
        sendJson(req, res, 200, { ok: true, ...(await payload(me.id)) });
      } catch (error) { fail(req, res, error); }
      return;
    }
    const actions = { request: 'request', accept: 'accept', decline: 'decline', remove: 'remove', block: 'block', unblock: 'unblock' };
    const action = rawPath.startsWith('/api/friends/') ? actions[rawPath.slice('/api/friends/'.length)] : null;
    if (!action) { refuse(req, res, 404, 'NOT_FOUND'); return; }
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); refuse(req, res, 405, 'METHOD_NOT_ALLOWED'); return; }
    const value = await readBody(req, res);
    if (!value) return;
    // 通过 QQ 号加好友 (2026-10-29): the client may not know the account id (peers only publish name#tag), but the
    // player knows their friend's QQ — an exact match on the QQ number names exactly one account.
    let other = typeof value.id === 'string' ? value.id : '';
    if (!other && value.qq !== undefined && value.qq !== null) {
      const qq = String(value.qq).replace(/\D/g, '').slice(0, 20);
      if (!qq) { refuse(req, res, 400, 'FRIEND_TARGET_REQUIRED'); return; }
      const found = await accounts.list({ query: qq, limit: 20 });
      const hit = (found.accounts || []).find((account) => account.qq === qq);
      if (!hit) { refuse(req, res, 404, 'ACCOUNT_NOT_FOUND'); return; }
      other = hit.id;
    }
    // 结算界面的「加好友」only knows the match playerId: the registry maps it to the session's account.
    if (!other && value.playerId) {
      const resolved = accountOfPlayer(String(value.playerId));
      if (!resolved) { refuse(req, res, 404, 'ACCOUNT_NOT_FOUND'); return; }
      other = resolved;
    }
    if (!other) { refuse(req, res, 400, 'FRIEND_TARGET_REQUIRED'); return; }
    if (other !== me.id && !(await accounts.get(other))) {
      const lists = friends.list(me.id);
      const canCleanUp = action === 'remove' && lists.friends.includes(other)
        || action === 'unblock' && lists.blocked.includes(other)
        || action === 'decline' && [...lists.incoming, ...lists.outgoing].some((row) => row.id === other);
      if (!canCleanUp) { refuse(req, res, 404, 'ACCOUNT_NOT_FOUND'); return; }
    }
    const direction = value.direction === 'incoming' || value.direction === 'outgoing' ? value.direction : null;
    try {
      await (action === 'request' ? friends.request(me.id, other)
        : action === 'accept' ? await friends.accept(me.id, other)
          : action === 'decline' ? await friends.decline(me.id, other, direction)
            : action === 'remove' ? await friends.remove(me.id, other)
              : action === 'block' ? await friends.block(me.id, other)
                : friends.unblock(me.id, other));
      sendJson(req, res, 200, { ok: true, ...(await payload(me.id)) });
    } catch (error) { fail(req, res, error); }
  };
}
