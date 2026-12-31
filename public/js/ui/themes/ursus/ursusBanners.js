/**
 * 乌萨斯齐心团 —— 局内横幅（回合开始 / 阶段 / 回合结算）的场景层。
 *
 * 主题包把自己的 prefab 原样导出成节点树（theme-library/ac_n_iron/scenes/round_start.json、
 * round_result.json），acUrsusScene.js 的 mountUrsusScene() 解锚点/布局组后画成 DOM，动画由 ac-ursus-anim.css 的
 * .u-iron_round_start_in / _out / _end_perfect / _end_miss / _end_done 驱动（容器加类即播、移除即复位）。
 *
 * 只有 ursus profile 在 matchPopups.js 中动态加载本模块。横幅至少保留到对应片段结束。
 *
 * 与 prefab 的对应关系：
 *   round_start ← RoundPopup（回合开始）
 *     · panel_round   回合号：text_round_before → text_round 的滚入，入场片段自带；
 *     · panel_sources 获得资金：group_sources/text_num，+ 号与钱币图标是贴图（round_plus / round_sources_icon）；
 *     · round_countdown 顶部缎带：回合开始时写「剩余 N 回合」。
 *   round_result ← ThemedResultDialog（作战结束）
 *     · prefab 的 groupPairs 把 panel_perfect / panel_miss 定义成互斥的两组，各带一套完全同位的画框
 *       （bg / desc_1 / desc_2 / img_title / light_1）；差别只在标签：perfect 是 tag_perfect，
 *       miss 是 tag_miss + desc（那条细橙线）。
 *     · 三支片段各写自己那组：iron_round_end_perfect 的曲线路径是 panel_perfect 的 bg / tag_perfect / …，
 *       iron_round_end_miss 与 _done 写的是 panel_miss 的 bg / tag_miss / desc / …（ac-ursus-anim.css 里按
 *       prefab 节点 id 绑定）。所以 perfect 只留 panel_perfect，miss / plain 只留 panel_miss，
 *       文本槽也跟着落在留下的那组里——否则曲线会打在隐藏副本上，画框不播入场。
 */
import { useEffect, useRef } from '../../../../vendor/hooks.module.js';
import { html, useTicker } from '../../components.js';
import { t } from '../../../../../shared/i18n.js';
import { ursusArt } from './acUrsusTheme.js';
import { loadScene, mountUrsusScene, preloadScene } from './acUrsusScene.js';
import { mountUrsusCounter } from './acUrsusCounter.js';
import { remainAt } from '../../matchStatus.js';
import { serverNow } from '../../../store.js';

const START_IN = 'iron_round_start_in';
const START_OUT = 'iron_round_start_out';
const END_CLIP = { perfect: 'iron_round_end_perfect', loss: 'iron_round_end_miss', plain: 'iron_round_end_done' };

// round_result 的两组（prefab 的 groupPairs：_perfectGrp / _missGrp），路径都以它们开头。
const PANEL = { perfect: 'round_result/panel_perfect', miss: 'round_result/panel_miss' };
// 每一组自己的文本槽：标题条是两组各一个，标签 perfect/miss 各一个。
const SLOT = {
  perfect: { title: PANEL.perfect + '/img_title/text_title', tag: PANEL.perfect + '/tag_perfect/text_perfect' },
  miss: {
    title: PANEL.miss + '/img_title/text_title',
    tag: PANEL.miss + '/tag_miss/text',
    count: PANEL.miss + '/tag_miss/layout/text_count',
  },
};
// 只留与片段同名的那一组；plain（iron_round_end_done）也是 miss 组，只是没有标签。
const HIDE = {
  perfect: [PANEL.miss],
  loss: [PANEL.perfect],
  plain: [PANEL.perfect, PANEL.miss + '/tag_miss'],
};

const RS = (sub) => 'round_start/container/' + sub;
const COUNTDOWN = RS('round_countdown');
const BANNER_SCENES = ['game_start', 'round_start', 'round_result', 'help_battle', 'effect_choose_self_select', 'panel_countdown_effect_choose'];

