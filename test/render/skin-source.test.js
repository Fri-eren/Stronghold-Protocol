
// test/render/skin-source.test.js — whose skin a battle unit's view starts on (render/app/info.js sourceSkinOf, used by
// render/app.js applyInfo / refreshSkins). The owner's own pieces follow this browser's 干员调配 choice — the own prep
// board draws exactly that (pieceInfo) — so a skin picked in the 休整期 still dresses the battle model even though
// room.skins is locked once the match runs (server/match/match/platform.js). Another player's piece keeps the server's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleLocalSkin, renderInfo, sourceSkinOf } from '../../public/js/render/app/info.js';
import { localPieceSkin, skinChoicesOf } from '../../public/js/ui/skins.js';
import { data } from '../../public/js/data.js';

const ME = 'p_0';
const LOCAL = 'char_498_inside_kitchen_2';
const SERVER = 'char_498_inside_summer_22';

test('own battle pieces follow this browser\'s choice, like their prep board', () => {
  assert.equal(sourceSkinOf({ ownerId: ME }, ME, LOCAL, SERVER), LOCAL, 'the local choice wins even when the server has an older one');
  assert.equal(sourceSkinOf({ ownerId: ME }, ME, null, SERVER), SERVER, 'no local choice: the server\'s outfit, as the prep board falls back to it');
  assert.equal(sourceSkinOf({ ownerId: ME }, null, LOCAL, SERVER), SERVER, 'before setMe the server value stands; refreshSkins recomputes it');
});

test('another player\'s piece keeps the server skin, whatever this browser picked for its own', () => {
  assert.equal(sourceSkinOf({ ownerId: 'p_1' }, ME, LOCAL, SERVER), SERVER);
  assert.equal(sourceSkinOf({ ownerId: 'p_1' }, ME, LOCAL, null), null, 'no server skin: the teammate keeps its own model');
  assert.equal(sourceSkinOf({ ownerId: null }, ME, LOCAL, SERVER), SERVER, 'a device / enemy has no owner to lose the skin to');
});

test('an elite battle unit keeps the same local choice as prep when the server has no skin', () => {
  const baseId = 'chess_char_1_01_a';
  const chessId = 'chess_char_1_01_b';
  const charId = 'char_498_inside';
  const entries = { [baseId]: LOCAL, [chessId]: SERVER };
  const info = renderInfo({ id: 1, kind: 'op', ownerId: ME, defId: chessId, spine: charId });
  const prep = localPieceSkin({ baseId, chessId, charId }, entries);
  assert.equal(prep, LOCAL);
  assert.equal(sourceSkinOf(info, ME, battleLocalSkin(info, { baseId, charId }, entries), info.skin), prep);
});

test('battle resolves a DIY operator choice and ignores an outfit belonging to the replaced operator', () => {
  const baseId = 'chess_char_6_diy1_a';
  const charId = 'char_4217_makoto';
  const skin = 'char_4217_makoto_p3r_1';
  const entries = { [baseId]: LOCAL, [charId]: skin };
  const info = renderInfo({ id: 1, kind: 'op', defId: 'chess_char_6_diy1_b', diy: { charId }, spine: charId });
  assert.equal(battleLocalSkin(info, { baseId }, entries), skin);
  const standIn = renderInfo({ id: 2, kind: 'op', defId: 'chess_char_1_01_b', standInFor: 'char_498_inside', spine: `${charId}_2` });
  assert.equal(battleLocalSkin(standIn, { baseId: 'chess_char_1_01_a', charId: 'char_498_inside' },
    { 'chess_char_1_01_a': LOCAL }), null);
});

test('sync includes a direct DIY choice and discards a stale chess id after a version switch', () => {
  data.setContent({ id: 'skin-sync-source', values: {
    chess: { chess_char_1_01_a: { charId: 'char_103_angel' } },
  } });
  try {
    assert.deepEqual(skinChoicesOf({ chess_char_1_01_a: LOCAL, char_4217_makoto: 'char_4217_makoto@p3r#1' }),
      { char_4217_makoto: 'char_4217_makoto_p3r_1' });
  } finally { data.setContent(null); }
});
