// server/sim/content/kits/ops/op-tocka.js — 冻河 (char_4244_tocka) 自选 operator kit: 6★ 辅助 (supportiveranger 游击手),
// an owned pick of the tier-5 and tier-6 自选 slots; all three skills and both talents (no module is authored on any form).
// Kit contract and the 自选 rules: ../README.md ("How to add an operator (自选)").
//
// Forms (data/backups.json units.char_4244_tocka): normal = E2 Lv1, skills at rank 4, no module; elite = E2 Lv60, rank 7
// (2/60/7/1 at tier 5, 2/60/7/3 at tier 6) — both elites carry `modules: []`, so the kit has no module part. Full
// potential (the owner's decision of 2026-10-07). Sources: the record's zh_CN skill / talent texts as built into
// backups.json (every number below is a blackboard key of it) and PRTS 冻河 (特性, 天赋, 技能).
//
// 特性 “可以使用触发型效果协助作战” (trait bb: empty) — the branch profile (SUPPORT: ranged, arts, projectile bolt) is the
// profession default. PRTS 分支信息 for 游击手 (supportiveranger) reads 可对空, so the form's `canHitFly` is true
// (data/backups.json) and her normal attacks reach air units; the trait's own content is the trigger effects below.
//
// - 触发型效果 (this file's core; trait line + every skill): a ONE-SHOT buff this kit puts on a friendly operator, keyed
//   `tocka:trigger#<casterId>:<skillId>` so every 冻河 and every skill has its own. It fires once when its condition
//   comes, runs its effect and then removes itself; it never stacks — a repeated application first clears the old
//   instance, then keeps the HIGHER magnitude (`data.v`: S1 barrier ratio, S2 aspd, S3 atk). The effects are the
//   engine's own primitives (a shield buff, ASPD mods, an ATK buff) granted at the moment of the trigger.
// - T0 夜的哑然 (bb sp / heal_ratio) “自身的触发型效果触发时回复sp点技力，并为攻击范围内一名友方干员治疗攻击力
//   heal_ratio倍的生命”: every time one of HER trigger effects fires, she gains `sp` SP (`skill.gainSp`, so a running
//   timed skill still refuses it — the engine's AK rule) and heals ONE ally inside her attack range for heal_ratio × her
//   ATK. [ASSUMED] “一名友方干员” has no selector in any source: the lowest HP-ratio ally of her range is healed (her own
//   tile included — her range covers it).
// - T1 雪的印痕 (bb weaken / duration / dps_ratio) “施加触发型效果后的下次普通攻击造成范围伤害，并使目标获得weaken的虚弱
//   效果，持续duration秒，期间每秒受到攻击力dps_ratio的法术伤害”: arming on every trigger effect she applies (including the
//   one S3 applies-and-fires), her NEXT normal attack splashes. [ASSUMED] “范围伤害” carries no radius: one tile around
//   the struck enemy (SNOW_RADIUS, a 中点判定 radius as the engine's splash). Every enemy struck by it (the main target
//   and the splashed ones) gets 虚弱 (weaken) for `duration` s and a per-second arts damage of dps_ratio × her CURRENT
//   ATK for the same `duration` (tag 'dot', not dodgeable — 法术持续伤害).
// - S1 一无所有之人 (AUTO, no duration; bb targets / barrier / barrier_duration / stun): apply the trigger effect to
//   `targets` allies of her attack range that do NOT hold it yet — the lowest HP ratio first, then the latest created —
//   which fires when that ally is ATTACKED (a 流失 and 元素伤害 / 元素损伤 do not count, the skill says so): the ally gains
//   a 屏障 of barrier × 冻河's CURRENT ATK, decaying linearly to 0 over barrier_duration s (initial / duration per second),
//   and the attacker is stunned for `stun` s (a dead / sourceless attacker is skipped). [ASSUMED] “范围内” = her attack
//   range, and 干员 includes her own tile (her range covers it).
//   An AUTO skill that acts on allies fires as soon as its SP is full (the owner's rule, kits/README.md checklist 5):
//   `trigger: 'SP_FULL'`.
// - S2 意欲呼啸之心 (AUTO, no duration; bb targets / aspd / duration): apply the trigger effect to `targets` allies of the
//   WHOLE FIELD that do not hold it — never herself, never a passive / skill-less one, an ally whose skill is running is
//   passed over, the latest created first — which fires when that ally's skill is OPENED (the `skillStart` hook) or
//   becomes ready (SP full): ASPD +aspd for `duration` s. [ASSUMED] the “技能可开启时” half: it is read as "the holder's
//   skill becomes ready (charges ≥ 1)" and checked once per tick (the brief's sanctioned simplification; only the
//   `skillStart` half is certain). The text's “期间技能变为自动开启” is not modelled (the mode's own auto-cast rules
//   already drive the holder). AUTO acting on allies ⇒ `trigger: 'SP_FULL'`.
// - S3 踽踽独行之春 (MANUAL, 20 s; bb aspd / atk_scale / targets / stun / atk / decay / sp_per_sec): while it runs ASPD
//   +aspd and every normal attack strikes up to `targets` enemies at atk_scale × ATK as PHYSICAL damage, stunning each
//   for `stun` s (the normal attack is arts: the skill's own 物理伤害 overrides the type). On start it applies this
//   skill's trigger effect to another ally of her attack range and fires it at once: 冻河 and that ally gain ATK +atk%
//   decaying linearly to 0 over `decay` s, and the trigger moves on to another ally of her range — [ASSUMED] “技力比例最高”
//   = the highest sp / spCost of a unit whose skill is not passive (ties: the latest created), the fired-upon ally and 冻河
//   excluded. While the skill runs, each ally holding that trigger effect gains sp_per_sec SP per second.
//
// fx kinds used: buff · shield · heal · aoe (kits/README.md's list and public/js/render/fx/kinds.js).

