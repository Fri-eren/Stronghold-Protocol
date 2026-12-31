// 第三期（act3autochess@V3_1）指令型策略的行为回归：这些 key（skill_*）的玩家可见行为由
// server/match/player/commands.js 按 band id 分派实现（lead 2026-11-16 决定：不改该文件、不做数据驱动重构），
// 这里逐条证明「说明里的可观测行为真的发生」，作为这些 key 的回归保护。
// 主动指令的统一入口：ps.useCommand({ ...ps.commandView(), ...target })（同 test/match/commands.test.js）。
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { createRegistry } from '../../server/match/effectsMeta.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { makeMatch, give, legalTileFor } from '../match/harness.js';
import { makeBattle, chessRec, enemyRec } from '../helpers/battleHarness.js';
import * as bandsContent from '../../server/sim/content/bands.js';

const QUIET = { warn() {}, error() {}, info() {} };
const DATA = getVersionData('act3autochess@V3_1', { log: QUIET });
setGameData(DATA);
const REG = createRegistry({ log: QUIET });
bandsContent.registerMeta(REG);
beforeEach(() => setGameData(DATA));
after(() => setGameData(null));

/** 直接进 PREP R4、调度中心 4 级的两人局（指令型策略都在 PREP 用），同 test/match/commands.test.js 的 setup。 */
function setup(bandId, { level = 4, funds = 60 } = {}) {
  const h = makeMatch({ data: DATA, humans: 2, fake: true, seed: 17, registry: REG }).start();
  const m = h.m;
  const ps = m.order[0];
  m.phase = 'PREP'; m.round = 4;
  for (const p of m.order) { p.lp = 25; p.funds = funds; }
  ps.bandId = bandId; ps.shop.level = level; ps.rollShop(); ps.ready = false;
  const rec = Object.values(DATA.chess).find((c) => !c.isGolden && !c.isDiy && c.tier === 2 && m.pool.has(c.chessId));
  const piece = ps.acquireChess(rec.chessId, { source: 'test' });
  const [row, col] = legalTileFor(m, ps, piece.id);
  ps._detach(ps.find(piece.uid)); ps.board.set(`${row},${col}`, piece); ps.recompute();
  return { h, m, ps, piece, use: (fields = {}) => ps.useCommand({ ...ps.commandView(), ...fields }) };
}
const chessSlots = (ps) => ps.shop.slots.map((s, i) => (s && s.kind === 'chess' && !s.sold ? i : -1)).filter((i) => i >= 0);
const itemSlots = (ps) => ps.shop.slots.map((s, i) => (s && s.kind === 'item' && !s.sold ? i : -1)).filter((i) => i >= 0);
const owned = (ps) => [...ps.board.values(), ...ps.hand.filter(Boolean), ...ps.temp.filter(Boolean)];

test('skill_transform_char_same_tier (band_transfer 纸片替身): 商店干员变成同阶随机干员，每回合限 2 次', (t) => {
  const { h, ps, use } = setup('band_transfer');
  t.after(() => h.m.dispose());
  const slot = chessSlots(ps)[0];
  assert.ok(slot >= 0, '商店里有干员');
  const before = ps.shop.slots[slot].id, tier = DATA.chess[before].tier;
  assert.equal(use({ slot }).ok, true);
  const after = ps.shop.slots[slot].id;
  assert.notEqual(after, before, '换成了另一名干员');
  assert.equal(DATA.chess[after].tier, tier, '等阶不变');
  assert.equal(use({ slot }).ok, true, '第 2 次');
  assert.ok(use({ slot }).error, '每回合限 2 次：第 3 次被拒');
});

test('skill_copy_char_with_equip (band_copy 幻画为真): 复制一名干员（含精锐状态），每场模拟限 1 次', (t) => {
  const { h, m, ps, piece, use } = setup('band_copy');
  t.after(() => h.m.dispose());
  const golden = m.gd.goldenIdOf(piece.id);
  assert.ok(golden && DATA.chess[golden], '该干员有精锐形态');
  const elite = ps.acquireChess(golden, { source: 'test' });
  assert.ok(elite && m.gd.isGolden(elite.id), '手上有一名精锐');
  const before = owned(ps).filter((p) => p.id === golden).length;
  assert.equal(use({ uid: elite.uid }).ok, true);
  assert.equal(owned(ps).filter((p) => p.id === golden).length, before + 1, '多了一名精锐复制体');
  assert.ok(use({ uid: elite.uid }).error, '每场模拟限 1 次');
});

