import { preloadInitialBanners } from '../ui/themes/initial/bannerScene.js';
import { InitialGoalBanner, preloadInitialGoalBanner } from '../ui/themes/initial/goalBanner.js';
import { getUITheme, hasTerminalTheme } from '../ui/uiThemes.js';
import { ThemedResultDialog } from '../ui/themedResult.js';
import { AiTakeoverPanel } from '../ui/aiTakeover.js';
import { stageForKind } from '../../../shared/stageVariant.js';
// Game screen — every in-match screen, dispatched by m.public.phase (DESIGN §10):
//   INFO_CHECK → Briefing (screens/briefing.js), BAND_DRAFT → Band draft (screens/bandDraft.js),
//   RESULT / m.result → the settlement flow (screens/settle.js), everything else → MatchScreen below.
//
// MatchScreen = full-screen field view (render engine per DESIGN §9, DOM fallback when it can't load)
// with the DOM HUD layered on top: top bar, bond strip + popup, team panel (click = g.watch), effects,
// shop bar (prep), merge-reward and 机变 overlays, detail panel, enemy / match-info drawer, combat HUD
// (DP, "作战结束，等待队友完成作战" + teammates' progress, observing pill, 联防 / 最终攻势 ‹ › camera halves),
// phase banners, the round's result box at SETTLE (官方「作战结束」 + 「全员无伤！」 / 「生命值减少 −N」 and the BATTLEOVER sound;
// GitHub #235, PR #112), the boss / elimination / end plates (ui/matchPlates.js: 最终攻势 merging the survivors' LP,
// 隐秘核心已解锁, 协议已失效 with 继续观战 / 前往结算, and GameScreen's end plate before the settlement), ticker, emote wheel + bubbles,
// settings, exit flow. Drag & drop from the view: pieceDrop on a board tile (also the piece's own tile) opens the
// direction wheel (ui/facingWheel.js, research 09 §1.2) and its release sends g.move {uid, to, dir} (g.art {…, dir}
// for 画卷); pieceDrop on a bench slot → g.move; items → g.equip (confirm when replacing) / g.art. Equipment
// released over an operator's sprite equips that operator even when the tile under the pointer is the one behind
// it; a refused drop toasts the reason (gameLogic dropFailureReason / canPlace). Tapping an own piece selects it:
// its underframe (ui/underframe.js: 撤退 / 出售 +N / 销毁), its rotated range tiles and its detail card; right-click /
// long-press opens the detail card only. There is no drag-to-sell. The own board is drawn and checked with the
// player's stage overrides (terrain 机变 cards: gameLogic stageOverrides / effectiveStage); in a boss round's prep the
// legality reads the player's half of the boss field (gameLogic deployFieldOf, user playtest #5 item 7).
// Shortcuts: R refresh, F freeze, D level-up, Space ready, Esc closes the topmost popup.
// The UI never mutates match state locally; it re-renders from m.public / m.private / m.field pushes.
// Official versions (DESIGN §35.23): a match of another version waits (正在载入模拟数据…) until the page shows that
// version's checked data (content.js — a spectator joining a running match, a reload or a resume would otherwise draw
// the frames with the lobby's data, whose chess ids name other operators); the settlement screen shows the room's
// version vote (ui/versionVote.js), so a doctor still reading the result can vote.
// Client-side combat (DESIGN §14, m.public.combatMode 'client'): battles are simulated in this browser by
// battle/runner.js, which publishes the battle's field meta into store.match.field and feeds the view the same b.snap /
// b.ev frames the server used to stream. Observing follows research 09 §3.1 (battle/observe.js): no looking elsewhere
// while the own normal battle runs; afterwards a teammate row → 前往查看 → a local replica, 返回战场 goes back; in
// 联防 / 最终攻势 the ‹ › pill switches the camera between the field's halves and 全景.
// Enemy preview pen (research 09 §2 / §6.2 item 3): in 休整期 the next round's enemies stand in the pen at the top right
// of the prep view (render/app.js: the prep camera shows it, the battle cameras do not — the maintainer's decision of
// 2026-10-15); the right HUD 🔍▶▶ pans the camera to the pen (view.setCamera('pen')); the left button turns into 🔍◀◀
// and returns to the camera in use before (the grey right button, Esc or any camera change of the game flow return
// too). The shop bar folds away while the pen is shown and comes back as it was. Tapping an enemy in the pen (view
// pieceClick with `enemyKey` / a `preview` enemy unit) opens its detail card; the old enemy list lives on as the 敌方情报
// tab of the 本局信息 dialog (left 🔍).
// Every camera request of this screen goes through setCam (it remembers the camera the pen returns to);
// `.gm[data-camera]` mirrors the current camera kind (E2E / styling). Folding the shop bar (收起) on the own prep board
// flies the camera to the official shop-collapsed framing and unfolding back to the shop camera (public issue #5:
// gameLogic prepCameraFor / foldCamera — never over the pen, a teammate's board or a battle; deferred while a piece is
// dragged or its direction is chosen). A deploy is the other way round (GitHub #602, PR #646 by @Euqorab): picking up a
// piece on the own prep board, and a legal drop's direction wheel, fold the shop bar for as long as they last and zoom
// to that framing at once (gameLogic deployFoldsShop) while 设置「部署时收起商店」 is on (the default). Off, the pickup
// changes neither the shop's fold nor the camera. Turning it off mid-drag gives both back on that frame
// (gameLogic deployZoomStep / prepDeployCamera). Opening 敌方情报 while the piece is still held does not spend
// that frame: the zoom stays owed until the pen closes (deployZoomRemember). [ASSUMED] The player's own fold
// state comes back after. The fold flights take FOLD_CAMERA_MS (render/app/tune.js), not the generic camera flight.
// Equipment dropped on an operator whose two slots are used opens the equip-replace dialog (ui/equipReplace.js): the
// player picks the equipped item to destroy → g.equip {itemUid, targetUid, replaceUid}; 取消 sends nothing. 销毁 is only
// offered for loose items (equipped ones are locked, ui/facing.js itemDestroyable).
// Solo battles (ui/matchStatus.js pauseAvailable): the top bar's pause button / Space send g.pause {on}; m.public.paused
// shows the paused overlay (继续作战 / 放弃模拟) and freezes the HUD clocks. Boss rounds: the top bar shows the level's
// 120 s countdown and the red DOT overtime warning (m.public.overtimeAt).
// User playtest #3: the own LP drops live while the own battle's enemies enter the blue gate (item 2: the runner's
// state().leaks → ui/hud.js liveLp → top bar + own team row; teammates' rows from m.public players[].pendingLp; in 联防 a
// leaker's enemies still standing — runner state().uniteLeft / m.public players[].uniteLeft, the ×N tag — user
// playtest #6 item 7); while the temp overflow row (临时整备区) holds pieces it is framed and labelled on the board
// (ui/underframe.js TempRowNotice) and 准备就绪 / Space say why they are refused (item 3).
// User playtest #4: the detail card shows live stats (item 7) — in battle the local sim's unit (battle/runner.js
// unitStats), in prep an own board unit's start-of-battle stats (g.unitStats → m.unitStats); 机变 cards take two taps
// (item 2, ui/choiceOverlay.js).
// Merges (user playtest #6 follow-up, PRTS 卫戍协议/帮助 "若消耗已部署至作战区的干员，则发送至作战区对应位置"): a shop /
// reward card armed for a purchase that completes a merge lights, in gold, the board tile its elite will take (the
// deployed copy that deploys first, gameLogic.mergeTarget — none when no copy is deployed: the elite goes to the hand);
// the elite then appears there with the promotion cue (render/app.js setPrep → fx.promote).
// Round start (PR #416 by @Cromemadnd; the maintainer's confirmation from official play, 2026-10-13): in 回合开始 the own
// board's pieces replay their Start clip and landing sound one after another in deployment order, once per round and on
// the own board only (gameLogic roundStartReplay → render/app.js replayDeploys); a purchase and a move onto or across the
// board play it too ([ASSUMED], the PR author's account: render/app.js setPrep).
// The bond strip, its popup and a unit card's bond chips follow the player on screen (DESIGN §20.15, ui/watchBonds.js):
// a scouted / watched / auto-observed teammate's field → that teammate's bonds (m.public players[].bonds, tagged
// "👁 name"); 联防 / 最终攻势 → the player on the ‹ › half (全景: yours when you fight there, else the teammate picked
// with 前往查看 — `watchWho` — or the field's first player, never the viewer's own); in battle with the live layers of
// the battle on screen (battle/runner.js state().bondLayers). Picking a teammate on such a field (a 联防 leaker, an
// eliminated spectator) frames their half and keeps the ‹ › pill (with 返回战场); an open bond popup closes when the
// strip changes hands.
// Spectator seats (community report #26, a remake feature): a spectator has no m.private and plays like an ELIMINATED
// player — no shop, no ready, no emotes (▸ [ASSUMED] off), the server auto-observes the first field of every battle, a
// team row → 前往查看 any player; in 休整期 / 机变 / round start it is shown the first player's board by itself (once per
// phase). Its pill reads 观战中, never "你已被淘汰"; its exit only leaves the seat (ui/matchChrome.js ExitModal).

