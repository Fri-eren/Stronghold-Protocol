// Repair the attack classification of the third-season chess records from the official character table.
//
// The third-season import left `dmgType: 'phys'` on 35 records whose official trait / sub-profession attacks with arts
// (术战者, 核心术师, 本源术师, 凝滞师, 阵法术师, 散射手 …; the default data has none of these). The record fields are what
// the sim's unit profile starts from, so those operators dealt physical damage in battle while their card says 法术伤害.
//
// This tool recomposes each record with the shared official builders (same path as repair-third-modules) and copies the
// four classification fields the builder derives from the official data: dmgType, attackKind, projectile, canHitFly.
//
//   node tools/repair-third-attack-types.mjs [official/excel目录] [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOfficialUnitBuilders } from '../server/plugins/officialUnitBuilder.js';
import { FULL_RANK } from '../shared/potential.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const FIELDS = ['dmgType', 'attackKind', 'projectile', 'canHitFly'];

export function repairThirdAttackTypes(excelDir = path.resolve(root, '../gamedata/official/excel'), { check = false } = {}) {
  const [charTable, skillTable, rangeTable, uniequip, battleEquip] = ['character_table', 'skill_table', 'range_table', 'uniequip_table', 'battle_equip_table'].map(name => read(path.join(excelDir, name + '.json')));
  for (const file of ['third-guard-amiya.json', 'third-medic-amiya.json']) Object.assign(charTable, read(path.join(root, 'tools/versions', file)).patchChars);
  const ctx = { charTable, skillTable, rangeTable, uniequip, battleEquip, ac:{}, research:{}, potRank:FULL_RANK };
  const builders = createOfficialUnitBuilders();
  const target = path.join(root, 'data/versions/act3autochess-v3_1/chess.json');
  const chess = read(target);
  if (!check) {
    const backup = path.join(root, '.cache/third-attack-types-backup/chess.json');
    fs.mkdirSync(path.dirname(backup), { recursive:true });
    if (!fs.existsSync(backup)) fs.copyFileSync(target, backup);
  }
  const changed = new Map();
  const sample = [];
  for (const c of Object.values(chess)) {
    if (!c || c.isDiy || !c.charId) continue;
    const charId = c.charId;
    if (!charTable[charId]) continue;
    const skillIndex = c.skill?.index ?? c.backup?.skillIndex ?? 0;
    const form = builders.buildUnitForm(ctx, charId, c.status, { chessId:c.baseId, skillIndex });
    for (const field of FIELDS) {
      if (form[field] === undefined || form[field] === c[field]) continue;
      changed.set(field, (changed.get(field) || 0) + 1);
      if (sample.length < 15) sample.push(c.chessId + ' ' + c.name + ': ' + field + ' ' + JSON.stringify(c[field]) + ' -> ' + JSON.stringify(form[field]));
      if (!check) c[field] = form[field];
    }
  }
  if (!check) fs.writeFileSync(target, JSON.stringify(chess, null, 2) + '\n');
  return { fields: Object.fromEntries(changed), sample };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2).filter(a => a !== '--check');
  console.log(JSON.stringify(repairThirdAttackTypes(args[0], { check: process.argv.includes('--check') }), null, 1));
}
