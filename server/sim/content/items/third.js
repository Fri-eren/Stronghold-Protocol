// Season-three equipment runes. Values come from activity_table071163 via
// build-data --repair-third-items; hooks use the public settlement pipeline.
import { num, onField, inRange, unitBonds, bondActive, directMods, bodyInRadius } from '../support/index.js';
import { damageAttackType, isHpLoss } from '../../attack.js';

const key = id => `act3autochess_equip_acarm${id}_global_buff`;
const control = new Set(['stun', 'freeze', 'fear', 'sleep', 'levitate', 'palsy']);
const proc = c => c.dmg?.tags?.includes('item');
const hit = (u, c) => c.source === u && c.target?.side === 'enemy' && c.amount > 0 && c.type !== 'element' && !isHpLoss(c.dmg);
const chance = (b, p) => p > 0 && b.rng() < p;
const skillDouble = (u, p) => p.can_double && u.skill?.active ? 2 : 1;

function damageUp(test) {
  return (b, u, p, S) => S.on('hit', c => {
    if (c.source === u && c.target?.side === 'enemy' && c.dmg.type !== 'element' && test(c.target)) c.dmg.mul *= num(p.damage_scale, 1);
  });
}

const handlers = {
  126(b, u, p, S) { S.stat('drink', { hpRegen: num(p.value) }, { flags: { healFree: true } }); },
  127(b, u, p, S) { S.stat('robe', { blockCnt: num(p.block_cnt), taunt: num(p.taunt_level) }); },
  131(b, u, p, S) {
    let n = 0;
    S.on('damaged', c => {
      if (!hit(u, c) || proc(c)) return;
      const add = Math.min(num(p.temp_stack_count_add), num(p.temp_stack_count_max) - n);
      if (!(add > 0)) return;
      for (const id of unitBonds(u)) if (bondActive(b, u.ownerId, id)) b.addTemporaryLayers(u.ownerId, id, add);
      n += add;
    });
  },
  132(b, u, p, S) {
    let n = 0;
    const apply = () => S.stat('turbine', { aspd: num(p.attack_speed) * n });
    S.on('deploy', c => { if (c.unit === u) { n = 0; apply(); } });
    S.on('damaged', c => { if (c.target === u && c.amount > 0) { n = 0; apply(); } });
    S.every(1, () => { if (onField(u)) { n = Math.min(n + 1, num(p.atk_speed_layer_max)); apply(); } });
  },
  133(b, u, p, S) {
    S.on('damaged', c => {
      if (hit(u, c) && !proc(c) && damageAttackType(c.dmg) !== 'ADDITION') {
        b.dealDamage({ source: u, target: c.target, amount: u.s.atk * num(p.atk_scale),
          type: 'arts', attackType: 'ADDITION', tags: ['item'] });
      }
    });
  },
  137(b, u, p, S) {
    if (!u.skill) return;
    const original = u.skill.spCostMul;
    const apply = () => {
      const base = u.skill.baseSpCost;
      u.skill.spCostMul = base > 0 ? Math.max(num(p.sp_cost_min, 3) / base, original * num(p.sp_cost_scale, 1)) : original;
      S.stat('watch', { aspd: u.skill.active ? (u.base.aspd || 100) * num(p.attack_speed) : 0 });
    };
    apply();
    S.on('skillStart', c => { if (c.unit === u) apply(); });
    S.on('skillEnd', c => { if (c.unit === u) apply(); });
    S.onDispose(() => { u.skill.spCostMul = original; });
  },
  138(b, u, p, S) {
    let n = 0;
    S.on('deploy', c => {
      if (c.unit !== u) return;
      n = Math.min(n + 1, num(p.layer_max, 2));
      S.stat('respirator', { ...directMods({ atk: num(p.atk_cell) * n }), blockCnt: num(p.block_cnt_cell) * n });
    });
  },
  140(b, u, p, S) {
    S.on('hit', c => {
      if (c.source !== u || c.target?.side !== 'enemy') return;
      if (c.target.findBuff('palsy')) {
        c.dmg.defIgnorePct = (c.dmg.defIgnorePct || 0) + num(p.def_penetrate);
        c.dmg.resIgnorePct = (c.dmg.resIgnorePct || 0) + num(p.magic_resist_penetrate);
      }
    });
    S.on('damaged', c => { if (hit(u, c) && !proc(c) && chance(b, num(p.palsy_prob))) b.applyStatus(c.target, 'palsy', { value: 1, source: u }); });
  },
  141(b, u, p, S) {
    const n = Math.min(num(p.max_layer, 8), Object.values(b.getPlayer(u.ownerId)?.bonds || {}).filter(x => x.active).length);
    S.stat('mercenary', directMods({ atk: num(p.atk) * n, hp: num(p.hp) * n }));
  },
  144: damageUp(t => [...control].some(s => t.findBuff(s))),
  147(b, u, p, S) {
    S.stat('blocking', { blockCnt: num(p.block_cnt) });
    const apply = () => S.stat('blocking-stats', directMods({ hp: num(p.hp_cell) * u.blocking.length, def: num(p.def_cell) * u.blocking.length }));
    S.every(0.1, apply); apply();
  },
  148(b, u, p, S) {
    S.on('skillStart', c => {
      if (c.unit !== u) return;
      for (const e of b.enemies) if (e.alive && bodyInRadius(e, u.x, u.y, num(p.range_radius, 1.5))) {
        b.applyStatus(e, 'attract', { duration: num(p.attract_duration), source: u, point: [u.y, u.x] });
      }
    });
  },
  149(b, u, p, S) {
    let n = 0, last = -Infinity;
    S.on('deploy', c => { if (c.unit === u) { n = 0; S.stat('accelerator', { aspd: 0 }); } });
    S.on('attack', c => {
      if (c.attacker !== u) return;
      n = Math.min(n + 1, num(p.layer_max, 60));
      S.stat('accelerator', { aspd: num(p.attack_speed) * n });
      if (!p.have_splash_damage || n < num(p.layer_max, 60) || b.time - last < num(p.splash_cd) || !chance(b, num(p.prob))) return;
      const targets = b.enemies.filter(e => e.alive && inRange(u, e));
      if (!targets.length) return;
      const t = b.rng.pick(targets); last = b.time;
      for (const e of b.enemies) if (e.alive && bodyInRadius(e, t.x, t.y, num(p.range_radius))) {
        b.dealDamage({ source: u, target: e, amount: u.s.atk * num(p.atk_scale), type: 'phys', tags: ['item'] });
      }
    });
  },
  150(b, u, p, S) {
    S.on('hit', c => { if (c.source === u && c.target?.side === 'enemy' && !proc(c) && chance(b, num(p.prob))) c.dmg.amount *= num(p.atk_scale, 1); });
  },
  152(b, u, p, S) {
    S.on('damaged', c => {
      if (!hit(u, c)) return;
      // 汲取者之喙 and 汲取者之镰 heal their wearer through 禁疗 (PRTS equipment notes).
      b.heal({ source: u, target: u, ignoreHealFree: true, amount: c.amount * num(p.heal_scale) * skillDouble(u, p) });
    });
  },
  153(b, u, p, S) {
    const apply = () => S.stat('draining-heart', { ...directMods({ atk: num(p.atk) * skillDouble(u, p) }), aspd: num(p.attack_speed) * skillDouble(u, p) });
    apply();
    S.on('skillStart', c => { if (c.unit === u) apply(); });
    S.on('skillEnd', c => { if (c.unit === u) apply(); });
    S.every(1, () => {
      if (onField(u)) b.dealHPLose({ source: u, target: u, amount: Math.min(Math.max(0, u.hp - 1), u.s.maxHp * num(p.hp_ratio_base) * skillDouble(u, p)) });
    });
  },
  154(b, u, p, S) {
    const apply = () => S.stat('scythe-noheal', null, { flags: { healFree: !!u.skill?.active } });
    apply();
    S.on('skillStart', c => { if (c.unit === u) apply(); });
    S.on('skillEnd', c => { if (c.unit === u) apply(); });
  },
  156(b, u, p, S) {
    S.stat('pegasus', { hpRegenRatio: num(p.hp_recovery_per_sec_by_max_hp_ratio) });
    S.on('damaged', c => {
      if (!hit(u, c) || proc(c)) return;
      b.dealDamage({ source: u, target: c.target, amount: u.s.atk * num(p.atk_scale), type: 'true',
        attackType: 'ADDITION', tags: ['item'] });
    });
  },
  158: damageUp(t => t.s.flags.burstLock),
};

