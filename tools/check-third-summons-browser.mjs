/* global document, window, PIXI */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';
import { flatStage, flatRoutes } from '../test/helpers/battleHarness.js';

const server = await startServer({ port: 0, host: '127.0.0.1', workers: 0, stateFile: 'off', quiet: true, clientBuild: false });
let browser;
try {
  browser = await puppeteer.launch({ executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const base = server.url.replace(/\/$/, '');
  await page.setViewport({ width: 1400, height: 600 });
  await page.setRequestInterception(true);
  page.on('request', r => r.url() === base + '/' ? r.respond({ status: 200, contentType: 'text/html',
    body: fs.readFileSync('public/index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }) : r.continue());
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.addScriptTag({ url: base + '/vendor/pixi.min.js' });
  await page.addScriptTag({ url: base + '/vendor/pixi-spine.js' });
  const result = await page.evaluate(async ({ stage, routes }) => {
    document.getElementById('boot')?.remove();
    const values = {};
    for (const key of ['config', 'chess', 'tokens', 'enemies', 'bonds', 'garrisons', 'items', 'bands', 'effects', 'choices', 'backups']) {
      values[key] = await (await fetch(`/data/versions/act3autochess-v3_1/${key}.json`)).json();
    }
    const { Battle } = await import('/sim/Battle.js');
    const { DataSource } = await import('/sim/simdata.js');
    const { setGameData } = await import('/sim/content/support/index.js');
    const guard = structuredClone(Object.values(values.chess).find(c => c.profession === 'TANK' && !c.isGolden));
    guard.chessId = guard.baseId = 'browser_guard'; guard.charId = 'browser_guard';
    guard.skill = null; guard.skills = []; guard.talents = []; guard.garrisonIds = []; guard.tokens = [];
    guard.stats = { ...guard.stats, maxHp: 10000, atk: 0, hpRecoveryPerSec: 0 };
    values.chess.browser_guard = guard;
    const enemy = structuredClone(values.enemies.enemy_1007_slime);
    enemy.key = 'browser_enemy'; enemy.skills = []; enemy.abilities = []; enemy.talents = { bb: {} };
    enemy.stats = { ...enemy.stats, maxHp: 1000000, atk: 0, moveSpeed: 0, hpRecoveryPerSec: 0 };
    values.enemies.browser_enemy = enemy;
    setGameData(values);
    const build = name => {
      const c = Object.values(values.chess).find(c => c.name === name && !c.isGolden);
      const b = new Battle({ data: new DataSource(values, null), stage, routes, seed: 7, autoFinish: false, content: 'full',
        timeLimit: 120, flags: { startOpCooldown: 0 }, players: [{ playerId: 'p1', seat: 0, side: 'L', colOffset: 0,
          bonds: {}, units: [{ uid: 1, chessId: c.chessId, row: 10, col: 4 }, { uid: 2, chessId: 'browser_guard', row: 10, col: 5 }] }] });
      b.step();
      return b;
    };
    const summons = {};
    for (const [name, token] of [['缪尔赛思', 'token_10030_mlyss_wtrman'], ['伺夜', 'token_10028_vigil_wolf'], ['夕', 'token_10015_dusk_drgn']]) {
      const b = build(name);
      b.spawnEnemy('browser_enemy', { pos: [10, 6] });
      for (let i = 0; i < 240 && !b.allyUnits.some(u => u.defId === token && u.alive); i++) b.step();
      summons[name] = b.allyUnits.some(u => u.defId === token && u.alive);
      if (b.errors.length) throw new Error(JSON.stringify(b.errors));
    }
    const healed = {};
    for (const name of ['纯烬艾雅法拉', '流明', '夜莺', '华法琳', '乌啾', 'Mon3tr']) {
      const b = build(name), medic = b.allyUnits.find(u => u.uid === 1), ally = b.allyUnits.find(u => u.uid === 2);
      ally.hp = 1000;
      const target = b.spawnEnemy('browser_enemy', { pos: [10, 6] });
      const hp = target.hp;
      for (let i = 0; i < 150; i++) b.step();
      healed[name] = medic.profile.dmgType === 'heal' && medic.stats.heal > 0 && ally.hp > 1000 && target.hp <= hp;
      if (b.errors.length) throw new Error(JSON.stringify(b.errors));
    }
    const assets = await (await fetch('/data/assets.json')).json();
    const { loadSpineData } = await import('/js/assets.js');
    const app = new PIXI.Application({ width: 1400, height: 360, backgroundColor: 0x202a2c, preserveDrawingBuffer: true });
    document.body.replaceChildren(app.view);
    const models = [];
    for (const [i, id] of ['token_10015_dusk_drgn', 'token_10030_mlyss_wtrman', 'token_10028_vigil_wolf', 'token_10017_skadi2_dedant', 'token_10003_cgbird_bird', 'token_10019_nearl2_sword'].entries()) {
      const entry = assets.tokens[id], skeleton = await loadSpineData(entry.spine);
      const actor = new PIXI.spine.Spine(skeleton);
      actor.state.setAnimation(0, entry.spine.anims.idle, true); actor.update(0.1);
      const bounds = actor.getLocalBounds(); actor.scale.set(Math.min(180 / bounds.width, 280 / bounds.height));
      actor.position.set(120 + i * 230, 320); app.stage.addChild(actor); models.push(id);
    }
    window.thirdSummonApp = app;
    return { summons, healed, models };
  }, { stage: flatStage(), routes: flatRoutes() });
  assert.ok(Object.values(result.summons).every(Boolean), JSON.stringify(result.summons));
  assert.ok(Object.values(result.healed).every(Boolean), JSON.stringify(result.healed));
  assert.deepEqual(errors, []);
  await page.screenshot({ path: '.cache/third-operator-summons-browser.png' });
  console.log(JSON.stringify(result));
} finally {
  if (browser) await browser.close();
  await server.close();
}
