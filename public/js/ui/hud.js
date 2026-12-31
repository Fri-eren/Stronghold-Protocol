import { usesTerminalUI, isClosureUI, getUITheme } from './uiThemes.js';
import { TopBar as TerminalTopBar } from './themes/initial/hud.js';
import { TopBar as ClosureTopBar } from './themes/closure/hud.js';
// In-match top bar (research 06 §11.1): exit + ping (left); round box, phase capsule (prep label /
// kills n/m / boss HP bar), LP tower, match-info and enemy-preview buttons (centre, bracket frame);
// 7-segment countdown with gauge and the 准备就绪 toggle (right).
// The two 🔍 buttons follow the official HUD bindings (research 09 §2.1 / §6.2 item 3):
//   left  btn_check_player  — mint [🔍] opens the 本局信息 dialog (ui/enemyDrawer.js; its 敌方情报 tab is the secondary
//                             enemy list); in the pen view it becomes [🔍◀◀] (btn_check_player_back) and returns the camera;
//   right btn_check_enemy   — amber [🔍▶▶] pans the camera to the enemy preview pen (休整期 only); in the pen view (and
//                             outside prep) it is the grey [🔍] (btn_check_enemy_unfold) — pressing it in the pen returns too.
// Official sprites (local ui/battle extraction) when installed, CSS look-alikes otherwise.
// Boss rounds (最终攻势 / 隐秘核心): the countdown is the level's 120 s maxPlayTime (m.public.deadline, gauge total from
// gameLogic phaseTotalSeconds) and the red DOT overtime warning under it keys off m.public.overtimeAt (ui/matchStatus.js
// overtimeState): "NN 秒后全队生命值开始流失" once the level time ran out, then a live "生命值 −1/秒" indicator while the
// merged team LP drains (the LP tower turns red). Solo battles: a pause / resume button beside the countdown (g.pause);
// while m.public.paused every clock here is frozen at the pause moment (`frozenAt`).
// Normal rounds (user playtest #3 item 2): the LP tower marks the own battle's leaks live as its enemies enter the blue
// gate — the settled lp stays until settlement, in red with a −min(lpCapPerRound, counted leaks) tick (GitHub #479: the
// official keeps the current value until settlement), 联防中 while a 联防 may still save part of it (liveLp;
// the leaks come from the local battle runner or m.public players[].leaks). 联防 (user playtest #6 item 7; PRTS
// 卫戍协议/帮助 "防卫失败的玩家可通过上方信息栏确认自身所属敌人的剩余数量"): a leaker's phase capsule carries the official
// runner tag ×N (research 09 `tag_miss`; art ui/battle bg_miss_enemy [ASSUMED]) = its enemies still standing on the 联防
// field, uncapped and live — falling as the helpers kill them, rising when one splits or summons (the local 联防
// replica's runner state().uniteLeft, else m.public players[].uniteLeft); the LP tower marks lp with −min(lpCapPerRound, N).
// The team overview also shows each player's count by their avatar.
// 准备就绪 is refused while the temp overflow row (临时整备区) holds pieces: the reason shows under the button
// (user playtest #3 item 3; the row's own label is ui/underframe.js TempRowNotice).

import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { PHASE } from '../../../shared/constants.js';
import { html, Button, Icon, PingPill, Countdown, Tooltip, DifficultyTag, Modal, useTicker } from './components.js';
import { Sprite, LpTower, GIcon, LocalSprite } from './gameComponents.js';
import { uiUrl } from './assetUrls.js';
import { data, localAsset } from '../data.js';
import { serverNow } from '../store.js';
import { isCombatPhase, isBossPhase, prepCapsuleLabel, bossFrac, bossPctText, fmtNum, shopBlockReason } from './gameLogic.js';
import { overtimeState, overtimeDrainPerSec, remainAt } from './matchStatus.js';
import { hotkeyLabelOf, settingsStore } from './settings.js';
import { reducedMotion } from './device.js';
import { t, tParts, N_ } from '../../../shared/i18n.js';
import { UnofficialMark } from './pluginTag.js';

import { StrategyPeek } from './strategyCommand.js';
import { preloadImage } from '../image.js';
export { StrategyPeek } from './strategyCommand.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * 观战席 capsule of the in-match top bar (GitHub #120, PR #120 by @salt-fishes; the spectator seats of community report #26):
 * the room's spectators, which the room screen lists in a strip but the game screen — the route after 开始 — used to hide
 * completely, so a spectator could only be removed before the match or after it. A small eye + the count beside the latency;
 * a tap opens the roster, with the host's ✕ on every row (room.removeSpectator: the server takes it at any time; the removed
 * seat gets room.closed {kicked} and no more frames). Renders nothing while no spectator seat is taken.
 * @param {{ spectators: any[]|null, myId: any, isHost: boolean, onRemove: ((playerId: any) => any)|null }} props
 */
export function SpectatorPill({ spectators, myId, isHost, onRemove }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const list = Array.isArray(spectators) ? spectators.filter((s) => s && typeof s === 'object') : [];
  // the roster closes with its last seat (the pill is gone: it must not pop up again for the next spectator)
  useEffect(() => { if (!list.length) setOpen(false); }, [list.length]);
  if (!list.length) return null;
  const remove = async (playerId) => {
    if (!onRemove) return;
    setBusy(playerId);
    try { await onRemove(playerId); } finally { setBusy(null); }
  };
  return html`<${Button} variant="ghost" size="sm" icon="eye" class=${cx('specpill', list.some((s) => s.playerId === myId) && 'is-me')}
      onClick=${() => setOpen(true)} data-testid="spectators" title=${t('观战席')} aria-label=${t('观战席')}>
      <span class="specpill__num num">${list.length}</span>
    <//>
    ${open ? html`<${Modal} open=${true} title=${t('观战席')} micro="SPECTATORS" width="6.4rem" onClose=${() => setOpen(false)}
        actions=${html`<${Button} variant="secondary" onClick=${() => setOpen(false)}>${t('关闭')}<//>`}>
      <ul class="spec__roster" data-testid="spectator-roster">
        ${list.map((s) => html`<li key=${s.playerId} class=${cx('spec__row', s.playerId === myId && 'is-me', s.connected === false && 'is-offline')}>
          <${Icon} name=${s.connected === false ? 'wifiOff' : 'eye'} class="spec__ico" />
          <span class="spec__name">${s.name || t('博士')}</span>
          ${s.playerId === myId ? html`<span class="seat__you">${t('你')}</span>` : null}
          ${isHost && onRemove ? html`<${Button} variant="ghost" size="sm" square=${true} icon="close" loading=${busy === s.playerId} data-testid="spectator-remove"
            onClick=${() => remove(s.playerId)} aria-label=${t('移出观战者 {name}', { name: s.name || '' })} title=${t('移出该观战者')} />` : null}
        </li>`)}
      </ul>
      <p class="spec__hint t-lo">${t('观战者不占博士席位，只能观看；创建者可以把观战者移出，被移出的人不再收到战场画面。')}</p>
    <//>` : null}`;
}

/**
 * Phase capsule: prep label, kills n/m (combat/unite), kills + boss HP bar (boss rounds).
 * @param {{ pub:any, hud:any, miss?:number|null, leaks?:number }} props
 */
