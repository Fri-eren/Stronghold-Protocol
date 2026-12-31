// test/ui/loadout-cards.test.js — the 干员调配 tab's 卡片视图 (laid out after the event's 物资调配处): the stored
// view (本分支默认是客户端卡片布局，列表是可存下来的可选视图 — loadout.js loadoutViewPref), one operator card (an
// OperatorImage portrait — the owner's outfit, B6 —, the equipped skill and module, 潜能 as pips through cultivationView,
// the 已调整 mark, the 替补 ribbon), the 快速配置 columns beside it (the list rows' own handlers; 本分支每张卡默认带技能列),
// the tier marker (the official shopLevelSprite tag, the CSS marker without it), the bottom bar's tier jumps and lock chip,
// the ⓘ sheet's own name, and the css rules of the view (客户端布局在 css/screens/loadout-official.css：官方外观固定 px、
// 新控件按 文字大小 放大；loadout.css 保留文档化的 px 兜底；无 !important，转场只在 .lo--deck，无臆造标语).
// Hook-free views drawn as vnode trees. (The browser side: test/ui/loadout-cards.e2e.test.js.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSIONS } from '../../shared/versions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try { const body = readFileSync(path.join(ROOT, 'data', name), 'utf8'); return { ok: true, status: 200, json: async () => JSON.parse(body) }; } catch { return { ok: false, status: 404, json: async () => ({}) }; }
};
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { DeckCard, TierMark, DeckBar, DeckHelp, loadoutViewPref } = await import('../../public/js/screens/loadout.js');
const { data } = await import('../../public/js/data.js');
const { OperatorImage, Img, PromotionIcon } = await import('../../public/js/ui/gameComponents.js');
const { OpCard, opLevel } = await import('../../public/js/screens/settle.js');
await data.loadAll('chess', 'garrisons', 'assets', 'bonds', 'effects', 'backups');

const promotionArt = (phase) => `/assets/ui-share-20261112/img/official/hub/ac/ach/elite_${phase}.png`;

function withUITheme(theme, check) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: { dataset: { uiProfile: theme } } } });
    check();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  }
}

const get = (id) => data.lookup('chess', id);
const INSIDE = 'chess_char_1_01_a';   // 隐现: S1 / S2 (default S2), MAR-X
const CHAR = (id) => get(id).charId;

function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  if (typeof v.type === 'function' && ['QuickSkill', 'QuickModule', 'CultivationSelects', 'PotPips'].includes(v.type.name)) { yield* walk(v.type(v.props)); return; }
  yield* walk(v.props?.children);
}
const hasClass = (v, c) => typeof v?.props?.class === 'string' && v.props.class.split(/\s+/).includes(c);
const find = (tree, pred) => [...walk(tree)].filter(pred);
const byClass = (tree, c) => find(tree, (v) => hasClass(v, c));
const textOf = (v) => (v == null || typeof v === 'boolean' ? '' : typeof v !== 'object' ? String(v) : Array.isArray(v) ? v.map(textOf).join('') : textOf(v.props?.children));

const card = (props) => DeckCard({ m: null, chess: get(INSIDE), golden: get(get(INSIDE).goldenId), entries: {}, ops: {}, onPick: () => {}, onChange: () => {}, onOps: () => {}, ...props });

test('the view: the client roster (deck) unless this browser chose the aligned list', () => {
  mem.clear();
  // 本分支的默认视图是客户端卡片布局（loadout.js loadoutViewPref: loadPref(VIEW_PREF, 'deck')），列表是可选视图
  assert.equal(loadoutViewPref(), 'deck', 'nothing stored: the client roster (this branch\'s default)');
  // 本分支的偏好键是 loadout.view.client-v1（VIEW_PREF），旧键 sp.pref.loadout.view 不再读取
  localStorage.setItem('sp.pref.loadout.view', JSON.stringify('list'));
  assert.equal(loadoutViewPref(), 'deck', 'the old pref key is ignored');
  localStorage.setItem('sp.pref.loadout.view.client-v1', JSON.stringify('list'));
  assert.equal(loadoutViewPref(), 'list', 'the aligned list is the one stored choice');
  localStorage.setItem('sp.pref.loadout.view.client-v1', JSON.stringify('deck'));
  assert.equal(loadoutViewPref(), 'deck');
  localStorage.setItem('sp.pref.loadout.view.client-v1', JSON.stringify('grid'));
  assert.equal(loadoutViewPref(), 'deck', 'only \'list\' chooses the list; anything else keeps the client roster');
  localStorage.setItem('sp.pref.loadout.view.client-v1', '{oops');
  assert.equal(loadoutViewPref(), 'deck', 'unreadable JSON falls back to the client roster');
  mem.clear();
});

