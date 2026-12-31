import { StrategyPeek } from '../../strategyCommand.js';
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
// the leaks come from the local battle runner, else m.public players[].pendingLp). 联防 (user playtest #6 item 7; PRTS
// 卫戍协议/帮助 "防卫失败的玩家可通过上方信息栏确认自身所属敌人的剩余数量"): a leaker's phase capsule carries the official
// runner tag ×N (research 09 `tag_miss`; art ui/battle bg_miss_enemy [ASSUMED]) = its enemies still standing on the 联防
// field, uncapped and live — falling as the helpers kill them, rising when one splits or summons (the local 联防
// replica's runner state().uniteLeft, else m.public players[].uniteLeft); the LP tower marks lp with −min(lpCapPerRound, N).
// The same MissTag sits in the leakers' team rows (ui/teamPanel.js), its tooltip naming the teammate there (missTip).
// Phase changes play a short scene over the capsule (capsuleFxKind: kettles at 回合开始, the robot meeting the enemy at
// 作战 / 联防) with the official hudPanel/trans_* sprites, as the event's top bar does (video 7:55–8:41); [ASSUMED] the
// placement, sizes and timings, estimated frame by frame from that footage.
// 准备就绪 is refused while the temp overflow row (临时整备区) holds pieces: the reason shows under the button
// (user playtest #3 item 3; the row's own label is ui/underframe.js TempRowNotice).

import { useEffect, useId, useLayoutEffect, useRef, useState } from '../../../../vendor/hooks.module.js';
import { PHASE } from '../../../../../shared/constants.js';
import { RANDOM_MODE_NAME } from '../../../../../shared/randomMode.js';
import { html, Button, Icon, PingPill, Countdown, Tooltip, MicroLabel, DifficultyTag, Modal, useTicker } from '../../components.js';
import { Img, Sprite, LpTower, GIcon, LocalSprite } from '../../gameComponents.js';
import { data, localAsset } from '../../../data.js';
import { initialSpriteUrl, uiUrl } from '../../assetUrls.js';
import { reducedMotion } from '../../device.js';
import { serverNow } from '../../../store.js';
import { isCombatPhase, isBossPhase, prepCapsuleLabel, bossFrac, bossPctText, fmtNum, shopBlockReason } from '../../gameLogic.js';
import { overtimeState, overtimeDrainPerSec, remainAt, firepowerTip, speedVoteTip } from '../../matchStatus.js';
import { hotkeyLabelOf } from '../../settings.js';
import { playInitialMotion, preloadInitialMotion } from './motion.js';
import { capsuleClips, CapsuleRails, useCapsuleMotion } from './capsuleMotion.js';
import { hasTerminalTheme } from '../../uiThemes.js';

import { PixBot } from '../../pixbots.js';
import { t, tParts, N_ } from '../../../../../shared/i18n.js';
import { UnofficialMark, ruleLine } from '../../pluginTag.js';
import { TestMark } from '../../testConsole.js';
import { preloadImage } from '../../../image.js';
import { resourceUrl } from '../../../resourceUrl.js';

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
 * 作战开始's clock (the footage, video 8:31.1–8:33.6): the countdown gives way to four countdown_arrow chevrons lit
 * left to right, then the clock is empty until the scene is over (css/screens/official-pages.css section 31).
 */
function ClockChevrons() {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const clock = ref.current;
    return playInitialMotion('countdown_continue_loop', Array.from(clock.children,
      (arrow, i) => [arrow, `arrow_0${i + 1}`, 'm_Color.a', 'opacity']), {
      readyOnly: true,
      onStart: () => { clock.dataset.sourceMotion = 'playing'; },
      onDone: () => { if (clock.dataset.sourceMotion) clock.dataset.sourceMotion = 'done'; },
    });
  }, []);
  return html`<span class="gclock-chev" ref=${ref} aria-hidden="true">
    ${[0, 1, 2, 3].map((i) => html`<i key=${i} class="gclock-chev__a" style=${`--i:${i}`}><${Sprite} k="prepReady/countdown_arrow" loading="eager" /></i>`)}
  </span>`;
}

/**
 * Phase capsule: prep label, kills n/m (combat/unite), kills + boss HP bar (boss rounds).
 * @param {{ pub:any, hud:any }} props
 */
