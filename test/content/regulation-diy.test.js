import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkDiyPicks } from '../../shared/protocol.js';
import { VERSIONS } from '../../shared/versions.js';
import { diyModuleOf } from '../../shared/diy.js';
import { getVersionData } from '../../server/data.js';
import { pickOptions } from '../../public/js/ui/diyModel.js';
import { KITTED_CHARS } from '../../server/sim/content/kits/index.js';
import { DataSource } from '../../server/sim/simdata.js';
import { bodyInRange } from '../../server/sim/body.js';
import { enemyRec, makeBattle } from '../helpers/battleHarness.js';

const load = name => JSON.parse(readFileSync(new URL(`../../data/versions/act3autochess-v3_1_1/${name}.json`, import.meta.url), 'utf8'));
const data = { chess: load('chess'), backups: load('backups'), config: load('config') };
const source = new DataSource({ ...data, enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, speed: 0 }) } });
const operators = [
  ['char_4152_morphs', '莫菲丝', 6, 3, 'uniequip_002_morphs'],
  ['char_4217_makoto', '结城理', 6, 3, 'uniequip_002_makoto'],
  ['char_4182_oblvns', '丰川祥子', 6, 3, 'uniequip_002_oblvns'],
  ['char_4183_mortis', '若叶睦', 5, 2, 'uniequip_002_mortis'],
  ['char_421_crow', '羽毛笔', 5, 2, 'uniequip_002_crow'],
];

for (const version of VERSIONS) {
  const roster = getVersionData(version.id);
  const battleData = new DataSource({ ...roster, enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, speed: 0 }) } });
  test(`${version.id}: the five additions field every skill in both DIY tiers`, () => {
    for (const [charId, name, rarity, skillCount, uniEquipId] of operators) {
      for (const tier of [5, 6]) {
        const slot = `chess_char_${tier}_diy1_a`;
        const option = pickOptions(slot, {}, roster, KITTED_CHARS).find(o => o.charId === charId);
        assert.equal(option?.unit?.name, name);
        assert.equal(option.unit.rarity, rarity);
        const equipLevel = tier === 5 ? 1 : version.season === 'act1autochess' ? 2 : 3;
        assert.equal(diyModuleOf(slot, charId, uniEquipId, roster)?.level, equipLevel);
        for (let skillIndex = 0; skillIndex < skillCount; skillIndex++) {
          const pick = { charId, skillIndex, uniEquipId };
          assert.deepEqual(checkDiyPicks({ [slot]: pick }, { data: roster, kitted: KITTED_CHARS }).picks, { [slot]: pick });
          for (const elite of [false, true]) {
            const h = makeBattle({ data: battleData, autoFinish: false, units: [
              { uid: 1, diy: { slot, ...pick }, elite, row: 10, col: 5 },
            ] });
            h.step();
            const unit = h.unit(1);
            assert.equal(unit.def.charId, charId);
            assert.equal(unit.kit.skillSource, 'skills');
            assert.equal(Object.keys(unit.kit.skills).length, skillCount);
            const target = h.spawn('dummy', { pos: [10, 6] });
            const summonsNightmare = charId === 'char_4152_morphs' && skillIndex === 1;
            if (summonsNightmare) h.b.applyStatus(target, 'sleep', { source: unit, duration: 5 });
            assert.equal(unit.skill.activate('test', { free: true }), true);
            h.run(2);
            if (summonsNightmare) {
              assert.ok(h.b.allyUnits.some(token => token.defId === 'token_10073_morphs_ghost' && token.ownerUnit === unit));
            }
            assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors));
          }
        }
      }
    }
  });
}

function field(...picks) {
  const units = picks.map(([charId, skillIndex], i) => ({
    uid: i + 1, diy: { slot: `chess_char_6_diy${i + 1}_a`, charId, skillIndex }, elite: true, row: 10 + i, col: 5,
  }));
  const h = makeBattle({ data: source, timeLimit: 60, autoFinish: false, captureNoisy: true, units });
  h.step();
  return h;
}

