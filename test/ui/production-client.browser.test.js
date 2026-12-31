import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../server/index.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const chrome = process.env.CHROME_PATH || (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const enabled = process.env.SP_E2E === '1' && existsSync(chrome);

test('the production bundle boots, joins the lobby and displays a foreign-connection refusal', {
  skip: enabled ? false : 'run npm run test:client (needs Chrome)', timeout: 120000,
}, async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'sp-production-client-'));
  const publicDir = path.join(temp, 'public'), outDir = path.join(publicDir, 'build');
  let browser, srv;
  try {
    // Build into an isolated install: never consume, clean or replace public/build.
    await mkdir(publicDir, { recursive: true });
    await writeFile(path.join(publicDir, 'index.html'), '<html>source fallback must not be used</html>');
    // The HTML keeps these classic bootstrap scripts outside Vite.
    const bootstrapScripts = new Set(['/js/boot.js', '/js/bootLegacy.js', '/js/webFonts.js']);
    await mkdir(path.join(publicDir, 'js'));
    for (const script of bootstrapScripts) await copyFile(path.join(root, 'public', script), path.join(publicDir, script));
    const { build } = await import('vite');
    await build({ configFile: path.join(root, 'vite.config.js'), logLevel: 'silent', build: { outDir } });
    const manifest = JSON.parse(await readFile(path.join(outDir, '.vite/manifest.json'), 'utf8'));
    const expectedEntry = '/build/' + manifest['index.html'].file;
    srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', publicDir,
      accountFile: path.join(temp, 'accounts.json'), clientBuild: true, quiet: true, countryLookup: () => 'HK' });
    const qq = '12345678';
    const password = 'BuildProbe123';
    const registration = await fetch(new URL('/api/account/register', srv.url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'BuildProbe', qq, password }),
    });
    assert.equal(registration.status, 201, await registration.text());
    const puppeteer = (await import('puppeteer-core')).default;
    browser = await puppeteer.launch({ executablePath: chrome, headless: true,
      args: ['--no-first-run', '--no-sandbox'], protocolTimeout: 30000 });
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => { globalThis.__SP_ENTRY_FILM__ = 'off'; });
    await page.setViewport({ width: 1366, height: 900 });
    const errors = [], failedModules = [], modules = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (response) => {
      if (new URL(response.url()).pathname.endsWith('.js')) {
        modules.push(response.url());
        if (response.status() >= 400) failedModules.push(response.url());
      }
    });
    await page.goto(srv.url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.title-login input[autocomplete="username"]');
    if (await page.$('.fullscreen-prompt')) {
      await page.locator('.fullscreen-prompt button.btn--secondary').click();
      await page.waitForSelector('.fullscreen-prompt', { hidden: true });
    }
    await page.locator('.title-login input[autocomplete="username"]').fill(qq);
    await page.locator('.title-login input[autocomplete="current-password"]').fill(password);
    await page.locator('.title-login .auth__submit').click();
    try { await page.waitForSelector('.lobby-screen'); }
    catch (cause) {
      const text = await page.evaluate(() => document.body.innerText.slice(-2000));
      throw new Error(`Production login failed: ${JSON.stringify({ errors, failedModules, text, sessions: srv.registry.size })}`, { cause });
    }
    assert.equal(srv.network.connectionCount, 1);
    assert.ok(modules.some((url) => new URL(url).pathname === expectedEntry), 'the fresh build entry was requested');
    const gameOrigin = new URL(srv.url).origin;
    assert.deepEqual(modules.filter((url) => {
      const { origin, pathname } = new URL(url);
      const script = pathname.replace(/^\/_v\/[a-f0-9]{16}(?=\/)/, '');
      return origin !== gameOrigin || !(script.startsWith('/build/assets/') || bootstrapScripts.has(script) || script === '/js/asset-cdn.js');
    }), [], 'app scripts use the production build, classic bootstrap files or server-generated CDN config');
    assert.deepEqual(failedModules, []);
    assert.deepEqual(errors, []);
    srv.lobby.applyRoomConfig({ allowForeignConnections: false });
    const blocked = await browser.newPage();
    blocked.on('pageerror', (error) => errors.push(error.message));
    await blocked.setExtraHTTPHeaders({ 'X-Real-IP': '203.0.113.1' });
    const refusal = await blocked.goto(srv.url, { waitUntil: 'domcontentloaded' });
    assert.equal(refusal.status(), 403);
    assert.deepEqual(await refusal.json(), { code: 'FOREIGN_CONNECTIONS_DISABLED', msg: '本服务器暂时仅对中国大陆服务' });
    assert.equal(await blocked.$('.title-screen'), null);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    assert.equal(srv.network.foreignSessions.stats().connectionDenied, 1);
    assert.equal(srv.network.connectionCount, 1, 'existing authenticated connection stays online');
    assert.equal(srv.registry.size, 1, 'refusal allocates no new identity');
    assert.deepEqual(errors, []);
  } finally {
    try { await browser?.close(); }
    finally { try { await srv?.close(); } finally { await rm(temp, { recursive: true, force: true }); } }
  }
});

