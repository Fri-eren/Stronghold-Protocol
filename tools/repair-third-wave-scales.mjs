// Rebuild the third-season co-op curve from the local client blackboards and measured round order.
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { decodeThirdEffects } from './repair-third-effects.mjs';

// Source: Stronghold-Protocol upstream v0.4.1, docs/history/0.4.0.md §37.353, §37.359, §37.376.
const schedules = {
  mode_multi_funny: ['4', '2', null, null, null, '2', null, null, null, null, null, '3', null, null],
  mode_multi_normal: ['4', '7', null, '7', '2', '2', '12', '14', '13', '2', '13', '13', '20', null, '2'],
  mode_multi_hard: ['7', '7', null, '7', '2_2', '7', '7', null, '2_2', '2_2', '7', '2_3', '21', '21', '2'],
  mode_multi_abyss: ['8', '6', '1', '7', '2_2', '7', '7', '9', '16', '2_2', '8', '10', '15', '7', '2_2'],
};
const exclusionEffects = {
  mode_multi_funny: '4',
  mode_multi_normal: '4',
  mode_multi_hard: '7',
  mode_multi_abyss: '8',
};
const dir = new URL('../data/versions/act3autochess-v3_1/', import.meta.url);
const source = new URL('../../gamedata/client/excel/activity_table071163', import.meta.url);
const effectId = (suffix) => `aceffect_enemy_${suffix}`;
const decimal = (value) => Number(value.toFixed(6));
const sourceArg = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
const { effects: blackboards } = decodeThirdEffects(fs.readFileSync(sourceArg || source));
const configFile = new URL('config.json', dir);
const effectsFile = new URL('effects.json', dir);
const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const effects = JSON.parse(fs.readFileSync(effectsFile, 'utf8'));
const commonId = effectId('4');
const commonExcludes = blackboards[commonId][0].bbStr.enemy_exclude;
const supplyExcludes = blackboards[effectId('2')][0].bbStr.enemy_exclude;

for (const suffix of new Set(Object.values(schedules).flat().filter(Boolean))) {
  const id = effectId(suffix);
  if (!effects[id] || !blackboards[id]?.length) throw new Error(`Missing round effect ${id}`);
  effects[id].buffs = blackboards[id].map(({ key, bb, bbStr }) => ({
    key, countType: 'NONE',
    bb: Object.fromEntries(Object.entries(bb).map(([name, value]) => [name, decimal(value)])),
    bbStr,
  }));
  const params = {};
  for (const { bb, bbStr } of effects[id].buffs) {
    for (const [name, value] of Object.entries({ ...bb, ...bbStr })) {
      if (!(name in params)) params[name] = value;
    }
  }
  effects[id].params = params;
}

for (const [modeId, schedule] of Object.entries(schedules)) {
  let atk = 1, hp = 1, speed = 1, supplyHp = 1, aspdAdd = 0, kAtk = 0, kHp = 0;
  const scale = config.modes[modeId].enemyScale;
  if (Object.keys(scale).length !== schedule.length) throw new Error(`Unexpected round count in ${modeId}`);
  schedule.forEach((suffix, i) => {
    for (const { key, bb, bbStr } of suffix ? effects[effectId(suffix)].buffs : []) {
      const supplyOnly = key === 'enemy_attribute_mul' && bb.max_hp != null && bb.atk == null;
      const excludes = supplyOnly ? supplyExcludes : commonExcludes;
      if (bbStr.enemy_exclude !== excludes) throw new Error(`Unexpected exclusions in ${effectId(suffix)}`);
      if (key === 'enemy_attribute_mul') {
        if (bb.atk != null) { atk *= bb.atk; kAtk++; }
        if (bb.max_hp != null) { hp *= bb.max_hp; kHp++; }
        if (supplyOnly) supplyHp *= bb.max_hp;
      } else if (key === 'enemy_attribute_add' && bb.attack_speed != null) {
        aspdAdd += bb.attack_speed;
      } else if (key === 'env_gbuff_new' && bbStr.key === 'enemy_move_speed_mul') {
        speed *= 1 + bb.move_speed;
      } else {
        throw new Error(`Unsupported round effect ${effectId(suffix)}: ${key}`);
      }
    }
    const round = i + 1;
    const next = {
      atk: decimal(atk), hp: decimal(hp), speed: decimal(speed), kAtk, kHp, aspdAdd,
      excludeEffect: effectId(exclusionEffects[modeId]),
      ...(supplyHp !== 1 ? { supplyHp: decimal(supplyHp) } : {}),
    };
    if (!isDeepStrictEqual(scale[round], next)) scale[round] = next;
  });
}

const check = process.argv.includes('--check');
for (const [file, data] of [[configFile, config], [effectsFile, effects]]) {
  const next = JSON.stringify(data, null, 2) + '\n';
  if (fs.readFileSync(file, 'utf8') === next) continue;
  if (check) {
    console.error(`Stale round data in ${file.pathname}`);
    process.exitCode = 1;
  } else {
    fs.writeFileSync(file, next);
  }
}
if (!process.exitCode) console.log('Third-season co-op round scales and effect blackboards verified.');
