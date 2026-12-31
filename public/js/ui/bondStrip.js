import { hasTerminalTheme, isClosureUI, usesTerminalUI } from './uiThemes.js';
import { useClosureBondFx, ClosureBondPalette, ClosureBondMarks } from './acClosureBonds.js';
// Bond strip (active-bond discs under the top bar) and the bond detail popup: the key facts first (user playtest #2
// item 9: name, members in play / next threshold, layers, reached tier and its threshold row, the current effect with
// layer-resolved numbers), then the full description and the member list with owned / on-board state — operators that
// are members through 变形同构体 included (tagged 同构, gameLogic bondMembers; such a row opens the wearer's card with its
// items: the pair and the granted chip), so the list's count agrees with 在场 (a bond the mode never activates says
// 本局禁用 — gameLogic modeOffBonds). A core bond whose count holds 调和's +1 (the view entry's `harmony`, sent by the
// server — server/match/bondsMeta.js; never re-derived here) says so: 在场 n（含调和 +1）, and a 调和 row heads the member
// list naming the 调和 operators on that board (gameLogic harmonyMembers: 缪尔赛思 …; a tap opens the first one's card) —
// the +1 used to read as a miscount (GitHub issue #1, DESIGN §21.26). Opened from the detail panel's bond chips it docks
// beside that panel (`beside`: the panel's side).
// Research 06 §11.1: round mint discs, stack count over the disc, name below, sorted by stacks; grey =
// present but inactive; in 联防 / boss rounds the strip is dimmed ("层数叠加已禁用"). A bond the mode never activates
// that the player has members of (the server's `off` entry — server/match/bondsMeta.js offBondCounts: 标准's 投资人 奇迹
// 突袭 独行 …) comes last as a grey disc with ✕ and 本局禁用 under it instead of its count (community reports
// 「投资人等在休整区就能生效的盟约不生效」 / 「…不会触发斯卡蒂与异德的突袭」: the bond just vanished, 0.1.3). The popup's 成员
// header counts the hand members too for a bond that counts the hand (投资人 远见 奇迹: gameLogic memberHeadCount), as 在场
// already did.
// Watching a teammate (DESIGN §20.15, ui/watchBonds.js) the strip and the popup show THAT player's bonds and layers:
// the strip carries an amber "👁 name" tag (`owner`, the observing pill's spelling, research 09 §3.1) and amber rings,
// the popup a "👁 name 的盟约" line; its member list reads the teammate's operators on the field — in prep their bench
// too, counted like their own popup counts it (ui/watchBonds.js ownerBoard: hand / temp by the scout's `area`, GitHub
// #385); a battle sends no bench.
// 0.2.0 补位: a member the player fields as its stand-in (the own m.private.standIns; a teammate's unit that says so —
// UnitInfo `standInFor`) is drawn as the stand-in — avatar, name, a small 「替补」 mark on the thumbnail — and its row
// opens the stand-in's card (gameLogic memberStandIn; the owner's recall of the official mode, 2026-10-06).
// 0.2.1 自选编队 (the owner's report of 2026-10-07): each 自选 pick of the player (m.private.diy) is a row of every bond its
// operator carries — the operator's name and portrait with the 「自选」 tag, dimmed until owned (not bought, or not in the
// shop yet), ✕ when all its bonds are off this match (m.private.diyBanned) — and opens the operator's card; a watched
// teammate's 自选 pieces on the field are rows too (their picks are not sent), opening THEIR operator's card (the unit's
// pick goes with onMember: never the empty 甄选干员 slot's card). A 自选 piece that is a member through 变形同构体 shows its
// operator too, with the 「同构」 tag (#846: it showed the empty slot's 「甄」).