export function PhaseCapsule({ pub, hud, miss = null, leaks = 0 }) {
  const phase = pub?.phase;
  if (isBossPhase(phase)) {
    // the battle on screen first: its snapshot carries the live pool (the local simulation's own damage on top of the
    // server's b.pool, or the server's 20 Hz stream); m.public.bossHp refreshes at ~1 Hz and lags the leader's death
    const boss = hud?.boss || pub.bossHp || null;
    const frac = bossFrac(boss);
    return html`<div class="capsule capsule--boss" role="status">
      <${Sprite} k="hudPanel/icon_boss" class="capsule__icon" fallback=${html`<${GIcon} name="skull" class="capsule__icon" />`} />
      ${hud?.total != null ? html`<span class="capsule__kills num"><b key=${hud.resolved ?? hud.killed ?? 0}>${hud.resolved ?? hud.killed ?? 0}</b>/${hud.total}</span>` : null}
      <div class="bossbar" title=${boss ? `${fmtNum(boss.hp)} / ${fmtNum(boss.max)}` : t('敌方领袖')}>
        <div class="bossbar__fill" style=${`width:${frac == null ? 100 : frac * 100}%`}></div>
        <span class="bossbar__txt num">${frac == null ? t('敌方领袖') : bossPctText(frac)}</span>
      </div>
    </div>`;
  }
  if (isCombatPhase(phase) || (phase === PHASE.SETTLE && hud?.total != null)) {
    return html`<div class=${cx('capsule', 'capsule--combat', phase === PHASE.UNITE && 'capsule--unite')} role="status">
      <${Sprite} k=${phase === PHASE.UNITE ? 'hudPanel/icon_coop' : 'hudPanel/icon_battle'} class="capsule__icon"
        fallback=${html`<${Icon} name="sword" class="capsule__icon" />`} />
      <span class="capsule__kills num"><b key=${hud?.resolved ?? hud?.killed ?? 0}>${hud?.resolved ?? hud?.killed ?? 0}</b>/${hud?.total ?? '--'}</span>
      ${phase === PHASE.UNITE ? html`<span class="capsule__tag">${t('联防')}</span>` : null}
      ${phase === PHASE.UNITE && Number.isFinite(miss) ? html`<${MissTag} n=${miss} />` : null}
      ${phase === PHASE.COMBAT && leaks > 0 ? html`<${MissTag} n=${leaks} leaked=${true} />` : null}
    </div>`;
  }
  return html`<div class="capsule capsule--prep" role="status">
    <${Sprite} k="hudPanel/icon_rest" class="capsule__icon" fallback=${html`<${Icon} name="rook" class="capsule__icon" />`} />
    <span class="capsule__label">${prepCapsuleLabel(phase)}</span>
  </div>`;
}

/**
 * The phase capsule's motion when the phase changes (2026-10-13, the event's top bar, video 7:55–8:00 and 8:32–8:52):
 *   wait   回合开始 — three kettles drop in one by one and bob (the capsule's words wait under them);
 *   rest   休整期 / 机变 after it — the kettles fly up, the icon rises from below, the words slide in;
 *   clash  作战开始 — a robot drops in, an enemy hops in from the right, they meet: crossed swords + 开始作战, then
 *          the kills counter rises in;
 *   unite  联防 — the same with a second robot joining and two enemies, 联防开始;
 *   enter  any other phase — the capsule's content rises in.
 * null: nothing (no phase, the result).
 * @param {string|null|undefined} phase @param {string|null|undefined} prev the phase before it
 * @returns {'wait'|'rest'|'clash'|'unite'|'enter'|null}
 */
export function capsuleFxKind(phase, prev) {
  if (!phase || phase === PHASE.RESULT) return null;
  if (phase === PHASE.ROUND_START) return 'wait';
  if (phase === PHASE.COMBAT) return 'clash';
  if (phase === PHASE.UNITE) return 'unite';
  if (prev === PHASE.ROUND_START && (phase === PHASE.PREP || phase === PHASE.SP_DRAFT)) return 'rest';
  return 'enter';
}

const CAP_ART = ['cup', 'batte1', 'batte2', 'coop1', 'coop2', 'coop3', 'coop4', 'worm1', 'worm2'].map((n) => `hudPanel/trans_${n}`);

/** Whether every scene sprite has loaded (preloadCapsuleArt): null = not fetched yet, false = missing or still loading. */
let capsuleArt = null;

/**
 * Fetch the scenes' sprites when the match screen opens (TopBar, once per page): a scene lasts 2–3 s, too short to wait
 * for its images the first time. The scenes play only once all of them have loaded — without the art pack every phase
 * change only rises in (no drawn stand-ins).
 */
function preloadCapsuleArt() {
  if (capsuleArt !== null || typeof Image !== 'function') return;
  capsuleArt = false;
  const assets = data.get('assets');
  const urls = CAP_ART.map((k) => uiUrl(assets, k));
  if (!urls.every(Boolean)) return;
  let left = urls.length;
  for (const src of urls) {
    preloadImage(src, {
      onLoad: () => { left -= 1; if (left === 0) capsuleArt = true; },
      onError: () => { left = -1; },
    });
  }
}

/**
 * Which capsule scene to play: a new one at every phase (or round) change; nothing on the first render (a reload or a
 * late join lands mid-phase) or with reduced motion. `seq` re-keys the capsule so its CSS motion restarts.
 * `held`: the HUD is hidden under 协议启动！ (screens/game.js hudIn 'wait') — a change meanwhile waits and plays when the
 * HUD comes in, so the first round's 回合开始 kettles are seen even when 协议启动！ outlasts the start of 回合开始.
 * @param {string|undefined} phase @param {number|undefined} round @param {boolean} [held]
 */
function useCapsuleFx(phase, round, held = false) {
  const ref = useRef({ key: null, phase: null, kind: null, seq: 0 });
  const s = ref.current;
  const key = `${phase}:${round}`;
  if (s.key !== key && !(held && s.key !== null)) {
    const kind = s.key === null || reducedMotion() ? null : capsuleFxKind(phase, s.phase);
    s.kind = kind && kind !== 'enter' && capsuleArt !== true ? 'enter' : kind;
    s.key = key;
    s.phase = phase;
    s.seq += 1;
  }
  return s;
}

const trans = (n, cls) => html`<${Sprite} k=${`hudPanel/trans_${n}`} class=${cls} />`;

/** The scene over the capsule (official sprites); the capsule's own content waits under it (css/screens/game.css). */
function CapsuleScene({ kind }) {
  if (kind === 'wait' || kind === 'rest') {
    return html`<span class=${`capfx capfx--${kind}`} aria-hidden="true">
      ${[0, 1, 2].map((i) => html`<span key=${i} class="capfx__k" style=${`--i:${i}`}>${trans('cup')}</span>`)}
    </span>`;
  }
  const unite = kind === 'unite';
  const c = unite ? 'coop' : 'batte';
  return html`<span class=${`capfx capfx--${kind}`} aria-hidden="true">
    <span class="capfx__meet">
      <span class="capfx__us">
        <span class="capfx__bot">${trans(`${c}2`, 'capfx__sword')}${trans(`${c}1`, 'capfx__body')}</span>
        ${unite ? html`<span class="capfx__faces">${trans('coop4', 'capfx__face')}${trans('coop3', 'capfx__face')}</span>` : null}
      </span>
      <span class="capfx__foe">${trans(unite ? 'worm2' : 'worm1')}</span>
    </span>
    <span class="capfx__clash">
      <span class="capfx__swords">${trans(`${c}2`, 'capfx__x')}${trans(`${c}2`, 'capfx__x capfx__x--flip')}</span>
      <b class="capfx__word">${unite ? t('联防开始') : t('开始作战')}</b>
    </span>
  </span>`;
}

