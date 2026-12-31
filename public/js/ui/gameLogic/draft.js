// ui/gameLogic/draft.js — 机变 and band-draft normalisation. Re-exported from ../gameLogic.js.

import { isObj } from './shared.js';
import { PHASE } from '../../../../shared/constants.js';
import { t } from '../../../../shared/i18n.js';
import { data } from '../../data.js';

// ---- 机变 / band draft normalisation ----------------------------------------------------------------------

/** The viewer's fixed pool group, else the first one (single-group rooms and legacy frames have none). */
function draftGroupOf(stage, myId) {
  if (!Array.isArray(stage?.groups) || !stage.groups.length) return null;
  return stage.groups.find((g) => Array.isArray(g.playerIds) && g.playerIds.includes(myId)) || stage.groups[0];
}

/**
 * Normalise m.public.draft ({order, turn, picks, skips?}) — tolerant of index/playerId turns and
 * object/array picks. With fixed pool groups, the viewer reads its own group's parallel draft; `groups`
 * keeps every page for badges and read-only views.
 * @param {any} draft
 * @param {any[]} [players]
 * @param {string|null} [myId]
 * @returns {{ order: string[], turnPid: string|null, picks: Map<string,string>, skipsLeft: Map<string, number>, done: boolean,
 *   groupId: number|null, groups: any[]|null }}
 */
export function normalizeDraft(draft, players = [], myId = null) {
  const ids = (Array.isArray(players) ? players : []).filter(isObj).map((p) => p.playerId);
  const group = draftGroupOf(draft, myId);
  const source = group || draft;
  const order = Array.isArray(source?.order) && source.order.length ? source.order.filter((x) => typeof x === 'string') : ids;
  let turnPid = null;
  if (typeof source?.turn === 'string') turnPid = source.turn;
  else if (Number.isInteger(source?.turn) && source.turn >= 0 && source.turn < order.length) turnPid = order[source.turn];
  const picks = new Map();
  const src = source?.picks;
  if (Array.isArray(src)) {
    src.forEach((v, i) => {
      if (typeof v === 'string' && order[i]) picks.set(order[i], v);
      else if (isObj(v) && typeof v.playerId === 'string' && typeof v.bandId === 'string') picks.set(v.playerId, v.bandId);
    });
  } else if (isObj(src)) {
    for (const [k, v] of Object.entries(src)) if (typeof v === 'string' && v) picks.set(k, v);
  }
  const skipsLeft = new Map();
  const sk = source?.skipsLeft ?? source?.skips;
  if (isObj(sk)) for (const [k, v] of Object.entries(sk)) if (Number.isFinite(v)) skipsLeft.set(k, v);
  const done = order.length > 0 && order.every((pid) => picks.has(pid));
  return { order, turnPid, picks, skipsLeft, done, groupId: group?.id ?? null, groups: Array.isArray(draft?.groups) ? draft.groups : null,
    turnDeadline: Number(source?.turnDeadline) || 0, turnSeconds: Number(source?.turnSeconds) || 0, untimed: !!source?.untimed };
}

/**
 * The draft as it ended, for the draft screen screens/game.js keeps on 已选定策略 a moment after BAND_DRAFT (PR #643):
 * the last BAND_DRAFT snapshot with every pick filled in from the players' `bandId` (the pick that ended the draft
 * arrives with the next phase, when m.public.draft is gone) and no turn or countdown left.
 * @param {any} last the last public state of BAND_DRAFT
 * @param {any} pub the public state now
 */
export function heldDraftPub(last, pub) {
  const players = Array.isArray(pub?.players) ? pub.players : last.players;
  const picks = { ...(last.draft?.picks || {}) };
  for (const p of Array.isArray(players) ? players : []) if (p && p.bandId && !picks[p.playerId]) picks[p.playerId] = p.bandId;
  return { ...last, players, deadline: 0, draft: { ...last.draft, picks, turn: null, turnDeadline: 0 } };
}

