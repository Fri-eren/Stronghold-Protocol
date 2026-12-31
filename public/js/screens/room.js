import { useAccount, AccountTag } from '../ui/accounts.js';
import { useGameData, BandIcon } from '../ui/gameComponents.js';
import { TrophyBadge } from '../ui/trophies.js';
import { isOwnerName } from '../ui/ownerName.js';
import { enabled as federationEnabled, currentNode } from '../federation.js';
// Room screen (同盟等待室). 2026-10-13 (the owner's request: the event's room, video 5:22–6:29): tall seat cards side by
// side — a portrait per doctor (名片干员: the player's own pick — room.card, room.state seats[].card; one's own screen shows
// it at once, the others once the server takes room.card — else an operator chosen from the player id), 创建者, 已就绪 / 准备中
// / 失去信号, the name plate with the account avatar and #tag, the host's 移出; an empty seat is 邀请 (copies the
// alliance key) or, while searching, a waiting glyph. Top: leave, the time waited, latency, 统计 / 设置 / 玩法说明, the
// alliance key with 复制 / 链接. Bottom: 干员调配, the status line, the 精确搜寻 | difficulty | ⚙ pill (the host picks the
// difficulty in 选择模拟协议 over the room and keeps 人数上限 / AI 队友最后选择 / 无限火力 branch under ⚙),
// 开始搜寻 and 开始模拟 (host) or 准备就绪. 开始搜寻 runs the server's room queue (match.queue: same mode and
// difficulty) and keeps it running until stopped or full (the server ends a room's turn after 10 s without bots: the
// host's client queues again); everybody sees 搜寻中 (ui/matchFlow.js), then 搜寻成功 when the seats fill or a player
// arrives through match.found. 人数上限 only shows when shared/constants.js allows more than DEFAULT_SEATS.
// Motion (the event's, css tr-*): the room comes up from black card by card and fades out when left; a doctor turning
// 已就绪 flashes green; 选择模拟协议, ⚙, 搜寻中 and 搜寻成功 stay mounted while they fade out (ui/transitions.js).
//
// Start rule (server/lobby.js): room.start needs every *other* human connected and ready; the
// host's start counts as the host's ready. So 开始模拟 is enabled exactly then and sends room.start
// alone (no separate room.ready round trip that could leave the host "ready" after a failed start).
// Solo rooms show a single seat.
// Spectator seats (community report #26, a remake feature): a co-op room with spectators shows the 观战席 strip under
// the seats — names, offline marks, the host's ✕ (room.removeSpectator) — and a spectator's own view swaps the ready
// button for 观战中 and offers 入座 (room.join of the room) while a player seat is free.
// Plugins (DESIGN §32 P1a): the tag under the title — 「原版」 or 「插件 ×N」 — opens the 插件 panel (ui/pluginPanel.js:
// the host switches the room's plugins, everybody else reads them). With gameplay plugins (§32.6: a content set of its
// own — the tag reads 「非官方」 too) every seat shows whether its page has loaded and checked the room's content
// (seats[].content: 载入中 / 就绪 / 校验失败), 准备就绪 and 开始模拟 wait for it (the server refuses them before:
// CONTENT_NOT_READY), and a plugin mode the host chose shows beside the mode name in the top bar (the orange chip).
// 名片干员 (PR #643 split 6): a doctor's seat card shows an operator's portrait — the one the player picked (更换立绘 on
// one's own seat opens the picker: search, rarity, 默认; kept as a pref — ui/seatArt.js cardStore — and sent as
// room.card by ui/loadoutSync.js installCardSync, so the room sees it as seats[].card), else one of the 5★/6★ operators
// chosen by the player id (ui/seatArt.js), the same on every client. [ASSUMED] The pick made here and kept in this
// browser stands in for the event's account assistant (名片形象); [ASSUMED] the default by player id is a remake rule.
// Outfits (docs/SKINS.md; the maintainer's decision 4 of 2026-10-21): the portrait wears the player's outfit — one's own
// card this browser's choice at once, another doctor's the map that seat published (room.state seats[].skins) unless
// 「显示其他玩家的皮肤」 is off; an outfit this page's appearance plugins do not have draws the default art (ui/seatArt.js
// seatCardSkin). The picker is one's own picker, so its tiles wear one's own outfits too (like 干员调配's).
// Without the art pack the card keeps its avatar frame; a bot keeps its robot frame.
// Official versions (DESIGN §35.23, M1; versions.js): a room plays one version (room.state.version; absent = 第二期下半).
// Another version's name shows beside the mode in the top bar (ui/pluginTag.js VersionTag) and every page loads and checks
// its data like a gameplay plugin's content set (content.js) — the seat tags read 版本数据载入中 / 就绪 / 校验失败 and
// 准备就绪 / 开始模拟 wait for it (needsContent: gameplay plugins or another version; 非官方 stays the plugins' alone).
// The version pill beside the difficulty (and ⚙'s 版本 row in co-op) opens the version picker (ui/versionPicker.js): the
// host's pick proposes the switch (room.proposeVersion: a lone human's room switches at once; otherwise the seated humans
// vote — ui/versionVote.js, the strip between the 观战席 and the footer); everybody else reads it (由创建者发起). It is off
// during a vote, with gameplay plugins on (they play 第二期下半 only) and offline. A switch is told to everybody (a toast,
// never on entering a room), and a room whose version is not this browser's lobby choice says that leaving restores it.
// Texts go through t() (docs/I18N.md).

import { useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { DIFFICULTY_NAMES, difficultyLabel, DIFFICULTY_COLORS, MAX_SPECTATORS } from '../../../shared/constants.js';
// seat counts through the namespace: MAX_SEATS / DEFAULT_SEATS / ROOM_CAPACITIES are shared with the 20-seat server
import * as SEAT_CONST from '../../../shared/constants.js';
import { RANDOM_MODE, RANDOM_MODE_NAME, RANDOM_MODE_ENABLED } from '../../../shared/randomMode.js';
import {
  html, Button, Icon, MicroLabel, AvatarFrame, DifficultyIcon, Tooltip, confirmDialog, doctorNo, Spinner, Modal,
} from '../ui/components.js';
import { OnlinePill } from '../ui/online.js';
import { toast, toastError } from '../ui/toasts.js';
import { copyText } from '../ui/clipboard.js';
import { GuideButton } from '../ui/guide.js';
import { openStats } from './stats.js';
import { openFriends } from '../ui/friends.js';
import { NameCardLayer } from '../ui/namecards.js';
import { AnnouncementButton } from '../ui/announcement.js';
import { SettingsButton } from '../ui/settings.js';
import { DevConsole } from '../ui/devConsole.js';
import { LoadoutButton } from './loadout.js';
import { net } from '../net.js';
import { recoverImageError } from '../image.js';
import { assets as artAssets } from '../assets.js';
import { collectCharIds, collectSkinChoices, prefetchSpines, skinChoicesFor } from '../render/spinePrefetch.js';
import { skinFor } from '../ui/skins.js';
import { store, useStore, shallowEqual, emptyMatch, isSpectating, serverNow, loadPref, savePref } from '../store.js';
import { data, useData } from '../data.js';
import { chessAvatarUrl } from '../ui/assetUrls.js';
import { CARD_PREF, cardOperators, cardRarity, seatPortrait } from '../ui/seatArt.js';
import { C2S } from '../../../shared/protocol.js';
import { difficultyInfo, ProtoCard } from './lobby.js';
import { ProtocolScene } from '../ui/protocolScene.js';
import { SearchPanel, FoundPanel } from '../ui/matchFlow.js';
import { usePresence, useRise, afterLeave } from '../ui/transitions.js';
import { PluginTag, isModdedRoom } from '../ui/pluginTag.js';
import { hasScriptConsent, rememberScriptConsent } from '../content.js';
import { needsContent, roomVersion, versionLabel, soloTimedOf, soloTimeMsgid, DEFAULT_VERSION, serverDefaultVersion, offeredDifficulties, fallbackDifficulty } from '../versions.js';
import { VersionVote, versionVoteOf } from '../ui/versionVote.js';
import { VersionPicker } from '../ui/versionPicker.js';
import { RoomChat } from '../ui/roomChat.js';
import { RoomDanmaku } from '../ui/roomDanmaku.js';
import { t, tc } from '../../../shared/i18n.js';
import { openingArt } from './soloOpening.js';

const MAX_SEATS = Number(SEAT_CONST.MAX_SEATS) || 4;
const DEFAULT_SEATS = Number(SEAT_CONST.DEFAULT_SEATS) || MAX_SEATS;
const BASE_SEATS = Number(SEAT_CONST.BASE_SEATS) || 4;
const ROOM_CAPACITIES = Array.isArray(SEAT_CONST.ROOM_CAPACITIES) ? SEAT_CONST.ROOM_CAPACITIES : [DEFAULT_SEATS];

/**
 * The room's 统计 / 设置 / 公告 / 玩法说明 entries. Icon-only squares on every device, in a co-op room and in
 * a solo simulation alike (xinhai ba744327: the compact layer scales one shape, not two), so the component no
 * longer branches on the room kind — title / aria-label carry the name and the action is unchanged.
 */
export function RoomTools() {
  return html`<div class="room-topbar__tools">
    <${Button} variant="secondary" size="sm" square=${true} icon="chart" class="stats-entry room-tools" onClick=${openStats}
      title=${t('统计数据')} aria-label=${t('统计数据')} />
    <${SettingsButton} class="room-settings room-tools" variant="secondary" square=${true} label=${t('设置')} />
    <${AnnouncementButton} variant="secondary" square=${true} class="room-tools" />
    <${GuideButton} class="room-guide room-tools" variant="secondary" square=${true} label=${t('玩法说明')} />
  </div>`;
}

/**
 * Seats padded to the room's capacity (co-op 4, solo 1), each null or a seat record.
 * @param {any} room room.state payload
 * @returns {(null | {seat:number, playerId:any, name:string, isBot:boolean, ready:boolean, connected:boolean})[]}
 */
export function normalizeSeats(room) {
  const src = Array.isArray(room?.seats) ? room.seats : [];
  const cap = room?.mode === 'solo' ? 1 : Math.min(MAX_SEATS, Math.max(1, Number(room?.capacity) || src.length || DEFAULT_SEATS));
  const out = [];
  for (let i = 0; i < cap; i++) {
    const s = src[i];
    out.push(s && typeof s === 'object' ? { ...s, seat: Number.isInteger(s.seat) ? s.seat : i } : null);
  }
  return out;
}

/**
 * Derived room facts for the local player.
 * @param {any} room
 * @param {any} myId
 */
export function roomFacts(room, myId) {
  const seats = normalizeSeats(room);
  const occupied = seats.filter(Boolean);
  const humans = occupied.filter((s) => !s.isBot);
  const mine = occupied.find((s) => s.playerId === myId) || null;
  const isHost = room?.hostId != null && room.hostId === myId;
  const others = humans.filter((s) => s.playerId !== myId);
  // The host never readies: starting the match is the host's ready (server rule), so the count
  // treats the host as ready — "已就绪 0/1" next to "准许进入模拟" would contradict itself.
  const isReady = (s) => !!s.ready || s.playerId === room?.hostId;
  const readyHumans = humans.filter(isReady).length;
  const othersReady = others.every((s) => s.ready && s.connected !== false);
  // a room with gameplay plugins (DESIGN §32.6) or another official version (§35.23): every player's page has loaded and
  // checked its content (the host's too); `modded` (非官方) is the plugins' alone
  const modded = isModdedRoom(room);
  const loadsContent = needsContent(room);
  const contentReady = !loadsContent || humans.every((s) => s.content === 'ready');
  return {
    seats, occupied, humans, mine, isHost, readyHumans, isReady,
    emptySeats: seats.filter((s) => !s).length,
    // 0.3.0: a modded room also waits for every doctor's plugin content to load and pass its check.
    // 同盟匹配 (this fork: server/matchmakingRooms.js): a searching room freezes 开始模拟 and the room options, and
    // only the host of a ready, human-only, not-full alliance may opt into the queue.
    searching: !!room?.matchmaking,
    canStart: isHost && othersReady && !!mine && !room?.matchmaking && contentReady && (!room?.content?.trusted || humans.every(s => room.content.trusted.consent[s.seat])),
    canMatch: isHost && othersReady && !!mine && mine.connected !== false && !room?.matchmaking && !room?.inMatch &&
      room?.mode === 'coop' && occupied.length < seats.length && occupied.every((s) => !s.isBot),
    othersReady,
    modded,
    needsContent: loadsContent,
    // another official version (its seat tags and texts; a gameplay plugin room keeps the plugins' words)
    versionRoom: loadsContent && !modded,
    contentReady,
    myContent: loadsContent ? (mine?.content || 'loading') : 'ready',
    // spectator seats (never players: not in `humans`, never counted for ready / start)
    spectators: Array.isArray(room?.spectators) ? room.spectators.filter((s) => s && typeof s === 'object') : [],
    spectating: isSpectating(room, myId),
  };
}

/**
 * The co-op room option 「AI 队友最后选择」 (GitHub #338; room.setAiPicksLast, room.state.aiPicksLast): in the strategy and
 * 机变 drafts every human picks before the AI teammates. null in a solo room (no AI teammates); otherwise its state (off
 * when the server sends none) and whether this player may switch it — the host only, the others see it read-only.
 * @param {any} room room.state payload
 * @param {any} myId
 * @returns {{ on: boolean, editable: boolean } | null}
 */
export function aiLastOption(room, myId) {
  if (!room || room.mode === 'solo') return null;
  return { on: room.aiPicksLast === true, editable: room.hostId != null && room.hostId === myId };
}

/**
 * The co-op option 「允许观战者接替 AI」 (room.setAiTakeover; server/aiTakeover.js): the host opts in before the match;
 * only original-content default-version co-op rooms support it. Off when room.state omits the key.
 * @param {any} room room.state payload
 * @param {any} myId
 * @returns {{ on: boolean, editable: boolean } | null}
 */
export function aiTakeoverOption(room, myId) {
  if (!room || room.mode === 'solo' || roomVersion(room) !== DEFAULT_VERSION || room.content?.vanilla === false) return null;
  return { on: room.aiTakeoverEnabled === true, editable: room.hostId != null && room.hostId === myId && !room.inMatch };
}

/**
 * 「鸭爵重复生效」: a 4+ seat co-op room's host opt-in. Off (default) keeps one shared 鸭爵 draw; on, every 鸭爵
 * holder contributes its own swap, so four holders show four duck enemies.
 * @param {any} room room.state payload @param {any} myId
 * @returns {{ on: boolean, editable: boolean } | null}
 */
export function duckStackOption(room, myId) {
  if (!room || room.mode === 'solo' || (Number(room.capacity) || 0) < BASE_SEATS) return null;
  return { on: room.duckStack === true, editable: room.hostId != null && room.hostId === myId && !room.inMatch };
}

/**
 * Developer console (room.console.enable, server/match/match/intents.js consoleGrant): a private room may grant itself
 * in-match 干员 / 装备 / 盟约层数, quota-limited and broadcast to the team. A solo room's own seat may switch it; every
 * other room needs its host, and a matchmaking room can never use it.
 * @param {any} room room.state payload
 * @param {any} myId
 * @returns {{ on: boolean, editable: boolean }}
 */
export function consoleOption(room, myId) {
  if (!room) return { on: false, editable: false };
  const personal = room.mode === 'solo' && (room.seats || []).some((s) => s && !s.isBot && s.playerId === myId);
  return { on: room.consoleEnabled === true, editable: room.hostId != null ? (personal || room.hostId === myId) : personal };
}

/** Invite link for a room code (current page URL with ?room=CODE). */
export function inviteLink(code) {
  const loc = globalThis.location;
  const base = loc ? `${loc.origin}${loc.pathname}` : '';
  return `${base}?room=${encodeURIComponent(code)}${federationEnabled ? '&node='+currentNode() : ''}`;
}

/**
 * Copy text to the clipboard (async API with a textarea fallback for insecure contexts). Moved to ui/clipboard.js so
 * 干员调配 can use it without importing this screen (which imports loadout.js): re-exported here for existing callers.
 * @param {string} text
 * @returns {Promise<boolean>}
 */
export { copyText };

// 名片干员 portraits (the pick, else one chosen by the player id): ui/seatArt.js, shared with the strategy draft's rows
export { CARD_PREF, cardOperators, seatPortrait };
/** The server takes room.card (shared/protocol.js of the 10-seat package on): teammates then see one's pick. */
export const CARD_SYNC = !!C2S && Object.hasOwn(C2S, 'room.card');
// what else the server offers (its own shared/protocol.js): the hub's 开始搜寻 needed match.queue, which this server does
// not know. Its 私密房间 switch (room.setPrivate) is gone with the rest of the public room directory — see the lobby note.
const CAN_QUEUE = !!C2S && Object.hasOwn(C2S, 'match.queue');
// This fork's alliance queue (server/matchmakingRooms.js): the room itself becomes one queue entry through
// room.matchmaking, and the server hands the group a room. The hub's 开始搜寻 needed match.queue, which this
// server does not know — CAN_SEARCH is what its button reads instead.
const CAN_SEARCH = true;


/** 名片干员 picker: search, rarity, the operators' avatars; 默认 clears the pick. */
function CardPicker({ current, list, m, onPick, onClose }) {
  const [q, setQ] = useState('');
  const [star, setStar] = useState(0);
  const needle = q.trim().toLowerCase();
  const shown = list.filter((c) => (!star || c.rarity === star) && (!needle || String(c.name || '').toLowerCase().includes(needle)
    || String(c.appellation || '').toLowerCase().includes(needle)));
  return html`<${Modal} open=${true} title=${t('名片干员')} micro="SEAT CARD" onClose=${onClose} width="min(9.6rem, 94vw)" class="cardpick">
    <div class="cardpick__bar">
      <label class="cardpick__search"><${Icon} name="search" /><input type="search" value=${q} placeholder=${t('搜索干员')} onInput=${(e) => setQ(e.currentTarget.value)} /></label>
      <div class="cardpick__stars" role="radiogroup" aria-label=${t('稀有度')}>
        ${[[0, t('全部')], [6, '6★'], [5, '5★'], [4, '4★']].map(([v, label]) => html`<button key=${v} type="button" role="radio" aria-checked=${star === v ? 'true' : 'false'}
          class=${star === v ? 'is-on' : ''} onClick=${() => setStar(v)}>${label}</button>`)}
      </div>
    </div>
    <div class="cardpick__grid">
      <button type="button" class=${`cardpick__op cardpick__op--auto${!current ? ' is-on' : ''}`} onClick=${() => onPick('')} title=${t('按博士编号自动分配')}>
        <span class="cardpick__img"><${Icon} name="refresh" /></span><span class="cardpick__name">${t('默认')}</span></button>
      ${shown.map((c) => html`<button key=${c.charId} type="button" class=${`cardpick__op${current === c.charId ? ' is-on' : ''}`} onClick=${() => onPick(c.charId)} title=${c.name}>
        <span class="cardpick__img"><img crossorigin="anonymous" src=${chessAvatarUrl(m, c)} alt="" loading="lazy" draggable=${false}
              onError=${(event) => recoverImageError(event)} /></span>
        <span class="cardpick__name">${c.name}</span>${c.rarity ? html`<span class=${`cardpick__star r${c.rarity}`}>${c.rarity}★</span>` : null}</button>`)}
    </div>
    <p class="cardpick__note"><${Icon} name="info" />${CARD_SYNC ? t('选择后，同盟里的博士都会看到这张立绘') : t('目前只有你自己看得到；服务器下次更新后，同盟里的其他博士也能看到你的选择')}</p>
  <//>`;
}

/** AI 指定策略 (room.setBotBand): the strategy this AI seat takes in the strategy draft, or 自动选择. */
function BotBandChip({ seat, bands, editable, busy, onOpen }) {
  // 显示策略名（选择器里列的那个），不是 band_bldsk 这种 id：房间里看懂 id 的人不多
  const bandId = typeof seat.band === 'string' ? seat.band : null;
  const bandName = bandId ? (bands || []).find((b) => b.bandId === bandId)?.name || bandId : null;
  const body = html`${bandId ? html`<${BandIcon} bandId=${bandId} size="xs" /><span class="rseat__bandname">${bandName}</span>`
    : html`<${Icon} name="robot" /><span class="rseat__bandname">${t('自动选择')}</span>`}`;
  if (!editable || !onOpen) {
    return html`<span class=${`rseat__band${bandId ? ' is-set' : ''}`} title=${t('开局策略')}>${body}</span>`;
  }
  return html`<button type="button" class=${`rseat__band is-edit${bandId ? ' is-set' : ''}`} disabled=${!!busy}
    onClick=${onOpen} title=${t('指定该 AI 队友在开局时选择的策略')} aria-label=${t('指定 AI 策略')}>
    ${body}${busy ? html`<${Spinner} size="sm" />` : html`<${Icon} name="edit" />`}</button>`;
}

/**
 * AI 指定策略 (room.setBotBand): a grid of the strategies the room's draft offers — 自动选择 first, a strategy already
 * designated to another AI seat greyed out (one AI seat per strategy). The host only.
 */
function BotBandPicker({ open, seat, seats, bands, busy, onClose, onPick }) {
  if (!seat) return null;
  const others = new Map();
  for (const x of seats || []) if (x && x.isBot && x !== seat && typeof x.band === 'string') others.set(x.band, x.name);
  const current = typeof seat.band === 'string' ? bands.find((b) => b.bandId === seat.band) : null;
  return html`<${Modal} open=${open} utility=${true} title=${t('指定 AI 策略')} micro="AI STRATEGY" width="min(760px, 94vw)" onClose=${onClose}
    actions=${html`<${Button} variant="secondary" data-autofocus onClick=${onClose}>${t('关闭')}<//>`}>
    <p class="botband__tip t-dim">${t('开局选择策略时，该 AI 队友会直接选择指定的策略，其他博士不能再选它。')}</p>
    <div class="botband__grid" role="listbox" aria-label=${t('策略')}>
      <button type="button" role="option" aria-selected=${seat.band == null ? 'true' : 'false'} disabled=${!!busy}
        class=${`botband${seat.band == null ? ' is-sel' : ''}`} onClick=${() => onPick(null)}>
        <span class="botband__auto"><${Icon} name="robot" /></span><span class="botband__name">${t('自动选择')}</span>
      </button>
      ${(bands || []).map((b) => {
        const other = others.get(b.bandId) || null;
        return html`<button key=${b.bandId} type="button" role="option" aria-selected=${seat.band === b.bandId ? 'true' : 'false'}
          aria-disabled=${other ? 'true' : 'false'} disabled=${!!busy}
          class=${`botband${seat.band === b.bandId ? ' is-sel' : ''}${other ? ' is-used' : ''}`}
          title=${other ? t('已指定给 {name}', { name: other }) : (b.effectName || '')}
          onClick=${() => { if (!other) onPick(b.bandId); }}>
          <${BandIcon} bandId=${b.bandId} size="md" /><span class="botband__name">${b.name}</span>
          ${other ? html`<span class="botband__used">${other}</span>` : b.effectName ? html`<span class="botband__eff">${b.effectName}</span>` : null}
        </button>`;
      })}
    </div>
    <p class="botband__now t-dim">${current ? t('当前指定：{name}', { name: current.name }) : t('当前：自动选择')}</p>
  <//>`;
}

function SeatCard({ seat, index, room, facts, myId, bands, busy, onKick, onInvite, onAddBot, onRemoveBot, searching, portraits, onPickCard = null, onBotBand = null }) {
  const seatAccount = useAccount(seat && !seat.isBot ? seat.playerId : null);
  const [bad, setBad] = useState(null);
  const flash = useRise(!!seat && (seat.ready || seat.isBot || seat.playerId === room.hostId));
  if (!seat) {
    const invitable = room.mode !== 'solo' && !facts.spectating;
    // 添加 AI 队友 (room.addBot): an empty seat of a co-op room, refused while the alliance is searching or the
    // server forbids bots (room.allowBots === false).
    const canAddBot = !!onAddBot && room.mode !== 'solo' && !facts.spectating;
    return html`<article class=${`rseat rseat--empty${searching ? ' is-searching' : ''}`} style=${`--i:${index}`}>
      <span class="rseat__clip" aria-hidden="true"></span>
      <header class="rseat__strip"><i></i><span class="num">P${index + 1}</span></header>
      <div class="rseat__art">
        ${searching
          ? html`<span class="rseat__wait"><svg viewBox="0 0 40 48" aria-hidden="true"><path d="M20 2l5 5-5 5-5-5z" /><rect x="10" y="16" width="14" height="22" rx="3" /><path d="M24 22h10l-4 7 4 7H24" /></svg><small>STRONGHOLD PROTOCOL</small></span>`
          : invitable
            ? html`<button type="button" class="rseat__invite" onClick=${onInvite} title=${t('复制同盟密钥以邀请队友')}>
                <span class="rseat__plus" aria-hidden="true"></span><b>${t('邀请')}</b><small>${t('复制同盟密钥以邀请队友')}</small></button>`
            : html`<span class="rseat__wait"><small>${t('等待博士加入')}</small></span>`}
        <span class="rseat__noinfo" aria-hidden="true">NOINFO</span>
      </div>
      <div class="rseat__plate rseat__plate--empty" aria-hidden=${canAddBot ? null : 'true'}>
        ${canAddBot ? html`<button type="button" class="rseat__botadd" disabled=${!!searching || !!busy || room.allowBots === false}
          title=${room.allowBots === false ? t('当前服务器禁止添加 AI 队友') : t('添加 AI 队友')} onClick=${onAddBot}>
          ${busy === 'add' ? html`<${Spinner} size="sm" />` : html`<${Icon} name="robot" />`}${room.allowBots === false ? t('AI 队友已禁用') : t('添加 AI 队友')}</button>` : null}
      </div>
    </article>`;
  }
  const consent = room.content?.trusted?.consent?.[seat.seat];
  const isMe = seat.playerId === myId;
  const isHostSeat = seat.playerId === room.hostId;
  const offline = seat.connected === false && !seat.isBot;
  const ready = seat.ready || seat.isBot || isHostSeat;
  const src = seat.isBot ? null : seatPortrait(seat, portraits);
  const owner = isOwnerName(seat.name);
  const canPick = isMe && !seat.isBot && !!onPickCard;
  return html`<article class=${`rseat${ready ? ' is-ready' : ''}${flash ? ' is-flash' : ''}${isMe ? ' is-me' : ''}${isHostSeat ? ' is-host' : ''}${offline ? ' is-offline' : ''}${seat.isBot ? ' is-bot' : ''}`}
      style=${`--i:${index}`}>
    <span class="rseat__clip" aria-hidden="true"></span>
    <header class="rseat__strip"><i></i><span class="num">P${index + 1}</span></header>
    <div class=${`rseat__art${canPick ? ' is-pickable' : ''}`} onClick=${canPick ? onPickCard : undefined} title=${canPick ? t('点击更换名片干员') : undefined}>
      ${src && bad !== src ? html`<img crossorigin="anonymous" src=${src} alt="" draggable=${false} loading="lazy"
          onError=${(event) => recoverImageError(event, () => setBad(src))} />`
        : html`<span class="rseat__glyph">${seat.isBot ? html`<${Icon} name="robot" />` : [...(seat.name || '?')][0]}</span>`}
      ${canPick ? html`<button type="button" class="rseat__pick" onClick=${(e) => { e.stopPropagation(); onPickCard(); }} aria-label=${t('更换名片干员')}><${Icon} name="edit" /><span>${t('更换立绘')}</span></button>` : null}
      ${isHostSeat ? html`<span class="rseat__host">${t('创建者')}</span>` : null}
      ${offline ? html`<span class="rseat__lost"><${Icon} name="wifiOff" />${t('失去信号')}</span>` : null}
      <span class="rseat__state">${ready
        ? html`<span class="rseat__box"><${Icon} name="check" /></span>${room.mode === 'coop' ? t('已就绪') : isHostSeat && !seat.ready ? t('待命中') : t('已就绪')}`
        : html`<span class="rseat__box"></span>${t('准备中')}`}</span>
    ${facts.modded && !seat.isBot ? html`<span class=${`seat__content is-${seat.content || 'loading'}`} data-testid="seat-content">
      ${seat.content === 'ready' ? t('插件内容就绪') : seat.content === 'failed' ? t('插件内容校验失败') : t('插件内容载入中')}
    </span>` : null}
    ${consent ? html`<span data-testid="script-consented">${t('已同意')}</span>` : null}
    </div>
    ${!seat.isBot && !isMe && facts.isHost ? html`<button type="button" class="rseat__kick" disabled=${busy === `kick${index}`}
      onClick=${() => onKick(index, seat.name, seat.playerId)} title=${t('将该博士移出同盟')} aria-label=${t('移出该博士')}><${Icon} name="user" /><${Icon} name="close" /></button>` : null}
    ${seat.isBot && facts.isHost ? html`<button type="button" class="rseat__kick" disabled=${busy === `rm${index}`}
      onClick=${() => onRemoveBot(index)} title=${t('移除该 AI 队友')} aria-label=${t('移除该 AI 队友')}><${Icon} name="robot" /><${Icon} name="close" /></button>` : null}
    ${seat.isBot && room.mode !== 'solo' ? html`<${BotBandChip} seat=${seat} bands=${bands} editable=${!!facts.isHost} busy=${busy === `band${index}`}
      onOpen=${onBotBand ? () => onBotBand(index) : null} />` : null}
    <div class=${`rseat__plate${seatAccount?.card ? ' has-nc' : ''}`}>
      <${NameCardLayer} card=${seatAccount?.card} />
      ${isMe ? html`<span class="rseat__me" title=${t('你')}><${Icon} name="info" /></span>` : null}
      <${AvatarFrame} size="sm" name=${seat.name} src=${seatAccount?.avatar || undefined} seat=${index} bot=${seat.isBot} self=${isMe} />
      <span class="rseat__who">
        <${TrophyBadge} count=${seatAccount?.trophies} class="tbadge--inline" /><b class=${`rseat__name${owner ? ' sp-owner-name' : ''}`}>${seat.name || t('博士')}</b><${AccountTag} playerId=${seat.isBot ? null : seat.playerId} />
        ${owner ? html`<span class="sp-owner-badge">${t('服主')}</span>` : null}
      </span>
      <small class="rseat__doc">${seat.isBot ? 'AUTONOMOUS UNIT' : `DOCTOR #${doctorNo(seat.playerId)}`}</small>
    </div>
  </article>`;
}

/** One 观战席 chip: the spectator's QQ avatar (when the server published one), name, #编号 and the host's ✕. */
function SpectatorChip({ s, myId, isHost, busy, onRemove }) {
  const acct = useAccount(s.playerId);
  return html`<span key=${s.playerId} class=${`specbar__who${s.playerId === myId ? ' is-me' : ''}${s.connected === false ? ' is-offline' : ''}`}>
    ${acct?.avatar ? html`<img class="specbar__pic" crossorigin="anonymous" src=${acct.avatar} alt="" draggable=${false} onError=${(event) => recoverImageError(event)} />` : null}
    ${s.connected === false ? html`<${Icon} name="wifiOff" />` : null}${s.name || t('博士')}<${AccountTag} playerId=${s.playerId} />${s.playerId === myId ? html`<span class="seat__you">${t('你')}</span>` : null}
    ${isHost ? html`<${Button} variant="ghost" size="sm" square=${true} icon="close" loading=${busy === `rs${s.playerId}`}
      onClick=${() => onRemove(s.playerId)} aria-label=${t('移出观战者 {name}', { name: s.name || '' })} title=${t('移出该观战者')} />` : null}
  </span>`;
}

/** 观战席: the room's spectators (host: ✕ frees a seat), and 入座 for a spectator while a player seat is free. */
function SpectatorBar({ facts, myId, busy, onRemove, onSit }) {
  if (!facts.spectators.length) return null;
  return html`<section class="specbar" aria-label=${t('观战席')}>
    <span class="specbar__label"><${Icon} name="eye" />${t('观战席')}<b class="num">${facts.spectators.length}</b><span class="num t-dim">/${MAX_SPECTATORS}</span></span>
    ${facts.spectators.map((s) => html`<${SpectatorChip} key=${s.playerId} s=${s} myId=${myId} isHost=${facts.isHost} busy=${busy} onRemove=${onRemove} />`)}
    ${facts.spectating && facts.emptySeats > 0 ? html`<${Button} size="sm" icon="user" loading=${busy === 'sit'} onClick=${onSit}>${t('入座')}<//>` : null}
  </section>`;
}

/** 「鸭爵重复生效」 host switch (4+ seat co-op rooms). */
function DuckStackToggle({ option, busy, onToggle }) {
  if (!option) return null;
  return html`<div class="ailast">
    <${Tooltip} text=${t('默认关闭。开启后，多名选择「鸭爵」策略的玩家会让各自的鸭爵替换同时生效；4 名玩家会出现 4 个鸭爵敌人。')}>
      <button type="button" role="switch" aria-checked=${option.on ? 'true' : 'false'} data-testid="room-duck-stack"
          class=${`dpick__opt ailast__opt${option.on ? ' is-active' : ''}`} disabled=${!option.editable || !!busy}
          onClick=${() => option.editable && onToggle(!option.on)}>
        <${Icon} name="check" class=${option.on ? 'is-on' : ''} />${t('鸭爵重复生效')}
      </button>
    <//>
    ${option.editable ? null : html`<span class="t-dim">${t('由创建者设置')}</span>`}
  </div>`;
}

/** The 「AI 队友最后选择」 switch (co-op): the host toggles it, everybody else sees its state. */
function AiLastToggle({ option, busy, onToggle }) {
  if (!option) return null;
  return html`<div class="ailast">
    <${Tooltip} text=${t('策略与机变轮选时，所有博士先于 AI 队友选择')}>
      <button type="button" role="switch" aria-checked=${option.on ? 'true' : 'false'}
          class=${`dpick__opt ailast__opt${option.on ? ' is-active' : ''}`} disabled=${!option.editable || !!busy}
          onClick=${() => option.editable && onToggle(!option.on)}>
        <${Icon} name="check" class=${option.on ? 'is-on' : ''} />${t('AI 队友最后选择')}
      </button>
    <//>
    ${option.editable ? null : html`<span class="t-dim">${t('由创建者设置')}</span>`}
  </div>`;
}

/** The 「允许观战者接替 AI」 switch (original-content co-op rooms): host opt-in before the match. */
function AiTakeoverToggle({ option, busy, onToggle }) {
  if (!option) return null;
  return html`<div class="ailast">
    <${Tooltip} text=${t('默认关闭。开启后，观战者可在休整期经同房间真人投票接替 AI；继承记录不计个人统计或奖励。')}>
      <button type="button" role="switch" aria-checked=${option.on ? 'true' : 'false'} data-testid="room-ai-takeover"
          class=${`dpick__opt ailast__opt${option.on ? ' is-active' : ''}`} disabled=${!option.editable || !!busy}
          onClick=${() => option.editable && onToggle(!option.on)}>
        <${Icon} name="check" class=${option.on ? 'is-on' : ''} />${t('允许观战者接替 AI')}
      </button>
    <//>
    ${option.editable ? null : html`<span class="t-dim">${t('由创建者设置')}</span>`}
  </div>`;
}

/** The developer console switch: host-only (a solo room's own seat too), disabled while the room is matchmaking. */
function ConsoleToggle({ option, busy, onToggle, matching }) {
  return html`<div class="ailast">
    <${Tooltip} text=${t('对局内可发放干员、装备与盟约层数（每回合 {round} 次，全场 {total} 次），全队可见', { round: 5, total: 50 })}>
      <button type="button" role="switch" aria-checked=${option.on ? 'true' : 'false'}
          class=${`dpick__opt ailast__opt${option.on ? ' is-active' : ''}`} disabled=${!option.editable || !!busy || (matching && !option.on)}
          onClick=${() => option.editable && onToggle(!option.on)}>
        <${Icon} name="check" class=${option.on ? 'is-on' : ''} />${t('开发者控制台')}
      </button>
    <//>
    ${option.editable ? null : html`<span class="t-dim">${t('由创建者设置')}</span>`}
  </div>`;
}

/** mm:ss of a duration in seconds. */
const clock = (s) => `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, s)) % 60).padStart(2, '0')}`;

/** 选择模拟协议 over the room (host): the difficulty cards and 确认. */
export function RoomProtocol({ room, variant, onClose, onPick, busy, leaving = false }) {
  const [pick, setPick] = useState(room.difficulty);
  useData('config');
  const difficulties = offeredDifficulties(data.get('config'), room.mode);
  const selected = fallbackDifficulty(difficulties, pick);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  return html`<div class=${`rs-proto${leaving ? ' is-leaving' : ''}`} style=${`--d-color:${DIFFICULTY_COLORS[selected]}`} role="dialog" aria-label=${t('选择模拟协议')}
      onMouseDown=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div class="rs-proto__scene" aria-hidden="true"><${ProtocolScene} key=${selected} difficulty=${selected} /></div>
    <section class="rs-proto__side">
      <h2 class="rs-proto__title">${t('选择模拟协议')}</h2>
      <div class="proto-list rs-proto__list" role="radiogroup" aria-label=${t('模拟难度')}>
        ${difficulties.map((d) => html`<${ProtoCard} key=${d} roomMode=${room.mode} difficulty=${d} selected=${selected === d} onSelect=${setPick} level=${/^\d+$/.test(d)}
          random=${room.random === true} variant=${variant} />`)}
      </div>
      <button type="button" class="proto-start rs-proto__ok" disabled=${!!busy || !difficulties.includes(selected)} onClick=${() => (selected === room.difficulty ? onClose() : onPick(selected))}>
        <span class="proto-start__mark" aria-hidden="true"><span class="proto-start__rook"><i>[</i><${Icon} name="rook" /><i>]</i></span><small>STRONGHOLD<br />PROTOCOL</small></span>
        <span class="proto-start__label">${busy === 'diff' ? html`<${Spinner} size="sm" />` : null}${t('确认')}</span>
        <span class="proto-start__deco" aria-hidden="true"></span>
      </button>
    </section>
  </div>`;
}

/** A version proposal answered RATE is retried once after this pause (the room's settings messages share its budget). */
const PROPOSE_RETRY_MS = 1200;

/** ⚙ of the bottom pill: 人数上限 (4 / 8 / 10 / 16 / 20), AI 队友最后选择, 无限火力 branch. */
function RoomOptions({ room, facts, myId, busy, online, variant, version = null, onMaxSeats, onDuckStack, onAiTakeover, onAiLast, onConsole, onVariant, onClose, leaving = false }) {
  const coop = room.mode !== 'solo';
  const host = facts.isHost;
  useEffect(() => {
    const away = (e) => { if (!e.target.closest?.('.rs-opts, .rs-pill__gear')) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    addEventListener('pointerdown', away); addEventListener('keydown', onKey);
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', onKey); };
  }, []);
  return html`<div class=${`rs-opts${leaving ? ' is-leaving' : ''}`} role="dialog" aria-label=${t('同盟设置')}>
    <h4>${t('同盟设置')}${host ? null : html`<small>${t('由创建者设置')}</small>`}</h4>
    ${coop && ROOM_CAPACITIES.length > 1 ? html`<label class="rs-opt rs-opt--cap"><span>${t('人数上限')}<small>${facts.seats.length > BASE_SEATS ? t('仅邀请加入 · 卡池扩大') : t('可搜寻队友')}</small></span>
      <select value=${String(room.capacity || facts.seats.length)} disabled=${!host || !!busy || !online} onChange=${(e) => onMaxSeats(Number(e.currentTarget.value))}>
        ${ROOM_CAPACITIES.map((n) => html`<option key=${n} value=${String(n)} selected=${n === (room.capacity || facts.seats.length)}>${t('{n} 人', { n })}</option>`)}
      </select></label>` : null}
    ${version ? html`<div class="rs-opts__row" data-testid="room-opt-version">
      <span class="rs-opts__k">${t('版本')}</span>
      <${Tooltip} text=${version.why}>
        <button type="button" class="rs-opts__diff rs-opts__ver" disabled=${version.disabled} onClick=${version.onOpen}
          title=${version.editable ? t('发起切换版本') : t('由创建者发起')}><${Icon} name="book" />${versionLabel(version.id)}${version.editable ? html`<em>${t('切换')}</em>` : null}</button>
      <//>
      ${version.editable ? null : html`<span class="t-dim">${t('由创建者发起')}</span>`}
    </div>` : null}
    <${DuckStackToggle} option=${duckStackOption(room, myId)} busy=${busy} onToggle=${onDuckStack} />
    <${AiTakeoverToggle} option=${aiTakeoverOption(room, myId)} busy=${busy} onToggle=${onAiTakeover} />
    <${AiLastToggle} option=${aiLastOption(room, myId)} busy=${busy} onToggle=${onAiLast} />
    <${ConsoleToggle} option=${consoleOption(room, myId)} busy=${busy} matching=${!!room.matchmaking} onToggle=${onConsole} />
    ${RANDOM_MODE_ENABLED && room.random === true ? html`<div class="rs-opt rs-opt--variant"><span>${t('模式分支')}</span>
      <div class="dpick" role="radiogroup" aria-label=${t('模式分支')}>
        ${[['blitz', t('快速突袭 {totalRounds} 回合', { totalRounds: RANDOM_MODE.totalRounds })], ['endurance', t('持久鏖战 {totalRounds} 回合', { totalRounds: RANDOM_MODE.endurance.totalRounds })], ['marathon', t('最长时赛 {totalRounds} 回合', { totalRounds: RANDOM_MODE.marathon.totalRounds })]].map(([v, label]) => html`
          <button key=${v} type="button" role="radio" aria-checked=${variant === v ? 'true' : 'false'} class=${`dpick__opt${variant === v ? ' is-active' : ''}`}
            disabled=${!!busy || !host} onClick=${() => variant !== v && host && onVariant(v)}>${label}</button>`)}
      </div></div>` : null}
  </div>`;
}

/** Room screen component. */
export function RoomScreen() {
  const room = useStore((s) => s.room);
  // 备战阶段预热干员模型 (render/spinePrefetch.js): the lineup is known before the battle starts, so the spine bytes
  // are already in the local art cache when the board draws the units — a weak link cannot reduce them to cards.
  useEffect(() => {
    const ids = collectCharIds(room);
    if (!ids.length) return;
    // 只加载玩家真正选了的那套皮肤（ui/skins.js 的 SKINS_PREF）：一个干员多套皮肤也只下一套
    // 自己选的皮肤优先，其次是对局里其他玩家选的（players[*].skins）；没装就回落到默认模型
    const local = {};
    for (const id of ids) local[id] = skinFor(id);
    const skins = skinChoicesFor(ids, { local, remote: collectSkinChoices(room) });
    void prefetchSpines(ids, { assets: artAssets, skins }).catch(() => {});
  }, [room]);
  const me = useStore((s) => s.me, shallowEqual);
  const conn = useStore((s) => s.connection, shallowEqual);
  const mm = useStore((s) => s.matchmaking, shallowEqual);
  const [busy, setBusy] = useState(null);
  const [picker, setPicker] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [opts, setOpts] = useState(false);
  const [found, setFound] = useState(false);
  const [since] = useState(() => Date.now());

  const alive = useRef(true);
  const inFlight = useRef(false); // synchronous guard against double clicks (state updates are async)
  const prevEmpty = useRef(null);
  const [, tick] = useState(0);
  // one tick a second: the room clock, and the queue's elapsed time while 同盟匹配 runs
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => { clearInterval(id); alive.current = false; }; }, []);
  useData('chess', 'assets');
  const gd = useGameData();
  // the strategies a room's draft may offer (MULTI): sortId order, the same list the draft screen draws
  const bandList = useMemo(() => (gd.list('bands') || [])
    .filter((b) => b && (!Array.isArray(b.modeTypeList) || b.modeTypeList.includes('MULTI')))
    .sort((a, b) => (a.sortId ?? 99) - (b.sortId ?? 99) || (a.bandId < b.bandId ? -1 : 1)), [gd.ready, data.locale()]);
  const m = data.get('assets');
  // 名片干员: the pickable operators, the default pool (5★/6★ by charId, the same order on every client), one's pick
  const cardList = useMemo(() => cardOperators(data.list('chess')), [data.get('chess')]);
  const [myCard, setMyCard] = useState(() => { const v = loadPref(CARD_PREF, ''); return typeof v === 'string' ? v : ''; });
  const [picking, setPicking] = useState(false);
  // AI 指定策略 (room.setBotBand): the AI seat whose strategy the host is picking
  const [bandSeat, setBandSeat] = useState(null);
  const portraits = useMemo(() => ({
    pool: cardList.filter((c) => cardRarity(c) >= 5).sort((a, b) => (a.charId < b.charId ? -1 : 1)),
    byChar: new Map(cardList.map((c) => [c.charId, c])), m, myId: me.playerId, myCard,
  }), [cardList, m, me.playerId, myCard]);
  const pickCard = (charId) => {
    setMyCard(charId); savePref(CARD_PREF, charId); setPicking(false);
  };
  // tell the server (teammates see it) once it knows room.card; a refused id stays local
  const seatCard = room ? (roomFacts(room, me.playerId).mine?.card || '') : '';
  useEffect(() => {
    if (!CARD_SYNC || !room || conn.status !== 'online' || seatCard === (myCard || '')) return;
    if (myCard && !portraits.byChar.has(myCard)) return;
    net.request('room.card', { charId: myCard || '' }).catch(() => {});
  }, [room?.code, myCard, seatCard, conn.status]);

  // 搜寻成功 is shown when the last seat fills while the queue ran (the effect after the search block): this server
  // fills the room itself and sends no match.found message of its own.
  useEffect(() => { if (!found) return undefined; const id = setTimeout(() => alive.current && setFound(false), 1900); return () => clearTimeout(id); }, [found]);

  const online = conn.status === 'online';
  const coop = room ? room.mode !== 'solo' : false;
  const versions = useStore((s) => s.versions);
  const serverDefault = useStore(serverDefaultVersion);
  const facts = room ? roomFacts(room, me.playerId) : null;
  // 同盟匹配 (server/matchmakingRooms.js): only the host, of a ready all-human alliance with a free seat and no match
  // already running, may opt in; the queue is keyed by the room's own difficulty.
  const searchable = CAN_SEARCH && !!room && coop && facts.canMatch;
  const firepower = room?.random === true;
  const variant = room?.variant === 'endurance' || room?.variant === 'marathon' ? room.variant : 'blitz';

  // 同盟匹配: room.state.matchmaking is the truth (the server queues the ROOM and drops the entry itself when the
  // room fills or the group is matched), so the panel and the buttons read that flag instead of a local wish. The
  // counts and the clock come from the player-level queue.state (server/matchmaking.js).
  const mmView = mm && mm.status === 'searching' ? {
    matched: mm.players, target: mm.target || MAX_SEATS,
    elapsed: mm.joinedAt ? Math.max(0, (serverNow() - mm.joinedAt) / 1000) : 0,
  } : null;
  // seats filled while the queue ran → 搜寻成功 (a short grace: the server stops the search and fills the room in the
  // same tick, so the flag is already down by the time the last seat arrives)
  const endedAt = useRef(0);
  const prevMatching = useRef(false);
  useEffect(() => {
    if (!room) return;
    if (prevMatching.current && !room.matchmaking) endedAt.current = Date.now();
    prevMatching.current = !!room.matchmaking;
  }, [room?.matchmaking]);
  useEffect(() => {
    if (!facts) return;
    const empty = facts.emptySeats;
    const wasSearching = !!room?.matchmaking || Date.now() - endedAt.current < 2500;
    if (prevEmpty.current != null && empty < prevEmpty.current && wasSearching && empty === 0) setFound(true);
    prevEmpty.current = empty;
  }, [facts?.emptySeats]);
  const searching = !!room && coop && !!facts.searching;
  // the overlays stay mounted while they fade out; 离开同盟 fades the room before the request goes out
  const [searchShown, searchLeaving] = usePresence(searching && !found, 220);
  // 队友已集结 (server/matchmaking.js offer): every pooled human confirms before the room is committed
  const offerShown = !!(searching && mm?.offerId && !mm?.accepted);
  const [foundShown, foundLeaving] = usePresence(found, 320);
  const [protoShown, protoLeaving] = usePresence(picker && !!facts?.isHost, 220);
  const [optsShown, optsLeaving] = usePresence(opts, 160);
  const [exiting, setExiting] = useState(false);

  if (!room) return null;
  const myReady = !!facts.mine?.ready;
  const info = difficultyInfo(room.mode, room.difficulty, { random: firepower, variant });
  const variantName = variant === 'endurance' ? t('持久鏖战') : variant === 'marathon' ? t('最长时赛') : t('快速突袭');
  const modeName = firepower ? `${RANDOM_MODE_NAME} · ${variantName}` : coop ? t('同盟模拟') : t('独立模拟');
  // the queue's own clock: server/matchmaking.js reports { joinedAt, players, target, serverNow } while searching
  const searchElapsed = mmView?.elapsed ?? 0;

  /** Runs one request at a time; resolves true once the server took it (false: not sent, or refused — toasted). */
  const run = async (kind, fn) => {
    if (inFlight.current) return false;
    if (!online) { toast(t('连接中断，请稍候重试'), 'warn'); return false; }
    inFlight.current = true;
    setBusy(kind);
    try { await fn(); return true; } catch (err) { toastError(err); return false; } finally {
      inFlight.current = false;
      if (alive.current) setBusy(null);
    }
  };

  const toggleReady = () => run('ready', () => net.request('room.ready', { ready: !myReady }));
  const start = () => run('start', () => net.request('room.start', {}));
  const addBot = () => run('add', () => net.request('room.addBot', {}));
  const removeBot = (seat) => run(`rm${seat}`, () => net.request('room.removeBot', { seat }));
  // AI 指定策略 (room.setBotBand): the host names the strategy an AI seat takes in the draft (null = 自动选择)
  const setBotBand = (seat, bandId) => run(`band${seat}`, async () => { await net.request('room.setBotBand', { seat, bandId }); setBandSeat(null); });
  // 开始搜寻 = this fork's room queue (server/matchmakingRooms.js joinParty): the room ITSELF is the queue entry, so
  // nothing is re-queued here — room.state.matchmaking says whether it runs, and the server ends it on a match.
  const queueMatch = () => run('match', () => net.request('room.matchmaking', {}));
  // 房主切换无限火力分支（blitz / endurance）——room.setRandom 带 variant
  const setVariant = (v) => run('variant', () => net.request('room.setRandom', { random: true, variant: v }));
  const cancelMatch = () => run('cancel-match', () => net.request('queue.cancel', { ticketId: mm?.ticketId }));
  // 确认入场: an offer needs every seated human of the party before the room is committed (server/matchmaking.js)
  const acceptMatch = () => run('accept-match', () => net.request('queue.accept', { ticketId: mm?.ticketId, offerId: mm?.offerId }));

  // the host removes a human before the match (community report #17): asked first; the player may join again. The
  // confirmed player's id goes along: if they left and someone else took the seat meanwhile, the server refuses it.
  const kick = async (seat, name, playerId) => {
    if (inFlight.current) return;
    const ok = await confirmDialog({ utility: true, title: t('移出同盟'), text: t('确定将「{name}」移出同盟吗？对方可以凭同盟密钥重新加入。', { name: name || t('博士') }), okText: t('移出'), danger: true });
    if (ok) run(`kick${seat}`, () => net.request('room.kick', { seat, playerId }));
  };
  const setMaxSeats = (n) => run('cap', () => net.request('room.setCapacity', { capacity: n }));
  // 房主在这里选定的难度也记成本机的默认难度：screens/lobby.js 只在「创建同盟」时记住大厅选择器的那一格，
  // 而大厅自己也写着「难度：… （可在同盟内更改）」——不写这一笔，房间内改完的难度下一间房就丢了（回到旧记忆/标准模拟）。
  const setDifficulty = (difficulty) => run('diff', async () => {
    await net.request('room.setDifficulty', { difficulty });
    savePref(firepower ? 'lobby.firepowerDifficulty' : 'lobby.difficulty', difficulty);
    setPicker(false);
  });
  const setAiTakeover = (on) => run('aihandover', () => net.request('room.setAiTakeover', { on }));
  const setDuckStack = (on) => run('duckstack', () => net.request('room.setDuckStack', { on }));
  const setAiLast = (on) => run('ailast', () => net.request('room.setAiPicksLast', { on }));
  // Developer console: two messages, host-only on the server (a solo room's own seat may toggle it).
  const setConsole = (on) => run('console', () => net.request(on ? 'room.console.enable' : 'room.console.disable', {}));
  // spectator seats: the host frees one; a spectator takes a free player seat with room.join of this room
  const removeSpectator = (playerId) => run(`rs${playerId}`, () => net.request('room.removeSpectator', { playerId }));
  const sit = () => run('sit', () => net.request('room.join', { code: room.code }));
  const copy = async (what) => {
    const modeLabel = firepower ? `${RANDOM_MODE_NAME} · ` : '';
    const ok = await copyText(what === 'code' ? room.code : t('{0} {name}邀请你加入卫戍协议：盟约【{modeLabel}{3}】', { 0: inviteLink(room.code), name: me.name, modeLabel, 3: difficultyLabel(room.difficulty) }));
    if (ok) toast(what === 'code' ? t('同盟密钥复制成功，可前往邀请队友') : t('已复制邀请链接'), 'success');
    else toast(t('复制失败，请手动复制'), 'warn');
  };
  const leave = async () => {
    if (inFlight.current) return;
    const othersHere = facts.humans.some((s) => s.playerId !== me.playerId);
    if (facts.isHost && othersHere) {
      const ok = await confirmDialog({ utility: true, title: t('离开同盟'), text: t('你是同盟的创建者，离开后创建者身份将移交或同盟解散。确定离开吗？'), okText: t('离开'), danger: true });
      if (!ok) return;
    }
    inFlight.current = true;
    setBusy('leave');
    setExiting(true);
    await afterLeave(200);
    try {
      await net.request('room.leave', {});
    } catch (err) {
      if (err?.code !== 'NOT_IN_ROOM') toastError(err);
    } finally {
      // Leaving locally is always safe: the server either confirmed or no longer has us in the room.
      store.set({ room: null, match: emptyMatch() });
      inFlight.current = false;
      if (alive.current) setBusy(null);
    }
  };

  const toFill = Math.max(0, Math.min(DEFAULT_SEATS, facts.seats.length) - facts.occupied.length);
  // another official version (DESIGN §35.23): a solo simulation says which time rule its own version plays
  const soloBrief = !coop && room
    ? soloTimeMsgid('brief', { timed: soloTimedOf(data.get('config'), roomVersion(room)), unlimited: room.soloUnlimited === true })
    : null;
  // the version-change vote's banner (ui/versionVote.js draws the strip itself; no extra banner text here)
  const bannerText = null;
  // the room's version (DESIGN §35.23): the pill beside the difficulty and ⚙'s 版本 row on a server that enables
  // versions (or in a version room). The host proposes a switch (room.proposeVersion: a lone human's room switches at
  // once, otherwise the seated humans vote); everybody else reads it.
  const vote = versionVoteOf(room);
  const curVersion = roomVersion(room);
  const showVersion = Array.isArray(versions) || curVersion !== DEFAULT_VERSION;
  const versionWhy = !online ? t('连接中断，请稍候重试')
    : vote ? t('切换版本投票进行中，请等投票结束')
    : facts.modded ? t('请先关闭改变玩法的插件')
    : !Array.isArray(versions) || versions.length < 2 ? t('本服务器只启用了这一个版本') : null;
  const versionEditable = facts.isHost && !facts.spectating && !room.inMatch;
  const versionCtl = showVersion ? {
    id: curVersion, editable: versionEditable,
    why: [versionEditable ? versionWhy : t('由创建者发起')].filter(Boolean).join(' · ') || null,
    disabled: versionEditable ? !!versionWhy || !!busy : !Array.isArray(versions),
    onOpen: () => { setOpts(false); setVersionOpen(true); },
  } : null;
  // a switch makes every page send its settings again, which share the server's budget of heavy messages with
  // room.proposeVersion: a RATE right after one is tried once more a moment later (the server's own 5 s pause after a
  // declined or expired vote answers RATE again and is told)
  const proposeVersion = async (version) => {
    const send = () => net.request('room.proposeVersion', { version });
    const sent = await run('version', async () => {
      try { await send(); } catch (err) {
        if (err?.code !== 'RATE') throw err;
        await new Promise((r) => setTimeout(r, PROPOSE_RETRY_MS));
        await send();
      }
    });
    if (sent && alive.current) setVersionOpen(false);
  };
  const statusLine = !online
    ? html`<span class="t-orange"><${Icon} name="wifiOff" />${t('连接中断，正在重连…')}</span>`
    : facts.spectating
      ? html`<span class="t-lo"><${Icon} name="eye" />${t('观战中 · 不占博士席位，模拟开始后可切换观看各位博士')}</span>`
    : facts.searching
      ? html`<span class="t-mint"><${Icon} name="hourglass" />${t('正在搜寻队友')} · ${mmView?.matched ?? 1}/${mmView?.target ?? MAX_SEATS} ${t('名博士')}</span>`
    : !coop
      ? html`<span class="t-mint">${t('*模拟协议已就绪，准许进入模拟')}</span>`
    : facts.versionRoom && !facts.contentReady
      ? html`<span class="t-lo">${t('等待所有博士载入「{version}」的数据', { version: versionLabel(roomVersion(room)) })}</span>`
    : facts.needsContent && !facts.contentReady
      ? html`<span class="t-lo">${t('等待所有博士载入房间的插件内容')}</span>`
    : facts.isHost
      ? facts.canStart
        ? facts.emptySeats && searchable
          ? html`<span>${t('精确搜寻：将搜寻 {n} 位同难度的博士', { n: toFill })}<span class="t-mint"> · ${t('也可直接开始模拟')}</span></span>`
          : html`<span class="t-mint">${t('*同盟人数达标，准许进入模拟')}</span>`
        : html`<span class="t-lo">${t('等待所有博士准备就绪')}</span>`
      : myReady
        ? html`<span class="t-mint">${t('已就绪 · 等待创建者开始模拟')}</span>`
        : html`<span class="t-lo">${t('准备就绪后，创建者即可开始模拟')}</span>`;


  return html`<div class=${`screen room-screen${coop ? ' room-screen--coop alliance-room' : ''} rs${coop ? '' : ' rs--solo'}${facts.seats.length > DEFAULT_SEATS ? ' rs--big' : ''}${exiting ? ' is-leaving' : ''}`} style=${`${openingArt(gd.m)};--d-color:${DIFFICULTY_COLORS[room.difficulty]}; --n:${facts.seats.length}; --cols:${facts.seats.length >= 16 ? 5 : 4}`}>
    <div class="rs__bg" aria-hidden="true"></div>
    <${DevConsole} getCtx=${() => ({ room, myId: me?.playerId ?? null, players: (room.seats || []).filter(Boolean), net })} />
    <header class="rs-top">
      <div class="rs-top__left">
        <${Tooltip} text=${t('离开同盟')} placement="bottom">
          <button type="button" class="rs-exit" disabled=${busy === 'leave'} onClick=${leave} aria-label=${t('离开同盟')}><${Icon} name="exit" /></button>
        <//>
        <div class="rs-clock">
          <b>${modeName}<span class="rs-clock__sep"></span>${t('同盟已等待')} <span class="num">${clock((Date.now() - since) / 1000)}</span></b>
          <span>${t('当前延迟')}<b class=${`num rs-ping rs-ping--${!online || !Number.isFinite(conn.ping) ? 'off' : conn.ping < 60 ? 'low' : conn.ping < 200 ? 'mid' : 'high'}`}>${online && Number.isFinite(conn.ping) ? Math.round(conn.ping) : '--'}</b>ms<${OnlinePill} class="rs-online" /></span>
        </div>
        <${RoomTools} />
      </div>
      <div class="rs-top__right">
        <${PluginTag} room=${room} myId=${me.playerId} />
        <${LoadoutButton} from="room" size="md" class="hub-plate hub-plate--loadout rs-loadout" label=${t('干员调配')} />
        ${coop ? html`<div class="rs-key">
          <span class="rs-key__k">${t('同盟密钥')}</span>
          <b class="rs-key__code num selectable" aria-label=${t('同盟密钥 {code}', { code: room.code })}>${room.code}</b>
          <button type="button" class="rs-key__copy" onClick=${() => copy('code')}>${t('复制')}</button>
          <button type="button" class="rs-key__link" onClick=${() => copy('link')} title=${t('复制邀请链接')} aria-label=${t('复制邀请链接')}><${Icon} name="link" /></button>
          ${openFriends.unavailable ? null : html`<button type="button" class="rs-key__friends" onClick=${() => openFriends('list', { code: room.code })} title=${t('从好友列表邀请好友加入同盟')}><${Icon} name="users" /><span>${t('邀请好友')}</span></button>`}
        </div>` : html`<div class="rs-key rs-key--solo"><${MicroLabel}>SINGLE OPERATOR<//><span>${t('仅限 1 名博士')}</span></div>`}
      </div>
    </header>

    <main class="rs-seats">
      ${facts.seats.map((s, i) => html`<${SeatCard} key=${s ? `p${s.playerId}` : `e${i}`} seat=${s} index=${i} room=${room} facts=${facts} bands=${bandList}
        myId=${me.playerId} busy=${busy} onKick=${kick} onInvite=${() => copy('code')} onAddBot=${addBot} onRemoveBot=${removeBot} searching=${searching} portraits=${portraits}
        onPickCard=${cardList.length ? () => setPicking(true) : null}
        onBotBand=${(i) => { setOpts(false); setBandSeat(i); }} />`)}
      ${coop ? null : html`<aside class="solo-brief rs-brief brackets">
        <${MicroLabel} tone="mint">BRIEFING<//>
        <h2>${DIFFICULTY_NAMES[room.difficulty] ? difficultyLabel(room.difficulty) : ''} <span class="num t-dim">${info.code}</span></h2>
        <p>${info.desc}</p>
        <ul>
          ${info.effects.map((e) => html`<li key=${e}>${e}</li>`)}
          <li>${t('共')} <b class="num">${info.rounds}</b> ${tc('rounds', '回合')}${info.hidden ? t('，满足条件时进入隐秘核心') : ''}</li>
          ${soloBrief ? html`<li>${t(soloBrief)}</li>` : null}
        </ul>
      </aside>`}
    </main>
    <${SpectatorBar} facts=${facts} myId=${me.playerId} busy=${busy} onRemove=${removeSpectator} onSit=${sit} />
    <${VersionVote} room=${room} />
    <${RoomDanmaku} myId=${me.playerId} />
    <${RoomChat} myId=${me.playerId} />
    ${bannerText ? html`<p class="rs-verbanner" data-testid="version-banner"><${Icon} name="info" />${bannerText}</p>` : null}

    <${BotBandPicker} open=${bandSeat != null && !!facts.seats[bandSeat]?.isBot} seat=${bandSeat != null ? facts.seats[bandSeat] : null}
      seats=${facts.seats} bands=${bandList} busy=${busy === `band${bandSeat}`} onClose=${() => setBandSeat(null)}
      onPick=${(bandId) => setBotBand(bandSeat, bandId)} />

    ${versionOpen && versionCtl ? html`<${VersionPicker} mode="room" versions=${versions || [{ id: curVersion, roomModes: [room.mode] }]} current=${curVersion}
      serverDefault=${serverDefault} roomMode=${room.mode} editable=${versionEditable && !versionWhy} busy=${busy === 'version'}
      note=${versionEditable ? versionWhy || (facts.humans.length > 1 ? t('其他博士同意后才会切换；切换后需要重新准备。') : null) : t('由创建者发起')}
      onPick=${proposeVersion} onClose=${() => setVersionOpen(false)} />` : null}

    <footer class="rs-foot">
      <div class="rs-foot__left" aria-hidden="true"></div>
      <div class="rs-foot__center">
        <p class="rs-hint">${coop ? html`<span class="rs-ready num" title=${t('已就绪')}>${facts.humans.map((s) => html`<${Icon} key=${s.playerId} name="user" class=${facts.isReady(s) ? 'is-on' : ''} />`)}<b>${facts.readyHumans}</b>/${facts.humans.length}</span>` : null}${statusLine}</p>
        <div class="rs-pill">
          ${coop && CAN_QUEUE ? html`<span class="rs-pill__mode" title=${t('精确搜寻：只与选择相同难度的博士组成同盟')}><${Icon} name="search" />${t('精确搜寻')}</span><i class="rs-pill__sep"></i>` : null}
          <button type="button" class="rs-pill__diff" disabled=${!facts.isHost || !!busy} onClick=${() => setPicker(true)}
            title=${facts.isHost ? t('更改模拟难度') : t('由创建者选择')}><${DifficultyIcon} difficulty=${room.difficulty} />${difficultyLabel(room.difficulty)}</button>
          ${versionCtl ? html`<${Tooltip} text=${versionCtl.why}>
            <button type="button" class="rs-pill__ver" disabled=${versionCtl.disabled} onClick=${versionCtl.onOpen}
              aria-label=${t('游戏版本：{name}', { name: versionLabel(curVersion) })}
              title=${versionCtl.editable ? t('发起切换版本') : t('由创建者发起')}><${Icon} name="book" /><span>${versionLabel(curVersion)}</span></button>
          <//>` : null}
          <button type="button" class=${`rs-pill__gear${opts ? ' is-on' : ''}`} onClick=${() => { setBandSeat(null); setOpts((v) => !v); }} title=${t('同盟设置')} aria-label=${t('同盟设置')} aria-expanded=${opts ? 'true' : 'false'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 2h3.4l.5 2.6 1.9.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.9 2.6.5v3.4l-2.6.5-.8 1.9 1.5 2.2-2.4 2.4-2.2-1.5-1.9.8-.5 2.6h-3.4l-.5-2.6-1.9-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.9L2 13.7v-3.4l2.6-.5.8-1.9-1.5-2.2 2.4-2.4 2.2 1.5 1.9-.8zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" fill-rule="evenodd" /></svg>
          </button>
          ${optsShown ? html`<${RoomOptions} room=${room} facts=${facts} myId=${me.playerId} busy=${busy} online=${online} variant=${variant}
            version=${versionCtl}
            onMaxSeats=${setMaxSeats} onDuckStack=${setDuckStack} onAiTakeover=${setAiTakeover} onAiLast=${setAiLast} onConsole=${setConsole} onVariant=${setVariant} onClose=${() => setOpts(false)} leaving=${optsLeaving} />` : null}
        </div>
      </div>
      <div class="rs-foot__right">
        ${facts.isHost && searchable && facts.emptySeats > 0 && !searching
          ? html`<button type="button" class="rs-search" disabled=${!online || busy === 'match'} onClick=${queueMatch}>
              <${Icon} name="search" />${t('开始搜寻')}${busy === 'match' ? html`<${Spinner} size="sm" />` : null}</button>` : null}
        ${facts.isHost
          ? html`<button type="button" class="proto-start rs-go" disabled=${!facts.canStart || !online || busy === 'start'} onClick=${start}
              title=${facts.canStart ? undefined : !facts.contentReady ? t('仍有博士未载入房间的插件内容') : t('仍有博士未准备就绪')}>
              <span class="proto-start__mark" aria-hidden="true"><span class="proto-start__rook"><i>[</i><${Icon} name="rook" /><i>]</i></span><small>STRONGHOLD<br />PROTOCOL</small></span>
              <span class="proto-start__label">${busy === 'start' ? html`<${Spinner} size="sm" />` : null}${coop ? t('协议启动') : t('开始模拟')}</span>
              <span class="proto-start__deco" aria-hidden="true"></span></button>`
          : facts.spectating
            ? html`<button type="button" class="proto-start rs-go" disabled=${true}><span class="proto-start__label"><${Icon} name="eye" />${t('观战中')}</span></button>`
          : html`<button type="button" class=${`proto-start rs-go${myReady ? ' is-ready' : ''}`} disabled=${!online || !facts.mine || busy === 'ready' || (!myReady && facts.myContent !== 'ready')} onClick=${toggleReady}
              title=${!myReady && facts.myContent !== 'ready' ? t('房间的插件内容载入并通过校验后才能准备') : myReady ? t('再次点击取消就绪') : undefined}>
              <span class="rs-go__box" aria-hidden="true">${myReady ? html`<${Icon} name="check" />` : null}</span>
              <span class="proto-start__label">${busy === 'ready' ? html`<${Spinner} size="sm" />` : null}${myReady ? t('已就绪') : t('准备就绪')}</span>
              <span class="proto-start__deco" aria-hidden="true"></span></button>`}
      </div>
    </footer>

    ${offerShown ? html`<div class="rs-offer brackets" role="status">
      <div class="rs-offer__head"><${MicroLabel}>MATCH FOUND<//><h2>${t('队友已集结')}</h2></div>
      <p>${t('全员确认后直接开局；超时未确认则继续等待队友')}</p>
      <${Button} variant="primary" icon="check" disabled=${!online || !!busy} loading=${busy === 'accept-match'}
        onClick=${acceptMatch}>${t('确认入场')}<//>
    </div>` : null}
    ${searchShown ? html`<${SearchPanel} class=${`rs-searchpanel${searchLeaving ? ' is-leaving' : ''}`} elapsed=${searchElapsed}
      onStop=${facts.isHost ? cancelMatch : null} stopping=${busy === 'cancel-match'}
      note=${facts.isHost ? t('搜寻期间可随时直接开始模拟') : t('创建者正在搜寻队友')}
      tags=${[{ key: 'mode', label: t('精确搜寻'), icon: html`<${Icon} name="search" />` },
        { key: 'diff', label: difficultyLabel(room.difficulty), color: DIFFICULTY_COLORS[room.difficulty], icon: html`<${DifficultyIcon} difficulty=${room.difficulty} />` }]} />` : null}
    ${foundShown ? html`<${FoundPanel} class=${foundLeaving ? 'is-leaving' : ''} seats=${facts.seats.length} text=${t('同盟集结完毕')} />` : null}
    ${picking ? html`<${CardPicker} current=${myCard} list=${cardList} m=${m} onPick=${pickCard} onClose=${() => setPicking(false)} />` : null}
    ${protoShown ? html`<${RoomProtocol} room=${room} variant=${variant} busy=${busy} onClose=${() => setPicker(false)} onPick=${setDifficulty} leaving=${protoLeaving} />` : null}
  </div>`;
}

/** Persistent across room/game routes, including spectators who never consent. */
export function TrustedNotice() {
  const state = useStore(s => s);
  const room = state.room, cs = room?.content?.cs, trusted = room?.content?.trusted;
  const seat = room?.seats?.find(s => s && s.playerId === state.me?.playerId);
  const [dismissed,setDismissed] = useState(null);
  const [busy,setBusy] = useState(false);
  const [review,setReview] = useState(false);
  const choose = async accept => {
    setBusy(true);
    try {
      if (seat) await net.request('room.consent',{cs,accept});
      rememberScriptConsent(cs,accept);
      setDismissed(cs); setReview(false);
      if (accept && trusted.plugins.some(p => p.permissions.includes('trusted.page'))) {
        const url = new URL(location.href); url.searchParams.set('cs',cs); url.searchParams.set('room',room.code);
        location.assign(url.href); return;
      }
      store.set({room:{...store.get().room}}); // wake the content loader after local persistence
    } catch (e) { toastError(e); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (trusted && seat && hasScriptConsent(cs) && !trusted.consent?.[seat.seat] && !room.inMatch) {
      net.request('room.consent',{cs,accept:true}).catch(toastError);
    }
  },[cs,seat?.seat,!!trusted?.consent?.[seat?.seat]]);
  if (!trusted) return null;
  return html`<aside class="trusted-banner" data-testid="trusted-banner">
    <strong>${t('受信任插件')}</strong>
    <button onClick=${() => setReview(true)}>${t('查看风险与同意状态')}</button>
    <${Modal} open=${review || (dismissed !== cs && !hasScriptConsent(cs))} title=${t('受信任插件')} tone="red" closeOnBackdrop=${false}
      onClose=${() => room.inMatch ? setReview(false) : choose(false)} actions=${html`<${Button} disabled=${busy} onClick=${() => choose(false)} data-testid="script-decline">${t('拒绝')}<//>
        <${Button} disabled=${busy} onClick=${() => choose(true)} data-testid="script-accept">${t('同意运行')}<//>`}>
      <p>${t('它可以完全控制你的游戏页面')}</p>
      <p>${t('仅在你信任所有作者及以下代码时同意。换了内容组合需要重新同意。')}</p>
      <ul>${trusted.plugins.map(p => html`<li key=${p.id}><strong>${p.id} ${p.version}</strong>
        <p>${t('作者：{authors}',{authors:(p.authors || []).join(', ') || '—'})}</p>
        <p class="trusted-hash">SHA-256: ${p.hash}</p><p>${t('权限：{permissions}',{permissions:p.permissions.join(', ')})}</p></li>`)}</ul>
    <//>
  </aside>`;
}