test('skill_next_equip_buy_discount (band_price 内部货源): 下一件购买的装备价格 -1（最多减至 0）', (t) => {
  const { h, ps, use } = setup('band_price');
  t.after(() => h.m.dispose());
  const slot = itemSlots(ps)[0];
  assert.ok(slot >= 0, '商店里有装备');
  const base = ps.priceOf(ps.shop.slots[slot]);
  assert.equal(use({}).ok, true, '点击使用');
  assert.equal(ps.priceOf(ps.shop.slots[slot]), Math.max(0, base - 1), '下一件装备 -1');
  const f0 = ps.funds;
  assert.equal(ps.buy(slot).ok, true);
  assert.equal(f0 - ps.funds, Math.max(0, base - 1), '真的按折后价付款');
  assert.ok(use({}).error, '同一次折扣不能叠两次（必须先花掉）');
});

test('skill_refresh_shop_high_tier (band_support 人才锁定): 刷新必定含 1 名比调度中心高一阶的干员', (t) => {
  const { h, ps, use } = setup('band_support', { level: 4 });
  t.after(() => h.m.dispose());
  assert.equal(use({}).ok, true);
  const tiers = chessSlots(ps).map((i) => DATA.chess[ps.shop.slots[i].id].tier);
  assert.ok(tiers.includes(5), '出现 5 阶（= 4 级 + 1）: ' + tiers.join(','));
});

test('人才锁定每回合可刷新三次，每次额外刷出一名高一阶干员', (t) => {
  const { m, ps } = setup('band_support', { level: 1 });
  t.after(() => m.dispose());
  const tiers = () => chessSlots(ps).map(i => m.gd.tierOf(ps.shop.slots[i].id));
  const command = () => m.handle(ps.playerId, { t: 'g.command', ...ps.commandView() });
  const refresh = () => {
    assert.equal(m.handle(ps.playerId, { t: 'g.refresh' }).ok, true);
    assert.deepEqual(tiers(), Array(m.gd.shopSlots(1).chess).fill(1));
  };

  assert.equal(ps.commandView().remaining, 3);
  refresh();
  assert.equal(ps.commandView().remaining, 3);
  for (const remaining of [2, 1, 0]) {
    const funds = ps.funds;
    assert.equal(command().ok, true);
    assert.equal(ps.funds, funds - 1);
    assert.equal(ps.commandView().remaining, remaining);
    assert.equal(tiers().filter(tier => tier === 2).length, 1);
  }
  const funds = ps.funds;
  assert.ok(command().error, '同回合第四次使用被拒绝');
  assert.equal(ps.funds, funds);
  assert.equal(ps.shop.level, 1);
  refresh();
  assert.equal(ps.commandView().remaining, 0);
  m.round++;
  assert.equal(ps.commandView().remaining, 3);
});

test('skill_refresh_shop_board_char (band_high 专享情报): 特殊刷新的干员优先是已部署在场上的干员', (t) => {
  const { h, m, ps, use } = setup('band_high');
  t.after(() => h.m.dispose());
  for (const p of [...ps.board.values()]) ps.returnCopies(p);
  ps.board.clear(); ps.recompute();
  const onBoard = [];
  const deployable = Object.values(DATA.chess).filter((c) => c.tier <= 3 && m.pool.has(c.chessId) && !m.chessExcluded(c));
  for (const rec of deployable.slice(0, 2)) {
    const p = ps.acquireChess(rec.chessId, { source: 'test' });
    const [row, col] = legalTileFor(m, ps, p.id);
    ps._detach(ps.find(p.uid)); ps.board.set(`${row},${col}`, p); onBoard.push(m.gd.baseIdOf(p.id));
  }
  ps.recompute();
  const ids = chessSlots(ps).map((i) => ps.shop.slots[i].id);
  assert.equal(use({}).ok, true);
  const after = chessSlots(ps).map((i) => ps.shop.slots[i].id);
  assert.ok(after.length > 0);
  assert.ok(after.every((id) => onBoard.includes(m.gd.baseIdOf(id))), '刷新出的都是场上干员: ' + after.join(',') + ' / 场上 ' + onBoard.join(','));
  void ids;
});

