/**
 * 乌萨斯齐心团 —— 顶栏中央（[uc]ac_n_iron group_hud）
 *
 * 直接渲染客户端 group_hud 的 prefab 节点树（scenes/group_hud.json，598×68 设计像素），
 * 四组场景各自带官方入场动画：trans_rest / trans_battle / trans_coop / trans_boss。
 * 实时文字盖在 Unity 的 TMP 槽位上（回合数、生命、击杀 n/m、漏怪数）。
 *
 * 两种用法：
 *   1. 自带宿主（Preact）：UrsusHudCenter({ phase, roundText, lp, hud, onLeft, onRight, ... })
 *   2. 任意页面（无框架）：mountUrsusHud(el, { phase, round, lp, hud })
 */
import { mountUrsusScene } from './acUrsusScene.js';
import { ursusArt } from './acUrsusTheme.js';
import { preloadImage } from '../../../image.js';
import { t } from '../../../../../shared/i18n.js';

const GROUP_OF = [
  ['group_mid_screen/group_rest', 'rest'],
  ['group_mid_screen/group_battle', 'battle'],
  ['group_mid_screen/group_coop', 'coop'],
  ['group_mid_screen/group_boss', 'boss'],
];
const CLIP = { rest: 'trans_rest', battle: 'trans_battle', coop: 'trans_coop', boss: 'trans_boss' };

/** 把一个 prefab 路径归到 rest/battle/coop/boss 四组之一。 */
export function groupOfPath(path) {
  const p = String(path || '');
  // 场景节点现在直接存主题包 prefab 的 rel 路径（group_mid_screen/...，不含 prefab 根）；
  // 也兼容旧数据里带 group_hud/ 前缀的路径。两种都归一成 group_mid_screen/... 再匹配。
  const at = p.indexOf('group_mid_screen/');
  const rel = at >= 0 ? p.slice(at) : p;
  for (const [prefix, g] of GROUP_OF) if (rel.indexOf(prefix) === 0) return g;
  return 'root';
}

/** 阶段 → 场景组（boss 优先，再作战，再联防，其余休整）。 */
export function groupOfPhase(phase, previous = 'battle') {
  const p = String(phase || '').toUpperCase();
  if (p === 'SETTLE') return previous;
  if (p === 'BATTLE_CHECK') return 'rest';
  if (/BOSS|FINAL|HIDDEN_CORE/.test(p)) return 'boss';
  if (/UNITE|COOP/i.test(p)) return 'coop';
  if (/BATTLE|COMBAT|SETTLE|SHOP|PREP_OVER/i.test(p)) return 'battle';
  return 'rest';
}

/**
 * 把 HUD 挂到容器上。
 * @param {HTMLElement} el
 * @param {{phase?: string, round?: string|number, lp?: number|string, hp?: string|number, hud?: any, boss?: any,
 *          scale?: number, animate?: boolean}} opts
 */
