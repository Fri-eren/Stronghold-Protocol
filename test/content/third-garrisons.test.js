import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { syntheticResult } from '../../server/match/fields.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { makeMatch, give, giveItem, legalTileFor } from '../match/harness.js';
import { makeBattle } from '../helpers/battleHarness.js';
import { mergeCountFromTrait } from '../../server/match/gamedata.js';

const data = getVersionData('act3autochess@V3_1');
const hotfixData = getVersionData('act3autochess@V3_1_1');
afterEach(() => setGameData(null));

function prep(options = {}) {
  // Build the pool with the fixed operators that the trait fixtures refer to.
  const config = { ...data.config, bans: { ...data.config.bans, NORMAL: { core: 0, addon: 0 } } };
  const h = makeMatch({ data: { ...data, config }, mode: 'coop', humans: 1, seed: 7, ...options }).start();
  h.m.enterBandDraft();
  assert.deepEqual(h.m.handle('p_0', { t: 'g.band', bandId: 'band_amiya' }), { ok: true });
  assert.deepEqual(h.m.handle('p_0', { t: 'g.allianceDiyReady' }), { ok: true });
  h.runToPhase('PREP');
  return h;
}

test('the private view carries the current round acquisition count for trait descriptions', t => {
  const h = prep();
  t.after(() => h.m.dispose());
  const ps = h.ps('p_0');
  const before = ps.privateView().roundGainedChess;
  assert.ok(ps.acquireChess('chess_char_6_17_a', { source: 'test' }));
  assert.equal(ps.privateView().roundGainedChess, before + 1);
  ps.startRound(h.m.round + 1);
  assert.equal(ps.privateView().roundGainedChess, 0);
});

test('the private view carries net round spending and resets it for the next round', t => {
  const h = prep();
  t.after(() => h.m.dispose());
  const ps = h.ps('p_0');
  ps.startRound(h.m.round);
  ps.addFunds(10);
  assert.equal(ps.privateView().roundSpent, 0);
  assert.ok(ps.spend(7));
  assert.equal(ps.privateView().roundSpent, 7);
  ps._refund(2);
  assert.equal(ps.privateView().roundSpent, 5);
  ps.startRound(h.m.round + 1);
  assert.equal(ps.privateView().roundSpent, 0);
});

test('third-season 获得时 traits add the advertised layers even while their bonds are inactive', () => {
  const h = prep();
  try {
    const ps = h.ps('p_0');
    const start = { ...ps.layers };
    assert.ok(ps.acquireChess('chess_char_1_10_b', { source: 'test' }));
    assert.equal(ps.layers.steadShip - (start.steadShip || 0), 2);
    assert.equal(ps.layers.indomShip - (start.indomShip || 0), 2);
    assert.ok(ps.acquireChess('chess_char_1_14_b', { source: 'test' }));
    assert.equal(ps.layers.yanShip - (start.yanShip || 0), 4);
    assert.deepEqual(h.logs.error, []);
  } finally { h.m.dispose(); }
});

test('third-season 凯瑟琳 grants a hammer on acquisition, including the rare rewards', t => {
  for (const [form, roll, expectedEffects] of [
    ['a', 0, ['eff_acarm041']],
    ['a', 0.999, ['eff_acarm140']],
    ['b', 0, ['eff_acarm042']],
    ['b', 0.999, ['eff_acarm155']],
  ]) {
    const h = prep();
    t.after(() => h.m.dispose());
    const ps = h.ps('p_0');
    const before = new Set(ps._itemLocations().map(loc => loc.piece.uid));
    h.m.rngMeta = Object.assign(() => Number(roll), h.m.rngMeta);
    const [id] = data.garrisons[`garrison_139_${form}`].owners;
    assert.ok(ps.acquireChess(id, { source: 'test' }));
    const granted = ps._itemLocations().filter(loc => !before.has(loc.piece.uid));
    assert.deepEqual(granted.map(loc => data.items[loc.piece.id].effectId), expectedEffects);
    assert.deepEqual(h.logs.error, []);
  }
});

test('every third-season trait has its actual effect key, text and numeric/string blackboard', () => {
  for (const [id, g] of Object.entries(data.garrisons)) {
    assert.ok(g.desc === null || typeof g.desc === 'string', `${id}: descriptions must not be read as pointer offsets`);
    assert.equal(g.effectKey, g.bbStr.key || g.effectType, id);
    if (!['NONE', 'SERVER_MOST_BOND'].includes(g.effectKey)) {
      assert.ok(Object.keys(g.bb).length + Object.keys(g.bbStr).length > 0, id);
    }
    for (const n of Object.values(g.bb)) assert.ok(Number.isFinite(n), id);
    for (const s of Object.values(g.bbStr)) assert.equal(typeof s, 'string', id);
    for (const owner of g.owners) assert.ok(data.chess[owner].garrisonIds.includes(id), id);
  }
  assert.equal(data.garrisons.garrison_111_b.bb.count, 2);
  assert.equal(data.garrisons.garrison_34_b.bb.count, 4);
  assert.equal(data.garrisons.garrison_01_a.effectKey, 'act1autochess_gar_event_enemykilled_inrange');
});

