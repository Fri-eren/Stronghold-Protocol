// tools/repair-third-wiki-enemy-updates.mjs — 第三期「规程」敌方资料更新记录（PRTS wiki）对本作数据的核对与修正。
//
// 来源：https://prts.wiki/w/卫戍协议·规程/PRTS盟约记录/敌方资料 的「更新记录」两节（'''11月6日''' 与 '''12月2日'''）与
// 「领袖」血量表。wiki 的数值是官方公告口径：基础面板写进敌人记录（enemies.json），'''最终攻势 / 隐秘核心 / 独立模拟 /
// 同盟模拟''' 这类"只在首领回合生效"的数值写进该回合波次模板的 overrides（waves.json，引擎在 spawn 时按
// server/sim/battle/spawns.js 合并 stats，kits 用 content/enemies/helpers.js abOf 读 talents / skills）。
//
// 两个 build 各按自己的更新记录核对（wiki 的 11月6日 是上半，12月2日 是下半的更新）：
//   · 第三期下半 act3autochess-v3_1_1 —— 11月6日 + 12月2日 两节全部核对；
//   · 第三期上半 act3autochess-v3_1    —— **只核对 11月6日 那一节**（上半是 12月2日 之前的状态：马特奥的直击爆破弹仍是
//     50%、周期冷却仍是 10 秒，铳在同盟模拟里没有 0.8 的攻击半径覆盖——那些是 12月2日 的值）。
// 逐条核对结果（2026-12-10）：领袖 10 条 × 4 难度 + 6 个隐秘核心血量 **逐值一致**（下半是表里的新值，上半正好是被划掉的
// 「更新前」值）；上半的 11月6日 面板与首领回合数值早已是更新后的状态（马特奥 50% / cd 10、铳无半径覆盖），
// 两处与 wiki 不符、本工具负责修正：
//   1. 阿利斯泰尔，帝国余晖 在独立模拟 / 同盟模拟中「额外拥有沉睡抗性」—— 本期敌人记录从不携带 immunities（整份
//      enemies.json 没有一条有该字段），因此它现在可以被沉睡。按 wiki 给 enemy_9032_aclionk 补 \`immunities.sleep\`。
//   2. 矩兽 在独立模拟 / 同盟模拟中「占用阻挡数变为 2」—— 记录的面板是 1，首领模板 h07_11 / _s 的 overrides 只覆盖了
//      atk 655；按 wiki 给这两个模板补 \`stats.blockCnt = 2\`（首领模板的 overrides 正是这类"回合内数值"的存放处）。
// 其余条目由本工具一并校验（基础面板 + 模板 overrides），任何一条漂移都会让 --check 退出 1。两处修正都出自 11月6日，
// 所以两个 build 都要补。
//
//   node tools/repair-third-wiki-enemy-updates.mjs           # 对两个 build 应用修正并打印整表核对结果
//   node tools/repair-third-wiki-enemy-updates.mjs --check   # 只核对（有差异退出 1）
//   node tools/repair-third-wiki-enemy-updates.mjs --dir <data/versions/…>   # 只处理一个 build
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION_DIR = 'data/versions/act3autochess-v3_1_1';
/** The two third-season builds and which of the wiki's update records each one carries. */
export const BUILDS = Object.freeze([
  { dir: 'data/versions/act3autochess-v3_1_1', dates: Object.freeze(['11-06', '12-02']) },   // 下半: 11月6日 + 12月2日
  { dir: 'data/versions/act3autochess-v3_1', dates: Object.freeze(['11-06']) },              // 上半: 只有 11月6日 那一节
]);
export const WIKI_SOURCE = 'https://prts.wiki/w/卫戍协议·规程/PRTS盟约记录/敌方资料 #更新记录（11月6日 / 12月2日）';

