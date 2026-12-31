// Third-season solo setup. Candidate rosters are distinct from the four active DIY slots.
import { diySlot, diySlotIds, diyRecord, validateDiyPicks } from './diy.js';
import { operatorBondBanned } from './bondBans.js';

export const SOLO_ROSTER_LIMIT = 6;
export const SOLO_PICK_LIMIT = 2;
export const soloSlotIds = (data, tier) => diySlotIds(data).filter(id => diySlot(id, data)?.tier === Number(tier));
export const soloCandidateRecord = (data, tier, pick) => {
  const id = soloSlotIds(data, tier)[0];
  return id ? diyRecord(id, pick, { data }) : null;
};
/**
 * Whether a candidate cannot be taken this match: its bonds are off under the version's match-opening rule
 * (shared/bondBans.js — 第三期 core-first: a greyed core bond removes the operator even when it also carries a lit
 * add-on bond; the legacy seasons keep "all bonds off"). `bans` = bondBanContext(gd); without it the legacy rule runs.
 */
export const soloCandidateBanned = (data, tier, pick, off, bans = null) =>
  operatorBondBanned(soloCandidateRecord(data, tier, pick)?.bonds, off, bans?.rule || null, bans?.isCore || (() => false));

export function checkSoloRoster(roster, data, kitted) {
  if (!roster || typeof roster !== 'object' || Array.isArray(roster) || Object.keys(roster).some(k => !['5', '6'].includes(k))) return { error: 'BAD_TARGET' };
  const result = { 5: [], 6: [] };
  for (const tier of [5, 6]) {
    const list = roster[tier] ?? [];
    if (!Array.isArray(list) || list.length > SOLO_ROSTER_LIMIT) return { error: 'BAD_TARGET' };
    const seen = new Set(), slot = soloSlotIds(data, tier)[0];
    if (!slot && list.length) return { error: 'BAD_TARGET' };
    for (const pick of list) {
      const checked = validateDiyPicks({ [slot]: pick }, { data, kitted });
      if (!('ok' in checked) || !checked.picks[slot] || seen.has(pick.charId)) return { error: 'BAD_TARGET' };
      seen.add(pick.charId);
      result[tier].push(checked.picks[slot]);
    }
  }
  return { ok: true, roster: result };
}

export function soloSelectedPicks(roster, indices, data, off, kitted, bans = null) {
  const picks = {};
  for (const tier of [5, 6]) {
    const list = indices?.[tier];
    if (!Array.isArray(list) || list.length > SOLO_PICK_LIMIT || new Set(list).size !== list.length) return { error: 'BAD_TARGET' };
    const slots = soloSlotIds(data, tier);
    for (const [i, index] of list.entries()) {
      const pick = Number.isInteger(index) && index >= 0 && index < SOLO_ROSTER_LIMIT ? roster[tier]?.[index] : null;
      if (!pick || !slots[i] || soloCandidateBanned(data, tier, pick, off, bans)) return { error: 'BAD_TARGET' };
      picks[slots[i]] = pick;
    }
  }
  return validateDiyPicks(picks, { data, kitted });
}
