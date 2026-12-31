// server/sim/content/garrisons/battle.js — IN_BATTLE 特质 (garrisons) of the operators on the field.
//
// Each operator carries `unit.def.raw.garrisonIds` (elite chess carry the `_b` garrisons); the IN_BATTLE ones are
// dispatched here by their effectKey (bbStr.key for battle runes, else effectType — docs/DATA.md §4):
//
//   ADD_BOND            grants `give_garrison_id` to other operators before the first deployment (targets parsed from
//                       the text: 身前一格 / 身前一格【X】/ 自身和身前一格 / 同一行最右边 / 所有【X】). A unit owns a garrison id
//                       at most once (耀骑士临光 already carries the 144/159 it grants to itself). A granted trait keeps
//                       its data cap like a native one: 华法琳's garrison_95 stops at 7 / 14 layers per battle (PRTS 下半
//                       3月27日更新#2: 「从 初始12/精锐24 降低至 初始7/精锐14」; GitHub #175, PR #192 by @kukiC).
//   layer events        act1autochess_gar_event_useskill (skillStart) · _selfkillenemy (kill, every check_cnt) ·
//                       _selfdead (death 'killed'; texts with 替身 watch unit.trait.doll, 傀儡发生替换 uses dollSwap) ·
//                       _consume_ammo (ammoUsed; range_id 0-1 self, 1-1 front tile,
//                       x-5 self + 4 adjacent, pooled counter) · _enemy_abflag_inrange (an enemy in range ENTERS
//                       'freeze', × prob) · act2autochess_gar_event_onstart (every deploy) ·
//                       act2autochess_gar_event_allyenemy_sleepstun_inrange (an enemy or operator in range ENTERS
//                       sleep / stun). "进入…时": re-applying a running status (a refresh) is not a new entry
//                       (engine statusApplied ctx.entered) — except a pulse that re-applies its own short status as a
//                       fresh one (applyStatus `reenter`: 缇缇 S2's sleep ward, DESIGN §24.8).
//                       Targets: bond_by_id / bond_self (own active bonds) / bond_actived_maxstack;
//                       amounts: by_count / by_charcount_samerow / by_charlevel; conditions character_same_row /
//                       character_same_col (≥ check_count incl. self). Gains go through support.gainLayers with
//                       reason 'garrison', source = the trait's owner, cap = max_add_count_per_battle per (instance, bond)
//                       — per instance for bond_actived_maxstack (塑心: the highest bond may change, the cap does not).
//   act1autochess_gar_event_addition_cnt (魔王)  layerGain: a 'garrison' gain whose source stands on the tile in front
//                       of 魔王 (range_id 1-1) — or was knocked out there this instant (幽灵鲨 "被击倒时"; engine ctx.tile)
//                       — gets +extra_cnt per bond (the extra does not count toward the source's per-battle cap).
//   stat traits         GAIN_BUFF (battleRuneKey char_attribute_mul "攻击力和生命值+20%": a rune on the chess's base
//                       attributes, so atkMul / hpMul), attr_common_global_buff (spRecoveryFlat; "+X%" ATK / HP would be
//                       直接乘算), attrByBond ("每叠加N层…+X%": 直接乘算, support directMods),
//                       respawnTimeByBond, attrByBond_add_onstart, ab_damageScaleByBond — layer readers use
//                       floor(Σ layers of the listed ACTIVE bonds / divide_num) and are recomputed after every layer
//                       gain (research 02 §5 [ASSUMED] only active bonds count).
//   hit modifiers       act1autochess_gar_eff_attack_enemy (dmg.amount × atk vs check_tag enemies),
//                       ab_damageScaleByBond (bound / sluggish targets), _chaos (弱点伤害, research 04 glossary:
//                       phys/arts → whichever deals MORE after the engine's mitigation incl. the attacker's DEF/RES
//                       ignore and dealt/taken multipliers; a tie keeps the type).
//   NONE                风丸 "2 copies merge" — prep rule (chess.upgradeNum 2), nothing in battle.
//
// Hooks: priority 0, except 弱点伤害 (damageCalculate, WEAKNESS_PRIORITY −10: decided on the final amount after the ATK
// multipliers). install() registers nothing when no operator carries an IN_BATTLE garrison.

import * as S from '../support/index.js';
import { mitigate, attackInput } from '../../attack.js';
import { frontOf } from '../../dir.js';

const ids = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const EMPTY = Object.freeze([]);

function thirdInScope(it, target) {
  const u = it.unit;
  if (it.bb.use_global_range) return true;
  const dr = Math.abs(target.y - u.y), dc = Math.abs(target.x - u.x);
  switch (it.bbStr.range_id) {
    case '0-1': return target === u;
    case 'x-4': return target !== u && dr <= 1 && dc <= 1;
    case 'x-5': return dr + dc <= 1;
    case '1-1': case '1-5': {
      const [r, c] = frontOf(u.tileR, u.tileC, u.dir);
      return target.tileR === r && target.tileC === c;
    }
    default: return S.inRange(u, target);
  }
}

