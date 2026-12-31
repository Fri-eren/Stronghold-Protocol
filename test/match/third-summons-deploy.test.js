// Third-season summon bench regression (user feedback 2026-11-18). Official mode: a manually deployable summon
// joins the hand only once its owner stands on the board — PRTS 卫戍协议/帮助 §战斗部署 "如果部署的干员拥有可手动部署的
// 附属召唤物，则该召唤物会立刻加入手牌区 … 根据召唤物部署数量上限（非初始持有量），发送等量召唤物至手牌区". The
// 2026-11-14 third-season special case (shared/benchSlots.js separateBench, act3autochess@V3_1) also granted them on
// the gain, so a bought operator and its summons appeared together in the 整备区. This suite pins the ordinary rule on
// the third-season data: none on the gain / merge / promote / withdrawal / round start of a bench copy, the stack on
// the deployment. The independent 10-operator + 5-equipment capacity and the benchSlot display stay unchanged
// (test/content/third-equipment-bench.test.js), and a summon is still an operator-region hand card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { makeMatch, legalTileFor } from './harness.js';
import { benchCapacity, benchKind } from '../../shared/benchSlots.js';

const data = getVersionData('act3autochess@V3_1');
const NIGHTINGALE = Object.values(data.chess).find(c => c.name === '夜莺' && !c.isGolden).chessId;
const BIRD = 'token_10003_cgbird_bird'; // 夜莺's 幻影 (a manually deployed summon)
const DIONYSUS = Object.values(data.chess).find(c => c.name === '酒神' && !c.isGolden).chessId; // skill 1 makes its 召唤物

/** A third-season match waiting in PREP R1 with an empty board and bench. */
function prep(t, seed = 7) {
  const h = makeMatch({ data, humans: 1, seed }).start();
  t.after(() => h.m.dispose());
  h.m.enterBandDraft();
  assert.deepEqual(h.m.handle('p_0', { t: 'g.band', bandId: 'band_amiya' }), { ok: true });
  assert.deepEqual(h.m.handle('p_0', { t: 'g.allianceDiyReady' }), { ok: true });
  h.runToPhase('PREP');
  const m = h.m, ps = h.ps('p_0');
  ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null);
  ps.recompute();
  return { h, m, ps };
}

/** Every summon piece of `owner` (placed or stacked). */
const tokensOf = (ps, owner) => [...ps.board.values(), ...ps.hand, ...ps.temp]
  .filter(p => p && p.kind === 'token' && p.ownerUid === owner.uid);

/** The summon count `owner`'s current loadout asks for. */
const summonCount = (ps, owner) => ps.gd.placeableTokens(owner.id, ps.loadoutFor(ps.gd.chess(owner.id)))
  .reduce((n, t) => n + t.count, 0);

/** Deploy `piece` on its first legal tile through the prep intent. */
function deploy(ps, piece) {
  const tile = legalTileFor(ps.m, ps, piece.id);
  assert.ok(tile, `${piece.id}: a legal tile`);
  assert.deepEqual(ps.move(piece.uid, { area: 'board', row: tile[0], col: tile[1] }, 'RIGHT'), { ok: true });
  return tile;
}

test('third-season: a shop-bought summoner keeps the 整备区 clear; the deployment sends its summon stack', t => {
  const { h, ps } = prep(t);
  ps.funds = 100;
  const slot = ps.shop.slots.findIndex(s => s && s.kind === 'chess');
  assert.ok(slot >= 0, 'a chess slot is on sale');
  ps.shop.slots[slot] = { kind: 'chess', id: NIGHTINGALE, basePrice: 3 };
  assert.deepEqual(ps.buy(slot), { ok: true }, 'the 调度中心 sells 夜莺');
  const owner = ps.hand.find(p => p && p.kind === 'chess' && p.id === NIGHTINGALE);
  assert.ok(owner, 'the bought 夜莺 waits in the 整备区');
  assert.deepEqual(tokensOf(ps, owner), [], 'no summon card before the deployment');
  assert.equal(ps.hand.length, 15, 'the independent operator / equipment regions are unchanged');
  deploy(ps, owner);
  const tokens = tokensOf(ps, owner);
  assert.equal(tokens.length, 1, 'one stack per summon type');
  assert.equal(tokens[0].id, BIRD);
  assert.equal(tokens.reduce((n, p) => n + (p.count || 1), 0), summonCount(ps, owner));
  assert.equal(ps.find(tokens[0].uid).area, 'hand', 'a summon is a 整备区 card');
  assert.equal(benchKind(tokens[0]), 'operator', 'a summon stays an operator-region card');
  assert.ok(tokens[0].benchSlot >= 0 && tokens[0].benchSlot < benchCapacity('chess'), 'it takes an operator pad');
  assert.deepEqual(h.logs.error, []);
  h.invariants();
});

