// server/sim/content/kits/ops/ver-christ.js — Miss.Christine (char_4198_christ), 第三期 (act3autochess@V3_1) charId kit.
//
// 本源术师 (primcaster). Normal form Lv4, elite `_b` = E2 Lv7 with module PRI-X "黑色"贩卖机 stage 1. Sources: the
// third-season build (data/versions/act3autochess-v3_1/chess.json — skill blackboards at the chess's level, the talent,
// the trait, the module line) and PRTS Miss.Christine (skill / talent texts, the talent's 备注 "本天赋的“触发麻痹时”指的
// 是敌人的攻击被麻痹打断时（而非获得麻痹时）。", and S2's 备注 "※伤害半径1.5").
//   * 特性 "攻击造成法术伤害，可以造成元素伤害": the record's `dmgType` is 'phys' in this version's data (a build gap of the
//     third-season shop operators — tools/attack-classification.mjs makes every CASTER arts), so the kit restores arts.
//   * 天赋 诱人美馔 (talent bb `atk_scale` 0.9 normal / 1.3 elite, full potential): an enemy inside her attack range whose
//     normal attack is interrupted by 麻痹 (the engine's `palsyTrigger` hook) immediately takes `atk_scale` × ATK of
//     元素伤害 — not on GAINING a palsy stack, but on a stack firing.
//   * Elite module PRI-X: the trait blackboard `damage_scale` 1.1 — "对处于元素爆发期间的敌人造成的伤害提升至110%".
//   * S1 自由用餐礼仪 (duration 25 s): ATK +atk, two targets ("同时攻击2名敌人"), every hit attaches 神经损伤 =
//     `attack@ep_damage_ratio` of the HP damage it dealt ("伤害N%的…损伤", docs/SIM.md §7.2).
//   * S2 狂饮之宴 (duration 20 s, "停止攻击"): a 感知灵体 sits where her target stood at the cast ([ASSUMED] it does not
//     follow anything) and every `interval` s deals `atk_scale` × ATK of arts damage in a `projectile_range` (1.5) radius
//     around it, plus `atk_scale_ep` × ATK of 元素伤害 to a target in its 神经 burst.
import { num, talentBb, traitBb, up } from '../shared/tier1.js';
import { enemiesInGrid } from '../shared/tier1.js';
import { bodyInRange } from '../../../body.js';
import { hasHp } from '../../../attack.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skchr_christ_1';
const S2 = 'skchr_christ_2';
const NEURAL_BURST = 'neuralBurst';

function christ(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const tb = traitBb(chess);
  const thingScale = num(t0.atk_scale, 0.9);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      kind: 'duration', duration: num(rec?.duration, 25),
      mods: { atkPct: num(sbb.atk) },
      targeting: { maxTargets: Math.max(1, Math.floor(num(sbb['attack@max_target'], 2))) },
      attack: {
        onEachHit({ battle, unit, target, dealt }) {
          if (!target || target.side !== 'enemy' || !target.alive || !(dealt > 0)) return;
          const ratio = num(sbb['attack@ep_damage_ratio']);
          if (!(ratio > 0) || !hasHp(target)) return;
          battle.dealElementDamage({ source: unit, target, amount: dealt * ratio, element: 'neural' });
        },
      },
    };
    if (id === S2) {
      const radius = num(sbb.projectile_range, 1.5);
      const iv = Math.max(0.1, num(sbb.interval, 1));
      const scale = num(sbb.atk_scale, 0.75);
      const epScale = num(sbb.atk_scale_ep, 0.6);
      const pulse = (battle, unit, x, y) => {
        battle.fx('aoe', { x, y, radius, id: unit.id, skill: S2 });
        for (const e of battle.foesInRadius(x, y, radius, true)) {
          if (!e.alive) continue;
          battle.dealDamage({ source: unit, target: e, amount: unit.s.atk * scale, type: 'arts', isSkill: true, tags: ['skill', 'christ:s2'] });
          if (e.alive && epScale > 0 && e.findBuff(NEURAL_BURST) && hasHp(e)) {
            battle.dealDamage({ source: unit, target: e, amount: unit.s.atk * epScale, type: 'elemental', element: 'neural',
              canDodge: false, isSkill: true, tags: ['skill', 'elementDmg', 'christ:s2'] });
          }
        }
      };
      return {
        kind: 'duration', duration: num(rec?.duration, 20),   // "停止攻击": no normal attack while it runs
        attack: { noAttack: true },
        onStart({ battle, unit }) {
          const t = enemiesInGrid(battle, unit, null, { n: 1 })[0];
          unit.mem.christAnchor = t ? { x: t.x, y: t.y } : { x: unit.x, y: unit.y };
          unit.mem.christAcc = 0;
          pulse(battle, unit, unit.mem.christAnchor.x, unit.mem.christAnchor.y);
        },
        onTick({ battle, unit, dt }) {
          const a = unit.mem.christAnchor;
          if (!a) return;
          unit.mem.christAcc = (unit.mem.christAcc ?? 0) + dt;
          let guard = 0;
          while (unit.mem.christAcc + 1e-9 >= iv && guard++ < 8) {   // loop-cap: one pulse per interval
            unit.mem.christAcc -= iv;
            pulse(battle, unit, a.x, a.y);
          }
        },
        onEnd({ unit }) { unit.mem.christAnchor = null; unit.mem.christAcc = 0; },
      };
    }
    return { kind: 'instant' };
  });
  return {
    trait: { dmgType: 'arts' },  // official 特性; see the header on the record's 'phys'
    skills, skill,
    talents: [
      { install(battle, unit) { // 诱人美馔: an enemy in her range whose attack 麻痹 interrupts takes element damage
        if (!(thingScale > 0)) return;
        battle.on('palsyTrigger', (c) => {
          const e = c.enemy;
          if (!e || e.side !== 'enemy' || !e.alive || !up(unit) || !unit.rangeKeySet) return;
          if (!bodyInRange(e, unit.rangeKeySet) || !hasHp(e)) return;
          battle.dealDamage({ source: unit, target: e, amount: unit.s.atk * thingScale, type: 'elemental', element: 'neural',
            canDodge: false, tags: ['talent', 'elementDmg'] });
        }, { owner: unit });
      } },
      { install(battle, unit) { // PRI-X (elite): damage to an enemy in an element burst ×damage_scale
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

export default { char_4198_christ: christ };
