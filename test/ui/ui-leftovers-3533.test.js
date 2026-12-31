// test/ui/ui-leftovers-3533.test.js — the §35.18 UI leftovers fixed in 0.3.2 (DESIGN §35.51), pinned in the stylesheets
// and the markup; the browser checks are test/ui/room-fit.e2e.test.js and lobby-hub.e2e.test.js (text-fit) and the
// measurements in §35.51.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const css = (rel) => readFileSync(path.join(ROOT, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const block = (text, head) => {
  const i = text.indexOf(head);
  assert.ok(i >= 0, head);
  let depth = 0;
  for (let j = text.indexOf('{', i); j < text.length; j++) {
    if (text[j] === '{') depth++;
    else if (text[j] === '}' && --depth === 0) return text.slice(i, j + 1);
  }
  return text.slice(i);
};

test('the 机变 overlay leaves the corner\'s buttons uncovered: they wrap within its 2.8rem column, a phone\'s overlay starts past them', () => {
  const panels = css('public/css/screens/game-panels.css');
  assert.match(panels, /\.spov \{ position: absolute; inset: 0 0 0 2\.8rem;/);
  assert.match(block(panels, '@media (min-width: 768px) {\n  .gm.has-sp .gm__corner'),
    /\.gm\.has-sp \.gm__corner \{ flex-wrap: wrap-reverse; align-content: flex-start; max-width: calc\(2\.8rem - \.24rem - \.1rem\); \}/);
  const dev = css('public/css/devices.css');
  // the coarse phone's overlay starts past the corner's wrapped width (measured in the browser: mock.e2e's 「the 机变
  // overlay leaves every corner button clickable」, elementFromPoint at each button's centre, wide windows and a phone)
  assert.match(dev, /\.gm\.has-sp > \.spov \{ left: calc\(max\(2\.8rem,/);
  assert.match(dev, /\.gm\.is-collapsed\.has-sp \.gm__corner \{ flex-wrap: wrap-reverse;/);
});

test('选择模拟协议 in a portrait window keeps the .5rem the chosen card slides into', () => {
  const lobby = css('public/css/screens/lobby.css');
  // 本分支困难列表的内边距是 .1rem .06rem .1rem .5rem（左侧 .5rem 给已选卡片平移；见 lobby.css「the list keeps the .5rem」注释）
  assert.match(lobby, /\.proto-list \{[^}]*padding: \.1rem \.06rem \.1rem \.5rem;/);
  assert.match(lobby, /\.pcard\.is-on \{ transform: translateX\(-\.44rem\);/);
  const portrait = block(lobby, '@media (max-aspect-ratio: 1/1) {');
  assert.doesNotMatch(portrait, /\.proto-list[^{]*\{[^}]*padding-left/);
  assert.match(portrait, /\.proto-foot \{ padding-left: \.1rem; \}/);
});

test('short screens: the empty key field takes the placeholder\'s size; 同盟模拟\'s line above its entry keeps 「1–4 名博士」', () => {
  const lobby = css('public/css/screens/lobby.css');
  const short = lobby.slice(lobby.indexOf('@media (max-height: 520px) {'));
  const ph = /\.ally-key input::placeholder \{ font-size: (clamp\([^;]+\)); \}/.exec(short)?.[1];
  assert.ok(ph, 'the placeholder\'s size');
  assert.ok(short.includes(`.ally-key input:placeholder-shown { font-size: ${ph}; }`), 'the empty field at the same size');
  assert.match(lobby, /\.hub-entry__short \{ display: none; \}/);
  assert.match(short, /\.hub-entry__long \{ display: none; \}\s*\.hub-entry__short \{ display: inline; \}/);
  const js = readFileSync(path.join(ROOT, 'public/js/screens/lobby.js'), 'utf8');
  // 本分支的大厅入口已换成 screens/lobbyModes.js 的 LobbyModes（HubEntry 组件与 pointShort 短行都不再渲染，lobby.css 的
  // .hub-entry__long/__short 只剩短屏兜底）；同盟模拟那一行仍是 MODE_CARDS 里的整行「1–{n} 名博士 · 邀请真人队友」，
  // 但本分支的 MAX_SEATS 是 20（shared/constants.js，20 座服务器），且该行已不再渲染到页面上。
  assert.match(js, /points: \[N_\('1–\{n\} 名博士 · 邀请真人队友'\), N_\('联防阶段 · 最终攻势合并生命值'\)\], pointParams: \{ n: MAX_SEATS \}/);
  assert.ok(!/pointShort/.test(js), '本分支没有 pointShort 短行（入口已换成 LobbyModes）');
  // 同盟模拟入口本身现在画在 LobbyModes 的 .hub-sim__mode 按钮上，该按钮不再带博士数那一行
  assert.match(readFileSync(path.join(ROOT, 'public/js/screens/lobbyModes.js'), 'utf8'), /t\('同盟模拟'\)/);
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) {
    const pack = JSON.parse(readFileSync(path.join(ROOT, `public/i18n/${lang}.json`), 'utf8'));
    assert.match(pack['1–{n} 名博士'], /\{n\}/, lang);
  }
});

test('text-fit: ellipsis exceptions stay scoped; only player names may break inside a word', () => {
  const src = readFileSync(path.join(ROOT, 'test/e2e/text-fit.mjs'), 'utf8');
  assert.match(src, /webkitLineClamp/);
  // §35.23.12: callers may allow the compact version pill while checking its accessible name and bounds.
  assert.ok(src.includes("export function textProblems(rootSel, extraEllipsis = '')"));
  assert.ok(src.includes("if (!cut.matches(`.seat__name, .specbar__who, .room-mode${extraEllipsis ? `, ${extraEllipsis}` : ''}`)) out.push(`ellipsis ${label}`);"));
  assert.match(src, /!breakOk\(p, c\) && !el\.closest\('\.seat__name'\)/);
});

test('the room: a 确认 that drops a plugin mode says so to the host', () => {
  // 本分支的同盟房间没有上游的「插件模式」难度（room.js 里没有 pluginMode；插件由顶部插件面板管理），「选择模拟协议」的
  // 确认只发 room.setDifficulty 并关闭面板，不会提示退出插件模式（两条 i18n 文案成为遗留串）。
  const js = readFileSync(path.join(ROOT, 'public/js/screens/room.js'), 'utf8');
  assert.match(js, /const setDifficulty = \(difficulty\) => run\('diff', async \(\) => \{ await net\.request\('room\.setDifficulty', \{ difficulty \}\); setPicker\(false\); \}\);/);
  assert.match(js, /onClick=\$\{\(\) => \(selected === room\.difficulty \? onClose\(\) : onPick\(selected\)\)\}/);
  assert.doesNotMatch(js, /pluginMode/, '本分支没有插件模式，确认难度不会退出它');
});

test('the other event screens at a big 文字大小: 成就统计\'s banner, the briefing\'s header, 已被选择, the top bar\'s ping, the loadout card view', () => {
  const stats = css('public/css/screens/stats.css');
  assert.match(stats, /\.achv__banner \{[^}]*min-height: \.74rem;/);
  assert.doesNotMatch(stats, /\.achv__banner \{[^}]*[^-]height: \.74rem/);
  assert.match(stats, /\.achv__title \{[^}]*grid-template-areas: "mark en" "mark name";/);
  assert.doesNotMatch(stats, /margin: 0 0 0 -\.9rem/, 'the name no longer slides under the decorative ALLIANCE');
  const brief = css('public/css/screens/briefing.css');
  const briefShort = block(brief, '@media (max-height: 520px) {');
  for (const r of [/\.stephead__micro \{ display: none; \}/, /\.stephead__guide \.btn__label \{ display: none; \}/]) assert.match(briefShort, r);
  // the review: the bars grow at every height (1024×600 at 特大 too), the micro gives way at 大 / 特大 up to 640 px
  assert.match(brief, /\.brief \.brief-h \{[^}]*height: auto; min-height: \.66rem;/);
  assert.match(block(brief, '@media (max-height: 640px) {'), /:root\[data-text="xl"\] \.stephead__micro \{ display: none; \}/);
  assert.match(readFileSync(path.join(ROOT, 'public/js/ui/matchEnemies.js'), 'utf8'), /<b>\$\{slashBreaks\(name\)\}<\/b>/);
  // 本分支的策略轮选（bandDraft.js 根节点带 solo-opening / alliance-opening）由 alliance-opening.css、strategy-detail.css
  // 与 solo-opening.css 接管布局：按宽度 760 / 1100 px 断点，draft.css 没有上游的 max-height:520/640 px 块。
  const draftAll = css('public/css/screens/draft.css');
  const alliance = css('public/css/screens/alliance-opening.css');
  const bandDraftSrc = readFileSync(path.join(ROOT, 'public/js/screens/bandDraft.js'), 'utf8');
  assert.doesNotMatch(draftAll, /@media \(max-height: (520|640)px\)/, '本分支 draft.css 没有短屏/大字号媒体块');
  // 策略名与 LP 在这一分支的策略格子里整条隐藏；队友已选印章沿用基础规则的 nowrap，字号由 alliance-opening.css 定成 11px
  assert.match(alliance, /\.alliance-opening \.dband__name,\.alliance-opening \.dband__lp \{ display:none; \}/);
  assert.match(alliance, /\.alliance-opening \.dband__taken,\.alliance-opening \.dband__off \{ font-size:11px; z-index:2; \}/);
  assert.match(draftAll, /\.dband__taken \{\n  position: absolute;[^}]*white-space: nowrap;/);
  // 本分支的策略页没有上游的 .draft-skip / .dturn__go / .dband__name:lang() 元素：跳过是步骤头里的按钮（bandDraft.js 的
  // Button onClick=${skip}），名字整条隐藏后也不再需要日语/韩语换行规则。
  assert.doesNotMatch(draftAll, /\.draft-skip/);
  assert.doesNotMatch(draftAll, /\.dturn__go/);
  assert.doesNotMatch(draftAll, /\.dband__name:lang/);
  assert.match(bandDraftSrc, /loading=\$\{busy === 'skip'\} onClick=\$\{skip\}/);
  assert.match(block(alliance, '@media(max-width:760px) {'), /\.alliance-opening \.draft-grid \{ min-height:400px; overflow:visible; \}/);
  // 名字隐藏后上游的 lg/xl 与 640 px 让位规则不再需要；玩法说明按钮由 solo-opening.css 整只隐藏；状态行用 briefing 的基础右栏
  assert.doesNotMatch(draftAll, /@media \(max-width: 1440px\)/);
  assert.doesNotMatch(draftAll, /:root\[data-text="(lg|xl)"\] \.draft\.has-status/);
  assert.match(css('public/css/screens/solo-opening.css'), /\.solo-opening \.stephead__guide \{ display: none; \}/);
  assert.match(css('public/css/screens/briefing.css'), /\.stephead__right \{ display: flex; align-items: center; gap: \.24rem; min-width: 0; \}/);
  assert.match(brief, /margin: \.1rem \.5rem max\(1\.6rem, calc\(\.76rem \+ \.58 \* var\(--t\)\)\);/);
  assert.match(briefShort, /\.brief \.stephead__name \{ min-width: 0; white-space: normal; text-wrap: balance;/);
  const panels = css('public/css/screens/game-panels.css');
  assert.match(panels, /\.spov \.rt:lang\(ko\), \.spov \.rt-note:lang\(ko\), \.spov \.rt-vup:lang\(ko\) \{ word-break: keep-all; overflow-wrap: break-word; \}/);
  assert.match(block(panels, '@media (max-height: 520px) {\n  .spov__titles'), /\.spov__sub \{ grid-row: 3; grid-column: 1 \/ -1;/);
  // 本分支的策略页根节点带 solo-opening / alliance-opening（布局由这两个类接管），没有上游的 is-held / has-status
  assert.match(bandDraftSrc, /cx\('screen draft solo-opening solo-opening--step2 alliance-opening', detailOpen && 'has-band-detail'\)/);
  assert.match(css('public/css/screens/game.css'), /\.gtop__net \.ping \{ height: auto; min-height: \.32rem; padding-top: 1px; padding-bottom: 1px; \}/);
  const lo = css('public/css/screens/loadout.css');
  // 本分支的干员调配顶栏说明固定 8.4rem 宽（未接 min(…, 100%)），底栏档位条上边距是 .14rem（未接 --sp-ui 的 17px 公式）
  assert.match(lo, /\.lo-top__note \{ margin: 0; max-width: 8\.4rem; font-size: max\(\.15rem, 10px\);/);
  assert.match(lo, /\.lo-bbar__tiers \{[^}]*padding-top: \.14rem; \}/);
  // 本分支 loadout.css 的 max-height:520px 块以 .lo-note 开头（上游的 .lo-deck 版本不存在），46% 的甄选干员框在它里面
  assert.match(block(lo, '@media (max-height: 520px) {\n  .lo-note { display: none; }'), /\.lo-diy__frame \{ width: 46%; \}/);
  const lobby = css('public/css/screens/lobby.css');
  // 本分支创建同盟按钮条的说明是 min-width:0 + 省略号（不是上游的 min(100%, 10em) 右对齐；短屏块里按钮条改成两行网格，lobby.css:1471）
  assert.match(lobby, /\.ally-card__bar small \{ margin-left: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;/);
  assert.match(lobby, /\.ally-card--create \.ally-card__bar \{ flex-wrap: wrap;/);
  assert.match(lobby, /\.ally-card__bar small:lang\(ko\) \{ word-break: keep-all;/);
});

test('the draft\'s name cards fall back to the default picture when an outfit\'s fails, as the seat cards do', () => {
  // 本分支策略轮选的名字卡由 screens/allianceOpening.js 的 AlliancePlayers/AlliancePlayer 画：头像是账户头像 AvatarFrame
  // （失败时回退到首字/机器人图标），已选策略画 BandIcon；bandDraft.js 不再画上游的 dorder__art 立绘，draft.css 里也没有它。
  const draft = readFileSync(path.join(ROOT, 'public/js/screens/bandDraft.js'), 'utf8');
  assert.match(draft, /<\$\{AlliancePlayers\} players=/);
  assert.match(readFileSync(path.join(ROOT, 'public/js/screens/allianceOpening.js'), 'utf8'),
    /<\$\{AvatarFrame\} name=\$\{player\.name\} src=\$\{account\?\.avatar \|\| undefined\}/);
  assert.match(readFileSync(path.join(ROOT, 'public/js/ui/components.js'), 'utf8'), /const imgOk = !!src && badSrc !== src;/);
  assert.doesNotMatch(css('public/css/screens/draft.css'), /\.dorder__art/);
  // 头像失败回退还保留在房间座位卡（room.js SeatCard：seatPortrait + bad 状态回退到首字）；主题包里 dorder__art 的构图用
  // background-size/position（不是 img 的 object-fit / object-position），与上游断言同一处 50% 16% 的位置一致。
  const room = readFileSync(path.join(ROOT, 'public/js/screens/room.js'), 'utf8');
  assert.match(room, /const src = seat\.isBot \? null : seatPortrait\(seat, portraits\);/);
  assert.match(room, /onError=\$\{\(event\) => recoverImageError\(event, \(\) => setBad\(src\)\)\}/);
  assert.match(readFileSync(path.join(ROOT, 'public/ui-themes/20261113/initial/css/screens/draft.css'), 'utf8'),
    /\.dorder__art \{ position: absolute;[^}]*background-size: cover; background-position: 50% 16%;/);
});
