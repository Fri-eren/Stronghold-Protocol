// Account administration (server/accounts.js administration methods, server/accountAdmin.js): ban / unban, password
// reset, deletion, the credential revision that kills old cookies, the loopback HTTP contract and its audit log.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AccountError, accountAvatarPath, activeBan, adminAccount, createAccountStore,
} from '../server/accounts.js';
import { createAccountAudit, listenAccountAdmin } from '../server/accountAdmin.js';
import { createAccountDataStore } from '../server/accountData.js';
import { accountAdminTokenFrom, accountAdminWebFrom, roomAdminTokenFrom } from '../server/http/config.js';
import { CLOSE } from '../server/net.js';

const quiet = { info() {}, warn() {}, error: assert.fail };
const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sp-account-admin-'));
const TOKEN = 'test-account-admin-token-0123456789abcdef';

/** A fresh in-memory store. */
async function memoryStore() {
  const store = createAccountStore({ log: quiet });
  await store.load();
  return store;
}

/** A network stub that records which sessions a predicate selected (the real Network.endSessions contract). */
function sessionStub(sessions) {
  const ended = [];
  return {
    ended,
    network: {
      endSessions(match, code, reason) {
        const hits = sessions.filter((s) => match(s));
        for (const s of hits) ended.push({ session: s, code, reason });
        return hits.length;
      },
    },
  };
}

test('ban: login refuses BANNED with the reason and expiry, and the old cookie stops naming the account', async () => {
  const store = await memoryStore();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const token = store.issueToken(a.id);
  assert.equal(store.accountFromToken(token)?.id, a.id);

  const until = Date.now() + 86_400_000;
  const banned = await store.ban({ id: a.id, reason: '外挂', until, by: 'operator' });
  assert.equal(banned.rev, 1);
  assert.deepEqual(banned.banned, { at: banned.banned.at, until, reason: '外挂', by: 'operator' });

  await assert.rejects(store.login({ identifier: '12345678', password: 'secret123' }), (error) => {
    assert.ok(error instanceof AccountError);
    assert.equal(error.code, 'BANNED');
    assert.equal(error.info.until, until);
    assert.equal(error.info.reason, '外挂');
    return true;
  });
  // The signature is still valid — the revision is what revokes it, and a banned account never resolves.
  assert.equal(store.verifyToken(token), a.id);
  assert.equal(store.accountFromToken(token), null);
  assert.equal(store.issueToken(a.id) !== null, true, 'a fresh token exists, but accountFromToken still refuses');
  assert.equal(store.accountFromToken(store.issueToken(a.id)), null);
});

test('unban: login works again, but cookies issued before the ban stay dead', async () => {
  const store = await memoryStore();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const before = store.issueToken(a.id);
  await store.ban({ id: a.id, reason: '误封' });
  const afterUnban = await store.unban({ id: a.id });
  assert.equal(afterUnban.banned, null);
  assert.equal(afterUnban.rev, 2, 'the ban and the unban both moved the revision');
  assert.equal(store.accountFromToken(before), null, 'the pre-ban cookie is not resurrected');

  const fresh = await store.login({ identifier: '12345678', password: 'secret123' });
  assert.equal(fresh.id, a.id);
  const token = store.issueToken(a.id);
  assert.equal(store.accountFromToken(token).name, '博士');
});

test('a temporary ban lifts by itself once its deadline passes (no write needed)', async () => {
  let at = 1_700_000_000_000;
  const store = createAccountStore({ log: quiet, now: () => at });
  await store.load();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  await store.ban({ id: a.id, reason: '冷静一下', until: at + 60_000 });
  await assert.rejects(store.login({ identifier: '12345678', password: 'secret123' }), (e) => e.code === 'BANNED');

  at += 60_001;
  const ban = { at: 1_700_000_000_000, until: 1_700_000_100_000, reason: 'x', by: null };
  assert.ok(activeBan({ ban }, ban.until - 1), 'in force until its deadline');
  assert.equal(activeBan({ ban }, ban.until), null, 'the deadline itself is already over');
  assert.ok(activeBan({ ban: { ...ban, until: null } }, 1e15), 'no deadline: permanent');
  assert.equal(activeBan({ ban: null }, 1e15), null);
  assert.equal(activeBan(null, 1e15), null);
  assert.equal((await store.login({ identifier: '12345678', password: 'secret123' })).id, a.id);
  assert.equal((await store.get(a.id)).banned, null, 'the record keeps the ban, the admin view shows it as over');
});

