import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { makeMatch, legalTileFor } from '../match/harness.js';
import { GameData } from '../../server/match/gamedata.js';
import { benchCapacity, benchKind } from '../../shared/benchSlots.js';

const data = getVersionData('act3autochess@V3_1');
afterEach(() => setGameData(null));
const operator = (name, elite = false, version = data) => Object.values(version.chess).find(c => c.name === name && !!c.isGolden === elite);
function field(name, { elite = false, skillIndex, tokenId, bonds = {}, version = data } = {}) {
  const c = operator(name, elite, version);
  assert.ok(c, name);
  const raw = { ...version, chess: { ...version.chess, third_guard: chessRec({ id: 'third_guard', stats: { maxHp: 10000, atk: 0, def: 1000 } }) },
    enemies: { ...version.enemies, enemy_third_summon: enemyRec({ key: 'enemy_third_summon', hp: 1000000, atk: 0, speed: 0 }) } };
  setGameData(raw);
  const units = [{ chessId: c.chessId, uid: 1, row: 10, col: 4, ...(skillIndex == null ? {} : { skillIndex }) },
    { chessId: 'third_guard', uid: 2, row: 10, col: 5 }];
  if (tokenId) units.push({ kind: 'token', tokenId, ownerUid: 1, uid: 3, row: 11, col: 4 });
  const h = makeBattle({ data: new DataSource(raw, null), units, bonds, autoFinish: false, timeLimit: 120, captureNoisy: true });
  h.step(1);
  return h;
}

test('third-season summon variants belong to the actual operator and both normal / elite bodies', () => {
  const gd = new GameData(data, 'mode_multi_normal');
  for (const c of Object.values(data.chess)) for (const id of c.tokens || []) {
    const token = data.tokens[id], v = token?.variants?.[c.chessId];
    assert.ok(v, `${c.name} ${c.chessId}: ${id}`);
    assert.ok(v.stats.maxHp > 0, `${c.chessId}: ${id}`);
    assert.ok(Array.isArray(v.sources), `${c.chessId}: ${id}`);
  }
  for (const name of ['缪尔赛思', '伺夜', '浊心斯卡蒂', '夜莺', '涤火杰西卡']) {
    for (const elite of [false, true]) assert.ok(gd.placeableTokens(operator(name, elite).chessId).length, `${name} elite=${elite}`);
  }
  assert.deepEqual(gd.placeableTokens(operator('夕').chessId), [], '小自在 is automatic, never a loose bench piece');
});

for (const name of ['缪尔赛思', '伺夜']) for (const elite of [false, true]) {
  test(`third-season ${name} elite=${elite} creates its actual reinforcement on deployment`, () => {
    const h = field(name, { elite });
    const id = operator(name, elite).tokens[0];
    const t = h.b.allyUnits.find(u => u.defId === id && u.alive && u.ownerUnit?.uid === 1);
    assert.ok(t, id);
    assert.equal(t.def.raw.variants[t.ownerUnit.defId].level, operator(name, elite).status.level);
    assert.deepEqual(h.b.errors, []);
    checkInvariants(h.b);
  });
}

for (const elite of [false, true]) test(`third-season 夕 elite=${elite} summons 小自在 on its first attack`, () => {
  const h = field('夕', { elite });
  h.spawn('enemy_third_summon', { pos: [10, 6] });
  assert.ok(h.runUntil(() => h.b.allyUnits.some(u => u.defId === 'token_10015_dusk_drgn' && u.alive), 8));
  const token = h.b.allyUnits.find(u => u.defId === 'token_10015_dusk_drgn');
  assert.equal(token.ownerUnit.uid, 1);
  assert.deepEqual(h.b.errors, []);
  checkInvariants(h.b);
});

for (const [name, id] of [['浊心斯卡蒂', 'token_10017_skadi2_dedant'], ['夜莺', 'token_10003_cgbird_bird'], ['涤火杰西卡', 'token_10032_jesca2_jckshd']]) {
  test(`third-season ${name} deploys its manually placed summon with the correct owner`, () => {
    const h = field(name, { tokenId: id });
    const summon = h.unit(3);
    assert.ok(summon.alive && summon.deployed, id);
    assert.equal(summon.ownerUnit.uid, 1);
    assert.ok(summon.s.maxHp > 0);
    assert.deepEqual(h.b.errors, []);
    checkInvariants(h.b);
  });
}

test('third-season Nightingale Phantoms receive 聚合 recovery while losing HP', () => {
  for (const version of [data, getVersionData('act3autochess@V3_1_1')]) for (const elite of [false, true]) {
    const h = field('夜莺', { version, elite, skillIndex: 1, tokenId: 'token_10003_cgbird_bird',
      bonds: { docShip: { active: true, count: 2, tier: 1, layers: 20 } } });
    const nightingale = h.unit(1), phantom = h.unit(3);
    const hp = phantom.hp = phantom.s.maxHp / 2;
    assert.equal(h.b.heal({ source: nightingale, target: phantom, amount: 100 }), 0, 'ordinary healing is blocked');
    assert.equal(h.b.injuredAlliesInKeys(nightingale.rangeKeys, nightingale).includes(phantom), false);
    const restores = [];
    h.b.on('hpChanged', e => { if (e.target === phantom && e.kind === 'restore') restores.push(e); });
    h.run(1.1);
    assert.equal(restores.length, 1);
    assert.equal(restores[0].source, nightingale);
    assert.ok(Math.abs(restores[0].amount - nightingale.s.atk * 0.184) < 0.001);
    assert.ok(Math.abs(phantom.hp - (hp + restores[0].amount - phantom.s.maxHp * 0.03)) < 0.001);
    assert.deepEqual(h.b.errors, []);
  }
});

