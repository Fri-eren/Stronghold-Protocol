import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { makeMatch, legalTileFor } from './harness.js';
import { createBattleFromSpec, compactResult } from '../../server/sim/spec.js';
import { validateClientResult } from '../../server/match/fields.js';
import { validateC2S } from '../../shared/protocol.js';
import { snapshotMatch, restoreMatch } from '../../server/match/snapshot.js';
import { createPoolGroups } from '../../server/match/pool.js';
import { createRngFromState } from '../../server/sim/rng.js';
import { bandCommand } from '../../shared/bandCommand.js';
import { normalizePersonalChoice } from '../../public/js/ui/gameLogic/draft.js';

const data = getVersionData('act3autochess@V3_1');
const hotfix = getVersionData('act3autochess@V3_1_1');
function setup(t, bandId, versionData = data) {
  const h = makeMatch({ data: versionData, humans: 2, fake: true, seed: 17 }).start();
  t.after(() => h.m.dispose());
  const m = h.m, ps = m.order[0];
  // 规程（核心盟约两组禁选）会按种子禁掉一批盟约，禁掉的干员不进卡池；本文件逐条验「每个可用指令能执行」，
  // 需要该盟约的干员确实在池子里 —— 直接用没有禁选的池子重建（ps.pool 是 m.poolFor(ps) 的 getter，改这里即可）。
  m.disabledBonds = [];
  m.bannedChess = [];
  m.poolGroups = createPoolGroups(m.gd, m.order, { banned: new Set() });
  m.playerPools = new Map(m.poolGroups.flatMap((g) => g.playerIds.map((id) => [id, g.pool])));
  m.pool = m.poolGroups[0].pool;
  m.phase = 'PREP'; m.round = 4;
  for (const p of m.order) { p.lp = 25; p.funds = 40; }
  ps.bandId = bandId; ps.shop.level = 4; ps.rollShop(); ps.ready = false;
  const rec = Object.values(versionData.chess).find(c => !c.isGolden && !c.isDiy && c.tier === 2 && m.pool.has(c.chessId));
  const piece = ps.acquireChess(rec.chessId, { source: 'test' });
  const [row, col] = legalTileFor(m, ps, piece.id);
  ps._detach(ps.find(piece.uid)); ps.board.set(`${row},${col}`, piece); ps.recompute();
  return { h, m, ps, piece, row, col, use: fields => ps.useCommand({ ...ps.commandView(), ...fields }) };
}

test('引星棘刺 only requires four Iberia members in V3_1', t => {
  for (const id of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
    const h = makeMatch({ data: getVersionData(id), humans: 2, fake: true, seed: 17 }).start();
    t.after(() => h.m.dispose());
    h.m.round = 4;
    const ps = h.m.order[0];
    ps.bandId = 'band_iberia';
    ps.bonds.iberiaShip = { active: true, count: 3, layers: 0 };
    const view = ps.commandView();
    assert.equal(view.cost, 1);
    assert.equal(view.target, 'shopChess');
    assert.equal(view.available, id === 'act3autochess@V3_1_1');
  }
});

test('Followers can use 不稳定要素 in rounds 1–3 while 昆图斯 still unlocks it in round 4', t => {
  for (const version of [data, hotfix]) for (const round of [1, 2, 3]) {
    const { m, ps, piece, use } = setup(t, 'band_mess', version);
    m.round = round;
    assert.equal(ps.commandView().available, false);
    assert.equal(use({ uid: piece.uid }).error, 'BAD_TARGET');
    ps.bandId = 'band_random';
    t.mock.method(m.rngMeta, 'shuffle', ids => ['band_mess', ...ids.filter(id => id !== 'band_mess')]);
    ps.offerRoundCommand();
    assert.equal(m.handle(ps.playerId, { t: 'g.choice', choiceId: ps.personalChoice.id, idx: 0 }).ok, true);
    assert.equal(ps.commandView().available, true);
    assert.equal(use({ uid: piece.uid }).ok, true);
    assert.equal(ps.find(piece.uid), null);
    assert.equal(ps.commandView().remaining, 0);
  }
});

