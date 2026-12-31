// Third-season final-assault leaders. Values come from their enemy_database
// blackboards; native routes, escorts and pools live in the versioned tables.
import { T, allTargets, areaAllies, canCast, attackTurnSkill, castSlot, stayRoute, elem, hurt } from './enemies.js';
import { powi } from '../detmath.js';

const WEB = 'enemy_9036_acweb';
const currentHpOrder = (a, b) => b.hp - a.hp || a.id - b.id;
function perField(b, e, count, total, predicate = () => true) {
  const candidates = allTargets(b, e).filter(u => u.kind === 'op' && predicate(u));
  const owners = [...new Set(candidates.map(u => u.ownerId))];
  return owners.flatMap(id => candidates.filter(u => u.ownerId === id).sort(currentHpOrder).slice(0, count)).slice(0, total);
}

export function kitCocoon(ab, e) {
  const net = ab.sk.Net;
  let nextThreshold = 1 - T(ab, 'Evade.hp_ratio'), elapsed = Infinity, heldUntil = 0;
  const targets = (b, e2) => perField(b, e2, T(ab, 'Passive.attack@max_target'), T(ab, 'Passive.attack@batch_max_target'));
  return [{
    spawn(b, e2) {
      e2.profile.noAttack = true;
      b.addBuff(e2, { key: 'boss:cocoonBody', persist: true, flags: { noMove: true, selfBound: true, unblockable: true } });
    },
    tick(b, e2, a, dt) {
      const step = T(ab, 'Evade.hp_ratio');
      if (nextThreshold > 0 && e2.hpRatio <= nextThreshold) {
        while (nextThreshold > 0 && e2.hpRatio <= nextThreshold) nextThreshold -= step;
        const prob = T(ab, 'Evade.prob');
        b.addBuff(e2, { key: 'boss:cocoonDisguise', duration: T(ab, 'Evade.duration'), refresh: 'replace', visible: true, mods: { dodgePhys: prob, dodgeArts: prob } });
        b.fx('phase', { x: e2.x, y: e2.y, id: e2.id, kind: 'cocoonDisguise', dur: T(ab, 'Evade.duration') });
      }
      if (!canCast(e2, false, b) || e2.s.flags.disarm) return;
      elapsed += dt;
      if (elapsed < e2.s.interval || b.time < heldUntil) return;
      const picked = targets(b, e2);
      if (!picked.length) return;
      elapsed = 0;
      const cast = attackTurnSkill(b, e2);
      if (cast) { heldUntil = b.time + (cast.clip || 0); return; }
      e2.lastAttackAt = b.time;
      e2.stats.attacks++;
      for (const u of picked) {
        b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: u.id, kind: 'cocoonShot' });
        b.dealDamage({ source: e2, target: u, amount: e2.s.atk, type: 'phys', isAttack: true });
      }
    },
    death(c, b, e2) {
      for (const web of b.aliveEnemies()) if (web.defId === WEB && web.mem.cocoonLeader === e2.id) b.kill(web, null);
    },
  }, net && {
    cd: net.cd, icd: net.icd, sk: net, atk: true, clip: 2.1,
    cond: b => perField(b, e, net.bb.max_target, net.bb.batch_max_target, u => !u.findBuff('boss:cocoonBind')).length > 0,
    fire(b, e2) {
      const picked = perField(b, e2, net.bb.max_target, net.bb.batch_max_target, u => !u.findBuff('boss:cocoonBind'));
      for (const u of picked) {
        const web = b.spawnEnemy(net.bs.enemy_key || WEB, { pos: [u.y, u.x], route: stayRoute(u), ownerPlayerId: u.ownerId });
        if (!web) continue;
        web.mem.cocoonLeader = e2.id;
        web.mem.boundTarget = u;
        b.addBuff(u, { key: 'boss:cocoonBind', source: web, persist: true, visible: true, flags: { disarm: true, noBlock: true, silence: true } });
        b.releaseBlocked(u);
        b.fx('tentacle', { x: u.x, y: u.y, id: web.id, to: u.id, kind: 'cocoonBind' });
      }
    },
  }];
}

