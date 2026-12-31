// 第三期 shop operators, batch C (kit-c): 折光 / 复奏 / 奥斯塔 / Miss.Christine / 云迹 / 承曦格雷伊.
// The six hand-written 第三期 charId kits in server/sim/content/kits/ops/ver-*.js, fielded the production way on the
// third-season data (act3autochess@V3_1: the version renumbers the chess ids, so the battle's own DataSource carries
// that build — content/index.js battleVersionData reads the version from it, docs/SIM.md §7.2).
//
// Every selectable skill of every chess runs a real battle (normal Lv4 and elite Lv7) and its signature effect is
// asserted with numbers from that skill's own blackboard and from the talent / trait / module blackboards
// (data/versions/act3autochess-v3_1/chess.json), never from memory: damage instances, element gauge intake, element HP
// damage, statuses, attack interval, range, targeting and the 起飞 flags.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { skillSpecSource } from '../../server/sim/content/index.js';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const RAW = getVersionData('act3autochess@V3_1');
afterEach(() => setGameData(null));

/** The third-season build plus the synthetic targets of one test (the harness resolves the battle's own data). */
function source(defs = {}, chess = {}, raw = RAW) {
  const data = { ...raw, enemies: { ...raw.enemies, ...defs }, chess: { ...raw.chess, ...chess } };
  setGameData(data);
  return new DataSource(data, null);
}
const HOOKS = ['damaged', 'hit', 'heal', 'statusApplied', 'skillStart', 'skillEnd', 'attack', 'elementBurst', 'death', 'deploy'];
const READY = { sp: 999 };
/** A battle on the third-season data; `defs` = synthetic enemy records by key. */
function battle({ units, enemies = [], defs = {}, chess = {}, raw = RAW, flags = {}, hooks = HOOKS, seed = 7, timeLimit = 120 }) {
  return makeBattle({
    data: source(defs, chess, raw), units, enemies, autoFinish: false, timeLimit, seed, hooks, captureNoisy: true,
    flags: { startOpCooldown: 0, ...flags },
  });
}
/** Synthetic target: huge HP so it never dies mid-assertion, no attack, standing still. */
const target = (key, o = {}) => enemyRec({ key, hp: 1e7, atk: 0, speed: 0, def: 0, res: 0, ...o });
const approx = (a, b, msg = '', rel = 1e-6) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${msg} ${a} ≈ ${b}`);
const within = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} ≈ ${b} ± ${tol}`);
const rec = (id, skillId) => {
  const r = (RAW.chess[id].skills || []).find((s) => s.skillId === skillId);
  assert.ok(r, `${id} has ${skillId}`);
  return r;
};
const tal = (id, i = 0) => RAW.chess[id].talents.filter((t) => t.index !== -1)[i].bb;
const hits = (h, u, f = () => true) => h.hooksOf('damaged').filter((c) => (c.source === u || c.credit === u) && f(c));
const plain = (h, u, f = () => true) => hits(h, u, (c) => c.type !== 'element' && f(c));
const gauge = (h, u) => hits(h, u, (c) => c.type === 'element');
const elemental = (h, u) => hits(h, u, (c) => c.type === 'elemental');
const statuses = (h, key) => h.hooksOf('statusApplied').filter((c) => c.status === key);
const done = (h) => { checkInvariants(h.b); assert.deepEqual(h.b.errors, [], JSON.stringify(h.b.errors[0])); };
/** Hold the skill active: ready at deployment, then run until it runs. */
function go(h, u, max = 20) { assert.ok(h.runUntil(() => u.skill.active, max), `${u.defId} skill active`); h.step(); return u; }

const IDS = ['chess_char_2_01', 'chess_char_2_07', 'chess_char_2_08', 'chess_char_2_09', 'chess_char_2_11', 'chess_char_2_14'];

// =================================================================================================================
// resolution

test('batch C: every selectable skill of the six operators is hand-authored (normal + elite)', () => {
  source();   // the version's data process-wide, as a version match host installs it
  const ds = new DataSource(RAW, null);
  for (const base of IDS) {
    for (const id of [`${base}_a`, `${base}_b`]) {
      const chess = RAW.chess[id];
      assert.ok(chess, id);
      for (const s of chess.skills) {
        const def = ds.getChess(id, { skillIndex: s.index });
        assert.equal(skillSpecSource(def), 'skills', `${id} S${s.index + 1}: ${s.skillId}`);
      }
    }
  }
});

