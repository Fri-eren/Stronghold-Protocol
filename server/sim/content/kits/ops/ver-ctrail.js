// server/sim/content/kits/ops/ver-ctrail.js — 云迹 (char_4165_ctrail), 第三期 (act3autochess@V3_1) charId kit.
//
// 巡空者 (skywalker, SPECIAL): the branch's 起飞 = the engine flags `liftoff` + `blockFly` (gamedata_const ba.liftoff
// "不阻挡地面敌人且不会被地面敌人攻击，可以阻挡飞行敌人"; the flag semantics of professions.js / kits/ops/chess_char_2_13-tippi.js).
// Normal form Lv4, elite `_b` = E2 Lv7 (no module in this data set).
// Sources: the third-season build (data/versions/act3autochess-v3_1/chess.json — skill blackboards at the chess's level,
// the talent, the trait, the skills' own range grids) and PRTS 云迹 (skill / talent texts, the potential levels that the
// blackboards match, and S2's 备注 "※攻击多个目标的实际效果为：先选择最多3个飞行目标与最多2个地面目标，随后在这些目标中
// 选择最多3个目标（优先级：自身阻挡>仇恨值）").
//   * 特性 "起飞后能够阻挡2个飞行敌人": the profession grants `blockFly` permanently; the trait grants it only while
//     airborne (the same reading as 蒂比's kit), so the kit takes the permanent one off and the skills' 起飞 flags put it on.
//   * 天赋 低空乱流 (talent bb `def` 0.07 / 0.12, `atk_scale` 1.07 / 1.12, full potential): DEF +def % while she is on the
//     ground; while airborne her attacks' damage is ×atk_scale — an ATK scale, applied before DEF ("攻击力提升至").
//   * S1 紧急升空 (PASSIVE, "部署后立刻起飞", data duration 30 s / 35 s): a deploy-timed skill (activateOnDeploy, spCost 0,
//     trigger NEVER): takes off at each deployment, the skill's own range (2-3), ATK +atk and `prob` physical dodge.
//   * S2 掠空飞翎 (duration 30 s): takes off, the skill's range (3-1), ATK +atk, up to `attack@max_target` (3) targets of
//     which at most `attack@max_walk_target` (2) are ground enemies (PRTS 备注; own blocked first, the engine's order), and
//     a flying enemy it hits is 停顿 for `attack@sluggish` s.
import { num, talentBb, toggleBuff } from '../shared/tier1.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skchr_ctrail_1';
const S2 = 'skchr_ctrail_2';
/** 起飞 (ba.liftoff): blocks flying enemies only, no ground enemy selects her (PRTS 行动方式 "起飞的干员仍然是地面单位"). */
const AIRBORNE = Object.freeze({ blockFly: true, liftoff: true });

const airborne = (u) => !!(u && u.s && u.s.flags && u.s.flags.liftoff);
/** Take-off: the ground enemies she held walk on. */
const takeOff = ({ battle, unit }) => {
  battle.releaseBlocked(unit);
  battle.fx('takeoff', { x: unit.x, y: unit.y, id: unit.id });
};
/** Landing: the flyers she held are released. */
const land = ({ battle, unit }) => { battle.releaseBlocked(unit); };

function ctrail(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const defPct = num(t0.def);
  const atkScale = num(t0.atk_scale, 1);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    const total = Math.max(1, Math.floor(num(sbb['attack@max_target'], 3)));
    if (id === S1) return {
      kind: 'duration', activateOnDeploy: true, duration: num(rec?.duration, 30),
      spCost: 0, spType: 'none', trigger: 'NEVER',
      mods: { atkPct: num(sbb.atk), dodgePhys: num(sbb.prob) },
      flags: AIRBORNE,
      targeting: { rangeGrid: rec?.rangeGrid ?? null },
      onStart: takeOff, onEnd: land,
    };
    if (id === S2) return {
      kind: 'duration', duration: num(rec?.duration, 30),
      trigger: { rule: 'ACTIVE_RANGE', grid: rec?.rangeGrid ?? null },
      mods: { atkPct: num(sbb.atk) },
      flags: AIRBORNE,
      targeting: { rangeGrid: rec?.rangeGrid ?? null, maxTargets: total },
      attack: {
        maxGroundTargets: Math.max(0, Math.floor(num(sbb['attack@max_walk_target'], 2))),
        maxFlyingTargets: total,
        onEachHit({ battle, unit, target }) {
          if (!target || target.side !== 'enemy' || !target.alive || !target.isFlying) return;
          const sl = num(sbb['attack@sluggish']);
          if (sl > 0) battle.applyStatus(target, 'sluggish', { duration: sl, source: unit });
        },
      },
      onStart: takeOff, onEnd: land,
    };
    return { kind: 'instant' };
  });
  return {
    trait: { blockFly: false },   // only while airborne (the skills' flags); see the header
    skills, skill,
    talents: [
      { install(battle, unit) { // 低空乱流
        // the profession grants 起飞's air block permanently; the trait grants it only airborne (the flag lives on an
        // aggregated buff, so the kit's `trait: { blockFly: false }` alone cannot take it off)
        battle.removeBuff(unit, 'trait:skywalker');
        // on the ground: DEF +def %
        if (defPct > 0) toggleBuff(battle, unit, 'ctrail:ground', () => !airborne(unit), { defPct });
        // airborne: her attacks ×atk_scale (an ATK scale: before DEF)
        if (!(atkScale > 1)) return;
        battle.on('hit', (c) => {
          if (c.source !== unit || !c.dmg || !c.dmg.isAttack || !airborne(unit)) return;
          if (!c.target || c.target.side !== 'enemy') return;
          c.dmg.amount *= atkScale;
        }, { owner: unit });
      } },
    ],
  };
}

export default { char_4165_ctrail: ctrail };
