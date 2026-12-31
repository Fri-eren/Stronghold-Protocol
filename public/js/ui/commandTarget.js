import { GEO } from '../../../shared/constants.js';

const inPolygon = (x, y, points) => {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

/** Resolve the rendered target, not a caller-selected chess id or a screen coordinate trusted by the server. */
export function commandTarget(view, type, x, y, pieces = []) {
  const overlays = [...document.querySelectorAll('.strategy-aim')];
  const previous = overlays.map(el => el.style.pointerEvents);
  overlays.forEach(el => { el.style.pointerEvents = 'none'; });
  try {
    const node = document.elementFromPoint(x, y);
    if (type === 'shopChess' || type === 'shopItem') {
      const card = node?.closest?.('[data-shop-slot]');
      return card ? { slot: Number(card.dataset.shopSlot) } : null;
    }
    if (type === 'operator') {
      const uid = view?.pieceAtClientPoint?.(x, y);
      if (Number.isInteger(uid)) return { uid };
      if (!node?.closest?.('.gm__field')) return null;
      // A model's body extends above its ground tile. Accept its visible body as well as its tile.
      const matches = pieces.filter(p => p?.kind === 'chess').map(p => ({ uid: p.uid, rect: view?.pieceScreenRect?.(p.uid) }))
        .filter(({ rect: r }) => r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
        .sort((a, b) => b.rect.bottom - a.rect.bottom);
      return matches.length ? { uid: matches[0].uid } : null;
    }
    if (!node?.closest?.('.gm__field')) return null;
    for (let row = 0; row < GEO.ROWS; row++) for (let col = 0; col < GEO.COLS; col++) {
      const tile = view?.tileScreen?.(row, col);
      if (tile?.poly && inPolygon(x, y, tile.poly)) return { row, col };
    }
    return null;
  } finally { overlays.forEach((el, i) => { el.style.pointerEvents = previous[i]; }); }
}
