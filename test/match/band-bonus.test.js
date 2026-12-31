// 复奏【二重奏】(band_bonus, effectId aceffect_band_76, data/versions/act3autochess-v3_1/bands.json):
// 「被动效果：每回合首次晋升精锐干员时，获得1次额外的晋升奖励」.
// The act3 record carries no buff ("buffs": []), so bandMetaHandler() builds no handler; server/sim/content/bands/meta.js
// registers band_bonus by hand. PlayerState._mergeChess() pushes the ordinary promotion reward and then dispatches
// 'onMerge' (server/match/player/acquire.js), so the extra pick-one queues behind it in ps.offers (the client shows the
// first one as shop.rewardOffer with `queued`). An equipment merge dispatches 'onMerge' with kind 'item' and earns none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { createRegistry } from '../../server/match/effectsMeta.js';
import { MAX_OFFER_SLOTS } from '../../server/match/player/common.js';
import { bandMetaHandler } from '../../server/sim/content/bands/meta.js';
import { PHASE } from '../../shared/constants.js';
import { makeMatch, give, giveItem } from './harness.js';

const QUIET = { warn() {}, error() {}, info() {} };
// 复奏 only exists in the third season's data; act3's rooms are the multi (同盟) modes, hence mode 'coop'.
const data = getVersionData('act3autochess@V3_1', { log: QUIET });
// registerMeta() walks gameData().bands, so the season's data must be the sim's view before the registry is built.
setGameData(data);
const REG = createRegistry({ log: QUIET });
const BAND = 'band_bonus';
const CONTROL = 'band_amiya'; // 阿米娅: no merge hook — the comparison case

