// test/content/kits_acrbot.test.js — “暴躁铁皮” (char_618_acrbot, chess_char_5_22_a/b, 第三期).
//
// The body does not exist in 79.2.0's character_table: tools/repair-third-special-op.mjs fills the V3_1 record from the
// PRTS page, band_mech grants it in round 1, and ops/ver-acrbot.js is the kit. These checks pin the data the grant hands
// out, the band's prep hook, the 4/6 equipment capacity and the kit's battle numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkInvariants, chessRec, enemyRec, makeBattle } from '../helpers/battleHarness.js';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import kit from '../../server/sim/content/kits/ops/ver-acrbot.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { bandMetaHandler } from '../../server/sim/content/bands/meta.js';
import { PlayerItems } from '../../server/match/player/items.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = root + 'data/versions/act3autochess-v3_1/';
const chess = JSON.parse(fs.readFileSync(dir + 'chess.json', 'utf8'));
const rec = chess.chess_char_5_22_a;
const ITEMS = ['chess_item_1_01_e_a', 'chess_item_2_03_e_a', 'chess_item_3_06_e_a', 'chess_item_4_09_e_a'];

for (const id of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
  test(`${id}: all four scopes multiply damage at a center distance greater than three tiles`, t => {
    const version = getVersionData(id);
    setGameData(version);
    t.after(() => setGameData(null));
    const scope = Object.values(version.items).find(item => item.effectId === 'eff_acgarm063');
    const dummy = enemyRec({ key: 'dummy', hp: 20000, speed: 0 });
    const data = new DataSource({ ...version, enemies: { ...version.enemies, dummy } }, null);
    const h = makeBattle({ data, units: [
      { chessId: 'chess_char_5_22_a', row: 10, col: 3, items: Array(4).fill(scope.id) },
    ] });
    h.step();
    const u = h.unit(1);
    for (const [pos, expected] of [[[10, 5.99], 100], [[10, 6], 100], [[10, 6.01], 506.25]]) {
      const target = h.spawn('dummy', { pos });
      assert.equal(h.b.dealDamage({ source: u, target, amount: 100, type: 'true', isAttack: true }), expected);
    }
    assert.deepEqual(h.b.errors, []);

    const normalHit = (items) => {
      const field = makeBattle({ data, captureNoisy: true, units: [
        { chessId: 'chess_char_5_22_b', row: 10, col: 3, items },
      ] });
      field.step();
      const wearer = field.unit(1), target = field.spawn('dummy', { pos: [10, 6.01] });
      const hit = () => field.hooksOf('damaged').find(c => c.source === wearer && c.target === target && c.dmg.isAttack);
      assert.ok(field.runUntil(hit, 3));
      assert.deepEqual(field.b.errors, []);
      return hit().amount;
    };
    assert.ok(Math.abs(normalHit(Array(4).fill(scope.id)) - normalHit([]) * 5.0625) < 0.001);
  });

  test(`${id}: four identical stat-grant items keep four independent buffs`, t => {
    const version = getVersionData(id);
    setGameData(version);
    t.after(() => setGameData(null));
    const dagger = Object.values(version.items).find(item => item.effectId === 'eff_acgarm040');
    const h = makeBattle({ data: new DataSource(version, null), units: [
      { chessId: 'chess_char_5_22_a', row: 10, col: 3, items: Array(4).fill(dagger.id) },
    ] });
    h.step();
    const u = h.unit(1);
    const before = u.s.atk;
    h.b.emit('skillStart', { unit: u });
    assert.ok(Math.abs(u.s.atk - before * (1 + 4 * dagger.params.atk)) < 0.001);
    assert.deepEqual(h.b.errors, []);
  });

  test(`${id}: 暴躁铁皮 heals with 汲取者之喙 and the active 汲取者之镰 through 禁疗`, t => {
    const version = getVersionData(id);
    setGameData(version);
    t.after(() => setGameData(null));
    const key = 'enemy_acrbot_drain';
    const data = new DataSource({ ...version,
      enemies: { ...version.enemies, [key]: enemyRec({ key, hp: 20000, speed: 0 }) },
    }, null);
    for (const effectId of ['eff_acarm152', 'eff_acarm154']) {
      const { id: itemId } = Object.values(version.items).find(item => item.effectId === effectId);
      const chessId = 'chess_char_5_22_a';
      const h = makeBattle({ data, autoFinish: false, units: [{ chessId, row: 10, col: 4, items: [itemId] }] });
      h.step();
      const u = h.unit(chessId), enemy = h.spawn(key, { pos: [10, 5] });
      assert.equal(u.profile.noHeal, true);
      if (effectId === 'eff_acarm152') h.b.addBuff(u, { key: 'test:healFree', flags: { healFree: true } });
      else assert.equal(u.skill.activate('test', { free: true }), true);
      const hp = u.hp = u.s.maxHp / 2;
      assert.equal(h.b.heal({ source: null, target: u, amount: 100 }), 0);
      assert.equal(h.b.heal({ source: u, target: u, amount: 100 }), 0);
      assert.equal(h.b.dealDamage({ source: u, target: enemy, amount: 100, type: 'true' }), 100);
      assert.equal(h.b.dealDamage({ source: u, target: enemy, amount: 100, type: 'true', tags: ['item'] }), 100);
      assert.ok(Math.abs(u.hp - hp - (effectId === 'eff_acarm152' ? 10 : 20)) < 0.001, `${effectId}: ${u.hp - hp} HP restored`);
      assert.deepEqual(h.b.errors, []);
    }
  });

  test(`${id}: active 不屈 covers 暴躁铁皮 as a ground operator`, () => {
    const data = new DataSource(getVersionData(id), null);
    for (const form of ['a', 'b']) {
      const chessId = `chess_char_5_22_${form}`;
      const h = makeBattle({ data, autoFinish: false, bonds: { indomShip: { count: 3, active: true, tier: 2, layers: 211 } },
        units: [{ chessId, row: 10, col: 4 }, { chessId: 'chess_char_1_01_a', row: 10, col: 5 }] });
      h.step();
      const u = h.unit(chessId), other = h.unit('chess_char_1_01_a');
      const before = other.skill.sp;
      const deployment = u.deploySeq;
      assert.equal(u.skill.activate('test', { free: true }), true);
      h.b.dealDamage({ source: null, target: u, amount: 1e8, type: 'true' });
      assert.ok(u.alive && u.deployed && u.deploySeq > deployment);
      assert.equal(other.skill.sp - before, 5);
      checkInvariants(h.b);
    }
  });

  test(`${id}: 大丑的愤怒 can hit allies with or without enemies present`, () => {
    const version = getVersionData(id);
    const key = 'enemy_acrbot_test';
    const ally = chessRec({ id: 'test_acrbot_ally', stats: { maxHp: 20000, atk: 0 }, skill: null });
    const data = new DataSource({
      ...version, chess: { ...version.chess, [ally.chessId]: ally },
      enemies: { ...version.enemies, [key]: enemyRec({ key, hp: 20000, speed: 0 }) },
    }, null);
    const chessId = 'chess_char_5_22_a';
    const h = makeBattle({ data, autoFinish: false, units: [
      { chessId, row: 10, col: 4 },
      { chessId: ally.chessId, row: 10, col: 5, uid: 2 },
      { chessId: ally.chessId, row: 10, col: 6, uid: 3 },
      { chessId: ally.chessId, row: 10, col: 7, uid: 4 },
    ] });
    h.step();
    const u = h.unit(chessId);
    const near = h.unit(2), isolated = h.unit(3), far = h.unit(4);
    h.b.addBuff(isolated, { key: 'test:isolated', flags: { isolated: true } });
    u.skill.gainSp(100, 'test');
    h.run(1.7);
    assert.equal(u.skill.activations, 0, 'allies alone do not start the skill');
    assert.equal(near.hp, near.s.maxHp);
    const enemy = h.spawn(key, { pos: [10, 4] });
    h.run(0.2);
    assert.equal(u.skill.active, true);
    assert.ok(enemy.hp < enemy.s.maxHp, 'the attack hits an enemy');
    const firstHp = near.hp;
    assert.ok(firstHp < near.s.maxHp, 'the same attack hits the ally');
    h.b.dealDamage({ source: null, target: enemy, amount: enemy.hp, type: 'true' });
    h.run(1.1);
    assert.ok(near.hp < firstHp, 'the active skill attacks even with only allies in range');
    assert.equal(isolated.hp, isolated.s.maxHp);
    assert.equal(far.hp, far.s.maxHp);
    assert.equal(u.hp, u.s.maxHp);
    u.skill.end('test');
    const after = near.hp;
    h.run(1.7);
    assert.equal(near.hp, after, 'friendly fire ends with the skill');
    checkInvariants(h.b);
  });
}

