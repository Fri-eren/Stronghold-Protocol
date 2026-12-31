// test/content/third-boss-routes.test.js — the third season's Final Assault / Hidden Core routes live on the boss field.
//
// The official third-season boss levels (level_act3autochess_h07_*.bin, level_act3autochess_h08_*.bin) are 6-row x
// 17-column FlatBuffers maps; the engine plays the client's 13-row x 21-column boss prefab (stages.json
// rowsByKind.boss — the <map>_sub_03 prefab), whose blue doors (2,2)/(2,18) are tile_end, whose portal entrances
// (1,3)/(1,17) are tile_telin and whose exits (2,10)/(5,10) are tile_telout. Every route coordinate is therefore
// level + [1,2] (docs/research/third-maps.md).
//
// tools/import-third-bosses.mjs used to write the raw level coordinates and read the typed checkpoint table wrongly
// (DISAPPEAR as "patrol", APPEAR_AT_POS dropped), so a leader's escorts spawned on the level's high ground, walked rows
// 0-1 and leaked at (0,1) = tile_achand without ever entering a portal (report of 2026-11-17). The level's checkpoints
// are 0 MOVE, 1 WAIT_FOR_SECONDS, 5 DISAPPEAR (its position a (0,0) / (-1,-2) sentinel), 6 APPEAR_AT_POS and 8
// PATROL_MOVE — the earlier seasons' data carries the same PATROL_MOVE legs (act1autochess_h08_02 route 1, official JSON
// level import; act2autochess_h07_05 route 8) at exactly the positions the third season's type-8 checkpoints decode to.
// tools/repair-third-boss-routes.mjs rewrites routes/extraRoutes; these tests keep the data (and any future re-import)
// honest, and play real boss battles for the behaviour the report described.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getVersionData } from '../../server/data.js';
import { Battle } from '../../server/sim/Battle.js';
import { DataSource, spawnsFromTemplate } from '../../server/sim/simdata.js';
import { stageForKind } from '../../shared/stageVariant.js';
import { GameData } from '../../server/match/gamedata.js';
import { setupMatchWaves, buildBossWave } from '../../server/match/waves.js';
import { createRng } from '../../server/sim/rng.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';
import * as bossesMod from '../../server/sim/content/bosses.js';
import { decodeWaveDevices } from '../../tools/repair-third-devices.mjs';
import { GEO } from '../../shared/constants.js';
import { BOSS_ROUTE_OFFSET, BOSS_ROUTE_TEMPLATE, decodeBossLevelRoutes, levelFileOf, repairBossTemplate, validateBossRoutes, PREFAB_GAP_POINTS } from '../../tools/repair-third-boss-routes.mjs';
import { boardsForTemplate, bossBoardsOf } from '../../tools/repair-boss-route-fit.mjs';

const data = getVersionData('act3autochess@V3_1');

for (const version of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
  test(`${version}: #09 patrol uses the upper bend in both directions on the paired field`, () => {
    const roster = getVersionData(version);
    const waveId = 'act3autochess_h07_02', wave = roster.waves[waveId];
    const players = [{ playerId: 'p1', side: 'L', units: [] }, { playerId: 'p2', side: 'R', units: [] }];
    const b = new Battle({ data: new DataSource(roster), stageId: 'act3autochess_m09', kind: 'boss',
      waveId, players, autoFinish: false, routes: wave.routes });
    b.step();
    const raw = wave.routes.find(route => route.steps?.some(s => s.t === 'patrol'));
    const rightRaw = wave.extraRoutes.find(route => route.steps?.some(s => s.t === 'patrol'));
    const left = b.spawnEnemy('enemy_9017_achunt', { route: raw, tag: 'boss' });
    const right = b.spawnEnemy('enemy_9017_achunt', { route: rightRaw, tag: 'boss' });
    const patrol = e => e.route.legs.filter(leg => !leg.final).map(leg => [leg.r, leg.c]);
    assert.deepEqual(patrol(left), [[5, 9], [2, 3], [2, 5], [4, 7], [5, 8], [3, 9]]);
    assert.deepEqual(patrol(right), [[3, 11], [5, 12], [4, 13], [2, 15], [2, 17], [5, 11]]);
    const seen = [new Set(), new Set()];
    for (let i = 0; i < 3600; i++) {
      b.step();
      [left, right].forEach((e, side) => {
        const r = Math.round(e.y), c = Math.round(e.x);
        assert.ok(b.grid.walkable(r, c, true), `${r},${c}`);
        seen[side].add(`${e.route.legIdx}:${r},${c}`);
      });
    }
    assert.ok(seen[0].has('4:5,8') && seen[1].has('1:5,12'), 'both leaders walk the upper bend');
    assert.ok(left.alive && right.alive);
    assert.deepEqual(b.errors, []);
  });
}
/** The third season's Final Assault (h07) and Hidden Core (h08) wave templates: 14 h07 + 4 h08 in this build. */
const templates = Object.keys(data.waves).filter((id) => BOSS_ROUTE_TEMPLATE.test(id)).sort();
const earlier = [getVersionData('act1autochess'), getVersionData('act2autochess')];
const levelDir = fileURLToPath(new URL('../../../gamedata/client/levels/', import.meta.url));
/** Walkable ground plus the gates a route may start from / end on (tile_telin = portal entrance, tile_end = blue door). */
const START_GATES = new Set(['tile_telout', 'tile_start']);
const END_GATES = new Set(['tile_telin', 'tile_end']);