import { cloneElement } from '../../vendor/preact.module.js';
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { useHorizontalDrag } from './horizontalDrag.js';
import { html, BondDisc, Icon, MicroLabel, Tooltip, roman } from './components.js';
import { RichText, UnitThumb, BondGlyph, GIcon } from './gameComponents.js';
import { sortBonds, bondMembers, nextThreshold, bondTier, harmonyMembers, HARMONY_BOND, memberHeadCount, briefingBondTip, diyGetter, diyRecordFor, memberStandIn, standInForText } from './gameLogic.js';
import { formatBondEffect } from './richText.js';
import { bondIconUrl, initialSpriteUrl, uiUrl } from './assetUrls.js';
import { data } from '../data.js';
import { bondDisplayStage } from './gameLogic/bonds.js';
import { t, tc, tParts, tName } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

// Native theme ring sprites encode progress toward the first threshold: `bond_board/<N>_<k>` fills k of N segments. The
// official bond icon view item draws a grey "total" track (bg_total) under the white progress ring (bg_actual,
// ac_n_initial/scenes/bond_icon_view_item.json), so the strip wants the full `<N>_<N>` sprite behind the partial one;
// with no progress the white ring is not drawn at all (there is no `1_0`/ `N_0` sprite in the export).
export function bondBoardKeys(count, thresholds, active) {
  const need = Math.max(1, Number(thresholds?.[0]) || 1);
  const n = Math.min(4, need);
  const total = `${n}_${n}`;
  if (active) return { n, k: n, actual: total, total };
  const have = Math.max(0, Number(count) || 0);
  const k = Math.max(0, Math.min(n - 1, need <= 4 ? have : Math.floor(have * 4 / need)));
  return { n, k, actual: n === 1 || k <= 0 ? null : `${n}_${k}`, total };
}

/** The filled-segment key alone (`actual`, or '1_0' when nothing is filled) — kept for callers that want one name. */
export function bondBoardKey(count, thresholds, active) {
  return bondBoardKeys(count, thresholds, active).actual || '1_0';
}

/**
 * The stage reached, drawn by the strip disc (2026-11-28): a bare white bar in the ring's 12 o'clock gap on the initial
 * HUD (one bar per stage), the corner tag on the other profiles, and 阶段 I / II in the popup. The stage is capped at
 * the first threshold — the members that activate the bond — so an untouched bond still reads I, and the third-stage
 * bond reads III. (It used to print "stage / threshold" as a fraction.)
 */
export function bondTierTag(count, tier, thresholds) {
  const win = Math.max(1, Number(thresholds?.[0]) || 1);
  const reached = Math.max(1, Number(tier) || thCount(count, thresholds) || 1);
  return { shown: Math.min(win, reached), win, max: reached >= win };
}

function thCount(count, thresholds) {
  const have = Math.max(0, Number(count) || 0);
  return (Array.isArray(thresholds) ? thresholds : []).filter((n) => have >= n).length;
}

/**
 * The strip's stage mark on the initial HUD (2026-11-28, against the official capture): a bare white bar standing in the
 * ring's 12 o'clock gap, one bar per stage reached — I for the first, II for the second. It renders inside the disc
 * (BondDisc's children, ui/components.js) so `--disc` anchors it to the ring's top edge instead of a rem offset guessed
 * from the slot; ui-themes/20261113/initial/css/screens/game.css draws the bars. Closure and ursus keep their own tags.
 */
function StageMark({ stage }) {
  return html`<span class="bslot__count" data-stage=${stage} aria-hidden="true">
    ${Array.from({ length: Math.max(1, Math.min(4, stage)) }, (_, i) => html`<i key=${i}></i>`)}
  </span>`;
}

/** The "👁 name" tag of a teammate's strip (DESIGN §20.15). */
function OwnerTag({ owner }) {
  return html`<span class="bstrip__owner" title=${t('正在查看 {owner} 的盟约', { owner })} data-owner=${owner}>
    <${GIcon} name="eye" class="bstrip__eye" /><${MicroLabel}>${owner}</${MicroLabel}>
  </span>`;
}

