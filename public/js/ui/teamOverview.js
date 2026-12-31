import { TerminalClip } from './terminalClip.js';
import { InitialDamageMark } from './themes/initial/bannerCards.js';
import { INITIAL_THEME_ART } from './initialThemeArt.js';
import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon, BondDisc, roman } from './components.js';
import { PlayerAvatar, playerAvatarStatus, Img, GIcon, BandIcon, UnitThumb, RichText } from './gameComponents.js';
import { useAccount } from './accounts.js';
import { EmoteBubble } from './emotes.js';
import { sortedPlayers, teamFrameIds, diyRecordFor } from './gameLogic.js';
import { rowLp, rowLpTip, teammateFieldShown } from './teamPanel.js';
import { data } from '../data.js';
import { bondIconUrl, uiUrl } from './assetUrls.js';
import { isUITheme, nameCardOf, nameStyleOf } from '../../../shared/cosmetics.js';
import { bondBoardKeys, bondTierTag } from './bondStrip.js';
import { bondDisplayStage } from './gameLogic/bonds.js';
import { ClosureBondPalette } from './acClosureBonds.js';
import { DEFAULT_EQUIP_SLOTS, equipSlotCap } from '../../../shared/equipSlots.js';
import { PHASE } from '../../../shared/constants.js';
import { t } from '../../../shared/i18n.js';
import { useStore } from '../store.js';
import { useHorizontalDrag } from './horizontalDrag.js';
import { getUITheme, hasTerminalTheme } from './uiThemes.js';
import { AC_THEME, acThemeArt } from './acTheme.js';

function StreakMark({ count, closure }) {
  const rank = count >= 5 ? 2 : 1;
  const base = closure ? acThemeArt('img_streak_base', AC_THEME.CLOSURE) : INITIAL_THEME_ART[`win_streak_${rank}_base`];
  const deco = closure ? acThemeArt('img_streak_deco', AC_THEME.CLOSURE) : null;
  return html`<span class=${`team__streak team__streak--${rank} ${closure ? 'team__streak--closure' : `initial-streak initial-streak--${rank}`}`}
    role="img" aria-label=${t('连续完美通关 {n} 回合', { n: count })}>
    ${closure && rank === 2 ? html`<span class="team__streak-plate team__streak-plate--rear">
      <${Img} src=${base} loading="eager" />
      <${Img} class="team__streak-deco" src=${deco} loading="eager" />
    </span>` : null}
    <span class="team__streak-plate">
      <${Img} src=${base} loading="eager" fallback=${html`<i class="team__streak-fallback"></i>`} />
      ${deco ? html`<${Img} class="team__streak-deco" src=${deco} loading="eager" />` : null}
    </span>
    <span class="team__streak-sparks" aria-hidden="true">
      <i></i><i></i><i></i>${rank === 2 ? html`<i></i>` : null}
    </span>
    ${closure && rank === 2 ? html`
      <${Img} class="team__streak-star" src=${acThemeArt('img_streak_star', AC_THEME.CLOSURE)} loading="eager" />
      <${Img} class="team__streak-star team__streak-star--small" src=${acThemeArt('img_player_damage_star', AC_THEME.CLOSURE)} loading="eager" />
    ` : null}
    <b>${count}</b>
  </span>`;
}

/** Only activated, enabled bonds belong in the team summary. */
export function overviewBonds(bonds, live = null) {
  return (Array.isArray(bonds) ? bonds : []).filter(b => b.active && !b.off)
    .map(b => ({ ...b, layers: live?.[b.bondId] ?? b.layers ?? 0 }));
}

function OverviewUnit({ piece, ownerId }) {
  const base = data.lookup('chess', piece.id);
  const rec = (piece.diy ? diyRecordFor(base, piece.diy, { chess: data.get('chess'), backups: data.get('backups') }) : null) || base;
  const slots = equipSlotCap(rec, data.get('config')?.economy?.equipPerChess);
  return html`<span class=${`team-overview__unit${piece.golden ? ' is-elite' : ''}`} data-uid=${piece.uid}>
    <${UnitThumb} id=${piece.id} rec=${rec} golden=${piece.golden} ownerId=${ownerId} skin=${piece.skin} />
    ${piece.items?.length && slots <= DEFAULT_EQUIP_SLOTS ? html`<span class="team-overview__equipment" aria-label=${t('装备')}>
      ${Array.from({ length: slots }, (_, i) => {
        const item = piece.items[i], rec = item ? data.lookup('items', typeof item === 'string' ? item : item.id) : null;
        return html`<i key=${i} class=${rec ? rec.isGolden ? 'is-elite' : 'is-filled' : ''} title=${rec?.name || ''}></i>`;
      })}</span>` : null}
  </span>`;
}

