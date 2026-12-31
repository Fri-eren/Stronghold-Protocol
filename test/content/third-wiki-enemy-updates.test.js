// test/content/third-wiki-enemy-updates.test.js — 第三期「规程」敌方资料更新记录（PRTS wiki）与数据一致。
//
// 来源：https://prts.wiki/w/卫戍协议·规程/PRTS盟约记录/敌方资料 的「更新记录」（11月6日 / 12月2日）与「领袖」血量表。
// tools/repair-third-wiki-enemy-updates.mjs 编码了整张表，并按 build 限定更新记录：下半（V3_1_1）是 11月6日 + 12月2日，
// 上半（V3_1）只到 11月6日（马特奥的直击爆破弹 50%、周期冷却 10 秒；链术师 85%；铳没有 0.8 的攻击半径；乌萨斯突击者队长
// 还没有 24,000 血——那些都是 12月2日 的值）。本测试钉住三件事：
//   1. 两个 build 各自的更新记录全部与 wiki 一致（和 --check 同一个判定）；
//   2. 两处按 wiki 补上的修正（11月6日）真的进了战斗：阿利斯泰尔拒绝沉睡、矩兽占用阻挡 2（而不是面板的 1）；
//   3. 上半停在 11月6日 的状态：12月2日 的数值一律不出现，领袖血量是 wiki 表里被划掉的「更新前」值。
//
// Run: node --test test/content/third-wiki-enemy-updates.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { Battle } from '../../server/sim/Battle.js';
import { DataSource, spawnsFromTemplate } from '../../server/sim/simdata.js';
import { GEO } from '../../shared/constants.js';
import { planWikiEnemyUpdates, BASE_CLAIMS, FIGHT_CLAIMS, SLEEP_IMMUNE_ENEMY } from '../../tools/repair-third-wiki-enemy-updates.mjs';

const VERSION = 'act3autochess@V3_1_1';
const UPPER = 'act3autochess@V3_1';
const LOWER_DIR = 'data/versions/act3autochess-v3_1_1';
const UPPER_DIR = 'data/versions/act3autochess-v3_1';

test('every value of the wiki update records and the leader HP table matches the shipped data', () => {
  const lower = planWikiEnemyUpdates({ dir: LOWER_DIR, check: true });
  assert.deepEqual(lower.before.base, [], '下半基础面板与 wiki 不一致');
  assert.deepEqual(lower.before.fight, [], '下半首领回合数值与 wiki 不一致');
  const upper = planWikiEnemyUpdates({ dir: UPPER_DIR, check: true });
  assert.deepEqual(upper.before.base, [], '上半基础面板与 11月6日 记录不一致');
  assert.deepEqual(upper.before.fight, [], '上半首领回合数值与 11月6日 记录不一致');
  // the lower half carries both update records, the upper half only 11月6日's
  assert.ok(lower.total > upper.total, '下半核对条目多于上半');
  assert.ok([...BASE_CLAIMS, ...FIGHT_CLAIMS].every((c) => c.date === '11-06' || c.date === '12-02'));
});

test('the leader HP table matches the wiki exactly (10 leaders x 4 difficulties + the 6 Hidden Core rows)', () => {
  const data = getVersionData(VERSION);
  // wiki 「领袖属性」表：标准 / 险境 / 绝境 / 终极；红色为隐秘核心
  const table = {
    boss_1: [312048, 1040160, 2600400, 6501000],
    boss_2: [145800, 486000, 1215000, 3037500],
    boss_3: [317520, 1058400, 2646000, 6615000],
    boss_4: [314640, 1048800, 2622000, 6555000],
    boss_6: [279720, 932400, 2331000, 5827500],
    boss_7: [319968, 1066560, 2666400, 6666000],
    boss_11: [191520, 638400, 1596000, 3990000],
    boss_12: [298800, 996000, 2490000, 6225000],
    boss_13: [166320, 554400, 1386000, 3465000],
    boss_17: [119340, 397800, 994500, 2486250],
    // 隐秘核心（wiki 红色数值）
    boss_8: [517104, 1723680, 4309200, 10773000],
    boss_9: [387504, 1291680, 3229200, 8073000],
    boss_10: [675792, 2252640, 5631600, 14079000],
    boss_14: [395010, 1316700, 3291750, 8229375],
    boss_15: [510948, 1703160, 4257900, 10644750],
    boss_16: [393450, 1311500, 3278750, 8196875],
  };
  for (const [id, want] of Object.entries(table)) {
    const b = data.bosses[id];
    assert.ok(b, id + ' 存在');
    assert.deepEqual([b.bloodPoint.FUNNY, b.bloodPoint.NORMAL, b.bloodPoint.HARD, b.bloodPoint.ABYSS], want, id);
  }
});