/** Documents the fight-scoped values (waves.json overrides) the wiki lists per boss round. */
export const FIGHT_TEMPLATES = Object.freeze({
  pair: { '假想敌：铳': 'act3autochess_h07_02', '假想敌：茧': 'act3autochess_h07_09', '盐风主教昆图斯': 'act3autochess_h07_04',
    '阿利斯泰尔，帝国余晖': 'act3autochess_h07_06', '“萨米的意志”': 'act3autochess_h07_07', '矩兽': 'act3autochess_h07_11',
    '假想敌：械（隐秘核心）': 'act3autochess_h08_04', '假想敌：械（最终攻势）': 'act3autochess_h07_08' },
});

/**
 * The wiki's base-panel claims: enemy key → { field, value } under stats (atk / maxHp) or a skill/talent blackboard.
 * @type {{ key: string, name: string, stat?: Record<string, number>, skill?: { prefabKey: string, bb: Record<string, number>, cd?: number }, talent?: Record<string, number> }[]}
 */
export const BASE_CLAIMS = Object.freeze([
  // 11月6日（上半 + 下半）
  { date: '11-06', key: 'enemy_10067_ftsjc', name: '灼藤', stat: { atk: 400 } },
  { date: '11-06', key: 'enemy_1439_dslntf', name: '元核孽生者', stat: { atk: 400 }, talent: { '1.ep_damage_ratio': 0.05 } },
  { date: '11-06', key: 'enemy_1362_dfat', name: '萨卡兹子裔责罚者', stat: { atk: 900 } },
  { date: '11-06', key: 'enemy_1362_dfat_2', name: '萨卡兹子裔惩戒者', stat: { atk: 1100 } },
  { date: '11-06', key: 'enemy_1226_dklord', name: '萨卡兹子裔集恨者', stat: { atk: 800 } },
  { date: '11-06', key: 'enemy_1226_dklord_2', name: '萨卡兹子裔集怒者', stat: { atk: 950 } },
  { date: '11-06', key: 'enemy_10163_mnctur_2', name: '神勇的帕拉杜利斯', stat: { maxHp: 28000, atk: 1200 } },
  { date: '11-06', key: 'enemy_1409_bdguad_2', name: '马特奥的近卫', skill: { prefabKey: 'CrossBomb', bb: { atk_scale: 0.5 } } },
  // 12月2日（只在下半）
  { date: '12-02', key: 'enemy_1409_bdguad_2', name: '马特奥的近卫（12月2日）', skill: { prefabKey: 'CrossBomb', cd: 15, bb: { atk_scale: 0.4 } } },
  { date: '12-02', key: 'enemy_1225_dkmage', name: '萨卡兹子裔链术师', talent: { 'epdamage.attack@chain.atk_scale': 0.6 } },
  { date: '12-02', key: 'enemy_1225_dkmage_2', name: '萨卡兹子裔链术师组长', talent: { 'epdamage.attack@chain.atk_scale': 0.6 } },
  { date: '12-02', key: 'enemy_1429_lrwzrd', name: '聚焦魂灵残迹', skill: { prefabKey: 'Laser', bb: { atk_scale: 0.2, atk_step: 0.2, atk_ladder: 0.25 } } },
  { date: '12-02', key: 'enemy_1429_lrwzrd_2', name: '棱镜魂灵残迹', skill: { prefabKey: 'Laser', bb: { atk_scale: 0.2, atk_step: 0.4, atk_ladder: 0.4 } } },
]);

/**
 * The wiki's fight-scoped claims: template → enemy key → what the round overrides.
 * @type {{ template: string, key: string, name: string, stat?: Record<string, number>, talent?: Record<string, number>,
 *   skill?: { prefabKey: string, cd?: number, icd?: number, bb?: Record<string, number> } }[]}
 */