const routesOf = (wave) => [...wave.routes, ...wave.extraRoutes];
/** tools/repair-third-boss-routes.mjs 记下的「官方关卡踩到预制体封格」清单：这些点在该图上不算数据错误。 */
const gapDocumented = (id, role, pos, stageId) => PREFAB_GAP_POINTS.some((e) => e.id === id && e.role === role
  && e.pos[0] === pos[0] && e.pos[1] === pos[1] && (e.maps || []).includes(stageId));
/**
 * 首领原地待命的格子：第一、二期的模板都写在 [3,10]，但官方 level_act3autochess_h08_03（假想敌：管 / 矩兽的隐秘核心）
 * 把领袖放在 [3,9]；这里按模板列出来（改动时与关卡文件一起核对）。
 */
const LEADER_STAND_TILES = Object.freeze({ act3autochess_h08_03: [3, 9], act3autochess_h08_03_s: [3, 9] });
const walkRoutes = (wave) => wave.routes.filter((r) => r.motion === 'WALK');
const pointsOf = (route) => [route.start, route.end, ...(route.checkpoints || []), ...(route.steps || []).filter((s) => s.p).map((s) => s.p)];
const tileAt = (stage, [r, c]) => (stage.rows[r]?.[c] == null ? null : (stage.tiles[stage.rows[r][c]] ?? null));
/** The boss-field variants of the maps a template can be played on (the match draws the map per match, not per template). */
function stagesOf(id) {
  const modes = [...new Set((data.waves[id].usedBy || []).map((u) => u.modeId))];
  return [...new Set(modes.flatMap((m) => data.config.modes[m]?.stages ?? []))].sort();
}

test('the third season has 32 boss / Hidden Core templates with level provenance', () => {
  // 官方 battleDataDict 的首领关：h07_01…04、06…11（10 个，第 14 回合池）与 h08_01…06（6 个，隐秘核心池），
  // 每个都有同盟版 + 单人 _S 版 = 32。2026-11-19 补齐了此前缺的 14 个（h07_01/02/03/06/07/08、h08_01…04 各两版）。
  assert.equal(templates.length, 32, 'h07_* / h08_* templates: 20 h07 + 12 h08');
  assert.ok(templates.some((id) => /^act3autochess_h07_09/.test(id)) && templates.some((id) => /^act3autochess_h08_05/.test(id)));
  for (const id of templates) {
    const wave = data.waves[id];
    assert.ok(wave.kind === 'boss' || wave.kind === 'hidden', `${id}: kind ${wave.kind}`);
    assert.equal(wave.routeSource, `official client level_${id}.bin`, `${id}: routeSource`);
    assert.deepEqual(wave.routeOffset, [...BOSS_ROUTE_OFFSET], `${id}: routeOffset`);
  }
});