test('third-season in-range deaths grant bond layers once per kill and respect the per-battle cap', () => {
  setGameData(data);
  const owner = data.garrisons.garrison_08_a.owners[0];
  assert.ok(owner);
  const h = makeBattle({ data: new DataSource(data, null),
    units: [{ chessId: owner, row: 10, col: 4, dir: 'RIGHT' }],
    bonds: { lethaniaShip: { active: true, layers: 0 }, preciShip: { active: true, layers: 0 } },
    timeLimit: 120, autoFinish: false });
  h.step(1);
  const u = h.b.allyUnits.find((u) => u.kind === 'op');
  const outside = h.spawn('enemy_1007_slime', { pos: [0, 0] });
  h.b.kill(outside);
  assert.equal(h.b.result().perPlayer.p1.layerGains.lethaniaShip || 0, 0);
  for (let i = 0; i < 20; i++) {
    const victim = h.spawn('enemy_1007_slime', { pos: [u.tileR, u.tileC] });
    h.b.kill(victim);
  }
  const gains = h.b.result().perPlayer.p1.layerGains;
  assert.equal(gains.lethaniaShip, 8);
  assert.equal(gains.preciShip, 8);
  assert.equal(h.b.errors.length, 0);
});

test('third-season 获得时 upgrade progress survives repeated triggering of the same trait', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  const start = ps.layers.kjeragShip || 0;
  const owner = data.garrisons.garrison_50_a.owners[0];
  const p = ps.acquireChess(owner, { source: 'test' });
  h.m.dispatcher.triggerGarrisons(ps, p, 'SERVER_GAIN');
  h.m.dispatcher.triggerGarrisons(ps, p, 'SERVER_GAIN');
  assert.equal(ps.layers.kjeragShip - start, 6);
  const freeStart = ps.shop.freeRefreshes;
  const q = ps.acquireChess(data.garrisons.garrison_74_a.owners[0], { source: 'test' });
  h.m.dispatcher.triggerGarrisons(ps, q, 'SERVER_GAIN');
  h.m.dispatcher.triggerGarrisons(ps, q, 'SERVER_GAIN');
  assert.equal(ps.shop.freeRefreshes - freeStart, 4);
  ps.round.refreshes = 2;
  const view = ps.privateView();
  assert.equal(view.roundRefreshes, 2);
  assert.deepEqual(view.garrisonUpgradeTriggers, { garrison_50_a: 3, garrison_74_a: 3 });
  assert.deepEqual(h.logs.error, []);
});

test('third-season fixed sale traits change both the displayed price and the actual payout', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  const p = ps.acquireChess(data.garrisons.garrison_30_a.owners[0], { source: 'test' });
  assert.equal(ps.pieceView(p).sellPrice, 3);
  const before = ps.funds;
  assert.deepEqual(h.m.handle('p_0', { t: 'g.sell', uid: p.uid }), { ok: true });
  assert.equal(ps.funds - before, 3);
  assert.deepEqual(h.logs.error, []);
});

test('third-season 伊桑 grants an operator on sale after a shop purchase, even on an empty board', t => {
  const h = prep({ data: hotfixData }); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  ps.board.clear();
  ps.hand.fill(null);
  ps.shop.level = 3;
  const id = 'chess_char_3_18_a';
  ps.funds = 10;
  ps.shop.slots[0] = { kind: 'chess', id, basePrice: 3, sold: false, frozen: false };
  assert.deepEqual(h.m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  const ethan = ps.hand.find(p => p?.id === id);
  assert.ok(ethan);
  assert.deepEqual(ps.hand.filter(Boolean), [ethan]);
  ps.shop.level = 1;
  assert.ok(Object.values(ps.bonds).every(b => b.count === 0));
  const before = ps.round.gainedChess;
  assert.deepEqual(h.m.handle('p_0', { t: 'g.sell', uid: ethan.uid }), { ok: true });
  assert.equal(ps.round.gainedChess - before, 1);
  const reward = ps.hand.find(p => p?.kind === 'chess');
  assert.equal(hotfixData.chess[reward.id].tier, 1);
  assert.deepEqual(h.logs.error, []);
});

for (const roster of [data, hotfixData]) {
  test(`${roster.config.version.id}: Mechanist recruits at prep start, including when the leading bond is exhausted`, t => {
    for (const form of ['a', 'b']) {
      const h = prep({ data: roster });
      t.after(() => h.m.dispose());
      const ps = h.ps('p_0'); ps.bandId = null;
      ps.board.clear();
      ps.hand.fill(null);
      give(h.m, ps, roster.garrisons[`garrison_174_${form}`].owners[0], 'board', [10, 5]);
      give(h.m, ps, 'chess_char_1_10_a', 'board', [10, 6]);
      give(h.m, ps, 'chess_char_1_01_a', 'board', [11, 5]);
      assert.equal(ps.bonds.steadShip.count, 2);
      const reward = [...h.m.pool.entries.keys()].find(id => {
        const bonds = h.m.gd.chess(id)?.bonds ?? [];
        return bonds.includes('ursusShip') && !bonds.includes('steadShip') && h.m.pool.left(id) > 0;
      });
      assert.ok(reward);
      for (const [id, entry] of h.m.pool.entries) if (id !== reward) h.m.pool.take(id, entry.left);
      const before = ps.round.gainedChess;
      if (form === 'a') {
        h.m.dispatch(ps, 'onPrepStart', { round: h.m.round });
        assert.equal(ps.round.gainedChess, before, 'two in the row cannot activate the normal trait');
      }
      give(h.m, ps, 'chess_char_1_06_a', 'board', [form === 'a' ? 10 : 11, 7]);
      assert.equal(ps.bonds.steadShip.count, 3);
      h.m.dispatch(ps, 'onPrepStart', { round: h.m.round });
      assert.equal(ps.round.gainedChess, before + 1);
      assert.ok(ps.hand.some(p => p?.id === reward));
      assert.deepEqual(h.logs.error, []);
    }
  });
}

test('third-season elite 伊桑 prioritizes the most populated eligible bond and observes stock and level', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  ps.shop.level = 3;
  const ethan = give(h.m, ps, 'chess_char_3_18_b');
  // Of the remaining 突袭 operators, only 杰克 satisfies both restrictions.
  const jack = 'chess_char_1_12_a';
  const keep = new Set([jack, 'chess_char_4_21_a', 'chess_char_3_18_a', 'chess_char_1_03_a']);
  for (const id of keep) assert.ok(h.m.pool.left(id) > 0, id);
  for (const [id, entry] of h.m.pool.entries) {
    if (!keep.has(id)) h.m.pool.take(id, entry.left);
  }
  give(h.m, ps, jack, 'board', legalTileFor(h.m, ps, jack));
  assert.equal(ps.bonds.raidShip.count, 1);
  const before = ps.round.gainedChess;
  assert.deepEqual(h.m.handle('p_0', { t: 'g.sell', uid: ethan.uid }), { ok: true });
  assert.equal(ps.round.gainedChess - before, 1);
  assert.ok(ps.hand.some(p => p?.id === jack));

  h.m.pool.take(jack, h.m.pool.left(jack));
  const second = give(h.m, ps, ethan.id);
  assert.deepEqual(h.m.handle('p_0', { t: 'g.sell', uid: second.uid }), { ok: true });
  assert.equal(ps.round.gainedChess - before, 2);
  assert.ok(ps.hand.some(p => p?.id === 'chess_char_1_03_a'), 'fallback reward when the leading bond has no eligible operator');
  const third = give(h.m, ps, ethan.id);
  h.m.pool.take('chess_char_1_03_a', h.m.pool.left('chess_char_1_03_a'));
  assert.deepEqual(h.m.handle('p_0', { t: 'g.sell', uid: third.uid }), { ok: true });
  assert.equal(ps.round.gainedChess - before, 2, 'no reward if the entire pool lacks an eligible operator');
  assert.deepEqual(h.logs.error, []);
});

