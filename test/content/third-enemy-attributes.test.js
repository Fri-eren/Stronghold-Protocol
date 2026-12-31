// test/content/third-enemy-attributes.test.js — 第三期敌人的「怪物数值」属性以官方 randomEnemyAttributeDict 为准。
//
// 官方真值：本地客户端 79.2.0 的 activity_table FlatBuffers autoChessData.randomEnemyAttributeDict（456 条）
// = { enemyKey, level, extraEnemyIdentifier, extraEnemyKeyList, isFlyEnemy, enemyBattleEffectivenessFactor }。
// 工具：tools/repair-third-enemy-attributes.mjs 把 level / beFactor / isFlyEnemy / be 写回
// data/versions/act3autochess-v3_1/enemies.json。beFactor 决定 server/match/waves.js 官方生成器的替换数量
// （P(k)/f(k)），be（战力评分）= round((maxHp·1 + atk·5 + def·3 + res·3) / beFactor)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { attrPower } from '../../server/match/waves.js';
import { GameData } from '../../server/match/gamedata.js';
import { DataSource } from '../../server/sim/simdata.js';
import { chessRec, makeBattle } from '../helpers/battleHarness.js';

const QUIET = { info() {}, warn() {}, error() {} };
const data = getVersionData('act3autochess@V3_1', { log: QUIET });

const BOAR = 'enemy_1309_mhboar_2';

function boarBattle(speedMul = 1) {
  const wall = (id, blockCnt) => chessRec({ id, profession: 'TANK', skill: null,
    stats: { atk: 0, def: 100, maxHp: 100000, blockCnt } });
  return makeBattle({
    data: new DataSource({
      enemies: { [BOAR]: data.enemies[BOAR] },
      chess: { passer: wall('passer', 1), blocker: wall('blocker', 2) },
    }),
    units: [{ chessId: 'passer', row: 9, col: 8 }, { chessId: 'blocker', row: 9, col: 5 }],
    enemies: [{ key: BOAR, pos: [9, 8.6], mods: { atkMul: 3, speedMul } }],
    autoFinish: false,
    hooks: ['damageApplied'],
  });
}

test('狂暴凶豕兽 passes a one-block operator, collides once, and spends a charge on its blocker', () => {
  const h = boarBattle();
  h.step();
  const e = h.b.enemies[0];
  const passer = h.unit('passer'), blocker = h.unit('blocker');
  const hits = (unit) => h.hooksOf('damageApplied').filter((hit) => hit.source === e && hit.target === unit);
  assert.equal(e.blockWeight, 2);
  assert.equal(e.s.atk, 2100);
  assert.ok(h.runUntil(() => hits(passer).length > 0, 2));
  assert.equal(hits(passer)[0].amount, 0.4 * 800 - 100, 'collision uses speed and normal physical mitigation');
  assert.ok(h.runUntil(() => e.blockedBy === blocker, 15));
  assert.equal(hits(passer).length, 1, 'staying within the aura does not repeat the collision');
  const chargeSpeed = e.s.moveSpeed;
  assert.ok(chargeSpeed > 0.4);
  assert.ok(h.runUntil(() => hits(blocker).length >= 2, 5));
  const [normal, extra] = hits(blocker);
  assert.equal(normal.amount, 2100 - 100, 'the charge does not change the attack stat');
  assert.ok(Math.abs(extra.amount - (chargeSpeed * 600 - 100)) < 1e-9);
  assert.equal(extra.dmg.calculation, 'precomputed');
  assert.equal(extra.dmg.applyWay, 'MELEE');
  assert.equal(e.s.moveSpeed, 0.4, 'successful extra damage ends the charge');
  assert.ok(h.runUntil(() => hits(blocker).length === 3, 5));
  assert.equal(hits(blocker)[2].amount, normal.amount, 'later attacks while blocked have no charge hit');
  assert.deepEqual(h.b.errors, []);
});

