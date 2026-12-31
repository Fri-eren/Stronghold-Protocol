/* global window, getComputedStyle */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';

const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: process.env.UI_BUILD_CHECK === '1' });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--no-sandbox', '--edge-skip-compat-layer-relaunch'] });
fs.mkdirSync('.cache/lobby-themes', { recursive: true });
try {
  for (const theme of ['web', 'initial', 'closure']) {
    const page = await browser.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewport({ width: 1600, height: 900 });
    await page.evaluateOnNewDocument(id => {
      globalThis.__SP_ENTRY_FILM__ = 'off';
      localStorage.setItem('sp.ui-theme.v1', id);
      localStorage.setItem('sp.name', '界面检查');
      sessionStorage.setItem('sp.entered', '1');
    }, theme);
    await page.goto(srv.url, { waitUntil: 'networkidle0', timeout: 120000 });
    await page.waitForFunction(() => window.__spUI?.ready, { timeout: 120000 });
    await page.waitForSelector('.hub-stage', { timeout: 30000 });
    // The fullscreen offer is answered once per browser (ui/device.js), so only the first theme's page shows it.
    if (await page.waitForSelector('.fullscreen-prompt', { timeout: 5000 }).catch(() => null)) {
      await page.click('.fullscreen-prompt .btn--secondary');
      await page.waitForSelector('.fullscreen-prompt', { hidden: true });
    }
    assert.equal(await page.$('.oh-layer'), null);
    assert.equal(await page.$('.lobby-hub--official'), null);
    await new Promise(resolve => setTimeout(resolve, 1000));
    await page.screenshot({ path: `.cache/lobby-themes/${theme}-lobby.png` });
    await page.click('.hub-sim__mode--main');
    await page.waitForSelector('.proto');
    await page.keyboard.press('Escape');
    await page.click('.hub-plate--loadout');
    await page.waitForSelector('.lo-op__card', { timeout: 30000 });
    const card = await page.$eval('.lo-op__card', el => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height,
      image: getComputedStyle(el).backgroundImage }));
    assert.match(card.image, /img_char_chess_normal_bg/);
    assert.ok(Math.abs(card.width / card.height - 140 / 245) < .01);
    if (theme !== 'closure') {
      const backdrop = await page.$eval('.lo__bg', el => getComputedStyle(el).backgroundImage);
      assert.match(backdrop, /\/theme-library\/sprites\/outer\/bkg\.png/);
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
    for (const [width, height] of [[2560, 1440], [1600, 900], [1585, 675], [844, 390]]) {
      await page.setViewport({ width, height });
      const clipped = await page.$$eval('.lo-tgrid', grids => grids.flatMap(grid => [...grid.querySelectorAll('.lo-op__bonds')]).filter(el => {
        const r = el.getBoundingClientRect(), deck = el.closest('.lo-deck').getBoundingClientRect();
        return r.top < deck.top || r.bottom > deck.bottom - 12;
      }).length);
      assert.equal(clipped, 0, `alliance badges must fit both rows at ${width}x${height}`);
      await page.screenshot({ path: `.cache/lobby-themes/${theme}-deck-${width}.png` });
    }
    await page.setViewport({ width: 1600, height: 900 });
    await page.screenshot({ path: `.cache/lobby-themes/${theme}-loadout.png` });
    await page.click('.lo-op__pick');
    await page.waitForSelector('.lo-client-detail');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.lo', { hidden: true });
    await page.setViewport({ width: 844, height: 390 });
    await page.screenshot({ path: `.cache/lobby-themes/${theme}-mobile.png` });
    assert.deepEqual(errors, []);
    console.log(`${theme}: lobby, simulation entry, loadout card, detail, back and mobile passed`);
    await page.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