/**
 * Tooltip of a MissTag: the own tag speaks to the player ("你漏过的…"), a teammate's row names that teammate (the viewer
 * may be one of the helpers fighting those enemies).
 * @param {number} n enemies still standing @param {string|null} [name] the leaker's name (null = the viewer)
 */
export function missTip(n, name = null) {
  if (n > 0) return name ? t('{name} 漏过的敌人还剩 {n} 个（联防中）', { name, n }) : t('你漏过的敌人还剩 {n} 个（队友正在迎战）', { n });
  return name ? t('{name} 漏过的敌人已全部被击倒', { name }) : t('你漏过的敌人已全部被击倒');
}

/**
 * The official escaped-enemy tag (research 09: the 联防 capsule's orange runner tag ×N, node `tag_miss`; drawn with
 * ui/battle `bg_miss_enemy` — [ASSUMED] that sprite is its art: an orange pill with a runner and ×, the number after it):
 * during 联防 a leaker's enemies still standing on the 联防 field (user playtest #6 item 7) — the own in the phase capsule
 * and the own team row, a teammate's in that teammate's row (`name`). CSS look-alike without the art.
 * @param {{ n: number, name?: string|null, leaked?: boolean }} props
 */
export function MissTag({ n, name = null, leaked = false }) {
  const v = Math.max(0, Math.trunc(Number(n) || 0));
  const art = localAsset('ui/battle', 'bg_miss_enemy');
  return html`<span class=${cx('misstag', art && 'has-art', v === 0 && 'is-clear')} data-testid="miss-tag"
      title=${leaked ? t('本回合已有 {n} 个敌人进入蓝门', { n: v }) : missTip(v, name)}
      aria-label=${leaked ? t('漏怪 {n}', { n: v }) : t('剩余敌人 {v}', { v })}
      style=${art ? `background-image:url("${art}")` : null}>
    ${art ? null : html`<span class="misstag__icon" aria-hidden="true"><${GIcon} name="skull" />×</span>`}<b class="misstag__n num">${v}</b>
  </span>`;
}

// ---- live LP of the own battle (user playtest #3 item 2) --------------------------------------------------------

/** Phases whose leaks are still to be charged at settlement (normal rounds: the own battle, then 联防). */
const LEAK_PHASES = new Set([PHASE.COMBAT, PHASE.UNITE]);

/**
 * LP a round's leaks cost at settlement — the server rule (server/match/match/settle.js): min(lpCapPerRound, counted
 * leaks), never negative.
 * @param {number} leaks counted leaks so far
 * @param {number} [cap] data/config.json lpCapPerRound
 */
export function pendingLoss(leaks, cap = 10) {
  const n = Math.max(0, Math.trunc(Number(leaks) || 0));
  const c = Number(cap) > 0 ? Math.trunc(Number(cap)) : 10;
  return Math.min(c, n);
}

/**
 * Counted leaks of the own battle so far from its two sources: the local runner's count (state().leaks of the own
 * field — authoritative or a display replica) and the server's m.public players[].leaks (the authority's b.progress or
 * the sampled server-run field). Both only grow during a round, so the further one wins: a display replica stands
 * still while the player watches a teammate's field (the server's count moves on), the server's lags the local one by
 * up to a second. Missing / invalid values count as 0.
 * @param {any} local @param {any} server
 */
export function ownLeaks(local, server) {
  const n = (v) => (Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);
  return Math.max(n(local), n(server));
}

/**
 * A leaker's enemies still standing on the 联防 field from its two sources (user playtest #6 item 7): the local 联防
 * replica's count (runner state().uniteLeft[own id] — the same deterministic battle the player is watching, so the tag
 * matches the field on screen) and the server's m.public players[].uniteLeft (the authority's b.progress, ~1 Hz; exact
 * once the field is done). The count falls as the helpers strike enemies down and rises when one splits or summons, so
 * neither source bounds the other: the replica wins while it runs, the server's value fills in without one (not loaded
 * yet, not on screen). null when neither is known (not a leaker, or nothing yet).
 * @param {any} local @param {any} server
 * @returns {number|null}
 */
export function uniteRemaining(local, server) {
  for (const v of [local, server]) if (Number.isFinite(v) && v >= 0) return Math.trunc(v);
  return null;
}

/**
 * The own LP while a normal round's battle runs: the loss its counted leaks will cost is marked at once (red, −N) instead
 * of only at settlement — the number itself keeps the settled LP until settlement (GitHub #479: the official shows the
 * current value, not the deduction, until the round settles). `base` — kept by the caller between renders — is the
 * settled m.private state the pending loss applies to: { round, lp, statsLeaks } as first seen in the round's COMBAT / 联防. The pending part is
 * dropped as soon as the settlement lands — m.private lp or stats.leaks changed (Match.flush sends m.private before the
 * SETTLE m.public) — or the phase leaves COMBAT / UNITE or the round changes, so the loss is never subtracted twice.
 * 联防 (UNITE): a leaker finally loses min(cap, the survivors of the 联防 battle that came from them); `uniteLeft` (its
 * enemies still standing, uniteRemaining — user playtest #6 item 7) replaces the own battle's count, so the loss falls
 * live as the helpers kill them, marked `unite` (联防中) with `left` = that uncapped number for the ×N tag. Without
 * `uniteLeft` (not a leaker, or no count yet) the own battle's count stays on show. The pending part goes when the
 * settlement lands. Boss rounds are not handled here (the merged team LP moves live through b.pool / m.public.teamLp).
 * @param {{ round: any, lp: number, statsLeaks: number|null } | null} base
 * @param {{ phase: string, round: any, lp: any, statsLeaks?: any, leaks?: any, cap?: number, alive?: boolean, uniteLeft?: number|null }} s
 * @returns {{ base: { round: any, lp: number, statsLeaks: number|null } | null, pending: number, shown: number|null, unite: boolean, left: number|null, count: number }}
 */
export function liveLp(base, { phase, round, lp, statsLeaks = null, leaks = 0, cap = 10, alive = true, uniteLeft = null }) {
  if (!Number.isFinite(lp)) return { base: null, pending: 0, shown: null, unite: false, left: null, count: 0 };
  if (!LEAK_PHASES.has(phase) || alive === false) return { base: null, pending: 0, shown: lp, unite: false, left: null, count: 0 };
  const sl = Number.isFinite(statsLeaks) ? statsLeaks : null;
  const b = base && base.round === round ? base : { round, lp, statsLeaks: sl };
  const landed = lp !== b.lp || (sl != null && b.statsLeaks != null && sl !== b.statsLeaks);
  const left = phase === PHASE.UNITE && Number.isFinite(uniteLeft) && uniteLeft >= 0 && !landed ? Math.trunc(uniteLeft) : null;
  const count = landed ? 0 : ownLeaks(leaks, 0);
  const pending = Math.min(lp, pendingLoss(left ?? count, cap));
  return { base: b, pending, shown: lp - pending, unite: phase === PHASE.UNITE && (pending > 0 || left != null), left, count };
}