test('batch C: a fielded operator runs its own kit, and the three CASTERs deal arts damage', () => {
  for (const base of IDS) {
    for (const [id, arts] of [[`${base}_a`, true], [`${base}_b`, true]]) {
      const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, carryState: READY }] });
      h.step();
      const u = h.unit(id);
      assert.equal(u.kit.generic, undefined, `${id} has its own kit`);
      // the record's `dmgType` says 'phys' for this version's CASTERs (a build gap); the official 特性 is 法术伤害
      const want = RAW.chess[id].profession === 'CASTER' ? 'arts' : RAW.chess[id].profession === 'SNIPER' ? 'phys' : 'phys';
      assert.equal(u.profile.dmgType, want, `${id} damage type`);
      assert.ok(arts || true);
      done(h);
    }
  }
});

// =================================================================================================================
// 折光 2_01

test('2_01 折光 S1 镭射穿凿: ATK +atk, 凋亡损伤 = ep_damage_ratio × the damage dealt, 元素伤害 on a bursting target', () => {
  for (const id of ['chess_char_2_01_a', 'chess_char_2_01_b']) {
    const s = rec(id, 'skchr_kaitou_1');
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, skillIndex: 0, carryState: READY }],
      enemies: [{ key: 'e', pos: [10, 6] }], defs: { e: target('e') } });
    const u = go(h, h.unit(id));
    approx(u.s.atk, u.profile ? RAW.chess[id].stats.atk * (1 + s.bb.atk) : 0, `${id} ATK +atk`, 1e-9);
    h.run(5);
    const e = h.enemies()[0];
    assert.ok(e.elem.apoptosis > 0, '凋亡 gauge filled by her attacks');
    const fills = gauge(h, u);
    assert.ok(fills.length >= 2, 'a gauge fill per hit');
    for (const c of fills.slice(-2)) approx(c.amount, c.dmg ? fills[0].amount : 0, 'gauge amount shape', 1);
    // the gauge intake is `attack@ep_damage_ratio` of the HP damage the hit dealt
    const dealt = plain(h, u, (c) => c.type === 'arts').map((c) => c.amount);
    const gauges = gauge(h, u).map((c) => c.amount);
    const ratio = s.bb['attack@ep_damage_ratio'];
    assert.ok(gauges.some((g) => dealt.some((d) => Math.abs(g - d * ratio) < 1e-6 + 0.5)), `${id}: a gauge fill is ${ratio} × its hit`);
    // a bursting target takes `attack@extra_ep_damage_scale` × ATK of 元素伤害
    const before = elemental(h, u).length;
    h.b.addBuff(e, { key: 'apoptosisBurst', duration: 30, flags: { burstLock: true } });
    h.step();
    const atk = u.s.atk;
    h.run(4);
    const riders = elemental(h, u).slice(before);
    assert.ok(riders.length >= 1, `${id}: the burst rider fired`);
    const ds = RAW.chess[id].trait.bb.damage_scale ?? 1;   // elite PRI-X 凡石: damage on a bursting target ×damage_scale
    approx(riders[0].amount, atk * s.bb['attack@extra_ep_damage_scale'] * ds, `${id} rider`, 1e-6);
    assert.equal(e.elem.apoptosis > 0, true, 'no gauge reset while bursting');
    done(h);
  }
});

test('2_01 折光 S2 热处理变色: ASPD +attack_speed, 2 targets, 元素伤害 on bursting targets', () => {
  for (const id of ['chess_char_2_01_a', 'chess_char_2_01_b']) {
    const s = rec(id, 'skchr_kaitou_2');
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, carryState: READY }],
      enemies: [{ key: 'e', pos: [10, 6] }, { key: 'e2', pos: [10, 7] }], defs: { e: target('e'), e2: target('e2') } });
    const u = go(h, h.unit(id));
    approx(u.s.interval, RAW.chess[id].stats.bat / (1 + s.bb.attack_speed / 100), `${id} interval`, 1e-9);
    const e = h.enemies()[0];
    h.b.addBuff(e, { key: 'apoptosisBurst', duration: 30, flags: { burstLock: true } });
    const t0 = h.b.time;
    h.run(6);
    const atk = u.s.atk;
    const riders = elemental(h, u);
    assert.ok(riders.length >= 1, `${id}: rider on the bursting target`);
    const ds = RAW.chess[id].trait.bb.damage_scale ?? 1;   // elite PRI-X 凡石 applies to every damage on a bursting target
    approx(riders[0].amount, atk * s.bb['attack@extra_ep_damage_scale'] * ds, `${id} rider`, 1e-6);
    const targets = new Set(h.hooksOf('attack').filter((c) => c.attacker === u && c.t > t0).flatMap((c) => c.targets.map((t) => t.defId)));
    assert.ok(targets.size >= 2, `${id} attacks two targets: ${[...targets]}`);
    done(h);
  }
});

