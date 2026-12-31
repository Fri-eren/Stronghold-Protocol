// shared/equipSlots.js — per-chess equipment capacity (卫戍协议, data/chess.json `equipSlots`).
//
// Every operator carries 2 equipment pieces (config.economy.equipPerChess, server/match/gamedata.js); a chess record may
// raise its own cap — the season-three special operator “暴躁铁皮” (char_618_acrbot, chess_char_5_22_a/b) "可以穿戴4件
// 装备" (PRTS; 精锐 6). The server's equip/replace paths and the browser's card / drop dialog read the cap here, so the
// number never lives in two places. A missing, malformed or non-positive field means the room default.
//
// Pure ESM shared by the server and the browser.

/** The room's default capacity (equipPerChess) when a record names none. */
export const DEFAULT_EQUIP_SLOTS = 2;

/**
 * Equipment capacity of one chess record.
 * @param {object|null|undefined} chess data/chess.json record
 * @param {number} [fallback] the room's equipPerChess (2 by default)
 * @returns {number} a positive integer
 */
export function equipSlotCap(chess, fallback = DEFAULT_EQUIP_SLOTS) {
  const n = chess && chess.equipSlots;
  if (!Number.isInteger(n) || n < 1) return Number.isInteger(fallback) && fallback > 0 ? fallback : DEFAULT_EQUIP_SLOTS;
  return n;
}

/**
 * The compatibility table of the five third-season pairs, used only by data that predates the imported links
 * (items.json `comboPartner`/`comboResult`, the client table's fields 13/14). Numbers are effect numbers
 * (`eff_acarm<A>` + `eff_acarm<B>` → `eff_acarm<result>`), never item ids.
 */
const LEGACY_RECIPES = Object.freeze([[143, 144, 145], [146, 147, 148], [149, 150, 151], [152, 153, 154], [117, 118, 156]]);

/**
 * Resolve a season-three component pair in the given candidate items. The incoming record's own
 * `comboPartner` (the other component) and `comboResult` (the product) say what it combines into, so the rule is
 * data (items.json), not a constant in code. A golden copy has no links of its own — its base (_a) record's links
 * apply, and the effects are compared with the golden prefix `eff_acgarm` folded onto `eff_acarm`.
 * A combination result (`comboResult` of another record) never combines again: only components carry the links.
 *
 * @param {Array<object|string>|null|undefined} candidates the eligible inventory or worn items (records or `{id}` / id strings)
 * @param {object|string} incoming the item being attached (record, `{id}` or id)
 * @param {(id: string) => object|undefined} getItem item record lookup (the match's `gd.item`)
 * @returns {{partnerIndex: number, resultEffect: string}|null} the index of the partner and the product's effectId
 */
export function equipmentRecipe(candidates, incoming, getItem) {
  const lookup = value => (value && typeof value === 'object' && value.effectId
    ? value : getItem(typeof value === 'string' ? value : value?.id));
  const incomingRecord = lookup(incoming);
  if (!incomingRecord?.season3) return null;
  const effect = value => lookup(value)?.effectId?.replace('eff_acgarm', 'eff_acarm');
  const id = effect(incoming);
  // The links: on the incoming record, or on the base record of a golden copy.
  const linked = incomingRecord.comboPartner && incomingRecord.comboResult
    ? incomingRecord : lookup(incomingRecord.baseId || String(incomingRecord.id || '').replace(/_b$/, '_a'));
  if (linked?.comboPartner && linked?.comboResult) {
    const partner = lookup(linked.comboPartner), result = lookup(linked.comboResult);
    // Complete data provides the partner and product directly.
    if (partner && result?.effectId) {
      const partnerIndex = (candidates || []).findIndex(it => effect(it) === effect(partner));
      return partnerIndex >= 0 ? { partnerIndex, resultEffect: result.effectId } : null;
    }
  }
  for (const [a, b, result] of LEGACY_RECIPES) {
    const first = `eff_acarm${a}`, second = `eff_acarm${b}`;
    if (id !== first && id !== second) continue;
    const partnerIndex = (candidates || []).findIndex(it => effect(it) === (id === first ? second : first));
    if (partnerIndex >= 0) return { partnerIndex, resultEffect: `eff_acarm${result}` };
  }
  return null;
}
