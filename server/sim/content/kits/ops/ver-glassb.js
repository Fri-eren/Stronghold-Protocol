// server/sim/content/kits/ops/ver-glassb.js — 真理 (char_195_glassb), third-season (V3_1) charId kit.
// Sources: data/versions/act3autochess-v3_1/chess.json (normal Lv4 / elite Lv7) and PRTS 真理 (专心致志, 文学风暴, 探知者,
// 读书笔记).
//
// 凝滞师 trait 攻击造成法术伤害并对敌人造成短暂的停顿: professions.js slower reads the trait bb sluggish (0.8 normal /
// 1.2 elite, the elite value is the DEC-Y module's 较长 停顿) — never repeated here.
// 探知者 (T1, elite): 防御力 -35 %, 攻击速度 +21 — a permanent stat buff (the talent's own bb; the elite record's base ASPD
// already includes the DEC-Y module's +3, so the kit adds the talent's 21 only).
// 专心致志 (S1, 23 / 26 s): 攻击间隔 shortened by a FLAT base_attack_time (-0.9 / -1.0 s on her 1.9 s, PRTS
// 缩短(-0.9)) — batMod turns it into the engine's batPct.
// 文学风暴 (S2, 22 / 25 s): ATK +atk; 攻击范围扩大 — the skill's own x-2 grid (targeting.rangeGrid, the built skill's
// rangeGrid; its data trigger is the official row for a MANUAL skill with a 技能范围); 额外攻击两个目标 — max_target 3.
// Module DEC-Y 读书笔记 (elite, stage 1): trait 停顿 1.2 s (already in the trait bb) and its attribute ASPD +3 (already in
// the built stats); its stage-2/3 talent additions (技能期间攻速加成额外提升 5 / 10) are not on stage 1.

import { num, batMod, statBuff, talentBb } from '../shared/tier1.js';
import { gridOf, kitSkills, posDur } from '../shared/version.js';

const S1 = 'skchr_glassb_1';
const S2 = 'skchr_glassb_2';

function glassb(_bb, chess, def) {
  const t0 = talentBb(chess, 0);   // 探知者 (elite): def -0.35, attack_speed 21
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      kind: 'duration', duration: posDur(rec),
      mods: { batPct: batMod(sbb.base_attack_time, chess, rec?.desc ?? '') },
    };
    if (id === S2) {
      const g = gridOf(rec);
      return {
        kind: 'duration', duration: posDur(rec),
        mods: { atkPct: num(sbb.atk) },
        targeting: { maxTargets: Math.max(1, Math.floor(num(sbb['attack@max_target'], 3))), ...(g ? { rangeGrid: g } : null) },
      };
    }
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    talents: [{
      install(battle, unit) {
        const defPct = num(t0.def), aspd = num(t0.attack_speed);
        if (defPct || aspd) statBuff(battle, unit, 'talent:glassb', { defPct, aspd });
      },
    }],
  };
}

export default { char_195_glassb: glassb };
