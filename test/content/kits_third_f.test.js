// test/content/kits_third_f.test.js — the hand-written third-season kits of batch f (docs/SIM.md §7.2/§7.3):
// 罗比菈塔 (char_484_robrta), 乌有 (char_455_nothin), 奥尔佳 (char_4245_alga), 青枳 (char_488_buildr),
// 历阵锐枪芬 (char_1036_fang2) and 阿米娅（医疗） (char_1037_amiya3).
//
// The V3_1 build is the production field: those operators keep chess ids the default data gives other operators, so every
// unit is fielded through a DataSource of that build (as test/content/third-kits.test.js does) and must resolve its
// own hand-written kit by charId (officialKitKey). Numbers come from the data (Lv4 normal / Lv7 elite), never from memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const raw = getVersionData('act3autochess@V3_1');
const source = new DataSource(raw, null);
/** A V3_1 DataSource with synthetic enemies merged in (opts.defs is ignored once opts.data is given). */
const withEnemies = (enemies) => new DataSource({ ...raw, enemies: { ...raw.enemies, ...enemies } }, null);
const mk = (opts = {}, enemies = null) => makeBattle({ data: enemies ? withEnemies(enemies) : source, ...opts });
const dummy = (o = {}) => enemyRec({ key: 'enemy_dummy', hp: 1e7, speed: 0, atk: 0, def: 0, res: 0, ...o });
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);
/** Fill the skill's charges so it may cast now (the harness has no SP cheats: a charge is what ready needs). */
const charge = (u) => u.skill.gainSp(1e6, 'init', true, { ignoreLock: true });
/** The unit runs its own hand-written kit (not the generic one). */
const ownKit = (u, charId) => {
  assert.equal(u.def.charId, charId);
  assert.ok(u.kit && typeof u.kit === 'object', 'a kit is installed');
  assert.equal(u.kit.skillSource, 'skills', 'every skill of the kit is authored in skills');
  assert.ok(!u.kit.generic, 'not the generic kit');
};
const defId = (u) => u.id;
const end = (h) => checkInvariants(h.b);

// ===============================================================================================================
// 罗比菈塔 (char_484_robrta, chess_char_3_19_a)
test('罗比菈塔 S1 叙拉古式上妆: ATK/DEF +22 % (Lv4)', () => {
  const h = mk({ units: [{ chessId: 'chess_char_3_19_a', row: 10, col: 4, skillIndex: 0 }], timeLimit: 60, autoFinish: false, enemies: [] });
  const u = h.unit('chess_char_3_19_a');
  ownKit(u, 'char_484_robrta');
  h.run(0.2);
  const atk0 = u.s.atk, def0 = u.s.def;
  charge(u);
  assert.ok(u.skill.activate('manual'), 'the skill casts');
  near(u.s.atk, atk0 * 1.22);
  near(u.s.def, def0 * 1.22);
  h.run(31);
  assert.equal(u.skill.active, false, '30 s');
  near(u.s.atk, atk0);
  end(h);
});

test('罗比菈塔 S2 全自动造型仪: 停止攻击, 阻挡数+1, DEF +35 %, +1 造型仪 at the end', () => {
  const h = mk({ units: [{ chessId: 'chess_char_3_19_a', row: 10, col: 4 }], timeLimit: 40, autoFinish: false, hooks: ['attack'],
    enemies: [{ key: 'enemy_dummy', pos: [10, 5] }] }, { enemy_dummy: dummy() });
  const u = h.unit('chess_char_3_19_a');
  ownKit(u, 'char_484_robrta');
  h.run(0.2);
  const def0 = u.s.def, block0 = u.s.blockCnt, attacks0 = h.hooksOf('attack').length;
  charge(u);
  assert.ok(u.skill.activate('manual'));
  assert.equal(u.skill.spec.attack?.noAttack, true);
  assert.equal(u.s.blockCnt, block0 + 1);
  near(u.s.def, def0 * 1.35);
  h.run(3);
  assert.equal(h.hooksOf('attack').length, attacks0, 'no attack while it runs');
  const stock0 = u.mem.robrtaStock;
  h.run(23);
  assert.equal(u.skill.active, false, '25 s');
  assert.equal(u.mem.robrtaStock, stock0 + 1, '技能结束时获得一个造型仪');
  end(h);
});

