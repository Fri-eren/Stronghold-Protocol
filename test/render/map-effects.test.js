import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MapEffects } from '../../public/js/render/mapEffects.js';

test('map ambience follows exact scene variants and restores after effect resets without duplicating loops', () => {
  const spawned = [], keys = new Set(['mapeff_act1autochess_m01','mapeff_act1autochess_m03']);
  const ofx = { active:true,lib:{has:key => keys.has(key)},spawn(key) {
    const h = {key,alive:true,kill(){this.alive=false;}}; spawned.push(h); return h;
  } };
  const fx = new MapEffects(ofx);
  fx.sync({id:'act1autochess_m01'}); fx.sync({id:'act1autochess_m01'});
  assert.equal(spawned.length,1);
  fx.sync({id:'act1autochess_m01',sceneId:'act3autochess_m01_sub_02'});
  assert.equal(spawned[0].alive,false);
  assert.equal(fx.handle,null,'another season never borrows a same-numbered map effect');
  fx.sync({id:'act1autochess_m03'});
  ofx.active=false; fx.sync({id:'act1autochess_m03'});
  assert.equal(fx.handle,null);
  ofx.active=true; fx.sync({id:'act1autochess_m03'});
  const current=fx.handle; current.alive=false;
  fx.sync({id:'act1autochess_m03'});
  assert.notEqual(fx.handle,current);
  fx.destroy(); assert.equal(fx.handle,null);
});
