/**
 * 乌萨斯齐心团 —— 装饰层（危险条纹 / 旗帜徽记 / 冲压字）。
 * 纯 DOM + CSS，不碰游戏逻辑；主题关掉时自己拆干净。
 */
import { AC_URSUS_ZH, ursusArt } from './acUrsusTheme.js';
import { preloadImage, recoverImageError } from '../../../image.js';
import { getLang, N_, t } from '../../../../../shared/i18n.js';

const THEME = 'ac_n_iron';
const PHASE_TEXT = { wait: N_('回合开始'), rest: N_('休整阶段'), battle: N_('作战阶段'), boss: 'BOSS', settle: N_('作战结束') };

function isUrsus() {
  return typeof document !== 'undefined'
    && document.documentElement.getAttribute('data-ac-terminal-theme') === THEME;
}
function host() {
  return document.querySelector('.gm') || document.querySelector('#app') || document.body;
}
function ensureTape() {
  const h = host();
  if (h.querySelector(':scope > .ac-ursus-tape--top')) return;
  for (const side of ['top', 'bottom']) {
    const el = document.createElement('div');
    el.className = 'ac-ursus-tape ac-ursus-tape--' + side;
    el.setAttribute('aria-hidden', 'true');
    h.appendChild(el);
  }
}
function ensureBadge() {
  const h = host();
  const existing = h.querySelector(':scope > .ac-ursus-badge b');
  const label = t(AC_URSUS_ZH);
  if (existing) {
    if (existing.textContent !== label) existing.textContent = label;
    return;
  }
  const el = document.createElement('div');
  el.className = 'ac-ursus-badge';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<i class="ac-ursus-badge__flag"></i>'
    + '<span class="ac-ursus-badge__txt">УРСУС<b></b></span>';
  el.querySelector('b').textContent = label;
  const mark = preloadImage(ursusArt('bg'), { onError: (event) => recoverImageError(event) });
  mark.className = 'ac-ursus-badge__mark';
  mark.alt = '';
  mark.draggable = false;
  el.insertBefore(mark, el.lastElementChild);
  h.appendChild(el);
}
let lastPhase = '', lastLang = '';
function ensureStamp(phase) {
  const lang = getLang();
  if (!phase || (phase === lastPhase && lang === lastLang)) return;
  const phaseChanged = phase !== lastPhase;
  lastPhase = phase;
  lastLang = lang;
  const h = host();
  let el = h.querySelector(':scope > .ac-ursus-stamp');
  if (!el) {
    el = document.createElement('div');
    el.className = 'ac-ursus-stamp';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<i class="ac-ursus-stamp__bar"></i><span class="ac-ursus-stamp__txt"></span>';
    h.appendChild(el);
  }
  const txt = el.querySelector('.ac-ursus-stamp__txt');
  if (txt) txt.textContent = PHASE_TEXT[phase] ? t(PHASE_TEXT[phase]) : phase;
  if (!phaseChanged) return;
  el.classList.remove('is-play');
  void el.offsetWidth;
  el.classList.add('is-play');
  clearTimeout(el._t);
  el._t = setTimeout(function () { el.classList.remove('is-play'); }, 1400);
}
function guessPhase() {
  const d = document;
  const p = d.querySelector('[data-phase]');
  if (p) return p.getAttribute('data-phase');
  if (d.querySelector('.is-boss')) return 'boss';
  if (d.querySelector('.countdown, .gtopc__win')) return 'rest';
  if (d.querySelector('.gm__hud') && d.querySelector('.shop, .gm__shop')) return 'battle';
  return '';
}
let scheduled = false;
function tick() {
  if (!isUrsus()) {
    document.querySelectorAll('.ac-ursus-tape, .ac-ursus-badge, .ac-ursus-stamp').forEach(function (n) { n.remove(); });
    return;
  }
  ensureTape(); ensureBadge(); ensureStamp(guessPhase());
}
function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(function () { scheduled = false; tick(); });
}
export function installUrsusTape() {
  if (typeof document === 'undefined') return;
  if (window.__AC_URSUS_TAPE__) return;
  window.__AC_URSUS_TAPE__ = { tick: tick };
  const boot = function () {
    tick();
    const mo = new MutationObserver(schedule);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ac-terminal-theme'] });
    mo.observe(host(), { childList: true, subtree: true, attributes: true, attributeFilter: ['data-phase', 'class'] });
    setInterval(tick, 2000);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
installUrsusTape();
