// tools/repair-third-enemy-attributes.mjs — 按官方解码表回填第三期敌人的「怪物数值」属性。
//
// 背景：第三期敌人记录由 tools/import-third-content.mjs 从 干员数据/s3_enemies.json 合并旧赛季同名记录而来；那份中间
// 产物只带敌人图鉴字段与 enemy_database 的基础面板，没有本期的 randomEnemyAttributeDict，因此：
//   · beFactor（官方 enemyBattleEffectivenessFactor，战力系数）67 条沿用上一季、26 条新敌人取缺省 1；
//   · isFlyEnemy、level（取面板的等级档）、summons（extraEnemyKeyList，召唤 / 变身追加的敌人）同样还是旧值或缺省。
// beFactor 不是展示用：server/match/waves.js 的官方生成器按 P(k)/f(k)（attrPower / beFactor）换算替换数量，
// 系数错了就会多刷或少刷敌人；be（战力评分）= round((maxHp·1 + atk·5 + def·3 + res·3) / beFactor) 随之失真。
//
// 官方取值来自本地客户端 79.2.0 的 activity_table FlatBuffers 的 autoChessData.randomEnemyAttributeDict（456 条）：
// 每条 = { enemyKey, level, extraEnemyIdentifier, extraEnemyKeyList, isFlyEnemy, enemyBattleEffectivenessFactor }。
// 与第二期公开表的同名记录逐条比对可验证字段位置（324 条共有键里 263 条一致，另 61 条正是本季的重配调整）。
// 不猜任何数值：字典里没有的敌人保持原值并在输出里点名。
//
// 召唤名单只写「目标已经在本期 enemies.json 里」的条目 —— 官方 7 个召唤物（祖灵 / 影卫 / 坍缩者…）本期还没有导入记录，
// 写进去会让 data/enemies.json 出现悬空引用（test/data.test.js 会判失败），这些条目在输出里列为缺口。
//
//   node tools/repair-third-enemy-attributes.mjs                 # 应用
//   node tools/repair-third-enemy-attributes.mjs --check         # 只报告，不写盘（有差异退出 1）
//   node tools/repair-third-enemy-attributes.mjs [表文件] [--check]
//
// 应用后按项目约定：node tools/versions/snapshot.mjs save act3autochess@V3_1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// 键顺序：快照是逐字节比较的，新字段要插在记录形状里的原位（与二期记录同一顺序）。
import { withFields } from './repair-third-item-fields.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION_DIR = 'data/versions/act3autochess-v3_1';
export const DEFAULT_SOURCE = fileURLToPath(new URL('../../gamedata/client/excel/activity_table071163', import.meta.url));

/** FlatBuffers 的头之后才是表数据（与 tools/repair-third-item-fields.mjs / repair-third-effects.mjs 同一约定）。 */
const BASE = 128;
/** 官方 randomEnemyAttributeDict 的规模（79.2.0）。客户端换季时要重新确认这两个锚点。 */
export const OFFICIAL_DICT = Object.freeze({ count: 456, firstKey: 'enemy_1000_gopro_2' });
/** 官方 be 公式的系数（autoChessData.constData：enemyMaxHpFactor/enemyAtkFactor/enemyDefFactor/enemyMagicResistanceFactor）。 */
export const BE_FACTORS = Object.freeze({ hp: 1, atk: 5, def: 3, res: 3 });

