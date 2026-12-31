// test/content/third-waves.test.js — a third-season round must field enemies whatever faction type it draws.
//
// The 2026-11-08 import read the official level files through a season-2 schema template and lost part of the action
// list of some rounds (act3autochess_h02 kept 7 of 17, h04 2 of 21, h06 5 of 25, 07 8 of 15) and kept only \`preDelay\`
// on the others. server/match/waves.js reads \`time\` and drops every placeholder action whose movement class differs
// from the round's pick, so a FLY round whose template had lost its flyer actions (NF/EF/SF) started with no enemies at
// all, and every other round spawned its whole schedule at game second 0. tools/repair-third-wave-actions.mjs re-decodes
// the actions/routes from the official client level files; these tests keep the result (and any future data import)
// honest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { GameData } from '../../server/match/gamedata.js';
import { createRng } from '../../server/sim/rng.js';
import { setupMatchWaves, buildNormalWave, buildBossWave, pickRoundEntry, pickWaveRatio, pickWaveMaxUnit, roundMods } from '../../server/match/waves.js';
import { DataSource } from '../../server/sim/simdata.js';
import { enemyRec, makeBattle } from '../helpers/battleHarness.js';
import { LocalBossPool } from '../../server/sim/spec.js';

const data = getVersionData('act3autochess@V3_1');
const slots = data.factions.templateSlots;

test('V3_1_1 draws the refreshed enemy groups and excludes weight-zero entries', () => {
  const hotfix = getVersionData('act3autochess@V3_1_1');
  const gd = new GameData(hotfix, 'mode_multi_abyss');
  const critic = gd.factions.types.CRITIC.pool;
  assert.ok(critic.includes('enemy_1401_pogpro_2'));
  assert.ok(!critic.includes('enemy_1405_boomer_2') && !critic.includes('enemy_10163_mnctur_2'));
  assert.equal(gd.enemy('enemy_1401_pogpro_2').stats.maxHp, 3500);
  const disabled = ['enemy_1431_lrmzrd_2', 'enemy_1104_lfkght_3'];
  const enabled = new Set();
  for (let seed = 1; seed <= 120; seed++) for (const type of ['CRITIC', 'REBORN', 'INVISIBLE']) {
    const entry = pickRoundEntry(gd, createRng(seed), type, 8);
    assert.ok(entry && !disabled.includes(entry.key));
    if (['enemy_1409_bdguad_2','enemy_9040_accrit'].includes(entry.key)) {
      assert.equal(entry.normal, 'enemy_1401_pogpro_2');
      if (entry.key === 'enemy_9040_accrit') assert.equal(entry.elite, 'enemy_1309_mhboar_2');
      enabled.add(entry.key);
    }
  }
  assert.equal(enabled.size, 2);
  for (const [key, type] of [['enemy_1431_lrmzrd_2', 'CRITIC'], ['enemy_1104_lfkght_3', 'REBORN']]) {
    const entries = Object.values(gd.factions.entries);
    gd.inactiveEnemies = new Set(entries.filter(e => e.type === type && e.key !== key).map(e => e.key));
    assert.equal(pickRoundEntry(gd, createRng(1), type, 8)?.type, 'SPECIAL');
  }
});

test('规程 draws two types with four slots each in solo and three types with three slots each in co-op', () => {
  for (const [modeId, types, slotsPerType] of [['mode_single_20', 2, 4], ['mode_multi_abyss', 3, 3]]) {
    const gd = new GameData(data, modeId);
    const drawn = new Set();
    for (let seed = 1; seed <= 24; seed++) {
      const { factions, typeSlots } = setupMatchWaves(gd, createRng(seed));
      assert.equal(factions.length, types);
      assert.equal(typeSlots.length, 15);
      for (const type of factions) {
        drawn.add(type);
        assert.equal(typeSlots.filter((slot) => slot === type).length, slotsPerType);
      }
      assert.equal(typeSlots.filter((slot) => slot === 'SPECIAL').length, 15 - types * slotsPerType);
    }
    assert.ok(drawn.has('CRITIC') && drawn.has('REBORN'));
  }
});

