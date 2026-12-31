/* global window, document */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import WebSocket from 'ws';
const base = 'http://127.0.0.1:3027';
const fast = process.env.SOLO_ENTRY_KIND !== 'regular';
const browser = await puppeteer.launch({ executablePath: process.env.BOSS_CHECK_BROWSER, headless: true, args: ['--no-sandbox'] });
const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
let rid = 0, room = null, pub = null, priv = null;
const pending = new Map();
ws.on('message', raw => { const m = JSON.parse(raw); if (m.t === 'room.state') room = m; if (m.t === 'm.public') pub = m; if (m.t === 'm.private') priv = m; pending.get(m.rid)?.(m); });
const send = (t, args = {}) => new Promise((resolve, reject) => {
  const id = ++rid, timer = setTimeout(() => reject(Error(t)), 15000);
  pending.set(id, m => { clearTimeout(timer); pending.delete(id); resolve(m); });
  ws.send(JSON.stringify({ t, rid: id, ...args }));
});
try {
  await new Promise(resolve => ws.once('open', resolve));
  const welcome = await send('hello', { name: '单人入口检查' });
  const v = welcome.versions.find(v => v.id === 'act3autochess@V3_1');
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1584, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base + '/' ? r.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
  await page.goto(base);
  await page.exposeFunction('entryRequest', async (t, args) => {
    const result = await send(t, args);
    await new Promise(resolve => setTimeout(resolve, 200));
    return { result, room, pub, priv };
  });
  await page.evaluate(async ({ welcome, v }) => {
    const { data } = await import('/js/data.js');
    const { loadVersionSet, contentSet } = await import('/js/content.js');
    const loaded = await loadVersionSet(v.cs, v.id);
    data.setContent({ ...loaded, id: v.cs });
    contentSet.set({ cs: v.cs, kind: 'version', version: v.id, status: 'ready' });
    const { store, useStore, selectRoute, savePref } = await import('/js/store.js');
    savePref('lobby.simGroup', 'solo');
    store.set({ session: { entered: true }, versions: welcome.versions, lobbyVersion: v.id, me: { playerId: welcome.playerId }, room: null, connection: { status: 'online', ping: 12 } });
    const { net } = await import('/js/net.js');
    net.request = async (t, args) => {
      const r = await window.entryRequest(t, args);
      if (t === 'room.create') contentSet.set({ cs: r.room.content.cs, kind: 'version', version: v.id, status: 'ready' });
      store.set({ room: r.room, match: { ...store.get().match, public: r.pub, private: r.priv } });
      if (r.result.t !== 'ok') throw Error(r.result.code);
      return r.result;
    };
    const { h, render } = await import('/vendor/preact.module.js');
    const { LobbyScreen } = await import('/js/screens/lobby.js');
    const { GameScreen } = await import('/js/screens/game.js');
    window.entryRoutes = [];
    function App() { const route = useStore(selectRoute); window.entryRoutes.push(route); return h(route === 'game' ? GameScreen : LobbyScreen); }
    document.body.innerHTML = '<div id="entry-test"></div>';
    render(h(App), document.querySelector('#entry-test'));
  }, { welcome, v });
  await page.waitForSelector('.hub-sim__mode');
  await page.click(fast ? '.hub-sim__mode' : '.hub-sim__mode--main');
  await page.waitForSelector(fast ? '.proto--fast' : '.proto--levels');
  await new Promise(resolve => setTimeout(resolve, 1000));
  assert.equal(room, null, 'opening the fast picker creates no room');
  await page.screenshot({ path: '.cache/solo-fast-picker.png' });
  await page.click('.proto-start');
  await new Promise(resolve => setTimeout(resolve, 1500));
  try { await page.waitForSelector('[data-solo-group]', { timeout: 25000 }); }
  catch (error) { console.log({ room, pub, errors, body: await page.evaluate(() => document.body.innerText.slice(-1400)) }); throw error; }
  assert.equal(pub.phase, 'INFO_CHECK');
  assert.equal(await page.evaluate(() => window.entryRoutes.includes('room')), false);
  assert.deepEqual(errors, []);
  console.log('PASS: lobby → ' + (fast ? 'fast picker' : 'difficulty picker') + ' → INFO_CHECK; room never rendered');
} finally {
  if (ws.readyState === WebSocket.OPEN) await send('room.leave');
  ws.terminate(); await browser.close();
}
