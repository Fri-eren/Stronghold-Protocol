// 好友 API 客户端 (P3, 2026-10-29): the transport under ui/friends.js. Every call rides the account cookie; a 401 means
// the session ended, so the caller can send the player back to the title instead of showing an empty list.

const ENDPOINT = '/api/friends';

export class FriendApiError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

async function request(path, { method = 'GET', body = undefined } = {}) {
  const init = { method, credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body) };
  let response;
  try { response = await fetch(ENDPOINT + path, init); }
  catch { throw new FriendApiError('NETWORK', 0); }
  let data = null;
  try { data = await response.json(); } catch { /* an HTML error page (proxy, captive portal) */ }
  if (!response.ok || !data || data.ok !== true) {
    throw new FriendApiError(typeof data?.code === 'string' ? data.code : 'INTERNAL', response.status);
  }
  return data;
}

/** { likes, friends, incoming, outgoing, blocked } — every row is a friend card (id, name, tag, avatar, namecardId). */
export const loadFriends = () => request('');

/** Search players by 名字 / 名字#编号 / QQ. @returns {Promise<Array<{ id: string, name: string, tag: string, relation: string }>>} */
export async function searchPlayers(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const data = await request('/search?q=' + encodeURIComponent(q.slice(0, 64)));
  return Array.isArray(data.results) ? data.results : [];
}

/** 轮询用：只取邀请（比整份列表轻）。 */
export async function loadInvites() {
  const data = await request('/invites');
  return Array.isArray(data.invites) ? data.invites : [];
}

/** 通过 QQ 号加好友 (2026-10-29): the server resolves the QQ to the one account that owns it. */
export const requestByQQ = (qq) => request('/request', { method: 'POST', body: { qq: String(qq || '') } });

/** 结算界面按对局 playerId 加好友（服务端用 registry 映射到账号）。 */
export const requestByPlayer = (playerId) => request('/request', { method: 'POST', body: { playerId: String(playerId || '') } });

/** 邀请好友进房 (2026-10-29): the friend's client sees { code } in its invite list and can 加入. */
export const inviteFriend = (id, code) => request('/invite', { method: 'POST', body: { id, code } });

/** 忽略一条收到的邀请。 */
export const dismissInvite = ({ id, code, at }) => request('/uninvite', { method: 'POST', body: { id, code, at } });

/** One of request | accept | decline | remove | block | unblock; resolves to the refreshed lists. */
export const friendAction = (action, id, direction = undefined) =>
  request('/' + action, { method: 'POST', body: { id, direction } });
