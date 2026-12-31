/* global window, document */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import WebSocket from 'ws';
import { getVersionData } from '../server/data.js';
import { diyPool, checkDiyPick } from '../shared/diy.js';
import { soloSlotIds, soloCandidateBanned } from '../shared/soloSetup.js';
import { KITTED_CHARS } from '../server/sim/content/kits/index.js';

const base = process.env.ROOM_CHECK_URL || 'http://127.0.0.1:3027';
const data = getVersionData('act3autochess@V3_1');
const difficulty = process.env.SOLO_CHECK_DIFFICULTY || '13';
const browser = await puppeteer.launch({ executablePath: process.env.BOSS_CHECK_BROWSER, headless: true, args: ['--no-sandbox'] });
const ws = new WebSocket(base.replace(/^http/, 'ws') + '/ws');
let rid = 0, pub = null, priv = null;
const pending = new Map();
ws.on('message', raw => {
  const m = JSON.parse(raw);
  if (m.t === 'm.public') pub = m;
  if (m.t === 'm.private') priv = m;
  if (pending.has(m.rid)) { pending.get(m.rid)(m); pending.delete(m.rid); }
});
const send = (t, args = {}) => new Promise((resolve, reject) => {
  const id = ++rid;
  const timer = setTimeout(() => { pending.delete(id); reject(new Error('Timed out: ' + t)); }, 12000);
  pending.set(id, result => { clearTimeout(timer); resolve(result); });
  ws.send(JSON.stringify({ t, rid: id, ...args }));
});
const until = async fn => {
  const end = Date.now() + 12000;
  while (!fn()) { if (Date.now() > end) throw new Error('State not reached'); await new Promise(r => setTimeout(r, 40)); }
};
try {
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const welcome = await send('hello', { name: '单人三步检查' });
  const v = welcome.versions.find(x => x.id === 'act3autochess@V3_1');
  assert.equal((await send('room.create', { mode: 'solo', difficulty, version: v.id })).t, 'ok');
  assert.equal((await send('room.contentReady', { cs: v.cs, ok: true })).t, 'ok');
  assert.equal((await send('room.start')).t, 'ok');
  await until(() => pub?.phase === 'INFO_CHECK' && priv);
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1584, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base + '/' ? r.respond({ status: 200, contentType: 'text/html', body:
    fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
  await page.goto(base + '/');
  await page.exposeFunction('soloRequest', async (type, args) => {
    const result = await send(type, args);
    await new Promise(r => setTimeout(r, 160));
    return { result, pub, priv };
  });
  await page.evaluate(async ({ v, pub, priv, me, kitted }) => {
    const { data } = await import('/js/data.js');
    const { loadVersionSet } = await import('/js/content.js');
    const set = await loadVersionSet(v.cs, v.id);
    data.setContent(set);
    const { store } = await import('/js/store.js');
    const { loadoutStore } = await import('/js/ui/loadoutSync.js');
    loadoutStore.set({ diyKitted: kitted });
    store.set({ me: { playerId: me }, room: { mode: 'solo', version: v.id, inMatch: true }, match: { public: pub, private: priv }, connection: { status: 'online', ping: 12 } });
    const { net } = await import('/js/net.js');
    net.request = async (type, args) => {
      const response = await window.soloRequest(type, args);
      store.set({ match: { ...store.get().match, public: response.pub, private: response.priv } });
      if (response.result.t !== 'ok') throw Object.assign(new Error(response.result.code), { code: response.result.code });
      return response.result;
    };
    const { h, render } = await import('/vendor/preact.module.js');
    const { GameScreen } = await import('/js/screens/game.js');
    const { LoadoutHost } = await import('/js/screens/loadout.js');
    document.body.innerHTML = '<div id="solo-test"></div><div id="diy-test"></div>';
    render(h(GameScreen), document.querySelector('#solo-test'));
    loadoutStore.set({ open: true, tab: 'diy', diyVersion: v.id });
    render(h(LoadoutHost), document.querySelector('#diy-test'));
  }, { v, pub, priv, me: welcome.playerId, kitted: welcome.diyKitted });
  await page.waitForSelector('[data-tier="5"] [data-candidate-slot="5"]');
  assert.equal((await page.$$('[data-candidate-slot]')).length, 12);
  await page.waitForFunction(() => {
    const art = [...document.querySelectorAll('.diy-candidate-board__header img, .diy-candidate-tier__art')];
    return art.length === 3 && art.every(img => img.complete && img.naturalWidth);
  });
  assert.equal(await page.$eval('.diy-candidate-grid', el => window.getComputedStyle(el).gridTemplateColumns.split(' ').length), 6);
  await page.click('[data-tier="5"] [data-candidate-slot="0"] button');
  await page.waitForSelector('.diy-pick [data-char="char_4246_dminon"] .diy-opt__pick');
  const checkRail = () => page.$eval('.diy-pick--candidates .diy-pick__list', rail => {
    const [first, second, third] = [...rail.querySelectorAll('.diy-candidate-slot')].slice(0, 3).map(el => el.getBoundingClientRect());
    return first.left === second.left && first.top === third.top && second.top > first.top && third.left > first.left
      && rail.scrollWidth > rail.clientWidth && rail.scrollHeight <= rail.clientHeight + 1;
  });
  assert.ok(await checkRail(), 'candidate cards fill two rows vertically before growing sideways');
  await page.hover('.diy-pick--candidates .diy-pick__list');
  await page.mouse.wheel({ deltaY: 360 });
  await page.waitForFunction(() => document.querySelector('.diy-pick--candidates .diy-pick__list').scrollLeft > 0);
  await page.click('.diy-pick [data-char="char_4246_dminon"] .diy-opt__pick');
  await page.waitForSelector('.diy-pick .lo-client-detail .didentity__name h3');
  await page.waitForFunction(() => document.querySelector('.diy-pick .is-selected .diy-candidate-slot__portrait > img')?.naturalWidth > 0);
  assert.ok(await page.evaluate(() => {
    const picker = document.querySelector('.diy-pick--candidates');
    const detail = picker.querySelector('.lo-detail-wrap');
    return window.getComputedStyle(detail).opacity === '1'
      && detail.getBoundingClientRect().right <= picker.querySelector('.diy-pick__list').getBoundingClientRect().left;
  }));
  await page.screenshot({ path: '.cache/solo-candidate-picker.png' });
  const detailPanel = '.diy-pick .lo-client-detail';
  assert.deepEqual(await page.$$eval(`${detailPanel} .ddetail-tabs button`, tabs => tabs.map(tab => tab.textContent)), ['卫戍协议', '技能', '分支+']);
  assert.equal(await page.$eval(`${detailPanel} .lo-client-bond b`, el => el.textContent), '乌萨斯');
  await page.click(`${detailPanel} .ddetail-tabs button:nth-child(2)`);
  await page.click(`${detailPanel} [data-skill="0"]`);
  await page.waitForSelector(`${detailPanel} [data-skill="0"][aria-checked="true"]`);
  await page.click(`${detailPanel} .ddetail-tabs button:nth-child(3)`);
  await page.click(`${detailPanel} [data-module="none"]`);
  await page.waitForSelector(`${detailPanel} [data-module="none"][aria-checked="true"]`);
  await page.click('[data-testid="diy-confirm"]');
  await page.waitForSelector('[data-tier="5"] [data-candidate-slot="0"][data-char="char_4246_dminon"]');
  assert.deepEqual(await page.evaluate(version => {
    const roster = JSON.parse(window.localStorage.getItem('sp.pref.solo.candidates.' + version));
    return roster[5][0];
  }, v.id), { charId: 'char_4246_dminon', skillIndex: 0, uniEquipId: null });
  await page.screenshot({ path: '.cache/solo-candidate-settings.png' });
  await page.setViewport({ width: 667, height: 375 });
  assert.equal(await page.$eval('.diy-candidate-grid', el => window.getComputedStyle(el).gridTemplateColumns.split(' ').length), 3);
  assert.ok(await page.$eval('.diy-candidate-board', el => el.scrollWidth <= el.clientWidth + 1));
  await page.click('[data-tier="5"] [data-candidate-slot="0"] .diy-candidate-slot__pick');
  await page.waitForSelector('.diy-pick--candidates .diy-candidate-choices');
  assert.ok(await checkRail(), 'the two-row rail fits a small landscape viewport');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.diy-pick--candidates', { hidden: true });
  await page.setViewport({ width: 1584, height: 900 });
  await page.evaluate(async () => {
    const { closeLoadout, loadoutStore } = await import('/js/ui/loadoutSync.js');
    closeLoadout();
    loadoutStore.set({ diyCandidates: null });
  });
  await page.waitForSelector('#diy-test .diy', { hidden: true });
  const clickText = async (selector, label) => {
    await page.evaluate(({ selector, label }) => {
      const el = [...document.querySelectorAll(selector)].find(el => el.textContent.includes(label));
      if (!el) throw new Error('Missing button: ' + label);
      el.click();
    }, { selector, label });
  };
  await page.waitForSelector('[data-solo-group="1"]');
  if (difficulty === 'FUNNY') {
    await page.waitForSelector('.solo-fast-tag');
    assert.equal(pub.soloSetup.groups[0].length, 4);
    assert.equal(pub.soloSetup.groups[1].length, 4);
    await page.waitForFunction(() => document.querySelector('.solo-scene__canvas canvas'));
    await page.waitForFunction(() => [...document.querySelectorAll('.solo-fast-tag img')].every(img => img.complete));
    await page.screenshot({ path: '.cache/solo-fast-info.png' });
  }
  await page.click('[data-solo-group="1"]');
  await page.waitForFunction(() => document.querySelector('[data-solo-group="1"]').getAttribute('aria-pressed') === 'true');
  assert.equal(pub.soloSetup.selected, 1);
  await page.waitForFunction(() => document.querySelector('.solo-scene__canvas canvas') || document.querySelector('.brief-map__grid'));
  assert.ok(await page.evaluate(() => {
    const button = document.querySelector('.solo-info-footer button');
    return !!button && button.getBoundingClientRect().bottom <= window.innerHeight;
  }), 'ready stays visible beside the scrolling enemy information');
  await page.screenshot({ path: '.cache/solo-step1.png' });
  await page.evaluate(() => {
    const scroll = document.querySelector('.solo-opening__scroll');
    scroll.scrollTop = document.querySelector('.solo-banned').offsetTop - scroll.offsetTop;
  });
  await page.screenshot({ path: '.cache/solo-banned-detail.png' });
  await page.evaluate(() => { document.querySelector('.solo-opening__scroll').scrollTop = 0; });
  await page.click('.solo-map__zoom');
  await page.waitForSelector('.solo-map-modal');
  await page.waitForFunction(() => document.querySelector('.solo-map-modal canvas') || document.querySelector('.solo-map-modal .brief-map__grid'));
  await page.screenshot({ path: '.cache/solo-map-dialog.png' });
  await page.click('.solo-map-modal .utility-modal__close');
  await page.waitForSelector('.solo-map-modal', { hidden: true });
  await page.click('.solo-leader');
  await page.waitForSelector('.solo-enemy-modal .brief-boss__name');
  await page.screenshot({ path: '.cache/solo-enemy-dialog.png' });
  await page.click('.solo-enemy-modal .utility-modal__close');
  await page.waitForSelector('.solo-enemy-modal', { hidden: true });
  await clickText('.solo-info-footer button', '准备就绪');
  await page.waitForSelector('[data-solo-band="band_amiya"]');
  await page.screenshot({ path: '.cache/solo-step2.png' });
  await page.click('[data-solo-band="band_amiya"]');
  await page.waitForSelector('.solo-band-detail');
  await page.screenshot({ path: '.cache/solo-strategy-detail.png' });
  await clickText('.stephead button', '本局信息');
  await page.waitForSelector('.solo-info-modal .solo-ban-row');
  assert.equal(await page.$$eval('.solo-info-modal [data-solo-group]', es => es.filter(e => e.disabled).length), 2);
  await page.waitForFunction(() => window.getComputedStyle(document.querySelector('.solo-info-modal')).opacity === '1');
  await page.screenshot({ path: '.cache/solo-info-dialog.png' });
  await page.click('.solo-info-modal .utility-modal__close');
  await page.waitForSelector('.solo-info-modal', { hidden: true });
  await clickText('.solo-band-detail button', '确认选择');
  await page.waitForSelector('.solo-diy');
  await page.waitForSelector('[data-solo-tier="5"] [data-candidate-index="0"]');
  assert.match(await page.$eval('[data-solo-tier="5"] [data-candidate-index="0"]', el => el.textContent), /国度/);
  assert.equal(await page.$('.solo-diy__toolbar button'), null);
  assert.equal(await page.$('.solo-candidate-add'), null);
  assert.equal(await page.$('[data-testid="diy-picker"]'), null);
  const roster = { 5: [], 6: [] }, used = new Set(), off = new Set(pub.soloSetup.off);
  for (const tier of [5, 6]) {
    for (const charId of diyPool(tier, { data, kitted: KITTED_CHARS })) {
      let pick = null;
      for (const skillIndex of [undefined, 0, 1, 2]) {
        const result = checkDiyPick(soloSlotIds(data, tier)[0], { charId, skillIndex }, data);
        if ('ok' in result) { pick = result.pick; break; }
      }
      if (!pick || used.has(charId) || soloCandidateBanned(data, tier, pick, off)) continue;
      roster[tier].push(pick);
      if (roster[tier].length <= 2) used.add(charId);
      if (roster[tier].length === 6) break;
    }
  }
  await page.evaluate(async roster => { const { net } = await import('/js/net.js'); await net.request('g.soloRoster', { roster }); }, roster);
  await page.waitForFunction(() => document.querySelectorAll('.solo-candidate').length === 12);
  for (const tier of [5, 6]) {
    await page.click(`[data-solo-tier="${tier}"] [data-candidate-index="0"]`);
    await page.click(`[data-solo-tier="${tier}"] [data-candidate-index="1"]`);
    await page.click(`[data-solo-tier="${tier}"] [data-candidate-index="2"]`);
  }
  await page.waitForFunction(() => document.querySelectorAll('.solo-candidate.is-selected').length === 4);
  assert.ok(await page.evaluate(() => {
    const tiers = [...document.querySelectorAll('.solo-diy-tier')];
    return tiers[0].getBoundingClientRect().bottom <= tiers[1].getBoundingClientRect().top + 1;
  }), 'candidate tiers do not overlap');
  await page.screenshot({ path: '.cache/solo-step3-selected.png' });
  await clickText('.solo-diy__footer button', '准备就绪');
  await until(() => ['PREP', 'ROUND_START', 'BATTLE_CHECK'].includes(pub.phase));
  assert.equal(Object.keys(priv.diy).length, 4);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, steps: 3, roster: 12, active: 4, finalPhase: pub.phase, browserErrors: errors }));
} finally {
  if (ws.readyState === WebSocket.OPEN) await send('room.leave');
  ws.terminate(); await browser.close();
}