test('罗比菈塔 造型仪 (支援装置): untargetable piece, DEF +33 % and 2 护盾 layers on the melee ally', () => {
  const h = mk({ units: [
    { chessId: 'chess_char_3_19_a', row: 10, col: 4 },
    { chessId: 'chess_char_3_20_a', row: 11, col: 9 },
    { uid: 9, kind: 'token', tokenId: 'token_10018_robrta_mach', ownerUid: 1, row: 11, col: 8 },
  ], timeLimit: 20, autoFinish: false, enemies: [] });
  ownKit(h.unit('chess_char_3_19_a'), 'char_484_robrta');
  const dev = h.battle.allyUnits.find((a) => a.kind === 'token' && a.defId === 'token_10018_robrta_mach');
  assert.ok(dev, 'the device piece is on the field');
  assert.equal(dev.ownerUnit?.def.charId, 'char_484_robrta');
  assert.ok(dev.kit && Array.isArray(dev.kit.talents) && typeof dev.kit.install === 'function', 'the kit gave the piece its own kit');
  h.run(0.5);
  assert.equal(dev.s.flags.untargetable, true, '不会受到攻击');
  assert.equal(dev.s.flags.invulnerable, true);
  const ally = h.unit('chess_char_3_20_a');
  const defBuff = ally.buffs.find((b) => String(b.key).startsWith('robrta:def:'));
  const shield = ally.buffs.find((b) => String(b.key).startsWith('robrta:shield:'));
  assert.ok(defBuff, 'the device talent reaches the melee ally');
  near(defBuff.mods.defPct, 0.33);
  assert.equal(shield?.shieldHits, 2, '2层护盾');
  near(ally.s.def, ally.base.def * 1.33);
  end(h);
});

// ===============================================================================================================
// 乌有 (char_455_nothin, chess_char_3_20_a)
test('乌有 天赋出其不意: 4 s without attacking ⇒ the next attack ×1.55 和 4 s 晕眩', () => {
  const h = mk({ units: [{ chessId: 'chess_char_3_20_a', row: 9, col: 4 }], timeLimit: 20, autoFinish: false,
    hooks: ['damaged', 'statusApplied'], captureNoisy: true,
    enemies: [{ key: 'enemy_dummy', pos: [9, 5] }] }, { enemy_dummy: dummy({ hp: 5000 }) });
  const u = h.unit('chess_char_3_20_a');
  ownKit(u, 'char_455_nothin');
  h.run(1.5);
  const amounts = h.hooksOf('damaged').filter((c) => c.dmg?.isAttack).map((c) => +c.amount.toFixed(1));
  assert.ok(amounts.length >= 1);
  near(amounts[0], 474 * 1.55, 1e-6); // first attack after deployment: nothing has attacked yet
  const stun = h.hooksOf('statusApplied').find((c) => c.status === 'stun');
  assert.ok(stun, 'the proc stuns');
  assert.equal(stun.duration, 4);
  end(h);
});