/**
 * Tooltip of an LP tower with a pending loss (null without one).
 * @param {number} lp settled LP @param {number} pending @param {{ unite?: boolean, cap?: number }} [opts]
 */
export function pendingTip(lp, pending, { unite = false, cap = 10, left = null } = {}) {
  if (!(pending > 0)) return null;
  if (unite && Number.isFinite(left)) {
    const each = left > cap ? t('剩余不足 {cap} 个后，队友每击倒一个少扣 1 点', { cap }) : t('队友每击倒一个就少扣 1 点');
    return t('目标生命值 {lp}：联防中，你漏过的敌人还剩 {left} 个，{each}；按现在结算扣除 {pending} 点（每回合至多 {cap} 点）', { lp, left, each, pending, cap });
  }
  return unite
    ? t('目标生命值 {lp}：联防中，队友正在迎战你漏过的敌人，结算时按联防后剩余的敌人扣除（至多 {pending} 点）', { lp, pending })
    : pending >= cap ? t('目标生命值 {lp}：本回合已有 {cap} 个以上敌人进入蓝门，结算时扣除 {pending} 点（每回合至多 {cap} 点）', { lp, pending, cap })
      : t('目标生命值 {lp}：本回合已有 {pending} 个敌人进入蓝门，结算时扣除 {pending} 点（每回合至多 {cap} 点）', { lp, pending, cap });
}

// ---- temp overflow row (临时整备区, user playtest #3 item 3) ---------------------------------------------------

/**
 * Pieces waiting in the temp overflow row (m.private temp): how many, and how many are items.
 * @param {any} priv m.private
 * @returns {{ count: number, items: number }}
 */
export function tempInfo(priv) {
  const list = (Array.isArray(priv?.temp) ? priv.temp : []).filter((p) => p && typeof p === 'object');
  return { count: list.length, items: list.filter((p) => p.kind === 'item').length };
}

/** What the temp row asks of the player (the ready button's reason, the row's label). */
export const TEMP_RULE = N_('放入整备区或战场、配发或使用后才能准备就绪；休整期结束时仍留在临时整备区的单位将被销毁');

/** Why 准备就绪 is refused while the temp row holds pieces (null when it is empty). */
export function tempReadyReason(priv) {
  const info = tempInfo(priv);
  return info.count ? t('临时整备区还有 {count} 个单位：{rule}', { count: info.count, rule: t(TEMP_RULE) }) : null;
}

/**
 * Ready toggle (PREP only). Disabled while the temp row holds pieces or a personal choice (教鞭) is open — the reason shows
 * under it (not only on hover): "临时整备区 N 个单位待处理" (user playtest #3 item 3), "请先完成教鞭选择".
 * @param {{ priv:any, onToggle:(ready:boolean)=>void, busy?:boolean, readyCount?:number, total?:number }} props
 */
export function ReadyToggle({ priv, onToggle, busy, readyCount, total }) {
  const ready = !!priv?.ready;
  const temp = tempInfo(priv);
  const choice = !!priv?.personalChoice;
  const reason = !ready ? (choice ? shopBlockReason('ready', { priv, editable: true }) : tempReadyReason(priv) || shopBlockReason('ready', { priv, editable: true })) : null;
  const why = !ready && (choice || temp.count > 0);
  const readyKey = getUITheme() === 'ursus' && !Object.values(settingsStore.get().keys).includes('KeyC')
    ? 'C' : hotkeyLabelOf('ready');
  const btn = html`<button type="button" class=${cx('readybtn', 'tapx', ready && 'is-on', busy && 'is-busy')} disabled=${!!reason || busy}
      aria-pressed=${ready ? 'true' : 'false'} aria-describedby=${why ? 'readywrap-why' : undefined} onClick=${() => onToggle(!ready)}>
    <span class="readybtn__box">${ready ? html`<${Icon} name="check" />` : null}</span>
    <span class="readybtn__label">${ready ? t('取消准备') : t('准备就绪')}</span>
    <kbd class="readybtn__key">${readyKey}</kbd>
  </button>`;
  return html`<div class="readywrap">
    ${reason ? html`<${Tooltip} text=${reason} placement="bottom">${btn}<//>` : btn}
    ${why ? html`<span class="readywrap__why" id="readywrap-why" role="status" data-testid="ready-why">
      <${Icon} name="warn" />${choice ? html`<span>${reason}</span>`
        : html`<span>${tParts('临时整备区 {n} 个单位待处理', { n: html`<b class="num">${temp.count}</b>`, count: temp.count })}</span>`}</span>` : null}
    ${Number.isFinite(total) && total > 1 ? html`<span class="readywrap__count">${t('已就绪')} <b class="num">${readyCount}</b>/<span class="num">${total}</span></span>` : null}
  </div>`;
}

/**
 * Sprite + look of the two 🔍 HUD buttons for a state (pure; tested in test/ui/uiFixes.test.js).
 * @param {{ pen: boolean, penAvail: boolean, infoOpen: boolean }} st
 * @returns {{ left: { sprite: string, back: boolean, label: string, tip: string }, right: { sprite: string, grey: boolean, label: string, tip: string } }}
 */
export function checkButtons({ pen, penAvail, infoOpen }) {
  const left = pen
    ? { sprite: 'btn_check_player_back', back: true, label: t('返回'), tip: t('返回战场') }
    : { sprite: infoOpen ? 'btn_check_player_unfold' : 'btn_check_player_normal', back: false, label: t('本局信息'), tip: t('本局信息（策略 / 禁用盟约 / 干员）') };
  const right = pen
    ? { sprite: 'btn_check_enemy_unfold', grey: true, label: t('返回'), tip: t('返回') }
    : penAvail
      ? { sprite: 'btn_check_enemy', grey: false, label: t('敌方情报'), tip: t('查看即将迎击的敌方单位') }
      : { sprite: 'btn_check_enemy_unfold', grey: true, label: t('敌方情报'), tip: t('休整期可以查看即将迎击的敌方单位') };
  return { left, right };
}

/** Vector glyphs keep the small mint / amber controls sharp at every HUD scale. */
function CheckBtn({ sprite, cls, label, chev, on, disabled, onClick, testid }) {
  return html`<button type="button" class=${cx(cls, 'tapx', chev && 'is-wide', on && 'is-on')}
      aria-label=${label} aria-disabled=${disabled ? 'true' : 'false'}
      data-sprite=${sprite} data-testid=${testid} onClick=${onClick}>
    <${Icon} name="search" />${chev ? html`<span class="enemybtn__chev" aria-hidden="true">${chev}</span>` : null}
  </button>`;
}

/**
 * The top bar's faint deco type (official hudPanel/frame_deco_txt*; the same words as text without the art pack).
 * Decoration only: aria-hidden, so a screen reader never reads it.
 * @param {{ k: 'txt1'|'txt2'|'txt3', text: string, side: 'l'|'c'|'r' }} props
 */
function DecoType({ k, text, side }) {
  return html`<span class=${`gtop__deco gtop__deco--${side}`} aria-hidden="true" data-deco=${k}>
    <${Sprite} k=${`hudPanel/frame_deco_${k}`} class=${`gtop__decoimg gtop__decoimg--${k}`} fallback=${html`<span class="gtop__decotxt">${text}</span>`} />
  </span>`;
}

/**
 * The red overtime (DOT) warning of a boss round (pure view of ui/matchStatus.js overtimeState).
 * @param {{ ot: ReturnType<typeof overtimeState> }} props
 */
export function OvertimeWarning({ ot }) {
  if (!ot) return null;
  if (ot.state === 'pending') {
    return html`<div class="otwarn otwarn--pending" role="alert" data-state="pending">
      <${LocalSprite} name="icon_warn" class="otwarn__icon" fallback=${html`<${Icon} name="warn" class="otwarn__icon" />`} />
      <span class="otwarn__tag">DOT</span>
      <span class="otwarn__txt">${tParts('{n} 秒后全队生命值开始流失', { n: html`<b class="num">${ot.secs}</b>`, count: ot.secs })}</span>
    </div>`;
  }
  return html`<div class="otwarn otwarn--drain" role="alert" data-state="drain">
    <span class="otwarn__blood">
      <${LocalSprite} name="blood_icon" class="otwarn__icon" fallback=${html`<${Icon} name="rook" class="otwarn__icon" />`} />
    </span>
    <span class="otwarn__tag">DOT</span>
    <span class="otwarn__txt">${tParts('超时 · 生命值 {n}/秒', { n: html`<b class="num">−${ot.perSec}</b>` })}</span>
    ${ot.lost > 0 ? html`<span class="otwarn__lost">${t('已流失')} <b class="num">${ot.lost}</b></span>` : null}
    <span key=${ot.secs} class="otwarn__tick num" aria-hidden="true">−${ot.perSec}</span>
  </div>`;
}

/** Two-bar pause glyph (the official battle pause button). */
function PauseGlyph() {
  return html`<svg class="pausebtn__glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4.5v16H6zm7.5 0H18v16h-4.5z" /></svg>`;
}

/**
 * Solo pause / resume control (g.pause): pressed while paused.
 * @param {{ paused: boolean, busy?: boolean, onToggle: () => void }} props
 */
export function PauseButton({ paused, busy = false, onToggle }) {
  const label = paused ? t('继续作战') : t('暂停');
  const key = hotkeyLabelOf('ready'); // the ready key pauses a solo battle (Space unless rebound: 设置 → 快捷键)
  return html`<${Tooltip} text=${paused ? t('继续作战（{key}）', { key }) : t('暂停作战（{key}）', { key })} placement="bottom">
    <button type="button" class=${cx('pausebtn', 'tapx', paused && 'is-on', busy && 'is-busy')} aria-pressed=${paused ? 'true' : 'false'}
        aria-label=${label} disabled=${busy} data-testid="pause" onClick=${() => onToggle?.()}>
      ${paused ? html`<${Icon} name="play" class="pausebtn__glyph" />` : html`<${PauseGlyph} />`}
    </button>
  <//>`;
}