test('暴躁铁皮 record: body, range, elite form and capacity', () => {
  assert.equal(rec.charId, 'char_618_acrbot');
  assert.equal(rec.isHidden, true, 'a hidden grant-only chess, never a shop slot');
  assert.equal(rec.stats.maxHp, 2501);
  assert.equal(rec.stats.atk, 518);
  assert.equal(rec.stats.def, 378);
  assert.equal(rec.stats.res, 10);
  assert.equal(rec.stats.cost, 36);
  assert.equal(rec.stats.blockCnt, 3);
  assert.equal(rec.rangeId, '1-1');
  assert.deepEqual(rec.rangeGrid, [[0, 0], [0, 1]]);
  assert.equal(rec.dmgType, 'phys');
  assert.equal(rec.attackKind, 'melee');
  assert.equal(rec.equipSlots, 4);
  assert.equal(chess.chess_char_5_22_b.equipSlots, 6);
  assert.equal(rec.skills.length, 1);
  assert.equal(rec.skills[0].name, '大丑的愤怒');
  assert.equal(rec.skills[0].spCost, 20);
  assert.equal(chess.chess_char_5_22_b.skills[0].spCost, 17);
});

test('band_mech grants the special operator in round 1 only', () => {
  const data = {
    config: { version: { id: 'act3autochess@V3_1' } },
    bands: JSON.parse(fs.readFileSync(dir + 'bands.json', 'utf8')),
    effects: JSON.parse(fs.readFileSync(dir + 'effects.json', 'utf8')),
    chess,
  };
  setGameData(data);
  const handler = bandMetaHandler('band_mech');
  assert.ok(handler && typeof handler.onPrepStart === 'function');
  const grants = [];
  const ctx = {
    round: 1,
    gd: { item: () => null, chess: (id) => chess[id] ?? null },
    grantChess: (id, opts) => { grants.push([id, opts]); return {}; },
    grantItem: () => ({}),
    counter: () => 0, setCounter: () => {}, incCounter: () => 1,
    rng: { pick: (a) => a[0] },
    board: () => [], shopSlots: () => [], rollPool: () => null, rollChess: () => null,
    shopLevel: () => 1, addLayers: () => 0, teammates: () => [],
  };
  handler.onPrepStart(ctx);
  assert.deepEqual(grants.map((g) => g[0]), ['chess_char_5_22_a']);
  assert.equal(grants[0][1].requirePool, false);
  ctx.round = 2;
  handler.onPrepStart(ctx);
  assert.equal(grants.length, 1);
  setGameData(null);
});

