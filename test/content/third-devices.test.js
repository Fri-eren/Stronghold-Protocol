// test/content/third-devices.test.js — the third season's scene devices (阻隔工事 / 射击台 / 气流 / 沼泽控制 / 盟约寒风 /
// 盐坨子炮) and band map characters (外勤医疗 预备干员-医疗 / Touch).
//
// The stages were built from the client's map cells only (tools/build-third-maps.mjs), so devices / mapChars stayed [] and
// the arenas fought without their props, the bot planned without airflow and 外勤医疗's medic never stood on its slot.
// tools/repair-third-devices.mjs restores them from each arena prefab's predefines table (level_<id>_sub_01/02/03.bin),
// writes one layout per arena (devicesByKind / mapCharsByKind) and shared/stageVariant.js stageForKind() picks the
// arena. These tests re-decode the client levels and compare, check the placement against each arena's rows, then run
// the props in real battles (obstacle, airflow, mire parameters, map-character slots).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GEO } from '../../shared/constants.js';
import { stageForKind } from '../../shared/stageVariant.js';
import { buildDeployMap } from '../../shared/deployMap.js';
import { makeBattle, chessRec, enemyRec } from '../helpers/battleHarness.js';
import { Battle } from '../../server/sim/Battle.js';
import { getVersionData } from '../../server/data.js';
import { decodePredefines, decodeWaveDevices, planThirdDevices, applyWaveDevices, KINDS, STAGE_NUMBERS } from '../../tools/repair-third-devices.mjs';
import { spawnMapChar } from '../../server/sim/content/tokens.js';
import { MatchViews } from '../../server/match/match/views.js';
import { GameData } from '../../server/match/gamedata.js';
import { PHASE } from '../../shared/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LEVELS = path.join(ROOT, '../gamedata/client/levels');
const STAGES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/versions/act3autochess-v3_1/stages.json'), 'utf8'));
const MAP_IDS = STAGE_NUMBERS.map((n) => 'act3autochess_m' + n);
const RECT = { normal: GEO.NORMAL_RECT, unite: GEO.UNITE_RECT, boss: GEO.BOSS_RECT };
const inside = (rect, [r, c]) => r >= rect.r0 && r <= rect.r1 && c >= rect.c0 && c <= rect.c1;
const rowsOf = (stage, kind) => stage.rowsByKind[kind];
const tileAt = (stage, kind, [r, c]) => stage.tiles[rowsOf(stage, kind)[r][c]];
const guard = chessRec({ id: 'test_guard', skill: null, stats: { atk: 500, maxHp: 10000, blockCnt: 0 } });
const walker = enemyRec({ key: 'enemy_walker', hp: 1e6, atk: 100, speed: 1 });

test('third-season stages decode the same devices and map characters as the client level prefabs', () => {
  for (const id of MAP_IDS) {
    const stage = STAGES[id];
    assert.ok(stage, id);
    for (const kind of KINDS) {
      const file = path.join(LEVELS, 'level_' + id + '_' + kind.sub + '.bin');
      assert.ok(fs.existsSync(file), file + ' (the official client levels are required)');
      const decoded = decodePredefines(file);
      const devices = stage.devicesByKind[kind.kind];
      const mapChars = stage.mapCharsByKind[kind.kind];
      assert.equal(devices.length, decoded.devices.length, id + ' ' + kind.kind + ': device count');
      decoded.devices.forEach((inst, i) => {
        const got = devices[i];
        assert.equal(got.key, inst.key, id + ' ' + kind.kind + ' #' + i + ': key');
        assert.equal(got.alias, inst.alias, id + ' ' + kind.kind + ' #' + i + ': alias');
        assert.deepEqual(got.pos, [inst.pos[0] + kind.rowOffset, inst.pos[1]], id + ' ' + kind.kind + ' ' + inst.alias + ': board position');
        assert.equal(got.dir, inst.dir, id + ' ' + kind.kind + ' ' + inst.alias + ': direction');
        assert.equal(got.hidden, inst.hidden, id + ' ' + kind.kind + ' ' + inst.alias + ': hidden');
        assert.equal(got.active, !inst.hidden, id + ' ' + kind.kind + ' ' + inst.alias + ': active = not hidden');
      });
      assert.equal(mapChars.length, decoded.mapChars.length, id + ' ' + kind.kind + ': map character count');
      decoded.mapChars.forEach((inst, i) => {
        const got = mapChars[i];
        assert.equal(got.key, inst.key, id + ' ' + kind.kind + ' mapChar #' + i + ': key');
        assert.equal(got.alias, inst.alias, id + ' ' + kind.kind + ' mapChar #' + i + ': alias');
        assert.deepEqual(got.pos, [inst.pos[0] + kind.rowOffset, inst.pos[1]], id + ' ' + kind.kind + ' ' + inst.alias + ': board position');
        assert.equal(got.dir, inst.dir, id + ' ' + kind.kind + ' ' + inst.alias + ': direction');
        assert.equal(got.hidden, inst.hidden, id + ' ' + kind.kind + ' ' + inst.alias + ': hidden');
      });
    }
    // the ordinary arena is also the default variant direct readers see (prep board, bot, renderer stage record)
    assert.deepEqual(stage.devices, stage.devicesByKind.normal, id + ': devices = the ordinary arena');
    assert.deepEqual(stage.mapChars, stage.mapCharsByKind.normal, id + ': mapChars = the ordinary arena');
  }
});

