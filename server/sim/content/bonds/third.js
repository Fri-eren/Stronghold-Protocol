// 规程 runes. Parameters come from the official effectBuffInfoDataDict, never another season's defaults.
import * as S from '../support/index.js';
import { damageAttackType, isHpLoss, reserveTransfer } from '../../attack.js';
import { tileFree } from '../tokens.js';
import { ATTACK_ANIM_TIME, MOVE_SCALE, ROWS, COLS, ENEMY_COLLIDER_RADIUS } from '../../constants.js';
import { canTargetEnemy } from '../../targeting.js';

const n = S.num;
const PREFIX = 'bond:third:';
const MEASURE = 'enemy_9025_aclts';
const CHORUS = 'enemy_9026_acltm';
const GIANT = 'enemy_9024_acsgnt';
const STEP_DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
/**
 * 诊断开关（默认关闭，零副作用）：页面上执行 `window.__SP_DEBUG_BONDS = true` 后重载并打一场，控制台会打印
 * 三期盟约安装器是否运行、门槛计数、以及召唤是否找到格子 —— 用于定位「谢拉格雪山不出现」这类只在玩家机器上复现的问题。
 */
const DEBUG = () => {
  try { return !!globalThis.__SP_DEBUG_BONDS; } catch { return false; }
};
const dbg = (...a) => { if (DEBUG()) { try { globalThis.console?.log('[bonds]', ...a); } catch { /* never throw from a log */ } } };
// A strategy can swap variants in either direction. Use this season's rune only if the active effect declares it.
const rune = (id, battle, pid) => {
  const key = `act3autochess_bond_eff_${id.replace(/Ship$/, '')}`;
  return S.bondParamsFor(battle, pid, id, key, { exact: true });
};
const extra = c => c.dmg?.tags?.some(t => t.startsWith(PREFIX));
const dealt = c => c.source && c.target?.side === 'enemy' && c.amount > 0 && c.type !== 'element' && !isHpLoss(c.dmg) && !extra(c);
const six = (b, pid, id, bb) => n(S.bondState(b, pid, id)?.count) >= n(bb.power_bond_char_cnt, Infinity);

/**
 * 蓝门（地图上的 tile_end / special 'end'，敌人要走到的那扇门）里最接近部署区的一格，单位为 [row, col]。
 * 谢拉格雪山巨人按官方是在蓝门出现、再走向敌人；关卡的蓝门常常正好落在部署区里或其边上。
 */
function blueGate(battle, owner) {
  const R = battle.rect;
  let best = null, bestD = Infinity, bestOwnerD = Infinity;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const t = battle.grid.tile(r, c);
    if (!t || t.special !== 'end') continue;
    const dr = Math.max(R.r0 - r, 0, r - R.r1), dc = Math.max(R.c0 - c, 0, c - R.c1);
    const d = dr * dr + dc * dc;
    const ownerD = (r - owner.tileR) * (r - owner.tileR) + (c - owner.tileC) * (c - owner.tileC);
    if (d < bestD || (d === bestD && ownerD < bestOwnerD)) {
      bestD = d;
      bestOwnerD = ownerD;
      best = [r, c];
    }
  }
  return best;
}

/** 部署区里离 `at`（带 x / y 的坐标：持有者、蓝门或被击倒的敌人）最近的、`usable` 认可的空格；没有时 null。 */
function nearestFreeTile(battle, at, usable) {
  let tile = null, cost = Infinity;
  for (let r = battle.rect.r0; r <= battle.rect.r1; r++) for (let c = battle.rect.c0; c <= battle.rect.c1; c++) {
    if (!tileFree(battle, r, c) || !usable(r, c)) continue;
    const dr = r - at.y, dc = c - at.x;
    const next = dr * dr + dc * dc;
    if (next < cost) { tile = [r, c]; cost = next; }
  }
  return tile;
}

/**
 * 召唤物落点：部署区里离 `at`（默认持有者；雪山巨人传蓝门，莱塔尼亚的“一个小节 / 一个乐部”传被击倒的敌人）
 * 最近的可用空格。
 * `opts.ground` = 地面单位（雪山巨人、两个莱塔尼亚召唤物：攻击方式一近战一远程，官方都写“可以阻挡N个敌人”）：
 * 它跟敌人走同一套路面（grid.walkable：pass ALL 的 road / floor、无硬阻挡），不能站到高台/平台上 ——
 * 蓝门、路面这类“可走但不可部署”的格子只有 walkable 认（canStand 是部署规则，二者并不等价）。
 * `opts.fallback` = 路面被占满时退到部署格（grid.canStand）：莱塔尼亚只是“在附近召唤”，宁可站得偏一点也不要
 * 让召唤物直接消失；雪山巨人要求“必须走得动”，没有这个退路（站到不可走的格子上它就再也挪不动了）。
 */
