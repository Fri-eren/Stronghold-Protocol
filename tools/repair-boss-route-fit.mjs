// tools/repair-boss-route-fit.mjs — the boss / Hidden Core wave routes, fitted onto this build's own boss fields.
//
// The boss fields of this remake are the maps' 6-row x 21-column arenas (shared/constants.js GEO.BOSS_RECT: rows 0..5,
// columns 0..20) — rowsByKind.boss of the third season, rows 0..5 of the earlier seasons' stage rows. A wave template is
// drawn on ONE of the arenas of its mode's stage pool, and the same routes play on every one of them (server/match/waves.js
// routeByMotion, docs/design/match.md). The official route data (level_act3autochess_h0[78]_*.bin for the third season,
// the official JSON level of the earlier ones) is authored on the LEVEL's own 6x17 map: several of its waypoints are a
// tile_road there but a fence / a forbidden tile on some maps' arena, so a ground escort cannot stand on them.
//
// What that costs in a real battle: 假想敌：胄's two parts (enemy_9014_acstma / enemy_9015_acstmb) SPAWN on (3,8) /
// (3,12) — walls on 5 of the 8 maps of the first two seasons and on 6 of the 10 maps of the third — so the hands of the
// Hidden Core stand inside a fence (they are anchored there by content/bosses.js kitBlade, so they never walk it off);
// every other ground escort that has to stand or wait on such a waypoint is handed the obstacle-free flow field by
// ai.js legField and walks at the wall instead of reaching the spot. The official route keeps its official coordinates in
// routeFit, so the deviation is reviewable and a re-import is caught.
//
// This tool rewrites ONLY the routes (never a stage, never a tile): for each boss / hidden template it takes the arena of
// every map the template can be drawn on, and moves each WALK waypoint that is not ground-passable on all of them onto
// the nearest tile that is — one that stays walkable AND connected (8-neighbour ground paths) to the route's previous
// and next waypoint on every one of those maps, so the fitted route is legal map by map while the official shape
// (entrance -> wait spot -> portal -> exit -> goal) is kept. The search minimises the total Manhattan displacement; ties
// break on the row, then the column, so the result is deterministic and idempotent.
//
//   node tools/repair-boss-route-fit.mjs            # rewrite the six versions' waves.json
//   node tools/repair-boss-route-fit.mjs --check    # compare only (exit 1 on drift)
//
// Provenance: every rewritten template gets `routeFit` = [{ kind, index, from, to }] — the official waypoint each route
// lost (`kind` = routes / extraRoutes, `index` = the route's array index) and the tile that replaces it — so a re-import
// that reverts the routes is caught both by --check and by test/content/boss-route-fit.test.js. tools/build-data.mjs calls
// the same fit at build time, so an offline rebuild reproduces the committed bytes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSIONS } from '../shared/versions.js';
import { stageForKind } from '../shared/stageVariant.js';
import { GEO } from '../shared/constants.js';

/** The engine's boss field (shared/constants.js GEO.BOSS_RECT). */
export const BOSS_FIELD = Object.freeze({ r0: GEO.BOSS_RECT.r0, r1: GEO.BOSS_RECT.r1, c0: GEO.BOSS_RECT.c0, c1: GEO.BOSS_RECT.c1 });
/** 8-neighbour ground connectivity: the engine walks diagonals unless a map forbids them (only E_NUM routes carry no motion). */
const NEIGHBOURS = Object.freeze([[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]]);

/** The tile glyph of one boss-field point on one arena, or null outside the field. */
export function fieldTile(board, pos) {
  if (!Array.isArray(pos) || pos.length !== 2 || !pos.every(Number.isInteger)) return null;
  const [r, c] = pos;
  if (r < BOSS_FIELD.r0 || r > BOSS_FIELD.r1 || c < BOSS_FIELD.c0 || c > BOSS_FIELD.c1) return null;
  const ch = board.rows[r] === undefined ? null : board.rows[r][c];
  return ch == null ? null : (board.tiles[ch] || null);
}

/** True when a ground unit can stand on pos on this arena. */
export const fieldWalkable = (board, pos) => {
  const tile = fieldTile(board, pos);
  return !!(tile && tile.groundPassable);
};

