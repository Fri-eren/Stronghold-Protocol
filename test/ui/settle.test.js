// The settlement flow's own facts (screens/settle.js): the LV strip counted from the stored match records (a level per
// 300 experience, LV 60 at most) — this branch leaves the official 60-level 卫戍认证 and 每日防卫目标 strip out (see the
// file's head comment) — plus the small helpers of the cards (the promotion status, the ace, time and date). The pages
// themselves: test/ui/mock.e2e.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { equippedLineup } from '../../public/dev/settle-fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try {
    const body = readFileSync(path.join(ROOT, 'data', name), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const S = await import('../../public/js/screens/settle.js');
const { data } = await import('../../public/js/data.js');
await data.loadAll('chess', 'items', 'assets');
// 本分支的 rewards 只有本轮奖励表与系数：没有上游官方 UI 线的 milestones（60 级卫戍认证）与 daily（每日防卫目标），
// 见 tools/build-data.mjs 的 rewards 生成段和 public/js/screens/settle.js 头注释。
const REWARDS = JSON.parse(readFileSync(path.join(ROOT, 'data/config.json'), 'utf8')).rewards;
const MS = REWARDS.milestones;
const DAILY = REWARDS.daily;
const at = (d, h, m = 0) => new Date(2026, 9, d, h, m).getTime();

/** A stored record (ui/stats.js shape) whose own row earned `reward` over `rounds`. */
const rec = (id, t, { reward = 0, rounds = 0, trophies = 0, end = 'settled', content = undefined } = {}) => ({
  id, t, end, selfId: 'me', ...(content ? { content } : {}),
  players: [{ playerId: 'me', seat: 0, roundsPassed: rounds, reward, trophies }, { playerId: 'mate', seat: 1, roundsPassed: rounds, reward: 999, trophies: 9 }],
});

test('the data: no 60-level 卫戍认证 table or daily goal in this branch; 14 reward rows', () => {
  // 本分支省略官方 60 级卫戍认证与每日防卫目标（public/js/screens/settle.js 头注释：2026-10-13 起没有这两种货币），
  // tools/build-data.mjs 的 rewards 只生成 itemId / baseByRoundsPassed / formula / 两个系数，所以 milestones 与 daily 不存在。
  assert.equal(MS, undefined);
  assert.equal(DAILY, undefined);
  assert.deepEqual(Object.keys(REWARDS).sort(), ['baseByRoundsPassed', 'difficultyFactor', 'formula', 'itemId', 'modeFactor']);
  assert.equal(REWARDS.itemId, 'act2autochess_token_chess');
  assert.equal(REWARDS.baseByRoundsPassed.length, 14);
  assert.deepEqual(REWARDS.baseByRoundsPassed[0], { round: 1, count: 10, dailyPoint: 10 });
  assert.equal(REWARDS.baseByRoundsPassed.at(-1).round, 14);
  assert.ok(REWARDS.baseByRoundsPassed.every((r, i) => i === 0 || r.count > REWARDS.baseByRoundsPassed[i - 1].count), 'rising by round');
  // 本分支的 LV 是每级 300 经验、封顶 60（settle.js 头注释与 LV_EXP / LV_MAX）
  assert.equal(S.LV_EXP, 300);
  assert.equal(S.LV_MAX, 60);
});

test('levelOf: the levels reached and the progress into the next, MAX past the last', () => {
  // 本分支每级 300 经验、封顶 LV 60（settle.js 头注释），levelOf(total) 返回当前等级内的进度 exp，不是官方累计认证档位。
  assert.deepEqual(S.levelOf(0), { lv: 1, exp: 0, max: false });
  assert.deepEqual(S.levelOf(99), { lv: 1, exp: 99, max: false });
  assert.deepEqual(S.levelOf(100), { lv: 1, exp: 100, max: false });
  assert.deepEqual(S.levelOf(425), { lv: 2, exp: 125, max: false });
  assert.deepEqual(S.levelOf(S.LV_EXP * (S.LV_MAX - 1)), { lv: 60, exp: 300, max: true });
  assert.equal(S.levelOf(1e9).lv, 60);
  assert.equal(S.levelOf(-5).lv, 1, 'a broken total counts as none');
});

test('daily points by rounds passed: the table column only; this branch has no daily goal or 04:00 reset', () => {
  // 本分支没有每日防卫目标：settle.js 不导出 dailyPointsFor / dayKey，也没有 04:00 换日（头注释：该条被省略）。
  // rewards.baseByRoundsPassed 仍带每轮的 dailyPoint 列；server/match/results.js rewardFor 按 round <= 已过回合取最后一行。
  assert.equal(typeof S.dailyPointsFor, 'undefined');
  assert.equal(typeof S.dayKey, 'undefined');
  const pointAt = (rounds) => REWARDS.baseByRoundsPassed.filter((r) => r.round <= rounds).pop()?.dailyPoint ?? 0;
  assert.equal(pointAt(0), 0);
  assert.equal(pointAt(11), 120);
  assert.equal(pointAt(14), 200);
  assert.equal(pointAt(15), 200, 'the Hidden Core round keeps the last row');
});

test('levelProgress: stored matches before this one, this match\'s experience, no daily bonus', () => {
  const now = at(16, 20);
  const records = [
    rec('old-a', at(14, 10), { reward: 200, rounds: 14 }), // stored earlier: adds its row
    rec('old-b', at(14, 11), { reward: 50, rounds: 5 }),
    rec('today', at(16, 9), { reward: 100, rounds: 10 }),
    rec('modded', at(16, 10), { reward: 500, rounds: 14, content: { cs: 'x', plugins: [] } }), // levelProgress does not read content
    rec('quit', at(16, 11), { reward: 0, rounds: 3, end: 'quit' }),
    rec('own', now, { reward: 425, rounds: 14 }), // this match's own record (already stored): left out by id
    rec('later', at(17, 9), { reward: 80, rounds: 8 }), // after this match: left out by time
  ];
  // 本分支 levelProgress 只跳过本局 id 与其后的记录，并把每条记录自己一行的 reward / trophies 全额累加；
  // 没有每日目标、bonus 或 counted 字段（settle.js 头注释 11–12 行、levelProgress 注释 55–61 行）。
  const p = S.levelProgress(records, { id: 'own', exp: 425, trophies: 5, at: now });
  assert.equal(p.before, 200 + 50 + 100 + 500, 'the rows before this one, plugins included');
  assert.equal(p.gain, 425);
  assert.equal(p.after, p.before + 425);
  assert.deepEqual(Object.keys(p).sort(), ['after', 'before', 'gain', 'trophies'], 'no bonus/daily/counted fields');
  assert.equal(p.trophies, 5, 'my trophies so far (the records\' rows hold none here) and this match\'s');
  // no per-day rule: another stored match before this one simply adds its row
  const again = S.levelProgress([...records, rec('today-2', at(16, 12), { reward: 200, rounds: 14 })],
    { id: 'own', exp: 425, at: now });
  assert.equal(again.bonus, undefined);
  assert.equal(again.before, p.before + 200, 'every stored match before this one adds its reward');
});

test("levelProgress: a logged-in player's base is the account's own lifetime experience, not the records' sum", () => {
  const now = at(16, 20);
  const records = [rec('old-a', at(14, 10), { reward: 200, rounds: 14 }), rec('own', now, { reward: 425, rounds: 14 })];
  // 登录玩家：等级来自账号的终身经验（server/accountData.js progress.exp，settle 用 baseExp 传进来），不再把本机记录累加，
  // 所以清空战绩 / 换设备 / 记录被 20 条上限淘汰都不掉级；游客没有 baseExp，仍按这台设备的记录累加。
  const p = S.levelProgress(records, { id: 'own', exp: 425, trophies: 5, at: now, baseExp: 17700 });
  assert.equal(p.before, 17700, 'the base is the account total');
  assert.equal(p.gain, 425);
  assert.equal(p.after, 17700 + 425);
  assert.equal(p.trophies, 5);
  const guest = S.levelProgress(records, { id: 'own', exp: 425, at: now });
  assert.equal(guest.before, 200, 'a guest still sums this device\'s records');
  assert.equal(guest.after, 200 + 425);
});

test('levelProgress: a match with gameplay plugins is not filtered here (no counted/daily in this branch)', () => {
  const now = at(16, 20);
  // 本分支的 levelProgress 不读 content / counted：插件对局是否计入由记录来源决定，结算条只按记录行的 reward 累加。
  const p = S.levelProgress([
    rec('a', at(16, 9), { reward: 100, rounds: 10 }),
    rec('plugins', at(16, 10), { reward: 500, rounds: 14, content: { cs: 'x', plugins: [] } }),
  ], { id: 'own', exp: 425, rounds: 14, trophies: 5, at: now, counted: false });
  assert.deepEqual([p.gain, p.before, p.after], [425, 600, 1025]);
  assert.equal(p.counted, undefined);
  assert.equal(p.daily, undefined);
  assert.equal(p.trophies, 5);
});

test('levelProgress: a test record adds its row here; the test match itself earns none earlier', () => {
  const now = at(16, 20);
  // 本分支在更早的层就把测试对局排掉了：server/match/results.js 给 test 对局 reward 0，
  // ui/stats.js 头注释（43–45 行）说明测试对局不写本机记录；levelProgress 本身不识别 test 标记。
  const p = S.levelProgress([rec('a', at(16, 9), { reward: 100, rounds: 10 }), { ...rec('b', at(16, 10), { reward: 900, rounds: 14 }), test: true }],
    { id: 'own', exp: 0, at: now });
  assert.equal(p.before, 100 + 900, 'a hand-fed test record is not filtered here');
  assert.equal(p.daily, undefined);
  const resultsSrc = readFileSync(new URL('../../server/match/results.js', import.meta.url), 'utf8');
  assert.match(resultsSrc, /reward: m\.test === true \|\| Number\.isInteger\(ps\.aiTakeoverRound\) \? 0 : rewardFor/, 'a test match is awarded no experience');
});

test('a 测试 match is marked by the detail view and counts toward nothing', async () => {
  const settleSrc = readFileSync(new URL('../../public/js/screens/settle.js', import.meta.url), 'utf8');
  const resultSrc = readFileSync(new URL('../../public/js/screens/result.js', import.meta.url), 'utf8');
  // 本分支的个人战报 / 同盟页没有 SettleTestMark（settle.js 是独立实现的旧版流程）；
  // 测试标记在数据详情的 ResultView 上：result.js 156–157 行按 res.test 打「测试对局」并写明不计入任何奖励。
  assert.doesNotMatch(settleSrc, /SettleTestMark/);
  assert.doesNotMatch(settleSrc, /counted: !isTest/);
  assert.match(resultSrc, /res\?\.test === true/);
  assert.match(resultSrc, /<\$\{TestMark\} \/>/);
  assert.match(resultSrc, /本局为测试对局，不计入统计、成就、称号、徽章与卫戍认证。/);
  // 计数上：ui/stats.js countsTowardStats 排除测试记录（841–842 行），server 也给测试对局 reward 0。
  const { countsTowardStats } = await import('../../public/js/ui/stats.js');
  assert.equal(countsTowardStats({ ...rec('t', 1, { reward: 0 }), test: true }), false);
});

test('levelProgress without the data\'s rewards: no daily goal (there is none in this branch)', () => {
  // 本分支的 levelProgress 签名是 { id, exp, trophies, at }，没有 rewards / daily / bonus（settle.js 55–62 行）。
  const p = S.levelProgress([rec('a', 1, { reward: 30 })], { id: 'own', exp: 10, at: 2 });
  assert.deepEqual([p.before, p.after, p.bonus, p.daily], [30, 40, undefined, undefined]);
});

test('the card helpers: actual promotion status, the ace, time and date, a row\'s own outcome', () => {
  // 本分支 opLevel(tier, golden) 按等级 / 精锐查 OP_LEVEL 表（settle.js 76–83 行），不读记录里的 status：
  // I / II 级普通是 E1 55 / 60，精锐 E2 50 / 55；III–VI 普通 E2 1、精锐 E2 60。下面四名干员的取值与数据表 status 一致。
  for (const [id, status] of [
    ['chess_char_1_01_a', { phase: 1, level: 55 }], ['chess_char_2_01_b', { phase: 2, level: 55 }],
    ['chess_char_5_01_a', { phase: 2, level: 1 }], ['chess_char_6_01_b', { phase: 2, level: 60 }],
  ]) {
    const chess = data.lookup('chess', id);
    assert.deepEqual(S.opLevel(chess.tier, chess.isGolden), status);
  }
  assert.deepEqual(S.opLevel(1, true), { phase: 2, level: 50 }, 'I 级精锐: E2 50（OP_LEVEL 表）');
  assert.deepEqual(S.opLevel(null), { phase: 2, level: 1 }, 'no tier: the III–VI plain row of OP_LEVEL');
  const lineup = [{ id: 'a', tier: 4 }, { id: 'b', tier: 5 }, { id: 'c', tier: 5, golden: true }, { id: 't', tier: 6, kind: 'token' }];
  assert.equal(S.aceOf(lineup).id, 'c', 'the highest tier, elite first; a token never');
  assert.equal(S.aceOf([]), null);
  assert.equal(S.fmtDuration(52 * 60000), '00时52分00秒');
  assert.equal(S.fmtDuration(3723000), '01时02分03秒');
  assert.equal(S.fmtDuration(null), '—');
  assert.equal(S.fmtDate(at(16, 7, 5)), '2026/10/16 07:05');
  assert.equal(S.fmtDate('nope'), '—');
  assert.equal(S.rowCleared({ victory: false }, { alive: true }, true), false, 'the server\'s per-row outcome first');
  assert.equal(S.rowCleared(null, { alive: true }, true), true);
  assert.equal(S.rowCleared(null, { alive: false }, true), false);
  assert.equal(S.rowCleared(null, { left: true }, true), false);
});

test('the stylesheet keeps to the project\'s rules', () => {
  const css = readFileSync(path.join(ROOT, 'public/css/screens/settle.css'), 'utf8');
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /:has\(/);
  assert.doesNotMatch(css, /--t\s*:/, 'the text size setting (--t) is followed, not reset');
  const js = readFileSync(path.join(ROOT, 'public/js/screens/settle.js'), 'utf8');
  // 本分支的 结算 tab 插件插槽只有一处，在数据详情的 ResultView 里（screens/result.js 184 行）；
  // settle.js 自己的同盟页没有插槽，也不再把 slot=false 传给详情（那是上游官方 UI 线的写法）。
  const resultJs = readFileSync(path.join(ROOT, 'public/js/screens/result.js'), 'utf8');
  assert.equal(js.match(/data-ui-slot="result\.tab"/g)?.length ?? 0, 0, 'no plugin slot in settle.js itself');
  assert.equal(resultJs.match(/data-ui-slot="result\.tab"/g)?.length, 1, 'one 结算 tab slot, in the detail view');
  assert.match(js, /quiet=\$\{true\}/);
  assert.doesNotMatch(js, /slot=\$\{false\}/);
});

test('#745: translated titles are laid out by CSS in this branch (no titleScale)', () => {
  // 本分支没有 #745 的 titleScale（settle.js 的导出里没有它）；标题由 CSS 固定框排出：
  // .sself__title 是 7.8rem × 1.04rem 的 nowrap 框，.steam__title 是 2.8rem × .9rem，
  // 字号跟随 --t 而不是按译文长度缩放（public/css/screens/settle.css）。
  assert.equal(typeof S.titleScale, 'undefined');
  const js = readFileSync(path.join(ROOT, 'public/js/screens/settle.js'), 'utf8');
  assert.doesNotMatch(js, /titleScale/);
  const css = readFileSync(path.join(ROOT, 'public/css/screens/settle.css'), 'utf8');
  assert.match(css, /\.sself__title \{[^}]*width: 7\.8rem; height: 1\.04rem;[^}]*white-space: nowrap/);
  assert.match(css, /\.steam__title \{[^}]*width: 2\.8rem; height: \.9rem;[^}]*white-space: nowrap/);
});

