// server/sim/content/kits/ops/ver-quercu.js — 夏栎 (char_492_quercu) kit, 第三期 (V3_1) shop operator, tier 1
// 辅助·护佑者 (blessing). Registered by charId through VERSION_KIT_FILES: the third-season build gives her
// chess_char_1_11_a (夏栎, tier 1), which today's data uses for 地灵 — officialKitKey finds this file by charId.
//
// Sources: data/versions/act3autochess-v3_1/chess.json (skill / talent / trait blackboards, Lv4 normal, Lv7 golden),
//   gamedata/official/excel/{character_table,skill_table}.json, PRTS https://prts.wiki/w/夏栎 (天赋 / 技能 / 模组).
//
// 特性 护佑者 "攻击造成法术伤害，技能开启后改为治疗友方单位（治疗量相当于75%攻击力，模组 100%）": professions.js has NO
//   `blessing` entry, so the kit implements both halves — the trait's heal ratio is the trait blackboard
//   `heal_scale` (75 % / 100 % with the module), each skill's `attack` override turns her normal attack into that heal
//   while it runs (docs/SIM.md §7.3), `heal: true` makes the DEFAULT trigger wait for an injured ally instead of an
//   enemy (§7.1). The damage typing of the non-skill attack is restored as arts: the V3_1 record carries the import
//   default 'phys' over professions.js SUPPORT's 'arts' (same shortfall as 慕斯 / 星极 / 铸铁 / 薇薇安娜 / 史尔特尔).
// 天赋 丛林的荫庇 "攻击范围内的友军生命大于70%时，使其获得8%（E2 14%，本模组 16%）的庇护" — PRTS 备注 "生命值判断每0.1秒
//   进行一次"; PRTS corrects the text to 大于等于. 庇护 is ONE shared effect per unit (gamedata_const ba.protect, 同名效果
//   取最高) ⇒ shared/tier1.js `holdProtect` (the PROTECT key), refreshed every 0.1 s while the condition holds.
// 模组 BLS-X 锈枝 (elite, stage 1, hp +60 / atk +15 / def +10): the trait heal ratio 100 % (trait blackboard).
// S1 大地的慈悲: MANUAL 自动回复, "攻击力+20%（Lv7 30%），技能持续时间无限，可主动关闭技能" ⇒ toggle (the mode never closes
//   a skill by itself: PRTS 卫戍协议/帮助 技能操作 「通常不会自动关闭技能」). While it runs she heals with her trait's ratio.
// S2 生灵的回响: MANUAL 自动回复 13 s (Lv7 15 s), "+36（Lv7 +45）攻击速度，并在治疗目标时为其恢复1点技力" — ASPD mod, and
//   every heal of hers gives the healed ally `sp` (1) SP (shared/tier1.js `giveSp`: no SP during that ally's own timed
//   skill, the engine's 阻回 rule).
import { giveSp, holdProtect, num, skillBbOf, talentBb, traitBb } from '../shared/tier1.js';
import { COLS } from '../../../constants.js';

const S1 = 'skchr_quercu_1';
const S2 = 'skchr_quercu_2';
/** 丛林的荫庇 — PRTS 备注 "生命值判断每0.1秒进行一次". */
const TALENT_TICK = 0.1;

export default {
  char_492_quercu: (bb, chess, def) => {
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const t0 = talentBb(chess, 0);
    const tb = traitBb(chess);
    // 护佑者: the trait heal ratio (0.75, 1.0 with BLS-X) — the skill's attack becomes this heal while it runs.
    const healScale = num(tb.heal_scale, def?.golden ? 1 : 0.75);
    const protectValue = num(t0.damage_resistance, def?.golden ? 0.16 : 0.1);
    const protectHp = num(t0.hp_ratio, 0.7);
    const healAttack = { dmgType: 'heal', heal: { mode: 'single' }, healScale };
    const s1 = {
      kind: 'toggle',
      mods: { atkPct: num(b1.atk) },
      heal: true,
      attack: { ...healAttack },
    };
    const s2Sp = num(b2.sp, 1);
    const s2 = {
      kind: 'duration',
      mods: { aspd: num(b2.attack_speed) },
      heal: true,
      attack: { ...healAttack },
      onStart({ battle, unit }) {
        // "在治疗目标时为其恢复1点技力" — her heals while the skill runs (the trait's heal mode is this attack)
        unit.mem.quercuSp = battle.on('heal', (ctx) => {
          if (ctx.source !== unit || !unit.skill || !unit.skill.active) return;
          const t = ctx.target;
          if (!t || !t.alive || t.side !== 'ally' || !(s2Sp > 0)) return;
          giveSp(t, s2Sp, 'quercu:s2');
        }, { owner: unit });
      },
      onEnd({ battle, unit }) {
        if (unit.mem.quercuSp) battle.off(unit.mem.quercuSp);
        unit.mem.quercuSp = null;
      },
    };
    return {
      // The chess's default skill is S2 生灵的回响 (data isDefault); every selectable skill is authored (BRIEF).
      skill: s2,
      skills: { [S1]: s1, [S2]: s2 },
      trait: { dmgType: 'arts' },   // 护佑者 "攻击造成法术伤害" over the V3_1 record's 'phys' — header
      install(battle, unit) {
        // 丛林的荫庇: every selectable ally on her range whose HP ratio is at or above `hp_ratio` holds 庇护.
        battle.every(TALENT_TICK, () => {
          if (!unit.alive || !unit.deployed || !unit.rangeKeySet) return;
          for (const a of battle.allyUnits) {
            if (!a.alive || a.hidden || a.kind === 'device' || a.hpRatio + 1e-9 < protectHp) continue;
            if (!unit.rangeKeySet.has(a.tileR * COLS + a.tileC)) continue;
            if (!battle.allySelectable(a, unit)) continue;      // 孤立 units take no ally effect
            holdProtect(battle, a, protectValue, TALENT_TICK * 1.5, unit);
          }
        }, { owner: unit, immediate: true });
      },
    };
  },
};