/** Effect records that read bbStr.bond_id as a *layer source* ("每叠加N层" → triggerThirdBuff's `steps`), never as a
 * target filter: 142_a/b · 144_a/b "使自身及周围四格的干员…" buff every operator in reach. The other records keep the
 * official filter semantic — 146_a/b "使周围八格的【阿戈尔】干员回复N点技力" reads the same field as its filter (same
 * key family), and bbStr.filter_bond_ids is the explicit filter (227_a / 228_b). */
const BOND_ID_IS_LAYER_SOURCE = new Set(['act3autochess_gar_effect_attrbybond_inrange']);

function thirdTargets(battle, it) {
  const filter = it.bbStr.filter_bond_ids || (BOND_ID_IS_LAYER_SOURCE.has(it.key) ? '' : it.bbStr.bond_id);
  const bonds = ids(filter);
  return S.playerOps(battle, it.unit.ownerId).filter(t => thirdInScope(it, t)
    && (!bonds.length || bonds.some(b => S.unitBonds(t).includes(b)))
    && (!it.bb.filter_bond_by_self || (t !== it.unit && S.unitBonds(t).some(b => S.unitBonds(it.unit).includes(b)))));
}

function triggerThirdBuff(battle, it) {
  const bb = it.bb, key = `gar:${it.gid}:${it.unit.id}`;
  const steps = Math.floor(ids(it.bbStr.bond_id).reduce((sum, id) => sum + (S.bondActive(battle, it.unit.ownerId, id) ? S.bondLayers(battle, it.unit.ownerId, id) : 0), 0) / Math.max(1, S.num(bb.denominator, 1)));
  switch (it.key) {
    case 'act3autochess_gar_effect_addsp_inrange':
      // SP gifts go through the skill runtime's gainSp (skills.js): the engine has no addSp, and an optional-call on a
      // missing method threw on every trigger (the whole 技力回复 family was dead, 莎草's 二阶 included).
      for (const t of thirdTargets(battle, it)) if (S.onField(t) && t.skill) t.skill.gainSp(S.num(bb.sp), 'talent');
      break;
    case 'act3autochess_gar_effect_attrbybond_inrange':
      for (const t of thirdTargets(battle, it)) if (S.onField(t)) battle.addBuff(t, { key, duration: S.num(bb.attr_duration, 30),
        mods: S.directMods({ atk: steps * S.num(bb.atk_base) }, { aspd: steps * S.num(bb.attack_speed_base) }) });
      break;
    case 'act3autochess_gar_effect_minus_respawn':
      for (const t of S.playerOps(battle, it.unit.ownerId)) {
        if (S.onField(t) || !(t.respawnAt > battle.time)) continue;
        if (bb.use_to_attackrange && !S.inRange(it.unit, t)) continue;
        const remaining = t.respawnAt - battle.time;
        t.respawnAt = battle.time + Math.max(0, bb.is_ratio ? remaining * S.num(bb.remaining_respawn_time, 1) : remaining - S.num(bb.remaining_respawn_time));
      }
      break;
    case 'act3autochess_gar_effect_bondstackmax':
      for (const t of thirdTargets(battle, it)) {
        t.mem.thirdGarrisonCaps ??= {};
        t.mem.thirdGarrisonCaps[key] = { add: S.num(bb.max_add), factor: S.num(bb.max_factor) };
      }
      break;
    case 'act3autochess_gar_effect_switchcharinhand[trigger]':
      return battle.deployReserve(it.unit, ids(it.bbStr.switch_bond_id)) ? 1 : 0;
    default: return 0;
  }
  return 1;
}

function installThirdTraits(battle, all) {
  // Root effect records execute immediately only when the table explicitly says so;
  // the other effect records are payloads of a separate event rune.
  for (const it of all) if (it.bb.garrison_executed_on_start && !INSTALLERS[it.key]) {
    battle.on('battleStart', () => triggerThirdBuff(battle, it), { once: true });
  }
  const cold = all.filter(it => it.key === 'act3autochess_gar_effect_firstdamgecold');
  const slows = all.filter(it => it.key === 'act3autochess_gar_effect_attackslow_inrange');
  if (cold.length || slows.length) battle.on('damaged', c => {
    if (!c.source || c.target?.side !== 'enemy' || !c.target.alive || !(c.amount > 0) || c.type === 'element') return;
    for (const it of cold) {
      if (it.unit !== c.source) continue;
      it.seen ??= new Set();
      if (it.seen.has(c.target)) continue;
      it.seen.add(c.target);
      battle.applyStatus(c.target, 'cold', { duration: S.num(it.bb.cold), source: it.unit });
    }
    for (const it of slows) {
      if (!S.onField(it.unit) || c.source.ownerId !== it.unit.ownerId || !thirdInScope(it, c.source)) continue;
      const L = ids(it.bbStr.bond_id).reduce((n, id) => n + (S.bondActive(battle, it.unit.ownerId, id) ? S.bondLayers(battle, it.unit.ownerId, id) : 0), 0);
      const slow = Math.floor(L / Math.max(1, S.num(it.bb.denominator))) * S.num(it.bb.numerator);
      battle.addBuff(c.target, { key: `gar:${it.gid}:${it.unit.id}`, duration: S.num(it.bb.slow_duration, 3), mods: { moveMul: Math.max(0, 1 + slow) } });
    }
  });
  const recovery = all.filter(it => it.key === 'act3autochess_gar_effect_block_eprecoverspeed_inrange');
  if (recovery.length) battle.on('tick', ({ dt }) => {
    for (const it of recovery) {
      const L = ids(it.bbStr.bond_id).reduce((n, id) => n + (S.bondActive(battle, it.unit.ownerId, id) ? S.bondLayers(battle, it.unit.ownerId, id) : 0), 0);
      const extra = Math.floor(L / Math.max(1, S.num(it.bb.denominator))) * S.num(it.bb.ep_break_recover_speed_base);
      for (const e of battle.enemies) if (e.alive) for (const buff of e.buffs) {
        if (buff.key === 'erosionBurst' && buff.timeLeft > 0) buff.timeLeft = Math.max(0, buff.timeLeft - extra * dt);
      }
    }
  });
}
/** Status keys for check_ab_flag values used by the data (16 = 冻结). */
const AB_FLAG_STATUS = Object.freeze({ 16: 'freeze' });

