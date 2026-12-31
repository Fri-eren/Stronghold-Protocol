// User-confirmed grant-only operators: never loadout slots or shop stock, regardless of imported visibility flags.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const isGrantOnlyOperator = charId => charId === 'char_616_pithst' || charId === 'char_618_acrbot';

export function repairThirdVisibility() {
  const dir = fileURLToPath(new URL('../data/versions/act3autochess-v3_1/', import.meta.url));
  const chessFile = path.join(dir, 'chess.json'), bondFile = path.join(dir, 'bonds.json');
  const chess = JSON.parse(fs.readFileSync(chessFile, 'utf8'));
  const bonds = JSON.parse(fs.readFileSync(bondFile, 'utf8'));
  const changed = [];
  for (const c of Object.values(chess)) {
    if (!isGrantOnlyOperator(c.charId)) continue;
    if (!c.isHidden || c.visible !== false) changed.push(c.chessId);
    c.isHidden = true;
    c.visible = false;
  }
  // Keep native membership for owned gifts; only the always-visible catalogue excludes hidden operators.
  for (const b of Object.values(bonds)) if (Array.isArray(b.visibleMembers)) {
    b.visibleMembers = b.visibleMembers.filter(id => !chess[id]?.isHidden && chess[id]?.visible !== false);
  }
  fs.writeFileSync(chessFile, JSON.stringify(chess, null, 2) + '\n');
  fs.writeFileSync(bondFile, JSON.stringify(bonds, null, 2) + '\n');
  return { changed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(repairThirdVisibility(), null, 2));
}
