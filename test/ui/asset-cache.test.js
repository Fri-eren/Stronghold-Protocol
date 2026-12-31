// Tests retained from the retired asset-import suite for APIs still used by settings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { siteCsp, SIM_WORKER_CSP } from '../../server/http/csp.js';
import {
  IMPORTED_ASSET_CACHE, IMPORTED_INDEX_URL,
  addImportedPaths, askPersistStorage, countImportedFiles, importSupport, listImportedPaths, pruneImportedPaths,
  storagePersisted,
} from '../../public/js/assetCache.js';

function memoryCache({ keysLimit = Infinity } = {}) {
  const store = new Map();
  const caches = {
    async open(name) {
      assert.equal(name, IMPORTED_ASSET_CACHE);
      return {
        async put(url, response) {
          store.set(String(url), {
            bytes: new Uint8Array(await response.arrayBuffer()),
            type: response.headers.get('content-type'),
          });
        },
        async match(url) {
          const hit = store.get(String(url));
          return hit ? new Response(hit.bytes.slice(), { headers: { 'content-type': hit.type || '' } }) : undefined;
        },
        async keys() {
          if (store.size > keysLimit) throw new DOMException("Failed to execute 'keys' on 'Cache': Operation too large.", 'AbortError');
          return [...store.keys()].map((url) => ({ url }));
        },
        async delete(url) { return store.delete(String(url)); },
      };
    },
    async keys() { return [IMPORTED_ASSET_CACHE]; },
    async delete() { store.clear(); return true; },
  };
  const assets = () => [...store.keys()].filter((url) => url !== IMPORTED_INDEX_URL);
  return { caches, store, assets };
}



test('site CSP keeps worker-src self and blob, and the sim worker policy does not gain the asset worker', () => {
  const csp = siteCsp(path.resolve('public'));
  const worker = csp.split(';').map((part) => part.trim()).find((part) => part.startsWith('worker-src '));
  const tokens = worker.slice('worker-src '.length).split(/\s+/);
  assert.ok(tokens.includes("'self'"));
  assert.ok(tokens.includes('blob:'));
  assert.equal(tokens.some((token) => token === '*' || token.startsWith('http:') || token.startsWith('https:')), false);
  assert.equal(SIM_WORKER_CSP.includes('worker-src'), false);
  assert.equal(SIM_WORKER_CSP.includes('/sw.js'), false);
  assert.equal(importSupport({ serviceWorker: {} }, false).reason, 'insecure');
  assert.equal(importSupport({}, true).ok, false);
});

test('the import index merges imports, seeds itself from the keys once, and never lists itself', async () => {
  const mem = memoryCache();
  const cache = await mem.caches.open(IMPORTED_ASSET_CACHE);
  await cache.put('/assets/~0123456789abcdef/old.png', new Response('old'));
  assert.deepEqual([...await listImportedPaths(mem.caches)], ['/assets/~0123456789abcdef/old.png'], 'no index: the keys');
  await addImportedPaths(cache, ['/assets/~1111111111111111/a.png', IMPORTED_INDEX_URL]);
  await addImportedPaths(cache, ['/fonts/~2222222222222222/b.woff2']);
  assert.deepEqual([...await listImportedPaths(mem.caches)].sort(), [
    '/assets/~0123456789abcdef/old.png', '/assets/~1111111111111111/a.png', '/fonts/~2222222222222222/b.woff2',
  ]);
  assert.equal(await countImportedFiles(mem.caches), 3);
  await cache.put(IMPORTED_INDEX_URL, new Response('not json'));
  assert.deepEqual([...await listImportedPaths(mem.caches)], ['/assets/~0123456789abcdef/old.png'], 'a broken index falls back to the keys (the one stored file)');
});

function indexLocks(t) {
  const pending = new Map();
  t.mock.getter(globalThis, 'navigator', () => ({ locks: {
    request(name, callback) {
      const next = (pending.get(name) || Promise.resolve()).then(callback);
      pending.set(name, next.catch(() => {}));
      return next;
    },
  } }));
}

