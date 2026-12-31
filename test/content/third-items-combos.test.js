// test/content/third-items-combos.test.js — 第三期装备的组合关系是数据，不是代码常量；组合产物不出售。
//
// 官方真值：本地客户端 79.2.0 的 activity_table FlatBuffers 道具记录字段 13 = comboPartner、字段 14 = comboResult
// （10 条组件各带一条，5 件产物只被指向、自身没有获取来源）。工具：tools/repair-third-items-combos.mjs 写入
// comboPartner/comboResult 并给产物写 shopExcluded/shopExcludedBy；tools/repair-third-item-fields.mjs 回填
// identifier / desc / hideInShop / shopExcluded / shopExcludedBy / rangeGrid。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { GameData } from '../../server/match/gamedata.js';
import { DataSource, isShopItem } from '../../server/sim/simdata.js';
import { registerMeta as registerGarrisonMeta } from '../../server/sim/content/garrisons.js';
import { SharedPool, createPoolGroups } from '../../server/match/pool.js';
import { createRng } from '../../server/sim/rng.js';
import { equipmentRecipe } from '../../shared/equipSlots.js';
import { MetaRegistry } from '../../server/match/effectsMeta.js';
import { registerBuiltins } from '../../server/match/builtinMeta.js';
import { makeMatch, give, giveItem } from '../match/harness.js';
import { acquireCarrier } from '../helpers/carrier.mjs';
import { setGameData } from '../../server/sim/content/support/index.js';
import { enemyRec, makeBattle } from '../helpers/battleHarness.js';
import { fxSpec } from '../../public/js/render/fx/kinds.js';

const QUIET = { info() {}, warn() {}, error() {} };
const data = getVersionData('act3autochess@V3_1', { log: QUIET });
const byEffect = (effect) => Object.values(data.items).find((item) => item.effectId === effect && !item.isGolden);

for (const version of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
  test(`${version}: both burning hammers and the ultimate hammer fill the burn gauge and trigger its FX`, t => {
    const roster = getVersionData(version);
    setGameData(roster);
    t.after(() => setGameData(null));
    const hammer = Object.values(roster.items).find(item => item.effectId === 'eff_acarm042');
    const ultimate = Object.values(roster.items).find(item => item.effectId === 'eff_acarm155');
    const source = new DataSource({ ...roster, enemies: { dummy: enemyRec({ key: 'dummy', hp: 50000, speed: 0 }) } }, null);
    for (const item of [hammer.id, hammer.upgradeChessId, ultimate.id]) {
      const h = makeBattle({ data: source, units: [
        { uid: 1, chessId: 'chess_char_1_01_a', row: 10, col: 4, items: [item] },
        { uid: 2, chessId: 'chess_char_1_10_a', row: 10, col: 5, items: [hammer.id] },
      ] });
      h.step();
      const u = h.unit(1), target = h.spawn('dummy', { pos: [10, 9] });
      h.b.dealDamage({ source: u, target, amount: 100, type: 'phys' });
      assert.equal(target.elem.burn, 0);
      h.b.dealDamage({ source: u, target, amount: 1000, type: 'arts' });
      assert.ok(Math.abs(target.elem.burn - 100) < 0.001, item);
      const hp = target.hp;
      h.b.dealDamage({ source: u, target, amount: target.gaugeMax * 10, type: 'arts' });
      assert.ok(target.hasBuff('burnBurst'), item);
      assert.ok(h.hooksOf('elementBurst').some(event => event.source === u && event.target === target && event.element === 'burn'));
      assert.ok(hp - target.hp > target.gaugeMax * 10);
      const burst = h.eventsOf('fx').find(event => event[1] === 'burst' && event[4].id === target.id);
      assert.equal(fxSpec(burst[1], burst[4]).c, 0xff7a33);
      assert.deepEqual(h.b.errors, []);
    }
  });
}