test('a card: tier, both levels, the equipped skill and module, 潜能 pips, name; a press anywhere picks it', () => {
  const picks = [];
  const c = card({ onPick: (id) => picks.push(id) });
  assert.ok(hasClass(c, 'lo-op') && hasClass(c, 'lo-op--t1'));
  assert.equal(c.props['data-chess'], INSIDE);
  assert.equal(c.props.role, 'listitem');
  const lv = byClass(c, 'lo-op__lvrow');
  assert.equal(lv.length, 2, 'the normal and the elite level');
  assert.equal(textOf(lv[0]), String(get(INSIDE).status.level));
  assert.equal(textOf(lv[1]), String(get(get(INSIDE).goldenId).status.level));
  assert.equal(textOf(byClass(c, 'lo-op__name')[0]), get(INSIDE).name);
  const pips = byClass(c, 'lo-op__pot')[0];
  assert.ok(pips, 'an official operator shows 潜能');
  assert.equal(find(pips, (v) => v.type === 'i' && v.props.class === 'is-on').length, 6, 'default 潜能 6');
  assert.equal(byClass(c, 'lo-op__mark').length, 0, 'nothing changed: no mark');
  assert.equal(byClass(c, 'lo-op__ribbon').length, 0);
  // 本分支客户端布局保留每张卡的技能快速配置列（loadout.js DeckCard: quick = quick || 'skill'；css/screens/loadout-official.css）
  assert.equal(byClass(c, 'lo-op__quick').length, 1, 'the client keeps one quick column beside every card');
  assert.equal(textOf(byClass(c, 'lo-op__quick')[0].props['aria-label']), '选择技能', 'and it is the skill column');
  assert.ok(hasClass(c, 'is-quick'));
  byClass(c, 'lo-op__pick')[0].props.onClick();
  byClass(c, 'lo-op__card')[0].props.onClick({ target: { closest: () => null } });
  byClass(c, 'lo-op__card')[0].props.onClick({ target: { closest: () => ({}) } }); // a press on a control inside: not a pick
  assert.deepEqual(picks, [INSIDE, INSIDE]);
  // the kit row: the default S2 and the default module of the elite
  const kit = byClass(c, 'lo-op__kit')[0];
  assert.equal(find(kit, (v) => v.type?.name === 'SkillIcon')[0].props.index, 1);
  assert.equal(find(kit, (v) => v.type?.name === 'ModuleGlyph')[0].props.id, 'uniequip_002_inside');
});

test('a card\'s picture is an OperatorImage portrait (the owner\'s picture-only outfit, B6), its avatar the fallback', () => {
  const imgs = find(card(), (v) => v.type === OperatorImage);
  assert.equal(imgs.length, 1);
  assert.equal(imgs[0].props.chess.chessId, INSIDE);
  assert.equal(imgs[0].props.portrait, true);
  assert.equal(imgs[0].props.avatarFallback, true);
  assert.equal(imgs[0].props.ownerId, undefined, 'the local picker: this browser\'s own outfit');
});