function summon(battle, owner, id, at = owner, opts = {}) {
  const stand = (r, c) => battle.grid.canStand(r, c);
  const walk = (r, c) => battle.grid.walkable(r, c);
  let tile = opts.ground ? nearestFreeTile(battle, at, walk) : nearestFreeTile(battle, at, stand);
  if (!tile && opts.ground && opts.fallback) tile = nearestFreeTile(battle, at, stand);
  if (!tile) { dbg('summon', id, '-> no free tile in', JSON.stringify(battle.rect), '| errors', battle.errors?.length); return null; }
  const raw = battle.data.rawToken(id);
  const measure = id === MEASURE, chorus = id === CHORUS;
  const enemy = battle.data.rawEnemy(id);
  const radius = n(enemy?.stats?.rawRangeRadius, measure ? 0.5 : 2.4);
  const u = battle.spawnToken(owner.ownerId, id, tile[0], tile[1], {
    ...(chorus && raw ? { def: { ...raw, skill: {
      skillId: 'lethania_chorus_double', name: '2连击', skillType: 'AUTO', spType: 'ATTACK', spCost: enemy?.sp?.maxSp ?? 3,
    } } } : null),
    kit: {
      // The Kjerag giant can only target ground enemies. The measures use their enemy records' arts attacks.
      trait: {
        attack: measure ? 'melee' : 'ranged', dmgType: 'arts', canHitFly: chorus,
        attackRangeRadius: radius,
        ...((measure || chorus) ? { projectile: chorus ? 'bolt' : 'none' } : null),
      },
      ...(chorus ? { skill: { kind: 'instant', attack: { hits: 2 } } } : null),
    },
  });
  if (!u) return null;
  u.base.moveSpeed = n(raw?.stats?.moveSpeed);
  u.markDirty();
  if (measure || chorus) {
    battle.addBuff(u, { key: PREFIX + 'lethania:noHeal', flags: { noHeal: true }, persist: true });
    installMeasurePursuit(battle, u);
  }
  const bb = raw?.talents?.bb || {};
  if (bb['Bleeding.hp_ratio']) battle.every(n(bb['Bleeding.interval'], 1), () => {
    if (S.onField(u)) battle.dealHPLose({ source: null, target: u, amount: u.s.maxHp * bb['Bleeding.hp_ratio'] });
  }, { owner: u });
  return u;
}

function installMeasurePursuit(battle, unit) {
  let progress = 0;
  battle.on('tick', ({ dt }) => {
    if (!unit.canAct || unit.s.flags.noMove || unit.blocking.length || battle.time - unit.lastAttackAt < ATTACK_ANIM_TIME) return;
    progress = Math.min(1, progress + dt * unit.s.moveSpeed * MOVE_SCALE);
    if (progress < 1 - 1e-9) return;
    if (battle.foesInColliderRadius(unit.x, unit.y, unit.profile.attackRangeRadius)
      .some(e => canTargetEnemy(unit, e, unit.profile))) return;
    let target = null, distance = Infinity;
    for (const e of battle.enemies) {
      if (e.isFlying || !canTargetEnemy(unit, e, unit.profile)) continue;
      const d = S.bodyDist(e, unit.x, unit.y);
      if (!target || e.s.taunt > target.s.taunt || (e.s.taunt === target.s.taunt && d < distance)) {
        target = e;
        distance = d;
      }
    }
    if (!target) return;
    // [ASSUMED] Use one-tile steps on the existing ground flow field. Clamp targets outside the deployment rect
    // to its edge. Other allies keep their occupied tiles, and a summon on a fallback tile can step back onto a road.
    const R = battle.rect;
    const tr = Math.min(R.r1, Math.max(R.r0, Math.round(target.y)));
    const tc = Math.min(R.c1, Math.max(R.c0, Math.round(target.x)));
    const field = battle.grid.flowField(tr, tc);
    let best = null, cost = field.dist[unit.tileR * COLS + unit.tileC];
    if (cost === 0) return;
    if (cost < 0) cost = Infinity;
    for (const [dr, dc] of STEP_DIRS) {
      const r = unit.tileR + dr, c = unit.tileC + dc;
      if (!battle.grid.walkable(r, c) || !tileFree(battle, r, c)) continue;
      const d = field.dist[r * COLS + c];
      if (d < 0 || d >= cost) continue;
      best = [r, c];
      cost = d;
    }
    if (best && battle.relocate(unit, best[0], best[1])) {
      progress = 0;
      unit.mem.moveAnimUntil = battle.time + ATTACK_ANIM_TIME;
    }
  }, { owner: unit });
}

