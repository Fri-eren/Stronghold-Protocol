import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AudioManager } from '../../public/js/audio.js';
import { indexAudio, pickModeAttacks } from '../../tools/assets/audio.mjs';
import { buildPlan } from '../../tools/assets/plan.mjs';

const id = 'char_1043_leizi2';
function rig() {
  const entry = { attack: '/normal_n.mp3', hit: '/normal_hit_n.mp3', attacks: { 2: '/mode_s.mp3' }, hits: { 2: '/impact_s.mp3' }, mix: { attack: { p: 0 }, hit: { vol: 0.1 } }, attackMix: { 2: { vol: 0.6 } } };
  const a = new AudioManager({ getManifest: () => ({ audio: { sfx: { units: { [id]: entry } } } }), random: () => 0.5 });
  a.ctx = {};
  const played = [];
  a._play = (url, opts) => played.push({ url, ...opts });
  const units = [{ id: 1, spine: id, side: 'ally', kind: 'chess', skillIndex: 2 }, { id: 2, spine: 'enemy_1_test', side: 'enemy' }];
  a.setFieldUnits(units);
  return { a, entry, played, units };
}

test('mode uses its own chance and volume, never the normal bank mix', () => {
  const { a, entry, played } = rig();
  a.unit(id, 'attack', 1, 2, true);
  a.unit(id, 'hit', 1, 2, true);
  assert.deepEqual(played.map((p) => [p.url, p.volume]), [['/mode_s.mp3', 0.33], ['/impact_s.mp3', 0.55]]);
  entry.attackMix[2].p = 0;
  a.unit(id, 'attack', 1, 2, true);
  assert.equal(played.length, 2, 'silent mode does not fall back to normal');
});

test('an in-flight impact remembers the mode at attack time after skill end', () => {
  const { a, played } = rig();
  a.handleBattleEvents([['skill', 1, 1], ['atk', 1, 2, 'none'], ['skill', 1, 0], ['dmg', 2, 10, 'phys']]);
  assert.deepEqual(played.map((p) => p.url), ['/mode_s.mp3', '/impact_s.mp3']);
  assert.equal(a.units.get(1).skillActive, false);
});

test('end before spawn cancels a queued start; field changes discard stale modes', () => {
  const { a, played, units } = rig();
  a.setFieldUnits([]);
  a.handleBattleEvents([['skill', 1, 1], ['skill', 1, 0], ['spawn', units[0]], ['atk', 1, 2, 'none']]);
  assert.equal(a.pendingSkill.size, 0);
  assert.equal(a.units.get(1).skillActive, false);
  assert.equal(played.length, 0);
  a.setFieldUnits([{ ...units[0], skillActive: true }, units[1]]);
  a.handleBattleEvents([['atk', 1, 2, 'none']]);
  assert.equal(played.at(-1).url, '/mode_s.mp3', 'late join snapshot restores active mode');
  a.setFieldUnits(units);
  assert.equal(a.lastAttacker.size, 0);
  assert.equal(a.units.get(1).skillActive, false);
});

test('mixed mode banks are not guessed; the selected official bank retains its mix in the plan', () => {
  assert.deepEqual(pickModeAttacks(new Map([['ON_ABILITY_START.attack', ['/a_s.mp3', '/b_h.mp3']]])), {});
  const audio = indexAudio({ soundFXBanks: [{ name: `battle.ON_ABILITY_START.${id}.attack.7`, sounds: [
    { asset: 'Audio/Sound_Beta_2/Player/p_atk/test_s', weight: 1, minVolume: 0.6, maxVolume: 0.6 },
    { asset: '', weight: 1 },
  ] }] });
  const { template } = buildPlan({ assets07: {}, ops03: {}, extraOperators: { [id]: { skills: [{ index: 2, skillId: 'test' }] } }, enemies05: {}, maps05: {}, audio, modelsData: {} });
  assert.deepEqual(template.audio.sfx.units[id].attackMix, { 2: { p: 0.5, vol: 0.6 } });
});

