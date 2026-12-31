// server/sim/content/kits/ops/chess_char_1_11-skgoat.js — 地灵 (char_183_skgoat) kit, tier 1 (hidden).
// Conventions of the tier-1 kits: ../shared/tier1.js; kit contract and rules: ../README.md.

import { num, talentBb, traitBb, enemiesInGrid } from '../shared/tier1.js';

export default {
  // ---------------------------------------------------------------------------------------------------------------
  // 1_11 地灵 (hidden) 攻击力强化·β型: ATK +atk. Elite 地质勘探: trait 停顿 +sluggish s (module trait 1.2 s included).
  chess_char_1_11_a: (bb, chess, def) => {
    const add = num(talentBb(chess, 0).sluggish);
    const kit = { skill: { kind: 'duration', mods: { atkPct: num(bb.atk) } } };
    // S2 流沙化: stop attacking; every enemy in the skill range takes 停顿 every `interval` s (PRTS 备注 1.7 s).
    kit.skills = {
      skchr_skgoat_2: {
        kind: 'duration',
        attack: { noAttack: true },
        onStart({ unit }) { unit.mem.skgoatFlow = 0; },
        onTick({ battle, unit, dt }) {
          const iv = Math.max(0.1, num(bb.interval, 1.7));
          unit.mem.skgoatFlow = (unit.mem.skgoatFlow || 0) + (dt || 0);
          while (unit.mem.skgoatFlow + 1e-9 >= iv) {
            unit.mem.skgoatFlow -= iv;
            for (const e of enemiesInGrid(battle, unit, def?.skill?.rangeGrid ?? null)) {
              if (e.alive) battle.applyStatus(e, 'sluggish', { duration: num(bb.sluggish, 0.8), source: unit });
            }
          }
        },
      },
    };
    if (add > 0) kit.trait = { onHitStatus: { key: 'sluggish', duration: num(traitBb(chess).sluggish, 0.8) + add } };
    return kit;
  },
};