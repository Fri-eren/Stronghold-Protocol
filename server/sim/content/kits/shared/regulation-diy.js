import { bodyInRange } from '../../../body.js';
import { COLS, TICK } from '../../../constants.js';
import { weaknessRetype } from '../../items/battle.js';
import { chargeKind, gridOf, kitSkills } from './version.js';
import { batMod, num, talentBb, talentGrid } from './tier1.js';

const live = unit => unit.alive && unit.deployed;
const foes = (battle, unit) => battle.enemiesInKeys(unit.rangeKeys, unit, { canHitFly: true });
const hit = (battle, source, target, scale, type = 'arts', ignoreSleep = false) => battle.dealDamage({
  source, target, amount: source.s.atk * scale, type, isSkill: true, ignoreSleep,
});
const active = (unit, suffix) => unit.skill?.active && unit.skill.id.endsWith(suffix);
const fx = (battle, kind, unit, target = unit, extra = {}) => battle.fx(kind, {
  id: unit.id, target: target.id, x: target.x, y: target.y, ...extra,
});
const SEES = new Set(['char_4217_makoto', 'char_4218_aigis', 'char_4219_yukari', 'char_4220_kormr']);
const MUJICA = new Set(['char_4182_oblvns', 'char_4183_mortis', 'char_4184_dolris', 'char_4185_amoris', 'char_4186_tmoris']);
const feverByPlayer = new WeakMap();
const FEVER_MAX = 450;
const FEVER_DURATION = 20;

function feverOf(battle, unit) {
  const player = unit.player;
  let state = feverByPlayer.get(player);
  if (state) return state;
  const members = () => battle.allyUnits.filter(a => a.player === player && live(a) && MUJICA.has(a.def.charId));
  state = { ends: 0, points: 0, down: new Set(), active: () => battle.time < state.ends, members };
  const owner = unit.ownerId;
  let musicWindow = null;
  const music = (ending = false) => {
    if (!musicWindow || musicWindow.closed) return;
    const playing = members().filter(a => {
      const sk = a.skill;
      return sk?.active || (a.canAct && (sk?.id === 'skchr_oblvns_2'
        || battle.time - (sk?.lastStart ?? -Infinity) <= a.s.interval + 0.2));
    });
    if (ending || !state.active() || !playing.length) {
      musicWindow.closed = true;
      battle.fx('mujicaMusicEnd', { owner, window: musicWindow.start });
      return;
    }
    const vocal = new Set(playing.filter(a => musicWindow.singers.has(a.id)).map(a => a.def.charId)).size === MUJICA.size;
    if (vocal === musicWindow.vocal && battle.time < musicWindow.next) return;
    musicWindow.vocal = vocal;
    musicWindow.next = battle.time + 1;
    battle.fx('mujicaMusic', { owner, window: musicWindow.start, elapsed: battle.time - musicWindow.start,
      remaining: state.ends - battle.time, vocal });
  };
  feverByPlayer.set(player, state);
  battle.on('skillStart', ({ unit: caster, skill, reason }) => {
    if (caster.player !== player || !MUJICA.has(caster.def.charId)) return;
    if (state.active()) {
      if (reason === 'fever') musicWindow?.singers.add(caster.id);
      return;
    }
    if (!skill.manual || reason === 'fever' || state.points < FEVER_MAX) return;
    state.points = 0;
    state.ends = battle.time + FEVER_DURATION;
    musicWindow = { start: battle.time, next: battle.time, vocal: false, closed: false, singers: new Set([caster.id]) };
    for (const a of members()) fx(battle, 'mujicaFever', a, a, { dur: FEVER_DURATION });
    music();
    battle.after(FEVER_DURATION, () => {
      music(true);
      for (const a of state.down) if (live(a)) battle.retreat(a, { reason: 'retreat', dying: true });
      state.down.clear();
    });
  });
  battle.every(0.2, () => {
    if (!state.active()) return;
    for (const a of members()) {
      const sk = a.skill;
      if (!sk || sk.active || !a.canAct || a.s.flags.silence || sk.id === 'skchr_oblvns_2'
          || battle.time < (sk.nextCastAt ?? 0)) continue;
      sk.activate('fever', { free: true });
    }
    music();
  });
  battle.on('battleEnd', () => music(true));
  return state;
}

