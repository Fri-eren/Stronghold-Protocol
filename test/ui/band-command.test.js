import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandCommand } from '../../shared/bandCommand.js';
import { getVersionData } from '../../server/data.js';

const bands = getVersionData('act3autochess@V3_1').bands;
test('original descriptions distinguish passive, click and drag commands and their coin costs', () => {
  assert.equal(bandCommand(bands.band_amiya).mode, 'passive');
  assert.deepEqual(bandCommand(bands.band_evolve), { mode: 'drag', cost: 1, target: 'operator' });
  assert.deepEqual(bandCommand(bands.band_price), { mode: 'click', cost: 0, target: 'operator' });
  assert.equal(bandCommand(bands.band_transfer).target, 'shopChess');
  assert.equal(bandCommand(bands.band_pudd).target, 'shopItem');
  assert.equal(bandCommand(bands.band_dance).target, 'tile');
  assert.equal(bandCommand(bands.band_high).cost, 3);
  assert.equal(bandCommand(bands.band_closeout).cost, 9);
  assert.equal(bandCommand(bands.band_closeout, 4).cost, 4);
  assert.equal(bandCommand(bands.band_amiya, 7).cost, null, 'a passive command never receives a coin badge');
  for (const band of Object.values(bands)) {
    const command = bandCommand(band);
    assert.equal(command.mode !== 'passive', /点击使用|拖拽使用/.test(band.desc), band.bandId);
  }
});
