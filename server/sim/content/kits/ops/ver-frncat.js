// server/sim/content/kits/ops/ver-frncat.js — 慕斯 (char_185_frncat) kit, 第三期 (V3_1) shop operator, tier 1 近卫·术战者.
//
// Registered by charId through VERSION_KIT_FILES: the third-season build gives her chess_char_1_05_a (慕斯, tier 1, 18 费用),
// which today's data uses for 红豆 — content/index.js officialKitKey finds this file by the record's charId.
//
// Sources: data/versions/act3autochess-v3_1/chess.json (skill / talent blackboards at Lv4 normal, Lv7 golden),
//   gamedata/official/excel/{character_table,skill_table}.json, PRTS https://prts.wiki/w/慕斯 (技能 备注, 模组).
//
// 特性 术战者 "攻击造成法术伤害": professions.js artsfghter already sets dmgType 'arts', BUT the V3_1 record carries
//   dmgType 'phys' (the import default of a record whose trait text was not parsed) and resolveProfile applies the data
//   field after the branch default — so the kit restores the official typing with `trait.dmgType`. Same data shortfall
//   hits 星极 / 铸铁 / 薇薇安娜 / 史尔特尔 in V3_1 (the records copied from V2_1, 维娜·维多利亚, keep 'arts').
// 天赋 连击 (E1 13 % / E2 23 %, 潜能5 +3 %): "攻击时有X%的几率连续攻击两次" — `hitsFn` (professions.js: one or two body
//   hits of the same attack, each with the normal DEF calculation; the second gives no 受击回复, the engine's rule).
// 模组 AFT-X 美爪套装二象性 (elite, stage 1, atk +20 / hp +160 in the stats): "未阻挡敌人时攻击速度+8" —
//   traitMods.js lists this exact clause as KIT_OWNED (史尔特尔 / 维娜's AFT-X own it), so the kit applies it.
//   模组 stats come from the record.
// S1 挠伤: AUTO 攻击回复, spCost 5. PRTS 备注: "此技能为特殊的被动技能（非'自动触发'…），SP充足且未被沉默/静默的情况下，会在
//   攻击开始前消耗SP令自己获得攻击力提升与攻击附带攻击力降低的增益，该增益于本次攻击结束后失效（当次攻击不会回复SP）" —
//   instant: the mods hold for the pending attack only (docs/SIM.md §7.3), the attack spends/gains no SP (engine §7.1).
//   The debuff is 攻击力降低, the engine's `weaken` status (atkMul 1 − value, 同名效果取最高 — PRTS 常见同名状态), 5 s.
// S2 炸毛: MANUAL 自动回复 40 s, ATK / DEF +X % (bb.atk / bb.def).
import { num, skillBbOf, talentBb, toggleBuff } from '../shared/tier1.js';

const S1 = 'skchr_frncat_1';
const S2 = 'skchr_frncat_2';

export default {
  char_185_frncat: (bb, chess, def) => {
    // Each spec reads its OWN record: `bb` is the SELECTED skill's blackboard (docs/SIM.md §7.2).
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const t0 = talentBb(chess, 0);
    const combo = num(t0.prob, def?.golden ? 0.23 : 0.13);
    // AFT-X trait line (module blackboard; absent without the module) — see the header.
    const moduleAspd = num(chess?.trait?.bb?.attack_speed, 0);
    const weaken = Math.abs(num(b1['frncat_s_1[debuff].atk'], def?.golden ? 0.25 : 0.2));
    const weakenDur = num(b1['frncat_s_1[debuff].duration'], 5);
    const s1 = {
      kind: 'instant',
      mods: { atkPct: num(b1.atk) },
      attack: {
        onHit({ battle, unit, target }) {
          // "5秒内使击中目标攻击力-20%": a plain ATK-down on the struck enemy (weaken: atkMul 1 − value).
          if (!target || target.side !== 'enemy' || !target.alive || !(weaken > 0)) return;
          battle.applyStatus(target, 'weaken', { duration: weakenDur, value: weaken, source: unit });
        },
      },
    };
    const s2 = { kind: 'duration', mods: { atkPct: num(b2.atk), defPct: num(b2.def) } };
    return {
      // The chess's default skill is S2 炸毛 (data isDefault); every selectable skill is authored (BRIEF).
      skill: s2,
      skills: { [S1]: s1, [S2]: s2 },
      trait: {
        dmgType: 'arts',  // 术战者, restored over the V3_1 record's 'phys' — header
        hitsFn: (battle) => (combo > 0 && battle.rng.chance(combo) ? 2 : 1),  // 连击
      },
      install(battle, unit) {
        // AFT-X "未阻挡敌人时攻击速度+8"
        if (moduleAspd > 0) toggleBuff(battle, unit, 'frncat:module', () => unit.blocking.length === 0, { aspd: moduleAspd });
      },
    };
  },
};
