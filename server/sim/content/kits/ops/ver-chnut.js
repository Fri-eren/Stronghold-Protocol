// server/sim/content/kits/ops/ver-chnut.js — 褐果 (char_4041_chnut), 第三期 (act3autochess@V3_1) shop chess
// chess_char_1_15_a. Kit keyed by charId (VERSION_KIT_FILES): the third-season build renumbers the chess ids, and this
// file is found through the record's charId.
//
// Sources: data/versions/act3autochess-v3_1/chess.json (normal Lv4 / elite Lv7 blackboards), PRTS 褐果.
//   * 特性 行医 "恢复友方单位生命，并回复相当于攻击力50%的元素损伤": professions.js wandermedic profile
//     (heal.elementHealRatio = trait.bb.ep_heal_ratio) — not repeated here.
//   * 天赋 脚踏实地 "治疗地面单位，元素损伤回复量提高13%（+3%）": talent bb ep_heal_scale (1.13 normal / 1.23 elite)
//     scales the ELEMENT recovery of every heal of hers when the healed ally stands on a ground tile. 地面 = a tile whose
//     height is not HIGH (the same convention as ops/ver-folnic.js 亚叶). The engine heals the element gauge inside
//     ai.js doHeal BEFORE the heal hook, so the talent adds the remaining share here (healElement).
//   * S1 积微成著 "立即进行一次治疗，并且该次治疗元素损伤回复量提升至200%/250%（可充能1/2次）": instant (charges when
//     the record stores maxChargeTime > 1) heal attack; the element ratio of that heal is trait_scale x the trait's.
//   * S2 厚土迸发 "攻击范围缩小，攻击速度+90/+100，连续治疗同一目标时，治疗量和元素损伤回复量提高至120%/135%": the
//     skill's own range grid restricts the attack range while it runs; aspd from attack_speed; "连续治疗同一目标" is
//     tracked as the same ally healed by consecutive heals (the multiplier also scales the element recovery).
import { num, skillBbOf, talentBb, traitBb } from '../shared/tier1.js';
import { chargeKind, gridOf, kitSkills } from '../shared/version.js';

const S1 = 'skchr_chnut_1';
const S2 = 'skchr_chnut_2';

function chnut(_bb, chess, def) {
  const elite = !!def?.golden;
  const tb = traitBb(chess);
  // 行医 trait ratio (professions.js wandermedic reads the same key; repeated only for the kit's element arithmetic).
  const baseRatio = num(tb.ep_heal_ratio, elite ? 0.6 : 0.5);
  // 脚踏实地
  const epScale = num(talentBb(chess, 0).ep_heal_scale, 1);
  const s1Bb = skillBbOf(chess, S1);
  const s1Scale = num(s1Bb.trait_scale, 2);
  const s2Bb = skillBbOf(chess, S2);
  const contMul = num(s2Bb['attack@heal_continuously_scale'], 1.2);
  const s1Kind = chargeKind((chess?.skills ?? []).find((s) => s && s.skillId === S1));
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) {
      return {
        kind: s1Kind,
        heal: true,
        attack: { heal: { mode: 'single', elementHealRatio: baseRatio * num(sbb.trait_scale, s1Scale) } },
      };
    }
    if (id === S2) {
      const g = gridOf(rec);
      return {
        kind: 'duration',
        mods: { aspd: num(sbb.attack_speed) },
        ...(g ? { targeting: { rangeGrid: g } } : {}),
      };
    }
    return { kind: 'instant' };
  });
  return {
    skills,
    skill,
    install(battle, unit) {
      let last = null;
      battle.on('heal', (ctx) => {
        if (ctx.source !== unit || !ctx.target || !unit.alive) return;
        const target = ctx.target;
        const sk = unit.skill;
        const s1On = !!sk && sk.id === S1 && (sk.pending || sk.active);
        const s2On = !!sk && sk.id === S2 && sk.active;
        const cont = s2On && last === target;
        last = target;
        // the engine's own ratio for this heal (the S1 spec overrides the profile's; S2 keeps the trait's)
        const engineRatio = s1On ? baseRatio * s1Scale : baseRatio;
        const tile = battle.grid.tile(target.tileR, target.tileC);
        const ground = !!tile && tile.height !== 'HIGH';
        // 治疗量: 厚土迸发's consecutive-target bonus rides the heal handler
        if (cont && contMul > 1) ctx.amount *= contMul;
        // 元素损伤回复量: trait ratio x S1 / S2 bonuses x 脚踏实地, minus what the engine already recovered
        const want = baseRatio * (s1On ? s1Scale : 1) * (cont ? contMul : 1) * (ground && epScale > 1 ? epScale : 1);
        const extra = unit.s.atk * (want - engineRatio);
        if (extra > 0) battle.healElement({ target, amount: extra });
      }, { owner: unit });
    },
  };
}

export default { char_4041_chnut: chnut };
