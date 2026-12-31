/* global document, requestAnimationFrame */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { getVersionData } from '../server/data.js';

const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-sandbox', '--edge-skip-compat-layer-relaunch'] });
const out = '.cache/match-detail';
fs.mkdirSync(out, { recursive: true });
try {
  for (const [width, height] of [[1600, 900], [844, 390]]) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewport({ width, height });
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === srv.url + '/' ? r.respond({ status: 200, contentType: 'text/html',
      body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
    await page.goto(srv.url);
    await page.evaluate(async values => {
      document.documentElement.dataset.uiTheme = 'closure';
      document.documentElement.dataset.acTerminalTheme = 'ac_s_closur';
      const manifest = await (await fetch('/ui-themes/20261113/manifest.json')).json();
      await Promise.all([...manifest.profiles.closure.css, '/css/ui-themes-bridge.css'].map(href => new Promise((resolve, reject) => {
        const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href;
        link.onload = resolve; link.onerror = reject; document.head.append(link);
      })));
      const { data } = await import('/js/data.js');
      data.setContent({ id: 'match-detail-check', values: { ...values, assets: await (await fetch('/data/assets.json')).json(), local: await (await fetch('/data/local-assets.json')).json() } });
      const { store } = await import('/js/store.js');
      store.set({ me: { playerId: 'one' } });
      document.body.innerHTML = '<div id="check" class="gm"></div>';
    }, getVersionData('act3autochess@V3_1'));
    for (const charId of ['char_328_cammou', 'char_4041_chnut', 'char_484_robrta', 'char_4066_highmo']) {
      const sources = await page.evaluate(async charId => {
        const { data } = await import('/js/data.js');
        const { skinsStore } = await import('/js/ui/skins.js');
        const { h, render } = await import('/vendor/preact.module.js');
        const { DetailPanel } = await import('/js/ui/detailPanel.js');
        const chess = data.list('chess').find(c => c.charId === charId && !c.isGolden);
        if (!chess) throw new Error('Missing operator ' + charId);
        skinsStore.set({ portraits: {}, entries: {} });
        const show = ownerId => render(h(DetailPanel, { detail: { type: 'chess', chess, ownerId }, onClose() {} }), document.querySelector('#check'));
        const settled = async () => {
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const img = document.querySelector('.dhead__art img');
          await img.decode();
          return img.getAttribute('src');
        };
        show('one');
        const original = await settled();
        // A change while the panel is open must update its image without reopening the panel.
        skinsStore.set({ portraits: { [chess.chessId]: 'e2' } });
        const elite = await settled();
        show('two');
        const foreign = await settled();
        show('one');
        await settled();
        return { original, elite, foreign, expected: data.get('assets').chars[charId] };
      }, charId);
      assert.equal(sources.original, sources.expected.portrait);
      assert.equal(sources.elite, sources.expected.portraitE2 || sources.expected.portrait);
      assert.equal(sources.foreign, sources.expected.portrait, 'a teammate does not inherit local E2 portrait');
      await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity));
      if (charId === 'char_328_cammou') {
        await page.evaluate(async () => {
          const { skinsStore } = await import('/js/ui/skins.js');
          skinsStore.set({ portraits: {} });
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          await document.querySelector('.dhead__art img').decode();
        });
        const transparent = await page.$eval('.dhead__art img', img => {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
          const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
          const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let count = 0;
          for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 10) count++;
          return count;
        });
        assert.ok(transparent > 100, 'detail uses the repaired transparent portrait');
        await page.screenshot({ path: `${out}/cammou-${width}.png` });
      }
    }
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}x${height}: four operators, normal/E2 portraits, live update, owner isolation, repaired alpha`);
    await page.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
