// First-battle warm-up for the 3D board: the pack images and the little JSON tables `loadBoardPack` reads are
// prefetched into the local art cache (public/js/localArt.js) while the player is still in the lobby, so the first
// battle renders the official board from disk instead of waiting on the network for the atlas (and falling back to
// the 2D board when the link is weak).
import { PACK_IMAGES } from './load.js';
import { prefetchLocalArt } from '../../localArt.js';
import { resourceReady, resourceUrl } from '../../resourceUrl.js';

/** The manifest tables `loadBoardPack` fetches beside the images (see load.js). */
const PACK_TABLES = Object.freeze([
  ['map/autochess', 'materials'],
  ['map/fx', 'materials'],
  ['map/fx', 'prefab'],
  ['mesh/trap_110', 'materials'],
  ['mesh/trap_19', 'materials'],
]);

/**
 * Every same-origin URL the 3D board needs to come up (the atlas set and its tables). Empty when this host has no
 * local-client art at all — the 2D atlas board is then the normal board, not a fallback.
 * @param {any} assets the store from public/js/assets.js
 * @returns {Promise<string[]>}
 */
export async function boardPackUrls(assets) {
  if (!assets || typeof assets.local !== 'function' || typeof assets.localUrl !== 'function') return [];
  const manifest = await Promise.resolve(assets.local()).catch(() => null);
  if (!manifest) return [];
  const atlas = assets.localUrl(...PACK_IMAGES.D);
  if (typeof atlas !== 'string' || !atlas) return [];
  await resourceReady();
  const urls = new Set();
  const add = (value) => { if (typeof value === 'string' && value) urls.add(resourceUrl(encodeURI(value))); };
  for (const [group, name] of Object.values(PACK_IMAGES)) add(assets.localUrl(group, name));
  add(`${atlas.replace(/\/[^/]*$/, '')}/tiles.json`);
  for (const [group, name] of PACK_TABLES) add(assets.localUrl(group, name));
  return [...urls];
}

/**
 * Fill the local art cache with the board pack (a few MB) in the background. Never throws: a host without the art,
 * a private window without Cache Storage or a player who leaves all end the same way — nothing to warm.
 * @returns {Promise<number>} how many files are in the cache afterwards (0 when there is nothing to warm)
 */
export async function warmBoardArt(assets, { signal = null, concurrency = 3, onProgress = null } = {}) {
  try {
    const urls = await boardPackUrls(assets);
    if (!urls.length) return 0;
    return await prefetchLocalArt(urls, { concurrency, signal, onProgress });
  } catch {
    return 0;
  }
}
