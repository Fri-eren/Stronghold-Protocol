
// test/content/op_oxi.test.js — 塔露拉 (char_4247_oxi, 6★ 近卫·本源近卫) 自选 kit.
// S2 阂断骤雪's 反隐: PRTS 备注 says the trigger's selection and area damage 无视隐匿 and 可对空, so a 隐匿 enemy that
// attacks her is revealed and takes the counter (user report 2026-11-05: "隐秘敌人攻击能破除敌人的隐秘效果并给于反伤").
// S3 日冕重烈's trigger and 簇火 band (user report 2026-11-18): the skill starts as soon as an enemy is in its 5-row
// 技能范围 without waiting for an attack, and the band turns with her facing; the 簇火 lanes are clipped to the map's
// rows/columns — 5 normally, "过载最多13行，地图只有5行的时候以5行".
// Run: node --test test/content/op_oxi.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { enemyStealthed } from '../../server/sim/targeting.js';
import oxiKit from '../../server/sim/content/kits/ops/op-oxi.js';

const TALULAH = 'char_4247_oxi';
const SLOT = { 5: 'chess_char_5_diy1_a', 6: 'chess_char_6_diy1_a' };

/** 塔露拉 as uid 1 at (10, 5) with S2 selected, its SP full; the S2 trigger waits for an enemy attack. */
function field({ tier = 6, stealth = true, atk = 60 } = {}) {
  const h = makeBattle({ autoFinish: false, captureNoisy: true, hooks: ['damaged', 'statusApplied'],
    flags: { startOpCooldown: 0, dpPerSec: 0, dpMax: 999 },
    defs: { enemies: { attacker: enemyRec({ key: 'attacker', hp: 5000, atk, range: 3, bat: 0.4, speed: 0 }) } },
    units: [{ uid: 1, diy: { slot: SLOT[tier], charId: TALULAH, skillIndex: 1, uniEquipId: null }, elite: false, row: 10, col: 5 }] });
  h.step();
  const u = h.unit(1);
  const e = h.spawn('attacker', { pos: [10, 8] });
  if (stealth) h.b.addBuff(e, { key: 'test:stealth', flags: { stealth: true } });
  h.run(0.05);
  u.skill.gainSp(999, 'test');
  return { h, u, e };
}

test('S2 阂断骤雪: a 隐匿 attacker is revealed and takes the counter damage', () => {
  const { h, u, e } = field({ stealth: true });
  assert.equal(u.skill.id, 'skchr_oxi_2');
  assert.equal(enemyStealthed(e), true, 'starts hidden');
  h.run(2);
  assert.equal(e.s.flags.reveal, true, 'the counter breaks its 隐匿 (reveal status)');
  assert.equal(enemyStealthed(e), false, 'targetable again');
  const hits = h.hooksOf('damaged').filter((c) => c.source === u && c.target === e && c.dmg.tags?.includes('oxi:s2'));
  assert.ok(hits.length > 0, 'the counter damage lands on the stealthy attacker');
  assert.ok(h.hooksOf('statusApplied').some((c) => c.target === e && c.status === 'reveal'), 'a reveal status was applied');
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
});

test('S2 still counters a visible attacker (no reveal needed)', () => {
  const { h, u, e } = field({ stealth: false });
  h.run(2);
  assert.equal(e.s.flags.reveal, undefined, 'nothing to reveal');
  const hits = h.hooksOf('damaged').filter((c) => c.source === u && c.target === e && c.dmg.tags?.includes('oxi:s2'));
  assert.ok(hits.length > 0, 'the counter damage lands');
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
});

// ---- S3 日冕重烈 (user report 2026-11-18) ------------------------------------------------------------------

/** 塔露拉 uid 1 with S3 selected and ready, one stationary dummy enemy at `enemy` (no attack of hers needed). */
function s3Field({ row = 10, col = 5, dir = 'RIGHT', enemy = null, kind = 'normal' } = {}) {
  const h = makeBattle({ kind, autoFinish: false, captureNoisy: true,
    flags: { startOpCooldown: 0, dpPerSec: 0, dpMax: 999 },
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e6, atk: 0, speed: 0, range: 0 }) } },
    units: [{ uid: 1, dir, diy: { slot: SLOT[6], charId: TALULAH, skillIndex: 2, uniEquipId: null }, elite: false, row, col }] });
  h.step();
  const u = h.unit(1);
  const e = enemy ? h.spawn('dummy', { pos: enemy }) : null;
  h.run(0.05);
  u.skill.gainSp(999, 'test');
  return { h, u, e };
}

