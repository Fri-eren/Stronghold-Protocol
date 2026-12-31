// Issue #142: the real match HUD in the mock harness, using the DOM field so optional art / WebGL is not required.
// SP_E2E=1 CHROME_PATH=/path/to/chrome node --test test/ui/bond-collapse.e2e.test.js
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ENABLED = process.env.SP_E2E === '1' && existsSync(CHROME);
const OUT = fileURLToPath(new URL('../e2e/out/', import.meta.url));

describe('bond strip without placeholder or collapse controls', { skip: !ENABLED && 'set SP_E2E=1 and CHROME_PATH to run' }, () => {
  let srv, browser;
  before(async () => {
    const { startServer } = await import('../../server/index.js');
    const puppeteer = (await import('puppeteer-core')).default;
    srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
    mkdirSync(OUT, { recursive: true });
  });
  after(async () => { await browser?.close(); await srv?.close(); });

  for (const [width, height, touch] of [[1920, 1080, false], [640, 360, true]]) {
    test(`bond details and empty field input at ${width}×${height}`, async () => {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const activate = (selector) => touch ? page.tap(selector) : page.click(selector);
      try {
        await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
        await page.goto(`${srv.url}/dev/game-mock.html?shot=1&render=fallback&phase=PREP`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.ff-piece');
        await page.waitForSelector('.bslot .bond');
        assert.equal(await page.$('.bonds-toggle'), null);
        const covered = await page.$eval('.bslot .bond', el => {
          const r = el.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        });
        await activate('.bslot .bond');
        await page.waitForSelector('.bpop');
        await activate('.bpop__close');
        await page.waitForSelector('.bpop', { hidden: true });
        await page.evaluate(() => globalThis.__MOCK__.mutate(s => { s.priv.board = []; s.priv.hand.fill(null); }));
        await page.waitForSelector('.bslot', { hidden: true });
        assert.equal(await page.$('.bstrip--empty'), null);
        assert.equal(await page.$('.bonds-toggle'), null);
        assert.ok(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.gm__field'), covered), 'empty bond area lets input reach the field');
        await page.screenshot({ path: OUT + '/bonds-empty-' + width + '.png' });
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });

    test(`a field press closes bond-member details at ${width}×${height}`, async () => {
      const page = await browser.newPage();
      const activate = (selector) => touch ? page.tap(selector) : page.click(selector);
      try {
        await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
        await page.goto(`${srv.url}/dev/game-mock.html?shot=1&render=fallback&phase=PREP`, { waitUntil: 'domcontentloaded' });
        await page.evaluate(async () => {
          const { startUITheme } = await import('/js/ui/uiThemes.js');
          await startUITheme();
        });
        await page.waitForSelector('.bslot .bond');
        await activate('.bslot .bond');
        await page.waitForSelector('.bpop');
        await activate('.bpop__member');
        await page.waitForSelector('.dpanel--operator');
        await page.waitForSelector('.team__btn > .pavatar', { hidden: true });
        const detail = await page.$eval('.dpanel--operator', panel => ({
          portrait: !!panel.querySelector('.dinspect__art, .dhead__art'),
          background: getComputedStyle(panel).backgroundImage,
          name: panel.querySelector('.dhead__name')?.textContent,
          stats: panel.querySelectorAll('.dstat').length,
          hp: panel.querySelector('.dinspect__hp-value b')?.textContent,
          selectedTabs: panel.querySelectorAll('.dinspect__tabs [aria-pressed="true"]').length,
        }));
        assert.equal(detail.portrait, false);
        assert.match(detail.background, /^linear-gradient\(/);
        assert.ok(detail.name && detail.stats > 0);
        assert.match(detail.hp, /\d.*\/\d/);
        assert.equal(detail.selectedTabs, 1);
        await page.screenshot({ path: OUT + '/operator-inspection-' + width + '.png' });
        await activate('.dinspect__tabs button:nth-child(2)');
        await page.waitForSelector('.dinspect__body .dsec--skill', { visible: true });
        const emptyField = await page.$eval('.gm__field', (field) => {
          for (const y of [.7, .6, .5]) {
            const x = innerWidth * .94;
            const target = document.elementFromPoint(x, innerHeight * y);
            if (field.contains(target) && !target.closest('.ff-piece, .ff-tile')) return { x, y: innerHeight * y };
          }
          return null;
        });
        assert.ok(emptyField, 'empty field space is available beside the details');
        if (touch) await page.touchscreen.tap(emptyField.x, emptyField.y);
        else await page.mouse.click(emptyField.x, emptyField.y);
        await page.waitForSelector('.dpanel--operator', { hidden: true, timeout: 3000 });
        await page.waitForSelector('.bpop', { hidden: true });
        await page.waitForSelector('.team__btn > .pavatar', { visible: true });
      } finally { await page.close(); }
    });
  }

  for (const [width, height] of [[1920, 1200], [640, 360], [360, 640]]) {
    test('all three bond themes share panel dimensions at ' + width + '×' + height, async () => {
      const boundsByTheme = [];
      const accents = new Set();
      const touch = width <= 640;
      for (const theme of ['initial', 'closure', 'ursus']) {
        const page = await browser.newPage();
        try {
          await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
          await page.goto(srv.url + '/dev/game-mock.html?shot=1&render=fallback&phase=PREP', { waitUntil: 'domcontentloaded' });
          await page.waitForSelector('.bslot .bond');
          await page.evaluate(async (profile) => {
            document.documentElement.dataset.uiTheme = profile;
            const { startUITheme } = await import('/js/ui/uiThemes.js');
            await startUITheme();
          }, theme);
          const activate = (selector) => touch ? page.tap(selector) : page.click(selector);
          const panel = '.bpop--center';
          await activate('.bslot .bond');
          await page.waitForSelector(panel);
          const bounds = () => page.$eval(panel, (el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return { x, y, width, height };
          });
          const firstBounds = await bounds();
          boundsByTheme.push(firstBounds);

          const details = await page.$eval(panel, (el) => {
            const scroll = el.querySelector('.bpop__scroll');
            const header = el.querySelector('.bpop__summary');
            const before = header.getBoundingClientRect().top;
            scroll.scrollTop = scroll.scrollHeight;
            const last = scroll.querySelector('.bpop__member:last-child');
            return {
              accent: getComputedStyle(el.querySelector('.bpop__stage')).backgroundColor,
              ring: getComputedStyle(el.querySelector('.bond__ring circle.on')).stroke,
              scrollTop: scroll.scrollTop,
              pinned: before === header.getBoundingClientRect().top,
              lastVisible: last.getBoundingClientRect().bottom <= scroll.getBoundingClientRect().bottom + 1,
              bond: el.getAttribute('aria-label'),
            };
          });
          accents.add(details.accent);
          assert.equal(details.ring, details.accent, theme + ': ring and stage badge use the same accent');
          assert.ok(details.pinned && details.lastVisible, theme + ': title stays visible while scrolling to the last member');
          if (touch) assert.ok(details.scrollTop > 0, theme + ': the member list scrolls on a small screen');

          await activate('.bpop-nav--next');
          assert.notEqual(await page.$eval(panel, el => el.getAttribute('aria-label')), details.bond);
          assert.deepEqual(await bounds(), firstBounds, theme + ': changing bonds preserves panel size');
          assert.equal(await page.$eval('.bpop__scroll', el => el.scrollTop), 0, theme + ': each bond starts at the top');
          await activate('.bpop__close');
          await page.waitForSelector(panel, { hidden: true });
        } finally {
          await page.close();
        }
      }
      assert.deepEqual(boundsByTheme, Array(3).fill(boundsByTheme[0]));
      assert.equal(accents.size, 3, 'each theme uses its own stage color');
    });
  }

});
