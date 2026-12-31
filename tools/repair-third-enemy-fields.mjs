// tools/repair-third-enemy-fields.mjs — 按官方解码表回填第三期敌人的名字/射程/伤害类型/能力文本等字段。
//
// 背景：第三期的敌人记录由本地客户端导入（tools/import-third-content.mjs），其中几个手写导入器
// （tools/import-third-funny.mjs、tools/import-third-bosses.mjs 与 _work/build_fill.py）把
//   · 名字（来自错位的 干员数据/s3_enemy_names.json）
//   · rawRangeRadius / rangeRadius（读错了字段位置）
//   · dmgType（硬编码 'phys'）
//   · abilities（.map(plain) 只留下字符串）
// 写成了与官方表不符的值。官方值取自客户端 79.2.0 的 enemy_database / enemy_handbook 解码表，已由
// tools/versions/act3autochess-v3_1/make-third-enemy-fields.mjs 抽成修补表；本工具把它应用到版本数据，可重复运行。
//
//   node tools/repair-third-enemy-fields.mjs           # 应用
//   node tools/repair-third-enemy-fields.mjs --check   # 只报告，不写盘
//
// 应用后按项目约定：node tools/versions/snapshot.mjs save act3autochess@V3_1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION_DIR = 'data/versions/act3autochess-v3_1';
export const PATCH_FILE = 'tools/versions/act3autochess-v3_1/third-enemy-fields.json';

const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

/** 应用修补表：返回新的 enemies 记录与被改动的条目清单（纯函数，测试用）。 */
export function applyEnemyFields(enemies, patch) {
  const next = {};
  const changes = [];
  for (const [key, fields] of Object.entries(patch.fields || {})) {
    const record = enemies[key];
    if (!record) continue;
    const updated = { ...record };
    for (const [field, value] of Object.entries(fields)) {
      // 能力文本只补「裸字符串」的记录（对象条目可能是有意整理过的文案，例如 假想敌：铳 的分行方式）；
      // 天赋黑板/技能只补空记录（已有值来自同一官方源，不覆盖人工核对过的结果）。
      if (field === 'abilities' && !(Array.isArray(record.abilities) && record.abilities.some((a) => typeof a === 'string'))) continue;
      if (field === 'talents' && record.talents && record.talents.bb && Object.keys(record.talents.bb).length) continue;
      if (field === 'skills' && Array.isArray(record.skills) && record.skills.length) continue;
      if (field === 'stats') {
        const stats = { ...(record.stats || {}) };
        for (const [stat, statValue] of Object.entries(value)) {
          // 数组/对象按内容比较（dmgTypes、abilities 等），否则每次运行都会“修”一遍
          const same = (a, b) => (Array.isArray(a) || Array.isArray(b) || (a && b && typeof a === 'object'))
            ? JSON.stringify(a) === JSON.stringify(b) : a === b;
          if (same(stats[stat], statValue)) continue;
          changes.push(key + '.stats.' + stat + ': ' + JSON.stringify(stats[stat]) + ' -> ' + JSON.stringify(statValue));
          stats[stat] = statValue;
        }
        updated.stats = stats;
      } else {
        if (JSON.stringify(record[field]) === JSON.stringify(value)) continue;
        changes.push(key + '.' + field + ': ' + JSON.stringify(record[field]).slice(0, 60) + ' -> ' + JSON.stringify(value).slice(0, 60));
        updated[field] = value;
      }
    }
    next[key] = updated;
  }
  return { enemies: next, changes };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const check = process.argv.includes('--check');
  const patch = read(PATCH_FILE);
  const file = path.join(ROOT, VERSION_DIR, 'enemies.json');
  const enemies = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { enemies: next, changes } = applyEnemyFields(enemies, patch);
  if (!changes.length) {
    console.log('every third-season enemy field already matches the official decode');
    process.exit(0);
  }
  for (const change of changes) console.log((check ? 'would fix ' : 'fix ') + change);
  console.log((check ? 'would update ' : 'updated ') + changes.length + ' field(s) in ' + Object.keys(patch.fields).length + ' enemy record(s)');
  if (!check) {
    // 保持键顺序（enemies.json 按键排序写入，便于逐字节比较快照）
    const ordered = Object.fromEntries(Object.keys(enemies).map((key) => [key, next[key] ?? enemies[key]]));
    fs.writeFileSync(file, JSON.stringify(ordered, null, 1) + '\n');
  }
}
