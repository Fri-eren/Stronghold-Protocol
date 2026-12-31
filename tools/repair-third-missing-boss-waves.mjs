// tools/repair-third-missing-boss-waves.mjs — 补上第三期「官方有、data 里没有」的首领 / 隐秘核心战场模板。
//
// 背景：第三期只导入了部分首领关（boss_4 的 h07_04、本季新首领的 h07_09/10/11 与 h08_05/06，全部单人 `_s` 版也有），
// 但官方 battleDataDict 里每种模式的第 14 / 15 回合还有一批老首领：
//
//   boss_1 h07_01   boss_2 h07_02   boss_3 h07_03   boss_6 h07_06   boss_7 h07_07   boss_11 h07_08
//   boss_8 h08_01   boss_9 h08_02   boss_10 h08_03   boss_14 h08_04
//
// （同盟用无后缀关卡、单人用 `_S` 关卡，客户端里 `level_act3autochess_h07_01` 在 4 个同盟模式各出现一次、
// `level_act3autochess_h07_01_S` 在 20 个单人模式各出现一次，其余同理；`boss_5` 在第三期 bossInfoDict 里已不存在。）
// 这些模板一直缺失，于是第 14 / 15 回合抽到它们时会跑着第一 / 二期的战场。本工具按官方关卡文件把它们建出来：
// 出怪 / 分支 / 路线 / 装置全部来自关卡（与 import-third-bosses.mjs 同一个解码器），记录形状取自同族已导入的模板
// （h07 族取 h07_04，h08 族取 h08_05 / h08_05_s），不猜任何数值。
//
//   node tools/repair-third-missing-boss-waves.mjs            # 应用
//   node tools/repair-third-missing-boss-waves.mjs --check    # 只报告，不写盘（有差异退出 1）
//
// ⚠ 目前**不要跑**：按官方关卡文件建出来的 h07_01 等模板里，飞行护航路线会走到 6 行战场之外
//   （官方 `level_act3autochess_h07_01` 本身如此，第一期的同关卡也一样），与
//   `repair-third-boss-routes.mjs` 的棋盘自检、`test/content/third-boss-routes.test.js` 的
//   「坐标都在 6×21 战场内」冲突。先决定这类飞行路线是否放行（放宽自检 / 只保留场内路线），再启用本工具；
//   否则 `node --test test/content/third-boss-routes.test.js` 会失败。
//
// 应用后：node tools/repair-third-round-wiring.mjs（把回合的 bossTemplates 指过来）→
//         node tools/versions/snapshot.mjs save act3autochess@V3_1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bossTemplateFromLevel, deriveUsedBy, usedByErrors } from './import-third-bosses.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION_DIR = path.join(ROOT, 'data/versions/act3autochess-v3_1');
const DEFAULT_LEVELS = path.join(ROOT, '../gamedata/client/levels');
const SEASON = 'act3autochess';

/** 官方第 14 / 15 回合里还没导入的首领战场（bossId ↔ 关卡族）；pair = 单人 `_s` 变体是否也缺。 */
export const MISSING_BOSS_LEVELS = Object.freeze([
  { bossId: 'boss_1', suffix: 'h07_01', family: 'h07' },
  { bossId: 'boss_2', suffix: 'h07_02', family: 'h07' },
  { bossId: 'boss_3', suffix: 'h07_03', family: 'h07' },
  { bossId: 'boss_6', suffix: 'h07_06', family: 'h07' },
  { bossId: 'boss_7', suffix: 'h07_07', family: 'h07' },
  { bossId: 'boss_11', suffix: 'h07_08', family: 'h07' },
  { bossId: 'boss_8', suffix: 'h08_01', family: 'h08' },
  { bossId: 'boss_9', suffix: 'h08_02', family: 'h08' },
  { bossId: 'boss_10', suffix: 'h08_03', family: 'h08' },
  { bossId: 'boss_14', suffix: 'h08_04', family: 'h08' },
]);
/** 记录形状来源（同族、已导入的本期模板）。 */
const SHAPE = Object.freeze({ h07: { multi: 'act3autochess_h07_04', solo: 'act3autochess_h07_04_s' }, h08: { multi: 'act3autochess_h08_05', solo: 'act3autochess_h08_05_s' } });

/**
 * 新建缺失的首领战场模板（纯函数，测试与 CLI 共用）。
 * @param {Record<string, object>} waves data/versions/<slug>/waves.json
 * @param {Record<string, object>} bosses data/versions/<slug>/bosses.json
 * @param {string} levels 客户端关卡目录
 * @returns {{waves: Record<string, object>, added: string[], skipped: Array<{id: string, reason: string}>}}
 */
export function addMissingBossWaves(waves, bosses, levels = DEFAULT_LEVELS) {
  const next = structuredClone(waves);
  const added = [];
  const skipped = [];
  if (!fs.existsSync(levels)) return { waves: next, added, skipped: [{ id: '*', reason: 'missing level directory ' + levels }] };
  for (const entry of MISSING_BOSS_LEVELS) {
    const boss = bosses[entry.bossId];
    if (!boss) { skipped.push({ id: entry.bossId, reason: 'no boss record' }); continue; }
    const shapes = SHAPE[entry.family];
    for (const [variant, suffix] of [['multi', ''], ['solo', '_s']]) {
      const id = SEASON + '_' + entry.suffix + suffix;
      if (Object.hasOwn(next, id)) continue;
      const shape = next[shapes[variant]];
      if (!shape) { skipped.push({ id, reason: 'no same-family template to copy the record shape from (' + shapes[variant] + ')' }); continue; }
      try {
        next[id] = bossTemplateFromLevel({ ...entry, id }, shape, boss.enemyKey, levels, { id, solo: variant === 'solo' });
        added.push(id);
      } catch (e) {
        skipped.push({ id, reason: String(e.message || e) });
      }
    }
  }
  return { waves: next, added, skipped };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const check = process.argv.includes('--check');
  const levels = process.argv.slice(2).find((arg) => !arg.startsWith('--')) || DEFAULT_LEVELS;
  const wavesFile = path.join(VERSION_DIR, 'waves.json');
  const configFile = path.join(VERSION_DIR, 'config.json');
  const waves = JSON.parse(fs.readFileSync(wavesFile, 'utf8'));
  const bosses = JSON.parse(fs.readFileSync(path.join(VERSION_DIR, 'bosses.json'), 'utf8'));
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  const { waves: next, added, skipped } = addMissingBossWaves(waves, bosses, levels);
  for (const s of skipped) console.log('skipped ' + s.id + ': ' + s.reason);
  if (!added.length) {
    console.log('no missing third-season boss field template');
    process.exit(0);
  }
  deriveUsedBy(next, config);
  const errors = usedByErrors(next, config);
  for (const id of added) console.log((check ? 'would add ' : 'added ') + id);
  console.log((check ? 'would add ' : 'added ') + added.length + ' template(s)');
  if (errors.length) { for (const error of errors) console.log('usedBy: ' + error); process.exit(1); }
  if (check) process.exit(1);
  fs.writeFileSync(wavesFile, JSON.stringify(next, null, 2) + String.fromCharCode(10));
  console.log('run node tools/repair-third-round-wiring.mjs, then node tools/versions/snapshot.mjs save act3autochess@V3_1');
}