test('third-season 伊桑 sold from the board is excluded from its bond counts', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  ps.board.clear();
  const ethanId = 'chess_char_3_18_a', specterId = 'chess_char_1_03_a';
  const ethan = give(h.m, ps, ethanId, 'board', legalTileFor(h.m, ps, ethanId));
  give(h.m, ps, specterId, 'board', legalTileFor(h.m, ps, specterId));
  assert.equal(ps.bonds.raidShip.count, 1);
  assert.equal(ps.bonds.egirShip.count, 1);
  // Give Raid first pick among tied bonds, so relying on the stale board would produce a different reward.
  h.m.rngMeta.shuffle = bonds => bonds.sort((a, b) => Number(b.id === 'raidShip') - Number(a.id === 'raidShip'));
  const before = new Set(ps.allChess().map(p => p.uid));
  assert.deepEqual(h.m.handle('p_0', { t: 'g.sell', uid: ethan.uid }), { ok: true });
  const reward = ps.allChess().find(p => !before.has(p.uid));
  assert.ok(data.chess[reward?.id]?.bonds.includes('egirShip'));
  assert.deepEqual(h.logs.error, []);
});

test('third-season 异客 draws its equipment at prep start only when deployed', t => {
  for (const version of [data, hotfixData]) for (const [form, roll, expected] of [
    ['a', 0, 'eff_acarm066'], ['a', 0.5, 'eff_acarm050'], ['b', 0.999, 'eff_acarm069'],
  ]) {
    const h = prep({ data: version }); t.after(() => h.m.dispose());
    const ps = h.ps('p_0'); ps.bandId = null;
    const id = `chess_char_4_24_${form}`;
    const passenger = give(h.m, ps, id);
    const before = new Set(ps._itemLocations().map(loc => loc.piece.uid));
    const rewards = () => ps._itemLocations().filter(loc => !before.has(loc.piece.uid))
      .flatMap(({ piece }) => Array(version.items[piece.id].isGolden ? 2 : 1).fill(version.items[ps.gd.baseIdOf(piece.id)].effectId));
    h.m.rngMeta = Object.assign(() => roll, h.m.rngMeta);
    h.m.dispatch(ps, 'onPrepStart', {});
    assert.deepEqual(rewards(), []);
    const [row, col] = legalTileFor(h.m, ps, id);
    assert.deepEqual(h.m.handle('p_0', { t: 'g.move', uid: passenger.uid, to: { area: 'board', row, col } }), { ok: true });
    h.m.dispatch(ps, 'onPrepStart', {});
    assert.deepEqual(rewards(), Array(form === 'a' ? 1 : 2).fill(expected));
    assert.deepEqual(h.logs.error, []);
  }
});

