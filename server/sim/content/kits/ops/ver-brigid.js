// server/sim/content/kits/ops/ver-brigid.js — 水灯心 (char_4177_brigid), 第三期 (V3_1) shop chess charId kit.
// Sources: the V3_1 build blackboards and PRTS 水灯心 (干员数据/wiki/水灯心.txt).
//   * 特性 (回环射手) "持有回旋投射物时才能够攻击（投射物需要时间回收）": the profession's boomerang (loopshooter).
//   * 天赋 结绳老手: "造成20次伤害后，获得38%物理闪避" — PRTS 备注: the count uses a no-effect damage rider before each attack's
//     damage, so every damage instance from her counts. One-time within a deployment (a redeployment starts over).
//   * 模块 LPS-X "风的颜色" stage 1 (elite only): 特性追加 "攻击周围8格的敌人时攻击力提升至110%" (trait.bb atk_scale) — the
//     attack's ATK scale against an enemy within one tile (as op-narant's LPS-X).
//   * S1 所熟知的 (攻击回复 · 自动触发): the next attack at atk_scale × ATK; the boomerang bounces on (attack@times) times.
//     [ASSUMED] the bounces are the engine's attack chain from the struck target (equal damage, no falloff), not a separately
//     animated return-and-bounce projectile.
//   * S2 可驯服的 (攻击回复 · 手动触发, 25 s): ATK +atk; on hit the boomerang sticks to the target for 1 s (attack@sluggish,
//     projectile_delay_time), and slashes it attack@cut_duration / attack@interval = 4 times at attack@cut_scale × ATK.
//     [ASSUMED] each slash uses her ATK at that moment, not a value cached at the hit.
import { num, cheb, talentBb, traitBb, up } from '../shared/tier1.js';
import { CHAIN_RADIUS } from '../../../constants.js';
import { isHpLoss } from '../../../attack.js';
import { chargeKind, kitSkills } from '../shared/version.js';

const S1 = 'skchr_brigid_1';
const S2 = 'skchr_brigid_2';

function brigid(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const near = num(traitBb(chess).atk_scale, 1);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) {
      return {
        kind: chargeKind(rec),
        attack: {
          atkScale: num(sbb.atk_scale, 1.1),
          chain: { count: 1 + Math.max(0, Math.floor(num(sbb.times, 2))), falloff: 0, radius: CHAIN_RADIUS },
        },
      };
    }
    if (id === S2) {
      return {
        kind: 'duration', duration: rec?.duration,
        mods: { atkPct: num(sbb.atk, 0.2) },
        attack: {
          onHit({ battle, unit, target }) {
            if (!target || !target.alive) return;
            const sluggish = num(sbb['attack@sluggish'], 1);
            if (sluggish > 0) battle.applyStatus(target, 'sluggish', { duration: sluggish, source: unit });
            const iv = Math.max(0.05, num(sbb['attack@interval'], 0.25));
            const cuts = Math.max(1, Math.round(num(sbb['attack@cut_duration'], 1) / iv));
            const scale = num(sbb['attack@cut_scale'], 1);
            for (let i = 1; i <= cuts; i++) { // loop-cap: cut_duration / interval (data)
              battle.after(iv * i, () => {
                if (!up(unit) || !target.alive) return;
                battle.dealDamage(unit, target, { amount: unit.s.atk * scale, type: 'phys', isSkill: true, tags: ['skill', 'brigid:cut'] });
              }, { owner: unit });
            }
          },
        },
      };
    }
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    install(battle, unit) {
      // 结绳老手: after trigger_damage_count damage instances, +prob physical dodge (reset by a redeployment)
      const need = Math.max(1, Math.floor(num(t0.trigger_damage_count, 20)));
      const prob = num(t0.prob);
      const KEY = 'talent:brigid:dodge';
      const reset = () => { unit.mem.brigidHits = 0; battle.removeBuff(unit, KEY); };
      reset();
      battle.on('deploy', (c) => { if (c.unit === unit) reset(); }, { owner: unit });
      if (prob > 0) battle.on('damageOutput', (c) => {
        if (c.source !== unit || !unit.alive || !c.target || c.target.side !== 'enemy' || !(c.amount > 0)) return;
        const dmg = c.dmg;
        if (!dmg || isHpLoss(dmg) || dmg.type === 'element') return;
        unit.mem.brigidHits = (unit.mem.brigidHits || 0) + 1;
        if (unit.mem.brigidHits >= need && !unit.findBuff(KEY)) {
          battle.addBuff(unit, { key: KEY, mods: { dodgePhys: prob }, tags: ['talent'] });
          battle.fx('buff', { x: unit.x, y: unit.y, id: unit.id, kind: 'brigid:dodge' });
        }
      }, { owner: unit });
      // LPS-X stage 1: ×atk_scale against enemies within one tile
      if (near !== 1) battle.on('hit', (c) => {
        if (c.source !== unit || !c.dmg || !c.dmg.isAttack || !c.target || c.target.side !== 'enemy') return;
        if (cheb(unit, c.target) <= 1) c.dmg.amount *= near;
      }, { owner: unit });
    },
  };
}

export default { char_4177_brigid: brigid };