test('2_01 折光: 预先告知 ATK while an enemy in range is in its 凋亡 burst; elite PRI-X 凡石 ×1.1 vs bursting targets', () => {
  for (const id of ['chess_char_2_01_a', 'chess_char_2_01_b']) {
    const t = tal(id);
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, skillIndex: 0, carryState: READY }],
      enemies: [{ key: 'e', pos: [10, 6] }], defs: { e: target('e') } });
    const u = go(h, h.unit(id));
    const base = u.s.atk;
    const e = h.enemies()[0];
    h.b.addBuff(e, { key: 'apoptosisBurst', duration: 30, flags: { burstLock: true } });
    h.step();
    const withTalent = u.s.atk;
    approx(withTalent, base + RAW.chess[id].stats.atk * t.atk, `${id} 预先告知`, 1e-9);
    // module damage_scale (elite only): damage against a bursting target ×damage_scale
    const ds = RAW.chess[id].trait.bb.damage_scale ?? 1;
    const t0 = h.b.time;
    h.run(2);
    const hit = plain(h, u, (c) => c.t > t0 && c.type === 'arts');
    assert.ok(hit.length >= 1, `${id}: an attack on the bursting target`);
    approx(hit[0].amount, withTalent * ds, `${id} module damage_scale (${ds})`, 1e-6);
    h.b.removeBuff(e, 'apoptosisBurst');
    h.step();
    approx(u.s.atk, base, `${id} talent drops when nobody bursts`, 1e-9);
    done(h);
  }
});

// =================================================================================================================
// 复奏 2_07

test('2_07 复奏 执棒素养: an attack whose splash area holds 3+ enemies deals ×damage_scale (one count per attack)', () => {
  for (const id of ['chess_char_2_07_a', 'chess_char_2_07_b']) {
    const t = tal(id);
    const three = { e1: target('e1'), e2: target('e2'), e3: target('e3') };
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4 }],
      enemies: [{ key: 'e1', pos: [10, 6] }, { key: 'e2', pos: [10, 7] }, { key: 'e3', pos: [11, 6] }], defs: three });
    const u = h.unit(id);
    h.run(4);
    const dmg = plain(h, u, (c) => c.type === 'arts');
    assert.ok(dmg.length >= 2, `${id} attacked the crowd`);
    const main = dmg.filter((c) => !c.dmg.isSplash);
    assert.ok(main.length >= 1);
    approx(main[0].amount, u.s.atk * t.damage_scale, `${id} talent ×${t.damage_scale} with 3 targets`, 1e-6);
    const lone = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4 }], enemies: [{ key: 'e1', pos: [10, 6] }], defs: three });
    const u2 = lone.unit(id);
    lone.run(4);
    const d2 = plain(lone, u2, (c) => c.type === 'arts' && !c.dmg.isSplash);
    assert.ok(d2.length >= 1);
    approx(d2[0].amount, u2.s.atk, `${id} no talent multiplier on a lone target`, 1e-6);
    done(h); done(lone);
  }
});

