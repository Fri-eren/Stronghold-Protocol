import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoardOcclusion } from '../../public/js/render/boardOcclusion.js';

function fixture() {
  class Filter {
    constructor(_vertex, _fragment, uniforms) { this.uniforms = uniforms; this.resolution = 1; }
    destroy() { this.destroyed = true; }
  }
  // Exercise the filter lifecycle without creating a DOM canvas or WebGL context.
  const occlusion = Object.assign(Object.create(BoardOcclusion.prototype), {
    P: { Filter }, filters: new Map(), texture: {}, capture() {},
  });
  const cam = { _s: 1, _c: 1, _py: 0, cy: 0, _k: 1 };
  const view = (extra = {}) => ({ root: {}, x: 4, y: 10, z: 0, isEnemy: true, flying: false, ...extra });
  const update = (views, board = {}, dragged = null) => occlusion.update(board, cam, views, 800, 600, dragged);
  return { occlusion, view, update };
}

test('terrain depth tests ground enemies, flyers and operators, and excludes dragged units', () => {
  const { occlusion, view, update } = fixture();
  const ground = view(), flyer = view({ flying: true, hover: 1.3 }), ally = view({ isEnemy: false }), dragged = view();
  update([ground, flyer, ally, dragged], {}, dragged);
  for (const actor of [ground, flyer, ally]) {
    const filter = occlusion.filters.get(actor.root);
    assert.equal(filter.enabled, true);
    assert.equal(filter.resolution, null, 'inherit the active render target resolution');
    assert.equal(filter.uniforms.groundY, actor.y);
  }
  assert.equal(occlusion.filters.get(dragged.root).enabled, false);
});

test('a reused view keeps its terrain filter through takeoff and landing, then disables it on board loss', () => {
  const { occlusion, view, update } = fixture();
  const actor = view();
  update([actor]);
  const filter = occlusion.filters.get(actor.root);
  assert.equal(filter.enabled, true);
  actor.flying = true;
  update([actor]);
  assert.equal(filter.enabled, true);
  actor.flying = false;
  update([actor]);
  assert.equal(filter.enabled, true);
  assert.equal(actor.root.filters.length, 1, 'state changes reuse the filter');
  update([actor], { lost: true });
  assert.equal(filter.enabled, false);
  update([]);
  assert.equal(filter.destroyed, true);
  assert.deepEqual(actor.root.filters, []);
});
