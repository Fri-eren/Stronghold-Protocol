import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { PHASE } from '../../shared/constants.js';
import { validateC2S } from '../../shared/protocol.js';
import { diyPool, checkDiyPick } from '../../shared/diy.js';
import { soloSlotIds, soloCandidateBanned } from '../../shared/soloSetup.js';
import { bondBanContext } from '../../shared/bondBans.js';
import { KITTED_CHARS } from '../../server/sim/content/kits/index.js';
import { snapshotMatch, restoreMatch } from '../../server/match/snapshot.js';
import { createRngFromState } from '../../server/sim/rng.js';
import { makeMatch, checkInvariants, give, legalTileFor } from './harness.js';

const data = getVersionData('act3autochess@V3_1');
test('third-season fast mode has native nine-round waves and four-versus-four core choice', t => {
  const mode = data.config.modes.mode_single_funny;
  assert.equal(mode.name, '极速模拟');
  assert.equal(mode.code, 'AC-TB-1');
  assert.equal(mode.activeBondIds.length, 18);
  assert.equal(mode.inactiveBondIds.length, 8);
  assert.equal(mode.lastRound, 9);
  assert.equal(mode.hiddenRound, null);
  assert.equal(Object.keys(mode.rounds['9'].bossTemplates).length, 10);
  assert.ok(mode.rounds['9'].bossTemplates.boss_11);
  assert.equal(mode.bossWeights.boss_5, undefined);
  for (const round of Object.values(mode.rounds)) {
    assert.equal(round.prepTimeData, 300);
    for (const key of round.template ? [round.template] : Object.values(round.bossTemplates)) {
      assert.ok(key.startsWith('act3autochess_'), key);
      assert.ok(data.waves[key], key);
    }
  }
  for (const scale of Object.values(mode.enemyScale)) assert.deepEqual(scale, { atk: 1, hp: 1, speed: 1, assumed: true });
  const h = makeMatch({ data, mode: 'solo', difficulty: 'FUNNY', seed: 7 }).start();
  t.after(() => h.m.dispose());
  assert.equal(h.m.phase, PHASE.INFO_CHECK);
  assert.deepEqual(h.m.soloSetup.groups.map(g => g.length), [4, 4]);
  advanceDiy(h);
  assert.deepEqual(h.m.handle('p_0', { t: 'g.soloDiy', indices: { 5: [], 6: [] } }), { ok: true });
  assert.equal(h.m.phase, PHASE.BATTLE_CHECK);
});

