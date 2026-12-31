// test/content/third-item-prices.test.js — 第三期装备在「对局里」的售价（调度中心标价）是官方 purchasePrice。
//
// 官方真值：本地客户端 79.2.0 的 activity_table FlatBuffers 道具记录字段 4 = purchasePrice
// （普通品质 1…6、进阶品质恒为 5；二期 61 件同 trap 装备的解码值与官方 purchasePrice 逐件相同，据此定字段）。
// 工具：tools/repair-third-item-fields.mjs 把它写回 data/versions/act3autochess-v3_1/items.json 的 price；
// 对局里 server/match/gamedata.js itemPrice() 就是读这个字段（整备期 item 栏的价格）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { GameData } from '../../server/match/gamedata.js';

const QUIET = { info() {}, warn() {}, error() {} };
const data = getVersionData('act3autochess@V3_1', { log: QUIET });

/** 官方 purchasePrice（第三期 116 件：普通 70 + 进阶 46）。 */
const OFFICIAL_PRICE = {
  chess_item_3_03_e_a: 2,chess_item_1_01_e_a: 1,chess_item_4_05_e_a: 2,chess_item_3_08_e_a: 2,
  chess_item_3_09_e_a: 2,chess_item_2_03_e_a: 2,chess_item_3_06_e_a: 2,chess_item_1_02_e_a: 1,
  chess_item_3_07_e_a: 1,chess_item_3_05_e_a: 2,chess_item_2_04_e_a: 2,chess_item_3_04_e_a: 2,
  chess_item_4_02_e_a: 1,chess_item_4_03_e_a: 1,chess_item_2_01_e_a: 1,chess_item_4_07_e_a: 2,
  chess_item_4_10_e_a: 2,chess_item_3_02_e_a: 2,chess_item_3_10_e_a: 1,chess_item_1_03_e_a: 1,
  chess_item_5_01_e_a: 3,chess_item_4_08_e_a: 2,chess_item_5_03_e_a: 4,chess_item_6_02_e_a: 4,
  chess_item_5_04_e_a: 5,chess_item_6_03_e_a: 3,chess_item_4_01_e_a: 4,chess_item_5_02_e_a: 3,
  chess_item_2_05_e_a: 3,chess_item_2_07_e_a: 1,chess_item_2_06_e_a: 2,chess_item_2_02_e_a: 2,
  chess_item_6_01_e_a: 3,chess_item_5_05_e_a: 3,chess_item_4_04_e_a: 2,chess_item_3_01_e_a: 2,
  chess_item_3_11_e_a: 3,chess_item_1_04_e_a: 1,chess_item_1_05_e_a: 1,chess_item_3_03_e_b: 5,
  chess_item_1_01_e_b: 5,chess_item_4_05_e_b: 5,chess_item_3_08_e_b: 5,chess_item_3_09_e_b: 5,
  chess_item_2_03_e_b: 5,chess_item_3_06_e_b: 5,chess_item_1_02_e_b: 5,chess_item_3_07_e_b: 5,
  chess_item_3_05_e_b: 5,chess_item_2_04_e_b: 5,chess_item_3_04_e_b: 5,chess_item_4_02_e_b: 5,
  chess_item_4_03_e_b: 5,chess_item_2_01_e_b: 5,chess_item_4_07_e_b: 5,chess_item_4_10_e_b: 5,
  chess_item_3_02_e_b: 5,chess_item_3_10_e_b: 5,chess_item_1_03_e_b: 5,chess_item_5_01_e_b: 5,
  chess_item_4_08_e_b: 5,chess_item_5_04_e_b: 5,chess_item_2_05_e_b: 5,chess_item_2_07_e_b: 5,
  chess_item_2_06_e_b: 5,chess_item_2_02_e_b: 5,chess_item_4_04_e_b: 5,chess_item_3_01_e_b: 5,
  chess_item_3_11_e_b: 5,chess_item_1_04_e_b: 5,chess_item_1_05_e_b: 5,chess_item_1_06_e_a: 1,
  chess_item_1_07_e_a: 1,chess_item_2_08_e_a: 2,chess_item_2_09_e_a: 2,chess_item_2_10_e_a: 2,
  chess_item_3_12_e_a: 2,chess_item_3_13_e_a: 2,chess_item_3_14_e_a: 2,chess_item_3_15_e_a: 2,
  chess_item_4_09_e_a: 2,chess_item_4_11_e_a: 2,chess_item_4_15_e_a: 2,chess_item_5_06_e_a: 3,
  chess_item_5_07_e_a: 2,chess_item_5_08_e_a: 2,chess_item_5_09_e_a: 3,chess_item_5_10_e_a: 2,
  chess_item_4_12_e_a: 2,chess_item_5_12_e_a: 3,chess_item_6_05_e_a: 6,chess_item_3_16_e_a: 2,
  chess_item_5_11_e_a: 3,chess_item_6_06_e_a: 6,chess_item_6_07_e_a: 3,chess_item_4_13_e_a: 2,
  chess_item_6_08_e_a: 6,chess_item_4_14_e_a: 2,chess_item_6_09_e_a: 3,chess_item_6_10_e_a: 6,
  chess_item_6_11_e_a: 3,chess_item_6_12_e_a: 6,chess_item_1_06_e_b: 5,chess_item_1_07_e_b: 5,
  chess_item_2_08_e_b: 5,chess_item_2_09_e_b: 5,chess_item_2_10_e_b: 5,chess_item_3_12_e_b: 5,
  chess_item_3_13_e_b: 5,chess_item_3_14_e_b: 5,chess_item_4_09_e_b: 5,chess_item_4_11_e_b: 5,
  chess_item_4_15_e_b: 5,chess_item_5_07_e_b: 5,chess_item_5_08_e_b: 5,chess_item_5_10_e_b: 5,
};

test('every third-season item carries the official purchasePrice', () => {
  assert.equal(Object.keys(data.items).length, Object.keys(OFFICIAL_PRICE).length);
  const wrong = [];
  for (const [id, price] of Object.entries(OFFICIAL_PRICE)) {
    const record = data.items[id];
    assert.ok(record, id);
    if (record.price !== price) wrong.push(id + ': ' + record.price + ' ≠ ' + price);
  }
  assert.deepEqual(wrong, [], wrong.length + ' 件装备售价与官方 purchasePrice 不同');
});

test('golden (进阶品质) items are priced 5 and no price leaves 1…6', () => {
  for (const [id, record] of Object.entries(data.items)) {
    assert.ok(Number.isInteger(record.price) && record.price >= 1 && record.price <= 6, id + ': price ' + record.price);
    if (record.isGolden) assert.equal(record.price, 5, id + ': golden price');
  }
});

test('the shop charges itemPrice(id) — the number the equipment card shows', () => {
  const gd = new GameData(data, 'mode_multi_normal');
  for (const id of ['chess_item_1_01_e_a', 'chess_item_2_05_e_a', 'chess_item_5_04_e_a', 'chess_item_6_12_e_a', 'chess_item_6_06_e_a']) {
    assert.equal(gd.itemPrice(id), OFFICIAL_PRICE[id], id + ': itemPrice');
  }
  // 一件 6 费新装备与一件 1 费基础装备的价格差就是在对局里的购买差价
  assert.equal(gd.itemPrice('chess_item_6_12_e_a') - gd.itemPrice('chess_item_1_01_e_a'), 5);
});
