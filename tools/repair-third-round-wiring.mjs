// tools/repair-third-round-wiring.mjs — 把第三期各模式的回合重新指到本期自己的波次模板上。
//
// 背景：第三期的 config.json 是从第二期整份拷来的，回合的 `template` 因此还写着第一期的关卡 id；
// 之后虽然有若干 repair 工具把一部分模式（单人 mode_single_*）改指到本期模板，同盟（mode_multi_*）与训练模式
// 一直没改 —— 结果同盟对局第 1–13 回合刷的是**第一期的怪物编成**，与本期无关。（版本 README 里记录的
// `battleDataDict` 未解就是这个缺口。）
//
// 官方证据（本地客户端 79.2.0 activity_table FlatBuffers）：battleDataDict 里每种模式的关卡序列都是
//   `Activities/ACT3AUTOCHESS/level_act3autochess_01…07` + `level_act3autochess_h01…h06`，
// 表现为这 14 个关卡 id 在整张表里各出现 25 次（= 25 个模式，每模式一次），h02…h06 只有 24 次 —— 少的那个是
// 只有 9 个回合的 mode_single_funny（第 8 回合 h01、第 9 回合是首领）。训练关 tr01…tr04 各出现一次（训练模式 4 个回合）。
// 因此本期**同盟与单人共用同一批普通/隐藏关卡**，与第二期一致；首领关按 `_S`（单人）/ 无后缀（同盟）区分。
//
// 修法（可重复运行，`--check` 只报告）：
//   1. 非首领回合：`act1autochess_X` / `act2autochess_X` → `act3autochess_X`（仅当本期 waves.json 里有这个模板）；
//   2. 训练模式：四个回合按官方顺序 tr01→tr02→tr03→tr04，模板 kind 写成 training；
//   3. 首领回合的 `bossTemplates` 同样按后缀换成本期模板（没导入的本期模板保持原样并在输出里点名）。
//
//   node tools/repair-third-round-wiring.mjs            # 应用
//   node tools/repair-third-round-wiring.mjs --check    # 只报告，不写盘（有差异退出 1）
//
// 应用后按项目约定：node tools/versions/snapshot.mjs save act3autochess@V3_1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION_DIR = 'data/versions/act3autochess-v3_1';
const SEASON = 'act3autochess';
const PREVIOUS = /^(?:act1|act2)autochess_/;
/** 训练模式的四个回合按官方顺序用哪四个训练关（客户端 battleDataDict 里 tr01…tr04 各只出现一次）。 */
export const TRAINING_ROUNDS = Object.freeze({ 1: 'tr01', 2: 'tr02', 3: 'tr03', 4: 'tr04' });
/**
 * 已知但**未应用**的第三期变化：客户端 bossInfoDict 只有 16 条（boss_1…4、6…17），没有 boss_5，也没有任何
 * level_act3autochess_h07_05 引用；boss_11（h07_08）与 boss_14（h08_04）在本期池子里、但数据还没导入它们的战场。
 * 改池子会改变首领权重，需要官方每模式权重，因此保持原样，只在上面的 gaps 里点名。
 */
export const UNRESOLVED_BOSS_POOL = Object.freeze({ dropped: ['boss_5'], added: ['boss_11', 'boss_14'] });

const same = (a, b) => a === b;

/**
 * 把一期/二期模板 id 换成同后缀的本期模板（没有就返回 null）。
 * @param {string} id
 * @param {Record<string, object>} waves
 * @returns {string|null}
 */
export function seasonTemplateOf(id, waves) {
  if (typeof id !== 'string' || !PREVIOUS.test(id)) return null;
  const target = SEASON + '_' + id.replace(PREVIOUS, '');
  return Object.hasOwn(waves, target) ? target : null;
}

/**
 * 重指回合与首领模板（纯函数，测试与 CLI 共用）。
 * @param {Record<string, object>} config data/versions/<slug>/config.json
 * @param {Record<string, object>} waves data/versions/<slug>/waves.json
 * @returns {{config: Record<string, object>, changes: string[], gaps: string[]}}
 */
