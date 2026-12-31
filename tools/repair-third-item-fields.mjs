// tools/repair-third-item-fields.mjs — 按官方解码表回填第三期装备记录里缺失 / 误读的字段（含对局内售价）。
//
// 背景：第三期装备记录由 tools/import-third-content.mjs 从 干员数据/s3_items.json 合并二期同 trapId 的旧记录而来，
// 因此留下四类与官方表不符的字段（_qa/round2/items/probe-align.cjs 逐字段对照）：
//   · identifier：37 条记录带的是导入中间产物里被误读的 tier（解码器把指针当标量），官方字段 1 是 310…372 的整数；
//   · desc：21 条仍保留 <$ba.*> 富文本标签（官方纯文本对应处没有标签，UI 回退到 desc 时会把标签露出来）；
//   · 47 条三期新装备没有 hideInShop / shopExcluded / shopExcludedBy / rangeGrid 四个字段（二期 69 条都有）。
//     三期没有 MAGIC 道具、官方表也没有隐藏 / 排除标记，所以前三个取该记录形状的缺省（false / false / null）；
//     rangeGrid 只有法术用（server/match/player/items.js useArt），装备与二期 69 条同形取 [[0, 0]]。
//   · price（对局内售价）：导入器找不到可复用的同 trap 完整模板时，按「1/2 阶 1、3/4 阶 2、5/6 阶 3」的等级兜底
//     公式写价（tools/import-third-content.mjs），另外 91 条 known 是第二期同 trapId 记录的价 —— 两者都不是第三期的价。
//     官方字段 4 就是 purchasePrice（普通品质 1…6、进阶品质恒为 5；二期 61 件同 trap 装备逐件与官方 purchasePrice 相同，
//     可据此定字段）。装备在调度中心照该价出售（server/match/gamedata.js itemPrice → player/economy.js _rollItemSlot）。
//
// 官方取值来自本地客户端 79.2.0 的 activity_table FlatBuffers（道具字典字段 1/4/9、效果描述字典字段 5），
// 不猜任何数值；表里没有的字段用记录形状的缺省并在输出里点名。
//
//   node tools/repair-third-item-fields.mjs                 # 应用
//   node tools/repair-third-item-fields.mjs --check         # 只报告，不写盘（有差异退出 1）
//   node tools/repair-third-item-fields.mjs [表文件] [--check]
//
// 组合关系（官方字段 13/14）由 tools/repair-third-items-combos.mjs 写入，两个工具可任意顺序重复运行（幂等）。
// 应用后按项目约定：node tools/versions/snapshot.mjs save act3autochess@V3_1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION_DIR = 'data/versions/act3autochess-v3_1';
export const DEFAULT_SOURCE = fileURLToPath(new URL('../../gamedata/client/excel/activity_table071163', import.meta.url));

/** FlatBuffers 的头之后才是表数据（与 tools/repair-third-effects.mjs 的读取器同一约定）。 */
const BASE = 128;

/**
 * 官方 activity_table 的最小读取器：只实现道具字典与效果描述字典用到的字段访问。
 * @param {Buffer} bytes
 */