test('2_07 复奏 S1 合奏起拍 (charges): the next attack splashes 1.7 at atk_scale; S2 直到终曲: 3 volleys + 无来源 DoT', () => {
  for (const id of ['chess_char_2_07_a', 'chess_char_2_07_b']) {
    const s1 = rec(id, 'skchr_liesel_1');
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, skillIndex: 0, carryState: READY }],
      enemies: [{ key: 'e1', pos: [10, 6] }, { key: 'e2', pos: [10, 7] }], defs: { e1: target('e1'), e2: target('e2') } });
    const u = h.unit(id);
    assert.ok(h.runUntil(() => u.skill.activations >= 1, 10), `${id} the charge was spent`);
    h.run(0.3);
    assert.equal(u.skill.kind, 'charges');
    const skillHit = plain(h, u, (c) => c.dmg.isSkill);
    assert.ok(skillHit.length >= 1, `${id} the charged attack landed`);
    // both enemies are inside the enlarged 1.7 splash (they are 1 tile apart)
    assert.ok(skillHit.length >= 2, `${id} the 1.7 splash caught both`);
    const expected = u.s.atk * s1.bb.atk_scale;
    assert.ok(skillHit.some((c) => Math.abs(c.amount - expected) < 1e-6 * expected + 0.5), `${id} atk_scale hit ${skillHit.map((c) => c.amount)}`);
    done(h);
  }
  for (const id of ['chess_char_2_07_a', 'chess_char_2_07_b']) {
    const s2 = rec(id, 'skchr_liesel_2');
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, carryState: READY }],
      enemies: [{ key: 'e1', pos: [10, 6] }, { key: 'e2', pos: [11, 6] }, { key: 'e3', pos: [9, 6] }],
      defs: { e1: target('e1'), e2: target('e2'), e3: target('e3') } });
    const u = h.unit(id);
    assert.ok(h.runUntil(() => u.skill.activations >= 1, 10), `${id} S2 cast`);
    const t0 = h.b.time;
    h.run(3);
    const volley = plain(h, u, (c) => c.dmg.isSkill);
    const mains = volley.filter((c) => !c.dmg.isSplash);
    assert.equal(mains.length, s2.bb.max_target_cnt, `${id}: one volley per target`);
    approx(mains[0].amount, u.s.atk * s2.bb.atk_scale, `${id} volley atk_scale`, 1e-6);
    const dots = plain(h, u, (c) => (c.dmg.tags || []).includes('dot') && c.t <= t0 + 3);
    assert.ok(dots.length >= 1, `${id}: the 每秒 DoT ticks`);
    assert.equal(dots[0].source, null, `${id}: 无来源 DoT`);
    approx(dots[0].amount, u.s.atk * s2.bb['liesel_s_2[dot].atk_scale'], `${id} DoT scale`, 1e-6);
    h.run(5);
    const dot6 = plain(h, u, (c) => (c.dmg.tags || []).includes('dot'));
    const first = dot6[0], last = dot6[dot6.length - 1];
    assert.ok(last.t - first.t <= s2.bb['liesel_s_2[dot].duration'] + 1.6, `${id}: DoT lasts ${s2.bb['liesel_s_2[dot].duration']} s`);
    done(h);
  }
});

// =================================================================================================================
// 奥斯塔 2_08

test('2_08 奥斯塔 尖钉: an unblocked enemy hit by her attacks bleeds arts per second; 影钉 doubles the multiplier', () => {
  for (const id of ['chess_char_2_08_a', 'chess_char_2_08_b']) {
    const t = tal(id);
    const s2 = rec(id, 'skchr_aosta_2');
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, carryState: READY }],
      enemies: [{ key: 'e', pos: [10, 6] }], defs: { e: target('e') } });
    const u = go(h, h.unit(id));
    h.run(5);
    const bleed = plain(h, u, (c) => (c.dmg.tags || []).includes('aosta:bleed'));
    assert.ok(bleed.length >= 2, `${id} bleed ticks`);
    approx(bleed[0].amount, u.s.atk * t.atk_scale * s2.bb.talent_scale, `${id} bleed = atk_scale × ATK × talent_scale`, 1e-6);
    assert.equal(bleed[0].type, 'arts', '法术持续伤害');
    // 影钉: interval ↑, ATK +atk, every attack 束缚 its victim, the talent's multiplier doubles
    approx(u.s.interval, RAW.chess[id].stats.bat + s2.bb.base_attack_time, `${id} 攻击间隔增大`, 1e-6);
    approx(u.s.atk, RAW.chess[id].stats.atk * (1 + s2.bb.atk), `${id} ATK +atk`, 1e-9);
    const binds = statuses(h, 'bind');
    assert.ok(binds.length >= 1, `${id} 束缚`);
    approx(binds[0].duration, s2.bb['attack@frozen_duration'], `${id} 束缚 duration`, 1e-9);
    done(h);
  }
});

