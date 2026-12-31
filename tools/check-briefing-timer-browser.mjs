/* global document, getComputedStyle */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { getVersionData } from '../server/data.js';
import { makeMatch } from '../test/match/harness.js';

const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const values = getVersionData('act3autochess@V3_1');
const match = makeMatch({ data: values, humans: 2, mode: 'coop', seed: 7 }).start();
const pub = match.m.publicView(), priv = match.m.players.get('p_0').privateView();
assert.ok(pub.deadline > 0);
const single = makeMatch({ data: values, humans: 1, bots: 1, mode: 'coop', seed: 7 }).start();
assert.equal(single.m.publicView().deadline, 0, 'one human with an AI teammate stays untimed');
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--no-sandbox', '--edge-skip-compat-layer-relaunch'] });
fs.mkdirSync('.cache/briefing-timer', { recursive: true });
try {
  for (const theme of ['web', 'initial', 'closure']) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 900 });
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === srv.url + '/' ? r.respond({ status: 200, contentType: 'text/html',
      body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
    await page.goto(srv.url + '/');
    await page.evaluate(async ({ values, pub, priv, theme }) => {
      localStorage.setItem('sp.ui-theme.v1', theme);
      const { startUITheme } = await import('/js/ui/uiThemes.js');
      await startUITheme();
      const { data } = await import('/js/data.js');
      const assets = await (await fetch('/data/assets.json')).json();
      data.setContent({ id: 'briefing-timer-check', values: { ...values, assets } });
      const { store } = await import('/js/store.js');
      store.set({ me: { playerId: 'p_0' }, room: { mode: 'coop', inMatch: true },
        match: { public: { ...pub, deadline: Date.now() + 25000 }, private: priv }, connection: { status: 'online', ping: 2 } });
      const { h, render } = await import('/vendor/preact.module.js');
      const { BriefingScreen } = await import('/js/screens/briefing.js');
      document.body.innerHTML = '<div id="check"></div>';
      render(h(BriefingScreen), document.querySelector('#check'));
    }, { values, pub, priv, theme });
    await page.waitForSelector('.alliance-info-footer');
    if (theme !== 'closure') {
      const panelArt = await page.$eval('.alliance-opening', el => el.style.getPropertyValue('--solo-art-panel'));
      assert.match(panelArt, /\/theme-library\/sprites\/outer\/player_list_back\.png/);
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
    assert.equal(await page.$('.alliance-loadout'), null);
    for (const [width, height, scale = 1] of [[1600, 900], [1423, 871, .75], [844, 390], [667, 375, .75]]) {
      await page.setViewport({ width, height });
      await page.evaluate(scale => document.documentElement.style.setProperty('--sp-ui', scale), scale);
      await page.waitForFunction(() => [...document.querySelectorAll('.alliance-bonds .bglyph img')].some(img => img.naturalWidth > 0));
      const badges = await page.$$eval('.alliance-info .solo-bond__disc', discs => discs.map(disc => {
        const glyph = disc.querySelector('.bglyph');
        const targets = [glyph, glyph.querySelector('img') || glyph.firstElementChild];
        const d = disc.getBoundingClientRect();
        const marker = disc.querySelector('.solo-bond__ban');
        return { name: glyph.title, width: d.width, anchored: glyph.offsetParent === disc && (!marker || marker.offsetParent === disc), targets: targets.map(target => {
          const r = target.getBoundingClientRect();
          return { width: r.width, height: r.height, dx: r.left + r.width / 2 - d.left - d.width / 2, dy: r.top + r.height / 2 - d.top - d.height / 2 };
        }) };
      }));
      assert.ok(badges.length > 20, 'the rules should exercise a wrapped list of badges');
      const displaced = badges.filter(({ anchored, width, targets }) => !anchored || targets.some(r => Math.abs(r.dx) > 1 || Math.abs(r.dy) > 1
        || r.width <= 0 || r.height <= 0 || r.width > width + 1 || r.height > width + 1));
      assert.deepEqual(displaced, [], `${theme} ${width}×${height} at ${scale}: every bond glyph stays centered on its disc`);
      const timer = await page.$eval('[role="timer"]', el => {
        const r = el.getBoundingClientRect();
        return { width: r.width, height: r.height, right: r.right, top: r.top, display: getComputedStyle(el.parentElement).display,
          label: el.getAttribute('aria-label') };
      });
      console.log(theme, width, timer);
      await page.screenshot({ path: `.cache/briefing-timer/${theme}-${width}.png` });
      assert.ok(timer.width > 0 && timer.height > 0 && timer.right <= width && timer.top >= 0, 'timer must be visible in the viewport');
      assert.notEqual(timer.display, 'none');
    }
    const before = await page.$eval('[role="timer"]', el => el.getAttribute('aria-label'));
    await page.waitForFunction(label => document.querySelector('[role="timer"]')?.getAttribute('aria-label') !== label, {}, before);
    await page.evaluate(async () => {
      const { store } = await import('/js/store.js');
      store.set({ match: { ...store.get().match, public: { ...store.get().match.public, deadline: 0 } } });
    });
    await page.waitForSelector('[role="timer"]', { hidden: true });
    console.log(`${theme}: countdown ticks for multiple humans; no timer for one human; loadout entry removed`);
    await page.close();
  }
} finally {
  await browser.close();
  match.m.dispose();
  single.m.dispose();
  await srv.close();
}
