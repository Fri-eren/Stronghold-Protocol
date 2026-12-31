// public/js/render/spinePrefetch.js — the prep-phase warm-up of operator models (skeleton, atlas, page textures) into
// the local art cache, so the first battle draws 人物 from disk instead of assembling them from a weak network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectCharIds, collectSkinChoices, prefetchSpines, resetSpineWarmForTests, skinChoicesFor, spineUrlsFor } from '../../public/js/render/spinePrefetch.js';
import { resetLocalArtForTests } from '../../public/js/localArt.js';

const ORIGIN = 'https://game.example';
globalThis.location = { origin: ORIGIN, href: ORIGIN + '/' };

const fakeAssets = (entries) => ({
  spineEntry: (id, opts) => {
    const hit = entries[id];
    if (!hit) return null;
    return opts?.skin && hit.skins?.[opts.skin] ? hit.skins[opts.skin] : hit;
  },
});

const ENTRY = {
  skel: '/assets/char/ch_1_1/char_1_1.skel',
  atlas: '/assets/char/ch_1_1/char_1_1.atlas',
  textures: ['/assets/char/ch_1_1/char_1_1.png'],
};

test('collectCharIds walks a room projection, a prep board and a match snapshot', () => {
  const room = {
    players: [
      { id: 'p1', board: [{ id: 'char_1_1' }, { chessId: 'char_2_2' }, null] },
      { id: 'p2', units: [{ charId: 'char_3_3' }], field: [{ slot: 1, baseId: 'token_1' }] },
    ],
    seats: [{ lineup: ['char_4_4'] }],
  };
  const ids = collectCharIds(room);
  for (const id of ['char_1_1', 'char_2_2', 'char_3_3', 'char_4_4', 'token_1']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('p1'), 'a player id is not an art id');
  assert.ok(ids.length <= 40);
  assert.deepEqual(collectCharIds(null), []);
});

test('spineUrlsFor resolves the default model, and the skin when one is named', () => {
  const assets = fakeAssets({
    char_1_1: { ...ENTRY, skins: { 'char_1_1@skin_2': { skel: '/assets/char/ch_1_1/skin.skel', atlas: '/assets/char/ch_1_1/skin.atlas', textures: ['/assets/char/ch_1_1/skin.png'] } } },
  });
  assert.deepEqual(spineUrlsFor(assets, 'char_1_1'), [ENTRY.skel, ENTRY.atlas, ENTRY.textures[0]]);
  assert.deepEqual(spineUrlsFor(assets, 'char_1_1', 'char_1_1@skin_2'), [
    '/assets/char/ch_1_1/skin.skel', '/assets/char/ch_1_1/skin.atlas', '/assets/char/ch_1_1/skin.png',
  ]);
  assert.deepEqual(spineUrlsFor(assets, 'nobody'), []);
  assert.deepEqual(spineUrlsFor(null, 'char_1_1'), []);
});

test('prefetchSpines warms each operator once and stores its files', async () => {
  resetLocalArtForTests();
  resetSpineWarmForTests();
  const store = new Map();
  const caches = {
    async open() { return { async match(k) { return store.get(String(k)); }, async put(k, v) { store.set(String(k), v); } }; },
    async delete() { store.clear(); return true; },
    async keys() { return ['sp-local-art-v1']; },
  };
  globalThis.caches = caches;
  const fetched = [];
  globalThis.fetch = async (url) => { fetched.push(String(url)); return new Response('skel'); };
  try {
    const assets = fakeAssets({ char_1_1: ENTRY, char_2_2: ENTRY });
    const first = await prefetchSpines(['char_1_1', 'char_2_2'], { assets });
    assert.equal(first, 3, 'both operators share the same three URLs');
    const before = fetched.length;
    const second = await prefetchSpines(['char_1_1', 'char_2_2'], { assets });
    assert.equal(second, 0, 'a re-render warms nothing new');
    assert.equal(fetched.length, before);
  } finally {
    delete globalThis.caches;
    delete globalThis.fetch;
    resetLocalArtForTests();
    resetSpineWarmForTests();
  }
});
test('only the skin the player picked is warmed, and a new pick warms the new model', async () => {
  resetLocalArtForTests();
  resetSpineWarmForTests();
  const store = new Map();
  globalThis.caches = { async open() { return { async match(k) { return store.get(String(k)); }, async put(k, v) { store.set(String(k), v); } }; }, async delete() { store.clear(); return true; }, async keys() { return ['sp-local-art-v1']; } };
  const fetched = [];
  globalThis.fetch = async (url) => { fetched.push(String(url)); return new Response('x'); };
  try {
    const skin = { skel: '/assets/char/ch_1_1/s2.skel', atlas: '/assets/char/ch_1_1/s2.atlas', textures: ['/assets/char/ch_1_1/s2.png'] };
    const assets = fakeAssets({ char_1_1: { ...ENTRY, skins: { s2: skin } } });
    await prefetchSpines(['char_1_1'], { assets, skins: { char_1_1: 's2' } });
    assert.ok(fetched.some((u) => u.endsWith('/s2.skel')), 'the chosen outfit is downloaded');
    assert.ok(!fetched.some((u) => u.endsWith('/char_1_1.skel')), 'and the default model is not');
    fetched.length = 0;
    await prefetchSpines(['char_1_1'], { assets });
    assert.ok(fetched.some((u) => u.endsWith('/char_1_1.skel')), 'a different pick warms that model too');
  } finally {
    delete globalThis.caches;
    delete globalThis.fetch;
    resetLocalArtForTests();
    resetSpineWarmForTests();
  }
});
test('other seats pick skins in the room, and they only fill the units without a local pick', () => {
  const room = {
    players: [
      { id: 'p1', skins: { char_1_1: 'skin_a' } },
      { id: 'p2', skins: { char_2_2: 'skin_b' }, board: [{ id: 'char_2_2' }] },
      { id: 'p3', skins: null },
    ],
    seats: [{ skins: { char_3_3: 'skin_c' } }],
  };
  const remote = collectSkinChoices(room);
  assert.deepEqual(remote, { char_1_1: 'skin_a', char_2_2: 'skin_b', char_3_3: 'skin_c' });
  // 自己的选择优先；没有本地选择时用该座位玩家的选择（chessId 与 operator id 都能对上）
  const chosen = skinChoicesFor(['char_1_1', 'char_2_2', 'char_3_3_1', 'char_4_4'], { local: { char_1_1: 'mine' }, remote });
  assert.deepEqual(chosen, { char_1_1: 'mine', char_2_2: 'skin_b', char_3_3_1: 'skin_c' }, 'char_4_4 has no pick: default model');
  assert.deepEqual(collectSkinChoices(null), {});
});