export function kitCocoonWeb(ab) {
  let elapsed = 0;
  function release(b, e) {
    const u = e.mem.boundTarget;
    if (u?.findBuff('boss:cocoonBind')?.source === e) b.removeBuff(u, 'boss:cocoonBind');
  }
  return [{
    spawn(b, e) { e.profile.noAttack = true; b.addBuff(e, { key: 'boss:webBody', persist: true, flags: { noMove: true, unblockable: true } }); },
    tick(b, e, a, dt) {
      const u = e.mem.boundTarget;
      if (u && (!u.alive || !u.deployed)) { b.kill(e, null); return; }
      elapsed += dt;
      if (elapsed >= 1) {
        elapsed -= 1;
        b.dealHPLose({ source: null, target: e, amount: e.s.maxHp * T(ab, 'Bundling.hp_ratio') });
      }
    },
    death(c, b, e) { release(b, e); },
  }];
}

export function kitFin(ab) {
  const shield = ab.sk.ShieldGen, discharge = ab.sk.Discharge;
  let shielded = false, power = false, strikePower = false;
  function updateShield(b, e) {
    const wants = !e.blockedBy;
    if (wants === shielded) return;
    shielded = wants;
    if (wants) b.addBuff(e, { key: 'boss:finShield', persist: true, visible: true, mods: { physTakenMul: 1 - shield.bb.damage_resistance, artsTakenMul: 1 - shield.bb.damage_resistance } });
    else {
      b.removeBuff(e, 'boss:finShield'); power = true;
      b.fx('shieldBreak', { x: e.x, y: e.y, id: e.id, kind: 'finShield' });
    }
  }
  return [{
    spawn(b, e, a, ab2) { ab2.atkType = 'arts'; updateShield(b, e); },
    tick(b, e) { updateShield(b, e); },
    blocked(c, b, e) { updateShield(b, e); },
    before(c, b, e) { strikePower = power; power = false; if (strikePower) castSlot(b, e, ab.sk.PowerAtk); },
    hitOut(c) { if (c.dmg.isAttack && strikePower) c.dmg.mul *= shield.bb.damage_scale; },
    dealt(c, b, e) {
      elem(b, e, c.target, 'neural', e.s.atk * (strikePower ? shield.bb.damage_scale : 1) * T(ab, 'Passive.attack@ep_damage_ratio'));
    },
  }, discharge && {
    cd: discharge.cd, icd: discharge.icd, sk: discharge, sil: true, atk: true, own: true, clip: 2.933,
    cond: (b, e) => areaAllies(b, e, e.x, e.y, discharge.bb.range_radius).length > 0,
    fire(b, e) {
      b.fx('explode', { x: e.x, y: e.y, id: e.id, r: discharge.bb.range_radius, kind: 'finDischarge' });
      for (const u of areaAllies(b, e, e.x, e.y, discharge.bb.range_radius)) {
        hurt(b, e, u, e.s.atk * discharge.bb.atk_scale, 'arts');
        elem(b, e, u, 'neural', e.s.atk * discharge.bb.atk_scale * discharge.bb.ep_damage_ratio);
      }
    },
  }];
}


/**
 * 假想敌：茧（隐秘核心, enemy_9035_acspider_2). The base kit's blackboards scale by themselves (attack 4 targets per
 * field / 8 in a batch, 80 % disguise dodge); this adds the form's own two additions: a poison on its attacks
 * (`Poison.attack@damage` / `@duration`) and 【悲惨之雨】 AcidRain (`damage` every `interval` s for `duration` s,
 * `attack_speed` on the field, true damage). [ASSUMED] the rain covers every field at once and its poison is arts.
 */
