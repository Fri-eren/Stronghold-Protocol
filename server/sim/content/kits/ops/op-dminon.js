// server/sim/content/kits/ops/op-dminon.js — 国度 (char_4246_dminon) 自选 operator kit: 6★ 伏击客 (特种), an owned pick of
// the tier-5 and tier-6 自选 slots; both talents, the trait, both modules (国度证章 = attributes only, AMB-X 空瓶罐们) and all
// three skills at every form. Kit contract and the 自选 rules: ../README.md ("How to add an operator (自选)").
//
// Forms (data/backups.json units.char_4246_dminon): normal = E2 Lv1, skills at rank 4, no module; elite = E2 Lv60, rank 7,
// the picked module at stage 1 (tier 5) or 3 (tier 6). Full potential. Sources: character_table / skill_table /
// battle_equip_table (zh_CN, as built into backups.json), PRTS 国度 (T1 实质坍缩, T2 此身为界, S1 停步 / S2 受戮 / S3 无人的
// 国度) and PRTS 分支特性信息 伏击客 ("嘲讽等级为-1").
//
// - Trait (伏击客) "对攻击范围内所有敌人造成伤害；拥有50%的物理和法术闪避且不容易成为敌人的攻击目标": the stalker profile — every
//   enemy of her range at once (allInRange), melee, ground only (no 可对空), 法术 (data dmgType arts) — and 50 % physical /
//   arts dodge (trait bb prob). "不容易成为敌人的攻击目标" is the taunt level −1 her own stats carry (PRTS 伏击客 "嘲讽等级为
//   -1"), so this kit replaces the profession's installStalker (professions.js would add another −1 on top — the double count
//   reported for 水月) and installs only the dodge, the same choice as op-ascln.js.
//   AMB-X 空瓶罐们 "攻击范围内所有敌人移动速度-20%": its traitOverride restates the trait with only bb move_speed (−0.2), so
//   every enemy of her CURRENT range (air units too) moves ×(1 + move_speed); one slow per 国度 (the two players of a 联防
//   field multiply theirs, as two 伏击客 X模组 do).
// - T1 实质坍缩 "自身攻击范围内弥漫“国度”，处于“国度”内的地面敌人攻击速度-15，每秒受到攻击力13%的法术伤害" (bb aspd_down /
//   dps_ratio; AMB-X stage 3 replaces them with −20 / 20 %): the 国度 = the tile set her current attack range covers — a Set
//   of tile keys rebuilt every PULSE s from unit.rangeKeys, so a skill's own range widens it and S3's spread adds to it (the
//   spread tiles go through battle.setExtraRange, which merges them into her range as well). Every PULSE s each GROUND enemy
//   on those tiles (its collider overlapping one — body.js, the rule of an attack range) has its attack speed reduced by
//   |aspd_down| for HOLD s; the reduction is ONE effect for every 国度 ("同名效果取最高": battle.applyStrongest keeps the
//   strongest), while the damage is one timer per 国度 ("多个国度各自弥漫，伤害叠加"). The per-second damage is ordinary
//   法术伤害 from her CURRENT ATK (dps_ratio × unit.s.atk, dodgeable, tag 'dot' ⇒ attack type BUFF); the period is the
//   text's 每秒 (no blackboard key). When she leaves the field her 国度 ends (the talent below blasts it, then clears it).
// - T2 此身为界 "自身离场时，对“国度”内的所有地面敌人造成相当于攻击力600%的法术伤害和5秒晕眩，随后所有“国度”消失" (bb atk_scale /
//   stun): the unit's own 'death' hook, whatever the reason (killed, retreat, 联防 forced exit). The ATK is the one she had on
//   the field — the engine ends the skill (and its ATK buff) before the hook — so the pulse keeps a copy. The 国度 is the one
//   of that instant, S3's spread included (its onEnd leaves the spread alone when the skill ends because she left), then
//   every enemy effect of hers is dropped and the tile set cleared.
// - S1 停步 (MANUAL, 20 s, data DEFAULT): attack speed +aspd (bb aspd); while it runs, every enemy that steps onto the 国度
//   is 停顿 (sluggish) for bb sluggish s — once per enemy per cast [ASSUMED: an enemy already standing on a 国度 tile when
//   the skill starts counts as having stepped onto it; the marker set is cleared at each cast].
// - S2 受戮 (MANUAL, 20 s, data DEFAULT, 技能范围 y-3): range y-3 (the skill's own grid, targeting.rangeGrid), ATK +atk
//   (bb atk), and the enemies on the 国度 cannot dodge physical or arts damage: a 'hit' handler puts dodgeMode 'ignore' on
//   every phys / arts instance aimed at such an enemy (the engine rolls the dodge in the injury stage, after 'hit').
//   "第二次及以后使用时额外使攻击速度+30，且持续时间无限" (bb aspd2): from the second activation of the battle on the cast also
//   gets +aspd2 (a skill buff of its own) and never ends — the engine's 持续时间无限 is kind 'toggle' (its timer never counts
//   down), switched on in onStart after activate() set the 20 s of a 'duration'.
// - S3 无人的国度 (MANUAL, 36 s, data DEFAULT, 技能范围 y-10): range y-10 (targeting.rangeGrid), ATK +atk (bb atk), attack
//   speed +aspd (bb aspd); her attacks strike every enemy of the 国度 at once (the stalker profile's allInRange — the 国度
//   IS her range); while it runs, a ground enemy's ATTACK on an ally standing on a 国度 tile spreads the 国度 to the
//   attacker's tile and its four neighbours — merged into her range — and deals hit_scale × ATK physical damage to that
//   attacker, at most once per spread_cd s [ASSUMED: one cooldown for the whole effect, not one per enemy; a dodged or
//   zeroed attack still counts, it is the attack that spreads it]. Its end puts the 国度 back to her own attack range
//   ("技能结束后，重置场上的“国度”状态").

