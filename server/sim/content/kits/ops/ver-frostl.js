// server/sim/content/kits/ops/ver-frostl.js — 霜叶 (char_193_frostl), 第三期 (act3autochess@V3_1) 商店干员.
// Kit keyed by charId through VERSION_KIT_FILES (the third-season build renumbers the chess ids).
//
// Sources: data/versions/act3autochess-v3_1/chess.json (normal Lv4 / elite Lv7 blackboards), PRTS 霜叶, the client
// battle_equip_table (uniequip_002_frostl).
//  * 特性 领主 "可以进行远程攻击，但此时攻击力降低至80%": professions.js lord (rangedScale from trait.bb.atk_scale) — not repeated.
//  * 天赋 掩护打击 (elite only): "攻击范围扩大，但攻击间隔略微增大" — talent.rangeGrid replaces the attack range, and
//    talent.bb.base_attack_time (+0.15 s flat) raises the interval (tier1.js batMod).
//  * 精锐 module LOR-X 不歇律动: "攻击附带10%攻击力的法术伤害" (trait.bb.atk_scale_m = 0.1) — a rider arts hit on every
//    physical attack, dealt from the hit hook (a nested settlement; the tag stops it from feeding itself).
//  * S1 寒霜枪刃 (AUTO): the next attack deals atk_scale × ATK and slows the target (move_speed for duration s).
//  * S2 凝冰枪刃: ASPD +attack_speed; every hit slows (move_speed) and, with prob, binds (束缚) it for debuff s.
//    [ASSUMED] S2 carries no slow-duration blackboard: 2 s, the S1 duration at the same level.
import { batMod, num, talentBb, talentGrid, traitBb } from '../shared/tier1.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skchr_frostl_1';
const S2 = 'skchr_frostl_2';

export default {
  char_193_frostl: (bb, chess, def) => {
    const tb = traitBb(chess);
    const t0 = talentBb(chess, 0);
    const coverGrid = talentGrid(chess, 0);
    const coverBat = batMod(num(t0.base_attack_time), chess, String(chess?.talents?.[0]?.desc ?? ''));
    const moduleScale = num(tb.atk_scale_m);
    const slow = (battle, unit, target, sbb, duration) => {
      const v = Math.abs(num(sbb.move_speed));
      if (v > 0) battle.applyStatus(target, 'slow', { value: v, duration, source: unit });
    };
    const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
      if (id === S1) {
        return {
          kind: 'instant',
          attack: {
            atkScale: num(sbb.atk_scale, 1.2),
            onEachHit({ battle, unit, target }) {
              if (target && target.alive) slow(battle, unit, target, sbb, num(sbb.duration, 2));
            },
          },
        };
      }
      if (id === S2) {
        return {
          kind: 'duration',
          mods: { aspd: num(sbb.attack_speed) },
          attack: {
            onEachHit({ battle, unit, target }) {
              if (!target || !target.alive) return;
              slow(battle, unit, target, sbb, 2); // [ASSUMED] 2 s: no slow-duration key in S2
              const p = num(sbb.prob, 0.2);
              if (p > 0 && battle.rng.chance(p)) battle.applyStatus(target, 'bind', { duration: num(sbb.debuff, 1.5), source: unit });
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
        // 掩护打击: the talent's own grid replaces the base attack range (a permanent range, not a rangeExtend), and
        // the interval grows by the talent's flat base_attack_time
        if (coverGrid) unit.rangeGrid = coverGrid.map((p) => [num(p[0]), num(p[1])]);
        if (coverBat) battle.addBuff(unit, { key: 'frostl:cover', mods: { batPct: coverBat }, persist: true, allowDead: true, tags: ['talent'] });
        // LOR-X 不歇律动: 攻击附带 atk_scale_m × ATK 的法术伤害
        if (moduleScale > 0) {
          battle.on('hit', (ctx) => {
            const d = ctx.dmg;
            if (ctx.source !== unit || !ctx.target || ctx.target.side !== 'enemy' || !d) return;
            if (!d.isAttack || d.isSplash || d.type !== 'phys') return;
            battle.dealDamage({ source: unit, target: ctx.target, amount: unit.s.atk * moduleScale, type: 'arts',
              isAttack: false, isSkill: !!d.isSkill, tags: ['talent', 'frostl:module'] });
          }, { owner: unit });
        }
      },
    };
  },
};