test('承曦格雷伊 grants one or two items from the correct version-specific trait pool', t => {
  const scope = 'chess_item_3_02_e_a';
  const hotfixPool = new Set(['chess_item_2_10_e_a', scope, 'chess_item_1_04_e_a']);
  for (const version of [data, hotfix]) for (const [form, count] of [['a', 1], ['b', 2]]) {
    const { ps } = setup(t, 'band_fund', version);
    assert.ok(ps.acquireChess(`chess_char_2_14_${form}`));
    const gifts = [...ps.hand, ...ps.temp].filter(p => p?.kind === 'item');
    const allowed = version === data ? new Set([scope]) : hotfixPool;
    assert.equal(gifts.reduce((n, item) => n + (ps.gd.isGolden(item.id) ? 2 : 1), 0), count);
    assert.ok(gifts.every(item => allowed.has(ps.gd.item(item.id).baseId)));
  }
});

test('third-season dice opens a private three-card replacement and applies a passive command', t => {
  const { m, ps, piece } = setup(t, 'band_fund');
  const dice = ps.acquireItem('chess_item_5_06_e_a');
  assert.deepEqual(m.handle(ps.playerId, { t: 'g.equip', itemUid: dice.uid, targetUid: piece.uid }), { ok: true });
  assert.equal(ps.find(dice.uid), null);
  const pub = m.publicView();
  const priv = ps.privateView();
  const choice = normalizePersonalChoice(pub, priv, ps.playerId);
  assert.equal(choice.replacingCommand, true);
  assert.equal(new Set(choice.cards.map(c => c.id)).size, 3);
  assert.ok(choice.cards.every(c => c.id !== 'band_fund' && c.id !== 'band_random'));
  assert.equal(normalizePersonalChoice(pub, priv, m.order[1].playerId), null);
  assert.equal(m.order[1].privateView().personalChoice, null);
  assert.equal(priv.canReady, false);
  assert.equal(ps.commandView().bandId, 'band_fund');
  const passive = choice.cards.find(c => bandCommand(m.gd.band(c.id)).mode === 'passive');
  assert.ok(passive, 'the item pool includes passive commands');
  const pick = { t: 'g.choice', choiceId: choice.id, idx: passive.idx };
  assert.deepEqual(m.handle(ps.playerId, pick), { ok: true });
  assert.equal(ps.privateView().personalChoice, null);
  assert.equal(ps.privateView().effectBandId, passive.id);
  assert.equal(ps.commandView(), null);
  assert.equal(ps.battleInput().bandId, passive.id);
  assert.equal(ps.bandId, 'band_fund');
  assert.ok(m.handle(ps.playerId, pick).error);
});

test('a pending dice choice blocks another die and is resolved at the prep deadline', t => {
  const { m, ps, piece } = setup(t, 'band_fund');
  const useDie = dice => m.handle(ps.playerId, { t: 'g.equip', itemUid: dice.uid, targetUid: piece.uid });
  assert.deepEqual(useDie(ps.acquireItem('chess_item_5_06_e_a')), { ok: true });
  const original = ps.personalChoice;
  const second = ps.acquireItem('chess_item_5_06_e_a');
  assert.equal(useDie(second).error, 'BAD_TARGET');
  assert.ok(ps.find(second.uid));
  assert.equal(ps.personalChoice, original);
  t.mock.method(m, 'startCombat', () => {});
  m.prepDeadline();
  assert.equal(ps.personalChoice, null);
  assert.ok(original.cards.some(c => c.id === ps.commandBandId()));
});