/**
 * Normalise m.public.sp ({family, cards, turn, picks, order?}).
 * Cards: string ids or objects; picks: {playerId: cardIdx} | [{playerId, idx}] | card.takenBy.
 * With fixed pool groups, the viewer reads its own group's six-card page.
 * @param {any} sp
 * @param {any[]} [players]
 * @param {string|null} [myId]
 */
export function normalizeSp(sp, players = [], myId = null) {
  if (!isObj(sp)) return null;
  const ids = (Array.isArray(players) ? players : []).filter(isObj).map((p) => p.playerId);
  const group = draftGroupOf(sp, myId);
  const source = group || sp;
  const order = Array.isArray(source.order) && source.order.length ? source.order.filter((x) => typeof x === 'string') : ids;
  const cards = (Array.isArray(source.cards) ? source.cards : []).slice(0, 6).map((c, idx) => {
    const card = typeof c === 'string' ? { id: c } : isObj(c) ? { ...c } : {};
    return { ...card, idx, takenBy: typeof card.takenBy === 'string' ? card.takenBy : null };
  });
  const takenBy = new Map(); // idx → playerId
  const pickOf = new Map(); // playerId → idx
  const src = source.picks;
  const add = (pid, idx) => {
    if (typeof pid !== 'string' || !Number.isInteger(idx) || idx < 0 || idx >= cards.length) return;
    takenBy.set(idx, pid);
    pickOf.set(pid, idx);
  };
  if (Array.isArray(src)) src.forEach((v, i) => { if (isObj(v)) add(v.playerId, v.idx); else if (Number.isInteger(v) && order[i]) add(order[i], v); });
  else if (isObj(src)) for (const [k, v] of Object.entries(src)) add(k, v);
  if (isObj(source.taken)) for (const [k, v] of Object.entries(source.taken)) add(v, Number(k));
  for (const c of cards) if (c.takenBy) add(c.takenBy, c.idx);
  for (const c of cards) c.takenBy = takenBy.get(c.idx) ?? null;
  let turnPid = null;
  if (typeof source.turn === 'string') turnPid = source.turn;
  else if (Number.isInteger(source.turn) && source.turn >= 0 && source.turn < order.length) turnPid = order[source.turn];
  return {
    family: typeof source.family === 'string' ? source.family : null,
    name: typeof source.name === 'string' && source.name ? source.name : null,
    desc: typeof source.desc === 'string' && source.desc ? source.desc : null,
    untimed: !!source.untimed,
    cards, order, turnPid, pickOf, takenBy, pickedCount: pickOf.size,
    groupId: group?.id ?? null, groups: Array.isArray(sp.groups) ? sp.groups : null,
    turnDeadline: Number(source.turnDeadline) || 0, turnSeconds: Number(source.turnSeconds) || 0,
  };
}

/** Adapt only the recipient's current PREP choice; never write it into the public draft. */
export function normalizePersonalChoice(pub, priv, myId) {
  const choice = priv?.personalChoice;
  if (pub?.phase !== PHASE.PREP || !priv || priv.playerId !== myId || priv.alive === false
    || !choice || choice.round !== pub.round) return null;
  const command = choice.kind === 'command';
  const replacingCommand = command && choice.source === 'item';
  if (command && !replacingCommand && priv.bandId !== 'band_random') return null;
  return {
    ...normalizeSp({ family: command ? 'command' : 'bounty',
      name: replacingCommand ? t('更换指令') : command ? data.lookup('bands', 'band_random')?.name : t('教鞭 · 战术特训'),
      desc: replacingCommand ? t('选择一项') : command ? data.lookup('bands', 'band_random')?.desc : t('请选择一项战术特训'),
      cards: choice.cards, turn: myId, order: [myId], picks: {} }),
    id: choice.id,
    replacingCommand,
  };
}