/** The 簇火 flight fx per wave: [{ wave, n, ys, xs }] (keys 'oxi:<id>:<gen>:<wave>:<lane>'). */
function fireWaves(h) {
  const map = new Map();
  for (const fx of h.eventsOf('fx')) {
    if (fx[1] !== 'flight' || fx[4]?.skill !== 'oxi:s3') continue;
    const wave = Number(fx[4].key.split(':')[3]);
    if (!map.has(wave)) map.set(wave, []);
    map.get(wave).push(fx);
  }
  return [...map.entries()].map(([wave, list]) => ({
    wave,
    n: list.length,
    ys: [...new Set(list.map((f) => f[3]))].sort((a, b) => a - b),
    xs: [...new Set(list.map((f) => f[2]))].sort((a, b) => a - b),
  }));
}

test('S3 日冕重烈: an enemy inside the 5-row band starts the skill, without an attack', () => {
  // (9, 9) is four tiles from her melee range at (10, 5) facing RIGHT — the basic strategy would never cast here
  const { h, u } = s3Field({ enemy: [9, 9] });
  h.run(1);
  assert.equal(u.skill.rule, 'SKILL_RANGE');
  assert.ok(u.skill.activations > 0, 'cast with the enemy in the band only');
  assert.equal(u.skill.active, true);
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
});

test('S3 日冕重烈: an enemy behind her starts the skill when the first wave can reach it', () => {
  const { h, u, e } = s3Field({ enemy: [10, 3] });
  assert.ok(h.runUntil(() => h.hooksOf('damaged').some(c => c.target === e && c.dmg.tags?.includes('oxi:s3')), 4));
  assert.equal(u.skill.activations, 1);
});

test('S3 日冕重烈: the trigger band turns with her facing (UP: columns, not the row she stands in)', () => {
  const front = s3Field({ dir: 'UP', enemy: [12, 5] });
  front.h.run(1);
  assert.ok(front.u.skill.activations > 0, 'an enemy two rows up is inside the UP band');
  // facing UP the band spans columns 3..7 of her col 5: an enemy on her row at col 9 is outside it (and out of her range)
  const side = s3Field({ dir: 'UP', enemy: [10, 9] });
  side.h.run(2);
  assert.equal(side.u.skill.activations, 0);
});

test('S3 簇火: one per map row (5), overload clipped to the map rows instead of 13', () => {
  // the boss field is 5 rows (1..5) — "过载最多13行，地图只有5行的时候以5行"
  const { h, u } = s3Field({ kind: 'boss', row: 3, col: 5, dir: 'RIGHT', enemy: [2, 6] });
  h.run(24);
  assert.ok(u.findBuff('skill:oxi:s3overload'), 'reaches 过载');
  const waves = fireWaves(h);
  const first = waves[0], last = waves[waves.length - 1];
  assert.deepEqual(first.ys, [1, 2, 3, 4, 5], 'one 簇火 on each of the 5 rows');
  assert.equal(first.n, 5);
  assert.ok(waves.every((w) => w.n <= 5), 'overload lanes clipped to the 5-row map, never 13');
  assert.deepEqual(last.ys, [1, 2, 3, 4, 5]);
});

test('S3 簇火: lanes outside the map are dropped (top row of the 4-row field leaves 3)', () => {
  const { h } = s3Field({ row: 12, col: 5, dir: 'RIGHT', enemy: [11, 9] });
  h.run(1.5);
  const waves = fireWaves(h);
  assert.ok(waves.length > 0);
  assert.deepEqual(waves[0].ys, [10, 11, 12], 'rows 13/14 have no ground of the map');
});

test('S3 簇火: facing UP the band spans columns and overload stays inside the field width', () => {
  const { h } = s3Field({ row: 10, col: 5, dir: 'UP', enemy: [12, 5] });
  h.run(24);
  const waves = fireWaves(h);
  const first = waves[0], last = waves[waves.length - 1];
  assert.deepEqual(first.xs, [3, 4, 5, 6, 7], '5 columns around her');
  assert.ok(last.xs.every((x) => x >= 2 && x <= 10), 'only the field columns 2..10');
  assert.equal(last.n, 9, '13 clipped to the 9 ground columns of the rect');
});

