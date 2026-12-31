import { useLayoutEffect, useRef } from '../../../../vendor/hooks.module.js';
import { html } from '../../components.js';
import { playInitialMotion } from './motion.js';

export const capsuleClips = ['trans_rest', 'trans_battle', 'trans_coop', 'trans_boss'];

// One path per rail, measured from the live track so a wider boss capsule cannot leave a seam.
export function CapsuleRails({ phase, seq }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const svg = ref.current;
    const band = svg.parentElement;
    const half = band.querySelector('.gtop__half');
    const cap = band.querySelector('.gtop__cap');
    const capsule = cap.querySelector('.capsule');
    const draw = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const bend = .14 * rem;
      const width = band.offsetWidth;
      const left = cap.offsetLeft + capsule.offsetLeft;
      const right = left + capsule.offsetWidth;
      const upper = half.offsetTop + .01 * rem;
      const lower = upper + half.offsetHeight - .02 * rem;
      const top = Math.min(upper - .035 * rem, cap.offsetTop + capsule.offsetTop - .035 * rem);
      const bottom = Math.max(lower + .035 * rem, cap.offsetTop + capsule.offsetTop + capsule.offsetHeight + .035 * rem);
      const path = (rail, ridge) => `M0 ${rail} H${left - .10 * rem} L${left - .10 * rem + bend} ${ridge} H${right + .10 * rem - bend} L${right + .10 * rem} ${rail} H${width}`;
      svg.children[0].setAttribute('d', path(upper, top));
      svg.children[1].setAttribute('d', path(lower, bottom));
    };
    draw();
    const observer = new ResizeObserver(draw);
    for (const item of [band, half, cap, capsule]) observer.observe(item);
    return () => observer.disconnect();
  }, [phase, seq]);
  return html`<svg class="gtop__rails" ref=${ref} aria-hidden="true"><path /><path /></svg>`;
}

const anchoredX = (value, last) => `calc(${value - last} * var(--k)) 0px`;
const opacity = (node, path, attribute = 'm_Alpha') => [node, path, attribute, 'opacity'];
const x = (node, path) => [node, path, 'm_AnchoredPosition.x', 'translate', anchoredX];
const anchoredY = (value, last) => `0px calc(${last - value} * var(--k))`;
const restStart = 2.533333;

const units = value => `calc(${value} * var(--k))`;
const position = (node, path, axis, offset = 0) => [
  node, path, `m_AnchoredPosition.${axis}`, axis === 'x' ? 'left' : 'top',
  value => `calc(50% + ${units(axis === 'x' ? value + offset : offset - value)})`,
];
const width = (node, path, offset = 0) => [
  node, path, 'm_SizeDelta.x', 'width', value => units(value + offset),
];
const color = (node, path) => [
  node, path, ['m_Color.r', 'm_Color.g', 'm_Color.b'], 'floodColor',
  channels => `rgb(${channels.map(value => value * 255).join(' ')})`,
];

