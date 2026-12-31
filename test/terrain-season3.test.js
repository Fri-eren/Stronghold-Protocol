import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeBattle, chessRec, enemyRec } from './helpers/battleHarness.js';
import { terrainInfo } from '../public/js/ui/gameLogic/terrain.js';
import { terrainAt } from '../server/sim/content/devices.js';
import { stageForKind } from '../shared/stageVariant.js';
import { enemyStealthed } from '../server/sim/targeting.js';
import { MOVE_SCALE } from '../server/sim/constants.js';

const stages = JSON.parse(fs.readFileSync(new URL('../data/versions/act3autochess-v3_1/stages.json', import.meta.url)));
function tiles(stage, key, rect = { r0: 0, r1: 18, c0: 0, c1: 20 }) {
  const out = [];
  for (let r = rect.r0; r <= rect.r1; r++) for (let c = rect.c0; c <= rect.c1; c++) {
    if (stage.tiles[stage.rows[r]?.[c]]?.tileKey === key) out.push([r, c]);
  }
  return out;
}
const guard = chessRec({ id: 'test_guard', skill: null, stats: { atk: 0, maxHp: 10000, blockCnt: 0 } });
function battle(stage, kind, pos) {
  return makeBattle({ stage, kind, defs: { chess: { test_guard: guard }, enemies: { enemy_dummy: enemyRec({ hp: 1e7, atk: 0, speed: 1 }) } },
    units: [{ chessId: 'test_guard', row: pos[0], col: pos[1], abs: true }], autoFinish: false });
}

test('third-season terrain tips use tile identity even without special tags, in every map variant', () => {
  for (const [id, key, name] of [['04', 'tile_infection', '活性源石'], ['06', 'tile_mire', '沼泽'], ['12', 'tile_speedup', '优化模块'], ['09', 'tile_duel_grassland', '隐匿模块']]) {
    for (const kind of ['normal', 'unite', 'boss']) {
      const st = structuredClone(stageForKind(stages[`act3autochess_m${id}`], kind));
      for (const tile of Object.values(st.tiles)) delete tile.special;
      const positions = tiles(st, key);
      assert.ok(positions.length, `${id} ${kind}`);
      for (const [r, c] of positions) {
        const info = terrainInfo(st, r, c);
        assert.equal(info.name, name);
        if (id === '04') assert.match(info.lines.join(' '), /70.*20%.*20.*300/);
        if (id === '12') assert.match(info.lines.join(' '), /25.*1.5/);
      }
    }
  }
});

test('third-season mire applies stacks in real normal/unite/boss battles and clears on leaving', () => {
  for (const kind of ['normal', 'unite', 'boss']) {
    const st = stages.act3autochess_m06, variant = stageForKind(st, kind);
    const rect = kind === 'boss' ? { r0: 1, r1: 5, c0: 2, c1: 18 } : { r0: 9, r1: 12, c0: 2, c1: 10 };
    const pos = tiles(variant, 'tile_mire', rect)[0];
    const h = battle(st, kind, pos);
    h.step(2);
    const u = h.unit('test_guard');
    assert.equal(terrainAt(h.b, ...pos), 'mire');
    assert.equal(u.s.aspd, 95);
    h.run(2.1);
    assert.equal(u.s.aspd, 85);
    const clear = tiles(variant, 'tile_road', rect).find(([r, c]) => h.b.grid.canStand(r, c, 'melee'));
    assert.ok(h.b.relocate(u, ...clear));
    h.step(2);
    assert.equal(u.s.aspd, 100);
    assert.equal(u.findBuff('terrain:mire'), null);
  }
});