/** A forced round pick of the round's own faction type (buildNormalWave's roundPick takes a \`{ picks }\` source). */
const pickOf = (round, type, key, normal, elite, fly) => ({ round, type, key, normal, elite, fly, firstHalf: round <= 7 });
const FLY = (round) => pickOf(round, 'FLY', slots.NF, slots.NF, slots.EF, true);
const GROUND = (round) => pickOf(round, 'SPECIAL', slots.N, slots.N, slots.E, false);
const forcePick = (pick) => {
  const picks = [];
  picks[pick.round] = pick;
  return { picks };
};

test('every non-boss third-season round fields enemies for a FLY pick and for a ground pick', () => {
  assert.ok(data.enemies[slots.NF] && data.enemies[slots.EF], 'the flyer placeholders exist');
  for (const modeId of Object.keys(data.config.modes)) {
    const gd = new GameData(data, modeId);
    for (let round = 1; round <= gd.lastRound; round++) {
      const cfg = gd.roundCfg(round);
      if (!cfg) continue;
      // a round without a normal template is a boss / hidden round (its bossTemplates builds the field)
      if (!cfg.template || !gd.wave(cfg.template)) continue;
      for (const [label, pick] of [['FLY', FLY(round)], ['ground', GROUND(round)]]) {
        const wave = buildNormalWave(gd, createRng(1), forcePick(pick), round);
        assert.equal(wave.pick, pick);
        assert.ok(wave.spawns.length > 0, `${modeId} R${round} (${cfg.template}, ${label} pick): the wave has no enemies`);
        for (const s of wave.spawns) {
          assert.ok(Number.isFinite(s.time) && s.time >= 0, `${modeId} R${round}: spawn without a finite time`);
          assert.ok(Number.isInteger(s.count) && s.count >= 1, `${modeId} R${round}: spawn without a count`);
          assert.ok(Number.isFinite(s.interval) && s.interval >= 0, `${modeId} R${round}: spawn without an interval`);
          assert.ok(!wave.routes.length || s.routeIndex < wave.routes.length, `${modeId} R${round}: route ${s.routeIndex} of ${wave.routes.length}`);
        }
      }
    }
  }
});

/** Placeholder keys that are never an attached normal / elite unit: the engine must never field them as enemies. */
const FORBIDDEN_PLACEHOLDERS = ['enemy_1422_lrsldr', 'enemy_1427_lrnazg', 'enemy_1425_lrcmra', 'enemy_1040_bombd'];

test('third-season rounds never field a template placeholder as an enemy', () => {
  for (const modeId of Object.keys(data.config.modes)) {
    const gd = new GameData(data, modeId);
    for (let seed = 1; seed <= 24; seed++) {
      const setup = setupMatchWaves(gd, createRng(seed * 2654435761 + 12345));
      const rng = createRng(seed * 40503 + 777);
      for (let round = 1; round <= gd.lastRound; round++) {
        const cfg = gd.roundCfg(round);
        if (!cfg || !cfg.template) continue;
        const wave = buildNormalWave(gd, rng, setup, round);
        for (const s of wave.spawns) {
          assert.ok(!FORBIDDEN_PLACEHOLDERS.includes(s.enemyKey),
            `${modeId} seed ${seed} R${round}: the placeholder ${s.enemyKey} spawned as an enemy`);
        }
      }
    }
  }
});

