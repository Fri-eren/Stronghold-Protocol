// server/sim/content/kits/ops/ver-hbound.js — 旅骨 (char_4232_hbound), 第三期 (V3_1) shop chess charId kit.
// Sources: the V3_1 build blackboards and PRTS 旅骨 (干员数据/wiki/旅骨.txt).
//   * 特性 (炼金师) "可以投掷炼金单元协助作战": the profession's alchemist profile; the units themselves are the skills' zones.
//   * 天赋 潜水作业: "使自身炼金单元影响范围内地面敌人的物理和法术命中率-10%；重量≥3改为-15%" — an enemy standing in one of
//     the alchemy zones of any 旅骨 (PRTS 备注 "多个旅骨的命中率降低效果间取最终倍率最高者，即减少量更低者") misses its
//     physical / arts attacks with that chance, rolled once per attack (attackId, as op-narant's 婀娜虚影).
//   * 模块 ALC-X "看不见的大海" stage 1 (elite only): 特性追加 "场上存在炼金单元时，技力自然恢复速度+0.1/秒"
//     (hidden talent bb sp_recovery_per_sec; PRTS "任何来源的任何炼金单元弹道均可触发此效果") — spTimeBonus while a zone lives.
//   * S1 触礁 (自动回复 · 手动触发, instant/charges): an alchemy unit at the next attack's target for projectile_delay_time s:
//     ground enemies around it (radius projectile_range) move at move_speed and take atk_scale × ATK arts damage every
//     interval s. PRTS 备注: "炼金单元影响半径1.5"; multiple units' slows stack (the engine's slow is 取最高, see [ASSUMED]).
//   * S2 座浅: 31/32 s; ground enemies take atk_scale × ATK arts/s; a weight ≥ value enemy moves at move_speed and takes
//     heavy_atk_scale × ATK extra arts damage per second.
//   * [ASSUMED] the landing point is the enemy the next attack would pick (the skill has no target of its own); the zone
//     pulses immediately and then once per interval (makeZone); the slow takes the strongest of the stacked zones, the
//     engine's 同名效果取最高, although PRTS says the slows of several alchemy units add up.
import { moduleBb, num, talentBb, makeZone } from '../shared/tier1.js';
import { cancelDamage } from '../../../attack.js';
import { sortEnemyTargets } from '../../../targeting.js';
import { chargeKind, kitSkills } from '../shared/version.js';

const S1 = 'skchr_hbound_1';
const S2 = 'skchr_hbound_2';
/** Alchemy zones of the battle: the 潜水作业 debuff reaches every 旅骨's zones (PRTS 备注). */
const ZONES = new WeakMap();

function zoneState(battle) {
  let st = ZONES.get(battle);
  if (!st) {
    st = { zones: [], last: new WeakMap() };
    ZONES.set(battle, st);
    battle.on('hit', (ctx) => missHit(battle, st, ctx), { priority: -20 });
  }
  return st;
}

/** The miss chance `e` suffers from the alchemy zones covering it (highest final multiplier = lowest reduction). */
function missOf(battle, st, e) {
  if (e.isFlying) return 0;
  let best = 0;
  for (const z of st.zones) {
    if (battle.time > z.until + 1e-9) continue;
    const dx = e.x - z.x, dy = e.y - z.y;
    if (dx * dx + dy * dy > z.r * z.r + 1e-9) continue;
    const p = e.weight >= z.weight ? Math.max(z.normal, z.heavy) : z.normal;
    if (p > 0 && (best <= 0 || p < best)) best = p;
  }
  return best;
}

function missHit(battle, st, ctx) {
  const e = ctx.source, d = ctx.dmg;
  if (!e || e.side !== 'enemy' || !d || !d.isAttack || d.cancel || (d.type !== 'phys' && d.type !== 'arts')) return;
  const p = missOf(battle, st, e);
  if (!(p > 0)) return;
  const prev = d.attackId ? st.last.get(e) : null;
  let miss;
  if (prev && prev.id === d.attackId) miss = prev.miss;
  else {
    miss = battle.rng() < p;
    if (d.attackId) st.last.set(e, { id: d.attackId, miss });
  }
  if (!miss) return;
  const cancelled = cancelDamage(d, 'miss');
  if (cancelled) ctx.stopPropagation = true;
  if (ctx.target) battle.fx('dodge', { x: ctx.target.x, y: ctx.target.y, id: ctx.target.id });
}