test('ban input: an expiry in the past, an unknown id and a bad until are refused', async () => {
  const store = await memoryStore();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  await assert.rejects(store.ban({ id: a.id, until: Date.now() - 1000 }), (e) => e.code === 'INVALID_UNTIL');
  await assert.rejects(store.ban({ id: a.id, until: Number.NaN }), (e) => e.code === 'INVALID_UNTIL');
  await assert.rejects(store.ban({ id: 'nope' }), (e) => e.code === 'ACCOUNT_NOT_FOUND');
  await assert.rejects(store.unban({ id: 'nope' }), (e) => e.code === 'ACCOUNT_NOT_FOUND');
  await assert.rejects(store.resetPassword({ id: 'nope' }), (e) => e.code === 'ACCOUNT_NOT_FOUND');
  await assert.rejects(store.remove({ id: 'nope' }), (e) => e.code === 'ACCOUNT_NOT_FOUND');
  assert.deepEqual(store.stats(), { accounts: 1 }, 'a refused ban changed nothing');
  assert.equal((await store.get(a.id)).rev, 0);
  // the reason is bounded, never unbounded operator input
  const banned = await store.ban({ id: a.id, reason: 'x'.repeat(500) });
  assert.equal([...banned.banned.reason].length, 200);
});

test('password reset: the old password and the old cookie both stop working, the revision moves', async () => {
  const store = await memoryStore();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const oldToken = store.issueToken(a.id);

  const set = await store.resetPassword({ id: a.id, password: 'new-secret-1' });
  assert.equal(set.generated, false);
  assert.equal(set.password, 'new-secret-1');
  assert.equal(set.account.rev, 1);
  assert.equal(store.accountFromToken(oldToken), null, 'every session issued before the reset is orphaned');
  await assert.rejects(store.login({ identifier: '12345678', password: 'secret123' }), (e) => e.code === 'BAD_CREDENTIALS');
  assert.equal((await store.login({ identifier: '12345678', password: 'new-secret-1' })).id, a.id);

  const generated = await store.resetPassword({ id: a.id });
  assert.equal(generated.generated, true);
  assert.match(generated.password, /^[A-Za-z0-9_-]{12}$/, 'readable over the phone, survives a URL');
  assert.equal(generated.account.rev, 2);
  assert.equal((await store.login({ identifier: '12345678', password: generated.password })).id, a.id);
  await assert.rejects(store.resetPassword({ id: a.id, password: '123' }), (e) => e.code === 'WEAK_PASSWORD');
  assert.equal((await store.get(a.id)).rev, 2, 'a refused reset changed nothing');
});

test('deletion: the record, its tokens and its avatar go; the QQ number can register again', async () => {
  const store = await memoryStore();
  const a = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const token = store.issueToken(a.id);
  const removed = await store.remove({ id: a.id });
  assert.equal(removed.id, a.id);
  assert.equal(await store.get(a.id), null);
  assert.equal(store.accountFromToken(token), null);
  assert.equal(store.issueToken(a.id), null, 'no token is minted for a record that is gone');
  assert.equal(store.qqOf(a.id), null, 'the avatar proxy 404s');
  assert.equal(accountAvatarPath(a.id), `/api/avatar/${a.id}`);
  await assert.rejects(store.login({ identifier: '12345678', password: 'secret123' }), (e) => e.code === 'BAD_CREDENTIALS');
  assert.deepEqual(store.stats(), { accounts: 0 });
  const again = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  assert.notEqual(again.id, a.id);
});

