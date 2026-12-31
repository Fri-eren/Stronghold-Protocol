import test from 'node:test';
import assert from 'node:assert/strict';
import { bondDisplayStage } from '../../public/js/ui/gameLogic/bonds.js';

test('effect stage follows activation and server tiers, including deactivation', () => {
  const bond = { thresholds: [2, 3] };
  assert.equal(bondDisplayStage(bond, { count: 1, active: false }), 0);
  assert.equal(bondDisplayStage(bond, { count: 2, active: true, tier: 1 }), 1);
  assert.equal(bondDisplayStage(bond, { count: 3, active: true, tier: 2 }), 2);
  assert.equal(bondDisplayStage(bond, { count: 3, active: true, off: true, tier: 2 }), 0);
  assert.equal(bondDisplayStage(bond, { count: 2, active: true, tier: 1 }), 1);
});

test('version data can activate its enhanced effect without an additional activation threshold', () => {
  const bond = { thresholds: [2] };
  const effect = { params: { power_bond_char_cnt: 3 } };
  assert.equal(bondDisplayStage(bond, { count: 2, active: true, tier: 1 }, effect), 1);
  assert.equal(bondDisplayStage(bond, { count: 3, active: true, tier: 1 }, effect), 2);
  assert.equal(bondDisplayStage(bond, { count: 3, active: false, tier: 0 }, effect), 0);
});

test('layer milestones and upper member milestones follow effect blackboards', () => {
  const bond = { thresholds: [2] };
  const effect = { params: { power_bond_stack_cnt: 40 } };
  assert.equal(bondDisplayStage(bond, { active: true, count: 2, layers: 39 }, effect), 1);
  assert.equal(bondDisplayStage(bond, { active: true, count: 2, layers: 40 }, effect), 2);
  assert.equal(bondDisplayStage(bond, { active: true, count: 2, layers: 0 }, { params: { power_bond_stack_cnt: 0 } }), 1);
  assert.equal(bondDisplayStage({ thresholds: [3, 6, 9] }, { active: true, count: 9 }, { buffs: [{ bb: { power_bond_char_cnt: 6, ex_bond_char_cnt: 9 } }] }), 3);
  assert.equal(bondDisplayStage(bond, { active: true, count: 5 }, { params: { ex_char_cnt: 5 } }), 2);
});
