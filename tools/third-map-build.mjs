// tools/third-map-build.mjs — the third season's map records, decoded from the client level binaries.
//
// tools/build-third-maps.mjs owns the original decode (it writes data/versions/act3autochess-v3_1/). This module carries
// the very same decode as pure functions so that (a) tools/repair-third-new-maps.mjs can build the maps that shipped with
// the client but never entered the season's stage table (m07 / m08, added with V3_1_1) and (b) a test can prove the two
// agree byte for byte on the ten maps that are already in the data.
//
// The client ships one level file per arena: level_<map>.bin (the combined 36x55 layout) and level_<map>_sub_0[123].bin
// (the 普通 / 联防 / 首领 prefabs). The runtime board is 19 rows x 21 columns: the boss prefab's rows 0..6 stay as they
// are, the normal prefab lands at row +7 (columns 0..10) and the unite prefab at row +8 (columns 11..20), which is the
// composition docs/research/third-maps.md documents.
import fs from 'node:fs';
import path from 'node:path';
import { TERRAIN_BY_TILEKEY } from '../shared/terrain.js';

/** The engine board of a third-season map (rows x columns), the same [19, 21] every stage record declares. */
export const BOARD = Object.freeze({ rows: 19, cols: 21 });
/** Arena suffixes of the three fight kinds, in the order the client names them. */
export const ARENA_SUFFIX = Object.freeze({ normal: 'sub_01', unite: 'sub_02', boss: 'sub_03' });
/** The stage's own enemy preview pen rect (the client authors it beyond the deployment field of every map). */
export const ENEMY_PLACE_RECT = '((8,12),(12,18))';

/** One decoded client level file: its dimensions and a tile accessor. */
export function decodeLevel(levels, id) {
  const b = fs.readFileSync(path.join(levels, 'level_' + id + '.bin'));
  const field = (t, n) => {
    const v = t - b.readInt32LE(t), size = b.readUInt16LE(v);
    if (4 + n * 2 >= size) return 0;
    const o = b.readUInt16LE(v + 4 + n * 2);
    return o ? t + o : 0;
  };
  const obj = (p) => p + b.readUInt32LE(p);
  const num = (t, n) => (field(t, n) ? b.readInt32LE(field(t, n)) : 0);
  const str = (p) => { const t = obj(p), n = b.readUInt32LE(t); return b.toString('utf8', t + 4, t + 4 + n); };
  const root = 128 + b.readUInt32LE(128);
  const md = obj(field(root, 5));
  const dim = obj(field(md, 0));
  const rows = num(dim, 0), cols = num(dim, 1);
  const tv = obj(field(md, 1));
  if (rows < 1 || rows > 128 || cols < 1 || cols > 128 || b.readUInt32LE(tv) !== rows * cols) {
    throw new Error('Invalid native map dimensions ' + id);
  }
  const tiles = [];
  for (let i = 0; i < rows * cols; i++) {
    const t = obj(tv + 4 + i * 4);
    const key = str(field(t, 0));
    if (!key.startsWith('tile_')) throw new Error('Invalid native tile ' + id);
    const pass = num(t, 3), build = num(t, 2);
    // the tile's own blackboard (previewNotAlloed, isValidHand, …): the stage record's tiles carry it verbatim
    const bb = {};
    const bp = field(t, 5);
    if (bp) {
      const bv = obj(bp);
      for (let j = 0; j < b.readUInt32LE(bv); j++) {
        const entry = obj(bv + 4 + j * 4), vp = field(entry, 1);
        bb[str(field(entry, 0))] = vp ? Number(b.readFloatLE(vp).toFixed(6)) : 0;
      }
    }
    tiles.push({
      special: TERRAIN_BY_TILEKEY[key] || null,
      bb,
      tileKey: key,
      height: num(t, 1) ? 'HIGH' : 'LOW',
      buildable: ['NONE', 'MELEE', 'RANGED', 'ALL'][build] || 'NONE',
      passable: pass === 3 ? 'ALL' : pass === 2 ? 'FLY_ONLY' : pass === 1 ? 'GROUND_ONLY' : 'NONE',
      groundPassable: !!(pass & 1),
      flyPassable: !!(pass & 2),
    });
  }
  return { rows, cols, tiles, at: (r, c) => tiles[r * cols + c] };
}

/**
 * The boss prefab authors the enemy preview beyond the deployment field, in its own grid: the tiles below the 6-row
 * arena (tile_floor / tile_start) bound the preview rect and its glyph rows. Identical maths to build-third-maps.mjs.
 */