function OverviewBond({ entry, theme }) {
  const rec = data.lookup('bonds', entry.bondId);
  const assets = data.get('assets');
  const thresholds = entry.thresholds?.length ? entry.thresholds : rec?.thresholds || [];
  const required = thresholds[0] || 1;
  const { actual } = bondBoardKeys(entry.count, thresholds, true);
  const ursus = theme === 'ursus';
  const board = ursus ? null : theme === 'initial' ? INITIAL_THEME_ART[actual] : uiUrl(assets, `bond_board/${actual}`, theme);
  const icon = (!ursus && uiUrl(assets, `bond_icon/icon_${entry.bondId}`, theme)) || bondIconUrl(assets, entry.bondId);
  const stage = ursus ? bondTierTag(entry.count, entry.tier, thresholds).shown
    : bondDisplayStage(rec, entry, data.lookup('effects', rec?.effectKey));
  return html`<${BondDisc} name=${rec?.name || entry.bondId} icon=${icon} board=${board} active=${true}
    members=${required} requiredMembers=${required} ringGap=${ursus ? 12 : undefined}
    layers=${rec?.noStack ? undefined : entry.layers} size="sm">
    <span class="team-overview__bond-stage" aria-hidden="true">
      ${theme === 'initial' ? roman(stage) : Array.from({ length: Math.min(4, stage) }, (_, i) => html`<i key=${i}></i>`)}
    </span>
  <//>`;
}

function playerTag(player, account) {
  return account?.tag || String((player.seat ?? 0) + 1).padStart(4, '0');
}

function StrategyDetails({ player, band, self, onClose }) {
  const account = useAccount(player.isBot ? null : player.playerId);
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const panel = dialog.current;
    panel.showModal();
    return () => panel.close();
  }, []);
  return html`<dialog ref=${dialog} class="team-overview__details" aria-labelledby="team-strategy-title"
    onCancel=${e => { e.preventDefault(); onClose(); }}
    onClick=${e => { if (e.target === e.currentTarget) onClose(); }}>
    <div class="team-strategy">
      <header class="team-strategy__header">
        <${PlayerAvatar} player=${player} avatar=${account?.avatar} self=${self} />
        <div class="team-strategy__identity">
          <b>${player.name || t('博士')}</b><span>#${playerTag(player, account)}</span>
        </div>
        <button type="button" class="team-strategy__close" aria-label=${t('关闭')} autofocus onClick=${onClose}>
          <${Icon} name="close" />
        </button>
      </header>
      <div class="team-strategy__body">
        <div class="team-strategy__visual">
          <${BandIcon} bandId=${player.bandId} size="lg" />
          ${Number.isFinite(band.totalHp) ? html`<div class="team-strategy__hp">
            <span>${t('初始生命值')}</span><b class="num">${band.totalHp}</b>
          </div>` : null}
        </div>
        <div class="team-strategy__copy">
          <span class="team-strategy__status">${t('已选定策略')}</span>
          <h2 id="team-strategy-title">${band.name}</h2>
          <${RichText} as="p" text=${band.descRaw || band.desc || band.effectName || ''} />
        </div>
      </div>
    </div>
  </dialog>`;
}

const BATTLE_REACTION_MS = 2500;

function BattleReaction({ kind }) {
  const assets = data.get('assets');
  const sprite = (name, part, fallback = null) => html`<${Img} src=${uiUrl(assets, 'autochess/' + name)}
    class=${'team-battle-reaction__' + part} loading="eager" fallback=${fallback} />`;
  if (kind === 'done') return html`<span class="team-battle-check" role="img" aria-label=${t('作战结束')}>
    ${sprite('icon_complete', 'check', html`<span class="team-battle-check__fallback"><${Icon} name="check" /></span>`)}
  </span>`;
  const perfect = kind === 'perfect';
  const label = perfect ? t('完美作战!') : t('作战结束');
  const fallback = html`<span class="team-battle-reaction__fallback">${label}</span>`;
  return html`<span class=${'team-battle-reaction is-' + kind} style=${{ animationDuration: BATTLE_REACTION_MS + 'ms' }}
    role="img" aria-label=${label}>
    ${perfect ? html`
      ${sprite('perfect_face', 'face')}
      ${sprite('perfect_spark', 'spark')}
      ${sprite('perfect_sword', 'sword')}
      ${sprite('text_perfect', 'caption', fallback)}` : html`
      ${sprite('fail_face', 'face', fallback)}
      ${sprite('fail_eye', 'eye')}
      ${sprite('fail_mouth', 'mouth')}`}
  </span>`;
}