test('skill_refresh_shop_bond_char (band_yan 广交豪杰): 刷新优先出 1 名【炎】干员，每回合限 2 次', (t) => {
  const { h, ps, use } = setup('band_yan');
  t.after(() => h.m.dispose());
  assert.equal(use({}).ok, true);
  const hit = chessSlots(ps).some((i) => DATA.chess[ps.shop.slots[i].id].bonds.includes('yanShip'));
  assert.ok(hit, '出现炎干员: ' + chessSlots(ps).map((i) => ps.shop.slots[i].id).join(','));
  assert.equal(use({}).ok, true, '第 2 次');
  assert.ok(use({}).error, '每回合限 2 次');
});

test('skill_upgrade_char (band_upgrade 至纯凝结): 立即把一名干员晋升为精锐，每场模拟限 1 次', (t) => {
  const { h, m, ps, use } = setup('band_upgrade');
  t.after(() => h.m.dispose());
  const normal = [...ps.board.values()].find((p) => !m.gd.isGolden(p.id));
  assert.ok(normal, '场上有普通干员');
  assert.equal(use({ uid: normal.uid }).ok, true);
  assert.ok(m.gd.isGolden(normal.id), '晋升为精锐');
  assert.ok(use({ uid: normal.uid }).error, '每场模拟限 1 次');
});

test('skill_gain_all_shop_char (band_closeout 打包速递): 获得调度中心里的所有干员', (t) => {
  const { h, ps, use } = setup('band_closeout', { funds: 60 });
  t.after(() => h.m.dispose());
  const slots = chessSlots(ps);
  assert.ok(slots.length >= 2, '商店里有干员');
  const ids = slots.map((i) => ps.shop.slots[i].id);
  const f0 = ps.funds;
  assert.equal(use({}).ok, true);
  assert.deepEqual(chessSlots(ps), [], '商店里的干员都被拿走了');
  for (const id of ids) {
    const base = ps.gd.baseIdOf(id);
    assert.ok(owned(ps).some((p) => ps.gd.baseIdOf(p.id) === base) || ps.pool.left(base) === 0,
      '在手上，或池子已被拿空: ' + id);
  }
  assert.equal(f0 - ps.funds, 9, '消耗 9 资金');
});

test('skill_sell_char_bond_layer (band_sell 东之极道): 出售一名干员并为所有已激活盟约叠加其等阶层数', (t) => {
  const { h, m, ps, piece, use } = setup('band_sell');
  t.after(() => h.m.dispose());
  ps.bondCountBonus.yanShip = 20; ps.recompute();
  assert.ok(ps.bonds.yanShip && ps.bonds.yanShip.active, '炎已激活');
  const tier = m.gd.chess(piece.id).tier;
  const before = ps.layers.yanShip || 0, f0 = ps.funds;
  assert.equal(use({ uid: piece.uid }).ok, true);
  assert.equal(ps.layers.yanShip, before + tier, '炎 +' + tier + ' 层');
  assert.ok(ps.funds >= f0, '出售还拿到资金');
});