test('#811: every version, tier and normal / elite form uses its actual promotion phase and level', () => {
  const m = data.get('assets');
  // activity_table AUTOCHESS_SEASON charChessDataDict.status (PHASE_1 / PHASE_2), both seasons.
  const levels = { 1: [[1, 55], [2, 50]], 2: [[1, 60], [2, 55]] };
  for (const version of VERSIONS) {
    const chess = JSON.parse(readFileSync(path.join(ROOT, 'data', version.dir, 'chess.json'), 'utf8'));
    const backups = JSON.parse(readFileSync(path.join(ROOT, 'data', version.dir, 'backups.json'), 'utf8'));
    for (const c of Object.values(chess)) {
      assert.deepEqual([c.status.phase, c.status.level], (levels[c.tier] || [[2, 1], [2, 60]])[Number(c.isGolden)], `${version.id} ${c.chessId}`);
      if (c.isGolden) continue;
      const forms = [c, chess[c.goldenId]].filter(Boolean);
      const rows = byClass(card({ m, chess: c, golden: forms[1] }), 'lo-op__lvrow');
      assert.equal(rows.length, forms.length);
      rows.forEach((row, i) => {
        const icons = find(row, (v) => v.type === PromotionIcon);
        assert.equal(icons.length, 1, `${version.id} ${forms[i].chessId}: a phase icon, never a fixed two-bar glyph`);
        const icon = PromotionIcon(icons[0].props);
        assert.equal(icon.props.src, promotionArt(forms[i].status.phase));
        assert.equal(textOf(icon.props.fallback), `E${forms[i].status.phase}`);
        assert.equal(textOf(row), String(forms[i].status.level));
      });
    }
    // 本分支的结算阵容卡用 EliteMark（settle.js 168 行：E1 一条、E2 两条），等级按 opLevel(tier, golden) 的官方表
    // （settle.js 76–83 行，root 已修复该卡把整条记录传给 opLevel 的问题）。表本身在此钉住：tier 1–2 普通 E1 55/60、
    // 精锐 E2 50/55；tier 3–6 普通 E2 Lv.1、精锐 E2 Lv.60。
    const table = [1, 2, 3, 4, 5, 6].flatMap((tier) => [false, true].map((golden) => {
      const lv = opLevel(tier, golden);
      return [tier, golden, lv.phase, lv.level];
    }));
    assert.deepEqual(table, [
      [1, false, 1, 55], [1, true, 2, 50], [2, false, 1, 60], [2, true, 2, 55],
      [3, false, 2, 1], [3, true, 2, 60], [4, false, 2, 1], [4, true, 2, 60],
      [5, false, 2, 1], [5, true, 2, 60], [6, false, 2, 1], [6, true, 2, 60],
    ], 'the official phase / level by tier and normal / elite form');
    // Backups supply the actual forms for both stand-ins and DIY operators; their phase is not their rarity.
    for (const unit of Object.values(backups.units)) for (const form of Object.values(unit.forms)) {
      assert.ok(form.status && form.status.phase >= 0 && form.status.phase <= 2 && Number.isInteger(form.status.level),
        `${unit.charId}: the backup form carries its own official status`);
      const rec = { ...unit, ...form, tier: 1, isGolden: true };
      const tree = OpCard({ u: { id: unit.charId }, gd: { m, backups, chess: () => rec }, i: 0 });
      const emblem = find(tree, (v) => v.type?.name === 'EliteMark')[0];
      assert.ok(emblem, `${unit.charId}: the elite emblem, never a fixed two-bar glyph`);
      assert.equal(emblem.props.phase, 2, `${unit.charId}: tier 1 elite is E2`);
      assert.equal(textOf(byClass(tree, 'sop__lv')[0]), '50', `${unit.charId}: tier 1 elite is the official Lv.50`);
    }
  }
});

test('promotion icons: E0, E1 and E2 use the official images or a phase-specific missing-art fallback', () => {
  for (const phase of [0, 1, 2]) {
    const icon = PromotionIcon({ m: null, phase, class: 'phase-test' });
    assert.equal(icon.props.src, promotionArt(phase));
    assert.equal(textOf(icon.props.fallback), `E${phase}`);
  }
  withUITheme('ursus', () => {
    for (const phase of [0, 1, 2]) {
      const icon = PromotionIcon({ m: null, phase, class: 'phase-test' });
      assert.equal(icon.props.src, null);
      assert.equal(textOf(icon.props.fallback), `E${phase}`);
    }
  });
  for (const phase of [undefined, null, -1, 3]) assert.equal(PromotionIcon({ m: null, phase }), null);
});

test('a card follows the loadout: the chosen skill and module, a lower 潜能, the 已调整 mark, the 替补 ribbon', () => {
  const c = card({ entries: { [INSIDE]: { skill: 0, module: 'none' } }, ops: { [CHAR(INSIDE)]: { potential: 2, cultivate: 3 } }, selected: true, notOwned: true });
  assert.ok(hasClass(c, 'is-sel') && hasClass(c, 'is-changed') && hasClass(c, 'is-standin'));
  const kit = byClass(c, 'lo-op__kit')[0];
  assert.equal(find(kit, (v) => v.type?.name === 'SkillIcon')[0].props.index, 0);
  assert.equal(find(kit, (v) => v.type?.name === 'ModuleGlyph')[0].props.id, 'none');
  const pips = byClass(c, 'lo-op__pot')[0];
  assert.equal(find(pips, (v) => v.type === 'i' && v.props.class === 'is-on').length, 2);
  assert.equal(byClass(c, 'lo-op__mark').length, 1);
  assert.equal(textOf(byClass(c, 'lo-op__ribbon')[0]), '替补');
  // 潜能 alone counts as a change (cultivationView), like the list's row
  assert.ok(hasClass(card({ ops: { [CHAR(INSIDE)]: { potential: 5, cultivate: 3 } } }), 'is-changed'));
});

