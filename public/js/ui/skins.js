// 干员皮肤：客户端状态与同步 (docs/SKINS.md).
//
// Two different things live here, and keeping them apart is what makes the picker honest:
//
//   * the CATALOGUE (shared/skin-catalogue.js, a code module): every outfit the project knows — 276 over 174 operators.
//     It carries no URLs, because an outfit that is not installed has no files to point at.
//   * what is INSTALLED (data/assets.json → chars[charId].skins[officialId]) — the outfits whose models are actually on
//     this server. `availableSkins()` marks which is which, and the picker lists the rest as 未安装.
//
// The choice itself is stored per browser as `{ [chessId]: skinId }` and mirrored to the server through
// `room.skins { choices }` as `{ [charId]: skinId }` — one entry per OPERATOR, which is the key the wire, the
// catalogue and the server's whitelist all use (shared/skins.js). The translation happens in `installSkinsSync`
// below and nowhere else; the local map stays chess-keyed because that is what the 干员调配 roster, the 自选 slots and
// the 商店立绘 choice are keyed by. This one is PUBLIC (unlike the 商店立绘): the server puts it in
// `Match.publicView().players[]` and in every unit of a watched board, which is how a teammate sees your skin.
//
// Upstream 0.3.3's catalogue side: an outfit is whatever the composed manifest offers under `chars[<charId>].skins`,
// and a wear-able one has a model or pictures — picture-only outfits keep the operator's default battle model (B6,
// maintainer option A, 2026-10-18; docs/SKINS.md). The wire key stays the OPERATOR id (`char_498_inside`): the
// manifest groups skins under the operator, and an operator's normal, elite and 自选 pieces are the same operator,
// which is what the renderer's `skinFor` lookup assumes (server/match/match/views.js).

import { createStore, loadPref, savePref } from '../store.js';
import { data } from '../data.js';
import { DIY_PREF, parseStoredDiy } from './diyModel.js';
import { manifestSkinKey, skinById, skinsFor, SKIN_LIMITS } from '../../../shared/skins.js';

const str = (v) => (typeof v === 'string' && v ? v : null);

export const SKINS_PREF = 'skins';
/**
 * The skins store's field names, for the modules that address a choice through them: `SKINS_KEY` holds this browser's
 * `{ [chessId]: skinId }` map (ui/loadoutSync.js installSkinsSync, the room / draft screens that only read a choice)
 * and `SKINS_SYNC_KEY` its sync state.
 */
export const SKINS_KEY = 'entries';
export const SKINS_SYNC_KEY = 'sync';
/**
 * The 商店立绘 choice lives in its own preference (and store field): unlike `skins` it is **local only** — the shop
 * card is private to this browser, so there is nothing to sync and no protocol message for it. Default = the
 * operator's own portrait (ui/assetUrls.js skinPortraitUrl / chessPortraitUrl).
 */
export const PORTRAITS_PREF = 'skinPortraits';
export const SYNC_DEBOUNCE_MS = 500;
export const RETRY_MS = 1500;

/** A stored `{ [chessId]: skinId }` map from one preference key (junk entries dropped, at most SKIN_LIMITS.entries). */
function readPref(pref) {
  return parseStoredSkins(loadPref(pref, null));
}
// B6: maintainer option A (2026-10-18), docs/history/0.3.2.md §35.4. [ASSUMED] The existing E2 and
// illust slots count as pictures too; metadata alone never offers a selectable outfit.
export const skinHasPictures = (skin) => !!skin && ['avatar', 'avatarE2', 'portrait', 'portraitE2', 'illust'].some((key) => str(skin[key]));

/**
 * Display choice for an effective operator body. #686 keeps each seat independent; no viewer choice leaks into
 * another seat. [ASSUMED] Latest public choices (including clears) beat old unit metadata, as in render/app.js.
 * An omitted owner means the local picker; null means an unowned catalogue entry. Official skin_table.charSkins
 * groups pictures by charId; activity_table backupCharId / the DIY pick decides which charId callers pass.
 */
export function ownerSkin(charId, { ownerId, myId = null, players = [], localSkins = {}, chessId = null, baseId = null, skin = null, otherSkins = true } = {}) {
  if (!charId || ownerId === null) return null;
  if (ownerId === undefined) return str(localSkins[baseId] ?? localSkins[chessId] ?? localSkins[charId]);
  if (ownerId !== myId && !otherSkins) return null;
  const owner = players.find((p) => p.playerId === ownerId);
  if (owner) return str(owner.skins?.[charId]);
  return str(skin);
}

