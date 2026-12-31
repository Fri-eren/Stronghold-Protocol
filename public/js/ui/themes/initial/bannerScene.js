import { useEffect, useLayoutEffect, useMemo, useRef, useState } from '../../../../vendor/hooks.module.js';
import { preloadImage } from '../../../image.js';
import { resourceUrl } from '../../../resourceUrl.js';
import { initialSpriteUrl } from '../../assetUrls.js';
import { bannerSpecs } from './bannerSpec.js';
import { html } from '../../components.js';
import { Img } from '../../gameComponents.js';
import { layoutScene } from '../ursus/acUrsusScene.js';
import { loadInitialMotion, playInitialMotion } from './motion.js';

const sceneRoot = '/assets/ui-share-20261112/theme-library/ac_n_initial/scenes/';
const scenes = new Map();
const images = new Set();
const unit = n => `calc(${n} * var(--banner-unit))`;
const center = n => `calc(50% + ${unit(n)})`;
const clamp = value => Math.max(0, Math.min(1, value));
const color = values => `rgb(${values.map(value => Math.round(clamp(value) * 255)).join(' ')})`;
const noTint = [1, 1, 1, 1];

function spriteOf(node) {
  return node.sprite || ({
    damage_rank_scan_light: 'damage_fx_scan_light', sources_glow: 'glow_soft', common_add: 'white_sprite',
    m_add: 'glow_soft',
  })[node.material];
}

function loadScene(name) {
  if (!scenes.has(name)) {
    const pending = fetch(sceneRoot + name + '.json', { signal: AbortSignal.timeout(8000) })
      .then(response => response.ok ? response.json() : null)
      .then(scene => {
        if (!scene?.nodes?.length) { scenes.delete(name); return null; }
        scenes.set(name, scene);
        for (const node of scene.nodes) {
          const src = initialSpriteUrl(spriteOf(node));
          if (!src || images.has(src)) continue;
          images.add(src);
          preloadImage(resourceUrl(src)).decode().catch(() => images.delete(src));
        }
        return scene;
      }).catch(() => { scenes.delete(name); return null; });
    scenes.set(name, pending);
  }
  return scenes.get(name);
}

export function preloadInitialBanners() {
  for (const spec of Object.values(bannerSpecs)) {
    void loadScene(spec.scene);
    for (const motion of spec.motion) void loadInitialMotion(motion.name);
  }
}

function layoutView(scene, config) {
  const rects = layoutScene(scene, null, config.texts, { w: 1280, h: 720 }).rects;
  const children = scene.nodes.map(() => []);
  for (const node of scene.nodes) {
    if (node.parent != null) children[node.parent].push(node);
  }
  function view(node) {
    if ((node.active === false && node.rel !== config.group) || config.hide?.includes(node.rel)) return null;
    if (node.parent === 0 && config.group && node.rel !== config.group) return null;
    return { node, rect: rects[node.id], children: children[node.id].map(view).filter(Boolean) };
  }
  return view(scene.nodes[0]);
}

function ScenePart({ view, config }) {
  const { node, rect } = view;
  const path = node.rel;
  const src = initialSpriteUrl(spriteOf(node));
  const [sx, sy] = node.scale || [1, 1];
  const c = config.colors?.[path] || node.color || noTint;
  const mask = src ? `url("${resourceUrl(src)}")` : undefined;
  const sliced = node.imgType === 1 && node.slice?.some(Boolean);
  const tinted = c.slice(0, 3).some(v => v !== 1) || config.tint?.includes(path);
  const text = config.texts?.[path] ?? node.text;
  const style = {
    left: center(rect.cx), top: center(-rect.cy), width: unit(rect.w), height: unit(rect.h),
    opacity: node.alpha ?? 1, rotate: `${node.rot || 0}rad`,
    scale: `${sx < 0 ? -1 : 1} ${sy < 0 ? -1 : 1}`,
    overflow: node.clip || path.endsWith('/panel_arrow') ? 'hidden' : undefined,
  };
  const ink = { color: color(c.slice(0, 3)) };
  if (sliced && mask) {
    const [left, bottom, right, top] = node.slice;
    const edges = [top, right, bottom, left];
    ink.borderStyle = 'solid';
    ink.borderWidth = edges.map(unit).join(' ');
    ink.borderImage = `${mask} ${edges.join(' ')} fill / ${edges.map(unit).join(' ')} repeat`;
  } else if (mask && (tinted || node.imgType === 2)) {
    ink.maskImage = mask;
    ink.backgroundColor = color(c.slice(0, 3));
  }
  return html`<div class="initial-banner__node" data-banner-path=${path} data-width=${rect.w} data-height=${rect.h} style=${style}>
    ${src ? html`<span class=${'initial-banner__ink' + (node.imgType === 2 ? ' is-tiled' : '')} style=${ink}>
      ${sliced || tinted || node.imgType === 2 ? null : html`<${Img} src=${src} loading="eager" />`}
    </span>` : null}
    ${text ? html`<span class="initial-banner__word" style=${{
      ...ink, fontSize: unit(node.fontSize || config.fontSize || 24),
      justifyContent: ['flex-start', 'center', 'flex-end'][(node.align || 0) % 3],
    }}>${text}</span>` : null}
    ${view.children.map(child => html`<${ScenePart} key=${child.node.id} view=${child} config=${config} />`)}
  </div>`;
}

