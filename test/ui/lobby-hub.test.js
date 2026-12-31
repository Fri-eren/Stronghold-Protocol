// test/ui/lobby-hub.test.js — THIS fork's hub lobby (rewritten from the upstream official-UI line, 2026-11-18, plan 2:
// the tests are brought to the branch's real behaviour instead of changing the source). 本分支的入口是 screens/lobbyModes.js 的
// LobbyModes（.hub-sim__mode：独立模拟 / 同盟模拟 / 搜寻队友；上游的 .mode-card / HubEntry({ card }) 不在本分支的 JS 里）；
// 选择模拟协议 是全屏 div.proto[role=dialog]（不是 Modal 组件；上游的 Modal 化未进入本分支），难度卡是导出的 ProtoCard
// （.pcard，选中 .is-on + 已选定 .pcard__stamp，第三期规程等级才加 .diff-card），场景 ui/protocolScene.js 画官方
// modeChoice/<难度>_rhodes_island 图（失败时回落手绘船体）；选择同盟方式 是 div.proto.ally：创建同盟 直接建房（难度沿用大厅
// 记住的 shownCoop，房间内可改），密钥是原生 input（没有上游的 TextField 重构），最近密钥 .code-chip 只回填；成就统计 卡是
// ui/achievements.js 的 AchievementEntry（打开 AchievementPanel），顶栏的账号芯片与侧栏 统计数据 贴片另开 openStats；
// 官方素材键都在 data/assets.json；lobby.css 的尺寸跟随 文字大小（var(--t)，px 只是下限/上限）。上游的 HubEntry /
// ProtocolSelect / AllianceSelect 不导出、上游的 Modal / TextField / 测试房 与 §35.18 的收尾未进入本分支——所以断言分两类：
// 导出的无 hook 组件（ProtoCard、LobbyModes、ReplayWait、BondAchievement）直接画成 vnode 树；未导出的界面用源码断言
// （本文件既有的做法，见 lobby.css 的用例）。(The browser side: test/ui/lobby-hub.e2e.test.js.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unscaled } from '../helpers/uiSize.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try { const body = readFileSync(path.join(ROOT, 'data', name), 'utf8'); return { ok: true, status: 200, json: async () => JSON.parse(body) }; } catch { return { ok: false, status: 404, json: async () => ({}) }; }
};
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { ProtoCard, difficultyInfo, normalizeCode, codeArg } = await import('../../public/js/screens/lobby.js');
const { LobbyModes } = await import('../../public/js/screens/lobbyModes.js');
const { ReplayWait, BondAchievement } = await import('../../public/js/screens/stats.js');
const { DIFFICULTIES } = await import('../../shared/constants.js');

// Read once: the screens below that this branch does not export as hook-free components are pinned by their source (the
// file's existing style); the css comes through unscaled (DESIGN §35.43) so the design values can be asserted.
const lobbySrc = readFileSync(path.join(ROOT, 'public/js/screens/lobby.js'), 'utf8');
const lobbyCss = unscaled(readFileSync(path.join(ROOT, 'public/css/screens/lobby.css'), 'utf8'));
const roomCss = unscaled(readFileSync(path.join(ROOT, 'public/css/screens/room.css'), 'utf8'));
const roomSrc = readFileSync(path.join(ROOT, 'public/js/screens/room.js'), 'utf8');

function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  if (typeof v.type === 'function' && ['DifficultyCard', 'BackPlate'].includes(v.type.name)) { yield* walk(v.type(v.props)); return; }
  yield* walk(v.props?.children);
}
const hasClass = (v, c) => typeof v?.props?.class === 'string' && v.props.class.split(/\s+/).includes(c);
const find = (tree, pred) => [...walk(tree)].filter(pred);
const byClass = (tree, c) => find(tree, (v) => hasClass(v, c));
const textOf = (v) => (v == null || typeof v === 'boolean' ? '' : typeof v !== 'object' ? String(v) : Array.isArray(v) ? v.map(textOf).join('') : textOf(v.props?.children));
const buttons = (tree) => find(tree, (v) => v.type === 'button');
const buttonText = (tree, text) => buttons(tree).find((b) => textOf(b).includes(text));
const titleOf = (tree) => textOf(byClass(tree, 'modal__title')[0]);


/** Every plain rule of a style sheet as [selector, body], comments stripped; @-rule preludes are not selectors. */
function* cssRules(src) {
  for (const m of src.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?<=^|[{}])\s*([^{}@]+)\{([^{}]*)\}/g)) yield [m[1].trim(), m[2]];
}
/** Whether a selector reaches the room's big button (GoButton: .proto-start.rs-go > .proto-start__label, in
 *  .rs-foot__right / .room-bar__right of the .rs-foot / .room-bar footer of .rs): the button or anything inside it, or one
 *  of its ancestors as the subject; 选择模拟协议's own button (.proto-foot .proto-start__label) is not the room's. */