test('a drawn third-season group fits every action budget, or has the smallest single-unit score', () => {
  for (const modeId of ['mode_single_1', 'mode_single_20', 'mode_multi_abyss']) {
    const gd = new GameData(data, modeId);
    for (let seed = 1; seed <= 24; seed++) {
      const setup = setupMatchWaves(gd, createRng(seed * 2654435761 + 12345));
      for (let round = 1; round <= gd.lastRound; round++) {
        const cfg = gd.roundCfg(round);
        const pick = setup.picks[round];
        if (!cfg || !cfg.template || !pick) continue;
        const tpl = gd.wave(cfg.template);
        assert.equal(pick.type, setup.typeSlots[round - 1], `${modeId} R${round}: the group left its announced type`);
        assert.equal(!!pick.firstHalf, round <= 7, `${modeId} R${round}: the group left its half`);
        const ratios = Object.values(data.factions.entries)
          .filter((e) => e.type === pick.type && !!e.firstHalf === !!pick.firstHalf && data.enemies[e.key] && !gd.inactiveEnemies.has(e.key))
          .map((e) => pickWaveRatio(gd, tpl, { round, type: e.type, key: e.key, normal: e.N[0]?.key ?? null, elite: e.E[0]?.key ?? null, fly: e.fly, firstHalf: e.firstHalf }));
        const own = pickWaveRatio(gd, tpl, pick);
        if (ratios.some((r) => r <= 1 + 1e-6)) {
          assert.ok(own <= 1 + 1e-6, `${modeId} seed ${seed} R${round}: unit ratio ${own.toFixed(2)} > 1`);
        } else {
          const units = Object.values(data.factions.entries)
            .filter((e) => e.type === pick.type && !!e.firstHalf === !!pick.firstHalf && data.enemies[e.key] && !gd.inactiveEnemies.has(e.key))
            .map((e) => pickWaveMaxUnit(gd, tpl, { round, type: e.type, key: e.key, normal: e.N[0]?.key ?? null, elite: e.E[0]?.key ?? null, fly: e.fly, firstHalf: e.firstHalf }));
          const smallest = Math.min(...units);
          assert.ok(pickWaveMaxUnit(gd, tpl, pick) <= smallest + 1e-6,
            `${modeId} seed ${seed} R${round}: largest unit ${Math.round(pickWaveMaxUnit(gd, tpl, pick))} > the smallest ${Math.round(smallest)}`);
        }
      }
    }
  }
});

test('an over-budget action is skipped, never the template placeholder', () => {
  const gd = new GameData(data, 'mode_single_1');
  const pick = pickOf(4, 'REBORN', 'enemy_1362_dfat', 'enemy_1320_wdrrl_2', 'enemy_1226_dklord_2', false);
  const wave = buildNormalWave(gd, createRng(1), forcePick(pick), 4);
  // R4's 27150 special action cannot afford the 113667 萨卡兹子裔惩戒者: the action is not spawned at all.
  assert.ok(!wave.spawns.some((s) => s.enemyKey === 'enemy_1362_dfat'), 'the over-budget special is not fielded');
  assert.ok(!wave.spawns.some((s) => s.enemyKey === slots.S), 'the 孽罪奇美拉 placeholder stays home');
  assert.ok(wave.pick === pick);
});

test('a CRITIC soul group fields its affordable parts together, never a placeholder', () => {
  const gd = new GameData(data, 'mode_single_1');
  // 粹影魂灵法骸 (CRITIC, second half): normal 魂灵涡流, elite 棱镜魂灵残迹. R13's big special actions afford its
  // 73750 / 44500 units (the 54300 / 42300 ones are skipped), so the official group still appears as one entry.
  const pick = pickOf(13, 'CRITIC', 'enemy_1431_lrmzrd_2', 'enemy_1428_lrsoul', 'enemy_1429_lrwzrd_2', false);
  const wave = buildNormalWave(gd, createRng(1), forcePick(pick), 13);
  const keys = new Set(wave.spawns.map((s) => s.enemyKey));
  for (const key of ['enemy_1431_lrmzrd_2', 'enemy_1429_lrwzrd_2', 'enemy_1428_lrsoul']) assert.ok(keys.has(key), 'missing ' + key);
  for (const key of FORBIDDEN_PLACEHOLDERS) assert.ok(!keys.has(key), key + ' spawned');
});

