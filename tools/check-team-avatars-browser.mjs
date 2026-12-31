/* global document */
// Check 20-player scrolling and avatar anchors across all UI profiles, including while observing.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';

const server = await startServer({ port:0, host:'127.0.0.1', workers:0, stateFile:'off', quiet:true, clientBuild:false });
const browser = await puppeteer.launch({ executablePath:process.env.BOSS_CHECK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless:true });
try {
  for (const theme of ['web', 'initial', 'closure', 'ursus']) {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === server.url.replace(/\/$/, '') + '/' ? r.respond({ status:200, contentType:'text/html',
      body:fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
    await page.goto(server.url, { waitUntil:'domcontentloaded' });
    await page.evaluate(async theme => {
      document.getElementById('boot')?.remove();
      document.documentElement.dataset.uiTheme = theme === 'ursus' ? 'web' : theme;
      if (theme !== 'web') {
        document.documentElement.dataset.uiProfile = theme;
        document.documentElement.dataset.acTerminalTheme = { closure:'ac_s_closur', initial:'ac_n_initial', ursus:'ac_n_iron' }[theme];
        const manifest = await (await fetch('/ui-themes/20261113/manifest.json')).json();
        for (const href of [...manifest.profiles[theme].css, '/css/ui-themes-bridge.css']) await new Promise(resolve => {
          const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href; link.onload = resolve; document.head.append(link);
        });
      }
      const { data } = await import('/js/data.js');
      await data.loadAll('chess', 'bonds', 'effects', 'config', 'backups', 'assets', 'local');
      const { html } = await import('/js/ui/components.js');
      const { render } = await import('/vendor/preact.module.js');
      const { TeamOverview } = await import('/js/ui/teamOverview.js');
      const { store } = await import('/js/store.js');
      const entry = { bondId:'yanShip', active:true, count:3, tier:1, layers:5 };
      const players = Array.from({ length:20 }, (_, i) => ({ playerId:`p_${i}`, seat:i, name:`Player ${i + 1}`, alive:true, lp:25, board:[], bonds:[entry] }));
      Object.assign(players[4], { status:'left', alive:false, connected:false });
      Object.assign(players[5], { status:'dead', alive:false });
      Object.assign(players[6], { connected:false });
      store.set({ room:{ seats: [{ playerId:'p_1', uiTheme:'closure' }, { playerId:'p_2', uiTheme:'ursus' }, { playerId:'p_3', uiTheme:'initial' }] } });
      render(html`<div class="gm" style="position:relative;width:100vw;height:100dvh"><div class="gm__hud" style="position:absolute;inset:0">
        <${TeamOverview} pub=${{ players, phase:'PREP', round:1 }} myId="p_0" bubbles=${new Map()}
          onWatch=${p => { document.body.dataset.watchRequests = (document.body.dataset.watchRequests || '') + p.playerId; }}
          observe=${{ observing:true, onBack:() => {} }} />
      </div></div>`, document.getElementById('app'));
    }, theme);
    await page.setViewport({ width:1920, height:1200 });
    const checkStatus = async expanded => {
      const rows = await page.$$eval('.team__row:is(.is-left, .is-dead)', els => Promise.all(els.map(async row => {
        const image = row.querySelector('.pavatar__status-art');
        await image.decode();
        const button = row.querySelector('.team__btn');
        return {
          player: row.dataset.player, sprite: new URL(image.src).pathname.split('/').at(-1),
          lp: !!row.querySelector('.team__avatar-lp'), watch: !!row.querySelector('.team-overview__watch'),
          disabled: button.getAttribute('aria-disabled'), empty: row.querySelectorAll('.team-overview__empty').length,
        };
      })));
      assert.deepEqual(rows, [
        { player:'p_4', sprite:'player_card_quit.png', lp:false, watch:false, disabled:expanded ? 'true' : null, empty:expanded ? 2 : 0 },
        { player:'p_5', sprite:'icon_dead.png', lp:false, watch:false, disabled:expanded ? 'true' : null, empty:expanded ? 2 : 0 },
      ]);
      assert.ok(await page.$('[data-player="p_6"] .pavatar.is-offline'));
      assert.ok(await page.$('[data-player="p_6"] .team__avatar-lp'));
    };
    await checkStatus(false);
    await page.$eval('[data-player="p_4"] .team__btn', button => button.click());
    await page.waitForSelector('.team--overview');
    await checkStatus(true);
    const requests = await page.evaluate(() => {
      for (const id of ['p_4', 'p_5', 'p_6']) document.querySelector(`[data-player="${id}"] .team__btn`).click();
      return document.body.dataset.watchRequests;
    });
    assert.equal(requests, 'p_6');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.team--overview'));
    const bounds = () => page.$$eval('.team__btn > .pavatar', nodes => nodes.map(node => {
      const r = node.getBoundingClientRect(); return [r.x, r.y, r.width, r.height];
    }));
    const anchored = (before, after, label) => {
      assert.equal(after.length, 20);
      before.forEach((r, i) => r.forEach((v, j) => assert.ok(Math.abs(v - after[i][j]) < 1, `${label}: avatar ${i}, axis ${j}: ${v} -> ${after[i][j]}`)));
    };
    for (const [width, height] of [[1920,1200], [1600,900], [844,475], [667,375]]) {
      await page.setViewport({ width, height });
      const collapsed = await page.$eval('.team', el => ({
        scrollable: el.scrollHeight > el.clientHeight,
        scrollbar: globalThis.getComputedStyle(el).scrollbarWidth,
      }));
      assert.deepEqual(collapsed, { scrollable: true, scrollbar: 'none' });
      for (const scroll of [0, .5, 1]) {
        await page.$eval('.team', (el, scroll) => { el.scrollTop = scroll * el.scrollHeight; }, scroll);
        const before = await bounds();
        const target = await page.$eval('.team', el => {
          const panel = el.getBoundingClientRect();
          const r = [...el.querySelectorAll('.team__btn')].map(node => node.getBoundingClientRect()).find(r => r.top >= panel.top && r.bottom <= panel.bottom);
          return [r.x + r.width / 2, r.y + r.height / 2];
        });
        await page.mouse.click(...target);
        await page.waitForSelector('.team--overview');
        const stripeStart = await page.$eval('.team-overview__identity', card => {
          const stripe = globalThis.getComputedStyle(card, '::after');
          return {
            left: card.getBoundingClientRect().left + parseFloat(stripe.left),
            avatarRight: card.querySelector('.pavatar').getBoundingClientRect().right,
            visible: stripe.backgroundImage !== 'none' && parseFloat(stripe.width) > 0,
          };
        });
        assert.ok(stripeStart.visible && stripeStart.left >= stripeStart.avatarRight - 0.5, 'name-card stripes start after the avatar');
        if (width === 1920 && scroll === 0) {
          const discs = await page.$$eval('.team-overview__bonds', rows => Promise.all(rows.slice(0, 4).map(async row => {
            const background = globalThis.getComputedStyle(row.querySelector('.bond__disc'), '::after').backgroundImage;
            const backdrop = new globalThis.Image();
            backdrop.src = background.slice(5, -2);
            await Promise.all([backdrop.decode(), ...Array.from(row.querySelectorAll('img'), img => img.decode())]);
            return { theme:row.dataset.bondTheme, background, board:!!row.querySelector('.bond__board'), layers:row.querySelector('.bond__count')?.textContent };
          })));
          const art = { initial:'ac_n_initial', closure:'almighty_closure', ursus:'ac_n_iron' };
          const expected = [theme === 'web' ? 'initial' : theme, 'closure', 'ursus', 'initial'];
          assert.deepEqual(discs.map(disc => disc.theme), expected);
          discs.forEach(({ theme, background, board, layers }) => {
            assert.ok(background.includes('/' + art[theme] + '/'), background);
            assert.equal(board, theme !== 'ursus');
            assert.equal(layers, '5');
          });
        }
        anchored(before, await bounds(), `${theme} ${width} scroll=${scroll} expand`);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('.team--overview'));
        anchored(before, await bounds(), `${theme} ${width} scroll=${scroll} close`);
      }
      console.log(`PASS ${theme} ${width}x${height}: 20 avatars; top/middle/bottom; expand/close; observing return button`);
    }
    await page.close();
  }
} finally { await browser.close(); await server.close(); }
