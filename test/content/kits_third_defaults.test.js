// Regression: the third season's default skill index differs from the default data's for these operators, so a tier
// kit that authored its default skill only in `skill` (kits/index.js DEFAULT_SKILL_ALIASES) would let that skill fall
// to the generic kit. content/index.js registers the spec under its id; every selectable skill must then be authored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { GameData } from '../../server/match/gamedata.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { DataSource } from '../../server/sim/simdata.js';
import { skillSpecSource } from '../../server/sim/content/index.js';
import { loadoutOptions } from '../../shared/protocol.js';
import { checkInvariants, enemyRec, makeBattle } from '../helpers/battleHarness.js';

const data = getVersionData('act3autochess@V3_1');
setGameData(data);
const ds = new DataSource(data, null);
const CHARS = ['char_183_skgoat', 'char_4139_papyrs', 'char_437_mizuki', 'char_206_gnosis', 'char_426_billro', 'char_171_bldsk',
  'char_202_demkni', 'char_2015_dusk', 'char_1023_ghost2', 'char_1045_svash2', 'char_1039_thorn2', 'char_264_f12yin',
  'char_4064_mlynar', 'char_4146_nymph', 'char_1019_siege2', 'char_391_rosmon', 'char_4163_rosesa'];

for (const id of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
  test(`${id}: third-season operators default to their highest available skill`, () => {
    const version = getVersionData(id);
    const sim = new DataSource(version, null);
    const game = new GameData(version, 'mode_multi_normal');
    for (const rec of Object.values(version.chess)) {
      if (rec.isDiy || !rec.skills?.length) continue;
      const indexes = rec.skills.map(s => s.index);
      const want = Math.max(...indexes);
      assert.deepEqual(rec.skills.filter(s => s.isDefault).map(s => s.index), [want], rec.chessId);
      assert.equal(rec.skill.index, want, rec.chessId);
      assert.equal(rec.assets.skillIcon, rec.skill.iconId, rec.chessId);
      assert.equal(sim.getChess(rec.chessId).skill.index, want, rec.chessId);
      if (!rec.isGolden) assert.equal(loadoutOptions(rec, version.chess[rec.goldenId]).defaultSkill, want, rec.chessId);
      if (rec.charId === 'char_4072_ironmn') {
        for (const skillIndex of indexes) {
          const loadout = skillIndex === want ? null : { skillIndex };
          const tokens = game.placeableTokens(rec.chessId, loadout);
          assert.deepEqual(tokens.map(token => token.tokenId), [`token_10027_ironmn_pile${skillIndex + 1}`]);
        }
      }
    }
  });
}

for (const id of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
  for (const [skillIndex, distance, flying] of [[0, 1, false], [1, 2, false], [2, 3, true]]) {
    test(`${id}: 玛恩纳 S${skillIndex + 1} auto-casts and attacks at the edge of its range`, () => {
      const version = getVersionData(id);
      const key = 'enemy_mlynar_test';
      const source = new DataSource({
        ...version, enemies: { ...version.enemies, [key]: enemyRec({ key, hp: 10000, speed: 0 }) },
      }, null);
      const chessId = skillIndex === 2 ? 'chess_char_4_13_b' : 'chess_char_4_13_a';
      // S3 exercises the default loadout. S1 and S2 use explicit selections.
      const loadout = skillIndex === 2 ? {} : { skillIndex };
      const h = makeBattle({ data: source, units: [{ chessId, row: 10, col: 5, ...loadout }], autoFinish: false });
      h.step();
      const unit = h.unit(chessId);
      const options = { route: flying ? 2 : 0 };
      const far = h.spawn(key, { ...options, pos: [10, 6 + distance] });
      unit.skill.gainSp(100, 'test');
      h.run(0.2);
      assert.equal(unit.stats.attacks, 0);
      assert.equal(unit.skill.activations, 0);
      assert.equal(far.hp, 10000);
      const target = h.spawn(key, { ...options, pos: [10, 5 + distance] });
      h.run(0.2);
      assert.equal(unit.skill.id, `skchr_mlynar_${skillIndex + 1}`);
      assert.equal(unit.skill.activations, 1);
      assert.ok(target.hp < 10000);
      assert.equal(far.hp, 10000);
      checkInvariants(h.b);
    });
  }
}

test('third-season default-skill aliases: every selectable skill of these operators is hand-authored', () => {
  for (const charId of CHARS) {
    const rec = Object.values(data.chess).find((c) => c && !c.isDiy && !c.isGolden && c.charId === charId);
    assert.ok(rec, charId + ' has no normal record');
    const elite = data.chess[rec.chessId.replace(/_a$/, '_b')];
    for (const record of [rec, elite].filter(Boolean)) {
      for (const s of record.skills || []) {
        const def = ds.getChess(record.chessId, { skillIndex: s.index });
        const src = skillSpecSource(def);
        assert.ok(src === 'skills' || src === 'kit', record.chessId + ' S' + (s.index + 1) + ' (' + s.skillId + ') = ' + src);
      }
    }
  }
});
