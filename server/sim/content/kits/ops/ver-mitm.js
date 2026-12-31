// server/sim/content/kits/ops/ver-mitm.js — 渡桥 (char_4147_mitm), the third season's (V3_1) 第一期 formula: a charId kit.
// Sources: data/versions/act3autochess-v3_1/chess.json (normal E1 Lv60 Lv4 / elite E2 Lv55 Lv7) and its tokens.json
// variant of token_10037_mitm_trshrb (樱桃三号); PRTS 渡桥 (废品战车 / 遥控解体 / 承压功率 备注).
//
// 战术家 "可以在攻击范围内选择一次战术点来召唤援军": the 援军 is 樱桃三号, the talent's token (tokens.json placeable,
// ownerRange). A placed board piece is the 援军; without one the talent summons it on a tactical point (tokens.js
// tacticalPoint). The trait's damage bonus (自身攻击援军阻挡的敌人时攻击力提升至150 % / 165 %) stays where it is —
// professions.js tactician dmgMul + profile.reinforceScale from the trait bb — never repeated here.
// 废品战车 (T1): 被击败后 17 s (elite 15 s) 自动刷新 — the token variant's talent bb interval — and on every exit
// (killed, manual withdrawal, or a skill's self-destruct) a 残骸 is left on each free orthogonal neighbour. PRTS 备注: the
// 残骸 is the 樱桃三号 in wreck form — 无法攻击, 阻挡 1, 攻击/防御 −100 %, 生命 −50 % (worth their own token pieces).
// S1 遥控解体 (instant): +cost DP; with the 小车 standing it takes 320 % (355 % elite) × ATK physical on the four tiles
// around it — source 渡桥, the trait's reinforce bonus applied to the enemies the 小车 blocks (PRTS 备注 "该伤害的来源为
// 渡桥，可受特性加成；残骸后于伤害出现") — and then the 小车 self-destructs (a manual withdrawal ⇒ wrecks follow the burst).
// Without a standing 小车: DP only (PRTS 备注).
// S2 承压功率 (15 s): ATK +atk, 12 DP over the duration (mitm_s_2[cost].interval 1.25 × cost 1, display 12) while the
// 小车 in the field stops attacking (disarm), gains block_cnt_display +1 block and mitm_s_2[to_token].def DEF; its end
// destroys the 小车 (PRTS 备注: no wrecks for that destruction, unlike 遥控解体's self-destruct). No 小车 ⇒ DP and his own
// ATK only; a 残骸 is never affected (PRTS 备注).
// Module TAC-Y 内敛锋芒 (elite, stage 1): trait override "援军阻挡的敌人更容易受到我方的攻击" — enemies the 援军 blocks carry
// enemy-side 嘲讽等级 +1 while blocked [ASSUMED 1: the trait text names no number; the TAC-Y token talents give taunt_level 1].

import { num, moduleOn, traitBb, up, summonTileFree } from '../shared/tier1.js';
import { beginDp, endDp, kitSkills, tickDp } from '../shared/version.js';
import { tacticalPoint } from '../../tokens.js';
import { absoluteRangeKeys } from '../../../targeting.js';

const TOKEN = 'token_10037_mitm_trshrb';
/** 周围四格: the four orthogonal neighbours (the token's own tile excluded). */
const PLUS4 = Object.freeze([[1, 0], [0, -1], [0, 1], [-1, 0]]);
/** The 残骸 kit: a wreck is a non-character piece — it never attacks and never leaves wrecks of its own. */
const WRECK_KIT = Object.freeze({
  skill: null,
  trait: Object.freeze({ noAttack: true }),
  install(_battle, t) { t.mem.mitmWreck = true; },
});
/** The 小车 kit of a token this kit spawns itself (a placed board piece keeps the generic kit and is marked by hand). */
const CAR_KIT = Object.freeze({
  skill: null,
  install(battle, t) {
    const bb = (t.def?.talents || [])[0]?.bb ?? {};
    const block = Math.max(1, Math.floor(num(bb.block_cnt, 1)));
    if (!t.findBuff('mitm:block')) battle.addBuff(t, { key: 'mitm:block', mods: { blockCnt: block }, persist: true, allowDead: true });
  },
});

