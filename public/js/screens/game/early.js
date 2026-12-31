// public/js/screens/game/early.js — which events are replayed when a field is entered late.

import { fxForm } from '../../../../shared/protocol.js';
import { PHASE } from '../../../../shared/constants.js';

export const STATE_EV = new Set(['spawn', 'die', 'deploy', 'status', 'skill']);

const battleKind = {
  [PHASE.COMBAT]: 'normal', [PHASE.UNITE]: 'unite',
  [PHASE.FINAL_ASSAULT]: 'boss', [PHASE.HIDDEN_CORE]: 'hidden',
};

export const fieldFrameKey = (msg) => msg?.battleId || msg?.fieldId;

export function fieldMatchesPhase(field, pub) {
  if (!field?.fieldId || !pub) return false;
  if (field.round != null && pub.round != null && field.round !== pub.round) return false;
  const kind = battleKind[pub.phase];
  if (kind) {
    if (field.prep || (field.kind && field.kind !== kind)) return false;
    const advertised = Array.isArray(pub.fields) ? pub.fields.find((f) => f?.fieldId === field.fieldId)?.battleId : null;
    return !advertised || !field.battleId || advertised === field.battleId;
  }
  return pub.phase === PHASE.SETTLE ? !field.prep : !!field.prep;
}

/** Event tuples replayed when a field is entered late: the state-bearing kinds and the fx that change an enemy's model
 *  form (shared/protocol.js fxForm — the field meta's UnitInfo `form` predates them). */
export const keepEarly = (e) => Array.isArray(e) && (STATE_EV.has(e[0]) || fxForm(e) !== undefined);

/**
 * What the SOUND gets of that replay: the 'spawn' tuples alone, which teach the audio who is on the field. The buffered
 * list is every spawn, die, deploy, status and skill since the field's m.field — up to 1500 of them, while the view was not
 * showing it — so handing it to the audio would play the old deaths, deploy lines and skill cues all at once on entering
 * (GitHub PR #292 by @LimitlessHPPK handed over the whole list; its hold of a cast that arrives before its unit,
 * audio.js `pendingSkill`, is what the live path needs, and `onEv` already forwards the full list).
 */
export const audioEarly = (early) => (Array.isArray(early) ? early.filter((e) => Array.isArray(e) && e[0] === 'spawn') : []);
