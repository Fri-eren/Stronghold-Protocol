// server/sim/content/kits/ops/ver-robrta.js — 罗比菈塔 (char_484_robrta), 第三期 (act3autochess@V3_1) 商店干员.
// Registered by charId (VERSION_KIT_FILES): the third-season build fields her as chess_char_3_19_a, an id the default data
// gives 伺夜, so content/index.js officialKitKey finds this file by the record's charId (docs/SIM.md §7.2).
//
// Sources: the V3_1 build (skill_table / character_table / tokens.json appliers) and PRTS 罗比菈塔 + PRTS 全自动造型仪.
//  * 特性 工匠 "能够阻挡两个敌人，使用<支援装置>协助作战": professions.js craftsman (melee physical, 1-1, block 2, ground only).
//  * 天赋 造型仪调试: 携带3个造型仪 (talent bb cnt 3; the elite CRA-X module's 持有上限+1 lives in trait.bb.cnt and in the
//    token variant's deployLimit/deckStack/cost). Each placed 造型仪 (token_10018_robrta_mach, data `placeable` — the
//    match hands the pieces out in prep) gives one melee-position ally DEF +def (the token talent's bb, 25 s, 防御加成不叠加:
//    one buff key per device) and 2 护盾 layers (the text's "2层护盾"; no blackboard key carries the layer count —
//    [ASSUMED] 2 on every form). PRTS 全自动造型仪: 不会受到攻击 ⇒ 无敌 + 禁疗 (untargetable / invulnerable / noHeal).
//    [ASSUMED] a piece occupies its tile in this sim, so the talent's 作用格 is read as the device's own 1-1 grid (its tile
//    and the tile it faces) and only its first melee-position ally is buffed ("一名"). PRTS 备注 "总次数可分别作用于先后
//    部署于其作用格的多个单位": the shield is granted once per unit per device.
//  * S1 叙拉古式上妆 (MANUAL, 30 s): ATK +atk, DEF +def (Lv4 22 %/22 %, Lv7 35 %/35 %).
//  * S2 全自动造型仪 (MANUAL, 25 s): 停止攻击 (attack.noAttack), 阻挡数 +block_cnt, DEF +def (35 % / 50 %), and one 造型仪 at
//    its end. PRTS 备注 "技能期间，自身丢失全部视野": the mode has no vision layer and she stops attacking anyway —
//    [ASSUMED] no further effect. The piece gained mid-battle cannot be placed (prep handles pieces): [ASSUMED] counted only.
import { num, talentBb, traitBb, up } from '../shared/tier1.js';
import { kitSkills, chargeKind } from '../shared/version.js';
import { absoluteRangeKeys } from '../../../targeting.js';
import { COLS } from '../../../constants.js';

const TOKEN = 'token_10018_robrta_mach';
const S1 = 'skchr_robrta_1';
const S2 = 'skchr_robrta_2';
/** The 造型仪's own grid (data rangeGrid). */
const DEVICE_GRID = Object.freeze([[0, 0], [0, 1]]);
/** PRTS 全自动造型仪 精英2 "获得2层护盾" — no blackboard key carries the count. */
const SHIELD_LAYERS = 2;

/** The token talent's blackboard ({ def, duration }). */
const deviceTalentBb = (def) => (def?.talents ?? []).find((t) => t && t.bb && t.bb.def != null)?.bb ?? {};

/** A 造型仪 piece's kit: no attack, untargetable/invulnerable, and its talent aura on the melee ally of its grid. */
function deviceKit(dev) {
  const tb = deviceTalentBb(dev.def);
  const defPct = num(tb.def, 0.33);
  const duration = num(tb.duration, 25);
  const keys = new Set(absoluteRangeKeys(DEVICE_GRID, dev.tileR, dev.tileC, dev.dir, 0));
  const defKey = `robrta:def:${dev.id}`;
  const shieldKey = `robrta:shield:${dev.id}`;
  return {
    skill: null,
    trait: { noAttack: true, canHitFly: true },
    talents: [],
    install(battle) {
      // 特性 不会受到攻击 (PRTS 备注: 持有禁疗、无敌)
      battle.addBuff(dev, { key: 'robrta:device', flags: { untargetable: true, invulnerable: true, noHeal: true, noDisplace: true }, persist: true, allowDead: true });
      battle.every(0.25, () => {
        if (!up(dev)) return;
        const target = battle.allyUnits
          .filter((a) => a.alive && a.deployed && a.kind !== 'device' && !a.hidden
            && a.def?.position === 'MELEE' && keys.has(a.tileR * COLS + a.tileC))
          .sort((a, b) => a.deploySeq - b.deploySeq)[0];
        if (!target) return;
        battle.addBuff(target, { key: defKey, duration: 0.4, mods: { defPct }, source: dev, tags: ['device'] });
        if (!target.findBuff(shieldKey)) {
          battle.addBuff(target, { key: shieldKey, shieldHits: SHIELD_LAYERS, duration, visible: true, source: dev, tags: ['device'] });
        }
      }, { owner: dev, immediate: true });
    },
  };
}

export default {
  char_484_robrta: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
      if (id === S1) return { kind: 'duration', mods: { atkPct: num(sbb.atk), defPct: num(sbb.def) } };
      if (id === S2) {
        return {
          kind: 'duration',
          mods: { defPct: num(sbb.def), blockCnt: num(sbb.block_cnt) },
          attack: { noAttack: true },
          onEnd({ unit }) {
            // 技能结束时获得一个造型仪
            unit.mem.robrtaStock = num(unit.mem.robrtaStock) + num(sbb['robrta_s_2[recharge].cnt'], 1);
          },
        };
      }
      return { kind: chargeKind(rec) };
    });
    return {
      skills,
      skill,
      install(battle, unit) {
        // 工匠: the placed pieces run the device kit (they deploy with the board; the board is built before install())
        for (const t of battle.allyUnits) {
          if (t.kind !== 'token' || t.defId !== TOKEN || t.ownerUnit !== unit) continue;
          if (t.kit) battle.offOwner(t);
          battle._setupUnit(t, deviceKit(t));
        }
        // 造型仪调试: 携带 cnt (+ the CRA-X module's +1) — [ASSUMED] only tracked: the mode places pieces in prep
        unit.mem.robrtaCap = num(t0.cnt, 3) + num(traitBb(chess).cnt, 0);
        unit.mem.robrtaStock = num(t0.cnt, 3);
      },
    };
  },
};