function installLethania(battle, pid, bb, members) {
  const id = 'lethaniaShip', power = six(battle, pid, id, bb), summons = new Set();
  for (const u of battle.allyUnits) if (u.ownerId === pid && u.kind === 'token') members.add(u);
  passive(battle, pid, id, bb, members);
  battle.on('deploy', ({ unit }) => {
    if (unit.ownerId !== pid || unit.kind !== 'token') return;
    members.add(unit);
    const L = S.bondLayers(battle, pid, id);
    S.passiveBuff(battle, unit, PREFIX + id, S.directMods({ atk: n(bb.atk_base) + n(bb.atk_per_stack) * L }));
  });
  battle.on('death', ({ unit, reason }) => {
    if (reason !== 'killed' || !(unit.side === 'enemy' || (power && unit.ownerId === pid && S.isOp(unit)))) return;
    const live = [...summons].filter(S.onField).length;
    if (live >= n(bb[power ? 'summon_cnt_max_2' : 'summon_cnt_max_1'])) return;
    const L = S.bondLayers(battle, pid, id);
    if (!battle.rng.chance(Math.min(n(bb.summon_prob_max, 1), n(bb.summon_prob_base) + n(bb.summon_prob_per_stack) * L))) return;
    const big = power && battle.rng.chance(Math.min(n(bb.big_prob_max, 1), n(bb.big_prob_base) + n(bb.big_prob_per_stack) * L));
    const owner = [...members].find(u => S.isOp(u));
    if (!owner) return;
    // 官方：“敌方单位被击倒时在附近召唤”——落点跟被击倒的敌人同一条地面路面（它是会阻挡敌人的地面召唤物），
    // 路面被占满时才退到部署格，不让召唤物凭空消失。
    const got = summon(battle, owner, big ? CHORUS : MEASURE, unit, { ground: true, fallback: true });
    if (got) summons.add(got);
  });
  if (power) battle.every(0.25, () => {
    const big = [...summons].some(u => u.defId === CHORUS && S.onField(u));
    for (const u of members) if (S.isOp(u)) {
      if (big) battle.addBuff(u, { key: PREFIX + 'lethania:aspd', duration: 0.3, mods: { aspd: 20 } });
    }
  });
}

/** First step to a reachable firing tile, preferring high-taunt enemies. */
function giantPursuitStep(battle, giant) {
  const radius = giant.profile.attackRangeRadius;
  const targets = battle.enemies.filter(e => canTargetEnemy(giant, e, giant.profile));
  if (!targets.length || battle.foesInColliderRadius(giant.x, giant.y, radius)
    .some(e => canTargetEnemy(giant, e, giant.profile))) return null;
  targets.sort((a, b) => b.s.taunt - a.s.taunt
    || S.bodyDist(a, giant.x, giant.y) - S.bodyDist(b, giant.x, giant.y) || a.spawnSeq - b.spawnSeq);

  const queue = [[giant.tileR, giant.tileC, null]];
  const seen = new Set([giant.tileR * COLS + giant.tileC]);
  let bestRank = targets.length, best = null;
  // A firing tile can be reached by a detour that initially increases the distance to the enemy.
  for (let i = 0; i < queue.length; i++) {
    const [r, c, first] = queue[i];
    for (let rank = 0; rank < bestRank; rank++) {
      const e = targets[rank];
      const reach = radius + (e.hitArea ? 0 : ENEMY_COLLIDER_RADIUS);
      if (!S.bodyInRadius(e, c, r, reach)) continue;
      if (rank === 0) return first;
      bestRank = rank;
      best = first;
      break;
    }
    for (const [dr, dc] of STEP_DIRS) {
      const rr = r + dr, cc = c + dc;
      if (!battle.grid.groundPassable(rr, cc) || battle.downOn(rr, cc)) continue;
      const key = rr * COLS + cc;
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push([rr, cc, first ?? [rr, cc]]);
    }
  }
  return best;
}

