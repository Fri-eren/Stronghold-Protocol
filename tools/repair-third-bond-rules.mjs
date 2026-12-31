// Restore omitted draw metadata. Weight: decoded client activity_table bond field 11.
import fs from 'node:fs';
import { isCoreBond } from '../public/js/ui/loadoutGrouping.js';
const file = new URL('../data/versions/act3autochess-v3_1/bonds.json', import.meta.url);
const source = JSON.parse(fs.readFileSync(new URL('./versions/third-bond-rules.json', import.meta.url), 'utf8'));
const bonds = JSON.parse(fs.readFileSync(file, 'utf8'));
for (const [id, bond] of Object.entries(bonds)) {
  if (!Object.hasOwn(source.weights, id)) throw new Error(`Missing third-season bond weight: ${id}`);
  bond.weight = source.weights[id];
  bond.isCore = isCoreBond(bond);
  bond.bondOrder = Object.keys(source.weights).indexOf(id) + 1;
}
fs.writeFileSync(file, JSON.stringify(bonds, null, 2) + '\n');
console.log(`Restored draw metadata for ${Object.keys(bonds).length} third-season bonds`);
