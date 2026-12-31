// 本分支的策略墙没有徽章：screens/bandDraft.js 不读本机战绩（没有 draftRecords，也没有「已通过模拟 N 次」）。
// 官方「三次成功卫戍」规则只存在于 ui/stats.js strategyBadgeIds，供 统计数据 的策略记录使用（data/bands.json victorCount=3）。
// 姓名卡（draft order）用 screens/allianceOpening.js AlliancePlayers（名字卡 + 头像框 + 已选策略图标），不穿名片干员立绘——
// docs/SKINS.md 的 artOf 描述在本分支没有对应实现（见最终报告）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

const { buildRecord, strategyBadgeIds, aggregateStats } = await import('../../public/js/ui/stats.js');
const bandDraft = await import('../../public/js/screens/bandDraft.js');

const BANDS = JSON.parse(read('data/bands.json'));

function record(seed, { bandId = 'band_amiya', victory = true, difficulty = 'HARD', modeId = 'mode_multi_hard' } = {}) {
  return buildRecord({ seed, victory, roundsPassed: 14, difficulty, modeId, hiddenReached: false, hiddenCleared: false,
    players: [{ playerId: 'self', bandId, victory, alive: victory, roundsPassed: 14, stats: {} }],
  }, { myId: 'self', now: seed + 1 });
}

test('every official strategy needs 3 clears for its badge (data/bands.json victorCount, from activity_table)', () => {
  const list = Object.values(BANDS);
  assert.equal(list.length, 40);
  assert.ok(list.every((b) => b.victorCount === 3), 'victorCount 3 for all 40');
});

test('strategy badges need 3 clears (ui/stats.js strategyBadgeIds): one win counts in the stats but gives no badge; the third clear does; training and quits never do', () => {
  // 本分支的策略墙没有 draftRecords / 「已通过模拟 N 次」（screens/bandDraft.js 不读本机战绩）；
  // 徽章规则只存在于 ui/stats.js strategyBadgeIds，供「统计数据」页使用。原用例的意图改在 strategyBadgeIds + aggregateStats 上验证。
  assert.equal(bandDraft.draftRecords, undefined, 'the wall has no per-strategy record reader in this branch');
  const one = aggregateStats([record(1)]);
  assert.deepEqual(one.bands.band_amiya, { games: 1, wins: 1 }, 'one win counts in the stats');
  assert.deepEqual(strategyBadgeIds([record(1)], BANDS), [], 'a single local win is not the badge');
  const two = strategyBadgeIds([record(1), record(2), record(3, { difficulty: 'TRAINING', modeId: 'mode_training_1' }), { ...record(4), end: 'quit' }], BANDS);
  assert.deepEqual(two, [], 'training and a quit run are no clears');
  const three = strategyBadgeIds([record(1), record(2), record(5)], BANDS);
  assert.deepEqual(three, ['band_amiya']);
  const lost = strategyBadgeIds([record(1), record(2), record(6, { victory: false })], BANDS);
  assert.deepEqual(lost, [], 'a lost run is no clear');
  assert.deepEqual(strategyBadgeIds([], BANDS), []);
});

test('this branch\'s strategy wall has no badge: the 3-clear rule lives on 统计数据 only (strategyBadgeIds + the official sprite); the wall reads no stats store', () => {
  const src = read('public/js/screens/bandDraft.js');
  // 本分支的 dband 卡片：图标 / 名字 / 初始生命值 / 本局禁用标签 / 已选者头像；没有徽章，也没有已通过模拟次数。
  assert.match(src, /<\$\{BandIcon\} bandId=\$\{b\.bandId\} size="lg" \/>/);
  assert.match(src, /<span class="dband__name">\$\{b\.name\}<\/span>/);
  assert.match(src, /<\$\{BandOffTag\} names=\$\{offNames\} \/>/);
  assert.match(src, /<span class="dband__who">/);
  assert.doesNotMatch(src, /dband__badge|dband__medal|strategyBadge|draftRecords|peekStatsRecords|已通过模拟/, 'the wall has no badge / record block in this branch');
  // the badge rule stays on the stats page: ui/stats.js strategyBadgeIds, screens/stats.js draws the official frame + mark
  assert.match(read('public/js/ui/stats.js'), /export function strategyBadgeIds\(records, bands\) \{/);
  const statsPage = read('public/js/screens/stats.js');
  assert.match(statsPage, /const badges = strategyBadgeIds\(records, data\.get\('bands'\)\);/);
  assert.match(statsPage, /<\$\{Img\} src=\$\{uiUrl\(gd\.m, 'statistics\/strategyBadge'\)\} class="st-strategy-badge__mark" \/>/);
  assert.ok(JSON.parse(read('data/assets.json')).ui['statistics/strategyBadge'], 'the official badge sprite is in the asset list');
  // the strategy wall\'s CSS: the 本局禁用 tag, and no badge/medal rules
  const css = read('public/css/screens/draft.css');
  assert.match(css, /\.dband__off \{ font-size: max\(calc\(\.12 \* var\(--t\)\), 8px\);/);
  assert.doesNotMatch(css, /\.dband__badge|\.dband__medal|\.draft-detail__medal/);
  // the standalone layout\'s .dorder block is still in draft.css while bandDraft.js renders AlliancePlayers (dead CSS, see report)
  assert.match(css, /\.dorder \{/);
  assert.doesNotMatch(src, /dorder/);
});

test('the draft order\'s name plates in this branch: AlliancePlayers with the account name card + AvatarFrame and the picked strategy\'s BandIcon, not the seat cards\' 名片干员 art', () => {
  const src = read('public/js/screens/bandDraft.js');
  const alliance = read('public/js/screens/allianceOpening.js');
  // bandDraft 用 AlliancePlayers：名字卡（NameCardLayer）+ 头像框 + 已选策略图标；没有绘 seatCardSkin 的立绘
  assert.match(src, /<\$\{AlliancePlayers\} players=\$\{/);
  assert.match(alliance, /export function AlliancePlayers\(\{ players, myId, draft = null \}\) \{/);
  assert.match(alliance, /<\$\{NameCardLayer\} card=\$\{account\?\.card\} \/>/);
  assert.match(alliance, /<\$\{AvatarFrame\} name=\$\{player\.name\} src=\$\{account\?\.avatar \|\| undefined\} seat=\$\{player\.seat\} bot=\$\{player\.isBot\} self=\$\{player\.playerId === myId\} \/>/);
  assert.match(alliance, /picked \? html`<\$\{BandIcon\} bandId=\$\{picked\} size="md" \/>`/);
  assert.doesNotMatch(src, /seatCardSkin|chessPortraitUrl|artOf|seatArtSrc/, 'this branch draws no 名片干员 art on the draft name cards');
  assert.doesNotMatch(src, /dorder__art|dorder__name/);
  // docs/SKINS.md 仍描述上游 0.3.2 的「策略草稿姓名卡穿立绘」；本分支未实现（源文档与实现不一致，见最终报告）
  assert.match(read('docs/SKINS.md'), /strategy draft's name cards/);
});