function useBattleReaction(pub, player) {
  const previous = useRef(null);
  const [reaction, setReaction] = useState(null);
  const round = pub?.round, phase = pub?.phase;
  const status = player.status;
  const lost = (player.leaks ?? player.pendingLp ?? 0) > 0;
  const lp = player.lp;
  const leaker = (pub?.unite?.leakers || pub?.uniteResult?.leakers)?.includes(player.playerId);
  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { round, phase, status, lost, lp };
    const finished = status === 'done' || (phase === PHASE.UNITE && status === 'helping');
    if (!finished || last?.round !== round || last?.phase !== PHASE.COMBAT || last.status !== 'combat') return;
    // The final public update can move directly to the next phase. Keep the reaction alive across that transition.
    if (phase === PHASE.COMBAT || phase === PHASE.UNITE || phase === PHASE.SETTLE) {
      const missed = phase === PHASE.COMBAT ? lost : lost || last.lost || leaker || lp < last.lp;
      setReaction({ round, kind: missed ? 'fail' : 'perfect' });
    }
  }, [round, phase, status, lost, lp, leaker]);
  useEffect(() => {
    if (!reaction) return;
    const timer = setTimeout(() => setReaction(null), BATTLE_REACTION_MS);
    return () => clearTimeout(timer);
  }, [reaction]);
  return reaction && reaction.round === round ? reaction.kind : null;
}

