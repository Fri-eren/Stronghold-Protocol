// Local-first art (地图 / 皮肤 / 干员立绘): the bytes of every art file this browser has already shown live in Cache
// Storage, and a cached copy is handed to the renderer as a blob: URL. A cached file never touches the network, so a
// weak or offline link cannot drop the board back to the 2D atlas or paint an operator as an image-less card — the
// renderer only falls back when neither the cache nor the network has the picture, which after one good load is never.
//
// Only same-origin /assets/ and /fonts/ URLs are handled: the CDN rewrites (SP_ASSETS_CDN) keep their own CORS path,
// and the query-less service-worker preload (public/resource-sw.js) remains the bulk/offline path. This module is the
// small safety net under it: no manifest, no worker, no extra round trip.

/** Cache Storage name. Bump the suffix to drop the local copies on the next visit. */
// v1 → v2（2026-10-31）：有玩家报告战斗里怪物没有模型、干员不还手（刷新即恢复），怀疑本地缓存里存进了
// 部署窗口期间的半截/错误响应；换一代缓存名让所有客户端丢掉旧副本重新取一次，旧缓存留着不读也不删。
export const LOCAL_ART_CACHE = 'sp-local-art-v2';
/** Only these trees are art; /data/, /js/, /vendor/ and /ws/ are never stored here. */
const ART_PATH = /^(?:\/_v\/[a-f0-9]{16})?\/(?:assets|fonts)\//;
/** A per-origin budget for this cache: art older than that is dropped first (see `trim`). */
export const LOCAL_ART_LIMIT_BYTES = 512 * 1024 * 1024;

/** The preload packs (public/js/resources/**, public/resource-sw.js) mark every response they serve from Cache
 *  Storage with this header: the bytes are already local, so this module must not keep a second copy. */
const PACK_MARKER = 'X-SP-Resource';
const fromPack = (response) => { try { return response?.headers?.get(PACK_MARKER) === '1'; } catch { return false; } };

const blobs = new Map();        // url → object URL handed out already
const remember = new Map();     // url → in-flight store
const failures = new Set();     // urls the network refused: don't retry them on every draw

/** Whether `url` is one this module may keep (same-origin art, no service-worker handoff, no query-only cache key). */
export function isLocalArtUrl(url, origin = globalThis.location?.origin || '') {
  let parsed;
  try { parsed = new URL(url, origin || 'http://localhost'); } catch { return false; }
  if (parsed.origin !== origin) return false;
  if (parsed.searchParams.has('sp')) return false;
  return ART_PATH.test(parsed.pathname);
}

function cacheApi(caches) { return caches && typeof caches.open === 'function' ? caches : null; }

/** One open per Cache Storage instance: `caches.open` per image would be a promise before every draw. */
const opened = new WeakMap();
function openCache(api) {
  let pending = opened.get(api);
  if (!pending) {
    pending = api.open(LOCAL_ART_CACHE).catch(() => null);
    opened.set(api, pending);
  }
  return pending;
}

/**
 * The blob: URL of a cached copy, or null. Object URLs are memoized per page: the renderer hands the same string to
 * The image element, three.js textures and the spine loaders all get the same string, so a map atlas is decoded
 * once.
 */
export async function localArtBlobUrl(url, { caches = globalThis.caches, createObjectURL = globalThis.URL?.createObjectURL } = {}) {
  const api = cacheApi(caches);
  if (!api || typeof createObjectURL !== 'function' || !isLocalArtUrl(url)) return null;
  const known = blobs.get(url);
  if (known) return known;
  try {
    const cache = await openCache(api);
    if (!cache) return null;
    const hit = await cache.match(url);
    if (!hit) return null;
    const objectUrl = createObjectURL(await hit.blob());
    blobs.set(url, objectUrl);
    return objectUrl;
  } catch {
    return null;
  }
}

/**
 * Store one art file for the next visit (same-origin only). Concurrent calls for one URL share a fetch; a failure is
 * remembered so a broken picture does not cost a request on every frame. Never throws: a full disk or a private
 * window must not break the game.
 */