function BondScroller({ count, children }) {
  const viewport = useRef(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const update = () => {
      // sub-pixel overflow (fractional DPR, the discs' rings) must not count as "more to scroll": a 6 px slop keeps the
      // edge fade off a strip that fits — it used to sit on top of the last disc as a black block on a phone (2026-10-29)
      const SLOP = 6;
      const left = el.scrollLeft > SLOP;
      const right = el.scrollWidth - el.scrollLeft - el.clientWidth > SLOP;
      setEdges((old) => old.left === left && old.right === right ? old : { left, right });
    };
    // A render can resize the observed slots too. Update after observer delivery, so those changes are measured in the
    // next frame rather than producing "ResizeObserver loop completed with undelivered notifications" during prep.
    let frame = null;
    const observer = new ResizeObserver(() => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => { frame = null; update(); });
    });
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    el.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
      el.removeEventListener('scroll', update);
    };
  }, [viewport, count]);
  useHorizontalDrag(viewport);
  return html`<div class=${cx('bstrip-scroll', edges.left && 'is-left', edges.right && 'is-right')}>
    ${cloneElement(children, { ref: viewport })}
  </div>`;
}
/**
 * @param {{ bonds: any[], layersDisabled?: boolean, onOpen:(bondId:string)=>void, openId?: string|null,
 *   owner?: string|null }} props — owner: the watched teammate's name (null = your own bonds)
 */
export function BondStrip({ bonds, layersDisabled = false, onOpen, openId = null, owner = null }) {
  const props = { bonds, layersDisabled, onOpen, openId, owner };
  return isClosureUI() ? html`<${ClosureBondStrip} ...${props} />` : BondStripContent(props);
}

function ClosureBondStrip(props) {
  const sorted = sortBonds(props.bonds, (id) => data.lookup('bonds', id)).map(entry => {
    const bond = data.lookup('bonds', entry.bondId);
    return { ...entry, tier: bondDisplayStage(bond, entry, data.lookup('effects', bond?.effectKey)) };
  });
  const bursts = useClosureBondFx(sorted, { enabled: true, owner: props.owner, layersDisabled: props.layersDisabled });
  return html`<${BondStripContent} ...${props} bursts=${bursts} />`;
}