function OverviewRow({ player: p, hit, myId, pub, expanded, watched, onAvatar, selfLive, cap, uniteLocal, mark, inTeam, liveLayers, strategy, onStrategy, peerTheme, battleWaiting }) {
  const self = p.playerId === myId;
  const account = useAccount(p.isBot ? null : p.playerId);
  const card = nameCardOf(account?.namecardId), style = nameStyleOf(account?.nameStyleId);
  const status = playerAvatarStatus(p);
  const statusLabel = status === 'left' ? t('已离开') : status === 'dead' ? t('已淘汰') : null;
  const avatarLabel = statusLabel ? `${p.name || t('博士')} · ${statusLabel}`
    : self ? t('你自己') : t('查看 {name} 的战场', { name: p.name });
  const lp = rowLp(p, pub, self ? selfLive : null, { uniteLocal, cap });
  const leaks = !status && pub?.phase === PHASE.COMBAT
    ? (selfLive && self ? selfLive.count : p.leaks ?? p.pendingLp) : 0;
  const bonds = status ? [] : overviewBonds(p.bonds, liveLayers?.[p.playerId]);
  const bondViewport = useRef(null);
  useHorizontalDrag(bondViewport, expanded);
  const band = data.lookup('bands', p.bandId);
  const preparing = pub?.phase === PHASE.PREP && !status;
  const fighting = !status && pub?.phase === PHASE.COMBAT && p.status === 'combat';
  const reaction = useBattleReaction(pub, p);
  const battleMark = !status && (reaction || (battleWaiting && p.status === 'done' ? 'done' : null));
  const waiting = fighting || (preparing && !p.ready && p.status !== 'ready');
  // Ursus uses the initial theme's reward art. Closure has its own streak plate.
  const initial = hasTerminalTheme();
  const theme = getUITheme();
  const bondTheme = self || p.isBot ? theme : peerTheme || theme;
  const awardClips = theme === 'ursus';
  const damage = hit && !status
    ? initial ? html`<${InitialDamageMark} key=${hit.id} rank=${hit.damageRank} label=${hit.text} />`
      : awardClips ? html`<${TerminalClip} key=${hit.id} name=${'damage' + hit.damageRank} label=${hit.text} duration=${3618} />` : null
    : null;
  const streak = !status && p.perfectStreak > 0 ? html`<${StreakMark} count=${p.perfectStreak} closure=${theme === 'closure'} />` : null;
  return html`<div class=${`team__row${self ? ' is-self' : ''}${watched ? ' is-watched' : ''}${inTeam ? ' is-team' : ''}${status ? ' is-' + status : ''}`} data-player=${p.playerId}>
    <div class="team-overview__identity" style=${{ backgroundImage: card.art ? `url("${card.art}")` : card.tint }}>
      <button type="button" class="team__btn" aria-expanded=${expanded} aria-label=${avatarLabel} title=${statusLabel}
        aria-disabled=${expanded && !self && !!status ? 'true' : undefined} onClick=${() => onAvatar(p)}>
        <${PlayerAvatar} player=${p} avatar=${account?.avatar} self=${self} battleStatusArt=${true} />
        ${expanded && !self && !status ? html`<span class="team-overview__watch">${t('前往观战')}</span>` : null}
        ${!status ? html`<span class="team__avatar-lp" title=${rowLpTip(lp, cap)}><${GIcon} name="rook" />
          <b>${lp.lp ?? '--'}</b>${lp.pending > 0 ? html`<b class="team__lp-loss">−${lp.pending}</b>` : null}
        </span>` : null}
        ${!status && (leaks > 0 || lp.left != null) ? html`<span class="team__leaks"
          title=${lp.left != null ? t('剩余敌人 {v}', { v: lp.left }) : t('本回合已有 {n} 个敌人进入蓝门', { n: leaks })}>
          ×${lp.left ?? leaks}
        </span>` : null}
        ${damage}
        ${!status && mark ? html`<span class="team__spmark"><${Icon} name=${mark === 'done' ? 'check' : 'hourglass'} /></span>` : null}
      </button>
      ${streak}
      ${expanded ? html`<span class="team-overview__name" style=${!status && style.tint ? { backgroundImage: style.tint, backgroundClip: 'text', color: 'transparent' } : null}>${p.name || t('博士')}<small>#${playerTag(p, account)}</small></span>
        ${!status ? html`<span class="team-overview__level" title=${t('商店等级')}><small>LEVEL</small><b>${roman(p.shopLevel || 1)}</b></span>` : null}` : null}
    </div>
    ${waiting ? html`<span class="team-overview__dots" role=${fighting ? 'img' : undefined} aria-label=${fighting ? t('作战中') : undefined} aria-hidden=${!fighting}><i></i><i></i><i></i></span>` : null}
    ${battleMark ? html`<${BattleReaction} kind=${battleMark} />` : null}
    ${expanded ? html`<div ref=${bondViewport} class="team-overview__bonds" data-bond-theme=${bondTheme} tabindex=${bonds.length ? 0 : undefined} aria-label=${t('盟约')}>
      ${bonds.length ? bonds.map(b => html`<${OverviewBond} key=${b.bondId} entry=${b} theme=${bondTheme} />`)
        : html`<span class="team-overview__empty" aria-hidden="true">┌  NOINFO  ┐</span>`}
    </div>
    <div class="team-overview__lineup" aria-label=${t('已上场干员')}>
      ${status ? html`<span class="team-overview__empty" aria-hidden="true">┌  NOINFO  ┐</span>`
        : (p.board || []).filter(piece => piece.kind === 'chess').map(piece => html`<${OverviewUnit} key=${piece.uid} piece=${piece} ownerId=${p.playerId} />`)}
    </div>
    <div class="team-overview__strategy">
      ${band ? html`<button type="button" aria-label=${t('查看策略')} aria-haspopup="dialog" aria-expanded=${strategy} onClick=${() => onStrategy(p.playerId)}><${BandIcon} bandId=${p.bandId} /><${GIcon} name="search" /></button>` : null}
    </div>` : null}
  </div>`;
}

/** Position the unclipped bubbles at the scrollable roster's visible avatars. */
function placeBubbles(roster, layer) {
  if (!roster || !layer) return;
  const list = roster.getBoundingClientRect();
  const bounds = layer.getBoundingClientRect();
  const expanded = roster.classList.contains('team--overview');
  const rows = new Map([...roster.children].map(row => [row.dataset.player, row]));
  const placements = [...layer.children].map(anchor => {
    const avatar = rows.get(anchor.dataset.sender)?.querySelector('.team__btn')?.getBoundingClientRect();
    const center = avatar ? (avatar.top + avatar.bottom) / 2 : -Infinity;
    return { anchor, center, right: expanded && avatar ? avatar.right : list.right };
  });
  for (const { anchor, center, right } of placements) {
    anchor.hidden = center < list.top || center >= list.bottom;
    if (anchor.hidden) continue;
    anchor.style.left = `${right - bounds.left}px`;
    anchor.style.top = `${center - bounds.top}px`;
  }
}