for (const [version, baseCap] of [['act3autochess@V3_1', 8], ['act3autochess@V3_1_1', 14]]) {
  test(`${version} 坚雷【正直教官】：实战上限先乘算，再加当前回合数`, (t) => {
    const roster = getVersionData(version, { log: QUIET });
    setGameData(roster);
    const h = makeMatch({ data: roster, humans: 2, fake: true, seed: 17 }).start();
    const m = h.m, ps = m.order[0];
    t.after(() => m.dispose());
    m.phase = 'PREP'; m.round = 4; ps.bandId = 'band_limit'; ps.funds = 0;
    const [targetId] = roster.garrisons.garrison_08_a.owners; // 黑键，有单场叠层上限
    const [mon3trId] = roster.garrisons.garrison_153_a.owners;
    const target = give(m, ps, targetId);
    const battle = (withMon3tr = false) => {
      const input = ps.battleInput();
      input.bonds = { lethaniaShip: { active: true, layers: 0 } };
      input.units = [{ kind: 'chess', chessId: targetId, uid: target.uid, row: 10, col: 4, dir: 'RIGHT' }];
      if (withMon3tr) input.units.push({ kind: 'chess', chessId: mon3trId, uid: target.uid + 1, row: 10, col: 3, dir: 'RIGHT' });
      const b = makeBattle({ data: new DataSource(roster, null), players: [input], round: m.round });
      b.step(1);
      const u = b.unit(target.uid);
      for (let i = 0; i < 30; i++) b.b.kill(b.spawn('enemy_1007_slime', { pos: [u.tileR, u.tileC] }));
      assert.deepEqual(b.b.errors, []);
      return b.result().perPlayer[ps.playerId].layerGains.lethaniaShip;
    };
    assert.equal(battle(), baseCap);
    assert.equal(m.handle(ps.playerId, { t: 'g.command', ...ps.commandView(), uid: target.uid }).ok, true);
    assert.equal(ps.funds, 0);
    assert.equal(battle(), baseCap + m.round);
    assert.equal(battle(true), Math.floor(baseCap * 1.3) + m.round);
    ps.commandRoundStart(++m.round);
    assert.equal(battle(), baseCap, '下一回合恢复原上限');
  });
}

test('band_shield 药枚实验二档: 第 7 回合起护盾概率 35%（一档 20%）—— 官方只写在说明文字里，[ASSUMED] 常量', () => {
  const battle = (round, rngValue) => {
    const op = chessRec({ id: 't_op', profession: 'WARRIOR', bonds: [], tier: 1, rangeGrid: [[0, 0], [0, 1]],
      stats: { maxHp: 2000, atk: 500, def: 200, res: 0, aspd: 100, bat: 1, respawnTime: 20, spRecovery: 1, blockCnt: 2 },
      skill: { spCost: 60, duration: 5, initSp: 0 } });
    const h = makeBattle({
      defs: { chess: { t_op: op }, enemies: { e_d: enemyRec({ key: 'e_d', hp: 1e7, speed: 0 }) } },
      units: [{ chessId: 't_op', uid: 7, row: 10, col: 3 }],
      playerEffects: [{ id: 'cmd:band_shield:1', key: 'command', battle: true, data: { kind: 'shield', uid: 7, round } }],
      enemies: [{ key: 'e_d', pos: [10, 4] }], timeLimit: 999, autoFinish: false,
    });
    const orig = h.b.rng; h.b.rng = Object.assign(() => rngValue, orig);
    h.run(3.1);
    return !!h.unit('t_op').findBuff('cmd:band_shield:1');
  };
  assert.equal(battle(7, 0.3), true, '第 7 回合 0.30 < 0.35 → 有护盾');
  assert.equal(battle(6, 0.3), false, '第 6 回合 0.30 > 0.20 → 无护盾');
  assert.equal(battle(7, 0.4), false, '第 7 回合 0.40 > 0.35 → 无护盾');
});

test('skill_garr_event_extra_exec / skill_trigger_garr_event / skill_mark_char_inst_tag: 指令携带的战斗效果种类正确', (t) => {
  // band_survive/band_evolve/band_shield 的指令效果由 bands/commands.js 的战斗侧消费（revive/elite/shield）；
  // band_breakaway 需要整备区替补、band_prepfin 需要 SERVER_PREP_FIN 特质，另有 test/match/commands.test.js 覆盖。
  const cases = [['band_survive', 'revive'], ['band_evolve', 'elite'], ['band_shield', 'shield']];
  for (const [bandId, kind] of cases) {
    const { h, ps, piece, use } = setup(bandId);
    t.after(() => h.m.dispose());
    assert.equal(use({ uid: piece.uid }).ok, true, bandId);
    const eff = ps.effects.filter((e) => e.key === 'command' && e.data && e.data.kind === kind);
    assert.equal(eff.length, 1, bandId + ' → ' + kind);
    assert.equal(eff[0].data.uid, piece.uid, bandId + ' 记下目标');
  }
});
