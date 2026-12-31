// server/sim/content/kits/ops/ver-bluep.js — 蓝毒 (char_129_bluep), 第三期 (act3autochess@V3_1) 商店干员 (tier 2).
// Kit keyed by charId through VERSION_KIT_FILES.
//
// Sources: data/versions/act3autochess-v3_1/chess.json (normal Lv4 / elite Lv7 blackboards), PRTS 蓝毒, the client
// battle_equip_table (uniequip_002_bluep).
//  * 特性 速射手 "优先攻击空中单位": professions.js fastshot priority — not repeated.
//  * 天赋 神经毒素: "攻击使目标中毒，在3秒内每秒受到40/85点法术伤害" (talent.bb poison_damage / duration): a DoT buff on
//    each main target an attack hits, ticking once a second with fixed arts damage.
//  * 精锐 module MAR-Y 标准比色卡: "范围内存在地面敌人时攻击速度+8" — the engine's traitMods.js refuses this line
//    (KIT_OWNED), so the hidden module talent's attack_speed is applied through shared/tier3.js groundAspd.
//  * S1 二重射击·自动 (AUTO): the next attack also strikes one more target, at atk_scale × ATK. [ASSUMED] the scale is
//    the one number the text/blackboard give, so both targets of that attack take atk_scale × ATK.
//  * S2 毒液散射: ATK +atk, every attack also strikes two more targets (3 targets in total).
import { isMainHit, num, talentBb } from '../shared/tier1.js';
import { groundAspd, moduleTalentBb } from '../shared/tier3.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skchr_bluep_1';
const S2 = 'skchr_bluep_2';
/** "每次攻击额外攻击2个目标" — the count is in the text only. */
const S2_TARGETS = 3;

export default {
  char_129_bluep: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const poison = num(t.poison_damage);
    const dur = num(t.duration, 3.1);
    const modTal = moduleTalentBb(chess);
    const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
      if (id === S1) return { kind: 'instant', targeting: { maxTargets: 2 }, attack: { atkScale: num(sbb.atk_scale, 1.4) } };
      if (id === S2) return { kind: 'duration', mods: { atkPct: num(sbb.atk) }, targeting: { maxTargets: S2_TARGETS } };
      return { kind: 'instant' };
    });
    return {
      skills,
      skill,
      install(battle, unit) {
        // MAR-Y 标准比色卡: 范围内存在地面敌人时攻击速度+8
        if (modTal && num(modTal.attack_speed) > 0) groundAspd('bluep:moduleAspd', num(modTal.attack_speed))(battle, unit);
        // 神经毒素: the poisoned target takes poison_damage arts each second for duration s; re-applying refreshes it
        if (poison > 0) {
          battle.on('hit', (ctx) => {
            const d = ctx.dmg;
            if (ctx.source !== unit || !ctx.target || ctx.target.side !== 'enemy' || !d || !isMainHit(d)) return;
            battle.addBuff(ctx.target, {
              key: 'bluep:poison', duration: dur, refresh: 'replace', interval: 1, source: unit, visible: true, tags: ['talent', 'dot'],
              onTick({ battle: b, unit: target }) {
                if (!target.alive || !target.deployed) return;
                b.dealDamage({ source: unit, target, amount: poison, type: 'arts', attackType: 'BUFF', applyWay: 'NONE', calculation: 'precomputed', tags: ['talent', 'poison'] });
              },
            });
          }, { owner: unit });
        }
      },
    };
  },
};
