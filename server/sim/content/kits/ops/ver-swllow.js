// server/sim/content/kits/ops/ver-swllow.js — 灰喉 (char_367_swllow), 第三期 (act3autochess@V3_1) shop chess
// chess_char_1_07_a. Kit keyed by charId (VERSION_KIT_FILES).
//
// Sources: data/versions/act3autochess-v3_1/chess.json (normal Lv4 / elite Lv7 blackboards), PRTS 灰喉.
//   * 特性 速射手 "优先攻击空中单位": professions.js fastshot priority.
//   * 天赋 顺风: attack speed +talent.attack_speed (6 normal, 6 elite); the elite talent adds "攻击时有15%的概率攻击力
//     提升至150%" (talent.bb prob / atk_scale) — a per-shot roll on her own attacks, the pattern of ops/chess_char_1_09-caper.js.
//   * 精锐 module MAR-Y 母爱的倒影 "范围内存在地面敌人时攻击速度+8": the engine's traitMods.js refuses this line
//     (KIT_OWNED, shared/tier3.js groundAspd) — the hidden module talent's bb.attack_speed, applied while a ground enemy
//     stands in her range. Normal form: no module.
//   * S1 飞羽 "下次攻击时连续射击2次，每次射击造成相当于攻击力110%的物理伤害（可充能1次）": instant / charges (the
//     elite record stores maxChargeTime 2), a next-attack override with hits 2 and atk_scale.
//   * S2 回流 "攻击力+15%，攻击变为3连射": timed ATK buff, 3 damage instances per attack (the count is in the TEXT only,
//     no blackboard key — [ASSUMED] the count is constant 3 at both levels, the text says 3 for every level).
import { num, skillBbOf, talentBb } from '../shared/tier1.js';
import { groundAspd, moduleTalentBb } from '../shared/tier3.js';
import { chargeKind, kitSkills } from '../shared/version.js';

const S1 = 'skchr_swllow_1';
const S2 = 'skchr_swllow_2';
/** "攻击变为3连射" — the count exists only in the skill text. */
const S2_HITS = 3;

function swllow(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const aspd = num(t0.attack_speed);
  const critProb = num(t0.prob);
  const critScale = num(t0.atk_scale, 1.5);
  const modTal = moduleTalentBb(chess);
  const s1Hits = num(skillBbOf(chess, S1)['attack@times'] ?? 0, 0) || 2; // "连续射击2次" (text)
  const s1Kind = chargeKind((chess?.skills ?? []).find((s) => s && s.skillId === S1));
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return { kind: s1Kind, attack: { hits: s1Hits, atkScale: num(sbb.atk_scale, 1) } };
    if (id === S2) return { kind: 'duration', mods: { atkPct: num(sbb.atk) }, attack: { hits: S2_HITS } };
    return { kind: 'instant' };
  });
  return {
    skills,
    skill,
    install(battle, unit) {
      // 顺风: 攻击速度+N (a permanent stat talent)
      if (aspd > 0) battle.addBuff(unit, { key: 'swllow:gale', mods: { aspd }, persist: true, allowDead: true, tags: ['talent'] });
      // 顺风 (elite): 攻击时 prob 概率本次攻击力 x atk_scale
      if (critProb > 0 && critScale !== 1) {
        battle.on('hit', (ctx) => {
          if (ctx.source !== unit || !ctx.target || ctx.target.side !== 'enemy' || !ctx.dmg) return;
          if (!ctx.dmg.isAttack || ctx.dmg.isSplash) return;
          if (battle.rng.chance(critProb)) {
            ctx.dmg.amount *= critScale;
            battle.fx('crit', { x: ctx.target.x, y: ctx.target.y, id: unit.id });
          }
        }, { owner: unit });
      }
      // MAR-Y 母爱的倒影: 范围内存在地面敌人时攻击速度+8 (module talent on the elite)
      if (modTal && num(modTal.attack_speed) > 0) groundAspd('swllow:moduleAspd', num(modTal.attack_speed))(battle, unit);
    },
  };
}

export default { char_367_swllow: swllow };