function garrisonIdsOf(u) {
  const list = u?.def?.raw?.garrisonIds ?? u?.def?.garrisonIds;
  return Array.isArray(list) ? list : EMPTY;
}

/** 远牙: the trait its own traits grant also gains on body / substitute switches (act2autochess_gar_event_onstart). */
const FAR_TOOTH_CHAR = 'char_430_fartth';
let FAR_TOOTH = null;
let FAR_TOOTH_DATA = null;
const FAR_TOOTH_DEFAULT = Object.freeze(new Set(['garrison_108_a', 'garrison_108_b']));
/**
 * The garrison ids 远牙's own traits grant (bbStr.give_garrison_id): garrison_108_a/b (granted by garrison_148_a/b), or
 * on another version's build (S.isVersionData) the grants found by charId over its official chess records — garrison
 * and chess ids are season-local.
 */
function farToothGrants() {
  const d = S.gameData();
  if (!S.isVersionData(d)) return FAR_TOOTH_DEFAULT;
  if (FAR_TOOTH_DATA !== d) {
    FAR_TOOTH_DATA = d;
    FAR_TOOTH = new Set();
    for (const [id, c] of Object.entries(d.chess || {})) {
      if (c?.charId !== FAR_TOOTH_CHAR || !S.isOfficialId('chess', id) || !Array.isArray(c.garrisonIds)) continue;
      for (const gid of c.garrisonIds) {
        const give = S.garrisonRecord(gid)?.bbStr?.give_garrison_id;
        if (typeof give === 'string' && give) FAR_TOOTH.add(give);
      }
    }
  }
  return FAR_TOOTH;
}

// ---------------------------------------------------------------------------------------------------------------------
// install

