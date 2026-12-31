// server/accountData.js — the account-synced 战绩 document: delta merges, replace (清空), the record cap, likes,
// and the coalesced write (a burst of uploads must not rewrite the whole document per request).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAccountDataStore } from '../server/accountData.js';

const rec = (id, t, extra = {}) => ({ id, t, end: 'settled', selfId: 'p_me', ...extra });
const tmpStore = async (t, opts = {}) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sp-account-data-'));
  const file = path.join(dir, 'account-data.json');
  const store = createAccountDataStore({ file, log: { error() {} }, writeDelayMs: 0, ...opts });
  // A load-time migration write may still be queued when the test ends: drain it before the temp dir goes away
  // (otherwise the write opens account-data.json.tmp in a deleted directory and the test fails on an unhandled ENOENT).
  t.after(async () => {
    try { await store.flush(); } catch { /* a broken write is the test's business, not the cleanup's */ }
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
  });
  return { file, store };
};

test('records merge by id, newest first, and a delta only adds what is new', async (t) => {
  const { store } = await tmpStore(t);
  await store.update('a1', { records: [rec('r1', 100), rec('r2', 200)] });
  // what the client sends after one match: only the new record (the server keeps the rest)
  await store.update('a1', { records: [rec('r3', 300)] });
  let got = store.get('a1');
  assert.deepEqual(got.records.map((r) => r.id), ['r3', 'r2', 'r1']);
  assert.equal(got.records.length, 3);

  // the same id replaces the stored copy instead of duplicating it (a re-upload after a reconnect)
  await store.update('a1', { records: [rec('r2', 250, { note: 'again' })] });
  got = store.get('a1');
  assert.deepEqual(got.records.map((r) => r.id), ['r3', 'r2', 'r1']);
  assert.equal(got.records.find((r) => r.id === 'r2').note, 'again');
  assert.equal(got.records.find((r) => r.id === 'r2').t, 250);
});

test('mode: "replace" makes the list the whole history (清空战绩), an empty delta does nothing', async (t) => {
  const { store } = await tmpStore(t);
  await store.update('a1', { records: [rec('r1', 100), rec('r2', 200)] });
  // an old client's "clear" sent an empty list, which merged to a no-op — the explicit mode is what clears
  await store.update('a1', { records: [] });
  assert.equal(store.get('a1').records.length, 2);
  await store.update('a1', { records: [], mode: 'replace' });
  assert.deepEqual(store.get('a1').records, []);
  await store.update('a1', { records: [rec('r9', 900)], mode: 'replace' });
  assert.deepEqual(store.get('a1').records.map((r) => r.id), ['r9']);
});

test('the account copy keeps the newest 20 records, dropping the oldest', async (t) => {
  const { store } = await tmpStore(t);
  const many = Array.from({ length: 25 }, (_, i) => rec(`r${i}`, i));
  await store.update('a1', { records: many });
  const got = store.get('a1').records;
  assert.equal(got.length, 20);
  assert.equal(got[0].id, 'r24');
  assert.equal(got.at(-1).id, 'r5');
  // a later upload of one more match keeps the window at 20, newest first
  await store.update('a1', { records: [rec('r25', 25)] });
  const again = store.get('a1').records;
  assert.equal(again.length, 20);
  assert.equal(again[0].id, 'r25');
  assert.equal(again.at(-1).id, 'r6');
});

test('a stored history longer than 20 is trimmed on load and written back', async (t) => {
  const { file } = await tmpStore(t);
  const many = Array.from({ length: 30 }, (_, i) => rec(`r${i}`, i));
  await writeFile(file, JSON.stringify({
    v: 2,
    accounts: { a1: { records: many, prefs: null, updatedAt: 0 } },
    likes: { r0: { p_me: ['a2'] } },
  }));
  const store = createAccountDataStore({ file, log: { error() {} }, writeDelayMs: 0 });
  await store.load();
  const got = store.get('a1').records;
  assert.equal(got.length, 20, 'the old 30-record account is trimmed to the newest 20');
  assert.equal(got[0].id, 'r29');
  assert.equal(store.likesOf('r0', 'a3').ok, false, 'the likes of a trimmed record are gone');
  await new Promise((r) => setTimeout(r, 20));
  const doc = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(doc.accounts.a1.records.length, 20, 'the trimmed document is written back');
  assert.equal(doc.likes.r0, undefined);
});