/** 官方字段 13/14 解出的五组（效果编号 → 组件 / 产物）。 */
const OFFICIAL = [
  { components: ['eff_acarm117', 'eff_acarm118'], result: 'eff_acarm156', names: ['天马之枪', '天马之盔', '天马之耀'] },
  { components: ['eff_acarm144', 'eff_acarm143'], result: 'eff_acarm145', names: ['驱逐者警棍', '驱逐者瓦斯', '驱逐者防暴装备'] },
  { components: ['eff_acarm146', 'eff_acarm147'], result: 'eff_acarm148', names: ['不退者之盾', '不退者力场', '不退者卫护系统'] },
  { components: ['eff_acarm149', 'eff_acarm150'], result: 'eff_acarm151', names: ['动能加速器', '动能单手弩', '动能轰击弩'] },
  { components: ['eff_acarm152', 'eff_acarm153'], result: 'eff_acarm154', names: ['汲取者之喙', '汲取者之心', '汲取者之镰'] },
];

test('items.json carries the official combination links (client fields 13/14) of the five pairs', () => {
  for (const { components, result, names } of OFFICIAL) {
    const [first, second] = components.map(byEffect);
    const product = byEffect(result);
    assert.ok(first && second && product, result);
    assert.deepEqual([first.name, second.name, product.name], names);
    assert.equal(first.comboPartner, second.id, first.id);
    assert.equal(first.comboResult, product.id, first.id);
    assert.equal(second.comboPartner, first.id, second.id);
    assert.equal(second.comboResult, product.id, second.id);
    assert.equal(product.comboPartner, undefined, product.id + ' is not a component');
    assert.equal(product.comboResult, undefined, product.id + ' has no forward link');
  }
  const components = Object.values(data.items).filter((item) => !item.isGolden && item.comboResult);
  assert.equal(components.length, 10, 'ten components carry the links');
  assert.deepEqual([...new Set(components.map((item) => item.comboResult))].sort(),
    OFFICIAL.map(({ result }) => byEffect(result).id).sort(), 'five results');
});

test('equipmentRecipe resolves the pair from the records\' own links, not from the compatibility table', () => {
  // 编号 901… 不在兜底表里：只有记录自带的 comboPartner/comboResult 能解出这个组合。
  const product = { id: 'chess_item_9_03_e_a', effectId: 'eff_acarm903', season3: true };
  const first = { id: 'chess_item_9_01_e_a', effectId: 'eff_acarm901', season3: true, comboPartner: 'chess_item_9_02_e_a', comboResult: 'chess_item_9_03_e_a' };
  const second = { id: 'chess_item_9_02_e_a', effectId: 'eff_acarm902', season3: true, comboPartner: 'chess_item_9_01_e_a', comboResult: 'chess_item_9_03_e_a' };
  const items = { [first.id]: first, [second.id]: second, [product.id]: product };
  const getItem = (id) => items[id];
  const forward = equipmentRecipe([{ id: first.id }], { id: second.id }, getItem);
  assert.deepEqual(forward, { partnerIndex: 0, resultEffect: 'eff_acarm903' });
  assert.deepEqual(equipmentRecipe([{ id: second.id }], first, getItem), { partnerIndex: 0, resultEffect: 'eff_acarm903' }, 'either order');
  assert.equal(equipmentRecipe([], { id: second.id }, getItem), null, 'the partner must actually be worn');
  assert.equal(equipmentRecipe([{ id: product.id }], { id: first.id }, getItem), null, 'a product is not a component');
  assert.equal(equipmentRecipe([{ id: first.id }], { ...second, season3: false }, getItem), null, 'never outside the third season');
});

test('without links (data from before the import) the compatibility table still combines the official pairs', () => {
  // 兜底表（shared/equipSlots.js LEGACY_RECIPES）只在记录没有组合字段时使用：模拟旧数据里被剥掉链接的官方记录。
  for (const { components, result } of OFFICIAL) {
    const [first, second] = components.map(byEffect);
    const product = byEffect(result);
    const legacy = (item) => { const copy = { ...item }; delete copy.comboPartner; delete copy.comboResult; return copy; };
    const items = { [first.id]: legacy(first), [second.id]: legacy(second), [product.id]: legacy(product) };
    const getItem = (id) => items[id];
    assert.deepEqual(equipmentRecipe([{ id: first.id }], { id: second.id }, getItem),
      { partnerIndex: 0, resultEffect: result }, result);
  }
});

