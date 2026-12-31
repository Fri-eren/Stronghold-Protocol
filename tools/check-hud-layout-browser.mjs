/* global window, document */
// Run against a local server started with --source-client (port 3037 by default).
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { getVersionData } from '../server/data.js';
import { makeMatch } from '../test/match/harness.js';

const base = process.env.BATTLE_CHECK_URL || 'http://127.0.0.1:3037';
const values = getVersionData('act3autochess@V3_1');
const harness = makeMatch({ data: values, humans: 2, mode: 'coop', difficulty: 'NORMAL', seed: 7 }).start();
harness.m.enterBandDraft();
for (const pid of harness.m.draft.order.slice()) {
  const id = harness.m.gd.bandIds().find(id => !harness.m.bandTaken(id, pid));
  assert.equal(harness.m.handle(pid, { t: 'g.band', bandId: id }).ok, true);
}
for (const p of harness.m.order) harness.m.handle(p.playerId, { t: 'g.allianceDiyReady' });
harness.runToPhase('PREP');
harness.setStage('act3autochess_m01');
const frame = () => ({ pub: { ...harness.m.publicView(), deadline: Date.now() + 55000 }, priv: harness.m.players.get('p_0').privateView() });
const browser = await puppeteer.launch({ executablePath: process.env.BOSS_CHECK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1600, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base + '/' ? r.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
  await page.goto(base + '/');
  await page.exposeFunction('battleRequest', (type, args) => {
    const result = harness.m.handle('p_0', { t: type, ...args });
    return { result, ...frame() };
  });
  await page.evaluate(async ({ values, state }) => {
    const { data } = await import('/js/data.js');
    const assets = await (await fetch('/data/assets.json')).json();
    data.setContent({ id: 'battle-reference-check', values: { ...values, assets } });
    const { store } = await import('/js/store.js');
    store.set({ me: { playerId: 'p_0' }, room: { mode: 'coop', version: 'act3autochess@V3_1', inMatch: true }, match: { public: state.pub, private: state.priv }, connection: { status: 'online', ping: 50 } });
    const { net } = await import('/js/net.js');
    net.request = async (type, args) => {
      const response = await window.battleRequest(type, args);
      if (response.result?.error) throw new Error(response.result.error);
      if (['g.freeze', 'g.refresh', 'g.ready', 'g.buy'].includes(type)) store.set({ match: { ...store.get().match, public: response.pub, private: response.priv } });
      return {};
    };
    const { h, render } = await import('/vendor/preact.module.js');
    const { GameScreen } = await import('/js/screens/game.js');
    document.body.innerHTML = '<div id="battle-test"></div>';
    const { DialogHost } = await import('/js/ui/components.js');
    render(h('div', null, h(GameScreen), h(DialogHost)), document.querySelector('#battle-test'));
  }, { values, state: frame() });
  await page.waitForFunction(() => window.__SP_VIEW__?.raw?.debug?.board3d?.official, { timeout: 45000 });
  await new Promise(r => setTimeout(r, 1200));
  for (const [width, height] of [[1600, 900], [1040, 585], [844, 475], [667, 375], [390, 844]]) {
    await page.setViewport({ width, height });
    await new Promise(r => setTimeout(r, 300));
    const layout = await page.evaluate(() => {
      const rect = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
      const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const corner = rect(document.querySelector('.gm__corner'));
      const shop = rect(document.querySelector('.shopbar__row'));
      const buttons = [...document.querySelectorAll('.gtop__utilities button')].map(rect);
      const center = rect(document.querySelector('.gtop__center'));
      return { corner, shop, buttons, overlap: overlap(corner, shop), topOverlap: buttons.some(r => overlap(r, center)),
        removed: !!document.querySelector('.gm__guide, .gm__announcement'), tools: document.querySelectorAll('.gtop__utilities button').length };
    });
    assert.equal(layout.overlap, false, `bottom collision at ${width}: ${JSON.stringify(layout)}`);
    assert.equal(layout.topOverlap, false, `top collision at ${width}: ${JSON.stringify(layout)}`);
    assert.equal(layout.tools, 2);
    assert.equal(layout.removed, false);
    assert.ok(layout.buttons.every(r => r.left >= 0 && r.right <= width && r.top >= 0 && r.bottom <= height));
    console.log('layout', width, height, JSON.stringify(layout));
    await page.screenshot({ path: `.tmp-build/hud-layout-${width}.png` });
  }
  await page.click('.gm__settings');
  await page.waitForSelector('.set-row', { timeout: 10000 });
  await page.keyboard.press('Escape');
  await page.click('.gm__fs');
  await page.waitForFunction(() => !!document.fullscreenElement);
  await page.click('.gm__fs');
  await page.waitForFunction(() => !document.fullscreenElement);
  // A wider future toolbar must move above the shop; removing it restores the original position.
  await page.setViewport({ width: 844, height: 475 });
  await page.evaluate(() => {
    const corner = document.querySelector('.gm__corner');
    const future = document.createElement('button');
    future.id = 'future-hud-button';
    future.style.cssText = 'width:300px;height:44px;flex:none';
    future.textContent = 'Future toolbar control';
    corner.append(future);
  });
  await page.waitForFunction(() => {
    const a = document.querySelector('.gm__corner').getBoundingClientRect();
    const b = document.querySelector('.shopbar__row').getBoundingClientRect();
    return a.bottom < b.top;
  });
  await page.evaluate(() => document.querySelector('#future-hud-button').remove());
  await page.click('.funds__collapse');
  await page.waitForSelector('.shopbar-tab');
  await page.click('.shopbar-tab__btn');
  await page.waitForSelector('.shopbar__row');
  assert.deepEqual(errors, []);
  console.log('PASS: five viewport sizes; settings; enter/exit fullscreen; future toolbar growth; collapse/expand shop');
} finally { await browser.close(); harness.m.dispose(); }