/**
 * A stored selection as the store holds it: `{ [charId]: skinId }`, both non-empty strings, at most
 * `SKIN_LIMITS.entries` of them.
 *
 * The cap is the WIRE's own (shared/protocol.js isSkinSelection) and it is applied here because this is the only parse
 * of a stored selection: the store's initial state, every edit (setSkins / setSkin / clearSkin) and what the sync sends
 * (ui/loadoutSync.js installSkinsSync `prepare`) all come through it. Over the limit is not a bigger message the server
 * trims — it is BAD_MSG for the whole `room.skins`, so nothing would be stored and the sync would sit in 'error'
 * (ui/loadoutSync.js installPrefSync). Pairs are kept in insertion order, the way the not-owned list keeps the first ids
 * it can hold (ui/ownershipModel.js cleanIds); only a hand-edited localStorage gets near the limit, and junk that is not
 * a pair does not spend the budget.
 */
export function parseStoredSkins(raw) {
  const out = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [chessId, skinId] of Object.entries(raw)) {
      if (Object.keys(out).length >= SKIN_LIMITS.entries) break;
      if (typeof chessId === 'string' && typeof skinId === 'string' && skinId) out[chessId] = skinId;
    }
  }
  return out;
}

/**
 * A stored battle-model map as the catalogue names it: values are canonicalised to catalogue ids
 * (`char_498_inside_kitchen_2`), because a preference saved before the catalogue became a code module holds the
 * OFFICIAL id (`char_498_inside@kitchen#2`). Both a value the catalogue no longer knows and an unmatched one are
 * dropped — the operator simply wears its own model. Runs on read, so no migration step and no version stamp.
 * @param {Record<string, string>} raw
 */
function canonSkins(raw) {
  const out = {};
  for (const [chessId, skinId] of Object.entries(raw || {})) {
    const skin = skinById(skinId);
    if (skin) out[chessId] = skin.id;
  }
  return out;
}

function readStored() {
  return canonSkins(readPref(SKINS_PREF));
}

/**
 * The chosen skins (per browser), the 商店立绘 choices, the sync state, and the skin currently being installed —
 * kept apart from the app store for the same reason the loadout is.
 */
export const skinsStore = createStore({
  entries: readStored(), portraits: readPref(PORTRAITS_PREF), sync: 'idle',
});

/** Replace the whole selection (persisted at once; the sync picks the change up). */
export function setSkins(entries) {
  applySkins(entries);
}

/** Write the battle-model map (`entries`) without touching the shop art — the bulk shape the server sync and
 *  `syncDiySkins()` use, where a cross-sync would rewrite a local choice nobody asked about. */
function applySkins(entries) {
  const next = {};
  for (const [chessId, skinId] of Object.entries(entries && typeof entries === 'object' ? entries : {})) {
    if (typeof skinId === 'string' && skinId) next[chessId] = skinId;
  }
  savePref(SKINS_PREF, next);
  skinsStore.set({ entries: next });
}

/**
 * Choose an outfit for one operator. One pick is enough: the battle model (public, synced) and the shop art (local) are
 * set together, so a player who wants an outfit does not have to make the same choice twice (custom_docs/SKINS.md). The art row
 * still offers 原始立绘 / 精英二立绘, and selecting either restores the default battle model.
 */
export function setSkin(chessId, skinId) {
  applySkins({ ...skinsStore.get().entries, [chessId]: skinId });
  applyPortraits({ ...skinsStore.get().portraits, [chessId]: skinId });
  // 选中即预热：把这一套模型的字节先放进本地缓存（render/spinePrefetch.js），开战时直接本地出图。动态 import
  // 避免把素材商店拉进标题页的启动图；一次只取玩家选的那一套皮肤，而不是这个干员的全部皮肤。
  void Promise.all([import('../assets.js'), import('../render/spinePrefetch.js')])
    .then(([{ assets }, { prefetchSpines }]) => prefetchSpines([chessId], { assets, skins: { [chessId]: skinId } }))
    .catch(() => {});
}

/** Drop one operator's choice (it goes back to its default model; an explicitly chosen art stays). */
export function clearSkin(chessId) {
  const next = { ...skinsStore.get().entries };
  delete next[chessId];
  applySkins(next);
}