test('乌有 S2 阴晴圆缺: ATK +30 % and one of the three effects (PRTS 备注: drawn without replacement)', () => {
  const effects = { 0: 'attack_speed_down', 1: 'attack_speed', 2: 'dodge' };
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const h = mk({ seed, units: [{ chessId: 'chess_char_3_20_a', row: 10, col: 4 }], timeLimit: 20, autoFinish: false,
      enemies: [{ key: 'enemy_dummy', pos: [10, 5] }] }, { enemy_dummy: dummy() });
    const u = h.unit('chess_char_3_20_a');
    ownKit(u, 'char_455_nothin');
    h.run(0.2);
    const atk0 = u.s.atk;
    charge(u);
    assert.ok(u.skill.activate('manual'));
    assert.equal(u.skill.kind, 'toggle', '持续时间无限');
    near(u.s.atk, atk0 * 1.3);
    const pick = u.mem.nothinEffect;
    assert.ok(pick === 0 || pick === 1 || pick === 2, `one effect is drawn (${effects[pick]})`);
    if (pick === 1) near(u.s.aspd, 120);
    if (pick === 2) {
      near(u.s.blockCnt, 2);
      const own = u.buffs.find((b) => b.key === 'nothin:s2');
      assert.ok(own, 'the dodge buff');
      near(own.mods.dodgePhys, 0.35);
    }
    h.run(2.5);
    if (pick === 0) {
      const e = h.enemy('enemy_dummy');
      assert.ok(e.buffs.some((b) => String(b.key).startsWith('nothin:aspd:')), '每次攻击使目标攻击速度-25');
      near(e.buffs.find((b) => String(b.key).startsWith('nothin:aspd:')).mods.aspd, -25);
    }
    end(h);
    h.battle.dispose?.();
  }
  // a deployment's picks are drawn without replacement (PRTS 备注): the first cast's pick is removed from the pool
  const h = mk({ units: [{ chessId: 'chess_char_3_20_a', row: 10, col: 4 }], timeLimit: 20, autoFinish: false, enemies: [] });
  const u = h.unit('chess_char_3_20_a');
  h.run(0.2);
  charge(u);
  u.skill.activate('manual');
  assert.equal(u.mem.nothinLeft.length, 2, 'the pool keeps the two unchosen effects');
  end(h);
});

test('乌有 S1 知难而退: 阻挡数+1 while carried, and below 20 % HP it stops attacking, blocks nothing and regenerates', () => {
  const h = mk({ units: [{ chessId: 'chess_char_3_20_a', row: 10, col: 4, skillIndex: 0 }], timeLimit: 20, autoFinish: false, enemies: [] });
  const u = h.unit('chess_char_3_20_a');
  ownKit(u, 'char_455_nothin');
  h.run(0.2);
  near(u.s.blockCnt, 2, 1e-9); // 阻挡数 1 + the passive +1
  charge(u);
  assert.ok(u.skill.activate('manual'));
  u.hp = u.s.maxHp * 0.1;
  h.run(0.3);
  const buff = u.findBuff('nothin:retreat');
  assert.ok(buff, 'HP < 20 % holds the retreat state');
  assert.equal(buff.mods.blockCnt, -99);
  assert.equal(buff.mods.taunt, -1);
  near(buff.mods.hpRegenRatio, 0.09);
  assert.equal(u.s.flags.disarm, true, '停止攻击');
  assert.equal(u.s.blockCnt, 0, '不阻挡敌人');
  const hp0 = u.hp;
  h.run(1);
  const gained = u.hp - hp0;
  assert.ok(gained > u.s.maxHp * 0.09 * 0.8 && gained < u.s.maxHp * 0.09 * 1.1, `regenerates 9 %/s (${gained})`);
  end(h);
});

// ===============================================================================================================
// 奥尔佳 (char_4245_alga, chess_char_3_26_a)
test('奥尔佳 天赋先声夺人: +5 % ATK aura, +12 % with an 精英 enemy in range, ×1.4 while S2 runs', () => {
  const enemies = { enemy_elite: dummy({ rank: 'ELITE' }) };
  const h = mk({ units: [
    { chessId: 'chess_char_3_26_a', row: 10, col: 4 },
    { chessId: 'chess_char_3_19_a', row: 10, col: 5 },
  ], timeLimit: 20, autoFinish: false, enemies: [] }, enemies);
  const alga = h.unit('chess_char_3_26_a');
  const ally = h.unit('chess_char_3_19_a');
  ownKit(alga, 'char_4245_alga');
  h.run(0.4);
  near(ally.s.atk, ally.base.atk * 1.05);
  h.spawn('enemy_elite', { pos: [10, 6] });
  h.run(0.4);
  near(ally.s.atk, ally.base.atk * 1.12);
  charge(alga);
  assert.ok(alga.skill.activate('manual'));
  h.run(0.4);
  near(ally.s.atk, ally.base.atk * (1 + 0.12 * 1.4)); // 天赋效果提升至1.4倍 (the elite enemy is still in range)
  end(h);
});