/** 官方 activity_table 的最小读取器：只实现敌人属性字典用到的字段访问。 */
function readTable(bytes) {
  const end = bytes.length;
  const u16 = (p) => (p >= BASE && p + 2 <= end ? bytes.readUInt16LE(p) : 0);
  const u32 = (p) => (p >= BASE && p + 4 <= end ? bytes.readUInt32LE(p) : 0);
  const i32 = (p) => (p >= BASE && p + 4 <= end ? bytes.readInt32LE(p) : 0);
  const target = (p) => p + u32(p);
  const field = (t, slot) => {
    if (t < BASE || t + 4 > end) return 0;
    const v = t - i32(t);
    if (v < BASE || v + 4 > end) return 0;
    const size = u16(v);
    if (size < 4 || (size & 1) || size > 256 || v + size > end) return 0;
    if (4 + slot * 2 >= size) return 0;
    const offset = u16(v + 4 + slot * 2);
    return offset && t + offset + 4 <= end ? t + offset : 0;
  };
  const stringAt = (p) => {
    if (!p || p + 4 > end) return null;
    const t = target(p);
    if (t < BASE || t + 4 > end) return null;
    const n = u32(t);
    return n > 0 && n < 20000 && t + 5 + n <= end && bytes[t + 4 + n] === 0 ? bytes.toString('utf8', t + 4, t + 4 + n) : null;
  };
  const vectorAt = (p) => {
    if (!p || p + 4 > end) return null;
    const n = u32(p);
    if (n > 4096 || p + 4 + n * 4 > end) return null;
    return Array.from({ length: n }, (_, i) => target(p + 4 + i * 4));
  };
  return {
    intField: (t, slot) => { const p = field(t, slot); return p ? i32(p) : null; },
    boolField: (t, slot) => { const p = field(t, slot); return p ? bytes.readUInt8(p) !== 0 : false; },
    floatField: (t, slot) => { const p = field(t, slot); return p ? bytes.readFloatLE(p) : null; },
    stringField: (t, slot) => { const p = field(t, slot); return p ? stringAt(p) : null; },
    tableField: (t, slot) => { const p = field(t, slot); return p ? target(p) : 0; },
    vectorField: (t, slot) => { const p = field(t, slot); return p ? vectorAt(target(p)) : null; },
    /** 字符串向量（vector<string>）：元素槽位本身就是字符串的相对偏移，交给 stringAt 解引用。 */
    stringVectorField(t, slot) {
      const p = field(t, slot);
      if (!p) return [];
      const v = target(p);
      const n = u32(v);
      if (!n || n > 4096 || v + 4 + n * 4 > end) return [];
      const out = [];
      for (let i = 0; i < n; i++) { const s = stringAt(v + 4 + 4 * i); if (s !== null) out.push(s); }
      return out;
    },
    /** 按「元素 0 的字段 0 等于 firstId」找一条字典（数量与首键双重校验，避免撞上别的向量）。 */
    dictionary(count, firstId, valid) {
      for (let p = BASE; p + 4 < end; p += 4) {
        if (u32(p) !== count) continue;
        const entries = vectorAt(p);
        if (!entries || entries.length !== count) continue;
        if (this.stringField(entries[0], 0) !== firstId) continue;
        if (valid && !entries.every(valid)) continue;
        return entries;
      }
      return null;
    },
  };
}

/**
 * 解出官方 randomEnemyAttributeDict（456 条）。
 * @param {Buffer} bytes activity_table FlatBuffers
 * @returns {Record<string, {level:number, extraEnemyIdentifier:number, extraEnemyKeyList:string[], isFlyEnemy:boolean, beFactor:number}>}
 */
export function decodeOfficialEnemyAttributes(bytes) {
  const table = readTable(bytes);
  const entries = table.dictionary(OFFICIAL_DICT.count, OFFICIAL_DICT.firstKey, (entry) => {
    const key = table.stringField(entry, 0);
    const record = table.tableField(entry, 1);
    if (!key || !record) return false;
    return table.stringField(record, 0) === key && key.startsWith('enemy_');
  });
  if (!entries) throw new Error('official enemy attribute dictionary not found (' + OFFICIAL_DICT.count + ' records, first ' + OFFICIAL_DICT.firstKey + ')');
  const out = {};
  for (const entry of entries) {
    const key = table.stringField(entry, 0);
    const record = table.tableField(entry, 1);
    // 字段：0 enemyKey、1 level、2 extraEnemyIdentifier、3 extraEnemyKeyList、4 isFlyEnemy、5 enemyBattleEffectivenessFactor
    const factor = table.floatField(record, 5);
    out[key] = {
      level: table.intField(record, 1) ?? 0,
      extraEnemyIdentifier: table.intField(record, 2) ?? 0,
      extraEnemyKeyList: table.stringVectorField(record, 3),
      isFlyEnemy: table.boolField(record, 4),
      beFactor: Number.isFinite(factor) && factor > 0 ? Number(factor.toFixed(4)) : 1,
    };
  }
  return out;
}

/** 官方 be（战力评分）：enemy_database level 面板按系数加权后除以战力系数。 */
export function officialBe(stats, beFactor) {
  if (!stats || !(beFactor > 0)) return null;
  const numerator = stats.maxHp * BE_FACTORS.hp + stats.atk * BE_FACTORS.atk + stats.def * BE_FACTORS.def + stats.res * BE_FACTORS.res;
  return Math.round(numerator / beFactor);
}

const same = (a, b) => (Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a) === JSON.stringify(b) : a === b);