test('third-season sale-price growth caps at the advertised value', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  const p = give(h.m, ps, data.garrisons.garrison_27_a.owners[0], 'board', [10, 4]);
  for (let i = 0; i < 10; i++) h.m.dispatch(ps, 'onPrepEnd', {});
  assert.equal(ps.pieceView(p).sellPrice, 4);
  const before = ps.funds;
  assert.deepEqual(h.m.handle('p_0', { t: 'g.sell', uid: p.uid }), { ok: true });
  assert.equal(ps.funds - before, 4);
});

// 海沫's 特质 keeps its price through 精英化 (owner decision 2026-11-19: 「精锐之后是按最高售价的那个干员×2」): the
// elite starts at twice the best price among the merged copies, not at the catalogue price the merge used to reset to.
test('third-season 海沫: a merge hands the elite twice the best price among the copies', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  const owner = data.garrisons.garrison_27_a.owners[0];
  const a = give(h.m, ps, owner, 'board', legalTileFor(h.m, ps, owner));
  const b = give(h.m, ps, owner, 'board', legalTileFor(h.m, ps, owner));
  for (let i = 0; i < 10; i++) h.m.dispatch(ps, 'onPrepEnd', {});
  assert.equal(ps.pieceView(a).sellPrice, 4);
  assert.equal(ps.pieceView(b).sellPrice, 4);
  const elite = ps.acquireChess(owner, { source: 'test' });
  assert.equal(elite.id, data.chess[owner].goldenId);
  assert.equal(ps.pieceView(elite).sellPrice, 8, '8 = 2 × the best merged copy');
  // 至多为8: the elite's own +2 has nothing left to add
  for (let i = 0; i < 3; i++) h.m.dispatch(ps, 'onPrepEnd', {});
  assert.equal(ps.pieceView(elite).sellPrice, 8);
  const before = ps.funds;
  assert.deepEqual(h.m.handle('p_0', { t: 'g.sell', uid: elite.uid }), { ok: true });
  assert.equal(ps.funds - before, 8);
  assert.deepEqual(h.logs.error, []);
});

test('third-season 海沫: three fresh copies merge into a 2 elite that grows +2 per prep end to 8', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  const owner = data.garrisons.garrison_27_a.owners[0];
  give(h.m, ps, owner, 'board', legalTileFor(h.m, ps, owner));
  give(h.m, ps, owner, 'hand');
  const elite = ps.acquireChess(owner, { source: 'test' });
  assert.equal(ps.pieceView(elite).sellPrice, 2, '1 × 2');
  const prices = [];
  for (let i = 0; i < 4; i++) { h.m.dispatch(ps, 'onPrepEnd', {}); prices.push(ps.pieceView(elite).sellPrice); }
  assert.deepEqual(prices, [4, 6, 8, 8]);
  assert.deepEqual(h.logs.error, []);
});

test('third-season: an operator without a sale-price 特质 keeps the catalogue price through a merge', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  const sellKeys = ['SERVER_SELF_SELL_PRICE_DELTA', 'SERVER_SELF_SELL_PRICE_FIXED'];
  const plain = Object.values(data.chess).find((c) => c.visible && !c.isGolden && !c.isDiy
    && (c.garrisonIds || []).every((g) => !sellKeys.includes(data.garrisons[g]?.effectKey)));
  assert.ok(plain);
  give(h.m, ps, plain.chessId, 'board', legalTileFor(h.m, ps, plain.chessId));
  give(h.m, ps, plain.chessId, 'hand');
  const elite = ps.acquireChess(plain.chessId, { source: 'test' });
  assert.equal(elite.id, plain.goldenId);
  assert.equal(ps.pieceView(elite).sellPrice, undefined, 'no 特质 price: the client shows the table price');
  assert.deepEqual(h.logs.error, []);
});

test('third-season equipment-upgrade trait upgrades the actual equipped item at prep start', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  const p = give(h.m, ps, data.garrisons.garrison_84_a.owners[0], 'board', [10, 4]);
  const id = Object.values(data.items).find(i => !i.isGolden && i.itemType === 'EQUIP' && i.goldenId)?.id;
  const item = giveItem(h.m, ps, id);
  assert.deepEqual(h.m.handle('p_0', { t: 'g.equip', itemUid: item.uid, targetUid: p.uid }), { ok: true });
  h.m.dispatch(ps, 'onPrepStart', {});
  assert.equal(p.items[0].id, data.items[id].goldenId);
  assert.deepEqual(h.logs.error, []);
});

test('third-season SERVER_BATTLE_FIN traits receive settlement and count actual living operators', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  ps.board.clear();
  const p = give(h.m, ps, data.garrisons.garrison_163_a.owners[0], 'board', [10, 4]);
  const q = give(h.m, ps, data.garrisons.garrison_163_a.owners[0], 'board', [10, 5]);
  const bond = data.chess[p.id].bonds[0];
  ps.bondCountBonus[bond] = 6; ps.recompute();
  const before = ps.layers[bond] || 0;
  h.m.dispatch(ps, 'onBattleResult', { result: { unitsEnd: [{ uid: p.uid, alive: true }, { uid: q.uid, alive: false }] } });
  assert.equal(ps.layers[bond] - before, 2);
  assert.deepEqual(h.logs.error, []);
});

