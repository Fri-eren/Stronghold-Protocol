// Fixed-pool capacity rules: 4 / 8 / 10 / 16 / 20 seats, group layouts and per-group copies.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BASE_SEATS, MAX_SEATS, DEFAULT_SEATS, ROOM_CAPACITIES, MAX_DRAFT_CARDS } from '../../shared/constants.js';
import {
  poolGroupSizes, poolCopyScale, uniteRoundLimit, coopHiddenLayerThreshold, coopDraftCardCount, PLAYER_CAPACITY_VERSION,
} from '../../shared/playerCapacity.js';
import { createPoolGroups, shuffleSeats } from '../../server/match/pool.js';
import { GameData } from '../../server/match/gamedata.js';
import { helperOrder, nextUnitePlan, uniteReserveHelpers } from '../../server/match/unite.js';
import { makeMatch, DATA } from './harness.js';
import { PHASE } from '../../shared/constants.js';

test('capacity constants: 20 is the hard cap, 4 is the baseline and the room default', () => {
  assert.equal(BASE_SEATS, 4);
  assert.equal(MAX_SEATS, 20);
  assert.equal(DEFAULT_SEATS, 4);
  assert.deepEqual(ROOM_CAPACITIES, [4, 8, 10, 16, 20]);
  assert.equal(MAX_DRAFT_CARDS, 6);
  assert.equal(coopDraftCardCount(), 6);
  assert.ok(PLAYER_CAPACITY_VERSION);
});

test('fixed pool groups: one pool for 1–5, then the approved seat-ordered layouts', () => {
  assert.deepEqual(poolGroupSizes(1), [1]);
  assert.deepEqual(poolGroupSizes(4), [4]);
  assert.deepEqual(poolGroupSizes(5), [5]);
  assert.deepEqual(poolGroupSizes(6), [4, 2]);
  assert.deepEqual(poolGroupSizes(8), [4, 4]);
  assert.deepEqual(poolGroupSizes(9), [4, 4, 1]);
  assert.deepEqual(poolGroupSizes(10), [4, 4, 2]);
  assert.deepEqual(poolGroupSizes(13), [4, 4, 4, 1]);
  assert.deepEqual(poolGroupSizes(20), [4, 4, 4, 4, 4]);
  assert.throws(() => poolGroupSizes(21), RangeError);
  assert.equal(poolCopyScale(4), 1);
  assert.equal(poolCopyScale(5), 1.25);
});

test('grouped pools, 20-player boss HP and hidden-core threshold scale with the room', () => {
  const gd = new GameData(DATA, 'mode_multi_normal');
  const groups = createPoolGroups(gd, Array.from({ length: 20 }, (_, i) => ({ seat: i, playerId: `p_${i}` })));
  assert.equal(groups.length, 5);
  assert.deepEqual(groups.map((g) => g.playerIds.length), [4, 4, 4, 4, 4]);
  assert.ok(groups.every((g) => g.pool.entries.size > 0));
  assert.ok(groups[0].itemPool);
  assert.equal(uniteRoundLimit(groups.length), 5);
  assert.equal(uniteRoundLimit(2), 2);
  assert.equal(coopHiddenLayerThreshold(40, 20), 200);
});

test('shuffleSeats: the occupied numbers are permuted, and nothing happens without a stream or with one seat', () => {
  const rng = { shuffle: (a) => a.slice().reverse() };
  const four = Array.from({ length: 4 }, (_, i) => ({ seat: i, playerId: `p_${i}` }));
  shuffleSeats(four, rng);
  assert.deepEqual(four.map((s) => s.seat), [3, 2, 1, 0], 'same players, permuted numbers');
  assert.deepEqual(four.map((s) => s.playerId), ['p_0', 'p_1', 'p_2', 'p_3'], 'the players themselves stay');
  const untouched = Array.from({ length: 4 }, (_, i) => ({ seat: i }));
  shuffleSeats(untouched, null);
  assert.deepEqual(untouched.map((s) => s.seat), [0, 1, 2, 3], 'no stream: the old numbers');
  const solo = [{ seat: 0 }];
  shuffleSeats(solo, { shuffle: () => { throw new Error('must not draw'); } });
  assert.equal(solo[0].seat, 0, 'one seat has nothing to shuffle');
});

