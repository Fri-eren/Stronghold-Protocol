// tools/repair-third-boss-routes.mjs — the third-season boss / Hidden Core wave routes, put on the engine's boss field.
//
// The Final Assault / Hidden Core levels (level_act3autochess_h07_*.bin, level_act3autochess_h08_*.bin) are 6-row x
// 17-column FlatBuffers maps, while the engine plays the 13-row x 21-column field prefabs of stages.json
// (rowsByKind.boss = the client's <map>_sub_03 prefab). Board = level + [1, 2]: the prefab's blue doors (2,2) / (2,18)
// (tile_end), portal entrances (1,3) / (1,17) (tile_telin) and exits (2,10) / (5,10) (tile_telout) sit exactly one row
// and two columns from the level's own tiles on all ten maps (docs/research/third-maps.md).
//
// tools/import-third-bosses.mjs wrote the raw level coordinates and read the typed checkpoint table with the wrong
// mapping. The level's checkpoints are 0 MOVE, 1 WAIT_FOR_SECONDS, 5 DISAPPEAR, 6 APPEAR_AT_POS and 8 PATROL_MOVE —
// the same PATROL_MOVE sequences the earlier seasons' data carries (act1autochess_h08_02 route 1, imported from the
// official JSON level), the DISAPPEAR positions being the client's (0,0) / (-1,-2) sentinels — so the third season's
// escorts spawned on the level's high ground, walked rows 0-1 and leaked at (0,1) = tile_achand without ever entering a
// portal (report of 2026-11-17). This re-decodes the level files into the engine's route shape
// ({ motion, start, end, checkpoints, steps? }, the same shape tools/build-data.mjs resolveRoute writes) and rewrites
// only the act3 h07_* / h08_* templates' routes / extraRoutes, with routeSource / routeOffset provenance. It is
// idempotent; --check compares without writing and exits non-zero when the data and the official files disagree.
//
//   node tools/repair-third-boss-routes.mjs           # rewrite the template routes in waves.json
//   node tools/repair-third-boss-routes.mjs --check   # compare only (exit 1 on drift)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageForKind } from '../shared/stageVariant.js';
import { boardsForTemplate, fitTemplateRouteList } from './repair-boss-route-fit.mjs';

/** Level -> board offset: the 17-column, 6-row level map sits at (1,2) of the 21-column boss prefab (every map). */
export const BOSS_ROUTE_OFFSET = Object.freeze([1, 2]);
/** The templates this repair owns: the third season's Final Assault (h07) and Hidden Core (h08) levels. */
export const BOSS_ROUTE_TEMPLATE = /^act3autochess_h0[78]_/;
/** Level route motion enum: 0 WALK, 1 FLY, 2 E_NUM — the client's "no motion" placeholder of its unused routes. */
const MOTION = ['WALK', 'FLY', 'E_NUM'];
/**
 * Checkpoint type enum (the level's route table field 5 / checkpoint field 0). 5 and 6 were read as "patrol" and
 * "branch trigger" before, which dropped every portal crossing; 8 was read as a move leg, which invented waypoints.
 * 8 is PATROL_MOVE, one leg type of the same table as MOVE: the earlier seasons' data spells the same eight-leg
 * sequence out for act1autochess_h08_02 route 1 (official JSON import), the third season's binary has it as type 8, and
 * server/sim/content/bosses.js attaches its patrol loop only to a route whose steps carry t:'patrol'.
 * WAIT_FOR_SECONDS / DISAPPEAR carry no meaningful position (their own sentinels: (0,0) and (-1,-2)).
 */
const CHECKPOINTS = { 0: 'move', 1: 'wait', 5: 'disappear', 6: 'appear', 8: 'patrol' };