function chargeFever(state, count) {
  if (!state.active()) state.points = Math.min(FEVER_MAX, state.points + num(count));
}

function crow(_bb, chess, def) {
  const talent = talentBb(chess);
  return {
    ...kitSkills(chess, def, (id, rec, bb) => id.endsWith('_1')
      ? { kind: 'instant', attack: { atkScale: bb.atk_scale, hits: 2 } }
      : { kind: 'duration', mods: { atkPct: bb.atk, batPct: batMod(bb.base_attack_time, chess) }, attack: {} }),
    install(battle, unit) {
      let stacks = 0;
      battle.on('kill', ({ killer, victim }) => {
        if (killer !== unit || victim.side !== 'enemy' || stacks >= talent.max_stack_cnt) return;
        stacks++;
        battle.addBuff(unit, { key: 'crow:tempo', persist: true, refresh: 'replace', mods: { aspd: stacks * talent.attack_speed } });
      }, { owner: unit });
      battle.on('damageCalculate', ({ source, target, dmg }) => {
        if (source !== unit || !dmg.isAttack || !dmg.isSkill || !active(unit, '_2') || target.hpRatio >= unit.skill.bb.hp_ratio) return;
        dmg.amount += dmg.amount * unit.skill.bb['crow_s_2[atk].atk'] / (1 + unit.skill.bb.atk);
      }, { owner: unit });
    },
  };
}