test('third-season guaranteed refresh charges stack and each refresh consumes only one', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  ps.shop.level = 6;
  const p = ps.acquireChess(data.garrisons.garrison_55_a.owners[0], { source: 'test' });
  h.m.dispatcher.triggerGarrisons(ps, p, 'SERVER_GAIN');
  assert.equal(ps.effects.find(e => e.key === 'effect:garrison_bond_refresh').params.count, 2);
  ps.shop.freeRefreshes = 2;
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(h.m.handle('p_0', { t: 'g.refresh' }), { ok: true });
    assert.ok(ps.shop.slots.some(s => s?.kind === 'chess' && data.chess[s.id].bonds.includes('kjeragShip')));
  }
  assert.equal(ps.effects.some(e => e.key === 'effect:garrison_bond_refresh'), false);
  assert.deepEqual(h.logs.error, []);
});

test('third-season battle inputs carry real waiting bench operators for replacement effects', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0'); ps.bandId = null;
  ps.board.clear(); ps.hand.fill(null);
  const owner = data.garrisons.garrison_58_a.owners[0];
  const source = give(h.m, ps, owner, 'board', [10, 4]);
  const reserve = give(h.m, ps, data.bonds.kazimierzShip.members.find(id => id !== owner));
  const input = ps.battleInput();
  const entry = input.units.find(u => u.uid === reserve.uid);
  assert.equal(entry.bondReserve, true);
  assert.equal(entry.commandReserve, true);
  assert.equal(typeof entry.skillIndex, 'number');
  setGameData(data);
  const bh = makeBattle({ data: new DataSource(data, null), players: [JSON.parse(JSON.stringify(input))], timeLimit: 120, autoFinish: false });
  bh.step(1);
  const actual = bh.b.allyUnits.find(u => u.uid === reserve.uid);
  assert.equal(actual.alive, false);
  bh.b.kill(bh.b.allyUnits.find(u => u.uid === source.uid));
  assert.equal(actual.alive, true);
  assert.equal(actual.tileR, 10);
  assert.equal(actual.tileC, 4);
  assert.equal(bh.b.errors.length, 0, JSON.stringify(bh.b.errors));
});

// ---------------------------------------------------------------------------------------------------------------------
// 回归：第三期「回复技力」特质与阿米娅授予的 235（act3autochess_gar_effect_ex_bond_cnt）
//   (1) 曾经调用引擎不存在的 skill.addSp，每次触发抛 TypeError 且一点都不回；这里断言 SP 数值真的变化。
//   (2) 235 让「卫戍/装备」驱动的层数增益额外 +extra_cnt，且非卫戍/装备驱动的增益不多给。

const B = (layers = 0, active = true) => ({ count: active ? 3 : 0, active, tier: active ? 1 : 0, layers });
/** A battle on the third-season data with board units (same construction as the other cases here). */
function fight(units, bonds = {}, roster = data) {
  setGameData(roster);
  const h = makeBattle({ data: new DataSource(roster, null), bonds, timeLimit: 60, autoFinish: false, units });
  h.step(1);
  return h;
}
const at = (h, row, col) => h.b.allyUnits.find((u) => u.kind === 'op' && u.tileR === row && u.tileC === col);
const skillStart = (h, u) => h.b.emit('skillStart', { unit: u, skill: u.skill, reason: 'test' });
const gains = (h) => h.result().perPlayer.p1.layerGains;

test('third-season 风丸 gains 不屈 on each form switch and knock-out, with a shared cap', () => {
  for (const [form, per, cap] of [['a', 2, 10], ['b', 4, 20]]) {
    const id = `chess_char_3_24_${form}`;
    const h = fight([{ chessId: id, row: 10, col: 4 }], { indomShip: B(0, false) });
    const u = h.unit(id);
    const hit = () => h.b.dealDamage({ source: null, target: u, amount: 1e9, type: 'true' });
    const layers = () => gains(h).indomShip || 0;

    hit();
    assert.equal(u.form, 'doll');
    assert.equal(layers(), 0, 'inactive bond');
    h.run(2);
    h.b.removeBuff(u, 'trait:substitute');
    h.run(2);

    Object.assign(h.b.getPlayer('p1').bonds.indomShip, B());
    hit();
    assert.equal(u.form, 'doll');
    assert.equal(layers(), per, 'entering the substitute immediately grants layers');
    assert.ok(h.runUntil(() => !u.trait.doll, 30));
    assert.equal(u.form, null);
    assert.equal(layers(), 2 * per, 'returning to the body immediately grants layers');
    h.run(2);
    hit();
    h.run(2);
    hit();
    assert.equal(h.hooksOf('death').filter(e => e.unit === u && e.reason === 'killed').length, 1);
    assert.equal(layers(), 4 * per, 'the switch and the actual knock-out each count once');
    if (!u.alive) assert.ok(h.b.redeploy(u, { free: true }));
    hit();
    assert.equal(layers(), cap);
    h.run(2);
    h.b.removeBuff(u, 'trait:substitute');
    assert.equal(layers(), cap);
    assert.equal(h.b.errors.length, 0);
  }
});

