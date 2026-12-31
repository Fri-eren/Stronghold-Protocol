// Rebuild every selectable season-three module using the shared official-data builders.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOfficialUnitBuilders } from '../server/plugins/officialUnitBuilder.js';
import { composeUnitRecord } from '../shared/standIn.js';
import { FULL_RANK } from '../shared/potential.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

export function repairThirdModules(excelDir = path.resolve(root, '../gamedata/official/excel'),
  patchFiles = [path.join(root, 'tools/versions/third-guard-amiya.json'), path.join(root, 'tools/versions/third-medic-amiya.json')]) {
  const [charTable, skillTable, rangeTable, uniequip, battleEquip] = ['character_table', 'skill_table', 'range_table', 'uniequip_table', 'battle_equip_table'].map(name => read(path.join(excelDir, name + '.json')));
  // The story-only Amiya forms live in the official char_patch_table, not character_table.
  for (const file of [].concat(patchFiles)) Object.assign(charTable, read(file).patchChars);
  if (!charTable.char_1037_amiya3) throw new Error('Official Medic Amiya template is required');
  const ctx = { charTable, skillTable, rangeTable, uniequip, battleEquip, ac:{}, research:{}, potRank:FULL_RANK };
  const builders = createOfficialUnitBuilders();
  const target = path.join(root, 'data/versions/act3autochess-v3_1/chess.json');
  const chess = read(target);
  const backup = path.join(root, '.cache/third-modules-backup/chess.json');
  fs.mkdirSync(path.dirname(backup), { recursive:true });
  if (!fs.existsSync(backup)) fs.copyFileSync(target, backup);
  let repaired = 0;
  for (const c of Object.values(chess)) {
    // User correction: the client's charShopChessDatas entry for chess_char_5_26 names charId char_002_amiya with
    // tmplId char_1037_amiya3 and module uniequip_002_amiya3 — the season's Amiya slot plays her MEDIC template
    // (医疗阿米娅). The remake has no tmplId support, so the record itself is built from the template.
    const amiya = c.baseId === 'chess_char_5_26_a';
    const charId = amiya ? 'char_1037_amiya3' : c.charId;
    if (!charTable[charId] || (!amiya && !c.isGolden)) continue;
    const skillIndex = amiya ? 1 : c.skill?.index ?? c.backup?.skillIndex ?? 0;
    const form = builders.buildUnitForm(ctx, charId, c.status, { chessId:c.baseId, skillIndex });
    const moduleId = c.isGolden ? amiya ? 'uniequip_002_amiya3' : c.module?.id || c.uniEquipId || null : null;
    // Preserve imported season-specific base stats except the incorrect Amiya body.
    if (!amiya) form.stats = structuredClone(c.statsBase || c.stats);
    if (form.modules) form.modules = form.modules.map(m => ({ ...m, isDefault:m.uniEquipId === moduleId }));
    const composed = composeUnitRecord(c, builders.buildUnitHead(ctx, charId), form, { skillIndex, moduleId });
    if (!composed) throw new Error('Cannot compose ' + c.chessId);
    const keys = amiya ? Object.keys(composed) : ['stats', 'statsBase', 'trait', 'traitBase', 'talents', 'talentsBase', 'modules', 'module', 'moduleNames'];
    for (const key of keys) if (composed[key] !== undefined) c[key] = composed[key];
    if (amiya) {
      c.uniEquipId = 'uniequip_002_amiya3';
      c.backup = { ...c.backup, charId, tmplId:charId, uniEquipId:c.uniEquipId, skillIndex };
      c.assets.skillIcon = c.skill.iconId;
    }
    repaired++;
  }
  fs.writeFileSync(target, JSON.stringify(chess, null, 2) + '\n');
  return { repaired, amiya:'char_1037_amiya3' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(repairThirdModules(process.argv[2], process.argv[3]));
}