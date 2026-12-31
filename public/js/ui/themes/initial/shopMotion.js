import { useEffect, useLayoutEffect, useRef } from '../../../../vendor/hooks.module.js';
import { preloadImage } from '../../../image.js';
import { resourceUrl } from '../../../resourceUrl.js';
import { initialSpriteUrl } from '../../assetUrls.js';
import { getUITheme } from '../../uiThemes.js';
import { playInitialMotion, preloadInitialMotion, relativeShopY } from './motion.js';

const shopClips = ['shop_fold', 'shop_unfold', 'single_card_refresh', 'whole_card_refresh_normal',
  'whole_card_refresh_special', 'card_frozen', 'btn_double_check', 'btn_upgrade_doublecheck_in', 'btn_upgrade_doublecheck_out',
  'btn_upgrade_level_up', 'loop_btn_refresh_sweep'];
const layout = 'state_unfold/panel_unfold/root_layout';
const tools = 'state_unfold/panel_ctrl_btn';
const alpha = (el, path) => [el, path, 'm_Alpha', 'opacity'];
const colorAlpha = (el, path) => [el, path, 'm_Color.a', 'opacity'];
const x = (el, path, convert) => [el, path, 'm_AnchoredPosition.x', 'translate', convert];
const y = (el, path, convert = relativeShopY) => [el, path, 'm_AnchoredPosition.y', 'translate', convert];
const heightOffset = (reference, relative = false) => (value, last) => `0px ${100 * ((relative ? last : 0) - value) / reference}%`;
const stock = root => root.querySelectorAll('.shopbar__item, .shopbar__cards, .shopbar__reward');
const motionLayer = (host, className) => {
  const layer = document.createElement('span');
  layer.className = className;
  layer.setAttribute('aria-hidden', 'true');
  host.append(layer);
  return layer;
};

function slideCards(root, reference) {
  const cards = Array.from(root.querySelector('.shopbar__row').children).filter(el => !el.matches('.funds'));
  const left = Math.min(...cards.map(el => el.getBoundingClientRect().left));
  const travel = Math.max(0, root.getBoundingClientRect().right - left);
  return cards.flatMap(el => [x(el, layout, value => `${value * travel / reference}px 0px`), alpha(el, layout)]);
}

function playShopToggle(name, bindings, onDone) {
  const resize = new AbortController();
  const cancel = playInitialMotion(name, bindings, { onDone: () => {
    resize.abort();
    onDone?.();
  } });
  globalThis.addEventListener('resize', cancel, { signal: resize.signal });
  return cancel;
}

function fold(previous, next) {
  const ghost = previous.root.cloneNode(true);
  ghost.classList.add('initial-shop-folding');
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.querySelector('.funds')?.remove();
  for (const node of ghost.querySelectorAll('[id]')) node.removeAttribute('id');
  previous.parent?.append(ghost);
  const level = next.querySelector('.shopbar-tab__level');
  const levelPath = 'state_able/btn_open/root_level';
  return playShopToggle('shop_fold', [
    ...slideCards(ghost, 1100), alpha(ghost.querySelector('.shopbar__tools'), tools),
    alpha(next, 'state_able'), alpha(level, levelPath),
    x(level, levelPath, (value, last) => `calc(${value - last} * var(--p)) 0px`),
    alpha(next.querySelector('.shopbar-tab__btn'), 'root_text_unfold'),
  ], () => ghost.remove());
}

function unfold(root) {
  const controls = root.querySelector('.shopbar__tools');
  return playShopToggle('shop_unfold', [
    ...slideCards(root, 846),
    alpha(controls, tools), y(controls, tools), alpha(root.querySelector('.funds__collapse'), 'btn_close'),
  ]);
}

function refreshMotion(root, special, replaced) {
  const cards = replaced.map(i => root.querySelector(`.scard[data-shop-slot="${i}"]`));
  if (cards.length === 1 && !special) {
    return playInitialMotion('single_card_refresh', [y(cards[0], 'root', heightOffset(187.6, true))]);
  }
  const bindings = Array.from(stock(root), el => alpha(el, 'group_slots'));
  if (!special) return playInitialMotion('whole_card_refresh_normal', bindings);
  const mask = motionLayer(root.querySelector('.shopbar__reward'), 'initial-shop-motion-mask');
  const sweep = motionLayer(mask, 'initial-shop-special-sweep');
  return playInitialMotion('whole_card_refresh_special', [...bindings,
    y(sweep, 'root_fx/grad', heightOffset(187.6 * .65)), [sweep, 'root_fx/grad', 'm_IsActive', 'opacity', value => Number(value > .5) * .72],
  ], { onDone: () => mask.remove() });
}

function freezeMotion(cards) {
  const bindings = cards.flatMap(card => [
    colorAlpha(card.querySelector('.initial-card-frost'), 'matte'),
    colorAlpha(card.querySelector('.initial-card-frost-icon--flash'), 'ice/add'),
    colorAlpha(card.querySelector('.initial-card-frost-outline'), 'outline'),
  ]);
  return playInitialMotion('card_frozen', bindings);
}

