/* global window, document, getComputedStyle */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { getVersionData } from '../server/data.js';
import { makeMatch } from '../test/match/harness.js';

const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--no-sandbox', '--edge-skip-compat-layer-relaunch'] });
const values = getVersionData('act3autochess@V3_1');
fs.mkdirSync('.cache/strategy-detail', { recursive: true });
try {
  for (const theme of ['web', 'initial', 'closure']) {
    const match = makeMatch({ data: values, humans: 1, mode: 'coop', seed: 7 }).start();
    match.m.enterBandDraft();
    const page = await browser.newPage(), errors = [];
    try {
      page.on('pageerror', e => errors.push(e.message));
      await page.setViewport({ width: 1600, height: 900 });
      await page.setRequestInterception(true);
      page.on('request', r => r.url() === srv.url + '/' ? r.respond({ status: 200, contentType: 'text/html',
        body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
      await page.goto(srv.url + '/');
      await page.exposeFunction('strategyRequest', (type, args) => {
        const result = match.m.handle('p_0', { t: type, ...args });
        assert.equal(result.ok, true);
        return {};
      });
      await page.evaluate(async ({ values, pub, priv, theme }) => {
        localStorage.setItem('sp.ui-theme.v1', theme);
        const { startUITheme } = await import('/js/ui/uiThemes.js');
        await startUITheme();
        const { data } = await import('/js/data.js');
        const assets = await (await fetch('/data/assets.json')).json();
        data.setContent({ id: 'strategy-detail-check', values: { ...values, assets } });
        const { store } = await import('/js/store.js');
        store.set({ me: { playerId: 'p_0' }, room: { mode: 'coop', inMatch: true }, match: { public: pub, private: priv }, connection: { status: 'online', ping: 2 } });
        const { net } = await import('/js/net.js');
        net.request = (type, args) => window.strategyRequest(type, args);
        const { h, render } = await import('/vendor/preact.module.js');
        const { BandDraftScreen } = await import('/js/screens/bandDraft.js');
        document.body.innerHTML = '<div id="check"></div>';
        render(h(BandDraftScreen), document.querySelector('#check'));
      }, { values, pub: match.m.publicView(), priv: match.m.players.get('p_0').privateView(), theme });
      await page.waitForSelector('[data-band="band_amiya"]');
      await new Promise(resolve => setTimeout(resolve, 3000));
      const card = '[data-band="band_amiya"]';
      await page.click(card);
      await page.waitForSelector('.has-band-detail .draft-detail', { visible: true });
      await new Promise(resolve => setTimeout(resolve, 350));
      console.log(theme, await page.$eval('.draft-detail', el => ({ rect: el.getBoundingClientRect().toJSON(), column: getComputedStyle(el).gridColumn,
        columns: getComputedStyle(el.parentElement).gridTemplateColumns })));
      await page.screenshot({ path: `.cache/strategy-detail/${theme}-opened.png` });
      const visible = () => page.$eval('.draft-detail', el => {
        const r = el.getBoundingClientRect();
        return r.width > 200 && r.right <= window.innerWidth && r.left >= 0 && r.height > 0;
      });
      assert.ok(await visible(), 'detail must stay inside the viewport');
      await page.click(card);
      await page.waitForSelector('.draft-detail', { hidden: true });
      await page.click(card);
      await page.waitForSelector('.has-band-detail');
      const other = await page.$eval('[data-band]:not([data-band="band_amiya"])', el => el.dataset.band);
      await page.click(`[data-band="${other}"]`);
      assert.equal(await page.$eval('.is-selected', el => el.dataset.band), other);
      await page.click(card);
      const confirm = '.draft-detail__btns .btn--primary';
      await page.$eval(confirm, el => el.scrollIntoView({ block: 'nearest' }));
      await page.screenshot({ path: `.cache/strategy-detail/${theme}-desktop.png` });
      for (const [width, height] of [[844, 390], [667, 375]]) {
        await page.setViewport({ width, height });
        assert.ok(await visible());
        await page.$eval(confirm, el => el.scrollIntoView({ block: 'nearest' }));
        await page.screenshot({ path: `.cache/strategy-detail/${theme}-${width}.png` });
      }
      await page.setViewport({ width: 1600, height: 900 });
      await page.click(confirm);
      await page.waitForFunction(() => document.querySelector('.draft-detail__btns .btn--primary')?.disabled === false);
      assert.equal(match.m.players.get('p_0').bandId, 'band_amiya');
      assert.deepEqual(errors, []);
      console.log(`${theme}: open, collapse, switch, responsive detail and server confirmation passed`);
    } finally {
      await page.close();
      match.m.dispose();
    }
  }
} finally {
  await browser.close();
  await srv.close();
}
