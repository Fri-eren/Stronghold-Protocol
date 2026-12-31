/* global window, document */
// Starts an isolated source-client server and checks the team overview in Edge (or BOSS_CHECK_BROWSER).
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
  const avatarBounds = () => page.$$eval('.team__btn > .pavatar', nodes => nodes.map(node => {
    const r = node.getBoundingClientRect();
    return { x:r.x, y:r.y, width:r.width, height:r.height };
  }));
  const assertAnchored = (before, after) => {
    assert.equal(after.length, before.length);
    before.forEach((rect, i) => {
      for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(rect[key] - after[i][key]) < 1, `Avatar ${i} ${key} shifted: ${rect[key]} -> ${after[i][key]}`);
    });
  };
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
    document.documentElement.dataset.uiTheme = 'web';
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
    const state = store.get(), pub = structuredClone(state.match.public);
    const chess = data.list('chess').filter(c => !c.isDiy), items = data.list('items');
    const normal = chess.find(c => !c.isGolden && !c.equipSlots), elite = chess.find(c => c.isGolden && !c.equipSlots);
    const special = chess.find(c => c.equipSlots > 2);
    const item = items.find(i => !i.isGolden), goldItem = items.find(i => i.isGolden);
    const bond = data.list('bonds')[0];
    pub.players[0].name = '五条鱼'; pub.players[1].name = 'Frieren';
    pub.players[0].bonds = [{ bondId:bond.bondId, active:false, layers:0 }];
    pub.players[1].bonds = [{ bondId:bond.bondId, active:true, tier:1, count:2, layers:1 }, { bondId:'off-bond', active:true, off:true, layers:9 }];
    pub.players.forEach((p, index) => {
      p.shopLevel = index ? 5 : 6;
      p.board = Array.from({ length:8 }, (_, i) => {
        const rec = i === 7 && special ? special : i % 2 ? elite : normal;
        return { uid:`overview-${index}-${i}`, kind:'chess', id:rec.chessId, golden:rec.isGolden, tier:rec.tier,
          items:i === 1 || i === 7 ? [{ id:item.id }, { id:goldItem.id }] : [] };
      });
    });
    window.overviewState = pub;
    window.setOverview = patch => store.set({ match:{ ...store.get().match, public:{ ...window.overviewState, ...patch } } });
    store.set({ room:{ ...state.room, seats:pub.players.map((p,i) => ({ ...p, tag:i ? '3122':'3117', namecardId:i ? 'card-hunt':'card-star' })) }, match:{ ...state.match, public:pub } });
    window.watchRequests = [];
    const { net } = await import('/js/net.js');
    const request = net.request;
    net.request = (type,args) => { if (type === 'g.watch') window.watchRequests.push(args); return request(type,args); };
  });
  const collapsedAvatars = await avatarBounds();
  await page.click('.team__btn');
  await page.waitForSelector('.team--overview');
  assertAnchored(collapsedAvatars, await avatarBounds());
  assert.equal(await page.$$('.team-overview__unit').then(x => x.length),16);
  assert.equal(await page.$$('.team-overview__bonds .bond').then(x => x.length),1);
  assert.match(await page.$eval('.team__row[data-player="p_1"] .team-overview__name', el => el.textContent), /Frieren#3122/);
  assert.equal(await page.$eval('.team__row[data-player="p_1"] .team-overview__level b', el => el.textContent),'V');
  assert.equal(await page.evaluate(() => window.watchRequests.length),0);
  assert.equal(await page.$$('.team-overview__unit.is-elite').then(x => x.length) > 0,true);
  assert.equal(await page.$$('.team-overview__equipment .is-filled').then(x => x.length) > 0,true);
  assert.equal(await page.$$('.team-overview__equipment .is-elite').then(x => x.length) > 0,true);
  const strategyButton = '.team__row[data-player="p_1"] .team-overview__strategy button';
  const strategyDialog = '.team-overview__details:modal';
  const teammateBand = values.bands[harness.m.players.get('p_1').bandId];
  await page.click(strategyButton);
  await page.waitForSelector(strategyDialog);
  assert.match(await page.$eval('.team-strategy__identity', el => el.textContent), /Frieren\s*#3122/);
  assert.equal(await page.$eval('.team-strategy__copy h2', el => el.textContent), teammateBand.name);
  assert.equal(await page.$eval('.team-strategy__hp b', el => el.textContent), String(teammateBand.totalHp));
  assert.ok(await page.$eval('.team-strategy__copy p', el => el.textContent.trim().length > 0));
  assert.equal(await page.evaluate(() => window.watchRequests.length),0);
  for (const [width, height] of [[1600,900], [667,375], [390,844]]) {
    await page.setViewport({ width, height });
    const bounds = await page.$eval(strategyDialog, el => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      return { left, top, right, bottom };
    });
    assert.ok(bounds.left >= 0 && bounds.top >= 0 && bounds.right <= width && bounds.bottom <= height, JSON.stringify(bounds));
    await page.screenshot({ path:`.tmp-build/team-strategy-${width}.png` });
  }
  await page.setViewport({ width:1600, height:900 });
  await page.keyboard.press('Escape');
  await page.waitForSelector(strategyDialog, { hidden:true });
  assert.ok(await page.$('.team--overview'));
  assert.ok(await page.$eval(strategyButton, el => el === document.activeElement));
  await page.click(strategyButton);
  await page.click('.team-strategy__close');
  await page.waitForSelector(strategyDialog, { hidden:true });
  await page.click(strategyButton);
  await page.mouse.click(20,20);
  await page.waitForSelector(strategyDialog, { hidden:true });
  assert.ok(await page.$('.team--overview'));
  console.log('PASS: strategy details, responsive bounds, close button, backdrop, Escape and focus restoration.');
  await page.click('.team__row[data-player="p_1"] .team__btn');
  await page.waitForFunction(() => window.watchRequests.length === 1);
  await page.evaluate(() => { window.overviewState.players[1].shopLevel = 4; window.setOverview({}); });
  await page.waitForFunction(() => document.querySelector('.team__row[data-player="p_1"] .team-overview__level b').textContent === 'IV');
  for (const [width,height] of [[1600,900],[844,475],[667,375]]) {
    await page.setViewport({ width,height });
    await new Promise(r => setTimeout(r,200));
    const bounds = await page.$eval('.team--overview', el => { const r = el.getBoundingClientRect(); return { left:r.left,right:r.right,top:r.top,bottom:r.bottom }; });
    assert.ok(bounds.left >= 0 && bounds.right <= width && bounds.top >= 0 && bounds.bottom <= height,JSON.stringify(bounds));
    const rowWidth = await page.$eval('.team--overview .team__row', el => el.getBoundingClientRect().width);
    assert.ok(rowWidth > width * .9, `overview must span the viewport: ${rowWidth}/${width}`);
    const overlap = await page.$$eval('.team--overview .team-overview__identity', els => {
      const a = els[0].getBoundingClientRect(), b = els[1].getBoundingClientRect();
      return a.bottom > b.top;
    });
    assert.equal(overlap,false,'namecards must not overlap the next row');
    await page.screenshot({ path:`.tmp-build/team-overview-${width}.png` });
  }
  await page.click('.team__row[data-player="p_0"] .team__btn');
  await page.waitForFunction(() => !document.querySelector('.team--overview'));
  await page.click('.team__btn');
  await page.waitForSelector('.team--overview');
  const outside = await page.$eval('.team-overview__veil', el => {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    for (let y = top + 12; y < bottom; y += 24) {
      for (let x = left + 12; x < right; x += 24) {
        if (document.elementFromPoint(x, y) === el) return { x, y };
      }
    }
    return null;
  });
  assert.ok(outside, 'the expanded roster has an unobstructed outside-click target');
  await page.mouse.click(outside.x, outside.y);
  await page.waitForFunction(() => !document.querySelector('.team--overview'));
  await page.click('.team__btn');
  await page.waitForSelector('.team--overview');
  await new Promise(r => setTimeout(r,100));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.team--overview'));
  await page.evaluate(() => {
    const players = Array.from({ length:4 }, (_,i) => ({ ...window.overviewState.players[i%2], playerId:`p_${i}`, seat:i }));
    window.setOverview({ players });
  });
  await page.click('.team__btn');
  await page.waitForSelector('.team--overview');
  for (const [width,height] of [[1920,864],[1600,900],[844,475],[667,375]]) {
    await page.setViewport({ width,height });
    await new Promise(r => setTimeout(r,200));
    await page.click('.team__row[data-player="p_0"] .team__btn');
    await page.waitForFunction(() => !document.querySelector('.team--overview'));
    const collapsed = await avatarBounds();
    assert.ok(Math.abs(collapsed[0].y - height * .25) < 1, 'Avatar strip starts at the reference quarter-height anchor');
    await page.click('.team__btn');
    await page.waitForSelector('.team--overview');
    assertAnchored(collapsed, await avatarBounds());
    const layout = await page.$eval('.team--overview', el => {
      const rows = [...el.querySelectorAll('.team__row')];
      const panel = el.getBoundingClientRect();
      return { panel:{ top:panel.top,bottom:panel.bottom }, rows:rows.map(row => {
        const avatar = row.querySelector('.pavatar').getBoundingClientRect(), card = row.querySelector('.team-overview__identity').getBoundingClientRect();
        return { avatar:avatar.height, card:card.height, top:card.top,bottom:card.bottom };
      }), radius:window.getComputedStyle(el.querySelector('.bond__core')).borderRadius };
    });
    assert.equal(layout.rows.length,4);
    assert.equal(layout.radius,'50%');
    assert.ok(layout.rows.every(r => Math.abs(r.avatar-r.card) < 1),'avatars match namecard heights');
    assert.ok(layout.rows.every(r => r.top >= layout.panel.top && r.bottom <= layout.panel.bottom + 1),`all four rows fit without scrolling at ${width}×${height}: ${JSON.stringify(layout)}`);
    assert.ok(layout.panel.top >= 0 && layout.panel.bottom <= height);
    await page.screenshot({ path:`.tmp-build/team-overview-four-${width}.png` });
  }
  await page.click('.team__row[data-player="p_0"] .team__btn');
  await page.waitForFunction(() => !document.querySelector('.team--overview'));
  await page.evaluate(() => {
    const players = Array.from({ length:20 }, (_,i) => ({ ...window.overviewState.players[i%2], playerId:`p_${i}`, seat:i }));
    window.setOverview({ players });
  });
  await page.click('.team__btn');
  await page.waitForSelector('.team--overview');
  assert.equal(await page.$$('.team--overview .team__row').then(x => x.length),20);
  assert.ok(await page.$eval('.team--overview', el => el.scrollHeight > el.clientHeight));
  for (const [width, height] of [[1920,1200],[1600,900],[844,475],[667,375]]) {
    await page.setViewport({ width, height });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.team--overview'));
    // Open a row partway down the 20-player strip, then close without losing the scroll position.
    await page.$eval('.team', el => { el.scrollTop = el.scrollHeight / 2; });
    const before = await avatarBounds();
    const target = await page.$eval('.team', el => {
      const panel = el.getBoundingClientRect();
      const row = [...el.querySelectorAll('.team__btn')].find(el => {
        const r = el.getBoundingClientRect(); return r.top >= panel.top && r.bottom <= panel.bottom;
      });
      const r = row.getBoundingClientRect(); return { x:r.x + r.width / 2, y:r.y + r.height / 2 };
    });
    await page.mouse.click(target.x, target.y);
    await page.waitForSelector('.team--overview');
    assertAnchored(before, await avatarBounds());
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.team--overview'));
    assertAnchored(before, await avatarBounds());
    // The final player must remain fully visible and clickable at the bottom of either list.
    await page.$eval('.team', el => { el.scrollTop = el.scrollHeight; });
    const last = await page.$eval('.team', el => {
      const panel = el.getBoundingClientRect(), r = el.querySelector('.team__row:last-child .team__btn').getBoundingClientRect();
      return { x:r.x + r.width / 2, y:r.y + r.height / 2, top:r.top, bottom:r.bottom, panelTop:panel.top, panelBottom:panel.bottom };
    });
    assert.ok(last.top >= last.panelTop && last.bottom <= last.panelBottom + 1, JSON.stringify(last));
    const atBottom = await avatarBounds();
    await page.mouse.click(last.x, last.y);
    await page.waitForSelector('.team--overview');
    assertAnchored(atBottom, await avatarBounds());
    await page.screenshot({ path:`.tmp-build/team-overview-twenty-${width}.png` });
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: avatar expansion; teammate watch; self/outside/Escape close; namecard/tag; live shop level; active-only bonds; elite frames; equipment colors; strategy details; 3 viewports; 20-player scrolling; no browser errors.');
} finally { await browser.close(); harness.m.dispose(); await srv.close(); }