import { num, talentBb, traitBb, skillRec, up } from '../shared/tier1.js';
import { bodyInRange } from '../../../body.js';
import { COLS } from '../../../constants.js';

// ---- constants ---------------------------------------------------------------------------------------------

const S1 = 'skchr_dminon_1';
const S2 = 'skchr_dminon_2';
const S3 = 'skchr_dminon_3';
/** The 国度 refresh period and the hold of one pulse's effects (a little longer than the period: never a gap). */
const PULSE = 0.25;
/** The client zone key of S3's 国度 disc: re-sent under it, the client moves the same disc instead of stacking. */
const ZONE_FX = 'dminon:zone:';
const HOLD = 0.4;
/** 实质坍缩's "每秒受到…法术伤害": the text gives the period, the blackboard has no key for it. */
const DOT_IV = 1;
/** The 国度's attack-speed effect — ONE for every 国度: the strongest reduction holds (battle.applyStrongest). */
export const ZONE_ASPD = 'dminon:zoneAspd';
/** S2's "第二次及以后使用时…攻击速度+30" — the spec's mods are the first cast's only. */
export const S2_ASPD = 'dminon:s2aspd';
/** AMB-X's slow: one per 国度, so two of her multiply (as two 伏击客 X模组 do). */
export const slowKey = (u) => 'dminon:ambx#' + u.id;
/** An enemy profile that reaches air units (the module's slow is "攻击范围内所有敌人"). */
const ANY = Object.freeze({ canHitFly: true });
/** A tile and its four neighbours — where S3 spreads the 国度 from an attacker. */
const PLUS = Object.freeze([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]);

// ---- kit-local helpers -------------------------------------------------------------------------------------

const bbOf = (chess, id) => skillRec(chess, id)?.bb ?? {};
/**
 * Her 物理 / 法术闪避: the trait blackboard's prob (0.5). AMB-X's traitOverride restates the trait with only move_speed, so
 * the base trait (traitBase) is read first — the same 0.5 either way, but the source stays the trait's own line.
 */
const dodgeOf = (chess) => num(chess?.traitBase?.bb?.prob, num(traitBb(chess).prob, 0.5));

/**
 * One unit's 国度 state (per battle: unit.mem, which is the unit's own). zone = the tiles the 国度 covers right now
 * (absolute keys, rebuilt every pulse — a copy, because the death blast reads the 国度 of the instant she left); spread =
 * the extra tiles S3 added (merged into her range with battle.setExtraRange); seen = S1's "already stepped onto it"
 * markers of the running cast; lastSpread = when S3 last spread; atk = her ATK on the field (the death blast's 攻击力).
 */