/**
 * 应用官方敌人属性（纯函数，测试与 CLI 共用）。
 * @param {Record<string, object>} enemies 项目 enemies.json
 * @param {ReturnType<typeof decodeOfficialEnemyAttributes>} official
 * @returns {{enemies: Record<string, object>, changes: string[], gaps: Array<{key: string, missing: string[]}>}}
 */
export function applyOfficialEnemyAttributes(enemies, official) {
  const keys = Object.keys(enemies);
  const known = new Set(keys);
  const changes = [];
  const gaps = [];
  const next = {};
  for (const id of keys) {
    const record = enemies[id];
    const source = official[id];
    if (!source) { next[id] = record; continue; }
    // 记录里已有的键原地更新；本条记录缺这两个键时按 data/*.json 的规范顺序 be → beFactor 插入（见文件末尾的键锚点）。
    const patch = {};
    if (record.level !== source.level) patch.level = source.level;
    const wantBe = officialBe(record.stats, source.beFactor);
    if (wantBe !== null && record.be !== wantBe) patch.be = wantBe;
    if (!same(record.beFactor, source.beFactor)) patch.beFactor = source.beFactor;
    if (!same(record.isFlyEnemy, source.isFlyEnemy)) patch.isFlyEnemy = source.isFlyEnemy;
    const missingSummons = source.extraEnemyKeyList.filter((key) => !known.has(key));
    if (source.extraEnemyKeyList.length) {
      if (missingSummons.length) gaps.push({ key: id, missing: missingSummons });
      else if (!same(record.summons, source.extraEnemyKeyList)) patch.summons = source.extraEnemyKeyList.slice();
    }
    if (!Object.keys(patch).length) { next[id] = record; continue; }
    for (const [field, value] of Object.entries(patch)) {
      changes.push(id + '.' + field + ': ' + JSON.stringify(record[field]) + ' -> ' + JSON.stringify(value));
    }
    // 已存在的键原地更新（键顺序不变）；本期补登的少量记录没有这些键，按二期记录的相邻位置插入。
    const scored = {};
    const summons = {};
    for (const [field, value] of Object.entries(patch)) {
      if (field === 'summons') summons.summons = value;
      else scored[field] = value;
    }
    let updated = record;
    if (Object.keys(scored).length) {
      updated = withFields(updated, scored, { after: ['tags'], before: ['attrPower', 'isFlyEnemy', 'tokenOnly'] });
    }
    if (Object.keys(summons).length) {
      updated = withFields(updated, summons, { after: ['templateSlot', 'acType'], before: ['inactiveIn', 'season3'] });
    }
    next[id] = updated;
  }
  return { enemies: next, changes, gaps };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const source = process.argv.slice(2).find((arg) => !arg.startsWith('--')) || DEFAULT_SOURCE;
  const file = path.join(ROOT, VERSION_DIR, 'enemies.json');
  const enemies = JSON.parse(fs.readFileSync(file, 'utf8'));
  const official = decodeOfficialEnemyAttributes(fs.readFileSync(source));
  const { enemies: next, changes, gaps } = applyOfficialEnemyAttributes(enemies, official);
  const unknown = Object.keys(enemies).filter((key) => !official[key]);
  const byField = {};
  for (const change of changes) {
    const field = change.split('.')[1].split(':')[0];
    byField[field] = (byField[field] || 0) + 1;
  }
  if (unknown.length) console.log('not in the official dictionary (kept): ' + unknown.join(', '));
  if (gaps.length) {
    const missing = [...new Set(gaps.flatMap((gap) => gap.missing))].sort();
    console.log('summons left as-is (target enemy not imported yet): ' + gaps.map((gap) => gap.key + '→' + gap.missing.join('+')).join(', '));
    console.log('missing summon records (' + missing.length + '): ' + missing.join(', '));
  }
  if (!changes.length) {
    console.log('third-season enemy attributes already match the official decode (' + Object.keys(enemies).length + ' records)');
    process.exit(0);
  }
  for (const change of changes) console.log((check ? 'would fix ' : 'fix ') + change);
  console.log((check ? 'would update ' : 'updated ') + changes.length + ' field(s) in ' + Object.keys(byField).length
    + ' attribute(s): ' + Object.entries(byField).map(([f, n]) => f + '×' + n).join(', '));
  if (check) process.exit(1);
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  console.log('run node tools/versions/snapshot.mjs save act3autochess@V3_1 afterwards');
}