/** The skin this browser picked for an operator, or null. */
export const skinFor = (chessId) => skinsStore.get().entries[chessId] || null;

/** Resolve a local choice for the body actually fielded, including elite and DIY pieces. */
export function localPieceSkin({ chessId, baseId, charId }, entries = skinsStore.get().entries) {
  for (const key of [baseId, chessId, charId]) {
    if (!key) continue;
    const skin = skinById(entries[key]);
    if (skin && (!charId || skin.charId === charId)) return skin.id;
  }
  return null;
}

/**
 * The outfits this browser has equipped, as the `<charId>/<official skin id>` keys the 资源预载 follows (docs/SKINS.md).
 * The choice is stored per chess, the asset manifest (hence the preload) is keyed per operator and by the official id,
 * so the chess table AND the catalogue have to be in for this to return anything — `loadEquippedSkinKeys()` waits.
 *
 * Both rows count: the battle model and the shop art are one choice now (`setSkin`), but 「默认模型 + 某套立绘」 is still
 * reachable by clearing the model afterwards, and that outfit's files are wanted just the same. The art-only values
 * (`PORTRAIT_E2`, `''`) name no outfit and add nothing.
 * @returns {string[]} sorted, deduplicated
 */
export function equippedSkinKeys() {
  const keys = new Set();
  const add = (chessId, skinId) => {
    const charId = data.lookup('chess', chessId)?.charId;
    // the OFFICIAL id: the resource manifest keys an outfit's files by it (tools/assets/plan.mjs), so a catalogue id
    // here would name a key no file carries and the preload would quietly skip the outfit
    const key = manifestSkinKey(skinId);
    if (charId && key) keys.add(`${charId}/${key}`);
  };
  for (const [chessId, skinId] of Object.entries(skinsStore.get().entries || {})) add(chessId, skinId);
  for (const [chessId, skinId] of Object.entries(skinsStore.get().portraits || {})) add(chessId, skinId);
  return [...keys].sort();
}

/** `equippedSkinKeys()` once the chess table is loaded (resolves to the keys, or to `[]` when it cannot be loaded). */
export function loadEquippedSkinKeys() {
  return data.load('chess').then(() => equippedSkinKeys(), () => []);
}

// ---- 商店立绘 (local only) ---------------------------------------------------------------------------------------

/** Replace the whole 商店立绘 selection (persisted at once; nothing is synced). */
export function setPortraits(entries) {
  applyPortraits(entries);
}

/** Write the shop-art map (`portraits`) alone — the bulk shape, no cross-sync (see `applySkins`). */
function applyPortraits(entries) {
  const next = {};
  for (const [chessId, skinId] of Object.entries(entries && typeof entries === 'object' ? entries : {})) {
    if (typeof skinId === 'string' && skinId) next[chessId] = skinId;
  }
  savePref(PORTRAITS_PREF, next);
  skinsStore.set({ portraits: next });
}

/**
 * Pick what an operator's shop card shows. A real outfit also becomes that operator's battle model — otherwise the same
 * choice would have to be made again in the model group (custom_docs/SKINS.md). `PORTRAIT_E2` ('e2') and `''` (原始立绘)
 * restore the default battle model; the battlefield still chooses its normal or elite form from the piece itself.
 */
export function setPortrait(chessId, skinId) {
  applyPortraits({ ...skinsStore.get().portraits, [chessId]: skinId });
  if (typeof skinId === 'string' && skinId.startsWith('char_')) applySkins({ ...skinsStore.get().entries, [chessId]: skinId });
  else if (skinId === 'e2' || skinId === '') clearSkin(chessId);
}

/** Return to the operator's original portrait and default battle model. */
export function clearPortrait(chessId) {
  setPortrait(chessId, '');
}

/** The skin whose 立绘 this browser shows for an operator's shop card, or null (its own portrait). */
export const portraitFor = (chessId) => skinsStore.get().portraits[chessId] || null;

// ---- 自选编队 slots -----------------------------------------------------------------------------------------------

/**
 * A skin selection's structural clean (for imports / loadout envelopes): `{ [chessId]: skinId }` with string values,
 * junk dropped. The lightness is deliberate — a value this build does not know resolves to nothing in spineEntry(), so
 * the shape is all that is worth checking before the values reach the store (the sync then leaves out what the catalogue
 * cannot name, see skinChoicesOf).
 * @param {any} raw
 * @returns {Record<string, string>}
 */