test('every boss-field coordinate is a finite, non-negative tile of the 6x21 boss field', () => {
  for (const id of templates) {
    const wave = data.waves[id];
    assert.ok(wave.routes.length > 0, `${id}: no routes`);
    for (const route of routesOf(wave)) {
      assert.ok(['WALK', 'FLY', 'E_NUM'].includes(route.motion), `${id}: motion ${route.motion}`);
      for (const pos of pointsOf(route)) {
        assert.ok(Array.isArray(pos) && pos.length === 2, `${id}: bad position ${JSON.stringify(pos)}`);
        assert.ok(pos.every(Number.isInteger), `${id}: non-integer position ${JSON.stringify(pos)}`);
        assert.ok(pos.every((v) => v >= 0), `${id}: negative position ${JSON.stringify(pos)}`);
        // 官方 level_act3autochess_h07_01 的护航飞行路线掠过高台行 6（第一期的同名关卡亦然）：FLY 允许上方一行，
        // WALK（会落地、会漏怪的单位）必须全在 6×21 战场内。
        const rowLimit = route.motion === 'WALK' ? GEO.BOSS_RECT.r1 : GEO.BOSS_RECT.r1 + 1;
        assert.ok(pos[0] >= GEO.BOSS_RECT.r0 && pos[0] <= rowLimit && pos[1] >= GEO.BOSS_RECT.c0 && pos[1] <= GEO.BOSS_RECT.c1,
          `${id}: ${JSON.stringify(pos)} outside the boss field ${JSON.stringify(GEO.BOSS_RECT)}`);
      }
      // an E_NUM route is the client's unused placeholder: (0,0) start/end and nothing to walk, as in the earlier seasons
      if (route.motion === 'E_NUM') assert.deepEqual([route.start, route.end, route.checkpoints], [[0, 0], [0, 0], []]);
    }
  }
});

test('every walking route starts on a portal exit and ends on a portal entrance or the blue door', () => {
  for (const id of templates) {
    const stages = stagesOf(id);
    assert.ok(stages.length > 0, `${id}: no stage pool`);
    for (const [i, route] of walkRoutes(data.waves[id]).entries()) {
      const standStill = route.start[0] === route.end[0] && route.start[1] === route.end[1];
      for (const stageId of stages) {
        const stage = stageForKind(data.stages[stageId], 'boss');
        const start = tileAt(stage, route.start), end = tileAt(stage, route.end);
        assert.ok(start, `${id} route ${i}: start ${JSON.stringify(route.start)} off ${stageId}`);
        assert.ok(START_GATES.has(start.tileKey) || start.groundPassable || gapDocumented(id, 'start', route.start, stageId),
          `${id} route ${i} on ${stageId}: starts on ${start.tileKey} ${JSON.stringify(route.start)}`);
        // the leader's own route waits where it stands (the earlier seasons write the same route as [3,10] -> a gate
        // with a long wait first leg), every other route ends on a portal entrance or the blue door
        if (standStill) {
          const stand = LEADER_STAND_TILES[id] || [3, 10];
          assert.deepEqual(route.start, stand, `${id} route ${i}: the leader's stand-still tile`);
        } else {
          assert.ok(END_GATES.has(end?.tileKey) || gapDocumented(id, 'end', route.end, stageId),
            `${id} route ${i} on ${stageId}: ends on ${end?.tileKey} ${JSON.stringify(route.end)}`);
        }
      }
    }
    // extraRoutes are the boss script's branch routes (content/bosses.js branchSpawn): they name where a branch spawns
    // its part and where it walks, not a wave's own entrance -> door run, so only the range check of the first test
    // holds them (e.g. h07_08_s' part route starts on a fence tile of some maps).
  }
});

test('the typed checkpoints keep their meaning: appear is the far portal exit, disappear and wait carry no position', () => {
  const appeared = new Set();
  let disappeared = 0, waits = 0;
  for (const id of templates) {
    for (const route of routesOf(data.waves[id])) {
      for (const [i, step] of (route.steps || []).entries()) {
        assert.ok(['move', 'wait', 'disappear', 'appear', 'patrol'].includes(step.t), `${id}: step ${step.t}`);
        if (step.t === 'appear') {
          appeared.add(JSON.stringify(step.p));
          assert.deepEqual(step.p, [5, 10], `${id}: appear ${JSON.stringify(step.p)}`);
        }
        if (step.t === 'wait') {
          waits++;
          assert.ok(Number.isFinite(step.s), `${id}: wait without seconds`);
          assert.equal(step.p, undefined, `${id}: wait with a position`);
        }
        if (step.t === 'disappear') {
          disappeared++;
          assert.equal(step.p, undefined, `${id}: disappear with a position`);
          const next = route.steps.slice(i + 1).find((s) => s.t !== 'wait');
          assert.ok(next && next.t === 'appear', `${id}: disappear without an appear`);
        }
        if (step.t === 'patrol') assert.ok(step.p && step.p.length === 2, `${id}: patrol without a position`);
      }
    }
  }
  assert.ok(disappeared > 100 && waits > 100, `crossings: ${disappeared} disappear, ${waits} wait`);
  assert.deepEqual([...appeared], ['[5,10]'], 'every explicit appear comes out of the far exit');
  // every appear position is the prefab's tile_telout on every map (the teleport's own exit, never the entrance)
  for (const stageId of Object.keys(data.stages)) {
    if (!data.stages[stageId].active) continue;
    const tile = tileAt(stageForKind(data.stages[stageId], 'boss'), [5, 10]);
    assert.equal(tile?.tileKey, 'tile_telout', `${stageId}: (5,10) is ${tile?.tileKey}`);
  }
});