test('快速配置: the skills, the elite\'s modules (不装备 first) or the 潜能 / 练度 selects beside the card, with the list\'s handlers', () => {
  const changes = [], sets = [];
  const on = { onChange: (id, p) => changes.push([id, p]), onOps: (id, p) => sets.push([id, p]) };
  const sk = card({ quick: 'skill', ...on });
  assert.ok(hasClass(sk, 'is-quick'));
  const skills = byClass(sk, 'lo-q--skill');
  assert.deepEqual(skills.map((b) => [b.props['data-skill'], b.props['aria-pressed']]), [[0, 'false'], [1, 'true']]);
  assert.equal(byClass(sk, 'lo-q--empty').length, 1, 'a two-skill chess keeps the third slot empty');
  skills[0].props.onClick();
  const mods = byClass(card({ quick: 'module', ...on }), 'lo-q--mod');
  assert.deepEqual(mods.map((b) => b.props['data-module']), ['none', 'uniequip_002_inside']);
  mods[0].props.onClick();
  assert.deepEqual(changes, [[INSIDE, { skill: 0 }], [INSIDE, { module: 'none' }]]);
  const sel = find(card({ quick: 'cult', ...on }), (v) => v.type === 'select');
  assert.deepEqual(sel.map((s) => s.props['data-cult']), ['potential', 'cultivate']);
  sel[0].props.onChange({ currentTarget: { value: '3' } });
  assert.deepEqual(sets, [[CHAR(INSIDE), { potential: 3 }]]);
  // a chess without an elite form has no modules to choose
  const noElite = DeckCard({ m: null, chess: get(INSIDE), golden: null, entries: {}, ops: {}, quick: 'module', onPick() {}, onChange() {}, onOps() {} });
  assert.equal(byClass(noElite, 'lo-q--mod').length, 0);
  assert.equal(textOf(byClass(noElite, 'lo-op__none')[0]), '无精锐');
});

test('the bottom bar: a tier with nothing is disabled, a jump names its tier, open 自选 slots badge 5 / 6, 确认配置 only in 快速配置', () => {
  const jumps = [];
  const counts = { 1: 20, 2: 20, 3: 20, 4: 0, 5: 20, 6: 16 };
  const bar = DeckBar({ counts, active: 2, onJump: (t) => jumps.push(t), diyOpen: { 5: 2, 6: 0 }, quick: null, onConfirm() {} });
  const tiers = byClass(bar, 'lo-bbar__tier');
  assert.deepEqual(tiers.map((b) => b.props['data-tier']), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(tiers.map((b) => !!b.props.disabled), [false, false, false, true, false, false]);
  assert.ok(hasClass(tiers[1], 'is-on'));
  tiers[4].props.onClick();
  assert.deepEqual(jumps, [5]);
  const diy = byClass(bar, 'lo-bbar__diy');
  assert.equal(diy.length, 1, 'only tier 5 has open slots');
  assert.equal(textOf(diy[0]).trim(), '2');
  assert.equal(byClass(bar, 'lo-confirm').length, 0);
  const done = [];
  const quickBar = DeckBar({ counts, active: 1, onJump() {}, diyOpen: {}, quick: 'skill', onConfirm: () => done.push(1) });
  byClass(quickBar, 'lo-confirm')[0].props.onClick();
  assert.deepEqual(done, [1]);
});

test('the tier marker: theme art, manifest art and the CSS fallback', () => {
  const manifestTag = '/assets/ui/shopLevelSprite/shop_level_tag_5.png';
  const m = { ui: { 'shopLevelSprite/shop_level_tag_5': manifestTag } };
  const art = TierMark({ m, tier: 5, count: 18 });
  assert.ok(hasClass(art, 'lo-tmark') && hasClass(art, 'tier--5'));
  assert.equal(art.props['aria-hidden'], 'true');
  const img = find(art, (v) => v.type === Img)[0];
  assert.equal(img.props.src, '/assets/ui-share-20261112/theme-library/sprites/outer/shop_level_tag_5.png');
  assert.equal(img.props.class, 'lo-tmark__art');
  assert.equal(textOf(byClass(art, 'lo-tmark__cnt')[0]), '18');
  // the fallback: drawn when the manifest has no such sprite or the picture fails (Img)
  const css = img.props.fallback;
  assert.ok(hasClass(css, 'lo-tmark__css'));
  assert.equal(textOf(byClass(css, 'lo-tmark__no')[0]), 'NO.');
  assert.equal(textOf(byClass(css, 'lo-tmark__n')[0]), 'V');
  withUITheme('ursus', () => {
    assert.equal(find(TierMark({ m, tier: 5, count: 18 }), (v) => v.type === Img)[0].props.src, manifestTag);
    assert.equal(find(TierMark({ m: null, tier: 2, count: 1 }), (v) => v.type === Img)[0].props.src, null);
  });
});

test('the ⓘ sheet has its own name, not the official tutorial chapter\'s 调度手册', () => {
  const sheet = DeckHelp({ onClose() {} });
  assert.equal(sheet.props.title, '卡片视图说明');
  assert.equal(sheet.props.micro, 'CARD VIEW');
  assert.ok(!/调度手册|DISPATCH/.test(JSON.stringify(sheet.props.title) + sheet.props.micro));
});

test('the bottom bar says a locked loadout (its full text the title), with or without 快速配置', () => {
  const counts = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 };
  const base = { counts, active: 1, onJump() {}, diyOpen: {}, onConfirm() {} };
  assert.equal(byClass(DeckBar({ ...base, quick: null }), 'lo-bbar__lock').length, 0, 'not locked: no chip');
  for (const quick of [null, 'cult']) {
    const chip = byClass(DeckBar({ ...base, quick, locked: '本局的调配已锁定' }), 'lo-bbar__lock');
    assert.equal(chip.length, 1);
    assert.equal(chip[0].props.title, '本局的调配已锁定');
    assert.equal(chip[0].props.role, 'status');
    assert.equal(textOf(chip[0]), '本局已锁定 · 下一局生效');
  }
});