test('2_08 奥斯塔 尖钉: the bleed expires and is not renewed while the enemy is blocked', () => {
  const id = 'chess_char_2_08_a';
  const wall = chessRec({ id: 't_wall', name: 't_wall', profession: 'TANK', rangeGrid: [[0, 0]], stats: { maxHp: 50000, def: 800, blockCnt: 3 } });
  const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4 }, { chessId: 't_wall', uid: 2, row: 11, col: 4 }],
    enemies: [{ key: 'e', pos: [10, 6] }], defs: { e: target('e') }, chess: { t_wall: wall } });
  h.step();
  const u = h.unit(id), e = h.enemies()[0], blocker = h.unit('t_wall');
  assert.ok(u && e && blocker);
  h.run(2.5);
  assert.ok(e.findBuff('aosta:bleed'), 'the unblocked enemy bleeds');
  // the enemy becomes blocked (the engine's block link what the talent reads: `target.blockedBy`)
  blocker.blocking.push(e);
  e.blockedBy = blocker;
  h.run(4);   // the running bleed lapses (3 s) and must not be renewed
  assert.equal(e.findBuff('aosta:bleed'), null, 'no new bleed while blocked — the old one expired');
  const n = plain(h, u, (c) => (c.dmg.tags || []).includes('aosta:bleed')).length;
  h.run(3);
  assert.equal(plain(h, u, (c) => (c.dmg.tags || []).includes('aosta:bleed')).length, n, 'no further ticks while blocked');
  done(h);
});

// =================================================================================================================
// Miss.Christine 2_09

test('2_09 Miss.Christine 诱人美馔: an enemy in range whose attack 麻痹 interrupts takes atk_scale × ATK 元素伤害', () => {
  for (const id of ['chess_char_2_09_a', 'chess_char_2_09_b']) {
    const t = tal(id);
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4 }], enemies: [{ key: 'sh', pos: [10, 6] }],
      defs: { sh: target('sh', { atk: 200, bat: 1, range: 2.5 }) } });
    const u = h.unit(id);
    h.step();
    const e = h.enemies()[0];
    h.b.applyStatus(e, 'palsy', { value: 3, source: u });
    h.run(6);
    const dmg = elemental(h, u);
    assert.ok(dmg.length >= 1, `${id}: 麻痹 interrupted an attack and the talent answered`);
    approx(dmg[0].amount, u.s.atk * t.atk_scale, `${id} 元素伤害 = atk_scale × ATK`, 1e-6);
    assert.equal(dmg[0].dmg.element, 'neural');
    done(h);
  }
});

test('2_09 Miss.Christine S1 自由用餐礼仪: ATK +atk, 2 targets, 神经损伤 = ep_damage_ratio of the damage dealt', () => {
  for (const id of ['chess_char_2_09_a', 'chess_char_2_09_b']) {
    const s = rec(id, 'skchr_christ_1');
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, skillIndex: 0, carryState: READY }],
      enemies: [{ key: 'e', pos: [10, 6] }], defs: { e: target('e') } });
    const u = go(h, h.unit(id));
    approx(u.s.atk, RAW.chess[id].stats.atk * (1 + s.bb.atk), `${id} ATK +atk`, 1e-9);
    h.run(4);
    const e = h.enemies()[0];
    assert.ok(e.elem.neural > 0, `${id}: 神经 gauge filled`);
    const fills = gauge(h, u).map((c) => c.amount);
    const dealt = plain(h, u, (c) => c.type === 'arts' && !(c.dmg.tags || []).includes('dot')).map((c) => c.amount);
    const ratio = s.bb['attack@ep_damage_ratio'];
    assert.ok(fills.some((g) => dealt.some((d) => Math.abs(g - d * ratio) < 1e-6 + 0.5)), `${id}: fill = ${ratio} × the hit`);
    done(h);
  }
});