test('the coordinate vocabulary follows the earlier seasons\' boss routes', () => {
  const earlierStarts = new Set(), earlierEnds = new Set(), earlierPatrols = new Set(), earlierAppears = new Set();
  for (const d of earlier) {
    for (const wave of Object.values(d.waves)) {
      if (wave.kind !== 'boss' && wave.kind !== 'hidden') continue;
      for (const route of wave.routes || []) {
        if (route.motion !== 'WALK') continue;
        if (route.start) earlierStarts.add(JSON.stringify(route.start));
        if (route.end) earlierEnds.add(JSON.stringify(route.end));
      }
      for (const route of [...(wave.routes || []), ...(wave.extraRoutes || [])]) {
        for (const step of route.steps || []) {
          if (step.t === 'patrol') earlierPatrols.add(JSON.stringify(step.p));
          if (step.t === 'appear') earlierAppears.add(JSON.stringify(step.p));
        }
      }
    }
  }
  for (const id of templates) {
    const starts = new Set(), ends = new Set(), patrols = new Set();
    for (const route of walkRoutes(data.waves[id])) {
      starts.add(JSON.stringify(route.start));
      // the leader's stand-still route ends where it stands; the earlier seasons start the same route on that tile
      if (route.start[0] === route.end[0] && route.start[1] === route.end[1]) assert.ok(earlierStarts.has(JSON.stringify(route.start)), `${id}: leader tile ${JSON.stringify(route.start)}`);
      else ends.add(JSON.stringify(route.end));
    }
    for (const route of routesOf(data.waves[id])) for (const step of route.steps || []) if (step.t === 'patrol') patrols.add(JSON.stringify(step.p));
    for (const pos of starts) assert.ok(earlierStarts.has(pos), `${id}: start ${pos} is not a start of the earlier seasons' routes`);
    for (const pos of ends) assert.ok(earlierEnds.has(pos), `${id}: end ${pos} is not an end of the earlier seasons' routes`);
    // PATROL_MOVE: the same tiles the earlier seasons' data patrols over (type 8 of the level checkpoint table)
    for (const pos of patrols) assert.ok(earlierPatrols.has(pos), `${id}: patrol ${pos} is not a PATROL_MOVE tile of the earlier seasons`);
  }
  // the explicit crossings of the earlier seasons reappear on the same far exit
  assert.deepEqual([...earlierAppears], ['[5,10]'], 'earlier seasons appear at [5,10]');
});

test('the data is the official level files decoded onto the board, fitted to this build\'s own arenas (skips without the supplied client files)', (t) => {
  // 2026-12-10: the official coordinates are authored on the level's own 6x17 map; a fence / forbidden tile of some maps'
  // 21-column arena sits under a level tile_road there, so tools/repair-boss-route-fit.mjs moves each such waypoint onto
  // the nearest tile every map of the template's pool takes. The data must still be the official decode + that fit
  // (routeFit in waves.json records every move), never a hand edit.
  if (!fs.existsSync(levelDir)) return t.skip('supplied official client level files required');
  const boards = bossBoardsOf(data.stages);
  for (const id of templates) {
    const level = levelFileOf(levelDir, id);
    if (!fs.existsSync(level)) return t.skip(`missing ${level}`);
    const decoded = decodeBossLevelRoutes(fs.readFileSync(level));
    const fitted = repairBossTemplate(id, fs.readFileSync(level), BOSS_ROUTE_OFFSET, boardsForTemplate(data.waves[id], data.config, boards));
    assert.deepEqual(data.waves[id].routes, fitted.routes, `${id}: routes`);
    assert.deepEqual(data.waves[id].extraRoutes, fitted.extraRoutes, `${id}: extraRoutes`);
    // the official waypoints are unchanged in the decoder — only the fit moves them, and it records where: the moved
    // position is gone from that route and the replacement is in it
    const positionsOf = (route) => (route ? [route.start, route.end, ...(route.checkpoints || []), ...(route.steps || []).map((s) => s.p).filter(Boolean)] : []);
    for (const move of data.waves[id].routeFit || []) {
      const route = data.waves[id][move.kind][move.index];
      assert.ok(route, `${id}: routeFit names a route that exists`);
      const positions = positionsOf(route).map((pos) => JSON.stringify(pos));
      assert.ok(positions.includes(JSON.stringify(move.to)), `${id}: the fitted waypoint ${JSON.stringify(move.to)} is in the route`);
      assert.ok(!positions.includes(JSON.stringify(move.from)), `${id}: the official waypoint ${JSON.stringify(move.from)} is gone`);
      assert.ok(decoded.routes.concat(decoded.extraRoutes).some((official) => positionsOf(official).some((pos) => JSON.stringify(pos) === JSON.stringify(move.from))),
        `${id}: ${JSON.stringify(move.from)} is an official waypoint of the level`);
    }
  }
});