for (const [name, id] of [['耀骑士临光', 'token_10019_nearl2_sword'], ['迷迭香', 'token_10012_rosmon_shield']]) {
  test(`third-season ${name} S3 spawns its skill summon using the selected skill variant`, () => {
    const h = field(name, { skillIndex: 2 });
    const caster = h.unit(1);
    h.spawn('enemy_third_summon', { pos: [10, 4] });
    caster.skill.sp = caster.skill.spCost;
    assert.ok(h.runUntil(() => h.b.allyUnits.some(u => u.defId === id && u.alive), 8), id);
    assert.ok(h.b.allyUnits.some(u => u.defId === id && u.ownerUnit === caster));
    assert.deepEqual(h.b.errors, []);
    checkInvariants(h.b);
  });
}

test('third-season bench summons wait for the deployment: none on the buy, the stack after it', t => {
  const h = makeMatch({ data, humans: 1, seed: 7 }).start();
  t.after(() => h.m.dispose());
  h.m.enterBandDraft();
  assert.deepEqual(h.m.handle('p_0', { t: 'g.band', bandId: 'band_amiya' }), { ok: true });
  assert.deepEqual(h.m.handle('p_0', { t: 'g.allianceDiyReady' }), { ok: true });
  h.runToPhase('PREP');
  const ps = h.ps('p_0');
  ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null);
  ps.recompute();
  const birds = () => [...ps.hand, ...ps.temp].filter(p => p?.kind === 'token' && p.id === 'token_10003_cgbird_bird');
  // 购入：干员进整备区，召唤物不随之出现（用户 2026-11-18 反馈：官方是先部署上场，召唤物才出现在整备区）
  const owner = ps.acquireChess(operator('夜莺').chessId, { fromPool: false, silent: true });
  assert.ok(owner && ps.hand.includes(owner), 'the bought 夜莺 waits in the 整备区');
  assert.deepEqual(birds(), [], 'no summon in the 整备区 before the operator is deployed');
  // 上场：召唤物随部署进入整备区，仍是干员区的卡
  const [row, col] = legalTileFor(h.m, ps, owner.id);
  assert.deepEqual(h.m.handle('p_0', { t: 'g.move', uid: owner.uid, to: { area: 'board', row, col }, dir: 'RIGHT' }), { ok: true });
  const pieces = birds();
  assert.equal(pieces.length, 1, 'one stack per summon type');
  assert.equal(benchKind(pieces[0]), 'operator', 'a summon is an operator-region card');
  assert.ok(pieces[0].benchSlot >= 0 && pieces[0].benchSlot < benchCapacity('chess'), 'it takes an operator pad');
  assert.ok(pieces.reduce((n, p) => n + p.count, 0) >= 2);
  assert.deepEqual(h.logs.error, []);
});

for (const c of Object.values(data.chess).filter(c => c.profession === 'MEDIC' && c.subProfessionId !== 'incantationmedic')) {
  test(`third-season ${c.name} elite=${c.isGolden} heals an injured ally while an enemy is also in range`, () => {
    const h = field(c.name, { elite: c.isGolden }), medic = h.unit(1), ally = h.unit(2);
    assert.equal(medic.profile.dmgType, 'heal');
    ally.hp = 1000;
    const e = h.spawn('enemy_third_summon', { pos: [10, 6] });
    const before = e.hp;
    h.run(5);
    assert.ok(medic.stats.heal > 0, `${c.name}: healing=${medic.stats.heal}`);
    assert.ok(ally.hp > 1000, `${c.name}: ally HP=${ally.hp}`);
    assert.ok(e.hp <= before, `${c.name} must never restore enemy HP`);
    for (const event of h.hooks.attack || []) if (event.attacker === medic && event.profile?.dmgType === 'heal') {
      assert.ok(event.targets.every(t => t.side === 'ally'));
    }
    assert.deepEqual(h.b.errors, []);
    checkInvariants(h.b);
  });
}

test('third-season bards retain passive ally regeneration without ordinary enemy attacks', () => {
  for (const name of ['浊心斯卡蒂', '魔王']) {
    const h = field(name), bard = h.unit(1), ally = h.unit(2);
    ally.hp = 1000;
    h.spawn('enemy_third_summon', { pos: [10, 6] });
    h.run(3);
    assert.ok(ally.hp > 1000, name);
    assert.equal(bard.profile.noAttack, true, name);
    assert.deepEqual(h.b.errors, []);
  }
});