function readTable(bytes) {
  const end = bytes.length;
  const u16 = (p) => (p >= 0 && p + 2 <= end ? bytes.readUInt16LE(p) : 0);
  const u32 = (p) => (p >= 0 && p + 4 <= end ? bytes.readUInt32LE(p) : 0);
  const i32 = (p) => (p >= 0 && p + 4 <= end ? bytes.readInt32LE(p) : 0);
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
    if (n > 4000 || p + 4 + n * 4 > end) return null;
    return Array.from({ length: n }, (_, i) => target(p + 4 + i * 4));
  };
  return {
    stringField: (t, slot) => { const p = field(t, slot); return p ? stringAt(p) : null; },
    intField: (t, slot) => { const p = field(t, slot); return p ? i32(p) : null; },
    tableField: (t, slot) => { const p = field(t, slot); return p ? target(p) : 0; },
    vectorField: (t, slot) => { const p = field(t, slot); return p ? vectorAt(target(p)) : null; },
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
 * 解出官方道具字典（116 条）与效果描述字典（465 条）。
 * @param {Buffer} bytes activity_table FlatBuffers
 * @returns {{ items: Record<string, object>, descriptions: Record<string, {name: string|null, descRaw: string}> }}
 */
export function decodeOfficialItemTable(bytes) {
  const table = readTable(bytes);
  const entries = table.dictionary(116, 'chess_item_3_03_e_a', (entry) => {
    const id = table.stringField(entry, 0);
    const record = table.tableField(entry, 1);
    return !!(id && record && table.stringField(record, 0) === id && /^trap_/.test(table.stringField(record, 2) || ''));
  });
  if (!entries) throw new Error('official item dictionary not found (116 records, first chess_item_3_03_e_a)');
  const items = {};
  for (const entry of entries) {
    const id = table.stringField(entry, 0);
    const record = table.tableField(entry, 1);
    items[id] = {
      id,
      identifier: table.intField(record, 1),
      trapId: table.stringField(record, 2),
      // 官方字段 4 = purchasePrice（对局内售价）。定字段的证据：进阶品质 46 条恒为 5（二期官方 purchasePrice 的进阶
      // 一律 5），普通品质 1…6；且二期 61 件同 trap 装备的解码值与官方 purchasePrice 逐件相同。
      purchasePrice: table.intField(record, 4),
      effectId: table.stringField(record, 9),
      comboFlag: table.intField(record, 12),
      comboPartner: table.stringField(record, 13),
      comboResult: table.stringField(record, 14),
    };
  }
  const described = table.dictionary(465, 'aceffect_band_7', (entry) => {
    const id = table.stringField(entry, 0);
    const record = table.tableField(entry, 1);
    return !!(id && record && typeof table.stringField(record, 5) === 'string');
  });
  if (!described) throw new Error('official effect description dictionary not found (465 records, first aceffect_band_7)');
  const descriptions = {};
  for (const entry of described) {
    const id = table.stringField(entry, 0);
    const record = table.tableField(entry, 1);
    descriptions[id] = { name: table.stringField(record, 4), descRaw: table.stringField(record, 5) || '' };
  }
  return { items, descriptions };
}

/**
 * 官方效果描述 → 项目记录的 desc：descriptions 的 descRaw 去掉富文本标签（<@ba.vup>…</>、<$ba.*>），
 * `\n` 转义按项目约定展开成真实换行（RichText 渲染）。
 * @param {{descRaw: string}|undefined} description
 * @returns {string|null} null = 官方表没有这条描述
 */
export function officialDesc(description) {
  if (!description || typeof description.descRaw !== 'string') return null;
  return description.descRaw.replace(/\\+n/g, '\n').replace(/<[^>]*>/g, '');
}

/**
 * 按键顺序写入 / 更新字段：已有的键留在原位，缺失的键插到 anchors 指定的位置。
 * JSON 键顺序稳定，冻结快照（tools/versions/snapshot.mjs）才有意义的逐字节比较。
 * @param {object} record
 * @param {object} patch 待写入的字段
 * @param {{after?: string[], before?: string[]}} [anchors] 插入位置：先看 before，再看 after，都没有就追加在末尾
 * @returns {object} 新的记录（原对象不改）
 */
export function withFields(record, patch, { after = [], before = [] } = {}) {
  const updated = { ...record };
  const pending = new Map();
  for (const [key, value] of Object.entries(patch)) {
    if (Object.hasOwn(record, key)) updated[key] = value;
    else pending.set(key, value);
  }
  if (!pending.size) return updated;
  const out = {};
  const flush = () => { for (const [key, value] of pending) out[key] = value; pending.clear(); };
  for (const [key, value] of Object.entries(updated)) {
    if (pending.size && before.includes(key)) flush();
    out[key] = value;
    if (pending.size && after.includes(key)) flush();
  }
  flush();
  return out;
}

/** 记录形状的缺省值（三期没有 MAGIC 道具，官方表也没有隐藏 / 排除标记）。 */
export const ITEM_FIELD_DEFAULTS = Object.freeze({ hideInShop: false, shopExcluded: false, shopExcludedBy: null, rangeGrid: [[0, 0]] });
/** 键顺序里的落点：hideInShop… 在 price 之后（与二期 69 条一致），rangeGrid 在 flavor 之前。 */
const FIELD_ANCHORS = Object.freeze({
  shopFields: { after: ['price'], before: ['season3'] },
  rangeGrid: { after: ['note', 'implFormula', 'family'], before: ['flavor', 'season3'] },
});

/**
 * 应用字段回填（纯函数，测试与 CLI 共用）。
 * @param {Record<string, object>} items 项目 items.json
 * @param {{items: Record<string, object>, descriptions: Record<string, object>}} official decodeOfficialItemTable()
 * @returns {{ items: Record<string, object>, changes: string[] }} 新的记录表与改动清单（空 = 已与官方一致）
 */
export function applyItemFieldRepairs(items, official) {
  const changes = [];
  const next = {};
  for (const [id, record] of Object.entries(items)) {
    const source = official.items[id];
    if (!source) { next[id] = record; continue; }
    let rec = record;
    if (Number.isInteger(source.identifier) && rec.identifier !== source.identifier) {
      changes.push(id + '.identifier: ' + JSON.stringify(rec.identifier) + ' -> ' + source.identifier + '（官方字段 1）');
      rec = withFields(rec, { identifier: source.identifier });
    }
    if (Number.isInteger(source.purchasePrice) && rec.price !== source.purchasePrice) {
      changes.push(id + '.price: ' + JSON.stringify(rec.price) + ' -> ' + source.purchasePrice + '（官方字段 4）');
      rec = withFields(rec, { price: source.purchasePrice });
    }
    const desc = officialDesc(official.descriptions[source.effectId]);
    if (desc === null) throw new Error('official table has no description for ' + id + ' (' + source.effectId + ')');
    if (rec.desc !== desc) {
      changes.push(id + '.desc: ' + JSON.stringify(rec.desc) + ' -> ' + JSON.stringify(desc));
      rec = withFields(rec, { desc });
    }
    const shopFields = {};
    if (!Object.hasOwn(rec, 'hideInShop')) shopFields.hideInShop = ITEM_FIELD_DEFAULTS.hideInShop;
    if (!Object.hasOwn(rec, 'shopExcluded')) shopFields.shopExcluded = ITEM_FIELD_DEFAULTS.shopExcluded;
    if (!Object.hasOwn(rec, 'shopExcludedBy')) shopFields.shopExcludedBy = ITEM_FIELD_DEFAULTS.shopExcludedBy;
    if (Object.keys(shopFields).length) {
      changes.push(id + ': +' + Object.keys(shopFields).join('/') + '（记录形状缺省）');
      rec = withFields(rec, shopFields, FIELD_ANCHORS.shopFields);
    }
    if (!Object.hasOwn(rec, 'rangeGrid')) {
      changes.push(id + ': +rangeGrid（[[0, 0]]，装备不用法术范围）');
      rec = withFields(rec, { rangeGrid: ITEM_FIELD_DEFAULTS.rangeGrid.map((pair) => pair.slice()) }, FIELD_ANCHORS.rangeGrid);
    }
    next[id] = rec;
  }
  return { items: next, changes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const source = process.argv.slice(2).find((arg) => !arg.startsWith('--')) || DEFAULT_SOURCE;
  const file = path.join(ROOT, VERSION_DIR, 'items.json');
  const items = JSON.parse(fs.readFileSync(file, 'utf8'));
  const official = decodeOfficialItemTable(fs.readFileSync(source));
  const { items: next, changes } = applyItemFieldRepairs(items, official);
  if (!changes.length) {
    console.log('third-season item fields already match the official decode (' + Object.keys(items).length + ' records)');
    process.exit(0);
  }
  for (const change of changes) console.log((check ? 'would fix ' : 'fix ') + change);
  console.log((check ? 'would update ' : 'updated ') + changes.length + ' field(s)');
  if (check) process.exit(1);
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  console.log('run node tools/versions/snapshot.mjs save act3autochess@V3_1 afterwards');
}
