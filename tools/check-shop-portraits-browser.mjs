/* global document, getComputedStyle */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { getVersionData } from '../server/data.js';

const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-sandbox', '--edge-skip-compat-layer-relaunch'] });
fs.mkdirSync('.cache/shop-portraits', { recursive: true });
const values = getVersionData('act3autochess@V3_1');
try {
  const appearances = {};
  for (const theme of ['closure', 'web']) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === srv.url + '/' ? r.respond({ status: 200, contentType: 'text/html',
      body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
    await page.goto(srv.url);
    await page.evaluate(async ({ theme, values }) => {
      document.documentElement.dataset.uiTheme = theme;
      if (theme === 'closure') document.documentElement.dataset.acTerminalTheme = 'ac_s_closur';
      const manifest = await (await fetch('/ui-themes/20261113/manifest.json')).json();
      await Promise.all([...manifest.profiles[theme].css, ...(theme === 'closure' ? ['/css/ui-themes-bridge.css'] : [])].map(href => new Promise((resolve, reject) => {
        const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href;
        link.onload = resolve; link.onerror = reject; document.head.append(link);
      })));
      const { data } = await import('/js/data.js');
      data.setContent({ id: 'portrait-check', values: { ...values, assets: await (await fetch('/data/assets.json')).json() } });
      const { store } = await import('/js/store.js');
      store.set({ me: { playerId: 'one' } });
      const { h, render } = await import('/vendor/preact.module.js');
      const { ChessCard } = await import('/js/ui/shopBar.js');
      const records = Object.values(values.chess).filter(c => !c.isGolden && ['深靛', '陨星', '折桠', '褐果'].includes(c.name)).slice(0, 4);
      if (!records.length) throw new Error('Missing portrait fixtures');
      document.body.innerHTML = '<div id="check" class="gm"></div>';
      render(h('section', { class: theme === 'closure' ? 'cshop' : 'shopbar', style: 'position:relative;inset:auto;display:flex;flex-direction:row;align-items:flex-start;width:max-content;max-width:none;gap:14px;padding:50px 20px;--bu:1px;--cp:1px;--battle-card-width:174px;transform:none;scale:1;' },
        records.map((c, idx) => h(ChessCard, { slot: { id: c.chessId, price: 2 }, idx, priv: { playerId: 'one' }, onBuy() {}, onDetail() {} }))), document.querySelector('#check'));
    }, { theme, values });
    for (const [width, height] of [[1600, 900], [844, 390]]) {
      await page.setViewport({ width, height });
      await page.waitForFunction(() => [...document.querySelectorAll('.scard__art')].every(img => img.complete && img.naturalWidth > 0));
      const appearance = await page.$$eval('.scard__art', images => images.map(img => {
        const c = getComputedStyle(img), card = img.closest('.scard');
        return { src: img.getAttribute('src'), fit: c.objectFit, mask: c.maskImage, composite: c.maskComposite,
          left: parseFloat(c.left) / card.clientWidth, top: parseFloat(c.top) / card.clientHeight,
          width: parseFloat(c.width) / card.clientWidth, height: parseFloat(c.height) / card.clientHeight };
      }));
      if (theme === 'closure') appearances[width] = appearance;
      else appearance.forEach((art, i) => {
        const reference = appearances[width][i];
        for (const key of ['src', 'fit', 'mask', 'composite']) assert.equal(art[key], reference[key], `${key} matches Closure`);
        for (const key of ['left', 'top', 'width', 'height']) assert.ok(Math.abs(art[key] - reference[key]) < .002, `${key} keeps Closure's portrait proportions`);
      });
      await page.screenshot({ path: `.cache/shop-portraits/${theme}-${width}.png` });
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS: both themes share portrait sources, fit, feathering and relative geometry on desktop and mobile.');
} finally {
  await browser.close();
  await srv.close();
}
