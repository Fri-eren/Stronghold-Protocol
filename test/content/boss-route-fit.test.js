// test/content/boss-route-fit.test.js — every boss / Hidden Core route is legal on every arena it can be drawn on.
//
// The official route data is authored on the level's own 6x17 map; the engine plays the maps' 6-row x 21-column boss
// arena (GEO.BOSS_RECT), and the same routes play on every map of the template's pool (server/match/waves.js
// routeByMotion). A level waypoint that lands on a fence / forbidden tile of some arena cannot be stood on: ai.js
// legField then hands the unit the obstacle-free flow field, so it walks at the wall for the rest of its life.
// tools/repair-boss-route-fit.mjs moves each such waypoint onto the nearest tile every arena of the pool takes (and keeps
// the route connected there); this test is the guard of that invariant for all six data sets, and plays real boss battles
// on the fitted templates to prove no ground unit ends up inside a wall.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { Battle } from '../../server/sim/Battle.js';
import { DataSource, spawnsFromTemplate } from '../../server/sim/simdata.js';
import { GEO } from '../../shared/constants.js';
import { VERSIONS } from '../../shared/versions.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';
import * as bossesMod from '../../server/sim/content/bosses.js';
import { boardsForTemplate, bossBoardsOf, fieldWalkable, waypointsOf } from '../../tools/repair-boss-route-fit.mjs';

/** The six data sets this build serves (the default one included), loaded the way the match loads them. */
const SETS = VERSIONS.map((version) => version.id).map((id) => ({ id, data: getVersionData(id) }));
/** The 8-neighbour ground walkability the fit uses (the same rule as the engine's diagonal moves). */
const NEIGHBOURS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
function connected(board, from, to) {
  if (!fieldWalkable(board, from) || !fieldWalkable(board, to)) return false;
  const key = (r, c) => r * 32 + c;
  const seen = new Set([key(from[0], from[1])]);
  const queue = [from];
  while (queue.length) {
    const [r, c] = queue.pop();
    if (r === to[0] && c === to[1]) return true;
    for (const [dr, dc] of NEIGHBOURS) {
      const next = [r + dr, c + dc];
      if (seen.has(key(next[0], next[1])) || !fieldWalkable(board, next)) continue;
      seen.add(key(next[0], next[1]));
      queue.push(next);
    }
  }
  return false;
}

/** Every boss / Hidden Core template of one data set with the arenas it can be drawn on. */
function fittedTemplates({ data }) {
  const boards = bossBoardsOf(data.stages);
  const out = [];
  for (const [id, wave] of Object.entries(data.waves)) {
    if (wave.kind !== 'boss' && wave.kind !== 'hidden') continue;
    const pool = boardsForTemplate(wave, data.config, boards);
    if (!pool.length) continue;
    out.push({ id, wave, pool });
  }
  return out;
}

test('every ground waypoint of every boss / Hidden Core route is walkable on every arena of its pool', () => {
  let routes = 0, waypoints = 0;
  for (const set of SETS) {
    for (const { id, wave, pool } of fittedTemplates(set)) {
      for (const route of [...(wave.routes || []), ...(wave.extraRoutes || [])]) {
        if (!route || route.motion !== 'WALK') continue;
        routes++;
        for (const [role, pos] of waypointsOf(route)) {
          if (!Array.isArray(pos)) continue;
          waypoints++;
          const walls = pool.filter((board) => !fieldWalkable(board, pos));
          assert.deepEqual(walls.map((board) => board.id), [], `${set.id} ${id} ${role} ${JSON.stringify(pos)}: walls`);
        }
      }
    }
  }
  assert.ok(routes > 400 && waypoints > 2000, `scanned ${routes} walk routes, ${waypoints} waypoints`);
});

test('a fitted route stays connected: every leg walks a ground path on every arena of the pool', () => {
  let legs = 0;
  for (const set of SETS) {
    for (const { id, wave, pool } of fittedTemplates(set)) {
      for (const route of [...(wave.routes || []), ...(wave.extraRoutes || [])]) {
        if (!route || route.motion !== 'WALK') continue;
        const positions = waypointsOf(route).map(([, pos]) => pos).filter(Array.isArray);
        for (let i = 1; i < positions.length; i++) {
          legs++;
          for (const board of pool) {
            assert.ok(connected(board, positions[i - 1], positions[i]),
              `${set.id} ${id}: ${JSON.stringify(positions[i - 1])} -> ${JSON.stringify(positions[i])} unreachable on ${board.id}`);
          }
        }
      }
    }
  }
  assert.ok(legs > 800, `scanned ${legs} legs`);
});