test('tools/repair-third-devices.mjs is idempotent (stages.json is the tool output)', () => {
  const plan = planThirdDevices({ levels: LEVELS, check: true });
  assert.deepEqual(plan.changes, [], 'the generated devices / mapChars / special are stale');
  assert.deepEqual(plan.unknownKeys, [], 'a decoded device has no role/stats template');
  for (const map of plan.maps) {
    assert.equal(map.devices.normal.length, STAGES[map.id].devicesByKind.normal.length, map.id);
    assert.equal(map.mapChars.boss.length, STAGES[map.id].mapCharsByKind.boss.length, map.id);
  }
});

test('stageForKind picks the arena and leaves the previous seasons untouched', () => {
  const legacy = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/versions/act2autochess-v2_1/stages.json'), 'utf8')).act2autochess_m01;
  for (const kind of ['normal', 'unite', 'boss']) assert.equal(stageForKind(legacy, kind), legacy, 'a record without rowsByKind is returned as-is');
  for (const id of MAP_IDS) {
    const stage = STAGES[id];
    for (const kind of ['normal', 'unite', 'boss']) {
      const variant = stageForKind(stage, kind);
      assert.deepEqual(variant.rows, stage.rowsByKind[kind], id + ' ' + kind + ': rows');
      assert.equal(variant.sceneId, stage.sceneByKind[kind], id + ' ' + kind + ': scene');
      assert.equal(variant.mapVariant, kind);
      assert.deepEqual(variant.devices, stage.devicesByKind[kind], id + ' ' + kind + ': devices');
      assert.deepEqual(variant.mapChars, stage.mapCharsByKind[kind], id + ' ' + kind + ': mapChars');
    }
    assert.deepEqual(stageForKind(stage, 'hidden').devices, stage.devicesByKind.boss, id + ': 隐秘核心 uses the 首领 arena');
    assert.deepEqual(stageForKind(stageForKind(stage, 'unite'), 'normal').devices, stage.devicesByKind.normal, id + ': a variant can be re-selected');
  }
});

test('every device stands on its arena: crates and 射击台 on low ground inside the field, flow/mire/wind markers on the row above it', () => {
  for (const id of MAP_IDS) {
    const stage = STAGES[id];
    for (const { kind } of KINDS) {
      const rect = RECT[kind];
      for (const d of stage.devicesByKind[kind]) {
        assert.ok(d.pos[0] >= 0 && d.pos[0] < GEO.ROWS && d.pos[1] >= 0 && d.pos[1] < GEO.COLS, id + ' ' + kind + ' ' + d.alias + ': off the board');
        if (d.role === 'crate' || d.role === 'platform') {
          assert.ok(inside(rect, d.pos), id + ' ' + kind + ' ' + d.alias + ': a prop inside the arena');
          assert.equal(tileAt(stage, kind, d.pos).height, 'LOW', id + ' ' + kind + ' ' + d.alias + ': props stand on low ground');
        } else {
          // the flow machine / 沼泽控制 / 盟约寒风 / 盐坨子炮 stand on the separator row just outside the arena
          assert.equal(d.pos[0], rect.r1 + 1, id + ' ' + kind + ' ' + d.alias + ': boundary row');
          assert.ok(d.pos[1] >= rect.c0 && d.pos[1] <= rect.c1, id + ' ' + kind + ' ' + d.alias + ': boundary column');
        }
        assert.ok(d.stats && d.stats.maxHp > 0, id + ' ' + kind + ' ' + d.alias + ': stats');
        if (d.rangeGrid) {
          assert.ok(Array.isArray(d.rangeTiles) && d.rangeTiles.length > 0, id + ' ' + kind + ' ' + d.alias + ': rangeTiles');
          for (const [r, c] of d.rangeTiles) assert.ok(r >= 0 && r < GEO.ROWS && c >= 0 && c < GEO.COLS);
        } else {
          assert.equal(d.rangeTiles, null, id + ' ' + kind + ' ' + d.alias + ': no range grid');
        }
        if (d.role === 'blower') {
          assert.equal(d.dir, 'DOWN', id + ' ' + kind + ' ' + d.alias + ': 气流 blows into the arena');
          assert.deepEqual(d.rangeTiles, [0, 1, 2, 3].map((n) => [d.pos[0] - n, d.pos[1]]), id + ' ' + kind + ' ' + d.alias + ': four tiles down');
        }
      }
      for (const m of stage.mapCharsByKind[kind]) {
        assert.ok(inside(rect, m.pos), id + ' ' + kind + ' ' + m.alias + ': map character inside the arena');
        assert.equal(m.hidden, true, id + ' ' + kind + ' ' + m.alias + ': hidden until 外勤医疗 places it');
        assert.ok(m.dir === 'RIGHT' || m.dir === 'LEFT', id + ' ' + kind + ' ' + m.alias + ': a horizontal facing');
      }
    }
  }
  // m02's 阻隔工事/射击台 are hidden in the official level (the 模拟战场演变 cards switch them on): no active props there.
  assert.equal(STAGES.act3autochess_m02.devicesByKind.normal.filter((d) => d.role === 'crate' || d.role === 'platform').every((d) => !d.active), true);
  // m03's 射击台 stand on low ground — two of them on floor tiles the legend does not make deployable — and the deploy
  // map turns each of their tiles into a ranged-only cell (the official 射击台 rule).
  const m03 = STAGES.act3autochess_m03;
  const platforms = m03.devicesByKind.normal.filter((d) => d.role === 'platform');
  assert.equal(platforms.length, 4);
  const deploy = buildDeployMap(m03, {});
  for (const d of platforms) {
    assert.equal(tileAt(m03, 'normal', d.pos).height, 'LOW', d.alias);
    assert.equal(deploy.get(d.pos.join(',')), 'ranged', d.alias);
  }
  assert.equal(platforms.filter((d) => tileAt(m03, 'normal', d.pos).buildable === 'NONE').length, 2, 'the floor pair');
});

