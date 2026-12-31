/* global document, window, getComputedStyle */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { getVersionData } from '../server/data.js';

const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
  args: ['--no-sandbox', '--edge-skip-compat-layer-relaunch'] });
const values = getVersionData('act3autochess@V3_1');
const dialogsOnly = process.env.MOBILE_DIALOGS_ONLY === '1';
const largeRoomsOnly = process.env.MOBILE_LARGE_ROOMS_ONLY === '1';
const room = { code: 'FAUX', mode: 'coop', difficulty: 'ABYSS', hostId: 'p_0', capacity: 4, inMatch: false,
  seats: [{ playerId: 'p_0', name: '阿米娅', seat: 0, ready: true, connected: true }, null, null, null] };
if (largeRoomsOnly) {
  room.capacity = 20;
  room.seats = Array.from({ length: 20 }, (_, seat) => seat === 18 ? null : ({
    playerId: `p_${seat}`, name: `博士 ${seat + 1}`, seat, ready: true, connected: true, isBot: seat === 1,
  }));
}
fs.mkdirSync('.cache/mobile-themes', { recursive: true });
try {
  for (const theme of (largeRoomsOnly ? ['initial', 'closure', 'ursus'] : ['web', 'closure'])) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 576, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === srv.url + '/' ? r.respond({ status: 200, contentType: 'text/html',
      body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
    await page.goto(srv.url + '/');
    await page.evaluate(async ({ values, room, theme, largeRoomsOnly }) => {
      if (largeRoomsOnly) {
        const { UI_THEME_KEY, startUITheme } = await import('/js/ui/uiThemes.js');
        window.localStorage.setItem(UI_THEME_KEY, theme);
        await startUITheme();
      } else {
        document.documentElement.dataset.uiTheme = theme;
        if (theme === 'closure') document.documentElement.dataset.acTerminalTheme = 'ac_s_closur';
        const manifest = await (await fetch('/ui-themes/20261113/manifest.json')).json();
        const css = [...manifest.profiles[theme].css, ...(theme === 'closure' ? ['/css/ui-themes-bridge.css', '/css/emotes.css'] : []),
          '/css/screens/loadout-theme.css', '/css/screens/room-theme.css', '/css/screens/strategy-detail.css', '/css/screens/sweep-theme.css', '/css/theme-mobile.css'];
        await Promise.all(css.map(href => new Promise((resolve, reject) => {
          const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href;
          link.onload = resolve; link.onerror = reject; document.head.append(link);
        })));
      }
      const { data } = await import('/js/data.js');
      const assets = await (await fetch('/data/assets.json')).json();
      data.setContent({ id: 'mobile-check', values: { ...values, assets } });
      const { store } = await import('/js/store.js');
      store.set({ me: { playerId: 'p_0', name: '阿米娅' }, room, connection: { status: 'online', ping: 2 } });
      const { net } = await import('/js/net.js');
      window.mobileRequests = [];
      net.request = async (type, args) => { window.mobileRequests.push({ type, args }); return {}; };
      document.body.innerHTML = '<div id="check" class="app-root"></div>';
      window.showMobileScreen = async screen => {
        const { h, render } = await import('/vendor/preact.module.js');
        render(null, document.querySelector('#check'));
        if (screen === 'import') {
          const { savePref } = await import('/js/store.js');
          savePref('loadout.view.client-v1', 'list');
          (await import('/js/screens/loadout.js')).openLoadout('lobby', null, 'loadout');
        }
        if (screen === 'loadout') (await import('/js/screens/loadout.js')).openLoadout('lobby', null, 'loadout');
        if (screen === 'guide') (await import('/js/ui/guide.js')).openGuide();
        if (screen === 'stats') (await import('/js/screens/stats.js')).openStats();
        const Component = screen === 'room' ? (await import('/js/screens/room.js')).RoomScreen
          : screen === 'lobby' ? (await import('/js/screens/lobby.js')).LobbyScreen
            : screen === 'loadout' || screen === 'import' ? (await import('/js/screens/loadout.js')).LoadoutHost
              : screen === 'help' ? (await import('/js/screens/loadout.js')).DeckHelp
              : screen === 'sweep' ? (await import('/js/screens/sweep.js')).SweepReport
                : screen === 'guide' ? (await import('/js/ui/guide.js')).GuideHost
                  : screen === 'stats' ? (await import('/js/screens/stats.js')).StatsHost
                    : (await import('/js/ui/settings.js')).SettingsModal;
        render(h(Component, screen === 'settings' ? { open: true, onClose() {} }
          : screen === 'help' ? { onClose: () => render(null, document.querySelector('#check')) } : {}), document.querySelector('#check'));
      };
    }, { values, room, theme, largeRoomsOnly });
    if (largeRoomsOnly) {
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      await page.evaluate(() => window.showMobileScreen('room'));
      await page.waitForSelector('.rs--big');
      for (const [width, height, notch = 0] of [[915, 412, 32], [844, 390], [640, 360], [568, 320], [390, 844]]) {
        await page.setViewport({ width, height, isMobile: true, hasTouch: true });
        await page.waitForFunction((w, h) => window.innerWidth === w && window.innerHeight === h, {}, width, height);
        const fit = width === 640 ? 12 : 0;
        for (const scale of [1, .75]) {
          const bounds = await page.evaluate(async ({ notch, scale, height, fit }) => {
            const style = document.documentElement.style;
            style.setProperty('--sp-ui', scale);
            style.setProperty('--sp-vh', `${height / 100}px`);
            style.setProperty('--sa-l', `${notch}px`);
            style.setProperty('--sa-r', `${notch}px`);
            document.documentElement.toggleAttribute('data-fit', fit > 0);
            for (const side of ['l', 'r', 't', 'b']) style.setProperty(`--fit-${side}`, `${fit}px`);
            await new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
            const row = document.querySelector('.rs-seats');
            row.scrollLeft = 0;
            const cards = [...row.querySelectorAll('.rseat')];
            const box = (el) => el.getBoundingClientRect().toJSON();
            const hit = (el) => {
              const r = box(el);
              return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
            };
            const first = box(cards[0]), artElement = cards[0].querySelector('.rseat__art');
            const art = box(artElement), artVisible = hit(artElement);
            const plate = box(cards[0].querySelector('.rseat__plate'));
            const header = box(document.querySelector('.rs-top')), footer = box(document.querySelector('.rs-foot'));
            const start = hit(document.querySelector('.rs-go'));
            row.scrollLeft = row.scrollWidth;
            const last = box(cards.at(-1)), addBot = hit(row.querySelector('.rseat__botadd'));
            const anchored = header.top === box(document.querySelector('.rs-top')).top
              && footer.bottom === box(document.querySelector('.rs-foot')).bottom;
            const cs = getComputedStyle(row.parentElement);
            const layout = ['--sp-vh', '--sp-ui', '--sa-l', '--seat-unit', 'height', 'max-height', 'left'].map(key => cs.getPropertyValue(key));
            return { count: cards.length, first, art, artVisible, plate, header, footer, start, last, addBot, anchored, scroll: row.scrollLeft, layout };
          }, { notch, scale, height, fit });
          const { count, first, art, artVisible, plate, header, footer, start, last, addBot, scroll } = bounds;
          const label = `${theme} ${width}x${height} at ${scale}`;
          assert.equal(count, 20, label);
          assert.ok(artVisible && art.height >= 54 && first.left >= notch + fit && first.top >= header.bottom - 1 && first.bottom <= footer.top + 1,
            `${label}: first seat is clipped ${JSON.stringify({ first, art, header, footer, layout: bounds.layout })}`);
          assert.ok(Math.abs(first.width / first.height - 184 / 252) < .01, `${label}: card ratio changed (${first.width} x ${first.height})`);
          assert.ok(plate.left >= first.left - 1 && plate.right <= first.right + 1
            && plate.top >= art.bottom - 1 && Math.abs(plate.bottom - first.bottom) < 1,
          `${label}: name plate escaped the card ${JSON.stringify({ first, art, plate })}`);
          assert.ok(scroll > 0 && last.left >= notch + fit && last.right <= width - notch - fit + 1 && addBot, `${label}: last seats cannot be reached`);
          assert.ok(start && footer.bottom <= height - fit + 1, `${label}: footer action is clipped ${JSON.stringify({ header, footer, start })}`);
          assert.ok(bounds.anchored, `${label}: scrolling the seats shifts the room controls`);
        }
        if (width === 844) {
          const y = await page.$eval('.rs-seats', row => {
            row.scrollLeft = 0;
            const art = row.querySelector('.rseat__art').getBoundingClientRect();
            return Math.round(art.top + art.height / 2);
          });
          await page.touchscreen.touchStart(420, y);
          await page.touchscreen.touchMove(360, y);
          await page.touchscreen.touchMove(240, y);
          await page.touchscreen.touchEnd();
          await page.waitForFunction(() => document.querySelector('.rs-seats').scrollLeft > 0);
        }
        if (width === 568) {
          await page.$eval('.rs-seats', row => { row.scrollLeft = 0; });
          await page.screenshot({ path: `.cache/mobile-themes/${theme}-room-20-${width}.png` });
        }
        console.log(`${theme}: ${width}x${height} 20 seats, portrait proportions and room actions passed`);
      }
      assert.deepEqual(errors, []);
      await page.close();
      continue;
    }
    for (const [width, height] of (dialogsOnly ? [[844, 390], [568, 320]] : [[1280, 576], [915, 412], [844, 390], [640, 360], [568, 320]])) {
      await page.setViewport({ width, height, isMobile: true, hasTouch: true });
      for (const screen of (dialogsOnly ? ['help', 'import'] : ['room', 'lobby', 'settings', 'loadout', 'sweep', 'guide', 'stats'])) {
        await page.evaluate(screen => window.showMobileScreen(screen), screen);
        if (screen === 'import') {
          await page.waitForSelector('[data-testid="loadout-import"]:not(:disabled)');
          await page.click('[data-testid="loadout-import"]');
        }
        await page.waitForSelector(({ room: '.rs-go', lobby: '.hub-sim', settings: '.settings-modal', loadout: '.lo', sweep: '.sw', guide: '.guide', stats: '.st', help: '.utility-modal', import: '[data-testid="loadout-io-text"]' })[screen]);
        await new Promise(resolve => setTimeout(resolve, 650));
        const selectors = screen === 'room' ? ['.rs-exit', '.rseat__botadd', '.rs-go', '.rs-search']
          : screen === 'lobby' ? ['.hub-sim__switch button', '.hub-sim__invite', '.hub-sim__mode', '.hub-sim__mode--main', '.hub-plate--loadout']
            : screen === 'loadout' ? ['.lo', '.lo-top', '.lo-group-rail', '.lo-back', '.lo-client-action', '.lo-group-switch']
              : screen === 'sweep' ? ['.sw', '.sw-tabs']
                : screen === 'guide' ? ['.guide'] : screen === 'stats' ? ['.st'] : ['.modal__box'];
        for (const selector of selectors) {
          const bounds = await page.$eval(selector, el => {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
              hit: el === hit || el.contains(hit), scroll: getComputedStyle(el).overflowY };
          });
          assert.ok(bounds.x >= -1 && bounds.y >= -1 && bounds.right <= width + 1 && bounds.bottom <= height + 1,
            `${theme} ${screen} ${width}x${height} ${selector}: ${JSON.stringify(bounds)}`);
          if (screen === 'room' || screen === 'lobby' || (screen === 'loadout' && ['.lo-back', '.lo-client-action', '.lo-group-switch'].includes(selector))) {
            assert.ok(bounds.hit, `${theme} ${screen} ${selector} centre covered: ${JSON.stringify(bounds)}`);
          }
        }
        await page.screenshot({ path: `.cache/mobile-themes/${theme}-${screen}-${width}.png` });
        if (screen === 'help' || screen === 'import') {
          const modal = await page.$eval('.modal__box', el => ({
            utility: el.classList.contains('utility-modal'),
            scroll: getComputedStyle(el.querySelector('.modal__body')).overflowY,
            controls: [...el.querySelectorAll('.modal__actions button, .utility-modal__close')].map(button => {
              const r = button.getBoundingClientRect();
              const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return button === hit || button.contains(hit);
            }),
          }));
          assert.ok(modal.utility);
          assert.equal(modal.scroll, 'auto');
          assert.ok(modal.controls.length >= 2 && modal.controls.every(Boolean), 'modal actions and close must remain reachable');
          await page.click('.utility-modal__close');
          await page.waitForSelector('.modal__box', { hidden: true });
        }
        if (screen === 'room') {
          await page.click('.rseat__botadd');
          await page.click('.rs-go');
          assert.ok(await page.evaluate(() => window.mobileRequests.some(r => r.type === 'room.addBot')));
          assert.ok(await page.evaluate(() => window.mobileRequests.some(r => r.type === 'room.start')));
        }
        if (screen === 'loadout') {
          const clipped = await page.$$eval('.lo-tgrid .lo-op__bonds', elements => elements.filter(el => {
            const r = el.getBoundingClientRect(), deck = el.closest('.lo-deck').getBoundingClientRect();
            return r.top < deck.top || r.bottom > deck.bottom - 12;
          }).length);
          assert.equal(clipped, 0, 'both rows of operator cards fit the deck');
        }
      }
      console.log(`${theme}: ${width}x${height} ${dialogsOnly ? 'loadout help/import dialogs fit; actions and close passed' : 'seven screens fit; room/lobby hit targets passed'}`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
