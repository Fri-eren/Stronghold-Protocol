// Keep movement and click poses on the same native cursor surface.
import { data, localAsset } from '../data.js';

// Calibrated from equal-resolution official/local screenshots (110x127 vs 122x142).
const VISUAL_SCALE = 0.9;
const HAND_CURSORS = new Set(['auto', 'default', 'pointer']);
const SYSTEM_CONTROLS = 'textarea, select, iframe, [contenteditable]:not([contenteditable="false"]), input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])';

let enabled = false, generation = 0, source = null, active = null, owner = null, detach = null;
let frames = null, frameSize = '', frameRequest = 0, appliedImage = null;
let region = null, needsHitTest = false;
let point = null, mousePresent = false, dragging = false, markedTarget = null, pressPoint = null;
let pose = 0, transition = null, raf = null;

function markTarget(target) {
  if (markedTarget === target) return;
  markedTarget?.removeAttribute('data-sp-hand-cursor');
  markedTarget = target;
  target?.setAttribute('data-sp-hand-cursor', '');
}
function useNativeImage(image) {
  if (appliedImage === image) return;
  appliedImage = image;
  const style = owner?.doc.documentElement.style;
  if (!style) return;
  if (image) style.setProperty('--sp-hand-image', image);
  else style.removeProperty('--sp-hand-image');
}
function stopAnimation() {
  if (raf != null) globalThis.cancelAnimationFrame?.(raf);
  raf = transition = null; needsHitTest = false;
  pose = 0;
}
function suspend() {
  mousePresent = false; point = pressPoint = region = null;
  stopAnimation(); markTarget(null);
}
function clearFrames() {
  frameRequest++;
  frames = region = null;
  frameSize = '';
  markTarget(null);
  useNativeImage(null);
}