test('third-season solo AI confirms its empty squad and reaches the first prep', t => {
  const seats = [{ seat: 0, playerId: 'ai_0', name: 'AI', isBot: true, connected: true }];
  const h = makeMatch({ data, mode: 'solo', difficulty: '20', seed: 7, seats }).start();
  t.after(() => h.m.dispose());
  h.runToPhase(PHASE.PREP, 1);
  assert.equal(h.m.phase, PHASE.PREP);
  assert.equal(h.m.soloSetup.step, 'done');
  assert.deepEqual(Object.keys(h.m.order[0].diy), []);
});
const open = (t, seed = 7) => {
  const h = makeMatch({ data, mode: 'solo', difficulty: '13', seed }).start();
  t.after(() => h.m.dispose());
  return h;
};
const advanceDiy = h => {
  assert.deepEqual(h.m.handle('p_0', { t: 'g.infoReady', setupRevision: 0 }), { ok: true });
  h.runToPhase(PHASE.BAND_DRAFT);
  assert.deepEqual(h.m.handle('p_0', { t: 'g.band', bandId: 'band_amiya' }), { ok: true });
  assert.equal(h.m.phase, PHASE.DIY_DRAFT);
};
const candidates = tier => {
  const slot = soloSlotIds(data, tier)[0];
  return diyPool(tier, { data, kitted: KITTED_CHARS }).flatMap(charId => {
    for (const skillIndex of [undefined, 0, 1, 2]) {
      const result = checkDiyPick(slot, { charId, skillIndex }, data);
      if ('ok' in result) return [result.pick];
    }
    return [];
  });
};
test('third-season solo partitions the core bonds, changes the active group, and excludes by the official core-first rule', t => {
  const h = open(t), m = h.m;
  const isCore = (b) => !!m.gd.bond(b)?.isCore;
  const modeInactive = new Set(data.config.modes[m.modeId].inactiveBondIds || []);
  const core = m.gd.bondIds.filter(id => isCore(id) && m.gd.bond(id).weight > 0 && !modeInactive.has(id));
  assert.deepEqual(m.soloSetup.groups.flat().slice().sort(), core.sort());
  assert.equal(m.soloSetup.groups[0].length, Math.ceil(core.length / 2), '两组各半（官方分组）');
  for (const group of [1, 0]) {
    assert.deepEqual(m.handle('p_0', { t: 'g.soloBonds', group, setupRevision: 0 }), { ok: true });
    const off = new Set(m.publicView().soloSetup.off);
    for (const id of m.gd.visibleChess) {
      const bonds = m.gd.chess(id).bonds || [];
      const opCore = bonds.filter(isCore), addon = bonds.filter(b => !isCore(b));
      // 官方：核心盟约置灰则该核心的干员全部离开；只有没有核心盟约的干员才按"附加盟约全灭"判定。
      const banned = opCore.length ? opCore.every(b => off.has(b)) : addon.length > 0 && addon.every(b => off.has(b));
      assert.equal(m.bannedChess.includes(id), banned, id);
      assert.equal(m.pool.has(id), !banned, id);
    }
    for (const id of m.soloSetup.groups[1 - group]) {
      assert.ok(off.has(id));
      assert.equal(m.gd.modeInactiveBonds.has(id), false);
    }
    assert.ok(m.pool.entries.size > 0);
  }
  assert.equal(m.handle('p_0', { t: 'g.soloBonds', group: 1, setupRevision: 99 }).error, 'BAD_TARGET');
  assert.equal(m.publicView().soloSetup.roster, undefined);
});
for (const { difficulty, id, item } of [
  { difficulty: '13', id: 'docShip', item: null },
  { difficulty: '13', id: 'docShip', item: 'chess_item_2_09_e_a' },
  { difficulty: 'FUNNY', id: 'egirShip', item: 'chess_item_3_06_e_a' },
]) {
  test(`${difficulty} ${id}: a covenant with operator bans activates with ${item ? 'equipment' : 'eligible members'}`, t => {
    const h = makeMatch({ data, mode: 'solo', difficulty, seed: 7 }).start();
    const m = h.m, ps = h.ps('p_0');
    t.after(() => m.dispose());
    assert.ok(m.publicView().soloSetup.off.includes(id));
    assert.ok(m.bannedChess.some(chessId => m.gd.chess(chessId).bonds.includes(id)));
    const threshold = m.gd.bond(id).thresholds[0];
    const eligible = [...m.pool.entries.keys()].filter(chessId => m.gd.chess(chessId).bonds.includes(id) === !item);
    assert.ok(eligible.length >= threshold);
    for (const chessId of eligible.slice(0, threshold)) {
      const tile = legalTileFor(m, ps, chessId);
      assert.ok(tile);
      const piece = give(m, ps, chessId, 'board', tile);
      if (item) piece.items = ['chess_item_6_03_e_a', item].map(itemId => ps.newPiece('item', itemId));
    }
    ps.recompute();
    assert.equal(ps.battleInput().bonds[id]?.active, true);
    const visible = m.publicView().players[0].bonds.find(b => b.bondId === id);
    assert.equal(visible?.active, true);
    assert.equal(visible?.off, undefined);
  });
}
test('three-step flow accepts 6 candidates per tier but only two per tier enter the live private shop stock', t => {
  const h = open(t), m = h.m;
  advanceDiy(h);
  const off = new Set(m.publicView().soloSetup.off);
  const roster = { 5: [], 6: [] }, used = new Set();
  for (const tier of [5, 6]) {
    roster[tier] = candidates(tier).filter(p => !used.has(p.charId) && !soloCandidateBanned(data, tier, p, off, bondBanContext(m.gd))).slice(0, 6);
    assert.equal(roster[tier].length, 6);
    for (const p of roster[tier].slice(0, 2)) used.add(p.charId);
  }
  assert.deepEqual(m.handle('p_0', { t: 'g.soloRoster', roster }), { ok: true });
  const ps = h.ps('p_0');
  assert.equal(Object.keys(ps.diy).length, 0, 'candidates are not active picks');
  assert.equal(m.handle('p_0', { t: 'g.soloDiy', indices: { 5: [0, 1, 2], 6: [] } }).error, 'BAD_TARGET');
  assert.equal(m.phase, PHASE.DIY_DRAFT);
  assert.deepEqual(m.handle('p_0', { t: 'g.soloDiy', indices: { 5: [0, 1], 6: [0, 1] } }), { ok: true });
  assert.equal(Object.keys(ps.diy).length, 4);
  assert.equal(ps.diyStock.entries.size, 4);
  h.runToPhase(PHASE.PREP);
  assert.equal(h.logs.error.length, 0);
  checkInvariants(h.m);
  ps.shop.level = 6;
  const seenDiy = new Set();
  for (let i = 0; i < 200; i++) {
    ps.rollShop();
    for (const entry of ps.shop.slots) {
      if (entry?.kind !== 'chess') continue;
      assert.ok(!m.bannedChess.includes(entry.id));
      if (ps.gd.chess(entry.id)?.isDiy) { assert.ok(Object.hasOwn(ps.diy, entry.id)); seenDiy.add(entry.id); }
    }
  }
  assert.equal(seenDiy.size, 4, 'all and only the four active DIY slots can roll');
});
test('banned candidates, duplicates, more than 6 candidates and unlisted indices are rejected without advancing', t => {
  const h = open(t), m = h.m;
  advanceDiy(h);
  const off = new Set(m.publicView().soloSetup.off), all = candidates(5);
  assert.ok(all.length >= 7);
  const banned = all.find(p => soloCandidateBanned(data, 5, p, off, bondBanContext(m.gd)));
  assert.ok(banned);
  assert.equal(m.handle('p_0', { t: 'g.soloRoster', roster: { 5: all.slice(0, 7), 6: [] } }).error, 'BAD_TARGET');
  assert.equal(m.handle('p_0', { t: 'g.soloRoster', roster: { 5: [all[0], all[0]], 6: [] } }).error, 'BAD_TARGET');
  assert.deepEqual(m.handle('p_0', { t: 'g.soloRoster', roster: { 5: [banned], 6: [] } }), { ok: true });
  for (const indices of [{ 5: [0], 6: [] }, { 5: [1], 6: [] }, { 5: [0, 0], 6: [] }]) {
    assert.equal(m.handle('p_0', { t: 'g.soloDiy', indices }).error, 'BAD_TARGET');
    assert.equal(m.phase, PHASE.DIY_DRAFT);
  }
  assert.deepEqual(m.handle('p_0', { t: 'g.soloDiy', indices: { 5: [], 6: [] } }), { ok: true });
});
test('candidate selection snapshots preserve the chosen bond group, roster, phase and pool bans', t => {
  const h = open(t), m = h.m;
  m.handle('p_0', { t: 'g.soloBonds', group: 1, setupRevision: 0 });
  advanceDiy(h);
  m.handle('p_0', { t: 'g.soloRoster', roster: { 5: candidates(5).slice(0, 6), 6: candidates(6).slice(0, 6) } });
  const doc = snapshotMatch(m);
  assert.ok(doc);
  doc.staticInactiveBonds = m.publicView().soloSetup.off; // old checkpoints stored the union here
  const restored = open(t, 99);
  assert.equal(restoreMatch(restored.m, doc, { createRngFromState }), true);
  assert.equal(restored.m.phase, PHASE.DIY_DRAFT);
  assert.deepEqual(restored.m.soloSetup, m.soloSetup);
  assert.deepEqual(restored.m.staticInactiveBonds, m.staticInactiveBonds);
  assert.equal(restored.m.gd.modeInactiveBonds.size, 0);
  assert.deepEqual([...restored.m.pool.entries.keys()], [...m.pool.entries.keys()]);
  assert.deepEqual(restored.m.handle('p_0', { t: 'g.soloDiy', indices: { 5: [], 6: [] } }), { ok: true });
});
test('earlier solo and third-season co-op retain their existing opening', t => {
  for (const opts of [{ data, mode: 'coop', difficulty: 'HARD' }, { mode: 'solo', difficulty: 'HARD' }]) {
    const h = makeMatch(opts).start(); t.after(() => h.m.dispose());
    assert.equal(h.m.soloSetup, undefined);
    assert.equal(h.m.handle('p_0', { t: 'g.soloBonds', group: 0, setupRevision: 0 }).error, 'WRONG_PHASE');
  }
});
test('wire schemas enforce 12 total candidates and two selected indices per tier', () => {
  assert.equal(validateC2S({ t: 'g.soloBonds', group: 0, setupRevision: 0 }), null);
  assert.equal(validateC2S({ t: 'g.soloDiy', indices: { 5: [0, 1], 6: [0, 1] } }), null);
  assert.ok(validateC2S({ t: 'g.soloDiy', indices: { 5: [0, 1, 2], 6: [] } }));
  assert.ok(validateC2S({ t: 'g.soloDiy', indices: { 5: [6], 6: [] } }));
  assert.ok(validateC2S({ t: 'g.soloRoster', roster: { 5: Array(7).fill({ charId: 'test' }), 6: [] } }));
});
