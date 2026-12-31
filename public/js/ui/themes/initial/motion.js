// Play exported Unity float curves against the live DOM. Game state still owns the final styles.
const base = '/assets/ui-share-20261112/theme-library/ac_n_initial/animations/';
const clips = new Map();

function loadClip(name) {
  if (!clips.has(name)) {
    clips.set(name, fetch(base + name + '.json', { signal: AbortSignal.timeout(10000) }).then(response => {
      if (!response.ok) throw new Error(`Missing terminal animation ${name}`);
      return response.json();
    }).then(clip => {
      clips.set(name, clip);
      return clip;
    }).catch(() => {
      clips.delete(name);
      return null;
    }));
  }
  return clips.get(name);
}

export function preloadInitialMotion(names) {
  for (const name of names) void loadClip(name);
}

export const loadInitialMotion = name => Promise.resolve(loadClip(name));

function sample(keys, t, linear) {
  const first = keys[0];
  if (t <= first.t) return first.v;
  const i = keys.findIndex(key => key.t >= t);
  if (i < 0) return keys.at(-1).v;
  const a = keys[i - 1], b = keys[i], dt = b.t - a.t;
  if (t === b.t || dt <= 0) return b.v;
  const s = (t - a.t) / dt;
  if (linear) return a.v + s * (b.v - a.v);
  if (!Number.isFinite(a.out) || !Number.isFinite(b.in)) return a.v;
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * a.v + (s3 - 2 * s2 + s) * dt * a.out
    + (-2 * s3 + 3 * s2) * b.v + (s3 - s2) * dt * b.in;
}

const opacity = value => Math.max(0, Math.min(1, value));
export const relativeShopY = (value, last) => `0px calc(${last - value} * var(--p))`;

/** A binding may sample several attributes together for a CSS value such as an RGB color. */
export function playInitialMotion(name, bindings, {
  iterations = 1, direction = 'normal', startAt = 0, endAt = Infinity, delay = 0, fill = 'none', linear = false,
  readyOnly = false, onStart, onDone,
} = {}) {
  const active = [];
  const preference = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    preference?.removeEventListener?.('change', preferenceChanged);
    onDone?.();
  };
  const cancel = () => {
    for (const anim of active) anim.cancel();
    finish();
  };
  const preferenceChanged = event => { if (event.matches) cancel(); };
  // If CSS already supplies a fallback, leave it in control when the export is still downloading.
  if (preference?.matches || (readyOnly && !clips.get(name)?.curves)) {
    finish();
    return cancel;
  }
  preference?.addEventListener?.('change', preferenceChanged);
  void Promise.resolve(loadClip(name)).then(async clip => {
    if (finished) return;
    const seconds = Math.min(clip?.duration, endAt) - startAt;
    if (seconds > 0 && clip.sampleRate > 0 && Array.isArray(clip.curves)) {
      const count = Math.max(1, Math.round(seconds * clip.sampleRate));
      const tracks = new Map();
      for (const [node, path, attribute, property, convert = opacity] of bindings) {
        if (!node?.isConnected || !node.animate) continue;
        const multi = Array.isArray(attribute);
        const attributes = multi ? attribute : [attribute];
        const channels = attributes.map(attr => clip.curves.find(curve => curve.path === path && curve.attribute === attr)?.keys);
        if (channels.some(keys => !keys?.length)) continue;
        const last = channels.map(keys => keys.at(-1).v);
        if (!tracks.has(node)) tracks.set(node, Array.from({ length: count + 1 }, () => ({})));
        const frames = tracks.get(node);
        for (let i = 0; i <= count; i++) {
          const time = startAt + i * seconds / count;
          const value = multi ? channels.map(keys => sample(keys, time, linear)) : sample(channels[0], time, linear);
          frames[i][property] = convert(value, multi ? last : last[0], time);
        }
      }
      for (const [node, frames] of tracks) {
        const anim = node.animate(frames, { duration: seconds * 1000, delay, iterations, direction, fill });
        anim.id = `terminal:${name}`;
        active.push(anim);
      }
      if (active.length) onStart?.();
      await Promise.allSettled(active.map(anim => anim.finished));
    }
  }).then(finish, cancel);
  return cancel;
}