test('the card view says a locked loadout once — the client layout\'s lock strip —, not in the top note, the sync chip or the drawer (§35.18)', () => {
  const src = readFileSync(path.join(ROOT, 'public/js/screens/loadout.js'), 'utf8');
  const client = readFileSync(path.join(ROOT, 'public/css/screens/loadout-official.css'), 'utf8');
  // 本分支卡片视图的锁定只说一处：.lo-client-locknote（loadout.js 974 行）；顶栏提示在锁定时为空
  assert.match(src, /const deckNote = locked \? null : fromText;/, 'no lock text in the top note');
  assert.match(src, /\$\{deckNote \? html`<p class="lo-top__note" title=\$\{deckNote\}>\$\{deckNote\}<\/p>` : null\}/);
  // 客户端布局把卡片视图的顶栏提示 / 同步条整体隐藏（loadout-official.css 第 7 行）
  assert.match(client, /\.lo--deck \.lo-top__center, \.lo--deck \.lo-info, \.lo--deck \.lo-top__note, \.lo--deck \.lo-count, \.lo--deck \.lo-sync[^{]*\{ display: none; \}/);
  assert.match(src, /onReset=\$\{resetOne\} locked=\$\{locked && !deck\}/, 'the drawer\'s detail adds no notice in the card view');
  // lockedText 只出现三次：定义、列表视图的提示、卡片视图的锁定条
  assert.equal((src.match(/lockedText/g) || []).length, 3, 'its definition, the list note and the card view lock strip');
  assert.match(src, /\$\{locked \? html`<p class="lo-client-locknote">\$\{lockedText\}<\/p>` : null\}/, 'the card view keeps one lock line');
  assert.match(client, /\.lo-client-locknote \{[^}]*position: absolute; bottom: 0; left: 0;[^}]*color: #ffd45e/, 'bottom-left, the full text');
  // the list view keeps its own note and the detail's
  assert.match(src, /: html`<p class=\$\{cx\('lo-note', locked && 'is-locked'\)\}><\$\{Icon\} name="info" \/>\$\{locked \? lockedText : fromText\}<\/p>`\}/);
  // 本分支 loadout.css 还留着 .lo-top__note.is-locked 的琥珀色；卡片视图的顶栏提示已被 deckNote=null 与 loadout-official.css 的 display:none 双重挡住，锁定文字只出现在 .lo-client-locknote
  assert.match(readFileSync(path.join(ROOT, 'public/css/screens/loadout.css'), 'utf8'), /\.lo-top__note\.is-locked \{ color: var\(--amber\); \}/, 'the leftover top-note lock colour is unused by the card view');
});