test('S3 日冕重烈: the third-season chess record (official blackboard keys) keeps 5 rows and 过载', () => {
  // data/versions/act3autochess-v3_1/chess.json gives chess_char_6_16 to 塔露拉 with the official table's own keys
  // (normal_half_width 2 / overload_half_width 6 / heatwave_atk_scale / same_wave_repeat_damage_scale) and no 自选
  // rename — reading only rows/overload_rows left her at 1 簇火 per wave and no 过载 (user report 2026-11-18).
  const act3 = JSON.parse(readFileSync(new URL('../../data/versions/act3autochess-v3_1/chess.json', import.meta.url), 'utf8'));
  const rec = act3['chess_char_6_16_a'];
  assert.equal(rec.charId, TALULAH);
  assert.equal(rec.skill.bb.normal_half_width, 2, 'the record carries the official key, not the 自选 rows');
  assert.equal(rec.skill.bb.overload_half_width, 6);
  const h = makeBattle({ autoFinish: false, captureNoisy: true,
    defs: { chess: { 'chess_char_6_16_a': rec }, enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e6, atk: 0, speed: 0, range: 0 }) } },
    kits: { 'chess_char_6_16_a': oxiKit.char_4247_oxi },
    flags: { startOpCooldown: 0, dpPerSec: 0, dpMax: 999 },
    units: [{ chessId: 'chess_char_6_16_a', row: 10, col: 4, dir: 'RIGHT' }] });
  h.step();
  const u = h.unit('chess_char_6_16_a');
  assert.equal(u.skill.id, 'skchr_oxi_3');
  h.spawn('dummy', { pos: [9, 9] });
  u.skill.gainSp(999, 'test');
  h.run(24);
  assert.equal(u.skill.rule, 'SKILL_RANGE', 'the kit trigger, not the data DEFAULT');
  assert.ok(u.skill.activations > 0);
  assert.ok(u.findBuff('skill:oxi:s3overload'), 'reads overload_half_width / normal_interval / overload_interval');
  const waves = fireWaves(h);
  const first = waves[0], last = waves[waves.length - 1];
  assert.deepEqual(first.ys, [8, 9, 10, 11, 12], '2 × normal_half_width + 1 rows');
  assert.ok(waves.every((w) => w.n <= 5), 'overload 13 clipped to the 5-row map');
  assert.deepEqual(last.ys, [8, 9, 10, 11, 12]);
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
});

test('on the mirrored boss half S3 hits in front, fills the burn gauge and leaves damaging footprints', () => {
  for (const version of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) for (const form of ['a', 'b']) {
    const raw = getVersionData(version);
    const data = new DataSource({ ...raw, enemies: { ...raw.enemies,
      dummy: enemyRec({ key: 'dummy', hp: 1e6, atk: 0, speed: 0 }) } }, null);
    const h = makeBattle({ data, kind: 'boss', autoFinish: false, captureNoisy: true,
      hooks: ['damaged', 'elementBurst'], players: [
        { playerId: 'p1', side: 'L', units: [] },
        { playerId: 'p2', side: 'R', units: [{ uid: 1, chessId: `chess_char_6_16_${form}`, row: 10, col: 5, dir: 'RIGHT' }] },
      ],
    });
    h.step();
    const u = h.unit(1);
    assert.equal(u.skill.id, 'skchr_oxi_3');
    assert.equal(u.dir, 'LEFT');
    assert.equal(u.tileC, 15);
    const target = h.spawn('dummy', { pos: [3, 13] });
    // A different elemental cooldown must leave the wave as arts damage.
    h.b.dealElementDamage({ target, amount: target.gaugeMax, element: 'neural' });
    u.skill.gainSp(999, 'test');
    const s3Hits = () => h.hooksOf('damaged').filter(c => c.source === u && c.target === target && c.dmg.tags?.includes('oxi:s3'));
    assert.ok(h.runUntil(() => s3Hits().length > 0, 6), version);
    assert.equal(s3Hits()[0].dmg.type, 'arts');
    const wave = h.eventsOf('fx').find(ev => ev[1] === 'flight' && ev[3] === 3 && ev[4]?.skill === 'oxi:s3');
    assert.ok(wave[2] < wave[4].fx0, 'the bolt flies left from behind the operator');
    assert.ok(h.runUntil(() => h.hooksOf('elementBurst').some(c => c.source === u && c.target === target && c.element === 'burn'), 22), version);
    assert.ok(h.runUntil(() => h.hooksOf('damaged').some(c => c.source === u && c.target === target && c.dmg.tags?.includes('oxi:footprint')), 1));
    assert.ok(h.eventsOf('fx').some(ev => ev[1] === 'footprint' && ev[2] === 13 && ev[3] === 3 && ev[4].dur === 4));
    assert.ok(h.runUntil(() => s3Hits().some(c => c.dmg.type === 'elemental'), 3));
    assert.deepEqual(h.b.errors, []);
    checkInvariants(h.b);
  }
});