test('the derived special blocks are the device skill numbers (tile terrain keeps its own blackboard)', () => {
  const m05 = STAGES.act3autochess_m05;
  assert.deepEqual(Object.keys(m05.special), ['blower']);
  assert.deepEqual(m05.special.blower.rangeGrid, [[0, 0], [0, 1], [0, 2], [0, 3]]);
  assert.deepEqual(m05.special.blower.bb, {
    'blower_s_character[equal].atk': 0.3, 'blower_s_character[vertical].atk': 0, 'blower_s_character[opposite].atk': -0.3,
    'blower_s_enemy[equal].move_speed': 0.5, 'blower_s_enemy[opposite].move_speed': -0.5,
  });
  const m06 = STAGES.act3autochess_m06;
  assert.deepEqual(m06.special, {
    mire: { source: 'trap_098_mire', intervalSec: 1, aspdPerStack: -0.05, moveMulPerStack: -0.05, maxStacks: 10, heavyWeight: 3, clearedOnLeave: true },
  });
  // 感染 / 优化 / 隐匿 are tile-borne blackboards in the third season: copying them into special would OVERRIDE the live
  // tile values (shared/terrain.js terrainBlackboard), so no arena writes special.infection / special.speedup.
  for (const id of ['act3autochess_m04', 'act3autochess_m12', 'act3autochess_m09']) assert.deepEqual(STAGES[id].special, {}, id);
  // m10's 盐坨子炮 has no season-2 record: its official character_table stats are kept and the cannon role carries the
  // attack geometry of the official tables + PRTS (see the hazard test below).
  const cnnon = STAGES.act3autochess_m10.devicesByKind.normal.find((d) => d.key === 'trap_196_cnnon');
  assert.ok(cnnon, 'm10 盐坨子炮');
  assert.equal(cnnon.role, 'cannon');
  assert.equal(cnnon.shellOffset, 4);
  assert.equal(cnnon.splashRadius, 1.5);
  assert.deepEqual(cnnon.stats, { maxHp: 30000, atk: 1200, def: 3000, res: 0, bat: 6, aspd: 100, blockCnt: 0 });
  assert.equal(cnnon.skill.skillId, 'sktok_cnnon');
});

test('a real normal / unite / boss battle loads only its own arena devices', () => {
  const stage = STAGES.act3autochess_m01;
  const kinds = ['normal', 'unite', 'boss'];
  const built = {};
  for (const kind of kinds) {
    const h = makeBattle({ stage, kind, content: 'none', autoFinish: false, timeLimit: 30 });
    h.step(1);
    built[kind] = h;
    assert.deepEqual(h.b.stage.devices.map((d) => [d.row, d.col]), stage.devicesByKind[kind].map((d) => d.pos), kind + ': the arena layout');
  }
  const crateAt = (h, r, c) => h.b.unitAt(r, c)?.defId ?? null;
  // the ordinary arena's crates are (11,5), (10,5), (10,6); the 联防 arena adds the right half's (11,13), (10,13), (10,14)
  assert.equal(crateAt(built.normal, 11, 5), 'trap_1105_accrate');
  assert.equal(crateAt(built.normal, 10, 13), null, 'the ordinary field must not load the 联防 arena crate');
  assert.equal(crateAt(built.unite, 10, 13), 'trap_1105_accrate', 'the 联防 field keeps its right half');
  // the 首领 arena stands at rows 3-5: its crates never appear on the other fields, and they do appear here
  assert.equal(crateAt(built.boss, 3, 5), 'trap_1105_accrate');
  for (const kind of ['normal', 'unite']) assert.equal(crateAt(built[kind], 3, 5), null, kind + ': no 首领 arena crate');
  assert.equal(crateAt(built.boss, 11, 5), null, 'the 首领 field must not load the ordinary arena crate');
  // the ordinary arena's 盟约寒风 position differs from the 联防 arena's: a flat device array would leak it
  const windPositions = (kind) => stage.devicesByKind[kind].filter((d) => d.role === 'coldWind').map((d) => d.pos.join(','));
  assert.deepEqual(windPositions('normal'), ['13,5']);
  assert.deepEqual(windPositions('unite'), ['13,8', '13,16']);
  assert.deepEqual(built.unite.b.stage.devices.filter((d) => d.raw.role === 'coldWind').map((d) => [d.row, d.col]), [[13, 8], [13, 16]]);
});