export function kitCocoonHidden(ab, e) {
  const rain = ab.sk.AcidRain;
  const poisonDamage = T(ab, 'Poison.attack@damage') ?? 0;
  const poisonDuration = T(ab, 'Poison.attack@duration') ?? 0;
  const poison = poisonDamage > 0 ? {
    dealt(c, b, e2) {
      if (!c.dmg.isAttack) return;
      const t = c.target;
      if (!t || !t.alive || !t.deployed) return;
      b.addBuff(t, {
        key: 'boss:cocoonPoison', duration: poisonDuration, refresh: 'replace', interval: 1, source: e2,
        visible: true, tags: ['dot', 'boss'],
        onTick({ battle, unit }) {
          if (!unit.alive || !unit.deployed) return;
          battle.dealDamage({ source: e2, target: unit, amount: poisonDamage, type: 'arts',
            attackType: 'BUFF', applyWay: 'NONE', calculation: 'precomputed', tags: ['boss:poison'] });
        },
      });
    },
  } : null;
  const acid = rain && {
    cd: rain.cd, icd: rain.icd, sk: rain, pr: rain.pr ?? 99, atk: true, clip: 1,
    cond: (b) => b.allies().some((u) => u.alive && u.deployed),
    fire(b, e2) {
      const dur = rain.bb.duration ?? 0, dmg = rain.bb.damage ?? 0, iv = rain.bb.interval || 0.5;
      const aspd = rain.bb.attack_speed ?? 0;
      b.fx('tide', { x: e2.x, y: e2.y, id: e2.id, kind: 'cocoonAcidRain', dur });
      for (const u of b.allies()) {
        if (!u.alive || !u.deployed) continue;
        b.addBuff(u, {
          key: 'boss:cocoonAcidRain', duration: dur, refresh: 'replace', interval: iv, source: e2,
          visible: true, mods: { aspd }, tags: ['boss', 'dot'],
          onTick({ battle, unit }) {
            if (!unit.alive || !unit.deployed) return;
            battle.dealDamage({ source: e2, target: unit, amount: dmg, type: 'true',
              attackType: 'BUFF', applyWay: 'NONE', calculation: 'precomputed', tags: ['boss:acidRain'] });
          },
        });
      }
    },
  };
  return [...kitCocoon(ab, e), poison, acid].filter(Boolean);
}

/**
 * 假想敌：鳍（隐秘核心, enemy_9037_aceel_2). The base kit reads the hidden blackboards for its shield (70 % taken
 * reduction / 1.75 next hit). Added here: the chaining attack (`Chain.attack@chain.max_target` base jumps,
 * `chain.atk_scale` falloff, `projectile_range` per jump), the consecutive-target charge (`Charge.atk` damage per
 * stack, `Charge.max_stack_cnt`, one more jump per stack) and 【雷暴天气】 (`Weather.interval`, a strike on the
 * densest cluster, `Weather.atk_scale` + `Weather.ep_damage_ratio` neural). [ASSUMED] the jump count cap and that
 * every jump carries the neural damage.
 */