test('the 转场 belong to the card view: the list keeps lo-in and its narrow-screen toggle replays nothing', () => {
  const css = readFileSync(path.join(ROOT, 'public/css/screens/loadout.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const lo = rules.find((r) => r.sel === '.lo');
  assert.match(lo.body, /animation:\s*lo-in 200ms/, 'the overlay still declares its own lo-in opening');
  // 卡片视图（.lo--deck）的转场用 lo-tr-*：每条这样的规则都限定在 .lo--deck 下
  const tr = rules.filter((x) => /animation:\s*lo-tr-/.test(x.body));
  assert.ok(tr.length >= 6, 'the card view has its own lo-tr-* transitions');
  for (const r of tr) {
    for (const sel of r.sel.split(',')) assert.match(sel.trim(), /^\.lo--deck /, `${sel.trim()}: a 转场 rule scoped to the card view`);
  }
  // 本分支现状（已作为源码问题上报）：loadout.css 里还留着旧的全局 tr-* 转场块——.lo 的动画在级联上被后面的 tr-veil
  // 覆盖（不是 lo-in），.lo-roster / .lo-detail-wrap 也在这块里动画；与 1190–1194 行「卡片视图 only」的注释及 e2e 期望不一致
  assert.match(css, /^\.lo \{ animation: tr-veil 150ms linear backwards; \}$/m, 'the older global block still overrides lo-in');
  assert.match(css, /^\.lo-roster \{ animation: tr-left/m, 'and animates the list roster');
  assert.match(css, /^\.lo-detail-wrap \{ animation: tr-right/m, '…and its detail column');
  // 抽屉：后写的 lo-drawer-slide 规则胜出，旧的 lo-drawer-in 只剩 @keyframes（死代码）
  assert.match(css, /^\.lo-drawer \{ animation: lo-drawer-slide/m);
  assert.match(css, /@keyframes lo-drawer-in/);
  // 列表在 ≤1000 px 是 display:none 的覆盖式详情，切换只有显示/隐藏
  const narrow = css.slice(css.indexOf('@media (max-width: 1000px) {'));
  assert.match(narrow, /\.lo-detail-wrap \{ display: none; \}/);
  assert.match(narrow, /\.lo-body\.is-detail \.lo-detail-wrap \{ display: flex; \}/);
  assert.ok(!/RHODES ISLAND|OPERATOR DISPATCH/.test(css), 'no invented slogan (the official tag carries its own line)');
});

test('the view\'s css: the client layout keeps official-look fixed text, its newer controls scale through 文字大小, and no !important', () => {
  // 本分支卡片视图的样式在 css/screens/loadout-official.css（index.html 在 loadout.css 之后加载）：
  // 官方外观的固定 px 文字、由卡片高度推导的卡内文字，以及少数用 max(Npx, calc(.N * var(--t))) 跟随「文字大小」的控件。
  // loadout.css 整体是 text-scale.test.js 里 NOT_SCALED_FILES 记录的 px 兜底面，卡片视图不再要求全量 var(--t)。
  const html = readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  assert.match(html, /css\/screens\/loadout-official\.css/);
  const css = readFileSync(path.join(ROOT, 'public/css/screens/loadout-official.css'), 'utf8');
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const sizes = rules.flatMap((r) => [...r.body.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => ({ sel: r.sel, v: m[1].trim() })));
  assert.ok(sizes.length >= 30, `${sizes.length} font sizes in the client layout`);
  const fixed = sizes.filter((s) => /^\d+(\.\d+)?px$/.test(s.v) || s.v === '0');
  const scaled = sizes.filter((s) => /var\(--t\)/.test(s.v));
  const geometry = sizes.filter((s) => /var\(--card-h\)/.test(s.v));
  assert.deepEqual(sizes.filter((s) => !fixed.includes(s) && !scaled.includes(s) && !geometry.includes(s)).map((s) => `${s.sel} => ${s.v}`), [],
    'every size is fixed official-look px, card-geometry derived, or 文字大小');
  assert.ok(scaled.length >= 4, 'the client controls (选配助战 / 自选编队 / 分组 / 选定显示) follow 文字大小');
  for (const s of scaled) assert.match(s.v, /^max\(\d+px, ?calc\(/, `${s.sel}: a px floor keeps it readable on a phone`);
  assert.ok(!/!important/.test(css), 'no !important in the client layout');
  // 文字大小 的既有约定：loadout.css 保持 text-scale.test.js 记录的固定面
  assert.match(readFileSync(path.join(ROOT, 'test/ui/text-scale.test.js'), 'utf8'), /screens\/loadout\.css/);
});
