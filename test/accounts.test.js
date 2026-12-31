// QQ accounts (server/accounts.js, server/http/account.js): registration, the four-digit 编号, login by QQ number or
// 名字#编号, password hashing, cookie sessions, the JSON file, and the HTTP contract the title screen's panel uses.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ACCOUNT_COOKIE, SESSION_TTL_MS, AccountError, accountAvatarPath, createAccountStore, normalizeAccountName, normalizeQQ,
  parseLoginIdentifier,
} from '../server/accounts.js';
import { createRequestHandler } from '../server/http/routes.js';
import { createIpBanStore } from '../server/http/ipBans.js';
import { AVATAR_TTL_MS, QQ_AVATAR_URL, createAvatarHandler } from '../server/http/avatar.js';
import { createAccountHandler, readCookie, sessionCookie } from '../server/http/account.js';

const quiet = { warn() {}, error: assert.fail };
const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sp-accounts-'));

/** A fresh in-memory store. */
async function memoryStore() {
  const store = createAccountStore({ log: quiet });
  await store.load();
  return store;
}

test('identifier parsing: QQ numbers, 名字#编号, and everything else', () => {
  assert.deepEqual(normalizeQQ(' 12345 '), '12345');
  assert.deepEqual(normalizeQQ('１２３４５'), '12345', 'full-width digits (an IME) fold');
  assert.equal(normalizeQQ('01234'), null, 'no leading zero');
  assert.equal(normalizeQQ('1234'), null, 'too short');
  assert.equal(normalizeQQ('1234567890123'), null, 'too long');
  assert.deepEqual(parseLoginIdentifier('12345678'), { kind: 'qq', qq: '12345678' });
  assert.deepEqual(parseLoginIdentifier('博士#1234'), { kind: 'tag', name: '博士', tag: '1234' });
  assert.deepEqual(parseLoginIdentifier('a#b#0042'), { kind: 'tag', name: 'a#b', tag: '0042' }, 'the name may contain #');
  assert.equal(parseLoginIdentifier('博士#12'), null);
  assert.equal(parseLoginIdentifier('#1234'), null);
  assert.equal(parseLoginIdentifier(''), null);
});

test('account names: the WebSocket normalization plus moderation, capped at 12', () => {
  assert.deepEqual(normalizeAccountName('  博士  '), { name: '博士' });
  assert.equal(normalizeAccountName('x'.repeat(13)).error, 'INVALID_NAME');
  assert.equal(normalizeAccountName('   ').error, 'INVALID_NAME');
  assert.equal(normalizeAccountName(42).error, 'INVALID_NAME');
});

test('registration: one QQ per account, names may repeat, the four-digit tag is the login handle', async () => {
  const store = await memoryStore();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  assert.match(a.id, /^[\w-]{10,}$/);
  assert.equal(a.name, '博士');
  assert.match(a.tag, /^\d{4}$/);
  assert.equal(a.qq, '12345678');
  assert.ok(!('hash' in a) && !('salt' in a), 'the public projection carries no credentials');

  await assert.rejects(store.register({ name: '另一个', qq: '12345678', password: 'secret123' }),
    (e) => e instanceof AccountError && e.code === 'QQ_TAKEN');

  // the same name is fine; the second account gets a different tag
  const b = await store.register({ name: '博士', qq: '87654321', password: 'another12' });
  assert.equal(b.name, '博士');
  assert.notEqual(b.tag, a.tag);

  await assert.rejects(store.register({ name: '短', qq: '23456789', password: '123' }),
    (e) => e.code === 'WEAK_PASSWORD');
  await assert.rejects(store.register({ name: '短', qq: '0123456', password: 'secret123' }),
    (e) => e.code === 'INVALID_QQ');
});