test('a combination result is never sold: shopExcluded with its source, absent from every shop draw', () => {
  const gd = new GameData(data, 'mode_multi_normal');
  const listed = new Set(Object.values(gd.shopItemsByTier).flat());
  const pool = new SharedPool(gd);
  const rng = createRng(11);
  const results = new Set();
  for (const { components, result, names } of OFFICIAL) {
    const product = byEffect(result);
    results.add(product.id);
    assert.equal(isShopItem(product), false, product.name + ' is a combination result, not a shop item');
    assert.equal(product.hideInShop, false, product.name + ': the official table does not hide it');
    assert.equal(product.shopExcluded, true, product.name + ' marked');
    assert.equal(product.shopExcludedBy, '组合：' + names[0] + ' + ' + names[1]);
    assert.ok(!listed.has(product.id), product.name + ' is not in shopItemsByTier');
    for (let i = 0; i < 200; i++) assert.notEqual(pool.rollItem(rng, 6), product.id, product.name + ' never fills the item slot');
    for (const effect of components) assert.equal(isShopItem(byEffect(effect)), true, effect + ' (component) is sold');
  }
  // 不变量：商店池里没有任何组合产物（6 阶池 11 → 6，见 _qa/round2/items/probe-meta-combine.mjs）。
  for (const [tier, ids] of Object.entries(gd.shopItemsByTier)) {
    for (const id of ids) assert.ok(!results.has(id), 'tier ' + tier + ' shop pool holds ' + id);
  }
});

function thirdPrep(t) {
  const registry = new MetaRegistry();
  registerBuiltins(registry, data);
  const h = makeMatch({ data, registry, humans: 1, seed: 7, fake: true }).start();
  t.after(() => h.m.dispose());
  h.m.enterBandDraft();
  assert.deepEqual(h.m.handle('p_0', { t: 'g.band', bandId: 'band_amiya' }), { ok: true });
  assert.deepEqual(h.m.handle('p_0', { t: 'g.allianceDiyReady' }), { ok: true });
  h.runToPhase('PREP');
  h.ps('p_0').funds = 1000;
  return h;
}

function buyItem(m, ps, id) {
  const slot = ps.shop.layout.chess;
  ps.shop.slots[slot] = { kind: 'item', id, basePrice: ps.gd.itemPrice(id), frozen: false, sold: false };
  assert.deepEqual(m.handle(ps.playerId, { t: 'g.buy', slot }), { ok: true }, id);
  assert.equal(ps.shop.slots[slot].sold, true);
}

test('third-season versions use the measured equipment caps in solo and in one shared multiplayer stock', () => {
  const defaults = [0, 4, 6, 7, 8, 7, 3];
  const exceptions = {
    简易通讯机: 5, 蜂鸣器: 6, 动能单手弩: 6, 汲取者之喙: 6, 驱逐者警棍: 6, 寻呼模块: 7,
  };
  for (const version of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
    const versionData = getVersionData(version, { log: QUIET });
    for (const seats of [1, 5, 9]) {
      const gd = new GameData(versionData, seats === 1 ? 'mode_single_funny' : 'mode_multi_normal');
      const players = Array.from({ length: seats }, (_, seat) => ({ seat, playerId: `p${seat}` }));
      const groups = createPoolGroups(gd, players);
      for (const { itemPool } of groups) {
        assert.equal(itemPool, groups[0].itemPool, 'every group shares the same equipment stock');
        for (const item of Object.values(versionData.items).filter(isShopItem)) {
          assert.equal(itemPool.cap(item.id), exceptions[item.name] ?? defaults[item.tier], item.name);
        }
        assert.equal(itemPool.cap('chess_item_4_05_e_a'), 8, 'a pool-only hammer follows its tier');
        assert.equal(itemPool.cap('chess_item_6_05_e_a'), null, 'the recipe output has no component stock');
      }
    }
  }
});

