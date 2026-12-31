// server/sim/content/kits/ops/ver-greyy2.js — 承曦格雷伊 (char_1027_greyy2), 第三期 (act3autochess@V3_1) charId kit.
//
// 投掷手 (bombarder, SNIPER): ground-only splash of 0.9 and 50 % ATK aftershocks. The elite's
// `attack@enable_third_attack` grants a second aftershock. Normal form Lv4, elite `_b` = E2 Lv7.
// Sources: the third-season build (data/versions/act3autochess-v3_1/chess.json — skill blackboards at the chess's level,
// the talent, the trait) and PRTS 承曦格雷伊 (skill / talent texts and S2's 备注 "※仅普通攻击可触发天赋描述中的停顿效果；首次
// 伤害与余震分别计算天赋" and "※雷电球伤害半径为1，攻击力随承曦格雷伊的攻击力实时变化。※承曦格雷伊离场后，已存在的雷电球会留在
// 场上至其持续时间结束。").
//   * 天赋 窃光链缚 (talent bb `attack@prob` 0.25 / 0.40, `attack@sluggish` 2): a normal attack rolls a chance for 停顿 on
//     the enemy it damages — 备注: only normal attacks trigger it and the first damage and the aftershock roll separately,
//     so every damage instance of one normal attack (main, splash, aftershock) rolls on its own [ASSUMED for the splash
//     victims: the 备注 names 首次伤害 and 余震 only].
//   * S1 迅捷打击·γ型 (duration 35 s): ATK +atk, ASPD +attack_speed.
//   * S2 晨曦信标 (MANUAL, charges — `ct` 2 / the data's maxChargeTime 2): a 雷电球 is left where her target stood, pulsing
//     every `interval` (1.5) s for `projectile_delay_time` (8 s / 10 s) s: `atk_scale` × her (live) ATK of arts damage to
//     every enemy within 1 tile, and a `prob` (40 %) chance of `sluggish` (1.4 s) 停顿. The orb outlives her.
//     [ASSUMED] the orb is placed at the target's position at the cast (no flight time).
import { num, talentBb } from '../shared/tier1.js';
import { enemiesInGrid } from '../shared/tier1.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skcom_quickattack[3]';
const S2 = 'skchr_greyy2_2';
/** PRTS S2 备注 "※雷电球伤害半径为1". */
const RADIUS = 1;

function greyy2(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const prob = num(t0['attack@prob']);
  const sluggish = num(t0['attack@sluggish'], 2);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      kind: 'duration', duration: num(rec?.duration, 35),
      mods: { atkPct: num(sbb.atk), aspd: num(sbb.attack_speed) },
    };
    if (id === S2) return {
      kind: 'charges',   // "可充能2次" (the data's maxChargeTime 2)
      onStart({ battle, unit }) {
        const t = enemiesInGrid(battle, unit, null, { n: 1 })[0];
        if (!t) return;
        const { x, y } = t;
        const scale = num(sbb.atk_scale, 0.95);
        const interval = Math.max(0.1, num(sbb.interval, 1.5));
        const dur = num(sbb.projectile_delay_time, 8);
        const p = num(sbb.prob, 0.4);
        const sl = num(sbb.sluggish, 1.4);
        battle.fx('zone', { x, y, radius: RADIUS, dur, id: unit.id, skill: S2 });
        let left = Math.max(1, Math.round(dur / interval));   // one pulse per interval, the last an interval in
        // The orb is not hers any more ("离场后…留在场上至其持续时间结束"), so its timer carries no owner.
        const timer = battle.every(interval, (b) => {
          for (const e of b.foesInRadius(x, y, RADIUS, true)) {
            if (!e.alive) continue;
            b.dealDamage({ source: unit, target: e, amount: unit.s.atk * scale, type: 'arts', isSkill: true, tags: ['skill', 'greyy2:beacon'] });
            if (e.alive && p > 0 && b.rng.chance(p)) b.applyStatus(e, 'sluggish', { duration: sl, source: unit });
          }
          if (--left <= 0) timer.cancel();
        });
      },
    };
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    talents: [
      { install(battle, unit) { // 窃光链缚: a normal-attack damage instance may 停顿 its victim
        if (!(prob > 0) || !(sluggish > 0)) return;
        battle.on('hit', (c) => {
          const d = c.dmg, t = c.target;
          if (c.source !== unit || !d || !t || t.side !== 'enemy' || !t.alive) return;
          const normal = !!d.isAttack;
          const aftershock = Array.isArray(d.tags) && d.tags.includes('aftershock');
          if (!normal && !aftershock) return;
          if (!battle.rng.chance(prob)) return;
          battle.applyStatus(t, 'sluggish', { duration: sluggish, source: unit });
        }, { owner: unit });
      } },
    ],
  };
}

export default { char_1027_greyy2: greyy2 };