/** 终极模拟·每回合波次隐藏分表 (normal rounds 1–13), from the mode's own wave composition. */
const HIDDEN_CAPS = {
  1: { N: 13260, E: 0, S: 0, NF: 7600, EF: 0, SF: 0, FIXED: 2400 },
  2: { N: 39720, E: 0, S: 0, NF: 34200, EF: 0, SF: 0, FIXED: 0 },
  3: { N: 66200, E: 21150, S: 0, NF: 34200, EF: 17780, SF: 0, FIXED: 0 },
  4: { N: 26480, E: 21150, S: 27150, NF: 30400, EF: 26670, SF: 17080, FIXED: 0 },
  5: { N: 72820, E: 42300, S: 27150, NF: 49400, EF: 26670, SF: 17080, FIXED: 0 },
  6: { N: 86060, E: 42300, S: 54300, NF: 60800, EF: 26670, SF: 25620, FIXED: 0 },
  7: { N: 92680, E: 84600, S: 81450, NF: 57000, EF: 44450, SF: 17080, FIXED: 0 },
  8: { N: 72820, E: 63450, S: 108600, NF: 30400, EF: 44450, SF: 34160, FIXED: 0 },
  9: { N: 99300, E: 63450, S: 54300, NF: 30400, EF: 44450, SF: 34160, FIXED: 0 },
  10: { N: 99300, E: 84600, S: 108600, NF: 34200, EF: 44450, SF: 34160, FIXED: 0 },
  11: { N: 86060, E: 84600, S: 190050, NF: 41800, EF: 53340, SF: 42700, FIXED: 0 },
  12: { N: 99300, E: 190350, S: 271500, NF: 64600, EF: 88900, SF: 76860, FIXED: 0 },
  13: { N: 86060, E: 253800, S: 352950, NF: 41800, EF: 88900, SF: 85400, FIXED: 0 },
};

test('no third-season round exceeds the per-round hidden-score table, on every difficulty', () => {
  const ph = data.factions.generation.placeholders;
  const be = (key) => data.enemies[key]?.be ?? 0;
  // The table comes from the wave templates' placeholder score; enemyScale changes HP/ATK, never the hidden score, so
  // 标准 / 险境 / 绝境 / 终极 and 单人规程 1–20 all share it. Training rounds use their own tutorial templates.
  for (const modeId of Object.keys(data.config.modes)) {
    if (modeId === 'mode_training_1') continue;
    const gd = new GameData(data, modeId);
    for (let seed = 1; seed <= 24; seed++) {
      const setup = setupMatchWaves(gd, createRng(seed * 2654435761 + 12345));
      const rng = createRng(seed * 40503 + 777);
      for (let round = 1; round <= 13; round++) {
        const cfg = gd.roundCfg(round);
        if (!cfg || !cfg.template) continue;
        const tpl = gd.wave(cfg.template);
        const wave = buildNormalWave(gd, rng, setup, round);
        const actual = { N: 0, E: 0, S: 0, NF: 0, EF: 0, SF: 0, FIXED: 0 };
        for (const s of wave.spawns) {
          if (s.tag === 'bounty') continue;
          const action = (tpl.spawns || [])[s.actionIndex];
          const key = action?.key ?? action?.enemyKey;
          if (key && !ph[key]) actual.FIXED += s.count * be(s.enemyKey);
          else actual[s.mods?.slot || 'N'] += s.count * be(s.enemyKey);
        }
        for (const cls of Object.keys(actual)) {
          assert.ok(actual[cls] <= (HIDDEN_CAPS[round][cls] || 0) + 1e-6,
            `${modeId} seed ${seed} R${round}: ${cls} ${actual[cls]} > cap ${HIDDEN_CAPS[round][cls] || 0}`);
        }
      }
    }
  }
});

test('a round fields one drawn group plus its template literals only', () => {
  for (const modeId of ['mode_single_1', 'mode_multi_normal', 'mode_multi_abyss']) {
    const gd = new GameData(data, modeId);
    for (let seed = 1; seed <= 24; seed++) {
      const setup = setupMatchWaves(gd, createRng(seed * 2654435761 + 12345));
      const rng = createRng(seed * 40503 + 777);
      for (let round = 1; round <= gd.lastRound; round++) {
        const cfg = gd.roundCfg(round);
        if (!cfg || !cfg.template) continue;
        const wave = buildNormalWave(gd, rng, setup, round);
        const allowed = new Set([wave.pick.key, wave.pick.normal, wave.pick.elite]);
        for (const s of gd.wave(cfg.template).spawns || []) {
          const key = s.key ?? s.enemyKey;
          if (key && !data.factions.generation.placeholders[key]) allowed.add(key);
        }
        for (const s of wave.spawns) assert.ok(allowed.has(s.enemyKey), `${modeId} seed ${seed} R${round}: ${s.enemyKey} is outside the drawn group`);
      }
    }
  }
});

