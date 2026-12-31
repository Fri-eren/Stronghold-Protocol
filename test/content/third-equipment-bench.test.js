import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { hasBattleEffect } from '../../server/sim/content/items/battle.js';
import { MetaRegistry } from '../../server/match/effectsMeta.js';
import { registerBuiltins } from '../../server/match/builtinMeta.js';
import { makeMatch, legalTileFor } from '../match/harness.js';
import { makeBattle, chessRec, enemyRec } from '../helpers/battleHarness.js';
import { benchLayout, benchDropSlot } from '../../public/js/render/benchLayout.js';
import { placementContext, canPlace, equipReplaces } from '../../public/js/ui/gameLogic/placement.js';
import { resolveDrop } from '../../public/js/render/drag.js';
import { validateC2S } from '../../shared/protocol.js';
import { snapshotMatch, restoreMatch } from '../../server/match/snapshot.js';
import { createRngFromState } from '../../server/sim/rng.js';
import { itemKey } from '../../server/match/gamedata.js';
import { acquireCarrier, carrierChess, carrierRecords } from '../helpers/carrier.mjs';

const data = getVersionData('act3autochess@V3_1');
afterEach(() => setGameData(null));
const item = (effect, golden = false) => Object.values(data.items).find(i => i.effectId === `eff_ac${golden ? 'g' : ''}arm${effect}`);
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.001, `${actual} != ${expected}`);
function prep(t) {
  const registry = new MetaRegistry(); registerBuiltins(registry, data);
  const h = makeMatch({ data, registry, humans: 1, seed: 7, fake: true }).start();
  t.after(() => h.m.dispose());
  h.m.enterBandDraft();
  h.m.handle('p_0', { t: 'g.band', bandId: 'band_amiya' });
  h.m.handle('p_0', { t: 'g.allianceDiyReady' });
  h.runToPhase('PREP');
  const ps = h.ps('p_0');
  ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null); ps.funds = 1000;
  return { h, ps };
}
function fight(ids = []) {
  const raw = { ...data, chess: { ...data.chess, fixture: chessRec({ id: 'fixture', stats: { maxHp: 10000, atk: 500, def: 200, blockCnt: 2 },
    rangeGrid: [[0, 0], [0, 1], [0, 2], [0, 3]], skill: { spCost: 50, duration: 5 } }) },
  enemies: { ...data.enemies, dummy: enemyRec({ key: 'dummy', hp: 1000000, speed: 0, atk: 0 }) } };
  setGameData(raw);
  return makeBattle({ data: new DataSource(raw, null), autoFinish: false, timeLimit: 120,
    units: [{ uid: 1, chessId: 'fixture', row: 10, col: 4, items: ids }] });
}

test('ten operators and five equipment have independent capacity and fifteen distinct positions', t => {
  const { ps } = prep(t);
  const ops = carrierRecords(ps, data.chess).slice(0, 11);
  for (const c of ops.slice(0, 10)) ps.acquireChess(c.chessId, { fromPool: false, silent: true });
  const equips = Object.values(data.items).filter(i => !i.isGolden && i.itemType === 'EQUIP').slice(0, 6);
  for (const i of equips.slice(0, 5)) ps.acquireItem(i.id);
  assert.equal(ps.hand.filter(p => p?.kind === 'chess').length, 10);
  assert.equal(ps.hand.filter(p => p?.kind === 'item').length, 5);
  assert.ok(ps.temp.every(p => !p));
  const layout = benchLayout(ps.privateView().hand);
  assert.equal(new Set([...layout.values()].map(p => `${p.row}:${p.col}`)).size, 15);
  ps.acquireChess(ops[10].chessId, { fromPool: false, silent: true });
  ps.acquireItem(equips[5].id);
  assert.ok(ps.temp.some(p => p?.kind === 'chess'));
  assert.ok(ps.temp.some(p => p?.kind === 'item'));
  const worn = ps.hand.find(p => p?.kind === 'chess'), loose = ps.hand.find(p => p?.kind === 'item');
  assert.deepEqual(ps.equip(loose.uid, worn.uid), { ok: true });
  assert.equal(ps.hand.filter(p => p?.kind === 'item').length, 5, 'item overflow refills the freed equipment slot');
  assert.ok(ps.temp.some(p => p?.kind === 'chess'), 'operator overflow waits for an operator slot');
});

test('shop purchases fill the rightmost pad and do not use the other region capacity', t => {
  const { ps } = prep(t);
  const c = carrierChess(ps, data.chess);
  ps.shop.slots = [{ kind: 'chess', id: c.chessId, basePrice: 1 }];
  assert.deepEqual(ps.buy(0), { ok: true });
  assert.equal(ps.hand.find(p => p?.kind === 'chess').benchSlot, 9);
  for (const i of Object.values(data.items).filter(i => !i.isGolden).slice(0, 5)) ps.acquireItem(i.id);
  ps.shop.slots = [{ kind: 'chess', id: c.chessId, basePrice: 1 }];
  assert.deepEqual(ps.buy(0), { ok: true });
});