export function preloadUrsusBannerScenes() {
  for (const name of BANNER_SCENES) loadScene(name).then(preloadScene).catch(() => {});
}

/**
 * 场景的缩放：prefab 的坐标是 1922×1080 的设计像素，css/theme.css 里 1rem = 其中的 100px，所以根字号 / 100
 * 正好让横幅在桌面上 1:1、在手机上跟着缩（界面大小 --sp-ui 也一起生效）。
 */
function sceneScale() {
  if (typeof document === 'undefined' || !document.documentElement) return 1;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(rem) && rem > 0 ? Math.max(0.3, Math.min(1.3, rem / 100)) : 1;
}

/** 两位回合号（与 matchPopups.js roundDigits 同形：00 起、两位）。 */
const digits = (n) => String(Math.max(0, Math.trunc(Number(n) || 0)) % 100).padStart(2, '0');

/**
 * 把 prefab 挂到 host 上；卸载时销毁。入场片段播完不会自己消失，出场片段由调用方按原有时长补播。
 * @param {{current: HTMLElement|null}} host
 * @param {string} prefab
 * @param {object} opts mountUrsusScene 的选项
 * @param {(api: any) => void} [onReady] 场景就绪（fetch + 贴图预载完成）后回调
 */
function useUrsusScene(host, prefab, opts, onReady) {
  useEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    let dead = false;
    let api = null;
    mountUrsusScene(el, prefab, opts)
      .then((scene) => {
        if (dead) { try { scene.destroy(); } catch { /* 已经卸载了 */ } return; }
        api = scene;
        if (onReady) onReady(scene);
      })
      .catch((error) => { if (!dead) console.error('[ursus banner] ' + prefab, error); });
    return () => {
      dead = true;
      try { if (api) api.destroy(); } catch { /* 已经没了 */ }
    };
    // 一个横幅只挂一次：screens/game.js 靠 key 重挂，与原来 useTimedLeave 的用法一致。
  }, []);
}

// 第 50 帧触发的 spot 是一次性发射器。导出未附材质，演示页以金色方形显示。
function playIncomeBurst(api, elapsed) {
  if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const emitter = api.scene.nodes.find(node => node.ps && node.rel === 'container/panel_sources/ui_particle/spot');
  const host = emitter && api.node(emitter.id);
  if (!host) return;
  const { speed, speed0, life, size, color, sizeKeys } = emitter.ps;
  for (let i = 0; i < 6; i += 1) {
    const bit = document.createElement('i');
    bit.className = 'ubanner__income-particle';
    bit.setAttribute('aria-hidden', 'true');
    bit.style.backgroundColor = `rgb(${color.slice(0, 3).map(v => Math.round(255 * v)).join(' ')})`;
    bit.style.maskImage = `url("${ursusArt('white_sprite')}")`;
    host.append(bit);
    const angle = (i * 0.618034 + 0.12) * 2 * Math.PI;
    const frames = sizeKeys.map(([offset, scale]) => ({
      offset,
      transform: `translate(${Math.cos(angle) * speed0 * life * offset}px, ${Math.sin(angle) * speed0 * life * offset * .65}px) scale(${size * scale})`,
      opacity: color[3] * Math.min(1, (1 - offset) * 3),
    }));
    const delay = Math.max(0, 50 / 60 * 1000 - elapsed) + i * 35 / speed;
    const motion = bit.animate(frames, { delay, duration: life / speed * 1000, fill: 'forwards' });
    motion.finished.then(() => bit.remove(), () => bit.remove());
  }
}

/** 模拟开始与轮到你选分别使用乌萨斯自己的 prefab。 */
export function GoalBanner({ goal }) {
  const host = useRef(null);
  const title = t('开始模拟');
  useUrsusScene(host, 'game_start', {
    clip: 'iron_game_start_dialog_show', scale: sceneScale() * 1.0614,
    texts: { 'container/text_mask/text_title': title, 'container/text_mask/text_goal': goal },
  });
  return html`<div class="ubanner ubanner--goal" role="status" aria-label=${goal} data-testid="protocol-boot">
    <div class="ubanner__scene" ref=${host}></div>
  </div>`;
}