export function useInitialShopMotion(ref, { owner, level, collapsed, armed, levelArmed, reward, refreshes, refreshable, slots, frozen }) {
  const previous = useRef(null);
  const stops = useRef({});
  const initial = getUITheme() === 'initial';
  useEffect(() => {
    if (initial) {
      preloadInitialMotion(shopClips);
      for (const sprite of ['bg_open', 'level', 'open_arrow']) {
        const src = initialSpriteUrl(sprite);
        if (src) preloadImage(resourceUrl(src));
      }
    }
    return () => {
      for (const stop of Object.values(stops.current)) stop();
      stops.current = {};
      previous.current = null;
    };
  }, [initial]);
  useLayoutEffect(() => {
    if (!initial || collapsed || !refreshable) return undefined;
    const root = ref.current;
    return playInitialMotion('loop_btn_refresh_sweep', [
      x(root?.querySelector('.initial-shop-refresh-sweep'), 'sweep', value => `calc(${value} * var(--p)) 0px`),
      [root?.querySelector('.initial-shop-refresh-glow'), 'bg_add', 'm_Alpha', 'opacity', value => value * .2],
    ], { iterations: Infinity });
  }, [initial, collapsed, refreshable]);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!initial || !root) return;
    const before = previous.current;
    previous.current = { owner, level, collapsed, armed, levelArmed, reward, refreshes, slots, frozen, root, parent: root.parentElement };
    const stop = key => { stops.current[key]?.(); delete stops.current[key]; };
    if (!before || before.owner !== owner) {
      for (const key of Object.keys(stops.current)) stop(key);
      return;
    }
    if (before.collapsed !== collapsed) {
      for (const key of Object.keys(stops.current)) stop(key);
      if (!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        stops.current.fold = collapsed ? fold(before, root) : unfold(root);
      }
      return;
    }
    if (collapsed) return;
    if (before.armed !== armed) {
      stop('confirm');
      const tag = root.querySelector('.scard.is-armed .scard__confirm');
      if (tag) {
        const path = tag.classList.contains('is-no') ? 'group_disable/text' : 'group_able/text';
        stops.current.confirm = playInitialMotion('btn_double_check', [colorAlpha(tag, path), y(tag, path)]);
      }
    }
    if (before.level !== level || before.levelArmed !== levelArmed) {
      stop('level');
      const button = root.querySelector('.lvcard');
      if (before.level !== level) {
        const flash = motionLayer(button, 'initial-shop-upgrade-flash');
        const arrows = motionLayer(button, 'initial-shop-upgrade-arrows');
        motionLayer(arrows, 'initial-shop-upgrade-arrow');
        motionLayer(arrows, 'initial-shop-upgrade-arrow initial-shop-upgrade-arrow--second');
        stops.current.level = playInitialMotion('btn_upgrade_level_up', [
          colorAlpha(flash, 'matte'),
          y(arrows, 'root_arrow', value => `0px calc(${-value} * var(--p))`),
        ], { onDone: () => { flash.remove(); arrows.remove(); } });
      } else {
        const clip = levelArmed ? 'btn_upgrade_doublecheck_in' : 'btn_upgrade_doublecheck_out';
        const label = button.querySelector('.lvcard__label:not(.lvcard__label--ok)');
        const confirmation = button.querySelector('.lvcard__label--ok');
        const arrow = button.querySelector('.lvcard__chev');
        const arrowPath = 'root_double_check/arrow';
        stops.current.level = playInitialMotion(clip, [
          colorAlpha(label, 'text_tip'), y(label, 'text_tip'),
          colorAlpha(confirmation, 'text_double_check'), y(confirmation, 'text_double_check'),
          colorAlpha(arrow, arrowPath), y(arrow, arrowPath),
        ]);
      }
    }
    const replaced = slots.flatMap((slot, i) => {
      const old = before.slots[i];
      return slot && !slot.sold && (!old || old.sold || old.id !== slot.id || old.kind !== slot.kind) ? [i] : [];
    });
    const rerolled = Number.isFinite(before.refreshes) && refreshes > before.refreshes;
    const special = reward && reward !== before.reward;
    if (special || (!reward && !before.reward && before.level === level && (rerolled || replaced.length))) {
      stop('refresh');
      stops.current.refresh = refreshMotion(root, special, rerolled ? [] : replaced);
    }
    if (!reward && (before.frozen !== frozen || replaced.length || rerolled || slots.some((slot, i) => slot?.frozen !== before.slots[i]?.frozen))) {
      stop('freeze');
      const cards = Array.from(root.querySelectorAll('.scard.is-frozen[data-shop-slot]')).filter(card => {
        const i = Number(card.dataset.shopSlot);
        return replaced.includes(i) || (!before.frozen && !before.slots[i]?.frozen);
      });
      if (cards.length) stops.current.freeze = freezeMotion(cards);
    }
  });
}