test('奥尔佳 S1 交叉施压 (2 hits at 125 %) and S2 只为我的答案 (ATK +40 %, range 3-2, 停顿 + 嘲讽)', () => {
  const h = mk({ units: [{ chessId: 'chess_char_3_26_a', row: 10, col: 4, skillIndex: 0 }], timeLimit: 20, autoFinish: false,
    hooks: ['damaged', 'statusApplied'], captureNoisy: true,
    enemies: [{ key: 'enemy_dummy', pos: [10, 6] }] }, { enemy_dummy: dummy({ hp: 1e7 }) });
  const u = h.unit('chess_char_3_26_a');
  ownKit(u, 'char_4245_alga');
  h.run(0.2);
  charge(u);
  assert.ok(u.skill.activate('manual'));
  assert.equal(u.skill.kind, 'instant');
  assert.equal(u.skill.spec.attack?.hits, 2);
  near(u.skill.spec.attack.atkScale, 1.25);
  h.run(3);
  assert.equal(u.skill.active, false);
  end(h);
  const h2 = mk({ units: [{ chessId: 'chess_char_3_26_a', row: 10, col: 4 }], timeLimit: 20, autoFinish: false,
    hooks: ['statusApplied'], enemies: [{ key: 'enemy_dummy', pos: [10, 6] }] }, { enemy_dummy: dummy({ hp: 1e7 }) });
  const a = h2.unit('chess_char_3_26_a');
  h2.run(0.2);
  const keys0 = a.rangeKeys.length;
  charge(a);
  assert.ok(a.skill.activate('manual'));
  h2.run(0.2); // the aura refreshes every 0.1 s with the ×1.4 talent
  near(a.s.atk, 402 * (1 + 0.05 * 1.4 + 0.4));
  assert.equal(a.rangeKeys.length, keys0 + 1, '攻击范围扩大 (3-2)');
  h2.run(1.5);
  const e = h2.enemy('enemy_dummy');
  assert.ok(e.buffs.some((b) => String(b.key).startsWith('alga:s2:')), '嘲讽等级+1');
  assert.ok(h2.hooksOf('statusApplied').some((c) => c.status === 'sluggish'), '停顿');
  end(h2);
});

// ===============================================================================================================
// 青枳 (char_488_buildr, chess_char_3_27_a)
test('青枳 S1 冲锋号令·γ型: 立即获得12点部署费用 (fires at full SP)', () => {
  const h = mk({ units: [{ chessId: 'chess_char_3_27_a', row: 10, col: 4, skillIndex: 0 }], timeLimit: 20, autoFinish: false, enemies: [] });
  const u = h.unit('chess_char_3_27_a');
  ownKit(u, 'char_488_buildr');
  h.run(0.3);
  const p = h.battle.getPlayer('p1');
  const dp0 = p.dp;
  charge(u);
  assert.ok(u.skill.activate('manual'));
  near(p.dp, dp0 + 12);
  assert.equal(u.skill.spec.trigger, 'SP_FULL');
  end(h);
});

