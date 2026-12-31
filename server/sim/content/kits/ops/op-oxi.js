// server/sim/content/kits/ops/op-oxi.js — 塔露拉 (char_4247_oxi) 自选 operator kit: 近卫·本源近卫 (WARRIOR/primguard,
// melee, arts, block 2), a pick of the tier-5 / tier-6 自选 slots; every skill, both talents and the trait.
// Kit contract and the 自选 rules: ../README.md ("How to add an operator (自选)").
//
// Forms (data/backups.json units.char_4247_oxi): normal = E2 Lv1, skills at rank 4, no module; elite = E2 Lv60, rank 7,
// modules: [] (the operator offers no module, so there is no module trait / talent change to carry). Full potential.
// Sources: character_table / skill_table (zh_CN, as built into backups.json) and PRTS 塔露拉 (the talent / skill 备注 the
// data carries no blackboard key for: the 足迹 tiles (the walk during the 5 s window, max_tiles of them), the 0.9
// burst radius of S2 / S3, the 1.5 s decay of S2's
// 庇护). Every number below is read from bb / chess; the few constants with no blackboard key are named and cited at
// their declaration.
// - Trait (本源近卫) "能够阻挡两个敌人，可以造成元素伤害": the block 2 is the data's stats.blockCnt (the profession
//   default), "可以造成元素伤害" is the talents' work below (T1's 灼燃损伤 rider and T2's 足迹) — nothing to install.
// - T1 绝不妥协 (bb burn_rate / amp / anger_max / anger_interval / stop_after; the data's desc: "攻击造成法术伤害；造成法术
//   伤害时附带13%的灼燃损伤；停止攻击3秒后法术和元素伤害逐渐提升（最高提升18%，每次攻击时衰减）"):
//   1) every arts HP damage she deals adds 灼燃损伤 to that target = the instance's damage × burn_rate
//      (battle.dealElementDamage element 'burn'). "造成法术伤害" covers her normal attacks (isAttack), her skills' arts
//      damage (isSkill) and the talent's own 足迹 tick — every arts instance whose source is her [ASSUMED: the talent text
//      says 攻击造成法术伤害, the PRTS desc "造成法术伤害时" does not restrict it to attacks].
//   2) 【怒火】: 0 at deployment, +1 every anger_interval s (≤ anger_max); every NON-skill normal attack costs 1 and then
//      forbids accumulation for stop_after s (the desc's "停止攻击3秒后…逐渐提升（每次攻击时衰减）"). While she deals
//      arts / element damage her output is ×(1 + amp × stacks ÷ anger_max): a talent buff with artsDealtMul for the arts
//      part, the 灼燃损伤 amount multiplied by the same factor itself (the gauge intake has no source multiplier).
//      [ASSUMED] the attack that costs a stack still lands with the stack it consumed (the 'attack' hook runs after the
//      damage), and the element rider uses the same factor.
// - T2 我即火焰 (bb footprint_ratio / foot_duration / max_tiles / tick): on any enemy's 灼燃 burst (hook 'elementBurst',
//   element 'burn') the enemy leaves up to max_tiles 足迹 tiles along the walkable ground it crosses in the next 5 s.
//   Each lasts foot_duration s and every tick s deals footprint_ratio × her CURRENT ATK arts to the ground
//   enemies standing on it (格子判定: battle.enemiesOnTiles). The tick is one shared 0.3 s timer for all patches; the
//   patches are owned by her and stop when she leaves the field (battle.every owner).
// - S1 照霎白夜 (AUTO, instant, data DEFAULT): all ground enemies on the TILE of her current target (the enemy she blocks,
//   else the first targetable ground enemy of her range) take atk_scale × ATK arts and suffer fear s.
// - S2 阂断骤雪 (AUTO, 5 charges; the data's text "受到攻击后触发，可充能5次" — the data resolves the trigger as DEFAULT,
//   which is the 重装-style basic strategy and not what the text says: the kit runs it from its own 'damaged' hook,
//   trigger 'NEVER', kits/README.md checklist 5). The first damage instance of an enemy attack on her (isAttack, an enemy
//   source, neither 元素损伤 nor a 持续伤害) while the skill is ready starts it: 庇护 protect for 0.2 s and then a linear
//   decay to 0 over the next 1.3 s (physTakenMul / artsTakenMul, PROTECT_DECAY below); atk_scale × ATK arts to every
//   enemy within 0.9 of the attacker — PRTS 备注: the selection and the area damage 无视隐匿 and 可对空, and the 隐匿
//   source is revealed for the skill's window so the counter lands on a stealthy attacker — and a heal of that damage ×
//   heal_ratio; then
//   for stack_duration s she attacks every enemy she blocks (profile.hitAllBlocked) with ATK +atk and DEF +def, up to
//   max_stack layers (refresh 'stack': a new layer resets the duration).
// - S3 日冕重烈 (MANUAL, duration 36): ATK +atk, flags disarm (停止攻击). Every interval s (overload_interval s from
//   overload_after s on) she summons one 簇火 on each of the band's rows/columns (rows normally, overload_rows from
//   overload_after on) centred on her, flying along her facing; each flies to the first enemy on its lane and bursts on
//   it: ground enemies within range_radius (1.5) take burst_scale × the ATK cached at the skill's start as arts — or as 元素伤害 (type
//   'elemental') for a target in a burn burst (flags.burstLock) — and an enemy already hit by this wave takes
//   same_wave_scale of it. The 簇火 is a real flight entity: every 0.1 s it advances along its lane and tests a 0.5
//   collider for the first living ground enemy; the client draws the official trail from fx0/fy0 to the impact (or the
//   procedural bolt) and the 'aoe' burst where it stopped. It does not collide with air units [ASSUMED].
//   The band is perpendicular to her facing, so it spans rows when she faces LEFT/RIGHT and columns when she faces
//   UP/DOWN ("每行/列", PRTS 备注); lanes off the map's ground rows/columns are dropped — "范围扩展最多13行" is a
//   maximum, a field with fewer rows/columns gets that many 簇火 (user report 2026-11-18: "地图只有5行的时候以5行").
//   Trigger: SKILL_RANGE on that same 5-row band in front of her, not the basic strategy — "技力满 + 技能范围内有敌方
//   单位就会发动", no attack/block needed (user report 2026-11-18; the data's skill record is MANUAL with no rangeId, so
//   the grid is the skill's own 5-row effect band [ASSUMED]).
//   Numbers come from either blackboard naming scheme (bbOr): the 自选 record's rows/burst_scale/overload_rows/
//   same_wave_scale, or the third season chess record's official normal_half_width/heatwave_atk_scale/overload_half_width/
//   same_wave_repeat_damage_scale (2 × half width + 1 rows). The official table's projectile_range 0.5, range_radius 1.5,
//   wave_speed 2.3 and wave_exit_distance 5 drive the flight and burst; overload_after is 15 s [ASSUMED] (no official key,
//   the 自选 record's value).

