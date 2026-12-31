// The active turn cue's eligibility, mounting, and theme routing, plus the legacy effectChoose asset contract.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const P = await import('../../public/js/ui/turnPopup.js');
const { turnPopupDue } = await import('../../public/js/ui/choiceOverlay.js');
const { TURN_POPUP_MS: CUE_MS } = await import('../../public/js/ui/matchPlates.js');
const { ROUND_POPUP_MS, phasePopupOf } = await import('../../public/js/ui/matchPopups.js');

test('the official effectChoose sprites, all in the asset list; no drawn stand-ins; not ready without them', () => {
  const ui = JSON.parse(read('data/assets.json')).ui;
  const js = read('public/js/ui/turnPopup.js');
  const keys = js.match(/const ART = \[([^\]]+)\]/)[1].match(/'([A-Za-z_0-9/]+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual(keys.sort(), ['effectChoose/bg_circle', 'effectChoose/bottom', 'effectChoose/plus', 'effectChoose/square_1', 'effectChoose/square_2']);
  for (const k of keys) assert.ok(k in ui, k);
  for (const m of js.matchAll(/k="([^"]+)"/g)) assert.ok(keys.includes(m[1]), m[1]);
  assert.doesNotMatch(js, /<svg/, 'no drawn mark');
  assert.equal(P.turnPopupArtReady(), false, 'in Node (no Image) it never turns ready');
  assert.equal(P.TURN_POPUP_MS, 1200);
});

