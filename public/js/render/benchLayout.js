import { GEO } from '../../../shared/constants.js';
import { assignBenchSlots, benchKind, benchTile, benchCapacity, freeBenchIndex } from '../../../shared/benchSlots.js';

// Visual slots are independent of the authoritative hand indices. Equipment uses
// the five equipment pads; protocol moves continue to use the original indices.
export function benchLayout(hand = [], temp = []) {
  const slots = new Map();
  const copy = hand.map(p => p ? { ...p } : null);
  assignBenchSlots(copy);
  copy.forEach((piece, idx) => {
    if (!piece) return;
    slots.set(`hand:${idx}`, benchTile(piece.benchSlot, benchKind(piece), temp.some(Boolean)));
  });
  temp.forEach((piece, idx) => {
    if (piece && idx < GEO.TEMP_SIZE) slots.set(`temp:${idx}`, {
      // [ASSUMED] Overflow uses a separate strip to the right of the five
      // equipment pads, without covering the first deployment row (row 9).
      row: GEO.TEMP_ROW, col: GEO.TEMP_C0 + GEO.TEMP_SIZE + 1 + idx,
    });
  });
  return slots;
}

export function benchSlotAt(slots, x, y) {
  if (y < GEO.HAND_ROW - 0.5 || y > GEO.TEMP_ROW + 0.5) return null;
  let best = null, distance = Infinity;
  for (const [key, tile] of slots) {
    const dx = Math.abs(x - tile.col), dy = Math.abs(y - tile.row);
    if (dx > 0.5 || dy > 0.48) continue;
    const d = dx * dx + dy * dy;
    if (d < distance) {
      const [area, idx] = key.split(':');
      best = { area, idx: Number(idx) }; distance = d;
    }
  }
  return best;
}

// Region checks precede slot lookup: moving an operator across the equipment
// pads must cancel even when an equipment slot refers to a valid hand index.
export function benchDropSlot(slots, hand, x, y, kind, movingUid) {
  if (y < GEO.HAND_ROW - 0.5 || y > GEO.TEMP_ROW + 0.5) return undefined;
  const equipment = y >= GEO.TEMP_ROW - 0.5;
  // Equipment dropped on an operator is an equip intent, without a benchSlot.
  if (!equipment && kind === 'item') {
    const hit = benchSlotAt(slots, x, y);
    return hit?.area === 'hand' && hand[hit.idx]?.kind === 'chess' ? hit : null;
  }
  if (equipment !== (kind === 'item')) return null;
  if (equipment && (x < GEO.TEMP_C0 - 0.5 || x > GEO.TEMP_C0 + GEO.TEMP_SIZE - 0.5)) return null;
  const benchSlot = equipment ? Math.round(x - GEO.TEMP_C0) : Math.round(x);
  if (benchSlot < 0 || benchSlot >= benchCapacity(kind)) return null;
  const own = movingUid == null ? -1 : hand.findIndex(p => p?.uid === movingUid);
  const occupied = [...slots].find(([key, tile]) => key.startsWith('hand:')
    && Math.abs(tile.row - benchTile(benchSlot, equipment ? 'item' : 'operator').row) < 0.15
    && Math.abs(tile.col - benchTile(benchSlot, equipment ? 'item' : 'operator').col) < 0.15);
  const idx = own >= 0 ? own : occupied ? Number(occupied[0].split(':')[1])
    : freeBenchIndex(hand, kind);
  return idx >= 0 ? { area: 'hand', idx, benchSlot } : null;
}

export function scoutBenchLayout(units = []) {
  const groups = new Map(), positions = new Map();
  for (const unit of units) {
    if (!['hand', 'temp'].includes(unit.area)) continue;
    const key = unit.ownerId || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(unit);
  }
  for (const group of groups.values()) {
    const boss = group[0].y < GEO.HAND_ROW;
    const right = boss && group[0].x > 10;
    const hand = [], temp = [], indices = new Map();
    for (const unit of group) {
      const col = right ? 20 - unit.x : unit.x;
      const idx = unit.area === 'temp' ? col - GEO.TEMP_C0 : col;
      if (!Number.isInteger(idx) || idx < 0) continue;
      (unit.area === 'hand' ? hand : temp)[idx] = { kind: unit.kind === 'item' ? 'item' : 'chess', benchSlot: unit.benchSlot };
      indices.set(unit.id, `${unit.area}:${idx}`);
    }
    const layout = benchLayout(hand, temp);
    for (const [id, key] of indices) {
      const tile = layout.get(key);
      if (tile) positions.set(id, { x: right ? 20 - tile.col : tile.col, y: tile.row - (boss ? 7 : 0) });
    }
  }
  return positions;
}
