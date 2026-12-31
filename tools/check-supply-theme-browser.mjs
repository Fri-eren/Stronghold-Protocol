/* global document, window */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { getVersionData } from '../server/data.js';
import { makeMatch } from '../test/match/harness.js';

const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-sandbox', '--edge-skip-compat-layer-relaunch'] });
fs.mkdirSync('.cache/supply-theme', { recursive: true });
const followersOnly = process.env.FOLLOWERS_CHECK === '1';
try {
  for (const theme of ['web', 'closure']) {
    const page = await browser.newPage(), errors = [];
    const match = followersOnly ? makeMatch({ data: getVersionData('act3autochess@V3_1'), humans: 2, fake: true, seed: 17 }).start() : null;
    const ps = match?.m.order[0];
    if (match) {
      ps.bandId = 'band_random'; match.m.round = 4; match.m.enterPrep();
      await page.exposeFunction('followerPick', (idx, choiceId) => {
        const result = match.m.handle(ps.playerId, { t: 'g.choice', idx, choiceId });
        assert.equal(result.ok, true);
        return { pub: match.m.publicView(), priv: ps.privateView() };
      });
    }
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', r => r.url() === srv.url + '/' ? r.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
    await page.goto(srv.url);
    await page.evaluate(async ({ theme, values }) => {
      document.documentElement.dataset.uiTheme = theme;
      if (theme === 'closure') document.documentElement.dataset.acTerminalTheme = 'ac_s_closur';
      const manifest = await (await fetch('/ui-themes/20261113/manifest.json')).json();
      await Promise.all([...manifest.profiles[theme].css, ...(theme === 'closure' ? ['/css/ui-themes-bridge.css'] : []), '/css/screens/choice-theme.css'].map(href => new Promise((resolve, reject) => {
        const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href;
        link.onload = resolve; link.onerror = reject; document.head.append(link);
      })));
      const { data } = await import('/js/data.js');
      data.setContent({ id: 'supply-check', values: { ...values, assets: await (await fetch('/data/assets.json')).json() } });
      const { h, render } = await import('/vendor/preact.module.js');
      const { ChoiceOverlay } = await import('/js/ui/choiceOverlay.js');
      const { normalizeSp } = await import('/js/ui/gameLogic.js');
      const items = Object.values(values.items).filter(i => !i.isGolden && i.itemType === 'EQUIP').slice(0, 6);
      const players = [{ playerId: 'me', seat: 0, name: '阿米娅' }, { playerId: 'peer', seat: 1, name: '飞流' }];
      document.body.innerHTML = '<div class="gm has-sp has-spdraft" id="check"></div>';
      window.picks = [];
      window.renderSupply = ({ seconds = 30, untimed = false, other = false } = {}) => {
        render(null, document.querySelector('#check'));
        const sp = normalizeSp({ family: 'supply', cards: items.map(i => ({ id: i.id, kind: 'item' })), order: ['me', 'peer'], turn: other ? 'peer' : 'me', picks: {}, untimed });
        sp.turnDeadline = Date.now() + seconds * 1000;
        render(h(ChoiceOverlay, { pub: { phase: 'SP_DRAFT', players, deadline: Date.now() + 90000 }, sp, myId: 'me', solo: false, total: 30, onPick: idx => window.picks.push(idx) }), document.querySelector('#check'));
      };
      window.renderFollowers = async state => {
        const { normalizePersonalChoice } = await import('/js/ui/gameLogic.js');
        const { StrategyPeek } = await import('/js/ui/strategyCommand.js');
        const sp = normalizePersonalChoice(state.pub, state.priv, state.priv.playerId);
        // The server fixture has virtual time; translate only its display deadline to browser time.
        const pub = { ...state.pub, deadline: state.pub.deadline > 0 ? Date.now() + 60000 : 0 };
        render(h('div', null,
          h(StrategyPeek, { bandId: state.priv.bandId, phase: state.pub.phase, status: state.priv.command }),
          sp ? h(ChoiceOverlay, { pub, sp, myId: state.priv.playerId, solo: false, personal: true,
            onPick: async idx => window.renderFollowers(await window.followerPick(idx, sp.id)) }) : null), document.querySelector('#check'));
      };
    }, { theme, values: getVersionData('act3autochess@V3_1') });
    if (followersOnly) {
      for (const [width, height] of [[1600, 900], [844, 390]]) {
        await page.setViewport({ width, height });
        match.m.autoPickPersonalChoice(ps, 'random');
        match.m.round++; ps.startRound(match.m.round); match.m.enterPrep();
        await page.evaluate(state => window.renderFollowers(state), { pub: match.m.publicView(), priv: ps.privateView() });
        await page.waitForSelector('.spov--command');
        assert.equal(await page.$$eval('.spcard', cards => cards.length), 2);
        await page.screenshot({ path: `.cache/supply-theme/${theme}-followers-${width}.png` });
        await page.click('.spcard');
        assert.ok(ps.personalChoice, 'first tap does not send the choice');
        await page.waitForSelector('.spcard.is-armed');
        await page.click('.spcard.is-armed');
        await page.waitForSelector('.spov--command', { hidden: true });
        assert.equal(ps.bandId, 'band_random');
        assert.ok(ps.commandView()?.bandId);
        const label = await page.$eval('.battle-strategy__portrait', el => el.getAttribute('aria-label'));
        assert.equal(label, match.m.gd.band(ps.commandView().bandId).name);
        console.log(`${theme} ${width}: two fresh choices, real server selection and current-command HUD passed`);
      }
      match.m.dispose();
      assert.deepEqual(errors, []);
      await page.close();
      continue;
    }
    for (const [width, height] of [[1600, 900], [844, 390], [568, 320]]) {
      await page.setViewport({ width, height });
      await page.evaluate(() => window.renderSupply());
      await page.waitForSelector('.spcard');
      await new Promise(resolve => setTimeout(resolve, 350));
      const results = await page.$$eval('.spcard', cards => cards.map(card => {
        const r = card.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return { fits: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight, hit: card === hit || card.contains(hit) };
      }));
      assert.equal(results.length, 6);
      assert.ok(results.every(r => r.fits && r.hit), `${theme} ${width}: cards fit and are tappable`);
      assert.equal(await page.$$eval('[role="timer"]', els => els.length), 1);
      assert.equal(!!await page.$('.ctv'), theme === 'closure');
      await page.click('.spcard');
      assert.equal(await page.evaluate(() => window.picks.length), 0, 'first click only arms');
      await page.waitForSelector('.spcard.is-armed');
      await page.click('.spcard.is-armed');
      assert.equal(await page.evaluate(() => window.picks.at(-1)), 0, 'second click confirms');
      await page.screenshot({ path: `.cache/supply-theme/${theme}-${width}.png` });
      await page.evaluate(() => { window.picks = []; window.renderSupply({ seconds: 5, other: true }); });
      await page.waitForSelector(theme === 'closure' ? '.ctv.is-warn' : '.countdown.is-warn');
      assert.equal(await page.$eval('[role="timer"]', el => el.getAttribute('aria-label')), '剩余5秒');
      assert.equal(await page.$$eval('.spcard:not(:disabled)', els => els.length), 0, 'another player owns the turn');
      await page.evaluate(() => window.renderSupply({ untimed: true }));
      await page.waitForFunction(() => !document.querySelector('[role="timer"]'));
      console.log(`${theme} ${width}x${height}: layout, theme timer, warning, untimed, two-click selection passed`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally { await browser.close(); await srv.close(); }
