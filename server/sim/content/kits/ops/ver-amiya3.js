// server/sim/content/kits/ops/ver-amiya3.js — 阿米娅（医疗） (char_1037_amiya3), 第三期 (act3autochess@V3_1) 商店干员.
//
// Sources: the V3_1 build (skill_table / character_table / the INC-X module row) and PRTS 阿米娅（医疗） / PRTS 分支特性信息
// 咒愈师.
//  * 分支特性 咒愈师 "攻击造成法术伤害，攻击敌人时为攻击范围内一名友方干员治疗相当于50 %/60 % 伤害的生命值" is
//    professions.js incantationmedic (installIncantation: every damage the operator deals) — not repeated here; the INC-X
//    module raises the seed through the trait bb (0.5 → 0.6).
//  * 天赋 诚挚期许: 在场时所有友方单位最大生命 +max_hp (8 %), and 技能期间所有友方单位每秒恢复 2.5 % 最大生命
//    (hp_recovery_per_sec_by_max_hp_ratio) — a 生命回复速度 (hpRegenRatio: 不因治疗加成放大, 禁疗拦不住; checklist 11),
//    never battle.heal. Both refresh as a 0.25 s aura (an ally deployed later gets them too).
//  * S1 哀恸共情 (MANUAL, 50 s): ASPD +attack_speed. Each normal attack's damage additionally heals every friendly unit of
//    the skill's own grid (x-1: the 12 cells around her and her own tile — PRTS 备注 "自身周围十二格") for
//    heal_scale × ATK. The heal runs on the attack's hit (before the trait's damageApplied heal — PRTS "先于特性").
//    The skill's range replaces her 3-3 while it runs (targeting.rangeGrid).
//  * S2 慈悲愿景 (MANUAL, 32 s): at once one attack of atk_scale × ATK (170 % Lv7) on EVERY enemy in range, each of them
//    停顿 at attack_speed / move_speed for debuff.duration s (7 s), +atk ATK per enemy hit (max max_stack_cnt = 5) for the
//    rest of the skill; from then on her damage is 真实 and she attacks 2 enemies at once. 整场战斗中该技能只能释放一次
//    (bb skill_max_trigger_time 1): after its single cast no SP comes back.
//    [ASSUMED] the opening burst is 法术伤害 (her own damage type) — "接下来的伤害类型变为真实" changes what follows.
import { num, talentBb, up, isMainHit, onHitBy, enemiesInGrid } from '../shared/tier1.js';
import { kitSkills, gridOf, chargeKind } from '../shared/version.js';
import { absoluteRangeKeys } from '../../../targeting.js';
import { COLS } from '../../../constants.js';

const S1 = 'skchr_amiya3_1';
const S2 = 'skchr_amiya3_2';
/** The 生命回复速度 aura refresh (s) — a little longer than the interval that renews it. */
const AURA = 0.25;
const AURA_HOLD = 0.4;

export default {
  char_1037_amiya3: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const hpPct = num(t0.max_hp, 0.08);
    const regen = num(t0.hp_recovery_per_sec_by_max_hp_ratio, 0.025);
    const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
      if (id === S1) {
        const g = gridOf(rec);
        return {
          kind: 'duration',
          mods: { aspd: num(sbb.attack_speed) },
          targeting: g ? { rangeGrid: g } : undefined,
        };
      }
      if (id === S2) {
        return {
          kind: 'duration',
          targeting: { maxTargets: 2 },
          attack: { dmgType: 'true' },
          onStart({ battle, unit, skill: sk }) {
            const scale = num(sbb.atk_scale, 1.7);
            const dur = num(sbb['amiya3_s_2[debuff].duration'], 7);
            const aspd = num(sbb['amiya3_s_2[debuff].attack_speed'], -60);
            const move = num(sbb['amiya3_s_2[debuff].move_speed'], -0.6);
            const hits = enemiesInGrid(battle, unit, null);
            for (const e of hits) {
              battle.dealDamage({ source: unit, target: e, amount: unit.s.atk * scale, type: 'arts', isSkill: true, tags: ['skill'] });
              if (e.alive) {
                battle.addBuff(e, { key: 'amiya3:s2debuff', duration: dur, mods: { aspd, moveMul: Math.max(0, 1 + move) }, source: unit, visible: true });
              }
            }
            const stacks = Math.min(num(sbb.max_stack_cnt, 5), hits.length);
            const per = num(sbb.atk, 0.25);
            if (stacks > 0 && per > 0) {
              battle.addBuff(unit, { key: 'amiya3:s2atk', duration: sk.duration + 0.05, mods: { atkPct: per * stacks }, source: unit, visible: true });
            }
          },
        };
      }
      return { kind: chargeKind(rec) };
    });
    return {
      skills,
      skill,
      install(battle, unit) {
        // 诚挚期许: 在场时所有友方单位最大生命 +hpPct; 技能期间每秒恢复 regen × 最大生命 (生命回复速度)
        battle.every(AURA, () => {
          if (!up(unit)) return;
          const regenOn = !!unit.skill?.active;
          for (const a of battle.alliesFor(unit)) {
            if (!a.alive || !a.deployed) continue;
            battle.addBuff(a, { key: `amiya3:hp:${unit.id}`, duration: AURA_HOLD, mods: { hpPct }, source: unit, tags: ['talent'] });
            if (regenOn && regen > 0) {
              battle.addBuff(a, { key: `amiya3:regen:${unit.id}`, duration: AURA_HOLD, mods: { hpRegenRatio: regen }, source: unit, tags: ['talent'] });
            }
          }
        }, { owner: unit, immediate: true });
        // S1 哀恸共情: each normal attack's hit heals the allies of the x-1 grid for heal_scale × ATK (before the trait)
        onHitBy(battle, unit, ({ dmg }) => {
          if (!dmg.isAttack || !isMainHit(dmg)) return;
          if (!(unit.skill?.active && unit.skill.id === S1)) return;
          const g = gridOf((chess?.skills ?? []).find((s) => s?.skillId === S1) ?? chess?.skill);
          const sbb = (chess?.skills ?? []).find((s) => s?.skillId === S1)?.bb ?? {};
          const amount = unit.s.atk * num(sbb.heal_scale, 0.2);
          if (!(amount > 0) || !g) return;
          const keys = new Set(absoluteRangeKeys(g, unit.tileR, unit.tileC, unit.dir, 0));
          for (const a of battle.alliesFor(unit)) {
            if (!a.alive || !a.deployed || a.kind === 'device') continue;
            if (!keys.has(a.tileR * COLS + a.tileC)) continue;
            battle.heal(unit, a, amount, { tags: ['skill'] });
          }
        });
        // 慈悲愿景: 整场战斗中该技能只能释放一次
        const uses = num((chess?.skills ?? []).find((s) => s?.skillId === S2)?.bb?.skill_max_trigger_time, 1);
        battle.on('spGain', (c) => {
          if (c.unit !== unit || unit.skill?.id !== S2) return;
          if (!unit.skill.active && unit.skill.activations >= uses) c.amount = 0;
        }, { owner: unit });
      },
    };
  },
};
