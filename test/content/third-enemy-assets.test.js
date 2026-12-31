// test/content/third-enemy-assets.test.js — the third season's enemies must have their icon / battle Spine registered.
//
// The third season's enemy records come from the local-client import, not from the research tables the asset pipeline
// plans from (docs/research/07-assets.json has no entry for several of them), so their art could sit in public/assets
// with no data/assets.json entry: the battle drew an icon-only (or blank) unit. tools/repair-third-enemy-assets.mjs
// registers it from the files already on disk; these tests keep that registration (and any future re-import) honest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planEnemyAssetUpdates } from '../../tools/repair-third-enemy-assets.mjs';
import { spineEntry, validSpine } from '../../public/js/spineManifest.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const assets = read('data/assets.json');
const enemies = read('data/versions/act3autochess-v3_1/enemies.json');
const KEYS = Object.keys(enemies);
const ASSETS = path.join(ROOT, 'public', 'assets');
const fileOf = (url) => path.join(ROOT, 'public', url.replace(/^\//, '').split('?')[0]);

test('every third-season enemy has a presentation entry (icon or battle Spine)', () => {
  for (const key of KEYS) {
    const entry = assets.enemies?.[key];
    assert.ok(entry, key + ' has no data/assets.json entry');
    assert.ok(entry.icon || entry.spine, key + ' has neither an icon nor a battle Spine');
  }
});

test('the enemies the research tables could not plan are registered (fallback had no art)', () => {
  // battle models downloaded for the season but never named by docs/research/07-assets.json
  for (const key of ['enemy_10196_ubba_2', 'enemy_1424_lrboom', 'enemy_1435_dsflys']) {
    const entry = assets.enemies?.[key];
    assert.ok(entry?.spine, key + ': the battle Spine on disk is not registered');
    assert.ok(entry.icon, key + ': the icon on disk is not registered');
  }
  // effect-only units (their fx prefabs are in public/assets/local/fx, no skeleton ships): the icon is all they have
  for (const key of ['enemy_9027_acfnca', 'enemy_9028_acfncb']) {
    assert.ok(assets.enemies?.[key]?.icon, key + ': the icon on disk is not registered');
  }
});

test('registered third-season art exists on disk and parses as a battle Spine', (t) => {
  if (!fs.existsSync(path.join(ASSETS, 'spine', 'enemy'))) return t.skip('public/assets is not present');
  const spineKeys = [];
  for (const key of KEYS) {
    const entry = assets.enemies[key];
    for (const url of [entry.icon, entry.spine?.skel, entry.spine?.atlas, ...(entry.spine?.textures || [])].filter(Boolean)) {
      assert.ok(fs.existsSync(fileOf(url)), key + ': ' + url + ' is not on disk');
    }
    if (!entry.spine) continue;
    spineKeys.push(key);
    assert.ok(validSpine(entry.spine), key + ': invalid Spine entry');
    assert.equal(spineEntry(assets, key)?.skel, entry.spine.skel, key + ': the renderer resolves another model');
    assert.ok(Object.hasOwn(entry.spine.animations || {}, entry.spine.anims.idle), key + ': the idle clip is missing from the skeleton');
  }
  assert.ok(spineKeys.length >= 3, 'the season has battle models');
});

test('the repair tool finds nothing to register', async (t) => {
  if (!fs.existsSync(path.join(ASSETS, 'spine', 'enemy'))) return t.skip('public/assets is not present');
  const { updates, problems } = await planEnemyAssetUpdates({ manifest: assets, enemyKeys: KEYS, assetsRoot: ASSETS });
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.keys(updates), []);
});

test('assets.json stats agree with the entries it lists', () => {
  assert.equal(assets.stats.enemies, Object.keys(assets.enemies).length);
  assert.equal(assets.stats.enemiesWithSpine, Object.values(assets.enemies).filter((entry) => entry.spine).length);
});
// 第三期里「只有客户端有模型」的敌人（谢拉格雪山巨人、械、影役、镜眼、丛生…）：data/assets.json 的 spineLocal 覆盖
// 必须在 data/local-assets.json 里列全文件，渲染侧的 spineEntry(…, { local }) 才真的解析到模型。这条用例是给
// 「谢拉格雪山召唤不出来/没有模型」准备的回归：模型缺失时这里会红，而不是等玩家在场上看到一个图标。
test('local-only third-season models resolve through the renderer overlay', async (t) => {
  if (!fs.existsSync(path.join(ASSETS, 'local', 'spine', 'enemy'))) return t.skip('no local-client extraction');
  const local = read('data/local-assets.json');
  const { spineEntry } = await import('../../public/js/spineManifest.js');
  const keys = Object.keys(assets.enemies).filter((key) => assets.enemies[key].spineLocal);
  assert.ok(keys.length >= 3, 'the season has local-only models');
  for (const key of keys) {
    const overlay = assets.enemies[key].spineLocal;
    const group = local.groups?.[overlay.group];
    assert.ok(group, key + ': ' + overlay.group + ' is not listed in data/local-assets.json');
    for (const name of [overlay.skel, overlay.atlas, ...(overlay.textures || [])]) {
      assert.ok(group[name], key + ': ' + name + ' is not listed in the group');
      assert.ok(fs.existsSync(path.join(ASSETS, 'local', overlay.group, name)), key + ': ' + name + ' is not on disk');
    }
    const entry = spineEntry(assets, key, { local });
    assert.ok(entry, key + ': the renderer resolves no model (a unit without a web Spine needs the local overlay)');
    assert.ok(entry.skel.startsWith('/assets/local/') && entry.skel.endsWith('/' + overlay.skel), key + ': another model than the overlay');
    // 没有网络模型的敌人（谢拉格雪山、械…）用覆盖模型本身；另有网络模型（如 1305_mhslim 的别名）时覆盖是 fallback 的首选
    if (!assets.enemies[key].spine) assert.ok(!entry.fallback, key + ': the overlay is the model itself, not a fallback');
  }
});