export function PhaseCapsule({ pub, hud, miss = null, leaks = 0 }) {
  const phase = pub?.phase;
  // One stable child shape for every phase (the glow, then the capsule): 休整 used to return a single <div> while 作战
  // returned a [glow, div] pair, so the phase change remounted the capsule — its plate sprite was painted from scratch
  // and one frame showed the bare frame behind it (2026-11-29 report: the 作战 plate flickers back for a frame). The
  // glow is a colourless masked box unless a capglow--* class gives it a colour, so it can stay mounted every phase.
  const combatish = isCombatPhase(phase) || (phase === PHASE.SETTLE && hud?.total != null);
  const glowClass = isBossPhase(phase) ? 'capglow--boss' : combatish ? (phase === PHASE.UNITE ? 'capglow--unite' : 'capglow--combat') : null;
  const glow = html`<i class=${cx('capglow', glowClass)} aria-hidden="true"></i>`;
  let capsule;
  if (isBossPhase(phase)) {
    // the battle on screen first: its snapshot carries the live pool (the local simulation's own damage on top of the
    // server's b.pool, or the server's 20 Hz stream); m.public.bossHp refreshes at ~1 Hz and lags the leader's death
    const boss = hud?.boss || pub.bossHp || null;
    const frac = bossFrac(boss);
    const parts = pub?.bossHp?.parts || boss?.parts;
    const bossPlate = { '--boss-normal-art': bossArt('boss_bg') };
    if (Array.isArray(parts) && parts.length > 1) {
      capsule = html`<div class="capsule capsule--boss capsule--boss-pair" style=${bossPlate} role="status" aria-label=${`${t('敌方领袖')} · ${t('生命值')}`}>
      <span class="bosshealth bossbars">${parts.map((p, i) => {
        const f = bossFrac(p);
        return html`<div class="bossbar" title=${`${t('领袖')} ${i + 1}：${fmtNum(p.hp)} / ${fmtNum(p.max)}`}>
          <div class="bossbar__fill" style=${`width:${(f ?? 1) * 100}%`}></div>
          <span class="bossbar__txt num">${i + 1} · ${f == null ? '--' : bossPctText(f)}</span>
        </div>`;
      })}</span>
    </div>`;
    } else {
      // the export's own readout (group_boss/group_normal/root_num): icon_boss_num 18 × 23, the pool's current / max at
      // 20 design units, between two boss_frame caps. It replaces the old kills counter and the bar's hand-drawn percent
      // label — both were ours, and the number belongs next to the bar, as in the prefab.
      const num = boss ? html`<span class="bossnum" title=${`${fmtNum(boss.hp)} / ${fmtNum(boss.max)}`}>
      <i class="bossnum__cap" aria-hidden="true"></i>
      <${Img} src=${initialSpriteUrl('icon_boss_num')} class="bossnum__icon" alt="" />
      <b class="bossnum__txt num"><span>${fmtNum(boss.hp)}</span><span class="bossnum__split">/</span><span>${fmtNum(boss.max)}</span></b>
      <i class="bossnum__cap bossnum__cap--r" aria-hidden="true"></i>
    </span>` : html`<span class="bossnum bossnum--empty"><b class="bossnum__txt num">${t('敌方领袖')}</b></span>`;
      capsule = html`<div class="capsule capsule--boss" style=${bossPlate} role="status">
      ${num}
      <div class="bosshealth">
        <${Sprite} k="hudPanel/icon_boss" class="capsule__icon" fallback=${html`<${GIcon} name="skull" class="capsule__icon" />`} />
        <div class="bossbar" title=${boss ? `${fmtNum(boss.hp)} / ${fmtNum(boss.max)}` : t('敌方领袖')}>
          <div class="bossbar__fill" style=${`width:${frac == null ? 100 : frac * 100}%`}></div>
        </div>
      </div>
    </div>`;
    }
  } else if (combatish) {
    // the plate's own glow (hudPanel trans_glow 150 × 38) behind the translucent bg_battle: trans_battle.json leaves it at
    // alpha 1, so the event's 作战 capsule is amber for the whole phase — without it the plate reads dark brown/gold
    // (2026-11-29 report: 开始作战 looked wrong and the glow asset was not drawn at all)
    capsule = html`<div class=${cx('capsule', 'capsule--combat', phase === PHASE.UNITE && 'capsule--unite')} role="status"
      style=${phase === PHASE.UNITE ? null : { '--cap-plate': battlePlateUrl() }}>
      <${Sprite} k=${phase === PHASE.UNITE ? 'hudPanel/icon_coop' : 'hudPanel/icon_battle'} class="capsule__icon"
        fallback=${html`<${Icon} name="sword" class="capsule__icon" />`} />
      <span class="capsule__kills num"><b key=${hud?.resolved ?? hud?.killed ?? 0}>${hud?.resolved ?? hud?.killed ?? 0}</b>/${hud?.total ?? '--'}</span>
      ${phase === PHASE.UNITE ? html`<span class="capsule__tag">${t('联防')}</span>` : null}
      ${phase === PHASE.UNITE && Number.isFinite(miss) ? html`<${MissTag} n=${miss} />` : null}
      ${phase === PHASE.COMBAT && leaks > 0 ? html`<${MissTag} n=${leaks} leaked=${true} />` : null}
    </div>`;
  } else {
    capsule = html`<div class="capsule capsule--prep" role="status">
    <${Sprite} k="hudPanel/icon_rest" class="capsule__icon" fallback=${html`<${Icon} name="rook" class="capsule__icon" />`} />
    <span class="capsule__label">${prepCapsuleLabel(phase)}</span>
  </div>`;
  }
  return html`${glow}${capsule}`;
}

