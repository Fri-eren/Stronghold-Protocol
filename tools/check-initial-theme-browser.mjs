/* global window, document, Element, getComputedStyle */
// 卫戍协议终端 (initial) theme check: the in-match screens must draw the imported ac_n_initial export, not the older
// ui-share pack. Boots an isolated source-client server, plays the match screen through its phases and fails on
//
//   * any /img/official/hub/ac/ artwork request outside the handful this export does not carry (listed below),
//   * any failed /theme-library/ request (the initial theme's own artwork; see tools/import-initial-theme.mjs),
//   * a top bar / shop / boss plate whose computed background is not the imported artwork.
//
//   node tools/check-initial-theme-browser.mjs          # needs nothing running
//
// The artwork request list is also what tools/initial-theme-assets.json is curated from: run this with SPKEEP=1 to also
// write the observed request list to .cache/initial-theme-requests.json.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { getVersionData } from '../server/data.js';
import { makeMatch } from '../test/match/harness.js';

// Names the client bundles the export was made from do not carry (see _work/initial-theme/tex-compare.md): the top
// bar's 查看 brackets and the shop tab's cast shadow are still served by the share pack, and the countdown digit glyphs
// are only drawn when that (unused) HUD variant is on screen.
const NOT_IN_EXPORT = new Set(['battle/bg_check_btn.png', 'battle/bg_open_shadow.png', 'battle/mosaic_disturb.png',
  ...Array.from({ length: 10 }, (_, i) => 'battle/digit_' + i + '.png')]);
const PACK = '/theme-library/';

const { startServer } = await import('../server/index.js');
const srv = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
const base = srv.url.replace(/\/$/, '');
const values = getVersionData('act3autochess@V3_1');
const fast = process.env.INITIAL_THEME_FAST === '1';
const mode = fast ? 'solo' : 'coop';
const shot = name => `.cache/initial-theme-${fast ? 'fast-' : ''}${name}.png`;
const harness = makeMatch({ data: values, humans: fast ? 1 : 2, mode, difficulty: fast ? 'FUNNY' : 'NORMAL', seed: 7 }).start();
if (fast) {
  assert.ok(harness.drive(() => harness.m.phase === 'PREP', { ready: false, band: harness.m.gd.bandIds()[0] }));
  assert.equal(harness.m.modeId, 'mode_single_funny');
} else {
  harness.m.enterBandDraft();
  for (const pid of harness.m.draft.order.slice()) {
    const id = harness.m.gd.bandIds().find(id => !harness.m.bandTaken(id, pid));
    assert.equal(harness.m.handle(pid, { t: 'g.band', bandId: id }).ok, true);
  }
  for (const p of harness.m.order) harness.m.handle(p.playerId, { t: 'g.allianceDiyReady' });
  harness.runToPhase('PREP');
}
harness.setStage('act3autochess_m01');
const frame = () => ({ pub: { ...harness.m.publicView(), deadline: Date.now() + 55000 }, priv: harness.m.players.get('p_0').privateView() });