function morpheus(_bb, chess, def) {
  const tokenId = 'token_10073_morphs_ghost';
  const talent = talentBb(chess);
  const collision = talentBb(chess, 1);
  const ghosts = (battle, unit) => battle.allyUnits.filter(t => t.ownerUnit === unit && t.defId === tokenId && live(t));
  const isGhost = (t, unit) => t?.ownerUnit === unit && t.defId === tokenId;
  const nightmare = new Set();
  const pierce = new WeakMap();
  const collisionTargets = new WeakSet();
  let fallen = 0;
  function summon(battle, unit, preferred, stackIfFull = false) {
    const extra = unit.skill?.active ? num(unit.skill.bb['talent@skill_token_cnt_add']) : 0;
    if (!live(unit)) return;
    const existing = ghosts(battle, unit);
    if (existing.length < num(talent.max_token_cnt) + extra) {
      const keys = new Set([preferred, ...unit.rangeKeys]);
      for (const key of keys) {
        if (!Number.isInteger(key)) continue;
        const row = Math.floor(key / COLS), col = key % COLS;
        if (!battle.grid.canStand(row, col) || battle.grid.isObstacle(row, col) || battle.isReservedTile(row, col)) continue;
        if (battle.spawnToken(unit, tokenId, row, col, { stats: { blockCnt: num(talent.block_cnt, 1) } })) return;
      }
    }
    if (!stackIfFull) return;
    const candidate = existing.find(t => t.hp > 0 && !t.hasBuff('morphs:stack'));
    if (candidate) battle.addBuff(candidate, { key: 'morphs:stack', mods: { blockCnt: 1 }, visible: true });
  }
  function sleep(battle, unit, target, bb) {
    if (target.hp > 0 && battle.rng.chance(bb['attack@sleep_prob'])) {
      battle.applyStatus(target, 'sleep', { duration: bb['attack@sleep'], source: unit });
    }
  }
  function addNightmare(battle, unit, target) {
    if (nightmare.has(target)) return;
    nightmare.add(target);
    summon(battle, unit, target.tileR * COLS + target.tileC);
  }
  return {
    trait: {
      hitSleep: chess.skill?.skillId === 'skchr_morphs_1',
      extraEnemyTargets: (battle, unit, profile) => ghosts(battle, unit).flatMap(t => battle.blockedTargets(t, profile, unit)),
    },
    ...kitSkills(chess, def, (id, rec, bb) => {
      if (id.endsWith('_1')) return {
        kind: chargeKind(rec),
        onStart({ battle, unit }) {
          const scale = bb.base_atk_scale * (1 + Math.min(fallen, bb.max_stack_cnt) * bb.extra_atk_scale);
          fallen = 0;
          const targets = battle.enemiesInKeys(unit.rangeKeys, unit, { canHitFly: true, hitSleep: true });
          for (const target of [...targets, ...ghosts(battle, unit).filter(t => bodyInRange(t, unit.rangeKeySet))]) {
            fx(battle, 'ghostBurst', unit, target);
            hit(battle, unit, target, scale, 'arts', true);
          }
        },
      };
      if (id.endsWith('_2')) return {
        kind: 'duration', mods: { atkPct: bb.atk, aspd: bb.attack_speed },
        targeting: { maxTargets: bb['attack@max_target'] },
        attack: { hitSleep: true, onEachHit({ battle, unit, target, dealt }) {
          if (dealt > 0) sleep(battle, unit, target, bb);
        } },
        onTick({ battle, unit }) {
          for (const target of battle.enemies) {
            if (target.s.flags.sleep && live(target) && bodyInRange(target, unit.rangeKeySet)) addNightmare(battle, unit, target);
          }
          for (const target of nightmare) {
            if (target.s.flags.sleep && live(target)) continue;
            nightmare.delete(target);
            if (!live(target)) continue;
            fx(battle, 'nightmareWake', unit, target);
            for (const nearby of battle.foesInRadius(target.x, target.y, 1.5)) hit(battle, unit, nearby, bb['attack@wake_atk_scale']);
          }
        },
        onEnd() { nightmare.clear(); },
      };
      return {
        kind: 'duration', mods: { atkPct: bb.atk },
        targeting: { maxTargets: bb['attack@max_target'], rangeGrid: gridOf(rec) },
        attack: { atkScale: bb['attack@atk_scale'], hitSleep: true,
          onEachHit({ battle, unit, target, kind }) {
            if (kind !== 'main') return;
            const adjacent = ghosts(battle, unit).filter(t => {
              const x = t.x - target.x, y = t.y - target.y;
              return x * x + y * y <= 1;
            });
            for (const nearby of [...battle.foesInRadius(target.x, target.y, 1), ...adjacent]) {
              if (nearby !== target) hit(battle, unit, nearby, bb['attack@splash_atk_scale'], 'arts', true);
            }
          } },
        onStart({ battle, unit }) {
          for (let i = 0; i < bb.spawn_cnt_start; i++) summon(battle, unit);
        },
      };
    }),
    install(battle, unit) {
      battle.on('kill', ({ killer, victim }) => {
        if (victim.side === 'enemy' && bodyInRange(victim, unit.rangeKeySet)) {
          summon(battle, unit, victim.tileR * COLS + victim.tileC, true);
        }
        if (!live(unit) || !isGhost(victim, unit)) return;
        fallen++;
        const candidates = battle.foesInRadius(victim.x, victim.y, num(collision.range_radius))
          .filter(t => !collisionTargets.has(t));
        if (candidates.length && collision.interval > 0) {
          const target = candidates[battle.rng.int(candidates.length)];
          collisionTargets.add(target);
          for (let time = collision.interval; time <= collision.damage_duration + 1e-9; time += collision.interval) {
            battle.after(time, () => { if (live(unit) && live(target)) hit(battle, unit, target, collision.damage_scale); }, { owner: unit });
          }
          battle.after(collision.damage_duration, () => collisionTargets.delete(target), { owner: unit });
        }
        if (battle.rng.chance(num(killer === unit ? talent.spawn_prob_morphs : talent.spawn_prob))) {
          battle.after(TICK, () => summon(battle, unit, victim.tileR * COLS + victim.tileC), { owner: unit });
        }
        if (active(unit, '_3') && battle.rng.chance(unit.skill.bb['talent@skill_spawn_prob'])) {
          battle.after(TICK, () => summon(battle, unit), { owner: unit });
        }
      }, { owner: unit });
      battle.on('fatal', c => {
        if (!isGhost(c.unit, unit) || c.prevented || !c.unit.hasBuff('morphs:stack')) return;
        battle.removeBuff(c.unit, 'morphs:stack');
        c.unit.hp = c.unit.s.maxHp;
        c.prevented = true;
        if (battle.rng.chance(num(talent.spawn_prob))) battle.after(TICK, () => summon(battle, unit, null, true), { owner: unit });
      }, { owner: unit });
      battle.on('damaged', ({ source, target, amount }) => {
        if (!live(unit) || !isGhost(source, unit) || target.side !== 'enemy' || !(amount > 0)) return;
        const max = num(collision['morphs_t_2[penetrate].max_stack_cnt']);
        pierce.set(target, Math.min(max, (pierce.get(target) ?? 0) + 1));
        if (active(unit, '_2')) sleep(battle, unit, target, unit.skill.bb);
      }, { owner: unit });
      battle.on('hit', ({ source, target, dmg }) => {
        if (source !== unit || target.side !== 'enemy' || dmg.type !== 'arts') return;
        dmg.resIgnoreFlat += (pierce.get(target) ?? 0) * num(collision.pen_per_stack);
        if (isGhost(target.blockedBy, unit)) dmg.amount *= num(chess.trait?.bb?.atk_scale, 1);
        if (active(unit, '_2') || active(unit, '_3')) dmg.ignoreSleep = true;
      }, { owner: unit });
      battle.on('hpDamage', c => {
        if (c.target !== unit || !active(unit, '_3') || !['phys', 'arts'].includes(c.dmg.type)) return;
        const guardian = ghosts(battle, unit).sort((a, b) => a.hp - b.hp || a.id - b.id)[0];
        if (!guardian) return;
        const bb = unit.skill.bb;
        const incoming = c.amount;
        c.amount -= incoming * bb.damage_morphs_resistance;
        battle.dealHPLose({ source: c.source, target: guardian, amount: incoming * bb.damage_ghost_scale });
      }, { owner: unit });
    },
  };
}

