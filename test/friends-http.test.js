// 好友 API (server/http/friends.js, P3): the cookie names the caller; lists, search and the six actions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccountStore, ACCOUNT_COOKIE } from '../server/accounts.js';
import { createFriendStore } from '../server/friends.js';
import { createFriendsHandler } from '../server/http/friends.js';

const quiet = { warn() {}, error() {} };

function fakeRes() {
  return { statusCode: 0, headers: {}, body: null,
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    end(raw) { this.body = raw ? JSON.parse(raw) : null; } };
}

async function call(handler, { method = 'GET', path, query = '', cookie = '', body = null }) {
  const req = { method, headers: cookie ? { cookie } : {} };
  if (body !== null) {
    const raw = Buffer.from(JSON.stringify(body));
    req[Symbol.asyncIterator] = async function* () { yield raw; };
  }
  const res = fakeRes();
  await handler(req, res, path, query);
  return res;
}

test('好友 API：401 / 列表 / 搜索 / 申请 / 接受 / 拉黑', async () => {
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const friends = await createFriendStore({ log: quiet }).load();
  const handler = createFriendsHandler({ accounts, friends, log: quiet });
  const a = await accounts.register({ name: '区完了', qq: '1262967709', password: 'secret-pass-1' });
  const b = await accounts.register({ name: '阿米娅', qq: '1262967710', password: 'secret-pass-2' });
  const cookieA = `${ACCOUNT_COOKIE}=${encodeURIComponent(accounts.issueToken(a.id))}`;
  const cookieB = `${ACCOUNT_COOKIE}=${encodeURIComponent(accounts.issueToken(b.id))}`;

  const anon = await call(handler, { path: '/api/friends' });
  assert.equal(anon.statusCode, 401);

  const empty = await call(handler, { path: '/api/friends', cookie: cookieA });
  assert.equal(empty.statusCode, 200);
  assert.deepEqual([empty.body.friends, empty.body.incoming, empty.body.blocked, empty.body.likes], [[], [], [], 0]);

  const found = await call(handler, { path: '/api/friends/search', query: 'q=' + encodeURIComponent('阿米娅'), cookie: cookieA });
  assert.equal(found.body.results.length, 1);
  assert.deepEqual([found.body.results[0].name, found.body.results[0].relation], ['阿米娅', 'none']);

  const sent = await call(handler, { method: 'POST', path: '/api/friends/request', cookie: cookieA, body: { id: b.id } });
  assert.equal(sent.statusCode, 200);
  assert.deepEqual(sent.body.outgoing.map((r) => r.id), [b.id]);
  const inbox = await call(handler, { path: '/api/friends', cookie: cookieB });
  assert.deepEqual(inbox.body.incoming.map((r) => r.id), [a.id]);

  await friends.request(b.id, a.id);
  const withdrawn = await call(handler, { method: 'POST', path: '/api/friends/decline', cookie: cookieB,
    body: { id: a.id, direction: 'outgoing' } });
  assert.equal(withdrawn.statusCode, 200);
  assert.deepEqual(withdrawn.body.outgoing, []);
  assert.deepEqual(withdrawn.body.incoming.map((r) => r.id), [a.id]);

  const accepted = await call(handler, { method: 'POST', path: '/api/friends/accept', cookie: cookieB, body: { id: a.id } });
  assert.equal(accepted.statusCode, 200);
  assert.deepEqual(accepted.body.friends.map((r) => r.id), [a.id]);
  const mine = await call(handler, { path: '/api/friends', cookie: cookieA });
  assert.deepEqual(mine.body.friends.map((r) => r.id), [b.id]);
  assert.equal(mine.body.friends[0].name, '阿米娅');

  const blocked = await call(handler, { method: 'POST', path: '/api/friends/block', cookie: cookieA, body: { id: b.id } });
  assert.deepEqual([blocked.body.friends, blocked.body.blocked.map((r) => r.id)], [[], [b.id]]);
  const refused = await call(handler, { method: 'POST', path: '/api/friends/request', cookie: cookieB, body: { id: a.id } });
  assert.equal(refused.statusCode, 403);
  assert.equal(refused.body.code, 'FRIEND_BLOCKED');
});

