// server/sim/content/kits/ops/ver-alga.js — 奥尔佳 (char_4245_alga), 第三期 (act3autochess@V3_1) 商店干员; by charId.
//
// Sources: the V3_1 build (skill_table / character_table / the INS-X module row) and PRTS 奥尔佳.
//  * 特性 教官: professions.js instructor — ×atk_scale against an enemy it does not block (trait.bb.atk_scale 1.2, the
//    INS-X module raises it to 1.3; the data's trait.bb carries the loadout's value). Nothing to do here.
//  * 天赋 先声夺人: every operator within the talent's grid (data rangeGrid = the 8 neighbours and her own tile — PRTS
//    备注 "实际为光环效果（可对空，包含本格）") gets ATK +atk; while an 精英/领袖 enemy is inside her ATTACK range
//    (PRTS: flying units count, 无视无法选择) the aura is atk + check_enemy instead. The two values add
//    (E2 潜能5: +5 % base, +7 % extra ⇒ +12 %). Two 奥尔佳 auras stay independent (one key per unit).
//    "自身优先攻击攻击力最高的精英及领袖敌人": trait.priority 'elite' — [ASSUMED] the engine's named priority puts an
//    ELITE / BOSS / leader enemy first but has no "highest ATK among them" tiebreak.
//  * S1 交叉施压 (AUTO, 攻击回复, instant): the next attack becomes two hits at atk_scale × ATK (125 % Lv4 / 145 % Lv7).
//  * S2 只为我的答案 (MANUAL, 15 s): ATK +atk (40 % / 50 %), 攻击范围扩大 to the skill's own grid (3-2), 天赋效果提升至
//    talent_scale × (1.4 / 1.7), and every attack gives its target 停顿 (sluggish) and 嘲讽等级 +taunt_level for
//    attack@debuff_duration s. PRTS 备注: the effect clears from every OTHER enemy when it is applied again (one target
//    holds it), and a repeated application refreshes it only (status + one buff key).
import { num, talentBb, talentGrid, up, installAura } from '../shared/tier1.js';
import { kitSkills, chargeKind } from '../shared/version.js';
import { bodyInRange } from '../../../body.js';
import { absoluteRangeKeys } from '../../../targeting.js';
import { COLS } from '../../../constants.js';

const S1 = 'skchr_alga_1';
const S2 = 'skchr_alga_2';
/** PRTS 先声夺人 备注: the 8 neighbours and her own tile (the data carries the same grid). */
const X4 = Object.freeze([[1, -1], [1, 0], [1, 1], [0, -1], [0, 0], [0, 1], [-1, -1], [-1, 0], [-1, 1]]);
const isElite = (e) => !!e && (e.isBoss === true || e.def?.rank === 'ELITE' || e.def?.rank === 'BOSS');

export default {
  char_4245_alga: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const baseAtk = num(t0['alga[atk_up].atk'], 0.05);
    const extraAtk = num(t0['alga[check_enemy].atk'], 0.07);
    const grid = talentGrid(chess, 0) ?? X4;
    const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
      if (id === S1) return { kind: chargeKind(rec), attack: { atkScale: num(sbb.atk_scale, 1.25), hits: 2 } };
      if (id === S2) {
        const g = Array.isArray(rec?.rangeGrid) && rec.rangeGrid.length ? rec.rangeGrid.map((p) => [p[0], p[1]]) : null;
        return {
          kind: 'duration',
          mods: { atkPct: num(sbb.atk) },
          targeting: g ? { rangeGrid: g } : undefined,
          attack: {
            onHit({ battle, unit, target }) {
              if (!target || !target.alive) return;
              const dur = num(sbb['attack@debuff_duration'], 2);
              if (!(dur > 0)) return;
              const key = `alga:s2:${unit.id}`;
              // 每次技能效果施加成功时，强制结束其他敌人身上来源于此奥尔佳的效果
              for (const e of unit.mem.algaS2 ?? []) if (e !== target && e.findBuff?.(key)) battle.removeBuff(e, key);
              unit.mem.algaS2 = [target];
              battle.applyStatus(target, 'sluggish', { duration: dur, source: unit });
              battle.addBuff(target, { key, duration: dur, mods: { taunt: num(sbb['attack@taunt_level'], 1) }, source: unit, visible: true });
            },
          },
        };
      }
      return { kind: chargeKind(rec) };
    });
    return {
      skills,
      skill,
      // 先声夺人
      trait: { priority: 'elite' },
      install(battle, unit) {
        const talentScale = () => (up(unit) && unit.skill?.active && unit.skill.id === S2
          ? num((chess?.skills ?? []).find((s) => s?.skillId === S2)?.bb?.talent_scale, 1) : 1);
        // PRTS 备注: every 0.1 s, flying units included and 无视无法选择 — the raw enemy list, not the selectable one
        const eliteInRange = () => battle.enemies.some((e) => e.alive && isElite(e) && bodyInRange(e, unit.rangeKeySet));
        const buffed = () => (up(unit) ? (baseAtk + (eliteInRange() ? extraAtk : 0)) * talentScale() : 0);
        // the talent's range, rebuilt only when the unit moves or turns
        let gkey = '';
        let gset = null;
        const gridAt = () => {
          const k = `${unit.tileR},${unit.tileC},${unit.dir}`;
          if (k !== gkey) { gkey = k; gset = new Set(absoluteRangeKeys(grid, unit.tileR, unit.tileC, unit.dir, 0)); }
          return gset;
        };
        // the aura refreshes every 0.1 s (PRTS: 每隔0.1秒检测一次) — its value follows the elite enemy condition
        installAura(battle, unit, {
          key: `alga:aura:${unit.id}`,
          interval: 0.1,
          select: (a) => a.kind === 'op' && up(a) && gridAt().has(a.tileR * COLS + a.tileC),
          value: baseAtk,
          mods: () => ({ atkPct: buffed() }),
        });
      },
    };
  },
};
