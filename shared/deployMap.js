// shared/deployMap.js — the deploy map of a player's board (DESIGN §3), derived once for the server and the browser.
//
// WHY IT IS SHARED: the server decides where a piece may stand (server/match/board.js canPlace → PlayerState.move,
// g.move, the bots, the audit), and the browser previews that decision while a piece is dragged
// (public/js/ui/gameLogic/placement.js, tileAllows/deploySets/canPlace). Both used to carry their own copy of the
// derivation — a hand-copied mirror that only a regression test (test/ui/uiFixes.test.js) kept honest. A rule change in
// one copy without the other lets the client accept a drop the server refuses (or refuses one it would accept). The
// derivation is pure data → Map, so it lives here, in the code both sides already load (/shared/ is served to the page).
//
// The rule: for every tile of the own board region (rows 9–12, cols 2–10) the legality class comes from the stage
// legend (data/stages.json `tiles[glyph]`: height + buildable) and the stage's devices:
//   'melee'  — LOW tile with buildable ALL/MELEE, or a 深水区 under an active 特制水上平台 (waterPlatform): any unit.
//   'ranged' — HIGH tile with buildable ALL/RANGED, or a LOW tile with buildable RANGED, or a tile under an active
//              platform (射击台): ranged only (and melee chess widened by shared/highGround.js, positionClass).
//   (absent) — not deployable (NONE, forbidden, road lanes, crates/mounds, the 深水区 itself).
// Per-player overrides (terrain 机变 cards, content): `deviceOverrides { alias: active }` toggles stage devices,
// `tileOverrides { 'r,c': 'melee'|'ranged'|'none' }` forces a class. For the unmodified stage the result equals
// data/stages.json `deployTiles.normal` (test/match/board.test.js).
//
// Deploy field (user playtest #5 item 7): in the prep of a boss round (最终攻势 / 隐秘核心) a player deploys on ITS half
// of the boss field (research 09 §1.2, official ConvertChessPositionInfoToBossMap / player_map_ud_offset 7 /
// player_map_lr_boundary_col 10), so legality reads the tiles and devices THERE: 'bossL' → board (r, c) is stage tile
// (r − 7, c); 'bossR' (the second player of a pair, mirrored) → (r − 7, 20 − c); 'normal' → (r, c). Board coordinates
// stay the same everywhere (the server's board, g.move, the sim input); only the tile read changes.

import { GEO } from './constants.js';
import { stageForKind } from './stageVariant.js';

/** The own deployable board region (rows 9–12, cols 2–10). */
export const FIELD = GEO.FIELD;
export const tileKey = (r, c) => `${r},${c}`;
/**
 * 'r,c' → [r, c]. A slice instead of split().map(): this runs for every board tile of every view build, effect
 * dispatch and bot decision, and the array-of-strings plus the map callback dominated those profiles.
 * A key without a comma keeps the old answer ([row] → [row, undefined]).
 */
export const parseKey = (k) => {
  const s = typeof k === 'string' ? k : String(k);
  const i = s.indexOf(',');
  if (i < 0) return [Number(s), undefined];
  return [Number(s.slice(0, i)), Number(s.slice(i + 1))];
};
export const inField = (r, c) => Number.isInteger(r) && Number.isInteger(c) && r >= FIELD.r0 && r <= FIELD.r1 && c >= FIELD.c0 && c <= FIELD.c1;

/** Deploy fields: the own normal board, or the player's half of the boss field (left / mirrored right). */
export const DEPLOY_FIELDS = Object.freeze(['normal', 'bossL', 'bossR']);
/**
 * How many rows a board row lies below its boss-field row: board row = boss-field row + 7 (official
 * player_map_ud_offset 7; the sim's BOSS_ROW_OFFSET is −7). Note the sign of the render side:
 * render/prepfield.js BOSS_ROW_SHIFT is −7 (board → display row), the opposite direction.
 */
export const BOARD_ROWS_ABOVE_BOSS = 7;
/** Mirror column of the right boss half: board col c ↔ field col 20 − c (sim Battle.mapTile). */
export const BOSS_MIRROR_COL = GEO.COLS - 1;