test('通过 QQ 号加好友：精确命中账号，未知 QQ 404', async () => {
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const friends = await createFriendStore({ log: quiet }).load();
  const handler = createFriendsHandler({ accounts, friends, log: quiet });
  const a = await accounts.register({ name: '区完了', qq: '1262967709', password: 'secret-pass-1' });
  const b = await accounts.register({ name: '阿米娅', qq: '1262967710', password: 'secret-pass-2' });
  const cookie = `${ACCOUNT_COOKIE}=${encodeURIComponent(accounts.issueToken(a.id))}`;
  const ok = await call(handler, { method: 'POST', path: '/api/friends/request', cookie, body: { qq: ' 1262967710 ' } });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(ok.body.outgoing.map((r) => r.id), [b.id], 'the QQ resolved to the right account');
  const missing = await call(handler, { method: 'POST', path: '/api/friends/request', cookie, body: { qq: '999999999' } });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.body.code, 'ACCOUNT_NOT_FOUND');
});


test('在线状态与按 playerId 加好友：registry 里有会话的好友算在线', async () => {
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const friends = await createFriendStore({ log: quiet }).load();
  const a = await accounts.register({ name: '区完了', qq: '1262967709', password: 'secret-pass-1' });
  const b = await accounts.register({ name: '阿米娅', qq: '1262967710', password: 'secret-pass-2' });
  // b is connected under match playerId p_b; a is not connected
  const sessions = new Map([['p_b', { connected: true, account: { id: b.id, name: b.name, tag: b.tag } }]]);
  const registry = { byPlayerId: sessions, byId: (pid) => sessions.get(pid) || null };
  const handler = createFriendsHandler({ accounts, friends, registry, log: quiet });
  const cookie = `${ACCOUNT_COOKIE}=${encodeURIComponent(accounts.issueToken(a.id))}`;
  await friends.request(a.id, b.id);
  await friends.accept(b.id, a.id);
  const lists = await call(handler, { path: '/api/friends', cookie });
  assert.equal(lists.body.friends.length, 1);
  assert.equal(lists.body.friends[0].online, true, 'a connected friend is online');
  const other = await accounts.register({ name: '凯尔希', qq: '1262967711', password: 'secret-pass-3' });
  const off = await call(handler, { method: 'POST', path: '/api/friends/request', cookie, body: { playerId: 'p_unknown' } });
  assert.equal(off.statusCode, 404);
  const c = await accounts.register({ name: '陈', qq: '1262967712', password: 'secret-pass-4' });
  sessions.set('p_c', { connected: true, account: { id: c.id, name: c.name, tag: c.tag } });
  const byPlayer = await call(handler, { method: 'POST', path: '/api/friends/request', cookie, body: { playerId: 'p_c' } });
  assert.equal(byPlayer.statusCode, 200);
  assert.deepEqual(byPlayer.body.outgoing.map((r) => r.id), [c.id]);
});


