import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { snapshotMatch, restoreMatch } from '../../server/match/snapshot.js';
import { validateC2S } from '../../shared/protocol.js';
import { PHASE } from '../../shared/constants.js';
import { bondBanContext } from '../../shared/bondBans.js';
import { diyPool, checkDiyPick } from '../../shared/diy.js';
import { soloCandidateBanned, soloSlotIds } from '../../shared/soloSetup.js';
import { createRngFromState } from '../../server/sim/rng.js';
import { KITTED_CHARS } from '../../server/sim/content/kits/index.js';
import { makeMatch } from './harness.js';

const data = getVersionData('act3autochess@V3_1');
function opening(t) {
  const h = makeMatch({ data, humans: 2, mode: 'coop', difficulty: 'NORMAL', seed: 7 }).start();
  t.after(() => h.m.dispose());
  h.m.enterBandDraft();
  h.m.finishBandDraft(false);
  assert.equal(h.m.phase, PHASE.DIY_DRAFT);
  return h;
}

test('alliance squad confirmation waits for both players and preserves their personal configurations', t => {
  const h = opening(t), m = h.m;
  const before = m.order.map(p => JSON.stringify(p.diy));
  assert.equal(validateC2S({ t: 'g.allianceDiyReady' }), null);
  assert.deepEqual(m.handle('p_0', { t: 'g.allianceDiyReady' }), { ok: true });
  assert.equal(m.phase, PHASE.DIY_DRAFT);
  assert.equal(m.publicView().players.find(p => p.playerId === 'p_0').ready, true);
  assert.equal(m.publicView().players.find(p => p.playerId === 'p_1').ready, false);
  assert.deepEqual(m.handle('p_1', { t: 'g.allianceDiyReady' }), { ok: true });
  assert.equal(m.phase, PHASE.BATTLE_CHECK);
  assert.deepEqual(m.order.map(p => JSON.stringify(p.diy)), before);
  assert.equal(m.handle('p_0', { t: 'g.allianceDiyReady' }).error, 'WRONG_PHASE');
});

test('alliance squad confirmation times out and checkpoints retain ready players', t => {
  const h = opening(t), m = h.m;
  m.handle('p_0', { t: 'g.allianceDiyReady' });
  const doc = snapshotMatch(m);
  const restored = makeMatch({ data, humans: 2, mode: 'coop', difficulty: 'NORMAL', seed: 7 });
  t.after(() => restored.m.dispose());
  restoreMatch(restored.m, doc, { createRngFromState });
  assert.equal(restored.m.phase, PHASE.DIY_DRAFT);
  assert.equal(restored.m.players.get('p_0').ready, true);
  assert.equal(restored.m.players.get('p_1').ready, false);
  h.runToPhase(PHASE.BATTLE_CHECK);
});

test('alliance ready registers only that player’s selected candidates in private stock', t => {
  const { m } = opening(t);
  const off = new Set(m.publicView().disabledBonds);
  const slot = soloSlotIds(data, 5)[0];
  const pool = diyPool(5, { data, kitted: KITTED_CHARS })
    .map(charId => [undefined, 0, 1, 2].map(skillIndex => checkDiyPick(slot, { charId, skillIndex }, data).pick).find(Boolean))
    .filter(Boolean);
  const legal = pool.filter(pick => !soloCandidateBanned(data, 5, pick, off, bondBanContext(m.gd))).slice(0, 6);
  assert.equal(legal.length, 6);
  const ready = (index) => ({ t: 'g.allianceDiyReady', roster: { 5: legal, 6: [] }, indices: { 5: [index], 6: [] } });
  assert.equal(validateC2S(ready(5)), null);
  assert.ok(validateC2S(ready(6)));
  assert.equal(m.handle('p_0', ready(6)).error, 'BAD_TARGET');
  assert.equal(m.players.get('p_0').ready, false);
  assert.deepEqual(m.handle('p_0', ready(5)), { ok: true });
  assert.equal(m.players.get('p_0').diy[slot].charId, legal[5].charId);
  assert.equal(m.players.get('p_0').diyStock.entries.size, 1);
  assert.equal(m.players.get('p_1').diyStock.entries.size, 0);
  assert.equal(m.handle('p_0', ready(1)).error, 'ALREADY');
  assert.equal(m.players.get('p_0').diy[slot].charId, legal[5].charId);
});