/**
 * The waypoint list of a WALK route in walking order: start, the steps' positions (checkpoints repeat them — resolveRoute
 * writes both), end. A route without steps walks its checkpoints in order.
 */
export function waypointsOf(route) {
  const out = [['start', route.start]];
  if (Array.isArray(route.steps) && route.steps.length) {
    let n = 0;
    for (const step of route.steps) if (step && step.p) out.push(['step' + n++, step.p]);
  } else {
    (route.checkpoints || []).forEach((pos, i) => out.push(['checkpoint' + i, pos]));
  }
  out.push(['end', route.end]);
  return out;
}

/** Breadth-first ground reachability on one arena (8-neighbour, ground-passable tiles only). */
function reachable(board, from, to) {
  if (!fieldWalkable(board, from) || !fieldWalkable(board, to)) return false;
  const key = (r, c) => r * 32 + c;
  const seen = new Set([key(from[0], from[1])]);
  const queue = [from];
  while (queue.length) {
    const [r, c] = queue.pop();
    if (r === to[0] && c === to[1]) return true;
    for (const [dr, dc] of NEIGHBOURS) {
      const nr = r + dr, nc = c + dc;
      if (seen.has(key(nr, nc)) || !fieldWalkable(board, [nr, nc])) continue;
      seen.add(key(nr, nc));
      queue.push([nr, nc]);
    }
  }
  return false;
}

/** Manhattan distance, the displacement a fit minimises. */
const manhattan = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

/**
 * The replacement of one blocked waypoint: the nearest tile that is walkable on every arena and connected to `prev` and
 * `next` on every one of them. Ties break on the row, then the column (deterministic; the official shape keeps its row
 * or column whenever it can).
 */
function candidatesFor(pos, boards) {
  const out = [];
  for (let r = BOSS_FIELD.r0; r <= BOSS_FIELD.r1; r++) {
    for (let c = BOSS_FIELD.c0; c <= BOSS_FIELD.c1; c++) {
      if (!boards.every((board) => fieldWalkable(board, [r, c]))) continue;
      out.push([[r, c], manhattan([r, c], pos)]);
    }
  }
  out.sort((a, b) => a[1] - b[1] || a[0][0] - b[0][0] || a[0][1] - b[0][1]);
  return out;
}

/**
 * Fit one route: map every position it walks (start, steps' positions, end) onto a legal tile.
 * Returns { route, changes } — route is a copy (unchanged when nothing was needed); changes lists the moved waypoints.
 * @param {object} route the engine's route record ({ motion, start, end, checkpoints, steps? })
 * @param {{id: string, rows: string[], tiles: object}[]} boards every arena the template can be drawn on
 */
export function fitRoute(route, boards) {
  if (!route || route.motion !== 'WALK' || !boards.length) return { route, changes: [] };
  const waypoints = waypointsOf(route);
  // a position repeated in the route (checkpoint and step, start and end) moves as one: key it by its coordinates
  const blocked = new Map();
  for (const [, pos] of waypoints) {
    if (!Array.isArray(pos)) continue;
    if (boards.every((board) => fieldWalkable(board, pos))) continue;
    if (!blocked.has(JSON.stringify(pos))) blocked.set(JSON.stringify(pos), candidatesFor(pos, boards));
  }
  if (!blocked.size) return { route, changes: [] };
  // search the cheapest combination that stays connected along the walking order on every arena
  const slots = waypoints.map(([, pos]) => (pos ? (blocked.get(JSON.stringify(pos)) || [[pos, 0]]) : [[null, 0]]));
  const pick = new Array(slots.length).fill(null);
  let best = null, bestCost = Infinity;
  const walk = (k, cost) => {
    if (cost >= bestCost) return;
    if (k === slots.length) { bestCost = cost; best = pick.slice(); return; }
    for (const [pos, distance] of slots[k]) {
      if (k > 0) {
        const prev = pick[k - 1];
        if (prev && pos && !boards.every((board) => reachable(board, prev, pos))) continue;
      }
      pick[k] = pos;
      walk(k + 1, cost + distance);
    }
  };
  walk(0, 0);
  if (!best || bestCost === Infinity) return { route, changes: [] };   // no legal fit: leave the official route, --check reports it
  const moved = new Map();
  waypoints.forEach(([, pos], k) => {
    if (!pos || !best[k] || JSON.stringify(pos) === JSON.stringify(best[k])) return;
    moved.set(JSON.stringify(pos), best[k]);
  });
  if (!moved.size) return { route, changes: [] };
  const mapPos = (pos) => (Array.isArray(pos) && moved.has(JSON.stringify(pos)) ? moved.get(JSON.stringify(pos)) : pos);
  const out = {
    ...route,
    start: mapPos(route.start),
    end: mapPos(route.end),
    checkpoints: (route.checkpoints || []).map(mapPos),
  };
  if (Array.isArray(route.steps)) out.steps = route.steps.map((step) => (step && step.p ? { ...step, p: mapPos(step.p) } : step));
  const changes = [...moved].map(([from, to]) => ({ from: JSON.parse(from), to: [...to] }));
  return { route: out, changes };
}