function bindingsOf(clip, exported, nodes, config) {
  const paths = new Map(exported.nodes.map(node => [node.rel, node]));
  const groups = new Map();
  for (const curve of clip.curves) {
    if (!groups.has(curve.path)) groups.set(curve.path, new Set());
    groups.get(curve.path).add(curve.attribute);
  }
  return [...groups].flatMap(([relative, attrs]) => {
    const path = relative ? [config.group, relative].filter(Boolean).join('/') : config.group || '';
    const el = nodes.get(path);
    const node = paths.get(path);
    if (!el || !node) return [];
    const ink = el.querySelector(':scope > .initial-banner__ink, :scope > .initial-banner__word') || el;
    const bindings = [];
    if (attrs.has('m_Alpha')) bindings.push([el, relative, 'm_Alpha', 'opacity']);
    if (attrs.has('m_Color.a')) bindings.push([attrs.has('m_Alpha') ? ink : el, relative, 'm_Color.a', 'opacity']);
    const position = ['m_AnchoredPosition.x', 'm_AnchoredPosition.y'];
    const xy = position.filter(attr => attrs.has(attr));
    if (xy.length) bindings.push([el, relative, xy, 'translate', values => {
      const x = xy.includes(position[0]) ? values[0] - node.pos[0] : 0;
      const y = xy.includes(position[1]) ? node.pos[1] - values.at(-1) : 0;
      return `calc(-50% + ${unit(x)}) calc(-50% + ${unit(y)})`;
    }]);
    const size = ['m_SizeDelta.x', 'm_SizeDelta.y'];
    const rect = [Number(el.dataset.width), Number(el.dataset.height)];
    const sizes = size.filter(attr => attrs.has(attr));
    if (sizes.length && (node.clip || relative === 'bg' || relative.endsWith('/bg'))) {
      // Reveal the original image or child layout without squeezing it as the window closes.
      bindings.push([el, relative, sizes, 'clipPath', values => {
        const insets = size.map((attr, i) => {
          const index = sizes.indexOf(attr);
          return index < 0 ? 0 : 50 * clamp((node.sizeDelta[i] - values[index]) / Math.max(1, rect[i]));
        });
        return `inset(${insets[1]}% ${insets[0]}%)`;
      }]);
    } else {
      for (const attr of sizes) {
        const i = size.indexOf(attr);
        bindings.push([el, relative, attr, i ? 'height' : 'width', value => unit(Math.max(0, rect[i] + value - node.sizeDelta[i]))]);
      }
    }
    if (attrs.has('m_IsActive')) bindings.push([el, relative, 'm_IsActive', 'visibility', value => value > .5 ? 'visible' : 'hidden']);
    const channels = ['m_Color.r', 'm_Color.g', 'm_Color.b'];
    if (channels.every(attr => attrs.has(attr))) {
      bindings.push([ink, relative, channels, ink.classList.contains('initial-banner__ink') ? 'backgroundColor' : 'color', color]);
    }
    return bindings;
  });
}

export function InitialBannerScene({ config, label, onDone, testId, badge = false }) {
  const root = useRef(null);
  const latestDone = useRef(onDone);
  latestDone.current = onDone;
  const [done, setDone] = useState(false);
  const [scene, setScene] = useState(() => {
    const cached = scenes.get(config.scene);
    return cached?.nodes ? cached : null;
  });
  useEffect(() => {
    let active = true;
    Promise.resolve(loadScene(config.scene)).then(next => { if (active && next) setScene(next); });
    return () => { active = false; };
  }, [config.scene]);
  const view = useMemo(() => scene?.prefab === config.scene ? layoutView(scene, config) : null, [scene, config]);
  useLayoutEffect(() => {
    if (!view || done) return undefined;
    const stage = root.current;
    const nodes = new Map(Array.from(stage.querySelectorAll('[data-banner-path]'), el => [el.dataset.bannerPath, el]));
    let active = true;
    const stops = [];
    void Promise.all(config.motion.map(({ name }) => loadInitialMotion(name))).then(clips => {
      if (!active) return;
      for (const [index, clip] of clips.entries()) {
        if (!clip) continue;
        const { name, delay, loop, endAt } = config.motion[index];
        const bindings = bindingsOf(clip, scene, nodes, config);
        stops.push(playInitialMotion(name, bindings, {
          readyOnly: true, linear: true, delay, endAt, iterations: loop ? Infinity : 1, fill: delay ? 'forwards' : 'both',
          onStart: () => { stage.dataset.playback = 'motion'; },
        }));
      }
    });
    return () => { active = false; for (const stop of stops) stop(); };
  }, [view, done]);
  useEffect(() => {
    const timer = setTimeout(() => { setDone(true); latestDone.current?.(); }, config.duration);
    return () => clearTimeout(timer);
  }, []);
  return done ? null : html`<div class=${`initial-banner initial-banner--${config.scene}${badge ? ' initial-banner--badge' : ''}`}
      role="status" aria-label=${label} data-testid=${testId}>
    <div class="initial-banner__stage" ref=${root} data-playback="still">
      ${view ? html`<${ScenePart} view=${view} config=${config} />` : !badge && html`<span class="initial-banner__fallback">${label}</span>`}
    </div>
  </div>`;
}