test('speedup uses authored parameters, applies on contact, does not stack and clears on exit', () => {
  const st = structuredClone(stages.act3autochess_m12);
  const pos = tiles(st, 'tile_speedup', { r0: 9, r1: 12, c0: 2, c1: 10 })[0];
  const tile = st.tiles[st.rows[pos[0]][pos[1]]];
  assert.deepEqual(tile.bb, { attack_speed: 25, move_speed: 1.5 });
  // Deliberately different parameters prove the live blackboard drives both the tip and the sim.
  tile.bb = { attack_speed: 37, move_speed: 1.8 };
  const h = battle(st, 'normal', pos);
  h.step(2);
  const u = h.unit('test_guard');
  assert.equal(u.s.aspd, 137);
  h.run(2);
  assert.equal(u.s.aspd, 137);
  const e = h.spawn('enemy_dummy', { pos, route: { motion: 'WALK', start: pos, end: pos, checkpoints: [{ type: 'WAIT', time: 99 }] } });
  h.step(2);
  assert.equal(e.s.moveSpeed, 1.8);
  assert.equal(e.s.aspd, 100);
  assert.equal(u.findBuff('terrain:speedup').mods.moveMul, undefined);
  assert.match(terrainInfo(st, ...pos).lines[0], /37.*1.8/);
  e.x = 5; e.y = 10;
  h.step(2);
  assert.equal(e.s.moveSpeed, 1);
  const clear = tiles(st, 'tile_road', { r0: 9, r1: 12, c0: 2, c1: 10 })[0];
  assert.ok(h.b.relocate(u, ...clear));
  h.step(2);
  assert.equal(u.s.aspd, 100);
});

test('concealment module hides both sides and clears on leaving', () => {
  const st = stages.act3autochess_m09;
  const pos = tiles(st, 'tile_duel_grassland', { r0: 9, r1: 12, c0: 2, c1: 10 })[0];
  const h = battle(st, 'normal', pos);
  h.step(2);
  const u = h.unit('test_guard');
  const e = h.spawn('enemy_dummy', { pos, route: { motion: 'WALK', start: pos, end: pos, checkpoints: [{ type: 'WAIT', time: 99 }] } });
  h.step(2);
  assert.equal(u.s.flags.stealth, true);
  assert.equal(enemyStealthed(e), true);
  const clear = tiles(st, 'tile_road', { r0: 9, r1: 12, c0: 2, c1: 10 })[0];
  assert.ok(h.b.relocate(u, ...clear));
  e.x = clear[1]; e.y = clear[0];
  h.step(2);
  assert.ok(!u.s.flags.stealth);
  assert.equal(enemyStealthed(e), false);
});

test('a ground enemy changes its actual walking speed when crossing an optimization module', () => {
  for (const kind of ['normal', 'unite', 'boss']) {
    const row = kind === 'boss' ? 2 : 9;
    const h = battle(stages.act3autochess_m12, kind, [row, 4]);
    const e = h.spawn('enemy_dummy', { pos: [row, 6], route: { motion: 'WALK', start: [row, 6], end: [row, 8], checkpoints: [] } });
    const baseStep = MOVE_SCALE * h.b.dt;
    const observed = new Set();
    let cleansed = false;
    for (let i = 0; i < 180 && e.alive; i++) {
      const x = e.x;
      if (!cleansed && x >= 7 && x < 7.25) {
        h.b.removeBuff(e, 'terrain:speedup');
        cleansed = true;
      }
      h.step(1);
      if (!e.alive || Math.round(x) !== Math.round(e.x)) continue;
      const col = Math.round(x);
      assert.ok(Math.abs(e.x - x - baseStep * (col === 7 ? 1.5 : 1)) < 1e-8, `${kind}: walking on column ${col}`);
      observed.add(col);
    }
    assert.deepEqual([...observed], [6, 7, 8], kind);
    assert.ok(cleansed, kind);
  }
});

test('third-season infection reads the tile blackboard without stage.special parameters', () => {
  const st = structuredClone(stages.act3autochess_m04);
  const pos = tiles(st, 'tile_infection', { r0: 9, r1: 12, c0: 2, c1: 10 })[0];
  st.tiles[st.rows[pos[0]][pos[1]]].bb = { damage: 113, atk: 0.3, attack_speed: 41, duration: 17 };
  const h = battle(st, 'normal', pos);
  h.step(2);
  const u = h.unit('test_guard');
  assert.equal(u.s.aspd, 141);
  assert.equal(u.findBuff('terrain:infection').mods.atkPct, 0.3);
  h.run(1.1);
  assert.equal(u.hp, u.s.maxHp - 113);
  const info = terrainInfo(st, ...pos);
  assert.match(info.lines.join(' '), /113.*30%.*41.*17/);
});