/**
 * Top bar. Its centre (PR #643 / #827, the event's top bar, video 8:01): [🔍] in a bracket frame · a long thin band
 * with 回合 N on the left half and the LP tower on the right half, the phase capsule as a bevelled plate in the middle
 * · [🔍▶▶] in a bracket frame (css/screens/game.css 顶部中栏), with the official deco type above it (hudPanel
 * frame_deco_txt1 / txt3 RHODES ISLAND TERMINAL SERVICE over the halves, frame_deco_txt2 STRONGHOLD PROTOCOL over the
 * plate — [ASSUMED] that placement: txt2 is as wide as the gap in the top edge of frame_mid_normal, the plate's frame;
 * the same words as text without the art pack, hidden from screen readers either way). It comes in as 协议启动！ leaves
 * (screens/game.js `hudIn`; `held` while it waits); the phase capsule plays a scene at each phase change (capsuleFxKind,
 * our own pixel scenes) and the round number and the kills flip when they change.
 * @param {{ pub:any, priv:any, conn:any, hud:any, total:number|null, drawer:string|null, onExit:Function, onDrawer:(tab:string)=>void,
 *   onReady:(r:boolean)=>void, readyBusy?:boolean, readyCount?:number, playerCount?:number,
 *   pen?:boolean, penAvail?:boolean, onPen?:(on:boolean)=>void, config?: any, frozenAt?: number|null,
 *   pause?: { show: boolean, paused: boolean, busy?: boolean, onToggle: () => void } | null,
 *   live?: { pending: number, unite: boolean, left?: number|null } | null,
 *   spectators?: any[]|null, myId?: any, isHost?: boolean, onRemoveSpectator?: ((playerId: any) => any)|null, held?: boolean }} props
 *   spectators: the room's spectator seats (room.state) — the 观战席 capsule beside the latency (SpectatorPill; the host removes)
 *   room: room.state — a match with gameplay plugins shows the small MOD mark beside the difficulty (DESIGN §32.6)
 *   frozenAt: the server time every clock shows while the solo match is paused (null = live)
 *   live: the own battle's pending LP loss (liveLp): the tower keeps the settled lp and adds a red −N tick, 联防中 during 联防;
 *     `left` (a leaker in 联防): its enemies still standing — the capsule's ×N tag
 *   held: the HUD waits hidden under 协议启动！ — a phase change's capsule scene waits for it (useCapsuleFx)
 */