export async function mountUrsusHud(el, opts) {
  const o = opts || {};
  let phase = groupOfPhase(o.phase);
  const scene = await mountUrsusScene(el, 'group_hud', {
    scale: o.scale || 1,
    // 只按顶栏（不含中屏窗口）算容器尺寸，窗口允许溢出往下挂
    boxFilter: function (path) { return String(path).indexOf('group_mid_screen') < 0; },
    texts: {
      'root_round/round/text_num': o.round === undefined ? '--' : o.round,
      'root_hp/text_hp': o.lp === undefined ? '--' : o.lp,
      'root_hp/root_lost_hp/text_lost': '',
      'group_mid_screen/group_battle/root_mask/group_trans/root_stage2/text': t('开始作战'),
      'group_mid_screen/group_coop/root_mask/group_trans/root_stage2/text': t('联防开始'),
      'group_mid_screen/group_boss/group_trans/root_mask/root_stage2/text': t('开始作战'),
      'group_mid_screen/group_battle/root_mask/group_normal/num_layout/text_current': o.hud && o.hud.killed !== undefined ? o.hud.killed : '0',
      'group_mid_screen/group_battle/root_mask/group_normal/num_layout/text_total': o.hud && o.hud.total !== undefined ? o.hud.total : '--',
      'group_mid_screen/group_battle/root_mask/group_normal/num_layout/text_splitter': '/',
      'group_mid_screen/group_coop/root_mask/group_normal/num_layout/text_current': o.hud?.killed ?? 0,
      'group_mid_screen/group_coop/root_mask/group_normal/num_layout/text_total': o.hud?.total ?? '--',
      'group_mid_screen/group_coop/root_mask/group_normal/num_layout/text_splitter': '/',
      // 用 000 占位让 num_layout 在挂载时按三位数分好格；实际值随后由 applyBoss 写入。
      'group_boss/group_normal/root_num/num_layout/text_current': '000',
      'group_boss/group_normal/root_num/num_layout/text_total': '000',
      'group_boss/group_normal/root_num/num_layout/text_splitter': '/',
    },
    textClass: 'u-hudc__num',
    visibleInactive: ['group_mid_screen/group_coop/root_mask/group_trans/root_stage1/root_char/char_fraid'],
  });

  // 领袖血条：prefab 的 hp_slider 只有底图/空 Fill Area，客户端运行时才填。这里补一层 fill，
  // 数值与 root_num 的 hp/max 一起由宿主每次推送（2026-11-29：之前只做了击杀数，Boss 血条永远空）。
  const hpSlider = el.querySelector('[data-path$="group_boss/group_normal/root_hp/hp_slider"]');
  let hpFills = hpSlider && hpSlider.querySelector('.u-boss-hp__fills');
  if (hpSlider && !hpFills) {
    hpFills = document.createElement('span');
    hpFills.className = 'u-boss-hp__fills';
    hpFills.setAttribute('aria-hidden', 'true');
    hpSlider.appendChild(hpFills);
  }
  const fmtBoss = (v) => Number.isFinite(Number(v)) && Number(v) >= 0 ? String(Math.round(Number(v))) : '--';
  const normPart = (p) => {
    const hp = Number(p && p.hp), max = Number(p && (p.max ?? p.maxHp));
    return { hp: Number.isFinite(hp) ? hp : null, max: Number.isFinite(max) ? max : null };
  };
  const applyBoss = (boss) => {
    let parts = boss && Array.isArray(boss.parts) && boss.parts.length ? boss.parts.map(normPart) : null;
    if (!parts) {
      const one = normPart(boss || {});
      parts = one.hp === null && one.max === null ? [] : [one];
    }
    let hp = 0, max = 0, known = parts.length > 0;
    for (const p of parts) {
      if (p.hp === null || p.max === null || p.max <= 0) { known = false; break; }
      hp += p.hp; max += p.max;
    }
    known = known && max > 0;
    if (hpFills) {
      const n = Math.max(1, parts.length);
      hpFills.style.setProperty('--parts', String(n));
      while (hpFills.children.length > n) hpFills.removeChild(hpFills.lastChild);
      while (hpFills.children.length < n) {
        const fill = document.createElement('i');
        fill.className = 'u-boss-hp__fill';
        hpFills.appendChild(fill);
      }
      for (let i = 0; i < n; i++) {
        const fill = hpFills.children[i];
        const p = parts[i];
        const frac = p && p.max > 0 && Number.isFinite(p.hp) ? Math.max(0, Math.min(1, p.hp / p.max)) : 0;
        fill.style.width = (frac * 100) + '%';
      }
    }
    scene.text('group_boss/group_normal/root_num/num_layout/text_current', known ? fmtBoss(hp) : '--');
    scene.text('group_boss/group_normal/root_num/num_layout/text_total', known ? fmtBoss(max) : '--');
    scene.text('group_boss/group_normal/root_num/num_layout/text_splitter', '/');
    if (hpSlider) hpSlider.title = known ? fmtBoss(hp) + ' / ' + fmtBoss(max) : t('敌方领袖');
  };
  applyBoss(o.boss);

  const nodes = Array.prototype.slice.call(el.querySelectorAll('.u-node, .u-text'));
  for (const n of nodes) n.dataset.group = groupOfPath(n.dataset.path || '');

  const groups = Array.prototype.slice.call(el.querySelectorAll('[data-group]'));
  const rootEls = groups.filter((n) => n.dataset.group === 'root');
  const lossPlate = el.querySelector('[data-path$="root_hp/root_lost_hp"]');
  let lastLp = o.lp;
  let lastPending = 0;
  let lossTimer;
  let enterTimer;
  let lossMotion;
  if (lossPlate) lossPlate.hidden = true;

  el.classList.add('u-hudc');
  if (o.plate !== false) el.classList.add('u-hudc--plate');
  el.dataset.phase = phase;

  function apply() {
    el.dataset.phase = phase;
    for (const n of groups) {
      const g = n.dataset.group;
      const on = g === 'root' || g === phase;
      n.style.visibility = on ? '' : 'hidden';
      n.style.opacity = on ? '' : '0';
    }
    if (o.animate !== false) {
      for (const n of rootEls) n.style.animationName = '';
      scene.play('');
      void el.offsetWidth;
      el.classList.add('u-hudc--enter');
      scene.play(CLIP[phase] || CLIP.rest);
      clearTimeout(enterTimer);
      enterTimer = setTimeout(() => el.classList.remove('u-hudc--enter'), 4800);
    }
  }
  apply();

  return {
    el: el,
    scene: scene,
    set(part) {
      if (part.phase !== undefined) {
        const next = groupOfPhase(part.phase, phase);
        if (next !== phase) { phase = next; apply(); }
        else el.dataset.phase = phase;
      }
      if (part.round !== undefined) scene.text('root_round/round/text_num', part.round);
      if (part.lp !== undefined) scene.text('root_hp/text_hp', part.lp);
      const pending = Number(part.pending) || 0;
      const reduction = Number.isFinite(part.lp) && Number.isFinite(lastLp) ? Math.max(0, lastLp - part.lp) : 0;
      if (lossPlate && (pending !== lastPending || reduction > 0)) {
        const loss = pending || (lastPending ? 0 : reduction);
        clearTimeout(lossTimer);
        lossMotion?.cancel();
        lossPlate.hidden = !loss;
        if (loss) {
          scene.text('root_hp/root_lost_hp/text_lost', `−${loss}`);
          if (o.animate !== false && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            lossMotion = lossPlate.animate([{ opacity: 0 }, { opacity: 1, offset: .17 }, { opacity: 1 }], { duration: 583 });
          }
          if (!pending) lossTimer = setTimeout(() => { lossPlate.hidden = true; }, 583);
        }
      }
      lastPending = pending;
      lastLp = part.lp;
      if (part.hud) {
        for (const group of ['battle', 'coop']) {
          const slot = `group_mid_screen/group_${group}/root_mask/group_normal/num_layout`;
          if (part.hud.killed !== undefined) scene.text(slot + '/text_current', part.hud.killed);
          if (part.hud.total !== undefined) scene.text(slot + '/text_total', part.hud.total);
        }
      }
      if (part.boss !== undefined) applyBoss(part.boss);
      return this;
    },
    replay() { apply(); return this; },
    destroy() { clearTimeout(enterTimer); clearTimeout(lossTimer); lossMotion?.cancel(); scene.destroy(); },
  };
}

/** 预取 HUD 需要的贴图（宿主在进房间前调用，避免第一帧掉图）。 */
export function preloadUrsusHud() {
  const names = ['bg_1', 'bg_2_boss', 'bg_2_desc', 'bg_round', 'icon_hp', 'bg_lose_hp', 'icon_rest', 'trans_cup',
    'icon_battle', 'trans_batte1', 'trans_batte2', 'trans_worm1', 'icon_sword_yellow', 'text_matte', 'bg_miss_enemy',
    'icon_coop', 'trans_coop1', 'trans_coop2', 'trans_coop3', 'trans_coop4', 'trans_worm2', 'battle_repeatline',
    'icon_warn', 'icon_trans_boss', 'icon_sword_red', 'boss_bg', 'icon_boss_num', 'boss_deco_txt', 'hp_bar', 'icon_boss'];
  for (const n of names) preloadImage(ursusArt(n));
}