test('an evicted record takes its likes with it, unless another account keeps that match', async (t) => {
  const { store } = await tmpStore(t);
  await store.update('a1', { records: [rec('r1', 1)] });
  await store.update('b1', { records: [rec('r1', 1)] });   // another player's copy of the same match
  await store.like('r1', 'a2', 'p_me');
  assert.equal(store.likesOf('r1', 'a3').counts.p_me, 1);
  // a1 pushes 25 newer matches: r1 falls out of a1's 20, but b1 still holds it, so the likes stay
  await store.update('a1', { records: Array.from({ length: 25 }, (_, i) => rec(`n${i}`, 100 + i)) });
  assert.equal(store.likesOf('r1', 'a3').ok, true, 'b1 still holds the record');
  // b1 replaces its copy too: now nobody holds r1 and its likes go
  await store.update('b1', { records: [], mode: 'replace' });
  assert.equal(store.likesOf('r1', 'a3').ok, false);
});

test('获赞数 is a lifetime count: the 20-record cap and 清空战绩 never lower it', async (t) => {
  const { store, file } = await tmpStore(t);
  await store.update('a1', { records: [rec('r1', 1, { selfId: 'p_me' })] });
  await store.like('r1', 'x1', 'p_me');
  await store.like('r1', 'x2', 'p_me');
  assert.equal(store.get('a1').likes.got, 2);
  // 25 newer matches push r1 out of the account copy
  await store.update('a1', { records: Array.from({ length: 25 }, (_, i) => rec(`n${i}`, 100 + i)) });
  assert.equal(store.get('a1').likes.got, 2, 'the evicted record keeps its contribution');
  assert.equal(store.likesOf('r1', 'a1').ok, false, 'its per-record detail is gone');
  // 清空战绩 drops the history, not the count
  await store.update('a1', { records: [], mode: 'replace' });
  assert.deepEqual(store.get('a1').records, []);
  assert.equal(store.get('a1').likes.got, 2);
  // and the count survives a reload
  const again = createAccountDataStore({ file, log: { error() {} }, writeDelayMs: 0 });
  await again.load();
  assert.equal(again.get('a1').likes.got, 2, 'the lifetime count is on disk');
});

test('等级: the lifetime experience belongs to the account — 清空战绩, the 20-record cap and a re-upload cannot change it', async (t) => {
  const { store, file } = await tmpStore(t);
  const rew = (id, reward, time = Number(String(id).replace(/\D/g, '')) || 1) => ({ id, t: time, end: 'settled', selfId: 'p_me', players: [{ playerId: 'p_me', isBot: false, reward }] });
  await store.update('a1', { records: [rew('r1', 120), rew('r2', 80)] });
  assert.deepEqual(store.get('a1').progress, { exp: 200 }, 'the rows of the new records');
  await store.update('a1', { records: [rew('r2', 80)] });
  assert.equal(store.progressOf('a1').exp, 200, 'a re-upload (a retry, a second device) pays nothing twice');
  await store.update('a1', { records: [rew('r3', 300)] });
  assert.equal(store.progressOf('a1').exp, 500);
  await store.update('a1', { records: [], mode: 'replace' });
  assert.equal(store.progressOf('a1').exp, 500, '清空战绩 leaves the level alone (it is independent of the records)');
  assert.equal(store.get('a1').records.length, 0);
  // set outright (what tools/set-level.mjs and the account-admin API do)
  await store.setProgress('a1', 17700);
  assert.equal(store.progressOf('a1').exp, 17700);
  // the records the account still held are covered by the set total: a re-sync of them adds nothing more
  await store.update('a1', { records: [rew('r3', 300)], mode: 'replace' });
  assert.equal(store.progressOf('a1').exp, 17700);
  await store.update('a1', { records: [rew('r4', 400)] });
  assert.equal(store.progressOf('a1').exp, 17700 + 400, 'a genuinely new record keeps adding');
  await store.flush();
  const restored = createAccountDataStore({ file });
  await restored.load();
  assert.equal(restored.progressOf('a1').exp, 17700 + 400);
});

