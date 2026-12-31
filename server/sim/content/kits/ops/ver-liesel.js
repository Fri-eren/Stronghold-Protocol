// server/sim/content/kits/ops/ver-liesel.js — 复奏 (char_4031_liesel), 第三期 (act3autochess@V3_1) charId kit.
//
// 扩散术师 (splashcaster): the profession splash (1.1 tiles around the struck target) is the branch's. Normal form Lv4,
// elite `_b` = E2 Lv7 with module SPC-Y "暮约" stage 1 (its line "部署费用减少" is a deployment cost, not a battle stat).
// Sources: the third-season build (data/versions/act3autochess-v3_1/chess.json — the skill blackboards at the chess's
// level, the talent, the trait) and PRTS 复奏 (skill texts with the 修正 of S2 — it is a 3-hit volley, not one attack on
// three targets — and the 备注 of S1 / S2, which name the radii and the landing times).
//   * 特性 "攻击造成群体法术伤害": the splashcaster shape; the record's `dmgType` is 'phys' in this version's data (a
//     build gap of the third-season shop operators — tools/attack-classification.mjs makes every CASTER arts), so the kit
//     restores the official typing.
//   * 天赋 执棒素养 (talent bb `damage_scale` 1.15 / 1.25, `min_target_cnt` 3): an attack whose splash area around its
//     target holds at least N enemies deals ×damage_scale on every instance of that attack (an ATK scale: before DEF —
//     counted once per attack, `dmg.attackId`).
//   * S1 合奏起拍 (AUTO, charges — 1 charge normal, 2 elite via the data's maxChargeTime): the next attack's splash radius
//     is 1.7 (PRTS 备注 "※溅射半径1.7", the branch's 1.1 otherwise) and it deals `atk_scale` × ATK of arts damage.
//   * S2 直到终曲 (MANUAL instant): "溅射范围扩大并进行一次3连击（每击选择不同的目标）" — three volleys, each at its own
//     target, landing 1.2 / 1.6 / 2.0 s after the cast with a 1.7 splash radius (PRTS 备注), `atk_scale` × ATK arts and
//     no cached ATK; every enemy hit then burns for `[dot].atk_scale` × the ATK cached at the cast, once a second for
//     `[dot].duration` s, as 无来源 arts DoT ("无来源法术持续伤害", PRTS 备注).
//     [ASSUMED] a volley whose locked target died before landing keeps the position the target had at the cast.
import { num, talentBb } from '../shared/tier1.js';
import { enemiesInGrid } from '../shared/tier1.js';
import { hasHp } from '../../../attack.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skchr_liesel_1';
const S2 = 'skchr_liesel_2';
/** PRTS S1 备注 "※溅射半径1.7" and S2 备注 "三次弹道溅射半径均为1.7" (the 扩散术师 splash is 1.1). */
const SPLASH = 1.7;
/** S2 备注: the three trajectories land 1.2 / 1.6 / 2.0 s after the cast. */
const LANDINGS = [1.2, 1.6, 2.0];
const DOT_KEY = 'liesel:s2:dot';

function liesel(_bb, chess, def) {
  const t0 = talentBb(chess, 0);
  const want = Math.max(1, Math.floor(num(t0.min_target_cnt, 3)));
  const talentScale = num(t0.damage_scale, 1);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      kind: 'charges',                       // the data's maxChargeTime (1 normal / 2 elite)
      attack: { atkScale: num(sbb.atk_scale, 1.5), splashRadius: SPLASH },
    };
    if (id === S2) return {
      kind: 'instant',
      onStart({ battle, unit }) {
        const scale = num(sbb.atk_scale, 1.3);
        const dotScale = num(sbb['liesel_s_2[dot].atk_scale'], 0.15);
        const dotDur = num(sbb['liesel_s_2[dot].duration'], 6);
        const dotAtk = unit.s.atk;            // 备注: the DoT inherits the ATK cached at launch
        const marks = enemiesInGrid(battle, unit, null, { n: Math.max(1, Math.floor(num(sbb.max_target_cnt, 3))) })
          .map((e) => ({ id: e.id, x: e.x, y: e.y }));
        if (!marks.length) return;
        const burn = (e) => {
          if (!e.alive || !hasHp(e)) return;
          battle.addBuff(e, {
            key: DOT_KEY, duration: dotDur, interval: 1, source: unit, refresh: 'replace',
            onTick: ({ battle: b, unit: victim }) => {
              if (!victim.alive || !hasHp(victim)) return;
              b.dealDamage({ source: null, credit: unit, target: victim, amount: dotAtk * dotScale, type: 'arts',
                canDodge: false, tags: ['dot', 'liesel:s2'] });
            },
          });
        };
        // A volley is in flight once cast: it lands even if she leaves the field meanwhile [ASSUMED].
        marks.forEach((mark, i) => {
          battle.after(LANDINGS[i] ?? LANDINGS[LANDINGS.length - 1], () => {
            const tgt = battle.units.find((u) => u.id === mark.id && u.alive) ?? null;
            const x = tgt ? tgt.x : mark.x, y = tgt ? tgt.y : mark.y;
            battle.fx('aoe', { x, y, radius: SPLASH, id: unit.id, skill: S2 });
            const done = new Set();
            if (tgt && tgt.alive) {
              done.add(tgt.id);
              battle.dealDamage({ source: unit, target: tgt, amount: unit.s.atk * scale, type: 'arts', isSkill: true, tags: ['skill', 'liesel:s2'] });
              burn(tgt);
            }
            for (const e of battle.foesInRadius(x, y, SPLASH, true)) {
              if (done.has(e.id) || !e.alive) continue;
              battle.dealDamage({ source: unit, target: e, amount: unit.s.atk * scale, type: 'arts', isSplash: true, isSkill: true, tags: ['skill', 'liesel:s2'] });
              burn(e);
            }
          });
        });
      },
    };
    return { kind: 'instant' };
  });
  return {
    trait: { dmgType: 'arts' },  // official 特性; see the header on the record's 'phys'
    skills, skill,
    install(battle, unit) {
      // 执棒素养: one count per attack (its splash area around the struck target) — ×damage_scale on every instance
      if (!(talentScale > 1)) return;
      battle.on('hit', (c) => {
        const d = c.dmg;
        if (c.source !== unit || !d || !d.isAttack || !c.target || c.target.side !== 'enemy') return;
        const m = unit.mem;
        const id = d.attackId ?? 0;
        if (m.lieselTalentId !== id) {
          m.lieselTalentId = id;
          const radius = (unit.skill && unit.skill.active && unit.skill.spec?.attack?.splashRadius) || unit.profile.splashRadius || 1.1;
          m.lieselTalentMul = battle.foesInRadius(c.target.x, c.target.y, radius, true).length >= want ? talentScale : 1;
        }
        const mul = m.lieselTalentMul;
        if (mul && mul !== 1) d.amount *= mul;
      }, { owner: unit, priority: 5 });
    },
  };
}

export default { char_4031_liesel: liesel };