test('equipment capacity follows the chess record (4 here, 2 elsewhere)', () => {
  const fake = {
    gd: { chess: (id) => chess[id] ?? null, equipPerChess: 2, item: () => ({ canGiveBond: false }) },
    m: { rules: null, dispatchItem: () => {} },
    releaseItemStock: () => {},
  };
  const attach = (target, item) => PlayerItems.prototype._attach.call(fake, target, item, null);
  const special = { id: 'chess_char_5_22_a', items: [] };
  for (let i = 0; i < 4; i++) attach(special, { uid: i + 1, id: ITEMS[i] });
  assert.equal(special.items.length, 4);
  attach(special, { uid: 99, id: ITEMS[0] });
  assert.equal(special.items.length, 4, 'a fifth piece replaces, it does not stack');
  assert.equal(special.items.at(-1).uid, 99);
  const ordinary = { id: 'chess_char_4_08_a', items: [] };
  for (let i = 0; i < 3; i++) attach(ordinary, { uid: i + 1, id: ITEMS[i] });
  assert.equal(ordinary.items.length, 2, 'every other chess keeps the room default');
});

test('kit: four pieces, attack distance, skill mods/immunity and the death blast', () => {
  const opts = {
    units: [{ chessId: 'chess_char_5_22_a', row: 10, col: 5, items: ITEMS }],
    enemies: [{ key: 'enemy_1422_lrsldr', time: 0, pos: [10, 4] }],
    defs: { chess: { chess_char_5_22_a: rec } },
    kits: { chess_char_5_22_a: kit.char_618_acrbot },
    seed: 7,
  };
  const h = makeBattle(opts);
  const u = h.unit('chess_char_5_22_a');
  assert.equal(u.kit.generic, undefined, 'the hand-authored kit wins');
  assert.equal(u.kit.trait?.hitAllBlocked, true);
  assert.equal(u.profile.hitAllBlocked, true);
  assert.equal(u.items.length, 4);
  h.run(0.2);
  assert.equal(u.s.rangeExtend, 1, '酋长之威 +1 attack distance');
  assert.equal(u.s.blockCnt, 3);

  u.skill.gainSp(100, 'test');
  u.skill.activate('test', { free: true });
  h.step(0.2);
  assert.equal(u.skill.active, true);
  assert.ok(u.s.atk > 518, 'ATK +160 %');
  assert.ok(u.s.maxHp > 2501, 'HP +60 %');
  assert.equal(u.s.interval, 1, '1.6 s − 0.6 s');
  assert.equal(h.battle.applyStatus(u, 'stun', { duration: 2, source: null }), false, 'immune while the skill runs');

  const e = h.enemies()[0];
  assert.ok(e, 'the blast needs a target');
  const before = e.hp;
  h.battle.dealDamage({ source: null, target: u, amount: 1e9, type: 'true' });
  h.step(0.2);
  assert.ok(!e.alive || e.hp < before, '荒蛮之心 damages the neighbours');
});
