import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { setGameData, bondParamsFor, bondReplaced } from '../../server/sim/content/support/index.js';
import { battleEffectOf, itemGrants } from '../../server/sim/content/items/battle.js';
import { makeBattle, chessRec, enemyRec } from '../helpers/battleHarness.js';
import { makeMatch, give } from '../match/harness.js';
import { createRegistry } from '../../server/match/effectsMeta.js';
import { registerMeta } from '../../server/sim/content/bonds/addon.js';
import { installLordArtsAddition } from '../../server/sim/content/kits/shared/lord.js';

const official = getVersionData('act3autochess@V3_1');
afterEach(() => setGameData(null));
function battle(bonds, garrisons = [], reserves = [], opts = {}, versionData = official) {
  const rec = chessRec({ id: 'test_third_a', bonds: Object.keys(bonds), stats: { atk: 100, maxHp: 1000 },
    rangeGrid: [[0, 0], [0, 1], [1, 0]] });
  rec.garrisonIds = garrisons;
  const data = { ...versionData, chess: { ...versionData.chess, test_third_a: rec },
    enemies: { ...versionData.enemies, enemy_third_test: enemyRec({ key: 'enemy_third_test', hp: 100000, def: 0, res: 0, speed: 0 }),
      enemy_third_fly: enemyRec({ key: 'enemy_third_fly', hp: 100000, def: 0, res: 0, speed: 0, motion: 'FLY', atk: 300, range: 3 }) } };
  setGameData(data);
  const h = makeBattle({ ...opts, data: new DataSource(data, null), units: [
    { chessId: rec.chessId, uid: 1, row: 10, col: 4 }, ...(opts.units ?? []),
  ],
    ...(reserves.length ? { players: [{ playerId: 'p1', seat: 0, bonds, units: [
      { chessId: rec.chessId, uid: 1, row: 10, col: 4 },
      ...reserves.map((slot, i) => ({ chessId: rec.chessId, uid: i + 2, row: 0, col: 0, commandReserve: true, bondReserve: true, reserveSlot: slot })),
    ] }] } : {}), bonds, timeLimit: 120, autoFinish: false });
  h.step(1);
  h.u = h.b.allyUnits.find(u => u.kind === 'op');
  return h;
}
const active = (count, layers = 0) => ({ active: true, count, tier: count >= 3 ? 2 : 1, layers });

test('V3_1_1 strategies pass their active bond variants into the simulation', (t) => {
  const hotfix = getVersionData('act3autochess@V3_1_1');
  setGameData(hotfix);
  const h = makeMatch({ data: hotfix, humans: 1, fake: true, seed: 17 }).start();
  t.after(() => h.m.dispose());
  const ps = h.m.order[0];
  for (const [band, bond, effectKey] of [
    ['band_kjerag2', 'kjeragShip', 'bondeffect_kjerag_2'],
    ['band_siracusa', 'siracusaShip', 'bondeffect_siracusa_2'],
  ]) {
    setGameData(hotfix);
    ps.bandId = band;
    ps.bonds[bond] = active(6);
    h.m.dispatch(ps, 'onPrepStart', { round: 1 });
    const state = ps.battleInput().bonds[bond];
    assert.equal(state.effectKey, effectKey);
    const v = battle({ [bond]: state }, [], [], {}, hotfix);
    if (bond === 'kjeragShip') {
      assert.equal(v.b.allyUnits.filter(u => u.defId === 'enemy_9024_acsgnt').length, 1);
    } else {
      assert.ok(v.u.findBuff('bond:third:siracusaShip'));
      assert.equal(v.u.s.flags.stealth, undefined);
      assert.equal(v.u.findBuff('bond:siracusa'), null);
    }
    assert.deepEqual(v.b.errors, []);
  }
});

test('every third-season bond has official effect parameters and counting metadata', () => {
  for (const [id, b] of Object.entries(official.bonds)) {
    assert.ok(b.buffs.length, id);
    assert.ok(b.activeCount > 0, id);
    assert.ok(b.countMode, id);
  }
  assert.deepEqual(official.bonds.yanShip.thresholds, [3, 6]);
  assert.deepEqual(official.bonds.preciShip.thresholds, [2, 3]);
  assert.deepEqual(official.bonds.deputShip.thresholds, [2, 3]);
  assert.equal(official.bonds.investShip.countsHand, true);
  assert.equal(official.bonds.suntShip.countsGoldenOnly, true);
  assert.equal(official.bonds.soloShip.maxCount, 1);
});

test('third-season Yan uses its own ATK numbers, gains elemental riders at six, and never spawns old 炎佑', () => {
  const h = battle({ yanShip: active(6, 10) });
  assert.ok(Math.abs(h.u.s.atk - 132) < 0.001);
  assert.equal(h.b.allyUnits.length, 1);
  const e = h.spawn('enemy_third_test', { pos: [10, 5] });
  h.b.dealDamage({ source: h.u, target: e, amount: 10, type: 'phys', attackType: 'NORMAL' });
  assert.ok(Object.values(e.elem).some(n => n > 0));
  assert.equal(h.b.errors.length, 0);
});

test('third-season Precision reads restored attack and upper-tier penetration parameters', () => {
  const h = battle({ preciShip: active(3, 10) });
  assert.ok(Math.abs(h.u.s.atk - 122) < 0.001);
  assert.ok(Math.abs(h.u.s.defIgnorePct - 0.3) < 0.001);
  assert.ok(Math.abs(h.u.s.resIgnorePct - 0.3) < 0.001);
});

test('third-season Arcane adds one arts hit and shreds RES without recursive procs', () => {
  const h = battle({ arcaneShip: active(3, 10) });
  const e = h.spawn('enemy_third_test', { pos: [10, 5] });
  const before = e.hp;
  h.b.dealDamage({ source: h.u, target: e, amount: 10, type: 'phys' });
  assert.ok(Math.abs(before - e.hp - 34) < 0.001);
  assert.equal(e.findBuff('bond:third:arcane:res:p1').mods.resFlat, -1);
  assert.equal(h.b.errors.length, 0);
});

test('third-season Arcane does not proc from a Lord module’s arts addition', () => {
  const h = battle({ arcaneShip: active(3, 10) });
  const e = h.spawn('enemy_third_test', { pos: [10, 5] });
  installLordArtsAddition(h.b, h.u, 0.25);
  let arcaneHits = 0;
  h.b.on('damaged', c => {
    if (c.dmg?.tags?.includes('bond:third:arcane')) arcaneHits++;
  });
  h.b.dealDamage({ source: h.u, target: e, amount: 10, type: 'phys' });
  assert.equal(arcaneHits, 1);
  assert.deepEqual(h.b.errors, []);
});

test('third-season Siracusa grants deployment ASPD without the previous-season stealth', () => {
  const h = battle({ siracusaShip: active(6, 10) });
  assert.ok(Math.abs(h.u.s.aspd - 133) < 0.001);
  assert.equal(!!h.u.s.flags.stealth, false);
});