const browser = await puppeteer.launch({
  executablePath: process.env.INITIAL_THEME_CHECK_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage();
  const oldArt = new Set();
  const failed = [];
  page.on('response', (response) => {
    if (response.status() >= 400 && (/\.png|\/ac_n_initial\/animations\//.test(response.url()))) failed.push(response.status() + ' ' + response.url());
  });
  await page.setViewport({ width: 1922, height: 1081 });
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.url() === base + '/') {
      request.respond({ status: 200, contentType: 'text/html', body: fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') });
      return;
    }
    if (url.pathname.startsWith('/img/official/hub/ac/')) oldArt.add(decodeURIComponent(url.pathname).replace('/img/official/hub/ac/', '').replace('original/', ''));
    request.continue();
  });
  await page.goto(base + '/');
  await page.exposeFunction('battleRequest', (type, args) => ({ result: harness.m.handle('p_0', { t: type, ...args }), ...frame() }));
  await page.evaluate(async ({ values, state, mode }) => {
    window.__terminalMotions = [];
    window.__shopSlides = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const bar = this.parentElement?.matches('.shopbar__row') && this.closest('.shopbar');
      const startOffset = args[0]?.[0]?.translate;
      const slide = bar && startOffset && {
        left: this.getBoundingClientRect().left,
        right: bar.getBoundingClientRect().right,
        offset: parseFloat(startOffset),
      };
      const motion = animate.apply(this, args);
      queueMicrotask(() => {
        if (motion.id.startsWith('terminal:')) window.__terminalMotions.push(motion.id.slice(9));
        if (slide && motion.id === 'terminal:shop_unfold') window.__shopSlides.push(slide);
        if (window.__holdShopFold && motion.id === 'terminal:shop_fold') motion.pause();
      });
      return motion;
    };
    localStorage.setItem('sp.ui-theme.v1', 'initial');
    const { startUITheme } = await import('/js/ui/uiThemes.js');
    await startUITheme();
    const { data } = await import('/js/data.js');
    const assets = await (await fetch('/data/assets.json')).json();
    data.setContent({ id: 'initial-theme-check', values: { ...values, assets } });
    const { store } = await import('/js/store.js');
    store.set({ me: { playerId: 'p_0' }, room: { mode, version: 'act3autochess@V3_1', inMatch: true }, match: { public: state.pub, private: state.priv }, connection: { status: 'online', ping: 50 } });
    const { net } = await import('/js/net.js');
    net.request = async (type, args) => {
      const response = await window.battleRequest(type, args);
      if (response.result?.error) throw new Error(response.result.error);
      if (['g.freeze', 'g.refresh', 'g.ready', 'g.buy', 'g.levelUp'].includes(type)) store.set({ match: { ...store.get().match, public: response.pub, private: response.priv } });
      return {};
    };
    const { h, render } = await import('/vendor/preact.module.js');
    const { GameScreen } = await import('/js/screens/game.js');
    const { RoundPopup, PhasePopup } = await import('/js/ui/matchPopups.js');
    const { ThemedResultDialog } = await import('/js/ui/themedResult.js');
    const { TurnPopup } = await import('/js/ui/matchPlates.js');
    const { InitialDamageMark, InitialStreakMark } = await import('/js/ui/themes/initial/bannerCards.js');
    document.body.innerHTML = '<div id="battle-test"></div><div id="banner-test"></div>';
    const { DialogHost } = await import('/js/ui/components.js');
    render(h('div', null, h(GameScreen), h(DialogHost)), document.querySelector('#battle-test'));
    window.__showBannerFixture = (kind, key) => {
      const dom = document.querySelector('#banner-test');
      const onDone = () => { window.__lastBannerDone = key; };
      if (kind === 'round') render(h(RoundPopup, { key, round: 8, gain: 6, left: 3, onDone }), dom);
      else if (kind === 'loss') render(h(ThemedResultDialog, { key, tone: 'red', title: '作战结束', sub: '耐久损失', loss: 3, onDone }), dom);
      else if (kind === 'plain') render(h(ThemedResultDialog, { key, tone: 'orange', title: '作战结束', onDone }), dom);
      else if (kind === 'perfect') render(h(ThemedResultDialog, { key, tone: 'mint', title: '作战结束', onDone }), dom);
      else if (kind === 'unite') render(h(PhasePopup, { key, tone: 'orange', title: '联防阶段', chev: true, onDone }), dom);
      else if (kind === 'core') render(h(PhasePopup, { key, tone: 'red', title: '隐秘核心', chev: true, duration: 2600, onDone }), dom);
      else if (kind === 'draft') render(h(TurnPopup, { key, onDone }), dom);
      else if (kind === 'awards') render(h('div', { class: 'team__btn', style: 'position:fixed;top:40px;left:40px;width:80px;height:80px' },
        h(InitialDamageMark, { rank: 3, label: '领袖伤害' }), h(InitialStreakMark, { count: 13 })), dom);
      else render(null, dom);
    };
    window.__setPhase = (phase, extras = {}) => store.set(s => ({ match: { ...s.match, public: { ...s.match.public, phase, ...extras } } }));
    window.__matchAction = (type, args) => net.request(type, args);
    const { uiUrl } = await import('/js/ui/assetUrls.js');
    let originalPrivate;
    window.__setBondFixture = enabled => {
      const bonds = data.list('bonds').filter(bond => uiUrl(assets, `bond_icon/icon_${bond.bondId}`)?.includes('/theme-library/'))
        .slice(0, 10).map(({ bondId }, index) => ({
          bondId, count: index === 2 ? 0 : index === 0 ? 6 : 1, thresholds: [3, 6], tier: index === 0 ? 2 : 0,
          active: index === 0, layers: 20 - index, countsHand: index === 1, off: index === 9,
        }));
      if (enabled) originalPrivate = store.get().match.private;
      store.set(s => ({ match: { ...s.match, private: enabled ? { ...originalPrivate, bonds, board: [] } : originalPrivate } }));
      return bonds.map(bond => bond.bondId);
    };
    window.__updateMotionFixture = change => store.set(s => {
      const priv = s.match.private;
      if (change === 'lp') return { match: { ...s.match, private: { ...priv, lp: priv.lp - 1 } } };
      const shop = { ...priv.shop };
      if (change === 'special') shop.rewardOffer = { source: 'special', slots: shop.slots.filter(slot => slot?.id).slice(0, 2) };
      else {
        const index = shop.slots.findIndex(slot => slot?.kind === 'chess' && slot.id && !slot.sold);
        const old = shop.slots[index];
        const next = Object.values(values.chess).find(record => record.tier === values.chess[old.id]?.tier && record.chessId !== old.id);
        shop.slots = shop.slots.map((slot, i) => i === index ? { ...slot, id: next.chessId } : slot);
      }
      return { match: { ...s.match, private: { ...priv, shop } } };
    });
  }, { values, state: frame(), mode });
  await page.waitForSelector('.gm', { timeout: 45000 });
  await page.waitForSelector('.shopbar', { timeout: 45000 });
  if (fast) assert.equal(await page.$eval('.gtop__meta .dtag__name', el => el.textContent), '极速模拟');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  await wait(1200);
  const checkButtons = '[data-testid="check-player"], [data-testid="check-enemy"]';
  const desktop = page.viewport();
  for (const viewport of [desktop, { width: 844, height: 390 }]) {
    await page.setViewport(viewport);
    const sizes = await page.$$eval(checkButtons, buttons => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      return buttons.map(button => {
        const { width, height } = button.getBoundingClientRect();
        return [width / rem, height / rem];
      });
    });
    assert.equal(sizes.length, 2);
    for (const [width, height] of sizes) {
      assert.ok(Math.abs(width - .82) < .01, `${viewport.width}px: view button width is ${width}rem`);
      assert.ok(Math.abs(height - .45) < .01, `${viewport.width}px: view button height is ${height}rem`);
    }
  }
  await page.setViewport(desktop);
  console.log('PASS: both view buttons keep their native proportions on desktop and in compact layout');
  // The HUD plates, the shop and the boss plate must name the imported artwork. The tool icons are `content: url(…)`
  // rather than a background, so they are read through the same accessor with a different property.
  const art = (selector, pseudo, property = 'backgroundImage') => page.evaluate((selector, pseudo, property) => {
    const element = document.querySelector(selector);
    return element ? getComputedStyle(element, pseudo || null)[property] : '';
  }, selector, pseudo, property);
  // an <img> sprite (ui/gameComponents.js Sprite draws the export's own copy through ui/assetUrls.js uiUrl)
  const spriteSrc = selector => page.$eval(selector, (img) => img.currentSrc || img.getAttribute('src') || '').catch(() => '');
  const checks = [
    ['.gtop .capsule', null, 'bg_rest', 'backgroundImage'],
    ['.gtop .readybtn', null, 'ready_bg', 'borderImageSource'],
    ['.shopbar .funds__hex', null, 'bg_money', 'backgroundImage'],
    ['.shopbar .scard', '::before', 'chess_frame', 'backgroundImage'],
    ['.shopbar .toolbtn__img', null, 'frozen_icon', 'content'],
  ];
  for (const [selector, pseudo, name, property] of checks) {
    const value = await art(selector, pseudo, property);
    assert.ok(value.includes(PACK), selector + (pseudo || '') + ' still draws the share pack: ' + value);
    assert.ok(value.includes(name) || value.includes('/ac_n_initial/'), selector + (pseudo || '') + ' is not the imported artwork: ' + value);
  }
  assert.equal(await art('.shopbar .scard', '::before', 'backgroundSize'), 'contain');
  const originalShopPrivate = await page.evaluateHandle(async () => (await import('/js/store.js')).store.get().match.private);
  const showLevelCard = (state) => page.evaluate(async (original, state) => {
    const { store } = await import('/js/store.js');
    const shop = { ...original.shop };
    if (state === 'normal') shop.upgradePrice = 0;
    if (state === 'disabled') shop.upgradePrice = original.funds + 1;
    if (state === 'max') shop.level = shop.maxLevel ?? 6;
    const priv = state === 'restore' ? original : { ...original, shop };
    store.set(s => ({ match: { ...s.match, private: priv } }));
  }, originalShopPrivate, state);
  await showLevelCard('normal');
  await page.waitForFunction(() => document.querySelector('.lvcard__heading')?.naturalWidth === 45);
  assert.match(await spriteSrc('.lvcard__heading'), /\/ac_n_initial\/textures\/level_2\.png$/);
  assert.match(await art('.lvcard__watermark', null, 'maskImage'), /\/ac_n_initial\/textures\/icon\.png/);
  assert.match(await art('.lvcard', '::after', 'borderImageSource'), /\/ac_n_initial\/textures\/frame_glow\.png/);
  assert.match(await art('.lvcard', '::before'), /\/ac_n_initial\/textures\/frame_matte\.png/);
  assert.match(await art('.lvcard', '::before'), /\/ac_n_initial\/textures\/stripe_line\.png/);
  assert.doesNotMatch(await art('.lvcard', '::before'), /upgrade_(?:disable|max)\.png/);
  await (await page.$('.lvcard')).screenshot({ path: shot('shop-level-card') });
  await showLevelCard('disabled');
  await page.waitForSelector('.lvcard.is-disabled:not(.is-max)');
  assert.match(await art('.lvcard', '::before'), /\/ac_n_initial\/textures\/upgrade_disable\.png/);
  assert.equal(await page.$('.lvcard__heading'), null);
  await showLevelCard('max');
  await page.waitForSelector('.lvcard.is-max.is-disabled');
  assert.match(await art('.lvcard', '::before'), /\/ac_n_initial\/textures\/upgrade_max\.png/);
  assert.equal(await page.$('.lvcard__heading'), null);
  await showLevelCard('restore');
  await originalShopPrivate.dispose();
  console.log('PASS: the initial level card uses the exported heading, watermark and state-specific art');
  assert.equal(await art('.shopbar .scard__price', null, 'backgroundSize'), 'contain');
  const expectedBonds = await page.evaluate(() => window.__setBondFixture(true));
  const bondRow = '.gm__bonds .bstrip';
  assert.equal(expectedBonds.length, 10);
  await page.waitForFunction(() => document.querySelectorAll('.gm__bonds .bslot').length === 10);
  assert.deepEqual(await page.$$eval(`${bondRow} .bslot`, slots => slots.map(slot => slot.dataset.bond)), expectedBonds);
  assert.equal(await page.$eval(`${bondRow} .bslot__rank`, marker => marker.dataset.stage), '2');
  const partial = `${bondRow} .bslot:nth-of-type(2) .bond__board:not(.bond__board--total)`;
  await page.waitForFunction(selector => document.querySelector(selector)?.naturalWidth > 0, {}, partial);
  assert.match(await spriteSrc(partial), /theme-library\/sprites\/battle\/3_1\.png/);
  const ratio = await page.$eval(partial, img => img.getBoundingClientRect().width / img.getBoundingClientRect().height);
  assert.ok(Math.abs(ratio - 27 / 40) < .02, 'the cropped ring keeps its source aspect ratio');
  const activeBond = `${bondRow} .bond.is-active`;
  for (const label of ['.bond__name', '.bond__count', '.bslot__rank']) {
    assert.equal(await art(`${activeBond} ${label}`, null, 'color'), 'rgb(89, 244, 202)', `active ${label} uses mint`);
  }
  assert.match(await art(partial, null, 'filter'), /59f4ca/, 'filled segments use the mint filter');
  assert.equal(await art(`${bondRow} .bond__board--total`, null, 'filter'), 'brightness(0.6)', 'unfilled segments stay neutral');
  const ringImage = await (await page.$(partial)).screenshot({ encoding: 'base64' });
  const mintPixels = await page.evaluate(async encoded => {
    const image = document.createElement('img');
    image.src = 'data:image/png;base64,' + encoded;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let matches = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.abs(pixels[i] - 89) < 6 && Math.abs(pixels[i + 1] - 244) < 6 && Math.abs(pixels[i + 2] - 202) < 6) matches++;
    }
    return matches;
  }, ringImage);
  assert.ok(mintPixels > 5, 'the browser paints the filled segment in mint');
  console.log('PASS: initial bond progress, stage and active labels use mint');
  const shownSlots = await page.$eval(bondRow, row => row.clientWidth / row.querySelector('.bslot').offsetWidth);
  assert.ok(Math.abs(shownSlots - 7.5) < .1, 'the initial strip has the same visible range as Closure');
  await page.$eval(bondRow, row => { row.scrollLeft = row.scrollWidth; });
  await page.click(`${bondRow} .bslot:last-child .bond__disc`);
  await page.waitForSelector('.bpop.bpop--center');
  await page.click('.bpop__close');
  await page.setViewport({ width: 844, height: 390 });
  await page.evaluate(() => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))));
  const compactBonds = await page.$eval(bondRow, row => {
    const { left, right } = row.getBoundingClientRect();
    const hud = row.closest('.gm__hud').getBoundingClientRect();
    const strip = row.closest('.gm__bonds').getBoundingClientRect();
    return { left, right, scrolls: row.scrollWidth > row.clientWidth, offset: strip.top - hud.top,
      stripCenter: strip.left + strip.width / 2, hudCenter: hud.left + hud.width / 2 };
  });
  assert.ok(compactBonds.left >= 0 && compactBonds.right <= 844 && compactBonds.scrolls, 'the compact viewport still exposes the full list by scrolling');
  assert.ok(Math.abs(compactBonds.stripCenter - compactBonds.hudCenter) < 2, `the compact strip stays centred on the HUD ${JSON.stringify(compactBonds)}`);
  assert.ok(Math.abs(compactBonds.offset - 100 * Math.min(844 / 1600, 390 / 900)) < 2, 'the strip uses the shared terminal offset');
  const enemyButton = '[data-testid="check-enemy"]';
  const returnButtons = () => page.$$eval(checkButtons, buttons => buttons.map(button => {
    const r = button.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height];
  }));
  await page.waitForSelector(`${enemyButton}[aria-disabled="false"]`);
  const viewButtonAnchors = await returnButtons();
  for (const returnButton of ['[data-testid="check-player"]', enemyButton]) {
    await page.click(enemyButton);
    await page.waitForSelector('.gm.is-pen');
    assert.equal(await page.$$eval('.gtop__frame button.is-back .icon', icons => icons.length), 2, 'both return buttons draw a back arrow');
    const penAnchors = await returnButtons();
    assert.ok(penAnchors.every((rect, index) => rect.every((value, axis) => Math.abs(value - viewButtonAnchors[index][axis]) < 1)),
      'the preview uses the same button anchors');
    await page.click(returnButton);
    await page.waitForSelector('.gm.is-pen', { hidden: true });
  }
  console.log('PASS: the compact bond strip stays centred; both preview return buttons stay in place');
  await page.setViewport(desktop);
  await page.evaluate(() => window.__setBondFixture(false));
  assert.match(await art('.gtop__band', '::before', 'borderImageSource'), /\/ac_n_initial\/textures\/bg_board\.png/);
  assert.equal(await art('.capsule--prep', '::before', 'content'), 'none');
  assert.equal(await art('.capsule--prep', null, 'clipPath'), 'none');
  assert.equal(await art('.capsule--prep .capsule__label', null, 'color'), 'rgb(173, 173, 173)');
  assert.equal(await art('.capsule--prep .capsule__label', null, 'fontWeight'), '420');
  // the LP tower and the phase icons are the export's copies too (they used to fall back to the game asset pipeline)
  assert.match(await spriteSrc('.gtop .lp__icon'), /theme-library\/ac_n_initial\/textures\/icon_hp\.png/, 'the LP tower icon is the export copy');

  const restPlate = () => page.$eval('.gtop__cap', cap => {
    const bounds = selector => {
      const { x, y, width, height } = cap.querySelector(selector).getBoundingClientRect();
      return { x, y, width, height };
    };
    return { plate: bounds('.capsule--prep'), scene: bounds('.capfx'), glow: bounds('.capfx__glow'), mask: bounds('.capfx__rest-mask') };
  });
  const checkRestPlate = ({ plate, scene, glow, mask }) => {
    assert.ok(Math.abs(plate.width * 45 / 157 - plate.height) < .1, 'the green plate preserves its sprite ratio');
    for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(plate[key] - scene[key]) < .1, 'the animation fits the plate');
    assert.ok(Math.abs(plate.width * 150 / 157 - glow.width) < .1, 'the glow scales with the plate');
    assert.ok(Math.abs(plate.height * 35 / 45 - mask.height) < .1, 'the cup mask scales with the plate');
  };
  const plateSize = ({ plate }) => [plate.width, plate.height];
  let waitingPlate;
  const phaseMotion = { ROUND_START: 'wait', PREP: 'rest', COMBAT: 'clash', UNITE: 'unite', FINAL_ASSAULT: 'boss' };
  for (const phase of ['ROUND_START', 'PREP', 'COMBAT', 'UNITE', 'FINAL_ASSAULT']) {
    await page.evaluate(phase => window.__setPhase(phase), phase);
    const motion = phaseMotion[phase];
    if (motion) await page.waitForSelector(`.gtop__cap[data-source-motion="${motion}"]`);
    if (phase === 'ROUND_START') {
      await page.waitForSelector('.capfx--wait');
      waitingPlate = await restPlate();
      checkRestPlate(waitingPlate);
      await page.waitForFunction(() => document.querySelector('.capfx__k')?.getAnimations()
        .some(anim => anim.id === 'terminal:trans_rest' && anim.currentTime > 500));
      assert.deepEqual(plateSize(await restPlate()), plateSize(waitingPlate), 'the cups move without resizing the green plate');
      await page.$eval('.capfx--wait', scene => {
        for (const anim of scene.getAnimations({ subtree: true }).filter(anim => anim.id === 'terminal:trans_rest')) {
          anim.pause();
          anim.currentTime = 850;
        }
      });
      await page.screenshot({ path: shot('round-start-topbar'), clip: { x: 425, y: 0, width: 1072, height: 130 } });
    }
    if (phase === 'PREP') {
      const settled = await restPlate();
      checkRestPlate(settled);
      assert.deepEqual(plateSize(settled), plateSize(waitingPlate), 'the plate keeps its size at the transition to preparation');
    }
    if (phase === 'FINAL_ASSAULT') await page.waitForSelector('[data-testid="final-plate"] .fa2__row');
    const rails = await page.$eval('.gtop__rails', svg => [...svg.children].map(path => ({ d: path.getAttribute('d'), length: path.getTotalLength() })));
    for (const rail of rails) {
      assert.match(rail.d, /^M0 .*H.*L.*H.*L.*H\d+$/);
      assert.ok(rail.length > 500, `${phase} rail reaches both ends`);
    }
    if (phase === 'COMBAT') {
      assert.match(await spriteSrc('.gtop .capsule--combat .capsule__icon'), /theme-library\/ac_n_initial\/textures\/icon_battle\.png/, 'the combat capsule icon is the export copy');
      assert.match(await spriteSrc('.gclock-chev .sprite'), /theme-library\/ac_n_initial\/textures\/countdown_arrow\.png/, 'the battle-start chevrons are the export copy');
      const tracks = await page.$eval('.gtop__cap', root =>
        ['.capfx--clash', '.capfx__us', '.capfx__foe', '.capfx__sword', '.capsule__kills'].map(selector =>
          root.querySelector(selector).getAnimations().map(animation => ({
            id: animation.id, first: animation.effect.getKeyframes()[0],
          }))));
      assert.deepEqual(tracks.map(track => track.map(animation => animation.id)), Array.from({ length: 5 }, () => ['terminal:trans_battle']));
      assert.equal(Number(tracks[0][0].first.opacity), 0);
      assert.ok(tracks[0][0].first.transform && tracks[4][0].first.transform, 'the source controls the scene exit and HUD handoff');
      await page.$eval('.gtop__cap', root => {
        for (const motion of root.getAnimations({ subtree: true })) {
          motion.pause();
          motion.currentTime = 1650;
        }
      });
      await page.screenshot({ path: shot('combat-topbar'), clip: { x: 425, y: 0, width: 1072, height: 130 } });
    } else await wait(1100);
  }
  await page.evaluate(() => window.__setPhase('SETTLE', { uniteResult: { through: 0, losses: { p_0: 0 } } }));
  await wait(1200);
  await page.screenshot({ path: shot('settle') });
  await page.evaluate(() => window.__setPhase('PREP'));
  await page.waitForFunction(() => {
    const card = document.querySelector('.shopbar .scard__art');
    return card?.complete && card.naturalWidth > 0;
  });
  const portrait = await page.$eval('.shopbar .scard__art', img => ({
    loading: img.loading, mask: getComputedStyle(img).maskImage, overflow: getComputedStyle(img.parentElement).overflow,
  }));
  assert.equal(portrait.loading, 'eager');
  assert.equal(portrait.overflow, 'hidden');
  assert.match(portrait.mask, /^radial-gradient\(/);
  await page.waitForFunction(() => {
    const watermarks = [...document.querySelectorAll('.shopbar .scard__water img')];
    const itemIcon = document.querySelector('.shopbar .scard__itemmark');
    return watermarks.length > 0 && watermarks.every(img => img.naturalWidth > 0 &&
      img.src.includes('/theme-library/sprites/common/s_icon_')) &&
      itemIcon?.naturalWidth > 0 && itemIcon.src.includes('/ac_n_initial/textures/icon_item.png');
  });
  await wait(1200);
  await page.screenshot({ path: shot('prep') });
  await page.screenshot({ path: shot('prep-topbar'), clip: { x: 425, y: 0, width: 1072, height: 116 } });

  const prepLayout = () => page.evaluate(() => {
    const box = selector => {
      const { x, y, width, height, bottom, right } = document.querySelector(selector).getBoundingClientRect();
      return { x, y, width, height, bottom, right };
    };
    return {
      ready: box('.readybtn'), readyKey: box('.readybtn__key'), card: box('.scard'),
      tools: box('.shopbar__tools .toolbtn'), toolKey: box('.toolbtn kbd'), funds: box('.funds'),
      band: box('.gtop__band'), capsule: box('.capsule--prep'), capsuleText: box('.capsule--prep .capsule__label'),
      capsuleIcon: box('.capsule--prep .capsule__icon'),
      leftCheck: box('[data-testid="check-player"]'), rightCheck: box('[data-testid="check-enemy"]'),
      clock: !!document.querySelector('.gtop__clock [role="timer"]'),
    };
  });
  const timed = await prepLayout();
  assert.ok(timed.clock && timed.readyKey.height > 0 && timed.toolKey.height > 0);
  assert.ok(timed.band.width >= 625 && timed.band.width <= 670, 'the preparation band stays compact');
  assert.ok(timed.leftCheck.right < timed.band.x && timed.rightCheck.x > timed.band.right, 'view buttons flank the band');
  assert.equal(timed.leftCheck.width, timed.rightCheck.width);
  assert.ok(timed.capsuleText.right <= timed.capsule.right - 10, 'the preparation label clears the capsule edge');
  assert.ok(timed.capsuleIcon.y >= timed.capsule.y + 4 && timed.capsuleIcon.bottom <= timed.capsule.bottom - 4,
    'the figure fits inside the preparation capsule');
  assert.ok(timed.capsuleIcon.right < timed.capsuleText.x, 'the figure clears the preparation label');
  assert.ok(timed.toolKey.bottom < timed.card.y, 'tool shortcuts leave space before the card row');
  assert.ok(timed.card.height < 270 && timed.card.bottom > 1060, 'compact shop cards sit on the lower edge');
  assert.ok(timed.funds.x > timed.card.right && timed.funds.right <= 1922, 'funds panel stays inside the viewport');
  // the terminal's clock draws the material library's own bitmap font (ui/components.js NumFont masks the cells out of
  // ac_n_initial/textures/auto_chess_num_font.png), its COUNTDOWN label and the bar_shadow / bar_solid gauge sprites;
  // the SVG seven-segment characters are not on screen for this profile.
  const clockInk = () => page.$eval('.gtop__right .countdown .numfont__d', node => {
    const before = getComputedStyle(node, '::before');
    const after = getComputedStyle(node, '::after');
    const pick = (style) => style.maskImage || style.webkitMaskImage;
    // --nf-c is the colour the ::after is painted with; a custom property does not cross-fade (the 0.2 s transition on
    // background-color does), so reading it is deterministic right after a phase change.
    return { fill: after.backgroundColor, stroke: after.backgroundColor, tone: getComputedStyle(node).getPropertyValue('--nf-c').trim(),
      mask: pick(after), ghost: pick(before) };
  });
  assert.equal(await page.$('.gtop__right .countdown .seg'), null, 'the clock draws the bitmap font, not drawn segments');
  await page.evaluate(() => window.__setPhase('PREP', { deadline: Date.now() + 27000 }));
  await page.waitForSelector('.gtop__right .countdown .numfont[aria-label="27"]');
  const regularInk = await clockInk();
  assert.match(regularInk.mask, /theme-library\/ac_n_initial\/textures\/auto_chess_num_font\.png/, 'the clock digits are the export atlas');
  assert.match(regularInk.ghost, /auto_chess_num_font\.png/, 'the unlit segments are the same atlas');
  assert.equal(regularInk.fill, regularInk.stroke, 'active countdown segments are solid');
  assert.equal(regularInk.tone, '#07ffc6', 'the regular clock is the export mint');
  assert.match(await art('.gtop__right .countdown__label--art', null, 'backgroundImage'), /theme-library\/ac_n_initial\/textures\/countdown\.png/);
  assert.match(await art('.gtop__right .countdown__gauge', null, 'backgroundImage'), /theme-library\/ac_n_initial\/textures\/bar_shadow\.png/);
  assert.match(await art('.gtop__right .countdown__gauge', '::after', 'maskImage'), /theme-library\/ac_n_initial\/textures\/bar_solid\.png/);
  await page.screenshot({ path: shot('countdown'), clip: { x: 1690, y: 0, width: 232, height: 115 } });
  await page.evaluate(() => window.__setPhase('PREP', { deadline: Date.now() + 8000 }));
  await page.waitForSelector('.gtop__right .countdown.is-warn .numfont__d');
  await wait(300);                       // the 0.2 s colour crossfade between mint and orange
  const warningInk = await clockInk();
  assert.equal(warningInk.fill, warningInk.stroke, 'warning countdown segments are solid');
  assert.equal(warningInk.tone, '#f05a26', 'warning keeps its own color');
  await page.evaluate(() => window.__setPhase('PREP', { deadline: null }));
  await page.waitForSelector('.gtop__clock [role="timer"]', { hidden: true });
  const untimed = await prepLayout();
  assert.equal(untimed.clock, false);
  assert.ok(Math.abs(untimed.ready.y - timed.ready.y) <= 12, 'ready remains anchored in untimed preparation');
  await page.screenshot({ path: shot('prep-untimed') });
  const idleEnemyArt = await art(enemyButton);
  await page.hover(enemyButton);
  await wait(200);
  assert.equal(await art(enemyButton), idleEnemyArt, 'enemy preview keeps the same sprite on hover');
  const hoveredEnemy = (await prepLayout()).rightCheck;
  assert.equal(hoveredEnemy.width, untimed.rightCheck.width);
  assert.equal(hoveredEnemy.height, untimed.rightCheck.height);
  await page.mouse.move(0, 0);

  await page.setViewport({ width: 844, height: 390 });
  const mobile = await prepLayout();
  assert.equal(mobile.toolKey.height, 0, 'compact layout keeps the tool keycaps hidden');
  assert.ok(mobile.funds.right <= 845, 'compact funds panel stays inside the viewport');
  await page.screenshot({ path: shot('prep-compact') });
  const hasMotion = async name => {
    try { await page.waitForFunction(name => window.__terminalMotions.includes(name), { timeout: 6000 }, name); }
    catch (cause) { throw new Error(`Missing playback for ${name}`, { cause }); }
  };
  const tap = selector => page.$eval(selector, button => button.click());
  await hasMotion('btn_ready_frame_loop');
  await hasMotion('loop_btn_refresh_sweep');
  assert.match(await art('.initial-shop-refresh-mask', null, 'maskImage'), /\/refresh_bg_normal\.png/);
  assert.equal(await art('.initial-shop-refresh-mask', null, 'overflow'), 'hidden');
  for (const viewport of [{ width: 844, height: 390 }, { width: 1922, height: 1081 }, { width: 2560, height: 1080 }]) {
    await page.setViewport(viewport);
    await page.evaluate(() => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))));
    await tap('.funds__collapse');
    await hasMotion('shop_fold');
    await page.waitForSelector('.initial-shop-folding', { hidden: true });
    assert.equal(await art('.shopbar-tab__funds', null, 'clipPath'), 'none');
    assert.equal(await art('.shopbar-tab__funds', '::before', 'display'), 'none');
    assert.match(await art('.shopbar-tab__funds'), /\/bg_money\.png/);
    await page.waitForFunction(() => document.querySelector('.shopbar-tab__level-art')?.naturalWidth > 0
      && document.querySelector('.shopbar-tab__surface')?.naturalWidth > 0);
    const levelBadge = await page.$eval('.shopbar-tab__level', el => ({
      value: el.querySelector('b').textContent,
      outside: el.getBoundingClientRect().left < el.parentElement.getBoundingClientRect().left,
    }));
    assert.ok(levelBadge.value && levelBadge.outside, 'the folded level badge shows the current level at the left edge');
    await page.evaluate(() => { window.__shopSlides.length = 0; });
    await tap('.shopbar-tab__btn');
    await page.waitForFunction(() => window.__shopSlides.length > 0);
    const slide = await page.evaluate(() => window.__shopSlides.reduce((leftmost, card) => card.left < leftmost.left ? card : leftmost));
    assert.ok(Math.abs(slide.left + slide.offset - slide.right) < 3, `cards enter at the right edge at ${viewport.width}×${viewport.height}: ${JSON.stringify(slide)}`);
    assert.ok(slide.left < slide.right && slide.left >= 0, 'the row settles inside the viewport');
  }
  await page.evaluate(() => { window.__holdShopFold = true; });
  await tap('.funds__collapse');
  await page.waitForFunction(() => document.querySelector('.initial-shop-folding')?.getAnimations({ subtree: true })
    .some(anim => anim.id === 'terminal:shop_fold' && anim.playState === 'paused'));
  await page.setViewport({ width: 844, height: 390 });
  await page.waitForSelector('.initial-shop-folding', { hidden: true });
  await page.evaluate(() => { window.__holdShopFold = false; });
  await tap('.shopbar-tab__btn');
  await tap('.scard[data-shop-slot]');
  await hasMotion('btn_double_check');
  await page.keyboard.press('Escape');
  if (fast) {
    await tap('.lvcard');
    await hasMotion('btn_upgrade_doublecheck_in');
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.lvcard__chev')).opacity) > .97);
    assert.match(await art('.lvcard__chev'), /\/check_arrow\.png/);
    assert.ok(Number(await art('.lvcard__num--next', null, 'opacity')) > .5);
    await tap('.lvcard');
    await hasMotion('btn_upgrade_level_up');
  }
  await tap('.toolbtn--ice');
  await hasMotion('card_frozen');
  const frost = await page.$eval('.shopbar .scard.is-frozen', card => {
    const matte = card.querySelector('.initial-card-frost');
    const icon = card.querySelector('.initial-card-frost-icon');
    const outline = card.querySelector('.initial-card-frost-outline');
    return {
      matte: getComputedStyle(matte).backgroundImage,
      icon: getComputedStyle(icon).backgroundImage,
      outline: getComputedStyle(outline).maskImage,
      bottomGap: card.getBoundingClientRect().bottom - matte.getBoundingClientRect().bottom,
    };
  });
  assert.match(frost.matte, /\/theme-library\/ac_n_initial\/textures\/ice_matte\.png/);
  assert.match(frost.icon, /\/theme-library\/ac_n_initial\/textures\/icon_ice\.png/);
  assert.match(frost.outline, /\/theme-library\/ac_n_initial\/textures\/frame_outline\.png/);
  assert.ok(Math.abs(frost.bottomGap) < 2, 'frost stays at the bottom of the card');
  assert.match(await art('.initial-shop-refresh-sweep', null, 'maskImage'), /\/theme-library\/ac_n_initial\/textures\/white_sprite\.png/);
  await wait(900);
  await page.screenshot({ path: shot('shop-frozen') });
  await tap('.toolbtn--amber');
  await hasMotion('whole_card_refresh_normal');
  await page.evaluate(() => window.__updateMotionFixture('single'));
  await hasMotion('single_card_refresh');
  await page.evaluate(() => window.__updateMotionFixture('special'));
  await hasMotion('whole_card_refresh_special');
  await page.evaluate(() => window.__updateMotionFixture('lp'));
  await hasMotion('hud_lose_hp');
  await page.evaluate(() => window.__matchAction('g.ready', { ready: true }));
  await hasMotion('btn_ready_switch');

  const showFixture = (kind, key) => page.evaluate((kind, key) => window.__showBannerFixture(kind, key), kind, key);
  const animatedBanner = '#banner-test .initial-banner__stage[data-playback="motion"]';
  const snapshotBanner = async (kind, time) => {
    await page.waitForSelector(animatedBanner);
    await page.$eval(animatedBanner, (stage, time) => {
      for (const anim of stage.getAnimations({ subtree: true })) {
        anim.pause();
        anim.currentTime = time;
      }
    }, time);
    await page.screenshot({ path: shot('banner-' + kind) });
  };
  await showFixture('round', 1);
  await page.waitForSelector(animatedBanner);
  const liveWord = path => `#banner-test [data-banner-path$="${path}"] > .initial-banner__word`;
  const firstCard = await page.$(animatedBanner);
  await showFixture('round', 2);
  await page.waitForSelector(animatedBanner);
  assert.equal(await firstCard.evaluate(el => el.isConnected), false, 'a repeat mounts a fresh card');
  assert.equal(await page.$eval(liveWord('text_round_before'), el => el.textContent), '07');
  assert.equal(await page.$eval(liveWord('panel_round/text_round'), el => el.textContent), '08');
  assert.equal(await page.$eval(liveWord('text_num'), el => el.textContent), '6');
  assert.equal(await page.$('#banner-test [data-banner-path="container/round_countdown"]'), null, 'the terminal round card omits the remaining-round strip');
  await hasMotion('round_start_dialog_out');
  await snapshotBanner('round', 1150);
  await showFixture('loss', 3);
  await snapshotBanner('loss', 1500);
  assert.equal(await page.$eval(liveWord('text_blood'), el => el.textContent), '3');
  assert.equal(await page.$('#banner-test [data-banner-path="panel_perfect"]'), null);
  await showFixture('perfect', 'perfect');
  await snapshotBanner('perfect', 1500);
  assert.equal(await page.$eval(liveWord('text_desc'), el => el.textContent), '完美作战!');
  await showFixture('unite', 'unite');
  await snapshotBanner('unite', 1500);
  assert.equal(await page.$eval(liveWord('text_title'), el => el.textContent), '联防阶段');
  await showFixture('plain', 'plain');
  await hasMotion('round_result_dialog_done');
  await showFixture('core', 4);
  await page.waitForSelector('#banner-test [data-testid="phase-popup"]');
  assert.equal(await page.$('#banner-test .initial-banner--help_battle'), null);
  await showFixture('draft', 5);
  await snapshotBanner('draft', 800);
  assert.equal(await page.$eval(liveWord('root_bottom/text'), el => el.textContent), '轮到你选');
  await page.waitForFunction(() => window.__lastBannerDone === 5);
  await showFixture('awards', 'awards');
  await page.waitForSelector(animatedBanner);
  assert.equal(await page.$eval('#banner-test .initial-streak b', el => el.textContent), '13');
  assert.match(await spriteSrc('#banner-test .initial-streak img'), /win_streak_2_base\.png/);

  await showFixture('round', 6);
  await page.waitForSelector(animatedBanner);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await showFixture('round', 'reduced');
  await page.waitForSelector('#banner-test .initial-banner__stage[data-playback="still"] img');
  assert.match(await spriteSrc('#banner-test img'), /ac_n_initial\/textures\//);
  await showFixture(null, 7);
  await page.waitForSelector('.shopbar-tab__btn');
  await page.evaluate(() => { window.__terminalMotions.length = 0; });
  await tap('.shopbar-tab__btn');
  await page.waitForSelector('.shopbar__row');
  assert.deepEqual(await page.evaluate(() => window.__terminalMotions), [], 'reduced motion opens the shop without an animation');

  await page.evaluate(() => window.__setPhase('BATTLE_CHECK'));
  await page.waitForSelector('.gbn__band[data-playback="still"]');
  assert.equal(await page.$eval('.gbn__words strong', el => el.textContent), '消灭敌方领袖！');
  assert.equal(await page.$eval('.gbn__band', band => band.getAnimations({ subtree: true }).length), 0);
  await page.evaluate(() => window.__setPhase('PREP'));
  await page.waitForSelector('.gbn', { hidden: true });

  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  await page.setViewport({ width: 1922, height: 1081 });
  await page.evaluate(() => window.__setPhase('BATTLE_CHECK'));
  await page.waitForSelector('.gbn__band[data-playback="motion"]');
  await page.waitForFunction(() => document.querySelector('.gbn__map img')?.naturalWidth === 512);
  assert.match(await spriteSrc('.gbn__map img'), /ac_n_initial\/textures\/goal_bg\.png/);
  assert.equal(await art('.gbn__words b', null, 'color'), 'rgb(63, 224, 200)');
  assert.equal(await art('.gbn__map', null, 'backgroundColor'), 'rgba(0, 0, 0, 0)');
  const goalFit = await page.$eval('.gbn__map', map => {
    const rect = map.getBoundingClientRect();
    return { width: rect.width / window.innerWidth, centerY: (rect.top + rect.height / 2) / window.innerHeight };
  });
  assert.ok(Math.abs(goalFit.width - .72) < .001 && Math.abs(goalFit.centerY - .4476) < .001, 'the banner uses the demo framing');
  const goalMotion = await page.$eval('.gbn__band', band => {
    const words = band.querySelector('.gbn__words');
    const intro = words.getAnimations().find(anim => anim.id === 'terminal:game_start_dialog_show');
    for (const animation of band.getAnimations({ subtree: true })) {
      animation.pause();
      animation.currentTime = 900;
    }
    return intro?.effect.getKeyframes()[0].clipPath;
  });
  assert.equal(goalMotion, 'inset(0px 50%)', 'the source reveals the live text without scaling it');
  await page.screenshot({ path: shot('goal') });
  await page.evaluate(() => window.__setPhase('ROUND_START'));
  await page.waitForSelector('.gbn', { hidden: true });

  const leaked = [...oldArt].filter(name => !NOT_IN_EXPORT.has(name)).sort();
  if (process.env.SPKEEP) {
    fs.mkdirSync('.cache', { recursive: true });
    fs.writeFileSync('.cache/initial-theme-requests.json', JSON.stringify({ old: [...oldArt].sort(), failed }, null, 1));
  }
  assert.deepEqual(leaked, [], 'in-match artwork still requested from the share pack: ' + leaked.join(', '));
  assert.deepEqual(failed, [], 'failed artwork requests: ' + failed.slice(0, 8).join(', '));
  console.log('INITIAL THEME CHECK PASSED: in-match artwork comes from ' + PACK + ' (' + oldArt.size + ' share-pack names left, all absent from the export); screenshots in .cache/initial-theme-*.png');
} finally {
  await browser.close();
  harness.m.dispose();
  await srv.close?.();
}