function bossBindings(root, capsule, scene) {
  const group = 'group_mid_screen/group_boss';
  const trans = `${group}/group_trans`;
  const normal = `${group}/group_normal`;
  const stencil = `${trans}/root_stencil`;
  const mask = `${trans}/root_mask`;
  const stage1 = `${mask}/root_stage1`;
  const stage2 = `${mask}/root_stage2`;
  const find = selector => root.querySelector(selector);
  const hp = find('.bosshealth');
  const word = find('.capfx__wordwrap');
  const bindings = [
    opacity(scene, trans), position(scene, trans, 'x'), position(scene, trans, 'y', -3.99),
    opacity(find('.bossfx__mask'), mask), opacity(find('.capfx__meet'), stage1),
    opacity(find('.capfx__clash'), stage2),
    opacity(find('.capfx__stencil-tiles'), `${stencil}/repeat_bg`, 'm_Color.a'),
    width(find('.capfx__stencil'), stencil),
    position(find('.bossfx__warn--left'), `${stage1}/left`, 'x'),
    position(find('.bossfx__warn--right'), `${stage1}/right`, 'x'),
    position(find('.capfx__swords'), `${stage2}/icon`, 'x'),
    position(word, `${stage2}/text`, 'x'),
    position(find('.capfx__matte'), `${stage2}/matte`, 'x'),
    opacity(find('.capfx__word'), `${stage2}/text`, 'm_Color.a'),
    opacity(find('.capfx__matte'), `${stage2}/matte`, 'm_Color.a'),
    opacity(find('.capfx__stageinner'), `${stage2}/bg_trans`, 'm_Color.a'),
    opacity(capsule, normal), width(capsule, normal), position(capsule, normal, 'x'),
    opacity(find('.bossnum'), `${normal}/root_num`),
    opacity(hp, `${normal}/root_hp`), width(hp, `${normal}/root_hp`),
    // The clip names the slider's former node, root_bar. Its 194-unit endpoint
    // corresponds to the exported 193-unit hp_slider.
    width(find('.bosshealth > .bossbar'), `${normal}/root_hp/root_bar`, -1),
    [root.parentElement.querySelector('.gtop__half--r'), 'root_hp', 'm_AnchoredPosition.x', 'translate',
      value => anchoredX(value, 158)],
  ];
  for (const [selector, name] of [['.capglow', 'bg_trans'], ['.bossfx__plate', 'bg'], ['.capfx__stageflash', 'fx_trans']]) {
    const layer = find(selector);
    const path = `${trans}/${name}`;
    bindings.push(width(layer, path));
    if (name !== 'bg') bindings.push(opacity(layer, path, 'm_Color.a'));
  }
  for (const name of ['left', 'mid', 'right', 'icon']) {
    bindings.push(color(find(`[data-boss-tint="${name}"]`), `${name === 'icon' ? stage2 : stage1}/${name}`));
  }
  for (const name of ['normal', 'boss']) {
    const path = `root_frame/group_${name}`;
    bindings.push(opacity(find(`.bossframe--${name}`), path));
    for (const part of ['left', 'mid', 'right']) {
      const piece = find(`.bossframe--${name} .bossframe__${part}`);
      bindings.push(width(piece, `${path}/${part}`));
      if (part === 'mid') bindings.push(position(piece, `${path}/mid`, 'x'));
    }
  }
  for (const i of [1, 2, 3]) {
    const node = find(`.bossframe__deco--${i}`);
    const path = `root_frame/root_deco/deco${i}`;
    bindings.push(position(node, path, 'x'), position(node, path, 'y', -4), opacity(node, path, 'm_Color.a'));
  }
  return bindings;
}

function restSceneBindings(root, scene) {
  const group = 'group_mid_screen/group_rest';
  const cups = scene?.querySelector('.capfx__rest-mask');
  return [
    opacity(root.querySelector('.capfx__glow'), `${group}/bg_trans`, 'm_Color.a'),
    opacity(scene?.querySelector('.capfx__flash'), `${group}/fx_trans`, 'm_Color.a'),
    opacity(cups, `${group}/root_mask/group_trans`),
    ...Array.from(cups?.children || [], (cup, i) => [
      cup, `${group}/root_mask/group_trans/cup${i + 1}`, 'm_AnchoredPosition.y', 'translate', value => anchoredY(value, 0),
    ]),
  ];
}

