// 第三期（卫戍协议·规程）开局盟约禁用（对齐 Stronghold-Protocol/ 0.4.0 §37.104 / §37.128）：
//   * 单人：可用核心盟约随机分成两组（各 floor(n/2)，奇数余数保持激活），玩家选一组，未选组禁用；
//     规程等级 1–4 / 极速模拟 静态关闭 8 个盟约（8 核 → 4+4），规程等级 5–20 26 个全开（10 核 → 5+5）。
//   * 同盟：标准模拟不灭核心（0 of 8），险境 / 绝境 / 终极 灭一半核心（5 of 10）。
//   * 附加盟约：极速 / 规程等级 1–4 抽 2 个（静态名单后剩 10 个），其余难度抽 5 个（剩 16 个）[ASSUMED 中间档]。
//   * 剔除干员"核心优先"：任一核心盟约被禁即离开；没有核心的干员才按"附加盟约全部置灰"判定。
//   * 本局被禁的干员不从任何获得路径出现（特质 / 策略 / 机变卡的显式赠送、奖励、商店、池子）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { GameData } from '../../server/match/gamedata.js';
import { drawDisabledBonds, bannedChessFor } from '../../server/match/pool.js';
import { createRng } from '../../server/sim/rng.js';
import { bondBanRule, bondBanContext, operatorBondBanned } from '../../shared/bondBans.js';
import { soloCandidateBanned, soloCandidateRecord, soloSlotIds } from '../../shared/soloSetup.js';
import { checkDiyPick, diyPool } from '../../shared/diy.js';
import { KITTED_CHARS } from '../../server/sim/content/kits/index.js';
import { makeMatch } from './harness.js';

const third = getVersionData('act3autochess@V3_1');
const second = getVersionData('act2autochess');

test('只有第三期带 version.rules.bondDraw=regulation，第一、二期仍按全部盟约联合判定', () => {
  const rule = bondBanRule(third.config);
  assert.ok(rule);
  assert.equal(rule.operatorRule, 'core-first');
  assert.equal(bondBanRule(second.config), null);
  assert.equal(new GameData(second, 'mode_multi_abyss').bondBanRule, null);
  const gd = new GameData(third, 'mode_multi_abyss');
  assert.equal(gd.regulationBondDraw, true);
  // 第一、二期：所有盟约都被禁才离开
  assert.equal(operatorBondBanned(['yanShip', 'preciShip'], new Set(['yanShip']), null, (b) => !!gd.bond(b)?.isCore), false);
  assert.equal(operatorBondBanned(['yanShip', 'preciShip'], new Set(['yanShip', 'preciShip']), null, (b) => !!gd.bond(b)?.isCore), true);
});

test('各难度禁用数量与 0.4.0 一致：单人两组各半、同盟标准 0 核心、险境以上 5 核心；附加 2 / 5', () => {
  for (const id of Object.keys(third.config.modes)) {
    if (id.includes('training')) continue;
    const gd = new GameData(third, id);
    assert.equal(gd.regulationBondDraw, true, id);
    const isCore = (b) => !!gd.bond(b)?.isCore;
    const counts = gd.bans(gd.difficulty);
    const available = gd.bondIds.filter(b => gd.bond(b).weight > 0 && !gd.mode.inactiveBondIds.includes(b));
    const cores = available.filter(isCore).length, addons = available.length - cores;
    for (let seed = 1; seed <= 12; seed++) {
      const bans = drawDisabledBonds(gd, createRng(seed));
      const drawnCores = bans.drawn.filter(isCore).length;
      assert.equal(bans.drawn.length - drawnCores, Math.min(counts.addon, addons), `${id}: 附加数量`);
      if (gd.isSolo) {
        assert.equal(drawnCores, 0, `${id}: 单人抽签不预禁核心`);
        const half = Math.floor(cores / 2);
        assert.deepEqual(bans.choice.groups.map(g => g.length), [half, half], `${id}: 两组各半`);
        assert.equal(bans.choice.picked, null);
        assert.equal(bans.choice.groups.flat().length, half * 2, `${id}: 奇数核心余数保持激活`);
      } else {
        assert.equal(drawnCores, Math.min(counts.core, cores), `${id}: 同盟核心数量`);
      }
      // 剔除：核心优先
      const off = new Set([...bans.drawn, ...bans.staticOff]);
      for (const cid of gd.visibleChess) {
        const bonds = gd.chess(cid).bonds || [];
        const opCore = bonds.filter(isCore);
        const want = opCore.length ? opCore.every(b => off.has(b)) : bonds.length > 0 && bonds.every(b => off.has(b));
        assert.equal(bans.banned.includes(cid), want, `${id}:${cid}`);
      }
    }
  }
  // 具体档位
  assert.deepEqual(third.config.bans.FUNNY, { core: 0, addon: 2 });
  assert.deepEqual(third.config.bans.NORMAL, { core: 5, addon: 5 });
  assert.deepEqual(third.config.bans.HARD, { core: 5, addon: 5 });
  assert.deepEqual(third.config.bans.ABYSS, { core: 5, addon: 5 });
  for (const n of [1, 2, 3, 4]) assert.deepEqual(third.config.bans[String(n)], { core: 0, addon: 2 }, String(n));
  for (const n of [5, 8, 20]) assert.deepEqual(third.config.bans[String(n)], { core: 5, addon: 5 }, String(n));
});