export const THIRD_ITEM_BUFFS = Object.fromEntries(Object.entries(handlers).map(([id, handler]) => [key(id), handler]));
Object.assign(THIRD_ITEM_BUFFS, {
  act3autochess_equip_acarm134_ability(b, u, p, S) {
    S.on('death', c => { if (onField(u) && c.unit && inRange(u, c.unit)) u.skill?.gainSp(num(p.sp), 'item'); });
  },
  act3autochess_equip_acarm136_ability(b, u, p, S) {
    const used = new Set();
    const heal = t => {
      if (!onField(u) || !onField(t) || t.kind !== 'op' || t.side !== 'ally' || used.has(t) || !inRange(u, t) || t.hp >= t.s.maxHp * num(p.check_hp_ratio)) return;
      used.add(t); b.heal({ source: u, target: t, amount: t.s.maxHp * num(p.hp_ratio) });
    };
    S.on('damaged', c => heal(c.target));
    S.every(0.1, () => { for (const t of b.allyUnits) heal(t); });
  },
  act3autochess_equip_acarm143_ability(b, u, p, S) {
    S.on('beforeStatus', c => {
      if (onField(u) && c.target?.side === 'enemy' && inRange(u, c.target) && control.has(c.status) && !c.itemGas) {
        c.duration *= 1 + num(p.one_minus_status_resistance); c.itemGas = true;
      }
    });
  },
  act3autochess_equip_acarm145_ability(b, u, p, S) {
    let relaying = false;
    S.on('statusApplied', c => {
      if (relaying || !onField(u) || !u.skill?.active || c.source !== u || c.target?.side !== 'enemy' || !control.has(c.status) || !chance(b, num(p.prob))) return;
      // [ASSUMED] Native data gives duration and probability but no propagation
      // radius: choose the nearest other enemy in the carrier's attack range.
      const ts = b.enemies.filter(e => e !== c.target && e.alive && inRange(u, e));
      const distance = e => { const dx = e.x - c.target.x, dy = e.y - c.target.y; return dx * dx + dy * dy; };
      ts.sort((a, z) => distance(a) - distance(z));
      if (!ts.length) return;
      relaying = true;
      try { b.applyStatus(ts[0], c.status, { duration: num(p.ab_buff_duration), value: c.value, source: u }); }
      finally { relaying = false; }
    });
  },
});

// Ability-only marker runes accompany the real implementation on combined gear.
for (const id of [145]) THIRD_ITEM_BUFFS[key(id)] = () => {};
for (const id of [148, 151]) THIRD_ITEM_BUFFS[`act3autochess_equip_acarm${id}_ability`] = () => {};