import { num, talentBb, skillRec, alliesInGridOf, up, isMainHit } from '../shared/tier1.js';
import { isHpLoss } from '../../../attack.js';

// ---- constants ---------------------------------------------------------------------------------------------

const S1 = 'skchr_tocka_1';
const S2 = 'skchr_tocka_2';
const S3 = 'skchr_tocka_3';

/** Prefix of the trigger-effect buff keys: `tocka:trigger#<casterId>:<skillId>`. */
const TRIG = 'tocka:trigger';
/** 雪的印痕 “范围伤害” with no radius anywhere: one tile around the struck enemy [ASSUMED]. */
const SNOW_RADIUS = 1.0;
/** 屏障 decay is sampled twice a second (the kits' decaying-shield convention, e.g. 新约能天使 in generic.js). */
const SHIELD_TICK = 0.5;

// ---- kit-local helpers -------------------------------------------------------------------------------------

const bbOf = (chess, id) => skillRec(chess, id)?.bb ?? {};
/** The buff key of `caster`'s trigger effect of skill `skill` on an ally. */
const trigKey = (caster, skill) => `${TRIG}#${caster.id}:${skill}`;
/** The holder's 技力 ratio (0–1), −1 for a passive / skill-less unit ("技力比例" of S3's transfer) [ASSUMED]. */
function spRatio(u) {
  const sk = u.skill;
  if (!sk || sk.noSkill || sk.kind === 'passive' || !(sk.spCost > 0)) return -1;
  return Math.min(1, Math.max(0, sk.sp / sk.spCost));
}

// ---- the kit -----------------------------------------------------------------------------------------------