test('a bought summoner keeps no stack until deployed, then exactly its placeable count without duplicates', t => {
  const { h, ps } = prep(t);
  const c = Object.values(data.chess).find(c => c.name === '夜莺' && !c.isGolden);
  const owner = ps.acquireChess(c.chessId, { fromPool: false, silent: true });
  const stacks = () => [...ps.hand, ...ps.temp].filter(p => p?.ownerUid === owner.uid);
  const expected = ps.gd.placeableTokens(owner.id, ps.loadoutFor(c))[0].count;
  // 干员在整备区时没有召唤物（用户 2026-11-18 反馈：官方是先上场才出现），上场时才发放
  assert.equal(stacks().length, 0);
  const [row, col] = legalTileFor(h.m, ps, owner.id);
  assert.deepEqual(h.m.handle('p_0', { t: 'g.move', uid: owner.uid, to: { area: 'board', row, col } }), { ok: true });
  assert.equal(stacks().length, 1);
  assert.equal(stacks()[0].count, expected);
  ps.grantTokensFor(owner);
  assert.equal(stacks().length, 1, 'no duplicate stack on the board');
  ps._reconcileTokensFor(owner);
  assert.equal(stacks()[0].count, expected);
});

test('render hit mapping, drag legality and server equip agree for a resting operator', t => {
  const { h, ps } = prep(t);
  const c = carrierChess(ps, data.chess);
  const owner = ps.acquireChess(c.chessId, { fromPool: false, silent: true });
  const gear = ps.acquireItem(item('125').id);
  const priv = ps.privateView(), slots = benchLayout(priv.hand);
  const target = benchDropSlot(slots, priv.hand, owner.benchSlot, 7, 'item', gear.uid);
  assert.equal(priv.hand[target.idx].uid, owner.uid);
  assert.equal(target.benchSlot, undefined);
  const ctx = placementContext({ priv, editable: true, getChess: id => data.chess[id], getItem: id => data.items[id] });
  assert.equal(canPlace(ctx, gear.uid, target).action, 'equip');
  assert.equal(resolveDrop({ piece: gear, from: { area: 'hand', idx: ps.find(gear.uid).idx }, tile: { row: 7, col: target.idx }, overCanvas: true,
    canPlace: (p, r, c, to) => canPlace(ctx, p.uid, to).ok }).kind, 'drop');
  assert.equal(validateC2S({ t: 'g.move', uid: owner.uid, to: { area: 'hand', idx: ps.find(owner.uid).idx, benchSlot: 8 } }), null);
  assert.deepEqual(ps.equip(gear.uid, owner.uid), { ok: true });
  assert.equal(owner.items[0].id, gear.id);
  const [row, col] = legalTileFor(h.m, ps, owner.id);
  assert.deepEqual(ps.move(owner.uid, { area: 'board', row, col }), { ok: true });
  assert.deepEqual(ps.battleInput().units.find(u => u.uid === owner.uid).items, [gear.id]);
});

test('season-three solvent changes attack and drains health in the actual battle', () => {
  const h = fight([item('125').id]); h.step(1);
  close(h.unit(1).s.atk, 700);
  h.run(2.1);
  assert.ok(h.unit(1).hp <= h.unit(1).s.maxHp - 120);
  assert.deepEqual(h.b.errors, []);
});

for (const i of Object.values(data.items).filter(i => i.itemType === 'EQUIP' && i.buffs.some(b => b.bbStr?.key?.startsWith('act3autochess_equip')))) {
  test(`season-three ${i.name} ${i.isGolden ? 'golden' : 'normal'} installs and runs its native runes`, () => {
    const h = fight([i.id]); h.step(1);
    assert.ok(hasBattleEffect(i));
    const enemy = h.spawn('dummy', { pos: [10, 5] });
    h.b.dealDamage({ source: h.unit(1), target: enemy, amount: 100, type: 'phys' });
    h.unit(1).hp = 1000;
    h.run(2);
    assert.deepEqual(h.b.errors, []);
    assert.ok(h.unit(1).s.atk > 0);
  });
}

test('consumable funds equipment resolves on a resting operator and is consumed', t => {
  const { ps } = prep(t);
  const owner = acquireCarrier(ps, data.chess);
  const coin = ps.acquireItem(item('157').id), before = ps.funds;
  assert.deepEqual(ps.equip(coin.uid, owner.uid), { ok: true });
  assert.ok(ps.funds >= before + 1 && ps.funds <= before + 6);
  assert.equal(ps.find(coin.uid), null);
});

test('drink regenerates 75 HP per second while refusing ordinary healing', () => {
  const h = fight([item('126').id]); h.step(1);
  const u = h.unit(1); u.hp = 1000;
  assert.equal(h.b.heal({ source: u, target: u, amount: 500 }), 0);
  h.step(30); close(u.hp, 1075);
});

test('turbine gains two attack speed per second and resets on damage taken', () => {
  const h = fight([item('132').id]); h.step(1);
  const u = h.unit(1); h.run(3.01); close(u.s.aspd, 106);
  h.b.dealDamage({ source: null, target: u, amount: 1, type: 'true' });
  close(u.s.aspd, 100);
});

