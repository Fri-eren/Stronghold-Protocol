import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, give, chessOfTier, legalTileFor } from './harness.js';

test('team overview publishes deployed pieces and equipment without bench or shop contents; views are caller-owned', () => {
  const h = makeMatch({ mode: 'coop', humans: 2, fake: true, seed: 1311 }).start();
  try {
    h.toPrep(1);
    const ps = h.ps('p_1'), m = h.m;
    m.handle('p_1', { t: 'g.ready', ready: false });
    ps.board.clear(); ps.hand.fill(null); ps.temp.fill(null);
    const id = chessOfTier(1).find(id => m.pool.has(id));
    const deployed = give(m, ps, id), held = give(m, ps, id);
    const tile = legalTileFor(m, ps, id);
    assert.ok(tile);
    assert.equal(m.handle('p_1', { t: 'g.move', uid: deployed.uid, to: { area: 'board', row: tile[0], col: tile[1] } }).ok, true);
    const row = () => m.publicView().players.find(p => p.playerId === ps.playerId);
    assert.ok(row().board.some(p => p.uid === deployed.uid));
    assert.ok(!row().board.some(p => p.uid === held.uid));
    assert.equal(row().shop, undefined);
    assert.equal(row().hand, undefined);
    deployed.items.push({ uid: 'overview-item', id: 'overview-item-id' });
    const first = row();
    assert.equal(first.board[0].items.length, 1);
    first.board[0].items[0].id = 'mutated-client-view';
    assert.notEqual(row().board[0].items[0].id, 'mutated-client-view');
    ps.shop.level = 4;
    assert.equal(row().shopLevel, 4);
    ps.board.clear();
    assert.deepEqual(row().board, []);
  } finally { h.m.dispose(); }
});