test('the boss field self-check passes: gates and walkable waypoints, only the documented prefab gaps', () => {
  const bossStages = Object.keys(data.stages).sort().filter((id) => data.stages[id].active)
    .map((id) => ({ ...stageForKind(data.stages[id], 'boss'), id }));
  const gaps = [];
  for (const id of templates) {
    const verdict = validateBossRoutes(id, data.waves[id], bossStages);
    assert.deepEqual(verdict.errors, [], id + ': self-check errors');
    for (const gap of verdict.gaps) {
      const key = gap.id + ' ' + gap.role + ' ' + JSON.stringify(gap.pos);
      if (!gaps.includes(key)) gaps.push(key);
    }
  }
  // The official waypoints the prefab adaptation walls off on some maps (tools/repair-third-boss-routes.mjs
  // PREFAB_GAP_POINTS: the level's own map walks tile_road there, the earlier seasons carry the same waypoints).
  // 2026-11-19：补齐 14 个首领关后，官方关卡自身的路线会踩到部分地图预制体封住的格子（第一、二期同关卡亦然）。
  // 清单由 tools/repair-third-boss-routes.mjs 的 PREFAB_GAP_POINTS 维护，这里要求它与实际缺口逐条一致。
  // 2026-12-10：官方路点在本作地图上踩墙的 21 条已在数据里拟合掉（tools/repair-boss-route-fit.mjs），缺口清单必须为空 ——
  // 再出现任何未拟合的踩墙路点，validateBossRoutes 会把它当 error，这条断言也会失败。
  assert.deepEqual(gaps.sort(), []);
  assert.deepEqual(PREFAB_GAP_POINTS, [], 'the accepted-gap list must stay empty: the fit owns those waypoints now');
});

test('the level checkpoint table is decoded uniformly: type 8 is a patrol leg even where no template exists', (t) => {
  if (!fs.existsSync(levelDir)) return t.skip('supplied official client level files required');
  // level_act3autochess_h07_02 (the pair level) has type 8 in routes[6] and extraRoutes[4]; this build plays the pair
  // round from the first season's template (act1autochess_h07_02, whose own data carries the same patrol legs), so the
  // rule is pinned on the decoder — the same uniform rule the seven third-season templates with type 8 get.
  const decoded = decodeBossLevelRoutes(fs.readFileSync(levelFileOf(levelDir, 'act3autochess_h07_02')));
  const patrols = (route) => (route.steps || []).filter((step) => step.t === 'patrol').map((step) => step.p);
  assert.deepEqual(patrols(decoded.routes[6]), [[5, 9], [2, 3], [3, 9]]);
  assert.deepEqual(patrols(decoded.extraRoutes[4]), [[3, 11], [2, 17], [5, 11]]);
  // …and the solo twin, which does have a third-season template, carries exactly the same rule
  const solo = data.waves.act3autochess_h07_02_s.routes[4];
  assert.deepEqual(solo.checkpoints, [[5, 9], [2, 3], [3, 9]]);
  assert.deepEqual(solo.steps.map((step) => step.t), ['patrol', 'patrol', 'patrol']);
});

