/** Fade only the tail as the pointer moves farther from the portrait. */
export function strategyArrow(length, radius) {
  const start = radius + 8;
  const visible = length - start;
  const tailOpacity = Math.max(.015, .55 * Math.exp(-Math.max(0, length - 100) / 320));
  if (visible < 10) return { path: '', start, tailOpacity };
  const head = Math.min(44, visible * .7);
  const neck = length - head;
  const shoulder = Math.max(start, neck - 5);
  const shaft = Math.min(15, Math.max(3, visible * .13));
  const wing = Math.min(34, Math.max(8, visible * .45));
  return { start, tailOpacity, path: `M ${start} -4 L ${neck} ${-shaft} L ${shoulder} ${-wing} L ${length} 0 L ${shoulder} ${wing} L ${neck} ${shaft} L ${start} 4 Z` };
}
