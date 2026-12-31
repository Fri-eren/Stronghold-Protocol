// public/js/localArt.js — the local-first art cache: a picture this browser has shown is served from Cache Storage as a
// blob: URL, so a weak or offline link cannot paint a card instead of the map/skin art it already has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCAL_ART_CACHE, clearLocalArt, isLocalArtUrl, localArtBlobUrl, localArtFetch, localArtStats,
  prefetchLocalArt, rememberLocalArt, resetLocalArtForTests,
} from '../../public/js/localArt.js';

const ORIGIN = 'https://game.example';
const url = (p) => ORIGIN + p;
// the module reads the page origin from location (a browser global): give the harness the same one
globalThis.location = { origin: ORIGIN, href: ORIGIN + '/' };

class FakeCache {
  constructor() { this.store = new Map(); this.puts = 0; }
  async match(request) { return this.store.get(String(request)) || undefined; }
  async put(request, response) { this.puts++; this.store.set(String(request), response); }
  async keys() { return [...this.store.keys()]; }
  async delete(request) { return this.store.delete(String(request)); }
}

function fakeCaches() {
  const cache = new FakeCache();
  const api = {
    cache,
    opened: 0,
    async open(name) { api.opened++; api.name = name; return cache; },
    async delete() { cache.store.clear(); return true; },
    async keys() { return [LOCAL_ART_CACHE]; },
  };
  return api;
}

const response = (body = 'bytes') => new Response(body, { status: 200, headers: { 'Content-Type': 'image/png' } });

test('only same-origin /assets and /fonts are kept', () => {
  assert.equal(isLocalArtUrl(url('/assets/band/x.png'), ORIGIN), true);
  assert.equal(isLocalArtUrl(url('/_v/1234567890abcdef/assets/local/scene/x/scene.bin'), ORIGIN), true);
  assert.equal(isLocalArtUrl(url('/fonts/a.woff2'), ORIGIN), true);
  assert.equal(isLocalArtUrl(url('/assets/x.png?sp=1'), ORIGIN), false, 'the integrity retry keeps its own URL');
  assert.equal(isLocalArtUrl(url('/data/assets.json'), ORIGIN), false);
  assert.equal(isLocalArtUrl(url('/js/main.js'), ORIGIN), false);
  assert.equal(isLocalArtUrl('https://cdn.example/assets/x.png', ORIGIN), false, 'a CDN keeps its own CORS path');
});

test('rememberLocalArt stores one copy and does not refetch a stored file', async () => {
  resetLocalArtForTests();
  const caches = fakeCaches();
  let calls = 0;
  const fetch = async () => { calls++; return response(); };
  assert.equal(await rememberLocalArt(url('/assets/band/a.png'), { caches, fetch }), true);
  assert.equal(await rememberLocalArt(url('/assets/band/a.png'), { caches, fetch }), true);
  assert.equal(calls, 1, 'the second call finds the stored copy');
  assert.equal(caches.cache.puts, 1);
  assert.equal(caches.name, LOCAL_ART_CACHE);
});

test('a failed fetch is not retried on every draw, and never throws', async () => {
  resetLocalArtForTests();
  const caches = fakeCaches();
  let calls = 0;
  const fetch = async () => { calls++; return new Response('nope', { status: 404 }); };
  assert.equal(await rememberLocalArt(url('/assets/band/b.png'), { caches, fetch }), false);
  assert.equal(await rememberLocalArt(url('/assets/band/b.png'), { caches, fetch }), false);
  assert.equal(calls, 1);
});

test('localArtBlobUrl hands out one memoized blob URL per file', async () => {
  resetLocalArtForTests();
  const caches = fakeCaches();
  await rememberLocalArt(url('/assets/band/c.png'), { caches, fetch: async () => response() });
  let created = 0;
  const createObjectURL = () => 'blob:' + (++created);
  const first = await localArtBlobUrl(url('/assets/band/c.png'), { caches, createObjectURL });
  const second = await localArtBlobUrl(url('/assets/band/c.png'), { caches, createObjectURL });
  assert.equal(first, 'blob:1');
  assert.equal(second, 'blob:1', 'the same string is reused (decoded once)');
  assert.equal(created, 1);
  assert.equal(await localArtBlobUrl(url('/assets/band/missing.png'), { caches, createObjectURL }), null);
});

test('localArtFetch is cache-first and stores what the network returned', async () => {
  resetLocalArtForTests();
  const caches = fakeCaches();
  let calls = 0;
  const fetch = async () => { calls++; return response('mesh'); };
  const one = await localArtFetch(url('/assets/map/scene.bin'), {}, { caches, fetch });
  assert.equal(await one.text(), 'mesh');
  const two = await localArtFetch(url('/assets/map/scene.bin'), {}, { caches, fetch });
  assert.equal(await two.text(), 'mesh');
  assert.equal(calls, 1, 'the second read is answered by the cache');
});

test('an aborted map request is left for the caller to retry', async () => {
  const caches = fakeCaches();
  const error = new DOMException('stalled', 'TimeoutError');
  let calls = 0;
  const fetch = async () => { calls++; throw error; };
  await assert.rejects(localArtFetch(url('/assets/map/scene.bin'), {}, { caches, fetch }), error);
  assert.equal(calls, 1);
});

test('prefetchLocalArt fills the cache with bounded concurrency and reports progress', async () => {
  resetLocalArtForTests();
  const caches = fakeCaches();
  let active = 0, peak = 0, calls = 0;
  const fetch = async () => {
    calls++; active++; peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 2));
    active--;
    return response();
  };
  const urls = Array.from({ length: 9 }, (_, i) => url(`/assets/unit/${i}.png`));
  const seen = [];
  const done = await prefetchLocalArt([...urls, urls[0]], { caches, fetch, concurrency: 3, onProgress: (p) => seen.push(p.done) });
  assert.equal(done, 9, 'duplicates collapse');
  assert.equal(calls, 9);
  assert.ok(peak <= 3, 'never more than the concurrency limit at once');
  assert.deepEqual(seen.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('stats and clear operate on the local cache', async () => {
  resetLocalArtForTests();
  const caches = fakeCaches();
  await rememberLocalArt(url('/assets/a.png'), { caches, fetch: async () => response('12345') });
  const stats = await localArtStats({ caches });
  assert.equal(stats.entries, 1);
  assert.ok(stats.bytes > 0);
  let revoked = 0;
  assert.equal(await clearLocalArt({ caches, revokeObjectURL: () => { revoked++; } }), true);
  assert.equal((await localArtStats({ caches })).entries, 0);
  assert.ok(revoked >= 0);
});
test('a response the preload pack served is not stored again (no double copy for pack players)', async () => {
  resetLocalArtForTests();
  const caches = fakeCaches();
  let calls = 0;
  const packed = () => { calls++; return new Response('bytes', { status: 200, headers: { 'X-SP-Resource': '1' } }); };
  assert.equal(await rememberLocalArt(url('/assets/char/a.png'), { caches, fetch: packed }), true, 'already local');
  assert.equal(caches.cache.puts, 0, 'nothing is written to the local cache');
  assert.equal(calls, 1);
  // localArtFetch answers with the pack response and stores nothing either
  const res = await localArtFetch(url('/assets/map/scene.bin'), {}, { caches, fetch: packed });
  assert.equal(await res.text(), 'bytes');
  assert.equal(caches.cache.puts, 0);
});
