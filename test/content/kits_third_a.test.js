// Third-season (act3autochess@V3_1) kit batch A: 慕斯, 摆渡人, 夏栎, 杰克, 拜松, 烈夏
// (server/sim/content/kits/ops/ver-{frncat,varkis,quercu,jaksel,bison,leto}.js).
//
// The third-season build renumbers the shop chess, so these charId-keyed kits resolve through content/index.js
// officialKitKey on the BATTLE's own data (docs/SIM.md §7.2): every battle here is built on a DataSource of
// getVersionData('act3autochess@V3_1'), never on the process-wide default data — the chess ids they land on
// (chess_char_1_05_a …) belong to other operators there.
//
// Numbers come from the records (skill / talent / trait blackboards at Lv4 normal, Lv7 golden), verified against
// gamedata/official/excel/{character_table,skill_table}.json and PRTS (per-kit comments).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const raw = getVersionData('act3autochess@V3_1');
/** The version data plus the synthetic enemies of one test. */
const source = (enemies = {}) => new DataSource({ ...raw, enemies: { ...raw.enemies, ...enemies } }, null);
const HOOKS = ['damaged', 'heal', 'attack', 'dodge', 'skillStart', 'skillEnd', 'statusApplied', 'spGain', 'death', 'deploy'];
/** A battle on the third-season data, engine hooks captured with their contexts. */
const run = (o) => makeBattle({ seed: 7, autoFinish: false, timeLimit: 400, hooks: HOOKS, captureNoisy: true, ...o });
/** A synthetic target: no attack, no armour, no movement. */
const dummy = (key, o = {}) => enemyRec({ key, hp: 1e7, speed: 0, atk: 0, def: 0, res: 0, ...o });
const approx = (a, b, msg = '', rel = 1e-6) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${msg} ${a} ≈ ${b}`);
/** Damage dealt by `u` to the enemy side (the data keys enemies `enemy_<key>`, so filter by side). */
const hitsOf = (h, u) => h.hooksOf('damaged').filter((c) => c.source === u && c.target?.side === 'enemy');
const done = (h) => { checkInvariants(h.b); assert.deepEqual(h.b.errors ?? [], [], 'no handler errors'); };
const MOU = 'chess_char_1_05_a', VARKIS = 'chess_char_1_10_a', QUERCU = 'chess_char_1_11_a';
const JAKSEL = 'chess_char_1_12_a', BISON = 'chess_char_1_14_a', LETO = 'chess_char_1_16_a';
/** 【乌萨斯学生自治团】 真理, if the third-season roster sells her (烈夏's S2 / talent partner). */
const ISTINA = Object.values(raw.chess).find((c) => c && c.charId === 'char_195_glassb' && !c.isGolden)?.chessId ?? null;

// =================================================================================================================
// 慕斯 char_185_frncat — 近卫·术战者 (arts), 天赋 连击, S1 挠伤, S2 炸毛

test('慕斯: 术战者 arts (the V3_1 record says phys), 连击 double hits, S2 炸毛 ATK/DEF +36 %', () => {
  const h = run({ data: source({ e: dummy('e') }), units: [{ chessId: MOU, row: 10, col: 4 }], enemies: [{ key: 'e', pos: [10, 5] }] });
  const u = h.unit(MOU);
  assert.ok(u, '慕斯 is on the field');
  assert.equal(u.def.charId, 'char_185_frncat');
  assert.equal(u.kit.skillSource, 'skills', 'the kit authors every skill');
  assert.equal(u.profile.dmgType, 'arts', '术战者 "攻击造成法术伤害"');
  assert.equal(u.profile.attack, 'melee');
  // 天赋 连击 (E1 13 %): one or two body hits per attack, drawn from the battle rng.
  const draws = new Set();
  for (let i = 0; i < 400; i++) draws.add(u.profile.hitsFn(h.b, u, {}));
  assert.deepEqual([...draws].sort((a, b) => a - b), [1, 2], '连击 draws one or two hits');
  // S2 炸毛 (the chess's default): ATK and DEF +36 % at Lv4.
  const atk0 = u.s.atk, def0 = u.s.def;
  assert.ok(h.runUntil(() => u.skill.active, 90), 'S2 casts with an enemy in range');
  assert.equal(u.skill.id, 'skchr_frncat_2');
  approx(u.s.atk, atk0 * 1.36, 'ATK +36 %');
  approx(u.s.def, def0 * 1.36, 'DEF +36 %');
  done(h);
});

test('慕斯 S1 挠伤: the next attack +45 % and the struck enemy 攻击力−20 % for 5 s', () => {
  const h = run({ data: source({ e: dummy('e') }), units: [{ chessId: MOU, row: 10, col: 4, skillIndex: 0 }], enemies: [{ key: 'e', pos: [10, 5] }] });
  const u = h.unit(MOU);
  assert.equal(u.skill.id, 'skchr_frncat_1');
  assert.equal(u.skill.kind, 'instant', 'a special passive: SP is spent on the attack it boosts');
  assert.equal(u.kit.skillSource, 'skills');
  const atk = u.s.atk;
  assert.ok(h.runUntil(() => h.hooksOf('statusApplied').some((c) => c.status === 'weaken' && c.target?.side === 'enemy'), 40), 'the debuff lands');
  const weak = h.hooksOf('statusApplied').filter((c) => c.status === 'weaken' && c.target?.side === 'enemy');
  approx(weak[0].value, 0.2, '攻击力−20 % (Lv4)');
  approx(weak[0].duration, 5, '5 s');
  h.run(4);
  const boosted = hitsOf(h, u).filter((c) => c.amount > atk * 1.4);
  assert.ok(boosted.length > 0, 'the boosted attack is ATK × 1.45');
  approx(boosted[0].amount, atk * 1.45, 'ATK × 1.45 (arts, 0 RES)');
  done(h);
});

// =================================================================================================================
// 摆渡人 char_4166_varkis — 近卫·强攻手, 天赋 永志不忘, S1 奔流, S2 同胞的意志

test('摆渡人: 强攻手 hits blocked enemies, 永志不忘 scales 米诺斯 damage, S1 奔流 three hits', () => {
  const h = run({ data: source({ e: dummy('e') }), units: [{ chessId: VARKIS, row: 10, col: 4, skillIndex: 0, carryState: { sp: 999 } }], enemies: [{ key: 'e', pos: [10, 5] }] });
  const u = h.unit(VARKIS);
  assert.ok(u, '摆渡人 is on the field');
  assert.equal(u.def.charId, 'char_4166_varkis');
  assert.equal(u.kit.skillSource, 'skills');
  assert.equal(u.profile.hitAllBlocked, true, '强攻手 "同时攻击阻挡的所有敌人"');
  const atk = u.s.atk;
  // S1 奔流: 110 % ATK, three body hits; 永志不忘 ×1.09 (both at full HP: the enemy's ratio is not above his).
  assert.ok(h.runUntil(() => hitsOf(h, u).length >= 3, 20), 'the charged attack lands three times');
  for (const c of hitsOf(h, u).slice(0, 3)) approx(c.amount, atk * 1.1 * 1.09, '110 % × 永志不忘');
  done(h);
});

test('摆渡人 S2 同胞的意志: 155 % attacks, the overheal becomes a 屏障 (capped) that decays', () => {
  const h = run({ data: source({ e: dummy('e') }), units: [{ chessId: VARKIS, row: 10, col: 4, carryState: { sp: 999 } }], enemies: [{ key: 'e', pos: [10, 5] }] });
  const u = h.unit(VARKIS);
  const maxHp = u.s.maxHp;
  assert.ok(h.runUntil(() => u.skill.active, 20), 'S2 casts at full SP');
  const t0 = h.b.time;
  assert.ok(h.runUntil(() => !!u.findBuff('varkis:barrier'), 20), 'the heal above max HP becomes a 屏障');
  const bar = u.findBuff('varkis:barrier');
  assert.ok(bar.shield > 0 && bar.shield <= maxHp + 1e-6, `屏障 ${bar.shield} within 100 % max HP`);
  // (the first S2 attack lands in the tick the skill opens, so allow that tick)
  const hit = hitsOf(h, u).filter((c) => c.t >= t0 - 0.05).pop();
  assert.ok(hit, 'an S2 attack landed');
  approx(hit.amount, u.s.atk * 1.55 * 1.09, '155 % ATK (Lv4) × 永志不忘');
  // "非技能期间时屏障每秒流失100": while the skill runs the shield holds, afterwards it drains (~100/s).
  assert.ok(h.runUntil(() => (u.findBuff('varkis:barrier')?.shield ?? 0) > 250, 20), 'each attack adds its 6 % overheal');
  const before = u.findBuff('varkis:barrier').shield;
  u.skill.end('test');
  h.run(1.2);
  const after = u.findBuff('varkis:barrier')?.shield ?? 0;
  assert.ok(before - after > 60, `屏障 decays ~100/s (${before} → ${after})`);
  done(h);
});

// =================================================================================================================
// 夏栎 char_492_quercu — 辅助·护佑者, 天赋 丛林的荫庇, S1 大地的慈悲, S2 生灵的回响

test('夏栎: 护佑者 heal mode + 丛林的荫庇 庇护 + S2 heals and hands the healed ally 1 SP', () => {
  const h = run({
    data: source({ e: dummy('e') }),
    units: [{ chessId: QUERCU, row: 10, col: 4 }, { chessId: MOU, row: 9, col: 4 }],
    enemies: [{ key: 'e', pos: [10, 6] }],
  });
  const u = h.unit(QUERCU), a = h.unit(MOU);
  assert.ok(u && a, '夏栎 and the ally are on the field');
  assert.equal(u.def.charId, 'char_492_quercu');
  assert.equal(u.kit.skillSource, 'skills');
  assert.equal(u.profile.dmgType, 'arts', '护佑者 "攻击造成法术伤害"');
  approx(u.kit.skill.attack.healScale, 0.75, '护佑者 trait heal_scale (75 %, BLS-X 100 %)');
  // 天赋 丛林的荫庇: at full HP she stands inside her own range and holds the shared 庇护.
  h.run(0.5);
  assert.ok(u.findBuff('protect'), '庇护 on herself (full HP, own range)');
  // S2 生灵的回响: needs an injured, healable ally (a heal skill's DEFAULT trigger); her attacks heal instead.
  a.hp = a.s.maxHp * 0.5;
  assert.ok(h.runUntil(() => u.skill.active, 90), 'the heal skill opens for the injured ally');
  assert.equal(u.skill.id, 'skchr_quercu_2');
  approx(u.s.aspd, u.base.aspd + 36, '攻速 +36 (heals cannot be interrupted by the enemy: it deals no damage)');
  const enemyHp0 = h.enemies()[0].hp;
  h.run(4);
  assert.ok(a.hp > a.s.maxHp * 0.5, 'the ally is healed');
  assert.equal(h.enemies()[0].hp, enemyHp0, 'no damage while the heal mode runs');
  const gift = h.hooksOf('spGain').filter((c) => c.unit === a && c.reason === 'quercu:s2');
  assert.ok(gift.length > 0, 'each heal restores SP to the healed ally');
  approx(gift[0].amount, 1, '1 SP per heal');
  done(h);
});

test('夏栎 S1 大地的慈悲: an infinite toggle, ATK +20 %, the heal mode while it runs', () => {
  const h = run({
    data: source({ e: dummy('e') }),
    units: [{ chessId: QUERCU, row: 10, col: 4, skillIndex: 0, carryState: { sp: 999 } }, { chessId: MOU, row: 9, col: 4 }],
    enemies: [{ key: 'e', pos: [10, 6] }],
  });
  const u = h.unit(QUERCU), a = h.unit(MOU);
  assert.equal(u.kit.skills['skchr_quercu_1'].kind, 'toggle', '持续时间无限，可主动关闭技能');
  h.run(0.5);                     // a deployment restores HP — injure the ally after it
  a.hp = a.s.maxHp * 0.5;
  assert.ok(h.runUntil(() => u.skill.active, 30), 'S1 opens for the injured ally');
  approx(u.s.atk, u.base.atk * 1.2, 'ATK +20 %');
  h.run(4);
  assert.equal(u.skill.active, true, 'a toggle stays open (the mode never closes a skill by itself)');
  assert.ok(a.hp > a.s.maxHp * 0.5, 'the heal mode heals the ally');
  done(h);
});

// =================================================================================================================
// 杰克 char_347_jaksel — 近卫·斗士, 天赋 极速闪避, S1 给你一拳！, S2 全神贯注！

test('杰克: 天赋 极速闪避 (passive dodge + ASPD charge) and S1 给你一拳！ 180 % at Lv4', () => {
  // the enemy walks into her (speed 1) so it is blocked and attacks — only a physical hit can be dodged
  const h = run({ data: source({ e: dummy('e', { atk: 200, bat: 1.2, speed: 1 }) }), units: [{ chessId: JAKSEL, row: 9, col: 5, skillIndex: 0, carryState: { sp: 999 } }], enemies: [{ key: 'e', pos: [9, 6] }] });
  const u = h.unit(JAKSEL);
  assert.ok(u, '杰克 is on the field');
  assert.equal(u.def.charId, 'char_347_jaksel');
  assert.equal(u.kit.skillSource, 'skills');
  approx(u.s.dodgePhys, 0.18, '天赋 物理闪避 18 % (E1)');
  const atk = u.s.atk;
  assert.ok(h.runUntil(() => hitsOf(h, u).length >= 1, 10), 'the charged attack lands');
  approx(hitsOf(h, u)[0].amount, atk * 1.8, 'S1 180 % at Lv4');
  // 闪避成功后攻击速度+6，持续5秒
  assert.ok(h.runUntil(() => !!u.findBuff('jaksel:evadeAspd'), 40), 'a dodged hit grants the ASPD charge');
  done(h);
});

test('杰克 S2 全神贯注！: disarm, the extra dodge on its own roll, and the counter', () => {
  const h = run({ data: source({ e: dummy('e', { atk: 120, bat: 1.5, speed: 1 }) }), units: [{ chessId: JAKSEL, row: 9, col: 5, carryState: { sp: 999 } }], enemies: [{ key: 'e', pos: [9, 6] }] });
  const u = h.unit(JAKSEL);
  assert.equal(u.skill.id, 'skchr_jaksel_2');
  const talentDodge = u.s.dodgePhys;
  approx(talentDodge, 0.18, 'talent dodge');
  assert.ok(h.runUntil(() => u.skill.active, 20), 'S2 casts at full SP');
  assert.equal(u.s.flags.disarm, true, '停止攻击敌人');
  // 物理闪避 sources are independent rolls (buffs.js): 1 − (1 − talent)(1 − 额外 50 %), PRTS "※与天赋闪避乘算叠加"
  approx(u.s.dodgePhys, 1 - (1 - talentDodge) * (1 - 0.5), '额外闪避 50 %');
  assert.ok(h.runUntil(() => h.hooksOf('dodge').some((c) => c.target === u), 25), 'a physical hit is dodged');
  h.run(2);
  const counter = hitsOf(h, u).filter((c) => (c.dmg?.tags || []).includes('jaksel:counter'));
  assert.ok(counter.length > 0, 'the dodge answers with a counter');
  approx(counter[0].amount, u.s.atk * 1.35, '反击 135 % ATK (Lv4)');
  done(h);
});

// =================================================================================================================
// 拜松 char_325_bison — 重装·铁卫, 天赋 交叉掩护, S1 防御力强化·γ型, S2 深化阵线
// (a 铁卫's MANUAL skills auto-cast on 受到伤害 — data trigger TAKE_DAMAGE — and his 0-1 range means he only
//  attacks what he blocks, so both skills are cast through SkillRuntime.activate() here.)

test('拜松: 交叉掩护 flat DEF + the 近卫 behind him, and S1 防御力强化·γ型 +45 %', () => {
  const h = run({
    data: source({ e: dummy('e') }),
    units: [{ chessId: BISON, row: 10, col: 4, skillIndex: 0, carryState: { sp: 999 } }, { chessId: LETO, row: 10, col: 3 }],
    enemies: [{ key: 'e', pos: [10, 6] }],
  });
  const u = h.unit(BISON), a = h.unit(LETO);
  assert.ok(u && a, 'both are on the field');
  assert.equal(u.def.charId, 'char_325_bison');
  assert.equal(u.kit.skillSource, 'skills');
  h.run(0.6);
  approx(u.s.def, u.base.def + 45, '交叉掩护 自身防御力+45 (E1)');
  assert.ok(a.findBuff('bison:talent:behind'), 'the 【近卫】 behind him shares the talent');
  assert.equal(u.skill.activate('test'), true);
  assert.equal(u.skill.id, 'skcom_def_up[3]');
  approx(u.s.def, (u.base.def + 45) * 1.45, 'DEF +45 % on top of the talent');
  done(h);
});

test('拜松 S2 深化阵线: disarm, taunt, own DEF +65 %, 周围4格 allies +20 %', () => {
  const h = run({
    data: source({ e: dummy('e') }),
    units: [{ chessId: BISON, row: 10, col: 4, carryState: { sp: 999 } }, { chessId: LETO, row: 9, col: 4 }],
    enemies: [{ key: 'e', pos: [10, 6] }],
  });
  const u = h.unit(BISON), a = h.unit(LETO);
  h.run(0.3);
  assert.equal(u.skill.id, 'skchr_bison_2');
  assert.equal(u.skill.activate('test'), true, 'S2 casts');
  assert.equal(u.s.flags.disarm, true, '停止攻击敌人');
  assert.equal(u.s.taunt, u.base.tauntLevel + 1, '自身更容易受到敌人攻击');
  approx(u.s.def, (u.base.def + 45) * 1.65, 'DEF +65 %');
  h.run(1);
  const ally = a.findBuff('bison:s2');
  assert.ok(ally, 'the neighbour holds the ally DEF buff');
  approx(u.kit.skills['skchr_bison_2'].mods.defPct, 0.65, 'self DEF +65 % (Lv4)');
  assert.ok(a.s.def > a.base.def, 'the ally DEF rose (周围4格内的其余友方单位防御力+20 %)');
  done(h);
});

// =================================================================================================================
// 烈夏 char_194_leto — 近卫·领主, 天赋 快点快点！, S1 迅捷打击·γ型, S2 一呼百应

test('烈夏: 领主 ranged 80 % + 可对空, S1 迅捷打击 ATK/ASPD, 天赋 快点快点！ on her own skill', () => {
  const h = run({ data: source({ e: dummy('e') }), units: [{ chessId: LETO, row: 10, col: 4, skillIndex: 0, carryState: { sp: 999 } }], enemies: [{ key: 'e', pos: [10, 7] }] });
  const u = h.unit(LETO);
  assert.ok(u, '烈夏 is on the field');
  assert.equal(u.def.charId, 'char_194_leto');
  assert.equal(u.kit.skillSource, 'skills');
  assert.equal(u.profile.canHitFly, true, '领主 可对空');
  approx(u.profile.rangedScale, 0.8, '领主 远程攻击降低至80 %');
  const atk0 = u.s.atk;
  assert.ok(h.runUntil(() => u.skill.active, 20), 'S1 casts');
  assert.equal(u.skill.id, 'skcom_quickattack[3]');
  approx(u.s.atk, atk0 * 1.27, 'ATK +27 % (Lv4)');
  // 攻速 +25 (S1) and 天赋 快点快点！ +13 — she is a 乌萨斯学生自治团 member herself.
  assert.ok(u.findBuff('leto:quick'), 'the talent covers her own skill');
  approx(u.s.aspd, u.base.aspd + 25 + 13, '攻速 +25 (S1) + 13 (天赋)');
  done(h);
});

test('烈夏 S2 一呼百应: 2 targets, the ranged reduction lifted, ready students cast, talent ASPD', () => {
  const units = [{ chessId: LETO, row: 10, col: 4, carryState: { sp: 999 } }];
  const enemies = [{ key: 'e1', pos: [10, 7] }, { key: 'e2', pos: [10, 6] }];
  if (ISTINA) units.push({ chessId: ISTINA, row: 11, col: 4, carryState: { sp: 999 } });
  const h = run({ data: source({ e1: dummy('e1'), e2: dummy('e2') }), units, enemies });
  const u = h.unit(LETO);
  assert.equal(u.skill.id, 'skchr_leto_2');
  assert.ok(h.runUntil(() => u.skill.active, 20), 'S2 casts');
  approx(u.s.atk, u.base.atk * 1.5, 'ATK +50 % (Lv4)');
  approx(u.profile.rangedScale, 1, '远程攻击不再降低攻击力');
  const shot = h.hooksOf('attack').find((c) => c.attacker === u && c.targets && c.targets.length > 0);
  assert.ok(shot, 'an attack happened');
  assert.equal(shot.targets.length, 2, '额外攻击一个目标');
  if (ISTINA) {
    const a = h.unit(ISTINA);
    assert.ok(a, '真理 is on the field');
    assert.ok(a.skill.activations >= 1, 'a ready 【乌萨斯学生自治团】 member casts at once');
    assert.ok(a.findBuff('leto:quick'), '快点快点！ holds for the school');
  }
  u.skill.end('test');
  approx(u.profile.rangedScale, 0.8, 'the ranged reduction is back after the skill');
  done(h);
});
