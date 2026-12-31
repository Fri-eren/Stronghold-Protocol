// Regression: the third-season import left `dmgType: 'phys'` on 35 operators whose official trait / sub-profession
// attacks with arts, and no `projectile` at all (tools/repair-third-attack-types.mjs rebuilds the four classification
// fields from the official character table, exactly like the default data's build).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';

const data = getVersionData('act3autochess@V3_1');
/** Sub-professions whose ordinary attack is arts (official trait text says 攻击造成法术伤害). */
const ARTS_SUBS = new Set(['artsfghter', 'corecaster', 'primcaster', 'mystic', 'splashcaster', 'underminer', 'funnel', 'slower',
  'artsniper', 'phalanx', 'ritualist']);
const visible = Object.values(data.chess).filter((c) => c && !c.isDiy && c.visible !== false);

test('third-season records classify their attacks', () => {
  assert.ok(visible.length > 250);
  let arts = 0;
  for (const c of visible) {
    // every record carries the projectile kind the sim / fx layer reads (undefined was the import default)
    assert.equal(typeof c.projectile, 'string', c.chessId + ' projectile');
    const trait = String(c.trait?.desc || '');
    // "攻击造成法术伤害" (not "技能开启时…") means the ordinary attack is arts
    if (/攻击造成法术伤害/.test(trait) && !/技能开启时/.test(trait)) {
      assert.equal(c.dmgType, 'arts', c.chessId + ' ' + c.name + ' dmgType');
      arts++;
    }
    // 阵法术师 does not attack outside its skill (卡涅利安)
    if (c.subProfessionId === 'phalanx') assert.equal(c.attackKind, 'none', c.chessId + ' attackKind');
  }
  assert.ok(arts >= 30, 'arts attackers: ' + arts);
});

test('no third-season record is left with the import placeholder attack kind / type', () => {
  const wrong = visible.filter((c) => ARTS_SUBS.has(c.subProfessionId) && c.subProfessionId !== 'phalanx' && c.dmgType === 'phys');
  assert.deepEqual(wrong.map((c) => c.chessId), []);
});