async function prepareFrames() {
  if (!active || !owner) return;
  const { image, w, h, count, meta } = active;
  const viewportScale = meta.extractVersion === 2
    ? meta.defaultScale * VISUAL_SCALE * (owner.win.innerWidth || meta.referenceWidth) / meta.referenceWidth : 1;
  const scale = Math.min(viewportScale, 128 / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
  const x = Math.max(0, Math.min(width - 1, Math.round((meta.hotspot?.[0] ?? 3) * scale)));
  const y = Math.max(0, Math.min(height - 1, Math.round((meta.hotspot?.[1] ?? 2) * scale)));
  const size = `${width}x${height}:${x},${y}`;
  if (frameSize === size) return;
  frameSize = size;
  const request = ++frameRequest;
  try {
    const frame = owner.doc.createElement('canvas');
    frame.width = width; frame.height = height;
    const ctx = frame.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    const prepared = Array.from({ length: count }, (_, i) => {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(image, i * w, 0, w, h, 0, 0, width, height);
      const decoded = new globalThis.Image();
      decoded.src = frame.toDataURL();
      return { decoded, cursor: `url("${decoded.src}") ${x} ${y}` };
    });
    await Promise.all(prepared.map(frame => frame.decoded.decode?.()));
    if (request !== frameRequest) return;
    // Keep decoded images alive and offer the resting hand if the browser cannot use a pose.
    const resting = prepared[0].cursor;
    frames = prepared.map(({ decoded, cursor }, i) => ({ decoded, value: i ? `${cursor}, ${resting}, default` : `${resting}, default` }));
    schedule(true);
  } catch { /* Keep the last usable frames, or let the system cursor show. */ }
}

function handRegion(target, recheck) {
  if (!target?.isConnected) return false;
  if (!recheck && region?.target === target) return region.hand;
  markTarget(null);
  const hand = !target.closest(SYSTEM_CONTROLS) && HAND_CURSORS.has(owner.win.getComputedStyle(target).cursor);
  region = { target, hand };
  return hand;
}
function draw(recheck = false) {
  if (!enabled || !frames || !point || !mousePresent || dragging || pressPoint?.moved || owner.doc.hidden || owner.doc.pointerLockElement
      || point.x < 0 || point.y < 0) {
    markTarget(null); return;
  }
  if (recheck) point.target = owner.doc.elementFromPoint(point.x, point.y);
  const { target } = point;
  if (!handRegion(target, recheck)) { markTarget(null); return; }
  useNativeImage(frames[Math.round(pose * (frames.length - 1))].value);
  markTarget(target);
}
function advance(now) {
  if (!transition) return;
  const t = Math.min(1, Math.max(0, (now - transition.start) / transition.duration));
  pose = transition.from + (transition.to - transition.from) * t * t * (3 - 2 * t);
  if (t === 1) transition = null;
}
function present(recheck) {
  try { draw(recheck); } catch {
    // Restore the system cursor if rendering becomes unavailable.
    active = null; transition = null; clearFrames();
  }
}
function tick(now) {
  raf = null;
  advance(now);
  const recheck = needsHitTest;
  needsHitTest = false;
  present(recheck);
  if (transition) schedule();
}
function schedule(recheck = false) {
  if (recheck) needsHitTest = true;
  if (!enabled || raf != null) return;
  if (globalThis.requestAnimationFrame) raf = globalThis.requestAnimationFrame(tick);
  else tick(globalThis.performance?.now() ?? Date.now());
}
function animate(to) {
  if (!frames || frames.length < 2 || transition?.to === to) return;
  const now = globalThis.performance?.now() ?? Date.now();
  advance(now); transition = null;
  if (owner.win.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !globalThis.requestAnimationFrame) pose = to;
  else if (pose !== to) transition = { from: pose, to, start: now, duration: to ? active.meta.pressMs : active.meta.releaseMs };
  schedule();
}
function mouse(event) {
  if (event.pointerType !== 'mouse') { suspend(); return false; }
  if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return false;
  mousePresent = true;
  point = { x: event.clientX, y: event.clientY,
    target: event.composedPath?.().find(node => node?.nodeType === 1) || event.target };
  if (pressPoint && event.type === 'pointermove' && Math.hypot(point.x - pressPoint.x, point.y - pressPoint.y) > 5) pressPoint.moved = true;
  if (!(event.buttons & 1)) pressPoint = null;
  // Repair a mouse-up that happened outside the document without restarting a release.
  if (!(event.buttons & 1) && (pose || transition?.to === 1)) animate(0);
  present(false); return true;
}
function bind() {
  if (detach || !globalThis.document?.addEventListener) return;
  const doc = globalThis.document, win = doc.defaultView || globalThis;
  owner = { doc, win };
  const off = [];
  const on = (target, name, listener) => {
    target.addEventListener(name, listener, { capture: true, passive: true });
    off.push(() => target.removeEventListener(name, listener, true));
  };
  on(doc, 'pointermove', mouse);
  on(doc, 'pointerover', mouse);
  on(doc, 'pointerdown', e => {
    if (!mouse(e) || e.button !== 0) return;
    pressPoint = { x: point.x, y: point.y, moved: false };
    animate(1);
  });
  on(doc, 'pointerup', e => { if (mouse(e) && e.button === 0) animate(0); });
  on(doc, 'pointerout', e => {
    // Removing a clicked DOM node can produce relatedTarget:null inside the viewport.
    // Do not mistake it for leaving the window and flash the native cursor on every click.
    if (!e.relatedTarget && (e.target === doc.documentElement || e.clientX < 0 || e.clientY < 0
        || e.clientX >= win.innerWidth || e.clientY >= win.innerHeight)) suspend();
    else if (!e.relatedTarget) schedule(true);
  });
  on(doc, 'pointerleave', e => { if (e.target === doc.documentElement || e.target === doc) suspend(); });
  on(doc, 'pointercancel', suspend);
  on(doc, 'visibilitychange', () => { if (doc.hidden) suspend(); else schedule(true); });
  on(doc, 'pointerlockchange', suspend);
  on(doc, 'dragstart', () => { dragging = true; suspend(); });
  on(doc, 'dragend', () => { dragging = false; suspend(); });
  on(doc, 'contextmenu', suspend);
  const resize = () => { void prepareFrames(); schedule(true); };
  on(doc, 'scroll', () => schedule(true));
  on(doc, 'fullscreenchange', resize);
  on(doc, 'webkitfullscreenchange', resize);
  on(win, 'blur', e => { if (e.target === win) suspend(); });
  on(win, 'resize', resize);
  detach = () => {
    for (const remove of off) remove(); detach = null;
  };
}
function refresh() {
  const url = enabled ? localAsset('ui/cursor', 'prts_hand') : null;
  const meta = data.get('local')?.groups?.['ui/cursor']?.prts_hand || {};
  const key = url ? JSON.stringify([url, meta]) : null;
  if (url && source === key) return;
  const request = ++generation, session = owner;
  source = key; active = null; stopAnimation(); clearFrames();
  if (!url || !session || !globalThis.Image) return;
  if (meta.extractVersion != null && ![1, 2].includes(meta.extractVersion)) return;
  if (meta.extractVersion === 2 && (![
    meta.frameWidth, meta.frameHeight, meta.frames, meta.referenceWidth, meta.defaultScale, meta.pressMs, meta.releaseMs,
  ].every(v => Number.isFinite(v) && v > 0) || !Number.isInteger(meta.frames) || meta.frames < 2 || meta.frames > 32
      || meta.frameWidth * meta.frames > 8192 || meta.frameHeight > 512)) return;
  if (meta.hotspot != null && (!Array.isArray(meta.hotspot) || meta.hotspot.length !== 2 || !meta.hotspot.every(Number.isFinite))) return;
  const image = new globalThis.Image();
  image.crossOrigin = 'anonymous'; image.decoding = 'async';
  image.onload = async () => {
    try {
      if (image.decode) await image.decode();
      if (!enabled || request !== generation || session !== owner) return;
      const w = meta.extractVersion === 2 ? meta.frameWidth : image.naturalWidth;
      const h = meta.extractVersion === 2 ? meta.frameHeight : image.naturalHeight;
      const count = meta.extractVersion === 2 ? meta.frames : 1;
      if (!w || !h || w > 512 || h > 512 || image.naturalWidth !== w * count || image.naturalHeight !== h) return;
      active = { image, w, h, count, meta };
      void prepareFrames();
    } catch { /* The system cursor stays active on decode failure. */ }
  };
  image.onerror = () => { /* Leave the system cursor active; do not retry in the input path. */ };
  image.src = url;
}

export function applyCursor(value) {
  const next = value === true;
  if (enabled === next) return;
  enabled = next;
  if (enabled) bind();
  else {
    generation++; source = null; active = null;
    suspend(); detach?.(); clearFrames(); owner = null; dragging = false;
  }
  refresh();
  if (enabled) data.load('local').catch(() => {});
}

data.subscribe(name => { if (name === 'local') refresh(); });
