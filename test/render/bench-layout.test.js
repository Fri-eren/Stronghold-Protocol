import { test } from 'node:test';
import assert from 'node:assert/strict';
import { benchLayout, benchSlotAt, benchDropSlot, scoutBenchLayout } from '../../public/js/render/benchLayout.js';
import { bossPrepField } from '../../public/js/render/prepfield.js';

test('mixed hand separates equipment and operators while preserving server indices', () => {
  const hand = [null, { kind: 'item', benchSlot: 0 }, { kind: 'chess', benchSlot: 0 }, null, { kind: 'token', benchSlot: 1 }, { kind: 'item', benchSlot: 1 }];
  const layout = benchLayout(hand);
  assert.deepEqual(layout.get('hand:2'), { row: 7, col: 0 });
  assert.deepEqual(layout.get('hand:4'), { row: 7, col: 1 });
  assert.deepEqual(layout.get('hand:1'), { row: 8, col: 4 });
  assert.deepEqual(benchSlotAt(layout, 4, 8), { area: 'hand', idx: 1 });
  assert.deepEqual(benchSlotAt(layout, 0, 7), { area: 'hand', idx: 2 });
  assert.deepEqual(benchDropSlot(layout, hand, 2, 7, 'chess'), { area: 'hand', idx: 3, benchSlot: 2 });
});

test('five equipment pieces and five overflow pieces each remain individually selectable', () => {
  const layout = benchLayout(Array.from({ length: 5 }, () => ({ kind: 'item' })),
    Array.from({ length: 5 }, () => ({ kind: 'chess' })));
  for (const [key, point] of layout) {
    const [area, idx] = key.split(':');
    assert.deepEqual(benchSlotAt(layout, point.col, point.row), { area, idx: Number(idx) });
    assert.ok(area === 'temp' ? point.col >= 10 && point.col <= 14 : point.col >= 4 && point.col <= 8);
  }
  assert.equal(benchSlotAt(layout, 4, 9.6), null);
});

test('equipment positions round trip through both Final Assault halves', () => {
  const layout = benchLayout([{ kind: 'chess' }, { kind: 'item' }]);
  for (const side of ['L', 'R']) {
    const xf = bossPrepField(side);
    for (const point of layout.values()) {
      const display = xf.toDisp(point.row, point.col);
      assert.deepEqual(xf.toBoard(display.row, display.col), point);
    }
  }
});

test('operators and equipment cannot be dropped into each other’s region', () => {
  const hand = [{ kind: 'chess', benchSlot: 0 }, { kind: 'item', benchSlot: 0 }, ...Array(13).fill(null)];
  const layout = benchLayout(hand);
  assert.equal(benchDropSlot(layout, hand, 4, 8, 'chess'), null);
  assert.equal(benchDropSlot(layout, hand, 4, 8, 'token'), null);
  assert.deepEqual(benchDropSlot(layout, hand, 0, 7, 'item'), { area: 'hand', idx: 0 });
  assert.deepEqual(benchDropSlot(layout, hand, 0, 7, 'chess'), { area: 'hand', idx: 0, benchSlot: 0 });
  assert.deepEqual(benchDropSlot(layout, hand, 4, 8, 'item'), { area: 'hand', idx: 1, benchSlot: 0 });
  assert.deepEqual(benchDropSlot(layout, hand, 8, 8, 'item'), { area: 'hand', idx: 14, benchSlot: 4 });
  assert.equal(benchDropSlot(layout, hand, 4, 10, 'item'), undefined);
});

test('scouted equipment uses the same layout on normal and mirrored boss boards', () => {
  const normal = scoutBenchLayout([
    { id: 1, ownerId: 'a', area: 'hand', kind: 'item', x: 0, y: 7 },
    { id: 2, ownerId: 'a', area: 'hand', kind: 'op', x: 1, y: 7 },
  ]);
  assert.deepEqual(normal.get(1), { x: 8, y: 8 });
  assert.deepEqual(normal.get(2), { x: 9, y: 7 });
  const boss = scoutBenchLayout([
    { id: 1, ownerId: 'a', area: 'hand', kind: 'item', x: 20, y: 0 },
    { id: 2, ownerId: 'a', area: 'hand', kind: 'op', x: 19, y: 0 },
  ]);
  assert.deepEqual(boss.get(1), { x: 12, y: 1 });
  assert.deepEqual(boss.get(2), { x: 11, y: 0 });
});