test('等级: an older document without progress migrates from its retained records', async (t) => {
  const { file } = await tmpStore(t);
  const rew = (id, reward, time) => ({ id, t: time, end: 'settled', selfId: 'p_me', players: [{ playerId: 'p_me', reward }] });
  await writeFile(file, JSON.stringify({
    v: 2,
    accounts: { a1: { records: [rew('r1', 120, 2), rew('r2', 80, 1)], prefs: null, selfIds: ['p_me'], updatedAt: 0 } },
    likes: {}, likesTotals: {},
  }));
  const store = createAccountDataStore({ file, log: { error() {} }, writeDelayMs: 0 });
  await store.load();
  assert.deepEqual(store.progressOf('a1'), { exp: 200 }, 'the level its retained records already show');
  await store.update('a1', { records: [rew('r2', 80, 1)] });   // a migrated id pays nothing twice
  assert.equal(store.progressOf('a1').exp, 200);
  await store.flush();
  const doc = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(doc.accounts.a1.progress.exp, 200);
  assert.deepEqual([...doc.accounts.a1.progress.counted].sort(), ['r1', 'r2']);
});

test('an older document without lifetime totals derives them from its per-record likes', async (t) => {
  const { file } = await tmpStore(t);
  await writeFile(file, JSON.stringify({
    v: 2,
    accounts: { a1: { records: [rec('r1', 1, { selfId: 'p_me' })], prefs: null, updatedAt: 0 } },
    likes: { r1: { p_me: ['x1', 'x2'] } },
  }));
  const store = createAccountDataStore({ file, log: { error() {} }, writeDelayMs: 0 });
  await store.load();
  assert.equal(store.get('a1').likes.got, 2);
  await store.flush(); // the load-time migration write must reach the disk before cleanup removes the dir
});

test('likes are per record per giver, counted only for the account that owns that player row', async (t) => {
  const { store } = await tmpStore(t);
  await store.update('a1', { records: [rec('r1', 100, { selfId: 'p_me' })] });
  await store.update('a2', { records: [rec('r1', 100, { selfId: 'p_other' })] });
  await store.like('r1', 'a1', 'p_other');
  await store.like('r1', 'a1', 'p_other'); // one like per giver
  await store.like('r1', 'a2', 'p_other');
  const counts = store.likesOf('r1', 'a1');
  assert.deepEqual(counts, { ok: true, counts: { p_other: 2 }, mine: ['p_other'] });
  assert.equal(store.get('a2').likes.got, 2);
  assert.equal(store.get('a1').likes.got, 0);
  assert.equal(store.likesOf('nope', 'a1').ok, false);
});

test('a burst of uploads shares one disk batch and keeps every change', async (t) => {
  let writes = 0;
  const { store, file } = await tmpStore(t, { writeDelayMs: 40, onWrite: () => { writes++; } });
  const jobs = [];
  for (let i = 0; i < 20; i++) jobs.push(store.update(`acc${i % 4}`, { records: [rec(`r${i}`, i)] }));
  await Promise.all(jobs);
  assert.equal(writes, 1);
  assert.deepEqual(await readdir(`${file}.changes`), ['1.json']);
  const doc = JSON.parse(await readFile(path.join(`${file}.changes`, '1.json'), 'utf8'));
  const ids = Object.values(doc.accounts).flatMap((e) => e.records.map((r) => r.id));
  assert.equal(ids.length, 20);
});

test('settings and repeating the same upload or like skip the disk', async (t) => {
  const { store, file } = await tmpStore(t);
  const record = rec('r1', 100, { detail: 'big payload '.repeat(10000) });
  await store.update('a1', { records: [record], prefs: { loadout: { a: 1 } } });
  await store.update('a2', { records: [rec('r2', 100)] });
  await store.update('a1', { prefsPatch: { ownership: { x: 2 } } });
  await store.update('a1', { records: [structuredClone(record)], prefsPatch: { ownership: { x: 2 } } });
  await store.update('a1', { prefsPatch: { loadout: { a: 3 } }, seedPrefs: true });
  await store.like('r1', 'a2', 'p_me');
  await store.like('r1', 'a2', 'p_me');
  const dir = `${file}.changes`;
  assert.deepEqual((await readdir(dir)).sort(), ['1.json', '2.json', '3.json']);
  const body = await readFile(path.join(dir, '3.json'));
  assert.ok(body.length < 256);
  assert.deepEqual(JSON.parse(body).accounts, {});
  const initial = JSON.parse(await readFile(path.join(dir, '1.json'), 'utf8'));
  assert.equal(initial.accounts.a1.prefs, undefined);
});