function makoto(bb, chess, def) {
  const first = talentBb(chess), second = talentBb(chess, 1);
  const area = talentGrid(chess) ?? chess.trait?.rangeGrid;
  const selected = chess.skill?.skillId;
  const healer = selected?.endsWith('_1');
  const dual = selected?.endsWith('_3');
  const formName = healer ? 'Stand_S1' : dual ? 'Stand_S3_1' : 'Stand_S2';
  const profile = { dmgType: 'arts', canHitFly: !healer, atkScale: bb['attack@atk_scale'], maxTargets: num(bb['attack@max_target'], 1) };
  return {
    ...kitSkills(chess, def, () => ({ kind: 'instant', onStart({ battle, unit }) {
      if (unit.form === 'Stand_S3_1' && !unit.trait.dollSwitching) battle.emit('makotoPersona', { unit });
      else battle.emit('dollSwitch', { unit, reason: 'skill', done: false });
    } })),
    trait: { dollForm: formName },
    install(battle, unit) {
      let original, originalRange;
      const key = 'makoto:persona';
      const restore = () => {
        if (!original) return;
        unit.profile = original;
        unit.rangeGrid = originalRange;
        battle.refreshRange(unit);
        battle.removeBuff(unit, key);
        original = null;
      };
      const switchPersona = () => {
        if (!dual || unit.form !== 'Stand_S3_1' || unit.trait.dollSwitching) return false;
        const substitute = unit.findBuff('trait:substitute');
        if (!substitute) return false;
        unit.form = 'Stand_S3_2';
        unit.profile = { ...unit.profile, noAttack: true };
        substitute.mods.blockCnt = bb['attack@block_cnt'] - unit.base.blockCnt;
        unit.markDirty();
        unit.hp = unit.s.maxHp;
        unit.skill.sp = 0;
        unit.skill.charges = 0;
        fx(battle, 'personaChange', unit, unit, { form: unit.form });
        return true;
      };
      battle.on('makotoPersona', ({ unit: changed }) => { if (changed === unit) switchPersona(); }, { owner: unit });
      battle.on('fatal', c => {
        if (c.unit === unit && !c.prevented && switchPersona()) c.prevented = true;
      }, { owner: unit, priority: -90 });
      battle.on('dollSwap', ({ unit: changed, form }) => {
        if (changed !== unit) return;
        if (form === 'doll') {
          original = unit.profile;
          originalRange = unit.rangeGrid;
          unit.profile = { ...original, ...profile };
          unit.rangeGrid = gridOf(chess.skill) ?? originalRange;
          battle.refreshRange(unit);
          battle.addBuff(unit, { key, mods: {
            atkPct: num(first.atk), hpPct: num(first.max_hp ?? first.max_hp_t1) + num(chess.trait?.bb?.max_hp),
            batPct: num(first.base_attack_time) / unit.base.bat, aspd: num(bb['talent@attack_speed']),
          } });
          for (const target of battle.unitsInGrid(unit, area ?? unit.liveRangeGrid, { side: 'enemy' })) {
            battle.applyStatus(target, 'sluggish', { duration: num(first.sluggish), source: unit });
          }
          fx(battle, 'personaStart', unit);
        } else {
          restore();
          fx(battle, 'personaFinish', unit);
          for (const member of battle.allyUnits) {
            if (!live(member) || member.ownerId !== unit.ownerId || !SEES.has(member.def.charId)) continue;
            for (const target of battle.unitsInGrid(member, talentGrid(chess, 1) ?? unit.liveRangeGrid, { side: 'enemy' })) {
              hit(battle, unit, target, num(second.atk_scale), 'true');
            }
          }
        }
      }, { owner: unit });
      battle.on('death', ({ unit: dead }) => {
        if (dead === unit) restore();
      }, { owner: unit });
      if (healer || dual) battle.every(TICK, () => {
        if (!live(unit) || !unit.trait.doll || unit.trait.dollSwitching) return;
        const injured = battle.injuredAlliesInKeys(unit.rangeKeys, unit);
        if (healer) {
          const heal = injured.some(a => a.hpRatio <= 0.5);
          unit.profile.dmgType = heal ? 'heal' : 'arts';
          unit.profile.heal = heal ? { mode: 'single', maxTargets: 1 } : null;
          unit.profile.healScale = bb['attack@heal_scale'];
          return;
        }
        if (unit.form !== 'Stand_S3_2' || battle.time < (unit.mem.makotoHealAt ?? 0)) return;
        unit.mem.makotoHealAt = battle.time + bb['attack@interval'];
        for (const ally of battle.allyUnits) if (live(ally) && unit.rangeKeySet.has(ally.tileR * COLS + ally.tileC)) {
          battle.addBuff(ally, { key: `makoto:dodge:${unit.id}`, source: unit, duration: bb['attack@interval'] + TICK,
            mods: { dodgePhys: bb['attack@prob'], dodgeArts: bb['attack@prob'] } });
        }
        for (const target of injured.slice(0, bb['attack@max_target_heal'])) {
          battle.heal({ source: unit, target, amount: unit.s.atk * bb['attack@heal_scale'] });
          fx(battle, 'personaHeal', unit, target);
        }
      }, { owner: unit });
      if (dual) battle.on('hit', ({ source, target, dmg }) => {
        if (source === unit && unit.form === 'Stand_S3_1' && dmg.isAttack) weaknessRetype(dmg, unit, target);
      }, { owner: unit });
      if (bb['attack@fear']) {
        battle.on('damaged', ({ source, target, dmg }) => {
          if (source !== unit || !unit.trait.doll || !dmg?.isAttack || target.hp <= 0) return;
          if (battle.rng.chance(bb['attack@prob'])) battle.applyStatus(target, 'fear', { duration: bb['attack@fear'], source: unit });
          if (target.s.flags.fear && target.hp < unit.s.atk * bb['attack@kill_atk_scale']) {
            battle.dealDamage({ source: unit, target, amount: bb['attack@kill_damage'], type: 'true', isSkill: true });
          }
        }, { owner: unit });
      }
    },
  };
}