/**
 * The phase capsule's motion when the phase changes (the event's top bar, video 7:55–7:58 and 8:32–8:41), drawn with the
 * official hudPanel/trans_* sprites:
 *   wait   回合开始 — three kettles (trans_cup) drop in one by one and bob; the capsule's words wait under them;
 *   rest   休整期 / 机变 right after it — the kettles fly up, the icon rises from below, the words slide out beside it;
 *   clash  作战 — the robot with its sword (trans_batte1 / 2) drops in, the enemy (trans_worm1) hops in from the right;
 *          where they meet the two crossed swords flash up, 开始作战 slides out of them, then the kills counter rises in;
 *   unite  联防 — the same in orange (trans_coop1 / 2) with two enemies (trans_worm2); the robot turns into the two 联防
 *          faces (trans_coop4 / 3) before the swords, 联防开始;
 *   enter  any other phase — the capsule's content rises in.
 * null: nothing (no phase, the result). [ASSUMED] rest after 回合开始 only: the footage shows that one step briefly.
 * @param {string|null|undefined} phase @param {string|null|undefined} prev the phase before it
 * @returns {'wait'|'rest'|'clash'|'unite'|'boss'|'enter'|null}
 */
export function capsuleFxKind(phase, prev) {
  if (!phase || phase === PHASE.RESULT) return null;
  if (phase === PHASE.ROUND_START) return 'wait';
  if (phase === PHASE.COMBAT) return 'clash';
  if (phase === PHASE.UNITE) return 'unite';
  if (isBossPhase(phase)) return 'boss';
  if (prev === PHASE.ROUND_START && (phase === PHASE.PREP || phase === PHASE.SP_DRAFT)) return 'rest';
  return 'enter';
}

// + 作战开始's ✕ (icon_sword_yellow) and the clock's chevrons (prepReady/countdown_arrow, ClockChevrons; round 16)
const CAP_ART = ['cup', 'batte1', 'batte2', 'coop1', 'coop2', 'coop3', 'coop4', 'worm1', 'worm2'].map((n) => `hudPanel/trans_${n}`)
  .concat('hudPanel/icon_sword_yellow', 'prepReady/countdown_arrow', 'hudPanel/icon_battle', 'hudPanel/icon_coop');
const BOSS_CAP_ART = ['icon_warn', 'icon_trans_boss', 'icon_sword_red'];
/**
 * The capsule's own plate for each phase (css/screens/official-pages.css sets it as `--cap-plate`). CSS backgrounds are
 * fetched when first applied, so without this the first 作战 / 联防 / 领袖 capsule showed its grey frame with no plate
 * while the scene already played over it (2026-11-29 report); they are warmed with the scene sprites instead.
 */
const CAP_PLATES = ['bg_rest', 'bg_coop', 'bg_boss'];

/** Whether every scene sprite has loaded (preloadCapsuleArt): null = not fetched yet, false = missing or still loading. */
let capsuleArt = null;
let battlePlateReady = false;

/**
 * Fetch the scenes' sprites when the match screen opens (TopBar, once per page): a scene lasts 2–3 s, too short to wait
 * for its images the first time. The scenes play only once all of them have loaded — without the art pack every phase
 * change only rises in (no drawn stand-ins).
 */
function preloadCapsuleArt() {
  if (capsuleArt !== null || typeof Image !== 'function') return;
  capsuleArt = false;
  const assets = data.get('assets');
  const battlePlate = initialSpriteUrl('bg_battle');
  if (battlePlate) {
    preloadImage(resourceUrl(battlePlate)).decode().then(() => { battlePlateReady = true; }, () => {});
  }
  const urls = [...CAP_ART.map(k => uiUrl(assets, k)), ...BOSS_CAP_ART.map(name => initialSpriteUrl(name))];
  if (!urls.every(Boolean)) return;
  Promise.all(urls.map(src => preloadImage(resourceUrl(src)).decode()))
    .then(() => { capsuleArt = true; }, () => {});
  // Queue CSS-backed layers after the sprites that gate playback.
  for (const name of [...CAP_PLATES, 'boss_bg', 'trans_glow', 'mask', 'battle_repeatline', 'text_matte', 'frame_mid_boss', 'frame_mid_normal', 'frame_left']) {
    const src = initialSpriteUrl(name);
    if (src) { const img = preloadImage(src); img.decode?.().catch(() => {}); }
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
    const missingArt = capsuleArt !== true || (kind === 'clash' && !battlePlateReady);
    s.kind = kind && kind !== 'enter' && missingArt ? 'enter' : kind;
    s.key = key;
    s.phase = phase;
    s.seq += 1;
  }
  return s;
}