export function bossPreviewConfig(boss, glyph) {
  const cells = [];
  for (let r = 7; r < boss.rows; r++) {
    for (let c = 0; c < boss.cols; c++) {
      const { tileKey } = boss.at(r, c);
      if (tileKey === 'tile_floor' || tileKey === 'tile_start') cells.push([r, c]);
    }
  }
  if (!cells.length) throw new Error('Boss prefab has no preview tiles');
  const r0 = Math.min(...cells.map(([r]) => r)), r1 = Math.max(...cells.map(([r]) => r));
  const c0 = Math.min(...cells.map(([, c]) => c)), c1 = Math.max(...cells.map(([, c]) => c));
  const bossPreviewRows = [];
  for (let r = r0; r <= r1; r++) {
    let row = '';
    for (let c = c0; c <= c1; c++) row += glyph(boss.at(r, c));
    bossPreviewRows.push(row);
  }
  return { boss_enemy_place_rect: '((' + r0 + ',' + c0 + '),(' + r1 + ',' + c1 + '))', bossPreviewRows };
}

/**
 * One stage record of the third season: the three arenas laid onto the 19x21 board, the glyph legend of the tiles they
 * use, the boss arena, the scene ids and the enemy-preview config. `devices` / `mapChars` / `special` are left as the
 * caller's placeholders — tools/repair-third-devices.mjs owns them (it reads the same prefabs' predefines).
 * @param {{levels: string, id: string, name: string, weight: number, modes: string[]}} spec
 */
export function buildThirdStage({ levels, id, name, weight, modes }) {
  const parts = [1, 2, 3].map((v) => decodeLevel(levels, id + '_sub_0' + v));
  const main = decodeLevel(levels, id);
  const [normal, unite, boss] = parts;
  const legend = { '#': { tileKey: 'tile_forbidden', height: 'HIGH', buildable: 'NONE', passable: 'NONE', groundPassable: false, flyPassable: false } };
  const codes = new Map();
  const glyph = (t) => {
    const key = JSON.stringify(t);
    if (!codes.has(key)) { const c = String.fromCharCode(256 + codes.size); codes.set(key, c); legend[c] = t; }
    return codes.get(key);
  };
  const base = Array.from({ length: BOARD.rows }, () => Array(BOARD.cols).fill('#'));
  const put = (src, r, c, rr, cc) => {
    const t = src.at(r, c);
    if (t && rr >= 0 && rr < BOARD.rows && cc >= 0 && cc < BOARD.cols) base[rr][cc] = glyph(t);
  };
  for (let r = 0; r < 7; r++) for (let c = 0; c < BOARD.cols; c++) put(boss, r, c, r, c);
  for (let r = 0; r < normal.rows; r++) for (let c = 0; c < Math.min(11, normal.cols); c++) put(normal, r, c, r + 7, c);
  for (let r = 1; r < unite.rows; r++) for (let c = 11; c < BOARD.cols; c++) put(unite, r, c, r + 8, c);

  const bossGrid = base.map((r, i) => (i < 7 ? [...r] : Array(BOARD.cols).fill('#')));
  const uniteGrid = base.map((r) => [...r]);
  // Each prefab is a separate arena: do not retain another arena's gates in the active grid (the renderer also draws
  // gates beyond the camera area).
  for (let r = 0; r < 7; r++) { base[r].fill('#'); uniteGrid[r].fill('#'); }
  for (let r = 8; r < 14; r++) for (let c = 11; c < BOARD.cols; c++) base[r][c] = '#';
  for (let r = 1; r <= 5; r++) for (let c = 12; c <= 18; c++) put(normal, r, c, r + 7, c);
  const normalRows = base.map((r) => r.join(''));
  for (let r = 1; r < unite.rows; r++) {
    for (let c = 0; c < unite.cols; c++) {
      const t = unite.at(r, c);
      if (r + 8 < BOARD.rows) uniteGrid[r + 8][c] = glyph(t);
    }
  }
  for (let r = 14; r < BOARD.rows; r++) uniteGrid[r].fill('#');
  const sceneByKind = { normal: id + '_' + ARENA_SUFFIX.normal, unite: id + '_' + ARENA_SUFFIX.unite, boss: id + '_' + ARENA_SUFFIX.boss };
  return {
    id, name, weight, active: true, modes,
    size: [BOARD.rows, BOARD.cols],
    rows: normalRows,
    tiles: legend,
    rowsByKind: { normal: normalRows, unite: uniteGrid.map((r) => r.join('')), boss: bossGrid.map((r) => r.join('')) },
    sceneByKind,
    devices: [], mapChars: [], special: {}, runes: [], globalBuffs: [],
    options: { characterLimit: 8, moveMultiplier: 0.5 },
    sourceLayout: { rows: main.rows, cols: main.cols, variants: parts.map((p) => ({ rows: p.rows, cols: p.cols })) },
    config: { enemy_place_rect: ENEMY_PLACE_RECT, previewPlacement: 'right', ...bossPreviewConfig(boss, glyph) },
    partial: false,
  };
}
