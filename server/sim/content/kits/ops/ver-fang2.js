// server/sim/content/kits/ops/ver-fang2.js — 历阵锐枪芬 (char_1036_fang2), 第三期 (act3autochess@V3_1) 商店干员; by charId.
//
// Sources: the V3_1 build (skill_table / character_table / the CHG-X module row) and PRTS 历阵锐枪芬.
//  * 特性 冲锋手: professions.js charger — +cost DP per kill (trait.bb.cost: 1, the CHG-X module makes it 2 and refunds
//    the deployment cost on retreat). The module's talent row (withdraw_cost_recover_ratio) belongs to the match's economy.
//  * 天赋 轻装上阵: 自身初次部署费用 runtime_cost; 撤退后下一名干员部署费用 value. Both are deployment-cost rules of the
//    match (the battle never charges the prep's cost), [ASSUMED] inert in the battle sim.
//  * S1 贯敌刺枪 (AUTO, 攻击回复, charges): the next attack becomes two hits at atk_scale × ATK (135 % Lv4 / 150 % Lv7,
//    maxChargeTime 1 / 2 charges), and a kill with it pays +cost DP. [ASSUMED] the +1 DP rides on every kill made while
//    a charge is pending (the skill is active from its cast to that attack — the official text names 击败敌人后).
//  * S2 执守阵线 (PASSIVE with a duration ⇒ a timed deployment skill, README §7.4): 部署后 ATK +atk (85 % / 95 %),
//    DEF +def (25 % / 30 %), 阻挡数 +block_cnt and 同时攻击阻挡的所有敌人 (hitAllBlocked) for the data's duration
//    (14 s / 18 s). PRTS 备注 "携带此技能会导致部署保护失效" — a match-layer rule, not modelled in the battle.
import { num, skillBbOf } from '../shared/tier1.js';
import { kitSkills, chargeKind } from '../shared/version.js';

const S1 = 'skchr_fang2_1';
const S2 = 'skchr_fang2_2';

export default {
  char_1036_fang2: (bb, chess, def) => {
    const s1 = skillBbOf(chess, S1);
    const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
      if (id === S1) return { kind: chargeKind(rec), attack: { atkScale: num(sbb.atk_scale, 1.35), hits: 2 } };
      if (id === S2) {
        return {
          kind: 'duration',
          activateOnDeploy: true,
          spCost: 0,
          spType: 'none',
          trigger: 'NEVER',
          mods: { atkPct: num(sbb.atk), defPct: num(sbb.def), blockCnt: num(sbb.block_cnt) },
          attack: { hitAllBlocked: true },
        };
      }
      return { kind: chargeKind(rec) };
    });
    return {
      skills,
      skill,
      install(battle, unit) {
        // 贯敌刺枪: 击败敌人后部署费用回复 +cost while its charge waits
        const extra = num(s1.cost);
        if (extra > 0) {
          battle.on('kill', (c) => {
            if (c.killer !== unit) return;
            if (!(unit.skill?.active && unit.skill.id === S1)) return;
            battle.addDp(unit.ownerId, extra);
          }, { owner: unit });
        }
      },
    };
  },
};
