// server/sim/content/kits/ops/ver-sidero.js — 铸铁 (char_333_sidero), third-season (V3_1) charId kit.
// Sources: data/versions/act3autochess-v3_1/chess.json (normal Lv4 / elite Lv7) and PRTS 铸铁 (生命回复·γ型, 破浪回神,
// 佣兵之韧, 漫游者的压舱石).
//
// 术战者 trait 攻击造成法术伤害: professions.js artsfghter (the built record resolves dmgType arts).
// 生命回复·γ型 (S1, instant): 立即恢复最大生命的 heal_scale (40 % / 50 %).
// 破浪回神 (S2, 26 / 27 s): 攻击范围缩短 to her own tile (the skill's 0-1 rangeGrid — blocked enemies stay attackable),
// ATK +atk, and 每秒恢复最大生命的 hp_recovery_per_sec_by_max_hp_ratio (6 % / 7 %) — PRTS 备注 生命恢复为增加自身的
// 生命回复速度（百分比）属性，不受治疗加成和禁疗影响, so an hpRegenRatio mod, never battle.heal.
// 佣兵之韧 (T1, elite): 击杀 times (5) 个敌人后获得 攻击速度 +attack_speed (15) 和 抵抗 (one_minus_status_resistance
// -0.5 ⇒ 50 % 抵抗, shared/version.js resistValue) — once, for the battle.
// Module AFT-Y 漫游者的压舱石 (elite, stage 1): 特性追加 自身阻挡的敌人受到 10 % 的法术脆弱, and the trait override's
// damage_scale 1.1 [ASSUMED: the client trait bb is the only source; PRTS's module page prints the 法术脆弱 追加 only].
// The module's stage-2/3 佣兵之韧 changes (6 / 5 kills, +20 / +23 ASPD) are not on stage 1.

import { num, moduleOn, statBuff, talentBb, traitBb, up } from '../shared/tier1.js';
import { gridOf, kitSkills, posDur, resistValue } from '../shared/version.js';

const S1 = 'skcom_heal_self[3]';
const S2 = 'skchr_sidero_2';
const FRAGILE = 0.1;

function sidero(_bb, chess, def) {
  const t0 = talentBb(chess, 0);   // 佣兵之韧 (elite): times, attack_speed, one_minus_status_resistance
  const tb = traitBb(chess);       // AFT-Y: damage_scale 1.1 (elite module only)
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      kind: 'instant',
      onStart({ battle, unit }) {
        const n = unit.s.maxHp * num(sbb.heal_scale);
        if (n > 0) { battle.heal(unit, unit, n, { self: true }); battle.fx('heal', { x: unit.x, y: unit.y, id: unit.id, n }); }
      },
    };
    if (id === S2) return {
      kind: 'duration', duration: posDur(rec),
      mods: { atkPct: num(sbb.atk), hpRegenRatio: num(sbb['hp_recovery_per_sec_by_max_hp_ratio']) },
      targeting: { rangeGrid: gridOf(rec) ?? [[0, 0]] },
    };
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    talents: [{
      install(battle, unit) {
        const need = Math.max(1, Math.floor(num(t0.times, 5)));
        const aspd = num(t0.attack_speed), res = resistValue(t0.one_minus_status_resistance);
        const grant = () => {
          if (unit.mem.sideroEarned) return;
          unit.mem.sideroEarned = true;
          if (aspd) statBuff(battle, unit, 'talent:sidero:aspd', { aspd });
          if (res > 0) battle.applyStatus(unit, 'resist', { value: res, duration: Infinity, source: unit });
          battle.fx('buff', { x: unit.x, y: unit.y, id: unit.id, kind: 'sidero:talent' });
        };
        battle.on('kill', (c) => {
          if (c.killer !== unit || unit.mem.sideroEarned) return;
          unit.mem.sideroKills = (unit.mem.sideroKills ?? 0) + 1;
          if (unit.mem.sideroKills >= need) grant();
        }, { owner: unit });
        // the talent's progress lasts the battle: a redeployment keeps the earned bonus
        battle.on('deploy', (c) => {
          if (c.unit !== unit || !unit.mem.sideroEarned || !(res > 0)) return;
          battle.applyStatus(unit, 'resist', { value: res, duration: Infinity, source: unit });
        }, { owner: unit });
      },
    }],
    install(battle, unit) {
      if (!moduleOn(chess)) return;
      const ds = num(tb.damage_scale, 1);
      if (ds !== 1) statBuff(battle, unit, 'trait:sidero:dmg', { dmgDealtMul: ds });
      battle.every(0.2, () => {
        if (!up(unit)) return;
        for (const e of unit.blocking) {
          if (!e.alive || e.side !== 'enemy' || e.blockedBy !== unit) continue;
          battle.applyStatus(e, 'artsFragile', { value: FRAGILE, duration: 0.4, source: unit });
        }
      }, { owner: unit, immediate: true });
    },
  };
}

export default { char_333_sidero: sidero };