export function cleanSkinsMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [chessId, skinId] of Object.entries(raw)) {
    if (typeof skinId === 'string' && skinId) out[chessId] = skinId;
  }
  return out;
}

/**
 * Keep the 皮肤 / 商店立绘 choices of the 自选 slots honest when the picks change: a slot's entry names a skin of the
 * OPERATOR picked for it, so a re-pick to a different operator (or clearing the slot) must drop both choices — a
 * stale id would silently fall back to the default model (spineEntry) and, worse, keep looking "chosen" in the UI.
 * Same-operator re-picks keep theirs.
 * @param {Record<string, any>} oldPicks @param {Record<string, any>} newPicks `{ [slotId]: { charId } }`
 */
export function syncDiySkins(oldPicks, newPicks) {
  const oldEntries = skinsStore.get().entries;
  const oldPortraits = skinsStore.get().portraits;
  const slots = new Set([...Object.keys(oldPicks || {}), ...Object.keys(newPicks || {})]);
  let nextSkins = null;
  let nextPortraits = null;
  for (const slotId of slots) {
    const oldChar = oldPicks?.[slotId]?.charId ?? null;
    const newChar = newPicks?.[slotId]?.charId ?? null;
    if (oldChar === newChar) continue;
    if (oldEntries[slotId]) {
      nextSkins = nextSkins || { ...oldEntries };
      delete nextSkins[slotId];
    }
    if (oldPortraits[slotId]) {
      nextPortraits = nextPortraits || { ...oldPortraits };
      delete nextPortraits[slotId];
    }
  }
  if (nextSkins) setSkins(nextSkins);
  if (nextPortraits) setPortraits(nextPortraits);
}

/**
 * Every outfit of an operator, whether or not this server has its files.
 *
 * Takes the OPERATOR id (`char_498_inside`), not the chess id (`chess_char_1_01_a`): the catalogue
 * (shared/skin-catalogue.js) and data/assets.json are both grouped per operator, while the local *choice* is stored per
 * chess — see ui/skinPicker.js. The row id is the CATALOGUE id, which is what the wire, the server's whitelist and the
 * menu all speak; `installed` compares against the official id the asset manifest is keyed by (shared/skins.js
 * manifestSkinKey), so the two id forms never have to meet anywhere else.
 * @param {string} charId
 * @returns {{ id: string, name: string, group: string, installed: boolean }[]}
 */
export function availableSkins(charId) {
  if (typeof charId !== 'string' || !charId) return [];
  const installedHere = data.get('assets')?.chars?.[charId]?.skins || {};
  return skinsFor(charId).map((s) => ({
    id: s.id, name: s.name, group: s.brand || '', installed: !!installedHere[manifestSkinKey(s.id)],
  }));
}

/** Whether this server has the files of a skin (its model and avatar are in the asset manifest). @param {string} charId */
export function isInstalled(charId, skinId) {
  const key = manifestSkinKey(skinId);
  return !!key && !!data.get('assets')?.chars?.[charId]?.skins?.[key];
}

/** Load what the picker needs: the asset manifest, which says which outfits this server actually has. */
export function loadSkinData() {
  data.load('assets').catch(() => {});
}

/**
 * Whether ONE operator offers a choice at all: at least one of its catalogue outfits is installed on this server.
 * The picker's own display rule is `hasAnySkinChoices`; this stays the single-operator criterion.
 * @param {string} charId
 * @returns {boolean}
 */
export function hasSkinChoices(charId) {
  return availableSkins(charId).some((x) => x.installed);
}

/** Whether the asset manifest has at least one installed outfit anywhere (upstream 0.3.3's global display rule). */
export function hasAnySkinChoices() {
  const chars = data.get('assets')?.chars;
  if (!chars || typeof chars !== 'object') return false;
  return Object.keys(chars).some((charId) => hasSkinChoices(charId));
}

/**
 * The catalogue outfit this operator wears for a stored selection, or null (its own model). An id the catalogue does
 * not know for THIS operator counts as no choice (a plugin switched off, an outfit the catalogue no longer lists).
 * @param {string} charId @param {Record<string, string>} [entries] defaults to this browser's live selection
 * @returns {string|null}
 */
export function chosenSkin(charId, entries = null) {
  const id = str(charId);
  if (!id) return null;
  const want = str((entries || skinsStore.get().entries || {})[id]);
  if (!want) return null;
  return skinsFor(id).some((s) => s.id === want) ? want : null;
}