function stateOf(unit) {
  let st = unit.mem.dminon;
  if (!st) {
    st = unit.mem.dminon = { zone: new Set(), spread: new Set(), seen: new Set(), lastSpread: -Infinity, atk: 0 };
  }
  return st;
}

/** On a 国度 tile (a range test: the enemy's collider / an ally's own tile — body.js). */
const inZone = (st, e) => st.zone.size > 0 && bodyInRange(e, st.zone);

/** Rebuild the 国度 from her current range (its tiles) plus the tiles S3 spread. */
function rebuild(unit, st) {
  st.atk = unit.s.atk;
  if (!up(unit)) return;
  st.zone.clear();
  for (const k of unit.rangeKeys || []) st.zone.add(k);
  for (const k of st.spread) st.zone.add(k); // (setExtraRange already merged them; a no-op when it did)
}

/** Drop every effect of her 国度 and the tiles themselves (she left the field). */
function clearZone(battle, unit, st) {
  const slow = slowKey(unit);
  for (const e of battle.enemies) {
    battle.removeBuff(e, ZONE_ASPD);
    battle.removeBuff(e, slow);
  }
  st.zone.clear();
  st.spread.clear();
  battle.setExtraRange(unit, null);
}

// ---- the kit -----------------------------------------------------------------------------------------------

