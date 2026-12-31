// Third-season (V3_1) charId kits, batch e: 乌啾 / 海沫 / 旅骨 / 风絮 / 水灯心 / 吉星. Every test fields the operator the
// production way (the version DataSource, so content/index.js resolves the kit by charId) and asserts the blackboard numbers
// of its skills / talents in a real battle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const raw = getVersionData('act3autochess@V3_1');
const enemies = { ...(raw.enemies ?? {}) };
const dummy = (key, o = {}) => {
  enemies[key] = enemyRec({ key, hp: 1e6, speed: 0, def: 0, res: 0, atk: 0, ...o });
  return key;
};
const source = new DataSource({ ...raw, enemies }, null);
const mk = (o = {}) => makeBattle({ data: source, ...o });
const approx = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} ${a} ≈ ${b}`);
/** The battle resets every unit's HP / gauges / SP at its start: change the state after this warm-up. */
const start = (h) => h.run(0.5);
const fill = (u) => u.skill.gainSp(u.skill.spCost * u.skill.maxCharges + 1, 'test');
const done = (h) => { assert.deepEqual(h.b.errors.map((e) => `${e.label} ${e.message}`), []); checkInvariants(h.b); };
const bbOf = (id, index) => source.getChess(id, { skillIndex: index }).skill.bb;
const hurt = (u, ratio) => { u.hp = u.s.maxHp * ratio; };

// ---------------------------------------------------------------------------------------------------------------
// 乌啾

test('3_03 乌啾: the chain heals 3 and 久病良医 boosts a 乌啾 link ×1.25 plus one non-decaying jump', () => {
  dummy('enemy_u');
  const h = mk({
    timeLimit: 20, captureNoisy: true, hooks: ['heal'],
    units: [
      { chessId: 'chess_char_3_03_a', row: 10, col: 5 },
      { chessId: 'chess_char_3_15_a', row: 9, col: 5 },
      { chessId: 'chess_char_3_06_a', row: 10, col: 4 },
      { chessId: 'chess_char_3_17_a', row: 9, col: 4 },
    ],
  });
  try {
    const u = h.unit('chess_char_3_03_a');
    const a1 = h.unit('chess_char_3_15_a'), a2 = h.unit('chess_char_3_06_a'), a3 = h.unit('chess_char_3_17_a');
    assert.ok(u && a1 && a2 && a3);
    assert.ok(!u.kit.generic, 'the hand-written kit, not the generic one');
    assert.equal(u.skill.id, 'skchr_turdus_2');
    start(h);
    hurt(u, 0.4); hurt(a1, 0.5); hurt(a2, 0.6); hurt(a3, 0.7);
    u.skill.sp = 0; // S2 must not cast: this test follows her normal attack's chain
    const atk = u.s.atk;
    assert.ok(h.runUntil(() => h.hooksOf('heal').filter((c) => c.source === u).length >= 4, 12), 'one chain of four heals');
    const heals = h.hooksOf('heal').filter((c) => c.source === u);
    const scale = 1.25;            // talent attack@chain.atk_scale_2
    const step = 0.75;             // trait attack@chain.atk_scale
    assert.equal(heals[0].target, u, 'she heals herself (the lowest HP ratio) first');
    approx(heals[0].amount, atk * scale, 1e-6, 'the 乌啾 link boosted');
    assert.equal(heals[1].target, a1, 'then the extra non-decaying jump');
    approx(heals[1].amount, atk * scale, 1e-6, 'the extra jump does not decay');
    approx(heals[2].amount, atk * scale * step, 1e-6, 'later jumps keep the boost and decay');
    approx(heals[3].amount, atk * scale * step * step, 1e-6, 'the third link');
    assert.deepEqual([heals[2].target, heals[3].target], [a2, a3]);
    done(h);
  } finally { h.b.dispose?.(); }
});

test('3_03 乌啾 S2 “捉迷藏！”: self HP loss, 增益治疗 buff and 迷彩 on the healed targets', () => {
  dummy('enemy_u2');
  const h = mk({
    timeLimit: 20, captureNoisy: true, hooks: ['heal', 'statusApplied', 'damaged'],
    units: [
      { chessId: 'chess_char_3_03_a', row: 10, col: 5 },
      { chessId: 'chess_char_3_15_a', row: 9, col: 5 },
      { chessId: 'chess_char_3_06_a', row: 10, col: 4 },
    ],
  });
  try {
    const u = h.unit('chess_char_3_03_a');
    const a1 = h.unit('chess_char_3_15_a'), a2 = h.unit('chess_char_3_06_a');
    start(h);
    hurt(a1, 0.4); hurt(a2, 0.6);
    const bb = bbOf('chess_char_3_03_a', 1);
    const hp0 = u.hp;
    u.skill.sp = 0;
    fill(u);
    assert.ok(h.runUntil(() => u.skill.activations >= 1, 5), 'S2 casts');
    const loss = h.hooksOf('damaged').filter((c) => c.target === u && c.dmg && (c.dmg.tags ?? []).includes('hpLoss'));
    assert.equal(loss.length, 1, 'the self HP loss (流失)');
    approx(loss[0].amount, Math.min(hp0 * bb['turdus_s2[self_damage].hp_ratio'], hp0 - 1), 1e-6, '15 % of current HP, never lethal');
    const heals = h.hooksOf('heal').filter((c) => c.source === u);
    assert.ok(heals.length >= 1, 'the immediate heal');
    const main = heals[0].target;
    const hot = main.findBuff('turdus:hot');
    assert.ok(hot, 'the 增益治疗 buff on the main target');
    approx(hot.timeLeft, bb.bonus_duration, 0.05);
    const camo = h.hooksOf('statusApplied').filter((c) => c.status === 'camou' && c.source === u);
    assert.ok(camo.length >= 2, 'every healed target got 迷彩');
    const hpBefore = main.hp;
    h.run(3);
    assert.ok(main.hp > hpBefore, 'the buff heals it each second');
    done(h);
  } finally { h.b.dispose?.(); }
});

// ---------------------------------------------------------------------------------------------------------------
// 海沫

test('3_04 海沫: 收割者 hits every enemy in range and heals 50 per enemy; 收割，给养 recovers element damage', () => {
  dummy('enemy_hit');
  const h = mk({
    timeLimit: 20, captureNoisy: true, hooks: ['damaged'],
    units: [{ chessId: 'chess_char_3_04_a', row: 10, col: 5 }],
    enemies: [
      { key: 'enemy_hit', pos: [9, 6] },
      { key: 'enemy_hit', pos: [10, 6] },
      { key: 'enemy_hit', pos: [11, 6] },
    ],
  });
  try {
    const u = h.unit('chess_char_3_04_a');
    const traitBb = source.getChess('chess_char_3_04_a').traitBb;
    const t0 = source.getChess('chess_char_3_04_a').talents[0].bb;
    start(h);
    const seen = () => h.hooksOf('damaged').filter((c) => c.source === u && c.target && c.target.side === 'enemy').length;
    hurt(u, 0.5);
    u.elem.burn = 500;
    const before = seen();
    assert.ok(h.runUntil(() => seen() > before, 6), 'she attacks');
    const hits = h.hooksOf('damaged').filter((c) => c.source === u && c.target && c.target.side === 'enemy');
    assert.ok(hits.length >= 3, `allInRange: every enemy of her range is hit by one attack (got ${hits.length})`);
    h.run(0.6); // the reaper's trait heal is queued 0.12 s after the output damage
    assert.ok(u.hp > u.s.maxHp * 0.5, 'the reaper trait healed her on the output damage');
    assert.ok(500 - u.elem.burn > 0, '收割，给养 recovered element damage');
    assert.ok(500 - u.elem.burn <= t0.value * Math.max(1, Math.floor(u.s.blockCnt)) + 1e-6, 'at most the block count per 0.1 s window');
    assert.ok(traitBb.value >= 50);
    done(h);
  } finally { h.b.dispose?.(); }
});

test('3_04 海沫 S1 two hits at atk_scale; S2 ATK/dodge and the kill heal', () => {
  dummy('enemy_h1');
  const h1 = mk({
    timeLimit: 20, captureNoisy: true, hooks: ['hit'],
    units: [{ chessId: 'chess_char_3_04_a', row: 10, col: 5, skillIndex: 0 }],
    enemies: [{ key: 'enemy_h1', pos: [10, 6] }],
  });
  try {
    const u = h1.unit('chess_char_3_04_a');
    assert.equal(u.skill.id, 'skchr_highmo_1');
    assert.equal(u.kit.skillSource, 'skills');
    start(h1);
    fill(u);
    assert.ok(h1.runUntil(() => h1.hooksOf('hit').filter((c) => c.source === u && c.dmg.isSkill && c.dmg.isAttack).length >= 2, 10));
    const hits = h1.hooksOf('hit').filter((c) => c.source === u && c.dmg.isSkill && c.dmg.isAttack);
    const bb = bbOf('chess_char_3_04_a', 0);
    assert.equal(hits.length, 2);
    for (const c of hits) approx(c.dmg.amount, u.s.atk * bb.atk_scale, 1e-6, 'two hits at atk_scale');
    done(h1);
  } finally { h1.b.dispose?.(); }
  dummy('enemy_h2', { hp: 1e7, atk: 0 });
  dummy('enemy_h3', { hp: 10, atk: 0 });
  const h2 = mk({
    timeLimit: 20,
    units: [{ chessId: 'chess_char_3_04_a', row: 10, col: 5 }],
    enemies: [{ key: 'enemy_h2', pos: [10, 6], time: 0.1 }],
  });
  try {
    const u = h2.unit('chess_char_3_04_a');
    const bb = bbOf('chess_char_3_04_a', 1);
    start(h2);
    fill(u);
    assert.ok(h2.runUntil(() => u.skill.active, 8));
    approx(u.s.atk, u.base.atk * (1 + bb.atk), 1e-6, 'ATK +40 %');
    approx(u.s.dodgePhys, bb.prob, 1e-6, '45 % physical dodge');
    hurt(u, 0.5);
    const hp0 = u.hp;
    h2.spawn('enemy_h3', { pos: [9, 6] });
    assert.ok(h2.runUntil(() => h2.enemies().every((e) => e.defId !== 'enemy_h3'), 20), 'the weak enemy dies');
    h2.run(0.5);
    assert.ok(u.hp - hp0 >= u.s.maxHp * bb.hp_ratio - 1e-6, 'the kill in range restored max HP × hp_ratio');
    done(h2);
  } finally { h2.b.dispose?.(); }
});

// ---------------------------------------------------------------------------------------------------------------
// 旅骨

test('3_05 旅骨: 触礁 zone (ground-only arts pulses + slow), 座浅 heavy bonus, 潜水作业 misses', () => {
  dummy('enemy_ground', { hp: 1e7, atk: 60, range: 2, bat: 0.5, mass: 3 });
  dummy('enemy_fly', { hp: 1e7, atk: 0, motion: 'FLY' });
  const h = mk({
    timeLimit: 30, captureNoisy: true, hooks: ['damaged', 'statusApplied', 'hit', 'attack'],
    units: [
      { chessId: 'chess_char_3_05_a', row: 10, col: 5, skillIndex: 0 },
      { chessId: 'chess_char_3_04_a', row: 9, col: 5 },
    ],
    enemies: [{ key: 'enemy_ground', pos: [10, 7] }],
  });
  try {
    const u = h.unit('chess_char_3_05_a');
    assert.equal(u.skill.id, 'skchr_hbound_1');
    const bb = bbOf('chess_char_3_05_a', 0);
    start(h);
    fill(u);
    assert.ok(h.runUntil(() => h.hooksOf('damaged').some((c) => (c.dmg?.tags ?? []).includes('hbound:reef')), 8), 'the alchemy unit lands');
    // the zone is centred on the enemy it was thrown at: two more ground enemies join it, and a flyer that must be ignored
    h.spawn('enemy_ground', { pos: [9, 7] });
    h.spawn('enemy_ground', { pos: [11, 7] });
    h.spawn('enemy_fly', { pos: [9, 8] });
    h.run(6);
    const reef = h.hooksOf('damaged').filter((c) => (c.dmg?.tags ?? []).includes('hbound:reef'));
    assert.ok(reef.length >= 2, 'one pulse a second');
    for (const c of reef) {
      assert.equal(c.dmg.type, 'arts');
      approx(c.amount, u.s.atk * bb.atk_scale, 1e-6, 'attack × atk_scale arts');
      assert.ok(!c.target.isFlying, 'ground enemies only');
    }
    const slows = h.hooksOf('statusApplied').filter((c) => c.status === 'slow' && c.source === u);
    assert.ok(slows.length >= 1);
    approx(slows[0].value, Math.abs(bb.move_speed), 1e-6);
    // a missed attack is cancelled in the kit's hit handler, so it never reaches the harness's 'hit' capture
    const enemyAttacks = h.hooksOf('attack').filter((c) => c.attacker && c.attacker.side === 'enemy').length;
    const enemyHits = h.hooksOf('hit').filter((c) => c.source && c.source.side === 'enemy').length;
    assert.ok(enemyAttacks > enemyHits, `潜水作业 made an attack inside the zone miss (${enemyAttacks} attacks, ${enemyHits} hits)`);
    done(h);
  } finally { h.b.dispose?.(); }
  dummy('enemy_heavy', { hp: 1e7, mass: 3 });
  const h2 = mk({
    timeLimit: 20, captureNoisy: true, hooks: ['damaged'],
    units: [{ chessId: 'chess_char_3_05_a', row: 10, col: 5, skillIndex: 1 }],
    enemies: [{ key: 'enemy_heavy', pos: [10, 7] }],
  });
  try {
    const u = h2.unit('chess_char_3_05_a');
    const bb = bbOf('chess_char_3_05_a', 1);
    start(h2);
    fill(u);
    assert.ok(h2.runUntil(() => h2.hooksOf('damaged').filter((c) => (c.dmg?.tags ?? []).includes('hbound:sunk')).length >= 2, 8));
    h2.run(2);
    const sunk = h2.hooksOf('damaged').filter((c) => (c.dmg?.tags ?? []).includes('hbound:sunk')).map((c) => c.amount);
    assert.ok(sunk.some((a) => Math.abs(a - u.s.atk * bb.atk_scale) <= 1e-6 * Math.max(1, u.s.atk)), 'the base pulse');
    assert.ok(sunk.some((a) => Math.abs(a - u.s.atk * bb.heavy_atk_scale) <= 1e-6 * Math.max(1, u.s.atk)), 'the heavy bonus at weight ≥ 3');
    done(h2);
  } finally { h2.b.dispose?.(); }
});

test('3_05 旅骨 elite ALC-X: +0.1/s SP recovery while an alchemy unit is on the field', () => {
  dummy('enemy_sp');
  const h = mk({
    timeLimit: 20,
    units: [{ chessId: 'chess_char_3_05_b', row: 10, col: 5 }],
    enemies: [{ key: 'enemy_sp', pos: [10, 7] }],
  });
  try {
    const u = h.unit('chess_char_3_05_b');
    assert.ok(u.kit && !u.kit.generic);
    start(h);
    const before = h.b.emit('spGain', { unit: u, amount: 0.1, reason: 'time', skill: u.skill });
    approx(before.amount, 0.1, 1e-9, 'no alchemy unit yet');
    fill(u);
    assert.ok(h.runUntil(() => u.skill.activations >= 1, 10));
    h.step(1);
    const during = h.b.emit('spGain', { unit: u, amount: 0.1, reason: 'time', skill: u.skill });
    assert.ok(during.amount > 0.1 + 1e-9, 'sp_recovery_per_sec 0.1 while the zone lives');
    done(h);
  } finally { h.b.dispose?.(); }
});

// ---------------------------------------------------------------------------------------------------------------
// 风絮

test('3_06 风絮: S1 起飞 at interval ×0.2 (random 45 % heal); S2 splash heal + extra block-fly ally; 定风絮 庇护', () => {
  dummy('enemy_t');
  const h = mk({
    timeLimit: 30, captureNoisy: true, hooks: ['heal'],
    units: [
      { chessId: 'chess_char_3_06_a', row: 10, col: 5, skillIndex: 0 },
      { chessId: 'chess_char_3_04_a', row: 11, col: 5 },
      { chessId: 'chess_char_3_17_a', row: 10, col: 6 },
    ],
    setup(b) {
      const a = b.allyUnits.find((x) => x.defId === 'chess_char_3_17_a');
      if (a) b.addBuff(a, { key: 'test:blockFly', flags: { blockFly: true }, persist: true, allowDead: true });
    },
  });
  try {
    const u = h.unit('chess_char_3_06_a');
    const a1 = h.unit('chess_char_3_04_a'), a2 = h.unit('chess_char_3_17_a');
    assert.equal(u.skill.id, 'skchr_taraxa_1');
    start(h);
    hurt(a1, 0.5); hurt(a2, 0.5);
    fill(u);
    assert.ok(h.runUntil(() => u.skill.active, 5));
    assert.ok(u.s.flags.liftoff && u.s.flags.blockFly, 'she took off (起飞: blocks flyers, no ground block)');
    const bb = bbOf('chess_char_3_06_a', 0);
    approx(u.s.interval, u.base.bat * bb['attack@base_attack_time'] * 100 / u.s.aspd, 1e-6, 'interval ×0.2');
    assert.ok(h.runUntil(() => h.hooksOf('heal').some((c) => c.source === u), 5), 'an attack heals');
    const heal = h.hooksOf('heal').filter((c) => c.source === u)[0];
    approx(heal.amount, u.s.atk * bb['attack@heal_scale'], 1e-6, 'heal_scale × ATK');
    h.run(1);
    assert.ok(a2.findBuff('protect'), 'the block-fly ally has 庇护');
    assert.ok(a2.findBuff(`talent:taraxa:block:${u.id}`), 'and 阻挡数+1');
    assert.ok(!a1.findBuff('protect'), 'a ground-only ally gets none');
    done(h);
  } finally { h.b.dispose?.(); }
  dummy('enemy_t2');
  const h2 = mk({
    timeLimit: 30, captureNoisy: true, hooks: ['heal'],
    units: [
      { chessId: 'chess_char_3_06_a', row: 10, col: 5, skillIndex: 1 },
      { chessId: 'chess_char_3_04_a', row: 11, col: 5 },
      { chessId: 'chess_char_3_17_a', row: 10, col: 6 },
      { chessId: 'chess_char_3_15_a', row: 11, col: 6 },
    ],
    setup(b) {
      const a = b.allyUnits.find((x) => x.defId === 'chess_char_3_17_a');
      if (a) b.addBuff(a, { key: 'test:blockFly', flags: { blockFly: true }, persist: true, allowDead: true });
    },
  });
  try {
    const u = h2.unit('chess_char_3_06_a');
    const a1 = h2.unit('chess_char_3_04_a'), a2 = h2.unit('chess_char_3_17_a'), a3 = h2.unit('chess_char_3_15_a');
    const bb = bbOf('chess_char_3_06_a', 1);
    start(h2);
    hurt(a1, 0.4); hurt(a3, 0.6);
    fill(u);
    assert.ok(h2.runUntil(() => u.skill.active, 5));
    approx(u.s.atk, u.base.atk * (1 + bb['attack@atk']), 1e-6, 'ATK +80 %');
    assert.ok(h2.runUntil(() => h2.hooksOf('heal').some((c) => c.target === a2), 6), 'the extra target: an ally that blocks flyers');
    h2.run(3);
    const heals = h2.hooksOf('heal').filter((c) => c.source === u);
    assert.ok(heals.some((c) => Math.abs(c.amount - u.s.atk * bb['attack@heal_scale_2']) <= 1e-6 * Math.max(1, u.s.atk)), 'the splash heal_scale_2 around the target');
    assert.ok(a1 || a2);
    done(h2);
  } finally { h2.b.dispose?.(); }
});

// ---------------------------------------------------------------------------------------------------------------
// 水灯心

test('3_15 水灯心: S1 boomerang bounces (attack@times) at atk_scale; 结绳老手 dodge after 20 damage instances', () => {
  dummy('enemy_b', { hp: 1e7 });
  const h = mk({
    timeLimit: 30, captureNoisy: true, hooks: ['hit'],
    units: [{ chessId: 'chess_char_3_15_a', row: 10, col: 5, skillIndex: 0 }],
    enemies: [
      { key: 'enemy_b', pos: [9, 8] },
      { key: 'enemy_b', pos: [10, 8] },
      { key: 'enemy_b', pos: [11, 8] },
    ],
  });
  try {
    const u = h.unit('chess_char_3_15_a');
    const bb = bbOf('chess_char_3_15_a', 0);
    assert.equal(u.skill.id, 'skchr_brigid_1');
    start(h);
    fill(u);
    assert.ok(h.runUntil(() => h.hooksOf('hit').some((c) => c.source === u && c.dmg.isSkill), 8), 'the skill attack');
    h.run(0.2);
    const skillHits = h.hooksOf('hit').filter((c) => c.source === u && c.dmg.isSkill && (c.dmg.attackId ?? 0) > 0);
    const first = skillHits[0];
    assert.ok(first);
    const sameAttack = h.hooksOf('hit').filter((c) => c.source === u && c.dmg.attackId === first.dmg.attackId);
    assert.equal(sameAttack.length, 1 + Math.floor(bb.times), 'the boomerang bounced attack@times times');
    for (const c of sameAttack) approx(c.dmg.amount, u.s.atk * bb.atk_scale, 1e-6, 'equal damage, no falloff');
    const t0 = source.getChess('chess_char_3_15_a').talents[0].bb;
    assert.ok(h.runUntil(() => !!u.findBuff('talent:brigid:dodge'), 25));
    approx(u.s.dodgePhys, t0.prob, 1e-6);
    done(h);
  } finally { h.b.dispose?.(); }
});

test('3_15 水灯心 S2 可驯服的: ATK up, sluggish and four extra cuts 0.25 s apart', () => {
  dummy('enemy_b2', { hp: 1e7 });
  const h = mk({
    timeLimit: 30, captureNoisy: true, hooks: ['damaged', 'statusApplied'],
    units: [{ chessId: 'chess_char_3_15_a', row: 10, col: 5 }],
    enemies: [{ key: 'enemy_b2', pos: [10, 8] }],
  });
  try {
    const u = h.unit('chess_char_3_15_a');
    const bb = bbOf('chess_char_3_15_a', 1);
    start(h);
    fill(u);
    assert.ok(h.runUntil(() => u.skill.active, 8));
    approx(u.s.atk, u.base.atk * (1 + bb.atk), 1e-6, 'ATK +20 %');
    assert.ok(h.runUntil(() => h.hooksOf('damaged').some((c) => (c.dmg?.tags ?? []).includes('brigid:cut')), 10), 'the cuts');
    h.run(1.5);
    const cuts = h.hooksOf('damaged').filter((c) => (c.dmg?.tags ?? []).includes('brigid:cut'));
    assert.ok(cuts.length >= 4);
    for (const c of cuts.slice(0, 4)) approx(c.amount, u.s.atk * bb['attack@cut_scale'], 1e-6, 'cut_scale × ATK');
    const gaps = cuts.slice(1, 4).map((c, i) => c.t - cuts[i].t);
    for (const g of gaps) assert.ok(Math.abs(g - bb['attack@interval']) <= 0.04, `cut interval ${g}`);
    assert.ok(h.hooksOf('statusApplied').some((c) => c.status === 'sluggish' && c.source === u), 'the 1 s 停顿');
    done(h);
  } finally { h.b.dispose?.(); }
});

// ---------------------------------------------------------------------------------------------------------------
// 吉星

test('3_17 吉星: 好运连击 damage stacks; S1 ATK stacks at +0.5 s interval; S2 cycles 停顿/束缚/晕眩', () => {
  dummy('enemy_k1', { hp: 100, atk: 0 });
  dummy('enemy_k2', { hp: 100, atk: 0 });
  const h = mk({
    timeLimit: 30,
    units: [{ chessId: 'chess_char_3_17_a', row: 10, col: 5 }],
    enemies: [{ key: 'enemy_k1', pos: [10, 7], time: 0.1 }, { key: 'enemy_k2', pos: [9, 7], time: 6 }],
  });
  try {
    const u = h.unit('chess_char_3_17_a');
    const t0 = source.getChess('chess_char_3_17_a').talents[0].bb;
    start(h);
    assert.ok(h.runUntil(() => u.s.dmgDealtMul > 1, 15), 'the first distinct enemy type');
    approx(u.s.dmgDealtMul, 1 + t0.damage_scale, 1e-6);
    assert.ok(h.runUntil(() => u.s.dmgDealtMul > 1 + t0.damage_scale + 1e-9, 15), 'the second distinct enemy type');
    approx(u.s.dmgDealtMul, 1 + 2 * t0.damage_scale, 1e-6);
    done(h);
  } finally { h.b.dispose?.(); }
  dummy('enemy_k3', { hp: 1e7, atk: 0 });
  const h2 = mk({
    timeLimit: 30, captureNoisy: true, hooks: ['attack'],
    units: [{ chessId: 'chess_char_3_17_a', row: 10, col: 5, skillIndex: 0 }],
    enemies: [{ key: 'enemy_k3', pos: [10, 7] }],
  });
  try {
    const u = h2.unit('chess_char_3_17_a');
    const bb = bbOf('chess_char_3_17_a', 0);
    start(h2);
    fill(u);
    assert.ok(h2.runUntil(() => u.skill.active, 8));
    const interval = u.s.interval;
    approx(interval, (u.base.bat + bb.base_attack_time) * 100 / u.s.aspd, 1e-6, 'attack interval +0.5 s');
    h2.run(9);
    const attacks = h2.hooksOf('attack').filter((c) => c.attacker === u && c.t >= u.skill.lastStart - 1e-9).length;
    const n = Math.min(Math.floor(bb.max_stack_cnt), attacks);
    assert.ok(n >= 1, 'attacks made during the skill');
    approx(u.s.atk, u.base.atk * (1 + bb.atk * n), 1e-6, 'ATK +atk per attack (max_stack_cnt)');
    done(h2);
  } finally { h2.b.dispose?.(); }
  dummy('enemy_k4', { hp: 1e7, atk: 0 });
  const h3 = mk({
    timeLimit: 30, captureNoisy: true, hooks: ['statusApplied'],
    units: [{ chessId: 'chess_char_3_17_a', row: 10, col: 5 }],
    enemies: [{ key: 'enemy_k4', pos: [10, 7] }],
  });
  try {
    const u = h3.unit('chess_char_3_17_a');
    const bb = bbOf('chess_char_3_17_a', 1);
    start(h3);
    fill(u);
    assert.ok(h3.runUntil(() => u.skill.active, 10));
    h3.run(8);
    const applied = h3.hooksOf('statusApplied').filter((c) => c.source === u && ['sluggish', 'bind', 'stun'].includes(c.status));
    assert.deepEqual(applied.slice(0, 3).map((c) => c.status), ['sluggish', 'bind', 'stun'], 'cycles from 停顿');
    for (const c of applied.slice(0, 3)) approx(c.duration, bb['attack@sluggish'], 1e-6, '1 s each (elite 1.3)');
    done(h3);
  } finally { h3.b.dispose?.(); }
});
