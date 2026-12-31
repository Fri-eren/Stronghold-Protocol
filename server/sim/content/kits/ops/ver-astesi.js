// server/sim/content/kits/ops/ver-astesi.js — 星极 (char_274_astesi), third-season (V3_1) charId kit.
// Sources: data/versions/act3autochess-v3_1/chess.json (normal Lv4 / elite Lv7) and PRTS 星极 (天体仪, 未卜星图, 星辉剑).
//
// 术战者 trait 攻击造成法术伤害: professions.js artsfghter (the built record already resolves dmgType arts).
// 天体仪 (T1): 每在场上停留 `interval` 20 s 攻击速度 +attack_speed (3 normal / 5 elite), 最多 max_stack_cnt 5 次 — a stack
// counter reset by each deployment (每在场上停留 reads the current stay).
// 星座守护 (S1, 30 s): ATK +atk, DEF +def.
// 星辉剑 (S2, 11 / 12 s): ATK +atk, DEF +def, 阻挡数 +block_cnt and 同时攻击阻挡的所有敌人 — the profile's hitAllBlocked
// takes up to the block count from its range, blocked enemies first (ai.js targetCount, the 强攻手 wording).
// Module AFT-Y 未卜星图 (elite, stage 1): 特性追加 自身阻挡的敌人受到 10 % 的法术脆弱 (ba.magicfragile) — an artsFragile
// status kept on the enemies it blocks — and the trait override's blackboard carries damage_scale 1.1, the module's damage
// boost the generic kit maps to dmgDealtMul [ASSUMED: the client trait bb is the only source; PRTS's module page prints the
// 法术脆弱 追加 only]. Stage 2/3's 天体仪 changes (+ASPD, +DEF %) are not on stage 1.

import { num, moduleOn, statBuff, talentBb, traitBb, up } from '../shared/tier1.js';
import { kitSkills, posDur } from '../shared/version.js';

const S1 = 'skchr_astesi_1';
const S2 = 'skchr_astesi_2';
/** 法术脆弱 of the AFT-Y module (自身阻挡的敌人受到10%的法术脆弱效果). */
const FRAGILE = 0.1;

function astesi(_bb, chess, def) {
  const t0 = talentBb(chess, 0);   // 天体仪: interval, attack_speed, max_stack_cnt
  const tb = traitBb(chess);       // AFT-Y: damage_scale 1.1 (elite module only)
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      kind: 'duration', duration: posDur(rec),
      mods: { atkPct: num(sbb.atk), defPct: num(sbb.def) },
    };
    if (id === S2) return {
      kind: 'duration', duration: posDur(rec),
      mods: { atkPct: num(sbb.atk), defPct: num(sbb.def), blockCnt: num(sbb.block_cnt) },
      attack: { hitAllBlocked: true },
    };
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    talents: [{
      install(battle, unit) {
        const add = num(t0.attack_speed), max = Math.max(1, Math.floor(num(t0.max_stack_cnt, 5))), iv = num(t0.interval, 20);
        if (!(add > 0) || !(iv > 0)) return;
        battle.on('deploy', (c) => {
          if (c.unit !== unit) return;
          const seq = unit.deploySeq;
          unit.mem.astesiStacks = 0;
          battle.every(iv, (b, sched) => {
            if (!up(unit) || unit.deploySeq !== seq || (unit.mem.astesiStacks ?? 0) >= max) { sched.cancel(); return; }
            unit.mem.astesiStacks = (unit.mem.astesiStacks ?? 0) + 1;
            battle.addBuff(unit, { key: 'talent:astesi', persist: true, allowDead: true, refresh: 'replace', tags: ['talent'], mods: { aspd: add * unit.mem.astesiStacks } });
            battle.fx('buff', { x: unit.x, y: unit.y, id: unit.id, kind: 'astesi:talent', n: unit.mem.astesiStacks });
          }, { owner: unit });
        }, { owner: unit });
      },
    }],
    install(battle, unit) {
      if (!moduleOn(chess)) return;
      const ds = num(tb.damage_scale, 1);
      if (ds !== 1) statBuff(battle, unit, 'trait:astesi:dmg', { dmgDealtMul: ds });
      // 自身阻挡的敌人受到 10 % 的法术脆弱 (refreshed while blocked: nothing lingers once it is released)
      battle.every(0.2, () => {
        if (!up(unit)) return;
        for (const e of unit.blocking) {
          if (!e.alive || e.side !== 'enemy' || e.blockedBy !== unit) continue;
          battle.applyStatus(e, 'artsFragile', { value: FRAGILE, duration: 0.4, source: unit });
        }
      }, { owner: unit, immediate: true });
    },
  };
}

export default { char_274_astesi: astesi };