function installKjerag(battle, pid, bb, members) {
  dbg('kjerag:', 'members', members.size, '| count', S.bondState(battle, pid, 'kjeragShip')?.count, '| need', n(bb?.power_bond_char_cnt, Infinity), '| active', S.bondState(battle, pid, 'kjeragShip')?.active);
  if (!six(battle, pid, 'kjeragShip', bb)) return;
  battle.on('battleStart', () => {
    const owner = [...members][0];
    if (!owner) return;
    const gate = blueGate(battle, owner);
    const giant = summon(battle, owner, GIANT, gate ? { x: gate[1], y: gate[0] } : owner, { ground: true });
    dbg('kjerag: battleStart summon ->', giant ? giant.defId + ' @' + giant.tileR + ',' + giant.tileC : 'NULL',
      '| blue gate', gate ? gate.join(',') : 'none');
    if (!giant) return;
    const params = battle.data.rawToken(giant.defId)?.talents?.bb || {};
    const apply = () => {
      const steps = Math.floor(S.bondLayers(battle, pid, 'kjeragShip') / Math.max(1, n(params['BondBuff.stackStep'], 3)));
      S.passiveBuff(battle, giant, PREFIX + 'kjerag:giant', S.directMods({ atk: n(params['BondBuff.base_atk']) + n(params['BondBuff.attack_per_stack']) * steps,
        hp: n(params['BondBuff.base_max_hp']) + n(params['BondBuff.max_hp_per_stack']) * steps }));
    };
    apply(); giant.hp = giant.s.maxHp;
    battle.on('layerGain', c => { if (c.playerId === pid && c.bondId === 'kjeragShip') battle.after(0, apply); });
    let snow = false;
    battle.every(n(params['SwitchMode.interval'], 5), () => {
      if (!S.onField(giant)) return;
      const nearby = battle.foesInRadius(giant.x, giant.y, 0.8).some(e => canTargetEnemy(giant, e, giant.profile));
      snow = nearby;
      battle.addBuff(giant, { key: PREFIX + 'kjerag:mode', mods: { blockCnt: snow ? n(params['BlockEnemy.block_cnt'], 3) : 0 } });
    }, { owner: giant });
    // [ASSUMED] The engine approximates free ground movement with steps timed by the summon's movement speed.
    let progress = 0;
    battle.on('tick', ({ dt }) => {
      if (snow || !giant.canAct || giant.s.flags.noMove || giant.s.flags.bind) return;
      progress = Math.min(1, progress + dt * giant.s.moveSpeed * MOVE_SCALE);
      if (progress < 1 - 1e-9) return;
      progress = 0;
      const step = giantPursuitStep(battle, giant);
      if (!step || !battle.relocate(giant, step[0], step[1], { share: true })) return;
      giant.mem.moveAnimUntil = battle.time + ATTACK_ANIM_TIME;
    }, { owner: giant });
    battle.on('hit', c => {
      if (c.source !== giant || c.dmg.tags?.includes(PREFIX + 'kjerag:splash')) return;
      if (snow && c.target.s.flags.freeze) {
        c.dmg.mul *= n(params['FrozenBreak.atk_scale'], 3.5);
        battle.removeBuff(c.target, 'freeze');
      }
    });
    // 远程溅射（官方能力文本：巨人形态…对敌人造成远程溅射伤害）：用 foesInRadius 结算，**不筛空中 —— 溅射能打到
    // 飞行单位**（玩家实测），但那只单位本身因为追踪目标仅为地面敌人而从不锁定飞行单位（见上面的移动/索敌过滤）。
    battle.on('damaged', c => {
      if (c.source !== giant || c.target.side !== 'enemy' || c.dmg.tags?.includes(PREFIX + 'kjerag:splash')) return;
      for (const e of battle.foesInRadius(c.target.x, c.target.y, n(params['BlockEnemy.attack@ability_range_radius'], 1.5))) {
        if (e !== c.target) battle.dealDamage({ source: giant, target: e, amount: giant.s.atk, type: 'arts', attackType: 'ADDITION', tags: [PREFIX + 'kjerag:splash'] });
      }
    });
  }, { once: true });
}

function installSargon(battle, pid, bb, members) {
  const power = S.buffParams(S.bondRecord('sargonShip'), 'act3autochess_bond_eff_sargon_power[tile_listener]');
  if (!power || !six(battle, pid, 'sargonShip', power)) return;
  const root = 'act3autochess_bond_eff_sargon_power[tile_buff]';
  const tiles = new Map();
  battle.on('skillStart', ({ unit }) => {
    if (!members.has(unit)) return;
    // [ASSUMED] Target selection / tile entry timing is not specified by the official blackboard; see third-port.md.
    const targets = battle.enemies.filter(e => e.alive && S.inRange(unit, e));
    const target = battle.rng.pick(targets);
    if (target) tiles.set(`${Math.round(target.y)},${Math.round(target.x)}`, { r: Math.round(target.y), c: Math.round(target.x), source: unit, next: battle.time + n(power[root + '[mag_damage].first_trigger_interval'], 5), inside: new Set() });
  });
  battle.every(0.25, () => {
    const L = S.bondLayers(battle, pid, 'sargonShip');
    for (const tile of tiles.values()) {
      const enemies = battle.enemies.filter(e => e.alive && S.bodyOnTile(e, tile.r, tile.c));
      const slow = Math.min(n(power[root + '[slow].slow_max']), n(power[root + '[slow].slow_base']) + n(power[root + '[slow].slow_per_stack']) * L);
      for (const e of enemies) {
        battle.addBuff(e, { key: PREFIX + 'sargon:sand', duration: 0.3, mods: { moveMul: 1 - slow } });
        if (!tile.inside.has(e)) battle.dealDamage({ source: tile.source, target: e, amount: n(power[root + '[mag_damage_2].magic_damage_base']) + n(power[root + '[mag_damage_2].magic_damage_per_stack']) * L, type: 'arts', tags: [PREFIX + 'sargon:entry'] });
      }
      tile.inside = new Set(enemies);
      if (battle.time < tile.next) continue;
      tile.next += n(power[root + '[mag_damage].interval'], 5);
      for (const e of enemies) if (e.alive) {
        battle.dealDamage({ source: tile.source, target: e, amount: Math.min(n(power[root + '[mag_damage].magic_damage_max'], Infinity), n(power[root + '[mag_damage].magic_damage_base']) + n(power[root + '[mag_damage].magic_damage_per_stack']) * L), type: 'arts', tags: [PREFIX + 'sargon:pulse'] });
        battle.applyStatus(e, 'bind', { duration: n(power[root + '[mag_damage].unmovable_duration'], 1), source: tile.source });
      }
    }
  });
}

