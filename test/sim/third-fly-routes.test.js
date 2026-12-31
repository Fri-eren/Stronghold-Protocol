import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { createRng } from '../../server/sim/rng.js';
import { buildBattleSpec, createBattleFromSpec } from '../../server/sim/spec.js';
import { GameData } from '../../server/match/gamedata.js';
import { setupMatchWaves, buildNormalWave } from '../../server/match/waves.js';
import { decodeLevelRoutes } from '../../tools/repair-third-wave-routes.mjs';
import fs from 'node:fs';

const data = getVersionData('act3autochess@V3_1');
const expected = [[9, 9], [12, 9], [12, 7], [9, 7], [9, 5], [12, 5], [12, 4], [9, 4]];

test('third-season normal, training and escape templates retain native routes and valid spawn references', () => {
  // Every level-based template (the 19 the official level files decode: normal / hidden / training / escape; the boss
  // templates carry theirs from import-third-bosses) has native routes and every action names one of them.
  const waves = Object.values(data.waves).filter((w) => w.id.startsWith('act3autochess_') && Array.isArray(w.spawns) && w.spawns.length);
  assert.ok(waves.length >= 19, `third-season templates with spawns: ${waves.length}`);
  for (const wave of waves) {
    assert.ok(wave.routes.length > 0, wave.id);
    for (const spawn of wave.spawns) assert.ok(wave.routes[spawn.routeIndex ?? 0], wave.id);
    for (const route of [...wave.routes, ...wave.extraRoutes]) {
      for (const pos of [route.start, route.end, ...route.checkpoints]) {
        assert.ok(pos.length === 2 && pos.every(Number.isFinite), wave.id);
      }
    }
  }
  assert.deepEqual(data.waves.act3autochess_03.routes[2].checkpoints, expected);
  assert.deepEqual(data.waves.act3autochess_03.routes[2].start, [9, 10]);
  assert.deepEqual(data.waves.act3autochess_03.routes[2].end, [9, 2]);
});

test('a real third-season solo flying wave follows all eight turns before leaking into the blue gate', () => {
  const gd = new GameData(data, 'mode_single_3'), rng = createRng(9);
  const setup = setupMatchWaves(gd, rng);
  const wave = buildNormalWave(gd, rng, setup.factions, 3);
  assert.equal(wave.templateId, 'act3autochess_03');
  assert.equal(wave.pick.fly, true);
  const spec = buildBattleSpec({ kind: 'normal', battleId: 'third-air', fieldId: 'air', stageId: 'act3autochess_m01',
    seed: 9, content: 'none', timeLimit: 300, players: [{ playerId: 'p1', units: [] }], routes: wave.routes, spawns: wave.spawns });
  const b = createBattleFromSpec(JSON.parse(JSON.stringify(spec)), new DataSource(data, null));
  const samples = [];
  let first = null;
  for (let i = 0; i < 9000 && !b.finished; i++) {
    b.step();
    if (!first && b.enemies.length) first = b.enemies[0];
    if (first?.alive) samples.push([first.y, first.x]);
  }
  assert.ok(first);
  assert.equal(first.motion, 'FLY');
  let index = 0;
  for (const [r, c] of expected) {
    while (index < samples.length && !(Math.abs(samples[index][0] - r) < 0.06 && Math.abs(samples[index][1] - c) < 0.06)) index++;
    assert.ok(index < samples.length, `visits checkpoint (${r},${c}) in order`);
  }
  assert.ok(b.finished);
  assert.equal(b.result().perPlayer.p1.leaked.length, b.total);
  assert.equal(b.errors.length, 0);
});

test('typed native level decoding preserves the source checkpoints and applies the board offset once', (t) => {
  const file = new URL('../../../gamedata/client/levels/level_act3autochess_03.bin', import.meta.url);
  if (!fs.existsSync(file)) return t.skip('supplied official client level file required');
  const bytes = fs.readFileSync(file);
  const native = decodeLevelRoutes(bytes), board = decodeLevelRoutes(bytes, [9, 2]);
  assert.deepEqual(native.routes[2].start, [0, 8]);
  assert.deepEqual(native.routes[2].end, [0, 0]);
  assert.deepEqual(board.routes, data.waves.act3autochess_03.routes);
  assert.deepEqual(board.routes[2].checkpoints, expected);
});
