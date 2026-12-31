// 第三期（act3autochess@V3_1）策略的官方黑板 key 回归：server/sim/content/bands/meta.js 的 K.<key> 实现。
// 每条都做对照（有策略 vs 无策略），并断言说明里的可观测行为真的发生。数值全部来自第三期 bands.json 的黑板。
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { createRegistry } from '../../server/match/effectsMeta.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { makeMatch, give, giveItem } from '../match/harness.js';
import * as bandsContent from '../../server/sim/content/bands.js';
import { PHASE } from '../../shared/constants.js';

const QUIET = { warn() {}, error() {}, info() {} };
const DATA = getVersionData('act3autochess@V3_1', { log: QUIET });
// registerMeta() walks gameData().bands, so the season's data must be the sim's view before it runs.
setGameData(DATA);
const REG = createRegistry({ log: QUIET });
bandsContent.registerMeta(REG);
beforeEach(() => setGameData(DATA));
after(() => setGameData(null));
const OK = { ok: true };

/** 同盟 NORMAL 局，R1 进入 PREP，p_0 真正选中 bandId；清空初始棋子/手牌，给足资金。 */
function prep(bandId, { seed = 21, round = 1, funds = 100 } = {}) {
  // Fixed-operator tests need those operators present in the pool from the start.
  const config = { ...DATA.config, bans: { ...DATA.config.bans, NORMAL: { core: 0, addon: 0 } } };
  const h = makeMatch({ data: { ...DATA, config }, mode: 'coop', difficulty: 'NORMAL', humans: 1, fake: true, seed, registry: REG }).start();
  const m = h.m;
  m.handle('p_0', { t: 'g.infoReady', setupRevision: 0 });
  h.runToPhase(PHASE.BAND_DRAFT);
  assert.deepEqual(m.handle('p_0', { t: 'g.band', bandId }), OK, bandId + ' 应能被选到');
  m.handle('p_0', { t: 'g.allianceDiyReady' });
  h.runToPhase(PHASE.PREP, round);
  const ps = h.ps('p_0');
  assert.equal(ps.bandId, bandId);
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean), ...ps.temp.filter(Boolean)]) if (p && p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null); ps.offers.length = 0;
  ps.pendingFunds = 0; ps.counters = {};
  ps.funds = funds;
  ps.recompute();
  return { h, m, ps };
}
const slotOf = (id) => ({ kind: 'chess', id, basePrice: DATA.chess[id].tier === 1 ? 2 : 3, frozen: false, sold: false });
const itemCount = (ps) => [...ps.hand, ...ps.temp].filter((p) => p && p.kind === 'item').length;
const bondChess = (bond, maxTier = 2) => Object.values(DATA.chess)
  .filter((c) => c.visible && !c.isGolden && c.tier <= maxTier && Array.isArray(c.bonds) && c.bonds.includes(bond))
  .map((c) => c.chessId).sort();
const anyChess = (avoid, maxTier = 2) => Object.values(DATA.chess)
  .filter((c) => c.visible && !c.isGolden && c.tier <= maxTier && !(c.bonds || []).includes(avoid)).map((c) => c.chessId).sort();

test('band_smith 全力熔铸: 第3回合休整期开始时获得 1 件装备（第1回合没有；无策略也没有）', () => {
  const { m, ps } = prep('band_smith');
  m.round = 1; m.dispatch(ps, 'onPrepStart', { round: 1 });
  assert.equal(itemCount(ps), 0, 'R1 不发');
  m.round = 3; m.dispatch(ps, 'onPrepStart', { round: 3 });
  assert.equal(itemCount(ps), 1, 'R3 发 1 件');
  const ctrl = prep('band_amiya');
  ctrl.m.round = 3; ctrl.m.dispatch(ctrl.ps, 'onPrepStart', { round: 3 });
  assert.equal(itemCount(ctrl.ps), 0, '对照：阿米娅不发装备');
});

