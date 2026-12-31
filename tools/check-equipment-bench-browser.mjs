/* global window, document */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { getVersionData } from '../server/data.js';
import { MetaRegistry } from '../server/match/effectsMeta.js';
import { registerBuiltins } from '../server/match/builtinMeta.js';
import { makeMatch } from '../test/match/harness.js';

const values = getVersionData('act3autochess@V3_1');
const registry = new MetaRegistry(); registerBuiltins(registry, values);
const harness = makeMatch({ data: values, registry, humans: 1, fake: true, seed: 7 }).start();
harness.m.enterBandDraft();
harness.m.handle('p_0', { t: 'g.band', bandId: 'band_amiya' });
harness.m.handle('p_0', { t: 'g.allianceDiyReady' });
harness.runToPhase('PREP'); harness.setStage('act3autochess_m01');
const ps = harness.ps('p_0');
ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null); ps.funds = 1000;
const operators = Object.values(values.chess).filter(c => c.visible && !c.isGolden && !c.tokens?.length && c.position === 'MELEE').slice(0, 10);
const owned = operators.map(c => ps.acquireChess(c.chessId, { fromPool: false, silent: true }));
const gears = ['125', '126', '127', '132', '138'].map(e => ps.acquireItem(Object.values(values.items).find(i => i.effectId === `eff_acarm${e}`).id));
const owner = owned[0], gear = gears[0];
const frame = () => ({ pub: { ...harness.m.publicView(), deadline: Date.now() + 55000 }, priv: ps.privateView() });
const server = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
let browser;
try {
  browser = await puppeteer.launch({ executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage(), errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  const base = server.url.replace(/\/$/, '');
  await page.setViewport({ width: 1680, height: 1000 });
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base + '/' ? r.respond({ status: 200, contentType: 'text/html',
    body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.exposeFunction('benchRequest', (type, args) => {
    const result = harness.m.handle('p_0', { t: type, ...args }); requests.push({ type, args, result });
    return { result, ...frame() };
  });
  await page.evaluate(async ({ values, state }) => {
    const { data } = await import('/js/data.js');
    const assets = await (await fetch('/data/assets.json')).json();
    data.setContent({ id: 'equipment-bench-check', values: { ...values, assets } });
    const { store } = await import('/js/store.js');
    store.set({ me: { playerId: 'p_0' }, room: { mode: 'coop', version: 'act3autochess@V3_1', inMatch: true },
      match: { public: state.pub, private: state.priv }, connection: { status: 'online', ping: 20 } });
    const { net } = await import('/js/net.js');
    net.request = async (type, args) => {
      const response = await window.benchRequest(type, args);
      if (response.result?.error) throw new Error(response.result.error);
      store.set({ match: { ...store.get().match, public: response.pub, private: response.priv } });
      return {};
    };
    const { h, render } = await import('/vendor/preact.module.js');
    const { GameScreen } = await import('/js/screens/game.js');
    const { DialogHost } = await import('/js/ui/components.js');
    document.body.innerHTML = '<div id="bench-test"></div>';
    render(h('div', null, h(GameScreen), h(DialogHost)), document.querySelector('#bench-test'));
  }, { values, state: frame() });
  await page.waitForFunction(() => window.__SP_VIEW__?.raw?.debug?.board3d?.official, { timeout: 45000 });
  await page.waitForFunction(uid => window.__SP_VIEW__?.raw?.pieceScreenRect(uid), {}, gear.uid);
  await new Promise(r => setTimeout(r, 1500));
  const depth = await page.evaluate(({ itemUid, operatorUid }) => {
    const views = window.__SP_VIEW__.raw.debug.views;
    return { equipment: views.get('p:' + itemUid).root.zIndex, operator: views.get('p:' + operatorUid).root.zIndex };
  }, { itemUid: gear.uid, operatorUid: owner.uid });
  assert.ok(depth.equipment < depth.operator, 'resting equipment is behind the front-row operator');
  await page.screenshot({ path: '.cache/equipment-bench-full.png' });
  const points = await page.evaluate(({ from, to }) => {
    const v = window.__SP_VIEW__.raw;
    return { from: v.tileScreen(7, from), to: v.tileScreen(7, to) };
  }, { from: ps.find(gear.uid).idx, to: ps.find(owner.uid).idx });
  await page.mouse.move(points.from.x, points.from.y);
  await page.mouse.down();
  await page.mouse.move(points.from.x + 15, points.from.y, { steps: 3 });
  // Deployment may fold the shop and animate the camera. Target the operator
  // after that flight, as a player following its visible tile would.
  await new Promise(r => setTimeout(r, 900));
  const draggedDepth = await page.evaluate(({ itemUid, operatorUid }) => {
    const views = window.__SP_VIEW__.raw.debug.views;
    return { equipment: views.get('p:' + itemUid).root.zIndex, operator: views.get('p:' + operatorUid).root.zIndex };
  }, { itemUid: gear.uid, operatorUid: owner.uid });
  assert.ok(draggedDepth.equipment > draggedDepth.operator, 'dragged equipment is above the operator');
  const targetPoint = await page.evaluate(idx => window.__SP_VIEW__.raw.tileScreen(7, idx), ps.find(owner.uid).idx);
  await page.mouse.move(targetPoint.x, targetPoint.y, { steps: 20 });
  await page.mouse.up();
  await new Promise(r => setTimeout(r, 500));
  await page.waitForFunction(async ({ uid, id }) => {
    const { store } = await import('/js/store.js');
    return store.get().match.private.hand.find(p => p?.uid === uid)?.items?.some(i => i.id === id);
  },
    { timeout: 10000 }, { uid: owner.uid, id: gear.id });
  assert.ok(owner.items.some(i => i.id === gear.id), JSON.stringify(requests));
  assert.ok(requests.some(r => r.type === 'g.equip' && r.result.ok));
  assert.deepEqual(errors, []);
  await page.screenshot({ path: '.cache/equipment-bench-equipped.png' });
  console.log(JSON.stringify({ passed: true, operators: 10, equipment: 5, restingOperatorEquipped: true, restingDepth: depth, draggedDepth, requests, errors }));
} finally {
  await browser?.close(); harness.m.dispose(); await server.close();
}
