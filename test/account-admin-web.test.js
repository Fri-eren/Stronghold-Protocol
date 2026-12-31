// The browser console of the account administration (server/accountAdminWeb.js): the page, the sign-in cookie, the
// CSRF header / Origin rules, the sign-in throttle and the shared audit log. The account store and its routes are
// covered by test/account-admin.test.js; here the cookie is the credential.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAccountStore } from '../server/accounts.js';
import { createAccountAudit } from '../server/accountAdmin.js';
import { ADMIN_WEB_COOKIE, ADMIN_WEB_TTL_MS, createAccountAdminWeb, isAccountAdminPath } from '../server/accountAdminWeb.js';
import { splitUrl } from '../server/http/common.js';
import { createIpBanStore } from '../server/http/ipBans.js';
import { CLOSE } from '../server/net.js';

const quiet = { info() {}, warn() {}, error: assert.fail };
const TOKEN = 'test-account-admin-web-token-0123456789abcdef';
const WRONG = 'test-account-admin-web-token-ffffffffffffffffff';
const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sp-account-admin-web-'));

/** A network stub that records which sessions a predicate selected (the real Network.endSessions contract). */
function sessionStub(sessions) {
  const ended = [];
  return {
    ended,
    network: {
      registry: { all: () => sessions },
      endSessions(match, code, reason) {
        const hits = sessions.filter((s) => match(s));
        for (const s of hits) ended.push({ session: s, code, reason });
        return hits.length;
      },
    },
  };
}

/**
 * The page handler on a real loopback server (routes.js dispatches the same way).
 * @param {{ accounts?: any, network?: any, token?: string, audit?: any, trustProxy?: boolean, announcementAdmin?: any, ipBans?: any }} [options]
 */
