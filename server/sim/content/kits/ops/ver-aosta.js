// server/sim/content/kits/ops/ver-aosta.js — 奥斯塔 (char_346_aosta), 第三期 (act3autochess@V3_1) charId kit.
//
// 散射手 (reaperrange): the profession already attacks every enemy in range and gives the "前方一横排" ×frontScale on the
// trait's own grid (professions.js TUNE.reaperrange reads the record's trait.rangeGrid — the module's too). Normal form
// Lv4, elite `_b` = E2 Lv7 with module RPR-X 逃亡路上的应急小包 stage 1 (its stats 击中 already in the record: ATK 484,
// HP 1527; its trait line only raises the front multiplier 1.5 → 1.6 through the trait blackboard).
// Sources: the third-season build (data/versions/act3autochess-v3_1/chess.json — skill blackboards at the chess's level,
// the talent, the trait) and PRTS 奥斯塔 (skill / talent texts, potential levels, and the talent's 备注 "※此天赋的伤害
// 分类为法术持续伤害。").
//   * 天赋 尖钉 (talent bb `atk_scale` 0.14 / 0.20, `duration` 3): an attack makes an UNBLOCKED enemy bleed — every second
//     for `duration` s it takes `atk_scale` × her (live) ATK of arts damage, 法术持续伤害, onto a separate instance ("不受
//     特性影响": the trait's front-row ATK multiplier never scales it; it is not an attack, so the trait cannot).
//   * S1 迅捷打击·γ型 (duration 35 s): ATK +atk, ASPD +attack_speed.
//   * S2 影钉 (duration 21 s / 22 s elite): attack interval +base_attack_time s, ATK +atk, every attack roots its victims
//     for `attack@frozen_duration` s (束缚 = the engine's `bind` status; the blackboard key keeps the client's name) and
//     the talent's damage multiplier is ×`talent_scale` (2) while it runs. [ASSUMED] a bleed tick reads her ATK and the
//     影钉 doubling at the tick (not at the hit that applied it), and a re-hit restarts the `duration` s window.
import { batMod, num, skillBbOf, talentBb } from '../shared/tier1.js';
import { hasHp } from '../../../attack.js';
import { descOf, kitSkills } from '../shared/version.js';

const S1 = 'skcom_quickattack[3]';
const S2 = 'skchr_aosta_2';
const BLEED = 'aosta:bleed';

function aosta(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const bleedScale = num(t0.atk_scale, 0.14);   // full potential: 14 % normal / 20 % elite
  const bleedDur = num(t0.duration, 3);
  const talentMul = num(skillBbOf(chess, S2).talent_scale, 2);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      kind: 'duration', duration: num(rec?.duration, 35),
      mods: { atkPct: num(sbb.atk), aspd: num(sbb.attack_speed) },
    };
    if (id === S2) return {
      kind: 'duration', duration: num(rec?.duration, 21),
      // "攻击间隔增大": +base_attack_time s on the 2.3 s interval (the flat-addition convention of tier1.batMod)
      mods: { atkPct: num(sbb.atk), batPct: batMod(sbb.base_attack_time, chess, descOf(rec)) },
      attack: {
        onEachHit({ battle, unit, target }) {
          if (!target || target.side !== 'enemy' || !target.alive) return;
          battle.applyStatus(target, 'bind', { duration: num(sbb['attack@frozen_duration'], 1), source: unit });
        },
      },
    };
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    talents: [
      { install(battle, unit) { // 尖钉: an unblocked enemy hit by her attack bleeds once a second
        if (!(bleedScale > 0)) return;
        battle.on('hit', (c) => {
          const d = c.dmg, t = c.target;
          if (c.source !== unit || !d || !d.isAttack || !t || t.side !== 'enemy' || !t.alive || t.blockedBy) return;
          battle.addBuff(t, {
            key: BLEED, duration: bleedDur, interval: 1, source: unit, refresh: 'replace',
            onTick: ({ battle: b, unit: victim }) => {
              if (!victim.alive || victim.side !== 'enemy' || !hasHp(victim)) return;
              const sk = unit.skill;
              const mul = sk && sk.active && sk.id === S2 ? talentMul : 1;   // 影钉: the talent's multiplier doubles
              b.dealDamage({ source: unit, target: victim, amount: unit.s.atk * bleedScale * mul, type: 'arts',
                canDodge: false, tags: ['talent', 'dot', 'aosta:bleed'] });
            },
          });
        }, { owner: unit });
      } },
    ],
  };
}

export default { char_346_aosta: aosta };
