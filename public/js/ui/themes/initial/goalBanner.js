import { useLayoutEffect, useRef } from '../../../../vendor/hooks.module.js';
import { t } from '../../../../../shared/i18n.js';
import { preloadImage } from '../../../image.js';
import { resourceUrl } from '../../../resourceUrl.js';
import { initialSpriteUrl } from '../../assetUrls.js';
import { html } from '../../components.js';
import { Img } from '../../gameComponents.js';
import { playInitialMotion, preloadInitialMotion } from './motion.js';

const clip = 'game_start_dialog_show';
const docPath = 'group_doc/panel_doc';
const titlePath = 'group_doc/panel_title';
// Anchors and sizes from ac_n_initial/scenes/game_start.json, relative to the center.
const details = [
  ['doc_text_01', 'goal_text_00', -351.1, 37.4, 11, 9],
  ['doc_text_01_01', 'goal_text_00', 217, 67, 11, 9],
  ['doc_text_01_02', 'goal_text_00', 399.65, -4.47, 11, 9],
  ['doc_text_02', 'goal_text_01', 81.1, -39.4, 11, 9],
  ['doc_text_03', 'goal_text_02', 247.5, -91.8, 98, 11],
  ['doc_text_04', 'goal_text_03', 294, -39.6, 90, 9],
  ['doc_text_05', 'goal_text_04', -409.7, 73.4, 71, 12],
];
const marks = [
  ['cross', 'goal_cross', -323.6, 10.9, 83, 83],
  ['round_tile', 'goal_round_tile', -326, 11.2, 146, 146, 45],
  ['round_01', 'goal_round', -323.6, 10.9, 205, 205],
  ['round_02', 'goal_round', -170, 10.9, 205, 205],
];
const blankAlpha = [.6, 1, .2, .6, .4, 1];
const unit = n => `calc(${n} * var(--goal-unit))`;
const box = (x, y, w, h, rot = 0) => ({
  left: `calc(50% + ${unit(x)})`, top: `calc(50% - ${unit(y)})`,
  width: unit(w), height: unit(h), rotate: `${rot}deg`,
});
const alpha = (node, path, attribute = 'm_Color.a', base = 1) => [
  node, path, attribute, 'opacity', value => Math.max(0, Math.min(1, value)) * base,
];
const slide = (node, path, x) => [node, path, 'm_AnchoredPosition.x', 'translate',
  value => `calc(-50% + ${unit(value - x)}) -50%`];
const crop = (node, path, axis, full) => [node, path, `m_SizeDelta.${axis}`, 'clipPath', value => {
  const inset = Math.max(0, 50 * (1 - value / full)) + '%';
  return axis === 'x' ? `inset(0 ${inset})` : `inset(${inset} 0)`;
}];

let warmed = false;
export function preloadInitialGoalBanner() {
  preloadInitialMotion([clip]);
  if (warmed) return;
  warmed = true;
  const sprites = new Set(['goal_bg', 'tile_line', 'common_blank', 'common_frame',
    ...details.map(part => part[1]), ...marks.map(part => part[1])]);
  for (const sprite of sprites) {
    const src = initialSpriteUrl(sprite);
    if (src) preloadImage(resourceUrl(src)).decode().catch(() => {});
  }
  document.fonts?.load('900 27px ArkCN', t('全局作战目标')).catch(() => {});
}

function GoalArt({ path, part }) {
  const [name, sprite, ...rect] = part;
  return html`<i class="gbn__part" data-goal-path=${`${path}/${name}`} style=${box(...rect)}>
    <${Img} src=${initialSpriteUrl(sprite)} loading="eager" />
  </i>`;
}

export function InitialGoalBanner({ goal }) {
  const stageRef = useRef(null);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const nodes = new Map(Array.from(stage.querySelectorAll('[data-goal-path]'), node => [node.dataset.goalPath, node]));
    const bg = nodes.get('bg');
    const words = nodes.get('text_mask');
    const bindings = [alpha(stage, '', 'm_Alpha'), alpha(bg, 'bg'), crop(bg, 'bg', 'y', 296),
      alpha(nodes.get('tile_mask'), 'tile_mask', 'm_Alpha'), alpha(nodes.get('group_doc'), 'group_doc', 'm_Alpha'),
      alpha(words, 'text_mask', 'm_Alpha'), crop(words, 'text_mask', 'x', 524.96)];
    for (const [path, x] of [['frame_left', -383.7], ['frame_right', 351.9]]) {
      const node = nodes.get(path);
      bindings.push(alpha(node, path), slide(node, path, x), crop(node, path, 'y', 103.13));
    }
    for (const [name] of details) {
      const path = `${docPath}/${name}`;
      bindings.push(alpha(nodes.get(path), path));
    }
    for (const [name] of marks) {
      const path = `${titlePath}/${name}`;
      bindings.push(alpha(nodes.get(path), path), slide(nodes.get(path), path, name === 'round_02' ? 153.6 : 0));
    }
    for (const [i, base] of blankAlpha.entries()) {
      const path = `group_doc/panel_blank/blank_0${i + 1}`;
      bindings.push(alpha(nodes.get(path), path, 'm_Alpha', base));
    }
    return playInitialMotion(clip, bindings, {
      readyOnly: true, fill: 'both', linear: true,
      onStart: () => { stage.dataset.playback = 'motion'; },
    });
  }, []);

  const title = t('全局作战目标');
  return html`<div class="gbn" role="status" aria-label=${`${title} ${goal}`} data-testid="protocol-boot">
    <div class="gbn__band" ref=${stageRef} data-playback="still">
      <i class="gbn__part gbn__map" data-goal-path="bg" style=${box(0, 9.9, 1048, 296)}>
        <${Img} src=${initialSpriteUrl('goal_bg')} loading="eager" />
      </i>
      <div class="gbn__details" data-goal-path="group_doc" aria-hidden="true">
        ${details.map(part => html`<${GoalArt} key=${part[0]} path=${docPath} part=${part} />`)}
        ${marks.map(part => html`<${GoalArt} key=${part[0]} path=${titlePath} part=${part} />`)}
        ${blankAlpha.map((opacity, i) => {
          const path = `group_doc/panel_blank/blank_0${i + 1}`;
          const style = { ...box(398.6 + i % 3 * 10, i < 3 ? 24.2 : 11.84, 8, 8), opacity };
          return html`<i key=${path} class="gbn__part gbn__blank" data-goal-path=${path} style=${style}></i>`;
        })}
      </div>
      <i class="gbn__part gbn__frame" data-goal-path="frame_left" style=${box(-383.7, 9, 17, 103.13)}></i>
      <i class="gbn__part gbn__frame gbn__frame--right" data-goal-path="frame_right" style=${box(351.9, 9, 17, 103.13)}></i>
      <i class="gbn__part gbn__tile" data-goal-path="tile_mask" style=${box(0, 9.9, 1048, 294)}></i>
      <div class="gbn__part gbn__words" data-goal-path="text_mask" style=${box(-26.82, 13.822, 524.96, 75.155)}>
        <b style=${box(2.05, 21.448, 520.86, 27.06)}>${title}</b>
        <strong style=${box(.55, -19.772, 523.86, 35.61)}>${goal}</strong>
      </div>
    </div>
  </div>`;
}