/** One leader battle of a third-season boss template. */
function bossBattle(data, templateId, stageId = 'act3autochess_m01') {
  const wave = data.waves[templateId];
  const conv = spawnsFromTemplate(wave);
  const players = [{ playerId: 'p1', side: 'L', units: [] }];
  if (!wave.solo) players.push({ playerId: 'p2', side: 'R', units: [] });
  const battle = new Battle({
    seed: 1, kind: templateId.includes('_h08_') ? 'hidden' : 'boss', stageId, rect: { ...GEO.BOSS_RECT },
    routes: conv.routes, spawns: conv.spawns, players, data: new DataSource(data, null),
    // the match layer hands the round's overrides to the battle (server/match/match/bossRounds.js: enemyOverrides)
    enemyOverrides: wave.overrides ?? {},
    autoFinish: false, timeLimit: 60, quiet: true, waveTemplate: templateId,
  });
  for (let i = 0; i < 120 && !battle.enemies.some((e) => e.tag === 'boss'); i++) battle.step();
  return battle;
}

test('矩兽 occupies 2 block slots in its round (wiki 11月6日 "占用阻挡数变为2")', () => {
  const data = getVersionData(VERSION);
  for (const templateId of ['act3autochess_h07_11', 'act3autochess_h07_11_s']) {
    const battle = bossBattle(data, templateId);
    const boss = battle.enemies.find((e) => e.tag === 'boss');
    assert.ok(boss, templateId + ': 首领已上场');
    assert.equal(boss.defId, 'enemy_2124_dyjsfg');
    // an enemy's occupancy is `blockWeight` (spawns.js: def.blockCnt → blockWeight); `s.blockCnt` is a blocker's capacity
    assert.equal(boss.blockWeight, 2, templateId + ': 占用阻挡数（blockWeight）');
    // the panel value alone is still 1 (the round overrides it)
    assert.equal(data.enemies.enemy_2124_dyjsfg.stats.blockCnt, 1);
  }
});

test('阿利斯泰尔 refuses 沉睡 in its round (wiki 11月6日 "额外拥有沉睡抗性")', () => {
  const data = getVersionData(VERSION);
  assert.equal(data.enemies[SLEEP_IMMUNE_ENEMY].immunities.sleep, true, '记录带沉睡抗性');
  for (const templateId of ['act3autochess_h07_06', 'act3autochess_h07_06_s']) {
    const battle = bossBattle(data, templateId);
    const boss = battle.enemies.find((e) => e.tag === 'boss');
    assert.ok(boss, templateId + ': 首领已上场');
    assert.equal(battle.applyStatus(boss, 'sleep', { duration: 5 }), false, templateId + ': 沉睡被拒绝');
    assert.equal(boss.findBuff('sleep'), null, templateId + ': 没有沉睡 buff');
    // a stun is still allowed: the wiki grants 沉睡抗性 only
    assert.equal(battle.applyStatus(boss, 'stun', { duration: 5 }), true, templateId + ': 晕眩仍然生效');
  }
});
test('the upper half stays on the 11月6日 state: no 12月2日 value appears', () => {
  const upper = getVersionData(UPPER);
  const enemies = upper.enemies;
  // 马特奥的近卫: 11月6日 的 50 % / 10 s (12月2日 才是 40 % / 15 s)
  const cross = (enemies.enemy_1409_bdguad_2.skills || []).find((s) => s.prefabKey === 'CrossBomb');
  assert.equal(cross.cooldown, 10, '上半 CrossBomb 冷却');
  assert.equal(cross.bb.atk_scale, 0.5, '上半 CrossBomb 倍率');
  // 链术师: 12月2日 之前是 85 %
  assert.equal(enemies.enemy_1225_dkmage.talents.bb['epdamage.attack@chain.atk_scale'], 0.85);
  assert.equal(enemies.enemy_1225_dkmage_2.talents.bb['epdamage.attack@chain.atk_scale'], 0.85);
  // 聚焦 / 棱镜魂灵残迹: 12月2日 之前是 40 % / 50 %
  assert.equal((enemies.enemy_1429_lrwzrd.skills || []).find((s) => s.prefabKey === 'Laser').bb.atk_scale, 0.4);
  assert.equal((enemies.enemy_1429_lrwzrd_2.skills || []).find((s) => s.prefabKey === 'Laser').bb.atk_scale, 0.5);
  // 铳 的攻击半径 0.8 与乌萨斯突击者队长的 24,000 血都是 12月2日 才有的覆盖
  const hunt = (upper.waves.act3autochess_h07_02.overrides || {}).enemy_9017_achunt;
  assert.equal(hunt.stats?.rangeRadius, undefined, '上半 铳 没有 0.8 半径覆盖');
  assert.equal(hunt.skills.find((s) => s.prefabKey === '1').cooldown, 999, '但 11月6日 的 999 秒在');
  assert.equal((upper.waves.act3autochess_h08_04.overrides || {}).enemy_1111_ucommd_2, undefined, '上半没有 24,000 血的覆盖');
  // 而 11月6日 的两处修正在上半同样生效
  assert.equal(enemies.enemy_9032_aclionk.immunities.sleep, true);
  for (const tpl of ['act3autochess_h07_11', 'act3autochess_h07_11_s']) {
    assert.equal(upper.waves[tpl].overrides.enemy_2124_dyjsfg.stats.blockCnt, 2, tpl);
  }
});