export function TurnBanner({ onDone }) {
  const host = useRef(null);
  const title = t('轮到你选');
  useUrsusScene(host, 'effect_choose_self_select', {
    clip: 'iron_panel_your_turn_show', scale: sceneScale() * 1.071,
    texts: { 'img_pop/text_desc': title },
  });
  useEffect(() => {
    const timer = setTimeout(() => onDone?.(), 1350);
    return () => clearTimeout(timer);
  }, []);
  return html`<div class="ubanner ubanner--turn" role="status" aria-label=${title} data-testid="turn-popup">
    <div class="ubanner__scene" ref=${host}></div>
  </div>`;
}

export function ChoiceCounter({ deadline, total }) {
  useTicker(200);
  const host = useRef(null);
  const api = useRef(null);
  const remain = Number.isFinite(deadline) ? remainAt(deadline, serverNow()) : null;
  const latest = useRef(null);
  latest.current = { remain, total };
  useEffect(() => {
    let dead = false;
    const value = latest.current;
    mountUrsusCounter(host.current, {
      choice: true, seconds: value.remain, total: value.total,
      scale: sceneScale(), fit: { w: 174, h: 92 },
    }).then(counter => {
      if (dead) { counter.destroy(); return; }
      api.current = counter;
      counter.set(latest.current.remain, latest.current.total);
    }).catch(error => { if (!dead) console.error('ursus choice countdown', error); });
    return () => { dead = true; api.current?.destroy(); api.current = null; };
  }, []);
  useEffect(() => { api.current?.set(remain, total); }, [remain, total]);
  return html`<div class="ursus-choice-clock" role="timer" aria-label=${remain == null ? t('无倒计时') : t('剩余{remain}秒', { remain })}>
    <div class="ursus-choice-clock__scene" ref=${host}></div>
  </div>`;
}

/** 回合开始横幅：主题包 round_start + iron_round_start_in（出场 iron_round_start_out）。 */
export function RoundPopup({ round, gain = null, left = null, hold = 2300, leave = 280, onDone }) {
  const k = sceneScale();
  const host = useRef(null);
  const scene = useRef(null);
  const gainRef = useRef(gain);
  gainRef.current = gain;
  const started = useRef(0);
  const burst = useRef(false);
  const showGain = value => {
    if (!scene.current) return;
    scene.current.text(RS('panel_sources/group_sources/text_num'), value > 0 ? Math.trunc(value) : '');
    if (value > 0 && !burst.current && performance.now() - started.current < hold) {
      burst.current = true;
      playIncomeBurst(scene.current, performance.now() - started.current);
    }
  };
  const amount = Number.isFinite(gain) && gain > 0 ? Math.trunc(gain) : null;
  const texts = {
    [RS('panel_round/text_title')]: t('回合'),
    [RS('panel_round/text_round_before')]: digits(round - 1),
    [RS('panel_round/text_round')]: digits(round),
    [RS('panel_sources/text_title')]: t('获得'),
    [RS('panel_sources/group_sources/text_num')]: amount == null ? '' : amount,
  };
  if (left) texts[RS('round_countdown/mask/text_round')] = t('剩余') + ' ' + left + ' ' + t('回合');
  useUrsusScene(host, 'round_start', {
    clip: START_IN,
    scale: k,
    hide: left ? [] : [COUNTDOWN],
    texts,
  }, (api) => {
    scene.current = api;
    started.current = performance.now();
    showGain(gainRef.current);
  });
  useEffect(() => { showGain(amount); }, [amount]);
  useEffect(() => {
    const a = setTimeout(() => scene.current?.play(START_OUT), hold);
    const b = setTimeout(() => onDone?.(), hold + Math.max(334, leave));
    return () => { clearTimeout(a); clearTimeout(b); };
  }, []);
  return html`<div class="ubanner ubanner--round" style=${'--ub-k:' + k}
      role="status" aria-live="polite" aria-label=${t('第 {r} 回合', { r: round })} data-testid="round-popup" data-kind="round">
    <div class="ubanner__scene" ref=${host}></div>
  </div>`;
}