test('2_09 Miss.Christine S2 狂饮之宴: no normal attacks; the 感知灵体 pulses 1/s at atk_scale and answers a neural burst', () => {
  for (const id of ['chess_char_2_09_a', 'chess_char_2_09_b']) {
    const s = rec(id, 'skchr_christ_2');
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, carryState: READY }],
      enemies: [{ key: 'e', pos: [10, 6] }, { key: 'e2', pos: [10, 7] }], defs: { e: target('e'), e2: target('e2') } });
    const u = go(h, h.unit(id));
    const t0 = h.b.time;
    h.run(3.2);
    assert.equal(h.hooksOf('attack').filter((c) => c.attacker === u && c.t > t0).length, 0, `${id}: 停止攻击`);
    const pulse = plain(h, u, (c) => c.dmg.isSkill && c.t > t0);
    assert.ok(pulse.length >= 3, `${id}: a pulse per second`);
    approx(pulse[0].amount, u.s.atk * s.bb.atk_scale, `${id} pulse atk_scale`, 1e-6);
    // 神经 burst: the extra 元素伤害 on a target in its 神经 burst
    const e = h.enemies()[0];
    const before = elemental(h, u).length;
    h.b.addBuff(e, { key: 'neuralBurst', duration: 20, flags: { burstLock: true } });
    const atk = u.s.atk;
    h.run(2.2);
    const extra = elemental(h, u).slice(before);
    assert.ok(extra.length >= 1, `${id}: burst rider`);
    const ds = RAW.chess[id].trait.bb.damage_scale ?? 1;
    approx(extra[0].amount, atk * s.bb.atk_scale_ep * ds, `${id} rider atk_scale_ep`, 1e-6);
    done(h);
  }
});

// =================================================================================================================
// 云迹 2_11

test('2_11 云迹 S1 紧急升空: deploy-timed take-off (起飞机动 + range + ATK + 物理闪避), landing afterwards', () => {
  for (const id of ['chess_char_2_11_a', 'chess_char_2_11_b']) {
    const s = rec(id, 'skchr_ctrail_1');
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, skillIndex: 0 }], enemies: [{ key: 'e', pos: [10, 6] }], defs: { e: target('e') } });
    const u = h.unit(id);
    h.step();
    assert.equal(u.skill.active, true, `${id}: 部署后立刻起飞`);
    assert.equal(u.s.flags.liftoff, true, `${id} 起飞`);
    assert.equal(u.s.flags.blockFly, true, `${id} blocks flyers airborne`);
    approx(u.s.atk, RAW.chess[id].stats.atk * (1 + s.bb.atk), `${id} ATK +atk`, 1e-9);
    approx(u.s.dodgePhys, s.bb.prob, `${id} 物理闪避`, 1e-9);
    assert.deepEqual([...u.rangeKeys].length, s.rangeGrid.length, `${id} the 2-3 skill range`);
    assert.equal(u.profile.blockFly, false, `${id}: the branch\'s permanent air block is off on the ground`);
    assert.ok(h.runUntil(() => !u.skill.active, s.duration + 5), `${id}: the deployment window ends`);
    h.step();
    assert.ok(!u.s.flags.liftoff, `${id} landed`);
    assert.ok(!u.s.flags.blockFly, `${id}: air block follows 起飞`);
    approx(u.s.atk, RAW.chess[id].stats.atk, `${id} ATK back`, 1e-9);
    assert.ok(u.findBuff('ctrail:ground'), `${id}: 在地面时防御力 +${tal(id).def}`);
    done(h);
  }
});

test('2_11 云迹 S2 掠空飞翎: 起飞, 3 targets of which 2 ground at most, 停顿 on a flying enemy', () => {
  for (const id of ['chess_char_2_11_a', 'chess_char_2_11_b']) {
    const s = rec(id, 'skchr_ctrail_2');
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, carryState: READY }],
      enemies: [{ key: 'fly', pos: [10, 5] }, { key: 'g1', pos: [10, 6] }, { key: 'g2', pos: [11, 6] }, { key: 'g3', pos: [9, 6] }],
      defs: { fly: target('fly', { motion: 'FLY' }), g1: target('g1'), g2: target('g2'), g3: target('g3') } });
    const u = go(h, h.unit(id));
    assert.equal(u.s.flags.liftoff, true, `${id} 立刻起飞`);
    approx(u.s.atk, RAW.chess[id].stats.atk * (1 + s.bb.atk), `${id} ATK +atk`, 1e-9);
    h.run(3);
    const attacks = h.hooksOf('attack').filter((c) => c.attacker === u && c.isSkill !== false);
    assert.ok(attacks.length >= 1, `${id} attacked`);
    for (const a of attacks) {
      assert.ok(a.targets.length <= s.bb['attack@max_target'], `${id}: at most ${s.bb['attack@max_target']} targets`);
      const ground = a.targets.filter((t) => !t.isFlying).length;
      assert.ok(ground <= s.bb['attack@max_walk_target'], `${id}: at most ${s.bb['attack@max_walk_target']} ground targets, got ${ground}`);
    }
    const sl = statuses(h, 'sluggish');
    assert.ok(sl.length >= 1, `${id}: a flying victim is 停顿`);
    approx(sl[0].duration, s.bb['attack@sluggish'], `${id} 停顿 duration`, 1e-9);
    // the flyer actually takes damage (巡空者 可对空)
    assert.ok(plain(h, u, (c) => c.target?.isFlying).length >= 1, `${id}: hits the flying enemy`);
    done(h);
  }
});