const trans = (n, cls) => html`<${Sprite} k=${`hudPanel/trans_${n}`} class=${cls} loading="eager" />`;

/**
 * The scene over the capsule (official sprites); the capsule's own content waits under it (css/screens/game.css).
 * 回合开始 / 休整期 are the two halves of the official trans_rest clip: its glow (bg_trans), the three kettles
 * (group_trans/cup1..3) and the additive flash (fx_trans) are the layers here; the icon/label settle is on the
 * capsule itself (.is-fx-rest .capsule__*). data-cup is the clip's cup index (x 0 / -34 / +33, 67 ms apart).
 */
const bossArt = name => `url("${initialSpriteUrl(name)}")`;
const battlePlateUrl = () => {
  const url = initialSpriteUrl('bg_battle');
  return url ? `url("${resourceUrl(url)}")` : undefined;
};

function BossTintedSprite({ name, tint, className }) {
  const id = useId();
  return html`<span class=${className}>
    <svg class="bossfx__filter" width="0" height="0" aria-hidden="true">
      <filter id=${id} color-interpolation-filters="sRGB">
        <feFlood data-boss-tint=${tint} flood-color="white" result="tint" />
        <feComposite in="SourceGraphic" in2="tint" operator="arithmetic" k1="1" />
      </filter>
    </svg>
    <${Img} src=${initialSpriteUrl(name)} alt="" style=${{ filter: `url(#${id})` }} />
  </span>`;
}

function BossCapsuleScene() {
  return html`<span class="capfx capfx--boss" aria-hidden="true"
      style=${{ '--boss-glow-art': bossArt('trans_glow'), '--boss-mask-art': bossArt('mask') }}>
    <span class="capglow"></span>
    <span class="bossfx__plate" style=${{ backgroundImage: bossArt('bg_boss') }}></span>
    <span class="capfx__stencil">
      <span class="capfx__stencil-tiles" style=${{ backgroundImage: bossArt('battle_repeatline') }}></span>
    </span>
    <span class="bossfx__mask">
      <span class="capfx__meet">
        <${BossTintedSprite} name="icon_warn" tint="left" className="bossfx__warn bossfx__warn--left" />
        <${BossTintedSprite} name="icon_warn" tint="right" className="bossfx__warn bossfx__warn--right" />
        <${BossTintedSprite} name="icon_trans_boss" tint="mid" className="bossfx__warn bossfx__warn--mid" />
      </span>
      <span class="capfx__clash">
        <span class="capfx__stageinner"></span>
        <${BossTintedSprite} name="icon_sword_red" tint="icon" className="capfx__swords" />
        <span class="capfx__matte" style=${{ maskImage: bossArt('text_matte') }}></span>
        <span class="capfx__wordwrap"><b class="capfx__word">${t('开始作战')}</b></span>
      </span>
    </span>
    <span class="capfx__stageflash"></span>
  </span>`;
}

function BossCapsuleFrames() {
  return html`<span class="bossframes" aria-hidden="true">
    ${['normal', 'boss'].map(name => html`<span key=${name} class=${`bossframe bossframe--${name}`}>
      <i class="bossframe__left" style=${{ borderImageSource: bossArt('frame_left') }}></i>
      <i class="bossframe__mid" style=${{ borderImageSource: bossArt(`frame_mid_${name}`) }}></i>
      <i class="bossframe__right" style=${{ borderImageSource: bossArt('frame_left') }}></i>
    </span>`)}
    ${[1, 2, 3].map(i => html`<${Img} key=${i} src=${initialSpriteUrl(`frame_deco_txt${i}`)} alt="" class=${`bossframe__deco bossframe__deco--${i}`} />`)}
  </span>`;
}

function CapsuleScene({ kind }) {
  if (kind === 'boss') return html`<${BossCapsuleScene} />`;
  if (kind === 'wait' || kind === 'rest') {
    const cls = `capfx capfx--${kind}`;
    return html`<span class=${cls} aria-hidden="true">
      <span class="capfx__rest-mask">
        ${[0, 1, 2].map((i) => html`<span key=${i} class="capfx__k" data-cup=${i} style=${`--i:${i}`}>${trans('cup')}</span>`)}
      </span>
      <span class="capfx__flash"></span>
    </span>`;
  }
  const unite = kind === 'unite';
  const c = unite ? 'coop' : 'batte';
  return html`<span class=${`capfx capfx--${kind}`} aria-hidden="true">
    <span class="capfx__stageflash"></span>
    <span class="capfx__stageinner"></span>
    <span class="capfx__meet">
      <span class="capfx__us">
        <span class="capfx__bot">${trans(`${c}2`, 'capfx__sword')}${trans(`${c}1`, 'capfx__body')}</span>
        ${unite ? html`<span class="capfx__faces">${trans('coop4', 'capfx__face')}${trans('coop3', 'capfx__face')}</span>` : null}
      </span>
      <span class="capfx__foe">${trans(unite ? 'worm2' : 'worm1')}</span>
    </span>
    <span class="capfx__clash">
      <span class="capfx__swords"><${Sprite} k="hudPanel/icon_sword_yellow" class="capfx__x" loading="eager" /></span>
      <span class="capfx__wordwrap"><span class="capfx__matte"></span><b class="capfx__word">${unite ? t('联防开始') : t('开始作战')}</b></span>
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
 * @param {{ n: number, name?: string|null }} props name: the leaker's name on a teammate's row (null = the viewer)
 */
export function MissTag({ n, name = null, leaked = false }) {
  const v = Math.max(0, Math.trunc(Number(n) || 0));
  const art = localAsset('ui/battle', 'bg_miss_enemy');
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!v) return undefined;
    return playInitialMotion('hud_tag_miss_enemy', [
      [ref.current, '', 'm_AnchoredPosition.y', 'translate', (value, last) => `0px ${(last - value) * .015}rem`],
      [ref.current.querySelector('.initial-lp-motion-glow'), 'add', 'm_Color.a', 'opacity'],
    ]);
  }, [v]);
  return html`<span class=${cx('misstag', art && 'has-art', v === 0 && 'is-clear')} ref=${ref} data-testid="miss-tag"
      title=${leaked ? t('本回合已有 {n} 个敌人进入蓝门', { n: v }) : missTip(v, name)}
      aria-label=${leaked ? t('漏怪 {n}', { n: v }) : t('剩余敌人 {v}', { v })}
      style=${art ? `background-image:url("${art}")` : null}>
    <i class="initial-lp-motion-glow" aria-hidden="true"></i>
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
 * field — authoritative or a display replica) and the server's m.public players[].pendingLp (the authority's b.progress,
 * ~1 Hz; the recorded result in 联防). Both only grow during a round, so the further one wins: a display replica stands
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
 * @returns {{ base: { round: any, lp: number, statsLeaks: number|null } | null, pending: number, shown: number|null, unite: boolean, left: number|null }}
 */
export function liveLp(base, { phase, round, lp, statsLeaks = null, leaks = 0, cap = 10, alive = true, uniteLeft = null }) {
  if (!Number.isFinite(lp)) return { base: null, pending: 0, shown: null, unite: false, left: null };
  if (!LEAK_PHASES.has(phase) || alive === false) return { base: null, pending: 0, shown: lp, unite: false, left: null };
  const sl = Number.isFinite(statsLeaks) ? statsLeaks : null;
  const b = base && base.round === round ? base : { round, lp, statsLeaks: sl };
  const landed = lp !== b.lp || (sl != null && b.statsLeaks != null && sl !== b.statsLeaks);
  const left = phase === PHASE.UNITE && Number.isFinite(uniteLeft) && uniteLeft >= 0 && !landed ? Math.trunc(uniteLeft) : null;
  const pending = landed ? 0 : Math.min(lp, pendingLoss(left != null ? left : leaks, cap));
  return { base: b, pending, shown: lp - pending, unite: phase === PHASE.UNITE && (pending > 0 || left != null), left };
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
  const canClearTemp = !ready && !choice && temp.count > 0 && priv?.crisis?.actionsLeft === 0;
  const why = !ready && (choice || temp.count > 0);
  const buttonRef = useRef(null);
  const previous = useRef(null);
  useEffect(() => preloadInitialMotion(['btn_ready_switch', 'btn_ready_frame_loop']), []);
  useLayoutEffect(() => {
    const before = previous.current;
    const player = priv?.playerId;
    previous.current = { player, ready };
    const button = buttonRef.current;
    if (!button || !before || before.player !== player || before.ready === ready) return undefined;
    const caption = ready ? 'group_cancel' : 'group_ready';
    return playInitialMotion('btn_ready_switch', [
      [button.querySelector('.readybtn__label'), caption, 'm_Alpha', 'opacity'],
      [button.querySelector('.readybtn__box'), ready ? 'group_cancel/panel_player/container_player' : caption, 'm_Alpha', 'opacity'],
    ], { direction: ready ? 'normal' : 'reverse' });
  }, [priv?.playerId, ready]);
  useEffect(() => {
    if (ready || reason || busy) return undefined;
    const frame = buttonRef.current?.querySelector('.initial-ready-motion-frame');
    return playInitialMotion('btn_ready_frame_loop', [
      [frame, '', 'm_Alpha', 'opacity', value => value * .55],
      [frame, '', 'm_SizeDelta.x', 'width', (value, last) => `${100 * value / last}%`],
      [frame, '', 'm_SizeDelta.y', 'height', (value, last) => `${100 * value / last}%`],
    ], { iterations: Infinity });
  }, [ready, reason, busy]);
  const btn = html`<button type="button" ref=${buttonRef} class=${cx('readybtn', 'tapx', ready && 'is-on', busy && 'is-busy')} disabled=${!!reason || busy}
      aria-pressed=${ready ? 'true' : 'false'} aria-describedby=${why ? 'readywrap-why' : undefined} onClick=${() => onToggle(!ready)}>
    <span class="initial-ready-motion-frame" aria-hidden="true"></span>
    <span class="readybtn__box">${ready ? html`<${Icon} name="check" />` : null}</span>
    <span class="readybtn__label">${ready ? t('取消准备') : t('准备就绪')}</span>
    <kbd class="readybtn__key">${hotkeyLabelOf('ready')}</kbd>
  </button>`;
  return html`<div class="readywrap">
    ${reason ? html`<${Tooltip} text=${reason} placement="bottom">${btn}<//>` : btn}
    ${why ? html`<span class="readywrap__why" id="readywrap-why" role="status" data-testid="ready-why">
      <${Icon} name="warn" />${choice ? html`<span>${reason}</span>`
        : html`<span>${tParts('临时整备区 {n} 个单位待处理', { n: html`<b class="num">${temp.count}</b>`, count: temp.count })}</span>`}</span>` : null}
    ${canClearTemp ? html`<button type="button" class="btn btn--secondary" data-testid="clear-temp-ready" disabled=${!!busy} onClick=${() => onToggle(true, true)}>${t('清理临时区并准备')}</button>` : null}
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