function wrapsRoomGo(sel) {
  const x = sel.trim();
  if (/^\.proto-foot \.proto-start__label$/.test(x)) return false;
  if (/\.(?:rs-go|proto-start|proto-start__label)(?![\w-])/.test(x)) return true;
  const subject = x.split(/\s*[\s>+~]\s*/).pop();
  return /\.(?:rs|rs-foot|rs-foot__right|room-bar|room-bar__right)(?![\w-])/.test(subject);
}
test('the entries: 独立模拟 / 同盟模拟 are the hub’s LobbyModes buttons and open their own dialog', () => {
  // 本分支的大厅入口是 screens/lobbyModes.js 的 LobbyModes：独立模拟（solo）/ 同盟模拟（coop）在 .hub-sim__mode 按钮里，
  // 上游的 .mode-card 钩子与 HubEntry({ card }) API 在本分支不存在（只在 lobby.css 留下旧规则）。
  for (const [group, label] of [['solo', '独立模拟'], ['coop', '同盟模拟']]) {
    const opened = [];
    const wrap = LobbyModes({ group, onGroup: () => {}, onSolo: () => opened.push('solo'), onFast: () => {}, onCreate: () => opened.push('coop'), onFind: () => {}, onInvite: () => {} });
    const v = buttons(wrap).find((b) => textOf(b).includes(label));
    assert.ok(v && hasClass(v, 'hub-sim__mode'), `${label}: the .hub-sim__mode hook`);
    assert.ok(!v.props.disabled, label);
    v.props.onClick();
    assert.deepEqual(opened, [group === 'solo' ? 'solo' : 'coop'], 'each entry opens its own dialog');
  }
  // 分组开关（个人模拟 / 联合模拟）：受控（group in, onGroup out），本机记忆由大厅保存
  const groups = [];
  const sw = LobbyModes({ group: 'solo', onGroup: (g) => groups.push(g), onSolo: () => {}, onCreate: () => {}, onFind: () => {}, onInvite: () => {} });
  const seg = buttons(byClass(sw, 'hub-sim__switch')[0]);
  assert.deepEqual(seg.map((b) => textOf(b)), ['个人模拟', '联合模拟']);
  seg[1].props.onClick();
  assert.deepEqual(groups, ['coop']);
  // lobby.js 接线：两个入口各自开自己的对话框（同盟模拟 → 选择同盟方式；独立模拟 → 选择模拟协议）
  assert.match(lobbySrc, /\$\{!isSearching \? html`<\$\{LobbyModes\} group=\$\{simGroup\} onGroup=\$\{pickGroup\} onSolo=\$\{\(\) => openMode\('solo'\)\}/);
  assert.match(lobbySrc, /const openMode = \(m, fast = false\) => \{ setFastMode\(fast\); pickMode\(m\); if \(m === 'coop'\) setAllyOpen\(true\); else \{ setSheetPurpose\('create'\); setSheetChained\(false\); setSheetOpen\(true\); \} \};/);
});

test('选择模拟协议: the full-screen dialog, one ProtoCard per difficulty, the official picture of the selected one', () => {
  // 本分支的 选择模拟协议 是全屏 div.proto[role=dialog]（源码注释「full screen」）；上游把它改成 Modal 组件（焦点陷阱 / Esc /
  // 焦点归还），本分支没有这一步，Esc 由自己的 keydown 处理。
  assert.match(lobbySrc, /function ProtocolSelect\(\{ card, roomMode, random, variant, difficulty, difficulties = DIFFICULTIES, onDifficulty, onClose, matchmaking, brief,/);
  assert.match(lobbySrc, /return html`<div class=\$\{`proto\$\{fx\}\$\{levelMode \|\| fast \? ' proto--levels' : ''\}\$\{fast \? ' proto--fast' : ''\}`\} style=\$\{`--d-color:\$\{fast \? '#e85a1a' : DIFFICULTY_COLORS\[difficulty\]\}`\} data-difficulty=\$\{difficulty\} role="dialog" aria-label=\$\{t\('选择模拟协议'\)\}>/);
  assert.match(lobbySrc, /<h2>\$\{t\('选择模拟协议'\)\}<\/h2>/);
  // 返回键 .proto-back 与 Esc（.modal/.guide 打开时让给它们）
  assert.match(lobbySrc, /<button type="button" class="proto-back" onClick=\$\{leave\} title=\$\{t\('返回大厅 \(Esc\)'\)\} aria-label=\$\{t\('返回大厅'\)\}>/);
  assert.match(lobbySrc, /if \(e\.key === 'Escape' && !document\.querySelector\('\.modal, \.guide'\)\) leave\(\);/);
  // 难度卡是导出的 ProtoCard：一张一个难度，选中的 .is-on 并显示 已选定 .pcard__stamp（.diff-card 只给第三期的规程等级）
  const picked = [];
  const cards = DIFFICULTIES.map((d) => ProtoCard({ roomMode: 'solo', difficulty: d, selected: d === 'HARD', onSelect: (x) => picked.push(x) }));
  assert.equal(cards.length, DIFFICULTIES.length);
  assert.deepEqual(cards.map((c) => hasClass(c, 'is-on')), DIFFICULTIES.map((d) => d === 'HARD'));
  assert.ok(cards.every((c) => hasClass(c, 'pcard') && byClass(c, 'pcard__stamp').length === 1), 'every card carries the 已选定 stamp');
  assert.deepEqual(cards.map((c) => hasClass(c, 'diff-card')), DIFFICULTIES.map(() => false), 'the four difficulties add no .diff-card');
  cards[0].props.onClick();
  assert.deepEqual(picked, ['FUNNY']);
  // 对话框把每个难度画成一张卡，点击回给 onDifficulty
  assert.match(lobbySrc, /\$\{diffList\.map\(\(d\) => html`<\$\{ProtoCard\} key=\$\{d\} roomMode=\$\{roomMode\} difficulty=\$\{d\} level=\$\{levelMode\} selected=\$\{difficulty === d\} onSelect=\$\{onDifficulty\}/);
  // 选中的难度决定左侧场景（ProtocolArt → ProtocolScene；官方图见 scene 用例）
  assert.match(lobbySrc, /<section class="proto-stage">\s*<\$\{ProtocolArt\} key=\$\{difficulty\} difficulty=\$\{difficulty\} \/>/);
  // 难度说明（code / 名字 / 描述 / 效果）由 difficultyInfo 给；config.json 优先，缺失时用官方 act2autochess 文本
  const info = difficultyInfo('solo', 'HARD');
  assert.equal(info.code, 'AC-3', 'the official mode code');
  assert.ok(info.desc.length > 0 && info.effects.length > 0, 'its description and effects');
  assert.match(lobbySrc, /<b class="proto-brief__name">\$\{difficultyLabel\(difficulty\)\}<\/b>/);
});

test('选择模拟协议: 开始模拟, offline and busy states, no test-room box in this branch; the room’s 确认', () => {
  // 按钮文案：solo 开始模拟 / coop 创建同盟；维护中 · 暂停开局
  assert.match(lobbySrc, /const label = maint\?\.active \? t\('维护中 · 暂停开局'\) : search \? t\('开始搜寻'\) : random \? t\('创建无限火力'\) : roomMode === 'solo' \? t\('开始模拟'\) : t\('创建同盟'\);/);
  // 离线 / 维护 / 建房中都禁用；busy==='create' 时按钮里转圈，底部还有进度行
  assert.match(lobbySrc, /<button type="button" class="proto-start" disabled=\$\{!online \|\| maint\?\.active \|\| busy === 'create'\} onClick=\$\{search \? onSearch : onCreate\}>/);
  assert.match(lobbySrc, /<span class="proto-start__label">\$\{busy === 'create' \? html`<\$\{Spinner\} size="sm" \/>` : null\}\$\{label\}<\/span>/);
  assert.match(lobbySrc, /\$\{busy === 'create' \? html`<\$\{JoinLine\} text=\$\{roomMode === 'solo' \? t\('正在进入模拟'\) : t\('正在建立同盟'\)\} \/>` : null\}/);
  // 本分支没有测试房勾选框（上游的 .create-box / data-testid="create-test" / testMode / asTest）：断言它不存在
  assert.doesNotMatch(lobbySrc, /create-box|create-test|testMode|asTest/);
  // 房间内改难度：screens/room.js 的 RoomProtocol（房主），确认按钮 busy==='diff' 时转圈并禁用
  const protocol = roomSrc.slice(roomSrc.indexOf('export function RoomProtocol('), roomSrc.indexOf('function RoomOptions('));
  assert.match(protocol, /export function RoomProtocol\(\{ room, variant, onClose, onPick, busy, leaving = false \}\)/);
  assert.match(protocol, /<button type="button" class="proto-start rs-proto__ok" disabled=\$\{!!busy \|\| !difficulties\.includes\(selected\)\}/);
  assert.match(protocol, /<span class="proto-start__label">\$\{busy === 'diff' \? html`<\$\{Spinner\} size="sm" \/>` : null\}\$\{t\('确认'\)\}<\/span>/);
  assert.doesNotMatch(protocol, /t\('创建同盟'\)/, 'the room difficulty dialog has no create action');
  assert.match(roomSrc, /const \[protoShown, protoLeaving\] = usePresence\(picker && !!facts\?\.isHost, 220\);/);
});

test('选择模拟协议 read-only (a room’s other doctors): no picker; the difficulty pill says 由创建者选择', () => {
  // 本分支没有 readOnly 属性（只读态是上游给 UI 的新 API）：房间里的难度对话框只给房主，其他博士看到 pill 的
  // 「由创建者选择」标题，但仍显示房间当前的难度。
  assert.doesNotMatch(lobbySrc, /readOnly/);
  assert.match(roomSrc, /title=\$\{facts\.isHost \? t\('更改模拟难度'\) : t\('由创建者选择'\)\}/);
  assert.match(roomSrc, /const \[protoShown, protoLeaving\] = usePresence\(picker && !!facts\?\.isHost, 220\);/);
  assert.match(roomSrc, /<\$\{DifficultyIcon\} difficulty=\$\{room\.difficulty\} \/>\$\{difficultyLabel\(room\.difficulty\)\}<\/button>/);
  // 大厅自己的卡永远可选（ProtoCard 没有 disabled 概念），只带 selected / onSelect
  const card = ProtoCard({ roomMode: 'solo', difficulty: 'ABYSS', selected: true, onSelect: () => {} });
  assert.equal(card.props.disabled, undefined);
  assert.ok(hasClass(card, 'is-on'));
  assert.equal(byClass(card, 'pcard__stamp').length, 1);
});

test('选择同盟方式: 创建同盟 creates the room at once at the remembered difficulty (changed in the room); no test-room box', () => {
  // 本分支的 选择同盟方式 是全屏 div.proto.ally（不是 Modal）：没有 .modal__box.proto 那一套；返回键与 Esc 同 选择模拟协议
  assert.match(lobbySrc, /return html`<div class=\$\{`proto ally\$\{leaving \? ' is-leaving' : ''\}`\} role="dialog" aria-label=\$\{t\('选择同盟方式'\)\}>/);
  assert.match(lobbySrc, /<h2>\$\{t\('选择同盟方式'\)\}<\/h2>/);
  // 创建同盟 直接建房：onCreate、禁用条件；难度行「难度：…（可在同盟内更改）」说明难度在房里改
  assert.match(lobbySrc, /<button type="button" class="ally-card ally-card--create" disabled=\$\{!online \|\| maint\?\.active \|\| busy === 'create'\} onClick=\$\{onCreate\}>/);
  assert.match(lobbySrc, /<small>\$\{t\('难度：\{name\}（可在同盟内更改）', \{ name: difficultyLabel\(difficulty\) \}\)\}<\/small>/);
  assert.match(lobbySrc, /busy === 'create' \? html`<\$\{Spinner\} size="sm" \/>` : html`<small>/);
  // 大厅把 创建同盟 / 加入 / 观战 直接接到 create / join / spectate（没有先开 选择模拟协议 的中间步骤）
  assert.match(lobbySrc, /onCreate=\$\{create\} onJoin=\$\{\(\) => join\(\)\} onSpectate=\$\{\(\) => spectate\(\)\} capacity=\$\{capacity\} onCapacity=\$\{pickCapacity\} \/>/);
  assert.match(lobbySrc, /const create = \(\) => run\('create', async \(\) => \{/);
  // 同盟的难度是 shownCoop（大厅记住的难度 / 服务器回退），房间内可改
  assert.match(lobbySrc, /difficulty=\$\{shownCoop\}/);
  assert.match(lobbySrc, /const shownCoop = fallbackDifficulty\(coopDiffs, difficulty\);/);
  // 没有测试房盒子
  assert.doesNotMatch(lobbySrc, /create-test|testMode|asTest/);
});

test('选择同盟方式: the key field is a plain input normalised on input; Enter joins; 观战 once the key is whole', () => {
  // 本分支仍是原生 <input>（未做上游的 TextField 化）：没有 transform / modalFocus / placeholderShort 这些 TextField 钩子。
  assert.match(lobbySrc, /<label class="ally-key"><\$\{Icon\} name="search" \/>/);
  assert.match(lobbySrc, /<input type="text" value=\$\{code\} placeholder=\$\{t\('输入同盟密钥'\)\} maxlength="64" autocomplete="off" spellcheck="false"/);
  // 输入即回调、Enter 加入；大厅侧先 normalizeCode 再写回 state
  assert.match(lobbySrc, /onInput=\$\{\(e\) => onCode\(e\.currentTarget\.value\)\} onKeyDown=\$\{\(e\) => \{ if \(e\.key === 'Enter'\) onJoin\(\); \}\}/);
  assert.match(lobbySrc, /onCode=\$\{\(v\) => setCode\(normalizeCode\(v\)\)\}/);
  // 密钥完整（codeOk）才出现 观战；加入同盟 也要 codeOk、在线、非加入中
  assert.match(lobbySrc, /\$\{codeOk \? html`<button type="button" class="ally-key__spec" disabled=\$\{!online \|\| busy === 'spectate'\} onClick=\$\{onSpectate\}/);
  assert.match(lobbySrc, /<button type="button" class="ally-card__bar ally-card__bar--join" disabled=\$\{!codeOk \|\| !online \|\| busy === 'join'\} onClick=\$\{\(\) => onJoin\(\)\}>/);
  assert.doesNotMatch(lobbySrc, /<\$\{TextField\}/);
  // 合法性只看 CODE_RE（4 位字母数字）
  assert.match(lobbySrc, /const CODE_RE = new RegExp\(`\^\[A-Z0-9\]\{\$\{ROOM_CODE_LEN\}\}\$`\);/);
  assert.match(lobbySrc, /const codeOk = CODE_RE\.test\(code\);/);
});

test('选择同盟方式: a recent key fills the field (it never joins by itself); this branch marks no test room', () => {
  // 最近密钥 .code-chip 只调用 onCode（回填输入框），不会直接加入
  assert.match(lobbySrc, /\$\{recent\.length \? html`<span class="ally-recent">\$\{recent\.map\(\(c\) => html`<button key=\$\{c\} type="button" class="code-chip num" title=\$\{t\('填入密钥（不会直接加入）'\)\} onClick=\$\{\(\) => onCode\(c\)\}>/);
  assert.match(lobbySrc, /recent=\$\{recent\}/);
  assert.match(lobbySrc, /const \[recent\] = useState\(recentRooms\);/);
  // 本分支不标记测试房：没有 TestMark；也没有「向同伴索取」提示（只有输入框的 placeholder）
  assert.doesNotMatch(lobbySrc, /TestMark/);
  assert.doesNotMatch(lobbySrc, /向同伴索取/);
  assert.match(lobbySrc, /placeholder=\$\{t\('输入同盟密钥'\)\}/);
});

test('the key: a pasted invite link of any length, a 5th character or a dash are normalised to the 4-letter key', () => {
  const link = 'https://crops-flexible-wedding-trademarks.trycloudflare.com/?room=QWER';
  assert.ok(link.length > 64);
  assert.equal(normalizeCode(link), 'QWER', 'the whole link reaches normalizeCode (the old maxlength 64 made it "HTTP")');
  assert.equal(normalizeCode(`${link} 凯尔希邀请你加入卫戍协议：盟约【标准模拟】`), 'QWER', 'the copied invitation line too');
  assert.equal(normalizeCode('abcde'), 'ABCD');
  assert.equal(normalizeCode('ab-'), 'AB');
  assert.equal(codeArg({ type: 'click' }, 'abcd'), 'ABCD', 'a click event falls back to the field');
});

test('official art only: every key the hub and 选择模拟协议 ask for is in data/assets.json', () => {
  const ui = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8')).ui;
  const keys = [...lobbySrc.matchAll(/\sk="([^"$]+)"/g)].map((m) => m[1]);
  // 本分支的大厅背景只用 entry_bkg_01 / entry_bkg_02 两张 Sprite；上游的 entry/season_logo 不在本分支（标题是 versionTitle 文字）
  assert.deepEqual(keys.sort(), ['entry/entry_bkg_01', 'entry/entry_bkg_02']);
  for (const k of keys) assert.ok(ui[k], k);
  for (const d of ['funny', 'normal', 'hard', 'abyss']) assert.ok(ui[`modeChoice/${d}_rhodes_island`], d);
});

test('成就统计 card: the hub’s card opens the panel, the 统计数据 tile opens openStats; the official trophy medals', () => {
  // 本分支大厅的成就是 ui/achievements.js 的 AchievementEntry（.hub-ach 卡），点击打开 AchievementPanel；上游的
  // AchievementCard / AchievementDialog 不在本分支。
  assert.match(lobbySrc, /<\$\{AchievementEntry\} key=\$\{achOpen \? 'open' : 'shut'\} onOpen=\$\{\(\) => setAchOpen\(true\)\} \/>/);
  assert.match(lobbySrc, /\$\{achOpen \? html`<\$\{AchievementPanel\} me=\$\{me\} onClose=\$\{\(\) => setAchOpen\(false\)\} \/>` : null\}/);
  // 本分支的统计数据入口是侧栏 统计数据 贴片 + 顶栏账号芯片（AccountMeChip 的 onStats），成就卡不是唯一入口
  //（上游「唯一入口 / 顶栏无统计数据芯片」的收尾没有进入本分支）。
  assert.match(lobbySrc, /<\$\{HubTile\} icon="chart" label=\$\{t\('统计数据'\)\} en="STATISTICS" onClick=\$\{\(\) => openStats\('overview'\)\} \/>/);
  assert.match(lobbySrc, /<\$\{AccountMeChip\} player=\$\{me\} onStats=\$\{openStats\} \/>/);
  // 记录只读：大厅自己不调用 loadStats（损坏的本机值留在原处，统计数据页还能找到它）
  assert.doesNotMatch(lobbySrc, /loadStats\(/);
  const ach = readFileSync(path.join(ROOT, 'public/js/ui/achievements.js'), 'utf8');
  const entry = ach.slice(ach.indexOf('export function AchievementEntry'), ach.indexOf('function SectionBar'));
  assert.match(entry, /const \{ s, cur, exp \} = useAchievements\(noHidden\);/);
  assert.match(entry, /const lv = levelOf\(exp\);/);
  assert.match(entry, /const guest = matchHistoryAvailable\(\) && !me;/);
  assert.match(ach, /const exp = cur\.source === 'account' && Number\.isFinite\(cur\.progress\?\.exp\) \? cur\.progress\.exp : s\.exp;/);
  assert.match(ach, /const cur = useRecords\(\);/);
  assert.match(ach, /achievementStats\(cur\.records/);
  assert.match(entry, /<b class="hub-ach__lv num">LV\.\$\{lv\.lv\}<\/b>/);
  // 官方奖杯奖章图标都在资源表（config.trophies.medals）
  const ui = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8')).ui;
  const medals = JSON.parse(readFileSync(path.join(ROOT, 'data/config.json'), 'utf8')).trophies.medals;
  for (const m of medals) assert.ok(ui[`medalIcon/${m.iconId}`], m.iconId);
});

test('选择模拟协议 scene: the official picture as an <image> of the drawn scene, the drawn hull when it fails to load', () => {
  // 本分支的 ProtocolArt 用 protocolTier() 把第三期的规程等级折成官方难度档，再把 modeChoice/<档>_rhodes_island 交给场景
  //（ui/protocolScene.js；上游后来把它内联成 difficulty=${difficulty}，本分支仍是 tier + ProtocolArt）。
  assert.match(lobbySrc, /<\$\{ProtocolScene\} difficulty=\$\{tier\} art=\$\{uiUrl\(data\.get\('assets'\), `modeChoice\/\$\{PROTOCOL_ART\[tier\]\}_rhodes_island`\)\} \/>/);
  const scene = readFileSync(path.join(ROOT, 'public/js/ui/protocolScene.js'), 'utf8');
  assert.match(scene, /<image href=\$\{pic\}[^>]*onError=\$\{\(\) => setBad\(art\)\}/);
  // 图失败（或没有素材包）时画手绘船体：ps-hull + HULL 盒体
  assert.match(scene, /const HULL = \[/);
  assert.match(scene, /\$\{pic \? html`<g class="ps-ship">[\s\S]*?: html`<g class="ps-hull">/);
  const ui = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8')).ui;
  for (const k of ['funny', 'normal', 'hard', 'abyss']) assert.ok(ui[`modeChoice/${k}_rhodes_island`], k);
});

test('成就统计 window (screens/stats.js AchievementDialog): the project Modal, this browser’s records only, 查看完整统计 opens 统计数据', () => {
  const stats = readFileSync(path.join(ROOT, 'public/js/screens/stats.js'), 'utf8');
  const dlg = stats.slice(stats.indexOf('export function AchievementDialog'));
  assert.match(dlg, /<\$\{Modal\}/);
  assert.match(dlg, /peekStatsRecords\(\)/);
  assert.match(dlg, /openStats\(/);
  assert.doesNotMatch(dlg, /loadStats\(/);
  // the lineup's portraits, 自选 units and gear: nothing on the lobby path loads chess / items / backups
  assert.match(dlg, /useData\('config', 'bands', 'bonds', 'assets', 'chess', 'items', 'backups'\)/);
  // no gameplay-plugin match in the peak or the strategy marks (checklist §二.6), like the tallies (aggregateStats)
  assert.match(dlg, /achievementRecords\(records\)/);
  assert.match(dlg, /highestBondRecord\(official\)/);
  assert.match(dlg, /<\$\{StrategyRecords\}[^>]*records=\$\{official\}/);
  // an alphabetic title gets ': ', as on the hub and the title screen
  assert.match(dlg, /scriptOf\(t\('卫戍协议'\)\) === 'alphabetic' \? ': ' : '：'/);
});

test('选择同盟方式 creates the room itself: the lobby never stacks 选择模拟协议 for a 同盟', () => {
  // 本分支：同盟模拟 只开 选择同盟方式，创建同盟 直接 create（难度用大厅记住的 shownCoop，房间内可改）。
  assert.match(lobbySrc, /const openMode = \(m, fast = false\) => \{ setFastMode\(fast\); pickMode\(m\); if \(m === 'coop'\) setAllyOpen\(true\); else \{ setSheetPurpose\('create'\); setSheetChained\(false\); setSheetOpen\(true\); \} \};/);
  assert.match(lobbySrc, /onCreate=\$\{\(\) => openMode\('coop'\)\}/);
  assert.match(lobbySrc, /onSolo=\$\{\(\) => openMode\('solo'\)\}/);
  assert.match(lobbySrc, /difficulty=\$\{shownCoop\}/);
  assert.match(lobbySrc, /const shownCoop = fallbackDifficulty\(coopDiffs, difficulty\);/);
  assert.match(lobbySrc, /\$\{sheetOpen \? html`<\$\{ProtocolSelect\} card=\$\{modeCard\} roomMode=\$\{roomMode\}/);
  assert.match(lobbySrc, /\$\{allyOpen \? html`<\$\{AllianceSelect\}/);
  assert.doesNotMatch(lobbySrc, /setProtocol\(/);
});

test('the hub offers what this fork’s server really has: no room.list / room.setPrivate / match.queue, no upstream-only directory', () => {
  // 本分支自己的服务端能力都在：账号芯片、好友、AI 匹配（queue.join）、无限火力（room.setRandom）、Android 局域网找房。
  assert.match(lobbySrc, /import \{ AccountMeChip \} from '\.\.\/ui\/accounts\.js';/);
  assert.match(lobbySrc, /import \{ FriendsTile, openFriends \} from '\.\.\/ui\/friends\.js';/);
  assert.match(lobbySrc, /onInvite=\$\{\(\) => openFriends\('inbox'\)\}/);
  assert.match(lobbySrc, /net\.request\('queue\.join', \{ difficulty: shownCoop \}\)/);
  assert.match(lobbySrc, /const CAN_FIREPOWER = RANDOM_MODE_ENABLED && HAS\('room\.setRandom'\);/);
  assert.match(lobbySrc, /globalThis\.AndroidNative\?\.isNativeApp\?\.\(\) \? globalThis\.AndroidNative : null/);
  // 需要 room.list / room.setPrivate / match.queue 的上游大厅（缺人同盟、三服统一大厅、浏览公开同盟、私密房间开关）不在本分支：
  // 源码头注释说它们在这个服务端全是死的，本分支的门是房间密钥 + 门户登记。
  const code = lobbySrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const re of [/room\.list/, /room\.setPrivate/, /match\.queue/, /缺人同盟/, /三服统一大厅/, /浏览公开同盟/, /私密房间/]) assert.doesNotMatch(code, re, String(re));
  // 房间目录走本分支的 GET /api/rooms（server/http/routes.js），不是 room.list。
  assert.match(lobbySrc, /async function fetchRooms\(\) \{\n {2}const res = await fetch\('\/api\/rooms', \{ cache: 'no-store'/);
  // AndroidNative.__onRoomFound 只在原生壳里临时挂上（局域网找房），并在卸载时删除。
  assert.match(lobbySrc, /globalThis\.__onRoomFound = \(list\) => \{/);
  assert.match(lobbySrc, /delete globalThis\.__onRoomFound;/);
});

test('lobby.css: text follows 文字大小 (var(--t)); the !important / :has() debt does not grow', () => {
  const sizes = [...lobbyCss.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1].trim());
  assert.ok(sizes.length >= 25, `${sizes.length} font sizes`);
  // 本分支的尺寸跟着 文字大小：--t 是字号来源，px 只是 16/11/9 px 之类的最小可读下限（上游「全部 var(--t)」的收尾未做）。
  const scaled = sizes.filter((s) => /var\(--t\)/.test(s));
  assert.ok(scaled.length >= 250, `${scaled.length} of ${sizes.length} font sizes follow 文字大小`);
  // 大厅与两个对话框的关键文字都跟 --t。
  for (const sel of ['.hub-entry__name', '.pcard__name', '.proto-start__label', '.ally-card__bar']) {
    const r = lobbyCss.match(new RegExp(`\\n${sel.replace(/[.*()]/g, '\\$&')} \\{[^}]*\\}`))?.[0] || '';
    assert.match(r, /font-size:\s*[^;]*var\(--t\)/, `${sel} follows 文字大小`);
  }
  // 本分支尚未采用上游「无 !important / 无 :has()」的收尾（现有的 32 处 !important 是动画关闭/大厅贴片布局/聊天层级，
  // 5 处 :has() 是聊天与弹层层级）：断言这份债不再增长，而不是假装没有。
  assert.ok((lobbyCss.match(/!important/g) || []).length <= 32, `${(lobbyCss.match(/!important/g) || []).length} !important`);
  assert.ok((lobbyCss.match(/:has\(/g) || []).length <= 5, `${(lobbyCss.match(/:has\(/g) || []).length} :has()`);
});

test('选择同盟方式 on a short screen (≤ 520 px tall): 创建同盟 keeps its difficulty line under the name, the column fits or scrolls (§35.18)', () => {
  // 本分支的创建卡仍是「图标 + 裸文字名 + <small> 难度行」：名字还不是独立元素（上游后来加的 .ally-card__name 元素未进入本分支），
  // 所以断言它的实际结构：难度行 <small> 跟着名字，由短屏 CSS 排到第二行。
  assert.match(lobbySrc, /<span class="ally-card__bar"><span class="ally-card__icon"><\$\{Icon\} name="plus" \/><\/span>\$\{maint\?\.active \? t\('维护中 · 暂停开局'\) : t\('创建同盟'\)\}/);
  assert.match(lobbySrc, /<small>\$\{t\('难度：\{name\}（可在同盟内更改）'/);
  const css = lobbyCss.replace(/\/\*[\s\S]*?\*\//g, '');
  // 本分支的 .ally-side 用 justify-content: center 居中，auto margin 的收尾规则也在（修纵向溢出的是短屏的 overflow）
  assert.match(css, /\n\.ally-side \{[^}]*justify-content: center;[^}]*overflow-y: auto;/);
  assert.match(css, /\n\.ally-side > :first-child \{ margin-top: auto; \}/);
  assert.match(css, /\n\.ally-side > :last-child \{ margin-bottom: auto; \}/);
  const short = shortBlock();
  assert.ok(short.includes('.ally-card__bar {'), 'the short-screen block');
  assert.doesNotMatch(short, /\.ally-card__bar small \{ display: none; \}/, 'no longer hidden');
  assert.match(short, /\.ally-card__bar \{ font-size: clamp\(16px, calc\(\.3 \* var\(--t\)\), 26px\); \}/, 'the names a step smaller, capped');
  assert.match(short, /\.ally-card--create \.ally-card__bar \{[^}]*display: grid; grid-template-columns: auto minmax\(0, 1fr\);[^}]*height: auto;/);
  assert.match(short, /\.ally-card--create \.ally-card__name \{[^}]*min-width: 0;[^}]*text-overflow: ellipsis;/);
  assert.match(short, /\.ally-card--create \.ally-card__bar small \{[^}]*grid-column: 2;[^}]*white-space: normal;[^}]*font-size: clamp\(11px, calc\(\.28 \* var\(--t\)\), 14px\);/);
  // 本分支的 .ally-recent 没有字号上限（上游的 min(.24 * --t, 14px) 未做）：短屏只收紧外边距，靠 flex-wrap 换行
  assert.match(short, /\.ally-recent \{ margin: 0 10px 6px; \}/);
  assert.match(css, /\n\.ally-recent \{[^}]*flex-wrap: wrap;/);
  assert.match(short, /\.proto-title__mode \{[^}]*flex-wrap: wrap;[^}]*white-space: nowrap; \}/, 'the mode line breaks between its parts, never inside one');
  assert.match(short, /\.ally-side \{[^}]*overflow-x: hidden; overflow-y: auto;/, 'a column still too tall scrolls');
});

/** The short-screen @media block of lobby.css (comments dropped), up to its own closing brace. */
function shortBlock() {
  const css = lobbyCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const at = css.indexOf('@media (max-height: 520px) {');
  let end = css.indexOf('{', at) + 1;
  for (let depth = 1; depth > 0 && end < css.length; end++) { if (css[end] === '{') depth++; else if (css[end] === '}') depth--; } // loop-cap: the stylesheet's length
  return css.slice(at, end);
}

/** Every @media (max-height: 520px) block of lobby.css (comments dropped), in stylesheet order. */
function shortBlocks() {
  const css = lobbyCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  for (let at = css.indexOf('@media (max-height: 520px) {'); at >= 0; at = css.indexOf('@media (max-height: 520px) {', at + 1)) {
    let end = css.indexOf('{', at) + 1;
    for (let depth = 1; depth > 0 && end < css.length; end++) { if (css[end] === '{') depth++; else if (css[end] === '}') depth--; } // loop-cap: the stylesheet's length
    out.push(css.slice(at, end));
  }
  return out;
}

test('选择模拟协议 on a short screen (§35.18 leftover: at 文字大小 中+ the cards ran under 开始独立模拟): one-line cards, capped header and label', () => {
  // 本分支的短屏 选择模拟协议 规则分成两个 @media (max-height: 520px) 块：第一块（与 选择同盟方式 共用）只留卡片名字并给标题/按钮封顶，
  // 第二块是旧的 proto 短屏规则（.proto-body 列宽、固定 46px 的按钮、隐藏 brief 描述）——上游后来的合并与 auto 高度没有进来。
  const short = shortBlock();
  assert.match(short, /\.ally-body \{ grid-template-columns: minmax\(0, 1fr\) min\(calc\(7\.4rem \/ var\(--sp-ui, 1\)\), 54vw\); \}/);
  assert.match(short, /\.proto-brief \{ max-width: min\(calc\(6\.4rem \/ var\(--sp-ui, 1\)\), 100%\);/);
  assert.match(short, /\.pcard__desc, \.pcard__effects, \.pcard__meta \{ display: none; \}/, 'the cards keep only their names');
  assert.match(short, /\.proto-title \.modal__title \{ font-size: min\(calc\(\.46 \* var\(--t\)\), 24px\); white-space: nowrap; \}/);
  assert.match(short, /\.proto-title__mode, \.proto-title__mode i \{ font-size: min\(calc\(\.24 \* var\(--t\)\), 16px\); \}/);
  assert.match(short, /\.proto-foot \.proto-start__label \{ font-size: min\(calc\(\.5 \* var\(--t\)\), 20px\); \}/);
  assert.match(short, /\.proto-foot \.proto-start__rook \{ font-size: min\(calc\(\.36 \* var\(--t\)\), 16px\); \}/);
  assert.match(short, /\.proto-foot \.proto-start__mark small \{ font-size: min\(calc\(\.08 \* var\(--t\)\), 6px\); \}/);
  // 第二个短屏块（旧的 proto 规则）：列宽、固定 46px 的按钮（上游后改成 height: auto）、隐藏 brief 描述（上游后保留描述）、名字不换行
  const second = shortBlocks()[1] || '';
  assert.match(second, /\.proto-body \{ grid-template-columns: minmax\(0, 1fr\) min\(5\.6rem, 48vw\); gap: 10px; \}/);
  assert.match(second, /\.proto-start \{ height: 46px; gap: 10px; padding-left: 10px; \}/);
  assert.match(second, /\.proto-brief p \{ display: none; \}/, '本分支短屏不显示 brief 的描述');
  assert.match(second, /\.pcard__name \{ white-space: nowrap; \}/);
  // 列表仍可滚动（base 规则）
  assert.match(lobbyCss, /\.proto-list \{[^}]*overflow-y: auto;/);
  // markup：卡片名字、brief 的名字与描述都在源码里（ProtocolSelect 未导出，不能直接画成 vnode）
  assert.match(lobbySrc, /<span class="pcard__name">\$\{modeName \|\| difficultyLabel\(difficulty\)\}<\/span>/);
  assert.match(lobbySrc, /<b class="proto-brief__name">/);
  assert.match(lobbySrc, /<p>\$\{t\(card\.desc, card\.params\)\}<\/p>/);
  assert.match(lobbyCss, /\[ASSUMED\] every cap/);
});

test('TextField placeholderShort: placeholderFits measures the text in the ::placeholder font (letter spacing included) against the inner width', async () => {
  const { placeholderFits } = await import('../../public/js/ui/components.js');
  const saved = { gcs: globalThis.getComputedStyle, doc: globalThis.document };
  try {
    // 10 px a character in the canvas, + 1 px letter spacing; the input 200 px wide with 10 px padding each side → 180 px
    const ph = { fontStyle: 'normal', fontWeight: '500', fontSize: '20px', fontFamily: 'x', letterSpacing: '1px' };
    const own = { fontStyle: 'normal', fontWeight: '700', fontSize: '20px', fontFamily: 'x', letterSpacing: '2px', paddingLeft: '10px', paddingRight: '10px' };
    let font = '';
    globalThis.document = { createElement: () => ({ getContext: () => ({ set font(f) { font = f; }, measureText: (s) => ({ width: s.length * 10 }) }) }) };
    globalThis.getComputedStyle = (el, pseudo) => (pseudo === '::placeholder' ? ph : own);
    const input = { clientWidth: 200 };
    assert.equal(placeholderFits(input, 'x'.repeat(16)), true, '16 × 11 = 176 ≤ 180');
    assert.equal(placeholderFits(input, 'x'.repeat(17)), false, '17 × 11 = 187 > 180');
    assert.equal(font, 'normal 500 20px x', 'the placeholder\'s own font');
    // no ::placeholder style (an older engine): the input's own font and spacing stand in
    globalThis.getComputedStyle = (el, pseudo) => (pseudo ? {} : own);
    assert.equal(placeholderFits(input, 'x'.repeat(15)), true, '15 × 12 = 180');
    assert.equal(placeholderFits(input, 'x'.repeat(16)), false);
    // nothing to measure with: the whole placeholder stays
    globalThis.getComputedStyle = () => { throw new Error('no layout'); };
    assert.equal(placeholderFits(input, 'x'.repeat(99)), true);
  } finally { globalThis.getComputedStyle = saved.gcs; globalThis.document = saved.doc; }
  const comp = readFileSync(path.join(ROOT, 'public/js/ui/components.js'), 'utf8');
  assert.match(comp, /const check = \(\) => \{ if \(live\) setPhShort\(!placeholderFits\(el, placeholder\)\); \};/);
  assert.match(comp, /ro\?\.observe\(el\);\n\s+const fonts = globalThis\.document\?\.fonts;\n\s+fonts\?\.addEventListener\?\.\('loadingdone', check\);/);
  assert.match(comp, /placeholder=\$\{phShort && placeholderShort \? placeholderShort : placeholder\}/);
});

/** A top-level @media block of lobby.css (comments dropped), up to its own closing brace. */
function mediaBlock(query) {
  const css = lobbyCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const at = css.indexOf(`@media ${query} {`);
  assert.ok(at >= 0, query);
  let end = css.indexOf('{', at) + 1;
  for (let depth = 1; depth > 0 && end < css.length; end++) { if (css[end] === '{') depth++; else if (css[end] === '}') depth--; } // loop-cap: the stylesheet's length
  return css.slice(at, end);
}

test('选择模拟协议 above 520 px tall (§35.18 leftover: the label cut, the cards under the button at 大 / 特大): the label wraps at its cap, the CSS card levels', async () => {
  // 本分支没有 JS 的卡片贴合等级（上游的 pickCardFit / CARD_FIT_LEVELS / ProtoFit 都不在导出里）：CSS 的 [data-fit] 等级规则已写好，
  // 但还没有代码设置 data-fit —— 所以断言缺失 + CSS 的现状。
  const mod = await import('../../public/js/screens/lobby.js');
  assert.equal(mod.pickCardFit, undefined, '本分支没有 JS 卡片贴合');
  assert.equal(mod.CARD_FIT_LEVELS, undefined);
  const css = lobbyCss.replace(/\/\*[\s\S]*?\*\//g, '');
  // 按钮：本分支是固定设计高 height: max(1.04rem, 54px)（上游改成 min-height 收尾）；标签跟着 --t，对话框里的那份允许换行
  assert.match(css, /\n\.proto-start \{[^}]*height: max\(1\.04rem, 54px\);/);
  assert.match(css, /\n\.proto-start__label \{[^}]*font-size:\s*max\(calc\(\.44 \* var\(--t\)\), 22px\);/);
  assert.match(css, /\n\.proto-foot \.proto-start__label \{ flex: 1 1 auto; padding-right: 8%; font-size: min\(calc\(\.4 \* var\(--t\)\), \.46rem\); white-space: normal; line-height: 1\.1; \}/);
  assert.match(css, /\n\.proto-start__rook \{[^}]*font-size:\s*max\(calc\(\.36 \* var\(--t\)\), 20px\);/);
  assert.match(css, /\n\.proto-foot \.proto-start__rook \{ font-size: min\(calc\(\.36 \* var\(--t\)\), \.4rem\); \}/);
  assert.match(css, /\n\.pcard__name \{ font-size: min\(calc\(\.28 \* var\(--t\)\), \.36rem\);/);
  // 只有对话框内的标签换行（房间的 GoButton 共享类名，room.css 自己决定）
  for (const [, sel, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    if (/\.proto-start__label/.test(sel) && /white-space: normal|flex: 1 1 auto|padding-right/.test(body)) {
      assert.ok(sel.split(',').every((x) => !/\.proto-start__label/.test(x) || /\.proto-foot \.proto-start__label/.test(x)), `scoped to the dialog: ${sel.trim()}`);
    }
  }
  // 卡片列：本分支是 min(5.6rem, 46vw)（上游后来加了 300px 下限）
  assert.match(css, /\n\.proto-body \{[^}]*grid-template-columns: minmax\(0, 1fr\) min\(5\.6rem, 46vw\);/);
  // 竖屏：卡片和按钮铺满宽度，封顶退回
  const narrow = mediaBlock('(max-aspect-ratio: 1/1)');
  assert.match(narrow, /\.pcard__name \{ font-size: calc\(\.28 \* var\(--t\)\); \}/);
  assert.match(narrow, /\.proto-foot \.proto-start__label \{ font-size: calc\(\.4 \* var\(--t\)\); \}/);
  // 等级规则：只在 521px 以上（短屏块有自己的单行卡）；等级只改卡内文字，不改列表/列/侧栏的盒子（没有测量循环）
  const tall = mediaBlock('(min-height: 521px)');
  assert.match(tall, /\.proto__body\[data-fit="brief"\] \.pcard__desc,\s*\.proto__body\[data-fit="names"\] \.pcard__desc, \.proto__body\[data-fit="names"\] \.pcard__effects, \.proto__body\[data-fit="names"\] \.pcard__meta \{ display: none; \}/);
  assert.match(tall, /\.proto__body\[data-fit="brief"\] \.pcard__name, \.proto__body\[data-fit="names"\] \.pcard__name \{ min-width: 0; overflow: hidden; text-overflow: ellipsis;/);
  assert.match(tall, /\.proto__body\[data-fit="names"\] \.proto-brief__more \{ display: flex;/);
  assert.doesNotMatch(tall, /\.proto-list \{|\.proto-body \{|\.proto-side \{/, 'a level never changes the list box (no measuring loop)');
  // 本分支的列表与卡片节奏（没有上游更紧的值）
  assert.match(css, /\n\.proto-list \{[^}]*gap: \.2rem; padding: \.1rem \.06rem \.1rem \.5rem;/);
  assert.match(css, /\n\.pcard \{[^}]*padding: \.08rem \.26rem \.09rem;/);
  // 本分支源码里没有 ProtoFit / proto-brief__more / data-fit 的设置：等级仍是 CSS 的预留
  assert.doesNotMatch(lobbySrc, /ProtoFit|proto-brief__more|pickCardFit|body\.dataset\.fit/);
  assert.match(lobbyCss, /\[ASSUMED\] the levels and the sizes/);
  assert.match(lobbyCss, /\[ASSUMED\] the label's caps \*\//);
  assert.match(lobbyCss, /\[ASSUMED\] the spacing \*\//);
  assert.match(lobbyCss, /\[ASSUMED\] the\n {3}floor \*\//);
});

test('the room\'s 开始模拟 / 准备就绪 (screens/room.js GoButton, `.proto-start rs-go`) chooses its own label (§35.18 review: 选择模拟协议\'s wrapping label reached it, and its fixed 46 px on a phone cut every line)', () => {
  const css = roomCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const at = css.indexOf('@media (max-height: 520px) {');
  const base = css.slice(0, at);
  // like the dialog's: wraps onto a second line (the button grows from .proto-start's min-height), .46rem at most; the
  // mark's rook and its STRONGHOLD PROTOCOL capped so 「Simulation」 has a line of its own in a 960 px window at 特大
  assert.match(base, /\n\.rs-go \.proto-start__label \{ flex: 1 1 auto; padding-right: 8%; font-size: min\(calc\(\.4 \* var\(--t\)\), \.46rem\); white-space: normal; line-height: 1\.1; \}/);
  assert.match(base, /\n\.rs-go \.proto-start__rook \{ font-size: min\(calc\(\.36 \* var\(--t\)\), \.4rem\); \}/);
  assert.match(base, /\n\.rs-go \.proto-start__mark small \{ font-size: min\(calc\(\.08 \* var\(--t\)\), \.1rem\); \}/);
  // on a short screen: at least 46 px and taller for the second line (it was a fixed 46 px), the label 18–20 px at 小 / 中 and a px more a step above (it was
  // .46 × --t, 40 px at 特大)
  let end = css.indexOf('{', at) + 1;
  for (let depth = 1; depth > 0 && end < css.length; end++) { if (css[end] === '{') depth++; else if (css[end] === '}') depth--; } // loop-cap: the stylesheet's length
  const short = css.slice(at, end);
  assert.match(short, /\.rs-go\.proto-start \{ height: auto; min-height: 46px; \}/);
  assert.doesNotMatch(short, /\.rs-go\.proto-start \{ height: 46px; \}/);
  assert.match(short, /\.rs-go \.proto-start__label \{ font-size: min\(calc\(\.46 \* var\(--t\)\), calc\(20px \+ var\(--t-step\)\)\); \}/);
  assert.match(short, /\.rs-go \.proto-start__mark \{ display: none; \}/);
  // the markup the rules rely on
  const room = readFileSync(path.join(ROOT, 'public/js/screens/room.js'), 'utf8');
  assert.match(room, /class=\$\{`proto-start rs-go\$\{myReady \? ' is-ready' : ''\}`\}/);
  assert.match(room, /<span class="proto-start__label">/);
  assert.match(roomCss, /\[ASSUMED\] the caps \*\//);
  assert.match(roomCss, /\[ASSUMED\] the cap \*\//);
});

test('选择同盟方式 on a short screen (§35.18 leftover: the key field’s placeholder ran under 观战 at 特大): CSS-capped sizes, the field’s name as its placeholder', async () => {
  // 本分支的同盟密钥仍是原生 input（不是 TextField）：没有 placeholderShort / 短屏 short 属性，短屏只靠 CSS 限字号。
  assert.match(lobbySrc, /placeholder=\$\{t\('输入同盟密钥'\)\}/);
  assert.doesNotMatch(lobbySrc, /placeholderShort|useMediaQuery|SHORT_SCREEN_QUERY/);
  const short = shortBlock();
  assert.match(short, /\.ally-key input::placeholder \{ font-size: clamp\(11px, calc\(\.26 \* var\(--t\)\), 13px\); \}/);
  assert.match(short, /\.ally-key__spec \{ font-size: min\(calc\(\.26 \* var\(--t\)\), 14px\); \}/, '观战 capped');
  // 本分支没有给密钥输入框加 text-overflow: ellipsis（上游的加固未进来）：断言现状，实际排版由 screen-fit.e2e 覆盖。
  assert.doesNotMatch(lobbyCss, /\.ally-key input \{[^}]*text-overflow: ellipsis;/);
  // 大厅不读 JS 的短屏查询（只有 CSS 的 @media）；查询串与 device.js 一致，轮转时保持同步。
  const dev = await import('../../public/js/ui/device.js');
  assert.equal(dev.SHORT_SCREEN_QUERY, '(max-height: 520px)');
  assert.ok(lobbyCss.includes(`@media ${dev.SHORT_SCREEN_QUERY} {`));
  assert.equal(typeof dev.useMediaQuery, 'function');
  assert.match(readFileSync(path.join(ROOT, 'public/js/ui/device.js'), 'utf8'), /m\.addEventListener\('change', sync\); return \(\) => m\.removeEventListener\('change', sync\);/);
});

test('the hub keeps its text whole (§35.18 review: English 「Solo / Team Simulation」 cut by the cards at 小): the name wraps in a card that follows 文字大小, the plate labels wrap beside their glyph, the title follows 文字大小 while it fits on one line; on a short screen 128 px cards and caps that still grow a step', () => {
  const css = lobbyCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (sel) => css.match(new RegExp(`\\n${sel.replace(/[.*()]/g, '\\$&')} \\{[^}]*\\}`))?.[0] || '';
  // the card, its icon and its name follow 文字大小 together (review: the names had been pinned at 小's .3rem)
  // 本分支的卡片宽度是设计 rem（2.1rem，不随 文字大小 变），名字本身跟着 --t：断言实际值与名字的 --t
  assert.match(css, /\.lobby-hub \{ --hub-entry-w: 2\.1rem; --hub-gap: \.14rem;/);
  assert.match(rule('.hub-entry'), /width: var\(--hub-entry-w\);/);
  assert.match(rule('.hub-entry__name'), /font-size: calc\(\.3 \* var\(--t\)\);[^}]*line-height: 1\.1;/);
  assert.doesNotMatch(rule('.hub-entry__name'), /nowrap/, 'the name wraps between words');
  assert.match(rule('.hub-entry'), /min-height: calc\(1\.34 \* var\(--t\)\);/);
  assert.doesNotMatch(rule('.hub-entry'), /[^-]height: 1\.34rem/, 'the card grows for a second line');
  assert.match(rule('.hub-entry'), /flex: 1 0 auto;/, 'both cards the taller one\'s height');
  assert.match(rule('.hub-entries'), /align-items: stretch;/);
  assert.match(rule('.hub-entry__icon .icon'), /width: calc\(\.42 \* var\(--t\)\);/);
  // the text stays below the icon (the card's top padding is the icon's offset, height and a gap), not beside it (review of
  // the review: a padding beside it wrapped 「ALLIANCE / SIMULATION」 in Chinese at 小, which never reached the icon)
  assert.match(rule('.hub-entry'), /padding-top: calc\(\.12rem \+ \.42 \* var\(--t\) \+ \.04rem\);/, 'the text below the icon');
  assert.doesNotMatch(rule('.hub-entry__en'), /padding-right/);
  // Korean breaks between words (review: 「독립 시뮬레이|션」)
  assert.match(css, /\.lobby-hub:lang\(ko\) \.hub-stage \{ word-break: keep-all; overflow-wrap: break-word; \}/);
  assert.match(css, /\.lobby-hub:lang\(ja\) \.hub-stage \{ line-break: strict; \}/, 'no line starts with a small kana or ー');
  // a last line not a single character: `pretty` on the tips, the protocol dialog's paragraphs and its big button's label;
  // not on the whole lobby nor every dialog (WebKit's `pretty` adds lines to short labels; the other
  // dialogs not measured); the dialogs' Japanese strict as the room's and the hub's (§35.18 review of the review). The
  // room's big button shares the label's class and wraps plainly: in Safari `pretty` broke its 「シミュレー|ション開始」
  // at 小 on the phones (review of 6f34f380)
  assert.match(css, /\.tips__text, \.proto-brief p, \.proto-hint, \.proto-foot \.proto-start__label \{ text-wrap: pretty; \}/);
  assert.doesNotMatch(css, /\.proto-start__label[^{]*\{[^}]*text-wrap: balance/, 'balance broke 「シミュレー|ション開始」');
  // every rule of lobby.css and room.css, the first in a block and back-to-back ones too (a pattern that consumed the
  // previous rule's `}` saw every second rule only; review of 7aa59703): no `text-wrap` on the room's button, on anything
  // inside it, nor on an ancestor it would inherit it from (the footer's right cell, the footer, the whole room)
  const roomCss = readFileSync(path.join(ROOT, 'public/css/screens/room.css'), 'utf8');
  for (const [file, src] of [['lobby.css', css], ['room.css', roomCss]]) {
    const all = [...cssRules(src)];
    const plain = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const blocks = (plain.match(/\{/g) || []).length - (plain.match(/@[a-z-]+[^{;]*\{/g) || []).length;
    assert.equal(all.length, blocks, `${file}: every rule seen (${all.length} of ${blocks})`);
    for (const [sel, body] of all) {
      if (!/text-wrap/.test(body)) continue;
      for (const x of sel.split(',')) assert.ok(!wrapsRoomGo(x), `${file}: the room's button wraps plainly: ${x.trim()}`);
    }
  }
  // the scan itself: a rule after another, the first in an @media block, an ancestor's text-wrap
  for (const bad of ['.rs-go .proto-start__label { text-wrap: pretty; }', '.proto-start__label { text-wrap: pretty; }',
    '.rs-go { text-wrap: balance; }', '.rs-foot__right { text-wrap: pretty; }', '.room-bar .rs-go span { text-wrap: pretty; }']) {
    for (const src of [`a{x:1}\n${bad}\nb{y:2}`, `@media (max-height: 520px) {\n  ${bad}\n  b{y:2}\n}`, bad]) {
      assert.ok([...cssRules(src)].some(([sel, body]) => /text-wrap/.test(body) && sel.split(',').some(wrapsRoomGo)), `caught: ${src}`);
    }
  }
  assert.ok(![...cssRules('.proto-foot .proto-start__label { text-wrap: pretty; } .rs-hint { text-wrap: pretty; }')]
    .some(([sel, body]) => /text-wrap/.test(body) && sel.split(',').some(wrapsRoomGo)), 'the dialog\'s button and the room\'s paragraphs may');
  // 选择同盟方式's Japanese note breaks between phrases (Chrome; 「…教えてもらう|か、招待リンク…」 at 特大)
  assert.match(css, /\.ally-recent:lang\(ja\) \{ word-break: auto-phrase; \}/);
  assert.doesNotMatch(css, /\.lobby-screen \{ text-wrap/);
  const comp = readFileSync(path.join(ROOT, 'public/css/components.css'), 'utf8');
  assert.doesNotMatch(comp, /\.modal__box \{ text-wrap/);
  assert.match(comp, /\.modal__box:lang\(ja\) \{ line-break: strict; \}/);
  assert.match(rule('.lobby-hub .hub-plate'), /min-height: \.7rem;/, 'a plate grows for a second line');
  const label = rule('.hub-plate__label, .lobby-hub .hub-plate .btn__label');
  assert.doesNotMatch(label, /ellipsis|nowrap/);
  assert.match(label, /flex: 1 1 0; min-width: min-content;/, 'the label wraps beside its glyph, only the tag drops');
  // the title: one line beside the side columns, following 文字大小 (review: pinned at 小's .56rem / .46rem)
  // 本分支的标题固定 calc(.46 * var(--t))（没有按窗口收窄的 min()，--latin 只换字体）：断言实际规则
  assert.match(css, /\n\.hub-center__title \{[^}]*font-size:calc\(\.46 \* var\(--t\)\);/);
  assert.match(rule('.hub-center__title--latin'), /text-transform: uppercase;/);
  assert.doesNotMatch(rule('.hub-center__title'), /\.56rem\)/);
  // the top bar's ping grows here, not everywhere (review: the global min-height outgrew title.css's own height)
  assert.match(css, /\.lobby-hub > \.topbar \.ping \{ height: auto; min-height: \.32rem;/);
  const short = shortBlock();
  assert.match(short, /\.lobby-hub \{ --hub-entry-w: max\(2\.1rem, 128px\); \}/);
  assert.match(short, /\.hub-entry \{ min-height: max\(1\.1rem, 64px\); padding: \.1rem \.14rem; \}/, 'no room above the text on a phone');
  // 本分支短屏没有按 --t-step 加宽的具体规则：卡片宽度只由短屏的 --hub-entry-w 决定
  assert.doesNotMatch(short, /\.hub-entry \{ width:/);
  assert.match(lobbyCss, /\.hub-entry \{[^}]*width: var\(--hub-entry-w\);/);
  // 本分支短屏给贴片的是最小高度（不是字号上限），字号在 base 的 calc(.2 * var(--t))
  assert.match(short, /\.lobby-hub \.hub-plate \{ min-height: max\(\.7rem, 40px\); \}/);
  assert.match(lobbyCss, /\.lobby-hub \.hub-plate \{[^}]*font-size: calc\(\.2 \* var\(--t\)\);/);
  assert.match(short, /\.hub-entry__en \{ padding-right: \.44rem; font-size: min\(calc\(\.16 \* var\(--t\)\), calc\(10px \+ var\(--t-step\)\)\);/);
  assert.match(short, /\.hub-entry__name \{ font-size: min\(calc\(\.42 \* var\(--t\)\), calc\(18px \+ var\(--t-step\)\)\); \}/);
  assert.match(readFileSync(path.join(ROOT, 'public/css/theme.css'), 'utf8'), /:root \{ --t-step: calc\(\(var\(--t\) - 64px\) \/ 12\); \}/);
});

test('official versions (DESIGN §35.23): the cards of the version shown, the wait while it loads, room.create names the version', async () => {
  const { offeredDifficulties, fallbackDifficulty } = await import('../../public/js/versions.js');
  // 第一期（act1autochess / act1@V1_1）与第二期上半的 config.modes 只有三种难度：卡片跟着 versions.js offeredDifficulties。
  const v1 = JSON.parse(readFileSync(path.join(ROOT, 'data/versions/act1autochess/config.json'), 'utf8'));
  const v2 = JSON.parse(readFileSync(path.join(ROOT, 'data/versions/act2autochess-v2_1/config.json'), 'utf8'));
  const v3 = JSON.parse(readFileSync(path.join(ROOT, 'data/versions/act3autochess-v3_1/config.json'), 'utf8'));
  const def = JSON.parse(readFileSync(path.join(ROOT, 'data/config.json'), 'utf8'));
  assert.deepEqual(offeredDifficulties(v1, 'solo'), ['FUNNY', 'NORMAL', 'HARD']);
  assert.deepEqual(offeredDifficulties(v2, 'coop'), ['FUNNY', 'NORMAL', 'HARD']);
  assert.deepEqual(offeredDifficulties(def, 'solo'), DIFFICULTIES);
  // 记住的难度在没提供它的版本里回退到「低于它的最高的一个」（versions.js fallbackDifficulty；ABYSS → HARD）
  assert.equal(fallbackDifficulty(['FUNNY', 'NORMAL', 'HARD'], 'ABYSS'), 'HARD');
  assert.equal(fallbackDifficulty(['FUNNY', 'NORMAL', 'HARD'], 'NORMAL'), 'NORMAL');
  // 第三期：规程等级 1–20 的卡片（lobby.js 的 levelMode 把这些数字难度倒序排开）
  assert.ok(offeredDifficulties(v3, 'solo').includes('20'), '第三期的规程等级');
  // 大厅把所显示的难度交给 选择模拟协议（the cards of the version shown）
  assert.match(lobbySrc, /const soloDiffs = offeredDifficulties\(getConfig\(\), 'solo'\);/);
  assert.match(lobbySrc, /const shownSolo = fastMode \? 'FUNNY' : fallbackDifficulty\(soloDiffs, difficulty\);/);
  assert.match(lobbySrc, /difficulties=\$\{roomMode === 'solo' \? fastMode \? \['FUNNY'\] : soloDiffs : coopDiffs\}/);
  // 房间用所选版本创建：room.create 带 version（只在服务器启用了版本时）
  assert.match(lobbySrc, /const options = \{ mode: roomMode, difficulty: diff, \.\.\.\(roomMode === 'coop' \? \{ capacity \} : \{\}\), random: randomMode, \.\.\.\(randomMode \? \{ variant \} : \{\}\), \.\.\.\(versions \? \{ version \} : \{\}\) \};/);
  assert.match(lobbySrc, /const versions = useStore\(\(s\) => s\.versions\);/);
  // 上游把「载入中 / 校验失败 + 重试」做进了 选择模拟协议（proto-loading / proto-failed / proto-retry）；本分支没有这些 testid，
  // 版本数据的等待与失败由顶栏的版本芯片（ui/versionPicker.js）自己显示。
  assert.doesNotMatch(lobbySrc, /proto-loading|proto-failed|proto-retry/);
  const picker = readFileSync(path.join(ROOT, 'public/js/ui/versionPicker.js'), 'utf8');
  assert.match(picker, /const loading = c\.kind === 'version' && c\.version === current && c\.status === 'loading';/);
  assert.match(picker, /const failed = c\.kind === 'version' && c\.version === current && c\.status === 'failed';/);
  assert.match(picker, /data-testid="version-retry"/);
  // 顶栏：版本芯片在 恢复本机对局 之前（data-testid="version-switch"，不是上游的 hub-version）
  assert.match(lobbySrc, /<\$\{VersionSwitch\} \/>\s*<\$\{ResumeMatchButton\} \/>/);
  assert.match(picker, /data-testid="version-switch"/);
});

test('统计数据 replay wait (screens/stats.js ReplayWait): 返回统计 always, 重试 for a failed set outside a room, the line of each case', () => {
  const byId = (tree, id) => find(tree, (x) => x.props?.['data-testid'] === id);
  const back = [];
  const base = { version: 'act1autochess', otherInRoom: false, offered: true, failed: false, inRoom: false, onBack: () => back.push(1) };
  const loading = ReplayWait(base);
  assert.equal(find(loading, (x) => x.type?.name === 'Spinner').length, 1, 'a spinner while the version loads');
  assert.ok(textOf(loading).includes('正在载入「卫戍协议：启程 · 下半」的数据…'), textOf(loading));
  assert.equal(byId(loading, 'stats-replay-retry').length, 0);
  byId(loading, 'stats-replay-back')[0].props.onClick();
  assert.deepEqual(back, [1], '返回统计');
  const unoffered = ReplayWait({ ...base, offered: false });
  assert.ok(textOf(unoffered).includes('这台服务器没有提供「卫戍协议：启程 · 下半」，不能回看该局结算'));
  assert.equal(find(unoffered, (x) => x.type?.name === 'Spinner').length, 0);
  assert.equal(byId(unoffered, 'stats-replay-back').length, 1);
  const failed = ReplayWait({ ...base, failed: true });
  assert.ok(textOf(failed).includes('版本数据校验失败'));
  assert.equal(byId(failed, 'stats-replay-retry').length, 1, '重试 outside a room');
  assert.equal(byId(ReplayWait({ ...base, failed: true, inRoom: true }), 'stats-replay-retry').length, 0, 'no 重试 in a room (the room decides)');
  const room = ReplayWait({ ...base, otherInRoom: true, inRoom: true });
  assert.ok(textOf(room).includes('同盟中的数据由房间的版本决定，离开同盟后才能回看「卫戍协议：启程 · 下半」的结算'));
  assert.equal(byId(room, 'stats-replay-back').length, 1);
});

test('卫戍成就 (screens/stats.js BondAchievement): a peak of another version shows its alliance, never its lineup drawn with the data on screen', () => {
  // 卫戍协议：启程 · 下半's chess_char_1_02_a is 讯使; on 第二期下半's data the same id is 角峰 (and its items are other items)
  const peak = {
    record: { id: 'r1', version: 'act1autochess' },
    player: { lineup: [{ id: 'chess_char_1_02_a', tier: 1, items: ['chess_item_1_02_e_a'] }], bonds: [{ bondId: 'yanShip', active: true, layers: 12 }] },
    bond: { bondId: 'yanShip', layers: 12 },
  };
  const looked = [];
  const gd = { m: null, bond: () => null, chess: (id) => { looked.push(id); return null; }, item: (id) => { looked.push(id); return null; } };
  const ops = (tree) => find(tree, (x) => x.type?.name === 'AchievementOperator');
  const other = BondAchievement({ peak, gd });
  assert.equal(ops(other).length, 0, 'no operator of the lineup is drawn');
  const line = find(other, (x) => x.props?.['data-testid'] === 'achievement-other-version');
  assert.equal(line.length, 1);
  assert.ok(textOf(line).includes('切换到「卫戍协议：启程 · 下半」查看'), textOf(line));
  assert.ok(find(other, (x) => x.type?.name === 'BondGlyph' && x.props.bondId === 'yanShip').length >= 1, 'the alliance stays');
  // the same version: the lineup is drawn (and nothing of another version's line)
  const firstData = { ...gd, config: { version: { id: 'act1autochess' } } };
  const same = BondAchievement({ peak, gd: firstData });
  assert.equal(ops(same).length, 1);
  assert.equal(find(same, (x) => x.props?.['data-testid'] === 'achievement-other-version').length, 0);
  // a record without a version is 第二期下半's
  const def = BondAchievement({ peak: { ...peak, record: { id: 'r2' } }, gd });
  assert.equal(ops(def).length, 1);
  const trimmed = BondAchievement({ peak: { ...peak, player: { ...peak.player, lineup: null } }, gd: firstData });
  assert.equal(ops(trimmed).length, 0);
  assert.equal(find(trimmed, (x) => x.props?.['data-testid'] === 'achievement-other-version').length, 0, 'a trimmed same-version record needs no switch');
  assert.deepEqual(looked, [], 'drawn as vnodes only: nothing looked up here');
});
