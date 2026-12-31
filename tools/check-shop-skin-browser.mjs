/* global document */
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { png } from '../test/helpers/pluginFixtures.js';
import { CHAR, manifest, chess } from '../test/helpers/pictureSkins.js';

const base = process.env.BATTLE_CHECK_URL || 'http://127.0.0.1:3038';
const browser = await puppeteer.launch({ executablePath: process.env.BOSS_CHECK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setRequestInterception(true);
  const image = png(4, 4);
  page.on('request', r => {
    const path = new URL(r.url()).pathname;
    if (path === '/shop-skin-check') return r.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body><div id="test"></div></body></html>' });
    if (/^\/(base|skin|backup).*\.png$/.test(path)) return r.respond({ status: 200, contentType: 'image/png', body: image });
    return r.continue();
  });
  await page.goto(base + '/shop-skin-check');
  await page.evaluate(async ({ manifest, chess }) => {
    const { data } = await import('/js/data.js');
    const { store } = await import('/js/store.js');
    const { skinsStore, setSkins } = await import('/js/ui/skins.js');
    const { render } = await import('/vendor/preact.module.js');
    const { html } = await import('/js/ui/components.js');
    const { OperatorImage } = await import('/js/ui/gameComponents.js');
    const { ChessCard } = await import('/js/ui/shopBar.js');
    const normal = { ...chess, goldenId: 'chess_x_picture_b' };
    const golden = { ...chess, chessId: normal.goldenId, isGolden: true, assets: { avatar: `${chess.charId}_2`, portrait: `${chess.charId}_2` } };
    data.setContent({ id: 'shop-skin-check', values: { assets: manifest, chess: { [normal.chessId]: normal, [golden.chessId]: golden }, bonds: {}, items: {}, backups: {}, effects: {}, garrisons: {}, config: {} } });
    setSkins({});
    skinsStore.set({ portraits: { [normal.chessId]: 'picture' } });
    store.set({ me: { playerId: 'one' }, match: { public: { players: [{ playerId: 'one' }, { playerId: 'two' }] } } });
    render(html`<div><div id="loadout"><${OperatorImage} chess=${golden} portrait avatarFallback /></div>
      <div id="own"><${ChessCard} slot=${{ id: normal.chessId, price: 1 }} idx=${0} priv=${{ playerId: 'one' }} /></div>
      <div id="peer"><${ChessCard} slot=${{ id: normal.chessId, price: 1 }} idx=${1} priv=${{ playerId: 'two' }} /></div></div>`, document.querySelector('#test'));
  }, { manifest, chess });
  const source = selector => page.$eval(selector, el => el.getAttribute('src'));
  await page.waitForSelector('#own .scard__art');
  assert.equal(await source('#own .scard__art'), '/base-p2.png');
  assert.equal(await source('#loadout img'), '/base-p2.png');
  await page.evaluate(async charId => { (await import('/js/ui/skins.js')).setSkins({ [charId]: 'picture' }); }, CHAR);
  await page.waitForFunction(() => document.querySelector('#own .scard__art')?.getAttribute('src') === '/skin-p.png');
  assert.equal(await source('#loadout img'), '/skin-p.png');
  assert.equal(await source('#peer .scard__art'), '/base-p2.png');
  await page.evaluate(async charId => {
    const { store } = await import('/js/store.js');
    store.set({ match: { public: { players: [{ playerId: 'one' }, { playerId: 'two', skins: { [charId]: 'illustration' } }] } } });
  }, CHAR);
  await page.waitForFunction(() => document.querySelector('#peer .scard__art')?.getAttribute('src') === '/skin-i.png');
  assert.equal(await source('#own .scard__art'), '/skin-p.png');
  await page.evaluate(async charId => { (await import('/js/ui/skins.js')).clearSkin(charId); }, CHAR);
  await page.waitForFunction(() => document.querySelector('#own .scard__art')?.getAttribute('src') === '/base-p2.png');
  assert.equal(await source('#loadout img'), '/base-p2.png');
  assert.deepEqual(errors, []);
  console.log('PASS: shop matches loadout art, follows live skin changes and clearing, ignores stale shop-only art, and keeps player skins independent.');
} finally { await browser.close(); }
