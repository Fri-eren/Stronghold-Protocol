// server/sim/content/kits/ops/ver-acrbot.js — “暴躁铁皮” (char_618_acrbot), the third-season (V3_1) special operator.
//
// Not a shop chess and not a 自选 pick: band_mech (森蚺 · 暴躁铁皮) grants chess_char_5_22_a in round 1, and 森蚺's own
// kit never fields it. It is therefore registered by charId through VERSION_KIT_FILES (the third-season build reuses
// chess_char_5_22_a for 妮芙 on the default data; KIT_CHAR_IDS keeps the by-id kit for her and officialKitKey finds this
// file by the record's charId here).
//
// Sources: PRTS 《“暴躁铁皮”》 (干员数据/wiki/“暴躁铁皮”.txt), the V3_1 roster (干员数据/operators.json); no character_table
// record exists in 79.2.0, so the body comes from that page and tools/repair-third-special-op.mjs.
//   * 特性 "无法被友方角色治疗": subProfessionId 'unyield' → professions.js unyield { noHeal: true }.
//   * 天赋 酋长之威: 阻挡数+1 (data blockCnt 3), 攻击距离+1 (elite +2: a permanent rangeExtend), 卫戍协议中可以穿戴4件装备
//     (elite +2 — data equipSlots, shared/equipSlots.js).
//   * 天赋 荒蛮之心: on death, an arts splash around itself for 100/150 % of its (cached) ATK — 1.7 radius per PRTS 备注
//     ("爆炸半径1.7") — and stun 3/5 s. The blast uses the ATK it had before death (PRTS 备注 "采用干员死亡前的缓存攻击力").
//   * 技能 大丑的愤怒 (攻击回复 · 手动触发, 20 s): ATK +atk, max HP +max_hp, interval −base_attack_time s, and 技能期间免疫
//     异常状态 (stun / freeze / cold / sleep / silence / levitate, cancelled through beforeStatus; PRTS 备注 lists 冻结、沉默、
//     晕眩、浮空、小睡、睡眠). The active skill allows allied targets in its attack range, subject to 孤立 (PRTS 备注).
//   * 特性 "攻击阻挡的所有敌人": profile hitAllBlocked — up to the unit's block count.
import { num, batMod } from '../shared/tier1.js';

/** PRTS 备注: "爆炸半径1.7". */
const BLAST_RADIUS = 1.7;
/** Statuses "免疫异常状态" covers (the status catalogue's keys). */
const IMMUNE = new Set(['stun', 'freeze', 'cold', 'sleep', 'silence', 'levitate', 'fear']);

export default {
  char_618_acrbot: (bb, chess, def) => {
    const elite = !!def?.golden;
    // The skill blackboard is the record's (normal Lv4 / elite Lv7); fallbacks repeat the PRTS levels.
    const atkPct = num(bb.atk, elite ? 1.9 : 1.6);
    const hpPct = num(bb.max_hp, elite ? 0.75 : 0.6);
    const batPct = batMod(num(bb.base_attack_time, -0.6), chess, String(chess?.skill?.desc ?? ''));
    // 酋长之威: +1 attack distance, +1 more for the elite ("精锐状态攻击距离额外+1").
    const rangeExtend = elite ? 2 : 1;
    // 荒蛮之心 uses the equipped UNY-X talent values when present.
    const blast = chess?.talents?.find(t => t.fromModule && t.bb?.projectile_range != null)?.bb;
    const blastScale = num(blast?.atk_scale, elite ? 1.5 : 1);
    const blastStun = num(blast?.stun, elite ? 5 : 3);
    const blastRadius = num(blast?.projectile_range, BLAST_RADIUS);
    return {
      trait: { hitAllBlocked: true },
      skill: {
        kind: 'duration',
        mods: { atkPct, hpPct, batPct },
        attack: { friendlyFire: true },
      },
      talents: [
        {
          // 荒蛮之心 — the blast is not a normal attack: it ignores the target's DEF? No: arts damage still goes through RES.
          install(battle, unit) {
            battle.on('death', (c) => {
              if (c.unit !== unit) return;
              const atk = unit.s && unit.s.atk > 0 ? unit.s.atk : 0;
              const amount = atk * blastScale;
              if (!(amount > 0)) return;
              const hit = battle.enemiesInRadius(unit.x, unit.y, blastRadius);
              if (!hit.length) return;
              battle.fx('aoe', { x: unit.x, y: unit.y, radius: blastRadius, id: unit.id, skill: 'acrbot:rage' });
              for (const e of hit) {
                if (!e.alive) continue;
                battle.dealDamage({ source: unit, target: e, amount, type: 'arts', isSkill: true, tags: ['talent', 'acrbot:rage'] });
                if (blastStun > 0 && e.alive) battle.applyStatus(e, 'stun', { duration: blastStun, source: unit });
              }
            }, { owner: unit });
          },
        },
      ],
      install(battle, unit) {
        // 酋长之威: a permanent attack-distance bonus (the card's range grid grows with it: units.js rangeExtend).
        battle.addBuff(unit, { key: 'acrbot:chief', mods: { rangeExtend }, persist: true, allowDead: true });
        // 大丑的愤怒: "技能期间免疫异常状态".
        battle.on('beforeStatus', (c) => {
          if (c.target !== unit || !unit.skill?.active) return;
          if (IMMUNE.has(c.status)) c.cancel = true;
        }, { owner: unit });
      },
    };
  },
};
