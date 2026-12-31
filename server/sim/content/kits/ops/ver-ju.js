// server/sim/content/kits/ops/ver-ju.js — 矩 (char_4221_ju), third-season (V3_1) charId kit.
// Sources: data/versions/act3autochess-v3_1/chess.json (normal Lv4 / elite Lv7) and PRTS 矩 (墨守 备注, 良翼难乘 备注).
//
// 攻城手 "优先攻击重量最重的敌人": the built record carries no targetPriority, so the kit sets 'heaviest'
// (targeting.js). Module SIE-X 田间吓兽人 (elite, stage 1): 攻击重量较重（重量等级≥3）的敌人时攻击力提升至115% — the
// module talent's atk_scale / value merged into 墨守's bb (hidden, fromModule), ×atk_scale on his attacks (profile dmgMul).
// 墨守: his damage is never lethal (fatal prevented; PRTS 备注 "自身造成的伤害不会致命（至多使目标生命值降至1点）"); a
// target left at ≤ 1 HP becomes 重伤 (PRTS term: 移速 −80 %, 无法被阻挡, 禁疗, no HP regen, 10 s later a forced 无来源
// death — the talent's move_speed / interval), the killer of a 重伤 enemy gains sp SP (1 / 2 elite), and he never attacks
// a 重伤 enemy (trait skipEnemy).
// S1 良弓难张 (AUTO, 2 charges): next attack ×atk_scale_s1 phys; while the charge waits he never selects an enemy above
// half HP (text "不会选择生命值高于一半的敌人作为目标").
// S2 良翼难乘 (30 s): ATK +atk and attack@max_target_s2 targets. While it runs an independent aura (PRTS 备注: checked every
// 0.2 s, at least 0.9 s of delay, at most one new target per 0.3 s, a 非首次标记 that persists so an enemy takes it once)
// deals atk_scale_s2_extra × ATK physical to enemies of his range below hp_ratio; at the end of the delay a target that
// can no longer be selected takes nothing.

import { num, talentBb, up, giveSp } from '../shared/tier1.js';
import { kitSkills, posDur } from '../shared/version.js';
import { canTargetEnemy } from '../../../targeting.js';

const S1 = 'skchr_ju_1';
const S2 = 'skchr_ju_2';
/** The 重伤 buff (PRTS 术语释义 重伤); one per enemy ("重伤期间的单位无法再被施加重伤"). */
const DYING = 'ju:dying';
/** The 重伤 aura's detection period and its minimum delay (PRTS 良翼难乘 备注). */
const DETECT = 0.2, DELAY = 0.9, PER_TARGET = 0.3;

const isDying = (e) => !!(e && typeof e.findBuff === 'function' && e.findBuff(DYING));

function applyDying(battle, ju, e, { sp, life, ms }) {
  if (!e || !e.alive || isDying(e)) return;
  battle.addBuff(e, {
    key: DYING, source: ju, visible: true,
    mods: { moveMul: Math.max(0, 1 + ms), hpRegen: -1e9 },
    flags: { unblockable: true, healFree: true, noHeal: true },
    data: { sp, until: battle.time + life, hidden: !!e.hidden },
    onTick: ({ battle: b, unit: x, buff }) => {
      const d = buff.data;
      if ((d.hidden && !x.hidden) || (!x.hidden && b.time + 1e-9 >= d.until)) b.kill(x, null);
      d.hidden = !!x.hidden;
    },
  });
  battle.fx('dying', { x: e.x, y: e.y, id: e.id, from: ju.id });
}

function ju(_bb, chess, def) {
  const t0 = talentBb(chess, 0);            // 墨守: move_speed, sp, interval (+ module atk_scale / value)
  const half = 0.5;                          // "生命值高于一半" — no blackboard key for S1
  const halfOnly = { on: false };            // S1's pending charge: never select a target above half HP
  const heavyAt = num(t0.value, 3);
  const xScale = num(t0.atk_scale, 1);       // SIE-X module only (absent on the normal form)
  const heavy = (e) => !!e && e.side === 'enemy' && e.weight >= heavyAt;
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      kind: 'charges',
      attack: { atkScale: num(sbb.atk_scale_s1, 2.1) },
      onStart() { halfOnly.on = true; },
    };
    if (id === S2) return {
      kind: 'duration', duration: posDur(rec),
      mods: { atkPct: num(sbb.atk) },
      targeting: { maxTargets: Math.max(1, Math.floor(num(sbb['attack@max_target_s2'], 2))) },
      onStart({ battle, unit }) {
        const ratio = num(sbb.hp_ratio, 0.5), scale = num(sbb.atk_scale_s2_extra, 1);
        const marked = (unit.mem.juMarked ??= new Set());
        let last = -Infinity;
        unit.mem.juAura = battle.every(DETECT, (b, sched) => {
          if (!up(unit)) { sched.cancel(); return; }
          if (b.time - last < PER_TARGET - 1e-9) return;
          const e = b.enemiesInKeys(unit.rangeKeys, unit, { canHitFly: true })
            .find((x) => x.alive && !marked.has(x) && x.hpRatio < ratio);
          if (!e) return;
          marked.add(e);
          last = b.time;
          b.after(DELAY, () => {
            if (!up(unit) || !e.alive || !e.deployed || !canTargetEnemy(unit, e, unit.profile)) return;
            b.dealDamage(unit, e, { amount: unit.s.atk * scale, type: 'phys', isSkill: true, tags: ['ju:extra'] });
          }, { owner: unit });
        }, { owner: unit });
      },
      onEnd({ unit }) {
        const h = unit.mem.juAura;
        unit.mem.juAura = null;
        if (h) h.cancel();
      },
    };
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    trait: {
      priority: 'heaviest',
      skipEnemy: (e) => isDying(e) || (halfOnly.on && !!e && e.hpRatio > half),
      ...(xScale !== 1 ? { dmgMul: (_b, _u, target) => (heavy(target) ? xScale : 1) } : null),
    },
    talents: [{
      install(battle, unit) {
        const sp = num(t0.sp), life = num(t0.interval, 10), ms = num(t0.move_speed, -0.8);
        // 墨守 前半段: his damage never kills — before any other death saver
        battle.on('fatal', (c) => {
          if (c.source === unit && c.unit && c.unit.side === 'enemy' && !c.prevented) c.prevented = true;
        }, { owner: unit, priority: 100 });
        // "成功造成伤害后若目标生命值小于等于1则为目标附加重伤" (PRTS 备注)
        battle.on('damaged', (c) => {
          const e = c.target;
          if (c.source !== unit || !e || e.side !== 'enemy' || !e.alive || e.bossPool || c.type === 'element' || e.hp > 1) return;
          applyDying(battle, unit, e, { sp, life, ms });
        }, { owner: unit });
        // "被击杀后使击杀者回复数点技力" — no killer for the 无来源 natural death
        battle.on('kill', (c) => {
          const d = c.victim && typeof c.victim.findBuff === 'function' ? c.victim.findBuff(DYING) : null;
          if (!d || d.source !== unit || !c.killer || c.killer.side !== 'ally') return;
          giveSp(c.killer, num(d.data?.sp));
        }, { owner: unit });
      },
    }],
    install(battle, unit) {
      // S1's pending attack ends the half-HP-only window
      battle.on('attack', (c) => { if (c.attacker === unit) halfOnly.on = false; }, { owner: unit });
    },
  };
}

export default { char_4221_ju: ju };
