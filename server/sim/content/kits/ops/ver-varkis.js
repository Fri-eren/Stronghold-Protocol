// server/sim/content/kits/ops/ver-varkis.js — 摆渡人 (char_4166_varkis) kit, 第三期 (V3_1) shop operator, tier 1
// 近卫·强攻手 (centurion). Registered by charId through VERSION_KIT_FILES: the third-season build gives him
// chess_char_1_10_a (摆渡人, tier 1), which today's data uses for 古米 — officialKitKey finds this file by charId.
//
// Sources: data/versions/act3autochess-v3_1/chess.json (skill / talent / module blackboards, Lv4 normal, Lv7 golden),
//   gamedata/official/excel/{character_table,skill_table}.json, PRTS https://prts.wiki/w/摆渡人 (技能 备注, 天赋, 模组).
//
// 特性 强攻手 "同时攻击阻挡的所有敌人": professions.js centurion (hitAllBlocked, up to blockCnt 2).
// 天赋 永志不忘 "在场时，所有【米诺斯】干员攻击生命比例不高于自身的敌人时攻击力提升至109%（E2 112%）". PRTS 备注:
//   "天赋效果于此类干员的每次计算伤害时触发，判断此时双方的生命比例，效果为对本次伤害的攻击力倍率提升" —
//   a source-calculation hook on every 米诺斯 ally (character_table nationId 'minos', not carried by data/chess.json's
//   normalised def: read `def.raw.nationId`), scaling the damage exactly once per instance.
//   米诺斯 (nationId 'minos') is the same attribute PRTS lists for 帕拉斯 / 摆渡人.
// 模组 CEN-Y 回家的路 (elite, stage 1, hp +120 / atk +48): "生命值高于50%时受到的物理伤害降低20%" — a conditional
//   物理减伤 buff (trait blackboard hp_ratio / damage_resistance; no engine rule covers it).
// S1 奔流: AUTO 攻击回复, "下次攻击造成相当于攻击力110%（Lv7 120%）的物理伤害，并连续攻击三次" ⇒ instant, the pending
//   attack at `atk_scale` × ATK with 3 body hits (professions.js `hits`; the extra instances give no 受击回复, §7.3).
// S2 同胞的意志: MANUAL 自动回复 30 s. Each attack is 155 % / 175 % ATK physical and heals himself for 6 % / 7 % max HP;
//   the part above his max HP becomes a 屏障 (PRTS: "※攻击必定进行治疗"; "※技能期间，任何施加在摆渡人身上的治疗效果都会被
//   标记为'可过量治疗'"; "非技能期间时屏障每秒流失100"). The shield stacks up to `max_hp_ratio` (100 %) and decays by
//   `dynamic_dec_per_sec` per second while the skill is not running.
//   [ASSUMED] `dynamic_dec_per_sec` 100 = 100 屏障/s (a flat amount, the reading that gives a ~16 s drain at his max HP
//   [1653] instead of 1 %/s of nothing); the decay keeps running after the skill ends until the shield is gone.
import { num, skillBbOf, talentBb, toggleBuff } from '../shared/tier1.js';

const S1 = 'skchr_varkis_1';
const S2 = 'skchr_varkis_2';
/** 屏障 buff key (one instance per unit, the shield itself in `shield`). */
const BARRIER = 'varkis:barrier';

export default {
  char_4166_varkis: (bb, chess, def) => {
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const t0 = talentBb(chess, 0);
    const talentScale = num(t0.talent_atk_scale, def?.golden ? 1.12 : 1.09);
    const tb = chess?.trait?.bb ?? {};                       // CEN-Y: hp_ratio .5, damage_resistance .2
    const modHpRatio = num(tb.hp_ratio, 0);
    const modDr = num(tb.damage_resistance, 0);
    const atkScale = num(b2['attack@s2_atk_scale'], def?.golden ? 1.75 : 1.55);
    const healRatio = num(b2['attack@hp_ratio'], def?.golden ? 0.07 : 0.06);
    const shieldCapRatio = num(b2.max_hp_ratio, 1);
    const decay = num(b2.dynamic_dec_per_sec, 100);

    /** Add `amount` to the shield, capped at `cap` (the buff keeps its place when emptied). */
    const addShield = (battle, unit, amount, cap) => {
      if (!(amount > 0)) return;
      const cur = unit.findBuff(BARRIER);
      const total = Math.min(cap, (cur?.shield ?? 0) + amount);
      if (cur) {
        if (total > (cur.shield ?? 0) + 1e-9) { cur.shield = total; unit.markDirty(); }
        return;
      }
      battle.addBuff(unit, {
        key: BARRIER, shield: total, keepEmptyShield: true, visible: true, interval: 1, tags: ['skill', 'barrier'],
        onTick({ unit: u, buff }) {
          // 非技能期间每秒流失 (PRTS 备注); a running skill keeps the shield.
          if (u.skill && u.skill.active) return;
          buff.shield = Math.max(0, (buff.shield ?? 0) - decay);
          u.markDirty();
        },
      });
    };

    const s1 = {
      kind: 'instant',
      attack: { atkScale: num(b1.atk_scale, 1), hits: 3 },   // 连续攻击三次
    };
    const s2 = {
      kind: 'duration',
      attack: { atkScale },
      // "每次攻击…并回复自身X%最大生命值；超出自身生命上限的生命值可转化为屏障" (PRTS: 攻击必定进行治疗)
      onAttack({ battle, unit }) {
        const cap = unit.s.maxHp * shieldCapRatio;
        const need = unit.s.maxHp * healRatio;
        const healed = battle.heal(unit, unit, need, { self: true });
        addShield(battle, unit, need - healed, cap);
      },
    };
    return {
      // The chess's default skill is S2 同胞的意志 (data isDefault); every selectable skill is authored (BRIEF).
      skill: s2,
      skills: { [S1]: s1, [S2]: s2 },
      install(battle, unit) {
        // 永志不忘 — every 米诺斯 operator's damage instance, judged on both HP ratios at the calculation.
        battle.on('damageCalculate', ({ source, target, dmg }) => {
          if (!source || source.side !== 'ally' || !target || target.side !== 'enemy' || !dmg) return;
          if (!(dmg.amount > 0) || dmg.type === 'element') return;
          if ((source.def?.raw?.nationId ?? source.def?.raw?.nation ?? null) !== 'minos') return;
          if (target.hpRatio > source.hpRatio + 1e-9) return;
          dmg.amount *= talentScale;
        }, { owner: unit });
        // CEN-Y "生命值高于50%时受到的物理伤害降低20%"
        if (modDr > 0) toggleBuff(battle, unit, 'varkis:module', () => unit.hpRatio > modHpRatio, { physTakenMul: 1 - modDr });
      },
    };
  },
};
