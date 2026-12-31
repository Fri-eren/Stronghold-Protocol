// 截云 (char_4078_bdhkgt) — original V3_1_1 web skills.
import { enemiesInGrid, num } from '../shared/tier1.js';
import { kitSkills } from '../shared/version.js';

function bdhkgt(_bb, chess, def) {
  return kitSkills(chess, def, (id, _rec, bb) => {
    if (id === 'skchr_bdhkgt_1') return {
      kind: 'instant',
      onStart({ battle, unit }) {
        const enemies = enemiesInGrid(battle, unit, null, { canHitFly: def.canHitFly });
        const target = enemies.reduce((lowest, enemy) => !lowest || enemy.hp < lowest.hp ? enemy : lowest, null);
        if (target) battle.dealDamage({ source: unit, target, amount: unit.s.atk * num(bb.shot_ratio),
          type: 'phys', attackType: 'ADDITION', tags: ['skill', 'skill:bdhkgt:aimed'] });
      },
    };
    if (id === 'skchr_bdhkgt_2') return {
      kind: 'instant',
      onStart({ battle, unit }) {
        const targets = enemiesInGrid(battle, unit, null, { n: num(bb.suppress_targets), canHitFly: def.canHitFly });
        for (const target of targets) battle.addBuff(target, {
          key: 'skill:bdhkgt:suppress', duration: num(bb.suppress_time),
          mods: { aspd: -num(bb.suppress_aspd) }, source: unit, tags: ['skill'],
        });
      },
    };
    return null;
  });
}

export default { char_4078_bdhkgt: bdhkgt };