test('band_kjerag 雪域礼赠: 每回合首次购买【谢拉格】干员消耗 1 资金，第二次恢复原价，换回合重置', () => {
  const kj = bondChess('kjeragShip', 3);
  assert.ok(kj.length >= 2, '池里有谢拉格干员');
  const other = anyChess('kjeragShip', 2)[0];
  const { m, ps } = prep('band_kjerag');
  ps.shop.slots = [slotOf(kj[0]), slotOf(other), slotOf(kj[1])];
  assert.equal(ps.priceOf(ps.shop.slots[0]), 1, '首名谢拉格 1 资金');
  assert.equal(ps.priceOf(ps.shop.slots[1]), DATA.chess[other].tier === 1 ? 2 : 3, '非谢拉格原价');
  const f0 = ps.funds;
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 2 }), OK);
  assert.equal(f0 - ps.funds, 1, '真的只花 1');
  assert.equal(ps.priceOf(ps.shop.slots[0]), DATA.chess[kj[0]].tier === 1 ? 2 : 3, '本回合第二名恢复原价');
  const ctrl = prep('band_amiya');
  ctrl.ps.shop.slots = [slotOf(kj[0]), slotOf(other), slotOf(kj[1])];
  assert.equal(ctrl.ps.priceOf(ctrl.ps.shop.slots[0]), DATA.chess[kj[0]].tier === 1 ? 2 : 3, '对照：没有折扣');
});

test('band_mlynar 业务指标: 每买 1 名【卡西米尔】干员下回合 +1 资金，每回合至多 3', () => {
  const kz = bondChess('kazimierzShip', 3);
  assert.ok(kz.length >= 1);
  const { m, ps } = prep('band_mlynar');
  const buy = () => { ps.shop.slots[0] = slotOf(kz[0]); ps.shop.slots[0].sold = false; return m.handle('p_0', { t: 'g.buy', slot: 0 }); };
  buy();
  assert.equal(ps.pendingFunds, 1, '买 1 名 → 下回合 +1');
  buy(); buy(); buy();
  assert.equal(ps.pendingFunds, 3, '每回合至多 3');
  const ctrl = prep('band_amiya');
  ctrl.ps.shop.slots[0] = slotOf(kz[0]);
  ctrl.m.handle('p_0', { t: 'g.buy', slot: 0 });
  assert.equal(ctrl.ps.pendingFunds, 0, '对照：不加资金');
});

test('band_substitute 替身娃娃: 每回合首次出售普通干员改为与调度中心随机 1 名交换且不出资金', () => {
  const { m, ps } = prep('band_substitute');
  const shopId = anyChess('yanShip', 2)[0];
  ps.shop.slots = [slotOf(shopId), slotOf(shopId), slotOf(shopId)];
  const sold = give(m, ps, anyChess('yanShip', 2)[1], 'board', [10, 3]);
  const f0 = ps.funds;
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: sold.uid }), OK);
  assert.equal(ps.funds, f0, '交换不产生资金');
  assert.ok([...ps.hand, ...ps.temp].some((p) => p && p.kind === 'chess' && p.id === shopId), '获得商店里那名干员');
  assert.ok(ps.shop.slots.some((s) => s && s.kind === 'chess' && s.id === sold.id), '售出的干员进了商店格');
  const second = give(m, ps, anyChess('yanShip', 2)[2], 'board', [10, 4]);
  const f1 = ps.funds;
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: second.uid }), OK);
  assert.ok(ps.funds > f1, '本回合第二次出售走正常卖价');
});

test('band_pepe 博学多通: 调度中心升到 2 级后，下一次刷新优先出现【萨尔贡】干员（只生效一次）', () => {
  const sar = bondChess('sargonShip', 2);
  assert.ok(sar.length >= 1);
  const { m, ps } = prep('band_pepe');
  assert.equal(ps.shop.level, 1);
  assert.deepEqual(m.handle('p_0', { t: 'g.levelUp' }), OK);
  assert.equal(ps.shop.level, 2);
  assert.equal(ps.counters['band:band_pepe:special'], 1, '升到 2 级武装一次特殊刷新');
  assert.deepEqual(m.handle('p_0', { t: 'g.refresh' }), OK);
  assert.equal(ps.counters['band:band_pepe:special'], 0, '刷新后消耗');
  const chessSlots = ps.shop.slots.filter((s) => s && s.kind === 'chess' && !s.sold);
  assert.ok(chessSlots.every((s) => DATA.chess[s.id].bonds.includes('sargonShip')), '全部格位优先萨尔贡: ' + chessSlots.map((s) => s.id).join(','));
  assert.deepEqual(m.handle('p_0', { t: 'g.refresh' }), OK);
  assert.equal(ps.counters['band:band_pepe:special'], 0, '不会无限特殊刷新');
});

