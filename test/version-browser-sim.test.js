// The page's simulation of another official version's set (versions M1, DESIGN §35.23): loadBrowserSim hands the
// content modules the version marker (config.version) and the season (config.season), so a 第一期 battle simulated on
// the page finds kits by charId and item behaviour by effectId exactly like the version host — before, the browser data
// had no `config` and every version branch took the default path (another operator's kit, another item's effect) — and a
// 第三期 battle installs the season-gated bond code too (bonds/third.js `install` returns unless
// config.season === 'act3autochess'; bonds/core.js and support.isFirstPeriod read the season as well), instead of
// gaining Ursus temporary layers and losing every one of them at settlement (the user's report). The browser reads the
// content modules' gameData() through the /data.js stand-in (getSimData(), the injected data): here setGameData(sim.raw)
// does that, since a Node test otherwise reads server/data.js's default singleton. The default page data (data=null: the
// loader fetches /data/*.json itself, never config.json) stays without `config`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadBrowserSim, SIM_DATA_FILES } from '../public/js/battle/simLoader.js';
import { setGameData, isVersionData, isFirstPeriod } from '../server/sim/content/support/index.js';
import { officialKitKey } from '../server/sim/content/index.js';
import { battleEffectOf } from '../server/sim/content/items/battle.js';
import { setSimData, getSimData, DataSource } from '../server/sim/simdata.js';
import { getVersionData } from '../server/data.js';
import { makeBattle, chessRec, enemyRec } from './helpers/battleHarness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = pathToFileURL(path.join(ROOT, 'server/sim')).href + '/';
const readDir = (dir) => Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => [f.slice(0, -5), JSON.parse(readFileSync(path.join(dir, f), 'utf8'))]));

after(() => { setGameData(null); setSimData(null); });

test('a 第一期下半 set simulated on the page runs the version host\'s kits and item behaviour', async () => {
  const full = readDir(path.join(ROOT, 'data/versions/act1autochess'));
  const sim = await loadBrowserSim({ base: BASE, data: full, cs: 'a'.repeat(64), bounds: null });
  assert.deepEqual(sim.raw.config, { season: full.config.season, version: full.config.version }, 'the version marker and its season reach the browser data');
  assert.ok(Object.isFrozen(sim.raw.config));
  setGameData(sim.raw); // the /data.js stand-in
  assert.equal(isVersionData(), true);
  assert.equal(isFirstPeriod(), true, '第一期规则判定（support isFirstPeriod）在页面上也按第一期跑');
  // 50 chess ids of 第一期下半 name other operators than in 第二期下半: each gets the kit the host gives it
  let reused = 0;
  const def = JSON.parse(readFileSync(path.join(ROOT, 'data/chess.json'), 'utf8'));
  for (const [id, rec] of Object.entries(full.chess)) {
    if (!def[id] || def[id].charId === rec.charId) continue;
    reused++;
    assert.equal(officialKitKey(rec, sim.raw), officialKitKey(rec, full), `${id} (${rec.charId}) runs the host's kit`);
  }
  assert.ok(reused >= 50, `reused chess ids checked: ${reused}`);
  assert.equal(officialKitKey(full.chess.chess_char_1_04_a, sim.raw), 'chess_char_2_07_a', 'char_143_ghost: its own kit');
  // item ids 第一期下半 gives other effects (chess_item_1_02_e_a is 阿戈尔重刃 there, 坚守盾牌 in the default data): the
  // page dispatches every item to the behaviour the host dispatches it to
  const page = Object.fromEntries(Object.keys(full.items).map((id) => [id, battleEffectOf(id)]));
  setGameData(full); // the version host's data (with config)
  const host = Object.fromEntries(Object.keys(full.items).map((id) => [id, battleEffectOf(id)]));
  setGameData(null); // the default data
  const byDefaultKey = Object.fromEntries(Object.keys(full.items).map((id) => [id, battleEffectOf(id)]));
  assert.deepEqual(page, host);
  const differs = Object.keys(page).filter((id) => page[id] !== byDefaultKey[id]);
  assert.ok(differs.length > 0, 'some reused item ids run another behaviour than the default lookup');
});