test('failed disk batches are retried with newer changes and compaction survives leftover batch files', async (t) => {
  const { store, file } = await tmpStore(t, { compactAfter: 2 });
  const dir = `${file}.changes`;
  await writeFile(dir, 'temporarily obstruct batch storage');
  await assert.rejects(store.update('a1', { records: [rec('r1', 100)] }));
  await unlink(dir);
  await store.update('a1', { records: [rec('r1', 100, { note: 'newer' })] });
  const committed = await readFile(path.join(dir, '1.json'));
  await store.like('r1', 'a2', 'p_me');
  assert.deepEqual(await readdir(dir), []);
  await writeFile(path.join(dir, '1.json'), committed);
  await store.update('a1', { records: [rec('r2', 200)] });
  const restored = createAccountDataStore({ file });
  await restored.load();
  assert.deepEqual(restored.get('a1').records.map((record) => record.id), ['r2', 'r1']);
  assert.equal(restored.get('a1').records[1].note, 'newer');
  assert.equal(restored.get('a1').likes.got, 1);
});

test('evicting the last uploader first preserves likes for the earlier owner', async (t) => {
  const { store } = await tmpStore(t);
  await store.update('a1', { records: [rec('r1', 1)] });
  await store.update('a2', { records: [rec('r1', 1)] });
  await store.like('r1', 'a2', 'p_me');
  await store.update('a2', { records: [], mode: 'replace' });
  assert.deepEqual(store.likesOf('r1', 'a2').counts, { p_me: 1 });
  await store.update('a1', { records: [], mode: 'replace' });
  assert.equal(store.likesOf('r1').ok, false);
});

test('changes survive a reload, and likes outlive the account that stored the record', async (t) => {
  const { store, file } = await tmpStore(t);
  await store.update('a1', { records: [rec('r1', 100)], prefs: { loadout: { a: 1 } } });
  await store.like('r1', 'a2', 'p_me');
  const again = createAccountDataStore({ file, log: { error() {} }, writeDelayMs: 0 });
  await again.load();
  assert.deepEqual(again.get('a1').records.map((r) => r.id), ['r1']);
  assert.equal(again.get('a1').prefs, undefined);
  assert.equal(again.likesOf('r1', 'a2').counts.p_me, 1);
});

test('legacy settings are absent from responses and from new snapshots', async (t) => {
  const { store, file } = await tmpStore(t, { compactAfter: 1 });
  await writeFile(file, JSON.stringify({ v: 2, accounts: { a1: {
    records: [rec('r1', 100, { skins: { test: 'old' }, players: [{ playerId: 'p_me', loadout: { a: 1 } }] })],
    prefs: { loadout: { x: 1 } }, progress: { exp: 0, counted: ['r1'] },
  } }, likes: {}, likesTotals: {} }));
  await store.load();
  assert.deepEqual(store.get('a1').records, [rec('r1', 100, { players: [{ playerId: 'p_me' }] })]);
  await store.update('a1', { records: [rec('r2', 200, { prefs: { ownership: {} } })] });
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(saved.accounts.a1.prefs, undefined);
  assert.deepEqual(saved.accounts.a1.records, [rec('r2', 200), rec('r1', 100, { players: [{ playerId: 'p_me' }] })]);
});
// ---- the route: delta, replace, no-echo (server/http/account.js) ------------------------------------------------
import http from 'node:http';
import { createAccountStore } from '../server/accounts.js';
import { createAccountHandler } from '../server/http/account.js';
import { splitUrl } from '../server/http/common.js';

const quiet = { info() {}, warn() {}, error() {} };

