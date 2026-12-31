/* global window, document */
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
  await page.evaluate(async () => {
    const { h, render } = await import('/vendor/preact.module.js');
    const { StrategyPeek } = await import('/js/ui/strategyCommand.js');
    const { ToastHost } = await import('/js/ui/toasts.js');
    window.commandCalls = [];
    window.drawCommand = (bandId, funds = 10, implemented = true, phase = 'PREP') => {
      const onUse = implemented ? target => window.commandCalls.push(target) : null;
      render(h('div', { class: 'screen gm' }, h('div', { class: 'gm__hud' }, h(StrategyPeek, { bandId, phase, funds, onUse })), h(ToastHost)), document.querySelector('#battle-test'));
    };
    window.drawCommand('band_amiya');
  });
  await page.waitForSelector('.battle-strategy__portrait');
  await page.click('.battle-strategy__toggle');
  await page.waitForSelector('.battle-strategy__details');
  assert.match(await page.$eval('.battle-strategy__details', el => el.textContent), /众志合一/);
  await page.click('.battle-strategy__portrait');
  await page.waitForSelector('.battle-strategy__notice');
  assert.equal(await page.$eval('.battle-strategy__notice', el => el.textContent), '被动指令无法主动使用');
  assert.equal(await page.$('.battle-strategy__details'), null);
  assert.equal(await page.$('.battle-strategy__cost'), null);
  await page.screenshot({ path: '.tmp-build/command-passive.png' });
  await page.evaluate(() => window.drawCommand('band_evolve'));
  await page.waitForSelector('.battle-strategy__cost');
  assert.equal(await page.$eval('.battle-strategy__cost', el => el.textContent.trim()), '1');
  await page.click('.battle-strategy__toggle');
  await page.waitForSelector('.battle-strategy__details');
  assert.match(await page.$eval('.battle-strategy__details', el => el.textContent), /拖拽使用/);
  assert.doesNotMatch(await page.$eval('.battle-strategy__details', el => el.textContent), /消耗1/);
  await page.screenshot({ path: '.tmp-build/command-evolve-details.png' });
  const avatar = await page.$('.battle-strategy__portrait');
  const box = await avatar.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(1000, 470, { steps: 12 });
  await page.waitForSelector('.strategy-aim');
  assert.equal(await page.$eval('.strategy-aim__hint', el => el.textContent), '请指向战场或整备区的干员');
  await page.screenshot({ path: '.tmp-build/command-drag.png' });
  await page.mouse.up();
  await page.waitForFunction(() => window.commandCalls.length === 1);
  assert.equal(await page.evaluate(() => window.commandCalls[0].targetType), 'operator');
  await page.evaluate(() => window.drawCommand('band_price'));
  await page.click('.battle-strategy__portrait');
  await page.waitForFunction(() => window.commandCalls.length === 2);
  assert.equal(await page.$('.battle-strategy__cost'), null);
  await page.evaluate(() => window.drawCommand('band_evolve', 0));
  await page.click('.battle-strategy__portrait');
  await page.waitForFunction(() => document.querySelector('.toast-host')?.textContent.includes('资金不足'));
  assert.equal(await page.$('.strategy-aim'), null);
  await page.evaluate(() => window.drawCommand('band_evolve', 10, false));
  await page.click('.battle-strategy__portrait');
  await page.waitForSelector('.strategy-aim');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.strategy-aim'));
  await page.evaluate(() => window.drawCommand('band_price', 10, false));
  await page.click('.battle-strategy__portrait');
  await page.waitForFunction(() => document.querySelector('.toast-host')?.textContent.includes('实际效果尚未接入'));
  for (const [width, height] of [[844,475],[390,844]]) {
    await page.setViewport({ width, height });
    await page.evaluate(() => window.drawCommand('band_evolve'));
    if (!(await page.$('.battle-strategy__details'))) await page.click('.battle-strategy__toggle');
    await page.waitForSelector('.battle-strategy__details');
    const details = await page.$eval('.battle-strategy__details', el => { const r = el.getBoundingClientRect(); return { left:r.left,right:r.right,top:r.top,bottom:r.bottom }; });
    assert.ok(details.left >= 0 && details.right <= width && details.top >= 0 && details.bottom <= height, JSON.stringify(details));
    await page.screenshot({ path: `.tmp-build/command-details-${width}.png` });
    await page.evaluate(() => window.drawCommand('band_amiya'));
    await page.click('.battle-strategy__portrait');
    await page.waitForSelector('.battle-strategy__notice');
    const notice = await page.$eval('.battle-strategy__notice', el => { const r = el.getBoundingClientRect(); return { top:r.top, left:r.left, right:r.right, bottom:r.bottom }; });
    assert.ok(notice.top >= 0 && notice.left >= 0 && notice.right <= width && notice.bottom <= height, JSON.stringify(notice));
  }
  assert.deepEqual(errors, []);
  console.log('PASS: independent view/use controls; passive popup; 1-coin badge; drag arrow; click command; insufficient funds; Escape; unavailable effect notice; 3 viewport sizes');
} finally { await browser.close(); harness.m.dispose(); }
