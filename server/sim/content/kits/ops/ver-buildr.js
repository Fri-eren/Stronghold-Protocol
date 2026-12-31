// server/sim/content/kits/ops/ver-buildr.js — 青枳 (char_488_buildr), 第三期 (act3autochess@V3_1) 商店干员; by charId.
//
// Sources: the V3_1 build (skill_table / character_table / the SOL-X module row) and PRTS 青枳.
//  * 特性 尖兵: professions.js pioneer (block 2). The SOL-X module's trait line "阻挡敌人时攻击力和防御力各+8％" is the
//    data trait.bb of the elite record (atk / def): a toggle buff while she blocks somebody.
//  * 天赋 拆迁队守则: 在战场停留 interval s 后，生命上限 +max_hp (18 % at the chess's level; statBuff, permanent for the
//    deployment). The wait starts again at each deployment (a fresh piece has not stood on the field yet).
//  * S1 冲锋号令·γ型 (AUTO, instant): +cost DP. Nothing else to do ⇒ it fires at full SP (README §7.4: 冲锋号令 ⇒ SP_FULL).
//  * S2 工程者之愿 (MANUAL, first use 15 s): +cost DP at once, ATK +atk and DEF +def while it runs; from the SECOND use of
//    a deployment on, it also pays buildr_s_2[b].cost DP every buildr_s_2[b].interval s and its duration is unlimited
//    (data buildr_s_2[b].duration −1). Modelled as a toggle: the first cast is ended by the kit after the data duration,
//    later casts stay on until death (the mode's engine has no "infinite duration" kind for one spec, SIM §7.3).
import { num, talentBb, traitBb, up, statBuff, toggleBuff } from '../shared/tier1.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skcom_charge_cost[3]';
const S2 = 'skchr_buildr_2';

export default {
  char_488_buildr: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const tb = traitBb(chess);
    const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
      if (id === S1) {
        return {
          kind: 'instant',
          trigger: 'SP_FULL',
          onStart({ battle, unit }) { battle.addDp(unit.ownerId, num(sbb.cost, 12)); },
        };
      }
      if (id === S2) {
        const interval = num(sbb['buildr_s_2[b].interval'], 4.5);
        const per = num(sbb['buildr_s_2[b].cost'], 1);
        return {
          kind: 'toggle',
          mods: { atkPct: num(sbb.atk), defPct: num(sbb.def) },
          onStart({ battle, unit, skill: sk }) {
            battle.addDp(unit.ownerId, num(sbb.cost, 10));
            const first = (sk.activations ?? 1) <= 1;
            unit.mem.buildr = { interval: Math.max(0.1, interval), per, acc: 0 };
            if (first) {
              // 第一次使用: the skill's own duration; later uses are 持续时间无限 (the toggle stays on)
              const dur = num(sbb.duration, 15);
              const n = sk.activations;
              battle.after(dur, () => {
                if (unit.alive && sk.active && sk.activations === n) sk.end('duration');
              }, { owner: unit });
            }
          },
          onTick({ battle, unit, dt }) {
            const m = unit.mem.buildr;
            if (!m || !(m.per > 0)) return;
            m.acc += dt;
            let guard = 0;
            while (m.acc + 1e-9 >= m.interval && guard++ < 64) {
              m.acc -= m.interval;
              battle.addDp(unit.ownerId, m.per);
            }
          },
          onEnd({ unit }) { unit.mem.buildr = null; },
        };
      }
      return { kind: 'instant' };
    });
    return {
      skills,
      skill,
      install(battle, unit) {
        // 拆迁队守则: 在战场停留 interval s 后生命上限 +max_hp
        const hp = num(t0.max_hp);
        const wait = num(t0.interval, 30);
        if (hp > 0) {
          battle.on('deploy', (c) => {
            if (c.unit !== unit) return;
            battle.after(wait, () => {
              if (up(unit)) statBuff(battle, unit, 'buildr:talent', { hpPct: hp });
            }, { owner: unit });
          }, { owner: unit });
        }
        // SOL-X: 阻挡敌人时攻击力和防御力各 +atk / +def (the elite record's trait.bb)
        const atk = num(tb.atk), dfn = num(tb.def);
        if (atk > 0 || dfn > 0) {
          toggleBuff(battle, unit, 'buildr:blocking', () => up(unit) && unit.blocking.length > 0,
            { atkPct: atk, defPct: dfn }, { tags: ['module'] });
        }
      },
    };
  },
};
