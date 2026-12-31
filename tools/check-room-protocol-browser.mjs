/* global document, window */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import WebSocket from 'ws';

const base = process.env.ROOM_CHECK_URL || 'http://127.0.0.1:3027';
const browser = await puppeteer.launch({ executablePath: process.env.BOSS_CHECK_BROWSER,
  headless: true, args: ['--no-sandbox'] });
const ws = new WebSocket(base.replace(/^http/, 'ws') + '/ws');
let rid = 0;
const pending = new Map();
const messages = [];
ws.on('message', raw => {
  const msg = JSON.parse(raw);
  messages.push(msg);
  if (pending.has(msg.rid)) { pending.get(msg.rid)(msg); pending.delete(msg.rid); }
});
const send = (t, args = {}) => new Promise(resolve => {
  pending.set(++rid, resolve);
  ws.send(JSON.stringify({ t, rid, ...args }));
});
try {
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const welcome = await send('hello', { name: '难度切换回归' });
  const version = 'act3autochess@V3_1';
  assert.ok(welcome.versions.some(v => v.id === version));
  assert.equal((await send('room.create', { mode: 'coop', difficulty: 'NORMAL', version })).t, 'ok');
  assert.equal((await send('room.setDifficulty', { difficulty: 'ABYSS' })).t, 'ok');
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base + '/' ? r.respond({ status: 200, contentType: 'text/html',
    body: fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
  await page.goto(base + '/');
  await page.exposeFunction('pickRoomDifficulty', async difficulty => {
    const result = await send('room.setDifficulty', { difficulty });
    assert.equal(result.t, 'ok');
    return difficulty;
  });
  const cases = [
    ['versions/act3autochess-v3_1/', 'coop', 'NORMAL', 4],
    ['versions/act1autochess/', 'coop', 'NORMAL', 3],
    ['', 'coop', 'NORMAL', 4],
    ['versions/act3autochess-v3_1/', 'solo', '1', 20],
  ];
  for (const [dir, mode, difficulty, count] of cases) {
    await page.evaluate(async ({ dir, mode, difficulty }) => {
      const { data } = await import('/js/data.js');
      const config = await (await fetch('/data/' + dir + 'config.json')).json();
      const assets = await (await fetch('/data/assets.json')).json();
      const { h, render } = await import('/vendor/preact.module.js');
      const { RoomProtocol } = await import('/js/screens/room.js');
      render(null, document.body);
      data.setContent({ id: 'room-picker-check', values: { config, assets } });
      render(h(RoomProtocol, { room: { mode, difficulty }, onClose() {},
        onPick: async d => { window.picked = await window.pickRoomDifficulty(d); } }), document.body);
    }, { dir, mode, difficulty });
    await page.waitForFunction(count => document.querySelectorAll('.rs-proto .pcard').length === count, {}, count);
    if (dir.startsWith('versions/act3') && mode === 'coop') {
      const labels = await page.$$eval('.pcard__name', es => es.map(e => e.textContent));
      assert.deepEqual(labels, ['标准模拟', '险境模拟', '绝境模拟', '终极模拟']);
      for (const [label, value] of [['绝境模拟', 'HARD'], ['终极模拟', 'ABYSS']]) {
        await page.evaluate(label => [...document.querySelectorAll('.pcard')].find(e => e.textContent.includes(label)).click(), label);
        await page.waitForFunction(label => document.querySelector('.pcard[aria-pressed="true"] .pcard__name')?.textContent === label, {}, label);
        await page.evaluate(() => document.querySelector('.rs-proto__ok').click());
        await page.waitForFunction(value => window.picked === value, {}, value);
      }
    }
  }
  assert.deepEqual(errors, []);
  const cs = welcome.versions.find(v => v.id === version).cs;
  assert.equal((await send('room.contentReady', { cs, ok: true })).t, 'ok');
  assert.equal((await send('room.start')).t, 'ok');
  const end = Date.now() + 10000;
  while (!messages.some(m => m.t === 'm.public' && m.phase === 'INFO_CHECK') && Date.now() < end) await new Promise(r => setTimeout(r, 50));
  const frame = messages.find(m => m.t === 'm.public' && m.phase === 'INFO_CHECK');
  assert.equal(frame?.modeId, 'mode_multi_abyss');
  assert.equal(frame.drawnDisabledBonds.length, 7);
  console.log('Passed: third-season HARD and ABYSS selections accepted; ABYSS starts INFO_CHECK with seven drawn bonds; earlier versions and 20 solo levels verified.');
} finally {
  if (ws.readyState === WebSocket.OPEN) await send('room.leave');
  ws.terminate();
  await browser.close();
}