/** A FlatBuffers level file: the root table sits at 128, its route vectors are root fields 10 (routes) and 11 (extraRoutes). */
class LevelBytes {
  constructor(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 132) throw new Error('not a FlatBuffers level file');
    this.bytes = bytes;
    this.root = this.obj(128);
  }

  obj(p) { return p + this.bytes.readUInt32LE(p); }

  field(t, n) {
    const v = t - this.bytes.readInt32LE(t), k = 4 + n * 2;
    if (k >= this.bytes.readUInt16LE(v)) return 0;
    const o = this.bytes.readUInt16LE(v + k);
    return o ? t + o : 0;
  }

  int(t, n, d = 0) { const p = this.field(t, n); return p ? this.bytes.readInt32LE(p) : d; }

  float(t, n, d = 0) { const p = this.field(t, n); return p ? this.bytes.readFloatLE(p) : d; }

  ref(t, n) { const p = this.field(t, n); return p ? this.obj(p) : 0; }

  vector(t, n) {
    const v = this.ref(t, n);
    if (!v) return [];
    const count = this.bytes.readUInt32LE(v);
    // the client files are trusted only up to a sane count: a mis-read offset must fail here, not write garbage
    if (count > 10000 || v + 4 + count * 4 > this.bytes.length) throw new Error('invalid FlatBuffers vector');
    return Array.from({ length: count }, (_, i) => this.obj(v + 4 + i * 4));
  }
}

/** Round float32 noise away (the same 1e-6 policy as tools/build-data.mjs cleanNum). */
const cleanNum = (v) => (Number.isInteger(v) ? v : Math.round(v * 1e6) / 1e6);

/**
 * Decode one level's routes and extra routes into the engine's route shape, on the board:
 * { motion, start, end, checkpoints, steps? } — checkpoints are the movement legs' positions (move + patrol, the
 * shape tools/build-data.mjs writes), steps carries every leg in order (omitted when the route only walks).
 * DISAPPEAR / WAIT carry no position; the E_NUM placeholder routes keep their raw (0,0), the value the earlier
 * seasons' data has for the very same routes (act1autochess_h07_04's 12 unused extra routes), since they are not real
 * positions of the level.
 * @param {Buffer|Uint8Array} bytes one level_<id>.bin
 * @param {[number, number]} [offset] level -> board offset (default BOSS_ROUTE_OFFSET)
 */
export function decodeBossLevelRoutes(bytes, offset = BOSS_ROUTE_OFFSET) {
  const level = new LevelBytes(bytes);
  const rawPoint = (t) => {
    if (!t) throw new Error('missing route position');
    return [level.int(t, 0), level.int(t, 1)];
  };
  const route = (t) => {
    const motion = MOTION[level.int(t, 0)];
    if (!motion) throw new Error('unknown level route motion ' + level.int(t, 0));
    const placeholder = motion === 'E_NUM';
    const board = (pos) => (placeholder ? pos : [pos[0] + offset[0], pos[1] + offset[1]]);
    const start = board(rawPoint(level.ref(t, 1)));
    const end = board(rawPoint(level.ref(t, 2)));
    const checkpoints = [];
    const steps = [];
    let special = false;
    for (const c of level.vector(t, 5)) {
      const kind = CHECKPOINTS[level.int(c, 0)];
      const pos = kind === 'move' || kind === 'patrol' || kind === 'appear' ? board(rawPoint(level.ref(c, 2))) : null;
      switch (kind) {
        case 'move': checkpoints.push(pos); steps.push({ t: 'move', p: pos }); break;
        case 'patrol': special = true; checkpoints.push(pos); steps.push({ t: 'patrol', p: pos }); break;
        case 'wait': special = true; steps.push({ t: 'wait', s: cleanNum(level.float(c, 1)) }); break;
        case 'disappear': special = true; steps.push({ t: 'disappear' }); break;
        case 'appear': special = true; steps.push({ t: 'appear', p: pos }); break;
        default: throw new Error('unknown level checkpoint type ' + level.int(c, 0));
      }
    }
    if (placeholder && (start[0] !== 0 || start[1] !== 0 || end[0] !== 0 || end[1] !== 0 || steps.length)) {
      throw new Error('an E_NUM route that is not the (0,0) placeholder');
    }
    const out = { motion, start, end, checkpoints };
    if (special) out.steps = steps;
    return out;
  };
  return { routes: level.vector(level.root, 10).map(route), extraRoutes: level.vector(level.root, 11).map(route) };
}

