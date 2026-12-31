// test/render/pending-drop.test.js — the drag-and-drop hold's rule (public/js/render/app/pendingDrop.js): a state that
// predates the server applying a drop must not pull the piece back, and the hold ends as soon as the state shows the
// piece on the slot, the piece is gone, or the hold expired.
// Run: node --test test/render/pending-drop.test.js

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { dropSlot, standsOnDrop, dropDecision } from '../../public/js/render/app/pendingDrop.js';

describe('dropSlot', () => {
  test('board tiles and bench slots become slots; everything else is not holdable', () => {
    assert.deepEqual(dropSlot({ area: 'board', row: 10, col: 4 }), { board: { row: 10, col: 4 }, idx: null });
    assert.deepEqual(dropSlot({ area: 'hand', idx: 3 }), { board: null, idx: 3 });
    assert.deepEqual(dropSlot({ area: 'temp', idx: 0 }), { board: null, idx: 0 });
    assert.equal(dropSlot({ area: 'outside', clientX: 1, clientY: 2 }), null);
    assert.equal(dropSlot({ area: 'board', row: 10 }), null);
    assert.equal(dropSlot({ area: 'hand' }), null);
    assert.equal(dropSlot(null), null);
    assert.equal(dropSlot(undefined), null);
  });
});

describe('standsOnDrop', () => {
  const board = { board: { row: 10, col: 4 }, idx: null };
  const hand = { board: null, idx: 3 };
  test('a board piece stands on its tile only, a bench piece on its slot of the hand or the temp row', () => {
    assert.equal(standsOnDrop({ area: 'board', row: 10, col: 4 }, board), true);
    assert.equal(standsOnDrop({ area: 'board', row: 10, col: 5 }, board), false);
    assert.equal(standsOnDrop({ area: 'hand', idx: 4 }, board), false);
    assert.equal(standsOnDrop({ area: 'hand', idx: 3 }, hand), true);
    assert.equal(standsOnDrop({ area: 'temp', idx: 3 }, hand), true, 'a slot is a slot: the temp row counts too');
    assert.equal(standsOnDrop({ area: 'board', row: 7, col: 3 }, hand), false);
    assert.equal(standsOnDrop({ area: 'hand', idx: 4 }, hand), false);
    assert.equal(standsOnDrop(null, hand), false);
    assert.equal(standsOnDrop({ area: 'hand', idx: 3 }, null), false);
  });
});

describe('dropDecision', () => {
  const hold = { board: { row: 10, col: 4 }, idx: null, expireAt: 1000 };
  test('a state that still has the piece where it came from keeps the hold (never a rewind)', () => {
    assert.equal(dropDecision(hold, { area: 'hand', idx: 0 }, 900), 'hold');
    assert.equal(dropDecision(hold, { area: 'board', row: 11, col: 2 }, 0), 'hold');
  });
  test('a state that shows the piece on the drop slot settles it', () => {
    assert.equal(dropDecision(hold, { area: 'board', row: 10, col: 4 }, 10), 'settle');
  });
  test('a piece gone from the state settles it (sold, merged, consumed)', () => {
    assert.equal(dropDecision(hold, undefined, 10), 'settle');
    assert.equal(dropDecision(hold, null, 10), 'settle');
  });
  test('the hold expires when the server never confirms the slot', () => {
    assert.equal(dropDecision(hold, { area: 'hand', idx: 0 }, 999), 'hold');
    assert.equal(dropDecision(hold, { area: 'hand', idx: 0 }, 1000), 'settle');
    assert.equal(dropDecision({ board: null, idx: 2 }, { area: 'hand', idx: 5 }, 10), 'hold', 'a hold without an expiry never lapses on its own');
  });
  test('no hold means the state decides', () => {
    assert.equal(dropDecision(undefined, { area: 'hand', idx: 0 }, 10), 'settle');
    assert.equal(dropDecision(null, null, 10), 'settle');
  });
});