const OBSTACLE_ROLES = new Set(['crate', 'mound']);
const PLATFORM_ROLES = new Set(['platform']);
/** 特制水上平台 (act1 m05, weight 0 this season): its tile takes any unit. */
const WATER_PLATFORM_ROLES = new Set(['waterPlatform']);
const fieldOf = (f) => (DEPLOY_FIELDS.includes(f) ? f : 'normal');

export function deployDeviceActive(device, overrides) {
  if (device.alias != null && overrides && Object.hasOwn(overrides, device.alias)) return !!overrides[device.alias];
  return typeof device.active === 'boolean' ? device.active : !device.hidden;
}

/** The stage tile [row, col] a board tile (r, c) stands on in deploy field `field`. */
export function fieldTile(field, r, c) {
  const f = fieldOf(field);
  if (f === 'normal') return [r, c];
  return [r - BOARD_ROWS_ABOVE_BOSS, f === 'bossR' ? BOSS_MIRROR_COL - c : c];
}

/** Inverse of fieldTile: the board tile of stage tile (r, c) in deploy field `field`. */
export function boardTileOf(field, r, c) {
  const f = fieldOf(field);
  if (f === 'normal') return [r, c];
  return [r + BOARD_ROWS_ABOVE_BOSS, f === 'bossR' ? BOSS_MIRROR_COL - c : c];
}

/**
 * The deploy map of a stage on one deploy field (the server's rule and the client's preview).
 * @param {object|null} stage data/stages.json entry
 * @param {{ deviceOverrides?: Record<string, boolean>, tileOverrides?: Record<string, string>,
 *   field?: 'normal'|'bossL'|'bossR' }} [opts]
 * @returns {Map<string, 'melee'|'ranged'>} keyed by BOARD tile 'r,c' (rows 9–12, cols 2–10)
 */
export function buildDeployMap(stage, { deviceOverrides = {}, tileOverrides = {}, field = 'normal' } = {}) {
  // 第三期 maps author one battlefield per phase (rowsByKind / sceneByKind); read the variant the field belongs to.
  stage = stageForKind(stage, field === 'bossL' || field === 'bossR' ? 'boss' : 'normal');
  /** @type {Map<string, 'melee'|'ranged'>} */
  const map = new Map();
  const rows = stage && Array.isArray(stage.rows) ? stage.rows : null;
  const legend = stage && stage.tiles && typeof stage.tiles === 'object' ? stage.tiles : {};
  for (let r = FIELD.r0; r <= FIELD.r1; r++) {
    for (let c = FIELD.c0; c <= FIELD.c1; c++) {
      const [sr, sc] = fieldTile(field, r, c);
      const line = rows && typeof rows[sr] === 'string' ? rows[sr] : null;
      /** @type {'melee'|'ranged'|null} */
      let cls = null;
      if (line) {
        const g = line[sc];
        const t = g != null && Object.hasOwn(legend, g) ? legend[g] : null;
        if (t) {
          const b = t.buildable;
          if (t.height === 'LOW' && (b === 'ALL' || b === 'MELEE')) cls = 'melee';
          else if ((t.height === 'HIGH' && (b === 'ALL' || b === 'RANGED')) || (t.height === 'LOW' && b === 'RANGED')) cls = 'ranged';
        }
      } else if (!stage) {
        // no stage data at all: an open board (tests / degraded data) — everything melee-deployable except col 9
        cls = c === 9 ? null : 'melee';
      }
      if (cls) map.set(tileKey(r, c), cls);
    }
  }
  const devices = stage && Array.isArray(stage.devices) ? stage.devices : [];
  for (const d of devices) {
    if (!d || !Array.isArray(d.pos)) continue;
    const [r, c] = boardTileOf(field, d.pos[0], d.pos[1]);
    if (!inField(r, c)) continue;
    if (!deployDeviceActive(d, deviceOverrides)) continue;
    const k = tileKey(r, c);
    if (OBSTACLE_ROLES.has(d.role)) map.delete(k);
    else if (PLATFORM_ROLES.has(d.role)) map.set(k, 'ranged');
    else if (WATER_PLATFORM_ROLES.has(d.role)) map.set(k, 'melee');
  }
  for (const [k, v] of Object.entries(tileOverrides || {})) {
    const [r, c] = parseKey(k);
    if (!inField(r, c)) continue;
    if (v === 'melee' || v === 'ranged') map.set(tileKey(r, c), v);
    else if (v === 'none') map.delete(tileKey(r, c));
  }
  return map;
}