test('狂暴凶豕兽 adds speed stacks linearly after its charge delay and resets on crowd control', () => {
  const h = boarBattle();
  h.step();
  const e = h.b.enemies[0];
  h.run(2.9);
  assert.equal(e.s.moveSpeed, 0.4);
  assert.ok(h.runUntil(() => e.s.moveSpeed > 0.4, 0.7));
  assert.ok(Math.abs(e.s.moveSpeed - 0.4 * (1 + 0.333)) < 1e-9);
  h.run(0.34);
  assert.ok(Math.abs(e.s.moveSpeed - 0.4 * (1 + 2 * 0.333)) < 1e-9);
  h.b.applyStatus(e, 'bind', { duration: 0.5 });
  h.run(0.15);
  assert.equal(e.s.moveSpeed, 0);
  h.run(2.9);
  assert.equal(e.s.moveSpeed, 0.4, 'restarting the charge has a fresh delay');
  assert.deepEqual(h.b.errors, []);
});

test('狂暴凶豕兽 counts the failed warm-up attempts toward the charge cap', () => {
  const h = boarBattle(0.05);
  h.run(12);
  const e = h.b.enemies[0];
  const expected = 0.4 * 0.05 * (1 + (35 - 9) * 0.333);
  assert.ok(Math.abs(e.s.moveSpeed - expected) < 1e-9);
  h.run(4);
  assert.ok(Math.abs(e.s.moveSpeed - expected) < 1e-9);
  assert.deepEqual(h.b.errors, []);
});

/** 与上一季（data/versions/act2autochess-v2_1/enemies.json）不同、由本季官方表改写的战力系数。 */
const OFFICIAL_BE_FACTOR = {
  enemy_1005_yokai: 0.25,enemy_1005_yokai_3: 1,enemy_1006_shield_3: 1.1,enemy_1009_lurker: 0.85,
  enemy_1010_demon_2: 1.2,enemy_1041_lazerd: 0.8,enemy_1041_lazerd_2: 0.65,enemy_1045_hammer_2: 0.6,
  enemy_1071_dftman: 1.2,enemy_1121_lifbos_2: 1.1,enemy_1160_hvyslr_2: 0.6,enemy_1170_dushld: 1.1,
  enemy_1170_dushld_2: 1.1,enemy_1172_dugago: 0.36,enemy_1172_dugago_2: 0.36,enemy_1174_duholy_2: 0.7,
  enemy_1199_sfjin: 0.2,enemy_1207_sfji: 0.25,enemy_1254_lypa_2: 1.2,enemy_1270_nhstlk_2: 1.1,
  enemy_1272_nhtank: 0.36,enemy_1272_nhtank_2: 0.36,enemy_1275_dwlock_2: 0.48,enemy_1283_sgkill: 0.5,
  enemy_1292_duskld: 0.84,enemy_1320_wdrrl_2: 0.6,enemy_1329_cbshld: 1.1,enemy_1329_cbshld_2: 1.2,
  enemy_1387_winshd: 0.84,enemy_1389_winbab_2: 0.25,enemy_1433_dsbasi_2: 0.5,enemy_1439_dslntf: 0.2,
  enemy_1439_dslntf_2: 0.2,enemy_2016_csphtm: 0.5,enemy_2017_csphts: 0.5,enemy_2021_syfish: 0.4,
  enemy_2025_syufo: 0.4,enemy_9006_actoxi: 0.9,enemy_9007_acelem: 0.6,enemy_9008_acbunn: 0.4,
  enemy_9010_acpupp: 0.9,enemy_9011_acrefr: 0.8,enemy_10067_ftsjc: 0.3,enemy_10083_hlbird: 0.5,
  enemy_10122_uacann_2: 0.1,enemy_10124_uashld_2: 0.6,enemy_1406_chghmr: 0.48,enemy_1375_ltnclr: 0.4,
  enemy_1375_ltnclr_2: 0.6,enemy_1388_wingnt: 0.3,enemy_1388_wingnt_2: 0.22,enemy_1191_krgrg: 0.6,
  enemy_1191_krgrg_2: 0.4,enemy_1219_mtrbty: 0.35,enemy_1409_bdguad_2: 0.3,enemy_1431_lrmzrd: 0.3,
  enemy_1431_lrmzrd_2: 0.36,enemy_1226_dklord: 0.4,enemy_1226_dklord_2: 0.4,enemy_1362_dfat: 0.3,
  enemy_1362_dfat_2: 0.36,enemy_1225_dkmage: 0.2,enemy_1225_dkmage_2: 0.2,enemy_1437_dsfull: 0.5,
  enemy_1437_dsfull_2: 0.6,enemy_1104_lfkght_3: 0.35,enemy_1133_harchn: 0.5,enemy_1133_harchn_2: 0.4,
  enemy_9030_acpara: 0.3,enemy_9034_acblk: 0.3,enemy_9039_acrefm: 0.6,enemy_9040_accrit: 0.5,
  enemy_9035_acspider: 1,enemy_9037_aceel: 1,enemy_2124_dyjsfg: 0.5,enemy_9036_acweb: 1,enemy_1424_lrboom: 0.5,
  enemy_9024_acsgnt: 0.5,enemy_1435_dsflys: 0.5,enemy_9029_acfnc: 1,enemy_10196_ubba_2: 0.5,
  enemy_9027_acfnca: 1,enemy_9028_acfncb: 1,enemy_9035_acspider_2: 1,enemy_9037_aceel_2: 1,
};
/** 本季官方表把移动方式改为飞行的敌人（routes / 飞行回合按它分类）。 */
const OFFICIAL_FLY = ['enemy_9014_acstma', 'enemy_9015_acstmb', 'enemy_1435_dsflys', 'enemy_9027_acfnca'];