function oblvns(_bb, chess, def) {
  const notes = talentBb(chess), band = talentBb(chess, 1);
  const noteEnds = [];
  const playNote = (battle, unit, target, i, scale) => {
    const dur = 0.25 + i * 0.035;
    noteEnds.push(battle.time + dur);
    fx(battle, `mujicaNote${i}`, unit, target, { dur, fx0: unit.x, fy0: unit.y });
    battle.after(dur, () => { if (live(unit) && live(target)) hit(battle, unit, target, scale); }, { owner: unit });
  };
  const setTimbre = (battle, unit, bb, organ) => {
    unit.mem.oblvnsOrgan = organ;
    unit.form = organ ? 'S2_AttackSpeed' : 'S2_Atk';
    unit.profile.dmgType = organ ? 'arts' : 'phys';
    battle.addBuff(unit, { key: 'oblvns:timbre', refresh: 'replace', mods: organ ? { aspd: bb['attack@attack_speed'] } : { atkPct: bb['attack@atk'] } });
    fx(battle, 'mujicaTimbre', unit, unit, { form: unit.form });
  };
  const skills = kitSkills(chess, def, (id, rec, bb) => {
    if (id.endsWith('_1')) return { kind: chargeKind(rec), onStart({ battle, unit }) {
      const target = foes(battle, unit)[0];
      if (!target) return;
      for (let i = 1; i <= 8; i++) {
        playNote(battle, unit, target, i, bb[i === 1 ? 'atk_scale' : `atk_scale_${i}`]);
      }
    } };
    if (id.endsWith('_2')) return { kind: 'instant', onStart({ battle, unit }) {
      setTimbre(battle, unit, bb, !unit.mem.oblvnsOrgan);
    } };
    return { kind: 'duration', targeting: { rangeGrid: gridOf(rec), priority: 'highRes' }, attack: {
      hits: 2, atkScale: bb['attack@atk_scale'], dmgType: 'phys',
    }, onAttack({ battle, unit }) {
      const target = foes(battle, unit).sort((a, b) => b.s.def - a.s.def || a.id - b.id)[0];
      if (!target) return;
      noteEnds.push(battle.time + 0.3, battle.time + 0.4);
      for (const delay of [0.3, 0.4]) {
        fx(battle, 'mujicaOrgan', unit, target, { dur: delay, fx0: unit.x, fy0: unit.y });
        battle.after(delay, () => { if (live(unit) && live(target)) hit(battle, unit, target, bb['attack@atk_scale']); }, { owner: unit });
      }
    } };
  });
  return { ...skills, install(battle, unit) {
    const state = feverOf(battle, unit);
    const slot2 = skills.sid?.endsWith('_2');
    battle.on('deploy', ({ unit: deployed }) => {
      if (deployed === unit && slot2) setTimbre(battle, unit, unit.skill.bb, false);
    }, { owner: unit });
    battle.on('attack', ({ attacker }) => {
      if (attacker !== unit) return;
      noteEnds.push(battle.time + num(notes.delay, 1));
    }, { owner: unit });
    battle.on('hit', ({ source, target, dmg }) => {
      if (!live(unit) || source?.player !== unit.player || !MUJICA.has(source.def.charId) || target.side !== 'enemy') return;
      const count = Math.min(num(notes.max_cnt), noteEnds.filter(t => t > battle.time - TICK).length);
      dmg.defIgnorePct += count * num(notes.def_penetrate_ratio);
      dmg.resIgnorePct += count * num(notes.magic_resist_penetrate_ratio);
    }, { owner: unit });
    battle.on('damaged', ({ source, target, amount }) => {
      if (source === unit && target.side === 'enemy' && amount > 0) chargeFever(state, band.cnt);
    }, { owner: unit });
    battle.on('fatal', c => {
      if (c.prevented || !live(unit) || !active(unit, '_3') || !state.active()
          || c.unit.player !== unit.player || !MUJICA.has(c.unit.def.charId)) return;
      c.prevented = true;
      state.down.add(c.unit);
    }, { owner: unit });
    battle.every(0.25, () => {
      if (!live(unit)) return;
      for (let i = noteEnds.length - 1; i >= 0; i--) if (noteEnds[i] <= battle.time) noteEnds.splice(i, 1);
      if (slot2) {
        const organ = unit.mem.oblvnsOrgan;
        const form = state.active() ? (organ ? 'S2_Fever_Mag' : 'S2_Fever') : (organ ? 'S2_AttackSpeed' : 'S2_Atk');
        unit.profile.hits = state.active() ? 2 : 1;
        if (form !== unit.form) {
          unit.form = form;
          fx(battle, 'mujicaTimbre', unit, unit, { form });
        }
      }
      const base = new Set(unit.baseRangeKeys);
      const keys = new Set();
      for (const a of state.members()) if (a !== unit && a.rangeKeys.some(k => base.has(k))) {
        for (const k of a.baseRangeKeys) keys.add(k);
      }
      battle.setExtraRange(unit, keys);
      for (const a of battle.allyUnits) if (live(a) && unit.rangeKeySet.has(a.tileR * COLS + a.tileC)) {
        battle.addBuff(a, { key: `mujica:tempo:${unit.id}`, source: unit, duration: 0.3, refresh: 'replace', mods: { aspd: num(band.attack_speed) } });
      }
    }, { owner: unit });
  } };
}