test('band_victoria 自发制造: 每买 3 名【维多利亚】干员获得 1 件随机装备', () => {
  const vi = bondChess('victoriaShip', 3);
  assert.ok(vi.length >= 1);
  const { m, ps } = prep('band_victoria');
  const buy = () => { ps.shop.slots[0] = slotOf(vi[0]); return m.handle('p_0', { t: 'g.buy', slot: 0 }); };
  buy(); buy();
  assert.equal(itemCount(ps), 0, '买 2 名还不发');
  buy();
  assert.equal(itemCount(ps), 1, '第 3 名 → 1 件装备');
  const ctrl = prep('band_amiya');
  for (let k = 0; k < 3; k++) { ctrl.ps.shop.slots[0] = slotOf(vi[0]); ctrl.m.handle('p_0', { t: 'g.buy', slot: 0 }); }
  assert.equal(itemCount(ctrl.ps), 0, '对照：不发装备');
});

test('band_siracusa 量体裁衣: 每回合首次主动刷新后获得 1 资金', () => {
  const { m, ps } = prep('band_siracusa');
  const price = m.gd.refreshPrice;
  const f0 = ps.funds;
  assert.deepEqual(m.handle('p_0', { t: 'g.refresh' }), OK);
  assert.equal(f0 - ps.funds, price - 1, '刷新价 - 1 资金');
  const f1 = ps.funds;
  assert.deepEqual(m.handle('p_0', { t: 'g.refresh' }), OK);
  assert.equal(f1 - ps.funds, price, '本回合第二次刷新没有返钱');
  const ctrl = prep('band_amiya');
  const c0 = ctrl.ps.funds;
  ctrl.m.handle('p_0', { t: 'g.refresh' });
  assert.equal(c0 - ctrl.ps.funds, price, '对照：不返钱');
});

test('band_bonus 二重奏: 每回合首次晋升精锐给 1 次额外晋升奖励；第二次合并没有；换回合重置', () => {
  const { m, ps } = prep('band_bonus');
  const ids = Object.values(DATA.chess).filter((c) => c.visible && !c.isGolden && c.tier === 1 && m.pool.left(c.chessId) >= 3).map((c) => c.chessId).sort();
  assert.ok(ids.length >= 2, '池里有两名三合一素材');
  const mergeOne = (id) => {
    give(m, ps, id, 'hand'); give(m, ps, id, 'hand');
    ps.shop.slots[0] = slotOf(id);
    assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), OK);
  };
  mergeOne(ids[0]);
  assert.equal(ps.offers.length, 2, '普通晋升奖励 + 1 次二重奏');
  mergeOne([...ids].reverse()[0] === ids[0] ? ids[1] : ids[1]);
  assert.equal(ps.offers.length, 3, '本回合第二次合并只有自己那次');
  const ctrl = prep('band_amiya');
  give(ctrl.m, ctrl.ps, ids[0], 'hand'); give(ctrl.m, ctrl.ps, ids[0], 'hand');
  ctrl.ps.shop.slots[0] = slotOf(ids[0]);
  assert.deepEqual(ctrl.m.handle('p_0', { t: 'g.buy', slot: 0 }), OK);
  assert.equal(ctrl.ps.offers.length, 1, '对照：只有普通晋升奖励');
});