test('third-season co-op rounds use measured HP, ATK, move speed and additive attack speed', () => {
  for (const [mode, round, expected] of [
    ['funny', 1, [0.8, 0.8, 1, 0]],
    ['funny', 2, [0.8, 0.864, 1, 0]],
    ['funny', 14, [0.888, 1.119744, 1, 0]],
    ['normal', 2, [0.88, 0.96, 1, 0]],
    ['normal', 15, [1.438905, 4.211895, 1, 0]],
    ['hard', 1, [1.1, 1.2, 1, 0]],
    ['hard', 2, [1.21, 1.44, 1, 0]],
    ['hard', 14, [2.143589, 9.52542, 1, 0]],
    ['abyss', 1, [1.1, 1.2, 1, 10]],
    ['abyss', 2, [1.21, 1.44, 1, 15]],
    ['abyss', 3, [1.21, 1.44, 1.3, 15]],
    ['abyss', 15, [2.143589, 15.964919, 1.3, 30]],
  ]) {
    const gd = new GameData(data, `mode_multi_${mode}`);
    const { atkMul, hpMul, speedMul, aspdAdd = 0 } = gd.enemyScale(round);
    assert.deepEqual([atkMul, hpMul, speedMul, aspdAdd], expected, `${mode} R${round}`);
  }

  const gd = new GameData(data, 'mode_multi_abyss');
  const h = makeBattle({ data: new DataSource(data, null), autoFinish: false });
  const wave = buildNormalWave(gd, createRng(1), forcePick(GROUND(3)), 3);
  const spec = wave.spawns[0];
  const e = h.spawn(spec.enemyKey, { mods: spec.mods });
  assert.equal(e.base.maxHp, e.def.maxHp * 1.44);
  assert.equal(e.base.atk, e.def.atk * 1.21);
  assert.equal(e.base.moveSpeed, e.def.moveSpeed * 1.3);
  assert.equal(e.base.aspd, e.def.aspd + 15);

  const mods = roundMods(gd.enemyScale(5));
  const regular = h.spawn(slots.N, { mods });
  assert.equal(regular.base.maxHp, regular.def.maxHp * 2.2464);
  const instrument = h.spawn('enemy_1200_msfjin', { mods });
  assert.equal(instrument.s.maxHp, Math.round(instrument.def.maxHp * 1.2 ** 3));
  const shell = h.spawn('enemy_9016_acstmr', { mods });
  assert.equal(shell.s.maxHp, Math.round(shell.def.maxHp * 1.2 ** 3));
  const token = h.spawn('enemy_9024_acsgnt', { mods });
  assert.deepEqual([token.base.maxHp, token.base.atk, token.base.aspd, token.base.moveSpeed],
    [token.def.maxHp, token.def.atk, token.def.aspd, token.def.moveSpeed]);
  assert.deepEqual(roundMods(gd.enemyScale(5), true), {
    atkMul: 1.331, speedMul: 1.3, aspdAdd: 15, roundEnemyExcludeEffect: 'aceffect_enemy_8',
  });

  const lower = new GameData(getVersionData('act3autochess@V3_1_1'), 'mode_multi_abyss');
  assert.deepEqual(lower.enemyScale(15), {
    atkMul: 2.143589, hpMul: 11.192754, speedMul: 1, supplyHpMul: 3.401222,
    roundEnemyExcludeEffect: 'aceffect_enemy_9',
  });
});

test('round 13 测试用动力装甲 uses each half’s co-op Abyss stats', () => {
  const key = 'enemy_1254_lypa_2';
  for (const [version, hp, speed] of [
    [data, 102339, 1.56],
    [getVersionData('act3autochess@V3_1_1'), 90119, 1.2],
  ]) {
    const gd = new GameData(version, 'mode_multi_abyss');
    const round = 13;
    const wave = buildNormalWave(gd, createRng(1), forcePick(pickOf(round, 'SPECIAL', key, slots.N, key, false)), round);
    const spawn = wave.spawns.find(s => s.enemyKey === key);
    assert.ok(spawn);
    const h = makeBattle({ data: new DataSource(version, null), autoFinish: false });
    const unit = h.spawn(spawn.enemyKey, { tag: spawn.tag, mods: spawn.mods });
    assert.equal(unit.isBoss, false);
    assert.equal(unit.bossPool, null);
    assert.equal(Math.round(unit.s.maxHp), hp);
    assert.equal(Math.round(unit.s.atk), 1656);
    assert.equal(unit.s.moveSpeed, speed);
    assert.equal(unit.lpr, 1);
  }
});