export function useCapsuleMotion(ref, kind, seq) {
  useLayoutEffect(() => {
    const root = ref.current;
    const capsule = root.querySelector('.capsule');
    const scene = root.querySelector('.capfx');
    const opts = { onStart: () => { root.dataset.sourceMotion = kind; } };
    let stop;
    if (kind === 'wait') {
      stop = playInitialMotion('trans_rest', restSceneBindings(root, scene), { ...opts, endAt: restStart, fill: 'forwards' });
    } else if (kind === 'rest') {
      const normal = 'group_mid_screen/group_rest/root_mask/group_normal';
      const icon = capsule.querySelector('.capsule__icon');
      const label = capsule.querySelector('.capsule__label');
      stop = playInitialMotion('trans_rest', [...restSceneBindings(root, scene),
        [icon, `${normal}/root_icon`, 'm_AnchoredPosition.x', 'translate', (value, last, time) => anchoredX(time < 2.933333 ? last : value, last)],
        [icon, `${normal}/root_icon`, 'm_AnchoredPosition.y', 'transform', (value, last) => `translateY(calc(${last - value} * var(--k)))`],
        // Leave the icon masked until the cup group's fade ends at 2.6s.
        [icon, normal, 'm_Alpha', 'opacity', (value, _last, time) => time <= 2.6 ? 0 : value],
        x(label, `${normal}/text`), opacity(label, `${normal}/text`, 'm_Color.a'),
      ], { ...opts, startAt: restStart });
    } else if (kind === 'boss') {
      // Match the theme preview's interpolation, including the tangent-less alpha curves.
      stop = playInitialMotion('trans_boss', bossBindings(root, capsule, scene), {
        ...opts, fill: 'both', linear: true,
      });
    } else if (kind === 'clash' || kind === 'unite') {
      const group = `group_mid_screen/group_${kind === 'clash' ? 'battle' : 'coop'}`;
      const trans = `${group}/root_mask/group_trans`;
      const stage1 = `${trans}/root_stage1`;
      const stage2 = `${trans}/root_stage2`;
      const word = scene.querySelector('.capfx__word');
      const intro = scene.querySelector('.capfx__meet');
      const slide = (value, last) => `translateX(calc(${value - last} * var(--k)))`;
      const move = (node, path) => [node, path, ['m_AnchoredPosition.x', 'm_AnchoredPosition.y'], 'transform',
        ([x, y], [endX, endY]) => `translate3d(${(x - endX) * .015}rem, ${(endY - y) * .015}rem, 0)`];
      const bindings = [opacity(scene, trans), opacity(intro, stage1),
        [word, `${stage2}/text`, 'm_AnchoredPosition.x', 'transform', slide],
        opacity(word, `${stage2}/text`, 'm_Color.a'),
        // the export's own plate layers, which the hand-drawn scene never had: bg_trans (the glow under the capsule
        // plate, .capglow), fx_trans (its additive flash), root_stage2/bg_trans (the dark inset), and the stage-2
        // icon / matte / label sliding on the clip's x curves
        opacity(root.querySelector('.capglow'), `${group}/bg_trans`, 'm_Color.a'),
        opacity(scene.querySelector('.capfx__stageflash'), `${group}/fx_trans`, 'm_Color.a'),
        opacity(scene.querySelector('.capfx__stageinner'), `${stage2}/bg_trans`, 'm_Color.a'),
        [scene.querySelector('.capfx__swords'), `${stage2}/icon`, 'm_AnchoredPosition.x', 'transform', slide],
        [scene.querySelector('.capfx__matte'), `${stage2}/matte`, 'm_AnchoredPosition.x', 'transform', slide],
        opacity(scene.querySelector('.capfx__matte'), `${stage2}/matte`, 'm_Color.a'),
        opacity(scene.querySelector('.capfx__clash'), stage2)];
      if (kind === 'clash') {
        const actor = `${stage1}/root_char`;
        const normal = `${group}/root_mask/group_normal`;
        bindings.push(
          move(scene.querySelector('.capfx__us'), actor),
          move(scene.querySelector('.capfx__sword'), `${actor}/sword`),
          [scene.querySelector('.capfx__foe'), `${stage1}/worm`, 'm_AnchoredPosition.x', 'transform', slide],
          [scene, trans, 'm_AnchoredPosition.y', 'transform', value => `translateY(calc(${-value} * var(--k)))`],
        );
        for (const node of capsule.children) {
          bindings.push(opacity(node, normal),
            [node, normal, 'm_AnchoredPosition.y', 'transform', (value, last) => `translateY(calc(${last - value} * var(--k)))`]);
        }
      }
      const name = kind === 'clash' ? 'trans_battle' : 'trans_coop';
      opts.onStart = () => {
        root.dataset.sourceMotion = kind;
        root.dataset.sourceMotionPlaying = '';
      };
      opts.onDone = () => { delete root.dataset.sourceMotionPlaying; };
      stop = playInitialMotion(name, bindings, { ...opts, readyOnly: true });
    }
    if (!stop) return undefined;
    return () => {
      stop();
      delete root.dataset.sourceMotion;
      delete root.dataset.sourceMotionPlaying;
    };
  }, [kind, seq]);
}