export default {
  char_4246_dminon: (bb, chess) => {
    const t0 = talentBb(chess, 0);   // 实质坍缩 (AMB-X stage 3 replaces aspd_down / dps_ratio in the merged record)
    const t1 = talentBb(chess, 1);   // 此身为界
    const tb = traitBb(chess);       // the module's traitOverride on the elite: move_speed only
    const dodge = dodgeOf(chess);
    const moveSlow = num(tb.move_speed);   // AMB-X −0.2
    const b1 = bbOf(chess, S1), b2 = bbOf(chess, S2), b3 = bbOf(chess, S3);
    const s2 = skillRec(chess, S2), s3 = skillRec(chess, S3);
    const picked = chess?.skill?.skillId ?? null;
    // the skill grids are deep-frozen records: copy one into a SkillSpec
    const gridOf = (rec) => (Array.isArray(rec?.rangeGrid) && rec.rangeGrid.length ? rec.rangeGrid.map(([dr, dc]) => [dr, dc]) : null);
    const g2 = gridOf(s2), g3 = gridOf(s3);
    return {
      trait: {
        // 伏击客: the 50 % physical / arts dodge (the taunt level −1 is in her stats; the profession's own installStalker is
        // replaced by this object, so no second −1).
        install(battle, unit) {
          const p = num(unit.profile?.dodge, dodge);
          if (p > 0) battle.addBuff(unit, { key: 'trait:stalker', mods: { dodgePhys: p, dodgeArts: p }, persist: true, allowDead: true });
        },
      },
      skills: {
        [S1]: {
          kind: 'duration',
          mods: { aspd: num(b1.aspd) },
          onStart({ battle, unit: u }) {
            stateOf(u).seen.clear();   // "每个敌人首次踏上国度" counts once per cast
            battle.fx('buff', { x: u.x, y: u.y, id: u.id, kind: 'aspd' });
          },
        },
        [S2]: {
          kind: 'duration',
          mods: { atkPct: num(b2.atk) },
          ...(g2 ? { targeting: { rangeGrid: g2 } } : null),   // "攻击范围扩大" (the skill's own y-3)
          onStart({ battle, unit: u, skill }) {
            battle.fx('buff', { x: u.x, y: u.y, id: u.id, kind: 'atk' });
            if (skill.activations < 2) return;
            // 第二次及以后: +aspd2 and 持续时间无限 (the engine's infinite duration is a 'toggle': its timer never counts down)
            const aspd2 = num(b2.aspd2);
            if (aspd2) battle.addBuff(u, { key: S2_ASPD, mods: { aspd: aspd2 }, tags: ['skill'] });
            skill.kind = 'toggle';
            skill.timeLeft = Infinity;
          },
          onEnd({ battle, unit: u }) { battle.removeBuff(u, S2_ASPD); },
        },
        [S3]: {
          kind: 'duration',
          mods: { atkPct: num(b3.atk), aspd: num(b3.aspd) },
          // "攻击范围扩大" + "同时攻击“国度”上的所有敌人": the grid is the skill's own y-10 and allInRange makes the stalker
          // trait's "对攻击范围内所有敌人造成伤害" explicit (the 国度 IS her range, spread included)
          ...(g3 ? { targeting: { rangeGrid: g3, allInRange: true } } : { targeting: { allInRange: true } }),
          onStart({ battle, unit: u }) {
            const st = stateOf(u);
            st.spread.clear();
            st.lastSpread = -Infinity;
            battle.setExtraRange(u, null);
            // the zone is re-sent every pulse with the same key (the client moves it in place), so it can follow her
            battle.fx('zone', { x: u.x, y: u.y, radius: 2, dur: 1.2, id: u.id, skill: 'dminon:3', key: ZONE_FX + u.id });
          },
          onEnd({ battle, unit: u, reason }) {
            // she left the field: the 国度 stays for 此身为界 (the death hook clears it after the blast)
            if (reason === 'death') return;
            const st = stateOf(u);
            st.spread.clear();
            battle.setExtraRange(u, null);
          },
        },
      },
      talents: [
        { install(battle, unit) { // T1 实质坍缩 (+ AMB-X's move slow)
          const st = stateOf(unit);
          const aspdDown = -Math.abs(num(t0.aspd_down));   // the bb is signed (−15 / −20): a reduction either way
          const ratio = num(t0.dps_ratio);
          const sluggish = num(b1.sluggish);
          const slow = slowKey(unit);
          // a (re)deployment starts a fresh 国度 on her own range
          battle.on('deploy', (ctx) => {
            if (ctx.unit !== unit) return;
            st.spread.clear();
            st.seen.clear();
            st.lastSpread = -Infinity;
            battle.setExtraRange(unit, null);
          }, { owner: unit });
          battle.every(PULSE, () => {
            if (!up(unit)) return;
            rebuild(unit, st);
            const s1On = !!unit.skill && unit.skill.active && unit.skill.id === S1;
            // the 国度 is her range: while S3 runs, keep its disc on her (same key → the client moves it in place)
            if (unit.skill && unit.skill.active && unit.skill.id === S3 && battle.time - (st.zoneAt ?? -1) >= 0.5) {
              st.zoneAt = battle.time;
              battle.fx('zone', { x: unit.x, y: unit.y, radius: 2, dur: 1.2, id: unit.id, skill: 'dminon:3', key: ZONE_FX + unit.id });
            }
            // the enemy loop only does work when the ASPD debuff or S1's 停步 is on (the zone effect itself is drawn above)
            if (aspdDown || s1On) for (const e of battle.enemies) {
              if (!e.alive || !e.deployed || e.isFlying) continue;   // 地面敌人
              if (!inZone(st, e)) continue;
              if (aspdDown) {
                battle.applyStrongest(e, ZONE_ASPD, { duration: HOLD, value: aspdDown, mods: (v) => ({ aspd: v }), source: unit });
              }
              if (s1On && !st.seen.has(e.id)) {   // 停步: 每个敌人首次踏上国度时停顿 sluggish s
                st.seen.add(e.id);
                if (sluggish > 0) battle.applyStatus(e, 'sluggish', { duration: sluggish, source: unit });
              }
            }
            // AMB-X: every enemy of her current range (air too) moves ×(1 + move_speed)
            if (moveSlow < 0 && unit.rangeKeys) {
              for (const e of battle.enemiesInKeys(unit.rangeKeys, unit, ANY)) {
                battle.addBuff(e, { key: slow, duration: HOLD, refresh: 'extend', mods: { moveMul: Math.max(0, 1 + moveSlow) }, source: unit, tags: ['module'] });
              }
            }
          }, { owner: unit, immediate: true });
          // 每秒受到 dps_ratio × 攻击力 的法术伤害 — one timer per 国度, so several 国度 stack
          if (ratio > 0) {
            battle.every(DOT_IV, () => {
              if (!up(unit)) return;
              const amount = unit.s.atk * ratio;
              for (const e of battle.enemies) {
                if (!e.alive || !e.deployed || e.isFlying || !inZone(st, e)) continue;
                battle.dealDamage({ source: unit, target: e, amount, type: 'arts', tags: ['talent', 'dot', 'dminon:zone'] });
              }
            }, { owner: unit });
          }
        } },
        { install(battle, unit) { // T2 此身为界
          const scale = num(t1.atk_scale), stun = num(t1.stun);
          battle.on('death', (ctx) => {
            if (ctx.unit !== unit) return;
            const st = stateOf(unit);
            const atk = st.atk > 0 ? st.atk : unit.s.atk;
            const victims = [];
            for (const e of battle.enemies) if (e.alive && !e.isFlying && inZone(st, e)) victims.push(e);
            if (victims.length && scale > 0) {
              battle.fx('aoe', { x: unit.x, y: unit.y, radius: 1.5, id: unit.id, skill: 'dminon:boundary' });
              for (const e of victims) {
                if (!e.alive) continue;
                battle.dealDamage({ source: unit, target: e, amount: atk * scale, type: 'arts', attackType: 'BUFF', isSkill: true,
                  tags: ['talent', 'dminon:boundary'] });
                if (stun > 0 && e.alive) battle.applyStatus(e, 'stun', { duration: stun, source: unit });
              }
            }
            clearZone(battle, unit, st);   // 随后所有“国度”消失
          }, { owner: unit });
        } },
      ],
      install(battle, unit) {
        const st = stateOf(unit);
        // S2 受戮: "使“国度”上的敌人无法闪避物理和法术攻击" — the dodge roll of the injury stage runs after the hit stage, so a
        // phys / arts instance aimed at an enemy on the 国度 is made undodgeable there (dodgeMode 'ignore').
        if (picked === S2) {
          battle.on('hit', (ctx) => {
            const d = ctx.dmg, e = ctx.target;
            if (!d || d.cancel || !e || e.side !== 'enemy') return;
            if (d.type !== 'phys' && d.type !== 'arts') return;
            if (!up(unit) || !unit.skill || !unit.skill.active || unit.skill.id !== S2) return;
            if (!inZone(st, e)) return;
            if (d.dodgeMode !== 'ignore') d.dodgeMode = 'ignore';
          }, { owner: unit });
        }
        // S3 无人的国度: a ground enemy's attack on an ally on the 国度 spreads it and hurts the attacker
        if (picked === S3) {
          const hit = num(b3.hit_scale), cd = num(b3.spread_cd);
          // The 'attack' hook, not 'damaged': an attack that is dodged (or shielded to nothing) settles no damage event, yet
          // it is still an attack on the ally.
          battle.on('attack', (ctx) => {
            const src = ctx.attacker;
            if (!src || src.side !== 'enemy' || src.isFlying || ctx.isSkill) return;   // 地面敌人的（普通）攻击
            if (!up(unit) || !unit.skill || !unit.skill.active || unit.skill.id !== S3) return;
            const t = (ctx.targets || []).find((x) => x && x.side === 'ally' && x.kind !== 'device' && st.zone.has(x.tileR * COLS + x.tileC));
            if (!t) return;                                                    // 国度上的友方单位 (a tile rule: it stands there)
            if (battle.time - st.lastSpread < cd - 1e-9) return;               // 每 spread_cd 秒最多触发一次
            st.lastSpread = battle.time;
            let added = false;
            for (const [dr, dc] of PLUS) {
              const r = src.tileR + dr, c = src.tileC + dc;
              if (!battle.grid.inBounds(r, c)) continue;
              const k = r * COLS + c;
              if (st.zone.has(k) || st.spread.has(k)) continue;
              st.spread.add(k);
              added = true;
            }
            if (added) {
              battle.setExtraRange(unit, [...st.spread]);   // 同步扩大她的 rangeGrid
              battle.fx('zone', { x: src.x, y: src.y, radius: 1.5, dur: 1, id: unit.id, skill: 'dminon:3' });
            }
            if (hit > 0 && src.alive) {
              battle.dealDamage({ source: unit, target: src, amount: unit.s.atk * hit, type: 'phys', attackType: 'BUFF',
                isSkill: true, tags: ['skill', 'dminon:spread'] });
            }
          }, { owner: unit });
        }
      },
    };
  },
};