test('Morpheus turns sleeping enemies into nightmare targets and emits the wake burst', () => {
  const h = field(['char_4152_morphs', 1]);
  const unit = h.unit(1), target = h.spawn('dummy', { pos: [10, 6] });
  assert.ok(unit.skill.activate('test', { free: true }));
  h.b.applyStatus(target, 'sleep', { duration: 0.25, source: unit });
  h.run(0.15);
  assert.ok(h.b.allyUnits.some(t => t.ownerUnit === unit && t.defId === 'token_10073_morphs_ghost'));
  h.run(0.2);
  assert.ok(h.events.some(e => e[0] === 'fx' && e[1] === 'nightmareWake' && e[4].target === target.id));
  assert.deepEqual(h.b.errors, []);
});

test('Morpheus attacks enemies held by her Carlton outside her range', () => {
  const tokenId = 'token_10073_morphs_ghost';
  for (const skillIndex of [0, 1, 2]) {
    const h = field(['char_4152_morphs', skillIndex], ['char_4152_morphs', 0]);
    const unit = h.unit(1), other = h.unit(2);
    const ghost = h.b.spawnToken(unit, tokenId, 10, 3);
    const otherGhost = h.b.spawnToken(other, tokenId, 11, 3);
    const target = h.spawn('dummy', { pos: [10, 3] });
    const decoy = h.spawn('dummy', { pos: [11, 3] });
    assert.ok(ghost && otherGhost);
    if (skillIndex > 0) assert.ok(unit.skill.activate('test', { free: true }));
    assert.ok(h.runUntil(() => h.hooksOf('attack').some(c => c.attacker === unit), 2), `skill ${skillIndex + 1}`);
    assert.ok(!bodyInRange(target, unit.rangeKeySet));
    assert.ok(h.hooksOf('blocked').some(c => c.enemy === target && c.blocker === ghost));
    assert.ok(h.hooksOf('blocked').some(c => c.enemy === decoy && c.blocker === otherGhost));
    const attacks = h.hooksOf('attack').filter(c => c.attacker === unit);
    assert.ok(attacks.some(c => c.targets.includes(target)), `skill ${skillIndex + 1}`);
    assert.ok(attacks.every(c => !c.targets.includes(decoy)));
    assert.deepEqual(h.b.errors, []);
  }
});

test('Makoto skill 3 switches from Thanatos to Orpheus after fatal damage and emits both form events', () => {
  const h = field(['char_4217_makoto', 2]);
  const unit = h.unit(1), attacker = h.spawn('dummy', { pos: [10, 7] });
  assert.ok(unit.skill.activate('test', { free: true }));
  assert.equal(unit.form, 'Stand_S3_1');
  h.run(1.1);
  h.b.dealDamage({ source: attacker, target: unit, amount: 1e6, type: 'true' });
  assert.equal(unit.form, 'Stand_S3_2');
  assert.equal(unit.s.blockCnt, 2);
  assert.ok(unit.alive && unit.hp === unit.s.maxHp);
  h.step();
  assert.ok(h.events.some(e => e[1] === 'personaChange' && e[4]?.form === 'Stand_S3_2'));
  assert.deepEqual(h.b.errors, []);
});

test('Sakiko launches eight skill notes and the two Mujica operators share one Fever window', () => {
  const h = field(['char_4182_oblvns', 0], ['char_4183_mortis', 0]);
  const sakiko = h.unit(1), mortis = h.unit(2), target = h.spawn('dummy', { pos: [10, 6] });
  h.step();
  for (let i = 0; i < 75; i++) {
    h.b.emit('damaged', { source: sakiko, target, amount: 1 });
    h.b.emit('damaged', { source: target, target: mortis, amount: 1 });
  }
  assert.ok(sakiko.skill.activate('test', { free: true }));
  h.run(0.5);
  assert.equal(new Set(h.events.filter(e => e[0] === 'fx' && /^mujicaNote[1-8]$/.test(e[1])).map(e => e[1])).size, 8);
  assert.deepEqual(h.events.filter(e => e[0] === 'fx' && e[1] === 'mujicaFever').map(e => e[4].id), [sakiko.id, mortis.id]);
  assert.equal(mortis.skill.activations, 1);
  const cue = h.events.find(e => e[0] === 'fx' && e[1] === 'mujicaMusic');
  assert.ok(cue);
  assert.equal(cue[4].vocal, false);
  assert.equal(cue[4].remaining, 20);
  h.run(20);
  assert.ok(h.events.some(e => e[1] === 'mujicaMusicEnd' && e[4].window === cue[4].window));
  assert.deepEqual(h.b.errors, []);
});
