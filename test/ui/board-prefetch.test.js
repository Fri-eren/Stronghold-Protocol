// public/js/render/board3d/prefetch.js — the lobby-time warm-up that puts the 3D board pack into the local art cache,
// so the first battle renders from disk instead of waiting on the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPackUrls, warmBoardArt } from '../../public/js/render/board3d/prefetch.js';
import { PACK_IMAGES } from '../../public/js/render/board3d/load.js';
import { resetLocalArtForTests } from '../../public/js/localArt.js';

const ORIGIN = 'https://game.example';
globalThis.location = { origin: ORIGIN, href: ORIGIN + '/' };

/** The asset store shape loadBoardPack uses: manifest + localUrl(group, name). */
const fakeAssets = (manifest = { files: [] }) => ({
  local: async () => manifest,
  localUrl: (group, name) => `/assets/${group}/${name}.png`,
});

test('boardPackUrls lists the atlas set, the tiles table and the manifest tables', async () => {
  const urls = await boardPackUrls(fakeAssets());
  assert.equal(urls.length, Object.keys(PACK_IMAGES).length + 1 + 5, 'atlas images, tiles.json and five tables');
  assert.ok(urls.includes('/assets/map/autochess/TX_autochessi_D.png'));
  assert.ok(urls.includes('/assets/map/autochess/tiles.json'));
  assert.ok(urls.includes('/assets/map/fx/prefab.png'));
  assert.equal(new Set(urls).size, urls.length, 'no duplicates');
});

test('a host without the local art manifest warms nothing (the 2D board is the normal board there)', async () => {
  assert.deepEqual(await boardPackUrls(null), []);
  assert.deepEqual(await boardPackUrls({ local: async () => null, localUrl: () => null }), []);
  assert.deepEqual(await boardPackUrls({ local: async () => { throw new Error('offline'); }, localUrl: () => '/x' }), []);
  assert.equal(await warmBoardArt({ local: async () => null, localUrl: () => null }), 0);
});

test('warmBoardArt stores the pack through the local art cache', async () => {
  resetLocalArtForTests();
  const store = new Map();
  const caches = {
    async open() { return { async match(k) { return store.get(String(k)); }, async put(k, v) { store.set(String(k), v); } }; },
    async delete() { store.clear(); return true; },
    async keys() { return ['sp-local-art-v1']; },
  };
  globalThis.caches = caches;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('png'); };
  globalThis.__spArtVersion = '1234567890abcdef';
  try {
    const done = await warmBoardArt(fakeAssets(), { concurrency: 2 });
    assert.equal(done, Object.keys(PACK_IMAGES).length + 1 + 5);
    assert.equal(calls, done);
    assert.equal(store.size, done, 'every board file is in Cache Storage');
    assert.ok(store.has('/_v/1234567890abcdef/assets/map/autochess/tiles.json'));
  } finally {
    delete globalThis.__spArtVersion;
    delete globalThis.caches;
    delete globalThis.fetch;
    resetLocalArtForTests();
  }
});