test('third-season a fixed trait gift is free even at cap, and a pending shop offer remains subject to the cap', t => {
  const h = thirdPrep(t), ps = h.ps('p_0'), m = h.m;
  registerGarrisonMeta(m.registry);
  const trait = data.garrisons.garrison_52_a;
  const id = trait.bbStr.chess;
  const ownerId = Object.values(data.chess).find(c => !c.isGolden && c.garrisonIds?.includes(trait.garrisonId)).chessId;
  const owner = give(m, ps, ownerId);
  const stock = m.itemPoolFor(ps);
  for (let n = 0; n < stock.cap(id); n += 2) assert.ok(ps.acquireItem(data.items[id].goldenId));
  assert.equal(stock.left(id), 0);
  assert.equal(ps.acquireItem(id, { displayed: true }), null);
  const slot = ps.shop.layout.chess;
  ps.shop.slots[slot] = { kind: 'item', id, basePrice: ps.gd.itemPrice(id), sold: false };
  const funds = ps.funds;
  assert.equal(m.handle(ps.playerId, { t: 'g.buy', slot }).error, 'SOLD_OUT');
  assert.equal(ps.funds, funds);
  assert.equal(m.dispatcher.triggerGarrisons(ps, owner, 'SERVER_GAIN'), 1);
  const gift = [...ps.hand, ...ps.temp].find(p => p?.id === id && p.itemPoolCopies === 0);
  assert.ok(gift, 'the trait still grants an item after the pool runs out');
  assert.equal(stock.held(id), stock.cap(id));
  assert.equal(stock.pick(() => 0, [id]), null, 'a random draw cannot take an exhausted item');
});

test('buying both components of each official pair automatically produces the result in the bench', t => {
  const h = thirdPrep(t), ps = h.ps('p_0'), m = h.m;
  for (const { components, result } of OFFICIAL) {
    const ids = components.map(effect => byEffect(effect).id);
    for (const order of [ids, ids.slice().reverse()]) {
      for (const id of order) buyItem(m, ps, id);
      const out = ps.hand.find(piece => piece?.id === byEffect(result).id);
      assert.ok(out, result);
      assert.ok(!ps.hand.some(piece => ids.includes(piece?.id)));
      assert.deepEqual(m.handle(ps.playerId, { t: 'g.destroy', uid: out.uid }), { ok: true });
    }
  }
  assert.equal(ps.stats.itemMerges, OFFICIAL.length * 2);
});

test('two identical purchases produce one elite item for every upgradeable third-season equipment', t => {
  const h = thirdPrep(t), ps = h.ps('p_0'), m = h.m;
  const upgradeable = Object.values(data.items).filter(item => item.mergeable && item.itemType === 'EQUIP');
  for (const { id, goldenId } of upgradeable) {
    buyItem(m, ps, id);
    const first = ps.hand.find(piece => piece?.id === id);
    assert.ok(first, id);
    buyItem(m, ps, id);
    assert.ok(!ps.find(first.uid), id);
    const out = ps.privateView().hand.find(piece => piece?.id === goldenId);
    assert.equal(out?.golden, true, id);
    assert.equal(m.itemPoolFor(ps).held(id), 0, 'merging frees both original stock reservations');
    assert.deepEqual(m.handle(ps.playerId, { t: 'g.destroy', uid: out.uid }), { ok: true });
  }
  assert.equal(ps.stats.itemMerges, upgradeable.length);
});

test('an equipped partner combines on purchase and a deferred component waits for prep start', t => {
  const h = thirdPrep(t), ps = h.ps('p_0'), m = h.m;
  const [first, second] = OFFICIAL[0].components.map(effect => byEffect(effect).id);
  const product = byEffect(OFFICIAL[0].result).id;
  const carrier = acquireCarrier(ps, data.chess);
  for (const deferred of [false, true]) {
    buyItem(m, ps, first);
    const worn = ps.hand.find(piece => piece?.id === first);
    assert.deepEqual(ps.equip(worn.uid, carrier.uid), { ok: true });
    if (deferred) {
      const piece = ps.acquireItem(second, { deferMerge: true });
      assert.equal(piece.id, second);
      ps.checkItemMerges();
      assert.equal(carrier.items[0]?.uid, worn.uid);
      m.enterPrep();
    } else {
      buyItem(m, ps, second);
    }
    assert.ok(!ps.find(worn.uid));
    const out = ps.hand.find(piece => piece?.id === product);
    assert.ok(out);
    assert.deepEqual(m.handle(ps.playerId, { t: 'g.destroy', uid: out.uid }), { ok: true });
  }
});