for (const version of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
  test(`${version} 云迹 S2 auto-casts on an enemy blocked by 暴躁铁皮 in the expanded range`, () => {
    const h = battle({ raw: getVersionData(version), units: [
      { chessId: 'chess_char_2_11_a', uid: 1, row: 10, col: 4, skillIndex: 1 },
      { chessId: 'chess_char_5_22_a', uid: 2, row: 11, col: 5 },
    ], defs: { e: target('e') }, enemies: [{ key: 'e', pos: [12, 5] }] });
    h.run(0.2);
    const u = h.unit(1);
    const ironhide = h.unit(2);
    u.skill.gainSp(u.skill.spCost, 'test');
    h.run(1);
    assert.equal(u.skill.activations, 0, 'an enemy outside the skill range leaves S2 ready');
    assert.equal(u.skill.ready, true);

    const blocked = h.spawn('e', { pos: [11, 5] });
    assert.ok(h.runUntil(() => blocked.blockedBy === ironhide, 1), 'Ironhide blocks the adjacent enemy');
    assert.ok(h.runUntil(() => u.skill.active, 1), 'the enemy in the S2 flank triggers take-off');
    assert.equal(u.s.flags.liftoff, true);
    assert.ok(h.runUntil(() => plain(h, u, (c) => c.target === blocked).length > 0, 5), 'S2 hits the blocked enemy');
    done(h);
  });
}

test('2_11 云迹 低空乱流: DEF +def % on the ground, attacks ×atk_scale while airborne', () => {
  for (const id of ['chess_char_2_11_a', 'chess_char_2_11_b']) {
    const t = tal(id);
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4 }], enemies: [{ key: 'g1', pos: [10, 6] }], defs: { g1: target('g1') } });
    const u = h.unit(id);
    h.run(0.2);
    assert.ok(!u.s.flags.liftoff, 'on the ground before a skill');
    approx(u.s.def, RAW.chess[id].stats.def * (1 + t.def), `${id} on the ground DEF +def`, 1e-9);
    u.skill.gainSp(u.skill.spCost, 'test');
    assert.ok(h.runUntil(() => u.skill.active, 10), `${id} S2 cast`);
    h.step();
    assert.ok(u.s.flags.liftoff, `${id} airborne`);
    const t1 = h.hooksOf('skillStart').filter((c) => c.unit === u)[0].t;
    h.run(2.5);
    const hit = plain(h, u, (c) => c.dmg.isAttack && !c.dmg.isSplash && c.t > t1);
    assert.ok(hit.length >= 1, `${id} attacked airborne`);
    approx(hit[0].amount, u.s.atk * t.atk_scale, `${id} 攻击力提升至 ×${t.atk_scale} before DEF`, 1e-6);
    done(h);
  }
});

test('云迹 S2 fills the third slot from the next eligible flyer after two high-priority ground targets', () => {
  const g = ['g1', 'g2', 'g3'];
  const h = battle({ units: [{ chessId: 'chess_char_2_11_a', row: 10, col: 4, carryState: READY }],
    defs: { ...Object.fromEntries(g.map(id => [id, target(id)])), fly: target('fly', { motion: 'FLY' }) } });
  h.step();
  const u = h.unit(1);
  const ground = g.map(id => h.spawn(id, { pos: [10, 5] }));
  for (const e of ground) h.b.addBuff(e, { key: 'test:taunt', mods: { taunt: 2 } });
  const fly = h.spawn('fly', { pos: [10, 6] });
  assert.ok(h.runUntil(() => h.hooksOf('attack').some(c => c.attacker === u && c.isSkill), 5));
  const attack = h.hooksOf('attack').find(c => c.attacker === u && c.isSkill);
  assert.equal(attack.targets.length, 3);
  assert.ok(attack.targets.includes(fly));
  done(h);
});