test('the upper half leader HP matches the pre-12月2日 values in the wiki table', () => {
  const upper = getVersionData(UPPER);
  const before = {
    boss_1: [283680, 945600, 2364000, 3940000],
    boss_2: [162000, 540000, 1350000, 2250000],
    boss_3: [302400, 1008000, 2520000, 4200000],
    boss_4: [314640, 1048800, 2622000, 4370000],
    boss_6: [266400, 888000, 2220000, 3700000],
    boss_7: [290880, 969600, 2424000, 4040000],
    boss_11: [239400, 798000, 1995000, 3325000],
    boss_12: [298800, 996000, 2490000, 4150000],
    boss_13: [151200, 504000, 1260000, 2100000],
    boss_17: [140400, 468000, 1170000, 1950000],
  };
  for (const [id, want] of Object.entries(before)) {
    const b = upper.bosses[id];
    assert.deepEqual([b.bloodPoint.FUNNY, b.bloodPoint.NORMAL, b.bloodPoint.HARD, b.bloodPoint.ABYSS], want, id);
  }
  // 隐秘核心只在险境 / 绝境 / 终极出现（标准没有那一列）：wiki 表里被划掉的旧值
  const hidden = {
    boss_8: [1641600, 4104000, 6840000],
    boss_9: [1435200, 3588000, 5980000],
    boss_10: [1732800, 4332000, 7220000],
    boss_14: [1254000, 3135000, 5225000],
    boss_15: [1892400, 4731000, 7885000],
    boss_16: [1482000, 3705000, 6175000],
  };
  for (const [id, want] of Object.entries(hidden)) {
    const b = upper.bosses[id];
    assert.deepEqual([b.bloodPoint.NORMAL, b.bloodPoint.HARD, b.bloodPoint.ABYSS], want, id);
  }
});

test('the upper half fights with the 11月6日 corrections too', () => {
  const data = getVersionData(UPPER);
  for (const templateId of ['act3autochess_h07_11', 'act3autochess_h07_11_s']) {
    const battle = bossBattle(data, templateId);
    const boss = battle.enemies.find((e) => e.tag === 'boss');
    assert.ok(boss, templateId + ': 首领已上场');
    assert.equal(boss.blockWeight, 2, templateId + ': 上半 矩兽占用阻挡数');
  }
  for (const templateId of ['act3autochess_h07_06', 'act3autochess_h07_06_s']) {
    const battle = bossBattle(data, templateId);
    const boss = battle.enemies.find((e) => e.tag === 'boss');
    assert.ok(boss, templateId + ': 首领已上场');
    assert.equal(battle.applyStatus(boss, 'sleep', { duration: 5 }), false, templateId + ': 上半 沉睡被拒绝');
  }
});
