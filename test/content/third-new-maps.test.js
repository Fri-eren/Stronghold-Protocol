// test/content/third-new-maps.test.js — m07 / m08, the two maps V3_1_1 ships that the season table never listed.
//
// The client's current build carries twelve third-season battle maps: the ten the official stageDatasDict names
// (m01–m06, m09–m12) and m07 / m08, each with its own level files (level_act3autochess_m0[78] + _sub_0[123]), its three
// prefabs and its scene bundle. tools/repair-third-new-maps.mjs decodes them into the V3_1_1 stage table with
// tools/third-map-build.mjs (the decoder tools/build-third-maps.mjs uses, proved byte-identical on the ten existing maps)
// and adds them to the mode pools that already field the general map set. This test is the guard: the records stay
// decoded from the new maps' own prefabs (never a copy of an old map's coordinates), the pools keep them, and a real
// battle runs on each.
//
// Run: node --test test/content/third-new-maps.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { Battle } from '../../server/sim/Battle.js';
import { DataSource } from '../../server/sim/simdata.js';
import { GEO } from '../../shared/constants.js';
import { stageForKind } from '../../shared/stageVariant.js';
import { GameData } from '../../server/match/gamedata.js';
import { setupMatchWaves, buildBossWave, buildNormalWave } from '../../server/match/waves.js';
import { createRng } from '../../server/sim/rng.js';
import { bossPreviewConfig, decodeLevel } from '../../tools/third-map-build.mjs';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const NEW = ['act3autochess_m07', 'act3autochess_m08'];
const LEVELS = fileURLToPath(new URL('../../../gamedata/client/levels/', import.meta.url));

test('V3_1_1 fields m07 / m08; the upper half keeps its ten-map snapshot', () => {
  const lower = getVersionData('act3autochess@V3_1_1');
  const upper = getVersionData('act3autochess@V3_1');
  for (const id of NEW) {
    assert.ok(lower.stages[id], `${id} is in V3_1_1`);
    assert.equal(upper.stages[id], undefined, `${id} stays out of V3_1`);
    const stage = lower.stages[id];
    assert.equal(stage.active, true);
    assert.deepEqual(stage.size, [19, 21]);
    assert.equal(stage.rows.length, 19);
    for (const row of stage.rows) assert.equal(row.length, 21);
    for (const kind of ['normal', 'unite', 'boss']) {
      assert.ok(Array.isArray(stage.rowsByKind[kind]) && stage.rowsByKind[kind].length === 19, `${id}: rowsByKind.${kind}`);
      assert.ok(stage.sceneByKind[kind] === id + '_sub_0' + { normal: 1, unite: 2, boss: 3 }[kind], `${id}: sceneByKind.${kind}`);
      assert.ok(Array.isArray(stage.devicesByKind[kind]) && Array.isArray(stage.mapCharsByKind[kind]), `${id}: ${kind} devices / mapChars`);
    }
    assert.ok(stage.devices.length + stage.devicesByKind.boss.length > 0, `${id}: the prefabs carry devices`);
    assert.ok(stage.modes.length > 0, `${id}: modes`);
  }
});

test('the new maps use their own enemy placement and boss arena, decoded from their own prefabs', (t) => {
  if (!fs.existsSync(LEVELS)) return t.skip('supplied official client level files required');
  const data = getVersionData('act3autochess@V3_1_1');
  for (const id of NEW) {
    const stage = data.stages[id];
    const boss = decodeLevel(LEVELS, stage.sceneByKind.boss);
    // the preview grid is the bound rect of the boss prefab's own floor / start tiles below the 6-row arena
    const codes = new Map();
    const glyph = (tile) => {
      const key = tile.tileKey + '|' + tile.height + '|' + tile.buildable + '|' + tile.passable;
      if (!codes.has(key)) codes.set(key, String.fromCharCode(256 + codes.size));
      return codes.get(key);
    };
    const expected = bossPreviewConfig(boss, glyph);
    assert.equal(stage.config.boss_enemy_place_rect, expected.boss_enemy_place_rect, `${id}: the boss preview rect`);
    assert.equal(stage.config.bossPreviewRows.length, expected.bossPreviewRows.length, `${id}: preview row count`);
    for (const row of stage.config.bossPreviewRows) assert.equal(row.length, expected.bossPreviewRows[0].length, `${id}: preview row width`);
    // every preview cell is the new map's own tile, not a copy of another map's legend
    const [r0, c0] = stage.config.boss_enemy_place_rect.match(/\((\d+),(\d+)\)/).slice(1).map(Number);
    for (let i = 0; i < stage.config.bossPreviewRows.length; i++) {
      for (let j = 0; j < stage.config.bossPreviewRows[i].length; j++) {
        const placed = stage.tiles[stage.config.bossPreviewRows[i][j]];
        const native = boss.at(r0 + i, c0 + j);
        assert.ok(placed, `${id}: preview (${i},${j}) glyph`);
        assert.equal(placed.tileKey, native.tileKey, `${id}: preview (${i},${j}) tile`);
      }
    }
    assert.equal(stage.config.enemy_place_rect, '((8,12),(12,18))', `${id}: the enemy pen rect`);
    // the boss arena is the level's own first six rows, shifted onto the board like every other map
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 21; c++) {
        const tile = boss.at(r, c);
        const glyph = stage.rowsByKind.boss[r][c];
        const placed = stage.tiles[glyph];
        assert.ok(placed, `${id}: boss arena (${r},${c}) has a glyph`);
        assert.equal(placed.tileKey, tile.tileKey, `${id}: boss arena (${r},${c}) tile`);
      }
    }
    // and it is not a copy of another map: its walkable mask differs from every pre-existing one
    const mask = (st) => st.rowsByKind.boss.slice(0, 6).map((row) => [...row].map((ch) => (st.tiles[ch]?.groundPassable ? '.' : '#')).join('')).join('/');
    for (const [otherId, other] of Object.entries(data.stages)) {
      if (otherId === id || !other.rowsByKind?.boss) continue;
      assert.notEqual(mask(stage), mask(other), `${id}: boss arena equals ${otherId}`);
    }
  }
});