for (const versionData of [data, hotfix]) for (const band of Object.values(versionData.bands).filter(b => /点击使用|拖拽使用/.test(b.desc))) test(`${versionData.config.version.id} active command: ${band.bandId}`, t => {
  const f = setup(t, band.bandId, versionData), { ps, m } = f;
  let piece = f.piece;
  const command = ps.commandView();
  if (band.bandId === 'band_rich') ps.stats.gold = 120;
  if (band.bandId === 'band_iberia' && versionData === data) ps.bonds.iberiaShip = { active: true, count: 4, layers: 0 };
  if (band.bandId === 'band_protect') m.order[1].lp = 10;
  if (['band_gain', 'band_prepfin'].includes(band.bandId)) {
    const event = band.bandId === 'band_gain' ? 'SERVER_GAIN' : 'SERVER_PREP_FIN';
    const rec = Object.values(versionData.chess).find(c => !c.isGolden && !c.isDiy && m.pool.has(c.chessId) && c.garrisonIds?.some(g => versionData.garrisons[g]?.eventType === event));
    assert.ok(rec, `a ${event} trait exists`);
    piece = ps.acquireChess(rec.chessId, { source: 'test' });
  }
  if (band.bandId === 'band_breakaway') ps.acquireChess(piece.id, { source: 'test' });
  if (band.bandId === 'band_equipment' && !ps.shop.slots.some(s => s?.kind === 'item')) ps.shop.slots.push(ps._rollItemSlot());
  // band_pudd 只对普通装备生效（consume_on_equip / 法术不行，见 player/commands.js）：把道具栏换成一件确定的普通装备，
  // 免得用例依赖随机到的道具种类。
  if (band.bandId === 'band_pudd') {
    const equip = Object.values(versionData.items).find(i => !i.isGolden && i.itemType === 'EQUIP' && !/consume_on_equip/.test(String(i.kind)));
    const idx = ps.shop.slots.findIndex(s => s?.kind === 'item');
    const slot = { kind: 'item', id: equip.id, basePrice: ps.gd.itemPrice(equip.id), frozen: false, sold: false };
    if (idx >= 0) ps.shop.slots[idx] = slot; else ps.shop.slots.push(slot);
  }
  let target = { uid: piece.uid };
  if (command.target === 'shopChess') target = { slot: ps.shop.slots.findIndex(s => s?.kind === 'chess') };
  if (command.target === 'shopItem') target = { slot: ps.shop.slots.findIndex(s => s?.kind === 'item' && versionData.items[s.id]?.itemType === 'EQUIP' && !/consume_on_equip/.test(versionData.items[s.id]?.kind)) };
  if (command.target === 'tile') {
    const [row, col] = [...ps.deployMap().keys()].map(k => k.split(',').map(Number)).find(([r, c]) => !ps.board.has(`${r},${c}`)); target = { row, col };
  }
  const before = ps.funds, request = { ...ps.commandView(), ...target };
  const result = ps.useCommand(request);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(ps.commandView().revision, 1);
  assert.ok(ps.funds <= before || ['band_fund', 'band_protect', 'band_sell', 'band_gain'].includes(band.bandId));
  assert.ok(ps.useCommand(request).error, 'replaying the same revision cannot spend or use twice');
});

test('paid targeted command validates target, phase, funds, charge and stale requests before spending', t => {
  const { ps, m, piece, use } = setup(t, 'band_evolve');
  const before = ps.funds;
  assert.ok(use({ uid: 999999 }).error); assert.equal(ps.funds, before);
  ps.funds = 0; assert.equal(use({ uid: piece.uid }).error, 'NO_FUNDS');
  ps.funds = 4; ps.ready = true; assert.ok(use({ uid: piece.uid }).error); assert.equal(ps.funds, 4);
  ps.ready = false; m.phase = 'COMBAT'; assert.ok(use({ uid: piece.uid }).error); assert.equal(ps.funds, 4);
  m.phase = 'PREP'; assert.equal(use({ uid: piece.uid }).ok, true); assert.equal(ps.funds, 3);
  assert.ok(use({ uid: piece.uid }).error); assert.equal(ps.funds, 3);
});

test('evolve is temporary, equipment lending respects capacity, and pending commands survive checkpoints', t => {
  const { ps, m, piece, use } = setup(t, 'band_evolve');
  const original = piece.id;
  assert.equal(use({ uid: piece.uid }).ok, true);
  assert.equal(ps.battleInput().units.find(u => u.uid === piece.uid).chessId, ps.gd.goldenIdOf(original));
  assert.equal(piece.id, original);
  const copy = makeMatch({ data, humans: 2, fake: true, seed: 17 }); t.after(() => copy.m.dispose());
  assert.equal(restoreMatch(copy.m, snapshotMatch(m), { createRngFromState, log: { warn() {} } }), true);
  assert.equal(copy.m.players.get(ps.playerId).commandView().remaining, 0);
  ps.commandRoundStart(m.round + 1);
  assert.equal(ps.battleInput().units.find(u => u.uid === piece.uid).chessId, original);
});

test('dynamic command fees reset after use and reduce at prep end; cooldown survives round changes', t => {
  const { ps, m, use } = setup(t, 'band_closeout');
  assert.equal(ps.commandView().cost, 9); ps.commandPrepEnd(); assert.equal(ps.commandView().cost, 8);
  assert.equal(use({}).ok, true); assert.equal(ps.commandView().cost, 9);
  ps.bandId = 'band_lethania'; assert.equal(ps.commandView().cost, 1);
  assert.equal(use({}).ok, true); assert.equal(ps.commandView().cost, 2);
  ps.bandId = 'band_fund'; const funds = ps.funds; assert.equal(use({}).ok, true);
  const gain = ps.funds - funds; assert.ok(gain >= 1 && gain <= 6);
  const next = ps.commandView().readyRound; assert.equal(next, m.round + gain);
  m.round = next; assert.equal(ps.commandView().available, true);
});