function passive(battle, pid, id, bb, members, hp = false) {
  const apply = () => {
    const L = S.bondLayers(battle, pid, id);
    const mods = S.directMods({ atk: n(bb.atk_base) + n(bb.atk_per_stack) * L,
      hp: hp ? n(bb.hp_base) + n(bb.hp_per_stack) * L : 0 });
    for (const u of members) S.passiveBuff(battle, u, PREFIX + id, mods);
  };
  apply();
  battle.on('layerGain', c => { if (c.playerId === pid && c.bondId === id) battle.after(0, apply); });
}

function installYan(battle, pid, bb, members) {
  passive(battle, pid, 'yanShip', bb, members);
  if (!six(battle, pid, 'yanShip', bb)) return;
  const enemy = S.buffParams(S.bondRecord('yanShip'), 'act3autochess_bond_eff_yan[enemy]');
  battle.on('damaged', c => {
    if (!dealt(c) || !members.has(c.source) || damageAttackType(c.dmg) !== 'NORMAL' || !c.target.alive) return;
    const amount = c.source.s.atk * Math.min(n(bb.ex_atk_scale_max, Infinity), n(bb.ex_atk_scale_base) + n(bb.ex_atk_scale_per_stack) * S.bondLayers(battle, pid, 'yanShip'));
    battle.dealElementDamage({ source: c.source, target: c.target, amount,
      element: battle.rng.pick(['burn', 'neural', 'apoptosis', 'erosion']), tags: [PREFIX + 'yan'] });
  });
  if (enemy) battle.on('tick', ({ dt }) => {
    const boost = Math.min(n(enemy.ep_break_recover_speed_max, Infinity), n(enemy.ep_break_recover_speed_base) + n(enemy.ep_break_recover_speed_per_stack) * S.bondLayers(battle, pid, 'yanShip'));
    for (const u of battle.enemies) if (u.alive) for (const b of u.buffs) {
      if (b.flags?.burstLock && b.timeLeft > 0) b.timeLeft = Math.max(0, b.timeLeft - dt * boost);
    }
  });
}

function installArcane(battle, pid, bb, members) {
  const power = six(battle, pid, 'arcaneShip', bb);
  const enemy = S.buffParams(S.bondRecord('arcaneShip'), 'act3autochess_bond_eff_arcane_power[enemy]');
  battle.on('damaged', c => {
    if (!dealt(c) || !c.target.alive) return;
    const secondary = damageAttackType(c.dmg) === 'ADDITION'
      || c.dmg?.tags?.some(tag => tag === 'addition' || tag === 'dot' || tag === 'periodic');
    if (!secondary && members.has(c.source)) battle.dealDamage({ source: c.source, target: c.target,
      amount: c.source.s.atk * (n(bb.atk_base) + n(bb.atk_per_stack) * S.bondLayers(battle, pid, 'arcaneShip')),
      type: 'arts', attackType: 'ADDITION', tags: [PREFIX + 'arcane'] });
    if (power && enemy && c.target.alive) {
      const key = PREFIX + 'arcane:res:' + pid;
      const old = c.target.findBuff(key);
      const limit = Math.max(n(enemy.magic_res_max_min, -100), n(enemy.magic_res_max_base) + n(enemy.magic_res_max_per_stack) * S.bondLayers(battle, pid, 'arcaneShip'));
      battle.addBuff(c.target, { key, mods: { resFlat: Math.max(limit, n(old?.mods.resFlat) + n(enemy.magic_res_add, -1)) } });
    }
  });
  if (power) battle.every(0.25, () => {
    for (const u of members) if (S.onField(u)) for (const e of battle.enemies) {
      if (e.alive && S.inRange(u, e)) battle.applyStatus(e, 'reveal', { duration: 0.3, source: u });
    }
  });
}