export function kitFinHidden(ab, e) {
  const pa = ab.sk.PowerAtk;
  const chainMax = pa?.bb?.['chain.max_target'] ?? 0;
  const chainScale = pa?.bb?.['chain.atk_scale'] ?? 0.75;
  const jumpRange = pa?.bb?.projectile_range ?? 1.5;
  const chargeAtk = T(ab, 'Charge.atk') ?? 0;
  const maxStack = T(ab, 'Charge.max_stack_cnt') ?? 5;
  const epRatio = T(ab, 'Passive.attack@ep_damage_ratio') ?? 0;
  const weatherInterval = T(ab, 'Weather.interval') ?? 0;
  const weatherScale = T(ab, 'Weather.atk_scale') ?? 1;
  const weatherEp = T(ab, 'Weather.ep_damage_ratio') ?? 0;
  let lastTarget = null, stacks = 0, weatherLeft = weatherInterval;
  const chain = {
    before(c) {
      if (!c || !c.target) return;
      if (c.target === lastTarget) stacks = Math.min(maxStack, stacks + 1);
      else { stacks = 0; lastTarget = c.target; }
    },
    hitOut(c) {
      if (chargeAtk > 0 && c.dmg.isAttack) c.dmg.mul *= 1 + chargeAtk * stacks;
    },
    dealt(c, b, e2) {
      if (!c.dmg.isAttack || !c.target || chainMax <= 0) return;
      const jumps = chainMax + stacks;
      let prev = c.target;
      const seen = new Set([prev]);
      for (let k = 1; k <= jumps; k++) {
        const next = areaAllies(b, e2, prev.x, prev.y, jumpRange).find((u) => !seen.has(u));
        if (!next) break;
        seen.add(next);
        const scale = powi(chainScale, k);
        hurt(b, e2, next, e2.s.atk * scale, 'arts');
        if (epRatio > 0) elem(b, e2, next, 'neural', e2.s.atk * scale * epRatio);
        prev = next;
      }
    },
  };
  const weather = weatherInterval > 0 ? {
    tick(b, e2, a, dt) {
      weatherLeft -= dt;
      if (weatherLeft > 0) return;
      weatherLeft = weatherInterval;
      const allies = b.allies().filter((u) => u.alive && u.deployed);
      if (!allies.length) return;
      let best = null, bestN = 0;
      for (const u of allies) {
        let n = 0;
        for (const v of allies) {
          const dx = v.x - u.x, dy = v.y - u.y;
          if (dx * dx + dy * dy <= 2.25) n++;
        }
        if (n > bestN) { bestN = n; best = u; }
      }
      if (!best) return;
      b.fx('explode', { x: best.x, y: best.y, id: e2.id, r: 1.5, kind: 'finWeather' });
      for (const u of b.alliesInRadius(best.x, best.y, 1.5)) {
        if (!u.alive || !u.deployed) continue;
        hurt(b, e2, u, e2.s.atk * weatherScale, 'arts');
        if (weatherEp > 0) elem(b, e2, u, 'neural', e2.s.atk * weatherScale * weatherEp);
      }
    },
  } : null;
  return [...kitFin(ab, e), chain, weather].filter(Boolean);
}

export function kitJu(ab, e, battle) {
  const combat = ab.sk.CombatAoe;
  let overloaded = false, elapsed = 0, departed = false, blockReadyAt = 0;
  const splash = (b, e2, scale) => {
    const r = T(ab, 'Trample.range_radius');
    b.fx('explode', { x: e2.x, y: e2.y, id: e2.id, r, kind: 'juTrample' });
    for (const u of areaAllies(b, e2, e2.x, e2.y, r)) hurt(b, e2, u, e2.s.atk * scale, 'phys');
  };
  const exit = (b, e2) => {
    if (departed) return;
    departed = true;
    // No round fields a native 后兽 (regulation-bosses.js kitBeast explains why); the filter keeps a copy a future
    // level might spawn out of the exit sweep. Exits give no credited kills.
    for (const other of [...b.aliveEnemies()]) if (other !== e2 && other.defId !== 'enemy_2123_dyjsww') b._remove(other, 'juExit');
    for (const u of b.allies()) if (u.alive && u.deployed && (u.kind === 'op' || u.kind === 'token')) {
      b.dealDamage({ source: null, credit: e2, target: u, amount: e2.s.atk * T(ab, 'OutOfControll.atk_scale'), type: 'phys', ignoreSelect: true });
    }
    b.fx('tide', { x: e2.x, y: e2.y, id: e2.id, kind: 'juExit' });
  };
  battle.on('enemyLeak', ({ enemy }) => { if (enemy === e) exit(battle, e); }, { owner: e });
  return [{
    spawn(b, e2) {
      e2.profile.noAttack = true;
      b.applyStatus(e2, 'resist', { duration: Infinity, value: -T(ab, 'Huge.one_minus_status_resistance'), source: e2 });
    },
    hitIn(c, b, e2) {
      if (c.dmg.type !== 'phys' && c.dmg.type !== 'arts') return;
      const key = e2.blockedBy || !e2.moving ? 'Huge.enemy_dyjsfg_low_damage_resistance.damage_resistance' : 'Huge.enemy_dyjsfg_high_damage_resistance.damage_resistance';
      c.dmg.mul *= 1 - T(ab, key);
    },
    blocked(c, b, e2) {
      if (combat && b.time >= blockReadyAt) {
        blockReadyAt = b.time + combat.cd;
        splash(b, e2, combat.bb.combat_atk_scale);
      }
    },
    tick(b, e2, a, dt) {
      if (!overloaded && e2.hpRatio < .5) {
        overloaded = true;
        e2.blockWeight += T(ab, 'Overload.block_volume');
        b.addBuff(e2, { key: 'boss:juOverload', persist: true, visible: true, mods: { atkPct: T(ab, 'Overload.atk'), moveMul: 1 + T(ab, 'Overload.move_speed') } });
        b.fx('phase', { x: e2.x, y: e2.y, id: e2.id, kind: 'juOverload' });
      }
      elapsed += dt;
      if (elapsed >= T(ab, 'Trample.interval')) { elapsed -= T(ab, 'Trample.interval'); splash(b, e2, T(ab, 'Trample.atk_scale')); }
    },
    death(c, b, e2) { exit(b, e2); },
  }];
}
/**
 * 假想敌：械（boss_11, enemy_9029_acfnc）。数值全部来自公开镜像 enemy_database 的黑板：
 *   talents Armor.hp_ratio 0.5 / Armor.damage_scale 0.5 —— 生命值低于 50 % 后受到的物理/法术伤害 ×0.5
 *     （能力文案「生命值低于50%时，召唤<冲击之械>；受到来自<冲击之械>方向的伤害降低」；“来自方向”的判定数据里没有，
 *      按全局减伤实现 [ASSUMED]）；
 *   talents Summon.enemy_key = 量变之械 enemy_9028_acfncb；技能 SommonSquad spCost 25 / cnt 4
 *     —— 能力文案「攻击命中时，在目标位置或周围可通行地块召唤<量变之械>」：每 25 次攻击召唤 4 只；
 *   首次跌破 50 % 另召唤 1 只 冲击之械 enemy_9027_acfnca（能力文案「生命值低于50%时，召唤<冲击之械>」；数量 1 [ASSUMED]）。
 * 未实现：洪流攻势 / 威光冲击 / 衰颓与复兴 / 隐秘核心强化（需要 hidden 形态与目标选择数据，数据里没有对应黑板）。
 */
