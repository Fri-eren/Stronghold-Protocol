// server/sim/content/kits/ops/ver-turdus.js — 乌啾 (char_4224_turdus), 第三期 (V3_1) shop chess charId kit.
// Sources: the V3_1 build (data/versions/act3autochess-v3_1/chess.json, character_table / skill_table blackboards) and
// PRTS 乌啾 (干员数据/wiki/乌啾.txt).
//   * 特性 (链愈师) "恢复友方单位生命，且会在3个友方单位间跳跃，每次跳跃治疗量降低25%": the profession's chain, replaced
//     here by this kit's own (heal mode single + chainHealNext) so that 久病良医 can extend a chain; count / jump falloff
//     from trait.bb attack@chain.max_target / attack@chain.atk_scale (elite XAH-X stage 1: 0.85 instead of 0.75).
//   * 天赋 久病良医: "受到自身的跳跃治疗时，治疗量提升至125%，并额外进行一次不衰减的治疗跳跃" — PRTS 备注: the boost is an
//     attack-scale multiplier multiplying the current jump's scale, it carries into every later jump of the chain, the
//     triggering treatment decays normally, and it triggers for any 乌啾 healed (not only herself). Model: a 乌啾 link's
//     amount ×talent scale, one extra non-decaying link inserted after it, later links keep ×scale.
//   * S1 火钳秘咒 (自动回复 · 手动触发, 25 s): ASPD +attack_speed and every treatment's jump count +1
//     (attack@chain.extra_value).
//   * S2 "捉迷藏！" (自动回复 · 手动触发, instant): lose 15 % current HP (never lethal, PRTS 备注 "至多令自身生命值降至1点"),
//     heal at once (main target: lowest HP ratio > nearest, PRTS 备注), a 增益治疗 buff on it of heal_scale × ATK per
//     second for bonus_duration s with the ATK recorded at cast (PRTS 备注 "增益治疗Buff开始时记录…攻击力"), and 迷彩 on
//     every target the treatment healed.
//   * [ASSUMED] the 迷彩 is applied as the plain camou status for bonus_duration (the client's 0.1 s detection buff pair is
//     not modelled: a blocking target still cannot use 迷彩, targeting.js already enforces 不阻挡时).
//   * [ASSUMED] S2's immediate heal is a heal of ATK × 100 % (the skill gives no scale) with the normal chain jumps.
import { num, cheb, talentBb, traitBb } from '../shared/tier1.js';
import { chainHealNext } from '../../../ai.js';
import { chargeKind, kitSkills } from '../shared/version.js';

const S1 = 'skchr_turdus_1';
const S2 = 'skchr_turdus_2';
/** The operator this talent boosts (any 乌啾 healed, PRTS 备注 "可对治疗到的其他乌啾触发"). */
const TURDUS_CHAR = 'char_4224_turdus';
const HOT_KEY = 'turdus:hot';

const isTurdus = (t) => !!t && !!t.def && t.def.charId === TURDUS_CHAR;