/** One official 🔍 button: the sprite when installed, a CSS look-alike (icon + chevrons) otherwise. */
function CheckBtn({ sprite, cls, label, back, chev, on, disabled, onClick, testid }) {
  const url = back ? null : initialSpriteUrl(sprite, localAsset('ui/battle', sprite));
  return html`<button type="button" class=${cx(cls, 'tapx', url && 'has-sprite', back && 'is-back', chev && 'is-wide', on && 'is-on')}
      style=${url ? `--chk-sprite:url("${url}")` : ''} aria-label=${label} aria-disabled=${disabled ? 'true' : 'false'}
      data-sprite=${sprite} data-testid=${testid} onClick=${onClick}>
    ${url ? null : html`<${GIcon} name=${back ? 'back' : 'search'} />${chev ? html`<span class="enemybtn__chev">${chev}</span>` : null}`}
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
 * 战斗 2 倍速投票按钮：显示同意人数 / 需要人数；自己已同意时高亮，再点撤回。
 * @param {{ vote: { votes: string[], needed: number, on: boolean }, myId: any, busy?: boolean, onToggle: (on: boolean) => void }} props
 */
export function SpeedVoteButton({ vote, myId, busy = false, onToggle }) {
  const votes = Array.isArray(vote?.votes) ? vote.votes : [];
  const needed = Number(vote?.needed) > 0 ? Number(vote.needed) : 3;
  const mine = votes.includes(myId);
  const want = votes.length >= needed;
  const on = !!vote?.on;
  const tip = speedVoteTip({ on, want, mine, n: votes.length, needed });
  return html`<${Tooltip} text=${tip} placement="bottom">
    <button type="button" class=${cx('speedvote', 'tapx', mine && 'is-mine', on && 'is-on', busy && 'is-busy')} aria-pressed=${mine ? 'true' : 'false'}
        aria-label=${tip} disabled=${busy} data-testid="speed-vote" onClick=${() => onToggle?.(!mine)}>
      <b class="speedvote__x">2×</b><span class="speedvote__n num">${on && want ? t('加速中') : `${votes.length}/${needed}`}</span>
    </button>
  <//>`;
}