test('青枳 S2 工程者之愿: +10 DP, ATK/DEF up, 15 s first use, 持续时间无限 from the second use with DP every 4.5 s', () => {
  const h = mk({ units: [{ chessId: 'chess_char_3_27_a', row: 10, col: 4 }], timeLimit: 60, autoFinish: false, enemies: [] });
  const u = h.unit('chess_char_3_27_a');
  ownKit(u, 'char_488_buildr');
  h.run(0.3);
  const p = h.battle.getPlayer('p1');
  const atk0 = u.s.atk, def0 = u.s.def;
  charge(u);
  assert.ok(u.skill.activate('manual'));
  assert.equal(u.skill.kind, 'toggle');
  near(p.dp, 10.3 + 10, 1e-6);
  near(u.s.atk, atk0 * 1.1);
  near(u.s.def, def0 * 1.4);
  h.run(16);
  assert.equal(u.skill.active, false, '第一次使用 15 s');
  const dp1 = p.dp;
  charge(u);
  assert.ok(u.skill.activate('manual'));
  near(p.dp, dp1 + 10);
  h.run(20);
  assert.equal(u.skill.active, true, '第二次及以后使用时持续时间无限');
  assert.ok(p.dp - dp1 > 14, '每4.5秒额外获得1点费用 (10 + 4 ticks)');
  end(h);
});

test('青枳 天赋拆迁队守则: 生命上限 +18 % after 30 s; SOL-X 阻挡敌人时攻击力和防御力各+8 %', () => {
  const h = mk({ units: [{ chessId: 'chess_char_3_27_a', row: 10, col: 4 }], timeLimit: 40, autoFinish: false, enemies: [] });
  const u = h.unit('chess_char_3_27_a');
  ownKit(u, 'char_488_buildr');
  const hp0 = u.s.maxHp;
  h.run(29);
  near(u.s.maxHp, hp0);
  h.run(2);
  near(u.s.maxHp, hp0 * 1.18);
  end(h);
  // the elite record carries the SOL-X trait line (atk / def +8 % while it blocks somebody)
  const h2 = mk({ units: [{ chessId: 'chess_char_3_27_b', row: 9, col: 4 }], timeLimit: 20, autoFinish: false,
    enemies: [{ key: 'enemy_dummy', pos: [9, 5] }] }, { enemy_dummy: dummy({ hp: 1e7, atk: 0, speed: 1 }) });
  const b = h2.unit('chess_char_3_27_b');
  assert.equal(b.def.charId, 'char_488_buildr');
  h2.run(2);
  assert.ok(b.blocking.length > 0, 'it blocks the enemy');
  assert.ok(b.buffs.some((x) => x.key === 'buildr:blocking'), 'the module trait line is applied');
  near(b.buffs.find((x) => x.key === 'buildr:blocking').mods.atkPct, 0.08);
  end(h2);
});

// ===============================================================================================================
// 历阵锐枪芬 (char_1036_fang2, chess_char_3_21_a)
test('历阵锐枪芬 S2 执守阵线 (部署后的 timed passive): ATK +85 %, DEF +25 %, 阻挡数+1, 同时攻击阻挡的所有敌人', () => {
  const h = mk({ units: [{ chessId: 'chess_char_3_21_a', row: 10, col: 4 }], timeLimit: 30, autoFinish: false, enemies: [] });
  const u = h.unit('chess_char_3_21_a');
  ownKit(u, 'char_1036_fang2');
  h.run(0.2);
  assert.equal(u.skill.active, true, 'activateOnDeploy');
  near(u.s.atk, 358 * 1.85);
  near(u.s.def, 227 * 1.25);
  assert.equal(u.s.blockCnt, 2);
  assert.equal(u.skill.attackOverride()?.hitAllBlocked, true);
  h.run(15);
  assert.equal(u.skill.active, false, '14 s');
  near(u.s.atk, 358);
  end(h);
});