test('treasure and shield have working deterministic battle hooks', t => {
  const { ps, m, piece, use } = setup(t, 'band_shield');
  assert.equal(use({ uid: piece.uid }).ok, true);
  ps.bandId = 'band_treasure';
  const [row, col] = [...ps.deployMap().keys()].map(k => k.split(',').map(Number)).find(([r, c]) => !ps.board.has(`${r},${c}`));
  assert.equal(use({ row, col }).ok, true);
  const treasure = ps.privateView().prepMapChars.find(u => u.defId === 'command_treasure');
  assert.equal(treasure?.spine, 'enemy_9038_achest');
  assert.deepEqual([treasure.y, treasure.x], [row, col]);
  assert.ok(m.prepFieldMeta(ps).units.some(u => u.uid === treasure.uid && u.spine === treasure.spine));
  const spec = { seed: 7, kind: 'normal', round: m.round, stageId: m.stageId, players: [ps.battleInput()], spawns: [] };
  const battle = createBattleFromSpec(spec, data);
  battle.start();
  assert.equal(battle.allyUnits.find(u => u.uid === treasure.uid)?.def.spine, treasure.spine);
  const u = battle.players[0].units.find(u => u.uid === piece.uid);
  for (let i = 0; i < 100; i++) battle.emit('attack', { attacker: u });
  assert.ok(u.buffs.some(b => b.shieldHits === 1));
  battle.forceEnd('cleared');
  assert.equal(battle.result().perPlayer[ps.playerId].coins, 1);
  const checked = validateClientResult(spec, compactResult(battle.result()), { gd: ps.gd });
  assert.equal(checked.ok, true, checked.reason);
  assert.equal(checked.result.perPlayer[ps.playerId].coins, 1);
  assert.equal(battle.errors.length, 0);
});

test('treasure requires ground-passable deploy tiles, including on the mirrored boss half', t => {
  const { ps, m, use } = setup(t, 'band_treasure', hotfix);
  const row = 12;
  const rows = Array(19).fill('r'.repeat(21));
  const bossRows = [...rows];
  rows[row] = 'rrrhrrrrrbrrrrrrrrrrr';
  bossRows[row - 7] = 'rrrrrrrrrrrrrrrrrbrrr'; // Right half's field col 17 is board col 3.
  m.stage = {
    rows, rowsByKind: { boss: bossRows },
    tiles: {
      r: { height: 'LOW', buildable: 'ALL', passable: 'ALL' },
      h: { height: 'HIGH', buildable: 'RANGED', passable: 'FLY_ONLY' },
      b: { height: 'LOW', buildable: 'ALL', passable: 'FLY_ONLY' },
    },
    devices: [{ role: 'platform', pos: [row, 5], alias: 'platform', active: true }],
    devicesByKind: { boss: [] },
  };
  ps.invalidateDeployMap();
  const before = ps.funds;
  for (const col of [3, 5, 9]) {
    assert.ok(ps.deployMap().has(`${row},${col}`), 'operators may deploy there');
    assert.equal(use({ row, col }).error, 'BAD_TARGET');
  }
  assert.equal(ps.funds, before);
  assert.equal(ps.commandView().revision, 0);
  assert.deepEqual(ps.privateView().prepMapChars, []);

  m.bossWaves = [{ players: [m.order[1].playerId, ps.playerId], wave: {} }];
  assert.equal(m.deployFieldOf(ps), 'bossR');
  assert.equal(use({ row, col: 3 }).error, 'BAD_TARGET');
  assert.equal(ps.funds, before);
  assert.equal(use({ row, col: 5 }).ok, true, 'the boss variant has no platform on this tile');
  assert.equal(ps.funds, before - 1);
});

test('command requests require authoritative scope and reject malformed targets', () => {
  const valid = { t: 'g.command', bandId: 'band_evolve', revision: 0, round: 1, uid: 7 };
  assert.equal(validateC2S(valid), null);
  assert.ok(validateC2S({ ...valid, revision: -1 }));
  assert.ok(validateC2S({ ...valid, row: -1 }));
  assert.ok(validateC2S({ ...valid, uid: 'foreign' }));
});