function BondStripContent({ bonds, layersDisabled = false, onOpen, openId = null, owner = null, bursts = new Map() }) {
  const sorted = sortBonds(bonds, (id) => data.lookup('bonds', id));
  const closure = isClosureUI();
  // The initial HUD and the Ursus skin both put the stage mark in the ring's gap (StageMark); Closure has its own rank mark.
  const officialStage = !closure;
  if (!sorted.length) return null;
  const m = data.get('assets');
  const initial = hasTerminalTheme();
  const themed = usesTerminalUI();
  // The Ursus skin's SVG ring carries its own wider 12 o'clock opening (ui/components.js BondDisc ringGap); the terminal
  // profiles keep the 9-unit default (their ring is the bond_board sprite / the same SVG fallback).
  const ringGap = themed ? undefined : 12;
  const strip = html`<div tabindex="0" class=${cx('bstrip', closure && 'bstrip--closure', layersDisabled && 'is-frozen', owner && 'is-other')} role="list"
      aria-label=${owner ? t('{owner} 的盟约', { owner }) : t('我的盟约')} data-owner=${owner || null}>
    ${closure ? html`<${ClosureBondPalette} />` : null}
    ${owner ? html`<${OwnerTag} owner=${owner} />` : null}
    ${sorted.map((b) => {
      const rec = data.lookup('bonds', b.bondId);
      const th = Array.isArray(b.thresholds) && b.thresholds.length ? b.thresholds : rec?.thresholds || [];
      const ring = bondBoardKeys(b.off ? 0 : b.count, th, !b.off && !!b.active);
      if (b.off) {
        // a bond the mode never activates, with members: the briefing's grey ✕ disc, no stack count, 本局禁用 under it
        const name = rec?.name || b.bondId;
        return html`<div key=${b.bondId} role="listitem" data-bond=${b.bondId} data-off="1"
            class=${cx('bslot', 'is-off', openId === b.bondId && 'is-open')}>
          <${BondDisc} name=${name} icon=${themed ? uiUrl(m, `bond_icon/icon_${b.bondId}`) || bondIconUrl(m, b.bondId) : bondIconUrl(m, b.bondId)} board=${null}
            boardTotal=${initial ? initialSpriteUrl(ring.total) : null} members=${0} requiredMembers=${th[0] || 1} active=${false}
            disabled=${true} size="sm" showName=${true} layersDisabled=${layersDisabled} onClick=${() => onOpen(b.bondId)}
            title=${t('{tip} · {n} 名成员', { tip: briefingBondTip(name, 'off'), n: b.count ?? 0 })} />
          <span class="bslot__count bslot__off">${t('本局禁用')}</span>
        </div>`;
      }
      const next = nextThreshold(b.count ?? 0, th);
      const stage = bondDisplayStage(rec, b, data.lookup('effects', rec?.effectKey));
      const tag = bondTierTag(b.count, b.tier, th);
      return html`<div key=${b.bondId} role="listitem" data-bond=${b.bondId} data-harmony=${b.harmony > 0 ? b.harmony : null}
          class=${cx('bslot', b.active && 'is-active', openId === b.bondId && 'is-open')}>
        ${closure ? html`<${ClosureBondMarks} active=${!!b.active} tier=${stage} burst=${bursts.get(b.bondId)} />` : null}
        <${BondDisc} name=${rec?.name || b.bondId} icon=${themed ? uiUrl(m, `bond_icon/icon_${b.bondId}`) || bondIconUrl(m, b.bondId) : bondIconUrl(m, b.bondId)}
          board=${ring.actual && (initial ? initialSpriteUrl(ring.actual) : themed ? uiUrl(m, `bond_board/${ring.actual}`) : null)}
          boardTotal=${initial && !b.active ? initialSpriteUrl(ring.total) : null} layers=${rec?.noStack ? undefined : b.layers ?? 0}
          members=${b.count ?? 0} requiredMembers=${th[0] || 1} tier=${b.tier ?? 0} maxTier=${Math.max(1, th.length)} active=${!!b.active} size="sm" showName=${true}
          ringGap=${ringGap} layersDisabled=${layersDisabled} onClick=${() => onOpen(b.bondId)}
          title=${`${rec?.name || b.bondId} ${b.count ?? 0}/${next ?? th[th.length - 1] ?? '-'}${b.harmony > 0 ? t('（含调和 +{harmony}）', { harmony: b.harmony }) : ''}`}>
          ${b.active && initial ? html`<span class="bslot__rank" data-stage=${stage} aria-hidden="true">${roman(stage)}</span>` : null}
          ${b.active && officialStage && !initial ? html`<${StageMark} stage=${tag.shown} />` : null}
        <//>
        ${b.active && !officialStage ? html`<span class=${cx('bslot__count', 'num', tag.max && 'is-max')}>${roman(tag.shown)}</span>` : null}
      </div>`;
    })}
  </div>`;
  const content = html`<${BondScroller} count=${sorted.length}>${strip}<//>`;
  return layersDisabled ? html`<${Tooltip} text=${t('层数叠加已禁用')} placement="bottom">${content}<//>` : content;
}

