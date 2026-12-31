// server/sim/content/kits/ops/ver-taraxa.js — 风絮 (char_4222_taraxa), 第三期 (V3_1) shop chess charId kit.
// Sources: the V3_1 build blackboards and PRTS 风絮 (干员数据/wiki/风絮.txt).
//   * 特性 (守望者) "恢复友方单位生命，并且可以起飞": the MEDIC heal profile; 起飞 is the engine's 起飞 (flags liftoff + blockFly,
//     as op-tippi): no ground enemy blocks or selects her, she blocks flyers only.
//   * 天赋 定风絮: "攻击范围内能够阻挡飞行敌人的友方单位获得12%的庇护，阻挡数+1" — PRTS 修正 原因6 / 备注: it applies to the units
//     whose block type includes air blocking (flags.blockFly), never to an actual flying unit. 庇护 is the shared PROTECT key
//     (同名效果取最高).
//   * S1 何处着 (自动回复 · 手动触发, 43/45 s): takes off, attack interval ×0.2 (batPct −0.8), every attack heals a random
//     injured ally in range for heal_scale × ATK.
//   * S2 扶风起 (自动回复 · 手动触发, 22/25 s): takes off, ATK +atk; heals one extra ally that can block flying enemies
//     (batches' "起飞的干员" is the PRTS-corrected 能够阻挡飞行敌人的干员), and every healed target splashes
//     heal_scale_2 × ATK to at most splash_num units around it.
//   * [ASSUMED] the extra S2 target need not be injured (a full-HP one is healed for nothing), the injured ones are picked
//     first; the splash picks the lowest-HP-ratio allies around the healed target (the text names no order).
import { num, RING1, alliesInGridOf, holdProtect, talentBb, up } from '../shared/tier1.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skchr_taraxa_1';
const S2 = 'skchr_taraxa_2';
/** 起飞 (op-tippi's LIFTOFF_FLAGS: gamedata_const ba.liftoff). */
const LIFTOFF = Object.freeze({ liftoff: true, blockFly: true });

const canBlockFly = (a) => !!a && !!a.s && !!a.s.flags && !!a.s.flags.blockFly;

function taraxa(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const takeOff = ({ battle, unit }) => { battle.releaseBlocked(unit); battle.fx('takeoff', { x: unit.x, y: unit.y, id: unit.id }); };
  const land = ({ battle, unit }) => { battle.releaseBlocked(unit); };
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) {
      const ratio = Math.max(0, Math.min(1, num(sbb['attack@base_attack_time'], 0.2)));
      return {
        kind: 'duration', duration: rec?.duration,
        mods: { batPct: ratio - 1 },
        flags: LIFTOFF,
        attack: { dmgType: 'heal', heal: { mode: 'single' }, healScale: num(sbb['attack@heal_scale'], 0.45) },
        onStart: takeOff, onEnd: land,
      };
    }
    if (id === S2) {
      return {
        kind: 'duration', duration: rec?.duration,
        mods: { atkPct: num(sbb['attack@atk'], 0.8) },
        flags: LIFTOFF,
        attack: { dmgType: 'heal', heal: { mode: 'single' }, healScale: num(sbb['attack@heal_scale'], 1) },
        onStart: takeOff, onEnd: land,
      };
    }
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    install(battle, unit) {
      // 定风絮: 庇护 + 阻挡数+1 on the allies in range that can block flying enemies
      const res = num(t0.damage_resistance);
      const block = num(t0.block_cnt);
      if (res > 0 || block > 0) {
        const key = `talent:taraxa:block:${unit.id}`;
        battle.every(0.5, () => {
          if (!up(unit)) return;
          for (const a of alliesInGridOf(battle, unit)) {
            if (a === unit || !canBlockFly(a)) continue;
            if (res > 0) holdProtect(battle, a, res, 0.6, unit);
            if (block > 0) battle.addBuff(a, { key, mods: { blockCnt: block }, duration: 0.6, refresh: 'replace', source: unit, tags: ['talent'] });
          }
        }, { owner: unit, immediate: true });
      }
      // S1: every attack heals a RANDOM injured ally in range (PRTS "每次随机回复…")
      battle.on('beforeAttack', (c) => {
        const sk = unit.skill;
        if (c.attacker !== unit || !sk || !sk.active || sk.id !== S1 || !c.profile || c.profile.dmgType !== 'heal') return;
        const cands = battle.injuredAlliesInKeys(unit.rangeKeys, unit);
        if (cands.length) c.targets = [battle.rng.pick(cands)];
      }, { owner: unit, priority: 10 });
      // S2: one extra healable ally that can block flying enemies
      battle.on('beforeAttack', (c) => {
        const sk = unit.skill;
        if (c.attacker !== unit || !sk || !sk.active || sk.id !== S2 || !c.profile || c.profile.dmgType !== 'heal') return;
        const list = alliesInGridOf(battle, unit).filter((a) => a !== unit && canBlockFly(a) && battle.allySelectable(a, unit));
        if (!list.length) return;
        list.sort((a, b) => a.hpRatio - b.hpRatio || a.deploySeq - b.deploySeq);
        const t = list[0];
        if (t && !(c.targets || []).includes(t)) c.targets = [...(c.targets || []), t];
      }, { owner: unit, priority: 9 });
      // S2 splash: heal up to splash_num allies around every target healed
      battle.on('attack', (c) => {
        const sk = unit.skill;
        if (c.attacker !== unit || !sk || !sk.active || sk.id !== S2 || !c.targets) return;
        const prof = battle.effectiveProfile(unit);
        if (!prof.heal || prof.dmgType !== 'heal') return;
        const bb = sk.bb || {};
        const n = Math.max(0, Math.floor(num(bb['attack@splash_num'], 2)));
        const scale = num(bb['attack@heal_scale_2'], 0.4);
        if (!(n > 0) || !(scale > 0)) return;
        const amount = unit.s.atk * scale * unit.s.atkScaleMul;
        for (const t of c.targets) {
          if (!t || t.side !== 'ally' || !t.alive) continue;
          const around = battle.alliesInRadius(t.x, t.y, RING1, t.ownerId)
            .filter((a) => a !== t && a.alive && a.deployed && !a.hidden && a.kind !== 'device' && battle.allySelectable(a, unit));
          around.sort((a, b) => a.hpRatio - b.hpRatio || a.deploySeq - b.deploySeq);
          for (const a of around.slice(0, n)) battle.heal(unit, a, amount);
        }
      }, { owner: unit });
    },
  };
}

export default { char_4222_taraxa: taraxa };