test('rev and ban survive a restart; the admin list searches and pages', async () => {
  const dir = tmpdir();
  const file = path.join(dir, 'accounts.json');
  const store = createAccountStore({ file, log: quiet });
  await store.load();
  const a = await store.register({ name: '阿米娅', qq: '12345678', password: 'secret123' });
  const b = await store.register({ name: '凯尔希', qq: '87654321', password: 'secret123' });
  await store.ban({ id: a.id, reason: '刷屏', until: Date.now() + 3_600_000, by: 'ops' });

  const reopened = createAccountStore({ file, log: quiet });
  await reopened.load();
  const reloaded = await reopened.get(a.id);
  assert.equal(reloaded.rev, 1);
  assert.equal(reloaded.banned.reason, '刷屏');
  assert.equal(reloaded.banned.by, 'ops');
  assert.deepEqual(reopened.stats(), { accounts: 2 }, 'stats() keeps its public shape');

  const all = await reopened.list({});
  assert.equal(all.total, 2);
  assert.equal(all.accounts.length, 2);
  assert.ok(!JSON.stringify(all).includes('"hash"'), 'no credential material in the admin projection');
  assert.equal((await reopened.list({ query: '12345678' })).total, 1);
  assert.equal((await reopened.list({ query: '4567' })).total, 1, 'part of a QQ number matches');
  assert.equal((await reopened.list({ query: `阿米娅#${a.tag}` })).total, 1);
  assert.equal((await reopened.list({ query: a.tag })).total, 1);
  assert.equal((await reopened.list({ query: a.id })).total, 1);
  assert.equal((await reopened.list({ query: '凯尔希' })).total, 1);
  assert.equal((await reopened.list({ query: 'nobody' })).total, 0);
  assert.equal((await reopened.list({ limit: 1, offset: 1 })).accounts.length, 1);
  assert.equal((await reopened.list({ limit: 1, offset: 5 })).accounts.length, 0);
  assert.equal((await reopened.list({ limit: 10_000 })).limit, 200, 'the page size is capped');

  const view = adminAccount({ id: b.id, name: b.name, tag: b.tag, qq: b.qq, createdAt: 1, lastLoginAt: null, rev: 0, ban: null });
  assert.deepEqual(Object.keys(view).sort(), ['banned', 'createdAt', 'id', 'lastLoginAt', 'name', 'nameStyleId', 'namecardId', 'qq', 'rev', 'tag']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('tokens: the admin token is its own credential, not the room admin one', () => {
  assert.equal(accountAdminTokenFrom({}, { SP_ACCOUNT_ADMIN_TOKEN: TOKEN }), TOKEN);
  assert.equal(accountAdminTokenFrom({ accountAdminToken: TOKEN }, {}), TOKEN);
  assert.equal(accountAdminTokenFrom({}, {}), null, 'no token: no listener');
  assert.throws(() => accountAdminTokenFrom({}, { SP_ACCOUNT_ADMIN_TOKEN: 'short' }), /SP_ACCOUNT_ADMIN_TOKEN/);
  assert.throws(() => accountAdminTokenFrom({}, { SP_ACCOUNT_ADMIN_TOKEN: 'has a space '.repeat(3) }), /SP_ACCOUNT_ADMIN_TOKEN/);
  assert.equal(roomAdminTokenFrom({}, { SP_ROOM_ADMIN_TOKEN: TOKEN }), TOKEN);
  assert.throws(() => roomAdminTokenFrom({}, { SP_ROOM_ADMIN_TOKEN: 'short' }), /SP_ROOM_ADMIN_TOKEN/);
});

test('the browser console is off unless SP_ACCOUNT_ADMIN_WEB explicitly says on', () => {
  assert.equal(accountAdminWebFrom({}, {}), false, 'default off');
  assert.equal(accountAdminWebFrom({}, { SP_ACCOUNT_ADMIN_WEB: '' }), false);
  for (const value of ['off', '0', 'false', 'no', ' OFF ']) {
    assert.equal(accountAdminWebFrom({}, { SP_ACCOUNT_ADMIN_WEB: value }), false, value);
  }
  for (const value of ['on', '1', 'true', 'yes', ' ON ']) {
    assert.equal(accountAdminWebFrom({}, { SP_ACCOUNT_ADMIN_WEB: value }), true, value);
  }
  assert.equal(accountAdminWebFrom({ accountAdminWeb: true }, {}), true);
  assert.throws(() => accountAdminWebFrom({}, { SP_ACCOUNT_ADMIN_WEB: 'maybe' }), /SP_ACCOUNT_ADMIN_WEB/);
});

test('audit: one JSON line per action, newest tail readable, never a password', async () => {
  const dir = tmpdir();
  const file = path.join(dir, 'account-admin.jsonl');
  const audit = createAccountAudit({ file, log: quiet });
  audit.append({ action: 'account.ban', accountId: 'a1', qq: '12345678', reason: '外挂' });
  audit.append({ action: 'account.password', accountId: 'a1', generated: true });
  await audit.drain();

  const entries = await audit.tail(10);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].action, 'account.ban');
  assert.ok(entries[0].at && Number.isFinite(Date.parse(entries[0].at)));
  assert.equal((await audit.tail(1)).length, 1, 'limit takes the newest');
  assert.equal(createAccountAudit({ log: quiet }).file, null);
  assert.deepEqual(await createAccountAudit({ log: quiet }).tail(5), [], 'no file: nothing to read');
  assert.deepEqual(await createAccountAudit({ file: path.join(dir, 'missing.jsonl'), log: quiet }).tail(5), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('HTTP: list, ban, password, unban and delete over the loopback listener', async () => {
  const dir = tmpdir();
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const a = await accounts.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const other = await accounts.register({ name: '凯尔希', qq: '87654321', password: 'secret123' });
  const sessions = [{ account: { id: a.id } }, { account: { id: other.id } }, { account: null }];
  const { network, ended } = sessionStub(sessions);
  const auditFile = path.join(dir, 'audit.jsonl');
  const admin = await listenAccountAdmin({ accounts, network, token: TOKEN, port: 0, auditFile, log: quiet });
  const auth = { Authorization: `Bearer ${TOKEN}` };
  const get = (p) => fetch(`${admin.url}${p}`, { headers: auth });
  const post = (p, body) => fetch(`${admin.url}${p}`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
  });
  const del = (p) => fetch(`${admin.url}${p}`, { method: 'DELETE', headers: { ...auth, 'Content-Type': 'application/json' }, body: '{}' });

  try {
    assert.match(admin.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    // the token is the only credential
    assert.equal((await fetch(`${admin.url}/api/accounts`)).status, 401);
    assert.equal((await fetch(`${admin.url}/api/accounts`, { headers: { Authorization: 'Bearer nope' } })).status, 401);
    assert.equal((await fetch(`${admin.url}/whatever`, { headers: auth })).status, 404);

    const list = await get('/api/accounts');
    assert.equal(list.status, 200);
    const page = await list.json();
    assert.equal(page.total, 2);
    assert.ok(Number.isFinite(page.serverNow));
    assert.deepEqual(page.accounts.map((x) => x.online), [0, 0], 'the presence count comes from the live sessions');
    assert.equal((await get('/api/accounts?query=87654321')).status, 200);
    assert.equal((await (await get('/api/accounts?query=87654321')).json()).total, 1);
    assert.equal((await get('/api/accounts?limit=0')).status, 400);
    assert.equal((await get('/api/accounts?offset=-1')).status, 400);

    const one = await get(`/api/accounts/${a.id}`);
    assert.equal(one.status, 200);
    assert.equal((await one.json()).account.name, '博士');
    assert.equal((await get('/api/accounts/nope')).status, 404);

    // ban: days shorthand, the sessions end with 4004/'banned'
    const banned = await post(`/api/accounts/${a.id}/ban`, { reason: '刷屏', days: 2, actor: 'ops' });
    assert.equal(banned.status, 200);
    const banBody = await banned.json();
    assert.equal(banBody.account.banned.reason, '刷屏');
    assert.ok(banBody.account.banned.until > Date.now() + 86_000_000);
    assert.equal(banBody.sessionsEnded, 1);
    assert.deepEqual(ended.at(-1), { session: sessions[0], code: CLOSE.ACCOUNT_REVOKED, reason: 'banned' });
    assert.equal(CLOSE.ACCOUNT_REVOKED, 4004);
    assert.equal((await post(`/api/accounts/${a.id}/ban`, { days: 0 })).status, 400);
    assert.equal((await post(`/api/accounts/${a.id}/ban`, { until: 1 })).status, 400);
    assert.equal((await post('/api/accounts/nope/ban', {})).status, 404);

    // password: generated when the body has none, answered once, never audited
    const reset = await post(`/api/accounts/${a.id}/password`, {});
    assert.equal(reset.status, 200);
    const resetBody = await reset.json();
    assert.equal(resetBody.generated, true);
    assert.match(resetBody.password, /^[A-Za-z0-9_-]{12}$/);
    assert.equal(resetBody.account.rev, 2);
    assert.equal(ended.at(-1).reason, 'password');
    assert.equal((await post(`/api/accounts/${a.id}/password`, { password: '123' })).status, 400);
    // the reset password works while the ban is still on: the ban decides, not the password
    assert.equal((await accounts.login({ identifier: '12345678', password: resetBody.password }).catch((e) => e.code)), 'BANNED');

    const unbanned = await post(`/api/accounts/${a.id}/unban`, {});
    assert.equal(unbanned.status, 200);
    assert.equal((await unbanned.json()).account.banned, null);
    assert.equal((await accounts.login({ identifier: '12345678', password: resetBody.password })).id, a.id);

    // 405 / 415
    assert.equal((await fetch(`${admin.url}/api/accounts/${a.id}`, { method: 'PUT', headers: auth })).status, 405);
    assert.equal((await fetch(`${admin.url}/api/accounts`, { method: 'POST', headers: auth })).status, 405);
    const plain = await fetch(`${admin.url}/api/accounts/${a.id}/ban`, {
      method: 'POST', headers: { ...auth, 'Content-Type': 'text/plain' }, body: 'reason=spam',
    });
    assert.equal(plain.status, 415);

    // the audit log knows what happened and holds no password
    const audit = await (await get('/api/accounts/audit?limit=50')).json();
    assert.deepEqual(audit.entries.map((e) => e.action), ['account.ban', 'account.password', 'account.unban']);
    assert.equal(audit.entries[0].actor, 'ops');
    assert.equal(audit.entries[0].ip, '127.0.0.1');
    const raw = fs.readFileSync(auditFile, 'utf8');
    assert.ok(!raw.includes(resetBody.password), 'the generated password never reaches the audit log');
    assert.ok(!raw.includes('secret123'));
    assert.equal((await get('/api/accounts/audit?limit=0')).status, 400);

    // delete: record gone, its sessions ended as 'deleted'
    const deleted = await del(`/api/accounts/${a.id}`);
    assert.equal(deleted.status, 200);
    const deletedBody = await deleted.json();
    assert.equal(deletedBody.deleted, true);
    assert.equal(deletedBody.sessionsEnded, 1);
    assert.equal(ended.at(-1).reason, 'deleted');
    assert.equal((await get(`/api/accounts/${a.id}`)).status, 404);
    assert.equal((await del(`/api/accounts/${a.id}`)).status, 404);
    assert.equal((await get('/api/accounts')).status, 200);
    assert.equal((await (await get('/api/accounts')).json()).total, 1);
    // the QQ number is free again
    assert.equal((await accounts.register({ name: '博士', qq: '12345678', password: 'secret123' })).qq, '12345678');
  } finally {
    await admin.drain();
    await admin.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP: the lifetime experience (等级) of an account can be set and is audited', async () => {
  const dir = tmpdir();
  const accounts = await memoryStore();
  const accountData = createAccountDataStore({ file: path.join(dir, 'account-data.json'), log: quiet, writeDelayMs: 0 });
  await accountData.load();
  const a = await accounts.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const admin = await listenAccountAdmin({ accounts, accountData, token: TOKEN, port: 0, auditFile: path.join(dir, 'a.jsonl'), log: quiet });
  const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  try {
    const record = { id: 'r1', t: 1, end: 'settled', selfId: 'p_me', players: [{ playerId: 'p_me', isBot: false, reward: 300 }] };
    await accountData.update(a.id, { records: [record] });
    assert.equal(accountData.progressOf(a.id).exp, 300, 'an uploaded record pays its row');
    const set = await fetch(`${admin.url}/api/accounts/${a.id}/progress`, { method: 'POST', headers: auth, body: '{"exp":5700}' });
    assert.equal(set.status, 200);
    assert.deepEqual((await set.json()).progress, { exp: 5700 });
    const one = await (await fetch(`${admin.url}/api/accounts/${a.id}`, { headers: auth })).json();
    assert.deepEqual(one.account.progress, { exp: 5700 });
    assert.equal(one.account.level, 20, 'the settle screen formula: 300 a level');
    const list = await (await fetch(`${admin.url}/api/accounts`, { headers: auth })).json();
    assert.deepEqual(list.accounts.at(-1).progress, { exp: 5700 });
    assert.equal(list.accounts.at(-1).level, 20);
    // the records the account already held are covered by the total: a re-sync does not inflate it
    await accountData.update(a.id, { records: [record], mode: 'replace' });
    assert.equal(accountData.progressOf(a.id).exp, 5700);
    // refusals: a bad value, an unknown account
    assert.equal((await fetch(`${admin.url}/api/accounts/${a.id}/progress`, { method: 'POST', headers: auth, body: '{"exp":-1}' })).status, 400);
    assert.equal((await fetch(`${admin.url}/api/accounts/${a.id}/progress`, { method: 'POST', headers: auth, body: '{"exp":"x"}' })).status, 400);
    assert.equal((await fetch(`${admin.url}/api/accounts/${'0'.repeat(8)}/progress`, { method: 'POST', headers: auth, body: '{"exp":10}' })).status, 404);
    assert.equal((await fetch(`${admin.url}/api/accounts/${a.id}/progress`, { headers: auth })).status, 405);
    const audit = await (await fetch(`${admin.url}/api/accounts/audit?limit=10`, { headers: auth })).json();
    const entry = audit.entries.find((e) => e.action === 'account.progress');
    assert.ok(entry, 'the set is audited');
    assert.deepEqual([entry.exp, entry.level], [5700, 20]);
  } finally {
    await admin.drain();
    await admin.close();
    await accountData.flush();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP: without an account-data service the lifetime-experience route is not there', async () => {
  const dir = tmpdir();
  const accounts = await memoryStore();
  const a = await accounts.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const admin = await listenAccountAdmin({ accounts, token: TOKEN, port: 0, auditFile: path.join(dir, 'a.jsonl'), log: quiet });
  const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  try {
    assert.equal((await fetch(`${admin.url}/api/accounts/${a.id}/progress`, { method: 'POST', headers: auth, body: '{"exp":10}' })).status, 404);
    const one = await (await fetch(`${admin.url}/api/accounts/${a.id}`, { headers: auth })).json();
    assert.equal(one.account.progress, undefined);
  } finally {
    await admin.drain();
    await admin.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP: without a token there is no listener at all', async () => {
  const accounts = await memoryStore();
  assert.equal(await listenAccountAdmin({ accounts, token: null, port: 0, log: quiet }), null);
  assert.equal(await listenAccountAdmin({ accounts, token: '', port: 0, log: quiet }), null);
});

test('HTTP: a draining listener refuses writes and still answers reads', async () => {
  const dir = tmpdir();
  const accounts = await memoryStore();
  const a = await accounts.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const admin = await listenAccountAdmin({ accounts, token: TOKEN, port: 0, auditFile: path.join(dir, 'a.jsonl'), log: quiet });
  const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  try {
    await admin.drain();
    const write = await fetch(`${admin.url}/api/accounts/${a.id}/ban`, { method: 'POST', headers: auth, body: '{}' });
    assert.equal(write.status, 503);
    assert.equal((await fetch(`${admin.url}/api/accounts`, { headers: auth })).status, 200);
  } finally {
    await admin.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