/**
 * Bond detail popup.
 * @param {{ bondId: string, entry?: any, priv?: any, banned?: string[], onClose: Function,
 *   onMember?: (chessId:string, items?:string[]|null, standInFor?:string|null, diy?:any)=>void,
 *   place?: 'left'|'beside'|'besideR'|'right'|'center'|null, over?: boolean, beside?: 'left'|'right'|null, owner?: string|null, off?: boolean, wide?: boolean }} props —
 *   `place`: where it opens (gameLogic bondPopupPlace; `beside: 'left'` = the older spelling of 'beside'); `over`: above the
 *   detail card; `owner`: the watched teammate's name (`entry` / `priv` are then theirs: ui/watchBonds.js); `onMember`
 *   gets a 变形同构体 row's item ids too (its card shows the pair and the granted chip), null for a plain member, and a
 *   stand-in row's `standInFor` (0.2.0 补位: a teammate's card then shows the stand-in too), and a teammate's 自选 row's
 *   pick (`diy`, its unit's: the card composes their operator; the own rows' card reads m.private.diy); `off`: the
 *   mode never activates this bond (gameLogic modeOffBonds — 标准's 10 inactive bonds): 本局禁用 instead of 未激活, with a
 *   note, no 在场 count and no 当前效果 block (its numbers would promise an effect the mode never gives; the bond text stays).
 *   `entry.harmony` (the server's bond views: the +1 调和 added to `count`): 在场 n（含调和 +1） and the 调和 row
 */
