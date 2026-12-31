// server/sim/content/kits/ops/ver-cammou.js — 卡达 (char_328_cammou), 第三期 (act3autochess@V3_1) 商店干员.
//
// Sources: the V3_1 build and PRTS 卡达.
//  * 特性 浮游单元: the funnel profile derives the drone's rising attack from the trait blackboard; not repeated.
//  * 天赋 协调一致: she and her drone get ASPD +attack_speed (the drone shares her ASPD).
//  * S1 攻击力强化·β型: ATK +atk.
//  * S2 同步索敌攻击: wider range, ATK +atk, and prob chance to stun each hit target for stun s.
//    "释放浮游单元锁定敌人攻击" is the funnel's own targeting [ASSUMED: the drone keeps the profile's target].
import { num, talentBb } from '../shared/tier1.js';
import { kitSkills, gridOf } from '../shared/version.js';

const S1 = 'skcom_atk_up[2]';
const S2 = 'skchr_cammou_2';

export default {
  char_328_cammou: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const aspd = num(t.attack_speed, 6);
    const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
      if (id === S1) return { kind: 'duration', mods: { atkPct: num(sbb.atk) } };
      if (id === S2) {
        const g = gridOf(rec);
        return {
          kind: 'duration',
          mods: { atkPct: num(sbb.atk) },
          targeting: g ? { rangeGrid: g } : undefined,
          attack: { onEachHit({ battle, unit, target }) {
            if (!target || !target.alive) return;
            const p = num(sbb['attack@prob'], 0.23);
            if (p > 0 && battle.rng.chance(p)) battle.applyStatus(target, 'stun', { duration: num(sbb['attack@stun'], 0.4), source: unit });
          } },
        };
      }
      return { kind: 'instant' };
    });
    return {
      skills,
      skill,
      talents: [{ install(battle, unit) {
        if (aspd > 0) battle.addBuff(unit, { key: 'cammou:coord', mods: { aspd }, persist: true, allowDead: true, tags: ['talent'] });
      } }],
    };
  },
};
