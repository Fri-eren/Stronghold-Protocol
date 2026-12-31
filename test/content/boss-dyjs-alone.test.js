// test/content/boss-dyjs-alone.test.js — 矩兽's round fields 矩兽 and nothing named 后兽.
//
// 后兽 (enemy_2123_dyjsww) is a 1,000,000-HP 第一形态 record in the third season's enemies.json, but no level file of the
// season carries its key (level_act3autochess_h07_11 / _s, enemyDbRefs, waves and branches included) — the 矩兽 round
// fields 矩兽 (enemy_2124_dyjsfg) alone. server/sim/content/regulation-bosses.js kitBeast used to spawn one beside the
// leader anyway, which is a unit the round does not have, and its 【自化】 turns every escort that touches it into a
// whole-field arts hit plus 1 LP (report of 2026-12-10 「出现了一个不属于当前版本的怪，名字是叫后兽」). The 0.4 branch
// fixed it the same way — 原版's kitBeast keeps the note "矩兽 comes alone".
//
// Run: node --test test/content/boss-dyjs-alone.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { Battle } from '../../server/sim/Battle.js';
import { DataSource, spawnsFromTemplate } from '../../server/sim/simdata.js';
import { GEO } from '../../shared/constants.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';
import * as bossesMod from '../../server/sim/content/bosses.js';

const CHORD_TAIL = 'enemy_2123_dyjsww';

test('no wave of any version spawns 后兽 (the key exists only in the third season record)', () => {
  let templates = 0;
  for (const versionId of ['act3autochess@V3_1_1', 'act3autochess@V3_1', 'act2autochess', 'act2autochess@V2_1', 'act1autochess', 'act1autochess@V1_1']) {
    const data = getVersionData(versionId);
    for (const [id, wave] of Object.entries(data.waves)) {
      templates++;
      const spawns = JSON.stringify(wave.spawns || []);
      const branches = JSON.stringify(wave.branches || []);
      assert.ok(!spawns.includes(CHORD_TAIL), `${versionId} ${id}: a spawn names 后兽`);
      assert.ok(!branches.includes(CHORD_TAIL), `${versionId} ${id}: a branch names 后兽`);
    }
  }
  assert.ok(templates > 150, `scanned ${templates} templates`);
  // the record itself stays (the handbook, the assets and the 0.4-compatible kit read it) — it is just never fielded
  const third = getVersionData('act3autochess@V3_1_1');
  assert.ok(third.enemies[CHORD_TAIL], '后兽 still has its enemy record');
  assert.equal(third.enemies[CHORD_TAIL].name, '后兽');
});

test('the 矩兽 round fields 矩兽 alone: no 后兽 appears over a whole fight', () => {
  const rounds = [
    ['act3autochess@V3_1_1', 'act3autochess_h07_11', 'act3autochess_m09'],
    ['act3autochess@V3_1_1', 'act3autochess_h07_11_s', 'act3autochess_m01'],
    ['act3autochess@V3_1', 'act3autochess_h07_11', 'act3autochess_m12'],
  ];
  for (const [versionId, templateId, stageId] of rounds) {
    const data = getVersionData(versionId);
    const wave = data.waves[templateId];
    const conv = spawnsFromTemplate(wave);
    const players = [{ playerId: 'p1', side: 'L', units: [] }];
    if (!wave.solo) players.push({ playerId: 'p2', side: 'R', units: [] });
    const battle = new Battle({
      seed: 1, kind: 'boss', stageId, rect: { ...GEO.BOSS_RECT }, routes: conv.routes, spawns: conv.spawns, players,
      data: new DataSource(data, null), content: 'generic', extraContent: [enemiesMod, bossesMod],
      autoFinish: false, timeLimit: 200, quiet: true, waveTemplate: templateId,
    });
    const seen = new Set();
    const leaders = new Set();
    for (let i = 0; i < 200 * 30 && !battle.finished; i++) {
      battle.step();
      for (const e of battle.enemies) {
        if (!e.alive) continue;
        seen.add(e.defId);
        if (e.tag === 'boss') leaders.add(e.defId);
      }
    }
    const label = `${versionId} ${templateId} @ ${stageId}`;
    assert.ok(!seen.has(CHORD_TAIL), `${label}: 后兽 was fielded`);
    assert.deepEqual([...leaders], ['enemy_2124_dyjsfg'], `${label}: the leader set`);
    assert.deepEqual(battle.errors, [], `${label}: battle errors`);
  }
});
