/* global window, document */
// Starts an isolated source-client server; verifies authoritative strategy-field lifecycle in the renderer.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { getVersionData } from '../server/data.js';
import { makeMatch } from '../test/match/harness.js';

const { startServer } = await import('../server/index.js');
const srv = await startServer({ port:0, host:'127.0.0.1', workers:0, stateFile:'off', quiet:true, clientBuild:false });
const base = srv.url.replace(/\/$/, '');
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
  const owner = harness.m.order[0];
  owner.bandId = 'band_dance'; owner.ready = false; owner.funds = 10; harness.m.round = 4;
  const [row,col] = [...owner.deployMap().keys()].map(k => k.split(',').map(Number)).find(([r,c]) => !owner.board.has(`${r},${c}`));
  const command = owner.commandView();
  assert.equal(harness.m.handle(owner.playerId,{ t:'g.command', bandId:owner.bandId, revision:command.revision, round:4,row,col }).ok,true);
  owner.bandId = 'band_treasure';
  const treasureCommand = owner.commandView();
  assert.equal(harness.m.handle(owner.playerId, {
    t: 'g.command', bandId: owner.bandId, revision: treasureCommand.revision, round: 4, row, col,
  }).ok, true);
  await page.evaluate(async state => {
    const { store } = await import('/js/store.js');
    store.set({ match:{ ...store.get().match,public:state.pub,private:state.priv } });
    window.__SP_VIEW__.setSettings({ officialFx:'full' });
  },frame());
  await page.waitForFunction(() => [...window.__SP_VIEW__.raw.debug.strategyTiles.handles.values()].some(h => h.effect));
  await page.waitForFunction(() => [...window.__SP_VIEW__.raw.debug.views.values()]
    .some(v => v.info?.defId === 'command_treasure' && v.spineReady && v.entry?.skel.includes('/enemy_9038_achest.skel')));
  await new Promise(r => setTimeout(r,800));
  await page.screenshot({ path:'.tmp-build/strategy-fear-prep.png' });
  const { createBattleFromSpec } = await import('../server/sim/spec.js');
  const { unitInfo } = await import('../server/sim/snapshot.js');
  const battle = createBattleFromSpec({ seed:10,kind:'normal',stageId:harness.m.stageId,players:[owner.battleInput()],spawns:[] },values);
  battle.start();
  const before = battle.snapshot();
  await page.evaluate(({ before,meta }) => {
    const view = window.__SP_VIEW__.raw;
    view.enterBattle(meta); view.pushSnapshot({ ...before,fieldId:meta.fieldId });
    view.debug.interp.snapToNewest();
  }, { before,meta:{ fieldId:'fx-check',kind:'normal',stageId:harness.m.stageId,units:battle.allyUnits.map(u => unitInfo(u)) } });
  await page.waitForFunction(() => [...window.__SP_VIEW__.raw.debug.strategyTiles.handles.values()].some(h => h.effect));
  await page.waitForFunction(() => [...window.__SP_VIEW__.raw.debug.views.values()]
    .some(v => v.info?.defId === 'command_treasure' && v.spineReady && v.entry?.skel.includes('/enemy_9038_achest.skel')));
  const [r,c] = battle.mapTile(battle.players[0],row,col);
  const enemy = battle.spawnEnemy('fx-crossing',{ pos:[r,c],def:{ name:'test',stats:{ maxHp:100,atk:1,def:0,res:0,moveSpeed:1,bat:1 } } });
  battle.emit('tick',{dt:1/30});
  assert.ok(enemy.buffs.some(b => b.status === 'fear'));
  const after = { ...battle.snapshot(),t:.1,fieldId:'fx-check' };
  assert.deepEqual(after.commandTiles,[]);
  await page.evaluate(after => {
    const view = window.__SP_VIEW__.raw;
    view.pushSnapshot(after); view.debug.interp.snapToNewest();
  },after);
  await page.waitForFunction(() => window.__SP_VIEW__.raw.debug.strategyTiles.handles.size === 0);
  assert.equal(await page.evaluate(() => window.__SP_VIEW__.raw.debug.strategyTiles.graphics.geometry.graphicsData.length),0);
  await page.screenshot({ path:'.tmp-build/strategy-fear-consumed.png' });
  await page.evaluate(after => {
    const view = window.__SP_VIEW__.raw;
    view.enterBattle({fieldId:'fx-check',kind:'normal',units:[]});
    view.pushSnapshot(after); view.debug.interp.snapToNewest();
  },after);
  await new Promise(r => setTimeout(r,250));
  assert.equal(await page.evaluate(() => window.__SP_VIEW__.raw.debug.strategyTiles.handles.size),0,'late entry keeps consumed tile absent');
  await page.evaluate(async state => {
    const { data } = await import('/js/data.js');
    const view = window.__SP_VIEW__.raw;
    view.setStage(data.lookup('stages',state.pub.stageId));
    view.setSettings({ officialFx:'off' });
    view.setPrep(state.priv,{ editable:true });
  },frame());
  await page.waitForFunction(() => window.__SP_VIEW__.raw.debug.strategyTiles.graphics.geometry.graphicsData.length > 0);
  await page.screenshot({ path:'.tmp-build/strategy-fear-fallback.png' });
  await page.evaluate(({row,col}) => {
    const view=window.__SP_VIEW__.raw;
    view.setSettings({officialFx:'full'});
    view.commandCue({row,col},'band_treasure');
  },{row,col});
  await page.waitForFunction(() => window.__SP_VIEW__.raw.debug.ofx.effects.some(f => f.def.key === 'map_act1autochess_place_01' && !f.done));
  await page.waitForFunction(() => !window.__SP_VIEW__.raw.debug.ofx.effects.some(f => f.def.key === 'map_act1autochess_place_01' && !f.done));
  await page.evaluate(() => {
    const tiles = window.__SP_VIEW__.raw.debug.tiles;
    const rows = Array.from({length:19},(_,r) => r === 9 ? '###IE################' : '#####################');
    tiles.setStage({id:'portal-check',rows});
  });
  assert.ok(await page.evaluate(() => window.__SP_VIEW__.raw.debug.tiles.animSprites.some(s => s.kind === 'tel')),'3D portals stay animated when present');
  assert.deepEqual(errors,[]);
  console.log('PASS: official treasure model and purple fear field in prep/combat; first crossing applies fear and removes FX; consumed late entry; effects-off fallback; animated 3D portals; no page errors.');
} finally { await browser.close(); harness.m.dispose(); await srv.close(); }