test('邀请好友进房：出现在对方的 invites 里，可忽略；被拉黑时 403', async () => {
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const friends = await createFriendStore({ log: quiet }).load();
  const handler = createFriendsHandler({ accounts, friends, log: quiet });
  const a = await accounts.register({ name: '区完了', qq: '1262967709', password: 'secret-pass-1' });
  const b = await accounts.register({ name: '阿米娅', qq: '1262967710', password: 'secret-pass-2' });
  const cookieA = `${ACCOUNT_COOKIE}=${encodeURIComponent(accounts.issueToken(a.id))}`;
  const cookieB = `${ACCOUNT_COOKIE}=${encodeURIComponent(accounts.issueToken(b.id))}`;
  await friends.request(a.id, b.id);
  await friends.accept(b.id, a.id);
  const sent = await call(handler, { method: 'POST', path: '/api/friends/invite', cookie: cookieA, body: { id: b.id, code: 'ab12' } });
  assert.equal(sent.statusCode, 200);
  const inbox = await call(handler, { path: '/api/friends', cookie: cookieB });
  assert.equal(inbox.body.invites.length, 1);
  assert.deepEqual([inbox.body.invites[0].code, inbox.body.invites[0].name], ['AB12', '区完了']);
  const original = inbox.body.invites[0];
  const bad = await call(handler, { method: 'POST', path: '/api/friends/invite', cookie: cookieA, body: { id: b.id, code: 'x' } });
  assert.equal(bad.statusCode, 400);
  await friends.invite(a.id, b.id, original.code, original.at + 1);
  const stale = await call(handler, { method: 'POST', path: '/api/friends/uninvite', cookie: cookieB,
    body: { id: a.id, code: original.code, at: original.at } });
  assert.equal(stale.body.invites.length, 1, 'dismissing the old invite keeps its replacement');
  const dismissed = await call(handler, { method: 'POST', path: '/api/friends/uninvite', cookie: cookieB,
    body: { id: a.id, code: original.code, at: original.at + 1 } });
  assert.deepEqual(dismissed.body.invites, []);
  await friends.block(a.id, b.id);
  const blocked = await call(handler, { method: 'POST', path: '/api/friends/invite', cookie: cookieA, body: { id: b.id, code: 'AB12' } });
  assert.equal(blocked.statusCode, 403);
});


test('邀请轮询接口：只返回邀请，带邀请者卡片', async () => {
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const friends = await createFriendStore({ log: quiet }).load();
  const handler = createFriendsHandler({ accounts, friends, log: quiet });
  const a = await accounts.register({ name: '区完了', qq: '1262967709', password: 'secret-pass-1' });
  const b = await accounts.register({ name: '阿米娅', qq: '1262967710', password: 'secret-pass-2' });
  const cookieB = `${ACCOUNT_COOKIE}=${encodeURIComponent(accounts.issueToken(b.id))}`;
  const empty = await call(handler, { path: '/api/friends/invites', cookie: cookieB });
  assert.deepEqual(empty.body.invites, []);
  await friends.invite(a.id, b.id, 'ab12');
  const one = await call(handler, { path: '/api/friends/invites', cookie: cookieB });
  assert.equal(one.body.invites.length, 1);
  assert.deepEqual([one.body.invites[0].code, one.body.invites[0].name], ['AB12', '区完了']);
});


test('邀请会推送到目标账号的在线连接（friends.invite）', async () => {
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const friends = await createFriendStore({ log: quiet }).load();
  const a = await accounts.register({ name: '区完了', qq: '1262967709', password: 'secret-pass-1' });
  const b = await accounts.register({ name: '阿米娅', qq: '1262967710', password: 'secret-pass-2' });
  const sent = [];
  const socket = { readyState: 1, send(raw) { sent.push(JSON.parse(raw)); } };
  const sessions = new Map([['p_b', { connected: true, account: { id: b.id, name: b.name, tag: b.tag }, ws: socket }]]);
  const registry = { byPlayerId: sessions, byId: (pid) => sessions.get(pid) || null };
  const handler = createFriendsHandler({ accounts, friends, registry, log: quiet });
  const cookie = `${ACCOUNT_COOKIE}=${encodeURIComponent(accounts.issueToken(a.id))}`;
  const out = await call(handler, { method: 'POST', path: '/api/friends/invite', cookie, body: { id: b.id, code: 'ab12' } });
  assert.equal(out.statusCode, 200);
  const frame = sent.find((msg) => msg.t === 'friends.invite');
  assert.ok(frame, 'the target socket received the invite');
  assert.deepEqual([frame.code, frame.from.name], ['AB12', '区完了']);
  assert.equal(frame.at, friends.invites(b.id)[0].at);
});

