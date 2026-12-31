// server/sim/content/kits/ops/ver-meteo.js — 陨星 (char_219_meteo), 第三期 (act3autochess@V3_1) 商店干员.
// Kit keyed by charId through VERSION_KIT_FILES.
//
// Sources: data/versions/act3autochess-v3_1/chess.json (normal Lv4 / elite Lv7 blackboards), PRTS 陨星, the client
// battle_equip_table (uniequip_002_meteo).
//  * 特性 炮手 "攻击造成群体物理伤害": professions.js aoesniper splash — not repeated.
//  * 天赋 爆破附着改装: "普通攻击和技能释放时，15%/30%几率当次攻击的攻击力+60%" (talent.bb prob / atk). One roll per ATTACK
//    (the DamageInfo attackId groups the main hit and its splash), scaling the pre-mitigation amount (攻击力, never the
//    post-DEF dmg.mul).
//  * 精锐 module ART-Y 无名的身份牌: "攻击时无视敌人100点的防御力" (trait.bb.def_penetrate_fixed) — a permanent defIgnoreFlat.
//  * S1 霰射弹头 (AUTO): the next attack explodes wider (radius 2.0 [ASSUMED]: the text says 爆炸范围扩大 but no blackboard
//    and PRTS gives no number; the branch's own splash is 1.1) at atk_scale × ATK.
//  * S2 高爆弹头: a flame shell at atk_scale × ATK on every enemy of the blast, and each hit target loses def DEF for
//    duration s. [ASSUMED] "立即发射" is modelled as the next attack's override (the engine's instant-attack pattern:
//    the DEFAULT trigger casts it when she is about to attack).
import { num, talentBb, traitBb } from '../shared/tier1.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skchr_meteo_1';
const S2 = 'skchr_meteo_2';
/** [ASSUMED] 霰射弹头 "爆炸范围扩大": 2.0 tiles (no client blackboard key; PRTS 备注 gives no radius). */
const S1_RADIUS = 2.0;

export default {
  char_219_meteo: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const prob = num(t.prob);
    const boost = num(t.atk);
    const pen = num(traitBb(chess).def_penetrate_fixed);
    const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
      if (id === S1) return { kind: 'instant', attack: { atkScale: num(sbb.atk_scale, 1.5), splashRadius: S1_RADIUS } };
      if (id === S2) {
        return {
          kind: 'instant',
          attack: {
            atkScale: num(sbb.atk_scale, 2.1),
            onEachHit({ battle, unit, target }) {
              if (!target || !target.alive) return;
              const cut = num(sbb.def);
              if (cut) battle.addBuff(target, { key: 'meteo:defdown', duration: num(sbb.duration, 10), mods: { defFlat: cut }, source: unit, visible: true, tags: ['skill'] });
            },
          },
        };
      }
      return { kind: 'instant' };
    });
    return {
      skills,
      skill,
      install(battle, unit) {
        // ART-Y 无名的身份牌: 攻击时无视敌人 100 点防御力
        if (pen > 0) battle.addBuff(unit, { key: 'meteo:module', mods: { defIgnoreFlat: pen }, persist: true, allowDead: true, tags: ['module'] });
        // 爆破附着改装: one roll per attack (attackId), the whole hit (main + splash) carries it
        if (prob > 0 && boost > 0) {
          let rolled = -1;
          let hit = false;
          battle.on('hit', (ctx) => {
            const d = ctx.dmg;
            if (ctx.source !== unit || !ctx.target || ctx.target.side !== 'enemy' || !d || !d.isAttack) return;
            const id = d.attackId ?? 0;
            if (id !== rolled) {
              rolled = id;
              hit = battle.rng.chance(prob);
              if (hit) battle.fx('crit', { x: ctx.target.x, y: ctx.target.y, id: unit.id });
            }
            if (hit) d.amount *= 1 + boost;
          }, { owner: unit });
        }
      },
    };
  },
};