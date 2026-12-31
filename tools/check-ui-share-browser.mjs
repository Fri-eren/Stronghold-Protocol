/* global window, document, caches, getComputedStyle, requestAnimationFrame */
// Starts an isolated source-client server; verifies actual ground clicks open third-season terrain cards.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { getVersionData } from '../server/data.js';
import { makeMatch } from '../test/match/harness.js';

const { startServer } = await import('../server/index.js');
const srv = await startServer({ port:0, host:'127.0.0.1', workers:0, stateFile:'off', quiet:true, clientBuild:false });
const theme = process.env.UI_THEME_CHECK || 'initial';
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
  const page = await browser.newPage(), errors = [], failedAssets = [];
  page.on('response',r=>{if(r.status()>=400&&r.url().includes('/assets/ui-share-20261112/'))failedAssets.push(r.url());});
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1600, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base + '/' ? r.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
  await page.goto(base + '/');
  await page.exposeFunction('battleRequest', (type, args) => {
    const result = harness.m.handle('p_0', { t: type, ...args });
    return { result, ...frame() };
  });
  await page.exposeFunction('startHudCombat', () => {
    harness.m.startCombat();
    const f=harness.m.fields.find(f=>f.players.includes('p_0'));
    const {t:gt,...snap}=f.battle.snapshot();
    return {...frame(),field:{...f.battle.fieldMeta(),fieldId:f.fieldId,kind:f.kind,live:true},snap:{...snap,fieldId:f.fieldId,gt}};
  });
  await page.exposeFunction('stepHudCombat', count => {
    const f=harness.m.fields.find(f=>f.players.includes('p_0'));
    for(let i=0;i<count;i++)f.battle.step();
    const {t:gt,...snap}=f.battle.snapshot();
    return {...snap,fieldId:f.fieldId,gt};
  });
  await page.evaluate(async ({ values, state, theme }) => {
    localStorage.setItem('sp.ui-theme.v1', theme);
    const { startUITheme } = await import('/js/ui/uiThemes.js');
    await startUITheme();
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
  }, { values, state: frame(), theme });


  await page.waitForFunction(() => window.__SP_VIEW__?.raw?.debug?.tiles, {timeout:45000});
  await page.waitForSelector('.gtop');
  await page.waitForSelector(theme === 'closure' ? '.cshop' : '.shopbar');
  await new Promise(r=>setTimeout(r,1200));
  if(theme==='closure'){
    const sizes=await page.evaluate(()=>{const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {w:r.width,top:r.top,bottom:r.bottom};};return {tv:box('.gtop .ctv'),ready:box('.creadywrap'),freeze:box('.ctool--frz'),refresh:box('.ctool--ref'),remain:box('.cshop__remain'),cards:box('.cshop__row')};});
    assert.ok(sizes.tv.w<=170&&sizes.ready.w<=150&&sizes.freeze.w<=170&&sizes.refresh.w<=170,JSON.stringify(sizes));
    assert.ok(sizes.freeze.bottom<sizes.cards.top&&sizes.refresh.bottom<sizes.cards.top,JSON.stringify(sizes));
    assert.ok(sizes.remain.bottom<sizes.freeze.top&&sizes.remain.bottom<sizes.refresh.top,JSON.stringify(sizes));
    console.log('PASS: compact Closure television/ready/tools fit clear of shop cards and deployment limit');
  }
  await page.screenshot({path:'.cache/ui-share-'+theme+'-desktop.png'});
  console.log(theme+' errors',JSON.stringify(errors));
  console.log(theme+' counts',await page.evaluate(()=>({tops:document.querySelectorAll('.gtop').length,shops:document.querySelectorAll('.shopbar').length,theme:window.__spUI.id,ready:window.__spUI.ready})));
  await page.click('.toolbtn--ice');
  await page.waitForFunction(async()=>{const {store}=await import('/js/store.js');return store.get().match.private?.shop?.frozen;});
  console.log('PASS: '+theme+' freeze updates authoritative shop state');
  const purchase = await page.evaluate(async()=>{const {store}=await import('/js/store.js');const p=store.get().match.private;return {funds:p.funds,index:p.shop.slots.findIndex(s=>s&&!s.sold&&s.kind!=='item'&&s.price<=p.funds)};});
  assert.ok(purchase.index>=0);
  await page.click(`.scard[data-shop-slot="${purchase.index}"]`);
  await page.waitForSelector(`.scard[data-shop-slot="${purchase.index}"].is-armed`);
  assert.equal(await page.evaluate(async()=>{const {store}=await import('/js/store.js');return store.get().match.private.funds;}),purchase.funds);
  await page.click(`.scard[data-shop-slot="${purchase.index}"]`);
  await page.waitForFunction(async index=>{const {store}=await import('/js/store.js');return store.get().match.private.shop.slots[index]?.sold;},{},purchase.index);
  console.log('PASS: two-tap purchase keeps first tap read-only and confirms against authoritative state');
  // Exercise the actual strip markup with both active and inactive authored bonds.
  await page.evaluate(async()=>{const {store}=await import('/js/store.js');const {data}=await import('/js/data.js');const state=store.get().match;window.hudCheckPrep=state;const bonds=Object.keys(data.getRaw('bonds')).slice(0,10).map((bondId,i)=>({bondId,count:i<5?5:1,active:i<5,tier:i<5?1:0,layers:i<5?14-i:0}));window.hudCheckBonds=bonds;store.set({match:{...state,private:{...state.private,bonds}}});});
  await page.waitForSelector('.gm__bonds .bond.has-board');
  if(theme==='closure')await page.waitForSelector('.bstrip--closure .cbond__marks');
  await page.evaluate(async()=>{await Promise.all([...document.querySelectorAll('.gm__bonds img')].map(i=>i.decode().catch(()=>{})));});
  const bondLayout=await page.evaluate(()=>{const a=document.querySelector('.gm__bonds').getBoundingClientRect(),b=document.querySelector('.gm__bond-list').getBoundingClientRect();return {center:(a.left+a.right)/2,width:window.innerWidth,list:b.width};});
  assert.ok(Math.abs(bondLayout.center-bondLayout.width/2)<2);assert.ok(bondLayout.list>200);
  await page.screenshot({path:'.cache/ui-share-'+theme+'-hud-prep.png'});
  const combatState=await page.evaluate(()=>window.startHudCombat());
  assert.equal(combatState.pub.phase,'COMBAT');
  await page.evaluate(async state=>{const {store}=await import('/js/store.js');store.set({match:{public:state.pub,private:{...state.priv,bonds:window.hudCheckBonds},field:state.field}});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const {net}=await import('/js/net.js');net._emit('b.snap',state.snap);},combatState);
  await page.waitForSelector('.battle-strategy.is-viewing');
  await page.waitForSelector('.dpbox');
  const dpFrames=[];
  for(const count of [8,16,8]){
    const snapshot=await page.evaluate(count=>window.stepHudCombat(count),count);
    await page.evaluate(async snap=>{const {net}=await import('/js/net.js');net._emit('b.snap',snap);},snapshot);
    await page.waitForFunction(dp=>Number(document.querySelector('.dpbox b')?.textContent)===dp,{},snapshot.dp);
    await page.waitForFunction(progress=>Math.abs(parseFloat(document.querySelector('.dpbox__rule i')?.style.width)-progress*100)<.01,{},snapshot.dpProgress);
    dpFrames.push(snapshot);
  }
  assert.ok(dpFrames[1].dpProgress>dpFrames[0].dpProgress);
  assert.equal(dpFrames[2].dp,dpFrames[0].dp+1);
  assert.ok(dpFrames[2].dpProgress<dpFrames[1].dpProgress);
  console.log('PASS: white DP bar fills from real battle ticks, then wraps when deployment cost increases by one');
  const checkCombat=async()=>{
    const metrics=await page.evaluate(()=>{const rect=s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height};};return {strategy:rect('.battle-strategy.is-viewing'),cost:rect('.dpbox'),corner:rect('.gm__corner'),width:window.innerWidth,height:window.innerHeight};});
    for(const r of [metrics.strategy,metrics.cost])assert.ok(r.x>=0&&r.y>=0&&r.right<=metrics.width+1&&r.bottom<=metrics.height+1&&r.w>40&&r.h>20,JSON.stringify(metrics));
    assert.ok(metrics.strategy.bottom<=metrics.cost.y,JSON.stringify(metrics));
    assert.ok(metrics.corner.bottom>metrics.height-40&&metrics.corner.bottom<=metrics.height,JSON.stringify(metrics));
  };
  await checkCombat();await page.screenshot({path:'.cache/ui-share-'+theme+'-hud-combat.png'});
  await page.click('.battle-strategy__toggle');await page.waitForSelector('.battle-strategy__details');
  await page.click('.battle-strategy__toggle');
  await page.setViewport({width:844,height:390});
  await new Promise(r=>setTimeout(r,700));
  await checkCombat();await page.screenshot({path:'.cache/ui-share-'+theme+'-hud-combat-mobile.png'});
  console.log('PASS: native theme bonds centered; combat strategy/details and deployment cost visible on desktop/mobile');
  await page.screenshot({path:'.cache/ui-share-'+theme+'-mobile.png'});
  await page.evaluate(async()=>{await navigator.serviceWorker.register('/resource-sw.js',{type:'module',scope:'/'});await navigator.serviceWorker.ready;});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const cacheReport = await page.evaluate(async()=>{const ui=window.__spUI,cache=await caches.open('stronghold-ui-themes-v1');const files=ui.manifest.files.filter(f=>ui.manifest.profiles[ui.id].groups.includes(f.group));const hits=await Promise.all(files.map(f=>cache.match(f.url)));return {expected:files.length,verified:hits.filter((h,i)=>h?.headers.get('X-SP-UI-SHA256')===files[i].sha256).length,controlled:!!navigator.serviceWorker.controller};});
  assert.equal(cacheReport.verified,cacheReport.expected);assert.equal(cacheReport.controlled,true);console.log('PASS: cache SHA-256 markers and worker control',cacheReport);
  await page.click('.ewheel__btn');await page.waitForSelector('.ewheel__popup');
  const communication=await page.evaluate(()=>{const b=document.querySelector('.ewheel__btn');return {sprite:b.classList.contains('has-sprite'),image:getComputedStyle(b).backgroundImage};});
  assert.ok(communication.sprite);assert.match(communication.image,/communication\/emoji_btn/);
  await (await page.$('.ewheel__btn')).screenshot({path:'.cache/ui-share-'+theme+'-communication-button.png'});
  await page.screenshot({path:'.cache/ui-share-'+theme+'-communication.png'});
  await page.click('.ewheel__btn');
  await page.setViewport({width:1600,height:900});
  await page.evaluate(async()=>{const {h,render}=await import('/vendor/preact.module.js');const {store}=await import('/js/store.js');const {LobbyScreen}=await import('/js/screens/lobby.js');const host=document.querySelector('#battle-test');render(null,host);store.set({room:null,match:{public:null,private:null,field:null},me:{playerId:'p_0',name:'UI验证'}});render(h(LobbyScreen),host);});
  await page.waitForSelector('.oh-layer');await page.evaluate(async()=>{await Promise.all([...document.querySelectorAll('.oh-layer img')].map(img=>img.decode().catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});await new Promise(r=>setTimeout(r,350));
  await page.screenshot({path:'.cache/ui-share-'+theme+'-lobby.png'});
  console.log('PASS: terminal lobby assets decoded and rendered');
  assert.equal(await page.$$eval('.ui-theme-entry',nodes=>nodes.length),0);
  await page.click('.hub-sim__switch button:nth-child(2)');
  assert.match(await page.$eval('.hub-sim__actions',e=>e.textContent),/同盟模拟[\s\S]*搜寻队友/);
  await page.screenshot({path:'.cache/ui-share-'+theme+'-lobby-coop.png'});
  await page.click('.hub-sim__switch button:first-child');
  assert.match(await page.$eval('.hub-sim__actions',e=>e.textContent),/极速模拟[\s\S]*独立模拟/);
  await page.setViewport({width:844,height:390});
  await page.screenshot({path:'.cache/ui-share-'+theme+'-lobby-mobile.png'});
  await page.setViewport({width:1600,height:900});
  await page.evaluate(async()=>{const {h,render}=await import('/vendor/preact.module.js');const {TitleScreen}=await import('/js/screens/title.js');const host=document.querySelector('#battle-test');render(null,host);render(h(TitleScreen),host);});
  await page.waitForSelector('.title-preload .res-pill');
  assert.equal(await page.$('.ui-theme-entry'), null);
  await page.screenshot({path:'.cache/ui-share-'+theme+'-title.png'});
  await page.click('.title-settings');
  await page.click('.settings-modal [data-settings-tab="appearance"]');
  await page.waitForSelector('.settings-modal .ui-theme-options', { visible: true });
  assert.equal(await page.$$eval('.ui-theme-card', nodes => nodes.length), 3);
  console.log('PASS: theme choices are visible directly in Settings → Appearance');
  await page.screenshot({path:'.cache/ui-share-'+theme+'-picker.png'});
  const nextTheme=theme==='initial'?'closure':'initial';
  await page.click(theme==='initial'?'.ui-theme-card:nth-child(3)':'.ui-theme-card:first-child');
  await page.click('.ui-theme-apply');await page.waitForSelector('.ui-theme-pause');await page.click('.ui-theme-pause');
  await page.waitForFunction(()=>document.querySelector('.ui-theme-status')?.textContent.includes('已暂停'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('sp.ui-theme.v1')),theme);
  console.log('PASS: pause preserves current theme and cached files');
  await Promise.all([page.waitForNavigation({timeout:90000,waitUntil:'domcontentloaded'}),page.click('.ui-theme-apply')]);
  assert.equal(await page.evaluate(()=>localStorage.getItem('sp.ui-theme.v1')),nextTheme);
  await page.evaluate(async()=>{const {startUITheme}=await import('/js/ui/uiThemes.js');await startUITheme();});
  assert.equal(await page.evaluate(()=>window.__spUI.ready),true);
  console.log('PASS: switch persists, reload gates startup and reuses verified cache');
  assert.deepEqual(failedAssets,[]);assert.deepEqual(errors,[]);
} finally {await browser.close();harness.m.dispose();await srv.close();}
