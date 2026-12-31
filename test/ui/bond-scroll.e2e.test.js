import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHROME, hasChrome } from '../e2e/client.mjs';

async function assertHalfDisc(page, selector, discIndex) {
  const offset = await page.$eval(selector, (el, i) => {
    const disc = el.querySelectorAll('.bond__disc')[i].getBoundingClientRect();
    return el.getBoundingClientRect().right - (disc.left + disc.width / 2);
  }, discIndex);
  assert.ok(Math.abs(offset) < 2, `${selector} should end halfway through disc ${discIndex + 1}: ${offset}px`);
}

async function swipe(page, selector, touch, distance = 90) {
  const { x, y } = await page.$eval(selector, el => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  if (touch) await page.touchscreen.touchStart(x, y);
  else {
    await page.mouse.move(x, y);
    await page.mouse.down();
  }
  for (let i = 1; i <= 6; i++) {
    const nextX = Math.round(x - distance * i / 6);
    if (touch) await page.touchscreen.touchMove(nextX, y);
    else await page.mouse.move(nextX, y);
  }
  if (touch) await page.touchscreen.touchEnd();
  else await page.mouse.up();
}

test('all bonds remain reachable by drag, wheel, keyboard and native scrolling', { skip: process.env.SP_E2E !== '1' || !hasChrome(), timeout: 90000 }, async () => {
  const { startServer } = await import('../../server/index.js');
  const puppeteer = (await import('puppeteer-core')).default;
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, stateFile: 'off', clientBuild: false });
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
  try {
    for (const [width, height, touch, theme] of [[1920, 1080, false, 'web'], [844, 390, true, 'web'], [1600, 900, false, 'closure']]) {
      const page = await browser.newPage();
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.evaluateOnNewDocument(() => {
        globalThis.__bondResizeErrors = [];
        // Native observer delivery errors reach window.error, rather than Puppeteer's pageerror event.
        addEventListener('error', e => { if (e.message.includes('ResizeObserver')) globalThis.__bondResizeErrors.push(e.message); });
      });
      await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
      await page.goto(srv.url + '/dev/game-mock.html?shot=1&render=fallback&phase=PREP');
      await page.waitForSelector('.bstrip .bond');
      if (theme === 'closure') {
        await page.evaluate(async () => {
          document.documentElement.dataset.uiTheme = 'closure';
          const { startUITheme } = await import('/js/ui/uiThemes.js');
          await startUITheme();
        });
      }
      const count = await page.evaluate(async () => {
        const { data } = await import('/js/data.js');
        const mock = globalThis.__MOCK__, state = mock.store.get();
        const bonds = data.list('bonds').map((b, i) => ({ bondId: b.bondId, count: 1, tier: 0, active: false, layers: i }));
        const players = state.match.public.players.map((p, i) => ({
          ...p, bonds: (i === 0 ? bonds : bonds.slice(0, 6)).map(b => ({ ...b, active: true, tier: 1 })),
        }));
        mock.store.set({ match: { public: { ...state.match.public, players }, private: { ...state.match.private, bonds } } });
        return bonds.length;
      });
      await page.waitForFunction(n => document.querySelectorAll('.bslot').length === n, {}, count);
      const bounds = await page.$eval('.bstrip', el => ({ width: el.clientWidth, all: el.scrollWidth }));
      assert.ok(bounds.all > bounds.width);
      if (!touch) await assertHalfDisc(page, '.bstrip', 7);
      // Overflow enables dragging, but an ordinary click must still reach the bond button.
      const first = '.bslot:first-of-type .bond';
      const press = selector => touch ? page.tap(selector) : page.click(selector);
      await press(first);
      await page.waitForSelector('.bpop', { timeout: 3000 });
      await press(first);
      await page.waitForSelector('.bpop', { hidden: true, timeout: 3000 });
      // 滑动 (2026-10-29): drag the strip with the mouse — the arrows are gone, the edge fade says which way it continues
      await page.waitForFunction(() => document.querySelector('.bstrip-scroll.is-right') !== null);
      await swipe(page, '.bstrip', touch);
      await page.waitForFunction(() => document.querySelector('.bstrip').scrollLeft > 0);
      assert.equal(await page.$('.bpop'), null, `${touch ? 'Touch' : 'Mouse'} dragging does not open a bond`);
      await page.$eval('.bstrip', el => { el.scrollLeft = el.scrollWidth; });
      await page.waitForFunction(() => document.querySelector('.bstrip-scroll.is-right') === null);
      const last = '.bslot:last-child .bond';
      await press(last);
      await page.waitForSelector('.bpop');
      await press(last);
      await page.waitForSelector('.bpop', { hidden: true, timeout: 3000 });
      // Reset native scroll separately; only ArrowRight below is a keyboard assertion.
      await page.$eval('.bstrip', el => { el.scrollLeft = 0; });
      await page.waitForFunction(() => document.querySelector('.bstrip-scroll.is-left') === null);
      await page.focus('.bstrip');
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.querySelector('.bstrip').scrollLeft > 0);
      await press('.team__btn');
      const overview = '.team-overview__bonds';
      await page.waitForSelector(overview);
      await assertHalfDisc(page, overview, 6);
      assert.equal(await page.$$eval(overview, rows => rows[1].scrollWidth - rows[1].clientWidth), 0);
      await swipe(page, overview, touch);
      await page.waitForFunction(sel => document.querySelector(sel).scrollLeft > 0, {}, overview);
      assert.equal(await page.$$eval(overview, rows => rows[1].scrollLeft), 0, 'each player row scrolls independently');
      await swipe(page, overview, touch, -180);
      await page.waitForFunction(sel => document.querySelector(sel).scrollLeft === 0, {}, overview);
      if (!touch) {
        await page.hover(overview);
        await page.mouse.wheel({ deltaY: 100 });
        await page.waitForFunction(sel => document.querySelector(sel).scrollLeft > 0, {}, overview);
      }
      const frozen = await page.evaluate(async () => {
        const { data } = await import('/js/data.js');
        const { render } = await import('/vendor/preact.module.js');
        const { html } = await import('/js/ui/components.js');
        const { BondStrip } = await import('/js/ui/bondStrip.js');
        const host = document.createElement('div'); host.id = 'frozen-bonds';
        host.className = 'gm__bonds'; host.style.width = '300px'; document.body.appendChild(host);
        const bonds = data.list('bonds').map(b => ({ bondId: b.bondId, count: 1, tier: 0, layers: 0 }));
        const NativeObserver = globalThis.ResizeObserver;
        let created = 0, disconnected = 0;
        globalThis.ResizeObserver = class extends NativeObserver {
          constructor(callback) { super(callback); created++; }
          disconnect() { disconnected++; super.disconnect(); }
        };
        try {
          const draw = async entries => {
            render(html`<div class="gm__bond-list"><${BondStrip} bonds=${entries} layersDisabled=${true} onOpen=${() => {}} /></div>`, host);
            await new Promise(r => setTimeout(r, 100));
          };
          await draw(bonds);
          const initial = created;
          await draw(bonds.map(b => ({ ...b, layers: b.layers + 1 })));
          const afterUpdate = { created, disconnected };
          const strip = host.querySelector('.bstrip');
          const result = { all: strip.querySelectorAll('.bslot').length, width: strip.clientWidth, scroll: strip.scrollWidth,
            initial, afterUpdate };
          render(null, host);
          return { ...result, afterUnmount: disconnected };
        } finally {
          globalThis.ResizeObserver = NativeObserver;
          render(null, host); host.remove();
        }
      });
      assert.equal(frozen.all, count); assert.ok(frozen.width <= 300 && frozen.scroll > frozen.width);
      assert.equal(frozen.initial, 1);
      assert.deepEqual(frozen.afterUpdate, { created: 1, disconnected: 0 }, 'layer updates reuse the observer');
      assert.equal(frozen.afterUnmount, 1, 'unmount disconnects the observer');
      assert.deepEqual(await page.evaluate(() => globalThis.__bondResizeErrors), [], 'resizing the strip must not loop during observer delivery');
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); await srv.close(); }
});