/** The level file a template is decoded from. */
export const levelFileOf = (levels, id) => path.join(levels, 'level_' + id + '.bin');

/**
 * A template's decoded routes, with the provenance the earlier route repairs write (routeSource / routeOffset).
 * With `boards` (the boss variant of every map the template can be drawn on) the official waypoints this build's
 * prefabs cannot take are fitted onto legal tiles by tools/repair-boss-route-fit.mjs — the official level is authored on
 * the level's own 6x17 map, so a fence / forbidden tile of an arena can sit under a level tile_road. The fit is a pure
 * function of the decoded routes and the boards, so --check and a rewrite agree.
 */
export function repairBossTemplate(id, bytes, offset = BOSS_ROUTE_OFFSET, boards = null) {
  const decoded = decodeBossLevelRoutes(bytes, offset);
  const fitted = boards && boards.length ? fitTemplateRouteList(decoded, boards) : decoded;
  return {
    routes: fitted.routes, extraRoutes: fitted.extraRoutes,
    routeSource: 'official client level_' + id + '.bin', routeOffset: [...offset],
  };
}

/**
 * WALK waypoints the client level's own 6x17 map walks as a road, but that some maps' 21-column prefab walls off (a
 * fence / wall / forbidden tile).
 *
 * EMPTY since the 2026-12-10 route fit: tools/repair-boss-route-fit.mjs now moves each such waypoint onto the nearest
 * tile every map of the template's pool takes (and keeps the route connected there), instead of accepting the official
 * coordinate that half the prefabs wall off. The official coordinate stays recoverable: every rewritten template records
 * its moves in waves.json 'routeFit', and decodeBossLevelRoutes (the official decode, below) is unchanged — the fit is
 * applied on top of it by repairBossTemplate. A new gap in a re-import therefore fails --check here as well as
 * tools/repair-boss-route-fit.mjs --check.
 */
// 2026-12-10：路线改由 repair-boss-route-fit.mjs 拟合到本作自己的战场几何上，不再接受「官方路点在部分地图踩墙」；
// 表保留为空，validateBossRoutes 仍按它判定「未记录缺口即报错」，因此任何回归都会在 --check 里现形。
export const PREFAB_GAP_POINTS = Object.freeze([]);

/** A route may start on a portal exit / start gate and end on a portal entrance / the blue door. */
const START_GATES = new Set(['tile_telout', 'tile_start']);
const END_GATES = new Set(['tile_telin', 'tile_end']);
/** The engine's boss field: rows 0..5 x columns 0..20 (shared/constants.js GEO.BOSS_RECT). */
const FIELD = Object.freeze({ rows: 6, cols: 21 });
/**
 * 飞行路线允许越过的高台行数：官方 level_act3autochess_h07_01（以及第一期的同名关卡）的护航飞行路线会从上方的
 * 高台行 6 掠过（[6,10] → [6,17]），落地单位不会走那里；WALK 路线仍然必须全在 6×21 战场内。
 */
const FLY_EXTRA_ROWS = 1;

/** The tile of one boss-field point on a stage variant ({ id, rows, tiles }), or null outside the field. */
const fieldTile = (stage, pos, extraRows = 0) => {
  if (!Array.isArray(pos) || pos.length !== 2 || !pos.every(Number.isInteger)) return null;
  const [r, c] = pos;
  if (r < 0 || c < 0 || r >= FIELD.rows + extraRows || c >= FIELD.cols) return null;
  const ch = stage.rows[r] === undefined ? null : stage.rows[r][c];
  return ch == null ? null : (stage.tiles[ch] || null);
};

