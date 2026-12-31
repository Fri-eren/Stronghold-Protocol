// 镜匠 (char_4169_caledo) — original V3_1_1 web skills.
import { alliesInGridOf, holdProtect, num } from '../shared/tier1.js';
import { kitSkills } from '../shared/version.js';

const ADJACENT = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 0], [0, 1], [1, -1], [1, 0], [1, 1]];

function caledo(_bb, chess, def) {
  return kitSkills(chess, def, (id, rec, bb) => {
    if (id === 'skchr_caledo_1') return {
      kind: 'duration', duration: rec.duration, trigger: 'SP_FULL',
      mods: { defPct: num(bb.armor_bonus) },
      onStart({ battle, unit }) {
        const missing = Math.max(0, unit.s.maxHp - unit.hp);
        if (missing > 0) battle.heal({ source: unit, target: unit, amount: missing * num(bb.heal_missing_pct) });
      },
    };
    if (id === 'skchr_caledo_2') return {
      kind: 'instant', trigger: 'SP_FULL',
      onStart({ battle, unit }) {
        for (const ally of alliesInGridOf(battle, unit, ADJACENT)) {
          if (ally.kind === 'op') holdProtect(battle, ally, num(bb.guard_ratio), num(bb.guard_time), unit);
        }
      },
    };
    return null;
  });
}

export default { char_4169_caledo: caledo };