function WebTopBar({ pub, priv, conn, hud, total, drawer, onExit, onDrawer, onReady, readyBusy, readyCount, playerCount, pen = false, penAvail = false, onPen = () => {},
  config = null, frozenAt = null, pause = null, live = null, spectator = false,
  spectators = null, myId = null, isHost = false, uniteVote = null, utilities = null, onCommand = null,
  onRemoveSpectator = null, room = null, held = false }) {
  const phase = pub?.phase;
  const boss = isBossPhase(phase);
  const lp = boss && Number.isFinite(pub?.teamLp) ? pub.teamLp : Number.isFinite(priv?.lp) ? priv.lp : null;
  // normal rounds: the leaks of the own battle so far (boss rounds: the team LP above already moves live)
  const pending = !boss && Number.isFinite(lp) && live && live.pending > 0 ? Math.min(lp, live.pending) : 0;
  const hidden = phase === PHASE.HIDDEN_CORE || (Number.isFinite(pub?.lastRound) && pub.round > pub.lastRound);
  const roundText = hidden ? '??' : pub?.round > 0 ? String(pub.round) : '--';
  // a spectator seat (no m.private, community report #26) never readies
  const showReady = phase === PHASE.PREP && !spectator && priv?.alive !== false;
  // boss rounds: the overtime warning follows the clock (4 Hz while live; frozen while paused)
  const otLive = boss && Number(pub?.overtimeAt) > 0;
  useTicker(otLive && frozenAt == null ? 250 : 0);
  const now = Number.isFinite(frozenAt) ? frozenAt : serverNow();
  const ot = otLive ? overtimeState(pub, now, { perSec: overtimeDrainPerSec(config) }) : null;
  const draining = ot?.state === 'drain';
  const lowLp = (Number.isFinite(lp) && lp - pending <= 5) || draining;
  const cap = Number(config?.lpCapPerRound) > 0 ? Number(config.lpCapPerRound) : 10;
  const frozenSecs = Number.isFinite(frozenAt) ? remainAt(pub?.deadline, frozenAt) : null;
  const btn = checkButtons({ pen, penAvail, infoOpen: !!drawer });
  const fx = useCapsuleFx(phase, pub?.round, held);
  useEffect(() => { preloadCapsuleArt(); }, []);
  const onLeft = () => (pen ? onPen(false) : onDrawer('info'));
  const onRight = () => (pen ? onPen(false) : penAvail ? onPen(true) : null);
  return html`<header class=${cx('gtop', pen && 'is-pen')}>
    <div class="gtop__left">
      <${Button} variant="danger" size="lg" square=${true} icon="exit" onClick=${onExit} aria-label=${t('离开')} title=${t('离开 / 暂离')} class="gtop__exit tapx" />
      <div class="gtop__meta">
        <div class="gtop__net">
          <${PingPill} ms=${conn?.ping} online=${conn?.status === 'online'} />
          <${SpectatorPill} spectators=${spectators} myId=${myId} isHost=${isHost} onRemove=${onRemoveSpectator} />
        </div>
        <div class="gtop__identity">
          ${pub?.difficulty ? html`<${DifficultyTag} difficulty=${pub.difficulty} size="sm" />` : null}
          ${utilities ? html`<div class="gtop__utilities">${utilities}</div>` : null}
        </div>
        <${UnofficialMark} room=${room} compact=${true} class="gtop__mod" />
      </div>
    </div>

    <div class="gtop__center">
      <span class="gtop__frame gtop__frame--l">
        <${Tooltip} text=${btn.left.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.left.sprite} cls=${cx('gtop__iconbtn', btn.left.back && 'is-back')} label=${btn.left.label}
            chev=${btn.left.back ? '◀◀' : null} on=${!!drawer && !pen} onClick=${onLeft} testid="check-player" />
        <//>
      </span>
      <i class="gtop__plus gtop__plus--l" aria-hidden="true"></i>
      <div class="gtop__band">
        <${DecoType} k="txt1" text="RHODES ISLAND TERMINAL SERVICE" side="l" />
        <${DecoType} k="txt2" text="STRONGHOLD PROTOCOL" side="c" />
        <${DecoType} k="txt3" text="RHODES ISLAND TERMINAL SERVICE" side="r" />
        <div class="gtop__half gtop__half--l">
          <div class="roundbox">
            <span class="roundbox__label">${t('回合')}</span>
            <b class="roundbox__num num" key=${roundText}>${roundText}</b>
          </div>
        </div>
        <div class=${cx('gtop__cap', fx.kind && `is-fx-${fx.kind}`)} key=${`cap${fx.seq}`}>
          <${PhaseCapsule} pub=${pub} hud=${hud} miss=${live?.left} leaks=${live?.count} />
          ${fx.kind && fx.kind !== 'enter' ? html`<${CapsuleScene} kind=${fx.kind} />` : null}
        </div>
        <div class="gtop__half gtop__half--r">
          <${LpTower} value=${lp} size="lg" tone=${lowLp ? 'danger' : boss ? 'team' : null} pending=${pending}
            note=${pending > 0 && live?.unite ? t('联防中') : null} tip=${pendingTip(lp, pending, { unite: !!live?.unite, cap, left: live?.left ?? null })} />
        </div>
      </div>
      <i class="gtop__plus gtop__plus--r" aria-hidden="true"></i>
      <span class="gtop__frame gtop__frame--r">
        <${Tooltip} text=${btn.right.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.right.sprite} cls=${cx('enemybtn', btn.right.grey && 'is-grey')} label=${btn.right.label}
            chev=${btn.right.grey ? null : '▶▶'} disabled=${btn.right.grey && !pen} onClick=${onRight} testid="check-enemy" />
        <//>
      </span>
    </div>

    <div class="gtop__right">
      <div class="gtop__clock">
        ${frozenSecs != null
          ? html`<${Countdown} seconds=${frozenSecs} total=${total ?? undefined} size="md" label="PAUSED" gaugeBars=${10} />`
          : html`<${Countdown} deadline=${pub?.deadline} total=${total ?? undefined} size="md" gaugeBars=${10} />`}
        ${pause && (pause.show || pause.paused) ? html`<${PauseButton} paused=${!!pause.paused} busy=${pause.busy} onToggle=${pause.onToggle} />` : null}
      </div>
      <${OvertimeWarning} ot=${ot} />
      ${uniteVote}
      ${showReady ? html`<${ReadyToggle} priv=${priv} onToggle=${onReady} busy=${readyBusy} readyCount=${readyCount} total=${playerCount} />` : null}
    </div>
    ${priv?.bandId && !pen ? html`<${StrategyPeek} bandId=${priv.effectBandId ?? priv.bandId} phase=${pub.phase} ready=${priv.ready} funds=${priv.funds} currentCost=${priv.command?.cost} status=${priv.command} onUse=${onCommand} />` : null}
  </header>`;
}

// ---- ursus profile top bar (2026-11-28, public/ui-themes/20261113/ursus) -----------------------------
// The official 乌萨斯齐心团 layout: the theme pack's group_hud scene in the centre (回合 • 休息一下 / 作战 n/m /
// 联防 ×N • 生命值) and its panel_countdown capsule on the right, both rendered from the prefab node trees
// (ui/themes/ursus/acUrsusScene.js). Everything around them is this file's own HUD — exit, latency / 观战席,
// difficulty + utilities, the two 🔍 buttons, 准备就绪, overtime warning, pause and the strategy peek — only the
// centre block and the clock are replaced. The theme modules are imported dynamically inside the mount effect, so
// the initial/closure bars never load or see them.

/** panel_countdown takes the same art scale as group_hud: both prefabs are authored in the theme's design pixels. */
// panel_countdown's art is authored at design pixels too (bg_back 694 wide lands 1226..1920 in the official 1922
// window once the 1.35 bar scale below is applied), so it takes the bar scale unchanged.
const URSUS_CLOCK_SCALE = 1;

/**
 * 主题场景倍率：prefab 设计像素 → 屏幕像素。
 *
 * 2026-11-30 用素材库原图在官方整窗截图（.state/ursus-fix/official-full.png，game_y = y − 32）上做模板匹配实测：
 *   bg_round        54×29  的底格  → 官方 72×39（亮格 42×17 → 57×23）
 *   icon_hp         12×19         → 官方 16×25   （匹配得分 .91）
 *   icon_rest       35×44         → 官方 46×56   （.96）
 *   count_num_back 107×61         → 官方 144×82  （.42，被数字压住仍收敛到同一倍率）
 * 四个独立元素一致落在 1.345~1.355 → 取 1.35。官方 1922×1080 时 --bu = min(1922/1600, 1080/900) = 1.2，
 * 所以倍率 = --bu ×（1.35 / 1.2）= --bu × 1.125。旧值 1.0（"官方 1:1"）把它们全部做小了 26%（2026-11-30 修正：
 * 之前按 group_hud 的 510 宽中心反推 回合 的位置，误把 1.15 的旧倍率换成 1.0）。
 */