test('模式名单：标准 = 极速 18/8，规程 1–4 同名单，规程 5–20 与险境以上 26 全开', () => {
  const standard = third.config.modes.mode_multi_funny, fast = third.config.modes.mode_single_funny;
  assert.deepEqual(standard.activeBondIds, fast.activeBondIds);
  assert.deepEqual(standard.inactiveBondIds, fast.inactiveBondIds);
  assert.equal(standard.inactiveBondIds.length, 8);
  assert.ok(!standard.inactiveBondIds.includes('arcaneShip'));
  for (const n of [1, 2, 3, 4]) {
    const mode = third.config.modes['mode_single_' + n];
    assert.deepEqual(mode.activeBondIds, fast.activeBondIds, 'single_' + n);
    assert.deepEqual(mode.inactiveBondIds, fast.inactiveBondIds, 'single_' + n);
  }
  const allBonds = Object.keys(third.bonds);
  for (const id of ['mode_single_5', 'mode_single_20', 'mode_multi_normal', 'mode_multi_hard', 'mode_multi_abyss']) {
    assert.equal(third.config.modes[id].activeBondIds.length, allBonds.length, id);
    assert.equal(third.config.modes[id].inactiveBondIds.length, 0, id);
  }
});

test('核心优先剔除：核心置灰全禁，附加置灰不单独禁用有核心的干员', () => {
  const gd = new GameData(third, 'mode_multi_abyss');
  const rule = gd.bondBanRule;
  const isCore = (b) => !!gd.bond(b)?.isCore;
  const off = (...ids) => new Set(ids);
  const op = (bonds, ...disabled) => operatorBondBanned(bonds, off(...disabled), rule, isCore);
  assert.equal(op(['yanShip', 'preciShip'], 'yanShip'), true, '核心被禁即离开');
  assert.equal(op(['yanShip', 'preciShip'], 'preciShip'), false, '附加被禁、核心还在 → 留下');
  assert.equal(op(['yanShip', 'sargonShip'], 'yanShip'), false, '多核心：还有一个亮着');
  assert.equal(op(['yanShip', 'sargonShip'], 'yanShip', 'sargonShip'), true, '多核心：全部被禁');
  assert.equal(op(['preciShip', 'swiftShip'], 'preciShip'), false, '无核心：附加没有全灭');
  assert.equal(op(['preciShip', 'swiftShip'], 'preciShip', 'swiftShip'), true, '无核心：附加全灭');
  assert.equal(op([], 'yanShip'), false, '没有盟约的干员照常出现');
});

test('bannedChessFor 与规则逐条一致，且比赛里用的就是它', () => {
  const gd = new GameData(third, 'mode_multi_hard');
  const isCore = (b) => !!gd.bond(b)?.isCore;
  for (let seed = 1; seed <= 6; seed++) {
    const bans = drawDisabledBonds(gd, createRng(seed));
    const off = new Set([...bans.drawn, ...bans.staticOff]);
    const manual = gd.visibleChess.filter((id) => {
      const bonds = gd.chess(id).bonds || [];
      if (!bonds.length) return false;
      const core = bonds.filter(isCore);
      return core.length ? core.every(b => off.has(b)) : bonds.every(b => off.has(b));
    });
    assert.deepEqual([...bans.banned].sort(), manual.sort(), `seed ${seed}`);
    assert.deepEqual([...bannedChessFor(gd, off)].sort(), manual.sort(), `seed ${seed} bannedChessFor`);
  }
});