export function rememberLocalArt(url, { caches = globalThis.caches, fetch: fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
  const api = cacheApi(caches);
  if (!api || typeof fetchImpl !== 'function' || !isLocalArtUrl(url) || failures.has(url)) return Promise.resolve(false);
  const running = remember.get(url);
  if (running) return running;
  const job = (async () => {
    try {
      const cache = await openCache(api);
      if (!cache) return false;
      if (await cache.match(url)) return true;
      const response = await fetchImpl(url, { credentials: 'same-origin', cache: 'default' });
      if (!response.ok) { failures.add(url); return false; }
      // a response the preload pack served is already local (and hash-verified): storing it again would double the
      // disk use for exactly the players who preloaded the most
      if (fromPack(response)) return true;
      await cache.put(url, response.clone());
      return true;
    } catch {
      failures.add(url);
      return false;
    } finally {
      remember.delete(url);
    }
  })();
  remember.set(url, job);
  return job;
}

/**
 * Cache-first bytes for the board/map loaders: a stored copy answers without a request; a network answer is stored
 * for the next visit. URLs this module does not keep (CDN, /data/, anything with \`sp\`) go straight to the network.
 */
export async function localArtFetch(url, init = {}, { caches = globalThis.caches, fetch: fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('no fetch');
  const api = cacheApi(caches);
  if (!api || !isLocalArtUrl(url)) return fetchImpl(url, init);
  const cache = await openCache(api);
  const hit = await cache?.match(url).catch(() => null);
  if (hit) return hit;
  const response = await fetchImpl(url, { credentials: 'same-origin', ...init });
  if (cache && response.ok && !fromPack(response)) void cache.put(url, response.clone()).catch(() => {});
  return response;
}

/**
 * Fill the cache in the background (idle prefetch of the board atlas and the operator spines). Bounded concurrency so a
 * preload never competes with the match's own requests; `signal` stops it when the player leaves.
 */
export async function prefetchLocalArt(urls, { concurrency = 4, signal = null, onProgress = null, caches = globalThis.caches, fetch: fetchImpl } = {}) {
  const list = [...new Set(urls)].filter((u) => isLocalArtUrl(u));
  let done = 0;
  const worker = async () => {
    while (list.length) {
      if (signal?.aborted) return;
      const url = list.shift();
      const ok = await rememberLocalArt(url, { caches, fetch: fetchImpl });
      done++;
      onProgress?.({ done, total: done + list.length, url, ok });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, list.length)) }, worker));
  return done;
}

/** Bytes and entry count of the local cache (设置 → 素材存储). */
export async function localArtStats({ caches = globalThis.caches } = {}) {
  const api = cacheApi(caches);
  if (!api) return { entries: 0, bytes: 0 };
  try {
    const cache = await api.open(LOCAL_ART_CACHE);
    let entries = 0, bytes = 0;
    for (const request of await cache.keys()) {
      const hit = await cache.match(request);
      entries++;
      bytes += Number(hit?.headers?.get('content-length')) || (await hit?.blob?.().then((b) => b.size).catch(() => 0)) || 0;
    }
    return { entries, bytes };
  } catch {
    return { entries: 0, bytes: 0 };
  }
}

/** Drop the local copies (设置 → 清理素材缓存). */
export async function clearLocalArt({ caches = globalThis.caches, revokeObjectURL = globalThis.URL?.revokeObjectURL } = {}) {
  for (const url of blobs.values()) { try { revokeObjectURL?.(url); } catch { /* already revoked */ } }
  blobs.clear();
  failures.clear();
  const api = cacheApi(caches);
  if (!api) return false;
  try { return await api.delete(LOCAL_ART_CACHE); } catch { return false; }
}

/** Test seam: forget the memoized object URLs (a page reload does this for real). */
export function resetLocalArtForTests() {
  blobs.clear();
  remember.clear();
  failures.clear();
}
