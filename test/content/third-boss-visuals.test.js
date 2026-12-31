// test/content/third-boss-visuals.test.js — the third-season leaders' hit box, attack clip and summon lists, and the
// 淤困之茧 web's look. The values follow upstream 0.4.0 (the reference release shipped in ../Stronghold-Protocol):
// CHANGELOG 0.4.0 §37.218 「规程的假想敌·茧、假想敌·械改为 5×3 受击区，后兽改为 3×3」 — 鳍 and 矩兽 are not giant and carry no
// hit box. tools/repair-third-boss-visuals.mjs writes them; the frozen act3 build is then snapshot-saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getVersionData } from '../../server/data.js';
import { Battle } from '../../server/sim/Battle.js';
import { spawnsFromTemplate } from '../../server/sim/simdata.js';
import { bodyKeys, hitRect } from '../../server/sim/body.js';
import { GIANT_HIT_AREA, COCOON_KEY, COCOON_MODEL_SCALE, BOSS_FIELDS, attackAnimOf, plan } from '../../tools/repair-third-boss-visuals.mjs';

const data = getVersionData('act3autochess@V3_1');
const manifest = JSON.parse(fs.readFileSync(new URL('../../data/assets.json', import.meta.url)));
const GIANT = ['enemy_9035_acspider', 'enemy_9035_acspider_2', 'enemy_9029_acfnc'];
const MEDIUM = ['enemy_9037_aceel', 'enemy_9037_aceel_2', 'enemy_2124_dyjsfg'];

test('the giants (茧 / 械) carry the official 5×3 hit box, 鳍 and 矩兽 none', () => {
  for (const key of GIANT) {
    const rec = data.enemies[key];
    assert.ok(rec, key + ': missing enemy record');
    assert.deepEqual(rec.hitArea, GIANT_HIT_AREA, key + ': hit box');
    assert.equal(rec.hitArea.w, 4.95);
    assert.equal(rec.hitArea.h, 2.95);
  }
  for (const key of MEDIUM) {
    const rec = data.enemies[key];
    assert.ok(rec, key + ': missing enemy record');
    assert.equal(rec.hitArea, undefined, key + ': not a giant — no hit box (upstream 0.4.0)');
  }
});

test('a giant\'s body covers its hit box in a real battle (not one tile)', () => {
  const wave = data.waves.act3autochess_h07_09; // 假想敌：茧
  const { spawns } = spawnsFromTemplate(wave);
  const battle = new Battle({ seed: 1, kind: 'boss', stageId: 'act3autochess_m01', data, timeLimit: 5, autoFinish: false,
    players: [{ playerId: 'p1', units: [], side: 'L', colOffset: 0 }], routes: wave.routes, spawns });
  for (let i = 0; i < 5; i++) battle.step();
  const leader = battle.enemies.find((e) => e.isBoss);
  assert.ok(leader, 'the leader spawned');
  assert.equal(leader.defId, 'enemy_9035_acspider');
  const keys = bodyKeys(leader);
  const rect = hitRect(leader);
  assert.ok(keys.length >= 12, 'the leader body covers the box: ' + keys.length + ' tiles');
  assert.ok(rect.x1 - rect.x0 >= 4 && rect.y1 - rect.y0 >= 2, 'the box in tiles: ' + JSON.stringify(rect));
  for (const k of keys) assert.ok(Number.isInteger(k), 'tile key');
});

test('the attack clip is the one the asset manifest records (or 械\'s upstream clip)', () => {
  for (const key of [...GIANT, ...MEDIUM]) {
    const rec = data.enemies[key];
    const want = BOSS_FIELDS[key]?.attackAnim || attackAnimOf(manifest, rec);
    assert.ok(want && want.dur > 0, key + ': an attacking clip is known');
    assert.deepEqual(rec.attackAnim, want, key + ': attackAnim');
  }
});

test('the records name their model and the keys they may spawn (client spawn validation)', () => {
  for (const key of [...GIANT, ...MEDIUM]) {
    const rec = data.enemies[key];
    assert.equal(rec.spine, key, key + ': spine');
    assert.deepEqual(rec.summons, BOSS_FIELDS[key].summons, key + ': summons');
  }
  assert.deepEqual(data.enemies.enemy_9035_acspider.summons, [COCOON_KEY], '茧 summons the 淤困之茧 web');
});

test('the 淤困之茧 web is drawn small and tinted, never as a second leader', () => {
  const web = data.enemies[COCOON_KEY];
  assert.ok(web, 'the web record exists');
  assert.equal(web.spine, COCOON_KEY);
  assert.equal(web.modelScale, COCOON_MODEL_SCALE, 'the web is small');
  assert.equal(web.hitArea, undefined, 'a point unit: no giant box');
  assert.equal(web.attackAnim, undefined, 'the web never attacks');
  // the manifest points it at the leader's skeleton (the client has no web model): the tint tells them apart
  assert.equal(manifest.enemies[COCOON_KEY]?.spineAliasOf, 'enemy_9035_acspider', 'the alias model');
  const units = fs.readFileSync(new URL('../../public/js/render/units.js', import.meta.url), 'utf8');
  assert.match(units, /ALIAS_TINT[\s\S]{0,400}enemy_9036_acweb/, 'ALIAS_TINT covers the web');
});

test('the repair tool is up to date, and it never touches an earlier-season record', () => {
  const { changes } = plan(data.enemies, manifest);
  assert.deepEqual(changes, [], 'run node tools/repair-third-boss-visuals.mjs');
  for (const id of ['act1autochess', 'act2autochess']) {
    const season = getVersionData(id);
    for (const key of ['enemy_9013_acstmk', 'enemy_1521_dslily']) {
      const rec = season.enemies[key];
      if (!rec) continue;
      assert.deepEqual(rec.hitArea, { w: 4.95, h: 2.95, dx: 0, dy: 1 }, key + ': the earlier season keeps its box');
      assert.equal(rec.modelScale, undefined, key + ': no forced model scale');
    }
  }
});
