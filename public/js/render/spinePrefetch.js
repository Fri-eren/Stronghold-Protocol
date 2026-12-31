// 备战阶段的干员模型预热: the room state already names every operator on the board, so the spine bytes (skeleton,
// atlas and page textures) are pulled into the local art cache while the players are still adjusting their lineup —
// the first battle then draws 人物 from that cache instead of assembling them from a weak network, which is what turns
// a unit into an image-less card.
//
// Pure data in, URLs out (no Preact, no DOM): test/ui/spine-prefetch.test.js.
import { prefetchLocalArt } from '../localArt.js';
import { baseCharId } from '../spineManifest.js';

/** Unit-shaped fields a room/board row may use for its operator (data/chess.json ids). */
const ID_KEYS = ['id', 'charId', 'chessId', 'baseId', 'assetId', 'unitId'];
/** Containers worth walking (a room: players[*].board; a match: units/field). */
const WALK_KEYS = ['players', 'seats', 'board', 'units', 'lineup', 'field', 'slots', 'deck'];
/** Containers whose bare strings are operator ids. */
const ART_KEYS = new Set(['board', 'units', 'lineup', 'deck', 'field', 'slots']);

const isObj = (v) => v !== null && typeof v === 'object';

/**
 * Every operator id a room/board state names, defensively: the shapes differ between the lobby projection, the prep
 * board and a match snapshot, and an id that names nothing simply resolves to no spine entry.
 * @param {any} value
 * @param {{ max?: number }} [opts]
 * @returns {string[]}
 */
export function collectCharIds(value, { max = 40 } = {}) {
  const out = new Set();
  const walk = (node, depth, art) => {
    if (out.size >= max || depth > 5 || node == null) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        // inside a board/lineup a bare string is an operator id; elsewhere it may be a name
        if (art && typeof item === 'string' && item) out.add(item);
        else walk(item, depth + 1, art);
      }
      return;
    }
    if (!isObj(node)) return;
    for (const key of ID_KEYS) {
      const id = node[key];
      if (typeof id !== 'string' || !id) continue;
      // a bare `id` outside a board is a player/room id, not an operator's
      if (key === 'id' && !art) continue;
      out.add(id);
    }
    for (const key of WALK_KEYS) if (Object.hasOwn(node, key)) walk(node[key], depth + 1, ART_KEYS.has(key));
  };
  walk(value, 0, false);
  return [...out].slice(0, max);
}

/**
 * The skin choices the server broadcasts for a room / a match snapshot: `players[*].skins` is `{ [charId]: skinId }`
 * (public/js/ui/skins.js mirrors this browser's pick there). Other seats' choices are only ever used to warm their
 * models — a skin this install does not have falls back to the operator's default model in `spineEntry`.
 * @param {any} state
 * @returns {Record<string, string>}
 */
export function collectSkinChoices(state) {
  const out = {};
  const merge = (skins) => {
    if (!isObj(skins)) return;
    for (const [charId, skinId] of Object.entries(skins)) {
      if (typeof charId === 'string' && charId && typeof skinId === 'string' && skinId) out[charId] = skinId;
    }
  };
  const walk = (node, depth) => {
    if (depth > 4 || node == null) return;
    if (Array.isArray(node)) { for (const item of node) walk(item, depth + 1); return; }
    if (!isObj(node)) return;
    merge(node.skins);
    for (const key of ['players', 'seats', 'teams']) if (Object.hasOwn(node, key)) walk(node[key], depth + 1);
  };
  walk(state, 0);
  return out;
}

/**
 * Which skin to warm for each operator id on the board: this browser's own pick first, then the seat that owns the
 * unit (`players[*].skins`, keyed by operator id — the chess id and the operator id both resolve).
 * @param {string[]} ids
 * @param {{ local?: Record<string, string>, remote?: Record<string, string> }} [opts]
 * @returns {Record<string, string>}
 */
export function skinChoicesFor(ids, { local = {}, remote = {} } = {}) {
  const out = {};
  for (const id of ids) {
    const skin = local[id] || remote[id] || remote[baseCharId(id) || id];
    if (skin) out[id] = skin;
  }
  return out;
}

/**
 * The spine files one operator needs (default model, or the skin when `skins[id]` names one this install has).
 * @param {any} assets the store from public/js/assets.js (`spineEntry`)
 * @param {string} id
 * @param {string} [skin]
 * @returns {string[]}
 */
export function spineUrlsFor(assets, id, skin = null) {
  if (!assets || typeof assets.spineEntry !== 'function' || typeof id !== 'string' || !id) return [];
  let entry = null;
  try { entry = assets.spineEntry(id, skin ? { skin } : {}); } catch { return []; }
  if (!isObj(entry)) return [];
  const urls = [];
  for (const value of [entry.skel, entry.atlas, ...(Array.isArray(entry.textures) ? entry.textures : [])]) {
    if (typeof value === 'string' && value) urls.push(value);
  }
  return urls;
}

/** Ids already warmed in this page: a room re-render must not restart the same downloads. */
const warmed = new Set();

/**
 * Warm the local cache with the operators a prep state names. `signal` stops it when the room is left.
 * @param {string[]} ids
 * @param {{ assets?: any, skins?: Record<string, string>, signal?: AbortSignal, concurrency?: number }} [opts]
 * @returns {Promise<number>} files now in the cache
 */
export async function prefetchSpines(ids, { assets = null, skins = {}, signal = null, concurrency = 3 } = {}) {
  const urls = new Set();
  for (const id of ids) {
    // the choice is part of the key: picking another skin for an operator it already warmed must load that model too
    const key = `${id}|${skins[id] || ''}`;
    if (warmed.has(key)) continue;
    warmed.add(key);
    for (const url of spineUrlsFor(assets, id, skins[id])) urls.add(url);
  }
  if (!urls.size) return 0;
  return prefetchLocalArt([...urls], { concurrency, signal });
}

/** Test seam: forget which operators this page has warmed. */
export function resetSpineWarmForTests() { warmed.clear(); }