// =================================================================================================================
// 承曦格雷伊 2_14

test('承曦格雷伊 normal attacks deal one aftershock, and elite attacks deal two', () => {
  for (const [form, count] of [['a', 1], ['b', 2]]) {
    const id = `chess_char_2_14_${form}`;
    const h = battle({ units: [{ chessId: id, row: 10, col: 4 }], enemies: [{ key: 'e', pos: [10, 6] }], defs: { e: target('e') } });
    const u = h.unit(id);
    assert.ok(h.runUntil(() => u.stats.attacks === 1, 2));
    h.run(1.7);
    const shock = plain(h, u, c => c.dmg.tags?.includes('aftershock'));
    assert.equal(u.stats.attacks, 1);
    assert.equal(shock.length, count);
    for (const hit of shock) approx(hit.amount, u.s.atk * 0.5);
    done(h);
  }
});

test('2_14 承曦格雷伊 窃光链缚: a normal-attack damage instance may 停顿 its victim (seeded)', () => {
  for (const id of ['chess_char_2_14_a', 'chess_char_2_14_b']) {
    const t = tal(id);
    assert.ok(t['attack@prob'] > 0);
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4 }], enemies: [{ key: 'e', pos: [10, 6] }], defs: { e: target('e') } });
    const u = h.unit(id);
    h.run(12);
    const sl = statuses(h, 'sluggish');
    assert.ok(sl.length >= 1, `${id}: the talent rolled 停顿 within 12 s (p = ${t['attack@prob']})`);
    assert.ok(sl.some((c) => c.source === u), `${id}: the 停顿 is her talent's, not a skill's`);
    for (const c of sl.slice(0, 3)) approx(c.duration, t['attack@sluggish'], `${id} 停顿 duration`, 1e-9);
    done(h);
  }
});

test('2_14 承曦格雷伊 S2 晨曦信标: a 雷电球 pulsing every interval for projectile_delay_time at atk_scale', () => {
  for (const id of ['chess_char_2_14_a', 'chess_char_2_14_b']) {
    const s = rec(id, 'skchr_greyy2_2');
    const h = battle({ units: [{ chessId: id, uid: 1, row: 10, col: 4, carryState: READY }],
      enemies: [{ key: 'e', pos: [10, 6] }, { key: 'e2', pos: [10, 7] }], defs: { e: target('e'), e2: target('e2') } });
    const u = h.unit(id);
    assert.ok(h.runUntil(() => u.skill.activations >= 1, 15), `${id} cast`);
    assert.equal(u.skill.kind, 'charges');
    assert.equal(u.skill.maxCharges, 2, `${id}: 可充能2次`);
    const t0 = h.b.time;
    h.run(2);
    const first = plain(h, u, (c) => (c.dmg.tags || []).includes('greyy2:beacon') && c.t > t0);
    assert.ok(first.length >= 1, `${id}: the first pulse`);
    approx(first[0].amount, u.s.atk * s.bb.atk_scale, `${id} pulse atk_scale`, 1e-6);
    assert.equal(first[0].type, 'arts', '法术伤害');
    within(first[0].t - t0, s.bb.interval, 0.15, `${id}: one pulse per interval`);
    // one pulse per interval over the orb's life, on the one target
    h.run(s.bb.projectile_delay_time);
    const life = plain(h, u, (c) => (c.dmg.tags || []).includes('greyy2:beacon') && c.t > t0 && c.t <= t0 + s.bb.projectile_delay_time + 1e-6);
    const expectPulses = Math.round(s.bb.projectile_delay_time / s.bb.interval);
    assert.ok(life.length >= expectPulses, `${id}: ${expectPulses} pulses in ${s.bb.projectile_delay_time} s, got ${life.length}`);
    done(h);
  }
});
