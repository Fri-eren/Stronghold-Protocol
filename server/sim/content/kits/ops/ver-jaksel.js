// server/sim/content/kits/ops/ver-jaksel.js — 杰克 (char_347_jaksel) kit, 第三期 (V3_1) shop operator, tier 1 近卫·斗士.
//
// Registered by charId through VERSION_KIT_FILES: the third-season build gives him chess_char_1_12_a (杰克, tier 1), which
// today's data uses for 艾丝黛尔 — content/index.js officialKitKey finds this file by the record's charId.
//
// Sources: data/versions/act3autochess-v3_1/chess.json (skill / talent / module blackboards, Lv4 normal, Lv7 golden),
//   gamedata/official/excel/{character_table,skill_table}.json, PRTS https://prts.wiki/w/杰克 (技能 备注, 天赋, 模组).
//
// 特性 斗士 "能够阻挡一个敌人": professions.js fighter (blockCnt from the data = 1).
// 天赋 极速闪避 "获得18%（+3%）的物理闪避，闪避成功后攻击速度+6（持续5秒，不可叠加）" (E2 33 % / +12):
//   a permanent `dodgePhys` buff and, on every dodge, one refreshed (不可叠加 ⇒ refresh 'replace') ASPD buff.
// 模组 FGT-X D32钢椅 (elite, stage 1, hp +120 / atk +20 / def +10): trait "拥有15%的物理闪避" — additive with the
//   talent's dodge [ASSUMED: two independent 物理闪避 sources of one operator add; PRTS only states how the SKILL's
//   extra dodge combines ("※与天赋闪避乘算叠加"), see S2].
// S1 给你一拳！: AUTO 攻击回复, "下次攻击的攻击力提高至180%" (Lv7 210 %) ⇒ instant with the next attack at
//   `attack@atkScale` × ATK (提高至 = the multiplier itself, not a +%).
// S2 全神贯注！: MANUAL 自动回复, 10 s (Lv7 15 s), 停止攻击 (disarm) + 额外物理闪避 50 % (Lv7 60 %), and every dodged
//   physical hit answers immediately with one counter (135 % / 150 % ATK, phys) — "反击频率不小于80%（Lv7 60%）的攻击间隔"
//   (`base_attack_time`). PRTS 备注: "※与天赋闪避乘算叠加" — each 物理闪避 source is an independent roll in the engine
//   (buffs.js aggregateMods: 1 − Π(1 − p) per buff), so the talent's, the module's and the skill's dodge each carry
//   their own value and the total is 1 − (1 − p_talent)(1 − p_module)(1 − ps).
//   [ASSUMED] the counter is a separate damage instance (not a normal attack — the unit is disarmed) that no attack SP,
//   ammo or 反击 hook sees; it is tagged 'counter'.
import { enemiesInGrid, num, skillBbOf, talentBb } from '../shared/tier1.js';

const S1 = 'skchr_jaksel_1';
const S2 = 'skchr_jaksel_2';

export default {
  char_347_jaksel: (bb, chess, def) => {
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const t0 = talentBb(chess, 0);
    const talentDodge = num(t0.prob, def?.golden ? 0.33 : 0.18);
    const moduleDodge = num(chess?.trait?.bb?.prob, 0);          // FGT-X "拥有15%的物理闪避"
    const evadeAspd = num(t0['charge_atk_speed_on_evade.attack_speed'], 0);
    const evadeDuration = num(t0['charge_atk_speed_on_evade.duration'], 5);
    const counterScale = num(b2['attack@atk_scale'], 1.35);
    const counterGap = num(b2.base_attack_time, 0.8);           // 反击间隔 ≥ X × 攻击间隔
    const skillDodge = num(b2['jaksel_skill_2[evade].prob'], 0.5);

    /** One counter: the first targetable enemy of the current range, at `counterGap` attack intervals at most. */
    const counter = (battle, unit) => {
      if (!unit.alive || !unit.deployed || unit.s.flags.stun || unit.s.flags.freeze) return;
      if (battle.time < (unit.mem.jakselCounterAt ?? -1) - 1e-9) return;
      const list = enemiesInGrid(battle, unit, null);
      const target = list[0];
      if (!target) return;
      unit.mem.jakselCounterAt = battle.time + unit.s.interval * counterGap;
      battle.dealDamage({ source: unit, target, amount: unit.s.atk * counterScale, type: 'phys', isSkill: true, tags: ['skill', 'counter', 'jaksel:counter'] });
      battle.fx('counter', { id: unit.id, target: target.id });
    };

    const s2 = {
      kind: 'duration',
      // 停止攻击敌人 + 额外物理闪避 (its own roll, multiplied with the talent's — see the header)
      mods: { dodgePhys: skillDodge },
      flags: { disarm: true },
      onStart({ battle, unit }) {
        unit.mem.jakselDodge = battle.on('dodge', (ctx) => {
          if (ctx.target !== unit) return;
          counter(battle, unit);
        }, { owner: unit });
      },
      onEnd({ battle, unit }) {
        if (unit.mem.jakselDodge) battle.off(unit.mem.jakselDodge);
        unit.mem.jakselDodge = null;
      },
    };
    const s1 = { kind: 'instant', attack: { atkScale: num(b1.atk_scale, 1) } };
    const kit = {
      // The chess's default skill is S2 全神贯注！(data isDefault); every selectable skill is authored (BRIEF).
      skill: s2,
      skills: { [S1]: s1, [S2]: s2 },
    };
    // 天赋 极速闪避: the permanent dodge, the module's line, and the ASPD charge of a successful dodge.
    kit.install = (battle, unit) => {
      // two independent 物理闪避 rolls: the talent's own and the module's (buffs.js: 1 − Π(1 − p))
      if (talentDodge > 0) battle.addBuff(unit, { key: 'jaksel:evade', mods: { dodgePhys: talentDodge }, persist: true, allowDead: true, tags: ['talent'] });
      if (moduleDodge > 0) battle.addBuff(unit, { key: 'jaksel:evadeModule', mods: { dodgePhys: moduleDodge }, persist: true, allowDead: true, tags: ['module'] });
      battle.on('dodge', (ctx) => {
        if (ctx.target !== unit || !unit.alive || !(evadeAspd > 0)) return;
        battle.addBuff(unit, { key: 'jaksel:evadeAspd', duration: evadeDuration, mods: { aspd: evadeAspd }, tags: ['talent'] });
      }, { owner: unit });
    };
    return kit;
  },
};