const URSUS_HUD_UNITS = 1.35 / 1.2;

function ursusScale() {
  if (typeof window === 'undefined') return 1.35;
  const bu = Math.min((window.innerWidth || 1920) / 1600, (window.innerHeight || 1080) / 900);
  return Math.max(0.6, Math.min(1.8, bu * URSUS_HUD_UNITS));
}

/** Read the art scale and follow window resizes, so the bar keeps its share of the screen. */
function useUrsusScale() {
  const [scale, setScale] = useState(ursusScale);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => setScale((prev) => {
      const next = ursusScale();
      return Math.abs(next - prev) > 0.02 ? next : prev;
    });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return scale;
}

/**
 * A text slot of the theme scene that the component's own binding table does not cover (the 回合 title, the 休息一下
 * label, the boss kills, the ×N leaked-enemy tag): the prefab node exists but nothing fills it, so the host adds the
 * span the scene renderer would have made for a declared slot.
 * @param {HTMLElement|null} host @param {string} suffix @param {string} cls
 * @returns {HTMLSpanElement|null}
 */
function ursusTextSlot(host, suffix, cls) {
  if (!host) return null;
  const node = host.querySelector('[data-path$="' + suffix + '"]');
  if (!node) return null;
  for (const child of node.children) if (child.classList && child.classList.contains(cls)) return child;
  const span = document.createElement('span');
  span.className = 'u-text ' + cls;
  node.appendChild(span);
  return span;
}

/**
 * Top bar of the ursus profile: the theme pack's group_hud + panel_countdown in the official places, this HUD's own
 * controls around them. Same props as WebTopBar.
 */