test('both third-season versions: 风丸 cannot add to existing 不屈 layers while it is inactive', () => {
  for (const roster of [data, hotfixData]) {
    for (const suffix of ['a', 'b']) {
      const [chessId] = roster.garrisons[`garrison_124_${suffix}`].owners;
      const h = fight([{ chessId, row: 10, col: 4 }], { indomShip: { ...B(20, false), count: 1 } }, roster);
      const u = h.unit(chessId);
      const hit = () => h.b.dealDamage({ source: null, target: u, amount: 1e9, type: 'true' });

      hit();
      assert.equal(u.form, 'doll');
      assert.ok(h.runUntil(() => !u.trait.doll, 30));
      h.run(2);
      hit();
      h.run(2);
      hit();
      assert.equal(u.alive, false);
      assert.deepEqual(gains(h), {});
      assert.equal(h.b.getPlayer('p1').bonds.indomShip.layers, 20);
      assert.deepEqual(h.b.errors, []);
    }
  }
});

test('third-season settlement re-simulates a report that gives 风丸 layers of inactive 不屈', t => {
  const h = prep({ clientCombat: true, clients: false, fake: true });
  const { m } = h;
  t.after(() => m.dispose());
  const ps = h.ps('p_0');
  give(m, ps, 'chess_char_3_24_a', 'board', legalTileFor(m, ps, 'chess_char_3_24_a'));
  assert.deepEqual(m.handle(ps.playerId, { t: 'g.ready', ready: true }), { ok: true });
  h.runToPhase('COMBAT');
  const f = m.fields.find(field => field.authority === ps.playerId);
  assert.equal(f.spec.players[0].bonds.indomShip.active, false);
  const staleResult = syntheticResult([ps.playerId]);
  staleResult.perPlayer[ps.playerId].layerGains.indomShip = 2;

  assert.deepEqual(m.handle(ps.playerId, { t: 'b.result', battleId: f.battleId, result: staleResult }), { ok: true });
  assert.equal(m.verifyStats.rejected, 1);
  assert.ok(h.logs.warn.some(line => line.includes('inactive layer bond')));
  assert.equal(f.mode, 'server');
  h.runToPhase('SETTLE');
  assert.equal(ps.layers.indomShip || 0, 0);
});

test('both third-season versions: 森蚺 and 烈夏 only add layers to active target bonds', () => {
  for (const roster of [data, hotfixData]) {
    const [eunectes] = roster.garrisons.garrison_162_a.owners;
    const [leto] = roster.garrisons.garrison_13_a.owners;
    const units = [{ chessId: eunectes, row: 10, col: 4 }, { chessId: leto, row: 10, col: 5 }];
    const bonds = { sargonShip: B(), indomShip: B(20, false), ursusShip: B(7, false) };
    const h = fight(units, bonds, roster);
    assert.deepEqual(gains(h), { sargonShip: roster.garrisons.garrison_162_a.bb.bond_add_count });
    assert.equal(h.b.getPlayer('p1').bonds.ursusShip.layers, 7);

    const active = fight(units, { ...bonds, ursusShip: B(7) }, roster);
    assert.equal(active.b.getPlayer('p1').bonds.ursusShip.layers, 11);
    assert.equal(gains(active).ursusShip, undefined, 'temporary layers do not settle as permanent');
  }
});
const snap = (o) => JSON.parse(JSON.stringify(o || {}));
const delta = (before, after) => Object.fromEntries([...new Set([...Object.keys(before), ...Object.keys(after)])]
  .filter((k) => (after[k] || 0) !== (before[k] || 0))
  .map((k) => [k, (after[k] || 0) - (before[k] || 0)]));

test('third-season SP gift: 莎草 44_a/233_a really gives the operator in front +2 SP (skillStart path)', () => {
  // 莎草 (chess_char_2_04_a) carries 44_a (useskill) which triggers 233_a (addsp, range 1-5 = the front tile).
  const h = fight([
    { chessId: 'chess_char_2_04_a', row: 10, col: 4, dir: 'RIGHT' },
    { chessId: 'chess_char_1_02_a', row: 10, col: 5, dir: 'RIGHT' },   // the operator in front of 莎草
    { chessId: 'chess_char_5_03_a', row: 11, col: 4, dir: 'RIGHT' },   // control: not in front, must not gain
  ]);
  const papyrs = at(h, 10, 4);
  const front = at(h, 10, 5);
  const side = at(h, 11, 4);
  assert.ok(papyrs && front && side);
  for (const u of [papyrs, front, side]) u.skill.sp = 0;

  skillStart(h, papyrs);

  assert.equal(front.skill.sp, 2, '身前一格干员 +2 点技力');
  assert.equal(papyrs.skill.sp, 0, '自身不在「身前一格」目标里');
  assert.equal(side.skill.sp, 0, '不在身前一格的干员不回复');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors.map((e) => String(e && e.message || e))));
});

test('third-season SP gift: the elite 莎草 44_b/233_b gives +4 SP (per-form blackboard)', () => {
  const h = fight([
    { chessId: 'chess_char_2_04_b', row: 10, col: 4, dir: 'RIGHT' },
    { chessId: 'chess_char_1_02_a', row: 10, col: 5, dir: 'RIGHT' },
  ]);
  const papyrs = at(h, 10, 4);
  const front = at(h, 10, 5);
  papyrs.skill.sp = 0;
  front.skill.sp = 0;
  skillStart(h, papyrs);
  assert.equal(front.skill.sp, 4, '精锐：身前一格干员 +4 点技力');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors.map((e) => String(e && e.message || e))));
});

