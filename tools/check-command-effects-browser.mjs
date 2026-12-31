/* global window, document */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { getVersionData } from '../server/data.js';
import { makeMatch } from '../test/match/harness.js';

const base = process.env.BATTLE_CHECK_URL || 'http://127.0.0.1:3037';
const theme = process.env.COMMAND_CHECK_THEME || 'initial';
fs.mkdirSync('.tmp-build', { recursive: true });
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
    if (type === 'g.command') console.log('command', JSON.stringify(args), JSON.stringify(result));
    return { result, ...frame() };
  });
  await page.evaluate(async ({ values, state, theme }) => {
    localStorage.setItem('sp.ui-theme.v1', theme);
    await (await import('/js/ui/uiThemes.js')).startUITheme();
    const { data } = await import('/js/data.js');
    const assets = await (await fetch('/data/assets.json')).json();
    data.setContent({ id: 'battle-reference-check', values: { ...values, assets } });
    const { store } = await import('/js/store.js');
    store.set({ me: { playerId: 'p_0' }, room: { mode: 'coop', version: 'act3autochess@V3_1', inMatch: true }, match: { public: state.pub, private: state.priv }, connection: { status: 'online', ping: 50 } });
    const { net } = await import('/js/net.js');
    net.request = async (type, args) => {
      const response = await window.battleRequest(type, args);
      if (response.result?.error) throw new Error(response.result.error);
      if (['g.freeze', 'g.refresh', 'g.ready', 'g.buy', 'g.command'].includes(type)) store.set({ match: { ...store.get().match, public: response.pub, private: response.priv } });
      return {};
    };
    const { h, render } = await import('/vendor/preact.module.js');
    const { GameScreen } = await import('/js/screens/game.js');
    document.body.innerHTML = '<div id="battle-test"></div>';
    const { DialogHost } = await import('/js/ui/components.js');
    const { ToastHost } = await import('/js/ui/toasts.js');
    render(h('div', null, h(GameScreen), h(DialogHost), h(ToastHost)), document.querySelector('#battle-test'));
  }, { values, state: frame(), theme });
  await page.waitForFunction(() => window.__SP_VIEW__?.raw?.debug?.board3d?.official, { timeout: 45000 });
  await new Promise(r => setTimeout(r, 1200));
  const owner = harness.m.players.get('p_0');
  const publish = async () => page.evaluate(async state => {
    const { store } = await import('/js/store.js'); store.set({ match: { ...store.get().match, public: state.pub, private: state.priv } });
  }, frame());
  owner.bandId = 'band_price'; owner.funds = 20; owner.dirty();
  await publish();
  await page.waitForSelector('.battle-strategy__portrait');
  const gearIndex = owner.shop.slots.findIndex(s => s?.kind === 'item');
  const basePrice = owner.priceOf(owner.shop.slots[gearIndex]);
  await page.click('.battle-strategy__portrait');
  await page.waitForSelector('.battle-strategy__locked');
  assert.equal(owner.counters['command:itemDiscount'], 1);
  assert.equal(owner.priceOf(owner.shop.slots[gearIndex]), Math.max(0, basePrice - 1));
  const rec = Object.values(values.chess).find(c => c.tier === 2 && !c.isGolden && !c.isDiy && harness.m.pool.has(c.chessId));
  const piece = owner.acquireChess(rec.chessId, { source: 'test' });
  owner.bandId = 'band_evolve'; owner.funds = 5; owner.recompute();
  await publish();
  await page.waitForFunction(() => document.querySelector('.battle-strategy__cost')?.textContent.trim() === '1');
  await page.waitForFunction(uid => !!window.__SP_VIEW__?.pieceScreenRect(uid), {}, piece.uid);
  const point = await page.evaluate(async uid => {
    const view = window.__SP_VIEW__;
    const r = view.pieceScreenRect(uid);
    if (!r) return null;
    return { x:r.x + r.width / 2, y:r.y + r.height / 2, rect:r };
  }, piece.uid);
  assert.ok(point, 'the real bench operator has a screen rectangle');
  const portrait = await page.$('.battle-strategy__portrait');
  const box = await portrait.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(point.x, point.y, { steps: 12 });
  await page.waitForSelector('.strategy-aim');
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.battle-strategy__locked'));
  assert.equal(owner.funds, 4);
  assert.equal(owner.effects.some(e => e.key === 'command' && e.data.kind === 'elite' && e.data.uid === piece.uid), true);
  assert.equal(piece.id, rec.chessId, 'the permanent piece is not promoted');
  const funds = owner.funds;
  await page.click('.battle-strategy__portrait');
  assert.equal(owner.funds, funds);
  owner.bandId = 'band_dance'; harness.m.round = 4; owner.dirty();
  await publish();
  await page.waitForFunction(() => document.querySelector('.battle-strategy__uses')?.textContent === '2');
  assert.equal(await page.$('.battle-strategy__cost'), null);
  const tiles = [...owner.deployMap().keys()].filter(k => !owner.board.has(k)).map(k => k.split(',').map(Number));
  const tilePoint = await page.evaluate(tiles => {
    const visible = tiles.map(([row, col]) => ({ row, col, ...window.__SP_VIEW__.tileScreen(row, col) }))
      .filter(p => p.poly && document.elementFromPoint(p.x, p.y)?.closest('.gm__field'));
    // Pick an interior board tile away from the roster and the edge of the camera viewport.
    return visible.sort((a, b) => Math.abs(a.x - window.innerWidth / 2) - Math.abs(b.x - window.innerWidth / 2))[0] ?? null;
  }, tiles);
  assert.ok(tilePoint);
  const freeBox = await (await page.$('.battle-strategy__portrait')).boundingBox();
  await page.mouse.move(freeBox.x + freeBox.width / 2, freeBox.y + freeBox.height / 2);
  await page.mouse.down(); await page.mouse.move(tilePoint.x, tilePoint.y, { steps:12 }); await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.battle-strategy__uses')?.textContent === '1');
  await page.screenshot({ path: `.tmp-build/command-effects-${theme}.png` });
  for (const [width, height] of [[1600,900], [844,475], [390,844]]) {
    await page.setViewport({ width, height });
    await new Promise(resolve => setTimeout(resolve, 250));
    const badge = await page.$eval('.battle-strategy__uses', el => {
      const r = el.getBoundingClientRect(), p = el.parentElement.getBoundingClientRect();
      return { left:r.left, right:r.right, bottom:r.bottom, below:r.top >= p.top + p.height * .7 };
    });
    assert.ok(badge.below && badge.left >= 0 && badge.right <= width && badge.bottom <= height, JSON.stringify({width,height,...badge}));
  }
  assert.deepEqual(errors, []);
  console.log('PASS: real GameScreen click command changes server-side next-item price; dragging onto a real bench operator spends exactly 1 coin and queues temporary elite; duplicate use does not spend');
} finally { await browser.close(); harness.m.dispose(); }