export function TeamOverview({ pub, myId, watching, watchPlayerId = null, bubbles, onWatch, compact = false, observe = null, self = null, cap = 10, uniteLocal = null, spMarks = null, liveLayers = null, hudIn = null, underHud = false, hidden = false }) {
  const ticker = useStore(s => s.ticker);
  const seats = useStore(s => s.room?.seats);
  const hits = new Map((ticker || []).filter(line => line.damageRank && line.round === pub?.round && Date.now() - line.at < 3600).map(line => [line.playerId, line]));
  const [open, setExpanded] = useState(false);
  const expanded = open && !hidden;
  const [strategy, setStrategy] = useState(null);
  const roster = useRef(null);
  const bubbleLayer = useRef(null);
  const close = () => { setExpanded(false); setStrategy(null); };
  const players = sortedPlayers(pub), team = teamFrameIds(pub, myId);
  const battleWaiting = pub?.phase === PHASE.COMBAT && players.some(p => p.status === 'combat' && !playerAvatarStatus(p));
  const strategyPlayer = expanded && players.find(p => p.playerId === strategy);
  const strategyBand = strategyPlayer ? data.lookup('bands', strategyPlayer.bandId) : null;
  const phaseKey = `${pub?.phase}:${pub?.round}`;
  useEffect(close, [phaseKey, hidden]);
  useLayoutEffect(() => {
    if (!expanded || strategyBand) return undefined;
    const escape = e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [expanded, strategyBand]);
  const senders = bubbles?.size ? players.filter(p => bubbles.has(p.playerId)) : [];
  const hasBubbles = senders.length > 0;
  const alignBubbles = () => placeBubbles(roster.current, bubbleLayer.current);
  useLayoutEffect(alignBubbles);
  useLayoutEffect(() => {
    if (!hasBubbles || !roster.current) return;
    const observer = new ResizeObserver(alignBubbles);
    observer.observe(roster.current);
    return () => observer.disconnect();
  }, [hasBubbles]);
  if (!players.length) return null;
  const peerThemes = new Map((seats || []).filter(s => isUITheme(s?.uiTheme)).map(s => [s.playerId, s.uiTheme]));
  const isWatched = p => watchPlayerId ? p.playerId === watchPlayerId : teammateFieldShown(watching, p);
  const avatar = p => {
    if (!expanded) { setExpanded(true); return; }
    if (p.playerId === myId) { observe?.onBack?.(); close(); return; }
    if (playerAvatarStatus(p)) return;
    // GameScreen owns observe validation and the corresponding refusal message.
    if (!isWatched(p)) onWatch(p);
  };
  // Communication and detail panels are inside the HUD's z-index:3 stacking context.
  return html`<div class=${`team-overview-shell${expanded ? ' is-expanded' : ''}${hudIn ? ` is-${hudIn}` : ''}`} hidden=${hidden} style=${underHud ? { zIndex: 2 } : null}>
    ${expanded ? html`<div class="team-overview__veil" onPointerDown=${e => { e.preventDefault(); e.stopPropagation(); close(); }}></div>` : null}
    ${expanded ? html`<${ClosureBondPalette} prefix="team-closure-bond" />` : null}
    <aside ref=${roster} onScroll=${alignBubbles} class=${`team${expanded ? ' team--overview' : ''}${compact ? ' team--compact' : ''}`} aria-label=${t('同盟成员')}>
      ${players.map(p => html`<${OverviewRow} key=${p.playerId} player=${p} hit=${hits.get(p.playerId)} myId=${myId} pub=${pub} expanded=${expanded} watched=${isWatched(p)} onAvatar=${avatar} peerTheme=${peerThemes.get(p.playerId)}
        battleWaiting=${battleWaiting} selfLive=${self} cap=${cap} uniteLocal=${uniteLocal} inTeam=${team.has(p.playerId)} mark=${spMarks?.get(p.playerId)} liveLayers=${liveLayers}
        strategy=${strategy === p.playerId} onStrategy=${setStrategy} />`)}
    </aside>
    ${hasBubbles ? html`<div ref=${bubbleLayer} class="team-overview__bubbles">
      ${senders.map(({ playerId }) => {
        const bubble = bubbles.get(playerId);
        return html`<div key=${playerId} class="team-overview__bubble-anchor" data-sender=${playerId}>
          <${EmoteBubble} key=${bubble.seq} ...${bubble} class="team__bubble" />
        </div>`;
      })}
    </div>` : null}
    ${expanded && observe?.onBack ? html`<button type="button" class="team-overview__back" onClick=${() => { observe.onBack(); close(); }}>${t('返回战场')}</button>` : null}
    ${strategyBand ? html`<${StrategyDetails} player=${strategyPlayer} band=${strategyBand} self=${strategyPlayer.playerId === myId} onClose=${() => setStrategy(null)} />` : null}
  </div>`;
}
