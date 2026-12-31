/* global document */
// Render the actual third-season loadout, including a previously selected hidden operator.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';

const server = await startServer({ port:0, host:'127.0.0.1', workers:0, stateFile:'off', quiet:true, clientBuild:false });
const browser = await puppeteer.launch({ executablePath:process.env.BOSS_CHECK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless:true });
try {
  for (const view of ['deck', 'list']) {
    const page = await browser.newPage();
    await page.setViewport({ width:1600, height:900 });
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === server.url.replace(/\/$/, '') + '/' ? r.respond({ status:200, contentType:'text/html',
      body:fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
    await page.goto(server.url, { waitUntil:'domcontentloaded' });
    await page.evaluate(async view => {
      document.getElementById('boot')?.remove();
      document.documentElement.dataset.uiTheme = 'web';
      const { data } = await import('/js/data.js');
      await data.loadAll('chess', 'bonds', 'assets', 'local', 'backups', 'garrisons', 'effects');
      const values = {};
      for (const name of ['chess', 'bonds', 'backups', 'garrisons', 'effects', 'config']) {
        values[name] = await (await fetch(`/data/versions/act3autochess-v3_1/${name}.json`)).json();
      }
      data.setContent({ id:'hidden-loadout-third', values });
      const { savePref } = await import('/js/store.js');
      savePref('loadout.view.client-v1', view);
      const { LoadoutHost, openLoadout } = await import('/js/screens/loadout.js');
      const { h, render } = await import('/vendor/preact.module.js');
      render(h(LoadoutHost), document.getElementById('app'));
      openLoadout('lobby', 'chess_char_3_23_a', 'loadout');
    }, view);
    await page.waitForSelector('[data-chess]');
    const visible = await page.$$eval('[data-chess]', nodes => nodes.map(node => node.dataset.chess));
    assert.ok(visible.length > 20, 'ordinary operators still render');
    assert.ok(!visible.includes('chess_char_3_23_a'), 'Alliance Supporter must not render');
    assert.ok(!visible.includes('chess_char_5_22_a'), 'Rage Ironhide must not render');
    assert.equal(await page.evaluate(() => document.body.textContent.includes('盟约·辅助干员')), false);
    await page.screenshot({ path:`.cache/hidden-loadout-${view}.png` });
    console.log(`PASS third-season ${view}: ordinary operators rendered, grant-only operators absent, stale selection excluded`);
    await page.close();
  }
} finally { await browser.close(); await server.close(); }