test('boss_4 plays this season own templates and its tentacle traps resolve through the branch aliases', () => {
  const tpl = data.waves.act3autochess_h07_04;
  assert.ok(tpl, 'the pair template exists');
  assert.equal(tpl.solo, false);
  assert.equal(tpl.bossId, 'boss_4');
  assert.equal(tpl.routes.length, 37);
  assert.equal(tpl.spawns.filter((s) => s.tag === 'boss').length, 1);
  // the level 4 predefined tentacle traps, and every alias the 断裂生殖 branch names resolves to one of them
  const traps = new Map((tpl.devices || []).map((d) => [d.alias, d.pos]));
  assert.deepEqual([...traps.keys()].sort(), ['trap_039_dstnta#1', 'trap_039_dstnta#2', 'trap_039_dstnta#3', 'trap_039_dstnta#4']);
  assert.deepEqual([...traps.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]), [[3, 9], [3, 11], [5, 9], [5, 11]]);
  const phases = tpl.branches.dslily_dstnta;
  assert.ok(Array.isArray(phases) && phases.length === 7, 'the 7 phases of the branch');
  for (const phase of phases) for (const a of phase) assert.ok(traps.has(a.key), 'branch key ' + a.key + ' names a template device');
  if (fs.existsSync(levelDir)) assert.deepEqual(tpl.devices, decodeWaveDevices(levelFileOf(levelDir, 'act3autochess_h07_04')), 'the predefined tokens of the level');
  // the rounds: this season pair template for the multi modes, its solo twin for the single modes
  for (const modeId of ['mode_multi_funny', 'mode_multi_normal', 'mode_multi_hard', 'mode_multi_abyss']) {
    assert.equal(data.config.modes[modeId].rounds['14'].bossTemplates.boss_4, 'act3autochess_h07_04', modeId + ': pair round');
  }
  for (const modeId of ['mode_single_1', 'mode_single_10', 'mode_single_20']) {
    assert.equal(data.config.modes[modeId].rounds['14'].bossTemplates.boss_4, 'act3autochess_h07_04_s', modeId + ': solo round');
  }
  assert.equal(data.bosses.boss_4.templates.mode_multi_normal.template, 'act3autochess_h07_04');
  assert.equal(data.bosses.boss_4.templates.mode_single_1.template, 'act3autochess_h07_04_s');
  const escortCounts = new Map();
  for (const { key, count, tag } of tpl.spawns) {
    if (tag !== 'boss') escortCounts.set(key, (escortCounts.get(key) ?? 0) + count);
  }
  const summary = data.bosses.boss_4.escortsByTemplate.act3autochess_h07_04;
  assert.deepEqual(new Map(summary.map(({ key, count }) => [key, count])), escortCounts);
});

test('every boss / hidden template usedBy is the config reference list, without duplicates', () => {
  const refs = new Map();
  const push = (id, key) => { if (!refs.has(id)) refs.set(id, []); refs.get(id).push(key); };
  for (const [modeId, mode] of Object.entries(data.config.modes)) {
    for (const round of Object.keys(mode.rounds || {}).map(Number).sort((a, b) => a - b)) {
      const cfg = mode.rounds[String(round)];
      if (!cfg) continue;
      if (typeof cfg.template === 'string') push(cfg.template, modeId + ':' + round + ':');
      for (const [bossId, id] of Object.entries(cfg.bossTemplates || {})) push(id, modeId + ':' + round + ':' + bossId);
    }
  }
  let checked = 0;
  for (const [id, wave] of Object.entries(data.waves)) {
    if (wave.kind !== 'boss' && wave.kind !== 'hidden') continue;
    checked++;
    const keys = (wave.usedBy || []).map((u) => u.modeId + ':' + u.round + ':' + (u.bossId || ''));
    assert.equal(new Set(keys).size, keys.length, id + ': duplicate usedBy entries');
    assert.deepEqual(keys, refs.get(id) || [], id + ': usedBy is the config reference list');
  }
  // The h01–h06 rounds use the regular wave preview in the 0.4.0 data.
  assert.equal(checked, 52, '52 boss / hidden templates');
});

