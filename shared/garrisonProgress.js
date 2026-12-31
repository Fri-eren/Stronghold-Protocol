export const GARRISON_UPGRADE_COUNTER_PREFIX = 'gar:upgrade:';

const num = (v, fallback = 0) => (typeof v === 'number' && Number.isFinite(v)
  ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : fallback);

/** Value of the next trigger after `times` completed triggers. Infinity gives the preview's maximum. */
export function garrisonUpgradeAmount(effectKey, bb, times) {
  let repeats;
  switch (effectKey) {
    case 'SERVER_ADD_BOND_UPGRADE_LAYER': repeats = 1; break;
    case 'SERVER_GAIN_FREE_REFRESH_UPGRADE_COUNT': repeats = Math.max(1, num(bb?.n, 1)); break;
    default: return null;
  }
  const step = num(bb?.delta_count, 1);
  return num(bb?.count, 1) + Math.min(num(bb?.max_count), step === 0 ? 0 : Math.floor(times / repeats) * step);
}