test('历阵锐枪芬 S1 贯敌刺枪: 二连击 at 135 % and 击败敌人后部署费用回复+1', () => {
  const h = mk({ units: [{ chessId: 'chess_char_3_21_a', row: 10, col: 4, skillIndex: 0 }], timeLimit: 20, autoFinish: false,
    hooks: ['damaged', 'kill'], captureNoisy: true,
    enemies: [{ key: 'enemy_dummy', pos: [10, 5] }] }, { enemy_dummy: dummy({ hp: 4000 }) });
  const u = h.unit('chess_char_3_21_a');
  ownKit(u, 'char_1036_fang2');
  h.run(0.2);
  const p = h.battle.getPlayer('p1');
  charge(u);
  assert.ok(u.skill.activate('manual'));
  assert.equal(u.skill.kind, 'instant');
  assert.equal(u.skill.maxCharges, 1, '可充能1次 (Lv4)');
  assert.equal(u.skill.spec.attack?.hits, 2);
  near(u.skill.spec.attack.atkScale, 1.35);
  const e = h.enemy('enemy_dummy');
  e.hp = 1;
  const dps = [];
  h.b.on('tick', () => dps.push(+p.dp.toFixed(3)));
  h.runUntil(() => h.hooksOf('kill').length > 0, 5);
  assert.equal(h.hooksOf('kill').length, 1, 'the charged attack kills');
  assert.ok(dps.length >= 2);
  const jump = dps[dps.length - 1] - dps[dps.length - 2];
  near(jump, 2, 0.05); // 冲锋手 +1 and 技能 +1 on the same kill
  end(h);
});

// ===============================================================================================================
// 阿米娅（医疗） (char_1037_amiya3, chess_char_5_26_a / _b)
test('阿米娅 天赋诚挚期许: 所有友方单位最大生命 +8 %, 技能期间每秒恢复 2.5 % 最大生命 (生命回复速度)', () => {
  const h = mk({ units: [
    { chessId: 'chess_char_5_26_a', row: 10, col: 4 },
    { chessId: 'chess_char_3_20_a', row: 12, col: 4 },
  ], timeLimit: 20, autoFinish: false, enemies: [] });
  const u = h.unit('chess_char_5_26_a');
  const ally = h.unit('chess_char_3_20_a');
  ownKit(u, 'char_1037_amiya3');
  h.run(0.5);
  near(ally.s.maxHp, 1534 * 1.08);
  near(u.s.maxHp, 1417 * 1.08);
  ally.hp = ally.s.maxHp * 0.5;
  const hp0 = ally.hp;
  charge(u);
  assert.ok(u.skill.activate('manual'));
  h.run(1.2);
  assert.ok(ally.findBuff(`amiya3:regen:${u.id}`), 'the 生命回复速度 aura runs during the skill');
  near(ally.findBuff(`amiya3:regen:${u.id}`).mods.hpRegenRatio, 0.025);
  assert.ok(ally.hp > hp0, 'it regenerates (a hpRegenRatio buff, not a heal)');
  end(h);
});

test('阿米娅 S1 哀恸共情: 攻速+45, 攻击范围 x-1, and every normal attack heals the whole grid for 15 % ATK', () => {
  const h = mk({ units: [
    { chessId: 'chess_char_5_26_a', row: 10, col: 4, skillIndex: 0 },
    { chessId: 'chess_char_3_19_a', row: 10, col: 5 },
  ], timeLimit: 20, autoFinish: false, captureNoisy: true, hooks: ['heal'],
    enemies: [{ key: 'enemy_dummy', pos: [10, 6] }] }, { enemy_dummy: dummy({ hp: 1e7 }) });
  const u = h.unit('chess_char_5_26_a');
  const ally = h.unit('chess_char_3_19_a');
  ownKit(u, 'char_1037_amiya3');
  h.run(0.3);
  charge(u);
  assert.ok(u.skill.activate('manual'));
  near(u.s.aspd, 145);
  assert.equal(u.rangeKeys.length, 13, 'the skill range x-1');
  ally.hp = ally.s.maxHp * 0.3;
  u.hp = u.s.maxHp * 0.5;
  const n0 = h.events.length;
  h.run(2);
  const heals = h.events.slice(n0).filter((e) => e[0] === 'heal');
  const extra = heals.filter((e) => Math.abs(e[2] - 447 * 0.15) <= 1); // events round the amount
  assert.ok(extra.length >= 2, `the grid heal of 15 % ATK reaches her and the ally (${extra.length})`);
  assert.ok(extra.some((e) => e[1] === defId(ally)));
  assert.ok(extra.some((e) => e[1] === defId(u)));
  end(h);
});