export function applyRoundWiring(config, waves) {
  const changes = [];
  const gaps = [];
  const next = structuredClone(config);
  for (const [modeId, mode] of Object.entries(next.modes || {})) {
    for (const [roundKey, round] of Object.entries(mode.rounds || {})) {
      if (!round || typeof round !== 'object') continue;
      const label = modeId + ' R' + roundKey;
      if (typeof round.template === 'string') {
        const training = modeId === 'mode_training_1' && TRAINING_ROUNDS[roundKey];
        const wanted = training ? SEASON + '_' + TRAINING_ROUNDS[roundKey] : seasonTemplateOf(round.template, waves);
        if (wanted && !same(round.template, wanted)) {
          if (!Object.hasOwn(waves, wanted)) gaps.push(label + ': ' + wanted + '（waves.json 里没有这个模板）');
          else { changes.push(label + '.template: ' + round.template + ' -> ' + wanted); round.template = wanted; }
        }
      }
      for (const [bossId, templateId] of Object.entries(round.bossTemplates || {})) {
        // 训练模式的第 4 回合是首领回合，官方四个训练关里只有 tr04 带首领（与第一期的 tr04 同构）
        const training = modeId === 'mode_training_1' && TRAINING_ROUNDS[roundKey];
        const wanted = training ? SEASON + '_' + TRAINING_ROUNDS[roundKey] : seasonTemplateOf(templateId, waves);
        if (!wanted) {
          if (PREVIOUS.test(String(templateId))) gaps.push(label + ' boss ' + bossId + ': ' + templateId + '（本期没有同后缀模板）');
          continue;
        }
        if (same(templateId, wanted)) continue;
        changes.push(label + '.bossTemplates.' + bossId + ': ' + templateId + ' -> ' + wanted);
        round.bossTemplates[bossId] = wanted;
      }
    }
  }
  return { config: next, changes, gaps };
}

/**
 * 波次侧的两处改写：
 *   1. 训练关模板的 kind = training（第一期的 tr01/tr02/tr04 就是 training）；
 *   2. 首领回合引用的模板必须把领袖 spawn 标成 tag:boss（引擎按它放领袖、并校验「不进蓝门」）。训练关 tr04 是首领回合，
 *      但它是 tools/repair-third-missing-waves.mjs 按普通关卡建的、没有标签，这里按 bossId 的 enemyKey 补上。
 * @param {Record<string, object>} waves
 * @param {Record<string, object>} config
 * @param {Record<string, object>} bosses data/versions/<slug>/bosses.json
 * @returns {{waves: Record<string, object>, changes: string[], gaps: string[]}}
 */
export function applyWaveRepairs(waves, config, bosses = {}) {
  const next = structuredClone(waves);
  const changes = [];
  const gaps = [];
  for (const suffix of Object.values(TRAINING_ROUNDS)) {
    const id = SEASON + '_' + suffix;
    if (next[id] && next[id].kind !== 'training') { changes.push('waves.' + id + '.kind: ' + next[id].kind + ' -> training'); next[id].kind = 'training'; }
  }
  for (const [modeId, mode] of Object.entries(config.modes || {})) {
    for (const [roundKey, round] of Object.entries(mode.rounds || {})) {
      for (const [bossId, templateId] of Object.entries(round?.bossTemplates || {})) {
        const wave = next[templateId];
        if (!wave || !Array.isArray(wave.spawns) || wave.spawns.some((s) => s && s.tag === 'boss')) continue;
        const enemyKey = bosses?.[bossId]?.enemyKey;
        const at = wave.spawns.findIndex((s) => s && (s.key === enemyKey || s.enemyKey === enemyKey));
        if (at < 0) { gaps.push(modeId + ' R' + roundKey + ' ' + bossId + ': ' + templateId + ' 的波次里没有 ' + (enemyKey || '?') + ' 的首领 spawn'); continue; }
        wave.spawns[at].tag = 'boss';
        changes.push('waves.' + templateId + '.spawns[' + at + '].tag: boss（' + bossId + '）');
      }
    }
  }
  return { waves: next, changes, gaps };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const dir = path.join(ROOT, VERSION_DIR);
  const configFile = path.join(dir, 'config.json');
  const wavesFile = path.join(dir, 'waves.json');
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  const waves = JSON.parse(fs.readFileSync(wavesFile, 'utf8'));
  const bosses = JSON.parse(fs.readFileSync(path.join(dir, 'bosses.json'), 'utf8'));
  const wired = applyRoundWiring(config, waves);
  const kinds = applyWaveRepairs(waves, wired.config, bosses);
  const changes = [...wired.changes, ...kinds.changes];
  const gaps = [...wired.gaps, ...kinds.gaps];
  if (gaps.length) console.log('left as-is:\n  ' + gaps.join('\n  '));
  if (!changes.length) {
    console.log('third-season round wiring already points at this season\'s templates');
    process.exit(0);
  }
  for (const change of changes) console.log((check ? 'would fix ' : 'fix ') + change);
  console.log((check ? 'would update ' : 'updated ') + changes.length + ' entry(ies)');
  if (check) process.exit(1);
  fs.writeFileSync(configFile, JSON.stringify(wired.config, null, 2) + '\n');
  fs.writeFileSync(wavesFile, JSON.stringify(kinds.waves, null, 2) + '\n');
  console.log('run node tools/versions/snapshot.mjs save act3autochess@V3_1 afterwards');
}