test('#745: this branch has no Sprite decoration on settlement buttons', () => {
  // 本分支没有 SettleButtonArt（上游用官方 settle/btn_next_bg、btn_bg_02 Sprite 加兜底）；
  // 同盟页的两个按钮是 CSS 的 .sbtn（透明底 + 内联 SVG 标记），settle.js 里唯一的 Sprite 是左上角 Logo。
  assert.equal(typeof S.SettleButtonArt, 'undefined');
  const js = readFileSync(path.join(ROOT, 'public/js/screens/settle.js'), 'utf8');
  assert.doesNotMatch(js, /SettleButtonArt|btn_next_bg|btn_bg_02/);
  assert.equal(js.match(/<\$\{Sprite\}/g)?.length, 1, 'only the logo uses Sprite');
  assert.match(js, /class="sbtn sbtn--ghost steam__detail"/);
  assert.match(js, /class="sbtn sbtn--primary settle__back"/);
});

function* walk(v) {
  if (Array.isArray(v)) { for (const c of v) yield* walk(c); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  yield* walk(v.props?.children);
}

test('#745: equipped settlement rows render two bounded slots, with two/one/no item images', () => {
  const gd = { m: data.get('assets'), chess: (id) => data.lookup('chess', id) };
  equippedLineup().forEach((u, i) => {
    const slots = [...walk(S.OpCard({ u, gd, i }))].filter((v) => v.type === 'i');
    assert.equal(slots.length, 2);
    assert.equal(slots.filter((v) => v.props.class.includes('has-item')).length, 2 - i);
    for (const slot of slots.filter((v) => v.props.class.includes('has-item'))) {
      assert.ok(slot.props.children.props.src, 'an equipped item resolves its real icon');
    }
  });
  const css = readFileSync(path.join(ROOT, 'public/css/screens/settle.css'), 'utf8');
  assert.match(css, /\.sop__slot \{[^}]*min-width: 0;[^}]*min-height: 0;[^}]*minmax\(0, 1fr\)/);
  assert.match(css, /\.sop__slot img \{[^}]*max-width: 100%;[^}]*max-height: 100%;[^}]*object-fit: contain/);
});