test('a real boss_4 multi round: 断裂生殖 lands on the level traps by alias, never on a random tile', () => {
  const gd = new GameData(data, 'mode_multi_normal');
  const setup = setupMatchWaves(gd, createRng(3));
  const wave = buildBossWave(gd, createRng(3), setup.factions, 14, { bossId: 'boss_4', solo: false });
  assert.equal(wave.templateId, 'act3autochess_h07_04', 'the multi round plays the pair template of this season');
  const tpl = data.waves[wave.templateId];
  const battle = new Battle({
    seed: 5, kind: 'boss', stageId: 'act3autochess_m01', rect: { ...GEO.BOSS_RECT }, routes: wave.routes, spawns: wave.spawns,
    players: [{ playerId: 'p1', side: 'L', units: [] }, { playerId: 'p2', side: 'R', units: [] }],
    data: new DataSource(data, null), content: 'generic', extraContent: [enemiesMod, bossesMod],
    sharedBoss: { hp: 1e6, maxHp: 1e6, damage(a) { this.hp = Math.max(0, this.hp - a); } },
    autoFinish: false, timeLimit: 400, quiet: true, waveTemplate: wave.templateId,
  });
  // fx takes x = column: the branch phases name the 4 traps in the order 断裂生殖 casts them
  const spot = new Map(tpl.devices.map((d) => [d.alias, [d.pos[1], d.pos[0]]]));
  const expected = tpl.branches.dslily_dstnta.map((phase) => phase.map((a) => spot.get(a.key))).flat();
  const seen = [];
  for (let i = 0; i < 300 * 30 && !battle.finished; i++) {
    battle.step();
    for (const ev of battle.drainEvents()) if (ev[0] === 'fx' && ev[1] === 'tentacle') seen.push([ev[2], ev[3]]);
  }
  assert.equal(battle.errors.length, 0);
  assert.ok(seen.length >= 4, 'the 断裂生殖 casts: ' + seen.length);
  // every tentacle position is the trap its phase names — the random fallback (no operator to pick) would show none
  assert.deepEqual(seen, expected.slice(0, seen.length));
});

/** Run one real boss battle: no operators, so every escort walks its official route. */
function runBossBattle(templateId, stageId, version = data) {
  const wave = version.waves[templateId];
  const conv = spawnsFromTemplate(wave);
  const lastSpawn = Math.max(0, ...conv.spawns.map((s) => s.time + (s.count - 1) * s.interval));
  const timeLimit = Math.ceil(lastSpawn) + 150;   // every scheduled enemy is on the field; no assertion below reads the count
  const players = [{ playerId: 'p1', side: 'L', units: [] }];
  if (!wave.solo) players.push({ playerId: 'p2', side: 'R', units: [] });
  const battle = new Battle({
    seed: 1, kind: templateId.includes('_h08_') ? 'hidden' : 'boss', stageId, rect: { ...GEO.BOSS_RECT }, routes: conv.routes, spawns: conv.spawns,
    players, data: new DataSource(version, null), content: 'none',
    autoFinish: false, timeLimit, quiet: true, waveTemplate: templateId,
  });
  const grid = battle.grid;
  const crossings = [], leaks = [], standing = new Set(), leaderTiles = new Set();
  const hidden = new Map();
  const completedCrossings = new Map();
  battle.on('enemyLeak', ({ enemy }) => {
    const r = Math.round(enemy.y), c = Math.round(enemy.x);
    leaks.push({ key: enemy.defId, pos: [r, c], tile: grid.tile(r, c)?.key ?? null,
      portalCount: completedCrossings.get(enemy.id) ?? 0, hidden: enemy.hidden });
  });
  for (let i = 0; i < timeLimit * 30 && !battle.finished; i++) {
    battle.step();
    for (const e of battle.enemies) {
      if (!e.alive) continue;
      const r = Math.round(e.y), c = Math.round(e.x);
      if (e.tag === 'boss') leaderTiles.add(`${r},${c}`);
      if (e.hidden) {
        if (!hidden.has(e.id)) {
          hidden.set(e.id, { pos: [r, c], tile: grid.tile(r, c)?.key ?? null, reappeared: false });
          crossings.push(hidden.get(e.id));
        }
      } else if (hidden.has(e.id)) {
        hidden.get(e.id).reappeared = true;
        hidden.delete(e.id);
        completedCrossings.set(e.id, (completedCrossings.get(e.id) ?? 0) + 1);
      }
      if (e.hidden || e.motion === 'FLY' || e.moving) continue;
      // a ground enemy standing (not mid-leg) on a tile the field refuses to walk: the old coordinates put them on the
      // high ground (tile_achand) for their whole route
      if (!grid.groundPassable(r, c)) standing.add(`${e.defId}@${r},${c}:${grid.tile(r, c)?.key}`);
    }
  }
  return { battle, grid, crossings, leaks, standing, leaderTiles, timeLimit };
}