import { useCallback, useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { PHASE, GEO } from '../../../shared/constants.js';
import { html, Spinner, Icon, Button, confirmDialog, closeAllDialogs, useTicker } from '../ui/components.js';
import { useGameData, GIcon } from '../ui/gameComponents.js';
import { useFieldView } from '../ui/fieldHost.js';
import { commandTarget } from '../ui/commandTarget.js';
import { TopBar, liveLp, ownLeaks, uniteRemaining, tempInfo, tempReadyReason } from '../ui/hud.js';
import { BondStrip, BondPopup } from '../ui/bondStrip.js';
import { TeamPanel } from '../ui/teamPanel.js';
import { RoomDanmaku } from '../ui/roomDanmaku.js';
import { KickBar, KickVoteNotice } from '../ui/kickVote.js';
import { ShopBar } from '../ui/shopBar.js';
import { selectedBondTimers } from '../ui/bondTimers.js';
import { DetailPanel, resolveDetail } from '../ui/detailPanel.js';
import { RewardOverlay } from '../ui/rewardOverlay.js';
import { ChoiceOverlay, spMarks } from '../ui/choiceOverlay.js';
import { EnemyDrawer } from '../ui/enemyDrawer.js';
import { Ticker } from '../ui/ticker.js';
import { Communication } from '../ui/chat.js';
import { CombatHud, SpectatorArrow } from '../ui/combatHud.js';
import { CombatMetricsPanel } from '../ui/combatMetrics.js';
import { ConsoleModal } from '../ui/console.js';
import { SettingsModal, settingsStore, useSettings } from '../ui/settings.js';
import { ExitModal, AwayOverlay, awayStore } from '../ui/matchChrome.js';
import { actions, onRefreshBusy } from '../ui/gameActions.js';
import { FacingWheel, holdPiece, settleDrop, cancelDrop, setPieceDir, syncPieceDirs, showRange, useTileScreen } from '../ui/facingWheel.js';
import { Underframe, underframeRect, TempRowNotice } from '../ui/underframe.js';
import { StandInTags } from './game/standInTags.js';
import { needsFacing, facingIntent, previewGrid, pieceDir, underframeActions, retreatSlot, itemDestroyable } from '../ui/facing.js';
import { EquipReplaceDialog, replaceRequest, replaceIntent } from '../ui/equipReplace.js';
import { pauseAvailable, isPaused, frozenNow } from '../ui/matchStatus.js';
import { pieceTile } from '../render/drag.js';
import { FOLD_CAMERA_MS } from '../render/app/tune.js';
import {
  phaseMode, phaseBanner, isCombatPhase, showDeadPill, isBossPhase, placementContext, canPlace, boardTargets, dropIntent,
  battleOverSfx, uniteResultBox, battleResultBox, ownRoundLoss,
  snapHud, activeBubbles, shortcutFor, shortcutBlocked, prepShortcutsSuspended, closesOnFieldPress, phaseTotalSeconds, homeFieldId, ownFieldId, normalizeSp, normalizePersonalChoice, sortedPlayers, switcherLabel,
  terrainInfo, deviceInfo, deviceTipAt, noteDeviceUnits, deviceUnitsForEntry,
  countdownState, shopBlockReason, stageOverrides, effectiveStage, watchTarget, dropFailureReason,
  previewEnemyKey, prepCamera, prepCameraFor, deployFoldsShop, deployZoomStep, deployZoomRemember, prepDeployCamera, deployFieldOf, fieldTile, panelSide, panelSlots, bondPopupPlace, sortBonds, unitLoadout, deployedRecord,
  mergeProgress, mergeTarget, modeOffBonds, readyFundsPrompt, readyShopFold, ownerBandId, ownDiyRecord, ownStandIn, roundStartReplay,
} from '../ui/gameLogic.js';
import { toast } from '../ui/toasts.js';
import { BriefingScreen } from './briefing.js';
import { SoloOpeningScreen } from './soloOpening.js';
import { AllianceDiyScreen, AllianceReadySplash } from './allianceOpening.js';
import { battleAppearance } from '../ui/battleAppearance.js';
import { BandDraftScreen } from './bandDraft.js';
import { ProtocolBoot, bootArtReady, BOOT_LEAVE_MS } from '../ui/protocolBoot.js';
import { RoundPopup, PhasePopup, UrsusBanner, phasePopupOf, roundsToBoss } from '../ui/matchPopups.js';
import { FinalAssaultPlate, HiddenCorePlate, DownedPlate, EndPlate, endPlateOf, finalPlateRows, bossIconOf, END_PLATE_MS } from '../ui/matchPlates.js';
import { contentSet } from '../content.js';
import { DEFAULT_VERSION, shownVersion } from '../versions.js';
import { ResultScreen } from './settle.js';
import { DevConsole } from '../ui/devConsole.js';
import { TestConsole } from '../ui/testConsole.js';
import { net } from '../net.js';
import { store, useStore, shallowEqual, serverNow, isSpectating } from '../store.js';
import { battleRunner } from '../battle/runner.js';
import '../ui/pluginFrame.js';
import { isClientCombat, observeTarget, teammateProgress, isBossField, cameraLayers, layerCamera, loneHalf, sidesOf, resumedWatch, followedScout, returnField, spectatorNeighbors, nameOf } from '../battle/observe.js';
import { screenStrip, playerBonds, playerLayer, detailBondOwner, toggleBond, popupView } from '../ui/watchBonds.js';
import { data, getMode } from '../data.js';
import { audio, resultSpeaker, resultVoiceSlot } from '../audio.js';
import { useDocClass, FullscreenButton, reducedMotion } from '../ui/device.js';
import { useHudCornerLayout } from '../ui/hudCornerLayout.js';
// MatchEnded, PausedOverlay, the highlight styles and keepEarly live in ./game/*.js.
import { HUD_HZ_MS, MERGE_HL, SEL_RANGE, cx } from './game/marks.js';
import { keepEarly, audioEarly, fieldFrameKey, fieldMatchesPhase } from './game/early.js';
import { MatchEnded, PausedOverlay } from './game/overlays.js';
import { inspectRange } from './game/range.js';
import { t, tParts } from '../../../shared/i18n.js';

// 作战统计 follows settings `combatMetrics` (on by default since 2026-10-16). The runner does not import the store;
// this screen pushes the switch. Outside a browser battleRunner is null, so this is a no-op.
if (battleRunner) {
  const applyCombatMetrics = (s) => battleRunner.setCombatMetrics(s?.combatMetrics === true);
  applyCombatMetrics(settingsStore.get());
  settingsStore.subscribe(applyCombatMetrics);
}

/**
 * The pre-game's end inside the official BATTLE_CHECK (activity_table autoChessData.enterStepList: BATTLE_CHECK, 协议启动,
 * time 3 → data/config.json timers.battleCheck 3; the maintainer's decision of 2026-10-21): once the draft is over the
 * draft screen stays DRAFT_HOLD_MS on 已选定策略 / 策略选择完成 · 正在进入模拟…, then 协议启动！ shows at least
 * BOOT_MIN_MS — together the 3 s the server spends in BATTLE_CHECK, so 协议启动！ starts to leave as 回合开始 begins and
 * the round-1 plate plays inside 回合开始's 2 s. BOOT_MIN_MS is its own animation (ui/protocolBoot.js, css/screens/
 * protocol-boot.css: 正在连接… is in by 2.1 s) and a beat to read it. [ASSUMED] the split (PR #643 holds 1.6 s on the
 * draft and 3 s on 协议启动！, read off the footage, where the event's client presumably also loads the battle behind 协议启动！ —
 * 7:43–7:51 — which this client does not need; that overran the 3 s by ~2 s). The overrun left: 协议启动！'s 350 ms fade
 * (BOOT_LEAVE_MS) runs over the start of 回合开始, while the round-1 plate comes in under it.
 */
export const DRAFT_HOLD_MS = 700;
export const BOOT_MIN_MS = 2300;

/** Router for the in-match screens. */
/** 投票跳过后续全部联防 (0.3.1 capacity branch): a connected manual human opts in once per wave. */
function UniteSkipVoteBar({ pub, myId }) {
  const vote = pub?.unite?.skipVote;
  if (!vote || !vote.open || !Array.isArray(vote.eligible) || !vote.eligible.includes(myId)) return null;
  const voted = Array.isArray(vote.voters) && vote.voters.includes(myId);
  return html`<div class="unite-vote" role="status">
    <span class="unite-vote__text"><${Icon} name="hourglass" />${vote.passed ? t('本轮结束后跳过后续联防') : t('投票跳过后续全部联防')}</span>
    <span class="unite-vote__count num">${vote.voters?.length || 0}/${vote.needed}</span>
    <${Button} variant="secondary" size="sm" icon="check" disabled=${voted || vote.passed} onClick=${() => actions.uniteSkipVote(vote.id)}>
      ${voted || vote.passed ? t('已投票') : t('投票')}<//>
  </div>`;
}

export function GameScreen() {
  const pub = useStore((s) => s.match.public);
  const hasResult = useStore((s) => !!s.match.result);
  const ended = useStore((s) => !!s.room && !s.room.inMatch && !!s.match.public);
  const away = useStore((s) => s.away, Object.is, awayStore);
  const autoplay = useStore((s) => !!(Array.isArray(s.match.public?.players) && s.match.public.players.find((p) => p && p.playerId === s.me.playerId)?.autoplay));
  const myId = useStore((s) => s.me.playerId);
  const endKind = useStore((s) => endPlateOf(s.match.result));
  const gd = useGameData();
  const initialGoal = hasTerminalTheme();
  useEffect(() => {
    if (!initialGoal) return;
    preloadInitialGoalBanner();
    preloadInitialBanners();
  }, [initialGoal]);
  // 协议启动！ (BATTLE_CHECK, the event's boot screen — ui/protocolBoot.js) over the battlefield loading underneath; it
  // starts to leave as the first round starts and goes once its own animation played (BOOT_MIN_MS, then BOOT_LEAVE_MS)
  const bootKey = pub?.phase === PHASE.BATTLE_CHECK && !hasResult ? `${pub.phase}:${pub.round}` : null;
  const [boot, setBoot] = useState(() => (bootKey ? { key: bootKey, at: Date.now() } : null));
  useEffect(() => {
    if (!bootKey) return;
    setBoot((b) => (b && b.key === bootKey ? b : { key: bootKey, at: Date.now() }));
    audio.ursusVoice('start');
  }, [bootKey]);
  const hasOffers = !!pub?.offers?.length;
  const bootDone = !!boot && !bootKey;
  const [bootLeaving, setBootLeaving] = useState(false);
  useEffect(() => {
    if (!bootDone) return undefined;
    let out = 0;
    const id = setTimeout(() => {
      setBootLeaving(true);
      out = setTimeout(() => { setBoot(null); setBootLeaving(false); }, BOOT_LEAVE_MS);
    }, Math.max(0, (boot.at || 0) + BOOT_MIN_MS - Date.now()));
    return () => { clearTimeout(id); clearTimeout(out); };
  }, [bootDone]);
  // 进场 (PR #827; the maintainer's decision of 2026-10-21): the HUD waits hidden only while 协议启动！ is on screen and
  // comes in as soon as it starts to leave (ProtocolBoot `leaving`), so the first round's 回合开始 kettles and plate play
  // over a visible top bar. It waits for 协议启动！ alone, never for the plate, and once per boot (`hudCame`, its key).
  const bootShown = !!boot && !hasOffers && !bootLeaving;
  const hudCame = useRef(null);
  const [hudIn, setHudIn] = useState(() => (bootShown && !reducedMotion() ? 'wait' : null)); // null | 'wait' | 'enter'
  useEffect(() => {
    if (bootShown) { if (!reducedMotion() && hudCame.current !== boot.key) setHudIn('wait'); return; }
    if (boot) hudCame.current = boot.key;
    setHudIn((s) => (s === 'wait' ? 'enter' : s));
  }, [bootShown]);
  useEffect(() => {
    if (hudIn !== 'enter') return undefined;
    const id = setTimeout(() => setHudIn(null), 1200);
    return () => clearTimeout(id);
  }, [hudIn]);
  // another official version (DESIGN §35.23): the page loads and checks its data set first — its failure is named here
  const version = useStore((s) => { const v = shownVersion(s); return v !== DEFAULT_VERSION ? v : null; });
  const versionState = useStore((c) => (c.kind === 'version' && c.version === version ? c.status : 'loading'), Object.is, contentSet);
  // the draft screen holds a moment after BAND_DRAFT (screens/game.js DRAFT_HOLD_MS): the merged fork shows the 已选定策略
  // screen only while the phase is still BAND_DRAFT (the boot screen takes over at BATTLE_CHECK)
  const held = false;
  // the match's end plate (ui/matchPlates.js EndPlate, the event's video 11:31–11:40): a match that ends while it is
  // played on screen keeps the field under 击败了全部领袖！/ 未能击破隐秘核心 / 模拟中断 for END_PLATE_MS before the
  // settlement screen; a reload into a finished match goes straight to the settlement
  const mode = pub ? phaseMode(pub.phase) : 'loading';
  const over = hasResult || mode === 'result';
  const sawPlay = useRef(false);
  if (!over && (mode === 'prep' || mode === 'combat' || mode === 'settle')) sawPlay.current = true;
  const [endStage, setEndStage] = useState(null);        // null | 'on' | 'leaving' | 'done'
  useEffect(() => {
    if (!over) { setEndStage(null); return undefined; }
    if (!sawPlay.current) return undefined;
    sawPlay.current = false;
    setEndStage('on');
    const a = setTimeout(() => setEndStage('leaving'), END_PLATE_MS - 320);
    const b = setTimeout(() => setEndStage('done'), END_PLATE_MS);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [over]);
  // (the render that first sees the end already holds the field: MatchScreen must not unmount for one frame)
  const endOn = over && (endStage === 'on' || endStage === 'leaving' || (endStage == null && sawPlay.current));
  if (!pub || !gd.ready) {
    return html`<div class="screen gload">
      <${Spinner} size="lg" label=${pub ? 'LOADING DATA' : 'ENTERING SIMULATION'} />
      <p class="t-lo">${versionState === 'failed' && version ? t('版本数据未能通过校验，请刷新页面重试') : pub ? t('正在载入模拟数据…') : t('正在进入模拟…')}</p>
    </div>`;
  }
  let body;
  if (over && !endOn) body = html`<${ResultScreen} />`;
  else if (pub.soloSetup && ['INFO_CHECK', 'BAND_DRAFT', 'DIY_DRAFT'].includes(pub.phase)) body = html`<${SoloOpeningScreen} />`;
  else if (pub.phase === PHASE.DIY_DRAFT) body = html`<${AllianceDiyScreen} />`;
  else if (mode === 'briefing') body = html`<${BriefingScreen} />`;
  else if (mode === 'draft' || held) body = html`<${BandDraftScreen} held=${held} />`;
  else body = html`<${MatchScreen} hudIn=${hudIn} />`;
  return html`${body}
    ${mode === 'briefing' && !pub.soloSetup ? html`<${AllianceReadySplash} />` : null}
    ${endOn && endKind ? html`<${EndPlate} kind=${endKind} leaving=${endStage === 'leaving'}
      leaderIcon=${bossIconOf(gd, pub.bossId)} coreIcon=${bossIconOf(gd, pub.hiddenBossId)} />` : null}
    ${boot && !hasOffers && getUITheme() === 'ursus' ? html`<${UrsusBanner} key=${boot.key} kind="GoalBanner" goal=${t('消灭敌方领袖！')} />`
      : boot && !hasOffers && initialGoal ? html`<${InitialGoalBanner} key=${boot.key} goal=${t('消灭敌方领袖！')} />`
        : bootShown ? html`<${ProtocolBoot} key=${boot?.key} players=${sortedPlayers(pub)} myId=${myId} pub=${pub} leaving=${bootLeaving} />` : null}
    ${(away || autoplay) && !hasResult && mode !== 'result' && !ended ? html`<${AwayOverlay} />` : null}
    ${ended && !hasResult && mode !== 'result' ? html`<${MatchEnded} />` : null}`;
}

// ---- match screen ----------------------------------------------------------------------------------------

/** A card of a unit of the battle on screen: a unit's, or a crate's / turret's (a device card with its `unitId`, #228). */
const inBattleCard = (d) => d?.kind === 'unit' || (d?.kind === 'device' && d.device?.unitId != null);

function MatchScreen({ hudIn = null }) {
  useDocClass('sp-in-match');
  const pub = useStore((s) => s.match.public);
  const priv = useStore((s) => s.match.private);
  const field = useStore((s) => s.match.field);
  const myId = useStore((s) => s.me.playerId);
  const conn = useStore((s) => s.connection, shallowEqual);
  const emotes = useStore((s) => s.emotes);
  const roomSolo = useStore((s) => s.room?.mode === 'solo');
  const spectator = useStore((s) => isSpectating(s.room, s.me.playerId));
  // The room opted into the developer console (room.console.enable): the running match authorizes the grants.
  const roomConsole = useStore((s) => !!s.room?.consoleEnabled);
  const settings = useSettings();
  const metricsSetting = settings.combatMetrics === true;
  // gameplay plugins (DESIGN §32.6): the HUD corner's MOD mark — re-rendered only when the room's content changes
  const modRoom = useStore((s) => (s.room?.content?.vanilla === false ? s.room : null), (a, b) => (a?.content ?? null) === (b?.content ?? null));
  // the room's spectator seats for the top bar's 观战席 capsule (ui/hud.js SpectatorPill; GitHub #120): room.state keeps coming
  // during the match, the list is replaced only when a seat changes — shallowEqual keeps an unrelated push from re-rendering
  const specFacts = useStore((s) => ({
    list: Array.isArray(s.room?.spectators) ? s.room.spectators : null,
    isHost: !!s.room && s.room.hostId === s.me.playerId,
  }), shallowEqual);
  const gd = useGameData();

  const hostRef = useRef(null);
  const barRef = useRef(null);
  const hudElRef = useRef(null);                         // .gm__hud (inside the safe-area insets: the panels' frame)
  useHudCornerLayout(hudElRef);
  const { view, kind: viewKind } = useFieldView(hostRef);

  const [watching, setWatching] = useState(null);        // fieldId the player chose to watch (null = home)
  const [watchWho, setWatchWho] = useState(null);        // { fieldId, playerId }: the teammate picked with 前往查看
  const watchRequests = useRef(null);
  const [drawer, setDrawer] = useState(null);            // 'enemies' | 'info' | null
  const [bondOpen, setBondOpen] = useState(null);        // { id, ownerId, from }: the bond popup and whose bond it shows
  const [detail, setDetail] = useState(null);            // detail target
  // every shop / reward card opened by a tap is a new tap — `tap` in the target: two cards of one operator (the pool
  // deals duplicates) carry the same chess id and no piece, and each must say its 选中干员 (detailPanel selectVoiceKey)
  const cardTap = useRef(0);
  // 收起状态跨对局记住 (2026-10-29): the bar's own 收起/展开 is stored (设置 shopFolded, tri-state; null = never chosen →
  // unfolded, the mode's own default). An earlier attempt to fold it automatically on wide-short phones was reverted — the
  // folded bar reads as a broken layout, and the board must not be bought with the shop.
  const shopFoldDefault = () => settingsStore.get().shopFolded === true;
  const [collapsed, setCollapsedState] = useState(shopFoldDefault);
  // the bar's own 收起/展开: remembered across matches and rounds
  const setCollapsed = (v) => { setCollapsedState(v); settingsStore.set({ shopFolded: !!v }); };
  // GitHub #501: a g.refresh is still waiting for its reply — the shop's 刷新 button dims while it is (gameActions.js
  // single-flights the intent; the R hotkey is dropped by the same guard)
  const [refreshBusy, setRefreshBusy] = useState(false);
  useEffect(() => onRefreshBusy(setRefreshBusy), []);
  const [rewardMin, setRewardMin] = useState(false);
  // 作战统计 (battle/metrics.js): a client-only local damage/healing panel — never uploaded to the server.
  // Off unless the setting is on. A gameplay-plugin room (modRoom: content.vanilla === false) is simulated in a
  // Worker, which has no damaged/heal data, so the button stays hidden. The hud.right ui-slot is not this gate.
  const [metricsOpen, setMetricsOpen] = useState(false);
  const showMetrics = metricsSetting && !modRoom && !spectator;
  useEffect(() => { if (!showMetrics) setMetricsOpen(false); }, [showMetrics]);
  const [emoteOpen, setEmoteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(false);  // developer console (only in a room that opted in)
  const [exitOpen, setExitOpen] = useState(false);
  const [drag, setDrag] = useState(null);                // { uid, kind, id } while dragging a piece
  const [facing, setFacing] = useState(null);            // direction step: { uid, piece, row, col, grid, name }
  const [sel, setSel] = useState(null);                  // tapped own piece: { uid }
  const [selBusy, setSelBusy] = useState(false);
  const pieceActionBusy = useRef(false);
  const buyPending = useRef(new Set());
  const [holdSeq, setHoldSeq] = useState(0);             // bumped when a held piece is released (re-apply the prep state)
  const [hud, setHud] = useState(null);
  const [banner, setBanner] = useState(null);            // a phase's popup (ui/matchPopups.js PhasePopup)
  const [roundPop, setRoundPop] = useState(null);        // the round-start plate (RoundPopup); phase popups wait for it
  const [resultBox, setResultBox] = useState(null);      // the round's result box (ResultDialog), shown at SETTLE
  // the boss plates (ui/matchPlates.js, the event's video 11:03 / 11:26): 最终攻势 — the survivors' LP merging, frozen at
  // the phase's start — and 隐秘核心已解锁 at the hidden round's start
  const [bossPlate, setBossPlate] = useState(null);      // { kind: 'final', rows, total, key } | { kind: 'core', key }
  const [downed, setDowned] = useState(false);           // 协议已失效 (video 10:55): the own LP ran out, the team plays on
  const [readyBusy, setReadyBusy] = useState(false);
  const [spBusy, setSpBusy] = useState(null);
  const [personalBusy, setPersonalBusy] = useState(null); // { choiceId, idx }: an older request cannot clear a newer pick
  const [foldedChoiceId, setFoldedChoiceId] = useState(null);
  const [layer, setLayer] = useState('ALL');             // 联防 / 最终攻势 camera: 'L' | 'ALL' | 'R'
  const [pen, setPen] = useState(false);                 // the camera shows the enemy preview pen (research 09 §2)
  const [camKind, setCamKind] = useState('prep');        // kind of the last camera request (data-camera)
  const [replace, setReplace] = useState(null);          // equip-replace dialog: { request, resolve }
  const [pauseBusy, setPauseBusy] = useState(false);
  const [armedCard, setArmedCard] = useState(null);     // the shop bar's armed card { kind, id } (merge tile cue)
  const cc = isClientCombat(pub);
  const battleState = useStore((s) => s.match.battle, shallowEqual); // local battle runner (client-side combat)

  const phase = pub?.phase;
  const mode = phaseMode(phase);
  const combat = isCombatPhase(phase);
  const solo = roomSolo || String(pub?.modeId || '').includes('single');
  const players = sortedPlayers(pub);
  const meP = players.find((p) => p.playerId === myId) || null;
  // a spectator seat watches like an eliminated player (it has no m.private and no row in m.public)
  const alive = spectator ? false : priv ? priv.alive !== false : meP?.alive !== false;
  const home = homeFieldId(pub, myId);
  const watchingOther = !!watching && watching !== home && watching !== ownFieldId(myId);
  // watching a teammate's prep board: the 本局信息 drawer shows THEIR 策略 in place of one's own (user playtest #2 item 2)
  const scoutPid = watchingOther && field?.prep && typeof field.fieldId === 'string' && field.fieldId.startsWith('n:') ? field.fieldId.slice(2) : null;
  const scoutBandId = scoutPid ? ownerBandId(pub, scoutPid) : null;
  const scoutBandOwner = scoutPid ? (players.find((p) => p.playerId === scoutPid)?.name || null) : null;
  const personalChoice = !spectator && alive ? normalizePersonalChoice(pub, priv, myId) : null;
  const hasPersonalChoice = !!personalChoice;
  const choiceFolded = hasPersonalChoice && foldedChoiceId === personalChoice.id;
  const editable = phase === PHASE.PREP && !!priv && alive && !priv.ready && !watchingOther && !hasPersonalChoice;
  const showShop = !!priv && alive && (phase === PHASE.PREP || phase === PHASE.SP_DRAFT || phase === PHASE.ROUND_START) && !watchingOther;
  const layersDisabled = phase === PHASE.UNITE || isBossPhase(phase);
  const sp = phase === PHASE.SP_DRAFT ? normalizeSp(pub?.sp, players, myId) : null;
  const sharedChoiceId = sp?.family === 'bounty' || sp?.family === 'supply' ? `shared:${sp.family}:${pub.round}` : null;
  const sharedChoiceFolded = sharedChoiceId !== null && foldedChoiceId === sharedChoiceId;
  const total = phaseTotalSeconds(pub, gd.config, myId);
  // solo pause: offered in the own battle; while m.public.paused every HUD clock stops at the pause moment
  const paused = isPaused(pub);
  const pauseSeenRef = useRef(null);
  if (!paused) pauseSeenRef.current = null;
  else if (pauseSeenRef.current == null) pauseSeenRef.current = serverNow();
  const frozenAt = paused ? frozenNow(pub, serverNow(), pauseSeenRef.current) : null;
  // live LP (user playtest #3 item 2): the own normal battle's counted leaks — the local runner's count (authoritative
  // or display replica) and the server's m.public players[].leaks, whichever is further (both only grow during a
  // round; a display replica stands still while the player watches a teammate's field, the server's count then moves
  // on) — cost min(lpCapPerRound, n) at settlement; shown at once until the settled m.private lands (ui/hud.js liveLp
  // keeps the base between renders); 联防 (user playtest #6 item 7): a leaker's enemies still standing on the 联防 field —
  // the local replica's count while it runs, else m.public players[].uniteLeft (ui/hud.js uniteRemaining) — replace it;
  // the teammates' rows take the same local counts (`uniteLocal`, ui/teamPanel.js rowLp)
  const lpBaseRef = useRef(null);
  const localLeaks = battleState && battleState.leaks ? battleState.leaks[ownFieldId(myId)] : undefined;
  const countedLeaks = ownLeaks(localLeaks, meP?.leaks ?? meP?.pendingLp);
  const uniteLocal = phase === PHASE.UNITE && battleState && battleState.uniteLeft ? battleState.uniteLeft : null;
  const leaker = phase === PHASE.UNITE && Array.isArray(pub?.unite?.leakers) && pub.unite.leakers.includes(myId);
  const localLeft = leaker && uniteLocal ? (uniteLocal[myId] ?? 0) : undefined;
  const liveLpNow = liveLp(lpBaseRef.current, {
    phase, round: pub?.round, lp: priv?.lp, statsLeaks: priv?.stats?.leaks, alive,
    leaks: countedLeaks, cap: gd.config?.lpCapPerRound,
    uniteLeft: leaker ? uniteRemaining(localLeft, meP?.uniteLeft) : null,
  });
  lpBaseRef.current = liveLpNow.base;
  // what this round's battle cost me, kept while it runs for the result box and the 战斗结束 sound at SETTLE (GitHub
  // #235, PR #112 by @Convey123): by then the settlement has landed (Match.flush sends m.private before the SETTLE
  // m.public) and the live count reads 0. A per-round MAXIMUM — leaks only grow within a round, and a frame that lands
  // after the settlement must not wipe a real count — and only for a player in the round (a spectator seat or an
  // eliminated player fights nothing and gets no box, ui/gameLogic/phases.js battleResultBox). `unite`: a 联防 ran.
  const roundLossRef = useRef(null);
  if (isCombatPhase(phase) && alive) {
    const prev = roundLossRef.current;
    const same = !!prev && prev.round === pub?.round;
    roundLossRef.current = {
      round: pub?.round,
      leaks: same ? Math.max(prev.leaks, countedLeaks) : countedLeaks,
      cap: gd.config?.lpCapPerRound,
      unite: phase === PHASE.UNITE || (same && prev.unite),
    };
  }

  // latest values for event handlers bound once
  const live = useRef({});
  // the field the own pieces are deployed on: the own board, or the player's half of the boss field in a boss round's
  // prep (user playtest #5 item 7: legality and the legal-tile highlights read THOSE tiles, like the server)
  const deployField = deployFieldOf(pub, myId);
  // the own pieces' records: a DIY slot the player filled is its 自选 operator (0.2.0, m.private.diy — position, range,
  // name; gameLogic/diy.js), every other chess its data record
  const ownChess = (id) => { const c = gd.chess(id); return ownDiyRecord(c, live.current.priv, { chess: data.get('chess'), backups: data.get('backups') }) || c; };
  // what the own pieces show (names and art of the facing wheel, the underframe, the equip-replace dialog): a chess the
  // player does not own is its stand-in (0.2.0 补位 — the owner's recall of the official mode, 2026-10-06); rules keep
  // ownChess (the composed record carries the chess's identity anyway)
  const ownShown = (id) => { const c = ownChess(id); return ownStandIn(c, live.current.priv, data.get('backups')) || c; };
  const placeCtx = useMemo(() => placementContext({
    priv, stage: gd.stage(pub?.stageId), editable, field: deployField,
    getChess: (id) => { const c = gd.chess(id); return ownDiyRecord(c, priv, { chess: data.get('chess'), backups: data.get('backups') }) || c; },
    getToken: gd.token, getItem: gd.item, getEffect: gd.effect, backups: gd.backups,
  }), [priv, pub?.stageId, editable, gd.ready, deployField]);
  live.current = { pub, priv, field, view, editable, hasPersonalChoice, placeCtx, watching, watchWho, watchingOther, home, myId, alive, spectator, detail, drawer, bondOpen, emoteOpen, settingsOpen, exitOpen, drag, facing, sel, selBusy, pen, collapsedNow: collapsed, localDone: false, canPause: false, paused };

  // ---- camera: every request goes through setCam, which remembers it for the pen's way back -----------------------
  // the own prep board: the normal board, or — in the prep of a boss round — the player's half of the boss field
  // (research 09 §1.2: the right-hand player's board mirrored; gameLogic prepCamera). The DOM fallback view keeps the
  // own board's layout there (every coordinate the UI handles is a board coordinate either way) and draws the tiles of
  // that half (ui/fallbackField.js: the legal fence tiles are floor, not the normal field's walls; user playtest #5 item 7).
  const prepCam = prepCamera(pub, myId);
  const prepCamKey = `${prepCam.kind}:${prepCam.opts.side}`;
  const prepCamSeen = useRef(prepCamKey);                // the prep camera last requested
  const camRef = useRef({ kind: 'prep', opts: { rect: { ...GEO.NORMAL_RECT }, side: 'L' } });
  // the previous frame applied the deploy zoom, so turning 设置「部署时收起商店」 off mid-drag can give it back.
  // It stays set when that release returns null only because the enemy pen is open (deployZoomRemember). [ASSUMED]
  const deployZoomedRef = useRef(false);
  const penRef = useRef({ on: false, collapsed: false });
  // shopFolded (the own prep board's folded-shop camera state) is derived with the prep-view flags below (showPrep).
  // 准备就绪 folds the shop bar, cancelling it unfolds the bar again (GitHub #138; gameLogic readyShopFold): the board is set,
  // the fight is what to look at — the board camera follows the fold like a hand-made one (the effect below). Inside the pen
  // the bar is folded for itself: the state it returns to is the one that changes.
  const readySeen = useRef(null);
  useEffect(() => {
    const cur = phase === PHASE.PREP && priv && alive && !watchingOther ? { round: pub?.round, ready: !!priv.ready } : null;
    const change = readyShopFold(readySeen.current, cur);
    readySeen.current = cur;
    if (!change) return;
    if (penRef.current.on) penRef.current.collapsed = change === 'fold';
    else setCollapsedState(change === 'fold');   // the ready-toggle's auto fold is not the player's 收起 choice
  }, [phase, pub?.round, priv?.ready, !!priv, alive, watchingOther]);
  const cancelFacingRef = useRef(() => {});
  const setCam = useCallback((kind, opts) => {
    // remembered without its flight time: the pen's way back (togglePen) repeats the framing, and a fold zoom's
    // FOLD_CAMERA_MS would replace the pen's own 0.25 s return (render/app.js PEN_CAMERA_MS)
    const { ms: _ms, instant: _instant, ...framing } = opts || {};
    camRef.current = { kind, opts: framing };
    setCamKind(kind);
    if (penRef.current.on) { penRef.current.on = false; setPen(false); setCollapsedState(penRef.current.collapsed); }
    view?.setCamera(kind, opts);
  }, [view]);
  // 休整期 only; never while a piece is being placed (the wheel sits on a tile of the board camera)
  const penAvail = phase === PHASE.PREP && !!view && viewKind !== 'loading';
  /** Pan to the enemy preview pen (on) or back to the camera in use before (off). */
  const togglePen = useCallback((on) => {
    const P = penRef.current;
    if (!view || on === P.on) return;
    if (on) {
      const L = live.current;
      if (L.pub?.phase !== PHASE.PREP) return;
      if (L.facing) return;
      P.on = true;
      P.collapsed = L.collapsedNow;
      setPen(true);
      setSel(null);
      setDrawer(null);                                   // the pen replaces the list
      setBondOpen(null);                                 // the bond strip hides: its popup must not float over the pen
      setDetail((d) => (d?.kind === 'enemy' ? d : null)); // a shop card / unit card belongs to the board view
      setCollapsedState(true);   // the pen folds the shop for itself (restored below), not the player's choice
      const { kind, opts } = camRef.current;
      const bossPrep = kind === 'bossPrep' || (kind === 'prep' && opts?.rect?.r1 <= GEO.BOSS_RECT.r1);
      view.setCamera(bossPrep ? 'bossPen' : 'pen', { side: opts?.side || 'L' });
      audio.sfx('click', { volume: 0.5 });
    } else {
      P.on = false;
      setPen(false);
      setCollapsedState(P.collapsed);
      const c = camRef.current;
      view.setCamera(c.kind, c.opts);
      audio.sfx('back', { volume: 0.5 });
    }
  }, [view]);
  const togglePenRef = useRef(togglePen);
  togglePenRef.current = togglePen;

  // the stage as the own board looks: terrain 机变 cards open / reclassify tiles and remove crates (stageOverrides)
  const baseStage = gd.ready ? gd.stage(pub?.stageId) : null;
  const overrides = stageOverrides(priv, gd.effect);
  const overridesKey = JSON.stringify(overrides);
  const ownStage = useMemo(() => effectiveStage(baseStage, overrides), [baseStage, overridesKey]);

  // ---- field view wiring ---------------------------------------------------------------------------------
  const lastFieldRef = useRef(null);
  const viewModeRef = useRef(null);
  const snapUnitsRef = useRef(new Map());
  const bondTimerSnapRef = useRef(null);
  // the shown battle's device units (crates / “双眼皮” turrets: UnitInfo by id) — the meta's `units` plus the 'spawn' events,
  // for the tap on a device (gameLogic.deviceTipAt); the renderer's pick skips devices, a tap on one lands in tileClick
  const deviceUnitsRef = useRef(new Map());
  const hudRef = useRef(null);
  // Frames can arrive before their field enters the renderer. Buffer by battle instance across rounds.
  const evBufRef = useRef(new Map());
  const snapBufRef = useRef(new Map());
  // a new m.field for the field already on screen (a resync, or the runner re-showing it after a hidden-tab backlog
  // overflowed): its frames are buffered like a new field's until the enter effect re-enters it — enterBattle resets
  // the view, so a 'spawn' or form fx pushed in between used to be lost (placeholder views, the old model)
  const reentryRef = useRef(null);

  // prep rendering (own board) vs battle rendering (m.field). The field object present when prep starts is stale
  // (last round's battle): combat only enters an m.field pushed after that (a new object), and every new m.field
  // push (watch switch, reconnect) re-enters the battle view.
  const showPrep = alive && (mode === 'prep' || mode === 'boot') && !watchingOther;
  // The rendered view may report only a battle unit id.
  const detailTarget = useMemo(() => {
    if (detail?.kind !== 'unit' || detail.unit) return detail;
    const u = (Array.isArray(field?.units) ? field.units : []).find((x) => x && x.id === detail.unitId);
    return u ? { ...detail, unit: u } : detail;
  }, [detail, field]);
  const resolved = useMemo(() => resolveDetail(detailTarget, placeCtx.pieces, { priv, backups: gd.backups }),
    [detailTarget, placeCtx, priv, gd.ready, gd.backups, data.locale()]);
  const operatorDetail = resolved?.type === 'chess';
  const inspection = operatorDetail || resolved?.type === 'item';
  const inspectedPrepUid = !pen && showPrep && operatorDetail && detail?.kind === 'piece' ? detail.uid : null;
  const focusOperatorOnInspect = settings.operatorFocusZoom !== false;
  const operatorFocusUid = focusOperatorOnInspect ? inspectedPrepUid : null;
  const operatorFocusId = focusOperatorOnInspect && !pen && operatorDetail && detail?.kind === 'unit' ? resolved.unitId : null;
  live.current.inspectedPrepUid = inspectedPrepUid;
  live.current.operatorFocusUid = operatorFocusUid;

  // public issue #602: while a piece is picked up on the own prep board — a deploy / equip / reposition drag, or the
  // direction wheel a legal drop opens — the official client folds the shop and zooms to the shop-collapsed prep
  // camera (the same framing as 收起, left_prepare_camera_param), then gives the player's own shop state back. It is
  // derived from the interaction state only: `collapsed` (the 收起/展开 state) is never set by it.
  // 设置「部署时收起商店」 (default on). Off: a pickup changes neither the shop fold nor the camera.
  // Only an explicit false disables it. [ASSUMED] the label 「部署时收起商店」.
  const deployFold = deployFoldsShop({
    ownPrep: !!view && viewModeRef.current === 'prep' && showPrep, editable, pen, drag: !!drag, facing: !!facing,
    enabled: settings.prepDeployFold !== false,
  });
  // the shop bar is shown folded (收起; the pen folds it for itself: the player's own state is the one it returns to) —
  // the own prep board then takes the official shop-collapsed camera (public issue #5, gameLogic prepCameraFor);
  // a deploy interaction folds it for the interaction's duration (public issue #602).
  const barCollapsed = collapsed || deployFold || operatorFocusUid != null;
  const shopFolded = showShop && (pen ? penRef.current.collapsed : barCollapsed);

  // own board (prep, or a battle field the player fights on) → the stage with the player's overrides; a teammate's
  // board → the plain stage (their overrides are not known here)
  const shownField = showPrep || !fieldMatchesPhase(field, pub) ? null : field;
  const shownMembers = shownField ? ((Array.isArray(pub?.fields) ? pub.fields : []).find((f) => f && f.fieldId === shownField.fieldId)?.players
    || (Array.isArray(shownField.players) ? shownField.players : null)) : null;
  const ownView = showPrep || (shownField ? (shownMembers ? shownMembers.includes(myId) : shownField.fieldId === ownFieldId(myId)) : !watchingOther);
  // every field is fought on the round's battlefield — 联防 too, its terrain, crates and water included (0.2.1, the
  // owner's decision of 2026-10-07; 0.2.0 drew the escaped levels' empty road there and restored the board on leaving)
  const fieldStage = shownField?.stageId ? gd.stage(shownField.stageId) : baseStage;
  const shownStage = useMemo(() => showPrep ? ownStage : ownView ? effectiveStage(fieldStage, overrides) : fieldStage,
    [showPrep, ownStage, ownView, fieldStage, overridesKey]);
  useEffect(() => {
    if (view && shownStage && (showPrep || shownField)) view.setStage(shownStage);
  }, [view, shownStage, showPrep, shownField?.kind]);
  // the stage behind the board ON SCREEN — the own one (机变 overrides applied) or, while watching a teammate, the plain
  // one — and how a tapped BOARD tile maps to it (GitHub issue #184: tileClick → gameLogic.terrainInfo). Everywhere but a
  // boss-prep board the two spaces are the same: a 最终攻势 / 隐秘核心 battle renders the stage's own rows (GEO.BOSS_RECT),
  // 联防 / normal rects are stage rows; the boss PREP draws the player's half (stage rows 2–5) as board rows 9–12
  // (render/prepfield.js toDisp), which is exactly gameLogic.fieldTile.
  live.current.terrainStage = stageForKind(shownStage,
    showPrep ? (deployField === 'bossL' || deployField === 'bossR' ? 'boss' : 'normal') : shownField?.kind);
  live.current.terrainTile = showPrep && (deployField === 'bossL' || deployField === 'bossR')
    ? (row, col) => fieldTile(deployField, row, col)
    : (row, col) => [row, col];
  // a battle on screen (not the prep board, not a scouted prep board): its crates and turrets are device UNITS, found by
  // unit; everything else answers by the stage's own device entries (gameLogic.deviceTipAt / deviceInfo, #228)
  live.current.deviceBattle = !!shownField && !shownField.prep;
  const staleFieldRef = useRef(null);
  const enteredFieldRef = useRef(null);
  const enteredViewRef = useRef(null);
  const pressSel = useRef(null);                         // the selected piece when the current field press began
  useEffect(() => {
    // Read before a view change clears the refs. A later refresh of this same field (g.watch / reshow replaces the
    // field object) must still know which battle the device units already noted belong to.
    const previousKey = fieldFrameKey(enteredFieldRef.current);
    const previousDevices = deviceUnitsRef.current;
    if (enteredViewRef.current !== view) {
      // A replacement engine has no field, even when the match's m.field object did not change. While it loads,
      // buffer frames instead of sending them to a null/destroyed view; its subscription below asks for fresh meta.
      enteredViewRef.current = view;
      setDrag(null);
      pressSel.current = null;
      enteredFieldRef.current = null;
      lastFieldRef.current = null;
      viewModeRef.current = null;
      reentryRef.current = null;
    }
    if (!view) return;
    if (showPrep) {
      if (viewModeRef.current !== 'prep') {
        audio.stopBondCue('battle');
        // the battle we just left (or whatever was stored before mount) must not be re-entered next combat;
        // an m.field that arrives during prep (the upcoming battle) is a new object and will be entered
        if (field && !field.prep && field.round == null) staleFieldRef.current = field;
        const pc = prepCameraFor(pub, myId, shopFolded);
        setCam(pc.kind, pc.opts);
        prepCamSeen.current = prepCamKey;
        viewModeRef.current = 'prep';
        lastFieldRef.current = null;
        enteredFieldRef.current = null;
        reentryRef.current = null;
        setHud(null);
      }
      if (priv) {
        view.setPrep(priv, { editable, canPlace: (uid, target) => canPlace(live.current.placeCtx, uid, target).ok });
        // stored facings (m.private board `dir`); the piece in the direction step shows the wheel's preview instead
        syncPieceDirs(view, priv, live.current.facing?.uid ?? null);
      }
      return;
    }
    const wanted = combat || mode === 'settle' || watchingOther;
    if (!wanted || !shownField || field === staleFieldRef.current || field === enteredFieldRef.current) return;
    if (watchingOther && !combat && field.fieldId !== watching) return; // an older push while switching
    const key = fieldFrameKey(field);
    if (previousKey && previousKey !== key) setDetail((d) => (inBattleCard(d) ? null : d));
    enteredFieldRef.current = field;
    lastFieldRef.current = field.fieldId;
    reentryRef.current = null;
    viewModeRef.current = 'battle';
    snapUnitsRef.current = new Map();
    bondTimerSnapRef.current = null;
    const early = evBufRef.current.get(key);
    evBufRef.current.delete(key);
    // Crates and turrets are absent from a start-of-battle meta and arrive once, as spawn events. Re-entering the
    // same field from a refresh that repeats that meta (the subscription below asks for one) must not drop them.
    const noted = noteDeviceUnits(new Map(), { units: field.units, events: early });
    deviceUnitsRef.current = deviceUnitsForEntry(previousDevices, noted, previousKey != null && previousKey === key);
    // The renderer clears its unit metadata on entry too. Restore known devices there as well as in the card lookup;
    // otherwise their next HP tuple becomes an unknown enemy whose pieceClick consumes the device's tileClick.
    const units = Array.isArray(field.units) ? [...field.units] : [];
    const ids = new Set(units.map((u) => u?.id));
    for (const [id, info] of deviceUnitsRef.current) if (!ids.has(id)) units.push(info);
    view.enterBattle({ ...field, units, stage: shownStage });
    const earlySnap = snapBufRef.current.get(key);
    snapBufRef.current.delete(key);
    // a scouted prep board frames like the own prep with the shop folded (the bench row included, app.js camRect);
    // 'prep' expands the rect's top to the hand row
    const kind = field.prep ? 'prep' : (field.kind === 'hidden' ? 'boss' : field.kind || 'normal');
    const sides = sidesOf(field, pub);
    // a scouted board of a boss round's prep (Match.prepFieldMeta: the boss-field rows, `side` = the scouted player's
    // half) is framed by the boss-field prep camera of that half — the leader standing at its spawn (item 55)
    const side = field.prep && (field.side === 'L' || field.side === 'R') ? field.side
      : sides[myId] || 'L';
    // local simulation (client-side combat) feeds a frame per animation frame: no network jitter buffer
    view.raw?.setLocalFeed?.({ on: !!field.local, speed: field.speed });
    const initialLayer = field.prep ? 'ALL' : loneHalf(field, pub) || 'ALL';
    setLayer(initialLayer);
    setCam(kind, field.prep ? { rect: field.rect, side, shop: false } : layerCamera(field, initialLayer, side));
    audio.setFieldUnits(field.units);
    if (early && early.length) {
      // replay state-bearing events only (a burst of stale hit sparks / damage numbers would look wrong)
      view.pushEvents(early);
      audio.handleBattleEvents(audioEarly(early));   // (the 'spawn' tuples only: the sound would replay every old death, deploy and cast)
    }
    if (!earlySnap && (field.prep || !combat) && Array.isArray(field.units)) {
      // prep scouting: no battle snapshots follow. A later m.field for this board (the teammate moved) re-enters
      // above and places the units again, including an empty board (GitHub #87).
      view.pushSnapshot({
        fieldId: field.fieldId, gt: 0,
        units: field.units.filter((u) => u && u.id != null).map((u) => [u.id, Number(u.x) || 0, Number(u.y) || 0, u.maxHp || 1, u.maxHp || 1, 0, 0, 0, 0]),
      });
    }
    if (earlySnap) {
      bondTimerSnapRef.current = earlySnap;
      view.pushSnapshot(earlySnap);
      if (Array.isArray(earlySnap.units)) {
        snapUnitsRef.current = new Map(earlySnap.units.filter(Array.isArray).map((t) => [t[0], t]));
      }
      hudRef.current = snapHud(earlySnap);
      setHud(hudRef.current);
    }
  }, [view, showPrep, priv, editable, field, shownField, shownStage, combat, mode, watchingOther, watching, holdSeq]);

  // A finished field has a cosmetic tail; a paused/stalled field retains its combat pose.
  useEffect(() => {
    if (!view || !shownField || field.prep || enteredFieldRef.current !== field) return;
    const pf = pub?.fields?.find((f) => f.fieldId === field.fieldId);
    const done = field.local ? battleState?.battleId === field.battleId && battleState.done : pf?.live === false;
    if (done || field.live === false) view.finishBattle?.();
  }, [view, shownField, battleState?.battleId, battleState?.done, pub?.fields]);

  // the round start (PR #416 by @Cromemadnd; the maintainer's confirmation from official play, 2026-10-13): the own board's
  // pieces replay their Start clip and landing sound one after another in deployment order — once per round, in 回合开始, on
  // the own board only (gameLogic roundStartReplay). After the wiring effect above, so the view already holds this state's
  // pieces; the round counts as replayed only once the view took the sequence (a view still loading or a board not built
  // yet is asked again on the next render of the phase), and a reconnect or a re-render of the round plays nothing more.
  const replayedRef = useRef(null);
  useEffect(() => {
    const plan = roundStartReplay({ phase, round: pub?.round, replayed: replayedRef.current, ownBoard: showPrep && alive && !spectator, board: priv?.board });
    if (plan && view && view.replayDeploys?.(plan.uids) > 0) replayedRef.current = plan.round;
  }, [view, phase, pub?.round, priv, showPrep, alive, spectator]);

  // battle frames straight from the socket (server-run combat, 20 Hz) or from the local simulation (client-side combat,
  // battle/runner.js, every animation frame) — never through the store. Frames go to the view as received: the game
  // time travels as `gt` and the render engine reads it (render/interp.js frameTime).
  useEffect(() => {
    let last = 0;
    let pending = null;
    const flush = () => { pending = null; last = performance.now(); setHud(hudRef.current); };
    const buffer = (map, key, value) => {
      map.delete(key);
      map.set(key, value);
      if (map.size > 8) map.delete(map.keys().next().value);
    };
    const onFieldMeta = (msg) => {
      const key = fieldFrameKey(msg);
      if (!key) return;
      buffer(evBufRef.current, key, []);
      snapBufRef.current.delete(key);
      if (key === fieldFrameKey(enteredFieldRef.current)) {
        reentryRef.current = key;
        bondTimerSnapRef.current = null;
      }
    };
    // the field the view shows now (null while a re-entry of it is pending: its frames are buffered)
    const shownKey = () => {
      const entered = enteredFieldRef.current;
      const key = fieldFrameKey(entered);
      return reentryRef.current !== key && fieldMatchesPhase(entered, store.get().match.public) ? key : null;
    };
    const onSnap = (snap) => {
      if (!snap || typeof snap !== 'object') return;
      const key = fieldFrameKey(snap);
      if (!key || shownKey() !== key) {
        if (key) buffer(snapBufRef.current, key, snap);
        return;
      }
      bondTimerSnapRef.current = snap;
      view?.pushSnapshot(snap);
      if (Array.isArray(snap.units)) {
        const mp = new Map();
        for (const t of snap.units) if (Array.isArray(t)) mp.set(t[0], t);
        snapUnitsRef.current = mp;
      }
      hudRef.current = snapHud(snap);
      const dt = performance.now() - last;
      if (dt >= HUD_HZ_MS) flush();
      else if (!pending) pending = setTimeout(flush, HUD_HZ_MS - dt);
    };
    const onEv = (msg) => {
      if (!msg || !Array.isArray(msg.ev)) return;
      const key = fieldFrameKey(msg);
      if (!key) return;
      if (shownKey() !== key) {
        const buf = evBufRef.current.get(key) || [];
        // only state-bearing tuples are replayed later (see the enter effect)
        for (const e of msg.ev) if (keepEarly(e)) buf.push(e);
        if (buf.length > 1500) buf.splice(0, buf.length - 1500);
        buffer(evBufRef.current, key, buf);
        return;
      }
      view?.pushEvents(msg);
      noteDeviceUnits(deviceUnitsRef.current, { events: msg.ev });
      audio.handleBattleEvents(msg.ev);
    };
    // 干员语音 (结算): the own battle's result just came in — the operator's line depends on how it went
    // (完美作战 ⇒ 3星结束行动, 绝境 / 终极 ⇒ 完成高难行动, 有漏怪 ⇒ 非3星结束行动, 一个没杀 ⇒ 行动失败)
    const onResult = (msg) => {
      try {
        if (!msg || !msg.result) return;
        const st = store.get();
        const pid = st.me?.playerId;
        const mine = (pid && msg.result.perPlayer && msg.result.perPlayer[pid]) || null;
        const diff = st.match?.public?.difficulty;
        // the speaker comes from THIS battle's own field (`mine.unitsEnd`), not from the field on screen: watching a
        // teammate used to make THEIR operator say the viewer's line (review on #73). unitsEnd names chess ids: the
        // record the own piece shows gives the operator whose voice bank speaks — a 补位 piece's stand-in (its own
        // voice, like its 选中 line) and a filled 自选 slot's operator (ownShown), else the chess record's charId
        const charId = resultSpeaker(mine, Math.random, (id) => ownShown(id)?.charId ?? null);
        if (!charId) return;
        audio.voice(charId, resultVoiceSlot({
          perfect: !!(mine?.perfect),
          leaked: Array.isArray(mine?.leaked) ? mine.leaked.length : 0,
          killed: mine?.killed ?? msg.result.killed,
          total: mine?.total ?? msg.result.total,
          hard: diff === 'HARD' || diff === 'ABYSS',
        }));
      } catch { /* ignore */ }
    };
    const offs = [net.on('m.field', onFieldMeta), net.on('b.snap', onSnap), net.on('b.ev', onEv)];
    if (battleRunner) offs.push(battleRunner.on('field', onFieldMeta), battleRunner.on('snap', onSnap), battleRunner.on('ev', onEv), battleRunner.on('result', onResult));
    // Metadata must include enemies/tokens spawned before this renderer existed, not only events buffered during
    // loading. Subscribe first so the reshow's metadata and snapshot take the ordinary buffered re-entry path.
    if (view && !showPrep) {
      if (field?.local || (!field && cc)) battleRunner?.reshow();
      else if (combat || watchingOther) {
        net.request('state.resync').catch(() => {});
      }
    }
    return () => { for (const off of offs) { try { off(); } catch { /* ignore */ } } clearTimeout(pending); };
  }, [view]);

  // the prep board moves while prep is shown (a boss round's prep begins, or a teammate left and the pairs changed):
  // the next camera of the own board (the direction wheel sits on a board tile — it closes first)
  useEffect(() => {
    if (prepCamSeen.current === prepCamKey) return;
    prepCamSeen.current = prepCamKey;
    if (!view || viewModeRef.current !== 'prep' || !showPrep) return;
    if (live.current.facing) cancelFacingRef.current();
    setSel(null);
    const pc = prepCameraFor(pub, myId, shopFolded);
    setCam(pc.kind, pc.opts);
  }, [view, prepCamKey, showPrep]);

  // the shop bar folded (收起) or unfolded on the own prep board (public issue #5: the board did not grow, while the
  // battle and scouting views had no bar to make room for): the official shop-collapsed camera or the shop camera
  // again, flown like any camera change. Never over the pen or a teammate's board or in battle; a hand-made fold is
  // deferred while a piece is dragged or its direction is chosen (the drop target and the wheel sit on tiles of the
  // camera in use) and this effect runs again when that ends (gameLogic foldCamera). Picking reads the camera of
  // every frame (render/pick.js). A deploy interaction is the opposite (public issue #602, gameLogic
  // deployFoldsShop) while 设置「部署时收起商店」 is on: it zooms to the shop-collapsed camera as soon as the piece is
  // picked up, for the drag and the wheel's whole duration, and restores the player's own shop state when it ends.
  // Turning the setting off mid-drag releases that zoom on this one frame even while the piece is still held
  // (deployZoomedRef); later frames of the same drag do not, so a hand-made 收起 still waits. Opening 敌方情报
  // during the held drag makes that release frame return null; the zoom stays owed until the pen closes
  // (deployZoomRemember). [ASSUMED] no official source settles that order.
  useEffect(() => {
    const step = deployZoomStep(deployZoomedRef.current, deployFold);
    const next = prepDeployCamera({
      pub, myId, deployFold, releaseDeploy: step.release, folded: shopFolded,
      ownPrep: !!view && viewModeRef.current === 'prep' && showPrep,
      pen, busy: !!drag || !!facing, current: camRef.current,
    });
    // a null release because the pen is open stays owed; a null only because the camera already
    // matches the player's fold spends it. [ASSUMED]
    deployZoomedRef.current = deployZoomRemember(step, { next, pen });
    // the fold zoom and the restore fly with the short FOLD_CAMERA_MS, not a generic camera flight
    if (next) setCam(next.kind, { ...next.opts, ms: FOLD_CAMERA_MS });
  }, [view, deployFold, shopFolded, showPrep, pen, !!drag, !!facing, prepCamKey]);

  useEffect(() => {
    view?.focusOperator?.(operatorFocusUid != null ? { uid: operatorFocusUid }
      : operatorFocusId != null ? { unitId: operatorFocusId } : null);
  }, [view, operatorFocusUid, operatorFocusId]);

  // 联防 / 最终攻势: the ‹ › pill moves the camera between the field's halves and 全景 (research 09 §3.1)
  function selectLayer(k) {
    if (!view || !field || !combat || (!field.local && !isBossField(field))) return;
    setLayer(k);
    setCam(field.kind === 'hidden' ? 'boss' : field.kind, layerCamera(field, k, sidesOf(field, pub)[myId] || 'L'));
  }

  // 前往查看 of a teammate on a two-half shared field (a 联防 leaker / an eliminated spectator tapping a helper or a pair
  // player): the camera goes to that player's half, so the ‹ › pill reads "👁 name" like the strip's tag (DESIGN §20.15;
  // official observing targets a player, research 09 §3.1). Once per pick and per field entered (entering resets 全景).
  const whoAppliedRef = useRef({ who: null, field: null });
  useEffect(() => {
    const who = watchWho;
    if (!view || !who || !field || field.fieldId !== who.fieldId || (!field.local && !isBossField(field)) || !combat) return;
    const A = whoAppliedRef.current;
    if (A.who === who && A.field === field) return;
    whoAppliedRef.current = { who, field };
    const k = playerLayer(field, pub, myId, who.playerId);
    if (k) selectLayer(k);
  }, [view, watchWho, field, phase]);

  // graceful degradation: without WebGL / the render engine the DOM view takes over — say so once per match
  const fallbackNotified = useRef(false);
  useEffect(() => {
    if (viewKind !== 'fallback' || fallbackNotified.current) return;
    let asked = null;
    try { asked = new URLSearchParams(globalThis.location?.search || '').get('render'); } catch { asked = null; }
    if (asked === 'fallback' || globalThis.__SP_RENDER__ === 'fallback') return;
    fallbackNotified.current = true;
    const message = view?.fallbackReason === 'runtime'
      ? t('战场画面暂时无法渲染，已切换为简化视图，可继续对局。')
      : t('渲染器暂时未能加载，已切换为简化视图（功能不受影响，可刷新重试）');
    toast(message, 'info', { ttl: 5000 });
  }, [viewKind, view]);

  // phase changes: banners, sounds, resets
  const phaseKey = `${phase}:${pub?.round}`;
  const prevPhase = useRef(null);
  const ursusRest = useRef(null);
  const resultSeq = useRef(0);                           // re-keys the result box (ResultDialog) at every SETTLE
  useEffect(() => {
    const prev = prevPhase.current;
    prevPhase.current = phase;
    if (prev === phase) return;
    const b = phaseBanner(phase, pub, { alive, spectator });
    // the event's in-match popups (ui/matchPopups.js): 联防 / 机变 / boss rounds get a plate with the banner's words;
    // BATTLE_CHECK has the full 协议启动！ screen of GameScreen, 回合开始 the round plate (below), and 休整期 / 作战开始
    // none — the top bar's capsule plays them (ui/hud.js capsuleFxKind)
    const theme = getUITheme();
    const ursus = theme === 'ursus';
    // 乌萨斯机变由选择界面的轮次提示负责，隐秘核心有独立的解锁提示。
    const closureTurn = theme === 'closure' && sp && !solo && sp.turnPid === myId && !sp.pickOf.has(myId);
    const pop = closureTurn || (ursus && (phase === PHASE.SP_DRAFT || phase === PHASE.HIDDEN_CORE)) ? null : phasePopupOf(phase, b);
    if (pop) setBanner({ ...pop, key: phaseKey });
    else if (ursus || closureTurn) setBanner(null);
    if (phase === PHASE.FINAL_ASSAULT) {
      faRoundRef.current = pub?.round ?? null;
      if (!ursus) setBossPlate({ kind: 'final', key: phaseKey, ...finalPlateRows(pub) });
    }
    if (phase === PHASE.ROUND_START) audio.sfx('roundStart');
    else if (phase === PHASE.PREP) {
      audio.sfx('rest', { volume: 0.7 });
      const settled = ursusRest.current;
      ursusRest.current = null;
      if (ursus && prev != null && alive && !spectator) {
        if (pub?.round === pub?.bossRound && pub?.bossRound != null) audio.ursusVoice('bossRound');
        else if (pub?.round === pub?.hiddenRound && pub?.hiddenRound != null) audio.ursusVoice('hiddenRound');
        else if (settled?.round + 1 === pub?.round) audio.ursusVoice(settled.event);
      }
    }
    else if (phase === PHASE.COMBAT) audio.sfx('battleStart');
    else if (phase === PHASE.UNITE) audio.sfx('defenceUnite');
    else if (phase === PHASE.FINAL_ASSAULT) audio.sfx(solo ? 'bossRoundSingle' : 'bossRoundTeam');
    else if (phase === PHASE.HIDDEN_CORE) audio.sfx('bossRoundSecret');
    else if (phase === PHASE.SP_DRAFT) audio.sfx('draft');
    else if (phase === PHASE.SETTLE) {
      // the official 战斗结束 sound and result box (GitHub #235, PR #112 by @Convey123; ui/gameLogic/phases.js): the LP this
      // round cost ME — after a 联防 the authority's own charge (m.public.uniteResult.losses: a leaker pays for the
      // survivors, not for its own battle's leaks), else the own battle's as kept while it ran (roundLossRef)
      const kept = roundLossRef.current;
      roundLossRef.current = null;
      const cost = kept && kept.round === pub?.round ? kept : null;
      const sfx = battleOverSfx(cost, pub?.uniteResult?.losses?.[myId]);
      if (sfx) {
        audio.sfx(sfx);
        if (ursus) ursusRest.current = { round: pub?.round, event: sfx === 'battleOverReduce' ? 'imperfect' : 'perfect' };
      }
      const box = uniteResultBox(pub?.uniteResult, myId) || battleResultBox(cost);
      resultSeq.current += 1;
      if (box) setResultBox({ ...box, loss: Number.isFinite(pub?.uniteResult?.losses?.[myId]) ? pub.uniteResult.losses[myId] : ownRoundLoss(cost) ?? 0, key: `result:${pub?.round}:${resultSeq.current}` });
    }
    // the server resets every watcher to its own field on phase changes — but an eliminated player / spectator seat
    // keeps the prep board it follows from 回合开始 through 机变 and 休整期 (Match._followScout re-points it only at the
    // round start): resetting here would fly the camera home and back at every prep phase (item 56)
    const keepScout = (phase === PHASE.SP_DRAFT || phase === PHASE.PREP) && (!alive || spectator)
      && typeof live.current.watching === 'string' && live.current.watching.startsWith('n:');
    watchRequests.current = null;
    if (!keepScout) {
      setWatching(null);
      setWatchWho(null);
    }
    // the pen is a 休整期 view: leaving prep returns the camera (the next setCam would, too)
    if (phase !== PHASE.PREP && penRef.current.on) togglePenRef.current(false);
    // a battle unit's panel (live HP of a unit of the fight that just ended) never outlives its battle
    if (!isCombatPhase(phase) && phase !== PHASE.SETTLE) setDetail((d) => (inBattleCard(d) ? null : d));
    if (isCombatPhase(phase)) {
      setDetail((d) => (d?.kind === 'piece' ? null : d));
      setCollapsedState(false); setDrag(null); view?.highlightTiles(null, null);
    }
    setSel(null);
    if (phase !== PHASE.PREP) setRewardMin(false);
    setSpBusy(null);
  }, [phaseKey]);

  // 回合开始: the round plate (RoundPopup: 回合 NN · 获得 +N, 剩余 N 回合 near the final assault) a beat after the capsule's
  // kettles (video 7:56); a phase change within that beat (a skipped round start) shows none
  // The round after a 最终攻势 can only be the hidden core's (server/match/match/prep.js): it opens with 隐秘核心已解锁
  // (video 11:26) in place of the round plate.
  const faRoundRef = useRef(null);
  useEffect(() => {
    if (phase !== PHASE.ROUND_START || !(pub?.round > 0)) return undefined;
    if (faRoundRef.current != null && pub.round > faRoundRef.current) {
      setBossPlate({ kind: 'core', key: `core:${pub.round}` });
      return undefined;
    }
    const id = setTimeout(() => setRoundPop({ round: pub.round, left: roundsToBoss(pub), key: `round:${pub.round}` }), 600);
    return () => clearTimeout(id);
  }, [phaseKey]);
  // 协议已失效: once, when the player goes out while the match goes on (the whole team out ends the match: the end plate)
  const aliveSeen = useRef(null);
  useEffect(() => {
    const prev = aliveSeen.current;
    aliveSeen.current = alive;
    if (alive) setDowned(false);
    else if (prev === true && !spectator) setDowned(true);
  }, [alive]);
  const matchOver = useStore((s) => !!s.match.result) || phase === PHASE.RESULT;
  // what the round start paid (the plate's 获得 +N): the funds this round's ROUND_START shows against the funds the phase
  // before it opened with — nothing is bought in SETTLE / BATTLE_CHECK, so that is the balance before the income, whichever
  // of m.public (the phase) and m.private (the funds) arrives first. null until both are known (a reload mid-round).
  const fundsRef = useRef({ key: null, open: null, base: null, round: null, now: null });
  {
    const f = fundsRef.current;
    const v = Number.isFinite(priv?.funds) ? priv.funds : null;
    if (f.key !== phaseKey) {
      if (phase === PHASE.ROUND_START) { f.round = pub?.round ?? null; f.base = f.open; f.now = null; }
      f.key = phaseKey;
      f.open = v;
    }
    if (phase === PHASE.ROUND_START && v != null) f.now = v;
  }
  const roundGain = (() => {
    const f = fundsRef.current;
    return roundPop && f.round === roundPop.round && f.base != null && f.now != null ? Math.max(0, f.now - f.base) : null;
  })();

  useEffect(() => {
    setPersonalBusy((b) => b?.choiceId === personalChoice?.id ? b : null);
    if (!personalChoice) return;
    setSel(null);
    setDetail(null);
    setArmedCard(null);
    setDrag(null);
    view?.highlightTiles(null, null);
    cancelFacingRef.current();
  }, [personalChoice?.id, view]);

  // a reload / reconnect while watching a teammate's battle after the own one (client-side combat): the server resends
  // the watched field, the fresh screen adopts it as watched once per battle — the observing pill, 返回战场 and the own
  // row work again, and the bond strip's "👁 name" matches the HUD (battle/observe.js resumedWatch)
  const seenBattleRef = useRef(null);
  useEffect(() => {
    const r = resumedWatch(battleState, { pub, myId, alive, watching, seen: seenBattleRef.current });
    seenBattleRef.current = r.seen;
    if (r.fieldId) setWatching(r.fieldId);
  }, [battleState?.battleId, battleState?.loading, !!pub]);

  // timer ticks (≤ 10 s) while the player still has something to do
  const cd = countdownState(pub?.deadline, serverNow(), total);
  useTicker(cd.remain != null && cd.remain <= 10 ? 1000 : 0);
  const lastTick = useRef(null);
  const ursusCountdownRound = useRef(null);
  useEffect(() => {
    if (cd.remain == null || cd.remain > 10 || cd.remain === lastTick.current) return;
    lastTick.current = cd.remain;
    const busyPrep = phase === PHASE.PREP && priv && !priv.ready && alive;
    const myPick = sp && (solo || sp.turnPid === myId) && !sp.pickOf.has(myId);
    if ((busyPrep || myPick) && cd.remain > 0) audio.sfx('timer', { volume: 0.6 });
    if (busyPrep && cd.remain > 0 && ursusCountdownRound.current !== pub?.round) {
      ursusCountdownRound.current = pub?.round;
      audio.ursusVoice('countdown');
    }
  });

  // your turn cue in the 机变 draft
  const spMine = !!sp && !solo && sp.turnPid === myId && !sp.pickOf.has(myId);
  useEffect(() => { if (spMine) audio.sfx('yourTurn'); }, [spMine]);

  // promotion (merge reward offered) and bond activation cues; a special refresh's offer (凯瑟琳 定向投放 …) plays the
  // shop's refresh sound instead of the promotion cue
  const offerCue = priv?.shop?.rewardOffer ? (priv.shop.rewardOffer.source === 'special' ? 'refresh' : 'merge') : null;
  useEffect(() => { if (offerCue) audio.sfx(offerCue); }, [offerCue]);
  const ursusShop = useRef(null);
  const shopLevel = priv?.shop?.level, shopFrozen = priv?.shop?.frozen, chessMerges = priv?.stats?.merges;
  useEffect(() => {
    const previous = ursusShop.current;
    ursusShop.current = { shopLevel, shopFrozen, chessMerges };
    if (!previous || getUITheme() !== 'ursus') return;
    if (shopLevel > previous.shopLevel) audio.ursusVoice('upgrade');
    if (chessMerges > previous.chessMerges) audio.ursusVoice('elite');
    if (shopFrozen && previous.shopFrozen === false) audio.ursusVoice('freeze');
  }, [shopLevel, shopFrozen, chessMerges]);
  // a shop / reward card armed for a purchase that completes a merge lights the tile its elite will take (the deployed
  // copy that deploys first — PRTS 卫戍协议/帮助 "若消耗已部署至作战区的干员，则发送至作战区对应位置", gameLogic.mergeTarget)
  const mergeAt = armedCard?.kind === 'chess' && editable && showPrep ? mergeTarget(priv, armedCard.id, gd.chess) : null;
  const mergeAtKey = mergeAt ? `${mergeAt.row},${mergeAt.col}` : '';
  useEffect(() => {
    if (!view) return;
    try { view.highlightTiles(mergeAt ? [[mergeAt.row, mergeAt.col]] : [], MERGE_HL); } catch { /* cosmetic */ }
  }, [view, mergeAtKey]);
  const activeBonds = (priv?.bonds || []).filter((b) => b && b.active).length;
  const prevActive = useRef(activeBonds);
  useEffect(() => {
    // a layer gain of the same update already started the cue (audio.bondCueRecent): keep it, don't restart it
    if (activeBonds > prevActive.current && phase === PHASE.PREP && !audio.bondCueRecent('prep')) audio.sfx('bondUp', { volume: 0.7, scope: 'prep' });
    prevActive.current = activeBonds;
  }, [activeBonds]);

  // Shared bubbles for emotes and chat (sound only for teammates' emotes).
  const bubbleMs = (gd.config?.timers?.chatBubble ?? 3) * 1000;
  const bubbles = activeBubbles(emotes, Date.now(), bubbleMs);
  useTicker(bubbles.size ? 500 : 0); // re-render only while a bubble is showing (to expire it)
  const lastEmote = useRef(emotes.length ? emotes[emotes.length - 1].seq : 0);
  useEffect(() => {
    const e = emotes[emotes.length - 1];
    if (e && e.seq > lastEmote.current) { lastEmote.current = e.seq; if (e.playerId !== myId && typeof e.text !== 'string') audio.sfx('emote', { volume: 0.6 }); }
  }, [emotes]);

  // ---- actions ----------------------------------------------------------------------------------------------
  const buy = useCallback(async (i) => {
    // Clicks and hotkeys share this guard while the same slot's purchase is awaiting a reply.
    if (buyPending.current.has(i)) return false;
    buyPending.current.add(i);
    try {
      const { priv, pub } = live.current;
      const slot = priv?.shop?.slots?.[i];
      let cue = null;
      if (getUITheme() === 'ursus' && slot?.kind === 'chess') {
        const getChess = id => data.lookup('chess', id);
        const copies = slot.id ? mergeProgress(priv, slot.id, getChess).copies : 0;
        // [ASSUMED] The activity table names high and low tiers without giving a cutoff.
        const tier = slot.tier ?? getChess(slot.id)?.tier;
        cue = copies > 0 ? 'sameOperator' : tier >= 4 ? 'buyHigh' : 'buyLow';
      }
      const bought = await actions.buy(i);
      if (bought && cue && live.current.pub?.round === pub?.round && live.current.pub?.phase === PHASE.PREP) audio.ursusVoice(cue);
      return bought;
    }
    finally { buyPending.current.delete(i); }
  }, []);
  const useCommand = useCallback(async target => {
    const L = live.current;
    const command = L.priv?.command;
    if (!command || L.watchingOther || L.spectator || L.pen) return false;
    const picked = command.mode === 'drag' ? commandTarget(L.view, command.target, target.clientX, target.clientY,
      [...(L.priv.board || []), ...(L.priv.hand || []), ...(L.priv.temp || [])]) : {};
    if (!picked) { toast(t('请选择有效的指令目标'), 'warn'); return false; }
    const ok = await actions.command({ bandId: command.bandId, revision: command.revision, round: command.round, ...picked });
    if (ok) L.view?.commandCue?.(picked, command.bandId);
    return ok;
  }, []);
  const removeSpectator = useCallback((playerId) => actions.removeSpectator(playerId), []);
  // 准备 with funds left asks first: the prep's end wipes them (community report #4; not 坎诺特, not at 0 funds, not
  // under AI 托管 — gameLogic.readyFundsPrompt). The button and Space both come here.
  const askingReady = useRef(false);
  const toggleReady = useCallback(async (r) => {
    const L = live.current;
    const me = Array.isArray(L.pub?.players) ? L.pub.players.find((p) => p && p.playerId === L.myId) : null;
    const ask = r ? readyFundsPrompt(L.priv, { keptBands: data.get('config')?.economy?.leftoverFundsKeptByBands, autoplay: !!me?.autoplay }) : null;
    if (ask) {
      if (askingReady.current) return;
      askingReady.current = true;
      const ok = await confirmDialog(ask);
      askingReady.current = false;
      const now = live.current;
      if (!ok || now.pub?.phase !== PHASE.PREP || now.priv?.ready) return;
    }
    setReadyBusy(true);
    await actions.ready(r);
    setReadyBusy(false);
  }, []);
  // the prep ended (timer) while the question was open: drop it — the funds are gone either way
  useEffect(() => { if (phase !== PHASE.PREP && askingReady.current) closeAllDialogs(); }, [phase]);

  /** 出售 (operators, underframe +N) / 销毁 (items and Arts, confirmed: they cannot be sold). */
  const sellPiece = useCallback(async (piece) => {
    if (!piece) return false;
    const closeIt = () => { setDetail((d) => (d?.kind === 'piece' && d.uid === piece.uid ? null : d)); setSel((x) => (x && x.uid === piece.uid ? null : x)); };
    if (piece.kind === 'item') {
      // an equipped item is locked (the server refuses g.destroy): replacing it is the equip-replace dialog's job
      if (!itemDestroyable(live.current.placeCtx, piece.uid)) { toast(t('已配发的装备无法销毁'), 'warn'); audio.sfx('error', { volume: 0.5 }); return false; }
      const it = data.lookup('items', piece.id);
      const ok = await confirmDialog({ title: t('销毁道具'), text: t('道具无法出售。确定要销毁「{name}」吗？', { name: it?.name || t('道具') }), okText: t('销毁'), danger: true });
      if (ok && await actions.destroy(piece.uid)) { closeIt(); return true; }
      return false;
    }
    if (await actions.sell(piece.uid)) { closeIt(); return true; }
    return false;
  }, []);

  // Show the selection immediately so repeated taps can advance while the server replies.
  const requestWatch = useCallback(async (fid, playerId = null, back = false) => {
    const L = live.current;
    const requests = watchRequests.current ??= {
      latest: 0, pending: 0, rejected: false, acknowledged: 0, fieldId: L.watching, who: L.watchWho,
    };
    const seq = ++requests.latest;
    requests.pending++;
    requests.rejected = false;
    const selected = back ? null : fid;
    const who = playerId ? { fieldId: fid, playerId } : null;
    setWatching(selected);
    setWatchWho(who);
    const ok = await actions.watch(fid, playerId);
    if (watchRequests.current !== requests) return ok;
    requests.pending--;
    if (ok && seq > requests.acknowledged) {
      requests.acknowledged = seq;
      requests.fieldId = selected;
      requests.who = who;
    }
    if (seq === requests.latest) requests.rejected = !ok;
    if (requests.rejected) {
      setWatching(requests.fieldId);
      setWatchWho(requests.who);
    }
    if (requests.pending === 0) watchRequests.current = null;
    return ok;
  }, []);

  /** Back to the own field (返回战场 / the own row). */
  const backHome = useCallback(() => {
    const L = live.current;
    const target = returnField(L.pub, L.myId, L);
    if (target) requestWatch(target, null, true);
    else if (L.alive && L.watchingOther && L.pub?.phase === PHASE.UNITE) {
      // A living leaker stops observing a specific helper and stays on the shared field.
      setWatching(null);
      setWatchWho(null);
    }
  }, [requestWatch]);

  const watchPlayer = useCallback((p) => {
    const L = live.current;
    if (p.playerId === L.myId) { backHome(); return; }
    if (isClientCombat(L.pub)) {
      const t = observeTarget(p, L.pub, L.myId, { ownDone: L.localDone });
      if (t.reason) { toast(t.reason, 'warn'); audio.sfx('error', { volume: 0.5 }); return; }
      if (t.fieldId) requestWatch(t.fieldId, p.playerId);
      return;
    }
    const t = watchTarget(p, L.pub, L.myId);
    if (t.reason) { toast(t.reason, 'warn'); audio.sfx('error', { volume: 0.5 }); return; }
    requestWatch(t.fieldId, p.playerId);
  }, [backHome, requestWatch]);

  const watchField = useCallback((fid) => { requestWatch(fid); }, [requestWatch]);

  // Adopt the prep board the server assigns after a phase reset or when the followed player leaves.
  useEffect(() => {
    if (mode !== 'prep' || !pub || alive) return;
    const current = watching ? players.find((p) => ownFieldId(p.playerId) === watching) : null;
    const stillIn = current && current.alive !== false && current.status !== 'left';
    const fid = followedScout({ field, watching: stillIn ? watching : null, alive, spectator, myId });
    if (!fid || fid === watching || !fieldMatchesPhase(field, pub)) return;
    if (!players.some((p) => ownFieldId(p.playerId) === fid && p.alive !== false && p.status !== 'left')) return;
    setWatching(fid);
    setWatchWho({ fieldId: fid, playerId: fid.slice(2) });
  }, [field, pub, watching, alive, spectator, mode, myId]);

  // ---- view events (drag & drop, clicks) ----------------------------------------------------------------------
  useEffect(() => {
    if (!view) return undefined;
    let moveOff = null;
    // the drop target is the tile under the pointer (render/drag.js; an item dropped on a unit's tile equips that unit —
    // user playtest #4 item 1); `tile` = the last target tile (tileHover), `released` = the pointer went up (not a cancel)
    const ptr = { released: false, tile: null };
    const lookups = { getChess: ownChess, getToken: gd.token, getItem: gd.item, chessRecord: (rec) => deployedRecord(rec, live.current.priv, ownChess, gd.backups) };
    const runIntent = async (intent) => {
      const L = live.current;
      if (intent.confirmReplace) {
        // both slots used: the player picks the equipped item to destroy (cancel ⇒ nothing is sent)
        const request = replaceRequest(L.placeCtx, intent, ownShown, gd.item);
        if (request) {
          const uid = await openReplaceRef.current(request);
          if (!Number.isInteger(uid)) { audio.sfx('back', { volume: 0.5 }); return; }
          const r = replaceIntent(intent, uid);
          const sentAt = performance.now();
          const ok = await actions.equip(r.fields.itemUid, r.fields.targetUid, r.fields.replaceUid);
          if (ok) settleDrop(view, r.fields.itemUid, sentAt); else cancelDrop(view, r.fields.itemUid, sentAt);
          return;
        }
      }
      const f = intent.fields;
      if (intent.t === 'g.move') {
        // the drop's hold ends with the answer (render/app.js settlePending / cancelPending): an ok keeps the piece on
        // its slot until its state lands, an error puts it back at once — a slow link then shows no bounce back to
        // where the piece came from while the answer is still on the wire
        const sentAt = performance.now();
        const ok = await actions.move(f.uid, f.to);
        if (ok) settleDrop(view, f.uid, sentAt); else cancelDrop(view, f.uid, sentAt);
      } else if (intent.t === 'g.equip') {
        // an item dropped on a unit's tile is a drop too (its own hold ends with the answer)
        const sentAt = performance.now();
        const ok = await actions.equip(f.itemUid, f.targetUid);
        if (ok) settleDrop(view, f.itemUid, sentAt); else cancelDrop(view, f.itemUid, sentAt);
      } else if (intent.t === 'g.art') await actions.art(f.itemUid, f.row, f.col);
    };
    const refuse = (reason) => {
      audio.sfx('error', { volume: 0.5 });
      if (reason) toast(reason, 'warn');
    };
    const endDrag = () => {
      moveOff?.(); moveOff = null;
      setDrag(null);
      view.highlightTiles(null, null);
    };
    /** Open the direction wheel for a legal board drop (the piece stays on the tile meanwhile). */
    const openFacing = (entry, t) => {
      const piece = entry.piece;
      const rec = piece.kind === 'item' ? gd.item(piece.id) : piece.kind === 'token' ? gd.token(piece.id) : ownShown(piece.id);
      holdPiece(view, piece.uid, { row: t.row, col: t.col });
      // the drop's hold hands over to the direction step's own (heldRef below): the piece is pinned on the tile either way
      cancelDrop(view, piece.uid);
      setSel(null);
      setFacing({ uid: piece.uid, piece, row: t.row, col: t.col, grid: previewGrid(lookups, piece), name: rec?.name || '' });
      audio.sfx('pick', { volume: 0.5 });
    };
    const offs = [
      view.on('pieceDragStart', (e) => {
        const L = live.current;
        const entry = L.placeCtx?.pieces.get(e?.uid);
        if (!entry || !L.editable) return;
        audio.sfx('pick', { volume: 0.6 });
        setSel(null);
        // a new placement: a piece's detail card (right-click / long-press) would sit beside the wheel showing another unit
        setDetail((d) => (d?.kind === 'piece' ? null : d));
        setDrag({ uid: entry.piece.uid, kind: entry.piece.kind, id: entry.piece.id, area: entry.area });
        const { legal } = boardTargets(L.placeCtx, entry.piece.uid);
        view.highlightTiles(null, null);
        view.highlightTiles(legal, 'legal');
        ptr.released = false; ptr.tile = null;
        // capture phase: marked before the drag controller (canvas listener) ends the drag
        const onUp = () => { ptr.released = true; };
        window.addEventListener('pointerup', onUp, { passive: true, capture: true });
        moveOff = () => window.removeEventListener('pointerup', onUp, { capture: true });
      }),
      view.on('tileHover', (t) => { ptr.tile = t && typeof t === 'object' ? t : null; }),
      view.on('pieceDrop', async (e) => {
        endDrag();
        const L = live.current;
        if (!e || !L.editable) return;
        const entry = L.placeCtx?.pieces.get(e.uid);
        if (!entry) return;
        const t = e.target || {};
        if (t.area === 'outside') return; // no drag-to-sell (research 09 §5): the piece goes back
        const res = canPlace(L.placeCtx, e.uid, t);
        if (needsFacing(L.placeCtx, e.uid, t, res)) { openFacing(entry, t); return; }
        const intent = dropIntent(L.placeCtx, e.uid, t);
        if (!intent) {
          // nothing was sent: the piece goes back at once instead of holding a slot no state will confirm
          cancelDrop(view, e.uid);
          if (res.code && res.code !== 'ALREADY') refuse(res.reason);
          return;
        }
        await runIntent(intent);
      }),
      view.on('pieceDragEnd', (e) => {
        // a cancelled drag (no pieceDrop) must not leave the highlights behind; a release on a tile that takes nothing
        // (the drag controller found no legal target there) says why
        const released = ptr.released;
        const tile = ptr.tile;
        endDrag();
        const L = live.current;
        if (!e || e.dropped || !released || !L.editable) return;
        const src = L.placeCtx?.pieces.get(e.uid);
        if (!src) return;
        const onOwnSlot = !!tile && ((src.area === 'board' && tile.area === 'board' && tile.row === src.row && tile.col === src.col)
          || (src.area !== 'board' && tile.area === src.area && (tile.idx ?? tile.col) === src.idx));
        if (onOwnSlot) return; // put back where it was
        const reason = dropFailureReason(L.placeCtx, e.uid, tile);
        if (reason) refuse(reason);
      }),
      view.on('pieceClick', (e) => {
        if (!e) return;
        audio.sfx('click', { volume: 0.4 });
        // an enemy of the preview pen (research 09 §2.2 "Intel": tap it for its detail card)
        const penKey = previewEnemyKey(e);
        if (penKey) { setDetail({ kind: 'enemy', id: penKey }); return; }
        if (e.unitId != null || e.unit) { setDetail({ kind: 'unit', unit: e.unit || null, unitId: e.unitId, uid: e.uid, prepMapChar: e.prepMapChar === true }); return; }
        if (!Number.isInteger(e.uid)) return;
        setDetail({ kind: 'piece', uid: e.uid });
        // a tap selects an own piece (underframe + range); right-click / long-press only opens its detail card. A tap on
        // the piece that was selected when the press started deselects it.
        const L = live.current;
        if (e.detail || e.button === 2 || !L.editable || L.facing) return;
        const wasSel = pressSel.current === e.uid;
        pressSel.current = null;
        setSel(wasSel ? null : { uid: e.uid });
        if (wasSel) setDetail((d) => (d?.kind === 'piece' && d.uid === e.uid ? null : d));
      }),
      // a tap on the ground itself: a stage device on the tile (阻隔工事 / “双眼皮” / 射击台 / 源石流发生装置: GitHub #228, PR
      // #229) explains itself first — the renderer's pick skips devices, so the tap lands here —, then a special terrain
      // tile (GitHub issue #184 「建议加入对于特殊地形的单击信息提示」) — 活性源石 / 沼泽 / 排气格栅 / 深水区 / 红蓝门 /
      // 传送, with the numbers of the stage behind the board. An ordinary tile (road / floor / wall) says nothing, so the
      // press keeps its other meanings (deselect, close).
      view.on('tileClick', (t) => {
        if (!t || !Number.isInteger(t.row) || !Number.isInteger(t.col)) return;
        const L = live.current;
        const [row, col] = L.terrainTile(t.row, t.col);
        const device = L.deviceBattle
          ? deviceTipAt(L.terrainStage, row, col, { units: [...deviceUnitsRef.current.values()], snap: snapUnitsRef.current })
          : deviceInfo(L.terrainStage, row, col);
        if (device) {
          audio.sfx('click', { volume: 0.4 });
          setSel(null);
          setDetail({ kind: 'device', device });
          return;
        }
        const info = terrainInfo(L.terrainStage, row, col);
        if (!info) return;
        audio.sfx('click', { volume: 0.4 });
        setSel(null);
        setDetail({ kind: 'terrain', terrain: info });
      }),
    ];
    return () => { moveOff?.(); for (const off of offs) { try { off?.(); } catch { /* ignore */ } } };
  }, [view]);

  // ---- equip-replace dialog (ui/equipReplace.js): one at a time; resolves the picked replaceUid or null (cancel) ----------
  const replaceRef = useRef(null);
  replaceRef.current = replace;
  const closeReplace = useCallback((uid) => {
    const cur = replaceRef.current;
    if (!cur) return;
    replaceRef.current = null;
    setReplace(null);
    try { cur.resolve(Number.isInteger(uid) ? uid : null); } catch { /* ignore */ }
  }, []);
  const openReplaceRef = useRef(null);
  openReplaceRef.current = (request) => new Promise((resolve) => {
    if (replaceRef.current) { try { replaceRef.current.resolve(null); } catch { /* ignore */ } }
    const next = { request, resolve };
    replaceRef.current = next;
    setSel(null);
    setReplace(next);
    audio.sfx('click', { volume: 0.5 });
  });
  // the dialog closes (nothing sent) when editing stops or its operator / item / equipped items changed meanwhile
  useEffect(() => {
    if (!replace) return;
    const r = replace.request;
    const target = placeCtx.pieces.get(r.targetUid)?.piece;
    const items = Array.isArray(target?.items) ? target.items : [];
    const still = editable && !!target && !!placeCtx.pieces.get(r.item.uid) && r.options.every((o) => items.some((x) => x && x.uid === o.uid));
    if (!still) closeReplace(null);
  }, [replace, placeCtx, editable]);
  useEffect(() => () => { const cur = replaceRef.current; replaceRef.current = null; try { cur?.resolve(null); } catch { /* ignore */ } }, []);

  // ---- solo pause (g.pause; m.public.paused) ---------------------------------------------------------------------------
  const togglePause = useCallback(async (on) => {
    setPauseBusy(true);
    await actions.pause(on);
    setPauseBusy(false);
  }, []);
  const togglePauseRef = useRef(togglePause);
  togglePauseRef.current = togglePause;

  // a press on the field deselects (a tap on a piece selects it again at release — see pieceClick)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const onDown = (e) => {
      const L = live.current;
      pressSel.current = L.sel ? L.sel.uid : null;
      if (L.sel) setSel(null);
      // A field press dismisses field and bond-member cards. Pressing a piece can open its card at release (pieceClick).
      // Keep the focus camera still from press to release when tapping another prep piece.
      if (L.operatorFocusUid != null && L.view?.pieceAtClientPoint?.(e.clientX, e.clientY) != null) return;
      setDetail((d) => (closesOnFieldPress(d) ? null : d));
    };
    host.addEventListener('pointerdown', onDown, true);
    return () => host.removeEventListener('pointerdown', onDown, true);
  }, []);

  // Close the bond popup on an outside press. Bond-strip discs and detail-card chips open/toggle
  // it themselves, so leave those interactions to openBond.
  useEffect(() => {
    const screen = hudElRef.current?.parentElement;
    if (!screen) return undefined;
    const onDown = (e) => {
      if (!live.current.bondOpen || e.target?.closest?.('.bpop, .bpop-nav, .bslot, .dbond')) return;
      setBondOpen(null);
    };
    screen.addEventListener('pointerdown', onDown, true);
    return () => screen.removeEventListener('pointerdown', onDown, true);
  }, []);

  // Shop and reward details also dismiss on a field press. Leave the field's own
  // selection and camera rules in charge when the detail came from the field.
  useEffect(() => {
    const screen = hudElRef.current?.parentElement;
    if (!screen) return undefined;
    const onDown = (e) => {
      const detail = live.current.detail;
      const target = e.target;
      if (!detail || target?.closest?.('.dpanel, .bpop, .dbond')) return;
      if (detail.tap == null && target?.closest?.('.gm__field, .bslot, .uframe, .shopbar-tab__btn, .croom__fold')) return;
      setDetail(null);
    };
    screen.addEventListener('pointerdown', onDown, true);
    return () => screen.removeEventListener('pointerdown', onDown, true);
  }, []);

  // The underframe belongs to the selected field piece. Keep it while using its actions, detail
  // card or bond popup: clearing selection on pointerdown can move the card before the click.
  // Field presses handle selection separately; other HUD content still dismisses it (#792).
  useEffect(() => {
    const screen = hudElRef.current?.parentElement;
    if (!screen) return undefined;
    const onDown = (e) => {
      if (!live.current.sel || e.target?.closest?.('.uframe, .gm__field, .dpanel, .bpop')) return;
      setSel(null);
    };
    screen.addEventListener('pointerdown', onDown, true);
    return () => screen.removeEventListener('pointerdown', onDown, true);
  }, []);

  // ---- direction step (research 09 §1.2) and the selected piece's underframe ------------------------------------
  const heldRef = useRef(new Map());                     // uid → { row, col, t } committed placements awaiting m.private
  const releaseHold = useCallback((uid) => {
    heldRef.current.delete(uid);
    holdPiece(view, uid, null);
    setHoldSeq((n) => n + 1);                           // re-apply the prep state: the piece settles where the server says
  }, [view]);
  const cancelFacing = useCallback(() => {
    const f = live.current.facing;
    if (!f) return;
    setFacing(null);
    if (f.piece.kind !== 'item') setPieceDir(view, f.uid, pieceDir(f.piece));
    releaseHold(f.uid);
    audio.sfx('back', { volume: 0.5 });
  }, [view, releaseHold]);
  cancelFacingRef.current = cancelFacing;
  const previewFacing = useCallback((dir) => {
    const f = live.current.facing;
    if (!f || f.piece.kind === 'item') return;
    setPieceDir(view, f.uid, dir || pieceDir(f.piece));
  }, [view]);
  const commitFacing = useCallback(async (dir) => {
    const f = live.current.facing;
    if (!f) return;
    setFacing(null);
    const intent = facingIntent(f.piece, { row: f.row, col: f.col }, dir);
    heldRef.current.set(f.uid, { row: f.row, col: f.col, t: Date.now() });
    const ok = intent.t === 'g.art'
      ? await actions.art(intent.fields.itemUid, intent.fields.row, intent.fields.col, intent.fields.dir)
      : await actions.move(intent.fields.uid, intent.fields.to, intent.fields.dir);
    if (!ok) {
      if (f.piece.kind !== 'item') setPieceDir(view, f.uid, pieceDir(f.piece));
      releaseHold(f.uid);
      return;
    }
    // accepted: the piece stays on the tile until m.private shows it there (or a short grace passes)
    setTimeout(() => { if (heldRef.current.has(f.uid)) releaseHold(f.uid); }, 1500);
  }, [view, releaseHold]);
  // m.private caught up with a committed placement → stop holding it; a summon stack of several copies (凯瑟琳's 2
  // devices, user playtest #6) stays in the hand and one copy — another piece — lands on the tile: release it too
  useEffect(() => {
    const splitLanded = (e, h) => e.piece.kind === 'token' && [...placeCtx.pieces.values()].some((x) => x.area === 'board' && x.piece.kind === 'token'
      && x.piece.id === e.piece.id && x.piece.uid !== e.piece.uid && x.row === h.row && x.col === h.col);
    for (const [uid, h] of [...heldRef.current]) {
      const e = placeCtx.pieces.get(uid);
      if (!e || (e.area === 'board' && e.row === h.row && e.col === h.col) || (e.area !== 'board' && splitLanded(e, h))) releaseHold(uid);
    }
  }, [placeCtx]);
  // the wheel closes when editing stops (ready, phase end, observing) or its piece is gone (merged, sold)
  useEffect(() => {
    if (facing && (!editable || !placeCtx.pieces.get(facing.uid))) cancelFacing();
  }, [editable, placeCtx, facing]);
  // the selected piece: gone / not editable → deselect (its range tiles: the detail card's, cardRange below)
  const selEntry = sel ? placeCtx.pieces.get(sel.uid) || null : null;
  live.current.showPrep = showPrep;
  useEffect(() => { if (sel && (!selEntry || !editable || !showPrep)) setSel(null); }, [sel, selEntry, editable, showPrep]);
  // the selected piece's underframe on screen: the detail card docks on the side away from it (user playtest #2
  // item 8 — at some aspect ratios a bench unit's 出售 sat under the left card); the underframe is drawn above every
  // panel anyway (css z-index), this keeps it visible too
  const ufTile = selEntry && editable && showPrep ? pieceTile(selEntry) : null;
  const ufGeo = useTileScreen(view, ufTile ? ufTile.row : null, ufTile ? ufTile.col : null);
  // the gold tile of an armed merge card (mergeAt): the detail card the first tap opened docks away from it (QA 6b — at
  // 1920×1080 the left card covered half of a target tile in the leftmost legal column)
  const mergeGeo = useTileScreen(view, mergeAt ? mergeAt.row : null, mergeAt ? mergeAt.col : null);
  const retreatPiece = useCallback(async (uid) => {
    const L = live.current;
    if (pieceActionBusy.current || !underframeActions(L.placeCtx, uid)?.retreat) return;
    const to = uid != null ? retreatSlot(L.placeCtx, uid) : null;
    if (!to) { toast(t('整备区已满'), 'warn'); audio.sfx('error', { volume: 0.5 }); return; }
    pieceActionBusy.current = true;
    setSelBusy(true);
    try {
      if (await actions.move(uid, to)) {
        setSel((s) => s?.uid === uid ? null : s);
        setDetail((d) => (d?.kind === 'piece' && d.uid === uid ? null : d));
      }
    } finally {
      pieceActionBusy.current = false;
      setSelBusy(false);
    }
  }, []);
  const sellOwnPiece = useCallback(async (uid) => {
    const e = live.current.placeCtx.pieces.get(uid);
    if (!e || pieceActionBusy.current) return;
    pieceActionBusy.current = true;
    setSelBusy(true);
    try { await sellPiece(e.piece); }
    finally { pieceActionBusy.current = false; setSelBusy(false); }
  }, []);
  const retreatSel = useCallback(() => retreatPiece(live.current.sel?.uid), [retreatPiece]);
  const sellSel = useCallback(() => sellOwnPiece(live.current.sel?.uid), [sellOwnPiece]);

  useEffect(() => { if (detail && !resolved && detail.kind === 'piece') setDetail(null); }, [resolved]);
  const snapHp = (() => {
    const id = resolved?.unitId;
    const t = id != null ? snapUnitsRef.current.get(id) : null;
    return t ? { hp: t[3], max: t[4] } : null;
  })();
  // a crate's / turret's card closes with it: destroyed (HP gone, or its tuple left the snapshots once the die animation
  // is over — before the first snapshot of a battle nothing is judged)
  useEffect(() => {
    const id = detail?.kind === 'device' ? detail.device?.unitId : null;
    const snap = snapUnitsRef.current;
    if (id != null && snap.size > 0 && !(snap.get(id)?.[3] > 0)) setDetail(null);
  }, [hud, detail]);

  // ---- live stats of the detail card (user playtest #4 item 7) ------------------------------------------------------
  // battle: the local sim's unit (battle/runner.js unitStats — a getter the panel re-reads 4× a second; any unit of the
  // battle on screen: own, a teammate's, an enemy). Prep: an own board unit's stats at the start of its next battle,
  // asked from the server (g.unitStats → m.unitStats; only the newest request's answer counts) whenever m.private or the
  // phase changes while such a card is open — the last answer stays on show until the next one lands
  const [unitStats, setUnitStats] = useState(null);      // m.unitStats: { seq, round, units: Map<uid, entry> }
  const statsSeqRef = useRef(0);
  useEffect(() => net.on('m.unitStats', (msg) => {
    if (!msg || msg.seq !== statsSeqRef.current || !Array.isArray(msg.units)) return;
    setUnitStats({ seq: msg.seq, round: msg.round, units: new Map(msg.units.filter((u) => u && Number.isInteger(u.uid)).map((u) => [u.uid, u])) });
  }), []);
  const prepStatsUid = (phase === PHASE.PREP || phase === PHASE.SP_DRAFT || phase === PHASE.ROUND_START) && showPrep && alive
    && !!resolved?.piece && (resolved.type === 'chess' || resolved.type === 'token') && placeCtx.pieces.get(resolved.piece.uid)?.area === 'board'
    ? resolved.piece.uid : null;
  useEffect(() => {
    if (prepStatsUid == null) return undefined;
    const t = setTimeout(() => {
      statsSeqRef.current = (statsSeqRef.current % 1e9) + 1;
      try { Promise.resolve(net.request('g.unitStats', { seq: statsSeqRef.current })).catch(() => {}); } catch { /* offline */ }
    }, 120);
    return () => clearTimeout(t);
  }, [prepStatsUid, priv, phase]);
  const liveStats = (() => {
    if (prepStatsUid != null) {
      const e = unitStats && unitStats.round === pub?.round ? unitStats.units.get(prepStatsUid) : null;
      return e ? { ...e, src: 'prep' } : null;
    }
    // a battle unit's card, or an own board piece's card left open into the battle (its unit found by uid)
    const id = resolved?.unitId;
    const pieceUid = id == null && Number.isInteger(resolved?.piece?.uid) ? resolved.piece.uid : null;
    if ((id == null && pieceUid == null) || !cc || !battleRunner || !field?.local || showPrep) return null;
    const fid = field.fieldId;
    return () => {
      const uid = id ?? battleRunner.unitIdOf(pieceUid, myId, fid);
      const e = uid != null ? battleRunner.unitStats(uid, fid) : null;
      return e ? { ...e, src: 'battle' } : null;
    };
  })();

  // One snapshot path for local/Worker/server fields, spectators and reconnects; no wall-clock countdown.
  const bondTimers = settings.bondTimers && !showPrep && !field?.prep && field?.fieldId ? () => {
    const id = resolved?.unitId ?? (Number.isInteger(resolved?.piece?.uid)
      ? field.units?.find(u => u.uid === resolved.piece.uid && u.ownerId === myId)?.id : null);
    return selectedBondTimers(bondTimerSnapRef.current, field.fieldId, id);
  } : null;

  // ---- keyboard ---------------------------------------------------------------------------------------------
  useEffect(() => {
    // Q/X prefer the current selection; with none, hit-test the pointer again on keydown.
    let pointer = null;
    const trackPointer = (e) => {
      pointer = e.pointerType === 'touch' ? null : { x: e.clientX, y: e.clientY, buttons: e.buttons };
    };
    const clearPointer = () => { pointer = null; };
    const leaveWindow = (e) => { if (!e.relatedTarget) clearPointer(); };
    const onKey = async (e) => {
      let act = shortcutFor(e, settingsStore.get().keys); // the player's key map (Settings > Shortcuts)
      // 乌萨斯档案沿用官方对局键位：C 准备就绪（默认 web 键位是 Space，C 在未占用时作为别名）。
      if (!act && getUITheme() === 'ursus' && (e.code === 'KeyC' || e.key === 'c' || e.key === 'C')) act = 'ready';
      const L = live.current;
      // dialogs / the guide own the keyboard; behind the 本局信息 / 敌方情报 drawer only Esc (closing it) acts
      if (shortcutBlocked(act, { modal: !!document.querySelector('.modal, .guide, dialog:modal'), drawer: !!L.drawer })) return;
      // Spectating, eliminated, watching another board, or AI 托管: prep shortcuts do nothing. Esc still closes,
      // except a pending 教鞭 choice, whose overlay keeps Escape. Solo pause is below and does not run for these seats.
      const suspended = prepShortcutsSuspended({
        spectator: L.spectator,
        alive: L.alive,
        watchingOther: L.watchingOther,
        away: awayStore.get().away === true,
        autoplay: Array.isArray(L.pub?.players) && L.pub.players.some((p) => p && p.playerId === L.myId && p.autoplay),
      });
      if (suspended) {
        if (act === 'escape' && L.hasPersonalChoice) return;
        if (act !== 'escape') {
          if (L.pub?.phase === PHASE.PREP) e.preventDefault();
          return;
        }
      }
      if (L.hasPersonalChoice) {
        if (act !== 'escape') e.preventDefault();
        if (act === 'ready') {
          audio.sfx('error', { volume: 0.5 });
          toast(shopBlockReason('ready', { priv: L.priv, editable: true }), 'warn');
        }
        return; // ChoiceOverlay handles Escape without cancelling the server's pending choice.
      }
      if (act === 'escape') {
        if (L.emoteOpen) setEmoteOpen(false);
        else if (L.pen && !L.detail) togglePenRef.current(false);
        else if (L.bondOpen) setBondOpen(null);
        else if (L.detail) {
          setDetail(null);
          if (L.inspectedPrepUid != null) setSel(null);
        }
        else if (L.drawer) setDrawer(null);
        else if (getUITheme() === 'ursus' && !L.drag && !L.facing) setExitOpen(true);
        else return;
        e.preventDefault();
        return;
      }
      // the ready key (Space unless rebound) pauses / resumes a solo battle (Space: the official battle key)
      if (act === 'ready' && (L.canPause || L.paused)) {
        e.preventDefault();
        if (e.target instanceof HTMLElement && e.target.closest('button, [role="button"]')) e.target.blur();
        togglePauseRef.current(!L.paused);
        return;
      }
      if (L.pub?.phase !== PHASE.PREP || !L.priv) return;
      e.preventDefault(); // a focused HUD button must not also activate (Space, or any key bound) — see shortcutFor
      if (act === 'shopToggle') {
        if (!L.pen && !L.drag && !L.facing) {
          if (L.operatorFocusUid != null) { setDetail(null); setSel(null); setCollapsed(false); }
          else setCollapsed(!L.collapsedNow);
        }
        return;
      }
      if (act === 'ready' && e.target instanceof HTMLElement && e.target.closest('button, [role="button"]')) e.target.blur();
      if (act === 'ready') {
        const refused = !L.priv.ready ? shopBlockReason('ready', { priv: L.priv, editable: true }) : null;
        // the temp overflow row blocks it: say why (the button shows it too — user playtest #3 item 3)
        if (refused) { audio.sfx('error', { volume: 0.5 }); toast(tempReadyReason(L.priv) || refused, 'warn'); return; }
        toggleReady(!L.priv.ready);
        return;
      }
      if (!L.editable) return;
      if (act === 'buy') {
        if (L.drag || L.facing || !pointer || pointer.buttons) return;
        const card = document.elementFromPoint(pointer.x, pointer.y)?.closest('.scard[data-shop-slot]');
        if (!card || !barRef.current?.contains(card)) return;
        const idx = Number(card.dataset.shopSlot);
        if (!Number.isInteger(idx) || idx < 0) return;
        const reason = shopBlockReason('buy', { priv: L.priv, editable: L.editable, slot: L.priv.shop?.slots?.[idx] });
        if (reason) { toast(reason, 'warn'); audio.sfx('error', { volume: 0.5 }); return; }
        await buy(idx);
        return;
      }
      if (act === 'retreat' || act === 'sell') {
        if (!L.showPrep || L.drag || L.facing || L.selBusy || L.pen || pointer?.buttons) return;
        const uid = L.sel ? L.sel.uid : pointer ? L.view?.pieceAtClientPoint(pointer.x, pointer.y) : null;
        const target = Number.isInteger(uid) ? L.placeCtx.pieces.get(uid) : null;
        if (target?.piece.kind !== 'chess') return;
        const available = underframeActions(L.placeCtx, uid);
        if (act === 'retreat' && available?.retreat) await retreatPiece(uid);
        else if (act === 'sell' && available?.sell != null) await sellOwnPiece(uid);
        return;
      }
      const reason = shopBlockReason(act, { priv: L.priv, editable: L.editable });
      if (reason) { audio.sfx('error', { volume: 0.5 }); return; }
      if (act === 'refresh') actions.refresh();
      else if (act === 'freeze') actions.freeze();
      else if (act === 'levelUp') actions.levelUp();
    };
    for (const name of ['pointermove', 'pointerdown', 'pointerup']) window.addEventListener(name, trackPointer, true);
    window.addEventListener('pointerout', leaveWindow, true);
    window.addEventListener('blur', clearPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      for (const name of ['pointermove', 'pointerdown', 'pointerup']) window.removeEventListener(name, trackPointer, true);
      window.removeEventListener('pointerout', leaveWindow, true);
      window.removeEventListener('blur', clearPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // ---- render ---------------------------------------------------------------------------------------------------
  const readyCount = players.filter((p) => p.ready || p.status === 'ready').length;
  const aliveCount = players.filter((p) => p.alive !== false && p.status !== 'left').length;
  // the own battle is over: the server says so (status done) or — client-side combat — the local simulation just ended
  const localDone = cc && !!battleState && battleState.own && !battleState.watch && battleState.done && battleState.fieldId === ownFieldId(myId);
  // (client-side combat: only in 各自行动 — 联防 observers just watch the 联防 field, research 09 §3.1)
  const myDone = combat && (cc ? phase === PHASE.COMBAT && (meP?.status === 'done' || localDone) : meP?.status === 'done');
  live.current.localDone = localDone;
  // the solo pause button: only while the own battle still runs (the server refuses it afterwards)
  const canPause = pauseAvailable(pub, { solo, alive, done: meP?.status === 'done' || localDone });
  live.current.canPause = canPause;
  // Observing a teammate's battle and the 联防 / 最终攻势 camera halves (research 09 §3.1).
  const watchedFid = watchingOther ? watching : null;
  // the ‹ › pill: on the 联防 / 最终攻势 field on screen — also one watched with 前往查看 (a leaker, an eliminated spectator)
  const layers = combat && field && (isBossField(field) || (cc && field.local)) && (!watchingOther || field.fieldId === watching) ? cameraLayers(field, pub, myId) : [];
  const progress = cc && phase === PHASE.COMBAT ? teammateProgress(pub, myId) : null;
  // the bond strip follows the player on screen (DESIGN §20.15, ui/watchBonds.js): a teammate's board / battle (前往查看,
  // an eliminated player's auto-observed field) → their bonds; a 联防 / 最终攻势 field → the player on the ‹ › half (全景:
  // yours when you fight there, else the teammate picked with 前往查看 / the field's first player); in battle with the
  // live layers of the battle on screen (the runner's bondLayers)
  const settleMode = mode === 'settle';
  const strip = screenStrip({
    pub, priv, myId, combat, settle: settleMode, watchingOther, watching, home,
    battleFieldId: cc ? (battleState?.fieldId || null) : (combat || settleMode ? lastFieldRef.current : null),
    field, layers, layer, who: watchWho, bondLayers: battleState?.bondLayers || null,
  });
  const stripFid = strip.fieldId;
  const liveLayers = (combat || settleMode) && battleState?.bondLayers ? battleState.bondLayers : null;
  // the observing pill names the player whose bonds the strip shows (the same teammate as the strip's "👁 name" tag)
  const observingName = cc && combat && watchedFid ? (!strip.self && stripFid === watchedFid ? strip.name : (players.find((p) => p.fieldId === watchedFid || ownFieldId(p.playerId) === watchedFid)?.name || t('队友'))) : null;
  const watchedP = watchingOther ? (players.find((p) => p.playerId !== myId && (watching === ownFieldId(p.playerId) || (watching === p.fieldId && String(watching).startsWith('n:')))) || null) : null;
  const watchedName = watchingOther ? (watchedP?.name || players.find((p) => watching === p.fieldId)?.name || t('队友')) : null;
  const stripBonds = strip.bonds;
  // a popup opened from the strip closes when the strip changes hands (another teammate scouted / a ‹ › half / back to
  // the own bonds); one opened from a card's chip keeps its unit owner (it carries its own player either way)
  const stripOwnerRef = useRef(strip.ownerId);
  useEffect(() => {
    if (stripOwnerRef.current === strip.ownerId) return;
    stripOwnerRef.current = strip.ownerId;
    setBondOpen((b) => (b && b.from === 'strip' ? null : b));
  }, [strip.ownerId]);
  // the popup shows the player it was opened for (ui/watchBonds.js popupView): their entry + live layers, their name,
  // and as members your pieces or their operators on the field on screen — under client-side combat the battle's own
  // (the runner's field meta is taken before they deploy); a battle sends no bench (a prep scout does: ownerBoard)
  const popOps = cc && battleRunner && field?.local && bondOpen && bondOpen.ownerId !== myId ? battleRunner.ownerOps(bondOpen.ownerId, field.fieldId) : null;
  const bondPop = popupView({ open: bondOpen, pub, priv, myId, field, units: popOps, live: liveLayers });
  const openBond = (id, ownerId, from) => { setBondOpen((b) => toggleBond(b, id, ownerId, from)); audio.sfx('click', { volume: 0.4 }); };
  const watchingNow = combat ? (watching || field?.fieldId || home) : watching;
  const followedField = combat ? (watching || battleState?.fieldId || (field?.prep ? null : field?.fieldId))
    : mode !== 'settle' ? watching : null;
  const followedPlayer = watchWho?.fieldId === followedField ? watchWho.playerId
    : !strip.self && stripFid === followedField ? strip.ownerId : null;
  const neighbors = !alive ? spectatorNeighbors(pub, myId, followedField, followedPlayer) : null;
  const onPrev = neighbors ? () => requestWatch(neighbors.prev.fieldId, neighbors.prev.playerId) : null;
  const onNext = neighbors ? () => requestWatch(neighbors.next.fieldId, neighbors.next.playerId) : null;
  const canReturn = !!returnField(pub, myId, { alive, spectator, watching }) || (alive && watchingOther && phase === PHASE.UNITE);
  const followedName = followedPlayer ? nameOf(pub, followedPlayer)
    : followedField ? switcherLabel(pub, followedField, myId, true) : null;
  const shopOpen = showShop && !barCollapsed;
  const ufShown = !!(selEntry && editable && !facing && !drag && showPrep && ufGeo);
  // the temp overflow row holds pieces (user playtest #3 item 3): framed and labelled on the own prep board
  const temp = tempInfo(priv);
  const tempNotice = temp.count > 0 && !!view && viewKind !== 'loading' && showPrep && alive && !pen && !sp;
  // the ready button shows why it is refused under it (ui/hud.js ReadyToggle): the effects column moves down a line
  const readyWhy = phase === PHASE.PREP && alive && !priv?.ready && (hasPersonalChoice || temp.count > 0);
  // the frame the panels are laid out in: the HUD layer (client px; inside the safe-area insets of a notched phone),
  // and the root font size (1rem)
  const panelFrame = () => {
    let rem = 100;
    try { rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 100; } catch { /* default */ }
    let b = null;
    try { b = hudElRef.current?.getBoundingClientRect() || null; } catch { b = null; }
    const vp = b && b.width > 0 && b.height > 0 ? { left: b.left, top: b.top, width: b.width, height: b.height }
      : { left: 0, top: 0, width: globalThis.innerWidth || 1920, height: globalThis.innerHeight || 1080 };
    return { rem, vp };
  };
  const dSide = (() => {
    if (inspection) return 'left';
    if (ufShown) {
      const { rem, vp } = panelFrame();
      return panelSide(underframeRect(ufGeo, rem), panelSlots(vp, rem, { shopOpen }));
    }
    if (mergeGeo && resolved) {
      const { rem, vp } = panelFrame();
      const half = (mergeGeo.s > 0 ? mergeGeo.s : 64) * 1.05; // the tile diamond's box (underframeRect's)
      return panelSide({ left: mergeGeo.x - half, right: mergeGeo.x + half, top: mergeGeo.y - half, bottom: mergeGeo.y + half }, panelSlots(vp, rem, { shopOpen }));
    }
    return 'left';
  })();
  // Strip details open beneath the HUD. Keep side placement when an operator card is open.
  const bpPlace = (() => {
    if (!bondOpen) return 'left';
    if (bondOpen.from === 'strip' && !resolved) return 'center';
    const { rem, vp } = panelFrame();
    return bondPopupPlace(ufShown ? underframeRect(ufGeo, rem) : null, vp, rem, resolved ? dSide : null);
  })();
  const bondNavigation = bpPlace === 'center' && bondPop && bondPop.ownerId === strip.ownerId ? (() => {
    const entries = sortBonds(stripBonds, id => data.lookup('bonds', id));
    const index = entries.findIndex(entry => entry.bondId === bondPop.bondId);
    return index < 0 ? null : [
      ['prev', t('上一页'), entries[index - 1]],
      ['next', t('下一页'), entries[index + 1]],
    ];
  })() : null;
  // the player's own operators (and the shop / bond member cards) show the loadout's skill / module (DESIGN §16);
  // a teammate's unit (前往查看 in prep, 联防 / 最终攻势 fields, an observed battle) shows ITS owner's choice, carried by
  // the unit (UnitInfo skillIndex / moduleId: the sim's, or Match.prepFieldMeta's) — never the viewer's loadout
  const detailLoadout = (() => {
    if (!resolved || resolved.type !== 'chess') return null;
    if (detailTarget?.kind === 'unit') {
      const u = detailTarget.unit;
      const owner = u?.ownerId;
      if (resolved.piece || (owner != null && owner === myId)) return priv?.loadout ?? null;
      return unitLoadout(resolved.chess, u);
    }
    return priv?.loadout ?? null; // own pieces, shop / reward / bond-member cards
  })();
  const selectedSkill = selEntry?.area === 'board' && selEntry?.piece.kind === 'chess'
    ? deployedRecord(ownChess(selEntry.piece.id), priv, ownChess, gd.backups)?.skill : null;
  // the open detail card's unit draws its attack range on the field (screens/game/range.js inspectRange, GitHub PR #281):
  // an own board piece or read-only prepared map character in prep; in battle or on a scouted board an ally
  // operator / summon on the field — the range it fights with now (the live stats' `range` and `dir`, the snapshot's
  // tile) — never an enemy, a dead unit or a bench unit (UnitInfo `area` hand / temp); drag, the wheel and the pen
  // draw their own
  const cardRange = !drag && !facing && !pen ? inspectRange({
    target: detailTarget, detail: resolved, pieces: placeCtx.pieces, showPrep, field,
    snapshot: snapUnitsRef.current.get(resolved?.unitId),
    live: typeof liveStats === 'function' ? liveStats() : liveStats,
    loadout: detailLoadout, getChess: gd.chess, backups: gd.backups,
  }) : null;
  const cardRangeKey = cardRange ? JSON.stringify(cardRange) : '';
  useEffect(() => {
    if (!view) return undefined;
    showRange(view, cardRange?.grid, cardRange?.row, cardRange?.col, cardRange?.dir, SEL_RANGE);
    return () => showRange(view, null, 0, 0, null, SEL_RANGE);
  }, [view, cardRangeKey, showPrep, field]);
  // the card's bond chips — and the popup a chip opens: a battle / scouted unit's OWNER's bonds (yours, or that
  // teammate's — m.public + live layers), your own piece's yours, a popup member card the popup's player; shop / reward
  // cards read the strip's (ui/watchBonds.js detailBondOwner)
  const detailOwner = detailBondOwner(detailTarget, { pub, myId, stripOwnerId: strip.ownerId });
  const detailBonds = detailOwner === strip.ownerId ? strip.bonds : playerBonds({ pub, priv, myId, ownerId: detailOwner, live: liveLayers });
  // bonds this mode never activates (标准: 10 of 23, 奥术 among them) — shown 本局禁用 on cards, chips and the popup
  const offBonds = modeOffBonds(getMode(pub?.modeId), gd.config);

  const hudPanelOpen = !!resolved || (emoteOpen && !spectator && !shopOpen);
  return html`<div class=${cx('screen', 'gm', `gm--${mode}`, drag && 'is-dragging', barCollapsed && 'is-collapsed', inspection && 'has-inspection', ((sp && !sharedChoiceFolded) || (hasPersonalChoice && !choiceFolded)) && 'has-sp', pen && 'is-pen', readyWhy && 'has-readywhy')}
      data-camera=${pen ? 'pen' : camKind} style=${battleAppearance(gd.m)}>
    <div class="gm__field" ref=${hostRef} onContextMenu=${(e) => e.preventDefault()}></div>
    <${DevConsole} getCtx=${() => ({ room: store.get().room, pub, priv, players, myId, net })} />
    ${pub?.test === true ? html`<${TestConsole} />` : null}
    ${viewKind === 'loading' ? html`<div class="gm__loading"><${Spinner} label="LOADING FIELD" /></div>` : null}
    <div class="gm__vignette" aria-hidden="true"></div>
    ${tempNotice ? html`<${TempRowNotice} view=${view} count=${temp.count} items=${temp.items} label=${!drag && !facing}
      ready=${phase === PHASE.PREP && !!priv?.ready} />` : null}
    ${showPrep && view && viewKind !== 'loading' && priv && !pen ? html`<${StandInTags} view=${view} priv=${priv} getChess=${gd.chess} backups=${gd.backups} diyData=${{ chess: data.get('chess'), backups: data.get('backups') }} />` : null}

    <div class=${cx('gm__hud', hudIn && `is-${hudIn}`)} ref=${hudElRef}>
      <${TopBar} pub=${pub} priv=${priv} conn=${conn} hud=${hud} total=${total} drawer=${drawer}
        onExit=${() => setExitOpen(true)} onDrawer=${(t) => setDrawer((d) => (d ? null : t))} onReady=${toggleReady}
        readyBusy=${readyBusy} readyCount=${readyCount} playerCount=${solo ? 1 : aliveCount}
        pen=${pen} penAvail=${penAvail} onPen=${togglePen} config=${gd.config} frozenAt=${frozenAt}
        pause=${canPause || paused ? { show: canPause, paused, busy: pauseBusy, onToggle: () => togglePause(!paused) } : null}
        live=${liveLpNow} spectator=${spectator} onCommand=${useCommand}
        spectators=${specFacts.list} myId=${myId} isHost=${specFacts.isHost} onRemoveSpectator=${removeSpectator} room=${modRoom}
        uniteVote=${html`<${UniteSkipVoteBar} pub=${pub} myId=${myId} />`}
        utilities=${html`<button type="button" class="gm__gear gm__settings" aria-label=${t('设置')} title=${t('设置')} onClick=${() => setSettingsOpen(true)}><${GIcon} name="gear" /></button>
          <${FullscreenButton} class="gm__gear gm__fs" />`}
        held=${hudIn === 'wait'} />

      <div class="gm__bonds">
        <div id="match-bond-strip" class="gm__bond-list">
          <${BondStrip} bonds=${stripBonds} layersDisabled=${layersDisabled} openId=${bondPop && bondPop.ownerId === strip.ownerId ? bondPop.bondId : null}
            owner=${strip.name} onOpen=${(id) => openBond(id, strip.ownerId, 'strip')} />
        </div>
      </div>

      <${KickBar} pub=${pub} myId=${myId} />
      <${KickVoteNotice} pub=${pub} />
      <${RoomDanmaku} myId=${myId} class="rs-danmaku--match" />
      ${watchingOther && !combat ? html`<div class="gm__watching" role="status">
        ${onPrev ? html`<${SpectatorArrow} previous onClick=${onPrev} />` : null}
        <${GIcon} name="eye" /><span>${tParts('正在查看 {name} 的阵地（只读）', { name: html`<b>${watchedName}</b>` })}</span>
        ${onNext ? html`<${SpectatorArrow} onClick=${onNext} />` : null}
        ${canReturn ? html`<${Button} size="sm" variant="primary" icon="back" onClick=${backHome}>${t('返回自己')}<//>` : null}
      </div>` : null}

      ${showShop ? html`<${ShopBar} priv=${priv} editable=${editable} collapsed=${barCollapsed} refreshBusy=${refreshBusy} onCollapse=${(v) => {
        if (!v && operatorFocusUid != null) { setDetail(null); setSel(null); }
        setCollapsed(v);
      }}
        barRef=${barRef} offBonds=${offBonds}
        onBuy=${buy} onLevel=${() => actions.levelUp()} onRefresh=${() => actions.refresh()} onFreeze=${() => actions.freeze()}
        onDetail=${(id, kind, hint) => setDetail({ kind: kind === 'item' ? 'item' : 'chess', id, hint: hint || null, tap: ++cardTap.current })}
        onDetailClose=${() => setDetail((d) => (d?.kind === 'chess' || d?.kind === 'item' ? null : d))}
        onRefuse=${(reason) => { toast(reason, 'warn'); audio.sfx('error', { volume: 0.5 }); }}
        reward=${phase === PHASE.PREP && !rewardMin ? priv?.shop?.rewardOffer || null : null}
        onReward=${(i) => actions.reward(i)} onRewardLater=${() => setRewardMin(true)} onArm=${setArmedCard} />` : null}

      ${phase === PHASE.PREP && priv?.shop?.rewardOffer ? html`<${RewardOverlay} priv=${priv} minimized=${rewardMin || barCollapsed}
        onMinimize=${(m) => { setRewardMin(m); if (!m) setCollapsedState(false); }} />` : null}

      ${combat || mode === 'settle' ? html`<${CombatHud} pub=${pub} myId=${myId} watching=${watchingNow} hud=${hud} myDone=${!!myDone && alive}
        spectating=${!alive} spectator=${spectator} onWatch=${watchField}
        follow=${!alive ? { name: followedName, onPrev, onNext } : null}
        camera=${{ layers, layer, onLayer: selectLayer }}
        client=${cc ? { progress, observing: observingName ? { name: observingName } : null, onBack: canReturn ? backHome : null } : null} />` : null}

      ${showDeadPill(alive, phase) ? (spectator
        ? html`<div class="gm__dead gm__dead--spectator" role="status"><${GIcon} name="eye" />${t('观战中 · 点击左侧成员头像切换查看')}</div>`
        : html`<div class="gm__dead" role="status"><${Icon} name="close" />${t('你已被淘汰 · 可继续观战队友')}</div>`) : null}

      <${Ticker} />

      <div class="ui-slot gm__ui-slot" data-ui-slot="hud.right" aria-label=${t('界面插件')} dangerouslySetInnerHTML=${{ __html: '' }}></div>

      <div class="gm__corner">
        <${AiTakeoverPanel} />
        ${showMetrics && metricsOpen ? html`<${CombatMetricsPanel} myId=${myId} onClose=${() => setMetricsOpen(false)} />` : null}
        ${spectator ? null : html`<${Communication} open=${emoteOpen} onToggle=${setEmoteOpen} />`}
        ${showMetrics ? html`<button type="button" class="gm__gear gm__metrics" aria-label=${t('作战统计')} title=${t('作战统计')}
          aria-expanded=${metricsOpen} aria-controls="combat-metrics-panel"
          onKeyDown=${(e) => { if (e.key === ' ') e.stopPropagation(); }} onClick=${() => {
            setMetricsOpen(!metricsOpen);
            setEmoteOpen(false);
            setDetail(null);
            setSel(null);
            setBondOpen(null);
          }}><${Icon} name="signal" /></button>` : null}
        ${roomConsole && !spectator ? html`<button type="button" class="gm__gear gm__console" aria-label=${t('控制台')} title=${t('控制台')}
          onClick=${() => setConsoleOpen(true)}><${GIcon} name="console" /></button>` : null}
      </div>

      ${drawer ? html`<${EnemyDrawer} tab=${drawer} onTab=${setDrawer} pub=${pub} priv=${priv} onClose=${() => setDrawer(null)}
        bandId=${scoutBandId} bandOwner=${scoutBandOwner}
        onEnemy=${(k, n) => setDetail({ kind: 'enemy', id: k, count: n })} onChess=${(id) => setDetail({ kind: 'chess', id, foreign: true })} />` : null}

      ${bondPop ? html`<${BondPopup} bondId=${bondPop.bondId} entry=${bondPop.entry} priv=${bondPop.priv} banned=${pub?.bannedChess || []} owner=${bondPop.name}
        wide=${bpPlace === 'center'}
        off=${offBonds.has(bondPop.bondId)}
        place=${bpPlace} over=${!!resolved && bpPlace === dSide}
        onClose=${() => setBondOpen(null)} onMember=${(id, items, standInFor, diy) => setDetail({
          kind: 'chess', id, fromBond: true, owner: bondPop.ownerId, items: items || null, standInFor: standInFor || null, diy: diy || null,
        })} />` : null}
      ${bondNavigation?.map(([direction, label, entry]) => entry ? html`<button key=${direction} type="button"
        class=${`bpop-nav bpop-nav--${direction}`} aria-label=${label} onClick=${() => openBond(entry.bondId, bondPop.ownerId, 'strip')}></button>` : null)}

      ${resolved ? html`<${DetailPanel} detail=${resolved} inspection=${inspection} snapHp=${snapHp} onClose=${() => { setDetail(null); setSel(null); }}
        bonds=${detailBonds} offBonds=${offBonds} loadout=${detailLoadout} ops=${priv?.ops ?? null} side=${dSide} shopOpen=${shopOpen} live=${liveStats} bondTimers=${bondTimers} voice=${true}
        garrisonProgress=${detailOwner === myId ? priv : null}
        onBond=${(id) => openBond(id, detailOwner, 'detail')} />` : null}

      ${selEntry && editable && !facing && !drag && showPrep ? html`<${Underframe} key=${sel.uid} view=${view} uid=${sel.uid}
        row=${pieceTile(selEntry)?.row} col=${pieceTile(selEntry)?.col} actions=${underframeActions(placeCtx, sel.uid)} busy=${selBusy}
        skill=${selectedSkill}
        name=${(selEntry.piece.kind === 'item' ? gd.item(selEntry.piece.id) : selEntry.piece.kind === 'token' ? gd.token(selEntry.piece.id) : ownShown(selEntry.piece.id))?.name || ''}
        onRetreat=${retreatSel} onSell=${sellSel} onDestroy=${sellSel} />` : null}
    </div>

    <${TeamPanel} pub=${pub} myId=${myId} watching=${watchingNow} bubbles=${bubbles} onWatch=${watchPlayer} cap=${gd.config?.lpCapPerRound ?? 10} uniteLocal=${uniteLocal} liveLayers=${liveLayers}
      hudIn=${hudIn} underHud=${hudPanelOpen} hidden=${inspection} spMarks=${sp ? spMarks(sp, { solo }) : null}
      self=${Number.isFinite(priv?.lp) ? { lp: priv.lp, ...liveLpNow } : null}
      watchPlayerId=${!alive ? followedPlayer : null}
      observe=${cc ? { canObserve: (p) => observeTarget(p, pub, myId, { observing: canReturn, ownDone: localDone }), onBack: canReturn ? backHome : null } : null} />

    ${sp ? html`<${ChoiceOverlay} pub=${pub} sp=${sp} myId=${myId} solo=${solo} busyIdx=${spBusy} total=${total}
      collapsed=${sharedChoiceFolded} onToggle=${sharedChoiceId ? () => setFoldedChoiceId(sharedChoiceFolded ? null : sharedChoiceId) : undefined}
      onPick=${async (i) => { setSpBusy(i); await actions.choice(i); setSpBusy(null); }} />` : null}
    ${personalChoice ? html`<${ChoiceOverlay} key=${personalChoice.id} pub=${pub} sp=${personalChoice} myId=${myId} solo=${solo} personal=${true}
      busyIdx=${personalBusy?.choiceId === personalChoice.id ? personalBusy.idx : null} total=${total}
      collapsed=${choiceFolded} onToggle=${() => setFoldedChoiceId(choiceFolded ? null : personalChoice.id)}
      onPick=${async (i) => {
        const choiceId = personalChoice.id;
        setPersonalBusy({ choiceId, idx: i });
        await actions.choice(i, choiceId);
        setPersonalBusy((b) => b?.choiceId === choiceId ? null : b);
      }} />` : null}

    ${roundPop ? html`<${RoundPopup} key=${roundPop.key} round=${roundPop.round} gain=${roundGain} left=${roundPop.left}
      onDone=${() => setRoundPop(null)} />` : null}
    ${banner && !roundPop ? html`<${PhasePopup} key=${banner.key} tone=${banner.tone} kinds=${banner.kinds} title=${banner.title} sub=${banner.sub}
      micro=${banner.micro} chev=${banner.chev} duration=${banner.duration} onDone=${() => setBanner(null)} />` : null}

    ${resultBox ? html`<${ThemedResultDialog} key=${resultBox.key} title=${resultBox.title} sub=${resultBox.sub} micro=${resultBox.micro}
      tone=${resultBox.tone} loss=${resultBox.loss} duration=${resultBox.duration} onDone=${() => setResultBox(null)} />` : null}

    ${bossPlate?.kind === 'final' ? html`<${FinalAssaultPlate} key=${bossPlate.key} rows=${bossPlate.rows} total=${bossPlate.total}
      icon=${bossIconOf(gd, pub?.bossId)} bossId=${pub?.bossId} myId=${myId} onDone=${() => setBossPlate(null)} />` : null}
    ${bossPlate?.kind === 'core' ? html`<${HiddenCorePlate} key=${bossPlate.key} icon=${bossIconOf(gd, pub?.hiddenBossId)}
      onDone=${() => setBossPlate(null)} />` : null}
    ${downed && !resultBox && !matchOver ? html`<${DownedPlate} onWatch=${() => setDowned(false)}
      onSettle=${() => { setDowned(false); setExitOpen(true); }} />` : null}

    ${facing && view ? html`<${FacingWheel} key=${`${facing.uid}:${facing.row},${facing.col}`} view=${view} row=${facing.row} col=${facing.col}
      grid=${facing.grid} name=${facing.name} onPreview=${previewFacing} onCommit=${commitFacing} onCancel=${cancelFacing} />` : null}

    ${paused ? html`<${PausedOverlay} canResume=${solo} busy=${pauseBusy} onResume=${() => togglePause(false)} onExit=${() => setExitOpen(true)} />` : null}

    ${replace ? html`<${EquipReplaceDialog} request=${replace.request} getItem=${gd.item}
      onConfirm=${(uid) => closeReplace(uid)} onCancel=${() => closeReplace(null)} />` : null}

    <${SettingsModal} open=${settingsOpen} onClose=${() => setSettingsOpen(false)} />
    ${roomConsole && !spectator ? html`<${ConsoleModal} open=${consoleOpen} priv=${priv} onClose=${() => setConsoleOpen(false)} />` : null}
    <${ExitModal} open=${exitOpen} onClose=${() => setExitOpen(false)} solo=${solo} />
  </div>`;
}
