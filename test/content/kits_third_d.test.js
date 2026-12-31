// Third-season (V3_1) kit tests, batch d: 渡桥, 矩, 星极, 真理, 铸铁, 车尔尼.
// Every test runs a real battle on the version's own data (getVersionData('act3autochess@V3_1')) and asserts the numbers a
// kit implements (docs/SIM.md §7.2 / §7.5), plus the kit really being the hand-written one (not the generic fallback).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const raw = getVersionData('act3autochess@V3_1');
const source = new DataSource(raw, null);
/** The version's data with synthetic enemy records for exact numbers (a battle reads one DataSource). */
const dataWith = (enemies = {}) => new DataSource({ ...raw, enemies: { ...raw.enemies, ...enemies } }, null);
/** Skill blackboard of skill `i` (its own record; `index` is the data skill index). */
const bbOf = (id, i = null) => {
  const rec = raw.chess[id];
  if (i == null) return rec.skill.bb ?? {};
  return ((rec.skills ?? []).find((s) => s.index === i) ?? {}).bb ?? {};
};
const tal = (id, i = 0) => (raw.chess[id].talents ?? []).filter((t) => t.index !== -1)[i]?.bb ?? {};
const tbOf = (id) => raw.chess[id].trait.bb;
const HOOKS = ['damaged', 'heal', 'skillStart', 'skillEnd', 'statusApplied', 'attack', 'death', 'kill', 'deploy'];
const READY = { sp: 999 };
const approx = (a, b, msg = '', rel = 1e-6) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${msg} ${a} ≈ ${b}`);
function run(o) { return makeBattle({ data: source, seed: 7, autoFinish: false, timeLimit: 400, hooks: HOOKS, captureNoisy: true, ...o }); }
const dealt = (h, u, f = () => true) => h.hooksOf('damaged').filter((c) => c.source === u && f(c));
const tagged = (tag) => (c) => (c.dmg?.tags || []).includes(tag);
const done = (h) => { checkInvariants(h.b); assert.deepEqual(h.b.errors ?? [], []); };
const CAR = 'token_10037_mitm_trshrb';
const isKit = (u) => { assert.ok(u.kit && !u.kit.generic, 'the hand-written kit is installed'); assert.notEqual(u.kit.skillSource, 'generic'); };

// =================================================================================================================
// 渡桥 (char_4147_mitm) — 战术家: 樱桃三号, 遥控解体, 承压功率

test('渡桥 S1 遥控解体: +6 DP, 320 % ATK physical around the 樱桃三号, the car self-destructs into 残骸', () => {
  const id = 'chess_char_2_17_a', bb = bbOf(id, 0);
  const h = run({
    data: dataWith({ e_dummy: enemyRec({ key: 'e_dummy', hp: 1e7, speed: 0, def: 0 }) }),
    units: [
      { uid: 1, chessId: id, row: 10, col: 4, skillIndex: 0, carryState: READY },
      { uid: 2, kind: 'token', tokenId: CAR, ownerUid: 1, row: 10, col: 5 },
    ],
    enemies: [{ key: 'e_dummy', pos: [10, 6] }, { key: 'e_dummy', pos: [9, 4] }], // (9,4) is on the S1 trigger cross
  });
  const u = h.unit(id);
  isKit(u);
  assert.equal(u.skill.rule, 'SKILL_RANGE', 'the data trigger of 遥控解体 (its own x-5 range)');
  h.step();
  const car = h.b.allyUnits.find((t) => t.kind === 'token' && t.defId === CAR && t.uid === 2);
  assert.ok(car, 'the placed 樱桃三号 piece is on the field');
  assert.equal(h.b.allyUnits.filter((t) => t.kind === 'token' && t.defId === CAR && !t.mem.mitmWreck).length, 1, 'the placed piece is the only 樱桃三号');
  h.run(3);
  assert.ok(u.skill.activations >= 1, '遥控解体 cast');
  const blast = dealt(h, u, tagged('mitm:s1'));
  assert.ok(blast.length >= 1, 'the blast hit the enemy beside the car');
  for (const c of blast) { assert.equal(c.type, 'phys'); approx(c.amount, u.base.atk * bb.aoe_damage_scale, 'blast = 320 % ATK'); }
  assert.ok(h.eventsOf('fx').some((e) => e[1] === 'dp' && e[4]?.n === bb.cost), '+6 DP');
  assert.equal(car.alive, false, 'the car self-destructed');
  h.step(3);
  const wrecks = h.b.allyUnits.filter((t) => t.alive && t.kind === 'token' && t.defId === CAR && t.mem.mitmWreck);
  assert.ok(wrecks.length >= 2, `残骸 on the free neighbours (${wrecks.length})`);
  for (const wr of wrecks) { assert.equal(wr.s.blockCnt, 1, '残骸 blocks 1'); assert.equal(wr.s.atk, 0, '残骸 cannot attack'); }
  done(h);
});

test('渡桥 S2 承压功率: ATK +45 %, 12 DP over 15 s, the car disarmed with +1 block / +95 % DEF, destroyed at the end', () => {
  const id = 'chess_char_2_17_a', bb = bbOf(id);
  const h = run({
    data: dataWith({ e_dummy: enemyRec({ key: 'e_dummy', hp: 1e7, speed: 0, def: 0 }) }),
    units: [
      { uid: 1, chessId: id, row: 10, col: 4, carryState: READY },
      { uid: 2, kind: 'token', tokenId: CAR, ownerUid: 1, row: 10, col: 5 },
    ],
    enemies: [{ key: 'e_dummy', pos: [10, 7] }],
  });
  const u = h.unit(id);
  const car = h.b.allyUnits.find((t) => t.kind === 'token' && t.defId === CAR);
  isKit(u);
  assert.ok(h.runUntil(() => u.skill.active, 20), 'the default S2 casts');
  approx(u.s.atk, u.base.atk * (1 + bb.atk), 'ATK +45 %');
  assert.ok(car.s.flags.disarm, 'the car stops attacking');
  approx(car.s.blockCnt, 2, 'the car gains 1 block on its own 1');
  approx(car.s.def, car.base.def * (1 + bb['mitm_s_2[to_token].def']), 'the car DEF +95 %');
  const dp0 = h.b.players[0].dp;
  assert.ok(h.runUntil(() => !u.skill.active, 20));
  const duration = h.b.time - 0;
  assert.ok(h.b.players[0].dp - dp0 >= bb['mitm_s_2[cost].display'] - 1e-9, '12 DP drip paid out');
  assert.ok(duration > 10, 'the skill ran its duration');
  assert.equal(car.alive, false, 'the car is destroyed at the end');
  done(h);
});

test('渡桥 T1 废品战车: a killed 樱桃三号 refreshes after the token interval; the elite module carries the 165 % trait', () => {
  const id = 'chess_char_2_17_b';
  const h = run({
    data: dataWith({ e_dummy: enemyRec({ key: 'e_dummy', hp: 1e7, speed: 0 }) }),
    units: [{ chessId: id, row: 10, col: 4 }],
    enemies: [{ key: 'e_dummy', pos: [10, 8] }],
  });
  const u = h.unit(id);
  isKit(u);
  approx(u.profile.reinforceScale, tbOf(id).atk_scale, 'the TAC-Y trait: 攻击援军阻挡的敌人 ×1.65');
  h.step(2);
  const car = u.trait.reinforcement;
  assert.ok(car && car.alive, 'the talent summoned the 樱桃三号 on a tactical point');
  const interval = (car.def.talents || [])[0]?.bb?.interval;
  assert.ok(interval > 0, `the 樱桃三号 variant carries the refresh interval (${interval})`);
  h.b.kill(car, null);
  h.step();
  assert.ok(!u.trait.reinforcement || !u.trait.reinforcement.alive, 'the car is gone (no instant redeploy)');
  assert.ok(h.b.allyUnits.some((t) => t.mem?.mitmWreck), '残骸 left behind');
  h.run(interval + 1);
  const back = u.trait.reinforcement;
  assert.ok(back && back.alive, 'a fresh 樱桃三号 took the field after the interval');
  done(h);
});

// =================================================================================================================
// 矩 (char_4221_ju) — 墨守 / 良弓难张 / 良翼难乘

test('矩 墨守: his damage is never lethal — the enemy stays at 1 HP 重伤 and dies 10 s later; he never attacks it', () => {
  const id = 'chess_char_2_18_a';
  const h = run({
    data: dataWith({ e_weak: enemyRec({ key: 'e_weak', hp: 200, speed: 0, def: 0 }) }),
    units: [{ chessId: id, row: 10, col: 4 }],
    enemies: [{ key: 'e_weak', pos: [10, 6] }],
  });
  const u = h.unit(id);
  isKit(u);
  assert.equal(u.profile.priority, 'heaviest', '攻城手: heaviest first');
  h.step();
  const e = h.enemies()[0];
  assert.ok(e, 'the target is on the field');
  assert.ok(h.runUntil(() => !!e.findBuff('ju:dying'), 10), 'the hit left the enemy 重伤');
  assert.ok(e.alive && e.hp <= 1 + 1e-9, 'at 1 HP, not dead');
  const first = dealt(h, u)[0];
  assert.ok(first.amount >= 200, 'the whole hit landed through the fatal prevention');
  h.run(3);
  assert.equal(dealt(h, u).length, 1, 'a 重伤 enemy is never attacked again');
  h.runUntil(() => !e.alive, 12);
  assert.equal(e.alive, false, 'the 重伤 natural death (interval 10 s)');
  done(h);
});

test('矩 S1 良弓难张: the waiting charge takes no target above half HP, then hits for 210 %', () => {
  const id = 'chess_char_2_18_a', bb = bbOf(id, 0);
  const h = run({
    data: dataWith({ e_full: enemyRec({ key: 'e_full', hp: 1e6, speed: 0, def: 0 }) }),
    units: [{ chessId: id, row: 10, col: 4, skillIndex: 0, carryState: READY }],
    enemies: [{ key: 'e_full', pos: [10, 6] }],
  });
  const u = h.unit(id);
  isKit(u);
  h.step();
  const e = h.enemies()[0];
  h.run(6);
  assert.equal(dealt(h, u).length, 0, 'no attack while the only enemy is above half HP');
  e.hp = e.s.maxHp * 0.4;
  assert.ok(h.runUntil(() => dealt(h, u).length > 0, 10), 'the charge fires once a target is below half HP');
  const hit = dealt(h, u)[0];
  assert.equal(hit.dmg.isAttack, true);
  approx(hit.amount, u.s.atk * bb.atk_scale_s1, '210 % ATK');
  done(h);
});

test('矩 S2 良翼难乘: +62 % ATK, 2 targets, and one extra 100 % physical per low-HP enemy (once each)', () => {
  const id = 'chess_char_2_18_a', bb = bbOf(id);
  const h = run({
    data: dataWith({ e_dummy: enemyRec({ key: 'e_dummy', hp: 1e6, speed: 0, def: 0 }) }),
    units: [{ chessId: id, row: 10, col: 4, carryState: READY }],
    enemies: [{ key: 'e_dummy', pos: [10, 6] }, { key: 'e_dummy', pos: [10, 7] }],
  });
  const u = h.unit(id);
  isKit(u);
  assert.ok(h.runUntil(() => u.skill.active, 20), 'the default S2 casts');
  h.step();
  const [a] = h.enemies();
  approx(u.s.atk, u.base.atk * (1 + bb.atk), 'ATK +62 %');
  a.hp = a.s.maxHp * 0.3;
  assert.ok(h.runUntil(() => dealt(h, u, tagged('ju:extra')).length > 0, 10), 'the extra physical hit lands');
  const extra = dealt(h, u, tagged('ju:extra'))[0];
  assert.equal(extra.type, 'phys');
  approx(extra.amount, u.s.atk * bb.atk_scale_s2_extra, '100 % of the skilled ATK');
  assert.ok(h.hooksOf('attack').some((c) => c.attacker === u && c.isSkill && c.targets.length === bb['attack@max_target_s2']), 'an attack carries 2 targets');
  h.run(3);
  assert.equal(dealt(h, u, tagged('ju:extra')).filter((c) => c.target === a).length, 1, 'one extra hit per enemy');
  done(h);
});

test('矩 elite module SIE-X: ×1.15 on an enemy of 重量等级 ≥ 3', () => {
  const id = 'chess_char_2_18_b', t = tal(id);
  const h = run({
    data: dataWith({
      e_heavy: enemyRec({ key: 'e_heavy', hp: 1e6, speed: 0, def: 0, mass: 3 }),
      e_light: enemyRec({ key: 'e_light', hp: 1e6, speed: 0, def: 0, mass: 1 }),
    }),
    units: [{ chessId: id, row: 10, col: 4 }],
    enemies: [{ key: 'e_light', pos: [10, 7] }, { key: 'e_heavy', pos: [10, 6] }],
  });
  const u = h.unit(id);
  isKit(u);
  h.run(8);
  const hits = dealt(h, u, (c) => c.dmg.isAttack);
  assert.ok(hits.length > 0);
  approx(hits[0].amount, u.s.atk * t.atk_scale, 'the heaviest enemy takes ×1.15');
  done(h);
});

// =================================================================================================================
// 星极 (char_274_astesi) — 天体仪 / 星座守护 / 星辉剑 + AFT-Y

test('星极 T1 天体仪: +3 ASPD every 20 s on the field; S1 星座守护 ATK +30 % / DEF +45 %', () => {
  const id = 'chess_char_2_19_a', t = tal(id);
  const h = run({ units: [{ chessId: id, row: 10, col: 4 }] });
  const u = h.unit(id);
  isKit(u);
  h.run(21);
  approx(u.s.aspd, u.base.aspd + t.attack_speed, 'one stack after 20 s');
  h.run(20);
  approx(u.s.aspd, u.base.aspd + 2 * t.attack_speed, 'two stacks after 40 s');
  done(h);

  const bb = bbOf(id, 0);
  const h2 = run({
    data: dataWith({ e_dummy: enemyRec({ key: 'e_dummy', hp: 1e7, speed: 0, atk: 0 }) }),
    units: [{ chessId: id, row: 9, col: 4, skillIndex: 0, carryState: READY }],
    enemies: [{ key: 'e_dummy', pos: [9, 5] }],
  });
  const u2 = h2.unit(id);
  assert.ok(h2.runUntil(() => u2.skill.active, 15), 'S1 casts');
  approx(u2.s.atk, u2.base.atk * (1 + bb.atk), 'ATK +30 %');
  approx(u2.s.def, u2.base.def * (1 + bb.def), 'DEF +45 %');
  done(h2);
});

test('星极 S2 星辉剑: +45 % ATK/DEF, +1 block and 同时攻击阻挡的所有敌人', () => {
  const id = 'chess_char_2_19_a', bb = bbOf(id);
  const h = run({
    data: dataWith({ e_walk: enemyRec({ key: 'e_walk', hp: 1e7, speed: 1, def: 0 }) }),
    units: [{ chessId: id, row: 9, col: 4, carryState: READY }],
    enemies: [{ key: 'e_walk', pos: [9, 6] }, { key: 'e_walk', pos: [9, 7] }],
  });
  const u = h.unit(id);
  isKit(u);
  assert.ok(h.runUntil(() => u.skill.active, 15));
  approx(u.s.blockCnt, u.base.blockCnt + bb.block_cnt, 'block +1');
  approx(u.s.atk, u.base.atk * (1 + bb.atk), 'ATK +45 %');
  assert.equal(u.skill.attackOverride().hitAllBlocked, true, 'attack: hitAllBlocked');
  h.run(8);
  assert.ok(h.hooksOf('attack').some((c) => c.attacker === u && c.targets.length >= 2), 'one attack hit both blocked enemies');
  done(h);
});

test('星极 elite AFT-Y: blocked enemies get 10 % 法术脆弱; the module trait ×1.1 damage', () => {
  const id = 'chess_char_2_19_b';
  const h = run({
    data: dataWith({ e_walk: enemyRec({ key: 'e_walk', hp: 1e7, speed: 1, def: 0 }) }),
    units: [{ chessId: id, row: 9, col: 4 }],
    enemies: [{ key: 'e_walk', pos: [9, 7] }],
  });
  const u = h.unit(id);
  isKit(u);
  h.step();
  const e = h.enemies()[0];
  assert.ok(h.runUntil(() => !!e.findBuff('artsFragile'), 10), 'the blocked enemy carries 法术脆弱');
  assert.equal(e.findBuff('artsFragile').mods.artsTakenMul, 1 + 0.1, '10 % 法术脆弱');
  const hit = dealt(h, u, (c) => c.dmg.isAttack)[0];
  approx(hit.amount, u.s.atk * tbOf(id).damage_scale, 'the AFT-Y trait damage ×1.1');
  done(h);
});

// =================================================================================================================
// 真理 (char_195_glassb) — 探知者 / 专心致志 / 文学风暴 + DEC-Y

test('真理 S1 专心致志: attack interval −0.9 s (a flat base_attack_time)', () => {
  const id = 'chess_char_2_21_a', bb = bbOf(id, 0);
  const h = run({
    data: dataWith({ e_dummy: enemyRec({ key: 'e_dummy', hp: 1e7, speed: 0 }) }),
    units: [{ chessId: id, row: 10, col: 4, skillIndex: 0, carryState: READY }],
    enemies: [{ key: 'e_dummy', pos: [10, 6] }],
  });
  const u = h.unit(id);
  isKit(u);
  const before = u.s.interval;
  assert.ok(h.runUntil(() => u.skill.active, 25));
  approx(before - u.s.interval, -bb.base_attack_time, 'the interval shrinks by 0.9 s');
  done(h);
});

test('真理 S2 文学风暴: ATK +25 %, the x-2 range, and 3 targets', () => {
  const id = 'chess_char_2_21_a', bb = bbOf(id);
  const h = run({
    data: dataWith({ e_dummy: enemyRec({ key: 'e_dummy', hp: 1e7, speed: 0 }) }),
    units: [{ chessId: id, row: 10, col: 4, carryState: READY }],
    enemies: [{ key: 'e_dummy', pos: [10, 6] }, { key: 'e_dummy', pos: [11, 5] }, { key: 'e_dummy', pos: [9, 3] }, { key: 'e_dummy', pos: [11, 3] }],
  });
  const u = h.unit(id);
  isKit(u);
  h.step();
  assert.ok(h.runUntil(() => u.skill.active, 25));
  approx(u.s.atk, u.base.atk * (1 + bb.atk), 'ATK +25 %');
  assert.equal(u.rangeGrid.length, 12, 'her own y-2 grid');
  assert.equal(u.liveRangeGrid.length, 21, 'the skill range (x-2) replaces her y-2 grid');
  const tg = u.skill.targetingOverride();
  assert.equal(tg.maxTargets, bb['attack@max_target'], '3 targets');
  assert.equal(tg.rangeGrid.length, raw.chess[id].skills.find((s) => s.skillId === 'skchr_glassb_2').rangeGrid.length, 'the skill\'s own x-2 grid');
  h.run(3);
  assert.ok(h.hooksOf('attack').some((c) => c.attacker === u && c.targets.length === bb['attack@max_target']), 'one attack carried 3 targets');
  done(h);
});

test('真理 elite 探知者: DEF −35 %, ASPD +21', () => {
  const id = 'chess_char_2_21_b', t = tal(id);
  const h = run({ units: [{ chessId: id, row: 10, col: 4 }] });
  const u = h.unit(id);
  isKit(u);
  approx(u.s.def, u.base.def * (1 + t.def), 'DEF −35 %');
  approx(u.s.aspd, u.base.aspd + t.attack_speed, 'ASPD +21');
  done(h);
});

// =================================================================================================================
// 铸铁 (char_333_sidero) — 生命回复·γ型 / 破浪回神 / 佣兵之韧 + AFT-Y

test('铸铁 S1 生命回复·γ型 heals 40 % max HP', () => {
  const id = 'chess_char_2_22_a', bb = bbOf(id, 0);
  const h = run({
    data: dataWith({ e_dummy: enemyRec({ key: 'e_dummy', hp: 1e7, speed: 0, atk: 0 }) }),
    units: [{ chessId: id, row: 10, col: 4, skillIndex: 0 }],
    enemies: [{ key: 'e_dummy', pos: [10, 5] }],
  });
  const u = h.unit(id);
  isKit(u);
  h.step();
  u.hp = u.s.maxHp * 0.3;
  u.skill.gainSp(u.skill.spCost, 'test');
  assert.ok(h.runUntil(() => u.hp > u.s.maxHp * 0.35, 15), 'the self heal lands');
  approx(u.hp - u.s.maxHp * 0.3, u.s.maxHp * bb.heal_scale, '40 % max HP', 1e-3);
  done(h);
});

test('铸铁 S2 破浪回神: ATK +60 %, 0-1 range, 6 %/s 生命回复速度', () => {
  const id = 'chess_char_2_22_a', bb = bbOf(id);
  const h = run({
    data: dataWith({ e_dummy: enemyRec({ key: 'e_dummy', hp: 1e7, speed: 0, atk: 0 }) }),
    units: [{ chessId: id, row: 10, col: 4, carryState: READY }],
    enemies: [{ key: 'e_dummy', pos: [10, 5] }],
  });
  const u = h.unit(id);
  isKit(u);
  h.step();
  assert.ok(h.runUntil(() => u.skill.active, 25), 'S2 casts');
  approx(u.s.atk, u.base.atk * (1 + bb.atk), 'ATK +60 %');
  assert.equal(u.rangeGrid.length, 2, 'her own 1-1 grid');
  assert.equal(u.liveRangeGrid.length, 1, '攻击范围缩短 (0-1)');
  u.hp = u.s.maxHp * 0.5;
  const before = u.hp;
  const t0 = h.b.time;
  h.run(3);
  const healed = u.hp - before;
  approx(healed, u.s.maxHp * bb.hp_recovery_per_sec_by_max_hp_ratio * (h.b.time - t0), '6 % max HP per second (生命回复速度)', 5e-2);
  done(h);
});

test('铸铁 elite 佣兵之韧: after 5 kills, ASPD +15 and 抵抗', () => {
  const id = 'chess_char_2_22_b', t = tal(id);
  const h = run({
    data: dataWith({ e_weak: enemyRec({ key: 'e_weak', hp: 10, speed: 0, atk: 0 }) }),
    units: [{ chessId: id, row: 10, col: 4 }],
    enemies: [{ key: 'e_weak', pos: [10, 5] }, { key: 'e_weak', pos: [10, 6] }, { key: 'e_weak', pos: [9, 4] },
      { key: 'e_weak', pos: [11, 4] }, { key: 'e_weak', pos: [10, 3] }],
  });
  const u = h.unit(id);
  isKit(u);
  h.step();
  const aspd0 = u.s.aspd;
  for (const e of h.enemies().slice(0, 5)) h.b.kill(e, u);
  h.step();
  approx(u.s.aspd - aspd0, t.attack_speed, 'ASPD +15');
  assert.ok(u.findBuff('resist'), '抵抗 granted');
  done(h);
});

// =================================================================================================================
// 车尔尼 (char_4047_pianst) — 回声 / 纷飞十指 / 曲惊四座 + AST-X

test('车尔尼 特性: normal attacks are arts while a skill runs; 回声 deals 85 % ATK arts back at an arts attacker', () => {
  const id = 'chess_char_3_01_a', t = tal(id), bb = bbOf(id, 0);
  const h = run({
    data: dataWith({
      e_melee: enemyRec({ key: 'e_melee', hp: 1e7, speed: 1, def: 0, atk: 0 }),
      e_arts: enemyRec({ key: 'e_arts', hp: 1e7, speed: 0, atk: 300, bat: 1, range: 2, dmgType: 'arts' }),
    }),
    units: [{ chessId: id, row: 9, col: 4, skillIndex: 0, carryState: READY }],
    enemies: [{ key: 'e_melee', pos: [9, 6] }, { key: 'e_arts', pos: [10, 5] }],
  });
  const u = h.unit(id);
  isKit(u);
  assert.ok(h.runUntil(() => u.skill.active, 15), 'a 重装 skill casts on taking a hit (TAKE_DAMAGE)');
  const t0 = h.b.time;
  h.run(4);
  const attacks = dealt(h, u, (c) => c.t >= t0 && c.dmg.isAttack);
  assert.ok(attacks.length > 0 && attacks.every((c) => c.type === 'arts'), '技能开启时普通攻击造成法术伤害');
  const echo = dealt(h, u, tagged('pianst:echo'));
  assert.ok(echo.length > 0, 'the 回声 counter fired');
  const skilled = u.base.atk * (1 + bb.atk) * t.atk_scale;
  for (const c of echo) {
    assert.equal(c.type, 'arts');
    const ok = [u.base.atk * t.atk_scale, skilled].some((v) => Math.abs(c.amount - v) <= 1e-6 * Math.max(1, c.amount));
    assert.ok(ok, 'echo = 85 % of the ATK at that moment (' + c.amount + ')');
  }
  assert.ok(echo.some((c) => Math.abs(c.amount - skilled) <= 1e-6 * Math.max(1, skilled)), 'an echo during the skill uses the skilled ATK');
  done(h);
});

test('车尔尼 S1 纷飞十指: ATK +35 %, 法术抗性 +65 % (resMul 1.65)', () => {
  const id = 'chess_char_3_01_a', bb = bbOf(id, 0), t = tal(id);
  const h = run({
    data: dataWith({
      e_melee: enemyRec({ key: 'e_melee', hp: 1e7, speed: 1, def: 0, atk: 0 }),
      e_arts: enemyRec({ key: 'e_arts', hp: 1e7, speed: 0, atk: 300, bat: 1, range: 2, dmgType: 'arts' }),
    }),
    units: [{ chessId: id, row: 9, col: 4, skillIndex: 0, carryState: READY }],
    enemies: [{ key: 'e_melee', pos: [9, 6] }, { key: 'e_arts', pos: [10, 5] }],
  });
  const u = h.unit(id);
  isKit(u);
  assert.ok(h.runUntil(() => u.skill.active, 15));
  approx(u.s.atk, u.base.atk * (1 + bb.atk), 'ATK +35 %');
  approx(u.s.res, (u.base.res + t.magic_resistance) * (1 + bb.magic_resistance), '法术抗性 +65 %');
  done(h);
});

test('车尔尼 S2 曲惊四座: HP +50 %, taunt 1, ATK stacks per hit taken, the 18.6 s final arts burst (170 %)', () => {
  const id = 'chess_char_3_01_a', bb = bbOf(id);
  const h = run({
    data: dataWith({ e_hitter: enemyRec({ key: 'e_hitter', hp: 1e7, speed: 1, def: 0, atk: 120, bat: 1 }) }),
    units: [{ chessId: id, row: 9, col: 4, carryState: READY }],
    enemies: [{ key: 'e_hitter', pos: [9, 6] }],
  });
  const u = h.unit(id);
  isKit(u);
  assert.ok(h.runUntil(() => u.skill.active, 15), 'the default S2 casts on taking a hit');
  approx(u.s.maxHp, u.base.maxHp * (1 + bb.max_hp), '生命上限 +50 %');
  approx(u.s.taunt, bb.taunt_level, '自身更容易受到敌人攻击');
  h.run(8);
  const stacks = u.mem.pianstStacks ?? 0;
  assert.ok(stacks > 0, `ATK stacks from hits taken (${stacks})`);
  approx(u.s.atk, u.base.atk * (1 + bb.atk * stacks), 'ATK +20 % per stack');
  let stacksAtBurst = null;
  h.b.on('damaged', (c) => { if (stacksAtBurst == null && (c.dmg?.tags || []).includes('pianst:burst')) stacksAtBurst = u.mem.pianstStacks; }, { priority: -500 });
  assert.ok(h.runUntil(() => dealt(h, u, tagged('pianst:burst')).length > 0, 15), 'the final attack lands');
  const burst = dealt(h, u, tagged('pianst:burst'))[0];
  assert.equal(burst.type, 'arts');
  assert.ok(stacksAtBurst > 0, 'the burst keeps the stacks');
  approx(burst.amount, u.base.atk * (1 + bb.atk * stacksAtBurst) * bb.atk_scale, '170 % of the ATK at that moment', 3e-2);
  done(h);
});

test('车尔尼 elite AST-X: attacks add an extra 10 % ATK arts', () => {
  const id = 'chess_char_3_01_b', tb = tbOf(id);
  const h = run({
    data: dataWith({ e_dummy: enemyRec({ key: 'e_dummy', hp: 1e7, speed: 1, def: 0, atk: 0 }) }),
    units: [{ chessId: id, row: 9, col: 4 }],
    enemies: [{ key: 'e_dummy', pos: [9, 6] }],
  });
  const u = h.unit(id);
  isKit(u);
  h.run(5);
  const extra = dealt(h, u, tagged('pianst:module'));
  assert.ok(extra.length > 0, 'the module rider fired');
  for (const c of extra) { assert.equal(c.type, 'arts'); approx(c.amount, u.s.atk * tb.atk_scale, '10 % ATK'); }
  done(h);
});