test('Ursus temporary layers affect live stats, while later permanent gains settle separately', () => {
  for (const versionData of [official, getVersionData('act3autochess@V3_1_1')]) {
    const h = battle({ ursusShip: active(3) }, ['garrison_184_a', 'garrison_190_a'], [], {}, versionData);
    const player = h.b.getPlayer('p1');
    const state = player.bonds.ursusShip;
    assert.equal(h.b.addTemporaryLayers('p1', 'ursusShip', 5), 5);
    h.step(1);
    assert.ok(h.u.s.atk > 135);
    assert.deepEqual(h.b.result().perPlayer.p1.layerGains, {});
    const killsPerLayer = versionData.garrisons.garrison_190_a.bb.kill_count;
    for (let i = 0; i < 3 * killsPerLayer; i++) h.b.kill(h.spawn('enemy_third_test', { pos: [10, 5] }));
    assert.equal(state.layers, 8);
    assert.equal(player.temporaryLayers.ursusShip, 5);
    assert.equal(h.b.result().perPlayer.p1.layerGains.ursusShip, 3);
    h.b.forceEnd('timeout');
    assert.equal(h.b.result().perPlayer.p1.layerGains.ursusShip, 5);
    assert.equal(state.layers, 5, 'the other three temporary layers expire');
    assert.equal(player.temporaryLayers, undefined);
  }
});

test('Ursus: a full live total does not block permanent gains, and conversion consumes only the temporary balance', () => {
  const h = battle({ ursusShip: active(3, 995) }, ['garrison_184_a', 'garrison_21_a']);
  const player = h.b.getPlayer('p1');
  const state = player.bonds.ursusShip;
  assert.equal(h.b.addTemporaryLayers('p1', 'ursusShip', 9), 4);
  assert.equal(state.layers, 999);
  assert.equal(h.b.addLayers('p1', 'ursusShip', 3, 'garrison'), 3);
  assert.equal(state.layers, 999);
  assert.equal(player.temporaryLayers.ursusShip, 1);
  assert.equal(h.b.result().perPlayer.p1.layerGains.ursusShip, 3);
  h.b.forceEnd('timeout');
  assert.equal(h.b.result().perPlayer.p1.layerGains.ursusShip, 4);
  assert.equal(state.layers, 999);
  assert.deepEqual(h.b.errors, []);
});

test('temporary layers without a conversion trait expire and do not enter the battle result', () => {
  const h = battle({ ursusShip: active(3, 995), yanShip: active(3, 10) });
  const { bonds } = h.b.getPlayer('p1');
  assert.equal(h.b.addTemporaryLayers('p1', 'ursusShip', 4), 4);
  assert.equal(h.b.addTemporaryLayers('p1', 'yanShip', 12), 12);
  assert.equal(h.b.addLayers('p1', 'ursusShip', 3, 'garrison'), 3);
  h.b.forceEnd('timeout');
  assert.deepEqual(h.b.result().perPlayer.p1.layerGains, { ursusShip: 3 });
  assert.equal(bonds.ursusShip.layers, 998);
  assert.equal(bonds.yanShip.layers, 10);
});

test('third-season first-damage cold triggers once per enemy', () => {
  const h = battle({}, ['garrison_88_a']);
  const e = h.spawn('enemy_third_test', { pos: [10, 5] });
  h.b.dealDamage({ source: h.u, target: e, amount: 1, type: 'phys' });
  assert.equal(!!e.s.flags.cold, true);
  h.b.removeBuff(e, 'cold');
  h.b.dealDamage({ source: h.u, target: e, amount: 1, type: 'phys' });
  assert.equal(!!e.s.flags.cold, false);
  assert.equal(h.b.errors.length, 0);
});

test('third-season event runes execute their referenced SP payload instead of dropping it as a zero-layer gain', () => {
  const h = battle({}, ['garrison_155_a']);
  let sp = 0;
  h.u.skill.gainSp = n => { sp += n; }; // the engine gains SP through gainSp (skills.js); addSp never existed
  const e = h.spawn('enemy_third_test', { pos: [10, 5] });
  h.b.applyStatus(e, 'freeze', { duration: 2, source: h.u });
  assert.equal(sp, 1);
  assert.equal(h.b.errors.length, 0);
});

test('third-season Lethania summons official small measures at enemy deaths and enforces the field cap', () => {
  const h = battle({ lethaniaShip: active(3, 10) });
  for (let i = 0; i < 15; i++) h.b.kill(h.spawn('enemy_third_test', { pos: [10, 6] }));
  const summons = h.b.allyUnits.filter(u => u.defId === 'enemy_9025_aclts');
  assert.equal(summons.length, 10);
  assert.ok(Math.abs(summons[0].s.atk - 630) < 0.01);
  h.step(35);
  assert.ok(summons[0].hp < summons[0].s.maxHp);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season Lethania: a small measure pursues, blocks and deals arts damage', () => {
  const h = battle({ lethaniaShip: active(3, 10) });
  h.b.kill(h.spawn('enemy_third_test', { pos: [10, 6] }));
  const measure = h.b.allyUnits.find(u => u.defId === 'enemy_9025_aclts');
  assert.ok(measure);
  const enemy = h.spawn('enemy_third_test', { pos: [10, 8] });
  const hits = [];
  h.b.on('damaged', c => { if (c.source === measure && c.target === enemy) hits.push(c.type); });
  h.step(185);
  assert.deepEqual([measure.tileR, measure.tileC], [10, 8]);
  assert.equal(enemy.blockedBy, measure);
  assert.deepEqual(hits, ['arts']);
  assert.ok(h.eventsOf('atk').some(e => e[1] === measure.id && e[2] === enemy.id));
  assert.deepEqual(h.b.errors, []);
});

test('third-season Lethania: a chorus fires behind itself at range and its fourth attack strikes twice', () => {
  const h = battle({ lethaniaShip: active(6, 10) });
  h.b.rng.chance = () => true;
  h.b.kill(h.spawn('enemy_third_test', { pos: [10, 8] }));
  const chorus = h.b.allyUnits.find(u => u.defId === 'enemy_9026_acltm');
  assert.ok(chorus);
  const enemy = h.spawn('enemy_third_test', { pos: [10, 6] });
  const hits = [];
  h.b.on('damaged', c => { if (c.source === chorus && c.target === enemy) hits.push(c.type); });
  h.step(299);
  assert.equal(enemy.blockedBy, null);
  assert.equal(h.eventsOf('atk').filter(e => e[1] === chorus.id && e[2] === enemy.id).length, 4);
  assert.deepEqual(hits, Array(5).fill('arts'));
  assert.deepEqual(h.b.errors, []);
});