test('a 第三期 set simulated on the page keeps its season and installs the season-gated battle content (Ursus converts)', async () => {
  const third = getVersionData('act3autochess@V3_1');
  const files = Object.fromEntries(SIM_DATA_FILES.map((n) => [n, third[n]]));
  const sim = await loadBrowserSim({ base: BASE, data: { ...files, config: third.config }, cs: 'c'.repeat(64), bounds: null });
  assert.deepEqual(sim.raw.config, { season: 'act3autochess', version: third.config.version }, 'the third-season data reaches the page with its season');
  assert.equal(sim.raw.config.version.id, 'act3autochess@V3_1');
  assert.ok(Object.isFrozen(sim.raw.config));
  assert.equal(getSimData(), sim.raw, 'the /data.js stand-in serves the injected data');
  assert.equal(getSimData().config.season, 'act3autochess');
  setGameData(sim.raw);
  assert.equal(isVersionData(), true);
  assert.equal(isFirstPeriod(), false);

  // 浏览器端战斗 = 注入的数据 + 乌萨斯盟约(3 人) + 转化临时层数的特质 garrison_184_a（服务端同样如此）。击倒一个敌人后
  // （installUrsus 的 kill 钩子 temp_bond_stack_cnt = 2），battleEnd 把 2 层临时层数转成 2 层固定层数；
  // 旧形状只有 config.version 时，页面加载器从官方版本 ID 恢复赛季，仍应正常转化。
  const rec = chessRec({ id: 'test_page_ursus_a', bonds: ['ursusShip'], stats: { atk: 100, maxHp: 1000 }, rangeGrid: [[0, 0], [0, 1], [1, 0]] });
  rec.garrisonIds = ['garrison_184_a'];
  const page = { ...sim.raw, chess: { ...sim.raw.chess, [rec.chessId]: rec },
    enemies: { ...sim.raw.enemies, enemy_page_test: enemyRec({ key: 'enemy_page_test', hp: 100000, def: 0, res: 0, speed: 0 }) } };
  const ursus = (data) => {
    setGameData(data);
    const h = makeBattle({ data: new DataSource(data, null), units: [{ chessId: rec.chessId, uid: 1, row: 10, col: 4 }],
      bonds: { ursusShip: { active: true, count: 3, tier: 2, layers: 0 } }, timeLimit: 120, autoFinish: false });
    h.step(1);
    const u = h.b.allyUnits.find((x) => x.kind === 'op');
    const e = h.spawn('enemy_page_test', { pos: [10, 5] });
    h.b.dealDamage({ source: u, target: e, amount: 1e6, type: 'true' });
    const temporary = h.b.getPlayer('p1').temporaryLayers?.ursusShip ?? 0;
    h.b.forceEnd('timeout');
    return { temporary, gains: h.b.result().perPlayer.p1.layerGains?.ursusShip ?? 0, errors: h.b.errors };
  };
  try {
    const installed = ursus(page);
    assert.equal(installed.temporary, 2, '击倒敌人加 2 层临时层数（installUrsus 的 kill 钩子）');
    assert.equal(installed.gains, 2, 'battleEnd 把 2 层临时层数转成固定层数');
    assert.deepEqual(installed.errors, []);
    const legacy = await loadBrowserSim({ base: BASE, data: { ...files, config: { version: third.config.version } },
      cs: 'd'.repeat(64), bounds: null });
    assert.equal(legacy.raw.config.season, 'act3autochess');
    assert.deepEqual(ursus({ ...page, config: legacy.raw.config }), installed);

    const unmarked = ursus({ ...page, config: { version: { id: 'unknown-version' } } });
    assert.equal(unmarked.temporary, 0);
    assert.equal(unmarked.gains, 0);
    assert.equal(unmarked.errors.length, 1);
    assert.match(unmarked.errors[0].message, /ursusShip is active.*version set did not reach the simulation/);
  } finally {
    setGameData(null);
  }
});

test('the default content set passed as data carries its season but no version marker (page sets unchanged)', async () => {
  const files = Object.fromEntries(SIM_DATA_FILES.map((n) => [n, JSON.parse(readFileSync(path.join(ROOT, 'data', `${n}.json`), 'utf8'))]));
  const config = JSON.parse(readFileSync(path.join(ROOT, 'data/config.json'), 'utf8'));
  const sim = await loadBrowserSim({ base: BASE, data: { ...files, config }, cs: 'b'.repeat(64), bounds: null });
  // 玩家插件的玩法内容集（vanilla:false）把原版 data/config.json 一并列出：加载器带上它的 season，页面数据与服务端
  // getData() 同形；没有 config.version，所以版本门控（isVersionData / isFirstPeriod）仍走默认路径。
  assert.deepEqual(sim.raw.config, { season: config.season });
  setGameData(sim.raw);
  assert.equal(isVersionData(), false);
  assert.equal(isFirstPeriod(), false);
  assert.deepEqual(Object.keys(sim.raw), [...SIM_DATA_FILES, 'config']);
});

test('the default data loaded on the page (data=null) still carries no config (unchanged)', async () => {
  const fetched = [];
  const fetchFn = async (url) => {
    const name = /\/data\/([a-z]+)\.json$/.exec(url)?.[1];
    fetched.push(name);
    return { ok: true, json: async () => JSON.parse(readFileSync(path.join(ROOT, 'data', `${name}.json`), 'utf8')) };
  };
  const sim = await loadBrowserSim({ base: BASE, fetchFn });
  assert.deepEqual([...fetched].sort(), [...SIM_DATA_FILES].sort(), 'the loader fetches the eleven files, never config.json');
  assert.equal('config' in sim.raw, false, 'the page\'s own data keeps no config');
  assert.deepEqual(Object.keys(sim.raw), SIM_DATA_FILES);
  setGameData(sim.raw);
  assert.equal(isVersionData(), false);
});
