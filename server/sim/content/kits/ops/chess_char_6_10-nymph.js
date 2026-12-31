// server/sim/content/kits/ops/chess_char_6_10-nymph.js — 妮芙 (char_4146_nymph) kit, tier 6 (hidden).
// Conventions of the tier-6 kits: ../shared/tier6.js; kit contract and rules: ../README.md.

import { bodyInRange } from '../../../body.js';
import { num, tbb, live, elementDmg } from '../shared/tier6.js';

// ------------------------------------------------------------------------------------------------------------------
// 妮芙 chess_char_6_10 (本源术师, hidden tier-6 entry) — S2 怵然震爆; 失魂; 窥心钥; module 心声

function nymph(bb, chess, def) {
  const t0 = tbb(def, 0), t1 = tbb(def, 1), tb = def?.traitBb || {};
  const soul = (battle, unit, t, scale) => {
    const burst = t.findBuff('apoptosisBurst');
    if (!burst || !(scale > 0)) return;
    const key = `nymph:soul:${unit.id}`;
    const cur = t.findBuff(key);
    if (cur) { cur.data.scale = Math.max(cur.data.scale, scale); cur.timeLeft = Math.max(cur.timeLeft, burst.timeLeft); return; }
    battle.addBuff(t, {
      key, duration: Math.max(0.1, burst.timeLeft), interval: 1, source: unit, data: { scale },
      // 元素伤害 = the 'elemental' damage type (no DEF/RES, × elementalTakenMul)
      onTick: ({ unit: e, buff }) => { if (e.findBuff('apoptosisBurst')) battle.dealDamage(unit, e, { amount: unit.s.atk * buff.data.scale, type: 'elemental', element: 'apoptosis', canDodge: false, tags: ['talent', 'elementDmg'] }); },
    });
  };
  // S2 怵然震爆 (the default on the default data): one charged hit, fear + apoptosis.
  const s2 = {
    kind: 'charges',
    attack: {
      atkScale: num(bb.atk_scale, 1),
      splashRadius: num(bb.projectile_range, 1.5),
      splashScale: 1,
      onHit({ battle, unit, target }) {
        if (target && target.alive && num(bb.fear) > 0) battle.applyStatus(target, 'fear', { duration: num(bb.fear), source: unit });
        battle.fx('shockBlast', { x: target ? target.x : unit.x, y: target ? target.y : unit.y, id: unit.id });
      },
    },
  };
  return {
    skill: s2,
    skills: {
      // S1 笞心击 (V3_1's default skill is S3): ATK +atk, every hit carries apoptosis damage (the talent's
      // attack@ep_damage_ratio) and a bursting target takes +30 % ATK elemental damage.
      skchr_nymph_1: {
        kind: 'duration',
        mods: { atkPct: num(bb.atk) },
        attack: {
          onEachHit({ battle, unit, target }) {
            if (!target || !target.alive || !target.findBuff('apoptosisBurst')) return;
            battle.dealDamage(unit, target, {
              amount: unit.s.atk * num(bb['attack@extra_ep_damage_scale'], 0.3),
              type: 'elemental', element: 'apoptosis', canDodge: false, tags: ['talent', 'elementDmg'],
            });
          },
        },
      },
      skchr_nymph_2: s2,
      // S3 心防溃决: wider range, ATK +atk, ASPD +attack_speed, 2 targets; a hit on a bursting target is elemental.
      skchr_nymph_3: {
        kind: 'duration',
        mods: { atkPct: num(bb.atk), aspd: num(bb.attack_speed) },
        targeting: {
          maxTargets: Math.max(1, Math.floor(num(bb['attack@max_target'], 2))),
          rangeGrid: def?.skill?.rangeGrid ?? null,
        },
        onStart({ battle, unit }) {
          unit.mem.nymphElemental = battle.on('hit', (c) => {
            if (c.source !== unit || !unit.skill?.active || !c.dmg?.isAttack) return;
            if (c.target?.side !== 'enemy' || !c.target.findBuff('apoptosisBurst')) return;
            // "攻击造成元素伤害": resolve the hit as elemental damage (no DEF / RES) before calculation.
            c.dmg.type = 'elemental';
            c.dmg.element = 'apoptosis';
          }, { owner: unit });
        },
        onEnd({ battle, unit }) {
          if (unit.mem.nymphElemental) { battle.off(unit.mem.nymphElemental); unit.mem.nymphElemental = null; }
        },
      },
    },
    talents: [
      { install(battle, unit) { // skill apoptosis (per damaged target) + 失魂
        battle.on('damaged', (ctx) => {
          const t = ctx.target;
          if (ctx.source !== unit || !t || t.side !== 'enemy' || ctx.type === 'element' || !ctx.dmg?.isAttack) return;
          const skillHit = !!ctx.dmg.isSkill;
          if (t.alive) soul(battle, unit, t, skillHit ? num(bb.element_atk_scale, num(t0.element_atk_scale)) : num(t0.element_atk_scale));
          // S1 carries "attack@ep_damage_ratio" (10 %), S2 the plain key (18 %).
          const ep = num(bb.ep_damage_ratio, num(bb['attack@ep_damage_ratio'], 0));
          if (skillHit && t.alive) elementDmg(battle, unit, t, 'apoptosis', ctx.amount * ep);
        }, { owner: unit });
      } },
      { install(battle, unit) { // 窥心钥 (elite module: field-wide, +ASPD at max stacks)
        const atk = num(t1.atk), max = Math.max(1, Math.floor(num(t1.max_stack_cnt, 10)));
        const fieldWide = t1.stack_cnt_check != null, as = num(t1.attack_speed);
        battle.on('deploy', ({ unit: u }) => { if (u === unit) unit.mem.nymphKey = 0; }, { owner: unit });
        battle.on('elementBurst', ({ target, element }) => {
          if (element !== 'apoptosis' || !live(unit) || !target || target.side !== 'enemy') return;
          if (!fieldWide && !bodyInRange(target, unit.rangeKeySet)) return;
          unit.mem.nymphKey = Math.min(max, (unit.mem.nymphKey || 0) + 1);
          const n = unit.mem.nymphKey;
          battle.addBuff(unit, { key: 'nymph:key', mods: { atkPct: atk * n, aspd: fieldWide && n >= max ? as : 0 } });
        }, { owner: unit });
      } },
      { install(battle, unit) { // elite module: ×1.1 vs targets in an element burst
        const ds = num(tb.damage_scale, 1);
        if (ds > 1) battle.on('hit', (ctx) => { if (ctx.source === unit && ctx.target.s.flags.burstLock) ctx.dmg.mul *= ds; }, { owner: unit });
      } },
    ],
  };
}

export default {
  chess_char_6_10_a: nymph,
};