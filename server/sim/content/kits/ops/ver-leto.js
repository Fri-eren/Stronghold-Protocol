// server/sim/content/kits/ops/ver-leto.js — 烈夏 (char_194_leto) kit, 第三期 (V3_1) shop operator, tier 1 近卫·领主 (lord).
// Registered by charId through VERSION_KIT_FILES: the third-season build gives her chess_char_1_16_a (烈夏, tier 1), which
// today's data uses for 锡人 — officialKitKey finds this file by charId.
//
// Sources: data/versions/act3autochess-v3_1/chess.json (skill / talent / module blackboards, Lv4 normal, Lv7 golden),
//   gamedata/official/excel/{character_table,skill_table}.json, PRTS https://prts.wiki/w/烈夏 (天赋, 技能 备注, 模组).
//
// 特性 领主 "可以进行远程攻击，但此时攻击力降低至80%": professions.js lord (`rangedScale` 0.8 on a target outside the
//   blocked/front tiles, canHitFly) — the kit does NOT re-implement it, except for S2's "远程攻击不再降低攻击力".
// 模组 LOR-Y 旧衣服 (elite, stage 1, atk +40 / def +25): "攻击范围内存在2名及以上敌人时攻击速度+12" — the engine's own
//   rule (content/traitMods.js crowdInRange, the REA-Y shape; her number rides the hidden module talent) ⇒ not here.
// 天赋 快点快点！ "开启技能时，【乌萨斯学生自治团】干员攻击速度+21（E2 +24），持续至技能结束" — PRTS 备注
//   "※技能期间部署的【乌萨斯学生自治团】干员同样也能享受到本天赋的效果" ⇒ applied at her skill start to every member on the
//   field (herself included) for the skill's duration, and to a member deployed while it runs. The member list is
//   character_table teamId `student` (古米, 凛冬, 烈夏, 苦艾, 真理, 早露, 怒潮凛冬 — as ops/op-poca.js / op-headb2.js;
//   data/chess.json carries no team id).
// S1 迅捷打击·γ型: MANUAL 自动回复 35 s, ATK +27 % (Lv7 34 %), ASPD +25 (Lv7 35).
// S2 一呼百应: MANUAL 自动回复 25 s, ATK +50 % (Lv7 80 %), "额外攻击一个目标" (`attack@max_target` = 2 targets),
//   "远程攻击不再降低攻击力" (rangedScale 1 while it runs — restored at the end), and "立刻使技能就绪的【乌萨斯学生自治团】
//   干员同时开启技能". PRTS 备注: "※实际仅为'让…干员触发其技能'，其机制与玩家自行点击触发技能的行为通常无异，相应技能必须
//   满足基本的触发条件…才能被开启；※此技能不会改变手动触发技能的本质" ⇒ shared/left to the engine: a member whose skill
//   is READY is activated with SkillRuntime.activate(); a member whose skill is not ready (or has no SP skill) is left alone.
//   [ASSUMED] the members' own trigger conditions (a skill whose 技能范围 must see an enemy) are not re-checked here — the
//   engine's activate() grants the cast; the official note only says a cast that cannot start does nothing.
import { num, skillBbOf, talentBb } from '../shared/tier1.js';

const S1 = 'skcom_quickattack[3]';
const S2 = 'skchr_leto_2';
/** 【乌萨斯学生自治团】: character_table teamId `student` (as ops/op-poca.js, op-headb2.js). */
const STUDENTS = new Set(['char_196_sunbr', 'char_115_headbr', 'char_194_leto', 'char_405_absin', 'char_195_glassb',
  'char_197_poca', 'char_1051_headb2']);
const isStudent = (a) => !!a && a.kind === 'op' && STUDENTS.has(a.def?.charId);
/** "技能结束" — the talent's ASPD holds until the skill ends; a little longer so the removal never races the tick. */
const HOLD = 0.2;

export default {
  char_194_leto: (bb, chess, def) => {
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const t0 = talentBb(chess, 0);
    const talentAspd = num(t0.attack_speed, def?.golden ? 24 : 13);
    const s1 = { kind: 'duration', mods: { atkPct: num(b1.atk), aspd: num(b1.attack_speed) } };
    const s2 = {
      kind: 'duration',
      mods: { atkPct: num(b2.atk) },
      targeting: { maxTargets: Math.max(1, num(b2['attack@max_target'], 2)) },   // 额外攻击一个目标
      onStart({ battle, unit }) {
        // 远程攻击不再降低攻击力 (professions.js lord: rangedScale, per unit — its own resolved profile object)
        unit.mem.letoRanged = unit.profile.rangedScale;
        unit.profile.rangedScale = 1;
        // 立刻使技能就绪的【乌萨斯学生自治团】干员同时开启技能
        for (const a of battle.allyUnits) {
          if (a === unit || !isStudent(a) || !a.alive || !a.deployed) continue;
          const sk = a.skill;
          // 技能就绪 = SP full (the engine's `ready` is the charge; activate() spends the charge and zeroes SP)
          if (!sk || !sk.ready || sk.active || sk.spCost <= 0) continue;
          if (sk.sp + 1e-9 < sk.spCost) continue;
          sk.activate('leto:call');
        }
      },
      onEnd({ unit }) {
        if (unit.mem.letoRanged !== undefined) unit.profile.rangedScale = unit.mem.letoRanged;
        unit.mem.letoRanged = undefined;
      },
    };
    return {
      // The chess's default skill is S2 一呼百应 (data isDefault); every selectable skill is authored (BRIEF).
      skill: s2,
      skills: { [S1]: s1, [S2]: s2 },
      install(battle, unit) {
        if (!(talentAspd > 0)) return;
        const grant = (a, left) => battle.addBuff(a, { key: 'leto:quick', duration: left + HOLD, mods: { aspd: talentAspd }, tags: ['talent'] });
        battle.on('skillStart', (ctx) => {
          if (ctx.unit !== unit || !unit.alive) return;
          const left = unit.skill && Number.isFinite(unit.skill.timeLeft) ? unit.skill.timeLeft : 30;
          for (const a of battle.allyUnits) if (a.alive && isStudent(a)) grant(a, left);
        }, { owner: unit });
        // "技能期间部署的…干员同样也能享受到"
        battle.on('deploy', (ctx) => {
          if (!unit.alive || !unit.skill || !unit.skill.active || !isStudent(ctx.unit)) return;
          const left = Number.isFinite(unit.skill.timeLeft) ? unit.skill.timeLeft : 0;
          grant(ctx.unit, left);
        }, { owner: unit });
      },
    };
  },
};