/**
 * The `room.skins { choices }` payload of a local `{ [chessId]: skinId }` map: `{ [charId]: skinId }`, one entry per
 * OPERATOR — the key the wire, the catalogue and the server's whitelist use (shared/skins.js isSkinChoices).
 *
 * A chess id reaches its operator through data/chess.json; a 自选 slot has no charId of its own (its `charId` is null:
 * the SLOT is not an operator), so it takes the operator PICKED for it from the stored roster (sp.pref.diy). Two slots
 * picking the same operator collapse to one entry, which is exactly the wire's model. Anything this browser cannot
 * resolve to an operator is left out — the server would refuse the whole map otherwise, and a piece would quietly keep
 * a default model nobody asked for.
 * @param {Record<string, string>} entries @returns {Record<string, string>}
 */
export function skinChoicesOf(entries) {
  const out = {};
  let picks = null;
  for (const [chessId, skinId] of Object.entries(entries || {})) {
    const rec = data.lookup('chess', chessId);
    let charId = typeof rec?.charId === 'string' ? rec.charId : null;
    if (!charId && rec?.isDiy) {
      if (picks === null) { try { picks = parseStoredDiy(loadPref(DIY_PREF, null)); } catch { picks = {}; } }
      charId = picks?.[rec.baseId || chessId]?.charId ?? null;
    }
    const skin = skinById(skinId);
    if (!rec && skin?.charId === chessId) charId = chessId;
    if (skin && skin.charId === charId) out[charId] = skin.id;
  }
  return out;
}

/**
 * Keep the server's copy of this browser's appearances current.
 *
 * What is sent is `skinChoicesOf(entries)`, so the server sees the operator-keyed map it validates; the local map stays
 * chess-keyed. A choice the server refuses is a display preference, never an error worth a toast: it retries on RATE /
 * TIMEOUT / OFFLINE and otherwise parks in 'error' until the next edit.
 * @param {{ net: any, timers?: { setTimeout: Function, clearTimeout: Function } }} deps
 * @returns {{ flush: () => Promise<void>, dispose: () => void }}
 */
export function installSkinsSync({ net, timers } = {}) {
  const T = timers || { setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms), clearTimeout: (id) => globalThis.clearTimeout(id) };
  let timer = null;
  let seq = 0;
  let pendingJson = null;
  let lastSent = null;
  let disposed = false;

  const setState = (sync) => { if (skinsStore.get().sync !== sync) skinsStore.set({ sync }); };
  const schedule = (ms = SYNC_DEBOUNCE_MS) => {
    if (disposed) return;
    T.clearTimeout(timer);
    setState('pending');
    timer = T.setTimeout(() => { timer = null; void flush(); }, ms);
  };

  async function flush() {
    if (disposed || net.status !== 'online') { setState('idle'); return; }
    try {
      const choices = skinChoicesOf(skinsStore.get().entries);
      const json = JSON.stringify(choices);
      if (json === pendingJson) return;
      if (json === lastSent && pendingJson == null) { setState('synced'); return; }
      const my = ++seq;
      pendingJson = json;
      setState('sending');
      try {
        await net.request('room.skins', { choices });
        if (my !== seq) return;
        pendingJson = null;
        lastSent = json;
        setState('synced');
      } catch (err) {
        if (my !== seq) return;
        pendingJson = null;
        const code = err && err.code;
        if (code === 'RATE' || code === 'TIMEOUT' || code === 'OFFLINE') { schedule(RETRY_MS); return; }
        console.warn('[skins] room.skins refused', code, err && err.detail);
        setState('error');
      }
    } catch (e) {
      console.warn('[skins] sync failed', e);
      setState('error');
    }
  }

  const offWelcome = net.on('welcome', () => { lastSent = null; pendingJson = null; seq++; schedule(50); });
  // The chess table decides which operator a stored chess key belongs to, so a sync that ran before it landed is worth
  // one more run once it does (skinChoicesOf would otherwise send nothing at all).
  const offChess = data.subscribe((name) => { if (name === 'chess') schedule(50); });
  void data.load('chess').catch(() => {});
  const offStore = skinsStore.subscribe((s, prev) => { if (s.entries !== prev.entries) schedule(); });

  return {
    flush,
    dispose() {
      disposed = true;
      T.clearTimeout(timer);
      offWelcome?.();
      offStore?.();
      offChess();
    },
  };
}
