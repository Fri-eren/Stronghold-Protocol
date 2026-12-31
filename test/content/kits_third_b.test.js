// Third-season shop kit tests, batch B (ops/ver-bluep, ver-frostl, ver-meteo, ver-cammou; leto / bison are covered by
// kits_third_a). Every case runs a real battle on the V3_1 build and asserts the signature effect.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { DataSource } from '../../server/sim/simdata.js';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const data = getVersionData('act3autochess@V3_1');
setGameData(data);
const source = (extraEnemy = null) => new DataSource(
  extraEnemy ? { ...data, enemies: { ...data.enemies, [extraEnemy.key]: extraEnemy } } : data, null);
const dummy = (key, o = {}) => enemyRec({ key, hp: 1e7, speed: 0.5, ...o });
const run = (ds, units, enemies, extra = {}) => makeBattle({
  data: ds, seed: 7, autoFinish: false, timeLimit: 40, captureNoisy: true,
  hooks: ['damaged', 'heal', 'statusApplied', 'attack', 'deploy', 'skillStart', 'skillEnd'],
  units, enemies, ...extra,
});
const done = (h) => { checkInvariants(h.b); assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0])); };

test('蓝毒: every attack poisons (talent 神经毒素) — the target takes recurring arts damage', () => {
  const e = dummy('e1');
  const h = run(source(e), [{ chessId: 'chess_char_2_02_a', row: 10, col: 6 }], [{ key: 'e1', pos: [10, 9] }]);
  const u = h.unit('chess_char_2_02_a');
  h.run(4);
  const target = h.enemies()[0];
  assert.ok(target, 'the target is on the field');
  const poison = target.findBuff('bluep:poison');
  assert.ok(poison, 'the poison buff is on the target');
  const hp0 = target.hp;
  h.run(2);
  assert.ok(target.hp < hp0, `poison ticks took HP (${hp0} → ${target.hp})`);
  done(h);
});

test('霜叶 S1/S2 slow the struck enemy (talent 掩护打击 raises the interval)', () => {
  const e = dummy('e1');
  const h = run(source(e), [{ chessId: 'chess_char_1_13_a', row: 10, col: 6, skillIndex: 1 }], [{ key: 'e1', pos: [10, 7] }]);
  const u = h.unit('chess_char_1_13_a');
  h.run(0.2);
  u.skill.sp = 999;
  assert.equal(u.skill.activate('test', { free: true }), true, 'S2 casts');
  h.run(4);
  const target = h.enemies()[0];
  assert.ok(target.buffs.some((b) => b.key === 'slow'), 'the hit slowed the target');
  assert.ok(target.s.moveSpeed < target.base.moveSpeed, `move speed ${target.s.moveSpeed} < ${target.base.moveSpeed}`);
  done(h);
});

test('陨星 S2 高爆弹头: an instant blast that cuts the targets\' DEF for 10 s', () => {
  const e = dummy('e1', { def: 200 });
  const h = run(source(e), [{ chessId: 'chess_char_1_17_a', row: 10, col: 6, skillIndex: 1 }], [{ key: 'e1', pos: [10, 9] }]);
  const u = h.unit('chess_char_1_17_a');
  h.run(0.2);
  u.skill.sp = 999;
  assert.equal(u.skill.activate('test', { free: true }), true, 'S2 casts');
  h.run(3);
  const target = h.enemies()[0];
  assert.ok(target.findBuff('meteo:defdown'), 'DEF-down debuff applied');
  assert.ok(target.s.def < target.base.def, 'DEF dropped');
  assert.ok(h.hooksOf('damaged').some((c) => c.source === u && c.dmg?.isSkill && c.target === target), 'the blast dealt skill damage');
  done(h);
});

test('卡达: talent 协调一致 (ASPD) and S2 同步索敌攻击 (ATK, wider range, stun chance)', () => {
  const e = dummy('e1');
  const h = run(source(e), [{ chessId: 'chess_char_1_09_a', row: 10, col: 6, skillIndex: 1 }], [{ key: 'e1', pos: [10, 9] }]);
  const u = h.unit('chess_char_1_09_a');
  h.run(0.2);
  assert.ok(u.findBuff('cammou:coord'), 'the talent ASPD buff is installed');
  assert.ok(u.s.aspd > u.base.aspd, 'ASPD rose');
  u.skill.sp = 999;
  assert.equal(u.skill.activate('test', { free: true }), true, 'S2 casts');
  h.run(1);
  assert.ok(u.s.atk > u.base.atk, 'ATK rose in S2');
  done(h);
});