test('the production battle runner loads the versioned simulator, counts enemies and spawns them', {
  skip: enabled ? false : 'run npm run test:client (needs Chrome)', timeout: 120000,
}, async () => {
  const temp = await mkdtemp(path.join(tmpdir(), 'sp-production-battle-'));
  const publicDir = path.join(temp, 'public');
  let browser, srv;
  try {
    await mkdir(path.join(publicDir, 'js'), { recursive: true });
    for (const name of ['boot.js', 'webFonts.js']) {
      await copyFile(path.join(root, 'public/js', name), path.join(publicDir, 'js', name));
    }
    const { build } = await import('vite');
    await build({ configFile: path.join(root, 'vite.config.js'), logLevel: 'silent',
      build: { outDir: path.join(publicDir, 'build') } });
    srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', publicDir,
      clientBuild: true, quiet: true });
    const { makeMatch } = await import('../match/harness.js');
    const { buildBattleSpec } = await import('../../server/sim/spec.js');
    const h = makeMatch({ mode: 'solo', difficulty: 'FUNNY', seed: 1 }).start();
    let spec;
    try {
      h.toPrep(1);
      spec = buildBattleSpec({ ...h.m._normalOpts(h.ps('p_0')), battleId: 'production-probe', content: 'builtin' });
    } finally { h.m.dispose(); }
    const total = spec.spawns.reduce((n, s) => n + s.count, 0);
    assert.ok(total > 0);
    const puppeteer = (await import('puppeteer-core')).default;
    browser = await puppeteer.launch({ executablePath: chrome, headless: true,
      args: ['--no-first-run', '--no-sandbox'], protocolTimeout: 30000 });
    const page = await browser.newPage();
    const errors = [], failedModules = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (response) => {
      if (new URL(response.url()).pathname.endsWith('.js') && response.status() >= 400) failedModules.push(response.url());
    });
    await page.goto(srv.url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!globalThis.__SP_RUNNER__);
    const result = await page.evaluate(async (spec) => {
      const runner = globalThis.__SP_RUNNER__;
      let last = null, spawns = 0;
      const offSnap = runner.on('snap', (snap) => { last = snap; });
      const offEv = runner.on('ev', (msg) => { spawns += msg.ev.filter((e) => e[0] === 'spawn').length; });
      try {
        await runner.onStart({ spec, battleId: spec.battleId, fieldId: spec.fieldId, kind: spec.kind,
          authoritative: false, elapsed: 5, speed: 2 });
        // Preparation silently catches up the first spawns; observe the next scheduled enemy live.
        await new Promise((resolve) => setTimeout(resolve, 2500));
        const battle = runner.currentBattle();
        return { state: runner.state(), total: last?.total, time: battle?.time, spawns };
      } finally { offSnap(); offEv(); runner.clear(); }
    }, spec);
    assert.deepEqual(failedModules, [], 'the production page must resolve every native simulator dependency');
    assert.deepEqual(errors, []);
    assert.ok(result.state && !result.state.loading, 'the battle must finish loading');
    assert.equal(result.total, total, 'the HUD receives the actual scheduled enemy count');
    assert.ok(result.time >= 8 && result.spawns > 0, 'the real simulator advances and emits enemy spawn events');
  } finally {
    try { await browser?.close(); }
    finally { try { await srv?.close(); } finally { await rm(temp, { recursive: true, force: true }); } }
  }
});