test('third-season SP gift: 艾丽妮 167_a→169_a gives herself +3 SP when an enemy dies in range (death path)', () => {
  // 艾丽妮 (chess_char_5_03_a) carries 167_a (enemykilled_inrange) → 169_a (addsp range 0-1 = herself).
  const h = fight([{ chessId: 'chess_char_5_03_a', row: 10, col: 5, dir: 'RIGHT' }]);
  const irene = at(h, 10, 5);
  irene.skill.sp = 0;

  h.b.kill(h.spawn('enemy_1007_slime', { pos: [10, 6] }));   // her front tile (range 1-1)
  assert.equal(irene.skill.sp, 3, '范围内敌人被击倒 → 自身 +3 点技力');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors.map((e) => String(e && e.message || e))));

  h.b.kill(h.spawn('enemy_1007_slime', { pos: [10, 6] }));
  assert.equal(irene.skill.sp, 6, '再次击倒再 +3');
});

test('third-season granted 235 (阿米娅): a garrison-driven layer gain gets +extra_cnt, a plain bond gain does not', () => {
  const h = fight([
    { chessId: 'chess_char_5_26_a', row: 10, col: 4, dir: 'RIGHT' },   // 阿米娅: garrison_114_a grants 235_a to the front tile
    { chessId: 'chess_char_1_02_a', row: 10, col: 5, dir: 'RIGHT' },   // 艾丝黛尔: garrison_42_a 「开启技能时【萨尔贡】+1」
  ], { sargonShip: B(0) });
  const front = at(h, 10, 5);
  assert.ok(front);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors.map((e) => String(e && e.message || e))));

  // a garrison-reason gain: 42_a fires on 艾丝黛尔's skill start (1 base + 1 from 235)
  let before = snap(gains(h));
  skillStart(h, front);
  assert.deepEqual(delta(before, snap(gains(h))), { sargonShip: 2 }, '卫戍驱动的 +1 层 → 实际 +2（额外 +1）');

  // a non-garrison reason: no extra
  before = snap(gains(h));
  h.b.addLayers('p1', 'sargonShip', 3, 'bond', { source: front });
  assert.deepEqual(delta(before, snap(gains(h))), { sargonShip: 3 }, 'bond 驱动的增益不多给');
  assert.equal(h.b.errors.length, 0);
});

test('third-season granted 235: an item-driven gain also gets +extra_cnt, and the control without 阿米娅 stays at the base', () => {
  // with 阿米娅 in front of the gainer: item gains get the extra
  const h = fight([
    { chessId: 'chess_char_5_26_a', row: 10, col: 4, dir: 'RIGHT' },
    { chessId: 'chess_char_1_02_a', row: 10, col: 5, dir: 'RIGHT' },
  ], { sargonShip: B(0) });
  const front = at(h, 10, 5);
  let before = snap(gains(h));
  h.b.addLayers('p1', 'sargonShip', 1, 'item', { source: front });
  assert.deepEqual(delta(before, snap(gains(h))), { sargonShip: 2 }, 'item 驱动的 +1 层 → +2');

  // control: the same gain without 阿米娅 on the field → base amount only
  const c = fight([{ chessId: 'chess_char_1_02_a', row: 10, col: 5, dir: 'RIGHT' }], { sargonShip: B(0) });
  const cFront = at(c, 10, 5);
  before = snap(gains(c));
  skillStart(c, cFront);
  assert.deepEqual(delta(before, snap(gains(c))), { sargonShip: 1 }, '无 235 时只有基础 +1');
  before = snap(gains(c));
  c.b.addLayers('p1', 'sargonShip', 1, 'item', { source: cFront });
  assert.deepEqual(delta(before, snap(gains(c))), { sargonShip: 1 }, '无 235 时 item 增益不加额外层');
});

// ---------------------------------------------------------------------------------------------------------------------
// 回归：合成数（garrison_103_a/b「只需两名本干员即可合成精锐」）与 142/144 的目标（自身及周围四格的干员）
//   (1) mergeCountOverrides 是第二期按 chessId 写的表（风丸 chess_char_2_11_a → 2）。第三期重排了 chessId：星极
//       chess_char_2_19_a 携带 garrison_103_a，需 2 枚；云迹 chess_char_2_11_a 的官方文案没有这条规则，仍是默认 3。
//   (2) 142_a/b・144_a/b「使自身及周围四格的干员…」不像同族 146「周围八格的【阿戈尔】干员…」那样过滤盟约。

const OWN_BONDS = (u) => (u?.def?.raw?.bonds || u?.def?.bonds || []);
const buffOf = (u, gid) => (u.buffs || []).find((b) => String(b.key).startsWith('gar:' + gid));

