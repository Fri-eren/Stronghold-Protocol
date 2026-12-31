// A local extract older than this version's extractor is reported through what this branch's setup checks: the three
// prefix gaps `localGaps` names (enemy spines, token spines, battlefield scenes) and the scene install plan
// (`sceneInstallPlan`, tools/setup.mjs). This branch has no manifest group-count, scene-version or fx-catalog freshness
// check — upstream 0.3.1's assessLocal / fxCatalogReport / doctorLocalDetail / artRowAfterScenes / scene-version helpers
// and the fx repair command (GitHub #665, docs/history/0.3.1.md §54.11) were not ported here. The tests below assert that
// absence and the branch's real reports instead of inventing the API. The expected group set is
// tools/local-extract/expected.mjs, kept equal to `extract.py --print-jobs` (no game client). These tests never call
// checkLocal(), so they do not read the machine's data/local-assets.json.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXPECTED_FX, EXPECTED_LOCAL_GROUPS, EXPECTED_SCENE } from '../tools/local-extract/expected.mjs';
import * as setup from '../tools/setup.mjs';
import {
  IS_WIN, ROOT, VENV_DIR, localGaps, sceneInstallPlan, venvPython,
} from '../tools/setup.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'tools/setup.mjs'), 'utf8');
const PY = ['python3', 'python'].find((bin) => spawnSync(bin, ['--version']).status === 0);
const ENV = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };

describe('expected.mjs matches the extractor (no game client)', { skip: !PY && 'no python3' }, () => {
  test('--print-jobs expectedGroups and fx fields', () => {
    const r = spawnSync(PY, ['-I', '-B', path.join(ROOT, 'tools/local-extract/extract.py'), '--print-jobs'], { encoding: 'utf8', env: ENV });
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.deepEqual(j.expectedGroups, [...EXPECTED_LOCAL_GROUPS]);
    assert.deepEqual(j.fx.groups, [...EXPECTED_FX.groups]);
    assert.equal(j.fx.manifestVersion, EXPECTED_FX.manifestVersion);
    assert.equal(j.fx.version, EXPECTED_FX.formatVersion);
    assert.equal(j.fx.indexVersion, EXPECTED_FX.indexVersion);
    assert.equal(j.fx.meshVersion, EXPECTED_FX.meshVersion);
    assert.equal(j.fx.optIn, true);
    assert.equal(j.scenes.version, EXPECTED_SCENE.version);
  });
});

test('this version expects 128 local groups, 41 battlefields and scene/tex', () => {
  // 本分支 expected.mjs 由 extract.py expected_local_groups() 生成（6 emoticon + 1 guide + 5 map + 6 mesh +
  // 1 module + 1 projectiles + 42 scene（41 个战场 + scene/tex）+ 63 spine + 3 ui，共 128；第 6 个 mesh 组是
  // 第三期盐坨子炮的 mesh/trap_19）；
  // 上游 0.3.1 的 82 组是旧版提取器的集合。
  assert.equal(EXPECTED_LOCAL_GROUPS.length, 128);
  assert.equal(new Set(EXPECTED_LOCAL_GROUPS).size, 128);
  const scenes = EXPECTED_LOCAL_GROUPS.filter((g) => g.startsWith('scene/'));
  assert.equal(scenes.length, 42);
  assert.ok(scenes.includes('scene/tex'));
  assert.equal(scenes.filter((g) => g !== 'scene/tex').length, 41);
  assert.deepEqual(EXPECTED_FX.groups, ['fx', 'fx/prefabs', 'fx/tex', 'fx/mesh']);
  assert.equal(EXPECTED_FX.indexVersion, 3);
  assert.equal(EXPECTED_FX.manifestVersion, 1);
  assert.equal(EXPECTED_FX.formatVersion, 1);
  assert.equal(EXPECTED_FX.meshVersion, 2);
  assert.equal(EXPECTED_SCENE.version, 4);
});

test('prefix-only gaps keep the older sentences', () => {
  // 本分支 localGaps(local) 只读 checkLocal() 的 enemySpines / tokenSpines / scenes 三个前缀，句子还是旧版；
  // 上游 #665 的清单分组、场景版本和 fx 目录检查在本分支不存在（见下一条用例）。
  assert.equal(localGaps({ enemySpines: true, tokenSpines: true }), '');
  assert.equal(localGaps({ enemySpines: true, tokenSpines: false }), '，缺少新版的自选召唤物模型');
  assert.match(localGaps({ enemySpines: true, tokenSpines: true, scenes: false }), /各战场官方场景/);
  assert.equal(localGaps.length, 1, '本分支只接受 checkLocal() 这一个参数');
});