/** A 同盟 NORMAL match at PREP R1 in which p_0 really picked `bandId` in the strategy draft. */
function prep(t, bandId = BAND, seed = 21) {
  const h = makeMatch({ data, mode: 'coop', difficulty: 'NORMAL', humans: 1, fake: true, seed, registry: REG }).start();
  t.after(() => h.m.dispose());
  const m = h.m;
  assert.deepEqual(m.handle('p_0', { t: 'g.infoReady', setupRevision: 0 }), { ok: true });
  h.runToPhase(PHASE.BAND_DRAFT);
  assert.deepEqual(m.handle('p_0', { t: 'g.band', bandId }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.allianceDiyReady' }), { ok: true });
  h.runToPhase(PHASE.PREP, 1);
  const ps = h.ps('p_0');
  assert.equal(ps.bandId, bandId);
  clearChess(ps);
  ps.funds = 100;
  return { h, m, ps };
}

/** Return every owned chess's pool copies and empty the hand/board (a known starting point for a merge). */
function clearChess(ps) {
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.recompute();
}

/** Tier-1 operators this version's match pool still has at least 3 copies of (sorted for determinism). */
function tier1Ids(m) {
  return Object.values(m.gd.raw.chess)
    .filter((c) => c && c.chessId && c.tier === 1 && !c.isGolden && c.visible && m.pool.left(c.chessId) >= 3)
    .map((c) => c.chessId)
    .sort();
}

/** 三合一: two copies in the hand + the third bought from slot 0 → the elite merge (and its reward offers). */
function mergeOne(m, ps, id) {
  give(m, ps, id, 'hand');
  give(m, ps, id, 'hand');
  ps.shop.slots[0] = { kind: 'chess', id, basePrice: m.gd.chessPrice(id), frozen: false, sold: false };
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
}

/** The promotion reward tier the ordinary merge offer rolls: 调度中心等级 + rewardOffer().tierOffset. */
const rewardTier = (m, ps) => Math.min(ps.shop.level + m.gd.rewardOffer().tierOffset, m.gd.rewardOffer().maxTier);

test('band_bonus is data-driven: its record carries the official key promote_char_extra_award (bb: n 1 / count 1)', () => {
  const rec = data.bands[BAND];
  assert.deepEqual(rec.buffs.map((b) => b.key), ['promote_char_extra_award'], '官方黑板 key');
  assert.equal(rec.buffs[0].bb.n, 1, '每回合次数');
  assert.equal(rec.buffs[0].bb.count, 1, '额外奖励次数');
  assert.ok(bandMetaHandler(BAND) !== null, 'bandMetaHandler() builds the handler from the key');
  assert.ok(REG.has(`band:${BAND}`), 'registerMeta() registered it');
  assert.equal(typeof REG.get(`band:${BAND}`).onMerge, 'function');
});

test('复奏【二重奏】: the first chess merge of a round queues one extra promotion reward; a second merge in the same round does not; the next round starts over', (t) => {
  const { h, m, ps } = prep(t);
  const ids = tier1Ids(m);
  assert.ok(ids.length >= 2, 'two distinct tier-1 operators for two merges');
  const tier = rewardTier(m, ps);

  mergeOne(m, ps, ids[0]);
  assert.equal(ps.stats.merges, 1);
  assert.equal(ps.offers.length, 2, 'the ordinary promotion reward + one 二重奏 reward — 1 more than without the strategy');
  assert.deepEqual(ps.offers.map((o) => o.source), ['merge', 'merge']);
  assert.deepEqual(ps.offers.map((o) => o.label), [null, null], 'both are promotion rewards: the shop bar keeps 晋升奖励 (no label)');
  assert.deepEqual(ps.offers.map((o) => o.tier), [tier, tier], 'the extra one rolls the ordinary promotion tier');
  for (const offer of ps.offers) {
    assert.equal(offer.slots.length, Math.min(m.gd.rewardOffer().count, MAX_OFFER_SLOTS));
    for (const slot of offer.slots) {
      assert.equal(slot.kind, 'chess');
      assert.equal(slot.price, 0);
      assert.ok(m.gd.chess(slot.id), slot.id);
    }
  }
  assert.equal(ps.counters['band:band_bonus:merges'], 1, 'the round counter marks the first merge');
  assert.equal(ps.counters['band:band_bonus:merges:r'], 1);

  mergeOne(m, ps, ids[1]);
  assert.equal(ps.stats.merges, 2);
  assert.equal(ps.offers.length, 3, 'the second merge of the round queues only its own promotion reward');
  assert.equal(ps.offers[2].label, null, 'no 二重奏 reward');
  assert.equal(ps.counters['band:band_bonus:merges'], 2, 'the second merge is counted, and past the first');

  // the next round: bumpRound's lazy per-round counter starts again
  assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
  h.runToPhase(PHASE.PREP, 2);
  assert.equal(ps.bandId, BAND, 'the strategy is kept');
  clearChess(ps);
  mergeOne(m, ps, tier1Ids(m)[0]);
  assert.equal(ps.offers.length, 5, 'R2 first merge: the ordinary reward + the extra one again');
  assert.equal(ps.offers[4].label, null, 'the extra reward is a promotion reward again');
  assert.equal(ps.counters['band:band_bonus:merges:r'], 2);
  assert.equal(ps.counters['band:band_bonus:merges'], 1, 'the per-round count restarted');
});

test('control (no 复奏): a chess merge queues only the ordinary promotion reward, one per merge', (t) => {
  const { m, ps } = prep(t, CONTROL);
  const ids = tier1Ids(m);
  mergeOne(m, ps, ids[0]);
  assert.equal(ps.offers.length, 1, 'exactly the ordinary promotion reward');
  assert.equal(ps.offers[0].source, 'merge');
  assert.equal(ps.offers[0].label, null);
  mergeOne(m, ps, ids[1]);
  assert.equal(ps.offers.length, 2, 'one per merge, nothing extra');
});

test('复奏【二重奏】: an equipment merge (onMerge kind "item") earns no extra promotion reward', (t) => {
  const { m, ps } = prep(t);
  const kinds = [];
  const orig = m.dispatch.bind(m);
  m.dispatch = (who, hook, ev, ...rest) => {
    if (hook === 'onMerge') kinds.push(ev && ev.kind);
    return orig(who, hook, ev, ...rest);
  };
  giveItem(m, ps, 'chess_item_1_02_e_a');
  const golden = ps.acquireItem('chess_item_1_02_e_a', { source: 'grant' });
  assert.equal(golden && golden.id, 'chess_item_1_02_e_b', 'the identical pair merged into the golden item');
  assert.equal(ps.stats.itemMerges, 1);
  assert.deepEqual(kinds, ['item'], 'the equipment merge did dispatch onMerge — the handler filters its kind');
  assert.equal(ps.offers.length, 0, 'neither the ordinary promotion reward nor the extra one');
  assert.equal(ps.counters['band:band_bonus:merges'] ?? 0, 0, 'the per-round count is untouched');
});

test('复奏【二重奏】: the extra reward is queued behind the ordinary one and is shown (and pickable) after it', (t) => {
  const { m, ps } = prep(t);
  mergeOne(m, ps, tier1Ids(m)[0]);
  const first = ps.privateView().shop.rewardOffer;
  assert.equal(first.label, null, 'the ordinary promotion reward is displayed first');
  assert.equal(first.queued, 1, 'one more offer waits behind it');
  assert.deepEqual(m.handle('p_0', { t: 'g.reward', idx: 0 }), { ok: true });
  assert.equal(ps.offers.length, 1);
  const extra = ps.privateView().shop.rewardOffer;
  assert.equal(extra.source, 'merge', 'the client sees an ordinary promotion-reward offer');
  assert.equal(extra.label, null, 'and names it 晋升奖励, not a special offer');
  assert.equal(extra.queued, 0);
  assert.deepEqual(m.handle('p_0', { t: 'g.reward', idx: 0 }), { ok: true });
  assert.equal(ps.offers.length, 0, 'both rewards were picked');
});