test('components already owned before the acquisition rule still combine when equipped on the same carrier', (t) => {
  for (const { components, result } of OFFICIAL) {
    const h = thirdPrep(t);
    const ps = h.ps('p_0');
    const carrier = acquireCarrier(ps, data.chess);
    for (const effect of components) {
      assert.deepEqual(ps.equip(giveItem(h.m, ps, byEffect(effect).id).uid, carrier.uid), { ok: true }, effect);
    }
    assert.deepEqual(carrier.items.map((piece) => ps.gd.item(piece.id).effectId), [result], components.join('+'));
  }
});

test('the third-season item records carry the full field shape and the official identifier / desc', () => {
  // 官方字段 1 的整数（其余 79 条本轮已与官方一致，这里点名曾经误读的几条）。
  const OFFICIAL_IDENTIFIERS = {
    chess_item_3_03_e_a: 310,
    chess_item_4_05_e_a: 312,
    chess_item_6_01_e_a: 342,
    chess_item_6_12_e_a: 411,
    chess_item_2_09_e_a: 384,
  };
  for (const record of Object.values(data.items)) {
    assert.equal(typeof record.hideInShop, 'boolean', record.id + ' hideInShop');
    assert.equal(typeof record.shopExcluded, 'boolean', record.id + ' shopExcluded');
    assert.ok(record.shopExcludedBy === null || typeof record.shopExcludedBy === 'string', record.id + ' shopExcludedBy');
    assert.ok(Array.isArray(record.rangeGrid) && record.rangeGrid.length > 0, record.id + ' rangeGrid');
    assert.ok(Number.isInteger(record.identifier), record.id + ' identifier ' + JSON.stringify(record.identifier));
    assert.ok(!/<[^>]*>/.test(record.desc), record.id + ' desc keeps a rich-text tag: ' + record.desc);
  }
  for (const [id, identifier] of Object.entries(OFFICIAL_IDENTIFIERS)) assert.equal(data.items[id].identifier, identifier, id);
});

test('the two repair tools are idempotent: an official table built from the data applies no change', async () => {
  // 工具从官方 FlatBuffers 读出这些值；这里用「数据自己声明的官方值」回放一遍，第二次应用必须 0 变化（幂等）。
  const { applyItemFieldRepairs } = await import('../../tools/repair-third-item-fields.mjs');
  const { applyItemCombos } = await import('../../tools/repair-third-items-combos.mjs');
  const records = Object.values(data.items);
  const official = {
    items: Object.fromEntries(records.map((record) => [record.id, {
      id: record.id, identifier: record.identifier, effectId: record.effectId,
      comboPartner: record.comboPartner ?? null, comboResult: record.comboResult ?? null,
    }])),
    descriptions: Object.fromEntries(records.map((record) => [record.effectId, { descRaw: record.descRaw }])),
  };
  assert.deepEqual(applyItemFieldRepairs(data.items, official).changes, []);
  assert.deepEqual(applyItemCombos(data.items, official).changes, []);
});

test('the 天马 pair carries only its official blackboard; the combination effect lives on 天马之耀', () => {
  // 三期组件的官方黑板只有 attr_common（攻击/生命加成）：二期那种「与另一件同时持有则生效」的黑板键在三期记录上
  // 不存在，所以 server/sim/content/items/battle.js 里读 act2autochess_equip_acarm117/118 的两段分支在三期是死代码；
  // 组合效果由产物 6_12（act3autochess_equip_acarm156_global_buff，8%/s 回复 + 攻击力 30% 真实伤害）承担。
  for (const effect of ['eff_acarm117', 'eff_acarm118']) {
    const record = byEffect(effect);
    assert.deepEqual(record.buffs.map((buff) => buff.bbStr?.key), ['attr_common_global_buff'], record.name);
    assert.ok(!record.buffs.some((buff) => /^act2autochess_/.test(buff.bbStr?.key || '')), record.name + ' keeps no phase-two key');
  }
  const rune = byEffect('eff_acarm156').buffs.find((buff) => (buff.bbStr?.key || '').startsWith('act3autochess_equip_acarm156'));
  assert.ok(rune, '天马之耀 carries the official rune blackboard');
  assert.ok(Math.abs(rune.bb.atk_scale - 0.3) < 1e-6);
  assert.ok(Math.abs(rune.bb.hp_recovery_per_sec_by_max_hp_ratio - 0.08) < 1e-6);
});
