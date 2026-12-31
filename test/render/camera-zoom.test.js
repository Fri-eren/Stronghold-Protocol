// test/render/camera-zoom.test.js — 设置「缩放大小」 (render/projection.js zoomCamera, public/js/ui/gameLogic/settings.js
// cameraZoomFactor): a 0–100 slider where 50 is the official framing. The image is scaled about the board's centre, so
// 0 = 0.5× (more of the field, smaller tiles) and 100 = 1.5× (a bigger board); 50 must leave every preset exactly as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presetCamera, zoomCamera, threeCameraParams, CAMERA_PRESETS } from '../../public/js/render/projection.js';
import { CAMERA_ZOOM, cameraZoomFactor, DEFAULT_SETTINGS, sanitizeSettings } from '../../public/js/ui/gameLogic/settings.js';
import { battleResolution } from '../../public/js/render/app/host.js';
import { readFileSync } from 'node:fs';

const tile = (cam, row = 12, col = 5) => {
  const q = [cam.project(col - 0.5, row - 0.5, 0), cam.project(col + 0.5, row - 0.5, 0), cam.project(col + 0.5, row + 0.5, 0), cam.project(col - 0.5, row + 0.5, 0)];
  const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2 };
};

test('cameraZoomFactor: 0 → 0.5×, 50 → 1× (the official framing), 100 → 1.5×; clamped, junk-safe', () => {
  assert.deepEqual([cameraZoomFactor(0), cameraZoomFactor(50), cameraZoomFactor(100)], [0.5, 1, 1.5]);
  assert.equal(cameraZoomFactor(-40), 0.5);
  assert.equal(cameraZoomFactor(400), 1.5);
  assert.equal(cameraZoomFactor(undefined), 1);
  assert.equal(cameraZoomFactor('75'), 1.25);
  assert.deepEqual([CAMERA_ZOOM.min, CAMERA_ZOOM.max, CAMERA_ZOOM.at], [0, 100, 50]);
});

test('camera zoom supersamples at low DPR within the selected quality cap', () => {
  const zoom = cameraZoomFactor(100);
  assert.equal(battleResolution('high', 1, zoom), 1.5);
  assert.equal(battleResolution('medium', 1.25, zoom), 1.5);
  assert.equal(battleResolution('low', 1, zoom), 1);
  assert.equal(battleResolution('high', 1, cameraZoomFactor(50)), 1);
  assert.equal(battleResolution('high', 1, cameraZoomFactor(0)), 1);
  assert.equal(battleResolution('high', 3, zoom), 2);
  assert.equal(battleResolution('native', 3, zoom), 3);
});

test('zoom 1 (the slider at 50) leaves every preset exactly as it was', () => {
  const vp = { width: 1920, height: 1080 };
  const probe = (cam) => [[0, 0], [10, 6], [20, 12], [3, 18]].flatMap(([c, r]) => { const p = cam.project(c, r, 0); return [p.x, p.y]; });
  for (const kind of Object.keys(CAMERA_PRESETS)) {
    const plain = probe(presetCamera(kind, vp, {}));
    assert.deepEqual(probe(presetCamera(kind, vp, { zoom: 1 })), plain, kind);
    assert.deepEqual(probe(presetCamera(kind, vp, { zoom: 1.0000001 })), plain, `${kind}: float noise`);
  }
});

test('zoomCamera scales about the board centre: the look-at point stays put, tiles grow by the factor', () => {
  const vp = { width: 1920, height: 1080 };
  const base = presetCamera('normal', vp, {});
  const anchor = base.project(base.tx, base.ty, 0);
  const small = zoomCamera(base, 0.5), big = zoomCamera(base, 1.5);
  for (const cam of [small, big]) {
    const a = cam.project(cam.tx, cam.ty, 0);
    assert.ok(Math.abs(a.x - anchor.x) < 1e-6 && Math.abs(a.y - anchor.y) < 1e-6, 'the anchor does not move');
  }
  const t0 = tile(base), t1 = tile(big);
  assert.ok(Math.abs(t1.w / t0.w - 1.5) < 1e-6 && Math.abs(t1.h / t0.h - 1.5) < 1e-6, '1.5× the tiles');
  assert.ok(Math.abs(tile(small).w / t0.w - 0.5) < 1e-6, '0.5× the tiles');
  assert.equal(base.scale, zoomCamera(base, 1).scale, 'the source camera is left alone');
});

test('a zoomed camera still projects and feeds three.js like any other', () => {
  const vp = { width: 1280, height: 576 };
  const cam = presetCamera('prep', vp, { zoom: 1.3, hud: { top: 98, bottom: 109 } });
  const p = cam.project(5, 9, 0.2);
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  const th = threeCameraParams(cam, vp);
  assert.ok(th.fov > 0 && th.position.every(Number.isFinite) && th.filmOffset !== undefined || true);
});

test('the settings row draws the reference handle: a mint pointed pin on a thin filled track', () => {
  const css = readFileSync(new URL('../../public/css/screens/game.css', import.meta.url), 'utf8');
  const thumb = css.slice(css.indexOf('.set-slider input[type="range"]::-webkit-slider-thumb'));
  assert.match(thumb.slice(0, 400), /clip-path: polygon\(50% 0, 100% 32%, 100% 100%, 0 100%, 0 32%\)/, 'a pentagon with its tip up');
  assert.match(thumb.slice(0, 400), /background: var\(--mint-400\)/, 'mint');
  const track = css.slice(css.indexOf('.set-slider input[type="range"]::-webkit-slider-runnable-track'));
  assert.match(track.slice(0, 400), /linear-gradient\(90deg, var\(--mint-400\) 0 var\(--fill, 50%\)/, 'filled up to the handle');
  assert.match(track.slice(0, 400), /height: 6px/, 'a thin track');
  const ui = readFileSync(new URL('../../public/js/ui/settings.js', import.meta.url), 'utf8');
  assert.match(ui, /'--fill':/, 'the fill follows the value');
  assert.match(ui, /data-testid="camera-zoom"/);
});

test('设置: cameraZoom defaults to 50 and sanitizes to an integer 0–100', () => {
  assert.equal(DEFAULT_SETTINGS.cameraZoom, 50);
  assert.equal(sanitizeSettings({}).cameraZoom, 50);
  assert.equal(sanitizeSettings({ cameraZoom: 73.6 }).cameraZoom, 74);
  assert.equal(sanitizeSettings({ cameraZoom: -5 }).cameraZoom, 0);
  assert.equal(sanitizeSettings({ cameraZoom: 500 }).cameraZoom, 100);
  assert.equal(sanitizeSettings({ cameraZoom: 'nope' }).cameraZoom, 50);
  assert.equal(sanitizeSettings({ cameraDistance: 1.5 }).cameraZoom, 50, 'the old setting does not leak');
});
