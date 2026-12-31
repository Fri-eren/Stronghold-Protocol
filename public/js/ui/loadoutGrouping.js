// Older records mark core bonds explicitly; the third-season client records use IDs.
const CORE = new Set(['yanShip', 'sargonShip', 'victoriaShip', 'kjeragShip', 'lateranoShip', 'egirShip', 'siracusaShip', 'kazimierzShip', 'ursusShip', 'iberiaShip', 'lethaniaShip']);
export const isCoreBond = bond => typeof bond?.isCore === 'boolean' ? bond.isCore : CORE.has(bond?.bondId);

export function loadoutBonds(records, roster) {
  const used = new Set(roster.flatMap(c => c.bonds || []));
  return records.filter(b => b && used.has(b.bondId))
    .map((bond, order) => ({ bond, order }))
    .sort((a,b) => Number(isCoreBond(b.bond))-Number(isCoreBond(a.bond)) || (a.bond.bondOrder ?? a.order)-(b.bond.bondOrder ?? b.order))
    .map(entry => entry.bond);
}