/**
 * Top bar. Its centre (PR #643 / #827, the event's top bar, video 8:01): [🔍] in a bracket frame · + · a long thin band
 * with 回合 N on the left half and the LP tower on the right half, the phase capsule as a bevelled plate in the middle
 * · + · [🔍▶▶] in a bracket frame (css/screens/game.css 顶部中栏), with the official deco type above it (hudPanel
 * frame_deco_txt1 / txt3 RHODES ISLAND TERMINAL SERVICE over the halves, frame_deco_txt2 STRONGHOLD PROTOCOL over the
 * plate — [ASSUMED] that placement: txt2 is as wide as the gap in the top edge of frame_mid_normal, the plate's frame;
 * the same words as text without the art pack, hidden from screen readers either way). It comes in as 协议启动！ leaves
 * (screens/game.js `hudIn`; `held` while it waits); the phase capsule plays a scene at each phase change (capsuleFxKind)
 * and the round number flips when it changes ([ASSUMED] the flip and the second + mark: #827's additions, #643 had neither).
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
export function TopBar({ pub, priv, conn, hud, total, drawer, onExit, onDrawer, onReady, readyBusy, readyCount, playerCount, pen = false, penAvail = false, onPen = () => {},
  config = null, frozenAt = null, pause = null, live = null, spectator = false, speed = null,
  spectators = null, myId = null, isHost = false, onRemoveSpectator = null, room = null, held = false , utilities = null, uniteVote = null, onCommand = null }) {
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
  const ot = otLive ? overtimeState(pub, now, { perSec: overtimeDrainPerSec(config, pub) }) : null;
  const draining = ot?.state === 'drain';
  const lowLp = (Number.isFinite(lp) && lp - pending <= 5) || draining;
  const cap = Number(config?.lpCapPerRound) > 0 ? Number(config.lpCapPerRound) : 10;
  const frozenSecs = Number.isFinite(frozenAt) ? remainAt(pub?.deadline, frozenAt) : null;
  const btn = checkButtons({ pen, penAvail, infoOpen: !!drawer });
  const fx = useCapsuleFx(phase, pub?.round, held);
  useEffect(() => { preloadCapsuleArt(); }, []);
  const capRef = useRef(null);
  useEffect(() => preloadInitialMotion(capsuleClips), []);
  useCapsuleMotion(capRef, fx.kind, fx.seq);
  const lpRef = useRef(null);
  const lastLp = useRef(null);
  useEffect(() => preloadInitialMotion(['countdown_continue_loop', 'hud_lose_hp', 'hud_tag_miss_enemy']), []);
  useLayoutEffect(() => {
    const owner = boss ? 'team' : priv?.playerId;
    const before = lastLp.current;
    lastLp.current = { owner, lp };
    if (before?.owner !== owner || !Number.isFinite(before?.lp) || !Number.isFinite(lp) || lp >= before.lp) return undefined;
    const glow = lpRef.current?.querySelector('.initial-lp-motion-glow');
    return playInitialMotion('hud_lose_hp', [
      [glow, 'light_mask/light', 'm_Alpha', 'opacity'],
      [glow, 'light_mask/light', 'm_AnchoredPosition.x', 'translate', value => `${value / 1.5}% 0px`],
    ]);
  }, [boss, priv?.playerId, lp]);
  const onLeft = () => (pen ? onPen(false) : onDrawer('info'));
  const onRight = () => (pen ? onPen(false) : penAvail ? onPen(true) : null);
  const preparing = phase === PHASE.ROUND_START || phase === PHASE.PREP || phase === PHASE.SP_DRAFT;
  // the bitmap clock's cells are masks defined by this profile's stylesheet (official-pages.css section 26)
  const clockGlyphs = hasTerminalTheme() ? 'numfont' : 'seg';
  return html`<header class=${cx('gtop', preparing && 'is-preparing', pen && 'is-pen')}>
    <div class="gtop__left">
      <${Button} variant="danger" size="lg" square=${true} icon="exit" onClick=${onExit} aria-label=${t('离开')} title=${t('离开 / 暂离')} class="gtop__exit tapx" />
      <div class="gtop__meta">
        <!-- 难度标签与 设置 / 全屏 同一行（2026-12-02，沿用乌萨斯主题的位置）：标签在左，两个按钮紧跟其后；
             延迟条（.gtop__net）留到下一行。之前两个按钮是柱状布局的第三行，离标签很远。 -->
        <div class="gtop__identity">
          ${pub?.difficulty ? html`<${DifficultyTag} difficulty=${pub.difficulty} crisis=${priv?.crisis} size="sm"
            label=${pub.modeId === 'mode_single_funny' ? t('极速模拟') : undefined} />` : null}
          ${utilities ? html`<div class="gtop__utilities">${utilities}</div>` : null}
        </div>
        <div class="gtop__net">
          <${PingPill} ms=${conn?.ping} online=${conn?.status === 'online'} />
          <${SpectatorPill} spectators=${spectators} myId=${myId} isHost=${isHost} onRemove=${onRemoveSpectator} />
        </div>
        ${pub?.randomMode ? html`<${Tooltip} text=${firepowerTip(pub)} placement="bottom">
          <span class="rm-badge rm-badge--hud">${t(RANDOM_MODE_NAME)}</span>
        <//>` : null}
        ${pub?.randomEffect && pub?.phase !== 'RESULT' ? html`<${Tooltip} text=${t('本回合效果：{name}', { name: t(pub.randomEffect.name) })} placement="bottom">
          <span class="rm-effect-chip" data-rm=${pub.randomEffect.id}>${t(pub.randomEffect.name)}</span>
        <//>` : null}
        <div class="gtop__grav"></div>
        ${pub?.test ? html`<${TestMark} class="gtop__test" />` : null}
        <${UnofficialMark} room=${room} compact=${true} class="gtop__mod" />
        ${ruleLine(room?.content?.rules) ? html`<span class="gtop__rules" data-testid="plugin-rules">${ruleLine(room?.content?.rules)}</span>` : null}
      </div>
    </div>

    <div class=${cx('gtop__center', (isCombatPhase(phase) || phase === PHASE.SETTLE) && 'is-nochk')}>
      <span class="gtop__frame gtop__frame--l">
        <${Tooltip} text=${btn.left.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.left.sprite} cls="gtop__iconbtn" label=${btn.left.label} back=${pen}
            on=${!!drawer && !pen} onClick=${onLeft} testid="check-player" />
        <//>
      </span>
      <i class="gtop__plus gtop__plus--l" aria-hidden="true"></i>
      <div class="gtop__band">
        <${CapsuleRails} phase=${phase} seq=${fx.seq} />
        <${DecoType} k="txt1" text="RHODES ISLAND TERMINAL SERVICE" side="l" />
        <${DecoType} k="txt2" text="STRONGHOLD PROTOCOL" side="c" />
        <${DecoType} k="txt3" text="RHODES ISLAND TERMINAL SERVICE" side="r" />
        <div class="gtop__half gtop__half--l">
          <div class="roundbox">
            <span class="roundbox__label">${t('回合')}</span>
            <b class="roundbox__num num" key=${roundText}>${roundText}</b>
          </div>
        </div>
        <div class=${cx('gtop__cap', fx.kind && `is-fx-${fx.kind}`)} ref=${capRef}>
          ${fx.kind === 'wait' || fx.kind === 'rest' ? html`<span class="capfx__glow" aria-hidden="true"></span>` : null}
          <${PhaseCapsule} pub=${pub} hud=${hud} miss=${live?.left} leaks=${live?.count} />
          ${fx.kind === 'boss' ? html`<${BossCapsuleFrames} />` : null}
          ${fx.kind && fx.kind !== 'enter' ? html`<${CapsuleScene} kind=${fx.kind} key=${`capfx${fx.seq}`} />` : null}
        </div>
        <div class="gtop__half gtop__half--r" ref=${lpRef}>
          <i class="initial-lp-motion-glow" aria-hidden="true"></i>
          <${LpTower} value=${lp} size="lg" tone=${lowLp ? 'danger' : boss ? 'team' : null} pending=${pending}
            note=${pending > 0 && live?.unite ? t('联防中') : null} tip=${pendingTip(lp, pending, { unite: !!live?.unite, cap, left: live?.left ?? null })} />
        </div>
      </div>
      <i class="gtop__plus gtop__plus--r" aria-hidden="true"></i>
      <span class="gtop__frame gtop__frame--r">
        <${Tooltip} text=${btn.right.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.right.sprite} cls=${cx('enemybtn', btn.right.grey && !pen && 'is-grey')} label=${btn.right.label} back=${pen}
            chev=${btn.right.grey ? null : '▶▶'} disabled=${btn.right.grey && !pen} onClick=${onRight} testid="check-enemy" />
        <//>
      </span>
    </div>

    <div class="gtop__right">
      <div class=${cx('gtop__clock', fx.kind === 'clash' && 'is-fx-clash')}>
        ${fx.kind === 'clash' ? html`<${ClockChevrons} key=${`chev${fx.seq}`} />` : null}
        ${frozenSecs != null
          ? html`<${Countdown} seconds=${frozenSecs} total=${total ?? undefined} size="md" gaugeBars=${7} glyphs=${clockGlyphs} label="PAUSED" />`
          : html`<${Countdown} deadline=${pub?.deadline} total=${total ?? undefined} size="md" gaugeBars=${7} glyphs=${clockGlyphs} />`}
        ${pause && (pause.show || pause.paused) ? html`<${PauseButton} paused=${!!pause.paused} busy=${pause.busy} onToggle=${pause.onToggle} />` : null}
        ${speed && pub?.speedVote && !spectator && phase !== PHASE.RESULT ? html`<${SpeedVoteButton} vote=${pub.speedVote} myId=${myId} busy=${speed.busy} onToggle=${speed.onToggle} />` : null}
      </div>
      <${OvertimeWarning} ot=${ot} />
      ${uniteVote}
      ${showReady ? html`<${ReadyToggle} priv=${priv} onToggle=${onReady} busy=${readyBusy} readyCount=${readyCount} total=${playerCount} />` : null}
    </div>
    ${priv?.bandId && !pen ? html`<${StrategyPeek} bandId=${priv.effectBandId ?? priv.bandId} phase=${pub.phase} ready=${priv.ready} funds=${priv.funds} currentCost=${priv.command?.cost} status=${priv.command} onUse=${onCommand} />` : null}
  </header>`;
}

/** DP counter shown at the right edge during combat. */
export function DpCounter({ dp }) {
  if (!Number.isFinite(dp)) return null;
  return html`<div class="dpbox" title=${t('部署费用（再部署消耗）')}>
    <${GIcon} name="dp" class="dpbox__icon" /><b class="num">${Math.floor(dp)}</b><${MicroLabel}>COST</${MicroLabel}>
  </div>`;
}

/** Hook: stable callback ref helper. */
export function useLatest(v) {
  const r = useRef(v);
  r.current = v;
  return r;
}