test('login: QQ number or 名字#编号, both passwords checked with scrypt (never stored in clear)', async () => {
  const dir = tmpdir();
  const file = path.join(dir, 'accounts.json');
  const store = createAccountStore({ file, log: quiet });
  await store.load();
  const a = await store.register({ name: '阿米娅', qq: '12345678', password: 'secret123' });

  assert.equal((await store.login({ identifier: '12345678', password: 'secret123' })).id, a.id);
  assert.equal((await store.login({ identifier: `阿米娅#${a.tag}`, password: 'secret123' })).id, a.id);
  assert.equal((await store.login({ identifier: ' １２３４５６７８ ', password: 'secret123' })).id, a.id, 'full-width login folds');

  for (const [identifier, password] of [['12345678', 'wrong-pass'], [`阿米娅#${a.tag}`, 'wrong-pass'],
    ['99999999', 'secret123'], ['阿米娅#9999', 'secret123'], ['nonsense', 'secret123']]) {
    await assert.rejects(store.login({ identifier, password }), (e) => e.code === 'BAD_CREDENTIALS', `${identifier}`);
  }

  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes('secret123'), 'the file holds no password');
  assert.ok(/"hash":"[a-f0-9]{128}"/.test(raw), 'a scrypt hash (64 bytes) with a per-account salt');

  // a new store over the same file sees the same account and can log in
  const reopened = createAccountStore({ file, log: quiet });
  await reopened.load();
  assert.equal((await reopened.login({ identifier: `阿米娅#${a.tag}`, password: 'secret123' })).id, a.id);
  assert.deepEqual(reopened.stats(), { accounts: 1 });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('session tokens: signed, expiring, useless when tampered with', async () => {
  const store = await memoryStore();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const token = store.issueToken(a.id);
  assert.equal(store.verifyToken(token), a.id);
  assert.equal(store.accountFromToken(token).name, '博士');
  assert.equal(store.verifyToken(`${token}x`), null, 'tampered signature');
  assert.equal(store.verifyToken(token.slice(token.indexOf('.') + 1)), null, 'no payload');
  assert.equal(store.verifyToken(''), null);
  assert.equal(store.verifyToken(null), null);

  // the same store, a clock past the expiry
  let at = 1000;
  const clocked = createAccountStore({ log: quiet, now: () => at });
  await clocked.load();
  const b = await clocked.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const old = clocked.issueToken(b.id);
  assert.equal(clocked.verifyToken(old), b.id);
  at = 1000 + SESSION_TTL_MS + 1;
  assert.equal(clocked.verifyToken(old), null, 'expired');
});

test('cookies: readCookie / sessionCookie flags', () => {
  assert.equal(readCookie('a=1; sp_acct=abc.def; b=2', ACCOUNT_COOKIE), 'abc.def');
  assert.equal(readCookie('sp_acct=; x=1', ACCOUNT_COOKIE), '');
  assert.equal(readCookie(undefined, ACCOUNT_COOKIE), '');
  const req = { headers: {}, socket: {} };
  assert.match(sessionCookie(req, 'tok', 60), /^sp_acct=tok; Path=\/; HttpOnly; SameSite=Lax; Max-Age=60$/);
  assert.ok(!sessionCookie(req, 'tok', 60).includes('Secure'), 'plain HTTP has no Secure flag');
  const https = { headers: { 'x-forwarded-proto': 'https' }, socket: {} };
  assert.ok(sessionCookie(https, 'tok', 60).includes('; Secure'));
  assert.match(sessionCookie(req, '', 0), /Max-Age=0$/);
});

test('Handler: register → cookie → me, logout, login, and refusals', async () => {
  const store = await memoryStore();
  const handler = createAccountHandler({ accounts: store, log: quiet });
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    handler(req, res, (req.url || '').split('?')[0]).catch((e) => { res.writeHead(500); res.end(JSON.stringify({ error: String(e) })); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (pathname, init = {}) => fetch(`${base}${pathname}`, init);
  const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  try {
    let res = await call('/api/account/me');
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true, account: null });

    res = await call('/api/account/register', json({ name: '博士', qq: '12345678', password: 'secret123' }));
    assert.equal(res.status, 201);
    const registered = await res.json();
    assert.equal(registered.ok, true);
    assert.match(registered.account.tag, /^\d{4}$/);
    const cookie = res.headers.get('set-cookie') || '';
    assert.match(cookie, new RegExp(`^${ACCOUNT_COOKIE}=`));
    assert.match(cookie, /HttpOnly/);
    const session = cookie.split(';')[0];

    res = await call('/api/account/me', { headers: { cookie: session } });
    assert.deepEqual((await res.json()).account.id, registered.account.id);

    // duplicate QQ
    res = await call('/api/account/register', json({ name: '别人', qq: '12345678', password: 'secret123' }));
    assert.equal(res.status, 409);
    assert.equal((await res.json()).code, 'QQ_TAKEN');

    // wrong password
    res = await call('/api/account/login', json({ identifier: '12345678', password: 'nope-na' }));
    assert.equal(res.status, 401);
    assert.equal((await res.json()).code, 'BAD_CREDENTIALS');

    // name#tag works
    res = await call('/api/account/login', json({ identifier: `博士#${registered.account.tag}`, password: 'secret123' }));
    assert.equal(res.status, 200);

    // logout clears the cookie
    res = await call('/api/account/logout', json({}));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('set-cookie') || '', /Max-Age=0/);

    // JSON required, cross-site refused
    res = await call('/api/account/login', { method: 'POST', body: 'identifier=x&password=y' });
    assert.equal(res.status, 415);
    res = await call('/api/account/login', { ...json({ identifier: 'x', password: 'y' }), headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(res.status, 403);

    // GET on a POST route
    res = await call('/api/account/login');
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'POST');
  } finally { await new Promise((r) => server.close(r)); }
});

test('Handler: ten failed logins from one address slow guessing down', async () => {
  const store = await memoryStore();
  await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  let at = 0;
  const handler = createAccountHandler({ accounts: store, log: quiet, now: () => at });
  const server = http.createServer((req, res) => {
    handler(req, res, (req.url || '').split('?')[0]).catch(() => { res.writeHead(500); res.end('{}'); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/api/account/login`;
  const attempt = () => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: '12345678', password: 'wrong-pass' }) });
  try {
    for (let i = 0; i < 10; i++) assert.equal((await attempt()).status, 401, `attempt ${i + 1}`);
    const blocked = await attempt();
    assert.equal(blocked.status, 429);
    assert.equal((await blocked.json()).code, 'RATE_LIMITED');
    // the window passes
    at = 10 * 60 * 1000 + 1;
    assert.equal((await attempt()).status, 401);
  } finally { await new Promise((r) => server.close(r)); }
});

test('routes: /api/account/* reaches the service only when the server has one', async () => {
  const dispatch = async (accounts) => {
    const handler = createRequestHandler({
      serveStatic: async (req, res) => { res.writeHead(404); res.end('static'); },
      health: { startedAt: Date.now(), network: { connectionCount: 0 }, registry: { size: 0 }, lobby: { stats: () => ({}) } },
      ipBans: createIpBanStore({ log: quiet }), log: quiet, accounts,
    });
    const server = http.createServer(handler);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/account/me`);
    const body = await res.text();
    await new Promise((r) => server.close(r));
    return { status: res.status, body };
  };
  const off = await dispatch(null);
  assert.equal(off.status, 404);
  assert.equal(off.body, 'static', 'without the service the path is an unknown static request');

  const store = await memoryStore();
  const on = await dispatch(store);
  assert.equal(on.status, 200);
  assert.deepEqual(JSON.parse(on.body), { ok: true, account: null });
});

test('avatar paths: accountAvatarPath / qqOf (the QQ number stays server-side)', async () => {
  assert.equal(accountAvatarPath(null), null);
  assert.equal(accountAvatarPath(''), null);
  assert.equal(accountAvatarPath('a b/c'), '/api/avatar/a%20b%2Fc');
  assert.equal(QQ_AVATAR_URL('1262967709'), 'https://q1.qlogo.cn/g?b=qq&nk=1262967709&s=160');

  const store = await memoryStore();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  assert.equal(store.qqOf(a.id), '12345678');
  assert.equal(store.qqOf('nobody'), null);
  assert.equal(store.qqOf(null), null);
  assert.ok(!JSON.stringify(a).includes('/api/avatar/'), 'the public projection carries no avatar path');
});

/** Serve one avatar handler on a throwaway server; resolves to a call helper. */
async function avatarServer(handler) {
  const server = http.createServer((req, res) => {
    handler(req, res, (req.url || '').split('?')[0]).catch(() => { res.writeHead(500); res.end(); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

test('avatar: the QQ picture is proxied, cached, and asked once per window', async () => {
  const store = await memoryStore();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  let at = 1_000_000;
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return {
      ok: true, status: 200,
      headers: { get: (name) => (name === 'content-type' ? 'image/jpeg' : name === 'content-length' ? String(bytes.length) : null) },
      arrayBuffer: async () => bytes,
    };
  };
  const handler = createAvatarHandler({ accounts: store, fetchImpl, now: () => at, log: quiet });
  const { base, close } = await avatarServer(handler);
  const avatar = accountAvatarPath(a.id);
  try {
    let res = await fetch(base + avatar);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/jpeg');
    assert.equal(res.headers.get('cache-control'), `public, max-age=${Math.floor(AVATAR_TTL_MS / 1000)}`);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
    assert.deepEqual(calls, [QQ_AVATAR_URL('12345678')]);
    assert.ok(!calls[0].includes('博士'), 'the upstream URL carries the QQ number only');

    // the second request is answered from memory (no second upstream fetch)
    res = await fetch(base + avatar);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
    assert.equal(calls.length, 1);

    // HEAD: same headers, no body
    res = await fetch(base + avatar, { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-length'), String(bytes.length));
    assert.equal(await res.text(), '');

    // TTL: the next request revalidates upstream
    at += AVATAR_TTL_MS + 1;
    await fetch(base + avatar);
    assert.equal(calls.length, 2);

    // methods, unknown accounts, malformed paths
    assert.equal((await fetch(base + avatar, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`${base}/api/avatar/unknown-account`)).status, 404);
    assert.equal((await fetch(`${base}/api/avatar/`)).status, 404);
    assert.equal(calls.length, 2, 'an unknown account never reaches the upstream');
  } finally { await close(); }
});

test('avatar: an upstream failure keeps the last picture, then answers 404', async () => {
  const store = await memoryStore();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const bytes = Buffer.from([1, 2, 3, 4]);
  let at = 1_000_000;
  let healthy = true;
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (!healthy) throw new Error('network down');
    return {
      ok: true, status: 200,
      headers: { get: (name) => (name === 'content-type' ? 'image/jpeg' : null) },
      arrayBuffer: async () => bytes,
    };
  };
  const handler = createAvatarHandler({ accounts: store, fetchImpl, now: () => at, log: { warn() {}, error: assert.fail } });
  const { base, close } = await avatarServer(handler);
  const avatar = accountAvatarPath(a.id);
  try {
    assert.equal((await fetch(base + avatar)).status, 200);
    healthy = false;
    at += AVATAR_TTL_MS + 1;
    // the stale copy outlives the failed revalidation (a short max-age, so the browser asks again soon)
    let res = await fetch(base + avatar);
    assert.equal(res.status, 200);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
    assert.match(res.headers.get('cache-control'), /max-age=60/i);
    assert.equal(calls, 2);

    // a non-image answer is not served as an avatar
    const handler2 = createAvatarHandler({ accounts: store, now: () => at, log: quiet,
      fetchImpl: async () => ({ ok: true, headers: { get: () => 'text/html' }, arrayBuffer: async () => Buffer.from('nope') }) });
    const other = await avatarServer(handler2);
    try { assert.equal((await fetch(other.base + avatar)).status, 404); } finally { await other.close(); }

    // a week of failures: the copy is gone and the account answers 404 (still no QQ number anywhere)
    at += 8 * 24 * 60 * 60 * 1000;
    res = await fetch(base + avatar);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { ok: false, code: 'NOT_FOUND' });
  } finally { await close(); }
});

test('routes: /api/avatar/* is dispatched only when the server has accounts', async () => {
  const dispatch = async (accounts) => {
    const handler = createRequestHandler({
      serveStatic: async (req, res) => { res.writeHead(404); res.end('static'); },
      health: { startedAt: Date.now(), network: { connectionCount: 0 }, registry: { size: 0 }, lobby: { stats: () => ({}) } },
      ipBans: createIpBanStore({ log: quiet }), log: quiet, accounts,
    });
    const server = http.createServer(handler);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/avatar/nobody`);
    const body = await res.text();
    await new Promise((r) => server.close(r));
    return { status: res.status, body };
  };
  const off = await dispatch(null);
  assert.equal(off.status, 404);
  assert.equal(off.body, 'static', 'without the account service the path is an unknown static request');

  const on = await dispatch(await memoryStore());
  assert.equal(on.status, 404);
  assert.deepEqual(JSON.parse(on.body), { ok: false, code: 'NOT_FOUND' }, 'an unknown account never touches the network');
});

test('修改昵称 / 修改密码 (2026-10-29): the display name changes and keeps a free #tag, the password needs the current one', async () => {
  const store = await memoryStore();
  const reg = await store.register({ name: '区完了', qq: '1262967709', password: 'secret-pass-1' });
  assert.equal(reg.tag.length, 4);
  // rename: the pair is always free, the name is normalized
  const renamed = await store.rename({ id: reg.id, name: '  新名字  ' });
  assert.equal(renamed.account.name, '新名字');
  assert.match(renamed.account.tag, /^\d{4}$/);
  const same = await store.rename({ id: reg.id, name: '新名字' });
  assert.equal(same.account.tag, renamed.account.tag, 'renaming to the same name keeps the tag');
  await assert.rejects(store.rename({ id: reg.id, name: '   ' }), (e) => e.code === 'INVALID_NAME');
  await assert.rejects(store.rename({ id: 'nope', name: 'x' }), (e) => e.code === 'ACCOUNT_NOT_FOUND');
  // password: the current one is required, the old one stops working, a new session is issued
  const oldToken = store.issueToken(reg.id);
  assert.ok(store.accountFromToken(oldToken), 'a live session before the change');
  await assert.rejects(store.changePassword({ id: reg.id, current: 'wrong', next: 'secret-pass-2' }), (e) => e.code === 'BAD_PASSWORD');
  await assert.rejects(store.changePassword({ id: reg.id, current: 'secret-pass-1', next: 'x' }), (e) => e.code === 'WEAK_PASSWORD');
  const out = await store.changePassword({ id: reg.id, current: 'secret-pass-1', next: 'secret-pass-2' });
  assert.equal(out.account.id, reg.id);
  assert.equal(store.accountFromToken(oldToken), null, 'the session issued before the change is orphaned');
  assert.ok(store.accountFromToken(store.issueToken(reg.id)), 'a fresh session works');
  await assert.rejects(store.login({ identifier: '1262967709', password: 'secret-pass-1' }), (e) => e.code === 'BAD_CREDENTIALS');
  assert.ok(await store.login({ identifier: '1262967709', password: 'secret-pass-2' }), 'the new password logs in');
});


test('名片 / 名字外观 (P2): ids validated against the catalogue, stored per account, defaults otherwise', async () => {
  const { NAME_CARDS, NAME_STYLES, nameCardOf, nameStyleOf } = await import('../shared/cosmetics.js');
  assert.ok(NAME_CARDS.length >= 2 && NAME_STYLES.length >= 2);
  assert.equal(nameCardOf('nope').id, 'default', 'an unknown id falls back, never throws');
  assert.equal(nameStyleOf(undefined).id, 'default');
  const store = await memoryStore();
  const reg = await store.register({ name: '区完了', qq: '1234567890', password: 'secret-pass-1' });
  assert.deepEqual([reg.namecardId, reg.nameStyleId], ['default', 'default'], 'a new account starts on the defaults');
  const out = await store.setCosmetics({ id: reg.id, namecardId: 'card-night', nameStyleId: 'style-gold' });
  assert.deepEqual([out.account.namecardId, out.account.nameStyleId], ['card-night', 'style-gold']);
  const kept = await store.setCosmetics({ id: reg.id, nameStyleId: 'style-mint' });
  assert.deepEqual([kept.account.namecardId, kept.account.nameStyleId], ['card-night', 'style-mint'], 'an absent field keeps its value');
  await assert.rejects(store.setCosmetics({ id: reg.id, namecardId: 'nope' }), (e) => e.code === 'UNKNOWN_NAMECARD');
  await assert.rejects(store.setCosmetics({ id: reg.id, nameStyleId: 'nope' }), (e) => e.code === 'UNKNOWN_NAMESTYLE');
});

