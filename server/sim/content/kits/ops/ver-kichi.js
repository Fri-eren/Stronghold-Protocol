// server/sim/content/kits/ops/ver-kichi.js — 吉星 (char_4203_kichi), 第三期 (V3_1) shop chess charId kit.
// Sources: the V3_1 build blackboards and PRTS 吉星 (干员数据/wiki/吉星.txt).
//   * 特性 (散射手) "攻击范围内的所有敌人，对自己前方一横排的敌人攻击力提升至150%": the profession's reaperrange profile
//     (allInRange, front scale from trait.bb atk_scale; the elite RPR-X stage 1 raises it to 160%).
//   * 天赋 好运连击！: "上场后每击倒过一种敌人，自身造成的伤害+6%，最多叠加3次" — PRTS 备注: a distinct enemy internal id
//     (not a name); the record is cleared when she leaves the field. Damage-dealt multiplier (dmgDealtMul).
//   * S1 欢迎您来！ (自动回复 · 手动触发, 33/36 s): attack interval +base_attack_time (a flat addition, batMod), and after every
//     attack her ATK +atk, up to max_stack_cnt times (additive while the skill runs).
//   * S2 吉星高照！ (自动回复 · 手动触发, 27/30 s): attack interval +base_attack_time, ATK +atk; every attack applies one of
//     the three effects to the enemies it hit, cycling 停顿 → 束缚 → 晕眩 from the cast (PRTS 备注 "每次开启技能总是从停顿开始
//     循环").
import { batMod, num, talentBb } from '../shared/tier1.js';
import { descOf, kitSkills } from '../shared/version.js';

const S1 = 'skchr_kichi_1';
const S2 = 'skchr_kichi_2';
const S1_KEY = 'kichi:attend:atk';
const LUCK_KEY = 'kichi:luck';

function kichi(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) {
      const atk = num(sbb.atk, 0.15);
      const max = Math.max(1, Math.floor(num(sbb.max_stack_cnt, 4)));
      return {
        kind: 'duration', duration: rec?.duration,
        mods: { batPct: batMod(num(sbb.base_attack_time, 0.5), chess, descOf(rec)) },
        onStart({ battle, unit }) { unit.mem.kichiStacks = 0; battle.removeBuff(unit, S1_KEY); },
        onEnd({ battle, unit }) { unit.mem.kichiStacks = 0; battle.removeBuff(unit, S1_KEY); },
        onAttack({ battle, unit }) {
          if (!unit.alive) return;
          const n = Math.min(max, (unit.mem.kichiStacks || 0) + 1);
          unit.mem.kichiStacks = n;
          battle.addBuff(unit, { key: S1_KEY, mods: { atkPct: atk * n }, source: unit, tags: ['skill'] });
        },
      };
    }
    if (id === S2) {
      const cycle = [
        ['sluggish', num(sbb['attack@sluggish'], 1)],
        ['bind', num(sbb['attack@unmoveable'], 1)],
        ['stun', num(sbb['attack@stun'], 1)],
      ];
      return {
        kind: 'duration', duration: rec?.duration,
        mods: { atkPct: num(sbb.atk, 0.45), batPct: batMod(num(sbb.base_attack_time, 0.7), chess, descOf(rec)) },
        onStart({ unit }) { unit.mem.kichiCycle = 0; },
        onAttack({ battle, unit, targets }) {
          const list = targets || [];
          if (!list.length) return;
          const i = (unit.mem.kichiCycle || 0) % cycle.length;
          unit.mem.kichiCycle = i + 1;
          const [key, dur] = cycle[i];
          if (!(dur > 0)) return;
          for (const t of list) if (t && t.alive && t.side === 'enemy') battle.applyStatus(t, key, { duration: dur, source: unit });
        },
      };
    }
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    install(battle, unit) {
      // 好运连击！: a distinct enemy type killed while on the field adds damage_scale, up to max_stack_cnt
      const per = num(t0.damage_scale);
      const max = Math.max(0, Math.floor(num(t0.max_stack_cnt, 3)));
      const seen = new Set();
      battle.on('deploy', (c) => {
        if (c.unit !== unit) return;
        seen.clear();
        battle.removeBuff(unit, LUCK_KEY);
      }, { owner: unit });
      if (!(per > 0) || !(max > 0)) return;
      battle.on('kill', (c) => {
        if (c.killer !== unit || !unit.alive) return;
        const v = c.victim;
        if (!v || v.side !== 'enemy' || seen.size >= max) return;
        const kind = v.defId ?? v.def?.id ?? null;
        if (kind == null || seen.has(kind)) return;
        seen.add(kind);
        battle.addBuff(unit, { key: LUCK_KEY, mods: { dmgDealtMul: 1 + seen.size * per }, source: unit, tags: ['talent'] });
      }, { owner: unit });
    },
  };
}

export default { char_4203_kichi: kichi };