function installDoc(battle, pid, bb, members) {
  const power = six(battle, pid, 'docShip', bb);
  battle.every(1, () => {
    const L = S.bondLayers(battle, pid, 'docShip');
    for (const u of members) if (S.onField(u)) for (const t of battle.allyUnits) {
      if (!S.onField(t) || t.kind === 'device' || !S.inRange(u, t)) continue;
      battle.heal({ source: u, target: t, mode: 'restore', amount: u.s.atk * (n(bb.heal_base) + n(bb.heal_per_stack) * L) });
      battle.healElement({ source: u, target: t, amount: u.s.atk * (n(bb.ep_heal_base) + n(bb.ep_heal_per_stack) * L) });
    }
  });
  if (power) battle.every(0.25, () => {
    const value = Math.min(1, n(bb.damage_res_base) + n(bb.damage_res_per_stack) * S.bondLayers(battle, pid, 'docShip'));
    for (const u of members) if (S.onField(u)) for (const t of S.playerOps(battle, pid, { fieldOnly: true })) {
      if (S.inRange(u, t)) battle.applyStrongest(t, PREFIX + 'doc:shelter', {
        duration: 0.3, value, mods: v => ({ dmgTakenMul: 1 - v }), source: u });
    }
  });
}

function installIberia(battle, pid, bb, members) {
  const power = six(battle, pid, 'iberiaShip', bb);
  const slow = 'act3autochess_bond_eff_iberia[enemy][speed].';
  battle.on('damaged', c => {
    if (!dealt(c) || !c.target.alive || !members.has(c.source)) return;
    const source = c.source, target = c.target;
    const key = PREFIX + 'iberia:dot:' + pid;
    const old = target.findBuff(key);
    const count = Math.min(10, n(old?.data?.count) + 1);
    const amount = source.s.atk * (n(bb.dot_atk_scale_base) + n(bb.dot_atk_scale_per_stack) * S.bondLayers(battle, pid, 'iberiaShip')) * (power ? 2 : 1);
    // [ASSUMED] A repeated application refreshes the player's ten-stack pool; the official text does not specify ownership.
    battle.addBuff(target, { key, duration: n(bb.dot_duration, 10), interval: 1, data: { count },
      onTick: () => battle.dealDamage({ source, target, amount: amount * count, type: 'arts',
        attackType: 'ADDITION', tags: [PREFIX + 'iberia:dot'] }) });
    if (!power) return;
    const slowKey = PREFIX + 'iberia:slow:' + pid;
    const slowCount = Math.min(n(bb[slow + 'max_stack_cnt'], 20), n(target.findBuff(slowKey)?.data.count) + 1);
    battle.addBuff(target, { key: slowKey, duration: n(bb[slow + 'speed_duration'], 10), data: { count: slowCount },
      mods: { moveMul: Math.max(0, 1 + slowCount * n(bb[slow + 'move_speed'], -0.04)) } });
    if (battle.rng.chance(n(bb.prob_base) + n(bb.prob_per_stack) * S.bondLayers(battle, pid, 'iberiaShip'))) {
      const others = battle.enemies.filter(e => e !== target && e.alive && S.bodyInRadius(e, target.x, target.y, n(bb.range_radius, 1.7)));
      const next = battle.rng.pick(others);
      if (next) battle.dealDamage({ source, target: next, amount: source.s.atk * n(bb.atk_scale, 3), type: 'arts',
        attackType: 'ADDITION', tags: [PREFIX + 'iberia:bounce'] });
    }
  });
}

function installSiracusa(battle, pid, bb, members) {
  const id = 'siracusaShip', power = six(battle, pid, id, bb);
  battle.on('deploy', ({ unit }) => {
    if (!members.has(unit)) return;
    const L = S.bondLayers(battle, pid, id);
    battle.addBuff(unit, { key: PREFIX + id, duration: n(bb.base_duration) + n(bb.duration_per_stack) * L,
      mods: { aspd: n(bb.base_attack_speed) + n(bb.attack_speed_per_stack) * L } });
  });
  if (!power) return;
  const affected = new Set();
  // [ASSUMED] Supported abnormal-state pool and one-tile pulse radius; official text does not enumerate either.
  battle.on('damaged', c => {
    if (!dealt(c) || !members.has(c.source) || !c.target.alive || damageAttackType(c.dmg) !== 'NORMAL' || !battle.rng.chance(n(bb.prob))) return;
    const L = S.bondLayers(battle, pid, id);
    battle.applyStatus(c.target, battle.rng.pick(['stun', 'sleep', 'cold', 'bind', 'sluggish', 'silence']), {
      duration: Math.min(n(bb.ab_buff_duration_max, Infinity), n(bb.ab_buff_duration_base) + n(bb.ab_buff_duration_per_stack) * L), source: c.source });
    affected.add(c.target);
  });
  battle.every(1, () => {
    const L = S.bondLayers(battle, pid, id);
    for (const t of affected) {
      if (!t.alive) { affected.delete(t); continue; }
      if (new Set(t.buffs.filter(b => b.status).map(b => b.status)).size < n(bb.abnormal_buff_count_limit, 2)) continue;
      for (const e of battle.enemies) if (e.alive && S.bodyInRadius(e, t.x, t.y, 1)) {
        battle.dealDamage({ source: null, credit: [...members][0], target: e,
          amount: n(bb.damage_value_base) + n(bb.damage_value_per_stack) * L, type: 'true', tags: [PREFIX + id] });
      }
    }
  });
}

