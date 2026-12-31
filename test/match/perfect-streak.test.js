import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch } from './harness.js';
import { snapshotMatch, restoreMatch } from '../../server/match/snapshot.js';
import { createRngFromState } from '../../server/sim/rng.js';
import { PHASE } from '../../shared/constants.js';

const result = (leaked = [], perfect = true) => ({ leaked, perfect, layerGains: {}, killed: 0, damageDealt: 0, coins: 0 });

test('perfect streak is per player, increments at settlement, resets on an imperfect round and survives recovery', t => {
  const h = makeMatch({ humans: 2, fake: true }).start();
  const restored = makeMatch({ humans: 2, fake: true });
  t.after(() => { h.m.dispose(); restored.m.dispose(); });
  const m = h.m;
  h.drive(() => m.phase === PHASE.PREP);
  const [a, b] = m.order;
  a.lp = b.lp = 100;
  const settle = (ra, rb = result([{}], false)) => {
    m.round++;
    m.lastResults = new Map([[a.playerId, ra], [b.playerId, rb]]);
    m.settle(null, null);
  };
  assert.equal(m.publicView().players[0].perfectStreak, 0);
  for (let n = 1; n <= 7; n++) {
    settle(result([{ counted: false }]));
    assert.equal(a.stats.perfectStreak, n);
    assert.equal(b.stats.perfectStreak, 0);
    assert.equal(m.publicView().players[0].perfectStreak, n);
  }
  m.phase = PHASE.PREP;
  const doc = snapshotMatch(m);
  assert.ok(doc);
  assert.equal(restoreMatch(restored.m, doc, { createRngFromState, log: { warn() {}, info() {}, error() {}, debug() {} } }), true);
  assert.equal(restored.m.publicView().players[0].perfectStreak, 7);
  settle(result([{}], true), result());
  assert.equal(a.stats.perfectStreak, 0, 'a counted leak breaks the streak even when perfect is true');
  assert.equal(b.stats.perfectStreak, 1);
  settle(result(), result([], false));
  assert.equal(a.stats.perfectStreak, 1);
  assert.equal(b.stats.perfectStreak, 0, 'explicit imperfect result also resets the streak');
  delete a.stats.perfectStreak;
  settle(result());
  assert.equal(a.stats.perfectStreak, 1, 'older checkpoints without a streak start at zero');
});

test('a leaker rescued by allies still loses their perfect streak', t => {
  const h = makeMatch({ humans: 2, fake: true }).start();
  t.after(() => h.m.dispose());
  const [a, b] = h.m.order;
  a.lp = b.lp = 100;
  a.stats.perfectStreak = 7;
  h.m.lastResults = new Map([[a.playerId, result([{}], false)], [b.playerId, result()]]);
  h.m.settle({ leakers: [a], helpers: [b], notReentered: new Map() }, { perPlayer: { [a.playerId]: result(), [b.playerId]: result() } });
  assert.equal(a.stats.lpLost, 0);
  assert.equal(a.stats.perfectStreak, 0);
  assert.equal(b.stats.perfectStreak, 1);
});

for (const victory of [true, false]) test(`boss round only extends a streak after a perfect victory (${victory})`, t => {
  const h = makeMatch({ humans: 2, fake: true }).start();
  t.after(() => h.m.dispose());
  const m = h.m;
  const [a, b] = m.order;
  a.stats.perfectStreak = b.stats.perfectStreak = 7;
  m.phase = PHASE.FINAL_ASSAULT;
  m._finalEnding = victory ? 'cleared' : 'forced';
  m.bossPool = { hp: victory ? 0 : 10, maxHp: 10 };
  m.fields = [{ fieldId: 'boss:test', players: [a.playerId, b.playerId], live: false }];
  m._bossLeaksAgree = () => true;
  m._finishFinal(false, () => ({ perPlayer: { [a.playerId]: result(), [b.playerId]: result([{}], false) } }));
  assert.equal(a.stats.perfectStreak, victory ? 8 : 0);
  assert.equal(b.stats.perfectStreak, 0);
});