test('bone dagger adds 25 percent attack as arts damage without recursively triggering itself', () => {
  const h = fight([item('133').id]); h.step(1);
  const enemy = h.spawn('dummy', { pos: [10, 5] }), before = enemy.hp;
  h.b.dealDamage({ source: h.unit(1), target: enemy, amount: 100, type: 'phys' });
  close(before - enemy.hp, 225);
});

test('life-steal heals five percent of actual damage and watch reduces skill cost', () => {
  const h = fight([item('152').id, item('137').id]); h.step(1);
  const u = h.unit(1), enemy = h.spawn('dummy', { pos: [10, 5] });
  u.hp = 1000;
  h.b.dealDamage({ source: u, target: enemy, amount: 100, type: 'phys' });
  close(u.hp, 1005); assert.equal(u.skill.spCost, 40);
});

test('non-retreat shield grants control immunity and its companion combines on the resting carrier', t => {
  const h = fight([item('146').id]); h.step(1);
  assert.equal(h.b.applyStatus(h.unit(1), 'stun', { duration: 3 }), false);
  assert.equal(h.unit(1).s.flags.stun, false);
  const { ps } = prep(t);
  const owner = acquireCarrier(ps, data.chess);
  for (const effect of ['146', '147']) {
    const gear = ps.acquireItem(item(effect).id);
    assert.deepEqual(ps.equip(gear.uid, owner.uid), { ok: true });
  }
  assert.deepEqual(owner.items.map(i => ps.gd.item(i.id).effectId), ['eff_acarm148']);
});

test('speculation dice gives a real command choice without replacing the strategy', t => {
  const { h, ps } = prep(t);
  const owner = acquireCarrier(ps, data.chess);
  const dice = ps.acquireItem(item('139').id), strategy = ps.bandId;
  assert.deepEqual(ps.equip(dice.uid, owner.uid), { ok: true });
  const choice = ps.personalChoice;
  assert.equal(choice.cards.length, 3);
  assert.deepEqual(h.m.handle(ps.playerId, { t: 'g.choice', choiceId: choice.id, idx: 0 }), { ok: true });
  assert.equal(ps.commandBandId(), choice.cards[0].id);
  assert.equal(ps.bandId, strategy);
  assert.equal(ps.find(dice.uid), null);
});

test('every third-season equipment record has a battle, preparation or morph implementation', () => {
  setGameData(data);
  const registry = new MetaRegistry(); registerBuiltins(registry, data);
  for (const gear of Object.values(data.items).filter(i => i.itemType === 'EQUIP')) {
    assert.ok(gear.canGiveBond || hasBattleEffect(gear) || registry.has('item:' + itemKey(gear.id)), `${gear.name} ${gear.id}`);
  }
});

for (const [first, second, result] of [['143', '144', '145'], ['146', '147', '148'], ['149', '150', '151'], ['152', '153', '154'], ['117', '118', '156']]) {
  test(`component pair ${first}/${second} combines on a full carrier without replacing its other equipment`, t => {
    const { ps } = prep(t);
    const owner = acquireCarrier(ps, data.chess);
    for (const id of [first, '125']) {
      const gear = ps.acquireItem(item(id).id); assert.deepEqual(ps.equip(gear.uid, owner.uid), { ok: true });
    }
    const incoming = ps.acquireItem(item(second).id);
    const ctx = placementContext({ priv: ps.privateView(), editable: true, getChess: id => data.chess[id], getItem: id => data.items[id] });
    assert.equal(equipReplaces(ctx, incoming.uid, ctx.pieces.get(owner.uid).piece), false);
    assert.deepEqual(ps.equip(incoming.uid, owner.uid), { ok: true });
    assert.deepEqual(owner.items.map(i => ps.gd.item(i.id).effectId).sort(), [`eff_acarm${result}`, 'eff_acarm125'].sort());
  });
}

test('an older ten-entry third-season checkpoint restores all pieces into the independent regions', t => {
  const { h, ps } = prep(t);
  const owner = acquireCarrier(ps, data.chess);
  for (const i of Object.values(data.items).filter(i => !i.isGolden).slice(0, 6)) ps.acquireItem(i.id);
  const pieces = [...ps.hand, ...ps.temp].filter(Boolean), doc = snapshotMatch(h.m);
  doc.players[0].hand = [...pieces, ...Array(10 - pieces.length).fill(null)];
  doc.players[0].temp = Array(5).fill(null);
  const restored = makeMatch({ data, humans: 1, fake: true, seed: 7 });
  t.after(() => restored.m.dispose());
  assert.equal(restoreMatch(restored.m, doc, { createRngFromState }), true);
  const next = restored.ps('p_0');
  assert.equal(next.hand.length, 15);
  assert.equal(next.hand.filter(p => p?.kind === 'item').length, 5);
  assert.equal(next.temp.filter(p => p?.kind === 'item').length, 1);
  assert.ok(next.find(owner.uid));
  assert.deepEqual(new Set([...next.hand, ...next.temp].filter(Boolean).map(p => p.uid)), new Set(pieces.map(p => p.uid)));
});