test('阻隔工事 is a real obstacle: an enemy walks around it or, forced onto it, is blocked and breaks it (m03 普通)', () => {
  const stage = STAGES.act3autochess_m03;
  const route = { motion: 'WALK', start: [10, 6], end: [10, 9], checkpoints: [] };
  const h = makeBattle({ stage, kind: 'normal', defs: { enemies: { enemy_walker: walker } }, enemies: [{ key: 'enemy_walker', route }], content: 'none', autoFinish: false, timeLimit: 60 });
  h.step(1);
  const crate = h.b.unitAt(10, 9);
  assert.ok(crate && crate.defId === 'trap_1105_accrate', 'the crate unit spawned on its stage tile');
  assert.equal(h.b.grid.isCrate(10, 9), true, 'the tile carries the CRATE obstacle bit');
  assert.equal(h.b.grid.groundPassable(10, 9), false, 'nothing may stand on it');
  const seen = new Set();
  h.b.on('tick', () => { for (const e of h.b.enemies) seen.add(Math.round(e.y) + ',' + Math.round(e.x)); });
  assert.ok(h.runUntil(() => h.b.enemies.some((e) => e.blockedBy), 20), 'the enemy walks into the crate and is blocked');
  assert.ok(h.hooksOf('blocked').some((c) => c.blocker === crate && c.enemy), 'blocked hook names the crate');
  assert.ok(seen.has('10,9'), 'the enemy reached the crate tile');
  h.run(6);
  assert.equal(crate.alive, false, 'the blocked enemy destroys the 阻隔工事');
});

test('射击台 blocks low ground and raises it; hidden 阻隔工事 / 射击台 stay off until a map card switches them on', () => {
  const m03 = STAGES.act3autochess_m03;
  const h = makeBattle({ stage: m03, kind: 'normal', content: 'none', autoFinish: false, timeLimit: 30 });
  h.step(1);
  const platform = m03.devicesByKind.normal.find((d) => d.role === 'platform');
  assert.equal(h.b.grid.isBlocked(platform.pos[0], platform.pos[1]), true, 'the 射击台 is a hard obstacle');
  assert.ok(h.b._elevated?.has(platform.pos[0] * GEO.COLS + platform.pos[1]), 'an operator on it stands elevated');
  // the deploy map makes a 射击台 tile ranged-only even where the legend says the tile is not deployable
  const deploy = buildDeployMap(m03, {});
  assert.equal(deploy.get(platform.pos.join(',')), 'ranged');
  // m02's props are hidden: no device unit spawns, and a map card alias brings the 射击台 back as a ranged tile
  const m02 = STAGES.act3autochess_m02;
  const m02Battle = makeBattle({ stage: m02, kind: 'normal', content: 'none', autoFinish: false, timeLimit: 30 });
  m02Battle.step(1);
  assert.equal(m02Battle.b.allyUnits.filter((u) => u.kind === 'device').length, 0, 'm02 starts without props');
  const before = buildDeployMap(m02, {}), after = buildDeployMap(m02, { deviceOverrides: { 'trap_1106_achplat#001': true } });
  assert.equal(before.get('12,4'), 'melee');
  assert.equal(after.get('12,4'), 'ranged', '模拟战场演变·模式二 switches 射击台#001 on');
});

test('气流 gives the operators and enemies on the flow their own-direction bonus (m05 普通)', () => {
  const stage = STAGES.act3autochess_m05;
  const run = (dir, row, col) => {
    const h = makeBattle({ stage, kind: 'normal', defs: { chess: { test_guard: guard } }, units: [{ chessId: 'test_guard', row, col, dir }], autoFinish: false, timeLimit: 30 });
    h.step(2);
    return h.unit('test_guard');
  };
  // the 源石流发生装置 stand on the separator row 13 facing DOWN; their flow covers rows 12..10 of the same column
  assert.equal(run('DOWN', 10, 5).s.atk, 650, 'with the flow: ATK +30%');
  assert.equal(run('UP', 10, 5).s.atk, 350, 'against the flow: ATK −30%');
  assert.equal(run('RIGHT', 10, 5).s.atk, 500, 'across the flow: unchanged');
  assert.equal(run('DOWN', 10, 9).s.atk, 650, 'the second machine covers column 9');
  // enemies: moving with the flow is faster, against it slower
  const speedRun = (start, end) => {
    const h = makeBattle({ stage, kind: 'normal', defs: { enemies: { enemy_walker: walker } }, enemies: [{ key: 'enemy_walker', route: { motion: 'WALK', start, end, checkpoints: [] } }], autoFinish: false, timeLimit: 30 });
    const speeds = new Set();
    h.b.on('tick', () => { for (const e of h.b.enemies) speeds.add(e.s.moveSpeed); });
    h.run(2.5);
    return speeds;
  };
  assert.ok(speedRun([12, 5], [9, 5]).has(1.5), 'moving with the flow: move speed ×1.5');
  assert.ok(speedRun([9, 5], [12, 5]).has(0.5), 'moving against the flow: move speed ×0.5');
});

