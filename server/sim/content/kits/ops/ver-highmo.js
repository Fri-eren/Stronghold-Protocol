// server/sim/content/kits/ops/ver-highmo.js — 海沫 (char_4066_highmo), 第三期 (V3_1) shop chess charId kit.
// Sources: the V3_1 build blackboards and PRTS 海沫 (干员数据/wiki/海沫.txt).
//   * 特性 (收割者) "无法被友方角色治疗，攻击造成群体伤害，每攻击到一个敌人回复自身50生命，最大生效数等于阻挡数": the
//     profession's reaper profile (noHeal / allInRange / selfHeal from trait.bb value).
//   * 天赋 收割，给养: "每攻击到一个敌人回复自身35元素损伤，最大生效数等于阻挡数" — PRTS 备注: the same 0.1 s trigger window
//     as the trait. Element-gauge recovery (battle.healElement), not a heal.
//   * 天赋 罹患，浸染 "在【水月与深蓝之树】中，攻击速度+25，阻挡数+1": the condition is another mode's (集成战略 IS2), so it
//     stays inert in 卫戍协议 (as op-mcnist / op-radian note for their mode-gated module parts).
//   * S1 回首，断舍 (攻击回复 · 自动触发): the next attack at atk_scale × ATK, two hits.
//   * S2 泡影，殆尽 (自动回复 · 手动触发, 20 s): ATK +atk, prob physical dodge; an enemy falling inside her attack range or
//     blocked by her restores hp_ratio of her max HP (PRTS 备注: only a 地面敌人 of the range, or one she blocks).
//   * [ASSUMED] the S2 kill heal is a self heal through the reaper's 无法被友方治疗 (battle.heal source === target).
import { num, talentBb, skillBbOf } from '../shared/tier1.js';
import { isHpLoss } from '../../../attack.js';
import { bodyInRange } from '../../../body.js';
import { chargeKind, kitSkills } from '../shared/version.js';

const S1 = 'skchr_highmo_1';
const S2 = 'skchr_highmo_2';

function highmo(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const s2bb = skillBbOf(chess, S2);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) {
      return {
        kind: chargeKind(rec),
        attack: { atkScale: num(sbb.atk_scale, 1.2), hits: 2 },
      };
    }
    if (id === S2) {
      return {
        kind: 'duration', duration: rec?.duration,
        mods: { atkPct: num(sbb.atk), dodgePhys: num(sbb.prob) },
      };
    }
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    install(battle, unit) {
      // 收割，给养: element-gauge recovery, at most the block count per 0.1 s window (PRTS 备注)
      const elem = num(t0.value);
      if (elem > 0) {
        let winEnd = -Infinity, accepted = 0;
        battle.on('damageOutput', (c) => {
          const dmg = c.dmg;
          if (c.source !== unit || !unit.alive || !unit.deployed || !c.target || c.target.side !== 'enemy' || !(c.amount > 0)) return;
          if (!dmg || isHpLoss(dmg) || dmg.type === 'element') return;
          if (battle.time + 1e-9 >= winEnd) { winEnd = battle.time + 0.1; accepted = 0; }
          if (accepted >= Math.max(1, Math.floor(unit.s.blockCnt))) return;
          accepted++;
          battle.healElement({ target: unit, amount: elem });
        }, { owner: unit, priority: -10 });
      }
      // 泡影，殆尽: an enemy falling in her range / blocked by her restores hp_ratio of her max HP
      const ratio = num(s2bb.hp_ratio, 0.06);
      if (!(ratio > 0)) return;
      battle.on('kill', (c) => {
        const sk = unit.skill;
        if (c.killer !== unit || !unit.alive || !sk || !sk.active || sk.id !== S2) return;
        const v = c.victim;
        if (!v || v.side !== 'enemy' || v.isFlying) return;
        const keys = unit.rangeKeySet || new Set(unit.rangeKeys || []);
        if (v.blockedBy !== unit && !bodyInRange(v, keys)) return;
        battle.heal(unit, unit, unit.s.maxHp * ratio, { self: true, ignoreHealFree: true });
        battle.fx('heal', { x: unit.x, y: unit.y, id: unit.id });
      }, { owner: unit });
    },
  };
}

export default { char_4066_highmo: highmo };