import { num, talentBb, skillRec, up, enemiesInGrid, protectMods } from '../shared/tier1.js';
import { ROWS, COLS } from '../../../constants.js';
import { offsetTile, dirVec, rotateOffset } from '../../../dir.js';
import { isHpLoss } from '../../../attack.js';
import { enemyStealthed } from '../../../targeting.js';

// ---- constants ---------------------------------------------------------------------------------------------

const S1 = 'skchr_oxi_1';
const S2 = 'skchr_oxi_2';
const S3 = 'skchr_oxi_3';
/** T1's talent buff (artsDealtMul) key. */
const ANGER = 'talent:oxi:anger';
/** S2's attack / defence layers (hitAllBlocked + ATK / DEF per layer). */
/** S3 过载 (ba.overdrive: the skill's second phase): a tagged buff → snapshot UF.OVERLOAD → the SP bar is drawn red. */
const OVERLOAD = 'skill:oxi:s3overload';
const STACK = 'skill:oxi:s2stack';
/**
 * S2's decaying shield key. NOT the shared 庇护 (kits/shared/tier1.js PROTECT = 'protect'): S2's own 90 % reduction is full
 * for 0.2 s and then decays linearly to 0 over 1.3 s, which the shared hold/applyStrongest path cannot express. The mods
 * still come from the shared protectMods(v) factory, so the formula has one home.
 */
const S2_SHIELD = 'skill:oxi:s2protect';
/** S2 "对攻击来源造成攻击力170%的范围法术伤害" — the radius exists only in the PRTS 备注 (no blackboard key). */
const S2_RADIUS = 0.9;
/**
 * S3's burst radius when the record names none: the official skill table's `range_radius` is 1.5 (the 自选 records in
 * data/backups.json predate that key and carried 0.9 from an older note; the client table and community analysis agree
 * on 1.5). Read from `range_radius` when the record has it.
 */