/**
 * The --check self-check of one template's routes against the engine's boss field (one entry per map's prefab):
 *  - every route position is a tile of the field (rows 0..5, columns 0..20; anything outside fails);
 *  - a WALK route's start is a portal exit / start gate, its end a portal entrance / blue door — on every map, since
 *    the match draws the map (a leader's own stand-still route may end on the tile it stands on);
 *  - every other WALK position (start, end and every checkpoint) is walkable on every map's prefab, except the
 *    documented PREFAB_GAP_POINTS; FLY routes are only range-checked and E_NUM routes are placeholders.
 * Returns { errors, gaps }: gaps are the documented prefab mismatches found (informational), errors fail --check.
 * @param {string} id template id
 * @param {{routes: object[], extraRoutes: object[]}} template decoded routes
 * @param {{id: string, rows: string[], tiles: object}[]} stages the boss variants of every map of the version
 */
export function validateBossRoutes(id, template, stages) {
  const errors = [], gaps = [], seen = new Set();
  const entryKey = (role, pos) => role + ':' + pos[0] + ',' + pos[1];
  for (const [kind, list] of [['routes', template.routes || []], ['extraRoutes', template.extraRoutes || []]]) {
    for (let i = 0; i < list.length; i++) {
      const route = list[i], where = kind + '[' + i + ']';
      if (!route || !Array.isArray(route.start) || !Array.isArray(route.end)) { errors.push(id + ' ' + where + ': no start / end'); continue; }
      const points = [['start', route.start], ['end', route.end]];
      for (const p of route.checkpoints || []) points.push(['checkpoint', p]);
      for (const [role, pos] of points) {
        const tiles = stages.map((stage) => fieldTile(stage, pos, route.motion === 'WALK' ? 0 : FLY_EXTRA_ROWS));
        if (tiles.some((t) => t === null)) { errors.push(id + ' ' + where + ' ' + role + ' ' + JSON.stringify(pos) + ': outside the boss field'); continue; }
        if (route.motion !== 'WALK') continue;   // FLY routes only need the range check
        const walls = stages.filter((stage, k) => !tiles[k].groundPassable).map((stage) => stage.id);
        const gates = role === 'start' ? START_GATES : role === 'end' ? END_GATES : null;
        const gate = gates !== null && tiles.every((t) => gates.has(t.tileKey));
        const leader = role === 'end' && route.start[0] === pos[0] && route.start[1] === pos[1];
        if (gate || leader || !walls.length) continue;
        const allow = PREFAB_GAP_POINTS.find((e) => e.id === id && e.role === role && e.pos[0] === pos[0] && e.pos[1] === pos[1]);
        if (!allow) {
          errors.push(id + ' ' + where + ' ' + role + ' ' + JSON.stringify(pos) + ': not walkable on ' + walls.length + '/' + stages.length + ' maps (' + walls.join(', ') + ')');
          continue;
        }
        seen.add(entryKey(role, pos));
        gaps.push({ id, role, pos, walkable: stages.length - walls.length, total: stages.length });
        if (walls.length >= stages.length) errors.push(id + ' ' + role + ' ' + JSON.stringify(pos) + ': not walkable on any map');
        else if (walls.slice().sort().join(',') !== allow.maps.slice().sort().join(',')) errors.push(id + ' ' + role + ' ' + JSON.stringify(pos) + ': prefab gap maps changed (now ' + walls.join(', ') + ')');
      }
    }
  }
  for (const e of PREFAB_GAP_POINTS) {
    if (e.id !== id) continue;
    if (!seen.has(entryKey(e.role, e.pos))) errors.push(id + ' ' + e.role + ' ' + JSON.stringify(e.pos) + ': stale prefab-gap entry (it walks on every map now)');
  }
  return { errors, gaps };
}