test('only the scene/act prefix is checked: a set that lacks scene/tex still reads as done', () => {
  // 上游 #665 逐组比对 expected.mjs，缺 scene/tex 会报「这一版期望 N 个分组」并让 setup 警告；
  // 本分支没有 assessLocal：checkLocal() 的 scenes 只看 scene/act 前缀（tools/setup.mjs checkLocal），
  // 所以缺 scene/tex 的清单在本分支仍被当成已提取。
  assert.match(SRC, /scenes: has\('scene\/act'\)/);
  assert.equal(localGaps({ enemySpines: true, tokenSpines: true, scenes: true }), '', '缺 scene/tex 不被本分支的前缀检查发现');
  const plan = sceneInstallPlan({ hasScenes: true, client: true, python: true });
  assert.equal(plan.state, 'ok');
  assert.equal(plan.run, false);
  assert.match(plan.detail, /0\.2\.5 素材/);
  assert.match(plan.detail, /金属地块/);
  assert.doesNotMatch(plan.detail, /scene\/tex|这一版期望|已有 \d+ 个分组/);
});

test('a full prefix set is fresh, and count / extra groups are ignored', () => {
  // 本分支没有「count 与列出条目不一致即过期」的检查，也不看清单里多出来的分组（上游 #665 的规则未移植）。
  const full = { manifest: true, count: 127, enemySpines: true, tokenSpines: true, scenes: true };
  assert.equal(localGaps(full), '');
  const extra = { ...full, count: 9999, missingGroups: ['scene/tex'], extraGroups: ['old/leftover'], fx: { a: {} } };
  assert.equal(localGaps(extra), '', '多出的分组/错误 count 不影响本分支的前缀判断');
  assert.equal(localGaps({ ...full, enemySpines: false }), '，缺少新版的灼热/炽焰源石虫模型');
  assert.equal(localGaps({ ...full, enemySpines: false, tokenSpines: false, scenes: false }),
    '，缺少新版的灼热/炽焰源石虫模型和自选召唤物模型和各战场官方场景');
});

test('this branch has no new-version local-extract freshness API', () => {
  // 上游 tools/setup.mjs 的这一组检查函数在本分支都不导出；本分支 setup 的本地素材检查只有
  // localGaps 与 sceneInstallPlan（源码第 6、7 步）。
  for (const name of ['assessLocal', 'artRowAfterScenes', 'doctorLocalDetail', 'fxCatalogReport', 'fxReextractCommand',
    'localArtDetail', 'localArtState', 'sceneAskDefault', 'sceneFilesPartial', 'sceneVersionOnlyGap']) {
    assert.equal(setup[name], undefined, `本分支不应导出 ${name}`);
  }
  assert.equal(typeof localGaps, 'function');
  assert.equal(typeof sceneInstallPlan, 'function');
  // 也没有 fx 目录检查或 fx 修复命令：setup.mjs 里不出现 local-fx / fx 相关函数。
  assert.doesNotMatch(SRC, /local-fx|fxCatalog|assessLocal|EXPECTED_(?:LOCAL_GROUPS|FX)|--fx-set|'--only fx'/);
});

