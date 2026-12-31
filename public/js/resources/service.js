// Adapted from xinhai-ai/Stronghold-Protocol (GPL-3.0-or-later).
// public/js/resources/service.js — the Service Worker side of the asset preload: answer a request from Cache Storage, or
// say "not mine" so the worker falls back to the network (docs/ASSETS.md「Preload」).
//
// Only /assets/**, /fonts/** and the extension-less /media/** audio route (site paths or CDN URLs) are ever answered, and
// only from caches this app wrote (`X-SP-Resource`): code, data, API responses, manifests and WebSocket traffic never
// pass through this module.

import { CACHE_PREFIX, EXTRAS_CACHE, SHARD_CACHE_NAMES, isResourcePath, mediaCandidates, rangeResponse } from './common.js';
import { resourceIdentity } from '../../../shared/resourcePaths.js';

/**
 * @param {Request} request
 * @param {{ caches?: any }} [opts]
 * @returns {Promise<Response|null>} a cached reply, or null when the request is not a cached resource
 */
export async function handleResourceRequest(request, { caches = globalThis.caches } = {}) {
  if (!caches || !request || request.method !== 'GET') return null;
  let url;
  try { url = new URL(request.url); } catch { return null; }
  if (!isResourcePath(url.pathname)) return null;
  const hit = await matchResource(url, caches);
  if (!hit) return null;
  const range = request.headers.get('Range');
  if (!range) return hit;
  try {
    return await rangeResponse(hit, range);
  } catch {
    return hit; // a range we cannot slice falls back to the whole file (a 200 is valid for any request)
  }
}

/**
 * The cache keys a request may be answered from. The preload stores the manifest's canonical site path (`/assets/x.png`),
 * while the game asks through the release URL (`/_v/<artTag>/assets/x.png`, or `?v=<hash>` on a CDN install), so both
 * forms must resolve to the same entry — otherwise the cache would never serve the art the game actually loads. The
 * extension-less `/media/bgm/act1` route (shared/media.js, `server/index.js serveMedia`) additionally resolves to the
 * `/assets/audio/….mp3` files the manifest lists.
 * @param {URL} url
 * @returns {string[]}
 */
function cacheKeys(url) {
  const keys = new Set();
  const add = (value) => {
    try {
      const href = new URL(value, url).href;
      keys.add(href);
      // An older copy may have been stored from an unescaped request (`[`/`]` are legal there).
      keys.add(href.replace(/%5B/gi, '[').replace(/%5D/gi, ']'));
    } catch { /* one impossible candidate less */ }
  };
  const identity = resourceIdentity(url.pathname);
  if (identity) add(identity);
  const candidates = mediaCandidates(url.pathname);
  // Media candidates may carry the release prefix (`/_v/<tag>/assets/audio/…`); the cache holds the canonical path.
  // The literal candidate/request URL stays as well: an older build may have stored that exact key.
  for (const path of candidates) { add(resourceIdentity(path) || path); add(path); }
  add(url.href);
  return [...keys];
}

/**
 * First cache entry for a request across every cache this app owns: the cards of the current preload first, then the
 * player's imported extras (skins/voices a restricted deployment no longer lists), then the caches of earlier builds.
 * The order matters: a server-authoritative card entry always wins over a side-loaded copy, and a stale entry left in an
 * older cache must never shadow the fresh file of a card.
 */
async function matchResource(url, caches) {
  const keys = cacheKeys(url);
  const rank = (name) => (SHARD_CACHE_NAMES.includes(name) ? 0 : name === EXTRAS_CACHE ? 1 : 2);
  const names = (await caches.keys()).filter((n) => n.startsWith(CACHE_PREFIX) || n === EXTRAS_CACHE);
  names.sort((a, b) => rank(a) - rank(b));
  for (const name of names) {
    const cache = await caches.open(name);
    for (const key of keys) {
      const res = await cache.match(key);
      if (res) return res;
    }
  }
  return null;
}