test('co-op rooms pick Unite helpers randomly from the perfect players with units', () => {
  const gd = { unite: { maxHelpers: 2 } };
  const player = (id, seat, layers, units) => ({ playerId: id, seat, deployCount: units, board: new Map(),
    layers: { soloShip: layers }, bonds: { soloShip: { active: true, layers } }, pendingLayerGains: null });
  const players = [player('p_0', 0, 30, 4), player('p_1', 1, 20, 3), player('p_2', 2, 10, 2)];
  const empty = player('p_3', 3, 999, 0);
  const m = { gd, poolGroups: [{}, {}, {}], seed: 1, round: 4, battlePrefix: 'x' };
  assert.deepEqual(helperOrder(m, players, new Map()).map((p) => p.playerId), ['p_1', 'p_0', 'p_2']);
  assert.deepEqual(helperOrder({ ...m, seed: 4 }, players, new Map()).map((p) => p.playerId), ['p_1', 'p_2', 'p_0']);
  assert.ok(!helperOrder(m, [...players, empty], new Map()).some((p) => p.playerId === 'p_3'), 'an empty board is never a helper');
});

test('a large room ends with one shared result frame instead of one per player', () => {
  const h = makeMatch({ humans: 6, seed: 7, fake: true, botRehearsal: 0 }).start();
  h.m.finish({ victory: false, reason: 'test' });
  const shared = h.lastBc('m.result');
  assert.ok(shared, 'the shared result is broadcast');
  assert.equal(shared.playerId, undefined, 'no per-viewer copy is needed');
  assert.equal(h.sent.filter(([, msg]) => msg.t === 'm.result').length, 0, 'no unicast result burst');
  h.m.dispose();
});

test('Unite continues with unused helpers only while enemies remain', () => {
  const ps = (id) => ({ playerId: id, alive: true, left: false });
  const plan = {
    round: 1, roundsMax: 3, perRound: 2, helpers: [ps('a'), ps('b')], reserveHelpers: [ps('c'), ps('d')], usedHelpers: [],
    leakers: [ps('a')], leaked: [{ enemyKey: 'e', sourcePlayerId: 'a', lpr: 1, mods: null, tag: null, bounty: null }],
    notReentered: new Map(), history: [], skipVotes: new Set(), skipRemaining: false,
  };
  assert.deepEqual(uniteReserveHelpers(plan).map((p) => p.playerId), ['c', 'd']);
  const next = nextUnitePlan(plan, { perPlayer: { x: { leaked: [{ enemyKey: 'e', sourcePlayerId: 'a', counted: true }] } }, unspawned: [] });
  assert.equal(next.round, 2);
  assert.deepEqual(next.helpers.map((p) => p.playerId), ['c', 'd']);
  assert.equal(next.leaked[0].sourcePlayerId, 'a');
  plan.skipRemaining = true;
  assert.equal(nextUnitePlan(plan, { perPlayer: {}, unspawned: [] }), null);
});

test('an 8-player match drafts two fixed groups in parallel and shares no pick inside a group', () => {
  const seats = Array.from({ length: 8 }, (_, i) => ({ seat: i, playerId: `p_${i}`, name: `P${i}`, isBot: false, connected: true }));
  const h = makeMatch({ mode: 'coop', seats, seed: 13 }).start();
  const m = h.m;
  for (const s of seats) m.handle(s.playerId, { t: 'g.infoReady' });
  h.sched.advance(1);
  assert.equal(m.phase, PHASE.BAND_DRAFT);
  assert.equal(m.poolGroups.length, 2);
  assert.equal(m.draft.groups.length, 2);
  assert.deepEqual(m.draft.groups.map((g) => g.playerIds.length), [4, 4]);
  for (let guard = 0; guard < 16; guard++) {
    let acted = false;
    for (const g of m.draft.groups) {
      const pid = g.done ? null : g.order[g.idx];
      if (!pid) continue;
      const band = m.gd.bandIds().find((b) => !m.bandTaken(b, pid));
      assert.equal(m.handle(pid, { t: 'g.band', bandId: band, draftId: m.draft.id, groupId: g.id }).ok, true);
      acted = true;
    }
    if (!acted) break;
  }
  assert.equal(Object.keys(m.draft.picks).length, 8);
  for (const g of m.draft.groups) {
    const picks = Object.values(g.picks);
    assert.equal(new Set(picks).size, picks.length, `group ${g.id} has no duplicate strategy`);
  }
  m.dispose();
});
