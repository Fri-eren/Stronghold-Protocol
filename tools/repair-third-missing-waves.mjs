// tools/repair-third-missing-waves.mjs — 补上「官方有、本期 waves.json 里没有」的普通 / 隐藏 / 训练波次模板。
//
// 背景：第三期的波次模板是第一轮导入（_work/build_modes.py + tools/import-third-*.mjs）时逐个建出来的，漏了一个
// `act3autochess_h05`：官方 battleDataDict 里 `level_act3autochess_h05` 被 24 个模式各引用一次（第 12 回合的隐藏关），
// 客户端关卡文件 `level_act3autochess_h05.bin` 也在，但数据里没有这条模板，于是第三期第 12 回合一直跑着第一期的
// `act1autochess_h05`。`tools/repair-third-wave-actions.mjs` 只重写**已存在**的模板，不会新建。
//
// 取值全部来自本地客户端的关卡文件与本期同族模板的记录形状（不猜数值）：
//   · 出怪 / 路线 / 关卡参数 ← tools/repair-third-wave-actions.mjs 的 decodeThirdWave（根表字段 14 的动作、路线 10/11、options）
//   · 场景装置 ← tools/repair-third-devices.mjs 的 decodeWaveDevices（关卡预制体的 predefines）
//   · 记录形状与 kind ← 本期同族模板（普通 `act3autochess_01`、隐藏 `act3autochess_h04`、训练 `act3autochess_tr01`）
//
//   node tools/repair-third-missing-waves.mjs            # 应用
//   node tools/repair-third-missing-waves.mjs --check    # 只报告，不写盘（有差异退出 1）
//
// 应用后按项目约定：node tools/versions/snapshot.mjs save act3autochess@V3_1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeThirdWave, WAVE_OFFSET } from './repair-third-wave-actions.mjs';
import { decodeWaveDevices } from './repair-third-devices.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION_DIR = path.join(ROOT, 'data/versions/act3autochess-v3_1');
const DEFAULT_LEVELS = path.join(ROOT, '../gamedata/client/levels');
const SEASON = 'act3autochess';
/** 普通 / 隐藏 / 训练三类关卡（首领关 h07_* / h08_* 由 import-third-bosses.mjs 负责）。 */
const FAMILY = /^(\d{2}|h\d{2}|tr\d{2})$/;

/** 同族记录形状（gives the key order / defaults of a template record）。 */
function shapeIdFor(id, waves) {
  const candidates = id.startsWith('h') ? ['h04', 'h06', 'h01'] : id.startsWith('tr') ? ['tr01', 'tr02'] : ['01', '02'];
  for (const suffix of candidates) if (waves[SEASON + '_' + suffix]) return SEASON + '_' + suffix;
  return null;
}

/**
 * 新建缺失模板（纯函数，测试与 CLI 共用）。
 * @param {Record<string, object>} waves data/versions/<slug>/waves.json
 * @param {Record<string, object>} factions data/versions/<slug>/factions.json
 * @param {string} levels 客户端关卡目录
 * @returns {{waves: Record<string, object>, added: string[], skipped: Array<{id: string, reason: string}>}}
 */
export function addMissingSeasonWaves(waves, factions, levels = DEFAULT_LEVELS) {
  const next = structuredClone(waves);
  const slotOf = Object.fromEntries(Object.entries(factions.templateSlots || {}).map(([slot, key]) => [key, slot]));
  const added = [];
  const skipped = [];
  if (!fs.existsSync(levels)) return { waves: next, added, skipped: [{ id: '*', reason: 'missing level directory ' + levels }] };
  const files = fs.readdirSync(levels).filter((name) => name.startsWith('level_' + SEASON + '_') && name.endsWith('.bin'));
  for (const name of files.sort()) {
    const id = name.slice('level_'.length, -'.bin'.length).replace(SEASON + '_', '');
    if (!FAMILY.test(id)) continue;
    const templateId = SEASON + '_' + id;
    if (Object.hasOwn(next, templateId)) continue;
    const shapeId = shapeIdFor(id, next);
    if (!shapeId) { skipped.push({ id: templateId, reason: 'no same-family template to copy the record shape from' }); continue; }
    const file = path.join(levels, name);
    const decoded = decodeThirdWave(file);
    if (!decoded.spawns.length) { skipped.push({ id: templateId, reason: 'the level file has no scheduler spawn action' }); continue; }
    if (decoded.spawns.some((s) => s.routeIndex >= decoded.routes.length)) { skipped.push({ id: templateId, reason: 'action route index outside the native routes' }); continue; }
    const shape = next[shapeId];
    const spawns = decoded.spawns.map((s) => ({
      time: s.time, key: s.key, count: s.count, interval: s.interval, routeIndex: s.routeIndex,
      ...(slotOf[s.key] ? { slot: slotOf[s.key] } : {}),
    }));
    const slotCounts = {};
    for (const s of spawns) if (s.slot) slotCounts[s.slot] = (slotCounts[s.slot] || 0) + s.count;
    next[templateId] = {
      ...structuredClone(shape),
      id: templateId,
      kind: id.startsWith('h') ? 'hidden' : id.startsWith('tr') ? 'training' : 'normal',
      solo: false,
      bossId: null,
      maxPlayTime: decoded.options.maxPlayTime > 0 ? decoded.options.maxPlayTime : shape.maxPlayTime ?? null,
      dp: { init: decoded.options.initialCost, perSec: decoded.options.costIncreaseTime || 1, max: decoded.options.maxCost },
      characterLimit: decoded.options.characterLimit || shape.characterLimit || null,
      moveMultiplier: decoded.options.moveMultiplier,
      bgm: shape.bgm ?? null,
      routes: decoded.routes,
      extraRoutes: decoded.extraRoutes,
      spawns,
      branches: [],
      overrides: [],
      devices: decodeWaveDevices(file),
      totalCount: spawns.reduce((n, s) => n + s.count, 0),
      slotCounts,
      usedBy: [],
      partial: false,
      routeSource: 'official client level_' + templateId + '.bin',
      routeOffset: [...WAVE_OFFSET],
      actionSource: 'official client level_' + templateId + '.bin',
    };
    added.push(templateId);
  }
  return { waves: next, added, skipped };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const check = process.argv.includes('--check');
  const levels = process.argv.slice(2).find((arg) => !arg.startsWith('--')) || DEFAULT_LEVELS;
  const wavesFile = path.join(VERSION_DIR, 'waves.json');
  const waves = JSON.parse(fs.readFileSync(wavesFile, 'utf8'));
  const factions = JSON.parse(fs.readFileSync(path.join(VERSION_DIR, 'factions.json'), 'utf8'));
  const { waves: next, added, skipped } = addMissingSeasonWaves(waves, factions, levels);
  for (const s of skipped) console.log('skipped ' + s.id + ': ' + s.reason);
  if (!added.length) {
    console.log('no missing third-season wave template');
    process.exit(0);
  }
  for (const id of added) console.log((check ? 'would add ' : 'added ') + id);
  console.log((check ? 'would add ' : 'added ') + added.length + ' template(s)');
  if (check) process.exit(1);
  fs.writeFileSync(wavesFile, JSON.stringify(next, null, 2) + '\n');
  console.log('run node tools/versions/snapshot.mjs save act3autochess@V3_1 afterwards');
}