test('阿米娅 S2 慈悲愿景: one burst on every enemy in range, 7 s debuff, ATK per hit, 真实 damage, 整场一次', () => {
  const h = mk({ units: [{ chessId: 'chess_char_5_26_a', row: 10, col: 4 }], timeLimit: 40, autoFinish: false,
    captureNoisy: true, hooks: ['damaged'],
    enemies: [{ key: 'enemy_dummy', pos: [10, 6] }, { key: 'enemy_dummy', pos: [9, 6] }] }, { enemy_dummy: dummy({ hp: 1e7 }) });
  const u = h.unit('chess_char_5_26_a');
  ownKit(u, 'char_1037_amiya3');
  h.run(0.3);
  const atk0 = u.s.atk;
  charge(u);
  assert.ok(u.skill.activate('manual'));
  h.run(0.4);
  const burst = h.hooksOf('damaged').filter((c) => c.dmg?.isSkill && Math.abs(c.amount - atk0 * 1.55) < 1e-6);
  assert.equal(burst.length, 2, '一次 155 % 的攻击 on every enemy in range');
  assert.ok(burst.every((c) => c.dmg.type === 'arts'), 'the burst keeps her damage type [ASSUMED]');
  near(u.s.atk, atk0 * (1 + 0.2 * 2)); // +20 % per enemy hit (2)
  for (const e of h.enemies()) {
    const d = e.buffs.find((b) => b.key === 'amiya3:s2debuff');
    assert.ok(d, '攻击速度/移动速度 debuff');
    assert.equal(d.mods.aspd, -60);
    near(d.mods.moveMul, 0.4);
    assert.ok(Math.abs(d.duration - 6) < 1e-9, '6 s (Lv4)');
  }
  assert.equal(u.skill.spec.attack.dmgType, 'true');
  assert.equal(u.skill.spec.targeting.maxTargets, 2);
  h.run(3);
  const later = h.hooksOf('damaged').filter((c) => c.dmg?.isSkill && c.dmg?.isAttack);
  assert.ok(later.length >= 1 && later.every((c) => c.dmg.type === 'true'), '接下来的伤害类型变为真实');
  // 整场战斗中该技能只能释放一次
  u.skill.end('manual');
  u.skill.gainSp(1e6, 'time');
  assert.equal(u.skill.sp, 0, 'no SP comes back');
  assert.equal(u.skill.charges, 0);
  end(h);
});

test('elite forms use the Lv7 blackboards (阿米娅 S1 +60 攻速 / 20 % heal; 罗比菈塔 S1 +35 %)', () => {
  const h = mk({ units: [
    { chessId: 'chess_char_5_26_b', row: 10, col: 4, skillIndex: 0 },
    { chessId: 'chess_char_3_19_b', row: 12, col: 4, skillIndex: 0 },
  ], timeLimit: 20, autoFinish: false, enemies: [] });
  const amiya = h.unit('chess_char_5_26_b');
  const rob = h.unit('chess_char_3_19_b');
  assert.equal(amiya.def.charId, 'char_1037_amiya3');
  assert.equal(rob.def.charId, 'char_484_robrta');
  h.run(0.3);
  charge(amiya);
  assert.ok(amiya.skill.activate('manual'));
  near(amiya.s.aspd, 160);
  const atk0 = rob.s.atk, def0 = rob.s.def;
  charge(rob);
  assert.ok(rob.skill.activate('manual'));
  near(rob.s.atk, atk0 * 1.35);
  near(rob.s.def, def0 * 1.35);
  end(h);
});
