/* global document, window */
// Verify the actual Closure bond strip, effect stages and member interactions in a browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';

const server = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const base = server.url.replace(/\/$/, '');
const browser = await puppeteer.launch({ executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 1600, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', request => request.url() === base + '/' ? request.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : request.continue());
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    document.getElementById('boot')?.remove();
    document.documentElement.dataset.uiTheme = 'closure';
    document.documentElement.dataset.acTerminalTheme = 'ac_s_closur';
    const manifest = await (await fetch('/ui-themes/20261113/manifest.json')).json();
    await Promise.all([...manifest.profiles.closure.css, '/css/ui-themes-bridge.css'].map(href => new Promise(resolve => {
      const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href; link.onload = resolve; document.head.append(link);
    })));
    const { data } = await import('/js/data.js');
    await data.loadAll('chess', 'bonds', 'effects', 'assets', 'local', 'backups', 'config');
    const { html } = await import('/js/ui/components.js');
    const { render } = await import('/vendor/preact.module.js');
    const { useState } = await import('/vendor/hooks.module.js');
    const { BondStrip, BondPopup } = await import('/js/ui/bondStrip.js');
    window.bondCheckPick = null;
    window.bondCheckSet = null;
    function Fixture() {
      const [count, setCount] = useState(1);
      const [open, setOpen] = useState(null);
      window.bondCheckSet = setCount;
      const bond = data.lookup('bonds', 'steadShip');
      const entry = { bondId: 'steadShip', count, active: count >= 2, tier: Math.max(0, Math.min(bond.thresholds.length, count - 1)), layers: count >= 2 ? 1 : 0 };
      const members = bond.members.filter(id => !data.lookup('chess', id)?.isElite).slice(0, count);
      const priv = { board: members.map(id => ({ kind: 'chess', id, items: [] })), hand: [], temp: [] };
      const bonds = [entry, ...['deputShip', 'indomShip', 'victoriaShip', 'kjeragShip'].map(bondId => ({ bondId, count: 0, active: false, tier: 0, layers: 0 }))];
      return html`<div class="gm" style="width:100vw;height:100dvh;background:linear-gradient(35deg,#343b36,#636256);">
        <div class="gm__bonds">
          <div class="gm__bond-list"><${BondStrip} bonds=${bonds} openId=${open} onOpen=${id => setOpen(open === id ? null : id)} /></div></div>
        ${open ? html`<${BondPopup} bondId=${open} entry=${bonds.find(b => b.bondId === open)} priv=${priv} wide=${true} onClose=${() => setOpen(null)} onMember=${id => { window.bondCheckPick = id; }} />` : null}
      </div>`;
    }
    render(html`<${Fixture} />`, document.getElementById('app'));
  });
  await page.waitForSelector('.bslot[data-bond="steadShip"]');
  for (const width of [1600, 1000, 667]) {
    await page.setViewport({ width, height: Math.round(width * 9 / 16) });
    const center = await page.$eval('.gm__bond-list', node => { const r = node.getBoundingClientRect(); return (r.left + r.right) / 2; });
    assert.ok(Math.abs(center - width / 2) < 2, `Strip must be centred at ${width}px: ${center}`);
  }
  await page.setViewport({ width: 1600, height: 900 });
  await page.click('[data-bond="steadShip"] .bond');
  await page.waitForSelector('.bpop--wide');
  assert.ok(await page.evaluate(() => document.querySelector('.bpop').getBoundingClientRect().top > document.querySelector('.bond__name').getBoundingClientRect().bottom), 'Details must leave the strip clear');
  assert.equal(await page.$('.bpop__stage'), null);
  for (const count of [1, 2, 3, 2, 1]) {
    await page.evaluate(count => window.bondCheckSet(count), count);
    await page.waitForFunction(count => document.querySelector('.bpop__status')?.textContent.includes(`${count}/2`), {}, count);
    const state = await page.evaluate(() => ({ tier: document.querySelector('.bpop').dataset.tier, stage: document.querySelector('.bpop__stage')?.textContent, marks: document.querySelector('[data-bond="steadShip"] .cbond__rank')?.children.length || 0, onBoard: document.querySelectorAll('.bpop__member.is-on').length, width: document.querySelector('.bpop').getBoundingClientRect().width }));
    assert.equal(Number(state.tier), count - 1);
    assert.equal(state.marks, count - 1);
    assert.equal(state.onBoard, count);
    assert.ok(state.width >= 870 && state.width <= 890, JSON.stringify(state));
    assert.equal(Boolean(state.stage), count > 1);
    await page.screenshot({ path: `.cache/closure-bond-stage-${count - 1}.png` });
  }
  await page.click('.bpop__member');
  assert.ok(await page.evaluate(() => window.bondCheckPick));
  await page.click('.bpop__close');
  assert.equal(await page.$('.bpop'), null);
  assert.equal(await page.$('.bonds-toggle'), null);
  await page.evaluate(async () => {
    const { data } = await import('/js/data.js');
    const values = {};
    for (const name of ['chess', 'bonds', 'effects', 'config', 'backups']) values[name] = await (await fetch(`/data/versions/act3autochess-v3_1/${name}.json`)).json();
    data.setContent({ id: 'closure-bond-third-check', values });
    window.bondCheckSet(3);
  });
  await page.click('[data-bond="steadShip"] .bond');
  await page.waitForFunction(() => document.querySelector('.bpop')?.dataset.tier === '2');
  assert.equal(await page.$$eval('[data-bond="steadShip"] .cbond__rank i', nodes => nodes.length), 2);
  for (const width of [1600, 1000, 667]) {
    await page.setViewport({ width, height: Math.round(width * 9 / 16) });
    const bounds = await page.$eval('.bpop', node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom }; });
    assert.ok(bounds.left >= 0 && bounds.right <= width + 1 && bounds.bottom <= Math.round(width * 9 / 16) + 1, JSON.stringify(bounds));
    await page.screenshot({ path: `.cache/closure-bond-third-${width}.png` });
  }
  assert.deepEqual(errors, []);
  console.log('PASS: Closure strip/details fit at 1600/1000/667px; inactive → stage I → stage II → I → inactive; third-season effect stage; member highlights/click; close; no collapse button.');
} finally {
  await browser.close();
  await server.close();
}