const S3_RADIUS = 1.5;
/**
 * S3's default 弹道飞行速度 / 碰撞半径 / 出界后距离 — the official table's wave_speed / projectile_range / wave_exit_distance.
 * The collision is a collider test (foesInColliderRadius adds the enemy's own 0.1).
 */
const S3_SPEED = 2.3;
const S3_HIT_RADIUS = 0.5;
const S3_EXIT = 5;
/** S2 "获得90%的庇护（0.2秒后逐渐降低）": full for 0.2 s, then linear to 0 over 1.3 s (PRTS 备注; [ASSUMED] the 1.3 s). */
const PROTECT_HOLD = 0.2;
const PROTECT_DECAY = 1.3;
/** How far a 簇火 flies before it leaves the field (the field is 21 wide / 19 high). */
const S3_STEPS = 20;
/** The 簇火 is summoned up to this many tiles behind her on its lane ("自身身后11格"). */
const S3_BACK = 11;
/** The bolt steps this often (battle s) while it flies: its collision is resolved as it moves, not predicted. */
const S3_STEP_S = 0.1;
/** Ground-only selection for the tile / area rules ("地面敌人"). */
const GROUND = Object.freeze({ canHitFly: false });

// ---- kit-local helpers -------------------------------------------------------------------------------------

const bbOf = (chess, id) => skillRec(chess, id)?.bb ?? {};

/**
 * The first finite number among alternative blackboard keys, else `d`. The 自选 records use different keys for the
 * talents and S3 than the third-season chess records, which carry the official table's own names.
 */
const bbOr = (bb, keys, d) => {
  for (const k of keys) {
    const v = num(bb[k], NaN);
    if (Number.isFinite(v)) return v;
  }
  return d;
};

/** The angry-stacks state of a unit (T1): { anger, blockUntil }. */
function angerState(unit) {
  return (unit.mem.oxiAnger ??= { anger: 0, blockUntil: -Infinity });
}

/** S2's decaying 庇护 on `unit`: full for PROTECT_HOLD s, then linear to 0. */
function decayingProtect(battle, unit, value) {
  if (!(value > 0)) return;
  const t0 = battle.time;
  const total = PROTECT_HOLD + PROTECT_DECAY;
  battle.addBuff(unit, {
    key: S2_SHIELD, duration: total, visible: true, tags: ['skill'],
    mods: { physTakenMul: 1 - value, artsTakenMul: 1 - value },
    interval: 0.1,
    onTick: ({ battle: b, unit: u, buff }) => {
      const el = b.time - t0;
      const f = el <= PROTECT_HOLD ? 1 : Math.max(0, 1 - (el - PROTECT_HOLD) / PROTECT_DECAY);
      buff.mods = protectMods(value * f);
      u.markDirty();
    },
  });
}

/** S3: the ATK cached at the skill's start and the wave bookkeeping of one activation. */
function waveState(unit, atk) {
  const prev = unit.mem.oxiWave;
  if (prev && prev.timer) prev.timer.cancel();
  const st = { atk, t0: 0, on: true, timer: null, waves: [], gen: (unit.mem.oxiWaveGen = (unit.mem.oxiWaveGen ?? 0) + 1) };
  unit.mem.oxiWave = st;
  return st;
}

/**
 * The band's lanes in her facing frame: one offset per row/column of the band that exists on the map.
 * The band is perpendicular to her facing ("每行/列": rows when she faces LEFT/RIGHT, columns when UP/DOWN), so a lane's
 * lateral tile is her row/column + rotateOffset(lane, 0, dir). A lane must carry ground-pathable terrain of the stage:
 * for a row band the map's own high-ground row just below the battle rect counts (the 9..12 rect of a 5-row field keeps
 * its 8th row), for a column band only the player's half (the rect's columns) counts. "范围扩展最多13行" is therefore a
 * maximum — a 5-row map gets 5 簇火 after overload too (user report 2026-11-18: "地图只有5行的时候以5行").
 */