export default {
  char_4244_tocka: (bb, chess) => {
    const b1 = bbOf(chess, S1), b2 = bbOf(chess, S2), b3 = bbOf(chess, S3);
    const t0 = talentBb(chess, 0), t1 = talentBb(chess, 1);

    /** A decaying ATK% buff (S3's trigger effect): atkPct falls linearly to 0 over `decay` s. */
    const atkBuff = (battle, caster, target, atk, decay) => {
      const step = atk * SHIELD_TICK / decay;
      battle.addBuff(target, {
        key: `tocka:atk#${caster.id}:${target.id}`, duration: decay, interval: SHIELD_TICK, source: caster,
        visible: true, tags: ['skill'], mods: { atkPct: atk },
        onTick: ({ unit: u, buff }) => { buff.mods.atkPct = Math.max(0, (buff.mods.atkPct ?? 0) - step); u.markDirty(); },
      });
      battle.fx('buff', { x: target.x, y: target.y, id: target.id, skill: 'tocka:atk' });
    };

    /** S1's effect: the 屏障 (barrier × 冻河's current ATK, linear decay) and the attacker's 晕眩. */
    const fireS1 = (battle, caster, holder, attacker) => {
      const total = num(b1.barrier) * caster.s.atk;
      const dur = num(b1.barrier_duration, 10);
      if (total > 0 && dur > 0) {
        const step = total * SHIELD_TICK / dur;   // 初始屏障量 / 持续时间, sampled every SHIELD_TICK s
        battle.addBuff(holder, {
          key: `tocka:barrier#${caster.id}`, shield: total, duration: dur, interval: SHIELD_TICK, visible: true,
          source: caster, tags: ['skill', 'barrier'],
          onTick: ({ unit: h, buff }) => { buff.shield = Math.max(0, buff.shield - step); h.markDirty(); },
        });
        battle.fx('shield', { x: holder.x, y: holder.y, id: holder.id });
      }
      const stun = num(b1.stun, 3);
      if (stun > 0 && attacker && attacker.alive && attacker.side === 'enemy') {
        battle.applyStatus(attacker, 'stun', { duration: stun, source: caster });
      }
    };

    /** S2's effect: ASPD +aspd for `duration` s on the holder. One key per (caster, holder). */
    const fireS2 = (battle, caster, holder) => {
      const aspd = num(b2.aspd), dur = num(b2.duration, 15);
      if (!(aspd > 0) || !(dur > 0)) return;
      battle.addBuff(holder, {
        key: `tocka:aspd#${caster.id}:${holder.id}`, duration: dur, mods: { aspd }, source: caster, tags: ['skill'],
      });
      battle.fx('buff', { x: holder.x, y: holder.y, id: holder.id, kind: 'tocka:aspd' });
    };

    /** The ally of `caster`'s attack range with the highest 技力 ratio (ties: the latest created), `not` excluded. */
    const pickBySp = (battle, caster, not = []) => {
      const list = alliesInGridOf(battle, caster).filter((a) => a !== caster && !not.includes(a));
      let best = null, bv = -Infinity, bid = -Infinity;
      for (const a of list) {
        const v = spRatio(a);
        if (v > bv + 1e-9 || (Math.abs(v - bv) <= 1e-9 && a.id > bid)) { best = a; bv = v; bid = a.id; }
      }
      return best;
    };

    /** S3's effect: 冻河 and the holder ATK +atk% (decay s), then the trigger moves to another ally of her range. */
    const fireS3 = (battle, caster, holder) => {
      const atk = num(b3.atk), decay = Math.max(1, num(b3.decay, 15));
      if (atk > 0) {
        atkBuff(battle, caster, caster, atk, decay);
        if (holder !== caster) atkBuff(battle, caster, holder, atk, decay);
      }
      const next = pickBySp(battle, caster, [holder]);
      if (next) applyTrigger(battle, caster, next, S3, atk);
    };

    /** 夜的哑然: one of her trigger effects fired ⇒ +sp SP and a heal of heal_ratio × ATK on one ally of her range. */
    const onFired = (battle, caster) => {
      const sp = num(t0.sp);
      if (sp > 0 && caster.skill) caster.skill.gainSp(sp, 'talent');
      const ratio = num(t0.heal_ratio);
      if (!(ratio > 0) || !up(caster)) return;
      const list = alliesInGridOf(battle, caster);
      let best = null;
      for (const a of list) if (!best || a.hpRatio < best.hpRatio - 1e-9) best = a;
      if (!best) return;
      battle.heal({ source: caster, target: best, amount: caster.s.atk * ratio });
      battle.fx('heal', { x: best.x, y: best.y, id: best.id });
    };

    /**
     * Put `caster`'s trigger effect of `skill` on `holder` (one instance: a re-application clears the old one, then keeps
     * the higher magnitude `v`) and arm 雪的印痕. Returns the buff (null when the holder cannot take it).
     */
    function applyTrigger(battle, caster, holder, skill, v) {
      if (!holder || !holder.alive) return null;
      const key = trigKey(caster, skill);
      const old = holder.findBuff(key);
      const value = old ? Math.max(num(old.data?.v, 0), v) : v;
      if (old) battle.removeBuff(holder, key);
      const buff = battle.addBuff(holder, {
        key, duration: Infinity, source: caster, visible: true, tags: ['trigger'], data: { skill, v: value },
      });
      if (!buff) return null;
      caster.mem.snowArmed = true;   // 雪的印痕: 施加触发型效果后…
      battle.fx('buff', { x: holder.x, y: holder.y, id: holder.id, skill: 'tocka:trigger' });
      return buff;
    }

    /** Fire one trigger effect: remove it first (one-shot), then run its skill's effect and 夜的哑然. */
    function fireTrigger(battle, caster, holder, buff, attacker = null) {
      const skill = buff?.data?.skill;
      if (!skill || !holder || !holder.alive) return false;
      battle.removeBuff(holder, buff);
      if (skill === S1) fireS1(battle, caster, holder, attacker);
      else if (skill === S2) fireS2(battle, caster, holder);
      else if (skill === S3) fireS3(battle, caster, holder);
      onFired(battle, caster);
      return true;
    }

    /** S1's targets: `n` allies of her range without the effect — lowest HP ratio first, then the latest created. */
    const s1Targets = (battle, caster, n) => {
      const key = trigKey(caster, S1);
      return alliesInGridOf(battle, caster)
        .filter((a) => !a.findBuff(key))
        .sort((a, b) => a.hpRatio - b.hpRatio || b.id - a.id)
        .slice(0, n);
    };

    /**
     * S2's targets: `n` allies of the whole field without the effect — never herself, never a passive / skill-less one,
     * an ally whose skill runs is passed over, the latest created first.
     */
    const s2Targets = (battle, caster, n) => {
      const key = trigKey(caster, S2);
      const pool = battle.alliesFor(caster).filter((a) => {
        if (a === caster || a.findBuff(key)) return false;
        const sk = a.skill;
        return !!sk && !sk.noSkill && sk.kind !== 'passive';
      });
      const idle = pool.filter((a) => !a.skill.active);
      return (idle.length ? idle : pool).sort((a, b) => b.id - a.id).slice(0, n);
    };

    return {
      skills: {
        [S1]: {
          kind: 'instant',
          trigger: 'SP_FULL',   // an AUTO skill acting on allies fires at full SP (the owner's rule)
          onStart({ battle, unit }) {
            const n = Math.max(1, Math.floor(num(b1.targets, 2)));
            for (const a of s1Targets(battle, unit, n)) applyTrigger(battle, unit, a, S1, num(b1.barrier));
          },
        },
        [S2]: {
          kind: 'instant',
          trigger: 'SP_FULL',
          onStart({ battle, unit }) {
            const n = Math.max(1, Math.floor(num(b2.targets, 1)));
            for (const a of s2Targets(battle, unit, n)) applyTrigger(battle, unit, a, S2, num(b2.aspd));
          },
        },
        [S3]: {
          kind: 'duration',
          mods: { aspd: num(b3.aspd) },
          targeting: { maxTargets: Math.max(1, Math.floor(num(b3.targets, 4))) },
          attack: {
            dmgType: 'phys',                       // the skill's own 物理伤害 (her normal attack is arts)
            atkScale: num(b3.atk_scale, 1),
            onHit({ battle, unit, target }) {
              const stun = num(b3.stun);
              if (stun > 0 && target && target.alive && target.side === 'enemy') {
                battle.applyStatus(target, 'stun', { duration: stun, source: unit });
              }
            },
          },
          onStart({ battle, unit }) {
            unit.mem.tockaSpAcc = 0;
            const other = pickBySp(battle, unit);
            if (!other) return;
            const buff = applyTrigger(battle, unit, other, S3, num(b3.atk));
            if (buff) fireTrigger(battle, unit, other, buff);
          },
          onTick({ battle, unit, dt }) {
            const per = num(b3.sp_per_sec);
            if (!(per > 0)) return;
            let acc = (unit.mem.tockaSpAcc ?? 0) + dt;
            let n = 0;
            while (acc >= 1 - 1e-9 && n++ < 8) {   // loop-cap: one grant per second of the skill
              acc -= 1;
              for (const a of battle.allyUnits) {
                if (!a.alive || !a.deployed || !a.skill || !a.findBuff(trigKey(unit, S3))) continue;
                a.skill.gainSp(per, 'skill');
              }
            }
            unit.mem.tockaSpAcc = acc;
          },
        },
      },
      talents: [
        // 夜的哑然 (bb sp / heal_ratio): nothing is installed for it up front — it runs with every trigger effect of hers
        // (onFired, called by the dispatcher in install()).
        {},
        { install(battle, unit) { // 雪的印痕: her next normal attack after a trigger effect splashes (+ 虚弱 + DoT)
          battle.on('damaged', (ctx) => {
            if (ctx.source !== unit || !up(unit) || !unit.mem.snowArmed) return;
            const d = ctx.dmg, victim = ctx.target;
            if (!d || !d.isAttack || d.isSplash || !isMainHit(d)) return;
            if (!victim || victim.side !== 'enemy') return;
            unit.mem.snowArmed = false;
            const weaken = num(t1.weaken, 0.2), dur = num(t1.duration, 8), dps = num(t1.dps_ratio, 0.8);
            battle.fx('aoe', { x: victim.x, y: victim.y, radius: SNOW_RADIUS, id: unit.id, skill: 'tocka:snow' });
            const struck = [victim];
            for (const e of battle.foesInRadius(victim.x, victim.y, SNOW_RADIUS, true)) {
              if (e === victim || !e.alive || e.side !== 'enemy') continue;
              struck.push(e);
              battle.dealDamage({ source: unit, target: e, amount: unit.s.atk, type: d.type,
                isAttack: true, isSplash: true, tags: ['tocka:snow'] });
            }
            for (const e of struck) {
              if (!e.alive || e.side !== 'enemy') continue;
              if (weaken > 0) battle.applyStatus(e, 'weaken', { duration: dur, source: unit, value: weaken });
              if (!(dps > 0) || !(dur > 0)) continue;
              battle.addBuff(e, {
                key: `tocka:snow#${unit.id}`, duration: dur, source: unit, interval: 1, tags: ['talent', 'dot'],
                onTick: ({ battle: b, unit: t, buff }) => {
                  if (!up(unit)) { b.removeBuff(t, buff); return; }
                  b.dealDamage({ source: unit, target: t, amount: unit.s.atk * dps, type: 'arts',
                    attackType: 'BUFF', applyWay: 'MELEE', dodgeMode: 'ignore', tags: ['talent', 'dot'] });
                },
              });
            }
          }, { owner: unit });
        } },
      ],
      install(battle, unit) {
        // 触发型效果 dispatcher — one hook set per 冻河; every handler checks who holds which of her effects.
        // S1: the holder was attacked ⇒ 屏障 + the attacker's 晕眩 (never a 流失, never 元素伤害 / 元素损伤).
        battle.on('damaged', (ctx) => {
          const holder = ctx.target;
          if (!holder || holder.side !== 'ally' || !up(unit)) return;
          const d = ctx.dmg;
          if (!d || !d.isAttack || isHpLoss(d)) return;
          if (ctx.type === 'element' || ctx.type === 'elemental' || d.type === 'element' || d.type === 'elemental') return;
          const buff = holder.findBuff(trigKey(unit, S1));
          if (buff) fireTrigger(battle, unit, holder, buff, ctx.source);
        }, { owner: unit });
        // S2: the holder's skill was opened.
        battle.on('skillStart', (ctx) => {
          const holder = ctx.unit;
          if (!holder || holder.side !== 'ally' || holder === unit || !up(unit)) return;
          const buff = holder.findBuff(trigKey(unit, S2));
          if (buff) fireTrigger(battle, unit, holder, buff);
        }, { owner: unit });
        // S2: [ASSUMED] the text's other half, “技能可开启时” — the holder's skill becomes ready (SP full).
        // On the tick rather than a timer: the trigger has to fire on the frame the skill becomes ready, and the scan
        // stops at once while another skill is selected.
        battle.on('tick', () => {
          if (!up(unit) || !unit.skill || unit.skill.id !== S2) return;   // nothing to watch under another skill
          for (const a of battle.allyUnits) {
            if (!a.alive || !a.deployed || !a.skill || !a.skill.ready) continue;
            const buff = a.findBuff(trigKey(unit, S2));
            if (buff) fireTrigger(battle, unit, a, buff);
          }
        }, { owner: unit });
        // 冻河 leaves the field: her trigger effects go with her.
        battle.on('death', (ctx) => {
          if (ctx.unit !== unit) return;
          for (const a of battle.allyUnits) {
            for (const skill of [S1, S2, S3]) {
              const key = trigKey(unit, skill);
              if (a.findBuff(key)) battle.removeBuff(a, key);
            }
          }
        }, { owner: unit });
      },
    };
  },
};