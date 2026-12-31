// tools/versions/act3autochess-v3_1/make-third-enemy-fields.mjs — 生成第三期敌人的官方字段修补表。
//
// 第三期（act3autochess@V3_1）的 enememen 记录来自本地客户端导入（tools/import-third-content.mjs 读 干员数据/*.json），
// 而几个手写导入器（tools/import-third-funny.mjs / import-third-bosses.mjs / _work/build_fill.py）把若干字段写死或读错
// 字段位置，导致名字、射程、伤害类型、能力文本与官方表不符。本脚本把这两张客户端解码表里的官方字段抽出来，写成
// 只含「与项目不同之处」的修补表 tools/versions/act3autochess-v3_1/third-enemy-fields.json，由
// tools/repair-third-enemy-fields.mjs 应用（可重复运行）。
//
// 用法：
//   node tools/versions/act3autochess-v3_1/make-third-enemy-fields.mjs \
//     <enemy_database.decoded.json> <enemy_handbook.decoded.json> [--out <file>]
// 两张解码表来自客户端 79.2.0（gamedata/fb_decode.py 系列的 edb_decode.py / hb_decode.py 产物）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const VERSION_DIR = 'data/versions/act3autochess-v3_1';
const OUT = path.join(ROOT, 'tools/versions/act3autochess-v3_1/third-enemy-fields.json');

/** 客户端 EnemyApplyWay / DamageType / textFormat 枚举 → 项目词汇（与 tools/build-data.mjs 一致）。 */
const APPLY_WAY = { 1: 'MELEE', 2: 'RANGED', 3: 'ALL', 0: 'NONE', null: 'NONE' };
const DAMAGE_CODE = { 0: 'PHYSIC', 1: 'MAGIC', 2: 'HEAL', 3: 'NO_DAMAGE', 4: 'ELEMENT', 5: 'TRUE' };
const DMG_MAP = { PHYSIC: 'phys', MAGIC: 'arts', HEAL: 'heal', NO_DAMAGE: 'none', TRUE: 'true', ELEMENT: 'element' };
const TEXT_FORMAT = { null: 'NORMAL', 1: 'TITLE', 2: 'SILENCE' };