function installKazimierz(battle, pid, bb, members) {
  const id = 'kazimierzShip', power = six(battle, pid, id, bb);
  let stacks = 0;
  const apply = () => {
    const cap = n(bb.base_max_atk_when_born) + n(bb.max_atk_when_born_per_stack) * S.bondLayers(battle, pid, id);
    for (const u of members) S.passiveBuff(battle, u, PREFIX + id, S.directMods({ atk: Math.min(cap, stacks * n(bb.atk_when_born)) }));
  };
  battle.on('deploy', ({ unit }) => {
    if (unit.ownerId !== pid || !S.isOp(unit)) return;
    stacks++; apply();
    if (power && members.has(unit)) unit.mem.thirdKazUntil = battle.time + n(bb.ex_damage_duration, 30);
  });
  battle.on('layerGain', c => { if (c.playerId === pid && c.bondId === id) battle.after(0, apply); });
  if (!power) return;
  battle.on('death', ({ unit, reason }) => {
    if (reason !== 'killed' || !members.has(unit) || !S.isGroundOp(unit)) return;
    battle.deployReserve(unit, ['kazimierzShip'], { removeOwner: true });
    unit.removed = true;
  }, { priority: -20 });
  battle.on('skillStart', ({ unit }) => { if (members.has(unit)) unit.mem.thirdKazUntil = battle.time + n(bb.ex_damage_duration, 30); });
  battle.on('damaged', c => {
    if (!dealt(c) || !members.has(c.source) || !c.target.alive || damageAttackType(c.dmg) !== 'NORMAL' || !(c.source.mem.thirdKazUntil > battle.time)) return;
    battle.dealDamage({ source: c.source, target: c.target, amount: c.source.s.atk * Math.min(n(bb.ex_atk_scale_max, Infinity),
      n(bb.ex_atk_scale_base) + n(bb.ex_atk_scale_per_stack) * S.bondLayers(battle, pid, id)), type: 'true',
    attackType: 'ADDITION', tags: [PREFIX + id] });
  });
}

function installUrsus(battle, pid, bb, members) {
  const id = 'ursusShip', power = six(battle, pid, id, bb);
  passive(battle, pid, id, bb, members, true);
  battle.on('battleEnd', () => {
    const ps = battle.getPlayer(pid);
    if (!ps.temporaryLayers?.[id]) return;
    const ops = S.playerOps(battle, pid).filter(u => !u.bondReserve);
    for (const u of ops) for (const gid of u.def.raw?.garrisonIds || []) {
      const g = S.garrisonRecord(gid);
      if (!g || !['SERVER_CONVERT_TEMP_BOND', 'SERVER_CONVERT_TEMP_BOND_BY_BOND_CHAR'].includes(g.effectKey)) continue;
      const count = g.effectKey === 'SERVER_CONVERT_TEMP_BOND' ? 1 : ops.filter(t => S.unitBonds(t).includes(g.bbStr.bond2)).length;
      const converted = Math.min(ps.temporaryLayers[id], n(g.bb.count) * count);
      if (!(converted > 0)) continue;
      ps.temporaryLayers[id] -= converted;
      ps.bonds[id].layers -= converted;
      battle.addLayers(pid, id, converted, 'garrison', { source: u });
    }
  });
  battle.on('kill', ({ killer }) => {
    if (!members.has(killer)) return;
    let bonus = 0;
    for (const u of members) if (S.onField(u)) for (const gid of u.def.raw?.garrisonIds || []) {
      const g = S.garrisonRecord(gid);
      if (g?.effectKey === 'act3autochess_gar_effect_ursusexbondcnt') bonus += n(g.bb[power ? 'ex_bond_cnt[power]' : 'ex_bond_cnt']);
    }
    battle.addTemporaryLayers(pid, id, n(bb[power ? 'temp_bond_stack_cnt[power]' : 'temp_bond_stack_cnt']) + bonus);
  });
  if (!power) return;
  battle.every(1, () => {
    for (const u of members) if (S.onField(u)) for (const eid of u.blocking || []) {
      const e = typeof eid === 'object' ? eid : battle.units.find(e => e.id === eid);
      if (e?.alive) battle.dealDamage({ source: u, target: e, amount: u.s.atk * (n(bb.atk_scale_base) + n(bb.atk_scale_per_stack) * S.bondLayers(battle, pid, id)),
        type: 'arts', tags: [PREFIX + id] });
    }
  });
  battle.on('hpDamage', c => {
    if (!members.has(c.target) || !(c.amount > 0) || isHpLoss(c.dmg)) return;
    const ratio = Math.min(1, n(bb.damage_one_minus_base) + n(bb.damage_one_minus_per_stack) * S.bondLayers(battle, pid, id));
    const source = c.source, target = c.target;
    reserveTransfer(c, ratio, PREFIX + 'ursus:bleed', amount => {
      let ticks = n(bb.bleed_duration, 10);
      const timer = battle.every(1, () => {
        if (!S.onField(target) || (source && !source.alive) || --ticks < 0) { timer.cancel(); return; }
        battle.dealHPLose({ source: null, target, amount: amount / n(bb.bleed_duration, 10) });
      });
    });
  }, { priority: -2000 });
}

