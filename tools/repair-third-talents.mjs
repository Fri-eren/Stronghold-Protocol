// Rebuild the talents of every season-three chess record from the official character table at the record's own status.
//
// The third-season import only ever filled the elite (精英) records' talents (tools/repair-third-modules.mjs recomposes
// golden records); 112 of the 141 visible normal (普通) records therefore carried `talents: []` even though every one of
// those operators has a talent from 精英1 on (the second season's normal records all carry theirs). The battle sim reads
// the record's talents, so those normal forms silently lost their talents.
//
// This tool recomposes each record with the shared official builders (the same path repair-third-modules uses) and copies
// only the talent keys: `talents` and, for an elite record with an active module, `talentsBase`. Stats, trait, modules
// and skills are left to the other repair tools.
//
//   node tools/repair-third-talents.mjs [official/excel目录] [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOfficialUnitBuilders } from '../server/plugins/officialUnitBuilder.js';
import { composeUnitRecord } from '../shared/standIn.js';
import { FULL_RANK } from '../shared/potential.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

export function repairThirdTalents(excelDir = path.resolve(root, '../gamedata/official/excel'), { check = false } = {}) {
  const [charTable, skillTable, rangeTable, uniequip, battleEquip] = ['character_table', 'skill_table', 'range_table', 'uniequip_table', 'battle_equip_table'].map(name => read(path.join(excelDir, name + '.json')));
  // The story-only Amiya forms live in the official char_patch_table, not character_table.
  for (const file of ['third-guard-amiya.json', 'third-medic-amiya.json']) Object.assign(charTable, read(path.join(root, 'tools/versions', file)).patchChars);
  const ctx = { charTable, skillTable, rangeTable, uniequip, battleEquip, ac:{}, research:{}, potRank:FULL_RANK };
  const builders = createOfficialUnitBuilders();
  const target = path.join(root, 'data/versions/act3autochess-v3_1/chess.json');
  const chess = read(target);
  if (!check) {
    const backup = path.join(root, '.cache/third-talents-backup/chess.json');
    fs.mkdirSync(path.dirname(backup), { recursive:true });
    if (!fs.existsSync(backup)) fs.copyFileSync(target, backup);
  }
  let changed = 0, filledNormals = 0, total = 0;
  const diffs = [];
  for (const c of Object.values(chess)) {
    if (!c || c.isDiy || !c.charId) continue;
    const charId = c.charId;
    if (!charTable[charId]) continue;
    const skillIndex = c.skill?.index ?? c.backup?.skillIndex ?? 0;
    const form = builders.buildUnitForm(ctx, charId, c.status, { chessId:c.baseId, skillIndex });
    const moduleId = c.isGolden ? c.module?.id || c.uniEquipId || null : null;
    const composed = composeUnitRecord(c, builders.buildUnitHead(ctx, charId), form, { skillIndex, moduleId });
    if (!composed) throw new Error('Cannot compose ' + c.chessId);
    total++;
    const want = JSON.stringify(composed.talents ?? []);
    const have = JSON.stringify(c.talents ?? []);
    if (want !== have) {
      changed++;
      if (!c.isGolden && (c.talents || []).length === 0 && (composed.talents || []).length > 0) filledNormals++;
      if (diffs.length < 12) diffs.push(c.chessId + ' ' + c.name + ': ' + (c.talents || []).length + ' -> ' + (composed.talents || []).length);
      if (!check) c.talents = composed.talents;
    }
    if (!check && composed.talentsBase !== undefined) c.talentsBase = composed.talentsBase;
  }
  if (!check) fs.writeFileSync(target, JSON.stringify(chess, null, 2) + '\n');
  return { total, changed, filledNormals, sample: diffs };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2).filter(a => a !== '--check');
  console.log(JSON.stringify(repairThirdTalents(args[0], { check: process.argv.includes('--check') }), null, 1));
}
