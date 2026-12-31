/* global document, getComputedStyle, requestAnimationFrame, WheelEvent, innerWidth */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { getVersionData } from '../server/data.js';

const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-sandbox', '--edge-skip-compat-layer-relaunch'] });
const out = '.cache/loadout-layout';
fs.mkdirSync(out, { recursive: true });
try {
  for (const [width, height] of [[1600, 900], [844, 390]]) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewport({ width, height, hasTouch: width === 844 });
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === srv.url + '/' ? r.respond({ status: 200, contentType: 'text/html',
      body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
    await page.goto(srv.url);
    await page.evaluate(async values => {
      const manifest = await (await fetch('/ui-themes/20261113/manifest.json')).json();
      document.documentElement.dataset.uiTheme = 'closure';
      document.documentElement.dataset.acTerminalTheme = 'ac_s_closur';
      await Promise.all([...manifest.profiles.closure.css, '/css/ui-themes-bridge.css', '/css/screens/loadout-theme.css'].map(href => new Promise((resolve, reject) => {
        const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href;
        link.onload = resolve; link.onerror = reject; document.head.append(link);
      })));
      const { data } = await import('/js/data.js');
      data.setContent({ id: 'loadout-layout-check', values: { ...values, assets: await (await fetch('/data/assets.json')).json(), local: await (await fetch('/data/local-assets.json')).json() } });
      const { loadoutStore } = await import('/js/ui/loadoutSync.js');
      loadoutStore.set({ open: true, tab: 'loadout' });
      const { h, render } = await import('/vendor/preact.module.js');
      const { LoadoutHost } = await import('/js/screens/loadout.js');
      document.body.innerHTML = '<div id="check"></div>';
      render(h(LoadoutHost), document.querySelector('#check'));
    }, getVersionData('act3autochess@V3_1'));
    await page.waitForSelector('.lo-op');
    await page.waitForFunction(() => !document.querySelector('.lo').getAnimations({ subtree: true }).some(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity));
    for (const offset of [0, 1100]) {
      await page.$eval('.lo-deck', (e, x) => { e.scrollLeft = x; }, offset);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const before = await page.$eval('.lo-deck', e => {
        const cards = [...e.querySelectorAll('.lo-op')];
        const card = cards.find(c => { const r = c.getBoundingClientRect(); return r.left > 440 && r.right < innerWidth - 80; });
        if (!card) throw new Error('No visible card');
        const r = card.getBoundingClientRect();
        return { id: card.dataset.chess, left: r.left, x: r.left + r.width / 2, y: r.top + r.height / 2, scroll: e.scrollLeft, padding: getComputedStyle(e).paddingLeft };
      });
      await page.mouse.click(before.x, before.y);
      await page.waitForSelector('.lo-drawer');
      const after = await page.$eval('.lo-deck', (e, id) => ({ scroll: e.scrollLeft, left: e.querySelector(`[data-chess="${id}"]`).getBoundingClientRect().left, padding: getComputedStyle(e).paddingLeft }), before.id);
      assert.equal(after.padding, before.padding, 'opening detail preserves deck padding');
      assert.ok(Math.abs(after.scroll - before.scroll) < 1 && Math.abs(after.left - before.left) < 1, 'opening detail preserves card positions');
      await page.screenshot({ path: `${out}/drawer-${width}-${offset}.png` });
      await page.click('.lo-drawer__close');
      assert.equal(await page.$eval('.lo-deck', e => e.scrollLeft), before.scroll, 'closing detail preserves scroll');
    }
    const clipped = await page.$eval('.lo-deck', e => {
      const viewport = e.getBoundingClientRect();
      const button = [...e.querySelectorAll('.lo-op__pick')].find(btn => btn.getBoundingClientRect().left > viewport.left + 200);
      const before = button.getBoundingClientRect();
      e.scrollLeft += before.left + before.width / 2 - viewport.left;
      const after = button.getBoundingClientRect();
      return { x: viewport.left + 10, y: after.top + after.height / 2, left: e.scrollLeft };
    });
    await page.mouse.move(clipped.x, clipped.y);
    await page.mouse.down();
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(await page.$eval('.lo-deck', e => e.scrollLeft), clipped.left, 'pressing a partly visible card leaves the deck in place');
    await page.mouse.up();
    await page.waitForSelector('.lo-drawer');
    await page.click('.lo-drawer__close');
    await page.$eval('.lo-deck', e => { e.scrollLeft = 300; });
    const deck = await page.$eval('.lo-deck', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.move(deck.x, deck.y);
    await page.mouse.wheel({ deltaY: 200 });
    assert.ok(await page.$eval('.lo-deck', e => e.scrollLeft < 490), 'vertical wheel eases into its final position');
    await page.waitForFunction(() => document.querySelector('.lo-deck').scrollLeft >= 499);
    assert.ok(await page.$eval('.lo-deck', e => e.scrollLeft < 502), 'vertical wheel is applied once');
    await page.mouse.wheel({ deltaX: 150 });
    await page.waitForFunction(() => document.querySelector('.lo-deck').scrollLeft >= 649);
    const beforeDrag = await page.$eval('.lo-deck', e => e.scrollLeft);
    await page.mouse.down();
    await page.mouse.move(deck.x - 4, deck.y);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const firstStep = await page.$eval('.lo-deck', e => e.scrollLeft) - beforeDrag;
    assert.ok(firstStep >= 1 && firstStep <= 3, `a short initial move scrolls without a jump (${firstStep}px)`);
    await page.mouse.move(deck.x - 140, deck.y, { steps: 12 });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(r)));
    const releasePosition = await page.$eval('.lo-deck', e => e.scrollLeft);
    await page.mouse.up();
    assert.ok(Math.abs(releasePosition - beforeDrag - 138) <= 1, 'mouse drag follows the pointer');
    const [early, late] = await page.$eval('.lo-deck', async e => {
      const steps = [];
      for (let i = 0; i < 2; i++) {
        const start = e.scrollLeft;
        await new Promise(resolve => setTimeout(resolve, 75));
        steps.push(e.scrollLeft - start);
      }
      return steps;
    });
    assert.ok(early > late && late > 0, `release continues and slows down (${early}, ${late})`);
    assert.equal(await page.$('.lo-drawer'), null, 'drag does not open detail');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const lineStep = await page.$eval('.lo-deck', e => {
      const before = e.scrollLeft;
      e.dispatchEvent(new WheelEvent('wheel', { deltaY: -3, deltaMode: 1, bubbles: true, cancelable: true }));
      return e.scrollLeft - before;
    });
    assert.ok(Math.abs(lineStep + 48) < 2, `reduced motion scrolls immediately in line mode (${lineStep}px)`);
    await page.emulateMediaFeatures([]);
    if (width === 844) {
      const client = await page.createCDPSession();
      const start = await page.$eval('.lo-deck', e => e.scrollLeft);
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: deck.x, y: deck.y }] });
      for (let i = 1; i <= 8; i++) {
        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: deck.x - i * 20, y: deck.y }] });
        await page.evaluate(() => new Promise(r => requestAnimationFrame(r)));
      }
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForFunction(x => document.querySelector('.lo-deck').scrollLeft > x + 80, {}, start);
      assert.equal(await page.$('.lo-drawer'), null, 'touch swipe does not open detail');
      await client.detach();
    }
    const cammou = await page.evaluate(async () => {
      const { data } = await import('/js/data.js');
      const { loadoutStore } = await import('/js/ui/loadoutSync.js');
      const c = data.list('chess').find(c => c.charId === 'char_328_cammou' && !c.isGolden);
      loadoutStore.set({ sel: c.chessId });
      return c.chessId;
    });
    await page.evaluate(id => document.querySelector(`.lo-op[data-chess="${id}"] .lo-op__pick`).click(), cammou);
    await page.waitForSelector('.lo-client-skin');
    await page.click('.lo-client-skin');
    await page.waitForSelector('.lo-skin-modal img');
    await page.waitForFunction(() => [...document.querySelectorAll('.lo-skin-modal img')].every(i => i.complete && i.naturalWidth > 0));
    await page.waitForFunction(() => ![...document.getAnimations()].some(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity));
    await page.screenshot({ path: `${out}/skin-${width}.png` });
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}x${height}: drawer geometry, vertical/horizontal wheel, drag, skin images, no page errors`);
    await page.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
