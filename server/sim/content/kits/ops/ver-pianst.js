// server/sim/content/kits/ops/ver-pianst.js — 车尔尼 (char_4047_pianst), third-season (V3_1) charId kit.
// Sources: data/versions/act3autochess-v3_1/chess.json (normal Lv4 / elite Lv7) and PRTS 车尔尼 (回声, 纷飞十指,
// 曲惊四座, 日复一日).
//
// 驭法铁卫 trait 技能开启时普通攻击会造成法术伤害: his normal attacks are physical by default (the record's dmgType) and
// become arts while any skill runs — a hit-stage conversion (the 宴 S2 convention).
// 技能策略: both skills state the 重装 row TAKE_DAMAGE ("不受技能范围影响，受到伤害时释放技能", SIM.md §7.1) — the built
// third-season record carries no trigger, and 车尔尼 is not one of the six deviations of DESIGN §21.29.
// 回声 (T1): 法术抗性 +magic_resistance (10 flat) and 每次受到法术攻击时对目标造成相当于攻击力 atk_scale (85 %) 的法术伤害
// — PRTS 备注 仅普通/溅射攻击类型可触发本天赋: an attack-type (isAttack, splash included) arts hit on him deals back, the
// damage's source him, no dodge.
// 纷飞十指 (S1, 27 / 29 s): ATK +atk, 法术抗性 +magic_resistance (0.65 / 0.8 ⇒ resMul 1 + v, 法术抗性+65%).
// 曲惊四座 (S2, 20 s): 生命上限 +max_hp (50 % / 70 %), 自身更容易受到敌人攻击 (+taunt_level 1), 每次受到攻击使自身攻击力
// 提升 +atk (20 % / 24 %, 最多 max_stack_cnt 10 层 — PRTS 备注 仅普通/溅射攻击类型可触发攻击力提升。单次伤害先触发天赋，
// 后触发攻击力提升: the 回声 counter reads the pre-stack ATK, the stack lands right after it), and at interval (18.6 s,
// PRTS 技能开启18.6s后进行最终攻击) a final arts burst of atk_scale (170 % / 190 %) × ATK around him, 可对空 (PRTS 备注;
// 周围 = the 8 surrounding tiles, radius 1.5 [ASSUMED]).
// Module AST-X 日复一日 (elite, stage 1): trait override 技能开启时普通攻击会造成法术伤害，且攻击和受到攻击时对目标额外造成
// atk_scale (10 %) 攻击力的法术伤害 — the extra arts hit on his attacks and on the enemies attacking him.

import { RING1, num, statBuff, talentBb, traitBb, up } from '../shared/tier1.js';
import { kitSkills, posDur } from '../shared/version.js';

const S1 = 'skchr_pianst_1';
const S2 = 'skchr_pianst_2';
/** The S2 final attack's radius: 周围 = the 8 surrounding tiles [ASSUMED, no source prints a radius]. */
const BURST_RADIUS = RING1;