test('ChoiceOverlay mounts the turn cue on entry and matchPlates routes its artwork by theme', () => {
  const g = read('public/js/screens/game.js');
  const co = read('public/js/ui/choiceOverlay.js');
  const mp = read('public/js/ui/matchPlates.js');
  assert.match(g, /const myPick = sp && \(solo \|\| sp\.turnPid === myId\) && !sp\.pickOf\.has\(myId\);/);
  assert.match(co, /import \{ TurnPopup \} from '\.\/matchPlates\.js';/);
  assert.match(co, /const turnNow = turnPopupDue\(sp, \{ myId, solo, personal \}\);/);
  assert.match(co, /if \(turnNow && !turnSeen\.current\) setTurnPop\(\(k\) => k \+ 1\);/);
  assert.match(co, /<\$\{TurnPopup\} key=\$\{turnPop\} onDone=\$\{\(\) => setTurnPop\(0\)\} \/>/);
  // the 轮到你 sound: screens/game.js plays it when the shared draft's own turn begins
  assert.match(g, /const spMine = !!sp && !solo && sp\.turnPid === myId && !sp\.pickOf\.has\(myId\);/);
  assert.match(g, /useEffect\(\(\) => \{ if \(spMine\) audio\.sfx\('yourTurn'\); \}, \[spMine\]\);/);
  assert.doesNotMatch(co, /audio\.sfx\('yourTurn'\)/, 'the sound is the screen\'s, not the overlay\'s');
  assert.match(g, /<\$\{ChoiceOverlay\} pub=\$\{pub\} sp=\$\{sp\} myId=\$\{myId\} solo=\$\{solo\}/);
  // drawn by the branch\'s own pixel art (PixBot cube) — no effectChoose sprite preload / readiness gate here
  assert.match(mp, /<\$\{PixBot\} kind="cube" class="turnpop__cube" \/>/);
  assert.match(mp, /if \(getUITheme\(\) === 'ursus'\) return html`<\$\{UrsusBanner\} kind="TurnBanner"/);
  assert.match(mp, /if \(isClosureUI\(\)\) return html`<\$\{ClosureTurnPopup\}/);
  assert.match(mp, /if \(hasTerminalTheme\(\)\) return html`<\$\{InitialTurnCard\}/);
  assert.doesNotMatch(g, /preloadTurnPopupArt|turnPopupArtReady/);
  assert.doesNotMatch(co, /turnPopupArtReady|effectChoose/);
  // prefers-reduced-motion: the branch keeps the disc (it carries information) and only turns the animation off (css/screens/game.css)
  assert.match(mp, /With prefers-reduced-motion they still\n\/\/ show, without the motion\./);
  assert.match(read('public/css/screens/game.css'), /@media \(prefers-reduced-motion: reduce\) \{\n\s+\.turnpop \*, \.turnpop__disc[^\n]*animation: none !important;/);
});

test('the turn cue covers the shared own turn and Ursus solo drafts', () => {
  const draft = (turnPid, picked = false) => ({ turnPid, pickOf: new Map(picked ? [['me', 0]] : []) });
  for (const theme of ['initial', 'closure', 'ursus']) {
    const shared = { myId: 'me', solo: false, theme };
    assert.equal(turnPopupDue(draft('me'), shared), true, theme);
    assert.equal(turnPopupDue(draft('other'), shared), false, theme);
    assert.equal(turnPopupDue(draft('me', true), shared), false, theme);
    assert.equal(turnPopupDue(draft('me'), { ...shared, personal: true }), false, theme);

    const solo = { ...shared, solo: true };
    assert.equal(turnPopupDue(draft(null), solo), theme === 'ursus', theme);
    assert.equal(turnPopupDue(draft(null, true), solo), false, theme);
    assert.equal(turnPopupDue(draft(null), { ...solo, personal: true }), false, theme);
    assert.equal(turnPopupDue(null, solo), false, theme);
  }
});

test('the cue is bounded: this branch shows it at once and folds it after TURN_POPUP_MS (1.3 s + its 0.28 s leave) — no wait for the phase banner or the round plate; the 机变阶段 popup runs 1.8 s', () => {
  const mp = read('public/js/ui/matchPlates.js');
  const pop = read('public/js/ui/matchPopups.js');
  // 本分支没有上游的“排队等横幅/回合板”：turnPopupDue 为真就立即挂上（ui/choiceOverlay.js），
  // 自身 1.3 s + 0.28 s 淡出（ui/matchPopups.js useTimedLeave），整段 ≤ 3 s；机变阶段弹窗另行播放，两者可重叠。
  assert.equal(CUE_MS, 1300);
  const leave = Number(pop.match(/const LEAVE_MS = (\d+);/)[1]);
  assert.equal(leave, 280);
  assert.match(mp, /const leaving = useTimedLeave\(TURN_POPUP_MS, onDone\);/);
  assert.ok(CUE_MS + leave <= 3000, `${CUE_MS} + ${leave} ms ≤ 3 s`);
  const co = read('public/js/ui/choiceOverlay.js');
  assert.doesNotMatch(co, /TURN_CUE_WAIT_MS|TURN_CUE_PLATE_WAIT_MS/);
  assert.doesNotMatch(mp, /TURN_CUE_WAIT_MS|TURN_CUE_PLATE_WAIT_MS/);
  // the SP_DRAFT banner words stay (phases.js gives it no duration of its own); the phase popup supplies 1.8 s
  assert.match(read('public/js/ui/gameLogic/phases.js'), /case PHASE\.SP_DRAFT: return \{ title: t\('机变阶段'\), micro: 'CONTINGENCY', tone: 'gold', sub: t\('依次选择机变'\) \};/);
  assert.deepEqual(phasePopupOf('SP_DRAFT', { title: '机变阶段' }),
    { tone: 'gold', kinds: ['bot'], chev: false, duration: 1800, title: '机变阶段', sub: null, micro: '' });
  // the round plate keeps its own bound (2.3 s + the same 0.28 s leave); it does not gate the disc in this branch
  assert.equal(ROUND_POPUP_MS, 2300);
  assert.match(pop, /function WebRoundPopup\(\{ round, gain = null, left = null, onDone \}\) \{\n\s+const leaving = useTimedLeave\(ROUND_POPUP_MS, onDone\);/);
  assert.ok(ROUND_POPUP_MS + leave <= 5000, `${ROUND_POPUP_MS} + ${leave} ms ≤ 5 s`);
  // ui/turnPopup.js（本分支未接线，见报告）仍带着上游的 [ASSUMED] 说明
  assert.match(read('public/js/ui/turnPopup.js'), /\[ASSUMED\][^\n]*\n[^\n]*order plate → banner → disc and the wait's bounds/);
});

test('the stylesheet: every keyframe the disc uses is defined, no clicks caught, reduced motion stops its animation (not the disc), the project\'s rules', () => {
  const css = read('public/css/screens/game.css');
  // 本分支的样式是 css/screens/game.css 的 .turnpop（不是上游的 .sptp / game-panels.css）：圆盘 + 环 + 立方 + 底栏
  const start = css.indexOf('.turnpop {');
  const end = css.indexOf('/* the shared plate */', start);
  const block = css.slice(start, end);
  const used = new Set([...block.matchAll(/animation:\s*([^;]+);/g)].map((m) => m[1].trim().split(/\s+/)[0]));
  assert.ok(used.size >= 4, [...used].join(','));
  // mpop-wipe（底栏）定义在文件更早处，turnpop-* 在本块里；全部必须存在
  for (const n of used) assert.ok(css.includes(`@keyframes ${n} {`), n);
  assert.match(block, /\.turnpop \{[^}]*pointer-events: none;/);
  // 本分支减少动态时不隐藏圆盘（它携带信息），只关掉动画——见 game.css 的 prefers-reduced-motion 段
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n\s+\.turnpop \*, \.turnpop__disc[^\n]*animation: none !important;/);
  assert.doesNotMatch(block, /!important|:has\(|--t\s*:/);
});