export const FIGHT_CLAIMS = Object.freeze([
  // 11月6日（上半 + 下半）
  { date: '11-06', template: 'act3autochess_h07_02', key: 'enemy_1430_lrrook', name: '愧悔魂灵圣杯（铳·最终攻势）', stat: { maxHp: 60000 } },
  { date: '11-06', template: 'act3autochess_h07_02_s', key: 'enemy_1430_lrrook', name: '愧悔魂灵圣杯（铳·最终攻势·单人）', stat: { maxHp: 60000 } },
  { date: '11-06', template: 'act3autochess_h07_02', key: 'enemy_9017_achunt', name: '假想敌：铳【最终之罚】999 秒（同盟模拟）', skill: { prefabKey: '1', cd: 999, icd: 999 } },
  { date: '11-06', template: 'act3autochess_h07_09', key: 'enemy_1424_lrboom', name: '恶尘源石虫（茧·最终攻势）', talent: { 'Boom.atk_scale': 2.5 } },
  { date: '11-06', template: 'act3autochess_h07_09_s', key: 'enemy_1424_lrboom', name: '恶尘源石虫（茧·最终攻势·单人）', talent: { 'Boom.atk_scale': 2.5 } },
  { date: '11-06', template: 'act3autochess_h07_04', key: 'enemy_1521_dslily', name: '盐风主教昆图斯', stat: { atk: 480, res: 40 }, skill: { prefabKey: 'Doom', cd: 999, icd: 999 } },
  { date: '11-06', template: 'act3autochess_h07_04_s', key: 'enemy_1521_dslily', name: '盐风主教昆图斯（单人）', stat: { atk: 480, res: 40 }, skill: { prefabKey: 'Doom', cd: 999, icd: 999 } },
  { date: '11-06', template: 'act3autochess_h07_06', key: 'enemy_9032_aclionk', name: '阿利斯泰尔（王权号令 10SP / 斥退 999s）', skill: { prefabKey: 'Suicide', cd: 999, icd: 999 }, skillSp: { prefabKey: 'equip', sp: 10 } },
  { date: '11-06', template: 'act3autochess_h07_06_s', key: 'enemy_9032_aclionk', name: '阿利斯泰尔（单人）', skillSp: { prefabKey: 'equip', sp: 10 } },
  { date: '11-06', template: 'act3autochess_h07_07', key: 'enemy_9033_acdeer', name: '“萨米的意志”', stat: { atk: 650, def: 500, res: 35 }, talent: { 'Madness.damage_resistance': 0.3 }, skill: { prefabKey: 'Doom', cd: 999, icd: 999 } },
  { date: '11-06', template: 'act3autochess_h07_07_s', key: 'enemy_9033_acdeer', name: '“萨米的意志”（单人）', stat: { atk: 650, def: 500, res: 35 }, talent: { 'Madness.damage_resistance': 0.3 } },
  { date: '11-06', template: 'act3autochess_h07_11', key: 'enemy_2124_dyjsfg', name: '矩兽', stat: { atk: 655, blockCnt: 2 }, talent: { 'Huge.enemy_dyjsfg_low_damage_resistance.damage_resistance': 0.2, 'Huge.enemy_dyjsfg_high_damage_resistance.damage_resistance': 0.5 } },
  { date: '11-06', template: 'act3autochess_h07_11_s', key: 'enemy_2124_dyjsfg', name: '矩兽（单人）', stat: { atk: 655, blockCnt: 2 } },
  { date: '11-06', template: 'act3autochess_h08_04', key: 'enemy_9028_acfncb', name: '量变之械（械·隐秘核心）', stat: { maxHp: 6000, atk: 610 } },
  { date: '11-06', template: 'act3autochess_h08_04_s', key: 'enemy_9028_acfncb', name: '量变之械（械·隐秘核心·单人）', stat: { maxHp: 6000, atk: 610 } },
  // 12月2日（只在下半）
  { date: '12-02', template: 'act3autochess_h07_02', key: 'enemy_9017_achunt', name: '假想敌：铳 攻击半径 0.8（同盟模拟）', stat: { rangeRadius: 0.8 } },
  { date: '12-02', template: 'act3autochess_h07_08', key: 'enemy_1111_ucommd_2', name: '乌萨斯突击者队长（械·最终攻势）', stat: { maxHp: 24000 } },
  { date: '12-02', template: 'act3autochess_h07_08_s', key: 'enemy_1111_ucommd_2', name: '乌萨斯突击者队长（械·最终攻势·单人）', stat: { maxHp: 24000 } },
  { date: '12-02', template: 'act3autochess_h08_04', key: 'enemy_1111_ucommd_2', name: '乌萨斯突击者队长（械·隐秘核心）', stat: { maxHp: 24000 } },
  { date: '12-02', template: 'act3autochess_h08_04_s', key: 'enemy_1111_ucommd_2', name: '乌萨斯突击者队长（械·隐秘核心·单人）', stat: { maxHp: 24000 } },
]);

