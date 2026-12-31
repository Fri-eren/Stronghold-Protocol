import { GEO } from './constants.js';

export const benchKind = piece => piece?.kind === 'item' ? 'item' : 'operator';
export const benchCapacity = kind => kind === 'item' ? GEO.TEMP_SIZE : GEO.HAND_SIZE;
export const HAND_STORAGE_SIZE = GEO.HAND_SIZE + GEO.TEMP_SIZE;
export const separateBench = data => data?.config?.season === 'act3autochess';
export const handStorageSize = data => separateBench(data) ? HAND_STORAGE_SIZE : GEO.HAND_SIZE;

// Storage indices are protocol identities, not pad numbers. Each region has its
// own capacity even though pieces travel in the same hand array.
export function freeBenchIndex(hand = [], kind = 'chess') {
  const region = kind === 'item' ? 'item' : 'operator';
  // Historical versions retain their shared ten-slot hand contract.
  if (hand.length !== GEO.HAND_SIZE && hand.filter(p => p && benchKind(p) === region).length >= benchCapacity(kind)) return -1;
  for (let i = hand.length - 1; i >= 0; i--) if (!hand[i]) return i;
  return -1;
}

// Visual positions are independent of shared storage indices. Preserve holes and
// manual positions; newly gained pieces fill their own region from the right.
export function assignBenchSlots(hand = []) {
  const used = { item: new Set(), operator: new Set() };
  const pending = [];
  for (let idx = hand.length - 1; idx >= 0; idx--) {
    const piece = hand[idx];
    if (!piece) continue;
    const slots = used[benchKind(piece)];
    const size = hand.length === GEO.HAND_SIZE ? GEO.HAND_SIZE : benchCapacity(piece.kind);
    if (Number.isInteger(piece.benchSlot) && piece.benchSlot >= 0 && piece.benchSlot < size && !slots.has(piece.benchSlot)) slots.add(piece.benchSlot);
    else pending.push(piece);
  }
  for (const piece of pending) {
    const slots = used[benchKind(piece)];
    const size = hand.length === GEO.HAND_SIZE ? GEO.HAND_SIZE : benchCapacity(piece.kind);
    const candidates = Array.from({ length: size }, (_, i) => size - 1 - i);
    if (piece.kind === 'item' && size > GEO.TEMP_SIZE) candidates.sort((a, b) => Number(a >= GEO.TEMP_SIZE) - Number(b >= GEO.TEMP_SIZE));
    const slot = candidates.find(i => !slots.has(i));
    piece.benchSlot = slot; slots.add(slot);
  }
}

export function benchTile(slot, kind) {
  return kind === 'item'
    ? { row: GEO.TEMP_ROW + (slot >= GEO.TEMP_SIZE ? 0.25 : 0), col: GEO.TEMP_C0 + slot % GEO.TEMP_SIZE + (slot >= GEO.TEMP_SIZE ? 0.24 : 0) }
    : { row: GEO.HAND_ROW, col: slot };
}
