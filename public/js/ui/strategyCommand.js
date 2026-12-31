import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, HexBadge } from './components.js';
import { BandIcon, GIcon, RichText } from './gameComponents.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';
import { bandCommand } from '../../../shared/bandCommand.js';
import { toast } from './toasts.js';
import { PHASE } from '../../../shared/constants.js';
import { isCombatPhase } from './gameLogic/phases.js';
import { strategyArrow } from './strategyAim.js';

let arrowSequence = 0;

/** View and use are distinct controls: the portrait represents the command, the left button its description. */
export function StrategyPeek({ bandId: strategyId, phase, ready = false, funds = 0, currentCost = null, status = null, onUse = null }) {
  const bandId = status?.bandId || strategyId;
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState(false);
  const [aim, setAim] = useState(null);
  const [busy, setBusy] = useState(false);
  const root = useRef(null);
  const hintRef = useRef(null);
  const arrowId = useRef(null);
  if (!arrowId.current) arrowId.current = `strategy-arrow-${++arrowSequence}`;
  const [hintPosition, setHintPosition] = useState({ top: 120, left: 0 });
  const gesture = useRef(null);
  const suppressClick = useRef(false);
  const band = data.lookup('bands', bandId);
  const command = bandCommand(data.getRaw('bands')?.[bandId] || band, currentCost);
  const showUses = Number.isInteger(status?.remaining) && (command.cost === 0 || bandId === 'band_support');
  const allowed = phase === 'PREP' && !ready;
  const viewing = isCombatPhase(phase) || phase === PHASE.SETTLE;
  const toggleDetails = () => { setOpen(value => !value); setNotice(false); setAim(null); };
  useEffect(() => { setOpen(false); setNotice(false); setAim(null); gesture.current = null; suppressClick.current = false; }, [bandId, phase, ready]);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(false), 2600);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!open && !aim) return undefined;
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    const escape = event => { if (event.key === 'Escape') { if (gesture.current) suppressClick.current = true; setOpen(false); setAim(null); gesture.current = null; } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open, !!aim]);
  useLayoutEffect(() => {
    if (!aim || !root.current) return undefined;
    const screen = root.current.closest('.gm');
    const bonds = screen?.querySelector('.gm__bonds');
    const header = screen?.querySelector('.gtop__center');
    const portrait = root.current.querySelector('.battle-strategy__portrait');
    const update = () => {
      const bondRect = bonds?.getBoundingClientRect();
      const anchor = bondRect?.height ? bondRect : header?.getBoundingClientRect();
      const width = hintRef.current?.getBoundingClientRect().width || 0;
      const left = Math.max(width / 2 + 12, Math.min(window.innerWidth - width / 2 - 12, anchor ? (anchor.left + anchor.right) / 2 : window.innerWidth / 2));
      const rect = portrait.getBoundingClientRect();
      const height = hintRef.current?.offsetHeight || 50;
      let top = Math.max(12, (anchor?.bottom || 80) + 12);
      if (left + width / 2 > rect.left && left - width / 2 < rect.right && top < rect.bottom + 8 && top + height > rect.top) top = rect.bottom + 12;
      top = Math.min(window.innerHeight - height - 12, top);
      setHintPosition(old => old.top === top && old.left === left ? old : { top, left });
      const origin = { sx: rect.left + rect.width / 2, sy: rect.top + rect.height / 2, radius: Math.max(rect.width, rect.height) / 2 + 8 };
      if (gesture.current) Object.assign(gesture.current, origin);
      setAim(old => old && (old.sx !== origin.sx || old.sy !== origin.sy || old.radius !== origin.radius) ? { ...old, ...origin } : old);
    };
    const sizes = new ResizeObserver(update);
    for (const node of [bonds, header, portrait, hintRef.current]) if (node) sizes.observe(node);
    window.addEventListener('resize', update);
    update();
    return () => { sizes.disconnect(); window.removeEventListener('resize', update); };
  }, [!!aim]);
  if (!band) return null;
  const canUse = () => {
    if (!allowed) { toast(t('请在休整期取消就绪后使用指令'), 'warn'); return false; }
    if (busy) return false;
    if (status && !status.available) { toast(t(status.reason), 'warn'); return false; }
    if (command.cost > funds) { toast(t('资金不足'), 'warn'); return false; }
    return true;
  };
  const use = async target => {
    setAim(null);
    if (!canUse()) return;
    if (!onUse) { toast(t('该指令的实际效果尚未接入'), 'warn'); return; }
    setBusy(true);
    try { await onUse({ ...target, targetType: command.target }); }
    finally { setBusy(false); }
  };
  const down = event => {
    if (viewing) return;
    if (command.mode !== 'drag' || event.button !== 0 || !canUse()) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, sx: rect.left + rect.width / 2, sy: rect.top + rect.height / 2, radius: Math.max(rect.width, rect.height) / 2 + 8, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    setOpen(false);
  };
  const move = event => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - g.x, event.clientY - g.y) < 5 && !g.moved) return;
    g.moved = true;
    setAim({ sx: g.sx, sy: g.sy, radius: g.radius, x: event.clientX, y: event.clientY });
  };
  const up = event => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId) return;
    gesture.current = null;
    suppressClick.current = true;
    if (g.moved) {
      const dx = event.clientX - g.sx, dy = event.clientY - g.sy;
      if (Math.hypot(dx, dy) < 50) { setAim(null); return; }
      void use({ clientX: event.clientX, clientY: event.clientY });
    } else setAim({ sx: g.sx, sy: g.sy, radius: g.radius, x: g.sx - 80, y: g.sy + 80, armed: true });
  };
  const click = () => {
    if (viewing) { toggleDetails(); return; }
    if (suppressClick.current) { suppressClick.current = false; return; }
    if (command.mode === 'passive') { setNotice(true); setOpen(false); return; }
    if (command.mode === 'click') { void use({}); return; }
    if (canUse()) {
      const rect = root.current.querySelector('.battle-strategy__portrait').getBoundingClientRect();
      setAim({ sx: rect.left + rect.width / 2, sy: rect.top + rect.height / 2, x: rect.left - 60, y: rect.bottom + 60, armed: true });
    }
  };
  const hint = command.target === 'tile' ? t('请指向一个可用地块') : command.target === 'shopChess' ? t('请指向调度中心内的干员')
    : command.target === 'shopItem' ? t('请指向调度中心内的装备') : t('请指向战场或整备区的干员');
  const angle = aim ? Math.atan2(aim.y - aim.sy, aim.x - aim.sx) * 180 / Math.PI : 0;
  const length = aim ? Math.hypot(aim.x - aim.sx, aim.y - aim.sy) : 0;
  const arrow = strategyArrow(length, aim?.radius || 0);
  return html`<div class=${`battle-strategy${viewing ? ' is-viewing' : ''}`} ref=${root}>
    ${open ? html`<section class="battle-strategy__details" role="region" aria-label=${band.name}>
      <h3>${band.name}</h3><${RichText} text=${(band.descRaw || band.desc).replace(/[（(]消耗\s*\d+[）)]/g, '')} class="battle-strategy__desc" />
    </section>` : null}
    ${notice ? html`<div class="battle-strategy__notice" role="status">
      <svg class="battle-strategy__notice-icon" viewBox="0 0 64 64" aria-hidden="true"><path d="M18 13h-5L5 21v20l8 8h5m28-36h5l8 8v20l-8 8h-5M23 10h18v43H23z" fill="none" stroke="currentColor" stroke-width="3" /><path d="M29 23h7v23h-7zm0-10h7v7h-7z" fill="currentColor" /></svg>
      <span>${t('被动指令无法主动使用')}</span></div>` : null}
    <button type="button" class="battle-strategy__toggle" title=${t('查看')} aria-label=${t('查看')} aria-expanded=${open} onClick=${toggleDetails}>
      <span><${GIcon} name="search" />${t('查看')}</span>
    </button>
    <button type="button" class=${`battle-strategy__portrait is-${viewing ? 'view' : command.mode}${busy ? ' is-busy' : ''}`} aria-label=${viewing ? `${t('查看')} · ${band.name}` : band.name} title=${band.name} aria-expanded=${viewing ? open : undefined}
      onKeyDown=${event => { if (event.key === ' ' || event.key === 'Enter') event.stopPropagation(); }}
      onClick=${click} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${() => { gesture.current = null; setAim(null); }} onContextMenu=${event => { event.preventDefault(); gesture.current = null; setAim(null); }}>
      <${BandIcon} bandId=${bandId} size="lg" />
      ${command.cost > 0 ? html`<span class="battle-strategy__cost" aria-label=${t('消耗 {n} 金币', { n: command.cost })}><${HexBadge} value=${command.cost} size="sm" /></span>` : null}
      ${showUses ? html`<span class="battle-strategy__uses" aria-label=${t('剩余 {n} 次', { n: status.remaining })}>${status.remaining}</span>` : null}
      ${status && !status.available ? html`<span class="battle-strategy__locked">${status.readyRound > status.round ? t('冷却 {n} 回合', { n: status.readyRound - status.round }) : t(status.reason)}</span>` : null}
    </button>
    ${aim ? html`<div class="strategy-aim" onPointerMove=${event => { if (aim.armed) setAim({ ...aim, x: event.clientX, y: event.clientY }); }}
      onPointerDown=${event => { if (aim.armed) { event.preventDefault(); event.stopPropagation(); void use({ clientX: event.clientX, clientY: event.clientY }); } }} style=${aim.armed ? undefined : 'pointer-events:none'}>
      <div class="strategy-aim__hint" ref=${hintRef} style=${`top:${hintPosition.top}px;left:${hintPosition.left}px`} role="status">${hint}</div>
      <svg class="strategy-aim__arrow" aria-hidden="true">
        <defs>
          <linearGradient id=${`${arrowId.current}-fill`} gradientUnits="userSpaceOnUse" x1=${arrow.start} y1="0" x2=${length} y2="0">
            <stop offset="0" stop-color="#00cbaa" stop-opacity=${arrow.tailOpacity} />
            <stop offset=".35" stop-color="#00d8b5" stop-opacity=${Math.min(.65, arrow.tailOpacity + .18)} />
            <stop offset=".8" stop-color="#00d8b5" stop-opacity=".78" />
            <stop offset="1" stop-color="#00edc1" stop-opacity=".96" />
          </linearGradient>
          <mask id=${`${arrowId.current}-portrait`} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
            <rect width="100%" height="100%" fill="white" />
            <circle cx=${aim.sx} cy=${aim.sy} r=${aim.radius || 0} fill="black" />
          </mask>
        </defs>
        <g mask=${`url(#${arrowId.current}-portrait)`}><g transform=${`translate(${aim.sx} ${aim.sy}) rotate(${angle})`}>
          <path d=${arrow.path} fill=${`url(#${arrowId.current}-fill)`} stroke=${`url(#${arrowId.current}-fill)`} />
        </g></g>
      </svg>
    </div>` : null}
  </div>`;
}
