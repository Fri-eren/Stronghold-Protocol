import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { recoverImageError } from '../image.js';

const root = '/assets/ui-share-20261112/terminal-motion/';
const clipBytes = new Map();

function loadClip(name) {
  if (!clipBytes.has(name)) {
    clipBytes.set(name, fetch(root + name + '.webp', { signal: AbortSignal.timeout(10000) }).then(response => {
      if (!response.ok) throw new Error(`Missing terminal clip ${name}`);
      return response.blob();
    }).catch(() => {
      clipBytes.delete(name);
      return null;
    }));
  }
  return clipBytes.get(name);
}

export function TerminalClip({ name, label, duration, onDone, children, testId }) {
  return html`<${TerminalPlayback} key=${name} ...${{ name, label, duration, onDone, children, testId }} />`;
}

// A fresh image URL gives each event its own clock, even when it reuses the exact same bytes.
function TerminalPlayback({ name, label, duration, onDone, children, testId }) {
  const [source, setSource] = useState(null);
  const [playback, setPlayback] = useState('loading');
  const [finished, setFinished] = useState(false);
  const [failed, setFailed] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const selected = useRef(null);
  const started = useRef(null);
  const done = useRef(onDone);
  done.current = onDone;
  const still = root + name + '-still.webp';
  const begin = mode => {
    started.current ??= performance.now();
    setPlayback(mode);
  };
  const selectFrame = url => {
    selected.current = url;
    setFrameReady(false);
    setSource(url);
  };

  useEffect(() => {
    if (finished) return undefined;
    let cancelled = false;
    let useStill = false;
    let url;
    const preference = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    const fallback = (force = false) => {
      if (cancelled || useStill || (!force && started.current != null)) return;
      useStill = true;
      selectFrame(still);
      begin('still');
    };
    if (preference?.matches) {
      fallback();
      return undefined;
    }
    const preferenceChanged = event => { if (event.matches) fallback(true); };
    preference?.addEventListener?.('change', preferenceChanged);
    // A slow asset may fall back to the held frame without delaying the match overlays indefinitely.
    const deadline = setTimeout(fallback, 450);
    void loadClip(name).then(blob => {
      if (cancelled || useStill) return;
      if (!blob?.size) { fallback(); return; }
      url = URL.createObjectURL(blob);
      selectFrame(url);
    });
    return () => {
      cancelled = true;
      clearTimeout(deadline);
      preference?.removeEventListener?.('change', preferenceChanged);
      if (url) URL.revokeObjectURL(url);
    };
  }, [name, still, finished]);
  const lifetime = duration;
  const visible = playback !== 'loading';
  useEffect(() => {
    if (!visible || !lifetime) return undefined;
    const timer = setTimeout(() => { setFinished(true); done.current?.(); }, Math.max(0, lifetime - (performance.now() - started.current)));
    return () => clearTimeout(timer);
  }, [visible, lifetime]);
  if (finished) return null;
  return html`<span class=${'terminal-clip terminal-clip--' + name + (failed ? ' is-fallback' : '')} role="img" aria-label=${label}
      data-testid=${testId} data-terminal-playback=${playback} data-terminal-frame=${frameReady ? 'ready' : undefined}>
    ${failed ? html`<span class="terminal-clip__fallback">${label}</span>` : source ? html`<img key=${source} alt="" crossorigin="anonymous" src=${source} draggable="false"
      onLoad=${() => {
        if (selected.current !== source) return;
        setFrameReady(true);
        if (started.current == null) begin('motion');
      }} onError=${(event) => {
        if (selected.current !== source) return;
        setFrameReady(false);
        if (source === still) recoverImageError(event, () => { if (selected.current === source) setFailed(true); });
        else { clipBytes.delete(name); selectFrame(still); }
        begin('still');
      }} />` : null}${children}
  </span>`;
}