test('the planner uses custom activation and projectile impact banks for Makoto’s first skill', () => {
  const charId = 'char_4217_makoto', skillId = 'skchr_makoto_1';
  const audio = indexAudio({ soundFXBanks: [
    { name: `battle.ON_SKILL_START.${skillId}`, sounds: [{ asset: 'battle/atkboost' }] },
    { name: 'battle.ON_CUSTOM_TRIGGER.makoto_skill_01_orpheus_gun', sounds: [{ asset: 'player/p_skill/gun' }] },
    { name: 'battle.ON_PROJECTILE_HIT.projectile_chr_makoto_s1', sounds: [{ asset: 'player/p_imp/impact' }] },
  ] });
  const { template } = buildPlan({ assets07: {}, ops03: {}, enemies05: {}, maps05: {}, audio, modelsData: {},
    extraOperators: { [charId]: { skills: [{ index: 0, skillId }] } } });
  const entry = template.audio.sfx.units[charId];
  assert.equal(entry.skill.alts[0].rel, 'audio/sfx/player/p_skill/gun.mp3');
  assert.equal(entry.hits[0].alts[0].rel, 'audio/sfx/player/p_imp/impact.mp3');
});

test('every skill slot of the newly added operators plays its manifest activation cue', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
  const played = [];
  const audio = new AudioManager({ getManifest: () => manifest });
  audio.ctx = {};
  audio._play = (url, { unitKey }) => { if (unitKey === '1:skill') played.push(url.split('/').at(-1)); };
  for (const [spine, cues] of Object.entries({
    char_4217_makoto: ['p_skill_pskptldr', 'p_skill_pskptldr', 'p_skill_pskptldr'],
    char_4152_morphs: ['p_atk_ltfwdgmp_d', 'p_skill_ltfwdgmp_h', 'p_skill_ltfwdgmp_s'],
    char_4182_oblvns: ['p_skill_mjckyrdglsnt_d1', 'p_skill_mjckyrdslnt_h1', 'p_skill_mjckyrdslnt_s1'],
    char_4183_mortis: ['p_skill_mjcgtr_d', 'p_skill_mjcgtr_h1'],
    char_421_crow: ['p_imp_sickle_h', 'b_char_atkboost'],
    char_4169_caledo: ['p_atk_mrfgnt_d', 'p_skill_mrfgnt_h'],
    char_618_acrbot: ['a_bat_lrgmchsbl'],
    char_1037_amiya3: ['b_char_atkboost', 'p_atk_amdermicfld_h'],
    char_4078_bdhkgt: ['b_char_atkboost', 'p_atk_flywhl_h'],
  })) {
    for (const skillIndex of cues.keys()) {
      audio.setFieldUnits([{ id: 1, spine, side: 'ally', kind: 'chess', skillIndex }]);
      audio.handleBattleEvents([['skill', 1, 1]]);
    }
    assert.deepEqual(played.splice(0), cues.map(name => `${name}.mp3`), spine);
  }
});

test('Makoto keeps his Persona attack and impact sounds after the instant cast ends', () => {
  const spine = 'char_4217_makoto';
  const entry = { attack: '/normal.mp3', attacks: { 1: '/persona.mp3' }, hits: { 1: '/persona-hit.mp3' },
    skillFx: { 1: { personaStart: '/domain.mp3' }, 2: { personaChange: '/recovery-domain.mp3' } } };
  const audio = new AudioManager({ getManifest: () => ({ audio: { sfx: { units: { [spine]: entry } } } }) });
  audio.ctx = {};
  const played = [];
  audio._play = url => played.push(url);
  const units = [{ id: 1, spine, side: 'ally', skillIndex: 1 }, { id: 2, side: 'enemy' }];
  audio.setFieldUnits(units);
  audio.handleBattleEvents([
    ['skill', 1, 1], ['skill', 1, 0], ['fx', 'personaStart', 0, 0, { id: 1 }], ['atk', 1, 2, 'none'],
    ['fx', 'personaFinish', 0, 0, { id: 1 }], ['dmg', 2, 1, 'arts'], ['atk', 1, 2, 'none'],
  ]);
  assert.deepEqual(played.splice(0), ['/domain.mp3', '/persona.mp3', '/persona-hit.mp3', '/normal.mp3']);
  audio.setFieldUnits([{ ...units[0], form: 'Stand_S2' }, units[1]]);
  audio.handleBattleEvents([['atk', 1, 2, 'none'], ['fx', 'personaChange', 0, 0, { id: 1 }]]);
  assert.deepEqual(played.splice(0), ['/persona.mp3'], 'an initial Persona form restores the mode, and S2 has no change cue');
  audio.setFieldUnits([{ ...units[0], skillIndex: 2 }, units[1]]);
  audio.handleBattleEvents([['fx', 'personaChange', 0, 0, { id: 1 }]]);
  assert.deepEqual(played, ['/recovery-domain.mp3']);
});