/**
 * 联防横幅：主题包自己的 help_battle prefab（红色标题条 + 人物 + 箭头），
 * clip 是 iron_help_battle。旧实现拿 round_start 顶替、再把回合/资金两组藏掉，标题条是空的，
 * 只剩一块红底压在人物上（2026-11-29）。
 */
export function PhasePopup({ title, sub = null, duration = 2200, leave = 280, onDone }) {
  const k = sceneScale();
  const host = useRef(null);
  // prefab help_battle 只有 bg / group_arrow / img_title / desc_1 / desc_2 这几枝：标题条上的一行字，
  // 没有副标题、也没有顶部英文小字。副标题（联防：A、B …）只留在 aria-label 里，不再画到画面上。
  useUrsusScene(host, 'help_battle', {
    clip: 'iron_help_battle',
    scale: k,
    textClass: 'u-banner-title',
    texts: { 'container/img_title/text_title': title == null ? '' : String(title) },
  });
  useEffect(() => {
    // 与 WebPhasePopup 的 useTimedLeave(duration, onDone) 同一套时序：到点收起、leave 后交还调用方
    const timer = setTimeout(() => onDone?.(), Math.max(3000, duration + leave));
    return () => clearTimeout(timer);
  }, []);
  return html`<div class="ubanner ubanner--phase" style=${'--ub-k:' + k}
      role="status" aria-live="polite" aria-label=${sub ? String(title) + ' ' + String(sub) : String(title)} data-testid="phase-popup" data-kind="phase">
    <div class="ubanner__scene" ref=${host}></div>
  </div>`;
}

/**
 * 回合结算横幅（作战结束）：perfect = 全员无伤，loss = 生命值减少 −N，plain = 只有标题的结算。
 * 时长沿用 ui/components.js ResultDialog 的语义：duration > 0 自动收起，再加 leave（它自己的 300 ms）。
 */
export function ResultBanner({ tone = 'mint', title, sub = null, loss = 0, duration = 0, leave = 300, onDone }) {
  const kind = tone === 'red' ? 'loss' : tone === 'mint' ? 'perfect' : 'plain';
  const k = sceneScale();
  const host = useRef(null);
  const n = Math.max(0, Math.trunc(Number(loss) || 0));
  const slot = kind === 'perfect' ? SLOT.perfect : SLOT.miss;
  const texts = { [slot.title]: title == null ? '' : String(title) };
  if (kind === 'perfect' && sub) texts[slot.tag] = String(sub);
  if (kind === 'loss') {
    // 「生命值减少 −{n}」：prefab 把这句话拆成「文字 + 骷髅 N」——文字只留「生命值减少」，
    // 那个「−」由 tag_round_end_miss_icon 的贴图当项目符号，N 走 text_count 的文本槽。
    // 不去掉「−」的话 6 个字会顶满 125px 的文本槽、压到右边的「⊙ N」上。
    const words = sub == null ? '' : String(sub);
    texts[slot.tag] = n > 0 ? (words.replace(/\s*[−–—-]?\s*\d+\s*$/u, '').trim() || words) : words;
    if (n > 0) texts[slot.count] = n;
  }
  useUrsusScene(host, 'round_result', {
    clip: END_CLIP[kind],
    scale: k,
    hide: HIDE[kind],
    texts,
  });
  useEffect(() => {
    if (!(duration > 0)) return undefined;
    const timer = setTimeout(() => onDone?.(), Math.max(3000, duration + leave));
    return () => clearTimeout(timer);
  }, []);
  return html`<div class="ubanner ubanner--result" style=${'--ub-k:' + k} role="status" aria-live="polite"
      aria-label=${sub ? String(title) + ' ' + String(sub) : String(title)} data-testid="battle-over-popup" data-kind=${kind}>
    <div class="ubanner__scene" ref=${host}></div>
  </div>`;
}