async function bootWeb({ accounts = null, network = null, token = TOKEN, audit = null, trustProxy = false, announcementAdmin = null, ipBans = null } = {}) {
  const store = accounts || createAccountStore({ log: quiet });
  await store.load();
  const web = createAccountAdminWeb({ accounts: store, network, token, audit, announcementAdmin, ipBans, log: quiet, trustProxy });
  const server = http.createServer((req, res) => {
    const parts = splitUrl(req.url || '/') || { rawPath: '/', query: '' };
    if (!web || !web.handles(parts.rawPath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not this route');
      return;
    }
    web.handle(req, res, parts.rawPath, parts.query).catch((error) => {
      if (!res.headersSent) { res.writeHead(500); res.end(String(error)); } else res.destroy();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    web, store, server,
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => { server.close(resolve); }),
  };
}

/** The cookie header value a response set (name=value only). */
const cookieValue = (response) => {
  const raw = String(response.headers.get('set-cookie') || '');
  const pair = raw.split(';')[0];
  assert.ok(pair.startsWith(`${ADMIN_WEB_COOKIE}=`), `expected a ${ADMIN_WEB_COOKIE} cookie, got ${raw || 'none'}`);
  return pair;
};

const login = (base, token, headers = {}) => fetch(`${base}/api/account-admin/login`, {
  method: 'POST',
  // The console refuses plain http; a TLS-terminating proxy adds this header, so the tests send it too.
  headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https', ...headers },
  body: JSON.stringify({ token }),
});

/** GET/POST with the session cookie and (for writes) the required custom header. */
const call = (base, pathname, { cookie, method = 'GET', body, headers = {} } = {}) => fetch(`${base}${pathname}`, {
  method,
  headers: {
    ...(cookie ? { Cookie: cookie } : {}),
    ...(method !== 'GET' && method !== 'HEAD' ? { 'X-SP-Admin': '1' } : {}),
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...headers,
  },
  ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
});

test('the console is off without a token and only answers its own paths', () => {
  assert.equal(createAccountAdminWeb({ accounts: null, token: null }), null);
  assert.equal(createAccountAdminWeb({ accounts: null, token: '' }), null);
  assert.equal(isAccountAdminPath('/admin'), true);
  assert.equal(isAccountAdminPath('/admin/app.js'), true);
  assert.equal(isAccountAdminPath('/api/account-admin/session'), true);
  assert.equal(isAccountAdminPath('/administration'), false);
  assert.equal(isAccountAdminPath('/api/account/me'), false);
  // the page lives outside public/ on purpose
  const source = fs.readFileSync(new URL('../server/accountAdminWeb.js', import.meta.url), 'utf8');
  assert.ok(source.includes("path.join(HERE, 'webadmin')"));
});

test('the page and its two files are served from server/webadmin, with no inline script', async () => {
  const dir = tmpdir();
  const audit = createAccountAudit({ file: path.join(dir, 'audit.jsonl'), log: quiet });
  const { base, close } = await bootWeb({ audit });
  try {
    const page = await fetch(`${base}/admin`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /^text\/html/);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    const html = await page.text();
    assert.match(html, /<script src="\/admin\/app\.js" defer><\/script>/);
    assert.match(html, /<link rel="stylesheet" href="\/admin\/app\.css">/);
    assert.match(html, /id="announcement-panel"/);
    assert.match(html, /id="ann-form"/);
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?\S[\s\S]*?<\/script>/.test(html), 'no inline script (site CSP)');

    const script = await fetch(`${base}/admin/app.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /^text\/javascript/);
    assert.match(await script.text(), /\/api\/account-admin/);

    const style = await fetch(`${base}/admin/app.css`);
    assert.equal(style.status, 200);
    assert.match(style.headers.get('content-type'), /^text\/css/);

    assert.equal((await fetch(`${base}/admin/unknown`)).status, 404);
    assert.equal((await fetch(`${base}/admin/app.js`, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`${base}/admin`, { method: 'HEAD' })).status, 200);
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sign-in: a wrong token is 401 (no cookie), the right one sets a path-restricted HttpOnly Secure SameSite=Strict cookie', async () => {
  const dir = tmpdir();
  const audit = createAccountAudit({ file: path.join(dir, 'audit.jsonl'), log: quiet });
  const { base, close } = await bootWeb({ audit });
  try {
    const before = await fetch(`${base}/api/account-admin/session`);
    assert.equal(before.status, 401);
    assert.equal((await before.json()).error, 'UNAUTHORIZED');

    const wrong = await login(base, WRONG);
    assert.equal(wrong.status, 401);
    assert.equal((await wrong.json()).error, 'BAD_TOKEN');
    assert.equal(wrong.headers.get('set-cookie'), null);

    const right = await login(base, TOKEN);
    assert.equal(right.status, 200);
    const raw = String(right.headers.get('set-cookie') || '');
    assert.match(raw, new RegExp(`^${ADMIN_WEB_COOKIE}=[A-Za-z0-9_-]{16,}`));
    assert.match(raw, /HttpOnly/);
    assert.match(raw, /SameSite=Strict/);
    assert.match(raw, new RegExp(`Path=/api/account-admin`));
    assert.match(raw, new RegExp(`Max-Age=${Math.floor(ADMIN_WEB_TTL_MS / 1000)}`));
    assert.match(raw, /; Secure$/);
    assert.ok(!/Path=\/;/.test(raw), 'never the whole site');

    const cookie = cookieValue(right);
    const session = await call(base, '/api/account-admin/session', { cookie });
    assert.equal(session.status, 200);
    const body = await session.json();
    assert.equal(body.authenticated, true);
    assert.ok(body.expiresAt > Date.now() + 11 * 3_600_000);

    // the audit log saw both attempts, and no token reaches it
    const entries = await audit.tail(10);
    assert.deepEqual(entries.map((e) => e.action), ['admin.login.failed', 'admin.login']);
    assert.equal(entries[0].actor, 'web');
    assert.equal(entries[0].ip, '127.0.0.1');
    assert.ok(!JSON.stringify(entries).includes(TOKEN));
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sign-in requires TLS in public, with a direct-loopback exception for local testing', async () => {
  const { base, close } = await bootWeb();
  try {
    // A proxy that says the public hop was plain http is refused, no cookie.
    const plain = await login(base, TOKEN, { 'X-Forwarded-Proto': 'http' });
    assert.equal(plain.status, 403);
    assert.equal((await plain.json()).error, 'HTTPS_REQUIRED');
    assert.equal(plain.headers.get('set-cookie'), null);
    assert.equal((await fetch(`${base}/api/account-admin/session`)).status, 401);

    // Direct loopback (http://localhost) is allowed so the page can be tested locally; the cookie is still Secure.
    const local = await fetch(`${base}/api/account-admin/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }),
    });
    assert.equal(local.status, 200);
    assert.match(String(local.headers.get('set-cookie')), /; Secure$/);

    // A TLS-terminating proxy supplies this header; the cookie is then Secure.
    const proxied = await login(base, TOKEN);
    assert.equal(proxied.status, 200);
    assert.match(String(proxied.headers.get('set-cookie')), /; Secure$/);
  } finally {
    await close();
  }
});