export function install(battle) {
  const all = [];
  const owned = new Map(); // unit → Set(garrisonId)
  const add = (unit, g, grantedBy = null) => {
    let set = owned.get(unit);
    if (!set) { set = new Set(); owned.set(unit, set); }
    if (set.has(g.garrisonId)) return null;
    set.add(g.garrisonId);
    const bb = g.bb || {};
    const effects = battle.players.find(p => p.playerId === unit.ownerId)?.playerEffects ?? EMPTY;
    const commandCapBonus = effects.filter(e => e.key === 'command' && e.data?.kind === 'cap' && e.data.uid === unit.uid)
      .reduce((n, e) => n + e.data.round, 0);
    const baseCap = S.num(bb.max_add_count_per_battle);
    const it = {
      unit, g, gid: g.garrisonId, key: g.effectKey, bb, bbStr: g.bbStr || {}, grantedBy,
      cap: baseCap > 0 ? baseCap : Infinity, commandCapBonus, capKey: `gar:${g.garrisonId}:${unit.id}`, cnt: 0, k: -1,
    };
    all.push(it);
    return it;
  };
  for (const u of battle.allyUnits) {
    if (!S.isOp(u)) continue;
    for (const gid of garrisonIdsOf(u)) {
      const g = S.garrisonRecord(gid);
      if (g && g.eventType === 'IN_BATTLE') add(u, g);
    }
  }
  if (!all.length) return;

  const grants = [];
  for (const it of all.slice()) {
    if (it.key !== 'ADD_BOND' && it.g.battleRuneKey !== 'give_garrion_to_front') continue;
    const g2 = S.garrisonRecord(it.bbStr.give_garrison_id ?? it.bbStr.give_garrion_id);
    if (!g2 || g2.eventType !== 'IN_BATTLE') continue;
    for (const t of grantTargets(battle, it)) {
      const got = add(t, g2, it);
      if (got) grants.push(got);
    }
  }

  const by = new Map();
  for (const it of all) {
    let arr = by.get(it.key);
    if (!arr) { arr = []; by.set(it.key, arr); }
    arr.push(it);
  }
  for (const [key, list] of by) {
    const inst = INSTALLERS[key];
    if (inst) inst(battle, list);
  }
  installHitMods(battle, by);
  installReaders(battle, by);
  installThirdTraits(battle, all);

  if (grants.length) {
    battle.on('battleStart', () => {
      for (const it of grants) S.fxOn(battle, 'garrisonGrant', it.unit, `gar:${it.grantedBy.gid}`, it.gid, { from: it.grantedBy.unit.id });
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// ADD_BOND targets (before deployment: home tiles)

function opsOf(battle, pid) {
  const out = [];
  for (const u of battle.allyUnits) if (S.isOp(u) && u.ownerId === pid && !u.removed) out.push(u);
  return out;
}
function opAtHome(battle, pid, r, c) {
  for (const u of battle.allyUnits) if (S.isOp(u) && u.ownerId === pid && !u.removed && u.homeR === r && u.homeC === c) return u;
  return null;
}

function grantTargets(battle, it) {
  const u = it.unit;
  const desc = it.g.desc || '';
  const need = it.bbStr.check_bond_id || null;
  const ok = (t) => !!t && (!need || S.isMember(battle, t, need));
  const front = () => { const [fr, fc] = frontOf(u.homeR, u.homeC, u.dir); return opAtHome(battle, u.ownerId, fr, fc); };
  if (desc.includes('所有')) return opsOf(battle, u.ownerId).filter(ok);
  if (desc.includes('同一行最右边')) {
    let best = null;
    for (const t of opsOf(battle, u.ownerId)) {
      if (t.homeR !== u.homeR) continue;
      // a board position ("最右边" of the player's own board: the mirrored Final Assault right side counts from the left)
      const col = (x) => (x.player && x.player.mirror ? -x.homeC : x.homeC);
      if (!best || col(t) > col(best)) best = t;
    }
    return ok(best) ? [best] : [];
  }
  const out = [];
  if (desc.includes('自身和身前') && ok(u)) out.push(u);
  const f = front();
  if (ok(f)) out.push(f);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// layer gains

function targetBonds(battle, it) {
  const u = it.unit;
  switch (it.bbStr.bond_type) {
    case 'bond_self': return S.unitBonds(u).filter((b) => S.bondActive(battle, u.ownerId, b));
    case 'bond_actived_maxstack': { const b = S.topActiveBond(battle, u.ownerId); return b ? [b] : EMPTY; }
    default: return ids(it.bbStr.bond_id);
  }
}

function amountOf(battle, it) {
  const bb = it.bb;
  switch (it.bbStr.bond_add_type) {
    case 'by_charcount_samerow': return S.rowMates(battle, it.unit).length * S.num(bb.bond_add_count_multi, S.num(bb.bond_add_count, 1));
    case 'by_charlevel': return S.tierOf(it.unit) * S.num(bb.bond_add_count, 1);
    default: return S.num(bb.bond_add_count, 0);
  }
}

function conditionMet(battle, it) {
  const ck = it.bbStr.conditionkey;
  const need = S.num(it.bb.check_count, 0);
  if (ck === 'character_same_row') return S.rowMates(battle, it.unit).length >= need;
  if (ck === 'character_same_col') {
    let n = 0;
    for (const a of battle.allyUnits) if (S.isOp(a) && a.ownerId === it.unit.ownerId && S.onField(a) && a.tileC === it.unit.tileC) n++;
    return n >= need;
  }
  return true;
}

/** Fire a layer-gain garrison instance. Returns the layers added. */
export function fireGain(battle, it) {
  if (!conditionMet(battle, it)) return 0;
  if (it.bbStr.garrison_type === 'garrison_trigger_buff') {
    const g = S.garrisonRecord(it.bbStr.garrison_trigger_buff_garrison_key);
    return g ? triggerThirdBuff(battle, { ...it, g, gid: g.garrisonId, key: g.effectKey, bb: g.bb || {}, bbStr: g.bbStr || {} }) : 0;
  }
  const bonds = targetBonds(battle, it);
  if (!bonds.length) return 0;
  let n = amountOf(battle, it);
  if (it.bb.bond_add_as_tmp) {
    let total = 0;
    for (const id of bonds) total += battle.addTemporaryLayers(it.unit.ownerId, id, n);
    return total;
  }
  // bond_actived_maxstack (塑心 garrison_90 "当前已激活且层数最多的盟约层数+1（每场作战至多10层）"): the cap is the instance's
  // own over the battle, whichever bond is the highest at each gain — per (instance, bond) a change of the highest bond
  // granted a fresh 10 (PR #178 review). The base amount counts toward it (魔王's extra does not, as in gainLayers).
  const bonuses = Object.values(it.unit.mem.thirdGarrisonCaps || {});
  const factor = 1 + bonuses.reduce((n, b) => n + b.factor, 0);
  const flatBonus = bonuses.reduce((n, b) => n + b.add, 0) + (it.commandCapBonus ?? 0);
  const cap = Number.isFinite(it.cap) ? Math.floor(it.cap * factor + flatBonus) : it.cap;
  const whole = it.bbStr.bond_type === 'bond_actived_maxstack' && Number.isFinite(cap);
  if (whole) {
    n = Math.min(Math.floor(n), Math.max(0, Math.floor(cap) - (it.wholeUsed ?? 0)));
    if (!(n > 0)) return 0;
  }
  const added = S.gainLayers(battle, {
    playerId: it.unit.ownerId, bonds, n, requireActive: true, source: it.unit, reason: 'garrison',
    cap: whole ? Infinity : cap, capKey: whole ? null : it.capKey,
  });
  if (whole && added > 0) it.wholeUsed = (it.wholeUsed ?? 0) + n;
  if (added > 0) S.fxOn(battle, 'garrison', it.unit, `gar:${it.gid}`, it.key, { n: added });
  return added;
}

const byUnit = (list) => {
  const m = new Map();
  for (const it of list) {
    let a = m.get(it.unit);
    if (!a) { a = []; m.set(it.unit, a); }
    a.push(it);
  }
  return m;
};

function isFrontOf(holder, u) {
  if (!u || u === holder || u.ownerId !== holder.ownerId || !S.onField(u)) return false;
  const [fr, fc] = frontOf(holder.tileR, holder.tileC, holder.dir);
  return u.tileR === fr && u.tileC === fc;
}
/**
 * 魔王: the gain's source (an operator of the holder's player) stands in front of it. `tile` = the engine's layerGain
 * ctx.tile: where the source stands, or where it was knocked out this very instant (幽灵鲨 "被击倒时" gains fire on death).
 */
function sourceInFront(holder, u, tile) {
  if (!u || u === holder || u.ownerId !== holder.ownerId || !S.isOp(u) || !Array.isArray(tile)) return false;
  const [fr, fc] = frontOf(holder.tileR, holder.tileC, holder.dir);
  return tile[0] === fr && tile[1] === fc;
}
function ammoScope(it, u) {
  const h = it.unit;
  switch (it.bbStr.range_id) {
    case '1-1': return S.onField(h) && isFrontOf(h, u);
    case 'x-5': return u === h || (S.onField(h) && S.onField(u) && u.ownerId === h.ownerId && S.isOp(u) && Math.abs(u.tileR - h.tileR) + Math.abs(u.tileC - h.tileC) === 1);
    default: return u === h;
  }
}

const INSTALLERS = {
  act3autochess_gar_event_battlestart(battle, list) {
    battle.on('battleStart', () => { for (const it of list) if (S.onField(it.unit)) fireGain(battle, it); }, { once: true });
  },
  act3autochess_gar_effect_switchhand_triggergar(battle, list) {
    battle.on('death', ({ unit, reason }) => {
      if (reason !== 'killed') return;
      for (const it of list) if (unit === it.unit) {
        const reserve = battle.deployReserve(unit, ids(it.bbStr.switch_bond_id));
        if (!reserve) continue;
        fireGain(battle, it);
        fireGain(battle, { ...it, unit: reserve, capKey: `${it.capKey}:reserve:${reserve.id}` });
      }
    });
  },
  act3autochess_gar_event_enemy_epbreak_inrange(battle, list) {
    battle.on('elementBurst', ({ target }) => {
      if (target.side !== 'enemy') return;
      for (const it of list) if (S.onField(it.unit) && thirdInScope(it, target)) fireGain(battle, it);
    });
  },
  act3autochess_gar_event_onstart_inrange(battle, list) {
    battle.on('deploy', ({ unit }) => {
      if (!S.isOp(unit)) return;
      for (const it of list) if (S.onField(it.unit) && unit.ownerId === it.unit.ownerId && S.inRange(it.unit, unit)) fireGain(battle, it);
    });
  },
  act1autochess_gar_event_enemykilled_inrange(battle, list) {
    battle.on('death', ({ unit, reason }) => {
      if (unit?.side !== 'enemy' || reason !== 'killed') return;
      for (const it of list) {
        if (!S.onField(it.unit) || !S.inRange(it.unit, unit)) continue;
        it.cnt++;
        if (it.cnt % Math.max(1, S.num(it.bb.kill_count, 1)) === 0) fireGain(battle, it);
      }
    });
  },
  act1autochess_gar_event_recoverhp_enemy_abflag_inrange(battle, list) {
    battle.on('statusApplied', ({ target, status, entered }) => {
      if (!entered || target?.side !== 'enemy') return;
      for (const it of list) {
        if (status !== (AB_FLAG_STATUS[S.num(it.bb.check_ab_flag, 16)] ?? 'freeze') || !S.onField(it.unit) || !S.inRange(it.unit, target)) continue;
        // [ASSUMED] The text only says "数次". One pulse immediately, then two at one-second intervals.
        for (let i = 0; i < 3; i++) battle.after(i, () => {
          if (S.onField(it.unit)) battle.heal({ source: it.unit, target: it.unit, amount: it.unit.s.maxHp * S.num(it.bb.hp_ratio) });
        });
      }
    });
  },
  act1autochess_gar_event_useskill(battle, list) {
    const m = byUnit(list);
    battle.on('skillStart', ({ unit }) => {
      const arr = m.get(unit);
      if (arr) for (const it of arr) fireGain(battle, it);
    });
  },

  act1autochess_gar_event_selfkillenemy(battle, list) {
    const m = byUnit(list);
    for (const it of list) it.allies = /我方干员/.test(it.g.desc || '');
    battle.on('kill', ({ killer, victim }) => {
      const arr = killer ? m.get(killer) : null;
      if (!arr || !victim) return;
      for (const it of arr) {
        if (!(victim.side === 'enemy' || (it.allies && victim.side === 'ally' && victim.kind === 'op'))) continue;
        it.cnt++;
        if (it.cnt % Math.max(1, S.num(it.bb.check_cnt, 1)) === 0) fireGain(battle, it);
      }
    });
  },

  act1autochess_gar_event_selfdead(battle, list) {
    const m = byUnit(list);
    battle.on('death', ({ unit, reason }) => {
      if (reason !== 'killed') return;
      const arr = m.get(unit);
      if (arr) for (const it of arr) fireGain(battle, it);
    });
    // 风丸's third-season trait names a puppet replacement. Count the two actual form switches as they happen.
    const swaps = byUnit(list.filter((it) => it.g.desc?.includes('傀儡发生替换')));
    if (swaps.size) battle.on('dollSwap', ({ unit }) => {
      const arr = swaps.get(unit);
      if (arr) for (const it of arr) fireGain(battle, it);
    });
    const watched = list.filter((it) => it.g.desc?.includes('替身') && !swaps.get(it.unit)?.includes(it));
    if (!watched.length) return;
    for (const it of watched) it.doll = false;
    battle.on('tick', () => {
      for (const it of watched) {
        const u = it.unit;
        const doll = !!u.trait?.doll;
        if (doll === it.doll) continue;
        it.doll = doll;
        if (u.alive && u.deployed) fireGain(battle, it);
      }
    });
  },

  act1autochess_gar_event_consume_ammo(battle, list) {
    battle.on('ammoUsed', ({ unit }) => {
      if (!unit) return;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        if (!ammoScope(it, unit)) continue;
        it.cnt++;
        if (it.cnt % Math.max(1, S.num(it.bb.consume_count, 1)) === 0) fireGain(battle, it);
      }
    });
  },

  act1autochess_gar_event_enemy_abflag_inrange(battle, list) {
    const watched = new Set(list.map((it) => AB_FLAG_STATUS[S.num(it.bb.check_ab_flag, 16)] ?? 'freeze'));
    // "进入冻结时": only a new entry (engine ctx.entered — a refresh of a running freeze is not one)
    battle.on('statusApplied', ({ target, status, entered }) => {
      if (!target || !watched.has(status) || !entered || target.side !== 'enemy') return;
      for (const it of list) {
        if (status !== (AB_FLAG_STATUS[S.num(it.bb.check_ab_flag, 16)] ?? 'freeze')) continue;
        if (!S.onField(it.unit) || !S.inRange(it.unit, target)) continue;
        if (battle.rng() < S.num(it.bb.prob, 1)) fireGain(battle, it);
      }
    });
  },

  act2autochess_gar_event_onstart(battle, list) {
    const m = byUnit(list);
    battle.on('deploy', ({ unit }) => {
      const arr = m.get(unit);
      if (arr) for (const it of arr) fireGain(battle, it);
    });
    // Player-confirmed: 远牙's granted trait also gains on each body / substitute switch (DESIGN §28.5).
    // Restrict this extra trigger to that trait; use its existing amounts, active-bond checks and battle cap.
    const granted = farToothGrants();
    const farTooth = byUnit(list.filter((it) => granted.has(it.gid)));
    if (farTooth.size) battle.on('dollSwap', ({ unit }) => {
      const arr = farTooth.get(unit);
      if (arr) for (const it of arr) fireGain(battle, it);
    });
  },

  act2autochess_gar_event_allyenemy_sleepstun_inrange(battle, list) {
    battle.on('statusApplied', ({ target, status, entered }) => { // "进入沉睡/晕眩时": new entries only (ctx.entered)
      if (!target || (status !== 'sleep' && status !== 'stun') || !entered) return;
      if (!(target.side === 'enemy' || (target.side === 'ally' && target.kind === 'op'))) return;
      for (const it of list) if (S.onField(it.unit) && S.inRange(it.unit, target)) fireGain(battle, it);
    });
  },

  act1autochess_gar_event_addition_cnt(battle, list) {
    battle.on('layerGain', (ctx) => {
      if (ctx.reason !== 'garrison' || !ctx.source) return;
      for (const it of list) {
        const h = it.unit;
        if (h.ownerId !== ctx.playerId || !S.onField(h)) continue;
        if (it.bbStr.range_id && it.bbStr.range_id !== '1-1') continue;
        if (sourceInFront(h, ctx.source, ctx.tile)) ctx.n += S.num(it.bb.extra_cnt, 0);
      }
    });
  },

  // 235 (阿米娅) 「通过卫戍能力或装备提升盟约层数时，每次提升的层数额外+1（不受叠层上限影响）」：同样的 layerGain hook
  // 形状，但任何卫戍/装备引起的增益都算（魔王's act1autochess_gar_event_addition_cnt 只认身前格特质增益）。
  act3autochess_gar_effect_ex_bond_cnt(battle, list) {
    battle.on('layerGain', (ctx) => {
      if (ctx.reason !== 'garrison' && ctx.reason !== 'item') return;
      for (const it of list) {
        const h = it.unit;
        if (h.ownerId !== ctx.playerId || !S.onField(h)) continue;
        ctx.n += S.num(it.bb.extra_cnt, 0);
      }
    });
  },
  GAIN_BUFF(battle, list) {
    for (const it of list) {
      const mods = {};
      if (S.num(it.bb.atk, 0) > 0) mods.atkMul = S.num(it.bb.atk);
      if (S.num(it.bb.max_hp, 0) > 0) mods.hpMul = S.num(it.bb.max_hp);
      if (S.num(it.bb.def, 0) > 0) mods.defMul = S.num(it.bb.def);
      S.passiveBuff(battle, it.unit, `gar:${it.gid}`, mods);
    }
  },

  attr_common_global_buff(battle, list) {
    for (const it of list) {
      const mods = {};
      if (S.num(it.bb.sp_recovery_per_sec, 0)) mods.spRecoveryFlat = S.num(it.bb.sp_recovery_per_sec);
      Object.assign(mods, S.directMods({ atk: S.num(it.bb.atk, 0), hp: S.num(it.bb.max_hp, 0) }));
      if (S.num(it.bb.attack_speed, 0)) mods.aspd = S.num(it.bb.attack_speed);
      S.passiveBuff(battle, it.unit, `gar:${it.gid}`, mods);
    }
  },

  // grants are resolved in install(); 风丸's rule lives in the prep economy
  ADD_BOND() {},
  NONE() {},
};

// ---------------------------------------------------------------------------------------------------------------------
// layer readers (每叠加N层)

const READERS = new Set([
  'act1autochess_gar_eff_attrByBond', 'act1autochess_gar_eff_respawnTimeByBond',
  'act2autochess_gar_eff_attrByBond_add_onstart', 'act2autochess_gar_eff_ab_damageScaleByBond',
]);

/** floor(Σ layers of the listed active bonds / divide_num). */
export function stepsOf(battle, it) {
  const div = Math.max(1, S.num(it.bb.divide_num, 1));
  let sum = 0;
  for (const b of it.bonds ?? (it.bonds = ids(it.bbStr.bond_id))) if (S.bondActive(battle, it.unit.ownerId, b)) sum += S.bondLayers(battle, it.unit.ownerId, b);
  return Math.floor(sum / div);
}

function attrMods(bb, k) {
  // "每叠加N层，本干员攻击力+X%": a 直接乘算 bonus like every other "+X%" of the 卫戍 systems (support directMods)
  const m = S.directMods({ atk: S.num(bb.atk, 0) * k, hp: S.num(bb.max_hp, 0) * k, def: S.num(bb.def, 0) * k });
  if (S.num(bb.attack_speed, 0)) m.aspd = S.num(bb.attack_speed) * k;
  if (S.num(bb.hp_recovery_per_sec, 0)) m.hpRegen = S.num(bb.hp_recovery_per_sec) * k;
  if (S.num(bb.sp_recovery_per_sec, 0)) m.spRecoveryFlat = S.num(bb.sp_recovery_per_sec) * k;
  return m;
}

function applyReader(battle, it) {
  const k = stepsOf(battle, it);
  if (k === it.k) return;
  it.k = k;
  const u = it.unit;
  const key = `gar:${it.gid}`;
  switch (it.key) {
    case 'act1autochess_gar_eff_attrByBond':
      if (k > 0) S.passiveBuff(battle, u, key, attrMods(it.bb, k));
      else battle.removeBuff(u, key);
      break;
    case 'act1autochess_gar_eff_respawnTimeByBond':
      // 耀骑士临光's 144: −1.5 % / −3 % per 3 卡西米尔 layers with no minimum in the blackboard (divide_num, respawn_time
      // only) — clamped at 0 like every other redeploy multiplier, so a knock-out timer can reach 0 s (GitHub #370;
      // until 0.2.1 a 0.05 floor kept it at 5 % of the base time from 192 layers, 96 for the elite)
      if (k > 0) S.passiveBuff(battle, u, key, { redeployMul: Math.max(0, 1 + S.num(it.bb.respawn_time, 0) * k) });
      else battle.removeBuff(u, key);
      break;
    case 'act2autochess_gar_eff_attrByBond_add_onstart': {
      const b = u.findBuff(key);
      if (b && b.timeLeft > 0) onstartBuff(battle, it, b.timeLeft);
      break;
    }
    default: break; // damageScale reads it.k in the hit hook
  }
}

function onstartBuff(battle, it, duration) {
  const k = Math.max(0, it.k);
  const key = `gar:${it.gid}`;
  if (!(k > 0) || !(duration > 0)) { battle.removeBuff(it.unit, key); return; }
  battle.addBuff(it.unit, { key, duration, refresh: 'replace', mods: { atkFlat: S.num(it.bb.atk, 0) * k, hpFlat: S.num(it.bb.max_hp, 0) * k } });
}

function installReaders(battle, by) {
  const list = [];
  for (const key of READERS) for (const it of by.get(key) ?? EMPTY) list.push(it);
  if (!list.length) return;
  const recompute = () => { for (const it of list) applyReader(battle, it); };
  recompute();
  let pending = false;
  battle.on('layerGain', () => {
    if (pending) return;
    pending = true;
    battle.after(0, () => { pending = false; recompute(); });
  });
  const onstart = by.get('act2autochess_gar_eff_attrByBond_add_onstart');
  if (onstart) {
    const m = byUnit(onstart);
    battle.on('deploy', ({ unit }) => {
      const arr = m.get(unit);
      if (!arr) return;
      for (const it of arr) { it.k = stepsOf(battle, it); onstartBuff(battle, it, S.num(it.bb.duration, 0)); }
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// hit modifiers

/**
 * 弱点伤害 (research 04 §glossary: "each hit is dealt as whichever of physical/arts yields MORE damage against that
 * target's DEF/RES"): the engine's own mitigation formula incl. the attacker's DEF/RES ignore stats; a tie keeps the
 * original type.
 */
export function weaknessType(source, target, dmg) {
  const ss = source && source.s ? source.s : null;
  const ign = {
    defIgnorePct: S.num(dmg.defIgnorePct, 0) + (ss ? S.num(ss.defIgnorePct, 0) : 0),
    defIgnoreFlat: S.num(dmg.defIgnoreFlat, 0) + (ss ? S.num(ss.defIgnoreFlat, 0) : 0),
    resIgnorePct: S.num(dmg.resIgnorePct, 0) + (ss ? S.num(ss.resIgnorePct, 0) : 0),
    resIgnoreFlat: S.num(dmg.resIgnoreFlat, 0) + (ss ? S.num(ss.resIgnoreFlat, 0) : 0),
  };
  const ts = target.s;
  // Native weakness theory includes ATK/scales/additions/penetration, not source damage or injury multipliers.
  const ph = mitigate(attackInput(dmg.amount, 'phys', ts), 'phys', ts, ign);
  const ar = mitigate(attackInput(dmg.amount, 'arts', ts), 'arts', ts, ign);
  if (ar > ph + 1e-9) return 'arts';
  if (ph > ar + 1e-9) return 'phys';
  return dmg.type;
}
const bound = (t) => !!(t.s && t.s.flags && t.s.flags.bind) || !!t.findBuff('bind');

/** Priority of the 弱点伤害 conversion: after default-priority source calculation modifiers, so the scaled input decides. */
export const WEAKNESS_PRIORITY = -10;

function installHitMods(battle, by) {
  const m = new Map();
  const push = (it, kind) => {
    let a = m.get(it.unit);
    if (!a) { a = []; m.set(it.unit, a); }
    a.push({ it, kind });
  };
  for (const it of by.get('act1autochess_gar_eff_attack_enemy') ?? EMPTY) push(it, 'tag');
  for (const it of by.get('act2autochess_gar_eff_ab_damageScaleByBond') ?? EMPTY) push(it, 'ab');
  if (m.size) {
    battle.on('hit', ({ source, target, dmg }) => {
      const arr = source ? m.get(source) : null;
      if (!arr || !target || target.side !== 'enemy' || !dmg || dmg.type === 'element') return;
      for (let i = 0; i < arr.length; i++) {
        const { it, kind } = arr[i];
        if (kind === 'tag') {
          // an ATK multiplier: fixed-value DoT ticks are not ATK-based
          if (Array.isArray(dmg.tags) && dmg.tags.includes('dot')) continue;
          const tags = target.def && target.def.tags;
          if (Array.isArray(tags) && tags.includes(it.bbStr.check_tag)) dmg.amount *= S.num(it.bb.atk, 1);
        } else if (it.k > 0) {
          const hit = (S.num(it.bb.check_ab_flag, 0) && bound(target)) || (S.num(it.bb.check_sluggish, 0) && !!target.findBuff('sluggish'));
          if (hit) dmg.mul = S.num(dmg.mul, 1) * (1 + S.num(it.bb.damage_scale_per_stack, 0) * it.k);
        }
      }
    });
  }
  const chaos = new Set((by.get('act1autochess_gar_eff_chaos') ?? EMPTY).map((it) => it.unit));
  if (chaos.size) {
    battle.on('damageCalculate', ({ source, target, dmg }) => {
      if (!source || !chaos.has(source) || !target || target.side !== 'enemy' || !dmg) return;
      if (dmg.type === 'phys' || dmg.type === 'arts') dmg.type = weaknessType(source, target, dmg);
    }, { priority: WEAKNESS_PRIORITY });
  }
}