function hbound(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const hidden = moduleBb(chess);
  const zones = {
    normal: Math.abs(num(t0.hitrate)),
    heavy: Math.abs(num(t0.heavy_hitrate, t0.hitrate)),
    weight: num(t0.value, 3),
  };
  /** The enemy the alchemy unit is thrown at: the next attack's target (the skill has none of its own) [ASSUMED]. */
  const throwTarget = (battle, unit) => {
    const list = battle.enemiesInKeys(unit.rangeKeys, unit, { canHitFly: true });
    sortEnemyTargets(battle, unit, list, unit.profile?.priority ?? null);
    return list[0] ?? null;
  };
  /** An alchemy unit at `target`: zone pulses of `onPulse(battle)` every `interval` s for `duration` s. */
  const throwUnit = (battle, unit, sbb, skill, onPulse) => {
    const target = throwTarget(battle, unit);
    if (!target) return;
    const x = target.x, y = target.y;
    const r = Math.max(0.1, num(sbb.projectile_range, 1.5));
    const duration = Math.max(0, num(sbb.projectile_delay_time, 8));
    const interval = Math.max(0.05, num(sbb.interval, 1));
    const st = zoneState(battle);
    st.zones.push({ x, y, r, until: battle.time + duration, ...zones });
    battle.fx('alchemy', { x, y, radius: r, id: unit.id, skill });
    makeZone(battle, unit, {
      x, y, radius: r, duration, interval, skill,
      onPulse(b) {
        for (const e of b.enemiesInRadius(x, y, r)) {
          if (!e.alive || e.isFlying) continue;
          onPulse(b, e);
        }
      },
    });
  };
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) {
      const slow = Math.abs(num(sbb.move_speed, 0.3));
      const scale = num(sbb.atk_scale, 0.4);
      return {
        kind: chargeKind(rec),
        onStart({ battle, unit }) {
          throwUnit(battle, unit, sbb, 'hbound:reef', (b, e) => {
            b.applyStatus(e, 'slow', { value: slow, duration: num(sbb.interval, 1) + 0.2, source: unit });
            b.dealDamage(unit, e, { amount: unit.s.atk * scale, type: 'arts', isSkill: true, tags: ['skill', 'hbound:reef'] });
          });
        },
      };
    }
    if (id === S2) {
      const slow = Math.abs(num(sbb.move_speed, 0.6));
      const scale = num(sbb.atk_scale, 0.14);
      const heavyScale = num(sbb.heavy_atk_scale, 1.2);
      const heavy = num(sbb.value, 3);
      return {
        kind: chargeKind(rec),
        onStart({ battle, unit }) {
          throwUnit(battle, unit, sbb, 'hbound:sunk', (b, e) => {
            b.dealDamage(unit, e, { amount: unit.s.atk * scale, type: 'arts', isSkill: true, tags: ['skill', 'hbound:sunk'] });
            if (e.weight >= heavy) {
              b.applyStatus(e, 'slow', { value: slow, duration: num(sbb.interval, 1) + 0.2, source: unit });
              if (e.alive) b.dealDamage(unit, e, { amount: unit.s.atk * heavyScale, type: 'arts', isSkill: true, tags: ['skill', 'hbound:sunk'] });
            }
          });
        },
      };
    }
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    install(battle, unit) {
      zoneState(battle); // 潜水作业's hook (one per battle)
      const sps = num(hidden.sp_recovery_per_sec);
      if (sps > 0) {
        battle.on('spGain', (ctx) => {
          if (ctx.unit !== unit || ctx.reason !== 'time') return;
          const st = ZONES.get(battle);
          if (!st || !st.zones.some((z) => battle.time <= z.until + 1e-9)) return;
          ctx.amount += sps * battle.dt;
        }, { owner: unit });
      }
    },
  };
}

export default { char_4232_hbound: hbound };