function UrsusTopBar({ pub, priv, conn, hud, total, drawer, onExit, onDrawer, onReady, readyBusy, readyCount, playerCount, pen = false, penAvail = false, onPen = () => {},
  config = null, frozenAt = null, pause = null, live = null,
  spectators = null, myId = null, isHost = false, uniteVote = null, utilities = null, onCommand = null,
  onRemoveSpectator = null, room = null }) {
  const phase = pub?.phase;
  const boss = isBossPhase(phase);
  const lp = boss && Number.isFinite(pub?.teamLp) ? pub.teamLp : Number.isFinite(priv?.lp) ? priv.lp : null;
  const hidden = phase === PHASE.HIDDEN_CORE || (Number.isFinite(pub?.lastRound) && pub.round > pub.lastRound);
  const roundText = hidden ? '??' : pub?.round > 0 ? String(pub.round) : '--';
  // a spectator seat never readies (same as the web bar)
  const showReady = phase === PHASE.PREP && !!priv && priv.alive !== false;
  const otLive = boss && Number(pub?.overtimeAt) > 0;
  const deadline = Number.isFinite(pub?.deadline) && pub.deadline > 0 ? pub.deadline : null;
  const paused = Number.isFinite(frozenAt);
  // the clock shows whole seconds: tick at 4 Hz while the boss overtime warning is up, else 5 Hz while a deadline runs
  useTicker(otLive && !paused ? 250 : deadline && !paused ? 200 : 0);
  const now = paused ? frozenAt : serverNow();
  const ot = otLive ? overtimeState(pub, now, { perSec: overtimeDrainPerSec(config) }) : null;
  const seconds = deadline == null ? null : remainAt(deadline, now);
  const miss = phase === PHASE.COMBAT && live?.count > 0 ? live.count : phase === PHASE.UNITE ? live?.left ?? null : null;
  const kills = hud ? { killed: hud.resolved ?? hud.killed ?? 0, total: hud.total } : undefined;
  // 领袖战：hud.boss 是本场战斗快照里的实时血量（比 pub.bossHp 的 1 Hz 刷新更及时）。
  const bossState = hud?.boss || pub?.bossHp || null;
  const phaseLabel = prepCapsuleLabel(phase);
  const btn = checkButtons({ pen, penAvail, infoOpen: !!drawer });
  const onLeft = () => (pen ? onPen(false) : onDrawer('info'));
  const onRight = () => (pen ? onPen(false) : penAvail ? onPen(true) : null);
  const scale = useUrsusScale();
  const hudHost = useRef(null);
  const clockHost = useRef(null);
  const hudApi = useRef(null);
  const clockApi = useRef(null);
  const [, setMounted] = useState(0);
  const latest = useLatest({ phase, round: roundText, lp, kills, seconds, total, boss: bossState });
  // Countdown box: a 700×220 design box at the bar scale (946×297 at 1922×1080) that the absolutely positioned stage
  // centres its art in. The stage scales about the box centre, so right/top only move that centre — see the two
  // linear formulas below, which pin the three rollers (count_num_back) to the official place.
  const unit = scale;
  // panel_countdown's own art box: bg_back 694x134 (top-right anchored) over the dial, ~215 tall overall.
  const clockBoxW = 700 * unit;
  const clockBoxH = 220 * unit;
  // 官方 1922×1080 实测（模板匹配 count_num_back 107×61 → 官方 144×82、左上角 (1733,50)）：
  // 场景内容以宿主容器中心为缩放原点，容器 700u×220u、right/top 定的是容器外框，故
  //   三鼓左沿 = 1922 − right − 142.5u  →  right = 189 − 142.5u
  //   三鼓上沿 = top + 49u             →  top   = 50 − 49u
  // 两式在 u=1.35 给出 right ≈ −3.4、top ≈ −16.2（旧值 0/0 时三鼓落在 1779,49，比官方小 26%、右 46px）。
  const clockRight = 189 - 142.5 * unit;
  const clockTop = 50 - 49 * unit;

  // mount the two theme scenes (once per scale); destroy them on unmount / rescale
  useEffect(() => {
    const host = hudHost.current;
    const clock = clockHost.current;
    if (!host || !clock) return undefined;
    let dead = false;
    const s = latest.current;
    Promise.all([import('./themes/ursus/acUrsusHud.js'), import('./themes/ursus/acUrsusCounter.js')])
      .then(async ([hudMod, counterMod]) => {
        if (dead) return;
        const api = await hudMod.mountUrsusHud(host, {
          phase: s.phase, round: s.round, lp: Number.isFinite(s.lp) ? s.lp : undefined, hud: s.kills, boss: s.boss,
          scale, plate: false, animate: true,
        });
        if (dead) { api.destroy(); return; }
        hudApi.current = api;
        const cApi = await counterMod.mountUrsusCounter(clock, {
          seconds: s.seconds == null ? undefined : s.seconds,
          total: Number.isFinite(s.total) ? s.total : undefined,
          scale: scale * URSUS_CLOCK_SCALE,
          animate: true,
        });
        if (dead) { cApi.destroy(); api.destroy(); hudApi.current = null; return; }
        clockApi.current = cApi;
        setMounted((n) => n + 1);
      })
      .catch((error) => { console.error('乌萨斯顶栏组件加载失败', error); });
    return () => {
      dead = true;
      const api = hudApi.current;
      const cApi = clockApi.current;
      hudApi.current = null;
      clockApi.current = null;
      try { api?.destroy(); } catch { /* the scene was already torn down */ }
      try { cApi?.destroy(); } catch { /* the scene was already torn down */ }
    };
  }, [scale]);

  // keep the scenes in step with the match: round, LP, kills, phase group, clock; fill the slots the pack leaves empty
  useEffect(() => {
    hudApi.current?.set({ phase, round: roundText, lp: Number.isFinite(lp) ? lp : undefined, pending: live?.pending, hud: kills, boss: bossState });
    const host = hudHost.current;
    if (host) {
      const label = ursusTextSlot(host, 'group_rest/root_mask/group_normal/text', 'u-hudc__label');
      if (label) label.textContent = phaseLabel;
      const title = ursusTextSlot(host, 'root_round/text_title', 'u-hudc__roundlabel');
      if (title) title.textContent = t('回合');
      const missGroup = phase === PHASE.UNITE ? 'coop' : 'battle';
      for (const tag of host.querySelectorAll('[data-path$="/tag_miss"]')) {
        const visible = miss != null && tag.dataset.group === missGroup;
        tag.style.display = visible ? 'block' : 'none';
        if (visible) tag.title = phase === PHASE.UNITE ? missTip(miss) : t('本回合已有 {n} 个敌人进入蓝门', { n: miss });
      }
      if (miss != null) {
        const battleMiss = ursusTextSlot(host, 'group_battle/tag_miss/text_num', 'u-hudc__num');
        if (battleMiss) battleMiss.textContent = String(miss);
        const coopMiss = ursusTextSlot(host, 'group_coop/tag_miss/text_num', 'u-hudc__num');
        if (coopMiss) coopMiss.textContent = String(miss);
      }
    }
    clockApi.current?.set(seconds, Number.isFinite(total) ? total : null);
  });

  // --u-hud-s is the theme scene scale (1.35 at 1922×1080); the CSS around the scenes (the 🔍 buttons) reads it too.
  return html`<header class=${cx('gtop', 'gtop--ursus', pen && 'is-pen')} style=${'--u-hud-s:' + scale}>
    <div class="gtop__left">
      <div class="gtop__exitwrap">
        <${Button} variant="danger" size="lg" square=${true} icon="exit" onClick=${onExit} aria-label=${t('离开')} title=${t('离开 / 暂离')} class="gtop__exit tapx" />
        <kbd class="gtop__exitkey" aria-hidden="true">ESC</kbd>
      </div>
      <div class="gtop__meta">
        <div class="gtop__net">
          <${PingPill} ms=${conn?.ping} online=${conn?.status === 'online'} />
          <${SpectatorPill} spectators=${spectators} myId=${myId} isHost=${isHost} onRemove=${onRemoveSpectator} />
        </div>
        <div class="gtop__identity">
          ${pub?.difficulty ? html`<${DifficultyTag} difficulty=${pub.difficulty} size="sm"
            label=${pub.modeId === 'mode_single_funny' ? t('极速模拟') : undefined} />` : null}
          ${utilities ? html`<div class="gtop__utilities">${utilities}</div>` : null}
        </div>
        <${UnofficialMark} room=${room} compact=${true} class="gtop__mod" />
      </div>
    </div>

    <div class="gtop__center">
      <span class="gtop__ursuschk gtop__ursuschk--l">
        <${Tooltip} text=${btn.left.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.left.sprite} cls=${cx('gtop__iconbtn', 'gtop__ursuschkbtn', btn.left.back && 'is-back')} label=${btn.left.label}
            chev=${btn.left.back ? '◀◀' : null} on=${!!drawer && !pen} onClick=${onLeft} testid="check-player" />
        <//>
      </span>
      <div class="gtop__ursushud" style=${'--u-hud-s:' + scale} ref=${hudHost} role="group"
        aria-label=${t('回合 {round} · 目标生命值 {lp}', { round: roundText, lp: Number.isFinite(lp) ? lp : '--' })}></div>
      <span class="gtop__ursuschk gtop__ursuschk--r">
        <${Tooltip} text=${btn.right.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.right.sprite} cls=${cx('enemybtn', 'gtop__ursuschkbtn', btn.right.grey && 'is-grey')} label=${btn.right.label}
            chev=${btn.right.grey ? null : '▶▶'} disabled=${btn.right.grey && !pen} onClick=${onRight} testid="check-enemy" />
        <//>
      </span>
    </div>

    <div class="gtop--ursus__clockwrap" style=${'right:' + clockRight + 'px;top:' + clockTop + 'px;width:' + clockBoxW + 'px;height:' + clockBoxH + 'px'}>
      <div class="gtop--ursus__clock" ref=${clockHost} data-empty=${phase === PHASE.SP_DRAFT || (seconds == null && !showReady) ? 'true' : null}
        style=${'width:' + clockBoxW + 'px;height:' + clockBoxH + 'px'}
        role="timer" aria-label=${seconds == null ? t('无倒计时') : t('剩余{remain}秒', { remain: seconds })}></div>
      ${pause && (pause.show || pause.paused) ? html`<${PauseButton} paused=${!!pause.paused} busy=${pause.busy} onToggle=${pause.onToggle} />` : null}
    </div>

    <div class="gtop__right" style=${{ '--ursus-clock-bottom': `${clockTop + clockBoxH}px` }}>
      <${OvertimeWarning} ot=${ot} />
      ${uniteVote}
      ${showReady ? html`<${ReadyToggle} priv=${priv} onToggle=${onReady} busy=${readyBusy} readyCount=${readyCount} total=${playerCount} />` : null}
    </div>
    ${priv?.bandId && !pen ? html`<${StrategyPeek} bandId=${priv.effectBandId ?? priv.bandId} phase=${pub.phase} ready=${priv.ready} funds=${priv.funds} currentCost=${priv.command?.cost} status=${priv.command} onUse=${onCommand} />` : null}
  </header>`;
}

/** DP counter shown at the right edge during combat. */
export function DpCounter({ dp, progress = 0 }) {
  if (!Number.isFinite(dp)) return null;
  return html`<div class="dpbox" title=${t('部署费用（再部署消耗）')} aria-label=${t('部署费用（再部署消耗）')}>
    <svg class="dpbox__icon" viewBox="0 0 48 56" aria-hidden="true">
      <path d="M8 0 0 8l20 48h9L14 8zM37 0h7L26 56h-7z" fill="currentColor" opacity=".35" />
      <path d="m24 8 19 20-19 20L5 28z" fill="currentColor" />
      <path d="M31 23a8 8 0 1 0 0 10" fill="none" stroke="#171916" stroke-width="5" />
    </svg><b class="num">${Math.floor(dp)}</b>
    <span class="dpbox__rule" aria-hidden="true"><i style=${{ width: `${Math.max(0, Math.min(1, Number(progress) || 0)) * 100}%` }}></i></span>
  </div>`;
}

/** Hook: stable callback ref helper. */
export function useLatest(v) {
  const r = useRef(v);
  r.current = v;
  return r;
}

export function TopBar(props) {
  // ursus draws the official group_hud + panel_countdown (UrsusTopBar); the terminal profiles keep their bars, and the
  // plain web bar stays the fallback for any further non-terminal profile.
  const Component = getUITheme() === 'ursus' ? UrsusTopBar
    : usesTerminalUI() ? (isClosureUI() ? ClosureTopBar : TerminalTopBar) : WebTopBar;
  return html`<${Component} ...${props} />`;
}
