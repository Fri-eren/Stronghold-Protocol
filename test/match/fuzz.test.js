// Protocol fuzz: random VALID-SHAPED intents (they pass shared/protocol.js validateC2S) in random phases, random
// disconnects/reconnects/leaves and random time jumps never throw, always answer { ok } or { error: ERR.* }, never
// report an internal error and never corrupt the invariants (pool accounting, funds, slots, legality, merges).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateC2S, C2S } from '../../shared/protocol.js';
import { TEST_COMMANDS } from '../../shared/testMode.js';
import { ERR, EMOTES } from '../../shared/constants.js';
import { createRng } from '../../server/sim/rng.js';
import { DATA, makeMatch, checkInvariants } from './harness.js';

// Chat is handled by Lobby before the simulation (covered in test/chat.test.js).
const GAME = Object.keys(C2S).filter((t) => t.startsWith('g.') && !['g.leave', 'g.chat'].includes(t));
const BANDS = Object.keys(DATA.bands);
const ONLY_SEED = process.env.MATCH_FUZZ_SEED === undefined ? null : Number(process.env.MATCH_FUZZ_SEED);
assert.ok(ONLY_SEED === null || (Number.isInteger(ONLY_SEED) && ONLY_SEED >= 1 && ONLY_SEED <= 0xffffffff),
  'MATCH_FUZZ_SEED must be an integer between 1 and 4294967295');

function randomIntent(rng, m, ps) {
  const t = rng.pick(GAME);
  const pieces = [];
  if (ps) {
    for (const p of [...ps.board.values(), ...ps.hand, ...ps.temp]) {
      if (!p) continue;
      pieces.push(p.uid);
      for (const it of p.items || []) pieces.push(it.uid);
    }
  }
  const uid = () => (pieces.length && rng() < 0.8 ? rng.pick(pieces) : 1 + rng.int(5000));
  const to = () => (rng() < 0.6 ? { area: 'board', row: rng() < 0.8 ? 9 + rng.int(4) : rng.int(19), col: rng() < 0.8 ? 2 + rng.int(9) : rng.int(21) } : { area: 'hand', idx: rng.int(10) });
  switch (t) {
    case 'g.infoReady': return { t, setupRevision: m.setupRevision ?? 0 };
    case 'g.rerollVote': return { t, voteId: m.setupVote?.id ?? 1 + rng.int(10), agree: rng() < 0.5 };
    case 'g.band': return { t, bandId: rng() < 0.8 ? rng.pick(BANDS) : rng.pick(['constructor', '__proto__', 'band_x', 'a'.repeat(64)]) };
    case 'g.buy': return { t, slot: rng.int(16) };
    case 'g.sell': case 'g.destroy': return { t, uid: uid() };
    case 'g.move': return { t, uid: uid(), to: to() };
    case 'g.equip': return { t, itemUid: uid(), targetUid: uid() };
    case 'g.art': return { t, itemUid: uid(), row: rng.int(19), col: rng.int(21) };
    case 'g.reward': case 'g.choice': return { t, idx: rng.int(6) };
    case 'g.ready': return { t, ready: rng() < 0.4 };
    case 'g.emote': return { t, id: rng.pick(EMOTES) };
    case 'g.watch': return { t, fieldId: rng.pick(['n:p_0', 'n:p_1', 'n:ai_0', 'u', 'b1', 'b2', 'zz', '']) };
    case 'g.autoplay': return { t, on: rng() < 0.05 };
    case 'g.pause': return { t, on: rng() < 0.5 };
    // 投票移出 (kickVote.js) and 联防 skip vote: valid shapes whatever the phase; the match answers WRONG_PHASE / NOT_IN_ROOM
    case 'g.kickVote': return { t, targetId: rng.pick([...m.players.keys(), 'p_absent']) };
    case 'g.kickBallot': return { t, voteId: 1 + rng.int(10), agree: rng() < 0.5 };
    case 'g.uniteSkipVote': return { t, ...(rng() < 0.5 ? { voteId: 'skip' + rng.int(10) } : {}) };
    // the solo opening (0.3.x 第一期 solo preparation): refused outside soloSetup's phases, the shape stays valid
    case 'g.soloBonds': return { t, group: rng.int(2), setupRevision: m.setupRevision ?? 0 };
    case 'g.soloRoster': return { t, roster: { 5: rng() < 0.5 ? [{ charId: 'char_003_kalts', skillIndex: rng.int(3) }] : [], 6: [] } };
    case 'g.soloDiy': return { t, indices: { 5: [], 6: [] } };
    case 'g.command': return { t, bandId: rng.pick(BANDS), revision: m.setupRevision ?? 0, round: 1 + rng.int(5) };
    // Developer console / test mode: refused unless this match was created as a test (this fuzz match never is) — the
    // shape still has to be valid, and the host-seat check happens after the shape is parsed.
    case 'g.test': return { t, cmd: rng.pick(TEST_COMMANDS) };
    // Developer console: refused unless the room opted in (this fuzz match never does) — the shape still has to be valid.
    case 'g.console': return { t, kind: rng.pick(['chess', 'item', 'bond']), id: rng.pick(['chess_char_5_02_a', 'chess_item_5_02_e_a', 'bond_1', 'nope']),
      ...(rng() < 0.5 ? { amount: 1 + rng.int(20) } : {}) };
    default: return { t };
  }
}

