// Restore only anti-air metadata from the same classification used by the full data builder.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyAttack } from './lib/attack-classification.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

export function repairAirTargeting(chess, characters) {
  const changes = [];
  for (const [id, record] of Object.entries(chess)) {
    const character = characters[record.charId];
    if (!character) continue;
    const { canHitFly } = classifyAttack(character, record.trait?.desc || '');
    if (record.canHitFly === canHitFly) continue;
    changes.push({ id, name: record.name, from: record.canHitFly, to: canHitFly });
    record.canHitFly = canHitFly;
  }
  return changes;
}

export function repairThirdTargeting(excelDir = path.resolve(root, '../gamedata/official/excel')) {
  const target = path.join(root, 'data/versions/act3autochess-v3_1/chess.json');
  const chess = JSON.parse(fs.readFileSync(target, 'utf8'));
  const characters = JSON.parse(fs.readFileSync(path.join(excelDir, 'character_table.json'), 'utf8'));
  const changes = repairAirTargeting(chess, characters);
  if (changes.length) fs.writeFileSync(target, JSON.stringify(chess, null, 2) + '\n');
  return { repaired: changes.length, changes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(repairThirdTargeting(process.argv[2]), null, 2));
}