test('third-season 103 merge counts: 星极 2 (its 特质 text), 云迹 stays the default 3 (the season-2 table does not follow)', () => {
  const h = prep();
  try {
    const gd = h.m.gd;
    // 星极: the official text of garrison_103_a is the rule — the third-season import carries no chess.upgradeNum.
    assert.equal(mergeCountFromTrait(data.garrisons.garrison_103_a.desc), 2, '文案：只需两名本干员即可合成精锐');
    assert.equal(gd.mergeCount('chess_char_2_19_a'), 2);
    assert.equal(gd.mergeCount('chess_char_2_19_b'), 0, '精锐形态不再合成（既有语义）');
    // 云迹: the version config still ships the 第二期 value for this id (风丸's), but this build's own records decide.
    assert.equal(data.config.economy.mergeCountOverrides.chess_char_2_11_a, 2, '第二期覆盖表原样留在版本 config 里');
    assert.equal(mergeCountFromTrait(data.garrisons.garrison_104_a.desc), 0, '云迹文案里没有两枚规则');
    assert.equal(gd.mergeCount('chess_char_2_11_a'), 3);
    // an ordinary operator with neither an upgradeNum nor a merge 特质 keeps the economy default
    assert.equal(gd.mergeCount('chess_char_2_01_a'), 3);
    assert.equal(gd.mergeCount('chess_char_2_01_a'), gd.economy.mergeCount);
    // both wordings of the text exist across the official tables (第二期 风丸 uses the digit form)
    assert.equal(mergeCountFromTrait('只需2个相同的本干员即可合成精锐'), 2);
    assert.equal(mergeCountFromTrait('攻击力和生命值+20%'), 0);
    assert.deepEqual(h.logs.error, []);
  } finally { h.m.dispose(); }
});

test('third-season 103 merge behaviour: 星极 is elite after the 2nd copy, 云迹 only after the 3rd', t => {
  const h = prep(); t.after(() => h.m.dispose());
  const ps = h.ps('p_0');
  ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null);
  assert.equal(ps.acquireChess('chess_char_2_19_a', { source: 'test' }).id, 'chess_char_2_19_a', '星极第 1 枚');
  assert.equal(ps.acquireChess('chess_char_2_19_a', { source: 'test' }).id, 'chess_char_2_19_b', '星极第 2 枚就合成精锐');
  ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null);
  for (const n of [1, 2]) {
    assert.equal(ps.acquireChess('chess_char_2_11_a', { source: 'test' }).id, 'chess_char_2_11_a', `云迹第 ${n} 枚`);
  }
  assert.equal(ps.acquireChess('chess_char_2_11_a', { source: 'test' }).id, 'chess_char_2_11_b', '云迹第 3 枚才合成精锐');
  assert.deepEqual(h.logs.error, []);
});

test('third-season 142_a / 144_a buff EVERY operator in the 4 neighbouring tiles, not only 【阿戈尔】', () => {
  const cases = [
    ['garrison_142_a', 'chess_char_3_10_a', (mods) => assert.equal(mods.aspd, 1, '攻击速度 +1')],
    ['garrison_144_a', 'chess_char_5_10_a', (mods) => assert.ok(Math.abs(mods.atkPct - 0.01) < 1e-6, `攻击力 +1%（${mods.atkPct}）`)],
  ];
  for (const [gid, holderId, checkMods] of cases) {
    const h = fight([
      { chessId: holderId, row: 10, col: 5, dir: 'RIGHT' },
      { chessId: 'chess_char_1_03_a', row: 11, col: 5, dir: 'RIGHT' },  // 【阿戈尔】邻格 (orthogonal)
      { chessId: 'chess_char_1_02_a', row: 10, col: 4, dir: 'RIGHT' },  // 非【阿戈尔】邻格（先前拿不到加成）
      { chessId: 'chess_char_5_03_a', row: 12, col: 5, dir: 'RIGHT' },  // 周围四格之外
    ], { egirShip: B(20) });
    const holder = at(h, 10, 5), egir = at(h, 11, 5), other = at(h, 10, 4), far = at(h, 12, 5);
    assert.ok(holder && egir && other && far, gid);
    assert.ok(OWN_BONDS(egir).includes('egirShip'), '邻格 A 是【阿戈尔】');
    assert.ok(!OWN_BONDS(other).includes('egirShip'), '邻格 B 不是【阿戈尔】');
    // 142/144 的触发文案是「部署时…」：重新部署深巡/乌尔比安，此时三个邻格都已在场（战斗开始时按格逐一出场，
    // 后出场的邻格本来就不在这次「部署时」的作用范围内）
    h.b.emit('deploy', { unit: holder });
    for (const [name, u] of [['自身', holder], ['【阿戈尔】邻格', egir], ['非【阿戈尔】邻格', other]]) {
      const b = buffOf(u, gid);
      assert.ok(b, `${gid}: ${name} 应获得加成`);
      checkMods(b.mods);
    }
    assert.equal(buffOf(far, gid), undefined, `${gid}: 周围四格之外不加成`);
    assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors.map(String)));
  }
});

test('third-season 146 still filters: only 【阿戈尔】 operators in the 8 surrounding tiles get the SP', () => {
  const h = fight([
    { chessId: 'chess_char_4_10_a', row: 10, col: 4, dir: 'RIGHT' },  // 62_a: 自身被击倒 → 146_a
    { chessId: 'chess_char_1_03_a', row: 10, col: 5, dir: 'RIGHT' },  // 【阿戈尔】，相邻
    { chessId: 'chess_char_5_03_a', row: 11, col: 5, dir: 'RIGHT' },  // 非【阿戈尔】，相邻
  ]);
  const shark = at(h, 10, 4), egir = at(h, 10, 5), other = at(h, 11, 5);
  assert.ok(shark && egir && other);
  for (const u of [shark, egir, other]) if (u.skill) u.skill.sp = 0;
  h.b.kill(shark);
  assert.equal(egir.skill.sp, 5, '周围八格【阿戈尔】+5 点技力');
  assert.equal(other.skill.sp, 0, '非【阿戈尔】不回复技力');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors.map(String)));
});