/** 阿利斯泰尔的沉睡抗性（wiki 11月6日：独立模拟 / 同盟模拟中「额外拥有沉睡抗性」）——记录级免疫。 */
export const SLEEP_IMMUNE_ENEMY = 'enemy_9032_aclionk';
/** 矩兽的占用阻挡数（wiki 11月6日）——首领模板 overrides 覆盖。 */
export const BLOCK_CLAIM = Object.freeze({ keys: ['act3autochess_h07_11', 'act3autochess_h07_11_s'], enemy: 'enemy_2124_dyjsfg', blockCnt: 2 });

const sameNum = (a, b) => typeof a === 'number' && Number.isFinite(a) && Number(a) === Number(b);

/** Every (enemy, field) a claim touches — a later update record supersedes an earlier claim on the same field. */
function fieldsOf(claim) {
  const out = [];
  for (const field of Object.keys(claim.stat || {})) out.push('stat:' + field);
  for (const field of Object.keys(claim.talent || {})) out.push('talent:' + field);
  if (claim.skill) {
    for (const field of Object.keys(claim.skill.bb || {})) out.push('skill:' + claim.skill.prefabKey + ':' + field);
    if (claim.skill.cd !== undefined) out.push('skill:' + claim.skill.prefabKey + ':cd');
    if (claim.skill.icd !== undefined) out.push('skill:' + claim.skill.prefabKey + ':icd');
  }
  if (claim.skillSp) out.push('skill:' + claim.skillSp.prefabKey + ':sp');
  return out;
}

/**
 * The claims a build must satisfy: only its own update records, and only the latest claim per (enemy, field) — 马特奥的近卫's
 * 直击爆破弹 is 50 % after 11月6日 and 40 % after 12月2日, so the lower half checks 40 % and the upper half 50 %.
 */
function resolveClaims(list, dates) {
  const best = new Map();
  for (const claim of list) {
    if (!dates.includes(claim.date)) continue;
    for (const field of fieldsOf(claim)) {
      const id = (claim.template ?? '') + '|' + claim.key + '|' + field;
      const held = best.get(id);
      if (!held || held.date <= claim.date) best.set(id, claim);
    }
  }
  return new Set(best.values());
}

function readData(dir) {
  const base = path.join(ROOT, dir);
  return {
    enemies: JSON.parse(fs.readFileSync(path.join(base, 'enemies.json'), 'utf8')),
    waves: JSON.parse(fs.readFileSync(path.join(base, 'waves.json'), 'utf8')),
    enemiesFile: path.join(base, 'enemies.json'),
    wavesFile: path.join(base, 'waves.json'),
  };
}

