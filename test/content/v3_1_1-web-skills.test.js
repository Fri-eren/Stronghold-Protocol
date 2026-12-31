import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { COLS } from '../../server/sim/constants.js';
import { DataSource } from '../../server/sim/simdata.js';
import { enemyRec, makeBattle } from '../helpers/battleHarness.js';

const version = getVersionData('act3autochess@V3_1_1');
const enemy = 'enemy_web_skill_test';
const data = new DataSource({
  ...version, enemies: { ...version.enemies, [enemy]: enemyRec({ key: enemy, hp: 10000, def: 0, speed: 0, atk: 0 }) },
}, null);

function field(chessId, skillIndex, ...allies) {
  const h = makeBattle({ data, units: [{ chessId, skillIndex, row: 10, col: 4 }, ...allies], autoFinish: false });
  h.step();
  return { h, unit: h.unit(chessId) };
}

function cast(h, unit, id) {
  assert.equal(unit.skill.id, id);
  assert.equal(unit.kit.skillSource, 'skills');
  const before = unit.skill.activations;
  assert.equal(unit.skill.activate('test', { free: true }), true);
  assert.equal(unit.skill.activations, before + 1);
  assert.deepEqual(h.b.errors, []);
}

test('all normal and elite selections resolve their own explicit skill spec', () => {
  for (const [base, code] of [['chess_char_1_20', 'caledo'], ['chess_char_2_24', 'bdhkgt']]) {
    for (const form of ['a', 'b']) for (const slot of [0, 1]) {
      const { unit } = field(`${base}_${form}`, slot);
      assert.equal(unit.skill.id, `skchr_${code}_${slot + 1}`);
      assert.equal(unit.kit.skillSource, 'skills');
      assert.equal(unit.kit.generic, undefined);
    }
  }
});

test('战地修整 heals once and the defense bonus expires', () => {
  const { h, unit } = field('chess_char_1_20_a', 0);
  const hp = unit.s.maxHp, defense = unit.s.def;
  unit.hp = hp / 2;
  cast(h, unit, 'skchr_caledo_1');
  assert.ok(Math.abs(unit.hp - hp * 0.6) < 1e-6);
  assert.equal(unit.s.def, defense * 1.3);
  assert.equal(unit.skill.activate('test', { free: true }), false);
  h.run(6.1);
  assert.ok(Math.abs(unit.hp - hp * 0.6) < 1e-6);
  assert.equal(unit.s.def, defense);
});

test('邻阵庇护 covers adjacent operators, expires and does not stack with itself', () => {
  const { h, unit } = field('chess_char_1_20_a', 1,
    { chessId: 'chess_char_1_20_b', row: 10, col: 5, skillIndex: 1 },
    { chessId: 'chess_char_2_24_a', row: 10, col: 7 });
  const near = h.unit('chess_char_1_20_b'), far = h.unit('chess_char_2_24_a');
  cast(h, unit, 'skchr_caledo_2');
  cast(h, near, 'skchr_caledo_2');
  for (const ally of [unit, near]) assert.equal(ally.s.physTakenMul, 0.8);
  assert.equal(far.s.physTakenMul, 1);
  h.run(8.1);
  for (const ally of [unit, near]) assert.equal(ally.s.physTakenMul, 1);
});

function enemies(h, unit, count) {
  unit.atkCd = 60;
  const targets = unit.rangeKeys.slice(0, count).map(key => h.spawn(enemy, { pos: [Math.floor(key / COLS), key % COLS] }));
  h.step();
  return targets;
}

test('弱点校射 hits the weakest valid enemy once with no pending basic attack', () => {
  const { h, unit } = field('chess_char_2_24_a', 0);
  const [strong, weak] = enemies(h, unit, 2);
  weak.hp = 3000;
  cast(h, unit, 'skchr_bdhkgt_1');
  assert.equal(strong.hp, 10000);
  assert.ok(Math.abs((3000 - weak.hp) - unit.s.atk * 1.4) < 1e-6);
  assert.equal(unit.skill.pending, false);
  assert.equal(unit.skill.attackOverride(), null);
});

test('交叉压制 affects three targets at most and repeated application refreshes the debuff', () => {
  const { h, unit } = field('chess_char_2_24_a', 1);
  const targets = enemies(h, unit, 4);
  cast(h, unit, 'skchr_bdhkgt_2');
  cast(h, unit, 'skchr_bdhkgt_2');
  assert.equal(targets.filter(target => target.s.aspd === 75).length, 3);
  assert.ok(targets.every(target => target.hp === 10000));
  assert.equal(unit.skill.attackOverride(), null);
  h.run(6.1);
  assert.ok(targets.every(target => target.s.aspd === 100));
});
