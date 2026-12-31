/* global document, window */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';

const server = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
let browser;
try {
  browser = await puppeteer.launch({ executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const base = server.url.replace(/\/$/, '');
  await page.setViewport({ width: 1600, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', request => request.url() === base + '/' ? request.respond({ status: 200, contentType: 'text/html',
    body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : request.continue());
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  const ids = await page.evaluate(async () => {
    document.getElementById('boot')?.remove();
    document.documentElement.dataset.uiTheme = 'closure';
    document.documentElement.dataset.acTerminalTheme = 'ac_s_closur';
    const manifest = await (await fetch('/ui-themes/20261113/manifest.json')).json();
    await Promise.all([...manifest.profiles.closure.css, '/css/ui-themes-bridge.css'].map(href => new Promise(resolve => {
      const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href; link.onload = resolve; document.head.append(link);
    })));
    const { data } = await import('/js/data.js');
    await data.loadAll('assets', 'local');
    const values = {};
    for (const name of ['chess', 'bonds', 'effects', 'config', 'backups']) {
      values[name] = await (await fetch(`/data/versions/act3autochess-v3_1/${name}.json`)).json();
    }
    data.setContent({ id: 'third-bond-descriptions-check', values });
    const { html } = await import('/js/ui/components.js');
    const { render } = await import('/vendor/preact.module.js');
    const { BondPopup } = await import('/js/ui/bondStrip.js');
    const { withLiveLayers } = await import('/js/ui/watchBonds.js');
    const { formatBondEffect, richTextPlain } = await import('/js/ui/richText.js');
    window.checkBondDescription = (id, layers) => {
      const b = values.bonds[id];
      const entry = withLiveLayers([{ bondId: id, active: true, count: 6, tier: 2, layers: 0 }], { [id]: layers })[0];
      render(html`<${BondPopup} bondId=${id} entry=${entry} priv=${{ board: [], hand: [], bonds: [entry] }} wide=${true} />`, document.getElementById('app'));
      return richTextPlain(formatBondEffect(b, layers));
    };
    return Object.keys(values.bonds);
  });
  const clean = s => s.replace(/\s+/g, '');
  let checked = 0;
  for (const id of ids) for (const layers of [0, 20, 100, 999]) {
    const expected = await page.evaluate((id, layers) => window.checkBondDescription(id, layers), id, layers);
    await page.waitForFunction((expected) => document.querySelector('.bpop__sec--now .bpop__desc')?.textContent.replace(/\s+/g, '') === expected, {}, clean(expected));
    const text = await page.$eval('.bpop__sec--now .bpop__desc', node => node.textContent);
    assert.equal(clean(text), clean(expected), `${id}@${layers}`);
    assert.ok(!/\{\d+(?::[^}]*)?\}|NaN|undefined/.test(text), `${id}@${layers}`);
    checked++;
  }
  assert.deepEqual(errors, []);
  for (const layers of [0, 20]) {
    await page.evaluate(layers => window.checkBondDescription('yanShip', layers), layers);
    await page.waitForFunction(layers => document.querySelector('.bpop__sec--now .bpop__desc')?.textContent.includes(layers === 0 ? '+23%' : '+41%'), {}, layers);
    await page.screenshot({ path: `.cache/third-bond-description-${layers}.png` });
  }
  console.log(`Verified ${checked} rendered descriptions across ${ids.length} bonds; live Yan ATK 23% → 41%; no page errors.`);
} finally {
  if (browser) await browser.close();
  await server.close();
}
