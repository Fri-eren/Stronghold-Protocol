// test/content/third-item-communicator.test.js — 第三期「简易通讯机」的候选与阶级规则。
//
// 官方说明：「装备时销毁，随机获得1名拥有该干员第一盟约的干员」。项目的既定规则是「不高于当前调度中心等级」
// （CHANGELOG 0.2.x：寻呼模块 / 简易通讯机按官方保留，维护者 2026-10-07 决定）。第三期的道具换了效果键
// equip_destory_first_bond_char，旧处理器把上限写死成 6 阶，2 级调度中心也能叫出 6 阶干员（用户报告 2026-11-19）。
// 维护者同日定下的细则：自选（甄选干员）和商店干员都受调度中心等级限制；盟约/策略给的隐藏干员——暴躁铁皮（emptyShip）
// 与 Pith 的调和盟约·辅助干员（maniShip）——不受等级限制、能拿到（用户：「自选也要看等级，但是盟约给的隐藏干员能拿到」，
// 代码中标 [ASSUMED]）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { MetaRegistry } from '../../server/match/effectsMeta.js';
import { registerBuiltins } from '../../server/match/builtinMeta.js';
import { makeMatch } from '../match/harness.js';

const QUIET = { info() {}, warn() {}, error() {} };
const data = getVersionData('act3autochess@V3_1', { log: QUIET });
const ITEM = 'chess_item_2_06_e_a';          // 简易通讯机 (普通, count 1)
const MAOU = 'chess_char_6_12_a';            // 魔王：manaShip，池内唯一的可见同约干员是 6 阶的她自己
const HIDDEN_MANI = 'chess_char_3_23_a';     // 盟约·辅助干员（Pith 的调和隐藏干员，maniShip）
const DIY_SLOT = 'chess_char_5_diy1_a';      // 自选槽（tier 5），本用例放维什戴尔（无盟约 -> emptyShip）
const HIDDEN_EMPTY = 'chess_char_5_22_a';    // “暴躁铁皮”（森蚺 band_mech 给的隐藏干员，emptyShip）

/** A solo third-season match already in PREP, with one human seat's board/hand emptied for scenario setup. */
function prepMatch(t) {
  const registry = new MetaRegistry();
  registerBuiltins(registry, data);
  const h = makeMatch({ data, registry, humans: 1, seed: 7, fake: true }).start();
  t.after(() => h.m.dispose());
  h.m.enterBandDraft();
  h.m.handle('p_0', { t: 'g.band', bandId: 'band_amiya' });
  h.m.handle('p_0', { t: 'g.allianceDiyReady' });
  h.runToPhase('PREP');
  const ps = h.ps('p_0');
  ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null); ps.offers.length = 0;
  ps.funds = 100; ps.bandId = null; ps.recompute();
  return { h, ps };
}

/** Every chess the item's effects grant from now on (acquireChess with an `item:` source). */
function spyGrants(ps) {
  const got = [];
  const acquire = ps.acquireChess.bind(ps);
  ps.acquireChess = (id, o = {}) => { const p = acquire(id, o); if (p && String(o.source || '').startsWith('item:')) got.push(id); return p; };
  return got;
}

/** Empty the shared pool of every visible operator carrying `bond` (leaving only non-pool candidates). */
function drainBondPool(h, ps, bond) {
  for (const c of Object.values(data.chess)) {
    if (!c.visible || c.isGolden || c.isDiy || c.isHidden || !(c.bonds || []).includes(bond)) continue;
    const base = ps.gd.baseIdOf(c.chessId);
    if (h.m.pool.has(base)) h.m.pool.take(base, h.m.pool.left(base));
  }
}

test('第三期简易通讯机：商店干员受调度中心等级限制，盟约隐藏干员不受限', (t) => {
  const { ps } = prepMatch(t);
  assert.equal(ps.gd.item(ITEM)?.buffs?.[0]?.key, 'equip_destory_first_bond_char');
  assert.equal(ps.gd.chess(MAOU).bonds[0], 'maniShip');
  const target = ps.acquireChess(MAOU, { fromPool: false, silent: true });
  const granted = spyGrants(ps);

  // 2 级：6 阶的魔王不能出现；同约的隐藏干员盟约·辅助干员可以出现（不受等级限制）
  ps.shop.level = 2;
  assert.deepEqual(ps.equip(ps.acquireItem(ITEM).uid, target.uid), { ok: true });
  assert.deepEqual(granted, [HIDDEN_MANI], '2 级：只给不受限的隐藏干员，不给 6 阶魔王');

  // 6 级：魔王的阶级已够，两者都可能
  ps.shop.level = 6;
  granted.length = 0;
  assert.deepEqual(ps.equip(ps.acquireItem(ITEM).uid, target.uid), { ok: true });
  assert.equal(granted.length, 1);
  assert.ok([MAOU, HIDDEN_MANI].includes(ps.gd.baseIdOf(granted[0])), `6 级：${granted[0]}`);
});

test('第三期简易通讯机：自选（甄选干员）要看等级，暴躁铁皮这类隐藏干员能拿到', (t) => {
  const { h, ps } = prepMatch(t);
  // 复现用户 2026-11-19 的第二张截图：自选编队把维什戴尔放进甄选干员（tier 5，无盟约 -> emptyShip）
  assert.equal(ps.setDiy({ [DIY_SLOT]: { charId: 'char_1035_wisdel', skillIndex: 2, uniEquipId: null } }), true);
  ps.initDiyStock(new Set());
  const pick = ps.gd.chess(DIY_SLOT);
  assert.equal(pick.name, '维什戴尔');
  assert.equal(pick.isDiy, true);
  const bond = pick.bonds[0];
  assert.equal(bond, 'emptyShip');
  assert.equal(ps.gd.chess(HIDDEN_EMPTY).bonds[0], 'emptyShip');
  drainBondPool(h, ps, bond);
  const targetId = Object.values(data.chess)
    .find((c) => c.visible && !c.isGolden && !c.isDiy && !c.isHidden && c.bonds?.[0] === bond).chessId;
  const target = ps.acquireChess(targetId, { fromPool: false, silent: true });
  const granted = spyGrants(ps);

  // 2 级：tier 5 的自选不能出现；不受限的隐藏干员暴躁铁皮能拿到
  ps.shop.level = 2;
  assert.deepEqual(ps.equip(ps.acquireItem(ITEM).uid, target.uid), { ok: true });
  assert.deepEqual(granted, [HIDDEN_EMPTY], '2 级：暴躁铁皮可以，甄选干员不可以');
});
