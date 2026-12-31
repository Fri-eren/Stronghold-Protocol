/* global window, document */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { getVersionData } from '../server/data.js';
import { makeMatch } from '../test/match/harness.js';

const base = process.env.PEN_CHECK_URL || 'http://127.0.0.1:3037';
const values = getVersionData('act3autochess@V3_1');
const bossPrep = process.argv.includes('--boss');
const harness = makeMatch({ data: values, humans: 1, mode: 'coop', seed: 7, fake: bossPrep }).start();
harness.setStage(process.env.PEN_CHECK_STAGE || (bossPrep ? 'act3autochess_m05' : 'act3autochess_m01'));
harness.m.enterBandDraft();
harness.m.handle('p_0', { t: 'g.band', bandId: 'band_amiya' });
harness.m.handle('p_0', { t: 'g.allianceDiyReady' });
if (bossPrep) assert.ok(harness.drive(() => harness.m.phase === 'PREP' && harness.m.round === harness.m.gd.bossRound));
else harness.runToPhase('PREP');
const browser = await puppeteer.launch({ executablePath: process.env.BOSS_CHECK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1746, height: 1096 });
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base + '/' ? r.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
  await page.goto(base + '/');
  await page.evaluate(async ({ values, pub, priv }) => {
    const { data } = await import('/js/data.js');
    const assets = await (await fetch('/data/assets.json')).json();
    data.setContent({ id: 'third-pen-check', values: { ...values, assets } });
    const { store } = await import('/js/store.js');
    store.set({ me: { playerId: 'p_0' }, room: { mode: 'coop', version: 'act3autochess@V3_1', inMatch: true }, match: { public: pub, private: priv }, connection: { status: 'online', ping: 5 } });
    const { h, render } = await import('/vendor/preact.module.js');
    const { GameScreen } = await import('/js/screens/game.js');
    document.body.innerHTML = '<div id="pen-test"></div>';
    render(h(GameScreen), document.querySelector('#pen-test'));
  }, { values, pub: harness.m.publicView(), priv: harness.m.players.get('p_0').privateView() });
  await page.waitForFunction(() => window.__SP_VIEW__?.raw?.debug?.board3d?.official, { timeout: 45000 });
  await new Promise(r => setTimeout(r, 800));
  const before = await page.evaluate(() => window.__SP_VIEW__.raw.debug.cam.params());
  const originalScene = await page.evaluate(() => {
    const view = window.__SP_VIEW__.raw, scene = view.debug.board3d.official;
    return { id: view.debug.board3d.stage.sceneId, groups: Object.keys(scene.groups), stats: view.stats() };
  });
  if (bossPrep) {
    assert.ok(originalScene.stats.pen > 0 && !originalScene.stats.penHidden);
    assert.ok(!originalScene.groups.includes('S3_PEN'), 'native upper scenery stays attached to the boss scene');
  }
  await page.screenshot({ path: bossPrep ? '.cache/third-boss-pen-before.png' : '.cache/third-pen-before.png' });
  await page.click('[data-testid="check-enemy"]');
  await page.waitForFunction(() => document.querySelector('.gm')?.dataset.camera === 'pen');
  await new Promise(r => setTimeout(r, 600));
  const result = await page.evaluate((bossPrep) => {
    const view = window.__SP_VIEW__.raw, cam = view.debug.cam;
    const board = view.debug.board3d;
    const corners = bossPrep ? [[7, 7], [7, 13], [11, 7], [11, 13]] : [[8, 12], [8, 18], [12, 12], [12, 18]];
    return { camera: cam.params(), scene: board.stage.sceneId, gates: board.board.gates, stats: view.stats(),
      tiles: corners.map(([r, c]) => cam.project(c, r)), width: window.innerWidth, height: window.innerHeight };
  }, bossPrep);
  assert.equal(result.camera.tx, bossPrep ? 10 : 15);
  for (const point of result.tiles) assert.ok(point.x > 0 && point.x < result.width && point.y > 0 && point.y < result.height);
  assert.equal(result.scene, originalScene.id);
  assert.ok(result.stats.pen > 0 && !result.stats.penHidden);
  if (bossPrep) {
    assert.match(result.scene, /_sub_03$/);
    assert.deepEqual(result.gates.filter((gate) => gate.r > 6).map(({ r, c }) => [r, c]), [[8, 7], [11, 7]]);
  }
  await page.screenshot({ path: bossPrep ? '.cache/third-boss-pen-fixed.png' : '.cache/third-pen-fixed.png' });
  await page.click('[data-testid="check-player"]');
  await page.waitForFunction(() => document.querySelector('.gm')?.dataset.camera !== 'pen');
  await new Promise(r => setTimeout(r, 600));
  const after = await page.evaluate(() => window.__SP_VIEW__.raw.debug.cam.params());
  for (const key of Object.keys(before)) assert.ok(Math.abs(before[key] - after[key]) < 1e-6, `${key}: return to original camera`);
  if (bossPrep) {
    const combat = await page.evaluate(() => {
      const view = window.__SP_VIEW__.raw;
      const stageId = view.debug.board3d.stage.id;
      view.enterBattle({ fieldId: 'boss-preview-check', kind: 'boss', stageId, units: [] });
      view.setCamera('boss', { instant: true });
      const board = view.debug.board3d;
      return { scene: board.stage.sceneId, groups: Object.keys(board.official.groups),
        pen: view.stats().pen, gatesAboveField: board.board.gates.filter((gate) => gate.r > 6).length };
    });
    assert.equal(combat.scene, originalScene.id);
    assert.ok(!combat.groups.includes('S3_PEN'));
    assert.equal(combat.pen, 0);
    assert.equal(combat.gatesAboveField, 0);

    // Exercise the HUD with a streamed solo Boss field and then a client-side Hidden Core pair.
    const setBattle = (kind, local, players) => page.evaluate(async ({ kind, local, players }) => {
      const { store } = await import('/js/store.js');
      const { BOSS_RECT } = (await import('/shared/constants.js')).GEO;
      const state = store.get().match;
      const fieldId = kind === 'boss' ? 'b1' : 'b2';
      const phase = kind === 'boss' ? 'FINAL_ASSAULT' : 'HIDDEN_CORE';
      const meta = { fieldId, kind, rect: BOSS_RECT, stageId: state.public.stageId, units: [] };
      const roster = players.map((playerId) => state.public.players.find((p) => p.playerId === playerId)
        || { ...state.public.players[0], playerId, name: 'P1', seat: 1 });
      store.patch('match', {
        public: { ...state.public, phase, players: roster, combatMode: local ? 'client' : 'server', fields: [{ fieldId, kind, players, live: true }] },
        field: local ? { ...meta, local, players } : meta,
      });
    }, { kind, local, players });
    const switcher = '.chud__layers';
    const reach = (label, tx) => page.waitForFunction((switcher, label, tx) =>
      document.querySelector(switcher + ' .vswitch__label')?.textContent.trim() === label
      && Math.abs(window.__SP_VIEW__.raw.debug.cam.tx - tx) < 0.05, {}, switcher, label, tx);
    const left = () => page.click(switcher + ' .vswitch__arrow:first-child');
    const right = () => page.click(switcher + ' .vswitch__arrow:last-child');
    await setBattle('boss', false, ['p_0']);
    await reach('你自己', 6);
    await right();
    await reach('全景', 10);
    await right();
    await reach('无人在家', 14);
    await left();
    await reach('全景', 10);
    await left();
    await reach('你自己', 6);

    await setBattle('hidden', true, ['p_0', 'p_1']);
    await reach('全景', 10);
    await right();
    await reach('P1', 14);
    await left();
    await reach('全景', 10);
    await left();
    await reach('你自己', 6);

    const fallbackColumns = await page.evaluate(async () => {
      const { createFallbackView } = await import('/js/ui/fallbackField.js');
      const { layerCamera } = await import('/js/battle/observe.js');
      const { GEO } = await import('/shared/constants.js');
      const host = document.createElement('div');
      host.style.cssText = 'width: 800px; height: 400px; position: absolute;';
      document.body.append(host);
      const view = createFallbackView(host);
      const field = { fieldId: 'b1', kind: 'boss', rect: GEO.BOSS_RECT, units: [] };
      try {
        view.enterBattle(field);
        const bounds = [];
        for (const layer of ['L', 'ALL', 'R']) {
          view.setCamera('boss', layerCamera(field, layer));
          await new Promise(requestAnimationFrame);
          const cols = Array.from(host.querySelectorAll('[data-col]'), (tile) => Number(tile.dataset.col));
          bounds.push([Math.min(...cols), Math.max(...cols)]);
        }
        return bounds;
      } finally {
        view.destroy();
        host.remove();
      }
    });
    assert.deepEqual(fallbackColumns, [[0, 10], [0, 20], [10, 20]]);
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, camera: result.camera, visiblePreviewCorners: result.tiles.length, restoredCamera: true, errors }));
} finally { await browser.close(); harness.m.dispose(); }
