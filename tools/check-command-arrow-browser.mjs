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
    const { store } = await import('/js/store.js');
    const { data } = await import('/js/data.js');
    const state = store.get();
    const bonds = Object.values(data.get('bonds')).filter(b => !b.noStack && b.thresholds?.length).slice(0, 2);
    store.set({ match: { ...state.match, private: { ...state.match.private, bandId:'band_evolve', funds:10, command:null,
      bonds: bonds.map(b => ({ bondId:b.bondId, active:true, count:b.thresholds[0], thresholds:b.thresholds, layers:1, tier:1 })) } } });
  });
  await page.waitForSelector('.gm__bonds .bond__name');
  const avatar = await (await page.$('.battle-strategy__portrait')).boundingBox();
  const clip = { x:Math.ceil(avatar.x + 12), y:Math.ceil(avatar.y + 12), width:Math.floor(avatar.width - 24), height:Math.floor(avatar.height - 24) };
  const before = await page.screenshot({ clip });
  await page.mouse.move(avatar.x + avatar.width / 2, avatar.y + avatar.height / 2);
  await page.mouse.down();
  await page.mouse.move(avatar.x - 110, avatar.y + avatar.height / 2, { steps:10 });
  await page.waitForSelector('.strategy-aim__arrow');
  const inspect = () => page.evaluate(() => {
    const bounds = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { left:r.left,top:r.top,right:r.right,bottom:r.bottom }; };
    return { tail:Number(document.querySelector('.strategy-aim stop').getAttribute('stop-opacity')),
      hint:bounds('.strategy-aim__hint'), bonds:bounds('.gm__bonds'), portrait:bounds('.battle-strategy__portrait'),
      radius:Number(document.querySelector('.strategy-aim mask circle').getAttribute('r')),
      head:Number([...document.querySelectorAll('.strategy-aim stop')].at(-1).getAttribute('stop-opacity')) };
  });
  const near = await inspect();
  assert.ok(near.hint.top >= near.bonds.bottom + 10);
  assert.ok(near.radius > avatar.width / 2);
  assert.deepEqual(await page.screenshot({ clip }), before, 'the arrow leaves the portrait pixels unchanged');
  await page.screenshot({ path:'.tmp-build/command-arrow-near.png' });
  await page.mouse.move(170, avatar.y + avatar.height / 2, { steps:14 });
  const far = await inspect();
  assert.ok(far.tail < near.tail / 3, JSON.stringify({near,far}));
  assert.equal(far.head, near.head);
  assert.deepEqual(await page.screenshot({ clip }), before, 'the long arrow also leaves the portrait unchanged');
  await page.screenshot({ path:'.tmp-build/command-arrow-far.png' });
  await page.keyboard.press('Escape'); await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector('.strategy-aim'));
  for (const [width,height] of [[844,475],[390,844]]) {
    await page.setViewport({ width,height });
    await new Promise(resolve => setTimeout(resolve, 300));
    const p = await (await page.$('.battle-strategy__portrait')).boundingBox();
    await page.mouse.move(p.x + p.width/2, p.y + p.height/2); await page.mouse.down();
    await page.mouse.move(p.x - 120, p.y + p.height/2, { steps:8 });
    await page.waitForSelector('.strategy-aim__hint');
    const layout = await inspect();
    assert.ok(layout.hint.top >= layout.bonds.bottom + 10, JSON.stringify(layout));
    assert.ok(layout.hint.left >= 0 && layout.hint.right <= width && layout.hint.bottom <= height);
    assert.ok(layout.hint.right <= layout.portrait.left || layout.hint.left >= layout.portrait.right || layout.hint.top >= layout.portrait.bottom || layout.hint.bottom <= layout.portrait.top);
    await page.screenshot({ path:`.tmp-build/command-arrow-${width}.png` });
    await page.keyboard.press('Escape'); await page.mouse.up();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed:true, nearTail:near.tail, farTail:far.tail, portraitUnchanged:true, hintBelowBonds:true, sizes:3 }));
} finally { await browser.close(); harness.m.dispose(); }
