// test/render/camera-fill.test.js — 手机横屏的棋盘放大 (render/projection.js fillBoard): the official prep camera is framed for
// 16:9, so on a wider / shorter phone viewport (19.5:9) the prep band reached only ~53 % of the height and the sand around it
// took the rest ("手机的地图还是太小了"). fillBoard zooms the image about the centre of the space the HUD leaves until the band
// fills it, capped and never cropping; a 16:9 screen already fills that space, so nothing moves there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presetCamera, fillBoard, tileQuad } from '../../public/js/render/projection.js';

const BAND = { rect: { c0: 0, c1: 10 }, near: 6.5, zNear: 0.16, far: 12.5, zFar: 0.42 };
const tile = (cam) => {
  const q = tileQuad(cam, 12, 5, 0);
  const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};
const bandSpan = (cam) => ({
  near: cam.project(cam.tx, BAND.near, BAND.zNear).y,
  far: cam.project(cam.tx, BAND.far, BAND.zFar).y,
});

test('a wide, short phone viewport gets a bigger board, with the prep band still inside the space the HUD leaves', () => {
  const viewport = { width: 1280, height: 576 };
  const hud = { top: 98, bottom: 109 };
  const before = presetCamera('prep', viewport, { hud, fill: false });
  const after = presetCamera('prep', viewport, { hud });
  const t0 = tile(before), t1 = tile(after);
  assert.ok(t1.w > t0.w * 1.12, `tiles grew on 19.5:9 (${t0.w.toFixed(1)} → ${t1.w.toFixed(1)} px)`);
  const span = bandSpan(after);
  assert.ok(span.far >= hud.top - 0.5, `the far edge stays under the top HUD (${span.far.toFixed(1)} ≥ ${hud.top})`);
  assert.ok(span.near <= viewport.height - hud.bottom + 0.5, `the bench stays above the shop bar (${span.near.toFixed(1)})`);
});

test('a 16:9 viewport barely moves: the band already fills the height there', () => {
  const viewport = { width: 1920, height: 1080 };
  const hud = { top: 216, bottom: 267 };
  const t0 = tile(presetCamera('prep', viewport, { hud, fill: false }));
  const t1 = tile(presetCamera('prep', viewport, { hud }));
  assert.ok(Math.abs(t1.w - t0.w) / t0.w < 0.02, `${t0.w.toFixed(1)} → ${t1.w.toFixed(1)} px`);
});

test('fill: false is the untouched official camera, and the helper never mutates its input', () => {
  const viewport = { width: 1280, height: 576 };
  const hud = { top: 98, bottom: 109 };
  const plain = presetCamera('prep', viewport, { hud, fill: false });
  assert.deepEqual(tile(presetCamera('prep', viewport, { hud, fill: false })), tile(plain), 'deterministic');
  const scale0 = plain.scale;
  const out = fillBoard(plain, BAND, viewport, hud, { cap: 1.2 });
  assert.equal(plain.scale, scale0, 'the input camera is left alone');
  assert.notEqual(out, plain, 'a new camera is returned');
  assert.ok(out.scale > scale0 && out.scale <= scale0 * 1.2 + 1e-6, 'grown, at most by the cap');
});

test('no usable space between the HUD bands, or no HUD: nothing changes', () => {
  const viewport = { width: 1280, height: 576 };
  const cam = presetCamera('prep', viewport, { fill: false });
  assert.equal(fillBoard(cam, BAND, viewport, null), cam, 'no HUD');
  assert.equal(fillBoard(cam, BAND, viewport, { top: 0, bottom: 570 }), cam, 'no room');
  assert.equal(fillBoard(cam, null, viewport, { top: 90, bottom: 100 }), cam, 'no band');
});