test('a BOSS-rank escort uses its own stats and leaves the shared boss pool untouched', () => {
  const pool = new LocalBossPool(1e6);
  const key = 'enemy_ranked_escort';
  const h = makeBattle({ kind: 'boss', sharedBoss: pool, autoFinish: false,
    defs: { enemies: { [key]: enemyRec({ key, rank: 'BOSS', hp: 10000, lpr: 1, speed: 0 }) } } });
  const escort = h.spawn(key, { mods: { hpMul: 2 } });
  const leader = h.spawn(key, { tag: 'boss' });
  assert.equal(escort.def.rank, 'BOSS');
  assert.equal(escort.isBoss, false);
  assert.equal(escort.s.maxHp, 20000);
  assert.equal(escort.lpr, 1);
  h.b.dealDamage({ source: null, target: escort, amount: 500, type: 'true' });
  assert.equal(escort.hp, 19500);
  assert.equal(pool.hp, 1e6);
  assert.equal(leader.isBoss, true);
  assert.equal(leader.s.maxHp, pool.maxHp);
});

test('the hidden rounds an empty wave was drawn on keep their flyer and ground actions', () => {
  for (const id of ['act3autochess_h02', 'act3autochess_h04', 'act3autochess_h06']) {
    const keys = new Set((data.waves[id]?.spawns || []).map((s) => s.key));
    assert.ok([slots.N, slots.E, slots.S].some((k) => keys.has(k)), `${id}: no ground placeholder action`);
    assert.ok([slots.NF, slots.EF, slots.SF].some((k) => keys.has(k)), `${id}: no flyer placeholder action`);
  }
});

test('third-season templates carry the engine\'s spawn time and route index, never a preDelay-only record', () => {
  for (const [id, wave] of Object.entries(data.waves)) {
    if (!id.startsWith('act3autochess_')) continue;
    const routes = Array.isArray(wave.routes) ? wave.routes.length : 0;
    for (const s of wave.spawns || []) {
      assert.ok(Number.isFinite(s.time) && s.time >= 0, `${id}: ${s.key} has no engine time`);
      assert.equal(s.preDelay, undefined, `${id}: ${s.key} still carries preDelay instead of time`);
      assert.ok(Number.isInteger(s.count) && s.count >= 1, `${id}: ${s.key} has no count`);
      assert.ok(!routes || s.routeIndex < routes, `${id}: ${s.key} routes to ${s.routeIndex} of ${routes}`);
    }
  }
});

test('third-season spawns use the second season\'s fields (time, key, count, interval, routeIndex, slot)', () => {
  // the engine reads the same record shape in every version (server/match/waves.js templateSpawns); the third season's
  // first import wrote `preDelay` instead of `time`, which the engine ignored, so the shape is pinned here
  const reference = data.waves.act1autochess_01.spawns.find((s) => s.slot);
  assert.deepEqual(Object.keys(reference).sort(), ['count', 'interval', 'key', 'routeIndex', 'slot', 'time']);
  const allowed = new Set(['time', 'key', 'count', 'interval', 'routeIndex', 'slot']);
  let checked = 0;
  for (const [id, wave] of Object.entries(data.waves)) {
    if (!id.startsWith('act3autochess_')) continue;
    // boss / hidden-core escort templates (h07_*, h08_*) carry tag: boss / part spawns built by import-third-bosses.mjs
    if ((wave.spawns || []).some((s) => s.tag)) continue;
    for (const s of wave.spawns || []) {
      checked++;
      for (const k of Object.keys(s)) assert.ok(allowed.has(k), `${id}: unexpected spawn field ${k}`);
      for (const k of ['time', 'key', 'count', 'interval', 'routeIndex']) assert.ok(k in s, `${id}: ${s.key} lacks ${k}`);
      assert.equal(s.preDelay, undefined, `${id}: ${s.key} still carries preDelay`);
    }
  }
  assert.ok(checked > 100, `templates checked: ${checked} spawns`);
});

