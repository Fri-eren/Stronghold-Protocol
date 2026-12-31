// Classify the original Chinese command description, never the localized UI copy.
export function bandCommand(band, currentCost = null) {
  const text = String(band?.desc || band?.descRaw || '').replace(/<@[^>]*>|<\/>/g, '');
  const mode = /拖拽使用|拖曳使用/.test(text) ? 'drag' : /点击使用|點擊使用/.test(text) ? 'click' : 'passive';
  const printed = text.match(/消耗\s*(\d+)/);
  const cost = Number.isInteger(currentCost) && currentCost >= 0 ? currentCost : printed ? Number(printed[1]) : null;
  const target = /选择一个可用地块/.test(text) ? 'tile'
    : /选择.*调度中心.*装备/.test(text) ? 'shopItem'
      : /选择.*调度中心.*干员/.test(text) ? 'shopChess' : 'operator';
  return { mode, cost: mode === 'passive' ? null : cost, target };
}