test('a missing manifest is a skip row, not a stale art row', () => {
  // 本分支第 6 步: 有清单就 ok, 没有就 skip, 不会打开清单判定过期。
  assert.match(SRC, /add\(local\.manifest \? 'ok' : 'skip', '本地客户端美术（可选）'/);
  assert.match(SRC, /const already = local\.manifest && local\.dirPresent;/);
  assert.equal(localGaps(null), '', '没有本地对象时没有缺口可报');
});

// 本分支的场景计划：有场景 → ok；--check 只报告不运行；没有场景时给出 --scenes 的建议。
test('an extracted scene set is ok; --check only reports and changes nothing', () => {
  const ok = sceneInstallPlan({ hasScenes: true, client: true, python: true });
  assert.equal(ok.state, 'ok');
  assert.equal(ok.run, false);
  assert.match(ok.detail, /已提取各战场官方场景/);
  // hasScenes 先于 check：--check 时已提取的集合仍是 ok，不会改成警告。
  assert.equal(sceneInstallPlan({ hasScenes: true, check: true }).state, 'ok');
  const check = sceneInstallPlan({ hasScenes: false, check: true, client: true, python: true });
  assert.equal(check.state, 'skip');
  assert.equal(check.run, false);
  assert.match(check.detail, /未提取各战场官方场景/);
  assert.match(check.detail, /node tools\/setup\.mjs --scenes/);
  assert.match(check.detail, /金属地块/);
});

// 没有本机客户端或客户端缺资源时只给出复制完整包的建议，不给出下载命令（这是本分支的兜底文案）。
test('a missing or incomplete client keeps the metal board and names no download command', () => {
  const none = sceneInstallPlan({ hasScenes: false, client: false, python: true });
  assert.equal(none.state, 'skip');
  assert.equal(none.run, false);
  assert.match(none.detail, /没有本机客户端/);
  assert.match(none.detail, /完整包已带场景时可复制 public\/assets\/local 和 data\/local-assets\.json/);
  assert.doesNotMatch(none.detail, /--scenes/);
  assert.doesNotMatch(none.detail, /--local/);
  const incomplete = sceneInstallPlan({ hasScenes: false, client: 'incomplete', python: true });
  assert.equal(incomplete.state, 'warn');
  assert.equal(incomplete.run, false);
  assert.match(incomplete.detail, /客户端缺少卫戍协议资源/);
  assert.match(incomplete.detail, /金属地块/);
  assert.doesNotMatch(incomplete.detail, /--scenes/);
});

// 缺 Python 3.8+ 或 UnityPy / lz4 / Pillow 时只警告，不运行提取。
test('a missing Python or the extract dependencies warns and never runs', () => {
  const noPy = sceneInstallPlan({ hasScenes: false, client: true, python: false });
  assert.equal(noPy.state, 'warn');
  assert.equal(noPy.run, false);
  assert.match(noPy.detail, /没有 Python 3\.8\+/);
  const noDeps = sceneInstallPlan({ hasScenes: false, client: true, python: true, deps: false });
  assert.equal(noDeps.state, 'warn');
  assert.equal(noDeps.run, false);
  assert.match(noDeps.detail, /UnityPy \/ lz4 \/ Pillow/);
});

test('the scene download is not started unless --scenes or --yes', () => {
  // 本分支没有上游的 partial / version-only 分支：询问（ask）本身不运行 extract.py，只有 --scenes / --yes
  // （或 --scenes 已提取过时强制重跑）才把 run 置真。
  const ask = sceneInstallPlan({ hasScenes: false, client: true, python: true });
  assert.equal(ask.state, 'ask');
  assert.equal(ask.run, false);
  assert.match(ask.detail, /约 23 MB/);
  const declined = sceneInstallPlan({ hasScenes: false, client: true, python: true, declined: true });
  assert.equal(declined.state, 'skip');
  assert.equal(declined.run, false);
  assert.match(declined.detail, /已跳过战场场景（node tools\/setup\.mjs --scenes）/);
  // 询问时输入 yes 不等于 --yes：plan 只认 force / yes 两个参数（answer 字段本分支不读）。
  assert.equal(sceneInstallPlan({ hasScenes: false, client: true, python: true, answer: true }).run, false);
  assert.equal(sceneInstallPlan({ hasScenes: false, client: true, python: true, force: true }).run, true);
  assert.equal(sceneInstallPlan({ hasScenes: false, client: true, python: true, yes: true }).run, true);
  // --scenes 在场景已存在时仍重新提取。
  assert.equal(sceneInstallPlan({ hasScenes: true, client: true, python: true, force: true }).run, true);
});

// 省略 hasScenes 的调用仍走旧的兜底分支（check / 无客户端）。
test('callers that omit hasScenes still use the fallback branches', () => {
  assert.equal(sceneInstallPlan().state, 'skip', '没有客户端时走 skip');
  assert.match(sceneInstallPlan().detail, /没有本机客户端/);
  const check = sceneInstallPlan({ check: true, client: true, python: true });
  assert.equal(check.state, 'skip');
  assert.match(check.detail, /未提取各战场官方场景/);
});

test('setup step 7 wires only the scene plan, with the venv interpreter and one prompt', () => {
  // 本分支 setup 只做「场景安装计划」：第 7 步从 checkLocal().scenes 等字段调用 sceneInstallPlan，
  // 询问一次，下载/提取用 .venv-extract 的解释器（不是 PATH 上的 python），且只有 --only scene 这一个提取任务。
  const step7 = SRC.indexOf('// 7. official battlefield scenes');
  assert.ok(step7 > 0, 'setup.mjs 第 7 步的注释存在');
  const tail = SRC.slice(step7);
  assert.equal((tail.match(/sceneInstallPlan\(/g) || []).length, 1);
  assert.match(tail, /const sceneLocal = checkLocal\(\);/);
  assert.match(tail, /const clientFlag = sceneClient\?\.autochess \? true : \(sceneClient \? 'incomplete' : false\);/);
  assert.match(tail, /hasScenes: sceneLocal\.scenes, client: clientFlag, python: !!scenePy, check: opts\.check,/);
  assert.match(tail, /declined: !!loadState\(\)\.sceneDeclined, force: opts\.scenes === 'force', yes: opts\.yes,/);
  assert.equal((SRC.match(/ask\('现在下载并提取吗？'/g) || []).length, 1);
  assert.match(SRC, /const vpy = venvPython\(\);/);
  assert.match(tail, /run\(venv\.python, \[FETCH_SCENES_PY\]/);
  assert.match(tail, /run\(venv\.python, \[EXTRACT_PY, '--game', sceneClient\.path, '--only', 'scene'\]/);
  assert.equal((SRC.match(/'--only', 'scene'/g) || []).length, 1);
  assert.match(SRC, /11 个战场/);
});

// setup 用项目内 .venv-extract 的解释器（路径随平台变化），不是 PATH 上的 python。
test('the scene helper uses the project venv interpreter, not python on PATH', () => {
  assert.equal(IS_WIN, process.platform === 'win32');
  assert.equal(ROOT, REPO, 'tools/setup.mjs 的 ROOT 是仓库根目录');
  assert.equal(VENV_DIR, path.join(ROOT, '.venv-extract'));
  assert.equal(venvPython(), path.join(VENV_DIR, IS_WIN ? 'Scripts' : 'bin', IS_WIN ? 'python.exe' : 'python'));
  assert.equal(path.relative(ROOT, venvPython()),
    path.join('.venv-extract', IS_WIN ? 'Scripts' : 'bin', IS_WIN ? 'python.exe' : 'python'));
});
