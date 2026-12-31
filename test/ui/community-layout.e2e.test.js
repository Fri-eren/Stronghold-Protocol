import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ENABLED = process.env.SP_E2E === '1' && existsSync(CHROME);
const results = JSON.parse(readFileSync(new URL('../fixtures/stats-results.json', import.meta.url)));

describe('loadout drawer modules and skin shortcut', { skip: !ENABLED }, () => {
  let srv, browser, values;
  before(async () => {
    const { startServer } = await import('../../server/index.js');
    const { getVersionData } = await import('../../server/data.js');
    values = getVersionData('act3autochess@V3_1');
    srv = await startServer({ port:0, host:'127.0.0.1', quiet:true });
    const P = (await import('puppeteer-core')).default;
    browser = await P.launch({ executablePath:CHROME, headless:true, args:['--no-sandbox'] });
  });
  after(async () => { await browser?.close(); await srv?.close(); });
  for (const [width, height] of [[1280, 900], [844, 390], [390, 844]]) {
    test(`${width}×${height}: all modules selectable and skin shortcut saves the selected portrait`, async () => {
      const page = await browser.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        page.setDefaultTimeout(6000);
        await page.setViewport({ width, height });
        const base = `http://127.0.0.1:${srv.port}`;
        await page.setRequestInterception(true);
        page.on('request', request => request.url() === base + '/' ? request.respond({ status:200, contentType:'text/html', body:readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : request.continue());
        await page.goto(base + '/');
        await page.evaluate(async values => {
          const { data } = await import('/js/data.js');
          const { h, render } = await import('/vendor/preact.module.js');
          const { LoadoutDetail } = await import('/js/screens/loadoutDetail.js');
          const { OperatorImage } = await import('/js/ui/gameComponents.js');
          document.getElementById('boot')?.remove();
          data.setContent({ id:'loadout-test', values, overlay:{} });
          await data.loadAll('assets', 'local');
          window.__showDetail = name => {
            const chess = Object.values(values.chess).find(c => c.name === name && !c.isGolden);
            window.__detailChess = chess.chessId;
            render(h('div', { class:'lo lo--deck' }, h('div', { class:'lo-drawer', style:'width:min(420px,100vw);display:flex;flex-direction:column' }, h(LoadoutDetail, {
              key:chess.chessId, m:data.get('assets'), chess, golden:values.chess[chess.goldenId], entries:{}, ops:{}, level:'elite',
              onChange:patch => { window.__modulePick = patch.module; }, onOps:() => {}, onReset:() => {}, onLevel:() => {},
            }))), document.getElementById('app'));
            let preview = document.querySelector('[data-testid="skin-preview"]');
            if (!preview) {
              preview = document.createElement('div');
              preview.dataset.testid = 'skin-preview';
              preview.style.cssText = 'position:fixed;right:0;top:120px;width:60px;height:120px;pointer-events:none';
              document.body.append(preview);
            }
            render(h(OperatorImage, { m:data.get('assets'), chess:values.chess[chess.goldenId], portrait:true, defaultPortrait:'/images/loadout/default.png' }), preview);
          };
          window.__showDetail('艾丽妮');
        }, values);
        await page.waitForSelector('.lo-client-skin');
        const skinBounds = await page.$eval('.lo-client-skin', b => { const r = b.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom }; });
        assert.ok(skinBounds.left >= 0 && skinBounds.right <= width && skinBounds.top >= 0 && skinBounds.bottom <= height);
        await page.$$eval('.ddetail-tabs button', buttons => buttons[2].click());
        await page.waitForSelector('[data-module="uniequip_004_irene"]');
        assert.equal(await page.$$eval('[data-module]', buttons => buttons.length), 4);
        await page.$eval('[data-module="uniequip_004_irene"]', b => b.click());
        assert.equal(await page.evaluate(() => window.__modulePick), 'uniequip_004_irene');
        await page.evaluate(() => window.__showDetail('灰喉'));
        if (width === 1280) {
          mkdirSync('.cache', { recursive:true });
          await page.screenshot({ path:'.cache/loadout-skin-shortcut.png' });
        }
        await page.click('.lo-client-skin');
        await page.waitForSelector('[data-testid="skin-section"]');
        await page.waitForFunction(() => document.querySelector('.lo-skin-modal').getAnimations().every(a => a.playState !== 'running'));
        if (width === 1280) await page.screenshot({ path:'.cache/loadout-skin-popup.png' });
        await page.click('[data-skin-group="portrait"] [data-skin="e2"]');
        const saved = await page.evaluate(async () => {
          const { skinsStore } = await import('/js/ui/skins.js');
          return skinsStore.get().portraits[window.__detailChess];
        });
        assert.equal(saved, 'e2');
        await page.keyboard.press('Escape');
        await page.waitForSelector('[data-testid="skin-section"]', { hidden:true });
        await page.evaluate(() => window.__showDetail('棘刺'));
        await page.click('.lo-client-skin');
        await page.waitForSelector('[data-skin-group="portrait"] [data-skin^="char_"]:not(:disabled)');
        const outfit = await page.$eval('[data-skin-group="portrait"] [data-skin^="char_"]:not(:disabled)', b => ({ id:b.dataset.skin, src:b.querySelector('img').getAttribute('src') }));
        await page.$eval(`[data-skin-group="portrait"] [data-skin="${outfit.id}"]`, b => b.click());
        await page.waitForFunction(src => document.querySelector('[data-testid="skin-preview"] img')?.getAttribute('src') === src, {}, outfit.src);
        assert.equal(await page.evaluate(async () => {
          const { skinsStore } = await import('/js/ui/skins.js');
          return skinsStore.get().entries[window.__detailChess];
        }), outfit.id, 'selecting the outfit updates the battle-model choice as well');
        await page.keyboard.press('Escape');
        await page.evaluate(() => window.__showDetail('阿米娅'));
        await page.$$eval('.ddetail-tabs button', buttons => buttons[2].click());
        await page.waitForSelector('[data-module="uniequip_002_amiya2"]');
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
  }
});

describe('opening confirmation controls fit mobile viewports', { skip: !ENABLED }, () => {
  let srv, browser, values;
  const fixtures = [];
  before(async () => {
    const { startServer } = await import('../../server/index.js');
    const { getVersionData } = await import('../../server/data.js');
    const { makeMatch } = await import('../match/harness.js');
    values = getVersionData('act3autochess@V3_1');
    for (const mode of ['solo', 'coop']) {
      const match = makeMatch({ data: values, mode, humans: mode === 'solo' ? 1 : 2, difficulty: mode === 'solo' ? '13' : 'NORMAL', seed: 7 }).start();
      try {
        for (const phase of ['INFO_CHECK', 'DIY_DRAFT']) fixtures.push({ mode, phase, pub: { ...match.m.publicView(), phase }, priv: match.m.players.get('p_0').privateView() });
      } finally { match.m.dispose(); }
    }
    srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
    const P = (await import('puppeteer-core')).default;
    browser = await P.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  });
  after(async () => { await browser?.close(); await srv?.close(); });
  for (const [width, height] of [[1280, 576], [844, 390], [667, 375], [390, 844], [1920, 1080]]) {
    test(`${width}×${height}: solo and alliance info/squad ready buttons remain visible and clickable`, async () => {
      const page = await browser.newPage(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      try {
        page.setDefaultTimeout(5000);
        await page.setViewport({ width, height, isMobile: width < 1300, hasTouch: width < 1300 });
        const base = `http://127.0.0.1:${srv.port}`;
        await page.setRequestInterception(true);
        page.on('request', request => request.url() === base + '/' ? request.respond({ status:200, contentType:'text/html', body:readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : request.continue());
        await page.goto(base + '/');
        for (const fixture of fixtures) {
          await page.evaluate(async ({ values, fixture }) => {
            const { data } = await import('/js/data.js');
            const { store } = await import('/js/store.js');
            const { net } = await import('/js/net.js');
            const { render, h } = await import('/vendor/preact.module.js');
            const { SoloOpeningScreen } = await import('/js/screens/soloOpening.js');
            const { AllianceDiyScreen } = await import('/js/screens/allianceOpening.js');
            const { BriefingScreen } = await import('/js/screens/briefing.js');
            const root = document.getElementById('app');
            document.getElementById('boot')?.remove();
            render(null, root);
            data.setContent({ id:'mobile-opening', values, overlay:{} });
            store.set({ me:{ playerId:'p_0', name:'博士' }, room:{ mode:fixture.mode, version:'act3autochess@V3_1', seats:[], inMatch:true }, match:{ public:fixture.pub, private:fixture.priv, field:null } });
            window.__openingRequests = [];
            net.request = async type => { window.__openingRequests.push(type); return {}; };
            const screen = fixture.mode === 'solo' ? SoloOpeningScreen : fixture.phase === 'INFO_CHECK' ? BriefingScreen : AllianceDiyScreen;
            render(h(screen), root);
          }, { values, fixture });
          const selector = fixture.phase === 'INFO_CHECK' ? '.solo-info-footer .btn' : '.solo-diy__footer .btn';
          await page.waitForSelector(selector);
          await page.waitForFunction(selector => document.querySelector(selector).closest('.screen').getAnimations().every(a => a.playState !== 'running'), {}, selector);
          const bounds = await page.$eval(selector, b => {
            const r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return { x:r.x, y:r.y, right:r.right, bottom:r.bottom, hit:!!hit && b.contains(hit), disabled:b.disabled, target:hit?.outerHTML.slice(0,200) };
          });
          assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.right <= width && bounds.bottom <= height && bounds.hit, `${fixture.mode}/${fixture.phase}: ${JSON.stringify(bounds)}`);
          if (width === 1280 && fixture.mode === 'coop') {
            mkdirSync('.cache', { recursive:true });
            await page.screenshot({ path:`.cache/opening-mobile-${fixture.phase}.png` });
          }
          await page.click(selector);
          assert.ok(await page.evaluate(() => window.__openingRequests.some(t => ['g.infoReady', 'g.soloDiy', 'g.allianceDiyReady'].includes(t))), `${fixture.mode}/${fixture.phase}: ready request sent`);
        }
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });
  }
});

describe('team avatars and communication popup', { skip: !ENABLED }, () => {
  let srv, browser;
  before(async () => {
    const { startServer } = await import('../../server/index.js');
    srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
    const P = (await import('puppeteer-core')).default;
    browser = await P.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  });
  after(async () => { await browser?.close(); await srv?.close(); });
  for (const [width, height] of [[1920, 1080], [1366, 768], [844, 390]]) {
    test(`${width}×${height}: compact scroll lane, usable chat, expandable overview`, async () => {
      const page = await browser.newPage();
      try {
        page.setDefaultTimeout(5000);
        await page.setViewport({ width, height });
        await page.goto(`http://127.0.0.1:${srv.port}/dev/game-mock.html?render=fallback&shot=1&phase=PREP`);
        await page.waitForSelector('.team-overview-shell .team__btn');
        // Exercise overflow with twenty seats without changing production styles.
        await page.evaluate(() => {
          const team = document.querySelector('.team');
          while (team.children.length < 20) team.append(team.firstElementChild.cloneNode(true));
        });
        const lane = await page.$eval('.team', team => {
          const avatar = team.querySelector('.team__btn').getBoundingClientRect();
          const rect = team.getBoundingClientRect();
          team.scrollTop = team.scrollHeight;
          return { gap: rect.right - avatar.right, overflow: team.scrollHeight > team.clientHeight, scrolled: team.scrollTop > 0, bottom: rect.bottom };
        });
        assert.ok(lane.gap > 0 && lane.gap < 60, JSON.stringify(lane));
        assert.ok(lane.overflow && lane.scrolled, JSON.stringify(lane));
        assert.ok(lane.bottom < height - 40, JSON.stringify(lane));
        await page.$eval('.team', team => { team.scrollTop = 0; });
        await page.click('.ewheel__btn');
        await page.waitForSelector('.ewheel__popup');
        const covered = await page.$eval('.ewheel__popup', popup => {
          const rect = popup.getBoundingClientRect();
          const avatars = [...document.querySelectorAll('.team__btn')];
          return avatars.filter(avatar => {
            const a = avatar.getBoundingClientRect();
            const x = Math.max(a.left, rect.left) + 4, y = Math.max(a.top, rect.top) + 4;
            return x < Math.min(a.right, rect.right) && y < Math.min(a.bottom, rect.bottom) && !popup.contains(document.elementFromPoint(x, y));
          }).length;
        });
        assert.equal(covered, 0, 'popup receives hits over intersecting avatars');
        await page.click('.ewheel__btn');
        await page.click('.team__btn');
        await page.waitForSelector('.team-overview-shell.is-expanded');
        const expanded = await page.$eval('.team', team => team.getBoundingClientRect().width);
        assert.ok(expanded > width * .8, 'expanded overview retains full width');
        await page.keyboard.press('Escape');
        await page.waitForSelector('.team-overview-shell:not(.is-expanded)');
      } finally { await page.close(); }
    });
  }
});

describe('settlement return control under enlarged text (#458)', { skip: !ENABLED }, () => {
  let srv, browser;
  before(async () => {
    const { startServer } = await import('../../server/index.js');
    srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
    const P = (await import('puppeteer-core')).default;
    browser = await P.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
    mkdirSync(new URL('../e2e/out/', import.meta.url), { recursive: true });
  });
  after(async () => { await browser?.close(); await srv?.close(); });
  for (const [width, height] of [[1366, 768], [844, 390]]) for (const textSize of ['md', 'lg', 'xl']) {
    test(`${width}×${height}, ${textSize}: return is inside the viewport and clickable`, async () => {
      const page = await browser.newPage();
      try {
        await page.setViewport({ width, height });
        await page.evaluateOnNewDocument(ts => localStorage.setItem('sp.pref.settings', JSON.stringify({ textSize: ts })), textSize);
        await page.goto(`http://127.0.0.1:${srv.port}/`, { waitUntil: 'networkidle0' });
        // Use the production ResultView with a captured real match result; no CSS or geometry is changed by the fixture.
        await page.evaluate(async res => {
          const { render, h } = await import('/vendor/preact.module.js');
          const { ResultView } = await import('/js/screens/result.js');
          render(h(ResultView, { res, myId: 'p_0', quiet: true, backLabel: '返回同盟', onBack: () => { window.__returned = true; } }), document.getElementById('app'));
          await document.fonts.ready;
        }, results['coop4-hard']);
        await page.waitForSelector('.result__foot button');
        await page.screenshot({ path: new URL(`../e2e/out/result-text-${width}-${textSize}.png`, import.meta.url).pathname });
        const bounds = await page.$eval('.result__foot button', b => {
          const r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, reachable: !!hit && (hit === b || b.contains(hit)) };
        });
        assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.right <= width && bounds.bottom <= height, JSON.stringify(bounds));
        assert.equal(bounds.reachable, true);
        await page.click('.result__foot button'); assert.equal(await page.evaluate(() => window.__returned), true);
      } finally { await page.close(); }
    });
  }
});
