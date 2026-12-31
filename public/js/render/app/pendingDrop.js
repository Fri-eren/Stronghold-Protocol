// A player's drop the server has not echoed yet (render/app.js `pending`): the piece stays on the slot it was dropped
// on until a state shows it standing there. An older state — one the server built before it applied the drop — must
// never pull the piece back to where it came from: that pull-back is the visible "the board undid my placement" of a
// link whose round trip is longer than the gap between two states (a deployed server, a phone on mobile data), and it
// is what this rule removes. The hold ends when
//   * the state shows the piece on the drop's slot (the server applied it),
//   * the server answered the drop itself (render/app.js settlePending / cancelPending: an error, or an ok whose state
//     may still be a frame away),
//   * the piece is gone from the state (sold, merged, consumed), or
//   * `expireAt` passed — the answer never confirmed the slot (a rejected drop, a swap that put the piece elsewhere).
// Pure so test/render/pending-drop.test.js pins the rule without a renderer.
//
// Only drag-and-drop has a hold. The direction step's own hold (screens/game.js heldRef + view.holdPiece) ends on the
// same rule — the state showing the piece on the tile — and the DOM fallback (ui/fallbackField.js) re-renders from the
// state alone, so a drop there still shows the server's answer.

/**
 * A drop target (the protocol's `to`: { area: 'board', row, col } | { area: 'hand', idx }) → the slot it names, or null
 * for anything that is not a holdable slot (outside, temp, malformed).
 * @param {{ area?: string, row?: number, col?: number, idx?: number } | null | undefined} target
 * @returns {{ board: { row: number, col: number } | null, idx: number | null } | null}
 */
export function dropSlot(target) {
  if (!target || typeof target !== 'object') return null;
  if (target.area === 'board') {
    return Number.isInteger(target.row) && Number.isInteger(target.col)
      ? { board: { row: target.row, col: target.col }, idx: null }
      : null;
  }
  if (target.area === 'hand' || target.area === 'temp') {
    return Number.isInteger(target.idx) ? { board: null, idx: target.idx,
      ...(Number.isInteger(target.benchSlot) ? { benchSlot: target.benchSlot } : {}) } : null;
  }
  return null;
}

/**
 * Does a state entry of a prep piece (`{ area, row?, col?, idx? }`) stand on the slot `hold` names?
 * @param {{ area?: string, row?: number, col?: number, idx?: number } | null | undefined} entry
 * @param {{ board: { row: number, col: number } | null, idx: number | null } | null | undefined} hold
 * @returns {boolean}
 */
export function standsOnDrop(entry, hold) {
  if (!entry || !hold) return false;
  if (hold.board) return entry.area === 'board' && entry.row === hold.board.row && entry.col === hold.board.col;
  return (entry.area === 'hand' || entry.area === 'temp') && entry.idx === hold.idx
    && (hold.benchSlot === undefined || (entry.piece?.benchSlot ?? entry.benchSlot) === hold.benchSlot);
}

/**
 * Whether a state that arrived while `hold` is pending may move the piece: 'hold' — the state predates the drop, keep
 * the piece where the player put it; 'settle' — the state decides (it stands on the slot, the piece is gone, or the
 * hold expired without the slot ever being confirmed).
 * @param {{ board?: object | null, idx?: number | null, expireAt?: number } | null | undefined} hold
 * @param {{ area?: string, row?: number, col?: number, idx?: number } | null | undefined} entry the piece in that state
 * @param {number} now ms (performance.now())
 * @returns {'hold' | 'settle'}
 */
export function dropDecision(hold, entry, now) {
  if (!hold || !entry) return 'settle';
  if (standsOnDrop(entry, hold)) return 'settle';
  return Number.isFinite(hold.expireAt) && now >= hold.expireAt ? 'settle' : 'hold';
}