function pianst(_bb, chess, def) {
  const t0 = talentBb(chess, 0);   // 回声: magic_resistance 10, atk_scale 0.85
  const tb = traitBb(chess);       // AST-X: atk_scale 0.1 (elite module only)
  const resFlat = num(t0.magic_resistance), echoScale = num(t0.atk_scale);
  const extraScale = num(tb.atk_scale);
  /** 曲惊四座's final attack: arts, atk_scale × the ATK at that moment, every enemy around (air included). */
  const finalBurst = (battle, unit, scale) => {
    const amount = unit.s.atk * scale;
    if (!(amount > 0)) return;
    const hit = battle.enemiesInRadius(unit.x, unit.y, BURST_RADIUS);
    battle.fx('aoe', { x: unit.x, y: unit.y, radius: BURST_RADIUS, id: unit.id, skill: 'pianst_s2' });
    for (const e of hit) {
      if (!e.alive) continue;
      battle.dealDamage(unit, e, { amount, type: 'arts', isSkill: true, tags: ['pianst:burst'] });
    }
  };
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    // 重装 技能策略: "不受技能范围影响，受到伤害时释放技能" (SIM.md §7.1 TAKE_DAMAGE; the built third-season record carries no
    // trigger, so the kit states the class row — 车尔尼 is not in the six deviations of DESIGN §21.29)
    if (id === S1) return {
      kind: 'duration', duration: posDur(rec), trigger: 'TAKE_DAMAGE',
      mods: { atkPct: num(sbb.atk), resMul: 1 + num(sbb.magic_resistance) },
    };
    if (id === S2) return {
      kind: 'duration', duration: posDur(rec), trigger: 'TAKE_DAMAGE',
      mods: { hpPct: num(sbb.max_hp), taunt: num(sbb.taunt_level, 1) },
      onStart({ battle, unit }) {
        unit.mem.pianstStacks = 0;
        unit.mem.pianstFired = false;
        const scale = num(sbb.atk_scale, 1.7);
        const at = Math.max(0, num(sbb.interval, 18.6));
        unit.mem.pianstTimer = battle.after(at, () => {
          if (!up(unit) || unit.mem.pianstFired) return;
          unit.mem.pianstFired = true;
          finalBurst(battle, unit, scale);
        }, { owner: unit });
      },
      onEnd({ battle, unit, reason }) {
        const timer = unit.mem.pianstTimer;
        unit.mem.pianstTimer = null;
        if (timer) timer.cancel();
        if (!unit.mem.pianstFired && reason !== 'death') {
          unit.mem.pianstFired = true;
          finalBurst(battle, unit, num(sbb.atk_scale, 1.7));
        }
        unit.mem.pianstStacks = 0;
        battle.removeBuff(unit, 'pianst:stacks');
      },
    };
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    talents: [{
      install(battle, unit) {
        if (resFlat) statBuff(battle, unit, 'talent:pianst:res', { resFlat });
        if (!(echoScale > 0)) return;
        // 回声: 每次受到法术攻击时对目标造成… — an attack-type arts hit (普通/溅射), back at its source
        battle.on('damaged', (c) => {
          const src = c.source;
          if (c.target !== unit || !c.dmg?.isAttack || c.dmg.type !== 'arts' || !src || src.side !== 'enemy' || !src.alive) return;
          battle.dealDamage(unit, src, { amount: unit.s.atk * echoScale, type: 'arts', canDodge: false, tags: ['talent', 'pianst:echo'] });
        }, { owner: unit });
      },
    }],
    install(battle, unit) {
      // 特性: 技能开启时普通攻击会造成法术伤害
      battle.on('hit', (c) => {
        if (c.source !== unit || !c.dmg?.isAttack || c.dmg.type !== 'phys' || !unit.skill?.active) return;
        c.dmg.type = 'arts';
      }, { owner: unit });
      // AST-X: 攻击和受到攻击时对目标额外造成 10 % 攻击力的法术伤害
      if (extraScale > 0) {
        battle.on('damaged', (c) => {
          if (!c.dmg?.isAttack) return;
          if (c.source === unit && c.target?.side === 'enemy' && c.target.alive) {
            battle.dealDamage(unit, c.target, { amount: unit.s.atk * extraScale, type: 'arts', canDodge: false, tags: ['talent', 'pianst:module'] });
          } else if (c.target === unit && c.source?.side === 'enemy' && c.source.alive) {
            battle.dealDamage(unit, c.source, { amount: unit.s.atk * extraScale, type: 'arts', canDodge: false, tags: ['talent', 'pianst:module'] });
          }
        }, { owner: unit });
      }
      // 曲惊四座: 每次受到攻击使自身攻击力提升 +atk (max max_stack_cnt); that hit's 回声 read the pre-stack ATK
      battle.on('damaged', (c) => {
        const sk = unit.skill;
        if (c.target !== unit || !c.dmg?.isAttack || !sk?.active || sk.id !== S2 || !up(unit)) return;
        const add = num(sk.bb.atk, 0.2), max = Math.max(1, Math.floor(num(sk.bb.max_stack_cnt, 10)));
        if (!(add > 0)) return;
        unit.mem.pianstStacks = Math.min(max, (unit.mem.pianstStacks ?? 0) + 1);
        battle.addBuff(unit, { key: 'pianst:stacks', source: unit, refresh: 'replace', visible: true, mods: { atkPct: add * unit.mem.pianstStacks } });
      }, { owner: unit });
    },
  };
}

export default { char_4047_pianst: pianst };