/** Compare one enemy record against the wiki's base claims (only those of the build's own update records). */
function checkBase(enemies, dates) {
  const problems = [];
  // 阿利斯泰尔，帝国余晖: 独立模拟 / 同盟模拟中「额外拥有沉睡抗性」(11月6日) — the record-level immunity the fight reads
  if (dates.includes('11-06') && enemies[SLEEP_IMMUNE_ENEMY] && enemies[SLEEP_IMMUNE_ENEMY].immunities?.sleep !== true) {
    problems.push('阿利斯泰尔，帝国余晖 immunities.sleep: 缺失（wiki 11月6日「额外拥有沉睡抗性」）');
  }
  for (const claim of resolveClaims(BASE_CLAIMS, dates)) {
    const rec = enemies[claim.key];
    if (!rec) { problems.push(claim.name + ' (' + claim.key + '): 记录缺失'); continue; }
    for (const [field, want] of Object.entries(claim.stat || {})) {
      if (!sameNum(rec.stats?.[field], want)) problems.push(claim.name + ' ' + field + ': 数据 ' + rec.stats?.[field] + ' ≠ wiki ' + want);
    }
    for (const [field, want] of Object.entries(claim.talent || {})) {
      if (!sameNum(rec.talents?.bb?.[field], want)) problems.push(claim.name + ' ' + field + ': 数据 ' + rec.talents?.bb?.[field] + ' ≠ wiki ' + want);
    }
    if (claim.skill) {
      const sk = (rec.skills || []).find((s) => s.prefabKey === claim.skill.prefabKey);
      if (!sk) { problems.push(claim.name + ': 缺少技能 ' + claim.skill.prefabKey); continue; }
      if (claim.skill.cd !== undefined && !sameNum(sk.cooldown, claim.skill.cd)) problems.push(claim.name + ' ' + claim.skill.prefabKey + ' 冷却: 数据 ' + sk.cooldown + ' ≠ wiki ' + claim.skill.cd);
      for (const [field, want] of Object.entries(claim.skill.bb || {})) {
        if (!sameNum(sk.bb?.[field], want)) problems.push(claim.name + ' ' + claim.skill.prefabKey + ' ' + field + ': 数据 ' + sk.bb?.[field] + ' ≠ wiki ' + want);
      }
    }
  }
  return problems;
}

/** Compare the boss templates' overrides against the wiki's fight-scoped claims (dated like the base claims). */
function checkFight(waves, dates) {
  const problems = [];
  for (const claim of resolveClaims(FIGHT_CLAIMS, dates)) {
    const tpl = waves[claim.template];
    if (!tpl) { problems.push('模板缺失 ' + claim.template); continue; }
    const ov = (tpl.overrides || {})[claim.key];
    if (!ov) { problems.push(claim.name + ' @ ' + claim.template + ': 模板没有该敌人的 overrides'); continue; }
    for (const [field, want] of Object.entries(claim.stat || {})) {
      if (!sameNum(ov.stats?.[field], want)) problems.push(claim.name + ' @ ' + claim.template + ' ' + field + ': overrides ' + ov.stats?.[field] + ' ≠ wiki ' + want);
    }
    for (const [field, want] of Object.entries(claim.talent || {})) {
      if (!sameNum(ov.talents?.bb?.[field], want)) problems.push(claim.name + ' @ ' + claim.template + ' ' + field + ': overrides ' + ov.talents?.bb?.[field] + ' ≠ wiki ' + want);
    }
    if (claim.skill) {
      const sk = (ov.skills || []).find((s) => s.prefabKey === claim.skill.prefabKey);
      if (!sk) { problems.push(claim.name + ' @ ' + claim.template + ': overrides 缺少技能 ' + claim.skill.prefabKey); continue; }
      if (claim.skill.cd !== undefined && !sameNum(sk.cooldown, claim.skill.cd)) problems.push(claim.name + ' @ ' + claim.template + ' ' + claim.skill.prefabKey + ' 冷却: ' + sk.cooldown + ' ≠ wiki ' + claim.skill.cd);
      if (claim.skill.icd !== undefined && !sameNum(sk.initCooldown, claim.skill.icd)) problems.push(claim.name + ' @ ' + claim.template + ' ' + claim.skill.prefabKey + ' 初始冷却: ' + sk.initCooldown + ' ≠ wiki ' + claim.skill.icd);
      for (const [field, want] of Object.entries(claim.skill.bb || {})) {
        if (!sameNum(sk.bb?.[field], want)) problems.push(claim.name + ' @ ' + claim.template + ' ' + claim.skill.prefabKey + ' ' + field + ': ' + sk.bb?.[field] + ' ≠ wiki ' + want);
      }
    }
    if (claim.skillSp) {
      const sk = (ov.skills || []).find((s) => s.prefabKey === claim.skillSp.prefabKey);
      if (!sk || !sameNum(sk.spCost, claim.skillSp.sp)) problems.push(claim.name + ' @ ' + claim.template + ' ' + claim.skillSp.prefabKey + ' 技力消耗: ' + sk?.spCost + ' ≠ wiki ' + claim.skillSp.sp);
    }
  }
  return problems;
}

