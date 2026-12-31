// tools/repair-third-items-combos.mjs — 把官方组合关系写进第三期装备数据，并按组合关系把组合产物排除出商店。
//
// 背景：三期装备的组合关系此前只硬编码在 shared/equipSlots.js（5 组常量），数据 items.json 的 10 条组件记录里
// 没有任何组合字段。官方客户端 79.2.0 的 activity_table 每条组件的道具记录都带
//   · 字段 12 = 6145（组合标记）、字段 13 = comboPartner（另一件组件）、字段 14 = comboResult（产物），
// 而产物自身的记录里没有任何获取来源字段（只有 rarity 6 + 装备黑板）。项目用 items.json 的
// shopExcluded / shopExcludedBy 表达「调度中心不出售 · 获取途径」（docs/DATA.md 的 items 行，二期四种维式重锤与
// 突变细胞就是这样），组合产物属于同一类：只能由两件组件组合得到（server/match/player/items.js _attach）。
//
// 本工具据此做两件事，全部由官方字段推出，没有手写组合表：
//   1) 10 条组件记录写 comboPartner / comboResult（shared/equipSlots.equipmentRecipe 从数据读，硬编码表降级兜底）；
//   2) 5 件产物（被 comboResult 指到的记录）写 shopExcluded: true + shopExcludedBy: '组合：A + B'，
//      于是 isShopItem（server/sim/simdata.js）不再把产物算作商店道具：6 阶商店池、机密商店、道具补给与随机池都不再抽到它。
//
// [ASSUMED] 官方道具记录（字段 0–15，已逐条解码）没有任何商店出入字段，本赛季的商店池规则在项目里也是 assumed
// （data/choices.json pools 的 rule: shopEligible）；「组合产物不上架」是由官方组合关系（产物只被指向、自身没有
// 获取来源）+ 项目对「只有效果、不可购买」装备的既有表达（docs/DATA.md 的 shopExcluded/shopExcludedBy）推出的，
// 不是官方表里的某个标记。维护者若判定产物可售，删掉这两行写入即可（工具不改配置）。
//
//   node tools/repair-third-items-combos.mjs               # 应用
//   node tools/repair-third-items-combos.mjs --check       # 只报告，不写盘（有差异退出 1）
//   node tools/repair-third-items-combos.mjs [表文件] [--check]
//
// 与 tools/repair-third-item-fields.mjs 可任意顺序重复运行（幂等）。
// 应用后按项目约定：node tools/versions/snapshot.mjs save act3autochess@V3_1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT, VERSION_DIR, DEFAULT_SOURCE, decodeOfficialItemTable, withFields,
} from './repair-third-item-fields.mjs';

/** 组合字段的落点：身份 / 升级链接那一段之后，effectId 之前。 */
const COMBO_ANCHORS = Object.freeze({ after: ['requiresBondId', 'upgradeChessId'], before: ['effectId', 'season3'] });
/** shopExcluded / shopExcludedBy 的落点（与二期 69 条一致）。 */
const SHOP_ANCHORS = Object.freeze({ after: ['price', 'hideInShop'], before: ['mergeable', 'season3'] });

/**
 * 官方组合表 → [{ result, components: [组件 id, 组件 id] }]（按产物 id 排序，输出确定）。
 * 官方表里每条组件都带 comboPartner/comboResult；同一产物必须正好由两件组件指向，否则报错（不猜）。
 * @param {{items: Record<string, object>}} official decodeOfficialItemTable()
 */
export function officialCombos(official) {
  const byResult = new Map();
  for (const record of Object.values(official.items)) {
    if (!record.comboPartner || !record.comboResult) continue;
    if (!official.items[record.comboPartner]) throw new Error('official combo partner missing: ' + record.id + ' -> ' + record.comboPartner);
    const components = byResult.get(record.comboResult) || [];
    components.push(record.id);
    byResult.set(record.comboResult, components);
  }
  return [...byResult.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([result, components]) => {
      if (!official.items[result]) throw new Error('official combo result missing: ' + result);
      if (components.length !== 2) throw new Error('official combo ' + result + ' has ' + components.length + ' component(s): ' + components.join(', '));
      return { result, components };
    });
}

/**
 * 应用组合数据（纯函数，测试与 CLI 共用）。
 * @param {Record<string, object>} items 项目 items.json
 * @param {{items: Record<string, object>}} official decodeOfficialItemTable()
 * @returns {{ items: Record<string, object>, changes: string[] }} 新的记录表与改动清单（空 = 已与官方一致）
 */
export function applyItemCombos(items, official) {
  const changes = [];
  const next = { ...items };
  const combos = officialCombos(official);
  for (const { result, components } of combos) {
    const product = next[result];
    if (!product) throw new Error('project data has no official combo result record: ' + result);
    for (const componentId of components) {
      const record = next[componentId];
      if (!record) throw new Error('project data has no official combo component record: ' + componentId);
      const source = official.items[componentId];
      const link = { comboPartner: source.comboPartner, comboResult: source.comboResult };
      if (record.comboPartner === link.comboPartner && record.comboResult === link.comboResult) continue;
      changes.push(componentId + ' ' + record.name + '.comboPartner/comboResult: '
        + JSON.stringify([record.comboPartner ?? null, record.comboResult ?? null]) + ' -> '
        + JSON.stringify([link.comboPartner, link.comboResult]) + '（官方字段 13/14）');
      next[componentId] = withFields(record, link, COMBO_ANCHORS);
    }
    const names = components.map((id) => next[id]?.name || id);
    const patch = {};
    if (product.shopExcluded !== true) patch.shopExcluded = true;
    const source = '组合：' + names.join(' + ');
    if (product.shopExcludedBy !== source) patch.shopExcludedBy = source;
    if (!Object.keys(patch).length) continue;
    changes.push(result + ' ' + product.name + '.' + Object.keys(patch).join('/') + ': '
      + JSON.stringify([product.shopExcluded ?? null, product.shopExcludedBy ?? null]) + ' -> '
      + JSON.stringify([patch.shopExcluded ?? product.shopExcluded, patch.shopExcludedBy ?? product.shopExcludedBy])
      + '（产物只能由组件组合得到）');
    next[result] = withFields(product, patch, SHOP_ANCHORS);
  }
  return { items: next, changes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const source = process.argv.slice(2).find((arg) => !arg.startsWith('--')) || DEFAULT_SOURCE;
  const file = path.join(ROOT, VERSION_DIR, 'items.json');
  const items = JSON.parse(fs.readFileSync(file, 'utf8'));
  const official = decodeOfficialItemTable(fs.readFileSync(source));
  const combos = officialCombos(official);
  const { items: next, changes } = applyItemCombos(items, official);
  if (!changes.length) {
    console.log('third-season combination data already matches the official table ('
      + combos.length + ' pair(s), ' + combos.length * 2 + ' components, ' + combos.length + ' result(s))');
    process.exit(0);
  }
  for (const change of changes) console.log((check ? 'would fix ' : 'fix ') + change);
  console.log((check ? 'would change ' : 'changed ') + changes.length + ' field(s) over ' + combos.length + ' official pair(s)');
  if (check) process.exit(1);
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  console.log('run node tools/versions/snapshot.mjs save act3autochess@V3_1 afterwards');
}
