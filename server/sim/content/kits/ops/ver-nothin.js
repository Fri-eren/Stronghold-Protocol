// server/sim/content/kits/ops/ver-nothin.js — 乌有 (char_455_nothin), 第三期 (act3autochess@V3_1) 商店干员; by charId.
//
// Sources: the V3_1 build (skill_table / character_table / the MER-X module row) and PRTS 乌有 (S2's 备注: the three random
// effects are drawn without replacement per deployment, reset on redeploy).
//  * 特性 行商 (merchant): the −cost DP drain every interval s is professions.js installMerchant (trait.bb interval / cost;
//    the MER-X module makes it −2). Nothing to do here.
//  * 天赋 出其不意: after delay s without an attack, the next attack deals atk_scale × ATK and stuns its target stun s
//    (bb delay 4 / atk_scale 1.55 / stun 4). [ASSUMED] the first attack after a deployment always qualifies (nothing has
//    attacked yet); the 4 s window is counted from the previous attack.
//  * S1 知难而退 (AUTO, 5 s): while 生命低于 max_hp_ratio the operator stops attacking (disarm), blocks nobody, is less
//    likely to be attacked (taunt_level −1) and regenerates hp_recovery_per_sec_by_max_hp_ratio of its max HP per second
//    (a 生命回复速度 — hpRegenRatio, no heal: checklist 11). Passive: 携带此技能时阻挡数+block_cnt.
//  * S2 阴晴圆缺 (MANUAL, 持续时间无限 ⇒ toggle): ATK +atk, plus one of three effects, drawn without replacement
//    (PRTS 备注: the first cast of a deployment picks one of three, later casts pick among the rest):
//      a) every attack gives the target ASPD attack_speed (negative) for duration s, 不叠加 (refresh);
//      b) ASPD +attack_speed;
//      c) 物理闪避 +prob and 阻挡数+block_cnt.
import { num, talentBb, up, isMainHit, onHitBy, toggleBuff, skillBbOf } from '../shared/tier1.js';
import { kitSkills, chargeKind } from '../shared/version.js';

const S1 = 'skchr_nothin_1';
const S2 = 'skchr_nothin_2';

export default {
  char_455_nothin: (bb, chess, def) => {
    const t0 = talentBb(chess, 0);
    const s1 = skillBbOf(chess, S1);
    const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
      if (id === S1) {
        // the effects hold only while the HP condition does: a tick toggle in install() below (a static spec mod would
        // keep them for the whole 5 s, whatever her HP)
        return { kind: 'duration' };
      }
      if (id === S2) {
        return {
          kind: 'toggle',
          mods: { atkPct: num(sbb.atk) },
          onStart({ battle, unit }) {
            let left = unit.mem.nothinLeft;
            if (!Array.isArray(left) || !left.length) left = unit.mem.nothinLeft = [0, 1, 2];
            const pick = battle.rng.pick(left);
            left.splice(left.indexOf(pick), 1);
            unit.mem.nothinEffect = pick;
            battle.removeBuff(unit, 'nothin:s2');
            if (pick === 1) {
              battle.addBuff(unit, { key: 'nothin:s2', mods: { aspd: num(sbb.attack_speed) }, persist: true, allowDead: true, source: unit });
            } else if (pick === 2) {
              battle.addBuff(unit, { key: 'nothin:s2', mods: { dodgePhys: num(sbb.prob), blockCnt: num(sbb.block_cnt) }, persist: true, allowDead: true, source: unit });
            }
          },
          onEnd({ battle, unit }) {
            battle.removeBuff(unit, 'nothin:s2');
            unit.mem.nothinEffect = null;
          },
        };
      }
      return { kind: chargeKind(rec) };
    });
    return {
      skills,
      skill,
      install(battle, unit) {
        // 出其不意 — the proc flag is decided at the attack's start, applied to its main hit
        const delay = num(t0.delay, 4);
        const scale = num(t0.atk_scale, 1.55);
        const stun = num(t0.stun, 4);
        let lastAtk = -Infinity;
        let proc = false;
        battle.on('beforeAttack', (c) => { if (c.attacker === unit) proc = battle.time - lastAtk >= delay; }, { owner: unit });
        onHitBy(battle, unit, ({ target, dmg }) => {
          if (!proc || !dmg.isAttack || !isMainHit(dmg) || !target) return;
          proc = false;
          if (scale !== 1) dmg.mul *= scale;
          battle.fx('crit', { x: target.x, y: target.y, id: unit.id });
          if (stun > 0 && target.alive) battle.applyStatus(target, 'stun', { duration: stun, source: unit });
        });
        battle.on('attack', (c) => { if (c.attacker === unit) { lastAtk = battle.time; proc = false; } }, { owner: unit });
        // 知难而退 — the passive 阻挡数+1 while it is the selected skill
        if (unit.skill?.id === S1) {
          battle.addBuff(unit, { key: 'nothin:passive', mods: { blockCnt: num(s1.block_cnt, 1) }, persist: true, allowDead: true, tags: ['skill'] });
        }
        // … and its active window: 停止攻击 / 不阻挡 / 更不容易被攻击 / 每秒回复
        toggleBuff(battle, unit, 'nothin:retreat',
          () => up(unit) && unit.skill?.active && unit.skill.id === S1 && unit.hpRatio < num(s1.max_hp_ratio, 0.2),
          { blockCnt: -99, taunt: num(s1.taunt_level, -1), hpRegenRatio: num(s1.hp_recovery_per_sec_by_max_hp_ratio, 0.09) },
          { flags: { disarm: true }, tags: ['skill'], visible: true });
        // S2's first effect: 每次攻击使目标攻击速度-… (不叠加: one key, refreshed)
        onHitBy(battle, unit, ({ target, dmg }) => {
          if (!target || !dmg.isAttack || !isMainHit(dmg)) return;
          if (!(unit.skill?.active && unit.skill.id === S2) || unit.mem.nothinEffect !== 0) return;
          const down = num(skillBbOf(chess, S2)['nothin_s_2[a][attack_speed_down].attack_speed'], -25);
          const dur = num(skillBbOf(chess, S2)['nothin_s_2[a][attack_speed_down].duration'], 5);
          if (down < 0 && dur > 0) battle.addBuff(target, { key: `nothin:aspd:${unit.id}`, duration: dur, mods: { aspd: down }, source: unit, visible: true });
        });
      },
    };
  },
};
