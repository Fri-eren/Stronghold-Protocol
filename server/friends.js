// server/friends.js — 好友 / 申请 / 黑名单 (P3, 2026-10-29).
//
// One small JSON file (default .state/server-<PORT>/friends.json) keyed by account id. Friendship is symmetric (both
// sides list each other); a request is directed (sender's `outgoing`, receiver's `incoming`); blocking is directed too —
// the blocked player can still see the blocker in a room, but cannot join a room the blocker hosts and cannot send a
// request. Every write is atomic (temp file in the same directory + rename) so a crash never leaves half a document.

import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const VERSION = 1;
const MAX_LISTS = 200;          // per account per list — a bigger list is a spam signal, not a player
const MAX_INVITES = 8;          // live room invites kept per account; one per inviter, newest first
const INVITE_TTL_MS = 10 * 60 * 1000;  // a room code older than this is not worth showing

export class FriendError extends Error {
  constructor(code, message = code) { super(message); this.code = code; }
}

const empty = () => ({ friends: [], incoming: [], outgoing: [], blocked: [], likes: 0, invites: [] });

/** A fresh in-memory store; `file` null keeps everything in memory (tests, dev). */
export function createFriendStore({ file = null, log = console } = {}) {
  let doc = { version: VERSION, accounts: {} };
  let loading = null;
  let saving = Promise.resolve();
  const entry = (id) => (doc.accounts[id] ||= empty());

  const normalize = (raw) => {
    const accounts = {};
    for (const [id, value] of Object.entries(raw?.accounts || {})) {
      if (!value || typeof value !== 'object') continue;
      const pick = (list) => Array.isArray(list) ? list.filter((row) => row && typeof row.id === 'string')
        .slice(0, MAX_LISTS).map((row) => ({ id: row.id, at: Number.isFinite(row.at) ? row.at : 0 })) : [];
      accounts[id] = {
        friends: Array.isArray(value.friends) ? value.friends.filter((x) => typeof x === 'string').slice(0, MAX_LISTS) : [],
        incoming: pick(value.incoming), outgoing: pick(value.outgoing),
        blocked: Array.isArray(value.blocked) ? value.blocked.filter((x) => typeof x === 'string').slice(0, MAX_LISTS) : [],
        likes: Number.isFinite(value.likes) && value.likes > 0 ? Math.floor(value.likes) : 0,
        invites: Array.isArray(value.invites) ? value.invites
          .filter((row) => row && typeof row.from === 'string' && typeof row.code === 'string')
          .slice(0, MAX_INVITES)
          .map((row) => ({ from: row.from, code: row.code.slice(0, 12), at: Number.isFinite(row.at) ? row.at : 0 })) : [],
      };
    }
    return { version: VERSION, accounts };
  };

  const load = () => (loading ||= (async () => {
    if (!file) return;
    try {
      const raw = await fs.readFile(file, 'utf8');
      doc = normalize(JSON.parse(raw));
    } catch (error) {
      if (error.code !== 'ENOENT') log.warn?.('[friends] could not read', file, error.message);
    }
  })());

  const flush = () => {
    if (!file) return Promise.resolve();
    const body = JSON.stringify(doc, null, 2) + '\n';
    saving = saving.then(async () => {
      const dir = path.dirname(file);
      await fs.mkdir(dir, { recursive: true });
      const tmp = path.join(dir, '.friends-' + process.pid + '-' + randomBytes(6).toString('hex') + '.tmp');
      await fs.writeFile(tmp, body, 'utf8');
      await fs.rename(tmp, file);
    }).catch((error) => log.warn?.('[friends] could not write', file, error.message));
    return saving;
  };

  const list = (id) => { const e = entry(id); return JSON.parse(JSON.stringify(e)); };

  const store = {
    get file() { return file; },
    load: async () => { await load(); return store; },
    list,

    /** 发送好友申请. */
    async request(from, to, at = Date.now()) {
      if (!from || !to || from === to) throw new FriendError('FRIEND_SELF');
      await load();
      const me = entry(from), you = entry(to);
      if (me.blocked.includes(to) || you.blocked.includes(from)) throw new FriendError('FRIEND_BLOCKED');
      if (me.friends.includes(to)) throw new FriendError('ALREADY_FRIENDS');
      if (me.outgoing.some((r) => r.id === to)) throw new FriendError('ALREADY_REQUESTED');
      if (me.outgoing.length >= MAX_LISTS) throw new FriendError('FRIEND_LIST_FULL');
      me.outgoing.push({ id: to, at });
      if (!you.incoming.some((r) => r.id === from)) you.incoming.push({ id: from, at });
      await flush();
      return list(from);
    },

    /** 接受申请（双方互为好友）。 */
    async accept(id, fromId) {
      await load();
      const me = entry(id), you = entry(fromId);
      if (!me.incoming.some((r) => r.id === fromId)) throw new FriendError('NO_REQUEST');
      me.incoming = me.incoming.filter((r) => r.id !== fromId);
      you.outgoing = you.outgoing.filter((r) => r.id !== id);
      me.outgoing = me.outgoing.filter((r) => r.id !== fromId);
      you.incoming = you.incoming.filter((r) => r.id !== id);
      if (!me.friends.includes(fromId)) me.friends.push(fromId);
      if (!you.friends.includes(id)) you.friends.push(id);
      await flush();
      return list(id);
    },

    /** 拒绝 / 撤回申请. Older clients may omit the direction. */
    async decline(id, fromId, direction = null) {
      await load();
      const me = entry(id), you = entry(fromId);
      if (direction !== 'outgoing') {
        me.incoming = me.incoming.filter((r) => r.id !== fromId);
        you.outgoing = you.outgoing.filter((r) => r.id !== id);
      }
      if (direction !== 'incoming') {
        me.outgoing = me.outgoing.filter((r) => r.id !== fromId);
        you.incoming = you.incoming.filter((r) => r.id !== id);
      }
      await flush();
      return list(id);
    },

    /** 移除好友（双方都删）。 */
    async remove(id, otherId) {
      await load();
      const me = entry(id), you = entry(otherId);
      me.friends = me.friends.filter((x) => x !== otherId);
      you.friends = you.friends.filter((x) => x !== id);
      await flush();
      return list(id);
    },

    /** 加入黑名单：解除好友、清掉双向申请。 */
    async block(id, otherId) {
      if (!otherId || id === otherId) throw new FriendError('FRIEND_SELF');
      await load();
      const me = entry(id), you = entry(otherId);
      me.friends = me.friends.filter((x) => x !== otherId);
      you.friends = you.friends.filter((x) => x !== id);
      me.incoming = me.incoming.filter((r) => r.id !== otherId);
      you.outgoing = you.outgoing.filter((r) => r.id !== id);
      me.outgoing = me.outgoing.filter((r) => r.id !== otherId);
      you.incoming = you.incoming.filter((r) => r.id !== id);
      if (!me.blocked.includes(otherId)) me.blocked.push(otherId);
      await flush();
      return list(id);
    },

    /** 移出黑名单. */
    async unblock(id, otherId) {
      await load();
      const me = entry(id);
      me.blocked = me.blocked.filter((x) => x !== otherId);
      await flush();
      return list(id);
    },

    /**
     * 邀请好友进房 (2026-10-29): keep one live invite per inviter on the friend's record. The target reads it from
     * the friends API or its WebSocket notification and shows 加入.
     */
    async invite(from, to, code, at = Date.now()) {
      if (!from || !to || from === to) throw new FriendError('FRIEND_SELF');
      const clean = String(code || '').trim().toUpperCase().slice(0, 12);
      if (!/^[A-Z0-9]{3,12}$/.test(clean)) throw new FriendError('BAD_ROOM_CODE');
      await load();
      const me = entry(from), you = entry(to);
      if (me.blocked.includes(to) || you.blocked.includes(from)) throw new FriendError('FRIEND_BLOCKED');
      you.invites = [{ from, code: clean, at }, ...you.invites.filter((row) => row.from !== from)].slice(0, MAX_INVITES);
      await flush();
      return list(from);
    },

    /**
     * Drop one invite (joined, declined, or cancelled by the inviter).
     * @param {string} id
     * @param {string} fromId
     * @param {{ code?: string, at?: number }} [match]
     */
    async dropInvite(id, fromId, { code, at } = {}) {
      await load();
      const me = entry(id);
      me.invites = me.invites.filter((row) => row.from !== fromId
        || (code !== undefined && row.code !== code) || (at !== undefined && row.at !== at));
      await flush();
      return list(id);
    },

    /** Live invites only (expired ones are filtered out, not deleted — the next write clears them). */
    invites(id, at = Date.now()) {
      return entry(id).invites.filter((row) => at - row.at < INVITE_TTL_MS);
    },

    /** 获赞 +1（好友面板右上角那个数字）。 */
    async like(id) {
      await load();
      entry(id).likes += 1;
      await flush();
      return entry(id).likes;
    },

    /** True when `a` may not join a room hosted by `b` (b blocked a). */
    async blocks(blocker, blocked) { await load(); return entry(blocker).blocked.includes(blocked); },
  };
  return store;
}