export function BondPopup({ bondId, entry, priv, banned = [], onClose, onMember, place = null, over = false, beside = null, owner = null, ownerId, off = false, morphMode = 'official', wide = false }) {
  const b = data.lookup('bonds', bondId);
  if (!b) return null;
  const count = entry?.count ?? 0;
  const layers = entry?.layers ?? 0;
  const th = Array.isArray(entry?.thresholds) && entry.thresholds.length ? entry.thresholds : b.thresholds || [];
  const tier = off ? 0 : entry?.tier ?? bondTier(count, th, b.maxCount);
  const active = !off && (entry ? !!entry.active : tier > 0);
  const stage = bondDisplayStage(b, { ...entry, count, layers, tier, active, off }, data.lookup('effects', b.effectKey));
  const stageBadge = stage > 0 ? html`<span class="bpop__stage">${t('阶段 {tier}', { tier: roman(stage) })}</span>` : null;
  // (自选 pieces are their operators: the own ones by m.private.diy, a watched teammate's by the pick its unit carries)
  const dd = { chess: data.get('chess'), backups: data.get('backups') };
  const getChess = diyGetter((id) => data.lookup('chess', id), priv, dd);
  const pieceRecord = (p) => (p && p.diy && typeof p.diy === 'object' ? diyRecordFor(data.lookup('chess', p.id), p.diy, dd) : null) || getChess(p.id);
  const members = bondMembers(b, priv, banned, getChess, (id) => data.lookup('items', id), pieceRecord, morphMode);
  // 补位: the stand-in a row shows (a 自选 row — a member, or one through 变形同构体 with its record `rec` — is its operator already)
  const rawChess = (id) => data.lookup('chess', id);
  const siOf = (mb) => (mb.diy || mb.rec ? null : memberStandIn(priv, rawChess(mb.id), data.get('backups'), rawChess));
  const countsHand = entry?.countsHand ?? b.countsHand;
  const next = nextThreshold(count, th);
  const hasNow = !off && !!(b.effectDescRaw || b.effectDesc);
  const at = place || (beside === 'left' ? 'beside' : 'left');
  const assets = data.get('assets');
  // 调和's +1 in this count (the server's word), and the 调和 operators on that board who give it
  const harmony = !off && Number.isInteger(entry?.harmony) && entry.harmony > 0 ? entry.harmony : 0;
  const harmonyBy = harmony ? harmonyMembers(priv, getChess).map((x) => {
    const si = memberStandIn(priv, rawChess(x.id), data.get('backups'), rawChess);
    return si ? { ...x, name: si.name } : x;
  }) : [];
  const harmonyName = data.lookup('bonds', HARMONY_BOND)?.name || tName('调和');
  const harmonyText = harmonyBy.length ? t('{names} 在场：核心盟约激活人数 +{harmony}', { names: harmonyBy.map((x) => x.name), harmony })
    : t('{harmonyName}已激活：核心盟约激活人数 +{harmony}', { harmonyName, harmony });
  const sections = html`
    ${off ? html`<p class="bpop__off" role="note">${t('本模式下该盟约不会激活（其干员仍可能因所属的其他盟约出现）')}</p>` : null}
    ${!wide ? html`<div class="bpop__tiers">
      ${th.map((n, i) => html`<span key=${i} class=${cx('bpop__tier', i < tier && 'is-on')}><b class="num">${n}</b><small>${b.maxCount != null ? t('名及以下') : tc('bond-threshold', '名')}</small></span>`)}
    </div>` : null}
    ${hasNow ? html`<section class="bpop__sec bpop__sec--now">
      <h4>${t('当前效果')} ${b.noStack ? null : html`<small class="num">${t('（{layers} 层）', { layers })}</small>`}</h4>
      <${RichText} as="p" text=${formatBondEffect(b, layers)} class="bpop__desc" />
    </section>` : null}
    <section class=${cx('bpop__sec', 'bpop__sec--full', hasNow && 'has-current')}>
      <h4>${t('盟约效果')}</h4>
      <${RichText} as="p" text=${b.descRaw || b.desc} class="bpop__desc" />
    </section>
    <section class="bpop__sec bpop__sec--members">
      <h4>${t('成员')} <small>${memberHeadCount(members, countsHand)}/${members.length}</small></h4>
      ${harmony ? (harmonyBy.length
        ? html`<button type="button" class="bpop__harmony" data-harmony=${harmony} title=${harmonyText} onClick=${() => onMember?.(harmonyBy[0].id, null)}>
          <${BondGlyph} bondId=${HARMONY_BOND} /><b>${harmonyName} +${harmony}</b><span>${harmonyText}</span></button>`
        : html`<div class="bpop__harmony" role="note" data-harmony=${harmony} title=${harmonyText}>
          <${BondGlyph} bondId=${HARMONY_BOND} /><b>${harmonyName} +${harmony}</b><span>${harmonyText}</span></div>`) : null}
      <div class="bpop__members">
        ${members.map((mb) => {
          const si = siOf(mb);
          const name = si ? si.name : mb.name;
          const items = mb.granted && Array.isArray(mb.items) ? mb.items : null;
          return html`<button key=${mb.id} type="button" class=${cx('bpop__member', mb.onBoard && 'is-on', mb.owned && !mb.onBoard && 'is-owned', mb.banned && 'is-banned', mb.granted && 'is-granted', si && 'is-standin')}
              onClick=${() => (si ? onMember?.(mb.id, items, si.standInFor) : mb.pick ? onMember?.(mb.id, items, null, mb.pick) : onMember?.(mb.id, items))}
              data-granted=${mb.granted ? '1' : null} data-standin=${si ? si.charId : null} data-diy=${mb.diy ? mb.rec?.charId || '1' : null}
              title=${`${name}${si ? t('（{note}）', { note: standInForText(mb.name) }) : ''}${mb.granted ? t('（变形同构体：视为本盟约成员）') : ''}${mb.banned ? t('（本局禁用）') : mb.onBoard ? t('（在场）') : mb.owned ? t('（整备区）') : ''}`}>
            <${UnitThumb} kind="chess" id=${mb.id} ownerId=${ownerId ?? priv?.playerId} size="sm" dim=${!mb.owned || mb.banned} rec=${si || mb.rec || null} title=${name} showTier=${!wide} />
            ${wide ? html`<b class="bpop__member-tier">${roman(mb.tier)}</b>` : null}
            <span class="bpop__mname">${name}</span>
            ${mb.banned ? html`<span class="bpop__ban"><${Icon} name="close" /></span>` : null}
            ${mb.granted ? html`<span class="bpop__iso" aria-hidden="true">${t('同构')}</span>` : null}
            ${mb.diy ? html`<span class="bpop__iso bpop__diy" data-diy="1" aria-hidden="true">${t('自选')}</span>` : null}
          </button>`;
        })}
      </div>
    </section>
  `;
  return html`<div class=${cx('bpop', 'brackets', `bpop--${at}`, wide && 'bpop--wide', active && 'is-active', over && 'is-over', owner && 'is-other')} data-place=${at} data-owner=${owner || null} data-tier=${stage}
      role="dialog" aria-label=${owner ? t('{owner} 的盟约：{name}', { owner, name: b.name }) : t('盟约：{name}', { name: b.name })}>
    <button type="button" class="bpop__close" aria-label=${t('关闭')} onClick=${onClose}><${Icon} name="close" /></button>
    ${wide && active ? html`<span class="bpop__watermark" aria-hidden="true"><${BondGlyph} bondId=${bondId} /></span>` : null}
    ${wide ? html`<header class="bpop__summary">
      <${BondDisc} name=${b.name} icon=${(usesTerminalUI() && uiUrl(assets, `bond_icon/icon_${bondId}`)) || bondIconUrl(assets, bondId)}
        members=${off ? 0 : count} requiredMembers=${th[0] || 1} active=${active} disabled=${off} size="sm" showName=${false} />
      <div class="bpop__summary-title"><h3>${b.name}</h3>
        ${owner ? html`<span class="bpop__owner">${t('{owner} 的盟约', { owner })}</span>` : null}
        <div class="bpop__facts bpop__activation">
          <span class=${cx('bpop__status', active && 'is-active')} title=${harmony ? harmonyText : undefined}>
            <${Icon} name="users" />
            ${!off ? html`<span>${t('在场')} <b class="num">${count}</b>/${th[0] || 1}
              ${harmony ? html`<small class="bpop__hnote" data-harmony=${harmony}>${t('（含{harmonyName} +{harmony}）', { harmonyName, harmony })}</small>` : null}</span>` : null}
            ${active ? html`<${Icon} name="check" />` : html`<b>${off ? t('本局禁用') : t('未激活')}</b>`}
            ${countsHand ? html`<small>${t('（含整备区）')}</small>` : null}
          </span>
          ${stageBadge}
        </div>
      </div>
      ${b.noStack ? null : html`<span class="bpop__layers">${t('层数')} <b>${layers}</b></span>`}
    </header>` : null}
    ${!wide ? html`<header class="bpop__head">
      <div class=${cx('bpop__disc', active && 'is-active')}><${BondGlyph} bondId=${bondId} /></div>
      <div class="bpop__titles">
        <${MicroLabel} tone="mint">${b.isCore ? t('CORE BOND // 核心盟约') : t('ADD-ON BOND // 附加盟约')}</${MicroLabel}>
        ${owner ? html`<span class="bpop__owner"><${GIcon} name="eye" />${tParts('{owner} 的盟约', { owner: html`<b>${owner}</b>` })}</span>` : null}
        <h3 class="bpop__name">${b.name}</h3>
        <div class="bpop__facts">
          ${off ? null : html`<span>${t('在场')} <b class="num">${count}</b>${next != null ? html`<small class="num">/${next}</small>` : null}${countsHand ? html`<small>${t('（含整备区）')}</small>` : null}${harmony ? html`<small class="bpop__hnote" data-harmony=${harmony}>${t('（含{harmonyName} +{harmony}）', { harmonyName, harmony })}</small>` : null}</span>`}
          ${b.noStack ? html`<span>${t('层数不显示')}</span>` : html`<span>${t('层数')} <b class="num t-mint">${layers}</b></span>`}
          ${stageBadge || html`<span class="t-lo">${off ? t('本局禁用') : t('未激活')}</span>`}
        </div>
      </div>
    </header>` : null}
    ${wide ? html`<div class="bpop__scroll" key=${bondId}>${sections}</div>` : sections}
  </div>`;
}