test('a real boss battle: escorts complete one solo or two paired portal crossings before leaking at the blue door', () => {
  // two maps x (pair template + its solo _s twin): m01 / h07_09 (Final Assault) and m06 / h08_05 (Hidden Core)
  for (const version of [data, getVersionData('act3autochess@V3_1_1')]) for (const [templateId, stageId] of [
    ['act3autochess_h07_09', 'act3autochess_m01'],
    ['act3autochess_h07_09_s', 'act3autochess_m01'],
    ['act3autochess_h08_05', 'act3autochess_m06'],
    ['act3autochess_h08_05_s', 'act3autochess_m06'],
  ]) {
    const label = `${templateId} @ ${stageId}`;
    assert.ok(stagesOf(templateId).includes(stageId), `${label}: the map is in the template's pool`);
    const run = runBossBattle(templateId, stageId, version);
    assert.equal(run.battle.errors.length, 0, `${label}: battle errors`);
    assert.ok(run.battle.total > 0, `${label}: no enemy spawned`);
    // (a) a ground escort enters a portal: it goes hidden on a portal entrance and comes out at the far exit
    assert.ok(run.crossings.length > 0, `${label}: nobody entered a portal`);
    for (const crossing of run.crossings) assert.equal(crossing.tile, 'tile_telin', `${label}: hidden on ${crossing.tile} ${JSON.stringify(crossing.pos)}`);
    assert.ok(run.crossings.some((c) => c.reappeared), `${label}: hidden and never came out`);
    // (b) every leak is on the field's blue door (tile_end), as the repaired route ends there or walks there after the exit
    assert.ok(run.leaks.length > 0, `${label}: nobody leaked — the field never finished its routes`);
    const portalCount = version.waves[templateId].solo ? 1 : 2;
    for (const leak of run.leaks) {
      assert.equal(leak.portalCount, portalCount, `${label}: ${leak.key} completed portal crossings`);
      assert.equal(leak.hidden, false, `${label}: ${leak.key} must be visible before leaking`);
      assert.equal(leak.tile, 'tile_end', `${label}: ${leak.key} leaked on ${leak.tile} ${JSON.stringify(leak.pos)}`);
    }
    // (c) no ground enemy stands on a tile the field refuses to walk
    assert.deepEqual([...run.standing], [], `${label}: ground enemies on impassable tiles`);
    // (d) the leader's own route keeps it on (3,10)
    assert.deepEqual([...run.leaderTiles], ['3,10'], `${label}: leader tiles`);
  }
});

test('no boss round gives its leader a route that walks off: every leader stays or patrols', () => {
  // A 首领 must not march to the blue door: a 'wait' leg pins it where it stands (the stay routes the earlier seasons'
  // data uses) and a 'patrol' leg loops through content/bosses.js patrolLoop() — a leader never reaches the goal
  // (卢西恩 lpr 30, 铳, 碎铳之簧). A plain move route would walk the leader to tile_end and leak it. Every template a
  // third-season boss / hidden round references is checked, the earlier seasons' templates included (boss_1/2/3/5/6/7
  // still come from them), so a re-import or a new template that hands the leader a walking route fails here.
  const seen = new Map();
  for (const [modeId, mode] of Object.entries(data.config.modes)) {
    for (const [round, cfg] of Object.entries(mode.rounds || {})) {
      for (const [bossId, id] of Object.entries((cfg && cfg.bossTemplates) || {})) {
        if (seen.has(id)) continue;
        seen.set(id, modeId + ' R' + round + ' ' + bossId);
        const wave = data.waves[id] ?? earlier.map((d) => d.waves[id]).find(Boolean);
        assert.ok(wave, modeId + ' R' + round + ' ' + bossId + ': missing wave ' + id);
        const leader = wave.spawns.find((s) => s.tag === 'boss');
        assert.ok(leader, id + ': no tag:boss spawn');
        const route = wave.routes[leader.routeIndex ?? 0];
        assert.ok(route, id + ': the leader route ' + (leader.routeIndex ?? 0) + ' is missing');
        const steps = route.steps || [];
        const still = route.start[0] === route.end[0] && route.start[1] === route.end[1];
        const wait = steps.some((s) => s.t === 'wait' && Number(s.s) >= 60);
        const patrol = steps.some((s) => s.t === 'patrol');
        assert.ok(still || wait || patrol,
          id + ': the leader walks to ' + JSON.stringify(route.end) + ' (' + JSON.stringify(steps.map((s) => s.t)) + ')');
      }
    }
  }
  // 下限守卫（防止循环什么都没扫到）：2026-11-19 把同盟/单人的首领回合指到本期模板后，去重后的首领战场是 29 个
  // （原先 30 个是因为单人池还指着第一期的 _S 模板，与本期 _s 模板重复计数）。
  assert.ok(seen.size >= 29, 'checked ' + seen.size + ' leader templates');
});