test('every enemy carries the official season-3 effectiveness factor', () => {
  const wrong = [];
  for (const [id, beFactor] of Object.entries(OFFICIAL_BE_FACTOR)) {
    const record = data.enemies[id];
    assert.ok(record, id);
    if (Math.abs(record.beFactor - beFactor) > 1e-9) wrong.push(id + ': ' + record.beFactor + ' ≠ ' + beFactor);
  }
  assert.deepEqual(wrong, [], wrong.length + ' 只敌人的 beFactor 不是本季官方值（仍是上一季的）');
});

test('the official fly flag reaches the enemy records', () => {
  for (const id of OFFICIAL_FLY) assert.equal(data.enemies[id].isFlyEnemy, true, id);
});

test('be (战力评分) is the official formula over the official factor', () => {
  for (const [id, record] of Object.entries(data.enemies)) {
    if (!Number.isFinite(record.be)) continue;
    const s = record.stats;
    assert.ok(record.beFactor > 0, id + ': beFactor');
    assert.equal(record.be, Math.round((s.maxHp + s.atk * 5 + s.def * 3 + s.res * 3) / record.beFactor), id + ': be');
  }
});

test('the generator uses the reference effectiveness power and the battle uses the reference attack', () => {
  const gd = new GameData(data, 'mode_multi_normal');
  for (const id of ['enemy_1000_gopro_2', 'enemy_1435_dsflys']) {
    const record = data.enemies[id];
    const s = record.stats;
    const expected = s.atk * 5 + s.maxHp + s.def * 3 + s.res * 3;
    assert.ok(Math.abs(attrPower(gd, id) - expected) <= Math.max(1, expected * 1e-6), id + ': attrPower');
  }
  // The reference table keeps the draw's power from before its battle attack adjustment.
  assert.equal(gd.enemy('enemy_1226_dklord').stats.atk, 800);
  assert.equal(attrPower(gd, 'enemy_1226_dklord'), 21460);
  assert.equal(gd.enemy('enemy_1362_dfat').stats.atk, 900);
  assert.equal(attrPower(gd, 'enemy_1362_dfat'), 31420);
});
