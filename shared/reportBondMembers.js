/** Visible report members: one normal card per operator, in descending tier order. */
export function reportBondMembers(bond, roster) {
  const list = Array.isArray(roster) ? roster : Object.values(roster || {});
  const explicit = Array.isArray(bond?.visibleMembers) && bond.visibleMembers.length
    ? bond.visibleMembers : Array.isArray(bond?.members) && bond.members.length ? bond.members : null;
  const ids = explicit ? new Set(explicit) : null;
  const seen = new Set();
  return list.filter(c => {
    if (!c || c.isGolden || c.isDiy || c.isHidden || c.visible === false) return false;
    if (ids ? !ids.has(c.chessId) : !c.bonds?.includes(bond?.bondId)) return false;
    const identity = c.charId || c.baseId || c.chessId;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  }).sort((a, b) => (b.tier - a.tier)
    || ((a.shopSortId ?? 999) - (b.shopSortId ?? 999))
    || String(a.chessId).localeCompare(String(b.chessId)));
}