/**
 * Fit every route of one wave template. Returns { routes, extraRoutes, changes } with the same change list shape as
 * fitRoute, prefixed by the route it belongs to.
 */
export function fitTemplateRouteList(template, boards) {
  const changes = [];
  const run = (list, kind) => (list || []).map((route, index) => {
    const fitted = fitRoute(route, boards);
    for (const change of fitted.changes) changes.push({ kind, index, ...change });
    return fitted.route;
  });
  return { routes: run(template.routes, 'routes'), extraRoutes: run(template.extraRoutes, 'extraRoutes'), changes };
}

/** The arena of every map a template can be drawn on: the boss variant of every active map of the version. */
export function bossBoardsOf(stages) {
  return Object.entries(stages)
    .filter(([, stage]) => stage.active)
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([id, stage]) => ({ ...stageForKind(stage, 'boss'), id }));
}

/**
 * The given template's arena pool: the boss variant of every map of the modes that use the template (waves.js draws the
 * map per match, so every map a mode can draw the template on is a board the routes must be legal on).
 */
export function boardsForTemplate(template, config, boards) {
  const byId = new Map(boards.map((board) => [board.id, board]));
  const modes = [...new Set((template.usedBy || []).map((use) => use.modeId))].sort();
  const ids = [...new Set(modes.flatMap((modeId) => config.modes?.[modeId]?.stages || []))].sort();
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

/** Can this build's maps take the official routes of the template as they are? */
export function templateNeedsFit(template, boards) {
  return (template.routes || []).concat(template.extraRoutes || []).some((route) => {
    if (!route || route.motion !== 'WALK') return false;
    return waypointsOf(route).some(([, pos]) => Array.isArray(pos) && !boards.every((board) => fieldWalkable(board, pos)));
  });
}

/** The six data sets of this build: the default (`data/*.json`) and the five version dirs under `data/` (shared/versions.js). */
export const DATA_DIRS = Object.freeze(VERSIONS.map((version) => ({ id: version.id, dir: path.join('data', version.dir || '') })));

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Load one data dir's stages / waves / config. */
function load(dir) {
  const base = path.join(ROOT, dir);
  const read = (name) => JSON.parse(fs.readFileSync(path.join(base, name), 'utf8'));
  return { base, stages: read('stages.json'), waves: read('waves.json'), config: read('config.json') };
}

/**
 * The JSON writer a data file was written with: tools/build-data.mjs writes the compact one-line form, the third-season
 * repair tools the canonical 2-space + trailing newline form. A file that is neither is refused (a rewrite would reformat
 * every byte of it).
 */
function writerOf(text, value) {
  const forms = [
    (v) => JSON.stringify(v, null, 2) + '\n',
    (v) => JSON.stringify(v, null, 2),
    (v) => JSON.stringify(v),
    (v) => JSON.stringify(v) + '\n',
  ];
  const hit = forms.find((write) => write(value) === text);
  if (!hit) return null;
  return hit;
}

/** Every template of one data dir that the fit owns: the boss / Hidden Core fields (they are played on GEO.BOSS_RECT). */
const fitOwns = (template) => template && (template.kind === 'boss' || template.kind === 'hidden');

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(path.resolve(process.argv[1]))) {
  const check = process.argv.slice(2).includes('--check');
  const report = [];
  let failed = false;
  for (const { id: version, dir } of DATA_DIRS) {
    const file = path.join(ROOT, dir, 'waves.json');
    if (!fs.existsSync(file)) { report.push([version, 'skipped (no waves.json)']); continue; }
    const { stages, waves, config } = load(dir);
    const text = fs.readFileSync(file, 'utf8');
    const write = writerOf(text, waves);
    if (!write) throw new Error(file + ' is not in a known JSON layout; refusing to rewrite it');
    const boards = bossBoardsOf(stages);
    const fittedTemplates = [], unfitted = [], illegal = [], stale = [];
    for (const [id, template] of Object.entries(waves)) {
      if (!fitOwns(template)) continue;
      const pool = boardsForTemplate(template, config, boards);
      if (!pool.length) continue;
      const blocked = [];
      for (const [kind, list] of [['routes', template.routes || []], ['extraRoutes', template.extraRoutes || []]]) {
        list.forEach((route, index) => {
          if (!route || route.motion !== 'WALK') return;
          for (const [role, pos] of waypointsOf(route)) {
            if (!Array.isArray(pos)) continue;
            const walls = pool.filter((board) => !fieldWalkable(board, pos)).map((board) => board.id);
            if (walls.length) blocked.push({ kind, index, role, pos, walls });
          }
        });
      }
      if (!blocked.length) {
        for (const change of template.routeFit || []) {
          const route = (change.kind === 'routes' ? template.routes : template.extraRoutes)?.[change.index];
          if (!route) { stale.push(id + ' ' + change.kind + '[' + change.index + ']: route gone'); continue; }
          const positions = waypointsOf(route).map(([, pos]) => JSON.stringify(pos));
          if (!positions.includes(JSON.stringify(change.to)) || positions.includes(JSON.stringify(change.from))) {
            stale.push(id + ' ' + change.kind + '[' + change.index + '] ' + JSON.stringify(change.from) + ' -> ' + JSON.stringify(change.to));
          }
        }
        continue;
      }
      if (check) { illegal.push(id + ': ' + blocked.length + ' blocked waypoint(s)'); continue; }
      const fitted = fitTemplateRouteList(template, pool);
      if (!fitted.changes.length) { unfitted.push(id + ': ' + blocked.length + ' blocked waypoint(s), no legal fit'); continue; }
      template.routes = fitted.routes;
      template.extraRoutes = fitted.extraRoutes;
      template.routeFit = fitted.changes.map((change) => ({ kind: change.kind, index: change.index, from: change.from, to: change.to }));
      fittedTemplates.push(id + ': ' + fitted.changes.map((c) => c.kind + '[' + c.index + '] ' + JSON.stringify(c.from) + '->' + JSON.stringify(c.to)).join(' '));
    }
    if (unfitted.length) { failed = true; report.push([version, 'FAILED: no legal fit (' + unfitted.length + ')', ...unfitted]); }
    if (check) {
      if (illegal.length) { failed = true; report.push([version, 'drift: ' + illegal.length + ' template(s)', ...illegal]); }
      else report.push([version, 'ok: every boss / Hidden Core waypoint is walkable on all of its arenas']);
      if (stale.length) { failed = true; report.push([version, 'stale routeFit provenance', ...stale]); }
    } else if (fittedTemplates.length) {
      fs.writeFileSync(file, write(waves));
      report.push([version, 'rewrote ' + fittedTemplates.length + ' template(s)', ...fittedTemplates]);
    } else {
      report.push([version, stale.length ? 'up to date (stale provenance: ' + stale.join(', ') + ')' : 'up to date (no waypoint needed a fit)']);
    }
  }
  for (const [version, headline, ...lines] of report) {
    console.log(version + ': ' + headline);
    for (const line of lines) console.log('  ' + line);
  }
  if (failed) process.exitCode = 1;
}

