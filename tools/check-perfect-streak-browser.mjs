/* global window, document */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { getVersionData } from '../server/data.js';
import { makeMatch } from '../test/match/harness.js';

const base = process.env.BATTLE_CHECK_URL || 'http://127.0.0.1:3037';
const values = getVersionData('act3autochess@V3_1');
const harness = makeMatch({ data: values, humans: 2, mode: 'coop', difficulty: 'NORMAL', seed: 7 }).start();
harness.m.enterBandDraft();
for (const pid of harness.m.draft.order.slice()) {
  const id = harness.m.gd.bandIds().find(id => !harness.m.bandTaken(id, pid));
  assert.equal(harness.m.handle(pid, { t: 'g.band', bandId: id }).ok, true);
}
for (const p of harness.m.order) harness.m.handle(p.playerId, { t: 'g.allianceDiyReady' });
harness.runToPhase('PREP');
harness.setStage('act3autochess_m01');
const frame = () => ({ pub: { ...harness.m.publicView(), deadline: Date.now() + 55000 }, priv: harness.m.players.get('p_0').privateView() });
const browser = await puppeteer.launch({ executablePath: process.env.BOSS_CHECK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage(), errors = [];
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1600, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base + '/' ? r.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
  await page.goto(base + '/');
  await page.exposeFunction('battleRequest', (type, args) => {
    const result = harness.m.handle('p_0', { t: type, ...args });
    return { result, ...frame() };
  });
  await page.evaluate(async ({ values, state }) => {
    const { data } = await import('/js/data.js');
    const assets = await (await fetch('/data/assets.json')).json();
    data.setContent({ id: 'battle-reference-check', values: { ...values, assets } });
    const { store } = await import('/js/store.js');
    store.set({ me: { playerId: 'p_0' }, room: { mode: 'coop', version: 'act3autochess@V3_1', inMatch: true }, match: { public: state.pub, private: state.priv }, connection: { status: 'online', ping: 50 } });
    const { net } = await import('/js/net.js');
    net.request = async (type, args) => {
      const response = await window.battleRequest(type, args);
      if (response.result?.error) throw new Error(response.result.error);
      if (['g.freeze', 'g.refresh', 'g.ready', 'g.buy'].includes(type)) store.set({ match: { ...store.get().match, public: response.pub, private: response.priv } });
      return {};
    };
    const { h, render } = await import('/vendor/preact.module.js');
    const { GameScreen } = await import('/js/screens/game.js');
    document.body.innerHTML = '<div id="battle-test"></div>';
    const { DialogHost } = await import('/js/ui/components.js');
    render(h('div', null, h(GameScreen), h(DialogHost)), document.querySelector('#battle-test'));
  }, { values, state: frame() });
  await page.waitForFunction(() => window.__SP_VIEW__?.raw?.debug?.board3d?.official, { timeout: 45000 });
  await new Promise(r => setTimeout(r, 1200));
  await page.evaluate(async () => {
    const { store } = await import('/js/store.js');
    const state = store.get();
    store.set({ match: { ...state.match, public: { ...state.match.public, players: state.match.public.players.map((p, i) => ({ ...p, perfectStreak: i ? 0 : 7 })) } } });
  });
  await page.waitForSelector('.team__streak');
  for (const [width, height] of [[1600, 900], [844, 475], [390, 844]]) {
    await page.setViewport({ width, height });
    await new Promise(r => setTimeout(r, 250));
    const badge = await page.evaluate(async () => {
      const el = document.querySelector('.team__streak');
      await el.querySelector('img').decode();
      const star = el.getBoundingClientRect();
      const avatar = el.parentElement.querySelector('.pavatar').getBoundingClientRect();
      const strip = document.querySelector('.team').getBoundingClientRect();
      return { text: el.textContent.trim(), label: el.getAttribute('aria-label'), loaded: el.querySelector('img').naturalWidth > 0,
        visible: star.top >= strip.top && star.right <= strip.right, above: star.top < avatar.top,
        right: star.right > avatar.right, outsideButton: !el.closest('button'),
        clicksThrough: window.getComputedStyle(el).pointerEvents === 'none', count: document.querySelectorAll('.team__streak').length };
    });
    assert.deepEqual(badge, { text: '7', label: '连续完美通关 7 回合', loaded: true, visible: true, above: true, right: true,
      outsideButton: true, clicksThrough: true, count: 1 });
    await page.screenshot({ path: `.tmp-build/perfect-streak-${width}.png` });
  }
  for (const n of [4, 5, 14, 0, 1]) {
    await page.evaluate(async n => {
      const { store } = await import('/js/store.js');
      const state = store.get();
      store.set({ match: { ...state.match, public: { ...state.match.public, players: state.match.public.players.map((p, i) => i ? p : { ...p, perfectStreak: n }) } } });
    }, n);
    await page.waitForFunction(n => n ? document.querySelector('.team__streak b')?.textContent === String(n) : !document.querySelector('.team__streak'), {}, n);
    if (n) {
      const art = await page.$eval('.team__streak-plate', async plate => {
        const image = plate.querySelector('img');
        await image.decode();
        return { src: image.src, clip: window.getComputedStyle(plate).clipPath,
          color: window.getComputedStyle(plate.parentElement.querySelector('b')).color };
      });
      assert.ok(art.src.endsWith(`/win_streak_${n < 5 ? 1 : 2}_base.png`));
      assert.equal(art.clip, 'none');
      assert.equal(art.color, n < 5 ? 'rgb(25, 21, 11)' : 'rgb(251, 154, 51)');
    }
  }
  for (const [theme, count, plates, stars] of [['closure', 3, 1, 0], ['closure', 13, 2, 2], ['ursus', 7, 1, 0]]) {
    await page.evaluate(async ({ theme, count }) => {
      document.documentElement.dataset.uiTheme = theme;
      const { store } = await import('/js/store.js');
      const state = store.get();
      store.set({ match: { ...state.match, public: { ...state.match.public, players: state.match.public.players.map((p, i) => i ? p : { ...p, perfectStreak: count }) } } });
    }, { theme, count });
    await page.waitForFunction(n => document.querySelector('.team__streak b')?.textContent === String(n), {}, count);
    const badge = await page.$eval('.team__streak', async (el) => {
      await Promise.all([...el.querySelectorAll('img')].map(img => img.decode()));
      return {
        plates: el.querySelectorAll('.team__streak-plate').length,
        stars: el.querySelectorAll('.team__streak-star').length,
        sparks: el.querySelectorAll('.team__streak-sparks i').length,
        sparkShape: window.getComputedStyle(el.querySelector('.team__streak-sparks i')).clipPath.split(',').length,
        glow: window.getComputedStyle(el, '::before').animationName,
        closure: el.classList.contains('team__streak--closure'),
        fallback: !!el.querySelector('.team__streak-fallback'),
      };
    });
    assert.deepEqual(badge, { plates, stars, sparks: count >= 5 ? 4 : 3, sparkShape: theme === 'closure' ? 4 : 3,
      glow: 'team-streak-glow', closure: theme === 'closure', fallback: false });
  }
  const rise = await page.$eval('.team__streak-sparks i', (particle) => {
    const [animation] = particle.getAnimations();
    animation.pause();
    animation.currentTime = 300;
    const start = particle.getBoundingClientRect().top;
    animation.currentTime = 550;
    const end = particle.getBoundingClientRect().top;
    animation.play();
    return start - end;
  });
  assert.ok(rise > 0, 'particles rise as the animation advances');
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.waitForFunction(() => {
    const badge = document.querySelector('.team__streak');
    return window.getComputedStyle(badge, '::before').animationName === 'none'
      && window.getComputedStyle(badge.querySelector('.team__streak-sparks')).display === 'none'
      && badge.querySelector('b').textContent === '7';
  });
  assert.deepEqual(errors, []);
  console.log('PASS: 3 viewports, click-through, themed glow and rising particles, and reduced motion');
} finally { await browser.close(); harness.m.dispose(); }
