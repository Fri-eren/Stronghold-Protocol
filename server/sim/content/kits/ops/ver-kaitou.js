// server/sim/content/kits/ops/ver-kaitou.js — 折光 (char_499_kaitou), 第三期 (act3autochess@V3_1) charId kit.
//
// 本源术师 (primcaster). Normal form Lv4, elite `_b` = E2 Lv7 with module PRI-X 凡石 stage 1. Sources: the third-season
// build (data/versions/act3autochess-v3_1/chess.json — skill blackboards at the chess's level, talent, trait, module)
// and PRTS 折光 (character page: talent / skill texts and their 潜能 levels, which the blackboards match).
//   * 特性 "攻击造成法术伤害，可以造成元素伤害": primcaster adds no attack shape of its own, and this version's record
//     carries `dmgType` 'phys' (a build gap of the third-season shop operators — tools/attack-classification.mjs makes
//     every CASTER arts, as the default data does); the kit restores the official typing.
//   * 天赋 预先告知 (talent bb `atk` = 0.13 normal / 0.21 elite, full potential): ATK +atk while an enemy inside her
//     attack range is in its 凋亡 burst — the `apoptosisBurst` lock buff (attack/element.js, the 爆发冷却).
//   * Elite module PRI-X 凡石: the trait blackboard `damage_scale` 1.1 — "对处于元素爆发期间的敌人造成的伤害提升至110%".
//   * S1 镭射穿凿 (duration, data 20 s): ATK +atk; every hit attaches 凋亡损伤 = `attack@ep_damage_ratio` of the HP
//     damage it dealt ("伤害N%的…损伤", docs/SIM.md §7.2), and a target ALREADY in its 凋亡 burst takes
//     `attack@extra_ep_damage_scale` × ATK of 元素伤害. [ASSUMED] the burst state is read before this hit's gauge fill,
//     so a fill that bursts on this very hit does not also pay the rider.
//   * S2 热处理变色 (duration, data 30 s / 35 s): ASPD +attack_speed, one extra target ("额外攻击1个目标" — the blackboard
//     has no max_target key), and the same 元素伤害 rider on a bursting target.
import { num, talentBb, toggleBuff, traitBb, up } from '../shared/tier1.js';
import { hasHp } from '../../../attack.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skchr_kaitou_1';
const S2 = 'skchr_kaitou_2';
/** 凋亡损伤 burst lock: `<el>Burst` carries the flag `burstLock` (attack/element.js). */
const BURST = 'apoptosisBurst';

/** "攻击附带造成法术伤害N%的凋亡损伤": N of the HP damage just dealt (post-mitigation), docs/SIM.md §7.2. */
function attachApoptosis(battle, unit, target, dealt, ratio) {
  if (!(ratio > 0) || !(dealt > 0) || !target || !target.alive || !hasHp(target)) return;
  battle.dealElementDamage({ source: unit, target, amount: dealt * ratio, element: 'apoptosis' });
}

/** "若目标处于凋亡损伤爆发期间则对其额外造成相当于攻击力N%的元素伤害" (元素伤害 = elemental HP damage). */
function burstRider(battle, unit, target, scale) {
  if (!(scale > 0) || !target || !target.alive || !target.findBuff(BURST) || !hasHp(target)) return;
  battle.dealDamage({
    source: unit, target, amount: unit.s.atk * scale, type: 'elemental', element: 'apoptosis',
    canDodge: false, tags: ['skill', 'elementDmg'],
  });
}

function kaitou(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const tb = traitBb(chess);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      kind: 'duration', duration: num(rec?.duration, 20),
      mods: { atkPct: num(sbb.atk) },
      attack: {
        onEachHit({ battle, unit, target, dealt }) {
          if (!target || target.side !== 'enemy') return;
          burstRider(battle, unit, target, num(sbb['attack@extra_ep_damage_scale']));
          attachApoptosis(battle, unit, target, dealt, num(sbb['attack@ep_damage_ratio']));
        },
      },
    };
    if (id === S2) return {
      kind: 'duration', duration: num(rec?.duration, 30),
      mods: { aspd: num(sbb.attack_speed) },
      targeting: { maxTargets: 2 },  // her own target + the text's one extra target
      attack: {
        onEachHit({ battle, unit, target }) {
          if (!target || target.side !== 'enemy') return;
          burstRider(battle, unit, target, num(sbb['attack@extra_ep_damage_scale']));
        },
      },
    };
    return { kind: 'instant' };
  });
  return {
    trait: { dmgType: 'arts' },  // official 特性; see the header on the record's 'phys'
    skills, skill,
    talents: [
      { install(battle, unit) { // 预先告知: ATK while an enemy in range is in its 凋亡 burst
        const v = num(t0.atk);
        if (!(v > 0)) return;
        toggleBuff(battle, unit, 'kaitou:notice', () => up(unit)
          && battle.enemiesInKeys(unit.rangeKeys, unit, { canHitFly: true }).some((e) => !!e.findBuff(BURST)), { atkPct: v });
      } },
      { install(battle, unit) { // PRI-X 凡石 (elite): damage to an enemy in an element burst ×damage_scale
        const ds = num(tb.damage_scale, 1);
        if (!(ds > 1)) return;
        battle.on('hit', (c) => {
          if (c.source !== unit || !c.target || c.target.side !== 'enemy') return;
          if (c.target.s.flags.burstLock) c.dmg.mul *= ds;
        }, { owner: unit });
      } },
    ],
  };
}

export default { char_499_kaitou: kaitou };
