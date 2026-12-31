/**
 * 乌萨斯齐心团 —— 倒计时（[uc]ac_n_iron panel_countdown）
 * 官方结构：img_back 底板 + img_bg_1 面板 + count_num_back/front 数字框 + text_count_down 实时秒数。
 * 动画：countdown_continue_switch（续时）、countdown_mode_switch（单人/多人）、countdown_color_switch（10 秒变黄）。
 */
import { mountUrsusScene } from './acUrsusScene.js';
import { ursusArt } from './acUrsusTheme.js';
import { createImageElement, preloadImage, recoverImageError } from '../../../image.js';

const fmtSeconds = (v) => {
  const n = Math.max(0, Math.min(999, Math.trunc(Number(v) || 0)));
  return String(n).padStart(3, '0');
};

export function mountUrsusCounter(el, opts) {
  const o = opts || {};
  // 官方这块是三层贴图拼出来的：bg_back(694x134 翼) + bg_1(277x151 扇) + bg_2(168x108 表盘) + iflled_img 圆环。
  // 之前把 bg_back 排除在布局框外、又强行 fit 进 280x160，翼和表盘就被裁掉了（2026-11-30 按素材恢复）。
  const prefab = o.choice ? 'panel_countdown_effect_choose' : 'panel_countdown';
  return mountUrsusScene(el, prefab, {
    scale: o.scale || 1,
    fit: o.fit || null,
    hide: o.choice ? [
      'auto_chess_countdown_view/group_countdown/state',
      'auto_chess_countdown_view/group_countdown/mode/content_single',
      'auto_chess_countdown_view/group_countdown/mode/content_multi/filled_last',
      'auto_chess_countdown_view/group_countdown/mode/content_multi/back_last',
    ] : [],
    texts: { 'auto_chess_countdown_view/group_countdown/mode/content_multi/text_count_down': o.seconds === undefined ? '--' : o.seconds },
    textClass: 'u-clock__num',
  }).then(function (scene) {
    el.classList.add('u-clock');
    let warn = '';
    let maxSeen = 0;
    // 三只滚筒分别更新，休整阶段没有期限时改用素材包的无限时图案。
    const textNode = el.querySelector('[data-path$="content_multi/text_count_down"]');
    const textSpan = textNode && textNode.querySelector('.u-clock__num');
    if (textSpan) textSpan.style.display = 'none';
    let drumRow = textNode && textNode.querySelector('.u-clock__drums');
    if (textNode && !drumRow) {
      drumRow = document.createElement('span');
      drumRow.className = 'u-clock__drums';
      drumRow.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 3; i++) {
        const cell = document.createElement('span');
        cell.className = 'u-clock__drum';
        const im = createImageElement();
        im.alt = '';
        im.draggable = false;
        im.onerror = (event) => recoverImageError(event);
        cell.appendChild(im);
        drumRow.appendChild(cell);
      }
      textNode.appendChild(drumRow);
    }
    const drums = drumRow ? Array.from(drumRow.querySelectorAll('.u-clock__drum img')) : [];
    const shown = [null, null, null];
    const paint = (seconds) => {
      const plain = seconds == null;
      const sprites = plain ? ['single_desc', 'single_desc', 'single_desc'] : fmtSeconds(seconds).split('');
      el.classList.toggle('is-untimed', plain);
      for (let i = 0; i < drums.length; i++) {
        const sprite = sprites[i];
        if (sprite === shown[i]) continue;
        shown[i] = sprite;
        const im = drums[i];
        im.crossOrigin = 'anonymous';
        im.src = ursusArt(sprite);
        im.classList.remove('is-roll');
        if (!plain) {
          void im.offsetWidth;
          im.classList.add('is-roll');
        }
      }
    };
    const api = {
      el: el,
      scene: scene,
      set(seconds, total) {
        scene.text('auto_chess_countdown_view/group_countdown/mode/content_multi/text_count_down', seconds === null ? '--' : seconds);
        paint(seconds);
        const w = !o.choice && seconds != null && seconds <= 10 ? 'is-warn' : '';
        // classList.add() 不能收空串（走进最后 10 秒时 add(warn='') 会抛 DOMTokenList 异常，
        // 后面的圆环/百分比更新和 countdown_color_switch 全被吞掉 —— 2026-12-01 修复）。
        if (w !== warn) {
          if (warn) el.classList.remove(warn);
          if (w) el.classList.add(w);
          warn = w;
          scene.play(w ? 'countdown_color_switch' : 'countdown_continue_switch');
        }
        // 环形进度按「本次倒计时见过的最大值」算：宿主给的 total 是阶段上限，可能大于实际 deadline，
        // 直接用 secs/total 会让第一帧只剩半圈。最大值在秒数重新变大（新阶段）时重置。
        if (seconds === null) maxSeen = 0;
        else if (maxSeen <= 0 || seconds > maxSeen + 2) maxSeen = seconds;
        else maxSeen = Math.max(maxSeen, seconds);
        const frac = seconds !== null && maxSeen > 0 ? Math.max(0, Math.min(1, seconds / maxSeen)) : 1;
        el.style.setProperty('--u-fill', String(frac));
        if (total && total > 0) el.style.setProperty('--u-pct', Math.max(0, Math.min(100, (seconds / total) * 100)) + '%');
        return api;
      },
      mode(kind) { scene.play('countdown_mode_switch'); return api; },
      destroy() { scene.destroy(); },
    };
    if (o.seconds !== undefined) api.set(o.seconds, o.total);
    else paint(null);
    if (!o.choice && o.animate !== false && !warn) scene.play('countdown_continue_switch');
    return api;
  });
}

export function preloadUrsusCounter() {
  // 十张数字也要预热：首帧 digits 是逐位 pop 进来的，没预热时个位/十位会先空一下（0-9.png 是 30~32x43 的小图）。
  const names = ['img_back', 'img_bg_1', 'count_num_back', 'count_num_front', 'img_light_last', 'img_bg_2',
    'iflled_img_normal', 'iflled_img_last', 'single_desc'];
  for (let d = 0; d < 10; d++) names.push(String(d));
  for (const n of names) preloadImage(ursusArt(n));
}