test('沼泽控制 special drives the mire (m06): the derived block is what the battle applies', () => {
  const m06 = STAGES.act3autochess_m06;
  const rows = rowsOf(m06, 'normal');
  const mire = [];
  for (let r = RECT.normal.r0; r <= RECT.normal.r1; r++) for (let c = RECT.normal.c0; c <= RECT.normal.c1; c++) if (m06.tiles[rows[r][c]]?.tileKey === 'tile_mire') mire.push([r, c]);
  assert.ok(mire.length > 0, 'm06 has 沼泽 tiles');
  const derived = m06.special.mire;
  assert.equal(derived.source, 'trap_098_mire');
  const battle = (stage) => {
    const h = makeBattle({ stage, kind: 'normal', defs: { chess: { test_guard: guard } }, units: [{ chessId: 'test_guard', row: mire[0][0], col: mire[0][1] }], autoFinish: false, timeLimit: 30 });
    h.step(2);
    return h.unit('test_guard');
  };
  assert.equal(battle(m06).s.aspd, 95, 'one 陷入沼泽 layer: ASPD −5');
  const half = structuredClone(m06);
  half.special.mire.aspdPerStack = -0.1;
  assert.equal(battle(half).s.aspd, 90, 'the stage special (not a hard-coded number) sets the per-layer ASPD');
});

test('外勤医疗 map characters spawn on their arena slot in real battles (m01 普通 / 联防 / 首领)', () => {
  const data = getVersionData('act3autochess@V3_1');
  const stage = data.stages.act3autochess_m01;
  const medicAt = (kind, opts = {}) => {
    const h = makeBattle({ data, stage, kind, bandId: 'band_amedic', autoFinish: false, timeLimit: 30, ...opts });
    h.step(1);
    return h.b.allyUnits.filter((u) => u.kind === 'token' && u.alive).map((u) => [u.defId, u.tileR, u.tileC, u.dir]);
  };
  // ordinary arena: the reserve medic takes the (10,2) slot; one player, no elites
  assert.deepEqual(medicAt('normal'), [['char_605_cmedic', 10, 2, 'RIGHT']]);
  // 首领 arena: two elites bring Touch; the left half's slot is (3,2) and its record's alias is #3
  const elites = [{ chessId: 'chess_char_1_02_b', row: 10, col: 3 }, { chessId: 'chess_char_1_02_b', row: 11, col: 3 }];
  const boss = medicAt('boss', { units: elites });
  assert.deepEqual(boss, [['char_613_acmedc', 3, 2, 'RIGHT']]);
  assert.ok(stage.mapCharsByKind.boss.some((m) => m.alias === 'char_613_acmedc#3' && m.pos.join(',') === '3,2'));
  // 联防: the second player's Touch stands on the _multi_only slot (10,10)
  const players = [
    { playerId: 'L', seat: 0, side: 'L', colOffset: 0, bonds: {}, bandId: null, playerEffects: [], units: [] },
    { playerId: 'R', seat: 1, side: 'R', colOffset: 8, bonds: {}, bandId: 'band_amedic', playerEffects: [], units: [
      { uid: 1, kind: 'chess', chessId: 'chess_char_1_02_b', row: 10, col: 3 },
      { uid: 2, kind: 'chess', chessId: 'chess_char_1_02_b', row: 11, col: 3 },
    ] },
  ];
  const unite = medicAt('unite', { players });
  assert.deepEqual(unite, [['char_605_cmedic', 10, 2, 'RIGHT'], ['char_613_acmedc', 10, 10, 'RIGHT']]);
  // the stage record a battle sees carries the arena's list (tokens.spawnMapChar reads stage.raw.mapChars)
  const h = makeBattle({ data, stage, kind: 'unite', players, autoFinish: false, timeLimit: 30 });
  assert.deepEqual(h.b.stage.raw.mapChars, stage.mapCharsByKind.unite);
});