test('the actual server keeps history switched off until startup opts in', async (t) => {
  const { startServer } = await import('../server/index.js');
  const { file } = await tmpStore(t);
  const opts = { host: '127.0.0.1', port: 0, stateFile: 'off', accountDataFile: file,
    accountFile: path.join(path.dirname(file), 'accounts.json'), workers: 0, quiet: true };
  await writeFile(file, 'a disabled server must leave this untouched');
  let server;
  let cookie;
  const request = (route, method = 'GET', body) => fetch(`${server.url}/api/account/${route}`, {
    method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  try {
    server = await startServer(opts);
    const reg = await request('register', 'POST', { name: 'Switch', qq: '12345678', password: 'pw-123456' });
    assert.equal(reg.status, 201);
    cookie = reg.headers.getSetCookie()[0].split(';')[0];
    assert.equal((await reg.json()).matchHistory, undefined);
    for (const response of [await request('data'), await request('data', 'PUT', { records: [rec('r1', 100)] }), await request('likes')]) {
      assert.equal(response.status, 404);
      assert.equal((await response.json()).code, 'ACCOUNT_DATA_OFF');
    }
    assert.equal(await readFile(file, 'utf8'), 'a disabled server must leave this untouched');
    assert.equal((await readdir(path.dirname(file))).includes('account-data.json.changes'), false);
    await server.close();
    await unlink(file);
    server = await startServer({ ...opts, saveMatchHistory: true });
    assert.equal((await (await request('me')).json()).matchHistory, true);
    const upload = await request('data', 'PUT', { records: [rec('r1', 100)], echo: false });
    assert.equal(upload.status, 200);
    assert.equal((await upload.json()).count, 1);
    assert.deepEqual(await readdir(`${file}.changes`), ['1.json']);
  } finally { await server?.close(); }
});

async function bootHttp(t) {
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const data = createAccountDataStore({ file: null, log: quiet });
  const handler = createAccountHandler({ accounts, accountData: data, log: quiet });
  const server = http.createServer((req, res) => {
    const { rawPath, query } = splitUrl(req.url);
    void handler(req, res, rawPath, query);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const reg = await fetch(`${base}/api/account/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Delta', qq: '12345678', password: 'pw-123456' }),
  });
  assert.equal(reg.status, 201);
  const cookie = reg.headers.getSetCookie()[0].split(';')[0];
  const call = async (method, body, query = '', headers = {}) => {
    const res = await fetch(`${base}/api/account/data${query}`, {
      method, headers: { 'content-type': 'application/json', cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, headers: res.headers, json: await res.json() };
  };
  return { call };
}

test('HTTP: a delta upload returns the likes/count only (echo: false), a legacy upload gets the history back', async (t) => {
  const { call } = await bootHttp(t);
  const first = await call('PUT', { records: [rec('r1', 100)], echo: false });
  assert.equal(first.status, 200);
  assert.equal(first.json.count, 1);
  assert.equal(first.json.records, undefined, 'the client already has the history: no echo');
  assert.ok(first.json.likes);

  const second = await call('PUT', { records: [rec('r2', 200)] });
  assert.deepEqual(second.json.records.map((r) => r.id), ['r2', 'r1']);

  const got = await call('GET');
  assert.deepEqual(got.json.records.map((r) => r.id), ['r2', 'r1']);

  // Cached old clients can send preferences, which are ignored.
  const legacy = await call('PUT', { prefs: { loadout: { a: 1 } }, echo: false });
  assert.equal(legacy.status, 200);
  const after = await call('GET');
  assert.equal(after.json.prefs, undefined);
  assert.deepEqual(after.json.records.map((r) => r.id), ['r2', 'r1']);
});

test('HTTP: mode "replace" clears the account; an unknown mode still merges', async (t) => {
  const { call } = await bootHttp(t);
  await call('PUT', { records: [rec('r1', 100), rec('r2', 200)] });
  await call('PUT', { records: [], mode: 'replace' });
  assert.deepEqual((await call('GET')).json.records, []);
  await call('PUT', { records: [rec('r3', 300)] });
  await call('PUT', { records: [rec('r4', 400)], mode: 'nonsense' });
  assert.deepEqual((await call('GET')).json.records.map((r) => r.id), ['r4', 'r3'], 'an unknown mode must not wipe the history');
});

test('HTTP: initial sync negotiates compression, idle polls omit records and a new match downloads once', async (t) => {
  const { call } = await bootHttp(t);
  await call('PUT', { records: Array.from({ length: 20 }, (_, i) => rec(`r${i}`, i, { detail: 'a detail '.repeat(1000) })),
    prefs: { loadout: { a: 1 } }, echo: false });
  const cold = await call('GET', undefined, '?sync=1&keys=', { 'accept-encoding': 'gzip' });
  assert.equal(cold.headers.get('content-encoding'), 'gzip');
  assert.equal(cold.json.recordChanges.length, 20);
  const version = new URLSearchParams({ sync: '1', records: cold.json.recordsVersion, keys: cold.json.recordKeys.join(',') });
  const idle = await call('GET', undefined, `?${version}`);
  assert.equal(idle.json.recordChanges, undefined);
  assert.equal(idle.json.prefs, undefined);
  assert.ok(Number(idle.headers.get('content-length')) < 256);
  await call('PUT', { records: [rec('new', 100)], echo: false });
  const changed = await call('GET', undefined, `?${version}`);
  assert.equal(changed.json.recordKeys.length, 20);
  assert.deepEqual(changed.json.recordChanges.map(([, record]) => record.id), ['new']);
  assert.equal(changed.json.prefs, undefined);
  const switched = await call('PUT', { records: [rec('wrong', 200)] }, '', { 'x-sp-account': 'someone-else' });
  assert.equal(switched.status, 409);
});

test('browser sync stays local with the server switch off and sends only history when enabled', async (t) => {
  const storage = new Map();
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  } });
  t.after(() => {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else delete globalThis.localStorage;
  });
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', () => 1);
  const account = { id: 'browser-test', name: 'Delta', tag: '1234' };
  const store = createAccountDataStore();
  const writes = [];
  let reads = 0;
  let enabled = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (pathname === '/api/account/me') return Response.json({ ok: true, account, ...(enabled ? { matchHistory: true } : {}) });
    assert.equal(pathname, '/api/account/data');
    assert.equal(options.headers['X-SP-Account'], account.id);
    if (options.method === 'GET') {
      reads++;
      return Response.json({ ok: true, ...store.sync(account.id, {
        records: searchParams.get('records'), keys: new Set(searchParams.get('keys').split(',')),
      }) });
    }
    const body = JSON.parse(options.body);
    writes.push(body);
    return Response.json({ ok: true, ...await store.update(account.id, body) });
  });
  const { refreshAccount } = await import('../public/js/ui/accounts.js');
  const { saveStats, emptyStats } = await import('../public/js/ui/stats.js');
  const { savePref } = await import('../public/js/store.js');
  const cloud = await import('../public/js/ui/cloudStats.js');
  await refreshAccount();
  await cloud.syncRecords();
  assert.equal(await cloud.uploadRecords(), 0);
  assert.equal(cloud.currentRecords().source, 'device');
  assert.equal(reads + writes.length, 0);
  enabled = true;
  await refreshAccount();
  await store.update(account.id, { records: [rec('newest-other-device', 1000, { players: [{ playerId: 'p_me' }] })],
    prefs: { loadout: { v: 2 }, ownership: { v: 2 } } });
  assert.equal(saveStats({ ...emptyStats(), records: Array.from({ length: 8 }, (_, i) =>
    rec(`local${i}`, i + 1, { players: [{ playerId: 'p_me', reward: 1 }] })) }), true);
  await cloud.syncRecords();
  assert.equal(await cloud.uploadRecords(), 3);
  assert.equal(await cloud.uploadRecords(), 0);
  now += 25000;
  assert.equal(await cloud.uploadRecords(), 3);
  now += 25000;
  assert.equal(await cloud.uploadRecords(), 2);
  assert.equal(store.get(account.id).records.length, 9);
  assert.equal(store.progressOf(account.id).exp, 8);
  savePref('ownership', { v: 2, chars: ['test'] });
  const reloaded = await import('../public/js/ui/cloudStats.js?reload');
  await reloaded.syncRecords();
  assert.equal(await reloaded.uploadRecords(), 0);
  assert.equal(writes.length, 3);
  assert.ok(writes.every((body) => Object.keys(body).sort().join(',') === 'echo,records'));
});
