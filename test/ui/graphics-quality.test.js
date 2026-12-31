// test/ui/graphics-quality.test.js — 画面质量's tiers, including the opt-in 原生 (native pixel ratio) added 2026-11-16.
//
// The battle canvas is drawn at min(devicePixelRatio, QUALITY_RES[quality]) (render/app.js dpr()). 'high' caps at 2, so
// on a phone panel of 2.6–3.5× the browser upscales the whole canvas and the models look soft; 'native' is the opt-in
// tier that draws at the screen's real ratio. The 3D board keeps its own cap (its fill cost is the PBR board, not the
// unit sprites), and 'native' must keep every presentation feature 'high' has (render/app.js highQuality()).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../public/js/ui/gameLogic.js';
import { BOARD_RES, QUALITY_RES, highQuality } from '../../public/js/render/app/host.js';

test('画面质量: 原生 is a stored tier, the default stays 高', () => {
  assert.equal(DEFAULT_SETTINGS.quality, 'high');
  for (const q of ['native', 'high', 'medium', 'low']) assert.equal(sanitizeSettings({ quality: q }).quality, q, q);
  assert.equal(sanitizeSettings({ quality: 'ultra' }).quality, 'high', 'an unknown tier falls back');
});

test('原生 draws the battle canvas at the screen pixel ratio; 高 keeps the 2× cap', () => {
  assert.ok(QUALITY_RES.native > 3.5, 'a 3.5× phone panel is not capped by the native tier');
  assert.equal(QUALITY_RES.high, 2);
  assert.equal(QUALITY_RES.medium, 1.5);
  assert.equal(QUALITY_RES.low, 1);
  // the 3D board's PBR fill keeps its cap: its mipmapped art upscales less visibly than the unit Sprites
  assert.equal(BOARD_RES.native, 2);
  assert.equal(BOARD_RES.high, 2);
});

test('原生 keeps the presentation features of 高 (clipping masks, the MSAA rule)', () => {
  assert.equal(highQuality('native'), true);
  assert.equal(highQuality('high'), true);
  assert.equal(highQuality('medium'), false);
  assert.equal(highQuality('low'), false);
});
