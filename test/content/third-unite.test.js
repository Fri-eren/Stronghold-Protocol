// test/content/third-unite.test.js — the third season's 联防 (unite) plays the season's own escaped levels.
//
// `config.unite.templates` was copied from the earlier seasons and named act1autochess_escaped_*; the third season
// imports its own level_act3autochess_escaped_single/_multi (wave templates with the same placeholder slots and board
// coordinates) and tools/repair-third-unite.mjs points the season at them. `buildUniteWave` reads the template through
// `gd.unite.templates`, so these tests keep the wiring and the templates hostable on every third-season battlefield.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { GameData } from '../../server/match/gamedata.js';
import { buildUniteWave } from '../../server/match/waves.js';
import { Battle } from '../../server/sim/Battle.js';
import { stageForKind } from '../../shared/stageVariant.js';
import { UNITE_TEMPLATES, validateUniteTemplate, isUpToDate } from '../../tools/repair-third-unite.mjs';

const data = getVersionData('act3autochess@V3_1');
const templates = Object.values(UNITE_TEMPLATES);
const modeIds = Object.keys(data.config.modes);

/** A leak list covering the walker / flyer / token host actions buildUniteWave routes through. */
const LEAKED = [
  { enemyKey: 'enemy_1422_lrsldr', mods: { hpMul: 2 }, sourcePlayerId: 'p1' },
  { enemyKey: 'enemy_1422_lrsldr', mods: { hpMul: 2 }, sourcePlayerId: 'p2' },
  { enemyKey: 'enemy_1005_yokai', mods: { hpMul: 2 }, sourcePlayerId: 'p1' },
  { enemyKey: 'enemy_1000_gopro_2', mods: { hpMul: 2 }, sourcePlayerId: 'p2', isToken: true },
];

test('the third season points 联防 at its own escaped levels, marked as escaped rounds', () => {
  assert.deepEqual(data.config.unite.templates, { 1: 'act3autochess_escaped_single', 2: 'act3autochess_escaped_multi' },
    'config.unite.templates is the third season\'s own escaped templates');
  for (const id of templates) {
    const wave = data.waves[id];
    assert.ok(wave, id + ': missing wave template');
    assert.equal(wave.kind, 'escaped', id + ': the import gave it the normal-round kind');
    assert.deepEqual(wave.routeOffset, [9, 2], id + ': routes are in board coordinates');
    assert.ok(wave.spawns.some((s) => s.slot === 'N') && wave.spawns.some((s) => s.slot === 'NF'),
      id + ': the N / NF host actions buildUniteWave routes walkers and flyers through');
  }
});

test('both escaped templates can host a 联防 field on every third-season battlefield', () => {
  for (const id of templates) {
    const problems = validateUniteTemplate(data.waves[id], data.stages, stageForKind);
    assert.deepEqual(problems, [], id + ': ' + problems.slice(0, 6).join('; '));
  }
});

test('every mode draws non-empty 联防 waves for one and two helpers', () => {
  for (const modeId of modeIds) {
    const gd = new GameData(data, modeId);
    for (const helpers of [1, 2]) {
      const wave = buildUniteWave(gd, LEAKED, helpers, 120);
      assert.equal(wave.templateId, UNITE_TEMPLATES[helpers], modeId + ' helpers=' + helpers + ': template');
      assert.ok(wave.spawns.length > 0, modeId + ' helpers=' + helpers + ': no spawns');
      for (const spec of wave.spawns) {
        assert.ok(Number.isFinite(spec.time) && spec.time >= 0, modeId + ': spawn time');
        assert.ok(wave.routes[spec.routeIndex], modeId + ': route ' + spec.routeIndex + ' of ' + wave.routes.length);
        assert.ok(data.enemies[spec.enemyKey], modeId + ': unknown enemy ' + spec.enemyKey);
      }
    }
  }
});

test('a real 联防 battle spawns the leaks and they re-leak at the two helpers\' blue gate', () => {
  for (const helpers of [1, 2]) {
    const gd = new GameData(data, 'mode_multi_normal');
    const wave = buildUniteWave(gd, LEAKED, helpers, 120);
    const players = helpers === 2
      ? [{ playerId: 'h1', units: [], side: 'L', colOffset: 8 }, { playerId: 'h2', units: [], side: 'L', colOffset: 0 }]
      : [{ playerId: 'h1', units: [], side: 'L', colOffset: 0 }];
    const stageId = 'act3autochess_m01';
    const b = new Battle({ seed: 5, kind: 'unite', stageId, data, timeLimit: 120, autoFinish: false, players,
      routes: wave.routes, spawns: wave.spawns });
    const stage = stageForKind(data.stages[stageId], 'unite');
    const walkable = (r, c) => { const g = stage.rows?.[r]?.[c]; const tile = g ? stage.tiles[g] : null; return !!(tile && tile.groundPassable); };
    let spawned = 0; const leaks = []; const offGround = [];
    b.on('enemySpawn', () => { spawned++; });
    b.on('enemyLeak', (ctx) => { const e = ctx?.enemy || ctx; if (e) leaks.push([Math.round(e.y), Math.round(e.x)]); });
    for (let i = 0; i < 5000 && !b.finished; i++) {
      b.step();
      for (const e of b.enemies) if (e.motion !== 'FLY' && !e.hidden && !walkable(Math.round(e.y), Math.round(e.x))) offGround.push(Math.round(e.y) + ',' + Math.round(e.x));
    }
    assert.ok(b.finished, helpers + ' helper(s): the battle ends');
    assert.equal(spawned, wave.spawns.length, helpers + ' helper(s): every planned unit spawned');
    assert.deepEqual(offGround, [], helpers + ' helper(s): ground units stay on walkable tiles');
    assert.ok(leaks.length === spawned, helpers + ' helper(s): every unit re-leaks');
    for (const [r, c] of leaks) assert.deepEqual([r, c], [9, 2], helpers + ' helper(s): the 联防 blue gate');
  }
});

test('tools/repair-third-unite.mjs is up to date (the data is its output)', () => {
  assert.ok(isUpToDate(data.config, data.waves), 'run node tools/repair-third-unite.mjs');
});
