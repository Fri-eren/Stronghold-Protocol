import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { getUITheme, UI_THEME_KEY } from '../public/js/ui/uiThemes.js';
import { uiUrl } from '../public/js/ui/assetUrls.js';
import { handleUIThemeRequest } from '../public/js/resources/uiThemeWorker.js';
import { groupOfPath } from '../public/js/ui/themes/ursus/acUrsusHud.js';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const code = fs.readFileSync(new URL('../public/js/uiThemePreload.js', import.meta.url), 'utf8');

test('terminal uses the initial pack by default and migrates older web selections', () => {
  const oldDocument = globalThis.document, oldStorage = globalThis.localStorage;
  let value = null;
  globalThis.document = {};
  globalThis.localStorage = { getItem: key => key === UI_THEME_KEY ? value : null };
  try {
    assert.equal(getUITheme(), 'initial');
    value = 'initial'; assert.equal(getUITheme(), 'initial');
    assert.match(uiUrl(null, 'ally/btn_invite'), /\/theme-library\/sprites\/outer\/btn_invite\.png$/);
    value = 'closure'; assert.equal(getUITheme(), 'closure');
    assert.match(uiUrl(null, 'ally/btn_invite'), /\/img\/official\/hub\/ac\/ally\/btn_invite\.png$/);
    value = 'web'; assert.equal(getUITheme(), 'initial');
    value = 'ursus'; assert.equal(getUITheme(), 'ursus');
    value = 'unknown'; assert.equal(getUITheme(), 'initial');
    globalThis.document.documentElement = { dataset: { uiTheme: 'initial' } };
    value = 'closure'; assert.equal(getUITheme(), 'initial', 'a switch in another tab cannot restyle a running match');
  } finally {
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
    if (oldStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = oldStorage;
  }
});

function preloader({ corrupt = false, translate } = {}) {
  const a = Buffer.from('first image'), b = Buffer.from('second image'), body = Buffer.concat([a, b]);
  let requests = 0;
  const context = vm.createContext({ window: { __spThemeDigest: async bytes => hash(bytes) }, Response, Headers, Uint8Array,
    Map, Set, Array, Promise, AbortController, AbortSignal, DOMException, performance, setTimeout, clearTimeout,
    fetch: async () => { requests++; return new Response(corrupt ? Buffer.from('corrupt') : body); } });
  vm.runInContext(code, context);
  const files = [a,b].map((bytes,i)=>({ url:`https://game.test/art/${i}.png`,size:bytes.length,sha256:hash(bytes),mime:'image/png',group:'initial' }));
  const manifest = { profiles:{initial:{groups:['initial']}},files,parts:[{url:'https://game.test/art/part.bin',group:'initial',size:body.length,sha256:hash(body),items:[0,1]}] };
  return { loader:context.window.__spCreateThemePreloader(manifest, translate),requests:()=>requests };
}

test('LAN HTTP fallback still verifies every file and reuses the verified in-memory cache', async () => {
  const h = preloader(), progress = [];
  await h.loader.prepare('initial', (done,total,p)=>progress.push({done,total,p}));
  assert.equal(h.requests(),1);
  assert.equal(progress.at(-1).done,2);
  assert.equal(progress.at(-1).p.loaded,progress.at(-1).p.total);
  await h.loader.prepare('initial');
  assert.equal(h.requests(),1,'verified files require no second download');
});

test('theme download progress keeps Chinese defaults and accepts a live locale translator', () => {
  const checking = { phase: 'checking' };
  assert.equal(preloader().loader.formatProgress(2, 8, checking), '正在检查已有资源 2/8');
  const translate = (msgid, { done, total }) => {
    assert.equal(msgid, '正在检查已有资源 {done}/{total}');
    return 'Checking ' + done + '/' + total;
  };
  assert.equal(preloader({ translate }).loader.formatProgress(2, 8, checking), 'Checking 2/8');
});

test('corrupt packs and cancelled downloads cannot report successful preparation', async () => {
  await assert.rejects(preloader({corrupt:true}).loader.prepare('initial'), /资源下载|校验|长度/);
  const h = preloader(),controller = new AbortController();controller.abort();
  await assert.rejects(h.loader.prepare('initial',()=>{},{signal:controller.signal}), {name:'AbortError'});
  assert.equal(h.requests(),0);
  await h.loader.prepare('initial');
  assert.equal(h.requests(),1,'an aborted operation can be resumed');
});

test('a verified pack is not walked again: a later entry reads its record and a sample, not every file', async () => {
  // 200 files, so the walk the record replaces is unmistakable (it is 2178 files in the shipped closure profile).
  const files = Array.from({ length: 200 }, (_, i) => {
    const bytes = Buffer.from(`image ${i}`);
    return { bytes, url: `https://game.test/art/${i}.png`, size: bytes.length, sha256: hash(bytes), mime: 'image/png', group: 'initial' };
  });
  const body = Buffer.concat(files.map((f) => f.bytes));
  const store = new Map();
  let lookups = 0;
  const caches = { open: async () => ({
    async match(url) { lookups++; return store.get(url); },
    async put(url, response) { store.set(url, response); },
  }) };
  const context = vm.createContext({ window: { __spThemeDigest: async bytes => hash(bytes) }, Response, Headers, Uint8Array,
    Map, Set, Array, Promise, AbortController, AbortSignal, DOMException, performance, setTimeout, clearTimeout, caches,
    fetch: async () => new Response(body) });
  vm.runInContext(code, context);
  const manifest = { version: 'test-1', profiles: { initial: { groups: ['initial'] } }, files,
    parts: [{ url: 'https://game.test/art/part.bin', group: 'initial', size: body.length, sha256: hash(body), items: files.map((_, i) => i) }] };
  const loader = context.window.__spCreateThemePreloader(manifest);

  await loader.prepare('initial');
  assert.ok(lookups >= files.length, 'a first entry checks every file');
  assert.ok(store.has('/__sp-theme-verified__/initial'), 'the finished verification is recorded');

  lookups = 0;
  await loader.prepare('initial');
  assert.ok(lookups <= 40, `a later entry re-reads a sample, not the pack (it looked up ${lookups})`);
  assert.equal((await store.get('https://game.test/art/199.png')).headers.get('X-SP-UI-SHA256'), files[199].sha256);
});

test('theme worker handles verified audio ranges and leaves game/API requests alone', async () => {
  const oldSelf=globalThis.self,oldCaches=globalThis.caches;
  globalThis.self={location:{origin:'https://game.test'}};
  globalThis.caches={open:async()=>({match:async()=>new Response('0123456789',{headers:{'X-SP-UI-SHA256':'verified','Content-Type':'audio/wav'}})})};
  try {
    let promise;
    assert.equal(handleUIThemeRequest({request:new Request('https://game.test/data/config.json'),respondWith:p=>{promise=p;}}),false);
    assert.equal(promise,undefined);
    assert.equal(handleUIThemeRequest({request:new Request('https://game.test/assets/ui-share-20261112/audio/a.wav',{headers:{Range:'bytes=2-5'}}),respondWith:p=>{promise=p;}}),true);
    const response=await promise;
    assert.equal(response.status,206);assert.equal(response.headers.get('Content-Range'),'bytes 2-5/10');assert.equal(await response.text(),'2345');
  } finally {
    if(oldSelf===undefined)delete globalThis.self;else globalThis.self=oldSelf;
    if(oldCaches===undefined)delete globalThis.caches;else globalThis.caches=oldCaches;
  }
});


test('the Ursus profile keeps its in-match scene stylesheets', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../public/ui-themes/20261113/manifest.json', import.meta.url), 'utf8'));
  const css = manifest.profiles.ursus.css;
  for (const file of ['ac-ursus-theme', 'ac-ursus-scene', 'ac-ursus-anim', 'ac-ursus-hud', 'ac-ursus-counter',
    'ac-ursus-shop', 'ac-ursus-cards', 'ac-ursus-gtop', 'ac-ursus-shop-wire', 'ac-ursus-banners', 'ac-ursus-plates']) {
    const url = '/ui-themes/20261113/ursus/css/screens/' + file + '.css';
    assert.ok(css.includes(url), file + ' is linked by the ursus profile');
    assert.ok(fs.existsSync(new URL('../public' + url, import.meta.url)), file + ' exists');
  }
});

test('Ursus phase groups match both raw rel paths and prefab-rooted paths', () => {
  assert.equal(groupOfPath('group_mid_screen/group_rest/root_mask/group_normal'), 'rest');
  assert.equal(groupOfPath('group_hud/group_mid_screen/group_battle/root_mask'), 'battle');
  assert.equal(groupOfPath('group_mid_screen/group_coop/root_mask'), 'coop');
  assert.equal(groupOfPath('group_hud/group_mid_screen/group_boss/group_normal'), 'boss');
  assert.equal(groupOfPath('root_round/round/text_num'), 'root');
});