function turdus(_bb, chess, def) {
  const tb = traitBb(chess);
  const t0 = talentBb(chess, 0);
  const chain = {
    count: Math.max(1, Math.floor(num(tb['attack@chain.max_target'], 3))),
    step: num(tb['attack@chain.atk_scale'], 0.75),
  };
  const talentScale = Math.max(1, num(t0['attack@chain.atk_scale_2'], 1.25));

  /** Heal of this kit (skips its own heal hook: only the attack's own heal is the chain's boosted main link). */
  const ownHeal = (battle, unit, target, amount) => {
    const prev = unit.mem.turdusOwn;
    unit.mem.turdusOwn = true;
    try { return battle.heal(unit, target, amount); } finally { unit.mem.turdusOwn = prev; }
  };

  /** A chain from `main`; `base` = its ATK × scale of the first link. Returns the healed allies in order. */
  const chainFrom = (battle, unit, main, base, { mainDone, count }) => {
    let amount = base;
    let extra = 0;
    if (isTurdus(main)) { amount = base * talentScale; extra = 1; }
    if (!mainDone) ownHeal(battle, unit, main, amount);
    const healed = [main];
    const seen = new Set([main.id]);
    let counted = 1;
    let cur = main;
    while (counted < count || extra > 0) { // loop-cap: attack@chain.max_target (data)
      const next = chainHealNext(battle, unit, cur, seen);
      if (!next) break;
      seen.add(next.id);
      if (extra > 0) extra--; else { amount *= chain.step; counted++; }
      if (isTurdus(next)) { amount *= talentScale; extra++; }
      battle._ev(['atk', cur.id, next.id, 'chainHeal']);
      ownHeal(battle, unit, next, amount);
      healed.push(next);
      cur = next;
    }
    return healed;
  };

  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) {
      return {
        kind: 'duration', duration: rec?.duration,
        mods: { aspd: num(sbb.attack_speed) },
      };
    }
    if (id === S2) {
      const bonus = num(sbb['turdus_s2[continues_heal].heal_scale'], 0.2);
      const dur = num(sbb.bonus_duration, 10);
      const selfRatio = num(sbb['turdus_s2[self_damage].hp_ratio'], 0.15);
      return {
        kind: chargeKind(rec),
        onStart({ battle, unit }) {
          const loss = unit.hp * selfRatio;
          if (loss > 0) {
            if (unit.hp - loss < 1) unit.hp = Math.min(unit.hp, 1);
            else battle.loseHp(unit, loss, { source: unit, tags: ['skill', 'turdus:self'] });
          }
          const cands = battle.injuredAlliesInKeys(unit.rangeKeys, unit);
          cands.sort((a, b) => a.hpRatio - b.hpRatio || cheb(unit, a) - cheb(unit, b) || b.aggroSeq - a.aggroSeq);
          const main = cands[0];
          if (!main) return;
          const atk = unit.s.atk * unit.s.atkScaleMul;
          const healed = chainFrom(battle, unit, main, atk, { mainDone: false, count: chain.count });
          battle.addBuff(main, {
            key: HOT_KEY, duration: dur, interval: 1, source: unit, refresh: 'replace', tags: ['skill'],
            onTick({ battle: b, unit: t }) { if (t.alive) ownHeal(b, unit, t, atk * bonus); },
          });
          for (const a of healed) if (a.alive) battle.applyStatus(a, 'camou', { duration: dur, source: unit });
        },
      };
    }
    return { kind: 'instant' };
  });

  return {
    skills, skill,
    // the chain is this kit's (chainFrom): the profession's own chain is switched off
    trait: { heal: { mode: 'single' } },
    install(battle, unit) {
      // 久病良医: the attack's own heal on a 乌啾 gets the talent multiplier (the chain then starts from that value)
      battle.on('heal', (c) => {
        if (c.source !== unit || unit.mem.turdusOwn || !c.target || c.target.side !== 'ally' || !(c.amount > 0)) return;
        if (unit.mem.turdusMain) return;
        const base = c.amount;
        if (isTurdus(c.target)) c.amount *= talentScale;
        unit.mem.turdusMain = { target: c.target, base };
      }, { owner: unit });
      battle.on('attack', (c) => {
        if (c.attacker !== unit) return;
        const st = unit.mem.turdusMain;
        unit.mem.turdusMain = null;
        if (!st || !unit.alive) return;
        const prof = battle.effectiveProfile(unit);
        if (!prof.heal || prof.dmgType !== 'heal') return;
        const sk = unit.skill;
        const s1 = !!(sk && sk.active && sk.id === S1);
        const extra = s1 ? Math.max(0, Math.floor(num(sk.bb?.['attack@chain.extra_value'], 1))) : 0;
        chainFrom(battle, unit, st.target, st.base, { mainDone: true, count: chain.count + extra });
      }, { owner: unit });
    },
  };
}

export default { char_4224_turdus: turdus };