test('单人自选候选按同一规则过滤（core-first）', t => {
  const h = makeMatch({ data: third, mode: 'solo', difficulty: '13', seed: 4 }).start();
  t.after(() => h.m.dispose());
  const m = h.m, ctx = bondBanContext(m.gd);
  const off = new Set(m.publicView().soloSetup.off);
  const slot = soloSlotIds(third, 5)[0];
  assert.ok(slot);
  const picks = diyPool(5, { data: third, kitted: KITTED_CHARS }).flatMap(charId => {
    const res = checkDiyPick(slot, { charId }, third);
    return 'ok' in res ? [res.pick] : [];
  });
  assert.ok(picks.length > 0);
  for (const pick of picks) {
    const rec = soloCandidateRecord(third, 5, pick);
    const bonds = rec?.bonds || [];
    const core = bonds.filter((b) => !!m.gd.bond(b)?.isCore);
    const want = core.length ? core.every(b => off.has(b)) : bonds.every(b => off.has(b));
    assert.equal(soloCandidateBanned(third, 5, pick, off, ctx), want, pick.charId);
  }
});

/** 找一个本局禁掉某盟约的种子（看 match 实际的 drawn + static 集合）。 */
function seedBanning(bondId, { mode = 'coop', difficulty = 'HARD' } = {}) {
  for (let seed = 1; seed <= 300; seed++) {
    const h = makeMatch({ data: third, mode, difficulty, humans: 1, seed }).start();
    try {
      const off = new Set([...h.m.disabledBonds, ...h.m.staticInactiveBonds]);
      if (off.has(bondId)) return { seed, off: [...off], banned: [...h.m.bannedChess], pool: [...h.m.pool.entries.keys()] };
    } finally {
      h.m.dispose();
    }
  }
  return null;
}

test('禁莱塔尼亚：本家干员（含车尔尼）全部离开卡池，附加盟约救不回来；标准模拟不灭核心所以车尔尼仍在', () => {
  const found = seedBanning('lethaniaShip');
  assert.ok(found, '有一个种子禁掉莱塔尼亚');
  const gd = new GameData(third, 'mode_multi_hard');
  const isCore = (b) => !!gd.bond(b)?.isCore;
  const off = new Set(found.off);
  for (const id of gd.visibleChess) {
    const bonds = gd.chess(id).bonds || [];
    const cores = bonds.filter(isCore);
    if (!cores.length || !cores.every((b) => off.has(b))) continue;
    assert.ok(found.banned.includes(id), `${gd.chess(id).name}: 核心盟约全被禁时必须离开卡池`);
    assert.ok(!found.pool.includes(id), `${gd.chess(id).name}: 不在本局卡池`);
  }
  // 车尔尼 = 莱塔尼亚(核心) + 坚守(附加)：核心被禁即可，附加在不在都救不回来
  assert.ok(found.banned.includes('chess_char_3_01_a'), '车尔尼被禁用');
  assert.ok(!found.pool.includes('chess_char_3_01_a'), '车尔尼不在卡池');
  // 标准模拟的核心盟约不灭（0 of 8），莱塔尼亚的干员照常出现
  let standard = null;
  for (let seed = 1; seed <= 50 && !standard; seed++) {
    const h = makeMatch({ data: third, mode: 'coop', difficulty: 'FUNNY', humans: 1, seed }).start();
    try { standard = { banned: [...h.m.bannedChess], drawn: [...h.m.disabledBonds], pool: [...h.m.pool.entries.keys()] }; } finally { h.m.dispose(); }
  }
  assert.equal(standard.drawn.filter((b) => gd.bond(b)?.isCore).length, 0, '标准模拟不灭核心');
  assert.ok(!standard.banned.includes('chess_char_3_01_a'), '标准模拟里车尔尼可用');
  assert.ok(standard.pool.includes('chess_char_3_01_a'));
});