for (const version of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
  test(`${version}: fast simulation caps fixed escorts while keeping its leaders`, () => {
    const values = getVersionData(version);
    const gd = new GameData(values, 'mode_single_funny');
    const rng = createRng(42);
    const { factions } = setupMatchWaves(gd, rng);
    const templates = gd.roundCfg(gd.bossRound).bossTemplates;
    for (const bossId of Object.keys(templates)) {
      const wave = buildBossWave(gd, rng, factions, gd.bossRound, { bossId, solo: true });
      assert.ok(wave.spawns.some((spawn) => spawn.tag === 'boss'), bossId);
      const tpl = gd.wave(wave.templateId);
      for (const spawn of wave.spawns) {
        if (spawn.tag === 'boss' || spawn.tag === 'part') continue;
        const action = tpl.spawns[spawn.actionIndex];
        if (values.factions.generation.placeholders[action.key]) continue;
        const fly = wave.routes[spawn.routeIndex].motion === 'FLY';
        const limit = Math.max(...tpl.spawns
          .filter((s) => values.factions.generation.placeholders[s.key]?.fly === fly)
          .map((s) => values.enemies[s.key].be * s.count));
        assert.ok(values.enemies[spawn.enemyKey].be <= limit, `${bossId}: ${spawn.enemyKey} exceeds ${limit}`);
      }
    }
    const spider = buildBossWave(gd, rng, factions, gd.bossRound, { bossId: 'boss_12', solo: true });
    assert.ok(spider.spawns.some((spawn) => spawn.enemyKey === 'enemy_1424_lrboom'));
  });

  test(`${version}: every sampled wave stays nonempty and each random spawn fits its own budget`, () => {
    const versionData = getVersionData(version);
    const placeholders = versionData.factions.generation.placeholders;
    const score = (key, count = 1) => {
      const { attrPower, beFactor } = versionData.enemies[key];
      return Math.fround(Math.fround(attrPower * count) / (beFactor || 1));
    };
    function checkWave(gd, wave, label) {
      const template = gd.wave(wave.templateId);
      assert.ok(wave.spawns.length > 0, `${label}: ${wave.templateId} has no enemies`);
      for (const spawn of wave.spawns) {
        assert.ok(wave.routes[spawn.routeIndex], `${label}: ${wave.templateId} has an invalid spawn route`);
        const action = template.spawns[spawn.actionIndex];
        const slot = placeholders[action.key];
        if (!slot || spawn.tag === 'boss' || spawn.tag === 'part') continue;
        const actual = score(spawn.enemyKey) * spawn.count;
        const cap = score(action.key, action.count);
        assert.ok(actual <= cap + 1e-6, `${label} ${wave.templateId} action ${spawn.actionIndex}: ${actual} > ${cap}`);
        assert.ok(!gd.inactiveEnemies.has(spawn.enemyKey), `${label}: banned companion ${spawn.enemyKey}`);
        const expected = slot.cls === 'special' ? wave.pick.key : slot.cls === 'elite' ? wave.pick.elite : wave.pick.normal;
        assert.equal(spawn.enemyKey, expected, `${label}: spawn from another group`);
      }
    }
    for (const modeId of Object.keys(versionData.config.modes)) {
      const gd = new GameData(versionData, modeId);
      for (let seed = 1; seed <= 128; seed++) {
        const rng = createRng(seed * 2654435761 + 12345);
        const { factions } = setupMatchWaves(gd, rng);
        for (let round = 1; round <= Math.max(gd.lastRound, gd.hiddenRound ?? 0); round++) {
          const cfg = gd.roundCfg(round);
          if (!cfg) continue;
          const label = `${modeId} seed ${seed} R${round}`;
          if (round === gd.bossRound || round === gd.hiddenRound) {
            for (const bossId of Object.keys(cfg.bossTemplates ?? {})) {
              for (const solo of gd.isSolo ? [true] : [false, true]) {
                checkWave(gd, buildBossWave(gd, rng, factions, round, { bossId, solo }), label);
              }
            }
          } else if (cfg.template) {
            checkWave(gd, buildNormalWave(gd, rng, factions, round), label);
          }
        }
      }
    }
  });
}