function fuzzOne(seed, { fake, rules = null }, context = {}) {
  const rng = createRng(seed * 7919);
  const mode = rng() < 0.3 ? 'solo' : 'coop';
  const difficulty = rng.pick(['FUNNY', 'NORMAL', 'HARD', 'ABYSS']);
  const humans = mode === 'solo' ? 1 : 1 + rng.int(3);
  const bots = mode === 'solo' ? 0 : rng.int(3);
  // the printed failure diagnostic names the whole match configuration (test/match/fuzz-diagnostics.test.js)
  Object.assign(context, { mode, difficulty, humans, bots });
  const h = makeMatch({ mode, difficulty, humans, bots, seed, fake, rules, captureFrames: false, checkFrames: true, script: () => ({ duration: 2 + rng.int(6), leaks: {} }) });
  const m = h.m;
  m.start();
  const humanIds = [...m.players.values()].filter((p) => !p.isBot).map((p) => p.playerId);
  let intents = 0;
  for (let step = 0; step < 2500 && h.ended == null; step++) {
    const r = rng();
    const pid = rng.pick(humanIds);
    const ps = m.players.get(pid);
    if (r < 0.82) {
      const msg = randomIntent(rng, m, ps);
      assert.equal(validateC2S(msg), null, `fuzz produced an invalid message ${JSON.stringify(msg)}`);
      const res = m.handle(pid, msg);
      intents++;
      assert.ok(res && (res.ok === true || (typeof res.error === 'string' && Object.hasOwn(ERR, res.error))), `bad reply ${JSON.stringify(res)} to ${JSON.stringify(msg)}`);
      assert.notEqual(res.error, ERR.INTERNAL, `internal error on ${JSON.stringify(msg)}`);
    } else if (r < 0.85) {
      m.onDisconnect(pid);
    } else if (r < 0.88) {
      m.onReconnect(pid);
    } else if (r < 0.882 && humanIds.filter((id) => !m.players.get(id).left).length > 1) {
      m.onLeave(pid);
    } else if (r < 0.96) {
      h.sched.advance(rng.int(3000));
    } else {
      for (let k = 0; k < 20; k++) if (!h.sched.runNext()) break;
    }
    if (step % 20 === 0) checkInvariants(m);
  }
  // Reconnect remaining humans before finishing: unattended matches intentionally suspend now.
  for (const ps of m.players.values()) if (!ps.isBot && !ps.left) {
    m.onReconnect(ps.playerId);
    m.handle(ps.playerId, { t: 'g.autoplay', on: true });
  }
  h.drive(() => h.ended != null);
  assert.ok(h.ended, `seed ${seed}: match did not end (${m.phase} R${m.round})`);
  assert.equal(h.endedCount, 1);
  assert.equal(m.errorCount, 0, `seed ${seed}: ${JSON.stringify(m.errors.slice(0, 3))}`);
  assert.equal(m.dispatcher.errors, 0);
  assert.deepEqual(h.sched.errors, []);
  assert.deepEqual(h.badFrames, []);
  checkInvariants(m);
  m.dispose();
  return intents;
}

function runFuzz(t, seed, fake, rules) {
  const context = { seed, fake, ...(rules ? { rules } : {}) };
  try {
    return fuzzOne(seed, { fake, rules }, context);
  } catch (error) {
    t.diagnostic(`Fuzz failure: ${JSON.stringify(context)}`);
    const pattern = rules
      ? `^fuzz with all four rules enabled: ${fake ? 'FakeBattle' : 'real simulation'}$`
      : `^fuzz with ${fake ? 'FakeBattle' : 'the real simulation'}:`;
    t.diagnostic(`Reproduce: MATCH_FUZZ_SEED=${seed} node --test --test-name-pattern="${pattern}" test/match/fuzz.test.js`);
    throw error;
  }
}

test(`fuzz with FakeBattle: ${ONLY_SEED === null ? '60 matches' : `seed ${ONLY_SEED}`} of random intents / connection churn / time jumps`, (t) => {
  let n = 0;
  for (let seed = ONLY_SEED ?? 1; seed <= (ONLY_SEED ?? 60); seed++) n += runFuzz(t, seed, true);
  assert.ok(n > (ONLY_SEED === null ? 10000 : 0), `${n} intents`);
});

test(`fuzz with the real simulation: ${ONLY_SEED === null ? '8 matches' : `seed ${ONLY_SEED}`}`, (t) => {
  for (let seed = ONLY_SEED ?? 101; seed <= (ONLY_SEED ?? 108); seed++) runFuzz(t, seed, false);
});

/** The room's four rule switches (PLUGIN API v2, DESIGN §54.15) at their non-default options. */
const RULES = Object.freeze({ shopBias: 'bondBias', prepLoadout: 'prep', morphPairing: 'plus', unequip: 'allow' });

// The names are `^…$` in test/match/fuzz-diagnostics.test.js: its printed reproduction command has to select exactly
// the failing test's seeds.
test('fuzz with all four rules enabled: FakeBattle', (t) => {
  for (let seed = ONLY_SEED ?? 201; seed <= (ONLY_SEED ?? 212); seed++) runFuzz(t, seed, true, RULES);
});
test('fuzz with all four rules enabled: real simulation', (t) => {
  for (let seed = ONLY_SEED ?? 301; seed <= (ONLY_SEED ?? 304); seed++) runFuzz(t, seed, false, RULES);
});

// The corpus above exercises whatever the random draw picks; this forces every current C2S game type through the
// generator once, so a protocol message added without a valid shape fails here instead of at some lucky seed.
test('every generated game intent has a valid protocol shape', () => {
  const rng = createRng(48);
  const m = { players: new Map([['p_0', {}], ['p_1', {}]]), setupRevision: 0 };
  for (const type of GAME) {
    const forced = Object.assign(() => rng(), {
      pick: (list) => list === GAME ? type : rng.pick(list),
      int: (n) => rng.int(n),
    });
    const msg = randomIntent(forced, m, null);
    assert.equal(msg.t, type);
    assert.equal(validateC2S(msg), null, JSON.stringify(msg));
  }
});
