// test/render/devicefx.test.js — the official m10 盐坨子炮 effects (render/deviceFx.js): the firing prefab on the
// cannon's tile and the explosion prefab on the landing tile, and the fallbacks that keep the procedural fx in
// charge when the effects were not extracted or 设置「官方特效」 is off.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { DeviceFx, CANNON_FX_KEYS } from '../../public/js/render/deviceFx.js';
import { quatRotate, unityToBoard } from '../../public/js/render/vfx/math.js';

function fakeOfx(keys = [], active = true) {
  const spawned = [], preloads = [], warmed = [];
  return {
    active, lite: false, spawned, preloads, warmed,
    lib: {
      def: (key) => keys.includes(key) ? { key } : null,
      async preload(keys, opts) { preloads.push({ keys, opts }); },
    },
    warm(keys) { warmed.push(keys); },
    spawn(key, place, opts) { spawned.push({ key, place, opts }); return { effect: { key } }; },
  };
}

describe('m10 盐坨子炮 official effects', () => {
  test('the baked flash lands at the muzzle and the explosion uses the landing tile', () => {
    const ofx = fakeOfx([CANNON_FX_KEYS.shot, CANNON_FX_KEYS.impact]);
    const d = new DeviceFx(ofx);
    assert.equal(CANNON_FX_KEYS.shot, 'trap_cnnon_attack_start');
    assert.equal(CANNON_FX_KEYS.impact, 'trap_cnnon_explode_1');
    assert.equal(d.shot(6, 13, 0.3, 6, 9), true);
    assert.equal(ofx.spawned[0].key, 'trap_cnnon_attack_start');
    const { pos, groundZ, mountRot } = ofx.spawned[0].place;
    const muzzle = quatRotate(mountRot, [5, 0.4249, -7.4477]).map((n, i) => n + pos[i]);
    assert.deepEqual(unityToBoard(...muzzle).map(n => +n.toFixed(5)), [6, 12.45, 0.85]);
    assert.equal(groundZ, -0.3);
    assert.deepEqual(quatRotate(mountRot, [0, 1, 0]).map(n => +n.toFixed(5)), [0, -1, 0]);
    assert.ok(ofx.spawned[0].opts.ttl > 0, 'a one-shot longer than the clip would stack on the 6 s rhythm');
    assert.equal(d.impact(6, 9, 0.2), true);
    assert.equal(ofx.spawned[1].key, 'trap_cnnon_explode_1');
    assert.deepEqual(ofx.spawned[1].place, { pos: [-4, 0, -0.2], groundZ: -0.2 });
    assert.equal(ofx.spawned[1].opts.important, true, 'the blast wins the effect budget');
  });

  test('no layer, effects off or a missing prefab fall back to the procedural flash / blast', () => {
    assert.equal(new DeviceFx(null).shot(6, 13, 0, 6, 9), false);
    assert.equal(new DeviceFx(null).impact(6, 9, 0), false);
    const off = fakeOfx([CANNON_FX_KEYS.shot, CANNON_FX_KEYS.impact], false);
    assert.equal(new DeviceFx(off).shot(6, 13, 0, 6, 9), false, '设置「官方特效」 off (or the 2D board)');
    assert.equal(new DeviceFx(off).impact(6, 9, 0), false);
    assert.equal(off.spawned.length, 0);
    const partial = fakeOfx([CANNON_FX_KEYS.shot]);
    const d = new DeviceFx(partial);
    assert.equal(d.shot(6, 13, 0, 6, 9), true);
    assert.equal(d.impact(6, 9, 0), false, 'the explosion prefab was never extracted');
    assert.equal(partial.spawned.length, 1);
    partial.spawn = () => null;
    assert.equal(d.shot(6, 13, 0, 6, 9), false, 'a rejected spawn keeps the fallback');
  });

  test('preloads both prefabs once per texture tier and leaves the fallback visible during loading', async () => {
    const keys = Object.values(CANNON_FX_KEYS);
    const ofx = fakeOfx();
    const d = new DeviceFx(ofx);
    const pending = d.preload();
    assert.equal(d.preload(), pending);
    assert.equal(d.impact(6, 9, 0), false);
    assert.equal(ofx.spawned.length, 0);
    await pending;
    ofx.lite = true;
    await d.preload();
    assert.deepEqual(ofx.preloads, [{ keys, opts: { half: false } }, { keys, opts: { half: true } }]);
    assert.deepEqual(ofx.warmed, [keys, keys]);
  });
});