test('the mode pools that field the general map set gain m07 / m08 and nothing else changes', () => {
  const data = getVersionData('act3autochess@V3_1_1');
  for (const [modeId, mode] of Object.entries(data.config.modes)) {
    const pool = mode.stages || [];
    if (pool.includes('act3autochess_m06')) {
      for (const id of NEW) assert.ok(pool.includes(id), `${modeId}: ${id} in the pool`);
      const nums = pool.filter((s) => /^act3autochess_m\d\d$/.test(s)).map((s) => Number(s.slice(-2)));
      assert.deepEqual(nums, [...nums].sort((a, b) => a - b), `${modeId}: the pool is in map order`);
    } else {
      for (const id of NEW) assert.ok(!pool.includes(id), `${modeId}: single-map pool keeps ${id} out`);
    }
  }
});

test('a real battle runs on each new map (a normal round and a Final Assault)', () => {
  const data = getVersionData('act3autochess@V3_1_1');
  const gd = new GameData(data, 'mode_multi_normal');
  const setup = setupMatchWaves(gd, createRng(7));
  for (const id of NEW) {
    const normal = buildNormalWave(gd, createRng(11), setup.factions, 3);
    const nb = new Battle({
      seed: 11, kind: 'normal', stageId: id, routes: normal.routes, spawns: normal.spawns, players: [],
      data: new DataSource(data, null), autoFinish: false, timeLimit: 60, quiet: true, waveTemplate: normal.templateId,
    });
    for (let i = 0; i < 60 * 30 && !nb.finished; i++) nb.step();
    assert.deepEqual(nb.errors, [], `${id}: normal battle errors`);
    assert.ok(nb.total > 0, `${id}: the round spawned enemies`);
    const boss = buildBossWave(gd, createRng(3), setup.factions, 14, { bossId: 'boss_1', solo: false });
    const bb = new Battle({
      seed: 3, kind: 'boss', stageId: id, rect: { ...GEO.BOSS_RECT }, routes: boss.routes, spawns: boss.spawns,
      players: [{ playerId: 'p1', side: 'L', units: [] }, { playerId: 'p2', side: 'R', units: [] }],
      data: new DataSource(data, null), autoFinish: false, timeLimit: 90, quiet: true, waveTemplate: boss.templateId,
    });
    for (let i = 0; i < 90 * 30 && !bb.finished; i++) bb.step();
    assert.deepEqual(bb.errors, [], `${id}: boss battle errors`);
    assert.ok(bb.total > 0, `${id}: the boss round spawned enemies`);
    // the boss arena of the new map keeps its gates reachable for the leader
    const stage = stageForKind(data.stages[id], 'boss');
    const bossGrid = new Battle({ kind: 'boss', stageId: id, data, players: [], spawns: [], timeLimit: 1, autoFinish: false }).grid;
    for (const gate of [[2, 10], [5, 10]]) {
      const ends = [[1, 3], [1, 17]];
      for (const end of ends) {
        assert.ok(bossGrid.findPath(gate[0], gate[1], end[0], end[1]), `${id}: boss path ${gate} -> ${end}`);
      }
    }
    assert.ok(stage.rowsByKind.boss, `${id}: the boss arena variant`);
  }
});