function laneOffsets(battle, unit, band) {
  const half = Math.floor(Math.max(1, band) / 2);
  const R = battle.rect;
  const grid = battle.grid;
  const rowLane = unit.dir !== 'UP' && unit.dir !== 'DOWN';
  const ok = new Set();
  if (rowLane) {
    for (let r = Math.max(0, R.r0 - 1); r <= R.r1; r++) {
      for (let c = 0; c < COLS; c++) if (grid.tile(r, c).pass === 'ALL') { ok.add(r); break; }
    }
  } else {
    for (let c = R.c0; c <= R.c1; c++) {
      for (let r = 0; r < ROWS; r++) if (grid.tile(r, c).pass === 'ALL') { ok.add(c); break; }
    }
  }
  const out = [];
  for (let dr = -half; dr <= half; dr++) {
    const [ar, ac] = rotateOffset(dr, 0, unit.dir);
    const lat = rowLane ? unit.tileR + ar : unit.tileC + ac;
    if (!ok.has(lat)) continue;
    out.push(dr);
  }
  return out;
}

/**
 * One 簇火 wave: a 簇火 on EVERY row/column of the band ("每2.67秒在5行范围内…召唤") — 5 rows normally, up to 13 once
 * overloaded, clipped to the map's ground rows/columns (laneOffsets). Each lane's 簇火 is summoned independently up
 * to S3_BACK tiles behind her (the farthest in-bounds tile: "最远只会尝试在自身身后11格…以尽可能覆盖更多地图面积", which
 * is why lanes may start at different coordinates near the map edge) and flies on toward her deploy direction at
 * 弹道飞行速度2.3 / 碰撞半径0.5; the first enemy it meets on its lane is the impact point, else it leaves the map and
 * keeps going up to 5 tiles ("离开地图边界后…最多移动至第5格中心"). The burst lands when the bolt arrives (距离 / 速度);
 * 同一波次的多个簇火 命中同一敌人时, the later ones deal sameWave.
 *
 * One timer per WAVE steps every bolt of it: they all start together and share the flight speed, so a 13-lane wave runs
 * one 0.1 s timer instead of 13 that each lived up to 17 s.
 */
function fireWave(battle, unit, m, st, band) {
  const speed = Math.max(0.2, num(m.waveSpeed, S3_SPEED));
  const hit = new Set();   // 同一波次的簇火 (this wave's bolts): a repeat hit deals sameWave ×
  const bolts = [];
  for (const dr of laneOffsets(battle, unit, band)) bolts.push(makeBolt(battle, unit, st, dr, speed));
  const step = battle.every(S3_STEP_S, () => {
    let live = 0;
    for (const b of bolts) if (!b.done && stepBolt(battle, unit, m, st, b, speed, hit)) live++;
    if (!live) step.cancel();
  }, { owner: unit });
}

/**
 * One 簇火 of a wave, on lane offset dr: its summon tile, lane directions and flight budget. The flight fx is sent
 * here (the client draws one small fire ball from fx0/fy0 along the lane, or flies the official prefab).
 */
function makeBolt(battle, unit, st, dr, speed) {
  // the summon tile: the farthest in-bounds tile up to S3_BACK behind her on this lane
  let start = null;
  for (let back = S3_BACK; back >= 1; back--) {
    const [r, c] = offsetTile(unit.tileR, unit.tileC, dr, -back, unit.dir);
    if (battle.grid.inBounds(r, c)) { start = -back; break; }
  }
  if (start === null) start = 0;
  const [r0, c0] = offsetTile(unit.tileR, unit.tileC, dr, start, unit.dir);
  const [fr, fc] = dirVec(unit.dir);
  const maxD = S3_BACK + S3_STEPS + 8;   // a straight lane can never be longer than this from the summon tile
  const key = 'oxi:' + unit.id + ':' + st.gen + ':' + st.waves.length + ':' + dr;
  battle.fx('flight', {
    x: c0 + fc * maxD, y: r0 + fr * maxD, id: unit.id, skill: 'oxi:s3',
    fx0: c0, fy0: r0, dur: maxD / speed, key,
  });
  return { r0, c0, fr, fc, maxD, key, d: 0, exitAt: null, done: false };
}

/**
 * One step of a bolt: advance it, then resolve what it meets on its own row (a collider test — an enemy that dies or
 * walks away mid-flight is missed; the first ground enemy on the lane is the impact point). Returns false once the bolt
 * is spent (it burst, or it left the map and flew its 5 extra tiles).
 */
