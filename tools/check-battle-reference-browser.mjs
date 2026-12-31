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
  await page.screenshot({ path: '.cache/battle-reference-desktop.png' });
  const bounds = await page.evaluate(() => {
    const rect = q => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom }; };
    return { ready: rect('.readybtn'), clock: rect('.gtop__clock'), shop: rect('.shopbar__row'), item: rect('.shopbar__item'), chess: rect('.shopbar__cards') };
  });
  assert.ok(bounds.ready.y > bounds.clock.y && bounds.ready.right <= 1600);
  assert.ok(bounds.shop.x > 300 && bounds.shop.bottom <= 900 && bounds.shop.right <= 1600);
  assert.ok(bounds.item.x < bounds.chess.x, 'equipment precedes operators as in the reference');
  const cardAppearance = await page.$eval('.shopbar__cards .scard', card => {
    const art = card.querySelector('.scard__art');
    const name = card.querySelector('.scard__name');
    const text = document.createRange();
    text.selectNodeContents(name);
    return { background: window.getComputedStyle(card).backgroundColor, opacity: window.getComputedStyle(card).opacity,
      mask: window.getComputedStyle(art).maskImage, fit: window.getComputedStyle(art).objectFit,
      iconRight: card.querySelector('.scard__prof').getBoundingClientRect().right,
      nameLeft: text.getBoundingClientRect().left };
  });
  assert.equal(cardAppearance.background, 'rgb(36, 40, 38)');
  assert.equal(cardAppearance.opacity, '1');
  assert.match(cardAppearance.mask, /^radial-gradient\(/, 'shop portraits use the Closure feathering');
  assert.equal(cardAppearance.fit, 'fill', 'keep the full portrait instead of cropping it as a square');
  assert.ok(cardAppearance.iconRight <= cardAppearance.nameLeft, 'profession glyph stays clear of the operator name');
  assert.equal(await page.$('.gm:not(.is-pen) .effect--band'), null, 'the strategy circle has no duplicate square icon below it');
  await page.$eval('.shopbar', el => { el.dataset.referenceChecked = 'true'; });
  await (await page.$('.shopbar')).screenshot({ path: '.cache/shop-details-fixed.png' });
  assert.equal(await page.$('.shop-assistant'), null, 'the shop keeps its original funds panel without a mascot');
  assert.equal(await page.$eval('.funds__label', el => window.getComputedStyle(el).display !== 'none'), true);
  await page.click('.toolbtn--ice');
  await page.waitForSelector('.shopbar.is-frozen');
  assert.equal(harness.m.players.get('p_0').shop.frozen, true);
  await page.click('.toolbtn--ice');
  await page.waitForSelector('.shopbar:not(.is-frozen)');
  await page.click('.toolbtn--amber');
  await page.waitForFunction(() => !document.querySelector('.toolbtn--amber').disabled);
  const fundsBeforeBuy = harness.m.players.get('p_0').funds;
  await page.click('.scard[data-shop-slot]:not(.is-disabled)');
  await page.waitForSelector('.scard.is-armed');
  await page.click('.scard.is-armed');
  await page.waitForFunction(() => !document.querySelector('.scard.is-armed'));
  assert.ok(harness.m.players.get('p_0').funds < fundsBeforeBuy, 'the second card click still buys');
  await page.waitForSelector('.scard--sold');
  assert.equal(await page.$eval('.scard--sold', el => window.getComputedStyle(el).backgroundImage.includes('bg_empty')), true);
  await (await page.$('.shopbar')).screenshot({ path: '.cache/shop-details-sold.png' });
  await page.click('.funds__collapse');
  await page.waitForSelector('.shopbar-tab__btn');
  await page.click('.shopbar-tab__btn');
  await page.waitForSelector('.funds__collapse');
  await page.click('.readybtn');
  await page.waitForSelector('.modal .btn--primary');
  await page.click('.modal .btn--primary');
  await page.waitForSelector('.readybtn.is-on');
  assert.equal(harness.m.players.get('p_0').ready, true);
  await page.click('.readybtn');
  await page.waitForSelector('.readybtn:not(.is-on)');
  await page.evaluate(async () => {
    const { store } = await import('/js/store.js');
    const state = store.get(), priv = state.match.private;
    const chess = priv.shop.slots.find(s => s?.kind === 'chess' && !s.sold);
    const item = priv.shop.slots.find(s => s?.kind === 'item');
    window.referenceOriginalPrivate = priv;
    store.set({ match: { ...state.match, private: { ...priv, shop: { ...priv.shop, level: 6, layout: { chess: 5, item: 2 }, slots: [...Array.from({ length: 5 }, () => ({ ...chess })), ...Array.from({ length: 2 }, () => ({ ...item }))] } } } });
  });
  await new Promise(r => setTimeout(r, 400));
  assert.equal(await page.$eval('.shopbar__row', el => el.getBoundingClientRect().x >= 0 && el.getBoundingClientRect().right <= window.innerWidth), true);
  await page.screenshot({ path: '.cache/battle-reference-full-shop.png' });
  await page.evaluate(async () => { const { store } = await import('/js/store.js'); store.set({ match: { ...store.get().match, private: window.referenceOriginalPrivate } }); });
  // Exercise the reference HUD with a real bond record, including its detail interaction.
  await page.evaluate(async () => {
    const { store } = await import('/js/store.js');
    const { data } = await import('/js/data.js');
    const [bondId, bond] = Object.entries(data.get('bonds')).find(([, b]) => !b.noStack && b.thresholds?.length > 1);
    const state = store.get();
    store.set({ match: { ...state.match, private: { ...state.match.private,
      bonds: [{ bondId, count: bond.thresholds[0], thresholds: bond.thresholds, layers: 2, tier: 1, active: true }] } } });
  });
  await page.waitForSelector('.gm__bonds .bond__count');
  const hud = await page.evaluate(() => {
    const ring = document.querySelector('.gm__bonds .bond__disc').getBoundingClientRect();
    const cap = document.querySelector('.gtop__cap').getBoundingClientRect();
    const color = q => window.getComputedStyle(document.querySelector(q)).color;
    return { centerOffset: Math.abs((ring.left + ring.right - cap.left - cap.right) / 2), below: ring.top > cap.bottom,
      layers: document.querySelector('.gm__bonds .bond__count').textContent,
      thresholdBadge: window.getComputedStyle(document.querySelector('.bslot__count')).display,
      playerColor: color('[data-testid="check-player"] .icon'), enemyColor: color('[data-testid="check-enemy"] .icon') };
  });
  assert.ok(hud.centerOffset < 2 && hud.below, 'bond ring is centered below the phase capsule');
  assert.equal(hud.layers, '2');
  assert.equal(hud.thresholdBadge, 'none');
  assert.equal(hud.playerColor, 'rgb(0, 205, 167)');
  assert.equal(hud.enemyColor, 'rgb(255, 201, 0)');
  await page.screenshot({ path: '.cache/battle-reference-hud.png', clip: { x: 400, y: 0, width: 800, height: 165 } });
  await page.click('.gm__bonds .bond');
  await page.waitForSelector('.bpop');
  await page.click('.bpop__close');
  await page.click('[data-testid="check-player"]');
  await page.waitForSelector('.edrawer');
  await page.click('.edrawer__close');
  await page.click('[data-testid="check-enemy"]');
  await page.waitForFunction(() => document.querySelector('.gm')?.dataset.camera === 'pen');
  await new Promise(r => setTimeout(r, 600));
  await page.screenshot({ path: '.cache/battle-reference-enemies.png' });
  await page.click('[data-testid="check-player"]');
  await page.setViewport({ width: 844, height: 475 });
  await new Promise(r => setTimeout(r, 500));
  await page.screenshot({ path: '.cache/battle-reference-mobile.png' });
  assert.equal(await page.$eval('.funds__collapse', el => el.getBoundingClientRect().right <= window.innerWidth), true);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, bounds, actions: ['freeze', 'unfreeze', 'refresh', 'two-tap buy', 'collapse', 'expand', 'ready', 'cancel ready', 'enemy camera', 'return camera'], fullShopFits: true, errors }));
} finally { await browser.close(); harness.m.dispose(); }