test('third-season Lethania: a measure stands on the enemy road where the corpse fell, not only on a deployable tile', () => {
  // 官方：“场上敌方单位被击倒时在附近召唤‘一个小节’”。两个召唤物都是地面单位（attackKind MELEE / RANGED，阻挡 1 / 2），
  // 跟雪山巨人一样走敌人同款路面；以前用 canStand（部署规则）选点，敌人倒在蓝门 (9,2) 这类“可走但不可部署”的格子上时
  // 召唤物会被挤到隔壁部署格。
  const h = battle({ lethaniaShip: active(3, 30) }, [], [], { stageId: 'act3autochess_m03' });
  const GATE = [9, 2];
  assert.equal(h.b.grid.walkable(GATE[0], GATE[1]), true, 'fixture: the blue gate is walkable');
  assert.equal(h.b.grid.canStand(GATE[0], GATE[1]), false, 'fixture: the blue gate takes no deployment');
  const measures = () => h.b.allyUnits.filter((u) => u.defId === 'enemy_9025_aclts' || u.defId === 'enemy_9026_acltm');
  let s = null;
  for (let i = 0; i < 40 && !s; i++) {
    const before = measures().length;
    h.b.kill(h.spawn('enemy_third_test', { pos: GATE }));
    const now = measures();
    if (now.length > before) s = now[now.length - 1];
  }
  assert.ok(s, 'a measure is summoned');
  assert.deepEqual([s.tileR, s.tileC], GATE, 'it stands on the tile the enemy fell on (the enemy road)');
  assert.equal(h.b.grid.walkable(s.tileR, s.tileC), true, 'a ground summon never stands on a platform');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season six-member Kjerag creates its giant and applies layer scaling', () => {
  const h = battle({ kjeragShip: active(6, 30) });
  const giant = h.b.allyUnits.find(u => u.defId === 'enemy_9024_acsgnt');
  assert.ok(giant);
  assert.ok(Math.abs(giant.s.atk - 1472) < 0.01);
  assert.equal(giant.s.maxHp, 25200);
  h.spawn('enemy_third_test', { pos: [10, 7] });
  h.step(180);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

for (const id of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
  test(`${id}: Kjerag rounds the ice walls on #09 and fires at the enemy it reaches`, () => {
    const kjeragShip = { ...active(6, 30), ...(id.endsWith('_1') ? { effectKey: 'bondeffect_kjerag_2' } : {}) };
    const h = battle({ kjeragShip }, [], [], {
      kind: 'boss', stageId: 'act3autochess_m09', captureNoisy: true,
    }, getVersionData(id));
    const giant = h.b.allyUnits.find(u => u.defId === 'enemy_9024_acsgnt');
    assert.ok(giant);
    assert.ok(h.b.relocate(giant, 2, 3, { share: true }));
    const target = h.spawn('enemy_third_test', { pos: [2, 9] });
    let usedBend = false;
    const hit = () => {
      usedBend ||= giant.tileR >= 4;
      return h.hooksOf('damaged').some(c => c.source === giant && c.target === target && c.amount > 0);
    };
    assert.ok(h.runUntil(hit, 45), 'the giant leaves the blocked corridor and lands a hit');
    assert.ok(usedBend, 'the firing tile is reached by the inside bend');
    assert.ok(h.b.grid.groundPassable(giant.tileR, giant.tileC));
    assert.deepEqual(h.b.errors, []);
  });
}

test('third-season Kjerag attacks an in-range ground enemy behind it', () => {
  const h = battle({ kjeragShip: active(6, 30) }, [], [], { captureNoisy: true });
  const giant = h.b.allyUnits.find(u => u.defId === 'enemy_9024_acsgnt');
  assert.ok(h.b.relocate(giant, 10, 6, { share: true }));
  assert.equal(giant.dir, 'RIGHT');
  const target = h.spawn('enemy_third_test', { pos: [10, 3.6] });
  assert.ok(h.runUntil(() => h.hooksOf('damaged').some(c => c.source === giant && c.target === target), 8));
  assert.equal(giant.tileC, 6, 'an enemy within the attack radius needs no movement');
});

test('third-season Kjerag: the giant appears at the blue gate and walks the enemy road toward them', () => {
  // 官方：雪山巨人从蓝门出现、再走向敌人；它是**地面单位**，只能走敌人同款路面（pass ALL 的 road/floor），
  // 上不了高台。蓝门 = 地图上的 tile_end（special 'end'）。
  const h = battle({ kjeragShip: active(6, 30) }, [], [], { stageId: 'act3autochess_m03' });
  const giant = h.b.allyUnits.find((u) => u.defId === 'enemy_9024_acsgnt');
  assert.ok(giant, 'the giant is summoned');
  const R = h.b.rect;
  let gate = null, bestD = Infinity;
  for (let r = 0; r < 19; r++) for (let c = 0; c < 21; c++) {
    const t = h.b.grid.tile(r, c);
    if (!t || t.special !== 'end') continue;
    const dr = Math.max(R.r0 - r, 0, r - R.r1), dc = Math.max(R.c0 - c, 0, c - R.c1);
    if (dr * dr + dc * dc < bestD) { bestD = dr * dr + dc * dc; gate = [r, c]; }
  }
  assert.ok(gate, 'the stage has a blue gate (tile_end)');
  const cheb = Math.max(Math.abs(giant.tileR - gate[0]), Math.abs(giant.tileC - gate[1]));
  assert.ok(cheb <= 1, 'the giant appears on/next to the blue gate ' + gate.join(',') + ' (stood at ' + giant.tileR + ',' + giant.tileC + ')');
  // 地面单位：站的是敌人能走的路面，不是高台
  assert.equal(h.b.grid.walkable(giant.tileR, giant.tileC), true, 'the giant stands on a walkable (ground) tile');
  assert.equal(h.b.grid.tile(giant.tileR, giant.tileC).pass, 'ALL', 'the ground unit never stands on a FLY-only platform');
  // 敌人从另一侧压来时它沿路面朝敌人走（旧实现方向恒为 -1、第一步被 grid.inRect 拒绝，一步不动）
  const from = giant.tileR + ',' + giant.tileC;
  const enemyCol = giant.tileC > (R.c0 + R.c1) / 2 ? R.c0 : R.c1;
  h.spawn('enemy_third_test', { pos: [R.r0, enemyCol] });
  h.run(40);
  assert.notEqual(giant.tileR + ',' + giant.tileC, from, 'the giant walks toward the enemy instead of standing still');
  assert.equal(h.b.grid.walkable(giant.tileR, giant.tileC), true, 'every step stays on the enemy road');
  assert.equal(h.b.grid.tile(giant.tileR, giant.tileC).pass, 'ALL', 'never stepped onto a platform');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season Kjerag: the giant walks through allied operators (it is not blocked by them)', () => {
  const h = battle({ kjeragShip: active(6, 30) }, [], [], { stageId: 'act3autochess_m03' });
  const giant = h.b.allyUnits.find((u) => u.defId === 'enemy_9024_acsgnt');
  assert.ok(giant, 'the giant is summoned');
  const R = h.b.rect;
  // 把一个干员放到巨人正前方的路面上：地面单位不会被自己人挡住，要能穿过它继续走
  const op = h.b.allyUnits.find((u) => u.kind === 'op');
  let blocked = null;
  for (let c = giant.tileC + 1; c <= R.c1; c++) if (h.b.grid.walkable(giant.tileR, c)) { blocked = [giant.tileR, c]; break; }
  assert.ok(blocked, 'a walkable tile ahead of the giant');
  assert.ok(h.b.relocate(op, blocked[0], blocked[1]), 'the operator stands on the road ahead');
  const enemyCol = Math.min(R.c1, blocked[1] + 5);
  h.spawn('enemy_third_test', { pos: [R.r0, enemyCol] });
  h.run(40);
  assert.ok(giant.tileC > blocked[1], 'the giant walked past the operator at column ' + blocked[1] + ' (it stood at ' + giant.tileR + ',' + giant.tileC + ')');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season Kjerag: the giant engages ground enemies only (PRTS 不眠雪山 has no anti-air)', () => {
  const h = battle({ kjeragShip: active(6, 30) }, [], [], { stageId: 'act3autochess_m03' });
  const giant = h.b.allyUnits.find((u) => u.defId === 'enemy_9024_acsgnt');
  assert.ok(giant, 'the giant is summoned');
  const flyer = h.spawn('enemy_third_fly', { pos: [giant.tileR, Math.min(20, giant.tileC + 1)] });
  const flyHp = flyer.hp;
  h.run(20);
  assert.equal(flyer.hp, flyHp, 'a flying enemy is never engaged (官方追踪目标仅地面敌人，页面无可对空标记)');
  const ground = h.spawn('enemy_third_test', { pos: [giant.tileR, Math.min(20, giant.tileC + 2)] });
  const groundHp = ground.hp;
  h.run(20);
  assert.ok(ground.hp < groundHp, 'a ground enemy in range takes its damage');
  // 官方能力文本「巨人形态…对敌人造成远程溅射伤害」+ 玩家实测：溅射范围内的**空中单位**同样吃伤害
  assert.ok(flyer.hp < flyHp, 'the ranged splash also reaches flying units, though it never targets them');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season Kjerag: flying enemies can attack the giant (ground unit, still a legal target)', () => {
  const h = battle({ kjeragShip: active(6, 30) }, [], [], { stageId: 'act3autochess_m03' });
  const giant = h.b.allyUnits.find((u) => u.defId === 'enemy_9024_acsgnt');
  assert.ok(giant, 'the giant is summoned');
  const hp0 = giant.hp;
  h.spawn('enemy_third_fly', { pos: [giant.tileR, Math.min(20, giant.tileC + 2)] });
  h.run(20);
  assert.ok(giant.hp < hp0, 'a flying enemy attacks the giant (it is a ground unit, not untargetable)');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season Kjerag: the giant may share an operator tile and keep its own tile record clean', () => {
  const h = battle({ kjeragShip: active(6, 30) }, [], [], { stageId: 'act3autochess_m03' });
  const giant = h.b.allyUnits.find((u) => u.defId === 'enemy_9024_acsgnt');
  const op = h.b.allyUnits.find((u) => u.kind === 'op');
  assert.ok(giant && op);
  // 普通重定位不允许叠格；opt-in 的 share 才允许与己方单位共格（雪山巨人实测可与干员同格）
  assert.equal(h.b.relocate(giant, op.tileR, op.tileC), false, 'plain relocate never stacks');
  assert.equal(h.b.relocate(giant, op.tileR, op.tileC, { share: true }), true, 'the giant may share an ally tile');
  assert.equal(giant.tileR, op.tileR);
  assert.equal(giant.tileC, op.tileC);
  assert.equal(h.b.unitAt(op.tileR, op.tileC), op, 'the tile still belongs to the operator');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season six-member Sargon keeps ASPD stacks and creates damaging quicksand', () => {
  const h = battle({ sargonShip: active(6, 10) });
  const e = h.spawn('enemy_third_test', { pos: [10, 5] });
  h.b.emit('skillStart', { unit: h.u });
  assert.equal(h.u.s.aspd, 112);
  const hp = e.hp;
  h.step(180);
  assert.ok(e.hp < hp - 5000);
  assert.ok(e.s.moveSpeed <= e.base.moveSpeed);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season Iberia applies bounded DOT and slow stacks without recursive effects', () => {
  const h = battle({ iberiaShip: active(6, 10) });
  const e = h.spawn('enemy_third_test', { pos: [10, 5] });
  for (let i = 0; i < 25; i++) h.b.dealDamage({ source: h.u, target: e, amount: 1, type: 'phys' });
  assert.equal(e.findBuff('bond:third:iberia:dot:p1').data.count, 10);
  assert.equal(e.findBuff('bond:third:iberia:slow:p1').data.count, 20);
  const hp = e.hp;
  h.step(35);
  assert.ok(e.hp < hp - 200);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season Doc restores HP and elemental gauges and grants upper-tier shelter', () => {
  const h = battle({ docShip: active(3, 10) });
  h.u.hp = 500;
  h.u.elem.burn = 100;
  h.step(35);
  assert.ok(h.u.hp > 500);
  assert.ok(h.u.elem.burn < 100);
  assert.ok(h.u.s.dmgTakenMul < 1);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season Doc stacks HP recovery using each source’s current ATK', () => {
  const h = battle({ docShip: active(2, 20) }, [], [], { units: [
    { chessId: 'test_third_a', uid: 2, row: 9, col: 5 },
    { chessId: 'chess_char_5_22_a', uid: 3, row: 10, col: 5 },
  ] });
  const second = h.unit(2), target = h.unit(3);
  target.hp = 500;
  h.b.addBuff(second, { key: 'test:doc-atk', mods: { atkFlat: 100 } });
  assert.deepEqual([h.u.s.atk, second.s.atk], [100, 200]);
  assert.ok(target.s.atk > 300);

  const restores = [];
  h.b.on('hpChanged', e => {
    if (e.target === target && e.kind === 'restore') restores.push([e.source.uid, Number(e.amount.toFixed(3))]);
  });
  h.step(35);
  assert.deepEqual(restores, [[1, 18.4], [2, 36.8]]);
  assert.ok(Math.abs(target.hp - 555.2) < 0.001);

  h.b.addBuff(second, { key: 'test:doc-extra-atk', mods: { atkFlat: 100 } });
  h.step(35);
  assert.deepEqual(restores.slice(2), [[1, 18.4], [2, 55.2]]);
  assert.ok(Math.abs(target.hp - 628.8) < 0.001);
  assert.deepEqual(h.b.errors, []);
});

test('third-season Doc restores HP to operators that cannot receive active healing in range', () => {
  const h = battle({ docShip: active(3, 20) }, [], [], { units: [
    { chessId: 'chess_char_5_22_a', uid: 2, row: 10, col: 5 },
    { chessId: 'chess_char_5_22_b', uid: 3, row: 10, col: 8 },
  ] });
  const inRange = h.unit(2);
  const outside = h.unit(3);
  assert.equal(inRange.profile.noHeal, true);
  assert.equal(outside.profile.noHeal, true);
  inRange.hp = outside.hp = 500;
  assert.equal(h.b.heal({ source: h.u, target: inRange, amount: 100 }), 0);
  h.step(35);
  assert.ok(Math.abs(inRange.hp - 518.4) < 0.001, `HP after one pulse: ${inRange.hp}`);
  assert.equal(outside.hp, 500);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season Doc restores HP to a deployed summon with healing restrictions', () => {
  const h = battle({ docShip: active(3, 20) });
  const wolf = h.b.spawnToken(h.u.ownerId, 'token_10028_vigil_wolf', 10, 5, { hp: 500 });
  assert.ok(wolf?.alive && wolf.deployed);
  assert.equal(wolf.s.flags.noHeal, true);
  assert.equal(h.b.heal({ source: h.u, target: wolf, amount: 100 }), 0);
  h.step(35);
  assert.ok(Math.abs(wolf.hp - 518.4) < 0.001, `summon HP after one pulse: ${wolf.hp}`);
  assert.deepEqual(h.b.errors, []);
});

test('third-season Doc restores teammate summons in range on a unite field', () => {
  for (const version of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
    const bonds = { docShip: active(2, 20) };
    const h = battle(bonds, [], [], { kind: 'unite', players: [
      { playerId: 'p1', bonds, units: [{ chessId: 'test_third_a', uid: 1, row: 10, col: 9 }] },
      { playerId: 'p2', side: 'R', colOffset: 8, units: [] },
    ] }, getVersionData(version));
    const wolf = h.b.spawnToken('p2', 'token_10028_vigil_wolf', 10, 10, { hp: 500 });
    const outside = h.b.spawnToken('p2', 'token_10028_vigil_wolf', 10, 11, { hp: 500 });
    assert.ok(wolf?.alive && wolf.deployed && outside?.alive && outside.deployed, version);
    assert.equal(wolf.ownerId, 'p2');
    assert.equal(h.b.heal({ source: h.u, target: wolf, amount: 100 }), 0);
    wolf.elem.burn = outside.elem.burn = 100;
    h.step(35);
    assert.ok(Math.abs(wolf.hp - 518.4) < 0.001, `${version}: summon HP after one pulse: ${wolf.hp}`);
    assert.ok(Math.abs(wolf.elem.burn - 90.8) < 0.001, `${version}: summon burn after one pulse: ${wolf.elem.burn}`);
    assert.equal(outside.hp, 500);
    assert.equal(outside.elem.burn, 100);
    assert.deepEqual(h.b.errors, []);
  }
});

test('third-season Doc restores both Lethania summons despite their periodic HP loss', () => {
  for (const [count, tokenId] of [[3, 'enemy_9025_aclts'], [6, 'enemy_9026_acltm']]) {
    const bonds = { docShip: active(2, 20) };
    const h = battle(bonds, [], [], { kind: 'unite', players: [
      { playerId: 'p1', bonds, units: [{ chessId: 'test_third_a', uid: 1, row: 10, col: 4 }] },
      { playerId: 'p2', side: 'R', colOffset: 8, bonds: { lethaniaShip: active(count, 10) },
        units: [{ chessId: 'chess_char_3_01_a', uid: 2, row: 12, col: 9 }] },
    ] });
    h.b.rng.chance = () => true;
    h.b.kill(h.spawn('enemy_third_test', { pos: [10, 5] }));
    const summon = h.b.allyUnits.find(u => u.defId === tokenId);
    assert.ok(summon?.alive && summon.deployed, tokenId);
    assert.equal(summon.ownerId, 'p2');
    h.b.dealHPLose({ source: null, target: summon, amount: 100 });
    assert.equal(h.b.heal({ source: h.u, target: summon, amount: 100 }), 0);
    summon.elem.burn = 100;
    const hp = summon.hp;
    const restores = [];
    h.b.on('hpChanged', e => {
      if (e.source === h.u && e.target === summon && e.kind === 'restore') restores.push(e.amount);
    });
    h.step(35);
    assert.equal(restores.length, 1, tokenId);
    assert.ok(Math.abs(restores[0] - 18.4) < 0.001);
    assert.ok(Math.abs(summon.elem.burn - 90.8) < 0.001);
    assert.ok(Math.abs(summon.hp - (hp + restores[0] - summon.s.maxHp * 0.1)) < 0.001);
    assert.deepEqual(h.b.errors, []);
  }
});

test('third-season Doc restores a teammate operator after Raid jumps to the other board', () => {
  for (const version of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
    const bonds = { docShip: active(2, 20) };
    const h = battle(bonds, [], [], { kind: 'unite', players: [
      { playerId: 'p1', bonds, units: [{ chessId: 'test_third_a', uid: 1, row: 10, col: 4 }] },
      { playerId: 'p2', side: 'R', colOffset: 8, bonds: { raidShip: active(2) },
        units: [{ chessId: 'chess_char_3_11_a', uid: 2, row: 12, col: 9 }] },
    ] }, getVersionData(version));
    const raider = h.unit(2);
    const onPartnersBoard = () => h.b.onOwnBoard(h.u.player, raider.tileR, raider.tileC);
    assert.ok(h.b.onOwnBoard(raider.player, raider.tileR, raider.tileC));
    assert.equal(onPartnersBoard(), false);
    h.spawn('enemy_third_test', { pos: [10, 5] });
    assert.ok(h.runUntil(onPartnersBoard, 15), `${version}: Raid must jump to the teammate's board`);
    assert.equal(raider.ownerId, 'p2');

    h.b.dealHPLose({ source: null, target: raider, amount: 100 });
    raider.elem.burn = 100;
    const hp = raider.hp;
    const restores = [];
    h.b.on('hpChanged', e => {
      if (e.source === h.u && e.target === raider && e.kind === 'restore') restores.push(e.amount);
    });
    assert.ok(h.runUntil(() => restores.length > 0, 1.1), `${version}: Doc must restore the raider`);
    assert.ok(Math.abs(restores[0] - 18.4) < 0.001);
    assert.ok(raider.hp > hp);
    assert.ok(Math.abs(raider.elem.burn - 90.8) < 0.001);
    assert.deepEqual(h.b.errors, []);
  }
});

test('third-season Kazimierz replaces a fallen ground operator with the rightmost bench operator and freezes counts', () => {
  const h = battle({ kazimierzShip: active(6) }, [], [1, 4]);
  const reserves = h.b.allyUnits.filter(u => u.bondReserve);
  assert.equal(reserves.length, 2);
  h.step(60);
  assert.ok(reserves.every(u => !u.alive));
  h.b.kill(h.u);
  assert.equal(h.u.removed, true);
  assert.equal(reserves[1].alive, true);
  assert.equal(reserves[0].alive, false);
  assert.equal(reserves[1].tileR, 10);
  assert.equal(reserves[1].tileC, 4);
  assert.equal(h.b.getPlayer('p1').bonds.kazimierzShip.count, 6);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

test('third-season swap trait grants layers to the owner and summoned reserve', () => {
  const h = battle({ kazimierzShip: active(3), raidShip: active(2) }, ['garrison_58_a'], [4]);
  h.b.kill(h.u);
  assert.equal(h.b.allyUnits.find(u => u.uid === 2).alive, true);
  const gains = h.b.result().perPlayer.p1.layerGains;
  assert.equal(gains.kazimierzShip, 12);
  assert.equal(gains.raidShip, 12);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});
// ---------------------------------------------------------------------------------------------------------------------
// 奇迹(miraShip) 100 层里程碑 — <首次达到100层>调度中心刷新时至少出现一名等同于当前调度中心等级的干员
// (bonds.json miraShip buffs: bond_layer_shop_same_tier { layer: 100 }; 实现: bonds/addon/meta.js onRefresh)
// 奇迹 thresholds:[2] 且 BOARD_AND_DECK，整备区 2 名即可激活；商店等级抬到 6 让"同阶棋子"成为有意义的观测。

const MIRA_SHOP_LEVEL = 6;
const MIRA_MEMBERS = [...new Set(official.bonds.miraShip.members.map((cid) => official.chess[cid].baseId))];
const miraChessOf = (baseId) => official.bonds.miraShip.members.find((cid) => (official.chess[cid].baseId || cid) === baseId);
/** 三期数据 + 盟约前期处理器（奇迹的 onRefresh 在这里注册）。 */
function miraRegistry() {
  const reg = createRegistry({ content: false });
  registerMeta(reg);
  return reg;
}
/** PREP R1 的对局：清空棋盘/整备区，奇迹 2 名放进整备区，商店 6 级，层数先清零。 */
function miraMatch(seed) {
  const h = makeMatch({ data: official, difficulty: 'HARD', humans: 1, registry: miraRegistry(), fake: true, seed }).start();
  const m = h.m;
  for (let i = 0; i < 5000 && !(m.phase === 'PREP' && m.round === 1); i++) {
    const ps = h.ps('p_0');
    if (m.phase === 'INFO_CHECK' && !ps.infoReady) m.handle('p_0', { t: 'g.infoReady' });
    if (m.phase === 'BAND_DRAFT' && m.draftTurn() === 'p_0') m.handle('p_0', { t: 'g.band', bandId: 'band_amiya' });
    if (m.phase === 'DIY_DRAFT' && !ps.ready) m.handle('p_0', { t: 'g.allianceDiyReady' });
    if (m.phase === 'PREP' && m.round === 1 && !ps.ready) {
      if (ps.personalChoice) m.handle('p_0', { t: 'g.choice', idx: 0, choiceId: ps.personalChoice.id });
      if (!ps.tempEmpty) ps.resolveTemp();
      m.handle('p_0', { t: 'g.ready', ready: true });
    }
    if (!h.sched.runNext()) break;
  }
  const ps = h.ps('p_0');
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p && p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.layers = {};
  ps.funds = 200;
  ps.recompute();
  for (const baseId of MIRA_MEMBERS.slice(0, official.bonds.miraShip.thresholds[0])) give(m, ps, miraChessOf(baseId), 'hand');
  ps.recompute();
  ps.shop.level = MIRA_SHOP_LEVEL;
  ps.recompute();
  assert.equal(ps.bonds.miraShip.active, true, '奇迹 active with 2 members in the hand (BOARD_AND_DECK)');
  return { h, m, ps };
}
/** 手动刷新 @layers 层；返回棋格的 tier/id 与商店等级。 */
function miraRefreshAt(h, m, ps, layers) {
  ps.layers.miraShip = layers;
  ps.recompute();
  assert.deepEqual(m.handle('p_0', { t: 'g.refresh' }), { ok: true }, 'a manual refresh succeeds');
  const chess = ps.shop.slots.filter((s) => s && s.kind === 'chess');
  return { tiers: chess.map((s) => m.gd.tierOf(s.id)), ids: chess.map((s) => s.id), level: ps.shop.level };
}
const miraSameTier = (shop) => shop.tiers.some((t) => t === shop.level);

test('third-season Mira 100 layers: a manual refresh guarantees one shop chess of the shop level', () => {
  const { h, m, ps } = miraMatch(2);
  const control = miraRefreshAt(h, m, ps, 0);
  assert.equal(miraSameTier(control), false, 'seed 2 的 0 层商店本来没有同阶棋子（对照有效）');
  const at100 = miraRefreshAt(h, m, ps, 100);
  assert.equal(ps.shop.level, MIRA_SHOP_LEVEL);
  assert.equal(miraSameTier(at100), true, '100 层：至少一个棋格 tier == 商店等级');
  assert.notDeepEqual(at100.ids, control.ids, '100 层商店与对照不同（发生了保底替换）');
  assert.equal(at100.tiers[at100.tiers.length - 1], MIRA_SHOP_LEVEL, '最后一个棋格被替换成 6 阶棋子');
  assert.deepEqual(h.logs.error, []);
  h.m.dispose();
});

test('third-season Mira 99 layers: no guarantee — the shop equals the same-seed 0-layer control slot by slot', () => {
  const a = miraMatch(2);
  const control = miraRefreshAt(a.h, a.m, a.ps, 0);
  assert.equal(miraSameTier(control), false, '0 层对照商店没有同阶棋子');
  a.h.m.dispose();
  const b = miraMatch(2);
  const at99 = miraRefreshAt(b.h, b.m, b.ps, 99);
  assert.deepEqual(at99.ids, control.ids, '99 层：商店与对照逐格一致（没有保底替换）');
  assert.deepEqual(at99.tiers, control.tiers, '99 层：各格 tier 与对照一致');
  assert.equal(miraSameTier(at99), false, '99 层：没有同阶棋子被强行拉高');
  assert.deepEqual(b.h.logs.error, []);
  b.h.m.dispose();
});

test('third-season Mira milestone refreshes produce no dispatcher errors', () => {
  const { h, m, ps } = miraMatch(5);
  for (const layers of [0, 99, 100, 100, 150]) miraRefreshAt(h, m, ps, layers);
  assert.deepEqual(h.logs.error, [], '5 次手动刷新（0/99/100/100/150 层）后没有错误日志');
  assert.equal(miraSameTier(miraRefreshAt(h, m, ps, 150)), true, '150 层同样保底（>= 100 层一直生效）');
  assert.deepEqual(h.logs.error, [], 'still no errors');
  h.m.dispose();
});

// auto_chess_effect_replace (第三期): a strategy swaps a bond's effect RECORD for its own player only. The prep side keeps
// the mapping (ps.bondEffectOverrides, keyed by the record's effectKey) and the battle input carries the effective record,
// where the sim's blackboard lookup reads it (support.bondParamsFor → docs/SIM.md §7.2). 炎 is the visible one: the
// replaced record is 第二期's (members ATK + a 炎佑 summon at 6), the season-three record has no summon.
test('third-season auto_chess_effect_replace: the strategy swaps the record for its player and the battle carries it', () => {
  setGameData(official);
  const h = makeMatch({ data: official, mode: 'coop', humans: 1, seed: 7 }).start();
  try {
    h.m.enterBandDraft();
    assert.deepEqual(h.m.handle('p_0', { t: 'g.band', bandId: 'band_yan2' }), { ok: true });
    assert.deepEqual(h.m.handle('p_0', { t: 'g.allianceDiyReady' }), { ok: true });
    h.runToPhase('PREP');
    const ps = h.ps('p_0');
    assert.equal(ps.bandId, 'band_yan2');
    assert.deepEqual(ps.bondEffectOverrides, { bondeffect_yan_2: 'bondeffect_yan' });
    const input = ps.battleInput();
    assert.equal(input.bonds.yanShip.effectKey, 'bondeffect_yan');
    assert.deepEqual(h.logs.error, []);
  } finally { h.m.dispose(); }
});

test('third-season a replaced 炎 record summons 炎佑 while the season-three record does not', () => {
  setGameData(official);
  const yan = Object.keys(official.chess).filter((id) => /_a$/.test(id) && Array.isArray(official.chess[id].bonds)
    && official.chess[id].bonds.includes('yanShip') && official.chess[id].visible !== false).slice(0, 6);
  assert.equal(yan.length, 6, 'six 炎 operators to reach the six-member tier');
  const units = yan.map((chessId, i) => ({ chessId, uid: i + 1, row: 10 + (i % 3), col: 3 + i }));
  const run = (effectKey) => makeBattle({ data: new DataSource(official, null), units,
    bonds: { yanShip: { count: 6, active: true, tier: 2, layers: 0, effectKey } }, timeLimit: 20, autoFinish: false });
  const replaced = run('bondeffect_yan');
  const plain = run('bondeffect_yan_2');
  try {
    replaced.step(1); plain.step(1);
    const tokens = (h) => h.b.allyUnits.filter((u) => u.kind === 'token').map((u) => u.defId);
    assert.deepEqual(tokens(replaced), ['enemy_9012_acloon'], 'the replaced record is 第二期 炎: one 炎佑');
    assert.deepEqual(tokens(plain), [], 'the season-three 炎 summons no 炎佑');
    assert.deepEqual(replaced.b.errors ?? [], []);
    assert.deepEqual(plain.b.errors ?? [], []);
  } finally { replaced.b.dispose?.(); plain.b.dispose?.(); }
});

/** `bondParamsFor` of an 阿戈尔 field whose bond plays `effectKey` (the replacement mechanism, docs/SIM.md §7.2). */
function bondVariantProbe(effectKey) {
  const members = Object.keys(official.chess).filter((id) => /_a$/.test(id) && Array.isArray(official.chess[id].bonds)
    && official.chess[id].bonds.includes('egirShip') && official.chess[id].visible !== false).slice(0, 6);
  const h = makeBattle({ data: new DataSource(official, null),
    units: members.map((chessId, i) => ({ chessId, uid: i + 1, row: 10 + (i % 3), col: 3 + i })),
    bonds: { egirShip: { count: 6, active: true, tier: 2, layers: 0, effectKey } }, timeLimit: 5, autoFinish: false });
  try {
    return { replaced: bondReplaced(h.b, 'p1', 'egirShip'), params: bondParamsFor(h.b, 'p1', 'egirShip', 'env_gbuff_new') || {} };
  } finally { h.b.dispose?.(); }
}

test('third-season a replaced 阿戈尔 record reads the second-direction blackboard (switch_cnt_max), not the revive one', () => {
  setGameData(official);
  const replaced = bondVariantProbe('bondeffect_egir_2');
  const plain = bondVariantProbe('bondeffect_egir');
  assert.equal(replaced.replaced, true);
  assert.equal(plain.replaced, false);
  assert.equal(replaced.params.switch_cnt_max, 3, '第二方向: 至多召唤 3 次');
  assert.equal(plain.params.max_free_respawn_cnt, 3, '第一方向: 3 个立即复活名额');
});

test('third-season a replaced 维多利亚 record lends the carrier equipment effects to the eight surrounding operators', () => {
  setGameData(official);
  const vic = Object.keys(official.chess).filter((id) => /_a$/.test(id) && Array.isArray(official.chess[id].bonds)
    && official.chess[id].bonds.includes('victoriaShip') && official.chess[id].visible !== false).slice(0, 6);
  assert.equal(vic.length, 6, 'six 维多利亚 operators for the six-member tier');
  const item = Object.keys(official.items).find((id) => !official.items[id].isGolden && battleEffectOf(id));
  assert.ok(item, 'an item with a hand-written battle behaviour');
  const other = Object.keys(official.chess).find((id) => /_a$/.test(id) && official.chess[id].visible !== false
    && !(official.chess[id].bonds || []).includes('victoriaShip'));
  const units = vic.map((chessId, i) => ({ chessId, uid: i + 1, row: 10 + Math.floor(i / 3), col: 3 + (i % 3),
    ...(i === 0 ? { items: [item] } : null) }));
  units.push({ chessId: other, uid: 20, row: 9, col: 3 }); // adjacent to the carrier at (10, 3), on a free tile
  const run = (effectKey) => makeBattle({ data: new DataSource(official, null), units,
    bonds: { victoriaShip: { count: 6, active: true, tier: 2, layers: 0, effectKey } }, timeLimit: 20, autoFinish: false });
  const replaced = run('bondeffect_victoria_2');
  const plain = run('bondeffect_victoria');
  try {
    replaced.step(1); plain.step(1);
    const carrier = (h) => h.b.allyUnits.filter((u) => u.kind === 'op').sort((a, b) => a.uid - b.uid)[0];
    const neighbour = (h) => h.b.allyUnits.find((u) => u.kind === 'op' && u.uid === 20);
    replaced.b.emit('skillStart', { unit: carrier(replaced) });
    plain.b.emit('skillStart', { unit: carrier(plain) });
    const lent = (h) => itemGrants(h.b, neighbour(h)).filter((g) => g.lent).length;
    assert.ok(lent(replaced) > 0, '第二方向: the neighbour borrows the carrier equipment effects');
    assert.equal(lent(plain), 0, '第一方向: nothing is lent (the per-equipment ATK clause instead)');
    assert.deepEqual(replaced.b.errors ?? [], []);
    assert.deepEqual(plain.b.errors ?? [], []);
  } finally { replaced.b.dispose?.(); plain.b.dispose?.(); }
});

test('third-season a replaced 阿戈尔 record summons the rightmost bench operator instead of reviving the fallen one', () => {
  const h = battle({ egirShip: { ...active(6), effectKey: 'bondeffect_egir_2' } }, [], [1]);
  const reserves = h.b.allyUnits.filter((u) => u.bondReserve);
  assert.equal(reserves.length, 1);
  h.step(60);
  assert.equal(reserves[0].alive, false, 'the bench operator waits');
  h.b.kill(h.u);
  assert.equal(h.u.removed, true, '第二方向 does not revive the fallen member');
  assert.equal(reserves[0].alive, true, 'the bench 【阿戈尔】 operator takes its tile');
  assert.equal(reserves[0].tileR, 10);
  assert.equal(reserves[0].tileC, 4);
  assert.equal(h.b.getPlayer('p1').bonds.egirShip.count, 6, 'the summon does not change bond activation');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
});

// The six-member 阿戈尔 clause of 歌蕾蒂娅's 猎人战法 (band_egir) summons a bench operator: the prep side must hand the
// battle spec the waiting bench bodies (PlayerBattleInput, server/match/player/round.js battleInput), or the sim's
// Battle.deployReserve finds no candidate and the clause does nothing (player report, 2026-12-11).
test('third-season 歌蕾蒂娅 (band_egir) six-member 阿戈尔: the bench operator rides in the battle spec and is summoned onto the fallen tile', () => {
  setGameData(official);
  const h = makeMatch({ data: official, mode: 'coop', humans: 1, seed: 7 }).start();
  try {
    h.m.enterBandDraft();
    assert.deepEqual(h.m.handle('p_0', { t: 'g.band', bandId: 'band_egir' }), { ok: true });
    h.m.handle('p_0', { t: 'g.allianceDiyReady' });
    h.runToPhase('PREP');
    const ps = h.ps('p_0');
    assert.deepEqual(ps.bondEffectOverrides, { bondeffect_egir: 'bondeffect_egir_2' });
    ps.board.clear();
    ps.hand.fill(null);
    const egir = Object.keys(official.chess).filter((id) => /_a$/.test(id)
      && Array.isArray(official.chess[id].bonds) && official.chess[id].bonds.includes('egirShip') && official.chess[id].visible !== false);
    assert.ok(egir.length >= 7, 'seven 阿戈尔 operators to reach the six-member tier and keep one on the bench');
    // six distinct members on the board; every front tile is empty, so the battle-start devour knocks nobody out
    const board = [[10, 3], [10, 5], [10, 7], [10, 9], [11, 3], [11, 5]].map(([r, c], i) => give(h.m, ps, egir[i], 'board', [r, c]));
    const bench = give(h.m, ps, egir[6], 'hand');
    ps.recompute();
    assert.equal(ps.bonds.egirShip.active, true);
    assert.equal(ps.bonds.egirShip.count, 6, 'six distinct members on the board');
    const input = JSON.parse(JSON.stringify(ps.battleInput()));
    assert.equal(input.bonds.egirShip.effectKey, 'bondeffect_egir_2', 'the strategy swapped the record');
    const entry = input.units.find((u) => u.uid === bench.uid);
    assert.ok(entry, 'the waiting bench 【阿戈尔】 operator is part of the battle spec');
    assert.equal(entry.bondReserve, true);
    assert.equal(entry.commandReserve, true);
    const bh = makeBattle({ data: new DataSource(official, null), players: [input], timeLimit: 120, autoFinish: false });
    bh.step(1);
    const benchUnit = bh.b.allyUnits.find((u) => u.uid === bench.uid);
    const fallen = bh.b.allyUnits.find((u) => u.uid === board[0].uid);
    const tile = [fallen.tileR, fallen.tileC];
    assert.equal(benchUnit.alive, false, 'the bench operator waits off the field');
    bh.b.kill(fallen);
    assert.equal(fallen.removed, true, '第二方向 replaces the revive: the fallen member stays out');
    assert.equal(benchUnit.alive, true, 'the six-member clause summons the bench operator');
    assert.deepEqual([benchUnit.tileR, benchUnit.tileC], tile, 'onto the knocked-out member\'s tile');
    assert.equal(bh.b.getPlayer(input.playerId).bonds.egirShip.count, 6, 'the summon does not change bond activation');
    assert.deepEqual(bh.b.errors, []);
  } finally { h.m.dispose(); }
});

test('third-season six-member 阿戈尔 without 歌蕾蒂娅: no bench operator rides in the spec and the first knock-out revives', () => {
  setGameData(official);
  const h = makeMatch({ data: official, mode: 'coop', humans: 1, seed: 7 }).start();
  try {
    h.m.enterBandDraft();
    const other = h.m.gd.bandIds().find((b) => b !== 'band_egir' && h.m.gd.bandAllowed(b));
    assert.ok(other, 'another strategy is available');
    assert.deepEqual(h.m.handle('p_0', { t: 'g.band', bandId: other }), { ok: true });
    h.m.handle('p_0', { t: 'g.allianceDiyReady' });
    h.runToPhase('PREP');
    const ps = h.ps('p_0');
    assert.deepEqual(ps.bondEffectOverrides, {}, 'nothing replaced the record');
    ps.board.clear();
    ps.hand.fill(null);
    const egir = Object.keys(official.chess).filter((id) => /_a$/.test(id)
      && Array.isArray(official.chess[id].bonds) && official.chess[id].bonds.includes('egirShip') && official.chess[id].visible !== false);
    const board = [[10, 3], [10, 5], [10, 7], [10, 9], [11, 3], [11, 5]].map(([r, c], i) => give(h.m, ps, egir[i], 'board', [r, c]));
    const bench = give(h.m, ps, egir[6], 'hand');
    ps.recompute();
    assert.equal(ps.bonds.egirShip.count, 6);
    const input = JSON.parse(JSON.stringify(ps.battleInput()));
    assert.equal(input.bonds.egirShip.effectKey, 'bondeffect_egir', '第一方向 keeps the revive record');
    assert.equal(input.units.some((u) => u.uid === bench.uid), false, 'no bench body is imported without the summon clause');
    const bh = makeBattle({ data: new DataSource(official, null), players: [input], timeLimit: 120, autoFinish: false });
    bh.step(1);
    const fallen = bh.b.allyUnits.find((u) => u.uid === board[0].uid);
    const tile = [fallen.tileR, fallen.tileC];
    bh.b.kill(fallen);
    assert.equal(fallen.alive, true, '前3名【阿戈尔】干员首次被击倒时立刻复活');
    assert.deepEqual([fallen.tileR, fallen.tileC], tile, 'revived in place');
    assert.deepEqual(bh.b.errors, []);
  } finally { h.m.dispose(); }
});