test('the cookie reaches the account routes: list, ban with the CSRF header, logout', async () => {
  const dir = tmpdir();
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const a = await accounts.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const other = await accounts.register({ name: '凯尔希', qq: '87654321', password: 'secret123' });
  const sessions = [{ account: { id: a.id } }, { account: { id: other.id } }];
  const { network, ended } = sessionStub(sessions);
  const audit = createAccountAudit({ file: path.join(dir, 'audit.jsonl'), log: quiet });
  const { base, close } = await bootWeb({ accounts, network, audit });
  try {
    const cookie = cookieValue(await login(base, TOKEN));

    const list = await call(base, '/api/account-admin/accounts', { cookie });
    assert.equal(list.status, 200);
    const page = await list.json();
    assert.equal(page.total, 2);
    assert.deepEqual(page.accounts.map((x) => x.online), [1, 1]);

    assert.equal((await call(base, '/api/account-admin/accounts?query=87654321', { cookie })).status, 200);
    assert.equal((await call(base, '/api/account-admin/accounts/audit?limit=10', { cookie })).status, 200);

    // a write needs X-SP-Admin, even with a valid cookie
    const noHeader = await fetch(`${base}/api/account-admin/accounts/${a.id}/ban`, {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: '刷屏', days: 2 }),
    });
    assert.equal(noHeader.status, 403);
    assert.equal((await noHeader.json()).error, 'CSRF_HEADER');
    assert.equal(ended.length, 0);

    const banned = await call(base, `/api/account-admin/accounts/${a.id}/ban`, {
      cookie, method: 'POST', body: { reason: '刷屏', days: 2, actor: 'not-the-web-door' },
    });
    assert.equal(banned.status, 200);
    const banBody = await banned.json();
    assert.equal(banBody.account.banned.reason, '刷屏');
    assert.ok(banBody.account.banned.until > Date.now() + 86_000_000);
    assert.equal(banBody.sessionsEnded, 1);
    assert.deepEqual(ended.at(-1), { session: sessions[0], code: CLOSE.ACCOUNT_REVOKED, reason: 'banned' });

    const unbanned = await call(base, `/api/account-admin/accounts/${a.id}/unban`, { cookie, method: 'POST', body: {} });
    assert.equal(unbanned.status, 200);
    assert.equal((await unbanned.json()).account.banned, null);

    // the audit log holds both the sign-in and the action, the action attributed to `web`
    const entries = await audit.tail(20);
    assert.deepEqual(entries.map((e) => e.action), ['admin.login', 'account.ban', 'account.unban']);
    assert.equal(entries[1].actor, 'web');
    assert.equal(entries[1].ip, '127.0.0.1');

    // no cookie at all: the account routes answer 401, never the list
    assert.equal((await fetch(`${base}/api/account-admin/accounts`)).status, 401);

    const logout = await call(base, '/api/account-admin/logout', { cookie, method: 'POST', body: {} });
    assert.equal(logout.status, 200);
    assert.match(String(logout.headers.get('set-cookie')), new RegExp(`^${ADMIN_WEB_COOKIE}=; .*Max-Age=0`));
    assert.equal((await call(base, '/api/account-admin/session', { cookie })).status, 401, 'the session is gone server-side');
    assert.deepEqual((await audit.tail(1)).map((e) => e.action), ['admin.logout']);
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a cross-site request is refused even with the cookie: Origin must name this host', async () => {
  const dir = tmpdir();
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const a = await accounts.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const audit = createAccountAudit({ file: path.join(dir, 'audit.jsonl'), log: quiet });
  const { base, close } = await bootWeb({ accounts, audit });
  try {
    const cookie = cookieValue(await login(base, TOKEN));
    const crossOrigin = await call(base, `/api/account-admin/accounts/${a.id}/ban`, {
      cookie, method: 'POST', body: { reason: 'x' },
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(crossOrigin.status, 403);
    assert.equal((await crossOrigin.json()).error, 'ORIGIN_MISMATCH');

    const crossSite = await call(base, `/api/account-admin/accounts/${a.id}/ban`, {
      cookie, method: 'POST', body: { reason: 'x' },
      headers: { 'Sec-Fetch-Site': 'cross-site', Origin: base },
    });
    assert.equal(crossSite.status, 403);

    // the page's own origin (as a browser sends it) passes
    const sameOrigin = await call(base, `/api/account-admin/accounts/${a.id}/unban`, {
      cookie, method: 'POST', body: {}, headers: { Origin: base, 'Sec-Fetch-Site': 'same-origin' },
    });
    assert.equal(sameOrigin.status, 200);
    assert.equal((await accounts.get(a.id)).banned, null);

    // sign-in itself refuses a foreign Origin, and a cross-site sign-in attempt
    assert.equal((await login(base, TOKEN, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await login(base, TOKEN, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the sign-in throttle: 5 wrong tokens, then 429 — but the right token still signs in', async () => {
  const dir = tmpdir();
  const audit = createAccountAudit({ file: path.join(dir, 'audit.jsonl'), log: quiet });
  const { base, close } = await bootWeb({ audit });
  try {
    for (let i = 0; i < 5; i++) assert.equal((await login(base, WRONG)).status, 401, `attempt ${i + 1}`);
    const blocked = await login(base, WRONG);
    assert.equal(blocked.status, 429);
    assert.equal((await blocked.json()).error, 'RATE_LIMITED');
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);

    // A correct token is checked before the counter: an attacker cannot lock the operator out.
    assert.equal((await login(base, TOKEN)).status, 200);
    // ...and a successful sign-in clears the count for that address.
    assert.equal((await login(base, WRONG)).status, 401);
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a draining server refuses writes over the console and keeps answering reads', async () => {
  const dir = tmpdir();
  const accounts = createAccountStore({ log: quiet });
  await accounts.load();
  const a = await accounts.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const audit = createAccountAudit({ file: path.join(dir, 'audit.jsonl'), log: quiet });
  let draining = false;
  const web = createAccountAdminWeb({ accounts, token: TOKEN, audit, log: quiet, isDraining: () => draining });
  const server = http.createServer((req, res) => {
    const parts = splitUrl(req.url || '/') || { rawPath: '/', query: '' };
    web.handle(req, res, parts.rawPath, parts.query).catch(() => { res.writeHead(500); res.end(); });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const cookie = cookieValue(await login(base, TOKEN));
    draining = true;
    const write = await call(base, `/api/account-admin/accounts/${a.id}/ban`, { cookie, method: 'POST', body: { reason: 'x' } });
    assert.equal(write.status, 503);
    assert.equal((await call(base, '/api/account-admin/accounts', { cookie })).status, 200);
    assert.equal((await accounts.get(a.id)).banned, null);
  } finally {
    await new Promise((resolve) => { server.close(resolve); });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the real server mounts the page on its own port, with no extra public port', async () => {
  const { startServer } = await import('../server/index.js');
  const dir = tmpdir();
  const accountFile = path.join(dir, 'accounts.json');
  const announcementFile = path.join(dir, 'announcement.json');
  const store = createAccountStore({ file: accountFile, log: quiet });
  await store.load();
  const account = await store.register({ name: '博士', qq: '12345678', password: 'secret123' });
  const srv = await startServer({
    port: 0, host: '127.0.0.1', workers: 0, stateFile: null,
    accounts: true, accountFile, accountAdminToken: TOKEN, accountAdminPort: 0,
    accountAuditFile: path.join(dir, 'account-admin.jsonl'), accountAdminWeb: true,
    announcementSource: 'file', announcementFile,
    trustProxy: false, log: quiet,
  });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    assert.equal(srv.accountAdminWebUrl, '/admin');
    const page = await fetch(`${base}/admin`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /账号管理/);

    const cookie = cookieValue(await login(base, TOKEN));
    const list = await call(base, '/api/account-admin/accounts', { cookie });
    assert.equal(list.status, 200);
    const body = await list.json();
    assert.equal(body.total, 1);
    assert.equal(body.accounts[0].id, account.id);

    const announcement = await call(base, '/api/account-admin/announcement', { cookie });
    assert.equal(announcement.status, 200);
    const announcementBody = await announcement.json();
    assert.ok(announcementBody.source && typeof announcementBody.source.mode === 'string');
    assert.equal(announcementBody.editable, true);

    const savedAnnouncement = await call(base, '/api/account-admin/announcement', {
      cookie, method: 'PUT',
      body: { enabled: true, title: '维护公告', text: '今晚 23:00 维护', displayMode: 'once',
        expiresAt: '2099-01-01T00:00:00.000Z' },
    });
    assert.equal(savedAnnouncement.status, 200);
    const onDisk = JSON.parse(fs.readFileSync(announcementFile, 'utf8'));
    assert.equal(onDisk.title, '维护公告');
    assert.equal(onDisk.enabled, true);
    assert.match(fs.readFileSync(path.join(dir, 'account-admin.jsonl'), 'utf8'), /"action":"announcement\.update"/);

    // The loopback listener is the separate optional port; the page itself never needs it.
    assert.ok(srv.accountAdminUrl.startsWith('http://127.0.0.1:'));
  } finally {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the announcement tab reads and writes behind the same cookie / CSRF gates', async () => {
  const dir = tmpdir();
  const audit = createAccountAudit({ file: path.join(dir, 'audit.jsonl'), log: quiet });
  let last = null;
  const announcementAdmin = {
    get: async () => ({
      source: { mode: 'file' }, filePath: '/tmp/announcement.json', editable: true, probeMayOverwrite: false,
      shape: 'missing', document: null, current: null, delivery: null,
    }),
    save: async (value) => {
      last = value;
      const document = value.enabled === false
        ? { enabled: false }
        : { enabled: true, title: value.title, text: value.text, displayMode: value.displayMode, expiresAt: value.expiresAt };
      return { source: { mode: 'file' }, filePath: '/tmp/announcement.json', editable: true,
        shape: 'legacy', document, current: null, delivery: null };
    },
  };
  const { base, close } = await bootWeb({ audit, announcementAdmin });
  try {
    const cookie = cookieValue(await login(base, TOKEN));
    const read = await call(base, '/api/account-admin/announcement', { cookie });
    assert.equal(read.status, 200);
    assert.equal((await read.json()).editable, true);

    // A write still needs the custom header.
    const noHeader = await fetch(`${base}/api/account-admin/announcement`, {
      method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true, title: 'x', text: 'y' }),
    });
    assert.equal(noHeader.status, 403);
    assert.equal((await noHeader.json()).error, 'CSRF_HEADER');

    const saved = await call(base, '/api/account-admin/announcement', {
      cookie, method: 'PUT',
      body: { enabled: true, title: '维护公告', text: '今晚 23:00 维护', displayMode: 'once', expiresAt: '2099-01-01T00:00:00.000Z' },
    });
    assert.equal(saved.status, 200);
    assert.equal(last.title, '维护公告');
    const entries = await audit.tail(10);
    assert.deepEqual(entries.map((entry) => entry.action), ['admin.login', 'announcement.update']);
    assert.equal(entries[1].title, '维护公告');
    assert.equal(entries[1].actor, 'web');

    const disabled = await call(base, '/api/account-admin/announcement', {
      cookie, method: 'PUT', body: { enabled: false },
    });
    assert.equal(disabled.status, 200);
    assert.deepEqual((await audit.tail(1)).map((entry) => entry.action), ['announcement.disable']);
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a panel-sourced announcement is shown read-only and refuses writes', async () => {
  const announcementAdmin = {
    get: async () => ({
      source: { mode: 'panel', siteId: 'game' }, filePath: '/tmp/announcement.json', editable: false,
      probeMayOverwrite: false, shape: 'external', document: null, current: null, delivery: null,
    }),
    save: async () => {
      throw Object.assign(new Error('当前公告来源是 panel，只能在运维面板发布'),
        { code: 'ANNOUNCEMENT_SOURCE_READONLY', status: 409 });
    },
  };
  const { base, close } = await bootWeb({ announcementAdmin });
  try {
    const cookie = cookieValue(await login(base, TOKEN));
    const read = await call(base, '/api/account-admin/announcement', { cookie });
    assert.equal(read.status, 200);
    assert.equal((await read.json()).editable, false);

    const write = await call(base, '/api/account-admin/announcement', {
      cookie, method: 'PUT', body: { enabled: false },
    });
    assert.equal(write.status, 409);
    assert.equal((await write.json()).error, 'ANNOUNCEMENT_SOURCE_READONLY');
  } finally {
    await close();
  }
});

test('the players tab lists guests and can kick a live session', async () => {
  const dir = tmpdir();
  const audit = createAccountAudit({ file: path.join(dir, 'audit.jsonl'), log: quiet });
  const now = Date.now();
  const sessions = [
    { playerId: 'p_guest', name: '游客甲', account: null, connected: true, addr: '203.0.113.7', roomCode: 'ABCD', lastSeen: now },
    { playerId: 'p_user', name: '博士', account: { id: 'a1', name: '博士', tag: '1234' }, connected: true, addr: '198.51.100.8', roomCode: null, lastSeen: now },
    { playerId: 'p_offline', name: '离线', account: null, connected: false, addr: '192.0.2.9', roomCode: null, lastSeen: now },
  ];
  const ended = [];
  const network = {
    registry: { all: () => sessions },
    endSessions(match, code, reason) {
      const hits = sessions.filter((session) => match(session));
      for (const session of hits) ended.push({ session, code, reason });
      return hits.length;
    },
  };
  const { base, close } = await bootWeb({ network, audit });
  try {
    const cookie = cookieValue(await login(base, TOKEN));
    const list = await call(base, '/api/account-admin/players', { cookie });
    assert.equal(list.status, 200);
    const body = await list.json();
    assert.equal(body.total, 2, 'only connected sessions');
    assert.ok(body.players.some((player) => player.playerId === 'p_guest' && player.guest === true));
    assert.ok(body.players.some((player) => player.playerId === 'p_user' && player.guest === false));

    const kick = await call(base, '/api/account-admin/players/p_guest/kick', {
      cookie, method: 'POST', body: { reason: '测试踢出' },
    });
    assert.equal(kick.status, 200);
    const kicked = await kick.json();
    assert.equal(kicked.sessionsEnded, 1);
    assert.equal(ended.length, 1);
    assert.equal(ended[0].code, CLOSE.ACCOUNT_REVOKED);
    assert.equal(ended[0].reason, 'kicked by operator');

    const entries = await audit.tail(10);
    assert.deepEqual(entries.map((entry) => entry.action), ['admin.login', 'player.kick']);
    assert.equal(entries[1].guest, true);
    assert.equal(entries[1].playerIp, '203.0.113.7');
    assert.equal(entries[1].sessionsEnded, 1);
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the players tab can IP-ban a guest, list the ban and lift it', async () => {
  const dir = tmpdir();
  const audit = createAccountAudit({ file: path.join(dir, 'audit.jsonl'), log: quiet });
  const ipBans = createIpBanStore({ file: path.join(dir, 'ip-bans.jsonl'), log: quiet });
  const sessions = [
    { playerId: 'p_guest', name: '游客甲', account: null, connected: true, addr: '203.0.113.7', roomCode: 'ABCD', lastSeen: Date.now() },
  ];
  const ended = [];
  const network = {
    registry: { all: () => sessions },
    endSessions(match, code, reason) {
      const hits = sessions.filter((session) => match(session));
      for (const session of hits) ended.push({ session, code, reason });
      return hits.length;
    },
  };
  const { base, close } = await bootWeb({ network, audit, ipBans });
  try {
    const cookie = cookieValue(await login(base, TOKEN));

    const banned = await call(base, '/api/account-admin/players/p_guest/ban-ip', {
      cookie, method: 'POST', body: { durationMs: 3_600_000, reason: '测试 IP 封禁' },
    });
    assert.equal(banned.status, 200);
    const ban = await banned.json();
    assert.equal(ban.key, '203.0.113.7');
    assert.equal(ban.sessionsEnded, 1);
    assert.ok(ban.expiresAt > Date.now());
    assert.equal(ipBans.has('203.0.113.7'), true);
    assert.equal(ended[0].reason, 'ip banned');
    assert.equal(ended[0].code, CLOSE.ACCOUNT_REVOKED);

    const list = await call(base, '/api/account-admin/ip-bans', { cookie });
    assert.equal(list.status, 200);
    const listBody = await list.json();
    assert.equal(listBody.total, 1);
    assert.equal(listBody.entries[0].key, '203.0.113.7');
    assert.equal(listBody.entries[0].reason, '测试 IP 封禁');

    const unbanned = await call(base, '/api/account-admin/ip-bans/unban', {
      cookie, method: 'POST', body: { key: '203.0.113.7' },
    });
    assert.equal(unbanned.status, 200);
    assert.equal(ipBans.has('203.0.113.7'), false);
    assert.deepEqual((await audit.tail(10)).map((entry) => entry.action),
      ['admin.login', 'player.ipban', 'player.ipunban']);
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