/** The two wiki-derived corrections this tool owns (see the header). */
function applyFixes(dir, data) {
  const changes = [];
  const rec = data.enemies[SLEEP_IMMUNE_ENEMY];
  if (rec && rec.immunities?.sleep !== true) {
    rec.immunities = { ...(rec.immunities || {}), sleep: true };
    changes.push('enemies.json ' + SLEEP_IMMUNE_ENEMY + ': immunities.sleep = true（wiki 11月6日「额外拥有沉睡抗性」）');
  }
  for (const id of BLOCK_CLAIM.keys) {
    const tpl = data.waves[id];
    const ov = tpl && tpl.overrides && tpl.overrides[BLOCK_CLAIM.enemy];
    if (!ov) continue;
    ov.stats = { ...(ov.stats || {}) };
    if (!sameNum(ov.stats.blockCnt, BLOCK_CLAIM.blockCnt)) {
      ov.stats.blockCnt = BLOCK_CLAIM.blockCnt;
      changes.push('waves.json ' + id + ' ' + BLOCK_CLAIM.enemy + ': blockCnt = ' + BLOCK_CLAIM.blockCnt + '（wiki 11月6日「占用阻挡数变为2」）');
    }
  }
  return changes;
}

/**
 * Plan (and unless `check`, apply) the wiki alignment of one build.
 * @param {{ dir?: string, check?: boolean }} [opts]
 */
export function planWikiEnemyUpdates({ dir = VERSION_DIR, dates = BUILDS.find((b) => b.dir === dir)?.dates ?? ['11-06', '12-02'], check = false } = {}) {
  const data = readData(dir);
  const before = { base: checkBase(data.enemies, dates), fight: checkFight(data.waves, dates) };
  let changes = [];
  if (!check) {
    // both corrections come from 11月6日: every build that carries that update gets them
    changes = dates.includes('11-06') ? applyFixes(dir, data) : [];
    if (changes.length) {
      fs.writeFileSync(data.enemiesFile, JSON.stringify(data.enemies, null, 2) + '\n');
      fs.writeFileSync(data.wavesFile, JSON.stringify(data.waves, null, 2) + '\n');
    }
  }
  const after = check ? before : { base: checkBase(data.enemies, dates), fight: checkFight(data.waves, dates) };
  const total = resolveClaims(BASE_CLAIMS, dates).size + resolveClaims(FIGHT_CLAIMS, dates).size;
  return { before, after, changes, dir, dates, total };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(path.resolve(process.argv[1]))) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const dirFlag = (() => { const i = args.indexOf('--dir'); return i >= 0 ? args[i + 1] ?? null : null; })();
  const builds = dirFlag ? [{ dir: path.resolve(ROOT, dirFlag), dates: BUILDS.find((b) => b.dir === dirFlag)?.dates ?? ['11-06', '12-02'] }] : BUILDS;
  let failed = 0;
  for (const build of builds) {
    const out = planWikiEnemyUpdates({ dir: build.dir, dates: build.dates, check });
    const label = 'PRTS 敌方资料更新记录 vs ' + build.dir + '（' + build.dates.map((d) => (d === '11-06' ? '11月6日' : '12月2日')).join(' + ') + '）';
    if (out.changes.length) {
      console.log(label + ': 修正 ' + out.changes.length + ' 处');
      for (const c of out.changes) console.log('  ~ ' + c);
    }
    const problems = check ? out.before : out.after;
    const all = [...problems.base, ...problems.fight];
    if (all.length) {
      failed += all.length;
      console.log(label + ': ' + all.length + ' 处与 wiki 不一致');
      for (const p of all) console.log('  x ' + p);
    } else {
      console.log(label + ': ' + out.total + ' 条更新记录全部一致');
    }
  }
  if (failed) process.exitCode = 1;
}
