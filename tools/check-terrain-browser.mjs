/* global window, document */
// Starts an isolated source-client server; verifies actual ground clicks open third-season terrain cards.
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
const browser = await puppeteer.launch({ executablePath: process.env.TERRAIN_CHECK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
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
    data.setContent({ id: 'terrain-inspection-check', values: { ...values, assets } });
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

  await page.waitForFunction(() => window.__SP_VIEW__?.raw?.debug?.tiles, { timeout: 45000 });
  for (const [id,key,name] of [['12','tile_speedup','优化模块'],['06','tile_mire','沼泽'],['09','tile_duel_grassland','隐匿模块'],['04','tile_infection','活性源石']]) {
    harness.setStage('act3autochess_m'+id);
    await page.evaluate(async state => { const {store}=await import('/js/store.js');store.set({match:{...store.get().match,public:state.pub,private:state.priv}}); },frame());
    await page.waitForFunction(id => window.__SP_VIEW__.raw.debug.tiles.stage?.id === 'act3autochess_m'+id,{},id);
    await new Promise(r=>setTimeout(r,800));
    const targets=await page.evaluate(key=>{const v=window.__SP_VIEW__.raw,s=v.debug.tiles.stage,out=[];for(let r=9;r<=12;r++)for(let c=2;c<=10;c++){if(s.tiles[s.rows[r][c]]?.tileKey===key){const p=v.tileScreen(r,c);if(p)out.push(p);}}return out;},key);
    assert.ok(targets.length,key);
    let found=false;
    for(const p of targets){await page.mouse.click(p.x,p.y);try{await page.waitForFunction(name=>document.querySelector('.dhead__name')?.textContent===name,{timeout:1800},name);found=true;break;}catch{}}
    assert.ok(found,'click opens '+name);
    await page.screenshot({path:'.cache/terrain-'+id+'.png'});
    console.log('PASS: click '+name+' opens terrain card');
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); harness.m.dispose(); await srv.close(); }