function mortis(_bb, chess, def) {
  const talent = talentBb(chess);
  const band = talentBb(chess, 1);
  return {
    ...kitSkills(chess, def, (id, rec, bb) => id.endsWith('_1') ? {
      kind: 'duration', mods: { defPct: bb.def, blockCnt: bb.block_cnt, taunt: bb.taunt_level },
      onEnd({ unit, reason }) { if (reason === 'substitute') unit.mem.mortisGuard = bb; },
    } : {
      kind: 'duration', mods: { batPct: batMod(bb.base_attack_time, chess) }, targeting: { rangeGrid: gridOf(rec) },
      attack: { dmgType: 'arts', atkScale: bb['attack@atk_scale'], onEachHit({ battle, unit, dealt }) {
        const recoil = () => battle.dealDamage({ source: unit, target: unit, amount: bb.value, type: 'arts', isSkill: true });
        if (dealt > 0) recoil();
        for (const delay of [0.15, 0.3]) battle.after(delay, () => {
          if (!live(unit) || unit.trait.doll) return;
          const targets = foes(battle, unit);
          if (!targets.length) return;
          const target = targets[battle.rng.int(targets.length)];
          fx(battle, 'mortisShot', unit, target);
          if (hit(battle, unit, target, bb['attack@atk_scale']) > 0 && live(unit)) recoil();
        }, { owner: unit });
      } },
    }),
    trait: { dollNoAttack: true, dollForm: 'Stand' },
    install(battle, unit) {
      const state = feverOf(battle, unit);
      battle.on('hpDamage', c => {
        if (c.target !== unit || !['phys', 'arts'].includes(c.dmg.type)) return;
        const converted = c.amount * num(talent.damage_resistance);
        c.amount -= converted;
        if (converted > 0) battle.dealElementDamage({ source: c.source, target: unit, element: 'apoptosis', amount: converted * num(talent.dark_damage_mul_factor) });
      }, { owner: unit });
      battle.on('damaged', ({ target, amount }) => {
        if (target === unit && amount > 0) chargeFever(state, band.cnt);
      }, { owner: unit });
      battle.on('attack', ({ attacker }) => {
        if (!unit.trait.doll || attacker.player !== unit.player || !MUJICA.has(attacker.def.charId)) return;
        const substitute = unit.findBuff('trait:substitute');
        if (substitute && battle.rng.chance(num(talent.prob))) substitute.timeLeft = Math.max(TICK, substitute.timeLeft - num(talent.delta_time));
      }, { owner: unit });
      battle.every(0.25, () => {
        if (!live(unit)) return;
        for (const a of state.members()) battle.addBuff(a, { key: `mujica:hp:${unit.id}`, source: unit,
          duration: 0.3, refresh: 'replace', mods: { hpPct: num(band.max_hp) } });
      }, { owner: unit });
      battle.on('dollSwap', ({ unit: changed, form }) => {
        if (changed !== unit) return;
        const key = 'mortis:doll';
        if (!form) { battle.removeBuff(unit, key); return; }
        const guard = unit.mem.mortisGuard;
        const substitute = unit.findBuff('trait:substitute');
        if (guard && substitute) substitute.mods.blockCnt = guard.block_cnt - unit.base.blockCnt;
        delete unit.mem.mortisGuard;
        battle.addBuff(unit, { key, duration: substitute?.timeLeft, mods: {
          defPct: num(talent.def) + num(guard?.def), taunt: num(guard?.taunt_level), hpPct: num(chess.trait?.bb?.max_hp),
        } });
      }, { owner: unit });
    },
  };
}

// [ASSUMED] Carlson chooses open ground in range. Auto-battle starts Fever on a qualifying skill cast.
export const REGULATION_DIY_KITS = Object.freeze({
  char_4152_morphs: morpheus,
  char_4217_makoto: makoto,
  char_4182_oblvns: oblvns,
  char_4183_mortis: mortis,
  char_421_crow: crow,
});