/** One documented prefab gap as a line: which official waypoint some maps' prefab walls off. */
const gapLine = (g) => '  documented prefab gap: ' + g.id + ' ' + g.role + ' ' + JSON.stringify(g.pos) + ': walkable on ' + g.walkable + '/' + g.total + ' maps';

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(path.resolve(process.argv[1]))) {
  const argv = process.argv.slice(2);
  const check = argv.includes('--check');
  const levels = path.resolve(argv.find((a) => !a.startsWith('--')) || fileURLToPath(new URL('../../gamedata/client/levels/', import.meta.url)));
  // Both third-season builds carry these templates: 上半 (V3_1) and 下半 (V3_1_1). Before 2026-12-10 only the former was
  // checked here, so the latter could drift from the official levels unnoticed (data/versions/*/README.md).
  for (const dirName of ['act3autochess-v3_1', 'act3autochess-v3_1_1']) {
    const dir = fileURLToPath(new URL('../data/versions/' + dirName + '/', import.meta.url));
    const file = path.join(dir, 'waves.json');
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    const waves = JSON.parse(text);
    // Every other byte of the file is kept: it is already the canonical JSON.stringify(…, null, 2) + newline output.
    if (JSON.stringify(waves, null, 2) + '\n' !== text) throw new Error(file + ' is not in the canonical 2-space JSON format; refusing to rewrite it');
    const config = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
    // The self-check's boards: the boss variant of every map of this build (the match draws the map per match).
    const stages = Object.entries(JSON.parse(fs.readFileSync(path.join(dir, 'stages.json'), 'utf8')))
      .filter(([, stage]) => stage.active)
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([id, stage]) => ({ ...stageForKind(stage, 'boss'), id }));
    const templates = [], stale = [], missing = [], invalid = [], gaps = [];
    for (const [id, wave] of Object.entries(waves)) {
      if (!BOSS_ROUTE_TEMPLATE.test(id)) continue;
      templates.push(id);
      const level = levelFileOf(levels, id);
      if (!fs.existsSync(level)) { missing.push(id); continue; }
      // decode the official level, then fit its waypoints onto the arenas of THIS template's map pool
      const fixed = repairBossTemplate(id, fs.readFileSync(level), BOSS_ROUTE_OFFSET, boardsForTemplate(wave, config, stages));
      const verdict = validateBossRoutes(id, fixed, stages);
      for (const e of verdict.errors) invalid.push(e);
      for (const g of verdict.gaps) if (!gaps.some((x) => x.id === g.id && x.role === g.role && JSON.stringify(x.pos) === JSON.stringify(g.pos))) gaps.push(g);
      const routesSame = sameJson(fixed.routes, wave.routes) && sameJson(fixed.extraRoutes, wave.extraRoutes);
      const metaSame = wave.routeSource === fixed.routeSource && sameJson(wave.routeOffset, fixed.routeOffset);
      if (!routesSame || !metaSame) stale.push(id);
      if (check || invalid.length) continue;
      wave.routes = fixed.routes;
      wave.extraRoutes = fixed.extraRoutes;
      wave.routeSource = fixed.routeSource;
      wave.routeOffset = fixed.routeOffset;
    }
    const label = 'third-season boss routes (' + dirName + ')';
    if (missing.length) {
      console.error(label + ': missing official level files for ' + missing.length + ' template(s): ' + missing.join(', '));
      process.exitCode = 1;
    } else if (invalid.length) {
      console.error(label + ': boss routes fail the field self-check (' + invalid.length + '):');
      for (const e of invalid) console.error('  x ' + e);
      process.exitCode = 1;
    } else if (check) {
      console.log(label + ': ' + templates.length + ' template(s) checked, ' + stale.length + ' differ from the official levels');
      if (stale.length) {
        console.log('  ' + stale.join('\n  '));
        process.exitCode = 1;
      }
      for (const g of gaps) console.log(gapLine(g));
    } else if (!stale.length) {
      console.log(label + ': ' + templates.length + ' template(s) already up to date');
    } else {
      fs.writeFileSync(file, JSON.stringify(waves, null, 2) + '\n');
      console.log(label + ': rewrote ' + stale.length + ' of ' + templates.length + ' template(s)');
      console.log('  ' + stale.join('\n  '));
      for (const g of gaps) console.log(gapLine(g));
    }
  }
}