export function kitMech(ab) {
  const hpRatio = Number(T(ab, 'Armor.hp_ratio') ?? 0.5);
  const dmgScale = Number(T(ab, 'Armor.damage_scale') ?? 0.5);
  const summonKey = (ab.tS && ab.tS['Summon.enemy_key']) || 'enemy_9028_acfncb';
  const squad = ab.sk && ab.sk.SommonSquad;
  const need = Math.max(1, Math.trunc(Number(squad && squad.sp) || 25));
  const cnt = Math.max(1, Math.trunc(Number(squad && squad.bb && squad.bb.cnt) || 4));
  const SPEAR = 'enemy_9027_acfnca';
  const P = { hits: 0, armored: false };
  function summonAt(b, e, key, host, n) {
    for (let i = 0; i < n; i++) {
      const pos = host ? [host.y, host.x] : [e.y, e.x];
      b.spawnEnemy(key, host ? { pos, route: stayRoute(host), ownerPlayerId: host.ownerId } : { pos });
    }
  }
  return [{
    dealt(c, b, e) {
      if (!c || !c.dmg || !c.dmg.isAttack) return;
      P.hits += 1;
      if (P.hits < need) return;
      P.hits = 0;
      b.fx('summon', { x: e.x, y: e.y, id: e.id, kind: 'mechSquad' });
      summonAt(b, e, summonKey, c.target, cnt);
    },
    tick(b, e) {
      if (P.armored || e.hpRatio >= hpRatio) return;
      P.armored = true;
      b.addBuff(e, { key: 'boss:mechArmor', persist: true, visible: true,
        mods: { physTakenMul: dmgScale, artsTakenMul: dmgScale } });
      b.fx('phase', { x: e.x, y: e.y, id: e.id, kind: 'mechArmor' });
      summonAt(b, e, SPEAR, null, 1);
    },
  }];
}