const unescapeNewlines = (s) => (typeof s === 'string' ? s.replace(/\\n/g, '\n') : s);
const stripRich = (s) => typeof s === 'string'
  ? unescapeNewlines(s).replace(/<[@$#][^<>]*>/g, '').replace(/<\/>/g, '').replace(/<\/?color[^<>]*>/gi, '').replace(/<\/?[bi]>/gi, '')
  : s ?? null;
const richRaw = (s) => (typeof s === 'string' ? unescapeNewlines(s) : s ?? null);
const cleanNum = (v) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return v;
  if (Number.isInteger(v) || Math.abs(v) >= 1e6) return v;
  return Math.round(v * 1e6) / 1e6;
};
const effectiveRangeRadius = (applyWay, raw) =>
  (applyWay === 'MELEE' || typeof raw !== 'number' || !Number.isFinite(raw)) ? 0 : Math.max(0, raw);

/** 官方黑板 [{key,value,valueStr}] → { bb, bbStr }（与 tools/build-data.mjs 的 flattenBB 同规则）。 */
function flattenBB(list) {
  const bb = {};
  const bbStr = {};
  for (const e of Array.isArray(list) ? list : []) {
    if (!e || typeof e.key !== 'string') continue;
    let k = e.key;
    const taken = (x) => Object.prototype.hasOwnProperty.call(bb, x) || Object.prototype.hasOwnProperty.call(bbStr, x);
    if (taken(k)) { let i = 1; while (taken(e.key + '_' + i)) i++; k = e.key + '_' + i; }
    const num = cleanNum(typeof e.value === 'number' ? e.value : Number(e.value) || 0);
    const hasStr = e.valueStr != null && e.valueStr !== '';
    if (!hasStr || num !== 0) bb[k] = num;
    if (hasStr) bbStr[k] = String(e.valueStr);
  }
  return { bb, bbStr };
}
/** 官方 skills → 项目紧凑记录（与 tools/build-data.mjs 的 enemySkills 同形）。 */
function enemySkills(list) {
  return (Array.isArray(list) ? list : []).map((sk) => {
    const { bb, bbStr } = flattenBB(sk.blackboard);
    return { prefabKey: sk.prefabKey, priority: sk.priority, cooldown: sk.cooldown, initCooldown: sk.initCooldown, spCost: sk.spCost, bb, bbStr };
  });
}

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const outFile = outIndex >= 0 ? path.resolve(args[outIndex + 1]) : OUT;
const inputs = outIndex >= 0 ? args.filter((a, i) => a !== '--out' && i !== outIndex + 1) : args;
if (inputs.length < 2) {
  console.error('usage: make-third-enemy-fields.mjs <enemy_database.decoded.json> <enemy_handbook.decoded.json> [--out file]');
  process.exit(2);
}
const [dbFile, hbFile, pubFile] = inputs;
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const db = readJson(dbFile);
const hb = readJson(hbFile);
// 公开镜像 enemy_database（仓库 .cache/enemy_database.json）：第三期敌人的天赋黑板与技能在这里是全的，
// 而客户端导入（_work/build_fill.py:130-131）把它们写成了空 —— 这一项从镜像回填（与 tools/build-data.mjs 同源同规则）。
const pub = pubFile ? new Map((readJson(pubFile).enemies || []).map((e) => [e.Key, e.Value])) : new Map();
const project = readJson(path.join(ROOT, VERSION_DIR, 'enemies.json'));

const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const same = (a, b) => {
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b);
  if (a && b && typeof a === 'object' && typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return a === b;
};

const fields = {};
const notes = [];
for (const key of Object.keys(project).sort()) {
  const cur = project[key] || {};
  const levels = db[key]?.levels;
  const lv = Array.isArray(levels) ? levels[0] : null;
  const hand = hb[key] || null;
  if (!lv && !hand) continue;
  const patch = {};
  const stats = {};

  // ---- 官方值（全量快照：既是修补表的来源，也是 tools/check-third-content.mjs 的比对基准）----
  // 名字：enemy_database lv.name 优先（与 build-data 的 mv(data.name) || hb.name 同序）
  const name = (lv && lv.name) || hand?.name || null;
  if (name) patch.name = name;

  // 射程：官方 raw 值 + DESIGN §5.2 的有效射程（MELEE → 0，负哨兵 → 0）
  const applyWay = lv ? (APPLY_WAY[String(lv.applyWay)] || cur.applyWay) : cur.applyWay;
  if (lv && typeof lv.rangeRadius === 'number') {
    const raw = cleanNum(lv.rangeRadius);
    const eff = effectiveRangeRadius(applyWay, raw);
    stats.rawRangeRadius = raw;
    stats.rangeRadius = eff;
  }

  // 伤害类型：图鉴 damageTypeCodes → PHYSIC/MAGIC/…
  let dmgTypes = null;
  if (hand && Array.isArray(hand.damageTypeCodes) && hand.damageTypeCodes.length) {
    dmgTypes = hand.damageTypeCodes.map((c) => DAMAGE_CODE[c]).filter(Boolean).map((n) => DMG_MAP[n] || String(n).toLowerCase());
  } else if (hand && Array.isArray(hand.damageType) && hand.damageType.length) {
    dmgTypes = hand.damageType.map((d) => DMG_MAP[d] || String(d).toLowerCase());
  }
  if (dmgTypes && dmgTypes.length) {
    stats.dmgTypes = dmgTypes;
    stats.dmgType = dmgTypes[0] || (applyWay === 'NONE' ? 'none' : 'phys');
  }

  // 属性：等级/质量/命中率（build-data 的默认值：hitRate* 缺省 0、massLevel 缺省 0）
  if (lv?.attributes) {
    const at = lv.attributes;
    if (typeof at.massLevel === 'number') stats.massLevel = cleanNum(at.massLevel);
    stats.hitRatePhys = cleanNum(at.damageHitratePhysical ?? 0);
    stats.hitRateArts = cleanNum(at.damageHitrateMagical ?? 0);
  }
  if (lv && typeof lv.levelType === 'number') {
    patch.rank = lv.levelType === 0 ? 'NORMAL' : lv.levelType === 1 ? 'ELITE' : 'BOSS';
  }

  // 天赋黑板 / 技能（公开镜像 enemy_database）：导入器 _work/build_fill.py:130-131 曾把 26 只写死为空
  const pubRec = pub.get(key);
  const lv0 = pubRec
    ? ((Array.isArray(pubRec) ? (pubRec.find((l) => l.level === 0)?.enemyData || pubRec[0]?.enemyData) : pubRec) || {})
    : null;
  if (lv0 && Array.isArray(lv0.talentBlackboard) && lv0.talentBlackboard.length) {
    const { bb, bbStr } = flattenBB(lv0.talentBlackboard);
    if (Object.keys(bb).length || Object.keys(bbStr).length) patch.talents = { bb, bbStr };
  }
  if (lv0 && Array.isArray(lv0.skills) && lv0.skills.length) {
    const skills = enemySkills(lv0.skills);
    if (skills.length) patch.skills = skills;
  }

  // 能力文本（官方图鉴 abilityList）
  if (hand && Array.isArray(hand.abilityList) && hand.abilityList.length) {
    const abilities = hand.abilityList.map((a) => ({
      text: stripRich(a.text), textRaw: richRaw(a.text), format: TEXT_FORMAT[String(a.format)] || 'NORMAL',
    }));
    if (abilities.length) patch.abilities = abilities;
  }
  const bare = false;

  if (Object.keys(stats).length) patch.stats = stats;
  // 全量快照：修补表同时是「官方值」的存档，tools/check-third-content.mjs 用它做严格比对（而不只是差异清单）。
  // 只有官方确实给出值的字段才写入。
  const snapshot = {};
  if (patch.name) snapshot.name = patch.name;
  if (Object.keys(stats).length) snapshot.stats = stats;
  if (patch.rank) snapshot.rank = patch.rank;
  if (patch.abilities) snapshot.abilities = patch.abilities;
  if (patch.talents) snapshot.talents = patch.talents;
  if (patch.skills) snapshot.skills = patch.skills;
  if (Object.keys(snapshot).length) fields[key] = snapshot;
  else if (bare) notes.push(key + ': 裸字符串能力但官方图鉴无条目，跳过');
}

const out = {
  about: '第三期敌人的官方字段修补表（只含与 data/versions/act3autochess-v3_1/enemies.json 不同之处）。'
    + '由 tools/versions/act3autochess-v3_1/make-third-enemy-fields.mjs 从客户端 79.2.0 的 enemy_database / enemy_handbook 解码表生成；'
    + 'tools/repair-third-enemy-fields.mjs 应用。规则与 tools/build-data.mjs 的敌人字段映射一致（DO NOT EDIT BY HAND）。',
  sources: {
    enemyDatabase: { file: path.basename(dbFile), sha256: sha256(dbFile), records: Object.keys(db).length },
    enemyHandbook: { file: path.basename(hbFile), sha256: sha256(hbFile), records: Object.keys(hb).length },
  },
  fields,
};
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n');
const count = Object.keys(fields).length;
const fieldCount = Object.values(fields).reduce((n, p) => n + Object.keys(p).length + Object.keys(p.stats || {}).length, 0);
console.log('wrote ' + outFile);
console.log('enemies patched: ' + count + ' | field updates: ' + fieldCount);
for (const n of notes) console.log('note: ' + n);
for (const [k, p] of Object.entries(fields).slice(0, 40)) console.log('  ' + k + ': ' + Object.keys(p).join(',') + (p.stats ? ' stats[' + Object.keys(p.stats).join(',') + ']' : ''));