test('band_equipment 精巧设计: 每回合首次装备合并进阶，在调度中心出现 3 件装备免费取 1 件', () => {
  const { m, ps } = prep('band_equipment');
  const itemId = 'chess_item_1_02_e_a';
  assert.ok(DATA.items[itemId]);
  giveItem(m, ps, itemId);
  ps.acquireItem(itemId, { source: 'grant' });
  assert.equal(ps.offers.length, 1, '一次装备合并 → 一个免费选择');
  assert.equal(ps.offers[0].slots.length, 3, '出现 3 件装备');
  assert.ok(ps.offers[0].slots.every((s) => s.kind === 'item' && DATA.items[s.id]));
  const ctrl = prep('band_amiya');
  giveItem(ctrl.m, ctrl.ps, itemId); ctrl.ps.acquireItem(itemId, { source: 'grant' });
  assert.equal(ctrl.ps.offers.length, 0, '对照：没有额外装备奖励');
});

test('band_sargon 沙洲梦魇: 获得 3 名【萨尔贡】后升级减免 3 资金，同一调度中心等级只生效一次', () => {
  const sar = bondChess('sargonShip', 6);
  assert.ok(sar.length >= 3, '池里有萨尔贡干员');
  const { m, ps } = prep('band_sargon', { funds: 200 });
  let k = 0;
  const gain = (n) => { for (let i = 0; i < n; i++) ps.acquireChess(sar[k++ % sar.length], { source: 'test' }); };
  gain(2);
  assert.equal(ps.shop.upgradeDiscount, 0, '2 名还不够');
  gain(1);
  assert.equal(ps.shop.upgradeDiscount, 3, '第 3 名 → 减免 3');
  gain(3);
  assert.equal(ps.shop.upgradeDiscount, 3, '同一等级再攒 3 名不叠加');
  const upgradePrice = ps.shop.upgradePrice, f0 = ps.funds;
  assert.deepEqual(m.handle('p_0', { t: 'g.levelUp' }), OK);
  assert.equal(f0 - ps.funds, Math.max(0, upgradePrice - 3), '按减免后的价格付款');
  assert.equal(ps.shop.upgradeDiscount, 0, '升级后减免额清零');
  gain(3);
  assert.equal(ps.shop.upgradeDiscount, 3, '等级变化后允许再次触发');
  const ctrl = prep('band_amiya', { funds: 200 });
  for (let i = 0; i < 3; i++) ctrl.ps.acquireChess(sar[i], { source: 'test' });
  assert.equal(ctrl.ps.shop.upgradeDiscount, 0, '对照：阿米娅没有减免');
});

test('band_takecare 重点监护: 休整期结束时按调度中心等级加层（1 级 +1 / 3 级 +2 / 5 级 +3，每个不同等阶 1 名）', () => {
  // 只带 1 个盟约的干员：每个不同等阶的「1 名随机干员」因此只加 1 个盟约，总层数可确定
  const oneBond = (tier) => Object.values(DATA.chess).filter((c) => c.visible && !c.isGolden && c.tier === tier && (c.bonds || []).length === 1)[0];
  const t1 = oneBond(1);
  const t2 = oneBond(2);
  // 5 级 = 「重点监护-3级」记录（aceffect_band_33，官方黑板 layer:3）
  for (const [level, per] of [[1, 1], [3, 2], [5, 3]]) {
    const { m, ps } = prep('band_takecare');
    ps.shop.level = level;
    give(m, ps, t1.chessId, 'board', [10, 3]);
    give(m, ps, t2.chessId, 'board', [10, 4]);
    ps.layers = {};
    m.dispatch(ps, 'onPrepEnd', { round: m.round });
    assert.equal(Object.values(ps.layers).reduce((a, b) => a + b, 0), per * 2, '调度中心 ' + level + ' 级 → 每个等阶 ' + per + ' 层');
  }
  const ctrl = prep('band_amiya');
  give(ctrl.m, ctrl.ps, t1.chessId, 'board', [10, 3]);
  ctrl.ps.layers = {};
  ctrl.m.dispatch(ctrl.ps, 'onPrepEnd', { round: ctrl.m.round });
  assert.equal(Object.values(ctrl.ps.layers).reduce((a, b) => a + b, 0), 0, '对照：不加层');
});