function stepBolt(battle, unit, m, st, b, speed, hit) {
  b.d = Math.min(b.maxD, b.d + speed * S3_STEP_S);
  const pr = b.r0 + b.fr * b.d, pc = b.c0 + b.fc * b.d;
  // the flight draws no ground marks of its own: the client flies one small fire ball (render/fx OXI_BOLT) and the
  // official layer flies the prefab — the old per-2.5-tile spark left a row of ground bursts behind the bolt
  const inMap = battle.grid.inBounds(Math.round(pr), Math.round(pc));
  if (!inMap && b.exitAt === null) b.exitAt = b.d;
  const foe = inMap
    ? battle.foesInColliderRadius(pc, pr, num(m.hitRadius, S3_HIT_RADIUS)).find((e) => e && e.alive && e.side === 'enemy')
    : null;
  if (!foe) {
    if (!((b.exitAt !== null && b.d >= b.exitAt + num(m.exitDistance, S3_EXIT) - 1e-9) || b.d >= b.maxD - 1e-9)) return true;
    b.done = true;
    battle.fx('flightEnd', { x: pc, y: pr, id: unit.id, key: b.key });
    return false;
  }
  b.done = true;
  // the exploded-on enemy rides along: the client lands the bolt on it (a small ball stopping 0.5 tiles short reads wrong)
  battle.fx('flightEnd', { x: pc, y: pr, id: unit.id, key: b.key, target: foe.id });
  const radius = num(m.radius, S3_RADIUS);
  battle.fx('aoe', { x: pc, y: pr, radius, id: unit.id, skill: 'oxi:s3' });
  const base = st.atk * num(m.burstScale, 1);
  for (const e of battle.foesInRadius(pc, pr, radius, true)) {
    if (!e.alive) continue;
    const scale = hit.has(e.id) ? m.sameWave : 1;
    // "若目标处于灼燃损伤爆发期间则改为造成元素伤害" — and 怒火 is "法术和元素伤害", so the elemental branch takes it too
    const burst = !!e.findBuff('burnBurst');
    battle.dealDamage({
      source: unit, target: e, amount: base * scale * (burst ? Math.max(1, unit.s.artsDealtMul || 1) : 1),
      type: burst ? 'elemental' : 'arts', element: burst ? 'burn' : null,
      canDodge: burst ? false : undefined, isSkill: true,
      tags: burst ? ['skill', 'elementDmg', 'oxi:s3'] : ['skill', 'oxi:s3'],
    });
    hit.add(e.id);
  }
  return false;
}

// ---- the kit -----------------------------------------------------------------------------------------------

