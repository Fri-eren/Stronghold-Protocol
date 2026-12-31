import { useLayoutEffect } from '../../vendor/hooks.module.js';

// Keep bottom controls clear of the shop, including changes to cards, text size and toolbar buttons.
// Future bottom HUD panels can opt in with data-hud-bottom-blocker.
export function useHudCornerLayout(hudRef) {
  useLayoutEffect(() => {
    const hud = hudRef.current;
    const corner = hud?.querySelector('.gm__corner');
    if (!hud || !corner) return undefined;
    let frame = 0;
    let lift = 0;
    const measure = () => {
      frame = 0;
      const rect = corner.getBoundingClientRect();
      const base = { left: rect.left, right: rect.right, top: rect.top + lift, bottom: rect.bottom + lift };
      let next = 0;
      for (const panel of hud.querySelectorAll('.shopbar__row, .shopbar-tab, [data-hud-bottom-blocker]')) {
        const block = panel.getBoundingClientRect();
        if (!block.width || !block.height || block.right + 8 <= base.left || block.left >= base.right + 8) continue;
        if (block.bottom + 8 > base.top) next = Math.max(next, base.bottom - block.top + 8);
      }
      next = Math.max(0, Math.ceil(next));
      if (next !== lift) {
        lift = next;
        hud.style.setProperty('--gm-corner-lift', `${lift}px`);
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const sizes = new ResizeObserver(schedule);
    const observe = () => {
      sizes.disconnect();
      for (const el of [hud, corner, ...hud.querySelectorAll('.shopbar__row, .shopbar-tab, [data-hud-bottom-blocker]')]) sizes.observe(el);
      schedule();
    };
    const children = new MutationObserver(observe);
    children.observe(hud, { childList: true });
    children.observe(corner, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    observe();
    cancelAnimationFrame(frame);
    measure();
    return () => {
      sizes.disconnect();
      children.disconnect();
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
      hud.style.removeProperty('--gm-corner-lift');
    };
  }, [hudRef]);
}