test('third-season: a bench merge brings no summon card; the deployed elite gets its own stack', t => {
  const { h, ps } = prep(t);
  const need = ps.gd.mergeCount(NIGHTINGALE);
  let gained = null;
  for (let i = 0; i < need; i++) gained = ps.acquireChess(NIGHTINGALE, { fromPool: false, silent: true }) || gained;
  const elite = gained && ps.gd.isGolden(gained.id) ? gained : ps.allChess().find(p => ps.gd.isGolden(p.id));
  assert.ok(elite, `${need} copies merge into the elite`);
  assert.ok(ps.hand.includes(elite), 'the merge consumed bench copies: the elite waits in the 整备区');
  assert.deepEqual(tokensOf(ps, elite), [], 'no summon card for a bench elite');
  deploy(ps, elite);
  assert.equal(tokensOf(ps, elite).reduce((n, p) => n + (p.count || 1), 0), summonCount(ps, elite));
  assert.deepEqual(h.logs.error, []);
});

test('third-season: promoting a bench summoner grants nothing; the deployment sends the elite stack', t => {
  const { h, ps } = prep(t);
  const piece = ps.acquireChess(NIGHTINGALE, { fromPool: false, silent: true });
  assert.equal(ps.promote(piece), true);
  assert.ok(ps.gd.isGolden(piece.id), 'promoted in place');
  assert.deepEqual(tokensOf(ps, piece), [], 'a promotion on the bench grants no summon card');
  deploy(ps, piece);
  assert.equal(tokensOf(ps, piece).reduce((n, p) => n + (p.count || 1), 0), summonCount(ps, piece));
  assert.deepEqual(h.logs.error, []);
});

test('third-season: promoting a deployed summoner tops its stack up to the current limit', t => {
  const { h, m, ps } = prep(t);
  m.disabledBonds = new Set();
  const piece = ps.acquireChess(DIONYSUS, { fromPool: false, silent: true });
  const base = ps.gd.baseIdOf(piece.id);
  // No third-season summoner's elite limit is above its normal one (every 召唤物 record keeps one deployLimit), so the
  // "the new limit is larger" delta is made here by the selected skill: 酒神's skill 1 carries a placeable summon, skill 0
  // none (the elite-delta case itself is pinned on the default data by test/match/feedback5-promote-summons.test.js).
  assert.equal(ps.setLoadout({ [base]: { skill: 0 } }), true);
  deploy(ps, piece);
  assert.deepEqual(tokensOf(ps, piece), [], 'deployed under a loadout without a summon');
  // the board promotion reconciles the piece against its current limit (promote → _reconcileTokensFor, the kept branch)
  assert.equal(ps.setLoadout({ [base]: { skill: 1 } }), true);
  assert.equal(ps.promote(piece), true);
  assert.ok(ps.gd.isGolden(piece.id), 'promoted in place on the board');
  assert.ok(summonCount(ps, piece) > 0, 'the new limit is above the deployed count');
  assert.equal(tokensOf(ps, piece).reduce((n, p) => n + (p.count || 1), 0), summonCount(ps, piece),
    'the board promotion tops the stack up');
  assert.deepEqual(h.logs.error, []);
});

test('third-season: a withdrawal removes the summons and the next round start leaves a bench copy empty', t => {
  const { h, ps } = prep(t);
  const owner = ps.acquireChess(NIGHTINGALE, { fromPool: false, silent: true });
  deploy(ps, owner);
  assert.ok(tokensOf(ps, owner).length > 0, 'deployed: its stack is in the 整备区');
  const idx = ps.hand.findIndex(p => p == null);
  assert.deepEqual(ps.move(owner.uid, { area: 'hand', idx }), { ok: true });
  assert.deepEqual(tokensOf(ps, owner), [], 'its summons leave with the withdrawal');
  // the round start tops up BOARD owners only (PlayerState.startRound; Match.startRound runs it for every player)
  ps.startRound(2);
  assert.deepEqual(tokensOf(ps, owner), [], 'a bench summoner is not refilled at the round start');
  deploy(ps, owner);
  assert.ok(tokensOf(ps, owner).length > 0, 'redeploying sends them again');
  // …while a BOARD owner is still topped up at the round start (PRTS "干员所属召唤物会于下一回合返还")
  ps.removeTokensOf(owner.uid);
  assert.deepEqual(tokensOf(ps, owner), [], 'a prep deadline may remove a board owner\'s stack');
  ps.startRound(3);
  assert.ok(tokensOf(ps, owner).length > 0, 'a deployed summoner is refilled at the round start');
  assert.deepEqual(h.logs.error, []);
});
