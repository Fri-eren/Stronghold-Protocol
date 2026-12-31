// server/sim/content/kits/ops/ver-bison.js — 拜松 (char_325_bison) kit, 第三期 (V3_1) shop operator, tier 1 重装·铁卫
// (protector). Registered by charId through VERSION_KIT_FILES: the third-season build gives him chess_char_1_14_a
// (拜松, tier 1), which today's data uses for 格雷伊 — officialKitKey finds this file by charId.
//
// Sources: data/versions/act3autochess-v3_1/chess.json (skill / talent / module blackboards, Lv4 normal, Lv7 golden),
//   gamedata/official/excel/{character_table,skill_table}.json, PRTS https://prts.wiki/w/拜松 (天赋, 技能 备注, 模组).
//
// 特性 铁卫 "能够阻挡三个敌人": professions.js protector (blockCnt 3 from the data).
// 天赋 交叉掩护 "在场时自身防御力+45（E2 +70），自己身后的如果是【先锋】或【近卫】干员也能享受到相同效果" — the talent's
//   own range grid (data `talent.rangeGrid` = [[0,-1],[0,0]] in his facing-RIGHT frame, PRTS 能力生效范围 b-1) tells the
//   covered tiles: himself always, and the 【先锋】/【近卫】 ally standing there while he is on the field (PRTS's wording
//   is the class pair; the profession field of the ally is read). A flat DEF addition (`defFlat`, official 加算).
// 模组 PRO-X "一路以来" (elite, stage 1, hp +150 / def +60): trait "阻挡敌人时防御力+20%" — conditional, no engine rule
//   (traitMods.js only evaluates 「攻击范围内存在N名及以上敌人时攻击速度+X」 lines) ⇒ a DEF% buff while he blocks.
// S1 防御力强化·γ型: MANUAL 自动回复 40 s, DEF +45 % (Lv7 60 %).
// S2 深化阵线: MANUAL 自动回复 40 s, 技能范围 x-5. 停止攻击敌人 (disarm) + "防御力+80%，周围4格内的其余友方单位防御力+25%，
//   自身更容易受到敌人攻击" — `taunt` +1 (the engine's taunt level mod), and the four orthogonal neighbours hold the ally
//   DEF% while it runs (PRTS 技能范围 x-5 = his tile plus the 4 neighbours, so 「周围4格内的其余友方单位」 = those 4).
//   PRTS 备注 "※技能期间，自身丢失全部视野" is a client visual [ASSUMED: no combat effect].
import { num, skillBbOf, talentBb, talentGrid } from '../shared/tier1.js';
import { absoluteRangeKeys } from '../../../targeting.js';
import { COLS } from '../../../constants.js';

const S1 = 'skcom_def_up[3]';
const S2 = 'skchr_bison_2';
/* 技能范围 x-5: the operator's tile plus its four orthogonal neighbours (a symmetric cross) — the ally DEF% goes to
   those 4 tiles («周围4格内的其余友方单位»), matched by tile distance below. */
/** 「先锋 / 近卫」 — the classes the talent hands its DEF to. */
const GIFTED = new Set(['PIONEER', 'WARRIOR']);
/** The ally DEF% is re-applied 5×/s with a slightly longer hold, so leaving the cross ends it promptly. */
const ALLY_TICK = 0.2;
const ALLY_HOLD = 0.35;

export default {
  char_325_bison: (bb, chess, def) => {
    const b1 = skillBbOf(chess, S1);
    const b2 = skillBbOf(chess, S2);
    const t0 = talentBb(chess, 0);
    const selfDef = num(t0.def, def?.golden ? 70 : 45);            // 交叉掩护 flat DEF
    const moduleDef = num(chess?.trait?.bb?.def, 0);               // PRO-X "阻挡敌人时防御力+20%"
    const s2SelfDef = num(b2['bison_s_2[self].def'], def?.golden ? 0.8 : 0.65);
    const s2AllyDef = num(b2['bison_s_2[ally].def'], def?.golden ? 0.25 : 0.2);
    const s2Taunt = num(b2['bison_s_2[self].taunt_level'], 1);
    const s1 = { kind: 'duration', mods: { defPct: num(b1.def) } };
    const s2 = {
      kind: 'duration',
      mods: { defPct: s2SelfDef, ...(s2Taunt > 0 ? { taunt: s2Taunt } : null) },
      flags: { disarm: true },                                     // 停止攻击敌人
      onStart({ unit }) { unit.mem.bisonAllyAt = 0; },
      onTick({ battle, unit, dt }) {
        if (!unit.alive || !(s2AllyDef > 0)) return;
        unit.mem.bisonAllyAt = (unit.mem.bisonAllyAt ?? 0) + dt;
        if (unit.mem.bisonAllyAt < ALLY_TICK - 1e-9) return;
        unit.mem.bisonAllyAt = 0;
        for (const a of battle.allyUnits) {
          if (a === unit || !a.alive || a.hidden || a.kind === 'device') continue;
          if (Math.abs(a.tileR - unit.tileR) + Math.abs(a.tileC - unit.tileC) !== 1) continue;  // 周围4格
          if (!battle.allySelectable(a, unit)) continue;                                       // 孤立 units
          battle.addBuff(a, { key: 'bison:s2', duration: ALLY_HOLD, mods: { defPct: s2AllyDef }, source: unit, tags: ['skill'] });
        }
      },
    };
    return {
      // The chess's default skill is S2 深化阵线 (data isDefault); every selectable skill is authored (BRIEF).
      skill: s2,
      skills: { [S1]: s1, [S2]: s2 },
      install(battle, unit) {
        // 交叉掩护: his own flat DEF, and the 【先锋 / 近卫】 ally behind him (the talent's own grid).
        const grid = talentGrid(chess, 0);
        const self = unit.tileR * COLS + unit.tileC;
        const giftedKeys = new Set(grid ? absoluteRangeKeys(grid, unit.tileR, unit.tileC, unit.dir, 0) : [self]);
        giftedKeys.delete(self);
        if (selfDef > 0) battle.addBuff(unit, { key: 'bison:talent', mods: { defFlat: selfDef }, persist: true, allowDead: true, tags: ['talent'] });
        if (moduleDef > 0) {
          battle.on('tick', () => {
            const want = unit.alive && unit.deployed && unit.blocking.length > 0;
            const has = unit.findBuff('bison:module');
            if (want && !has) battle.addBuff(unit, { key: 'bison:module', mods: { defPct: moduleDef }, tags: ['talent'] });
            else if (!want && has) battle.removeBuff(unit, 'bison:module');
          }, { owner: unit });
          battle.on('battleStart', () => {}, { owner: unit });
        }
        if (!giftedKeys.size || !(selfDef > 0)) return;
        battle.every(ALLY_TICK, () => {
          if (!unit.alive || !unit.deployed) return;
          for (const a of battle.allyUnits) {
            if (a === unit || !a.alive || a.hidden || !giftedKeys.has(a.tileR * COLS + a.tileC)) continue;
            if (!GIFTED.has(String(a.def?.profession ?? '').toUpperCase())) continue;
            if (!battle.allySelectable(a, unit)) continue;
            battle.addBuff(a, { key: 'bison:talent:behind', duration: ALLY_HOLD, mods: { defFlat: selfDef }, source: unit, tags: ['talent'] });
          }
        }, { owner: unit, immediate: true });
      },
    };
  },
};