import { useEffect } from '../../vendor/hooks.module.js';
import { reducedMotion } from './device.js';

const DECAY_MS = 85;
const RELEASE_MAX_AGE_MS = 70;
const MAX_RELEASE_SPEED = 3; // px/ms

// Touch uses native scrolling. Mouse and pen can drag, and vertical wheel input scrolls sideways.
export function useHorizontalDrag(viewport, enabled = true, { inertia = false, ignore = '' } = {}) {
  useEffect(() => {
    const el = viewport.current;
    if (!enabled || !el) return;
    let drag = null;
    let dragFrame = 0;
    let frame = 0;
    let target = 0;
    let position = 0;
    let previousFrame = 0;
    let clickTimer = 0;
    let swallowClick = false;
    const clamp = left => Math.max(0, Math.min(el.scrollWidth - el.clientWidth, left));
    const canScroll = () => el.scrollWidth - el.clientWidth > 1;
    const ignored = e => ignore && e.target?.closest?.(ignore);
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const step = (now) => {
      if (reducedMotion()) { stop(); return; }
      target = clamp(target);
      const decay = Math.exp(-Math.max(0, now - previousFrame) / DECAY_MS);
      position = target + (position - target) * decay;
      previousFrame = now;
      if (Math.abs(target - position) < 0.5) {
        el.scrollLeft = target;
        frame = 0;
        return;
      }
      el.scrollLeft = position;
      frame = requestAnimationFrame(step);
    };
    const animateTo = (left) => {
      target = clamp(left);
      if (frame) return;
      position = el.scrollLeft;
      previousFrame = performance.now();
      if (Math.abs(target - position) >= 0.5) frame = requestAnimationFrame(step);
    };
    const onDown = (e) => {
      stop();
      if (drag || e.pointerType === 'touch' || e.button !== 0 || ignored(e)) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 1) return;
      const left = el.scrollLeft;
      drag = { id: e.pointerId, x: e.clientX, left, max, nextLeft: left, moved: false, time: e.timeStamp,
        sampleLeft: left, speed: 0 };
      // A clipped button may otherwise scroll into view as it receives focus on press.
      if (inertia && e.cancelable) e.preventDefault();
    };
    const writeDragPosition = () => {
      dragFrame = 0;
      el.scrollLeft = drag.nextLeft;
    };
    const onMove = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      let dx = e.clientX - drag.x;
      // Capturing on pointerdown retargets even a stationary click to the strip,
      // so its bond button never receives click whenever the list overflows.
      if (!drag.moved) {
        const threshold = inertia ? 2 : 4;
        if (Math.abs(dx) <= threshold) return;
        if (inertia) {
          const deadZone = Math.sign(dx) * threshold;
          drag.x += deadZone;
          dx -= deadZone;
        }
        el.classList.add('is-dragging');
        try { el.setPointerCapture(e.pointerId); } catch { /* moves still arrive */ }
      }
      drag.moved = true;
      drag.nextLeft = Math.max(0, Math.min(drag.max, drag.left - dx));
      if (inertia) {
        if (!dragFrame) dragFrame = requestAnimationFrame(writeDragPosition);
      } else {
        writeDragPosition();
      }
      const elapsed = e.timeStamp - drag.time;
      if (inertia && elapsed >= 8) {
        const speed = (drag.nextLeft - drag.sampleLeft) / Math.min(elapsed, RELEASE_MAX_AGE_MS);
        drag.speed = Math.max(-MAX_RELEASE_SPEED, Math.min(MAX_RELEASE_SPEED, speed));
        drag.sampleLeft = drag.nextLeft;
        drag.time = e.timeStamp;
      }
      if (e.cancelable) e.preventDefault();
    };
    const onUp = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { moved, time, speed } = drag;
      if (dragFrame) {
        cancelAnimationFrame(dragFrame);
        writeDragPosition();
      }
      drag = null;
      el.classList.remove('is-dragging');
      if (!moved) return;
      if (e.type !== 'pointerup') return;
      swallowClick = true;
      clearTimeout(clickTimer);
      clickTimer = setTimeout(() => { swallowClick = false; }, 0);
      if (inertia && e.timeStamp - time < RELEASE_MAX_AGE_MS && Math.abs(speed) >= 0.1 && !reducedMotion()) {
        animateTo(el.scrollLeft + speed * DECAY_MS);
      }
    };
    const onClick = (e) => {
      if (!swallowClick) {
        if (inertia && e.detail && e.pointerType === 'mouse') e.target?.closest?.('button')?.focus({ preventScroll: true });
        return;
      }
      swallowClick = false;
      e.stopPropagation();
      e.preventDefault();
    };
    const onWheel = (e) => {
      if (!e.cancelable || !canScroll() || e.ctrlKey || ignored(e) || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) { stop(); return; }
      if (drag?.moved) { e.preventDefault(); return; }
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1);
      const animated = inertia && !reducedMotion();
      const anchor = animated && frame && Math.sign(target - position) === Math.sign(delta) ? target : el.scrollLeft;
      const next = clamp(anchor + delta);
      if (next === el.scrollLeft && !frame) return;
      e.preventDefault();
      if (animated) animateTo(next);
      else { stop(); el.scrollLeft = next; }
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    el.addEventListener('lostpointercapture', onUp);
    el.addEventListener('click', onClick, true);
    el.addEventListener('keydown', stop);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      el.removeEventListener('lostpointercapture', onUp);
      el.removeEventListener('click', onClick, true);
      el.removeEventListener('keydown', stop);
      el.removeEventListener('wheel', onWheel);
      el.classList.remove('is-dragging');
      cancelAnimationFrame(dragFrame);
      clearTimeout(clickTimer);
      stop();
    };
  }, [viewport, enabled, inertia, ignore]);
}
