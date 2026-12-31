/* global window, document */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { getVersionData } from '../server/data.js';
import { bondBanContext } from '../shared/bondBans.js';
import { diyPool, checkDiyPick } from '../shared/diy.js';
import { soloCandidateBanned, soloSlotIds } from '../shared/soloSetup.js';
import { KITTED_CHARS } from '../server/sim/content/kits/index.js';
import { makeMatch } from '../test/match/harness.js';

const base = process.env.ALLIANCE_CHECK_URL || 'http://127.0.0.1:3037';
const values = getVersionData('act3autochess@V3_1');
const h = makeMatch({ data: values, humans: 2, mode: 'coop', seed: 7 }).start();
const browser = await puppeteer.launch({ executablePath: process.env.BOSS_CHECK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage(), errors = [];
const state = () => ({ pub: h.m.publicView(), priv: h.m.players.get('p_0').privateView() });
const room = { code: 'TEST12345678', mode: 'coop', difficulty: 'NORMAL', hostId: 'p_0', version: 'act3autochess@V3_1', inMatch: true,
  seats: [{ playerId: 'p_0', name: '博士一', seat: 0, connected: true, ready: true }, { playerId: 'p_1', name: '博士二', seat: 1, connected: true, ready: true }, null, null] };
try {
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1590, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base + '/' ? r.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
  await page.goto(base + '/');
  await page.exposeFunction('allianceRequest', (type, args) => {
    const result = h.m.handle('p_0', { t: type, ...args });
    if (h.m.phase === 'INFO_CHECK') h.m.handle('p_1', { t: 'g.infoReady', setupRevision: h.m.setupRevision });
    h.sched.advance(250);
    return { result, ...state() };
  });
  await page.evaluate(async ({ values, room, state }) => {
    const { data } = await import('/js/data.js');
    const assets = await (await fetch('/data/assets.json')).json();
    data.setContent({ id: 'alliance-browser-check', values: { ...values, assets } });
    const { store } = await import('/js/store.js');
    store.set({ me: { playerId: 'p_0' }, room, match: { public: state.pub, private: state.priv }, connection: { status: 'online', ping: 45 } });
    const { net } = await import('/js/net.js');
    net.request = async (type, args) => {
      const response = await window.allianceRequest(type, args);
      store.set({ match: { ...store.get().match, public: response.pub, private: response.priv } });
      if (!response.result.ok) throw new Error(response.result.code);
      return {};
    };
    const { h, render } = await import('/vendor/preact.module.js');
    const { GameScreen } = await import('/js/screens/game.js');
    document.body.innerHTML = '<div id="alliance-test"></div>';
    render(h(GameScreen), document.querySelector('#alliance-test'));
  }, { values, room, state: state() });
  await page.waitForSelector('.alliance-ready-splash');
  await page.screenshot({ path: '.cache/alliance-ready.png' });
  await page.waitForSelector('.alliance-ready-splash', { hidden: true });
  await page.waitForSelector('.alliance-bonds .solo-bond');
  await new Promise(r => setTimeout(r, 1500));
  await page.screenshot({ path: '.cache/alliance-info.png' });
  assert.equal(await page.$eval('.alliance-info-footer .btn', el => el.getBoundingClientRect().bottom <= window.innerHeight), true);
  await page.click('.alliance-info-footer .btn');
  await page.waitForSelector('.alliance-opening .draft-grid');
  await new Promise(r => setTimeout(r, 1800));
  await page.screenshot({ path: '.cache/alliance-strategies.png' });
  await page.click('[data-band="band_amiya"]');
  await page.waitForSelector('.has-band-detail');
  await page.screenshot({ path: '.cache/alliance-strategy-detail.png' });
  assert.equal(await page.$eval('.solo-player__identity b', el => el.getBoundingClientRect().height > 0), true);
  assert.equal(await page.$eval('.draft-detail .btn--primary', el => el.disabled), false);
  await page.click('.draft-detail .btn--primary');
  assert.ok(h.m.draft.picks.p_0);
  const next = h.m.draftTurn('p_1');
  assert.equal(next, 'p_1');
  assert.equal(h.m.handle('p_1', { t: 'g.band', bandId: h.m.gd.bandIds().find(id => !h.m.bandTaken(id, 'p_1')) }).ok, true);
  const slot = soloSlotIds(values, 5)[0];
  const off = new Set(h.m.publicView().disabledBonds);
  const candidate = diyPool(5, { data: values, kitted: KITTED_CHARS })
    .map(charId => checkDiyPick(slot, { charId }, values).pick)
    .find(pick => pick && !soloCandidateBanned(values, 5, pick, off, bondBanContext(h.m.gd)));
  assert.ok(candidate);
  await page.evaluate(async ({ state, candidate, version }) => {
    const { store, savePref } = await import('/js/store.js');
    savePref('solo.candidates.' + version, { 5: [candidate], 6: [] });
    store.set({ match: { ...store.get().match, public: state.pub, private: state.priv } });
  }, { state: state(), candidate, version: room.version });
  await page.waitForSelector('.alliance-opening.solo-opening--step3');
  await page.click('[data-solo-tier="5"] [data-candidate-index="0"]');
  await new Promise(r => setTimeout(r, 1800));
  await page.screenshot({ path: '.cache/alliance-squad.png' });
  await page.setViewport({ width: 667, height: 375 });
  await page.screenshot({ path: '.cache/alliance-mobile.png' });
  await page.setViewport({ width: 1590, height: 900 });
  await page.click('.alliance-diy-footer .btn');
  await page.waitForFunction(() => document.querySelector('.alliance-diy-footer button')?.textContent.includes('已就绪'));
  assert.equal(h.m.phase, 'DIY_DRAFT');
  assert.equal(h.m.players.get('p_0').ready, true);
  assert.equal(h.m.players.get('p_0').diy[slot].charId, candidate.charId);
  h.m.handle('p_1', { t: 'g.allianceDiyReady' });
  await page.evaluate(async state => { const { store } = await import('/js/store.js'); store.set({ match: { ...store.get().match, public: state.pub, private: state.priv } }); }, state());
  await page.waitForSelector('[data-testid="protocol-boot"]');
  await new Promise(r => setTimeout(r, 2200));
  await page.screenshot({ path: '.cache/alliance-boot.png' });
  assert.equal(await page.$$eval('.pboot-portraits img', imgs => imgs.length > 0 && imgs.every(img => img.complete && img.naturalWidth > 0)), true);
  await page.evaluate(async room => {
    const { store } = await import('/js/store.js');
    store.set({ room: { ...room, inMatch: false } });
    const { h, render } = await import('/vendor/preact.module.js');
    const { RoomScreen } = await import('/js/screens/room.js');
    render(h(RoomScreen), document.querySelector('#alliance-test'));
  }, room);
  await page.waitForSelector('.alliance-room .rs-seats');
  await new Promise(r => setTimeout(r, 1000));
  await page.screenshot({ path: '.cache/alliance-room.png' });
  assert.deepEqual(errors, []);
  console.log('PASS: alliance ready splash, information, strategy detail, sequential picks, squad confirmation and protocol boot; no browser errors.');
} finally { await browser.close(); h.m.dispose(); }