export default {
  char_4247_oxi: (bb, chess) => {
    const t0 = talentBb(chess, 0);
    const t1 = talentBb(chess, 1);
    const b1 = bbOf(chess, S1), b2 = bbOf(chess, S2), b3 = bbOf(chess, S3);
    const normalRows = Math.max(1, Math.floor(bbOr(b3, ['rows'], 2 * bbOr(b3, ['normal_half_width'], 2) + 1)));
    const s1 = skillRec(chess, S1), s3 = skillRec(chess, S3);
    return {
      skills: {
        // 照霎白夜: AUTO instant; the data's DEFAULT trigger casts it as the attack it replaces.
        [S1]: {
          kind: num(s1?.maxChargeTime, 1) > 1 ? 'charges' : 'instant',
          onStart({ battle, unit }) {
            const scale = num(b1.atk_scale, 1);
            const fear = num(b1.fear);
            // "目标所在地块": the enemy she blocks first, else her current target (the best ground enemy of her range)
            const blocked = up(unit) && unit.blocking.length ? battle.blockedTargets(unit, unit.profile) : [];
            const target = blocked.find((e) => e && e.alive && !e.isFlying)
              ?? enemiesInGrid(battle, unit, null, { groundOnly: true })[0]
              ?? null;
            if (!target || !target.alive) return;
            const key = Math.round(target.y) * COLS + Math.round(target.x);
            battle.fx('aoe', { x: Math.round(target.x), y: Math.round(target.y), radius: 0.5, id: unit.id, skill: 'oxi:s1' });
            for (const e of battle.enemiesOnTiles([key], unit, GROUND)) {
              battle.dealDamage({ source: unit, target: e, amount: unit.s.atk * scale, type: 'arts', isSkill: true, tags: ['skill', 'oxi:s1'] });
              if (e.alive && fear > 0) battle.applyStatus(e, 'fear', { duration: fear, source: unit });
            }
          },
        },
        // 阂断骤雪: 5 charges, started by the kit's 'damaged' hook (see install).
        [S2]: {
          kind: num(skillRec(chess, S2)?.maxChargeTime, 1) > 1 ? 'charges' : 'instant',
          trigger: 'NEVER',
          onStart({ battle, unit }) {
            const src = unit.mem.oxiS2Source;
            unit.mem.oxiS2Source = null;
            const p = num(b2.protect);
            if (p > 0) decayingProtect(battle, unit, p);
            if (src && src.alive && src.side === 'enemy') {
              const x = src.x, y = src.y;
              // 反隐 (PRTS 备注: 选择来源及范围法术伤害均无视隐匿且可对空). The area ignores a 隐匿 enemy, and the source itself
              // is revealed for the skill's window so the counter really lands on a stealthy attacker (user report
              // 2026-11-05: a stealth enemy could hit her and stay hidden). [ASSUMED] no source times a reveal.
              const revealS = num(b2.stack_duration, 5);
              if (revealS > 0 && enemyStealthed(src)) {
                battle.applyStatus(src, 'reveal', { duration: revealS, source: unit });
                battle.fx('reveal', { x, y, id: src.id });
              }
              battle.fx('aoe', { x, y, radius: S2_RADIUS, id: unit.id, skill: 'oxi:s2' });
              let dealt = 0;
              // foesInRadius would skip the 隐匿 enemies the official note says the area still damages: enemiesInRadius,
              // then only the untargetable ones it really cannot reach
              for (const e of battle.enemiesInRadius(x, y, S2_RADIUS, true)) {
                if (!e.alive || e.side !== 'enemy' || e.s.flags.untargetable) continue;
                dealt += battle.dealDamage({
                  source: unit, target: e, amount: unit.s.atk * num(b2.atk_scale, 1),
                  type: 'arts', isSkill: true, tags: ['skill', 'oxi:s2'],
                });
              }
              const ratio = num(b2.heal_ratio);
              if (dealt > 0 && ratio > 0) battle.heal(unit, unit, dealt * ratio, { self: true });
            }
            // "之后5秒内攻击所有阻挡的敌人，攻击力+…和防御力+…（可叠加5层）": one layer per cast, refresh 'stack'
            battle.addBuff(unit, {
              key: STACK, duration: num(b2.stack_duration, 5), refresh: 'stack',
              maxStacks: Math.max(1, Math.floor(num(b2.max_stack, 1))),
              mods: { atkPct: num(b2.atk), defPct: num(b2.def) }, tags: ['skill'],
            });
          },
        },
        // 日冕重烈: MANUAL, 36 s, disarmed; one 簇火 wave per interval (2 s after overload_after).
        // In this mode an enemy on a lane reached by the first wave can start the skill.
        [S3]: {
          kind: 'duration',
          duration: num(s3?.duration, 36),
          mods: { atkPct: num(b3.atk) },
          flags: { disarm: true },
          trigger: { rule: 'SKILL_RANGE', grid(battle, unit) {
            const grid = [];
            for (const lane of laneOffsets(battle, unit, normalRows)) {
              for (let distance = -S3_BACK; distance < COLS; distance++) grid.push([lane, distance]);
            }
            return grid;
          } },
          onStart({ battle, unit }) {
            // Both blackboard naming schemes (bbOr): the 自选 records' rows/burst_scale/... and the official table's
            // normal_half_width/heatwave_atk_scale/... (2 × half width + 1 rows: 5 → 13). `overload_after` has no
            // official key: the 自选 record's 15 s is the default, the client only exposes the 过载 phase's effects
            // [ASSUMED]. The official table's projectile_range / range_radius / wave_exit_distance / wave_speed feed the
            // flight and burst.
            const m = {
              burstScale: bbOr(b3, ['burst_scale', 'heatwave_atk_scale'], 1),
              interval: Math.max(0.1, bbOr(b3, ['interval', 'normal_interval'], 2.67)),
              rows: normalRows,
              overloadAfter: Math.max(0.1, bbOr(b3, ['overload_after'], 15)),
              overloadInterval: Math.max(0.1, bbOr(b3, ['overload_interval'], 2)),
              overloadRows: Math.max(1, Math.floor(bbOr(b3, ['overload_rows'], 2 * bbOr(b3, ['overload_half_width'], 6) + 1))),
              sameWave: bbOr(b3, ['same_wave_scale', 'same_wave_repeat_damage_scale'], 0.15),
              waveSpeed: Math.max(0.2, bbOr(b3, ['wave_speed'], S3_SPEED)),
              hitRadius: Math.max(0.05, bbOr(b3, ['projectile_range'], S3_HIT_RADIUS)),
              radius: Math.max(0.1, bbOr(b3, ['range_radius'], S3_RADIUS)),
              exitDistance: Math.max(0, bbOr(b3, ['wave_exit_distance'], S3_EXIT)),
            };
            // the ATK is cached at the cast (the mods are applied before onStart); later changes do not move the waves
            const st = waveState(unit, unit.s.atk);
            st.t0 = battle.time;
            const wave = () => {
              if (!st.on || !up(unit) || !unit.skill?.active || unit.skill.id !== S3) { st.on = false; return; }
              const over = battle.time - st.t0 >= m.overloadAfter - 1e-9;
              // 过载 (ba.overdrive): the skill's second phase — a tag the snapshot turns into UF.OVERLOAD (red SP bar)
              if (over && !st.overload) {
                st.overload = true;
                battle.addBuff(unit, { key: OVERLOAD, tags: ['overload', 'skill'] });
              }
              st.waves.push(battle.time);
              fireWave(battle, unit, m, st, over ? m.overloadRows : m.rows);
              if (!st.on) return;
              st.timer = battle.after(over ? m.overloadInterval : m.interval, wave, { owner: unit });
            };
            wave();
          },
          onEnd({ battle, unit }) {
            battle.removeBuff(unit, OVERLOAD);
            const st = unit.mem.oxiWave;
            if (!st) return;
            st.on = false;
            st.timer?.cancel();
            st.timer = null;   // the record (its wave times) stays for the client and the tests
          },
        },
      },
      talents: [
        { install(battle, unit) { // 绝不妥协: the 灼燃损伤 rider + the 【怒火】 stacks
          const rate = bbOr(t0, ['burn_rate', 'ep_damage_ratio'], 0);
          const amp = bbOr(t0, ['amp', 'arcane_max'], 0);
          const max = Math.max(1, Math.floor(num(t0.anger_max, 6)));
          const step = num(t0.arcane_step, NaN);
          const iv = Math.max(0.1, bbOr(t0, ['anger_interval', 'arcane_step_interval'], 0.5));
          const stop = bbOr(t0, ['stop_after', 'arcane_idle_delay'], 0);
          const factor = () => {
            const stacks = angerState(unit).anger;
            return 1 + (Number.isFinite(step) ? Math.min(amp, step * stacks) : (amp * stacks) / max);
          };
          const refresh = () => {
            if (!up(unit) || !(amp > 0)) { battle.removeBuff(unit, ANGER); return; }
            const f = factor();
            if (f <= 1 + 1e-9) { battle.removeBuff(unit, ANGER); return; }
            battle.addBuff(unit, { key: ANGER, mods: { artsDealtMul: f }, tags: ['talent'] });
          };
          if (rate > 0) {
            battle.on('damaged', (ctx) => {
              const d = ctx.dmg, e = ctx.target;
              if (ctx.source !== unit || !up(unit) || !d || !e || e.side !== 'enemy') return;
              if (d.type !== 'arts' || !e.alive || !(ctx.amount > 0) || isHpLoss(d)) return;
              battle.dealElementDamage({
                source: unit, target: e, element: 'burn',
                amount: ctx.amount * rate * factor(), tags: ['talent', 'oxi:burn'],
              });
            }, { owner: unit });
          }
          // 【怒火】 accumulates while she does not attack (stop_after s after each non-skill normal attack)
          battle.every(iv, () => {
            if (!up(unit)) return;
            const s = angerState(unit);
            if (battle.time < s.blockUntil - 1e-9 || s.anger >= max) return;
            s.anger++;
            refresh();
          }, { owner: unit });
          battle.on('attack', (ctx) => {
            if (ctx.attacker !== unit || ctx.isSkill) return;
            const s = angerState(unit);
            s.anger = Math.max(0, s.anger - 1);
            s.blockUntil = battle.time + stop;
            refresh();
          }, { owner: unit });
          battle.on('deploy', (ctx) => {
            if (ctx.unit !== unit) return;
            unit.mem.oxiAnger = { anger: 0, blockUntil: -Infinity };
            refresh();
          }, { owner: unit });
        } },
        { install(battle, unit) { // 我即火焰: burn bursts leave 足迹 that tick footprint_ratio × ATK arts on their tile
          const ratio = bbOr(t1, ['footprint_ratio', 'field_atk_scale'], 0);
          const dur = bbOr(t1, ['foot_duration', 'field_duration'], 4);
          const maxTiles = Math.max(1, Math.floor(bbOr(t1, ['max_tiles', 'max_count'], 25)));
          const window = Math.max(0, num(t1.window, 5));   // 爆发后多少秒内走过的路算足迹
          const tick = Math.max(0.1, bbOr(t1, ['tick', 'field_interval'], 0.3));
          if (!(ratio > 0) || !(dur > 0)) return;
          const foot = new Map();     // tile key → until
          const trails = new Map();   // enemy id → { enemy, until, stamped: Set }
          // "爆发后5秒内，于可通行地面留下持续3秒的足迹（最多25格）": the 足迹 are the tiles the enemy WALKS over in those
          // window seconds (PRTS names no position; the owner read it as the path walked during the 5 s) — one stamp per
          // new walkable tile, at most max_tiles of them, each alive for foot_duration s.
          battle.on('elementBurst', (ctx) => {
            const e = ctx.target;
            if (ctx.element !== 'burn' || !up(unit) || !e || e.side !== 'enemy' || !e.alive) return;
            trails.set(e.id, { enemy: e, until: battle.time + window, stamped: new Set() });
          }, { owner: unit });
          battle.every(tick, () => {
            if (!up(unit)) { foot.clear(); return; }
            const now = battle.time;
            // the trail: every new walkable tile the bursting enemy steps on during the window gets one 足迹
            for (const [id, tr] of trails) {
              const e = tr.enemy;
              if (!e || !e.alive || now > tr.until + 1e-9 || tr.stamped.size >= maxTiles) { trails.delete(id); continue; }
              const r = Math.round(e.y), c = Math.round(e.x);
              const key = r * COLS + c;
              if (tr.stamped.has(key) || !battle.grid.inBounds(r, c) || !battle.grid.walkable(r, c)) continue;
              tr.stamped.add(key);
              foot.set(key, now + dur);
              battle.fx('footprint', { x: c, y: r, dur, id: unit.id, tiles: [[r, c]] });
            }
            // one query for every live 足迹 tile (was one per tile): an enemy standing on two marked tiles takes ONE
            // hit per tick, and the ATK × ratio is computed once instead of per enemy
            let live = null;
            for (const [key, until] of foot) {
              if (now > until + 1e-9) { foot.delete(key); continue; }
              (live ?? (live = [])).push(key);
            }
            if (!live) return;
            const footDmg = unit.s.atk * ratio;
            for (const e of battle.enemiesOnTiles(live, unit, GROUND)) {
              battle.dealDamage({ source: unit, target: e, amount: footDmg, type: 'arts', tags: ['talent', 'oxi:footprint'] });
            }
          }, { owner: unit });
        } },
      ],
      install(battle, unit) {
        // 阂断骤雪: the text's trigger ("受到攻击后触发") — the first damage instance of an enemy's attack while it is ready.
        battle.on('damaged', (ctx) => {
          const sk = unit.skill;
          if (!sk || sk.id !== S2 || !up(unit)) return;
          const d = ctx.dmg, src = ctx.source;
          if (!d || !d.isAttack || d.type === 'element' || isHpLoss(d)) return;
          if (d.tags && d.tags.includes('dot')) return;
          if (!src || src.side !== 'enemy') return;
          if (!sk.ready || (sk.active && sk.isTimed)) return;
          // one cast per attack: every instance of the same attack shares its attackId
          if (d.attackId && unit.mem.oxiS2AttackId === d.attackId) return;
          unit.mem.oxiS2Source = src;
          if (!sk.activate('damaged')) { unit.mem.oxiS2Source = null; return; }
          unit.mem.oxiS2AttackId = d.attackId || 0;
        }, { owner: unit });
        // "之后5秒内攻击所有阻挡的敌人": the layers switch the profile to hitAllBlocked (ai.js targetCount), checked per tick
        battle.on('tick', () => {
          if (!unit.profile) return;
          const want = up(unit) && !!unit.findBuff(STACK);
          if (!!unit.profile.hitAllBlocked !== want) unit.profile.hitAllBlocked = want;
        }, { owner: unit });
      },
    };
  },
};