test('本局被禁的干员无法通过任何获得路径拿到（显式赠送 / 奖励 / 商店 / 池子）', () => {
  const found = seedBanning('lethaniaShip');
  const h = makeMatch({ data: third, mode: 'coop', difficulty: 'HARD', humans: 1, seed: found.seed }).start();
  try {
    const m = h.m, ps = m.order[0];
    const bannedIds = ['chess_char_3_01_a', 'chess_char_2_07_a'].filter((id) => m.bannedChess.includes(id));
    assert.ok(bannedIds.length > 0);
    for (const id of bannedIds) {
      assert.equal(ps.acquireChess(id, { source: 'effect' }), null, `acquireChess(${m.gd.chess(id).name}) 必须失败`);
      assert.equal(ps.acquireChess(id, { source: 'buy', fromPool: true }), null);
      assert.equal(ps.pushRewardOffer('effect', { ids: [id] }), null, '奖励列表也要过滤');
      assert.ok(![...ps.hand, ...ps.temp, ...[...ps.board.values()]].some((p) => p && m.gd.baseIdOf(p.id) === m.gd.baseIdOf(id)));
    }
  } finally {
    h.m.dispose();
  }
});

test('choices 池不会给出本局被禁的干员（歌蕾蒂娅的特质池）', () => {
  const agir = seedBanning('egirShip');
  assert.ok(agir, '有一个种子禁掉阿戈尔');
  const h = makeMatch({ data: third, mode: 'coop', difficulty: 'HARD', humans: 1, seed: agir.seed }).start();
  try {
    for (let i = 0; i < 100; i++) assert.equal(h.m.rollPool('pool_chess_glady', { player: h.m.order[0] }), null, '阿戈尔被禁时该池整池不可用');
  } finally {
    h.m.dispose();
  }
  const found = seedBanning('lethaniaShip');
  const h2 = makeMatch({ data: third, mode: 'coop', difficulty: 'HARD', humans: 1, seed: found.seed }).start();
  try {
    const m = h2.m, ps = m.order[0];
    const banned = new Set(m.bannedChess);
    for (const poolId of Object.entries(third.choices.pools).filter(([, p]) => p?.kind === 'chess').map(([id]) => id)) {
      for (let i = 0; i < 60; i++) {
        const r = m.rollPool(poolId, { player: ps });
        if (r?.kind === 'chess') assert.ok(!banned.has(m.gd.baseIdOf(r.id)), `${poolId} 给出了被禁的 ${m.gd.chess(r.id)?.name}`);
      }
    }
  } finally {
    h2.m.dispose();
  }
});

test('第三期的歌蕾蒂娅特质池是官方三名干员（斯卡蒂/幽灵鲨/深巡），不再指向二期 id', () => {
  const items = third.choices.pools.pool_chess_glady.items;
  assert.deepEqual(items.map((id) => third.chess[id]?.name), ['斯卡蒂', '幽灵鲨', '深巡']);
  assert.deepEqual(items.map((id) => third.chess[id]?.charId), ['char_263_skadi', 'char_143_ghost', 'char_4137_udflow']);
  for (const id of items) {
    const c = third.chess[id];
    assert.ok(c.visible && !c.isGolden && !c.isDiy && !c.isHidden, id);
    assert.ok(c.bonds.includes('egirShip'), id);
  }
  const desc = third.garrisons.garrison_61_a.desc;
  for (const id of items) assert.ok(desc.includes(third.chess[id].name), desc);
});

test('守卫：即使数据里残留被禁干员，rollPool 也不会给出（池子外 + 本局禁用）', () => {
  // 复奏（chess_char_2_07_a）= 莱塔尼亚/叙拉古/奇迹：让旧数据里的池子只写它，本局禁掉莱塔尼亚时它必须出不来
  const pools = { ...third.choices.pools, pool_chess_glady: { kind: 'chess', items: ['chess_char_2_07_a'] } };
  const patched = { ...third, choices: { ...third.choices, pools } };
  let seed = null;
  for (let s = 1; s <= 200 && seed == null; s++) {
    const h = makeMatch({ data: patched, mode: 'coop', difficulty: 'HARD', humans: 1, seed: s }).start();
    try {
      if ([...h.m.disabledBonds, ...h.m.staticInactiveBonds].includes('lethaniaShip')) seed = s;
    } finally {
      h.m.dispose();
    }
  }
  assert.ok(seed, '有一个种子禁掉莱塔尼亚');
  const h = makeMatch({ data: patched, mode: 'coop', difficulty: 'HARD', humans: 1, seed }).start();
  try {
    assert.ok(h.m.bannedChess.includes('chess_char_2_07_a'), '复奏本局被禁');
    for (let i = 0; i < 50; i++) assert.equal(h.m.rollPool('pool_chess_glady', { player: h.m.order[0] }), null, '被禁干员不能从池子里出来');
  } finally {
    h.m.dispose();
  }
});
