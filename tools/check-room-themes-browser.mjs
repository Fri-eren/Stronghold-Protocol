/* global document, window, getComputedStyle */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { getVersionData } from '../server/data.js';
import { INITIAL_THEME_REPLACEMENTS } from '../public/js/ui/initialThemeArt.js';

const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--no-sandbox', '--edge-skip-compat-layer-relaunch'] });
const values = getVersionData('act3autochess@V3_1');
const room = { code: 'TEST', mode: 'coop', difficulty: 'ABYSS', hostId: 'p_0', capacity: 4, inMatch: false,
  seats: [{ playerId: 'p_0', name: '房间检查', seat: 0, ready: true, connected: true }, null, null, null] };
fs.mkdirSync('.cache/room-themes', { recursive: true });
let reference;
try {
  for (const theme of ['closure', 'initial', 'web']) {
    const page = await browser.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewport({ width: 1600, height: 900 });
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === srv.url + '/' ? r.respond({ status: 200, contentType: 'text/html',
      body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
    await page.goto(srv.url + '/');
    await page.evaluate(async ({ values, room, theme }) => {
      localStorage.setItem('sp.ui-theme.v1', theme);
      const { startUITheme } = await import('/js/ui/uiThemes.js');
      await startUITheme();
      const { data } = await import('/js/data.js');
      const assets = await (await fetch('/data/assets.json')).json();
      data.setContent({ id: 'room-theme-check', values: { ...values, assets } });
      const { store } = await import('/js/store.js');
      store.set({ me: { playerId: 'p_0', name: '房间检查' }, room, connection: { status: 'online', ping: 2 } });
      const { net } = await import('/js/net.js');
      window.roomRequests = [];
      net.request = async (type, args) => { window.roomRequests.push({ type, args }); return {}; };
      const { h, render } = await import('/vendor/preact.module.js');
      const { RoomScreen } = await import('/js/screens/room.js');
      document.body.innerHTML = '<div id="check"></div>';
      render(h(RoomScreen), document.querySelector('#check'));
    }, { values, room, theme });
    await page.waitForSelector('.rseat__botadd');
    await new Promise(resolve => setTimeout(resolve, 1200));
    const appearance = () => page.evaluate(() => ['.rseat__strip', '.rseat__art', '.rseat__plate', '.rseat__plus', '.rs-go', '.rs-search', '.rs__bg'].map(selector => {
      const el = document.querySelector(selector), c = getComputedStyle(el), r = el.getBoundingClientRect();
      return { selector, width: r.width, height: r.height, image: c.backgroundImage, color: c.color, background: c.backgroundColor, border: c.borderWidth };
    }));
    if (theme === 'closure') {
      await page.evaluate(() => { document.querySelector('link[href$="/room-theme.css"]').disabled = true; });
      reference = await appearance();
      await page.evaluate(() => { document.querySelector('link[href$="/room-theme.css"]').disabled = false; });
    }
    const expected = theme !== 'closure' ? reference.map(({ image, ...entry }) => ({
      ...entry,
      image: image.replace(/\/assets\/ui-share-20261112\/img\/official\/hub\/([^"\s)]+)/g,
        (url, key) => INITIAL_THEME_REPLACEMENTS[key] || url),
    })) : reference;
    assert.deepEqual(await appearance(), expected, `${theme} preserves the shared room layout and selects its themed artwork`);
    await page.screenshot({ path: `.cache/room-themes/${theme}-room.png` });
    await page.click('.rseat__botadd');
    await page.waitForFunction(() => window.roomRequests.some(r => r.type === 'room.addBot'));
    await page.click('.rs-go');
    await page.waitForFunction(() => window.roomRequests.some(r => r.type === 'room.start'));
    await page.evaluate(async room => {
      const { store } = await import('/js/store.js');
      store.set({ me: { playerId: 'p_1', name: '队友' }, room: { ...room, seats: [room.seats[0], { playerId: 'p_1', name: '队友', seat: 1, connected: true }, null, null] } });
    }, room);
    await page.waitForSelector('.rs-go:not(:disabled)');
    await page.click('.rs-go');
    await page.waitForFunction(() => window.roomRequests.some(r => r.type === 'room.ready'));
    await page.setViewport({ width: 844, height: 390 });
    await page.screenshot({ path: `.cache/room-themes/${theme}-mobile.png` });
    assert.deepEqual(errors, []);
    console.log(`${theme}: room appearance, add AI, start, teammate ready and mobile passed`);
    await page.close();
  }
} finally {
  await browser.close();
  await srv.close();
}