test('survive performs an opening knock-out and supplies exactly two further revives', t => {
  const { ps, m, piece, use } = setup(t, 'band_survive');
  assert.equal(use({ uid: piece.uid }).ok, true);
  const battle = createBattleFromSpec({ seed: 8, kind: 'normal', stageId: m.stageId, players: [ps.battleInput()], spawns: [] }, data);
  battle.start();
  const u = battle.players[0].units.find(u => u.uid === piece.uid);
  assert.equal(u.alive, true);
  battle.retreat(u, { reason: 'killed' }); assert.equal(u.alive, true);
  battle.retreat(u, { reason: 'killed' }); assert.equal(u.alive, true);
  battle.retreat(u, { reason: 'killed' }); assert.equal(u.alive, false);
  assert.equal(battle.errors.length, 0);
});

for (const versionData of [data, hotfix]) {
  test(`${versionData.config.version.id}: substitute deploys the visually rightmost bench operator on first damage`, t => {
    const { ps, m, piece, use } = setup(t, 'band_breakaway', versionData);
    const reserve = ps.acquireChess(piece.id, { source: 'test' });
    const otherId = [...m.pool.entries.keys()].find(id => id !== piece.id && versionData.chess[id]?.tier === 2);
    const other = ps.acquireChess(otherId, { source: 'test' });
    assert.ok(ps.hand.indexOf(other) < ps.hand.indexOf(reserve));
    assert.ok(other.benchSlot < reserve.benchSlot);
    assert.equal(use({ uid: piece.uid }).ok, true);
    assert.equal(ps.battleInput().playerEffects.find(e => e.data?.kind === 'substitute').data.reserve, reserve.uid);
    [reserve.benchSlot, other.benchSlot] = [other.benchSlot, reserve.benchSlot];
    const input = ps.battleInput();
    assert.equal(input.playerEffects.find(e => e.data?.kind === 'substitute').data.reserve, other.uid);
    const battle = createBattleFromSpec({ seed: 9, kind: 'normal', stageId: m.stageId, players: [input], spawns: [] }, versionData);
    battle.start();
    const u = battle.players[0].units.find(u => u.uid === piece.uid);
    const r = battle.players[0].units.find(u => u.uid === other.uid);
    assert.equal(r.alive, false);
    battle.emit('damaged', { target: u, amount: 1 });
    assert.equal(u.alive, false);
    assert.equal(r.alive, true);
    assert.deepEqual([r.tileR, r.tileC], [u.tileR, u.tileC]);
    assert.equal(battle.errors.length, 0);
  });

  test(`${versionData.config.version.id}: substitute follows only the elite that consumed the marked operator`, t => {
    const { ps, m, piece, row, col } = setup(t, 'band_breakaway', versionData);
    const send = msg => assert.deepEqual(m.handle(ps.playerId, msg), { ok: true });
    const otherIds = [...ps.pool.entries.keys()]
      .filter(id => id !== piece.id && ps.gd.tierOf(id) === 2).slice(0, 3);
    const allies = otherIds.slice(0, 2).map(id => ps.acquireChess(id, { source: 'test' }));
    for (const ally of allies) {
      const [r, c] = legalTileFor(m, ps, ally.id);
      send({ t: 'g.move', uid: ally.uid, to: { area: 'board', row: r, col: c } });
    }
    const reserve = ps.acquireChess(otherIds[2], { source: 'test' });
    const { bandId, round, revision } = ps.commandView();
    send({ t: 'g.command', bandId, round, revision, uid: piece.uid });
    ps.shop.slots = [0, 1].map(() => ({
      kind: 'chess', id: piece.id, basePrice: ps.gd.chessPrice(piece.id), sold: false,
    }));
    send({ t: 'g.buy', slot: 0 });
    send({ t: 'g.buy', slot: 1 });
    const elite = ps.board.get(`${row},${col}`);
    assert.equal(elite.id, ps.gd.goldenIdOf(piece.id));
    assert.notEqual(elite.uid, piece.uid);

    const input = JSON.parse(JSON.stringify(ps.battleInput()));
    const marks = input.playerEffects.filter(e => e.key === 'command' && e.data?.kind === 'substitute');
    assert.deepEqual(marks.map(e => e.data.uid), [elite.uid]);
    const battle = createBattleFromSpec({ seed: 9, kind: 'normal', round, stageId: m.stageId, players: [input], spawns: [] }, versionData);
    battle.start();
    const unit = uid => battle.players[0].units.find(u => u.uid === uid);
    const enemy = battle.spawnEnemy('command_test', {
      pos: [10, 0], def: { name: 'test', stats: { maxHp: 100, atk: 1, def: 0, res: 0, moveSpeed: 1, bat: 1 } },
    });
    const hit = target => {
      const hp = target.hp;
      battle.dealDamage({ source: enemy, target, amount: 1, type: 'true' });
      assert.ok(!target.alive || target.hp < hp);
    };
    const unmarked = allies.map(ally => unit(ally.uid));
    unmarked.forEach(hit);
    assert.ok(unmarked.every(ally => ally.alive));
    const substitute = unit(reserve.uid);
    assert.equal(substitute.alive, false);
    const marked = unit(elite.uid);
    hit(marked);
    assert.equal(marked.alive, false);
    assert.equal(substitute.alive, true);
    assert.deepEqual([substitute.tileR, substitute.tileC], [marked.tileR, marked.tileC]);
    unmarked.forEach(hit);
    assert.ok(unmarked.every(ally => ally.alive));
    assert.equal(battle.errors.length, 0);
  });
}

