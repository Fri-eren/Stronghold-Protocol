/* global document, getComputedStyle */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { getVersionData } from '../server/data.js';

const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--no-sandbox', '--edge-skip-compat-layer-relaunch'] });
const values = getVersionData('act2autochess');
fs.mkdirSync('.cache/sweep-themes', { recursive: true });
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
    await page.evaluate(async ({ values, theme }) => {
      localStorage.setItem('sp.ui-theme.v1', theme);
      const { startUITheme } = await import('/js/ui/uiThemes.js');
      await startUITheme();
      const { data } = await import('/js/data.js');
      const assets = await (await fetch('/data/assets.json')).json();
      data.setContent({ id: 'sweep-theme-check', values: { ...values, assets } });
      const { h, render } = await import('/vendor/preact.module.js');
      const { SweepReport } = await import('/js/screens/sweep.js');
      document.body.innerHTML = '<div id="check"></div>';
      render(h(SweepReport, { onClose() {} }), document.querySelector('#check'));
    }, { values, theme });
    await page.waitForSelector('.sw-op__tier');
    await page.click('.sw-tile:nth-child(2)');
    await new Promise(resolve => setTimeout(resolve, 500));
    const appearance = await page.evaluate(() => {
      const tile = document.querySelector('.sw-tile.is-on'), before = getComputedStyle(tile, '::before'), after = getComputedStyle(tile, '::after');
      const nav = document.querySelector('.sw-tabs').getBoundingClientRect(), right = document.querySelector('.sw-right').getBoundingClientRect();
      const look = document.querySelector('.sw-look'), c = getComputedStyle(look);
      const tier = document.querySelector('.sw-op__tier').getBoundingClientRect();
      return { card: before.backgroundImage, frame: after.backgroundImage, inset: before.left, frameLeft: after.left,
        navBottom: nav.bottom, scrollTop: right.top, navBackground: getComputedStyle(document.querySelector('.sw-tabs')).backgroundColor,
        lookWrap: c.whiteSpace, lookWidth: Math.round(look.getBoundingClientRect().width * 100) / 100, lookHeight: Math.round(look.getBoundingClientRect().height * 100) / 100,
        tierWidth: Math.round(tier.width * 100) / 100, tierHeight: Math.round(tier.height * 100) / 100 };
    });
    assert.match(appearance.card, /img_list_item_bkg/);
    assert.match(appearance.frame, /img_item_bkg_selected/);
    if (theme !== 'closure') {
      assert.match(appearance.card, /\/theme-library\/sprites\/outer\//);
      assert.match(appearance.frame, /\/theme-library\/sprites\/outer\//);
    }
    assert.ok(appearance.scrollTop >= appearance.navBottom, 'scrolling cards must stay below the tabs');
    assert.equal(appearance.lookWrap, 'nowrap');
    assert.ok(appearance.lookWidth > 150 && appearance.tierWidth >= 25);
    const { card, frame, ...layout } = appearance;
    if (!reference) reference = layout;
    else assert.deepEqual(layout, reference, 'all profiles preserve the report layout');
    await page.screenshot({ path: `.cache/sweep-themes/${theme}-report.png` });
    await page.$eval('.sw-right', el => { el.scrollTop = 280; });
    await page.screenshot({ path: `.cache/sweep-themes/${theme}-scrolled.png` });
    for (const index of [2, 3, 4, 1]) {
      await page.click(`.sw-tab:nth-child(${index})`);
      await page.waitForSelector('.sw-tile');
      assert.ok(await page.$eval('.sw-left', el => el.textContent.trim().length > 0));
    }
    await page.setViewport({ width: 844, height: 390 });
    await page.screenshot({ path: `.cache/sweep-themes/${theme}-mobile.png` });
    assert.deepEqual(errors, []);
    console.log(`${theme}: shared report, single selection frame, scroll clipping, horizontal link, tier badges and all tabs passed`);
    await page.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
