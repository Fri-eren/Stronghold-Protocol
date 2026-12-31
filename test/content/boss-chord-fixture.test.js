// test/content/boss-chord-fixture.test.js — 假想敌：弦 stands where it spawns for the whole 矩兽 / 管 round.
//
// Official data: level_act3autochess_h08_03 route 1 (and the first/second seasons' act1autochess_h08_03 route 1, from the
// official JSON level) is the fixture idiom the 巨型单位 use — wait 500 s where it stands, then walk to the blue door
// ((3,9) → (2,2) on the board; the solo twin is identical). 管 / 矩兽 carry a 自缚 talent and content/bosses.js SELF_BOUND
// holds them; 假想敌：弦 (enemy_9022_acdumm) is 永久无敌 and leaves with 管, but has no 自缚 — so until 2026-12-10 nothing
// held it, and a 隐秘核心 fight past 500 s (boss rounds have no hard stop: the 120 s level clock is the HUD countdown, the
// team only bleeds 1 LP per real second after 150 more) made it march along the west corridor to the blue door at (2,2) —
// the "leader walking to the top-left corner" of the 矩兽 report. content/bosses.js FIELD_FIXTURE now holds it.
//
// Run: node --test test/content/boss-chord-fixture.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { Battle } from '../../server/sim/Battle.js';
import { DataSource, spawnsFromTemplate } from '../../server/sim/simdata.js';
import { GEO } from '../../shared/constants.js';
import { FIELD_FIXTURE } from '../../server/sim/content/bosses.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';
import * as bossesMod from '../../server/sim/content/bosses.js';

/** 假想敌：弦 (the bow of 管 / 矩兽). */
const CHORD = 'enemy_9022_acdumm';

function bossBattle(data, templateId, stageId, seconds) {
  const wave = data.waves[templateId];
  const conv = spawnsFromTemplate(wave);
  const players = [{ playerId: 'p1', side: 'L', units: [] }];
  if (!wave.solo) players.push({ playerId: 'p2', side: 'R', units: [] });
  return new Battle({
    seed: 1, kind: 'hidden', stageId, rect: { ...GEO.BOSS_RECT }, routes: conv.routes, spawns: conv.spawns, players,
    data: new DataSource(data, null), content: 'generic', extraContent: [enemiesMod, bossesMod],
    autoFinish: false, timeLimit: seconds, quiet: true, waveTemplate: templateId,
  });
}

test('假想敌：弦 holds its post for the whole fight, well past the official 500 s stand', () => {
  assert.deepEqual([...FIELD_FIXTURE], [CHORD], 'the fixture set is 弦 only');
  const rounds = [
    ['act3autochess@V3_1_1', 'act3autochess_h08_03', 'act3autochess_m01'],
    ['act3autochess@V3_1_1', 'act3autochess_h08_03_s', 'act3autochess_m09'],
    ['act3autochess@V3_1', 'act3autochess_h08_03', 'act3autochess_m12'],
    ['act2autochess', 'act1autochess_h08_03', 'act1autochess_m01'],
    ['act2autochess', 'act1autochess_h08_03_s', 'act2autochess_m04'],
  ];
  let checked = 0;
  for (const [versionId, templateId, stageId] of rounds) {
    const data = getVersionData(versionId);
    const wave = data.waves[templateId];
    assert.ok(wave, `${versionId} ${templateId}: template`);
    const leader = wave.spawns.find((s) => s.tag === 'boss');
    const route = wave.routes[leader.routeIndex];
    // the official route is the stand-then-goal idiom: a 500 s wait, then the blue door
    if (templateId.startsWith('act1autochess')) {
      assert.deepEqual([route.start, route.end], [[3, 9], [2, 2]], `${templateId}: the official fixture route`);
      assert.deepEqual(route.steps, [{ t: 'wait', s: 500 }], `${templateId}: the official wait`);
    }
    const battle = bossBattle(data, templateId, stageId, 560);
    let chord = null;
    const tiles = new Set();
    const leaks = [];
    battle.on('enemyLeak', ({ enemy }) => leaks.push(enemy.defId));
    for (let i = 0; i < 560 * 30 && !battle.finished; i++) {
      battle.step();
      for (const e of battle.enemies) {
        if (!e.alive || e.defId !== CHORD) continue;
        chord = e;
        tiles.add(Math.round(e.y) + ',' + Math.round(e.x));
      }
    }
    assert.ok(chord, `${versionId} ${templateId} @ ${stageId}: 弦 spawned`);
    assert.ok(battle.time > 520, `${versionId} ${templateId} @ ${stageId}: the fight ran past the 500 s stand (${Math.round(battle.time)})`);
    assert.deepEqual([...tiles], [chord.spawnY + ',' + chord.spawnX], `${versionId} ${templateId} @ ${stageId}: 弦 walked off its post`);
    assert.deepEqual(leaks.filter((k) => k === CHORD), [], `${versionId} ${templateId} @ ${stageId}: 弦 leaked`);
    assert.deepEqual(battle.errors, []);
    checked++;
  }
  assert.equal(checked, rounds.length);
});

test('弦 leaves the field with 管: killing the leader removes it', () => {
  const data = getVersionData('act3autochess@V3_1_1');
  const battle = bossBattle(data, 'act3autochess_h08_03', 'act3autochess_m01', 200);
  for (let i = 0; i < 90 && !(battle.enemies.some((e) => e.defId === CHORD) && battle.enemies.some((e) => e.tag === 'boss')); i++) battle.step();
  const chord = battle.enemies.find((e) => e.defId === CHORD);
  const leader = battle.enemies.find((e) => e.tag === 'boss');
  assert.ok(chord && leader, 'both spawned');
  battle.kill(leader, null);
  battle.step();
  assert.ok(!battle.enemies.some((e) => e.alive && e.defId === CHORD), '弦 is gone with its leader');
});