test('every fitted waypoint records the official coordinate it replaced', () => {
  let moved = 0, templates = 0;
  for (const set of SETS) {
    for (const { id, wave } of fittedTemplates(set)) {
      if (!wave.routeFit) continue;
      templates++;
      for (const move of wave.routeFit) {
        moved++;
        const route = wave[move.kind]?.[move.index];
        assert.ok(route, `${set.id} ${id}: ${move.kind}[${move.index}]`);
        const positions = [route.start, route.end, ...(route.checkpoints || []), ...(route.steps || []).map((s) => s.p).filter(Boolean)].map((pos) => JSON.stringify(pos));
        assert.ok(positions.includes(JSON.stringify(move.to)), `${set.id} ${id}: the fitted ${JSON.stringify(move.to)} is used`);
        assert.ok(!positions.includes(JSON.stringify(move.from)), `${set.id} ${id}: the official ${JSON.stringify(move.from)} is gone`);
      }
    }
  }
  // 2026-12-10：6 个数据集里 12 个模板各 1~2 处，合计 74 条记录（每个数据集一套同名模板）
  assert.ok(templates >= 24 && moved >= 74, `${templates} templates, ${moved} moved waypoints`);
});

/**
 * One real battle on one arena. No operators: the field's own units walk their routes (the kits still install, so the
 * leaders' 自缚 / the hands' 悬停 behave as in a real match — without them a 6x17 spawned part would be judged as walking).
 */
function runBattle(data, templateId, stageId) {
  const wave = data.waves[templateId];
  const conv = spawnsFromTemplate(wave);
  const lastSpawn = Math.max(0, ...conv.spawns.map((s) => s.time + (s.count - 1) * s.interval));
  const timeLimit = Math.ceil(lastSpawn) + 90;
  const players = [{ playerId: 'p1', side: 'L', units: [] }];
  if (!wave.solo) players.push({ playerId: 'p2', side: 'R', units: [] });
  const battle = new Battle({
    seed: 1, kind: templateId.includes('_h08_') ? 'hidden' : 'boss', stageId, rect: { ...GEO.BOSS_RECT },
    routes: conv.routes, spawns: conv.spawns, players, data: new DataSource(data, null),
    content: 'generic', extraContent: [enemiesMod, bossesMod], autoFinish: false, timeLimit, quiet: true, waveTemplate: templateId,
  });
  const grid = battle.grid;
  const walls = new Set(), frozen = new Map();
  for (let i = 0; i < timeLimit * 30 && !battle.finished; i++) {
    battle.step();
    for (const e of battle.enemies) {
      if (!e.alive || e.hidden || e.motion === 'FLY') continue;
      const r = Math.round(e.y), c = Math.round(e.x);
      if (!grid.groundPassable(r, c)) walls.add(e.defId + '@' + r + ',' + c + ':' + (grid.tile(r, c)?.key ?? 'null'));
      // a 自缚 / 悬停 unit (the leaders, 胄's two hands) stands still by design: only a walking unit can be stuck
      if (e.isBoss || e.buffs?.some?.((buff) => /^boss:(selfBound|anchor)$/.test(buff.key))) continue;
      const sig = r + ',' + c + '|' + (e.route?.legIdx ?? '?');
      const p = frozen.get(e.id) || { key: e.defId, last: null, n: 0, max: 0 };
      if (p.last === sig) p.n++; else { p.n = 0; p.last = sig; }
      p.max = Math.max(p.max, p.n);
      frozen.set(e.id, p);
    }
  }
  const stuck = [...frozen.values()].filter((p) => p.max > 900).map((p) => p.key + ' in ' + p.last);
  return { errors: battle.errors.length, walls: [...walls], stuck };
}

test('a real battle on the fitted templates: no ground unit inside a wall and none frozen on its route', () => {
  // 每个拟合过的模板挑前两张战场（拟合过的路点在所有战场都一样合法，实跑抽两张即可暴露引擎侧的寻路问题）
  let battles = 0;
  for (const set of SETS) {
    for (const { id, wave, pool } of fittedTemplates(set)) {
      if (!wave.routeFit) continue;
      for (const board of pool.slice(0, 2)) {
        battles++;
        const stageId = board.id;
        const run = runBattle(set.data, id, stageId);
        assert.equal(run.errors, 0, `${set.id} ${id} @ ${stageId}: battle errors`);
        assert.deepEqual(run.walls, [], `${set.id} ${id} @ ${stageId}: ground units on impassable tiles`);
        assert.deepEqual(run.stuck, [], `${set.id} ${id} @ ${stageId}: ground units frozen`);
      }
    }
  }
  assert.ok(battles >= 48, `ran ${battles} battles`);
});