test('boss wave templates carry the predefined trap positions their branches activate by alias (act3autochess_h07_04_s)', () => {
  const waves = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/versions/act3autochess-v3_1/waves.json'), 'utf8'));
  const plan = planThirdDevices({ levels: LEVELS, check: true });
  // every third-season boss/hidden template whose client level has predefined tokens is in scope (the route import carries
  // the solo h07_04_s and, since the routes replay, the non-solo h07_04 as well)
  assert.deepEqual(plan.plannedWaves, ['act3autochess_h07_04', 'act3autochess_h07_04_s']);
  assert.deepEqual(plan.wavesChanges, []);
  const first = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/versions/act2autochess-v2_1/waves.json'), 'utf8'));
  for (const id of plan.plannedWaves) {
    const wave = waves[id];
    assert.ok(wave, id);
    // the devices are the client level's tokenInsts translated by the boss level offset [1,2]
    const expected = decodeWaveDevices(path.join(LEVELS, 'level_' + id + '.bin'));
    assert.deepEqual(wave.devices, expected, id + ': devices');
    assert.deepEqual(wave.devices.map((d) => [d.alias, d.pos]), [
      ['trap_039_dstnta#1', [5, 9]], ['trap_039_dstnta#2', [5, 11]], ['trap_039_dstnta#3', [3, 9]], ['trap_039_dstnta#4', [3, 11]],
    ], id);
    // the same official prefab in the first season: identical records (the shape waves.json devices use)
    assert.deepEqual(wave.devices, first['act1autochess_' + id.replace('act3autochess_', '')].devices, id + ': first-season shape');
    // 昆图斯's 断裂生殖 (SummonTentac, server/sim/content/bosses.js) places a tentacle on the DEVICE of each branch action:
    // every trap alias a branch names must resolve here, or the cast falls back to a random operator position.
    const refs = new Set();
    const walk = (value) => {
      if (Array.isArray(value)) { for (const v of value) walk(v); return; }
      if (!value || typeof value !== 'object') return;
      if (typeof value.key === 'string' && /^trap_.*#/.test(value.key)) refs.add(value.key);
      for (const v of Object.values(value)) walk(v);
    };
    walk(wave.branches);
    assert.deepEqual([...refs].sort(), ['trap_039_dstnta#1', 'trap_039_dstnta#2', 'trap_039_dstnta#3', 'trap_039_dstnta#4'], id);
    for (const alias of refs) assert.ok(wave.devices.some((d) => d.alias === alias), id + ' ' + alias + ' resolves to a device');
    for (const phase of wave.branches.dslily_dstnta) {
      assert.ok(phase.length > 0);
      for (const action of phase) assert.ok(wave.devices.find((d) => d.alias === action.key)?.pos, id + ' ' + action.key + ': tentacle position');
    }
  }
  // the writer helper changes exactly the devices field of the planned templates and nothing else
  const wave = waves['act3autochess_h07_04_s'];
  const fixture = { t: { kind: 'boss', devices: [], routes: [{ start: [1, 2] }], spawns: [{ key: 'enemy_x' }] } };
  applyWaveDevices(fixture, new Map([['t', wave.devices]]));
  assert.deepEqual(fixture.t.devices, wave.devices);
  assert.deepEqual(fixture.t.routes, [{ start: [1, 2] }]);
  assert.deepEqual(fixture.t.spawns, [{ key: 'enemy_x' }]);
});

test('spawnMapChar and the prep view resolve the arena slot (the mechanism that silently failed without mapChars)', () => {
  const data = getVersionData('act3autochess@V3_1');
  const stage = data.stages.act3autochess_m01;
  // the sim-side entry: a spawn at the arena slot, non-null and on a field tile of that arena
  for (const [kind, expected] of [['normal', [10, 2]], ['boss', [3, 2]]]) {
    const h = makeBattle({ data, stage, kind, content: 'none', autoFinish: false, timeLimit: 30 });
    h.step(1);
    const u = spawnMapChar(h.b, 'p1', 'char_605_cmedic');
    assert.ok(u, kind + ': spawnMapChar returned no unit (the silent failure the missing mapChars caused)');
    assert.deepEqual([u.tileR, u.tileC], expected, kind + ': arena slot');
    assert.equal(h.b.grid.inRect(u.tileR, u.tileC), true, kind + ': the slot is on the field');
  }
  // the prep view: the team-medic holder's board shows one reserve medic on the (10,2) slot
  const gd = new GameData(data, 'mode_single_normal');
  const view = { stage, gd, phase: PHASE.PREP, teamMedicGranted: () => true };
  // a PlayerState answers commandTreasurePrepUnits (the 寻宝人 command); this stub holds none of that command's treasures
  const ps = { playerId: 'p1', alive: true, commandTreasurePrepUnits: () => [] };
  const units = MatchViews.prototype.prepMapChars.call(view, ps);
  assert.equal(units.length, 1, 'the prep board shows the 外勤医疗 medic');
  assert.deepEqual([units[0].defId, units[0].y, units[0].x, units[0].dir, units[0].area], ['char_605_cmedic', 10, 2, 'RIGHT', 'board']);
  // without the team grant nobody holds band_amedic: no map character is shown (the empty answer is the band rule)
  const without = { ...view, teamMedicGranted: () => false };
  assert.deepEqual(MatchViews.prototype.prepMapChars.call(without, ps), []);
});

test('a Battle built the production way (data.getStage -> normalized stage) fights on its own arena', () => {
  // The production path hands Battle the stage from data.getStage, which is already normalized (simdata.normalizeStage
  // keeps `.raw`): a battle must switch the arena on the authored record before normalizing, or every field would deploy
  // the ordinary arena's devices. This is the end-to-end guard for that path (the raw-record tests above bypass it).
  const data = getVersionData('act3autochess@V3_1');
  const expected = { normal: { devices: 4, crates: 3, mapChars: 2 }, unite: { devices: 8, crates: 6, mapChars: 4 }, boss: { devices: 8, crates: 6, mapChars: 4 } };
  for (const kind of ['normal', 'unite', 'boss']) {
    const b = new Battle({ kind, stageId: 'act3autochess_m01', data, players: [], spawns: [], timeLimit: 1, autoFinish: false });
    b.start();
    assert.equal(b.stage.devices.length, expected[kind].devices, kind + ': arena device records');
    let crates = 0;
    for (let r = 0; r < GEO.ROWS; r++) for (let c = 0; c < GEO.COLS; c++) if (b.grid.isCrate(r, c)) crates++;
    assert.equal(crates, expected[kind].crates, kind + ': CRATE obstacle cells');
    assert.equal(b.allyUnits.filter((u) => u.kind === 'device').length, expected[kind].crates, kind + ': spawned 阻隔工事');
    assert.equal(b.stage.mapChars.length, expected[kind].mapChars, kind + ': arena map characters');
    assert.equal(b.stage.mapVariant, kind, kind + ': arena variant');
  }
  // the hidden core plays the boss arena
  const hidden = new Battle({ kind: 'hidden', stageId: 'act3autochess_m01', data, players: [], spawns: [], timeLimit: 1, autoFinish: false });
  hidden.start();
  assert.equal(hidden.stage.mapVariant, 'boss');
  assert.equal(hidden.stage.devices.length, expected.boss.devices);
  // the previous seasons have one authored arena: their device list is unchanged by the arena selection
  const legacy = getVersionData('act2autochess');
  const authored = legacy.stages.act1autochess_m01;
  assert.equal(authored.devices.length, 17);
  const old = new Battle({ kind: 'boss', stageId: 'act1autochess_m01', data: legacy, players: [], spawns: [], timeLimit: 1, autoFinish: false });
  old.start();
  assert.equal(old.stage.devices.length, authored.devices.length, 'the previous season keeps every authored device');
  assert.equal(old.stage.mapVariant ?? null, null);
});

test('m10 盐坨子炮 is a timed cannon hazard: a fixed landing tile, 1.5 splash, 100 % ATK physical every 6 s', () => {
  const m10 = STAGES.act3autochess_m10;
  const cannon = m10.devicesByKind.normal.find((d) => d.role === 'cannon');
  // the cannon stands on the separator row OUTSIDE the battle rect (13,6); only its landing tile is on the field
  assert.deepEqual(cannon.pos, [13, 6]);
  assert.equal(cannon.dir, 'DOWN');
  assert.equal(cannon.shellOffset, 4, 'level 1: the landing tile is the 4th tile in front (PRTS)');
  assert.equal(cannon.splashRadius, 1.5);
  const battle = (units, opts = {}) => makeBattle({ stage: m10, kind: 'normal', defs: { chess: { test_guard: guard } }, units, autoFinish: false, timeLimit: 30, ...opts });
  const op = (r, c) => ({ chessId: 'test_guard', row: r, col: c });
  const h = battle([op(9, 6), op(11, 6)]);
  h.step(1);
  assert.equal(h.b.grid.inRect(13, 6), false, 'the cannon position is outside the 普通 battle rect');
  assert.equal(h.b.grid.inRect(9, 6), true, 'its landing tile is on the field');
  const [near, far] = h.b.allyUnits.filter((u) => u.kind === 'op').sort((a, b) => a.tileR - b.tileR);
  h.run(5.5);
  assert.equal(near.hp, 10000, 'no shell before the first 6 s charge');
  h.run(1); // t = 6.5
  assert.equal(near.hp, 9000, 'first shell: 1200 ATK − 200 DEF = 1000 physical damage');
  const shot = h.eventsOf('fx').find((e) => e[1] === 'cannonShell');
  assert.deepEqual(shot?.slice(2, 4), [6, 9]);
  // the drawn shell leaves the cannon's own tile (13,6) and flies `t` game seconds; the damage stays on the shot
  assert.deepEqual([shot[4].fx0, shot[4].fy0], [6, 13]);
  assert.ok(shot[4].t > 0, 'a drawn flight time');
  assert.equal(far.hp, 10000, 'two tiles from the landing tile: outside the 1.5 splash');
  h.run(6); // t = 12.5
  assert.equal(near.hp, 8000, 'one shell every 6 s');
  assert.equal(h.b.enemies.length, 0, 'the cannon is no enemy unit (nothing to clear, no leak)');
  assert.equal(h.b.total, 0);
  assert.equal(h.b.leakedCount, 0);
  // camouflage (stealth) does not protect from the shell: PRTS 无视迷彩
  const hs = battle([op(9, 6)]);
  hs.step(1);
  const stealth = hs.unit('test_guard');
  hs.b.addBuff(stealth, { key: 'test:stealth', flags: { stealth: true } });
  assert.equal(stealth.s.flags.stealth, true);
  hs.run(6.5);
  assert.equal(stealth.hp, 9000, 'a camouflaged operator is hit too');
  // summons are allied units as well, flying ones included (可对空)
  const tokenDef = { tokenId: 'test_tok', kind: 'summon', name: 'tok', position: 'ALL', rangeGrid: [[0, 0]], skill: null,
    stats: { maxHp: 5000, atk: 0, def: 0, res: 0, blockCnt: 0, baseAttackTime: 1, attackSpeed: 100, moveSpeed: 1, massLevel: 0, lpr: 0, tauntLevel: 0, hpRecoveryPerSec: 0, rangeRadius: 0, motion: 'WALK' } };
  const ht = makeBattle({ stage: m10, kind: 'normal', defs: { chess: { test_guard: guard }, tokens: { test_tok: tokenDef } },
    units: [op(11, 3), { kind: 'token', tokenId: 'test_tok', row: 9, col: 7 }], autoFinish: false, timeLimit: 30 });
  ht.step(1);
  const tok = ht.b.allyUnits.find((u) => u.kind === 'token');
  assert.ok(tok, 'the summon deploys');
  tok.motion = 'FLY'; // a flying allied summon
  ht.run(6.5);
  assert.equal(tok.hp, 3800, 'the shell hits a flying summon on a splash tile');
  // the 首领 arena: cannon (6,6) outside BOSS_RECT, landing (2,6) inside it
  const hb = makeBattle({ stage: m10, kind: 'boss', defs: { chess: { test_guard: guard } }, units: [{ chessId: 'test_guard', row: 2, col: 6, abs: true }], autoFinish: false, timeLimit: 30 });
  hb.step(1);
  assert.equal(hb.b.grid.inRect(6, 6), false);
  assert.equal(hb.b.grid.inRect(2, 6), true);
  const bossOp = hb.b.allyUnits.find((u) => u.kind === 'op');
  hb.run(6.5);
  assert.equal(bossOp.hp, 9000, 'the 首领 cannon shells its own landing tile');
  // an inactive cannon (map card) or an off-field landing tile fires nothing
  const off = structuredClone(m10);
  for (const list of [off.devices, off.devicesByKind.normal]) { const d = list.find((x) => x.role === 'cannon'); d.active = false; d.hidden = true; }
  const hi = makeBattle({ stage: off, kind: 'normal', defs: { chess: { test_guard: guard } }, units: [op(9, 6)], autoFinish: false, timeLimit: 30 });
  hi.step(1);
  const offOp = hi.b.allyUnits.find((u) => u.kind === 'op');
  hi.run(7);
  assert.equal(offOp.hp, 10000, 'an inactive cannon does not fire');
  const out = structuredClone(m10);
  for (const list of [out.devices, out.devicesByKind.normal]) { const d = list.find((x) => x.role === 'cannon'); d.dir = 'UP'; }
  const ho = makeBattle({ stage: out, kind: 'normal', defs: { chess: { test_guard: guard } }, units: [op(9, 6)], autoFinish: false, timeLimit: 30 });
  ho.step(1);
  const outOp = ho.b.allyUnits.find((u) => u.kind === 'op');
  ho.run(7);
  assert.equal(outOp.hp, 10000, 'a landing tile off the field (facing UP → row 17) fires nothing');
  // the battle still clears normally: the cannon is no enemy, so it can neither hold the field nor leak
  const hc = makeBattle({ stage: m10, kind: 'normal', autoFinish: true, timeLimit: 30 });
  hc.run(7);
  assert.equal(hc.result().reason, 'cleared');
  assert.equal(hc.result().perPlayer.p1.leaked.length, 0);
  assert.equal(hc.b.enemies.length, 0);
  // the previous seasons have no cannon role: their battles are untouched
  const legacy = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/versions/act2autochess-v2_1/stages.json'), 'utf8'));
  assert.equal(Object.values(legacy).some((s) => (s.devices || []).some((d) => d.role === 'cannon')), false);
  const hl = makeBattle({ stageId: 'act2autochess_m01', defs: { chess: { test_guard: guard } }, units: [op(10, 5)], autoFinish: false, timeLimit: 30 });
  hl.step(1);
  const legacyOp = hl.b.allyUnits.find((u) => u.kind === 'op');
  hl.run(7);
  assert.equal(legacyOp.hp, 10000, 'no cannon shells in the previous season');
  assert.equal(hl.eventsOf('fx').filter(([, p]) => p?.kind === 'cannonShell').length, 0);
});
