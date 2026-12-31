import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bondMembers, memberHeadCount } from '../../public/js/ui/gameLogic.js';
import { isLoadoutSlot } from '../../public/js/ui/loadoutModel.js';
import { GameData } from '../../server/match/gamedata.js';

for (const dir of ['data', 'data/versions/act3autochess-v3_1']) {
  const load = name => JSON.parse(readFileSync(new URL(`../../${dir}/${name}.json`, import.meta.url), 'utf8'));
  const chess = load('chess');
  const bonds = load('bonds');
  const getChess = id => chess[id];
  const hidden = Object.values(chess).filter(c => c.isHidden && !c.isGolden && !c.isDiy && c.bonds?.length);
  const piece = id => ({ kind: 'chess', id, items: [] });

  test(`${dir}: hidden strategy operators stay out of unowned bond lists, loadouts and shop candidates`, () => {
    assert.ok(hidden.length > 0);
    const helper = Object.values(chess).filter(c => c.charId === 'char_616_pithst');
    assert.equal(helper.length, 2, 'normal and elite Alliance Supporter must exist in this version');
    for (const c of helper) {
      assert.equal(c.isHidden, true, `${c.chessId}: Alliance Supporter is grant-only`);
      assert.equal(c.visible, false, `${c.chessId}: Alliance Supporter is never a loadout slot`);
    }
    const gd = new GameData({ chess, bonds, config: load('config') }, 'mode_multi_hard');
    for (const c of hidden) {
      assert.equal(isLoadoutSlot(c), false, c.chessId);
      assert.equal(gd.visibleChess.includes(c.chessId), false, c.chessId);
      for (const id of c.bonds) {
        assert.equal(bondMembers(bonds[id], null, [], getChess).some(r => r.id === c.chessId), false, c.chessId);
      }
    }
  });

  test(`${dir}: owned hidden operators appear in their native bonds in board, hand and overflow`, () => {
    for (const c of hidden) for (const id of c.bonds) {
      const bond = bonds[id];
      const before = structuredClone(bond);
      for (const zone of ['board', 'hand', 'temp']) {
        const rows = bondMembers(bond, { [zone]: [piece(c.chessId)] }, [], getChess);
        const row = rows.find(r => r.id === c.chessId);
        assert.ok(row, `${c.name}: ${id} / ${zone}`);
        assert.equal(row.owned, true);
        assert.equal(row.onBoard, zone === 'board');
        assert.equal(row.inHand, zone === 'hand');
        assert.equal(row.granted, undefined, 'native membership needs no equipment tag');
        assert.equal(memberHeadCount([row]), zone === 'board' ? 1 : 0);
        assert.equal(memberHeadCount([row], true), zone === 'temp' ? 0 : 1);
      }
      assert.deepEqual(bond, before, 'viewing a gift must not reveal it in the shared catalogue');
      assert.equal(bondMembers(bond, { board: [], hand: [], temp: [] }, [], getChess).some(r => r.id === c.chessId), false);
    }
  });

  test(`${dir}: normal and elite hidden copies share one member row with combined location state`, () => {
    for (const c of hidden.filter(c => c.goldenId && chess[c.goldenId])) for (const id of c.bonds) {
      const rows = bondMembers(bonds[id], {
        board: [piece(c.goldenId), piece(c.chessId)], hand: [piece(c.chessId)], temp: [piece(c.goldenId)],
      }, [], getChess).filter(r => r.id === c.chessId);
      assert.equal(rows.length, 1, c.chessId);
      assert.equal(rows[0].onBoard, true);
      assert.equal(rows[0].inHand, true);
      const eliteOnly = bondMembers(bonds[id], { board: [piece(c.goldenId)] }, [], getChess);
      assert.ok(eliteOnly.some(r => r.id === c.chessId && r.onBoard));
    }
  });
}