const INSTALLERS = { yanShip: installYan, arcaneShip: installArcane, docShip: installDoc,
  iberiaShip: installIberia, siracusaShip: installSiracusa, kazimierzShip: installKazimierz, ursusShip: installUrsus,
  lethaniaShip: installLethania, kjeragShip: installKjerag, sargonShip: installSargon };
/**
 * The bonds ONLY this season has (炎 / 萨尔贡 / 卡西米尔 … are core bonds of every season, so their ids say nothing
 * about the data a battle runs on). A battle whose bond snapshot carries one of these must run on this season's data.
 */
const THIRD_ONLY_BOND_IDS = new Set(['lethaniaShip', 'ursusShip', 'iberiaShip', 'docShip']);

export function install(battle) {
  // 赛季既看进程级数据（浏览器 shim / 服务端 setData），也看这场战斗自己的数据（battle.data.raw）：
  // 与 content/index.js 的 battleVersionData 同一思路；任何一边缺失都不会让三期盟约实现整批不装。
  const season = battle?.data?.raw?.config?.season ?? S.gameData().config?.season;
  dbg('install:', 'season =', season, '| gameData =', S.gameData().config?.season, '| battleRaw =', battle?.data?.raw?.config?.season, '| players', battle?.players?.length);
  if (season !== 'act3autochess') {
    // 这一场不是三期数据，但盟约快照里却带着三期盟约：说明版本数据集没送到模拟（旧页面、跑在别的版本数据上的
    // host）。以前这里是**静默**的——战斗里三期盟约一条都不生效，却没有任何报错；现在记一条，让
    // battle.errors / m.simErrors / `tools/matchrun.mjs --errors` 看得见。
    const stray = (battle?.players || []).find(p => p && p.bonds
      && Object.entries(p.bonds).some(([id, b]) => b && b.active && THIRD_ONLY_BOND_IDS.has(id)));
    if (stray) {
      const id = Object.entries(stray.bonds).find(([bid, b]) => b && b.active && THIRD_ONLY_BOND_IDS.has(bid))?.[0];
      try {
        battle._handlerError?.('content:bonds', null, new Error(
          `${id} is active but this battle runs on ${JSON.stringify(season ?? null)} data — the version set did not reach the simulation`));
      } catch { /* never throw from a diagnostic */ }
    }
    return;
  }
  for (const p of battle.players) for (const [id, fn] of Object.entries(INSTALLERS)) {
    if (!S.bondActive(battle, p.playerId, id)) continue;
    const bb = id === 'iberiaShip' ? S.buffParams(S.bondRecord(id), 'act3autochess_bond_eff_iberia[enemy]') : rune(id, battle, p.playerId);
    if (bb) fn(battle, p.playerId, bb, new Set(S.bondMembers(battle, p.playerId, id)));
  }
}

export function registerMeta(registry) {
  const payIce = ctx => {
    if (ctx.data.config?.season !== 'act3autochess' || !ctx.bondActive('kjeragShip')) return;
    const p = S.buffParams(ctx.data.bonds.kjeragShip, 'bond_layer_added_reward_equip');
    if (!p || !(p.layer > 0)) return;
    const due = Math.floor(ctx.layers('kjeragShip') / p.layer), key = 'bond:kjerag:ice';
    for (let guard = 0; guard < 100 && ctx.counter(key) < due; guard++) {
      ctx.incCounter(key);
      const id = ctx.rollItem({ pool: p.pool });
      if (id) ctx.grantItem(id, { source: 'bond:kjeragShip' });
    }
  };
  registry.bond('kjeragShip', Object.fromEntries(['onLayers', 'onActiveBonds', 'onRoundStart', 'onPrepStart', 'onPrepEnd', 'onGain'].map(hook => [hook, payIce])));
}