test('overlapping imports keep both paths and pruning can remove both files', async (t) => {
  indexLocks(t);
  const mem = memoryCache();
  const cache = await mem.caches.open(IMPORTED_ASSET_CACHE);
  const a = '/assets/~1111111111111111/a.png', b = '/fonts/~2222222222222222/b.woff2';
  await cache.put(a, new Response('A'));
  await cache.put(b, new Response('B'));
  await cache.put(IMPORTED_INDEX_URL, Response.json([]));
  await Promise.all([addImportedPaths(cache, [a]), addImportedPaths(await mem.caches.open(IMPORTED_ASSET_CACHE), [b])]);
  assert.equal(await countImportedFiles(mem.caches), 2);
  assert.deepEqual([...await listImportedPaths(mem.caches)].sort(), [a, b]);
  assert.deepEqual(await pruneImportedPaths(new Set(), mem.caches), { removed: 2, removedFiles: 2, kept: 0 });
  assert.deepEqual(mem.assets(), []);
});

for (const order of ['add-first', 'prune-first']) {
  test(`overlapping import and prune preserve the completed update (${order})`, async (t) => {
    indexLocks(t);
    const mem = memoryCache();
    const cache = await mem.caches.open(IMPORTED_ASSET_CACHE);
    const a = '/assets/~1111111111111111/a.png', stale = '/assets/~0000000000000000/old.png';
    await cache.put(a, new Response('A'));
    await cache.put(stale, new Response('old'));
    await cache.put(IMPORTED_INDEX_URL, Response.json([stale]));
    const add = () => addImportedPaths(cache, [a]);
    const prune = () => pruneImportedPaths(new Set([a]), mem.caches);
    await Promise.all(order === 'add-first' ? [add(), prune()] : [prune(), add()]);
    assert.deepEqual([...await listImportedPaths(mem.caches)], [a]);
    assert.deepEqual(mem.assets(), [a]);
  });
}

test('a rejected index write releases the lock for the next import', async (t) => {
  indexLocks(t);
  const mem = memoryCache();
  const cache = await mem.caches.open(IMPORTED_ASSET_CACHE);
  const a = '/assets/~1111111111111111/a.png';
  await cache.put(IMPORTED_INDEX_URL, Response.json([]));
  const put = cache.put;
  cache.put = async () => { throw new Error('quota'); };
  await assert.rejects(addImportedPaths(cache, [a]), /quota/);
  cache.put = put;
  await addImportedPaths(cache, [a]);
  assert.deepEqual([...await listImportedPaths(mem.caches)], [a]);
});

test('without Web Locks the existing sequential import and prune APIs still work', async (t) => {
  t.mock.getter(globalThis, 'navigator', () => ({}));
  const mem = memoryCache();
  const cache = await mem.caches.open(IMPORTED_ASSET_CACHE);
  const a = '/assets/~1111111111111111/a.png';
  await cache.put(a, new Response('A'));
  await addImportedPaths(cache, [a]);
  assert.equal(await countImportedFiles(mem.caches), 1);
  await pruneImportedPaths(new Set(), mem.caches);
  assert.deepEqual(mem.assets(), []);
});

test('设置 → 素材存储 reads and asks through StorageManager, and answers null where the browser cannot say', async () => {
  assert.equal(await storagePersisted({}), null, 'no StorageManager: plain http to a LAN IP, or an old browser');
  assert.equal(await storagePersisted({ storage: { persisted: async () => true } }), true);
  assert.equal(await storagePersisted({ storage: { persisted: async () => false } }), false);
  assert.equal(await storagePersisted({ storage: { persisted: async () => { throw new Error('blocked'); } } }), null);
  assert.equal(await askPersistStorage({}), null);
  assert.equal(await askPersistStorage({ storage: { persist: async () => false } }), false, 'a refusal is false, not null');
  assert.equal(await askPersistStorage({ storage: { persist: async () => true } }), true);
});