function mitm(_bb, chess, def) {
  const trait = traitBb(chess);
  const reinforceScale = num(trait.atk_scale, 1.5);
  const carOf = (u) => {
    const r = u.trait?.reinforcement;
    return r && r.alive && r.defId === TOKEN && !r.mem?.mitmWreck ? r : null;
  };
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === 'skchr_mitm_1') return {
      kind: 'instant',
      onStart({ battle, unit }) {
        battle.addDp(unit.ownerId, num(sbb.cost, 6));
        battle.fx('dp', { x: unit.x, y: unit.y, n: num(sbb.cost, 6), id: unit.id });
        const car = carOf(unit);
        if (!car) return; // 未部署樱桃三号: DP only (PRTS 备注)
        const scale = num(sbb.aoe_damage_scale, 3.2);
        const keys = absoluteRangeKeys(PLUS4, car.tileR, car.tileC, car.dir, 0);
        const hit = battle.enemiesInKeys(keys, unit, { canHitFly: true });
        battle.fx('aoe', { x: car.x, y: car.y, radius: 1, id: unit.id, skill: 'mitm_s1' });
        for (const e of hit) {
          if (!e.alive) continue;
          const mul = e.blockedBy === car ? reinforceScale : 1;
          battle.dealDamage({ source: unit, target: e, amount: unit.s.atk * scale * mul, type: 'phys', isSkill: true, tags: ['mitm:s1'] });
        }
        // 自毁 = 手动撤离 the 小车: the wrecks follow the damage (PRTS 备注)
        battle.retreat(car, { reason: 'retreat', permanent: true });
      },
    };
    if (id === 'skchr_mitm_2') return {
      kind: 'duration', duration: rec?.duration,
      mods: { atkPct: num(sbb.atk) },
      onStart({ battle, unit, skill: sk }) {
        beginDp(unit, 'mitmDp', num(sbb['mitm_s_2[cost].interval'], 1.25), num(sbb['mitm_s_2[cost].display'], 12), num(sbb['mitm_s_2[cost].cost'], 1));
        const car = carOf(unit);
        if (!car) return;
        battle.addBuff(car, {
          key: 'mitm:s2', source: unit, duration: sk.timeLeft, refresh: 'replace', visible: true,
          mods: { blockCnt: num(sbb.block_cnt_display, 1), defPct: num(sbb['mitm_s_2[to_token].def'], 0.95) },
          flags: { disarm: true },
        });
      },
      onTick({ battle, unit, dt }) { tickDp(battle, unit, 'mitmDp', dt); },
      onEnd({ battle, unit, reason }) {
        endDp(battle, unit, 'mitmDp', reason);
        const car = carOf(unit);
        if (!car) return;
        car.mem.mitmNoWreck = true; // 销毁自身, not 手动撤离: no wrecks (PRTS 承压功率 备注)
        battle.retreat(car, { reason: 'retreat', permanent: true });
      },
    };
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    trait: {
      install(battle, unit) {
        const interval = Math.max(1, num((battle.tokenDef(TOKEN, unit)?.talents || [])[0]?.bb?.interval, def?.golden ? 15 : 17));
        /** Bring the 小车 onto the field: the placed board piece first, else a summon on a tactical point. */
        const ensureCar = () => {
          if (!up(unit)) return;
          const pieces = battle.allyUnits.filter((t) => t.kind === 'token' && t.defId === TOKEN && t.ownerUnit === unit && !t.mem?.mitmWreck);
          // the player's board piece deploys right after its owner: while it waits, it is the 援军 to be — no summon
          const placed = pieces.find((t) => t.uid != null);
          if (placed && !placed.alive && (placed.deploySeq ?? 0) === 0) return;
          const live = pieces.find((t) => t.alive);
          if (live) {
            unit.trait.reinforcement = live;
            if (!live.findBuff('mitm:block')) {
              const block = Math.max(1, Math.floor(num((live.def?.talents || [])[0]?.bb?.block_cnt, 1)));
              battle.addBuff(live, { key: 'mitm:block', mods: { blockCnt: block }, persist: true, allowDead: true });
            }
            return;
          }
          // (a killed 小车 is never redeployed here: the talent's refresh interval brings a fresh one, officially "被击败后
          //  17 / 15 s 自动刷新")
          const tile = tacticalPoint(battle, unit);
          if (!tile) return;
          const car = battle.spawnToken(unit, TOKEN, tile[0], tile[1], { kit: CAR_KIT });
          if (car) unit.trait.reinforcement = car;
        };
        /** 残骸 on each free orthogonal neighbour of the 小车 that left. */
        const spawnWrecks = (car) => {
          const tal = (battle.tokenDef(TOKEN, unit)?.talents || [])[0]?.bb ?? {};
          const hpMul = 1 + num(tal['trshrb_t_1[trash_born].max_hp'], -0.5);
          const block = Math.max(1, Math.floor(num(tal['trshrb_t_1[trash_born].block_cnt'], 1)));
          const maxHp = Math.max(1, car.s.maxHp * hpMul);
          for (const [dr, dc] of PLUS4) {
            const r = car.tileR + dr, c = car.tileC + dc;
            if (!summonTileFree(battle, r, c)) continue;
            const w = battle.spawnToken(unit, TOKEN, r, c, {
              stats: { maxHp, atk: 0, def: 0, blockCnt: block }, hp: maxHp, kit: WRECK_KIT,
            });
            if (w) battle.fx('summon', { x: w.x, y: w.y, id: unit.id, token: TOKEN, wreck: true });
          }
        };
        battle.on('deploy', (c) => {
          const u = c.unit;
          if (u === unit) { ensureCar(); battle.after(0, ensureCar, { owner: unit }); return; }
          // a placed 樱桃三号 piece taking the field is the 援军 (never a reason to summon another)
          if (u && u.kind === 'token' && u.defId === TOKEN && u.ownerUnit === unit && u.alive && !u.mem?.mitmWreck) unit.trait.reinforcement = u;
        }, { owner: unit, priority: 50 });
        battle.on('death', (c) => {
          const t = c.unit;
          if (!t || t.kind !== 'token' || t.defId !== TOKEN || t.ownerUnit !== unit || t.mem?.mitmWreck) return;
          if (unit.trait.reinforcement === t) unit.trait.reinforcement = null;
          if (!t.mem.mitmNoWreck) spawnWrecks(t);
          if (c.reason !== 'killed') return; // 手动撤离 leaves the piece to the player; only a knock-out refreshes
          const dep = unit.deploySeq;
          battle.after(interval, () => {
            if (!up(unit) || unit.deploySeq !== dep) return;
            ensureCar();
          }, { owner: unit });
        }, { owner: unit });
        // TAC-Y 内敛锋芒: 援军阻挡的敌人更容易受到我方的攻击 — enemy-side taunt while the 小车 blocks them
        if (moduleOn(chess)) {
          battle.every(0.1, () => {
            const car = carOf(unit);
            if (!car) return;
            for (const e of car.blocking) {
              if (!e.alive || e.side !== 'enemy' || e.blockedBy !== car) continue;
              battle.addBuff(e, { key: 'mitm:mark', duration: 0.25, refresh: 'extend', mods: { taunt: 1 }, source: car, visible: true });
            }
          }, { owner: unit, immediate: true });
        }
      },
    },
  };
}

export default { char_4147_mitm: mitm };