test('fear triggers on a crossing enemy once; touched treasure is permanently removed', t => {
  const { ps, m, use } = setup(t, 'band_dance');
  const [row, col] = [...ps.deployMap().keys()].map(k => k.split(',').map(Number)).find(([r, c]) => !ps.board.has(`${r},${c}`));
  assert.equal(use({ row, col }).ok, true);
  assert.equal(ps.privateView().commandTiles.length, 1);
  assert.equal(m.prepFieldMeta(ps).commandTiles.length, 1);
  ps.bandId = 'band_treasure'; assert.equal(use({ row, col }).ok, true);
  const battle = createBattleFromSpec({ seed: 10, kind: 'normal', stageId: m.stageId, players: [ps.battleInput()], spawns: [] }, data);
  battle.start();
  const [r, c] = battle.mapTile(battle.players[0], row, col);
  assert.deepEqual(battle.snapshot().commandTiles.map(m => [m.row,m.col]), [[r,c]]);
  const enemy = battle.spawnEnemy('command_test', { pos: [r, c], def: { name: 'test', stats: { maxHp: 100, atk: 1, def: 0, res: 0, moveSpeed: 1, bat: 1 } } });
  battle.emit('tick', { dt: 1 / 30 });
  assert.ok(enemy.buffs.some(b => b.status === 'fear'));
  assert.deepEqual(battle.snapshot().commandTiles, []);
  const second = battle.spawnEnemy('command_second', { pos: [r,c], def: enemy.def });
  battle.emit('tick', { dt: 1 / 30 });
  assert.ok(!second.buffs.some(b => b.status === 'fear'), 'the consumed tile cannot trigger again');
  const treasure = battle.players[0].units.find(u => u.defId === 'command_treasure');
  assert.equal(treasure.alive, false);
  battle.forceEnd('cleared'); ps.settleCommandEffects(battle.result().perPlayer[ps.playerId]);
  assert.equal(ps.effects.some(e => e.key === 'command' && e.data.kind === 'treasure'), false);
  assert.equal(battle.errors.length, 0);
});

test('fear field may target a tile an operator already stands on; other tile commands still refuse it', t => {
  // 用户报告：妮芙「溃心领域」的恐惧地块在官服可以直接放在干员脚下；原实现报无效目标，必须先移开干员才能用。
  const { ps, piece, row, col, use } = setup(t, 'band_dance');
  assert.equal(ps.board.get(`${row},${col}`)?.uid, piece.uid, 'the setup operator stands on the target tile');
  assert.equal(ps.commandView().target, 'tile');
  const before = ps.funds;
  assert.equal(use({ row, col }).ok, true);
  assert.equal(ps.funds, before, '溃心领域 costs nothing');
  const fear = ps.effects.find(e => e.key === 'command' && e.data.kind === 'fear');
  assert.ok(fear, 'the fear field effect targets the occupied tile');
  assert.equal(fear.data.row, row);
  assert.equal(fear.data.col, col);
  assert.equal(ps.privateView().commandTiles.length, 1);
  // 宝藏探机（band_treasure）同属地块指令，但占用格仍然被拒绝，且拒绝发生在扣费之前
  ps.bandId = 'band_treasure';
  const beforeTreasure = ps.funds;
  assert.equal(use({ row, col }).error, 'BAD_TARGET');
  assert.equal(ps.funds, beforeTreasure, 'a rejected tile target never pays');
  assert.equal(ps.effects.filter(e => e.key === 'command').length, 1, 'no treasure effect was created');
  // 溃心领域也没有放弃地块合法性：部署地图之外的格子依旧无效
  ps.bandId = 'band_dance';
  assert.equal(use({ row: -1, col: -1 }).error, 'BAD_TARGET');
});
