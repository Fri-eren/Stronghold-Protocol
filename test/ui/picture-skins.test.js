import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../../public/js/data.js';
import { availableSkins, chosenSkin, hasAnySkinChoices, hasSkinChoices, ownerSkin } from '../../public/js/ui/skins.js';
import { skinsFor } from '../../shared/skins.js';
import { chessAvatarUrl, chessPortraitUrl } from '../../public/js/ui/assetUrls.js';
import { avatarUrl, portraitUrl, spineEntry, hasBackSpine } from '../../public/js/assets.js';
import { unitArt } from '../../public/js/ui/fallbackField.js';
import { ChessCard } from '../../public/js/ui/shopBar.js';
import { resolveDetail, ChessDetail } from '../../public/js/ui/detailPanel.js';
import { OperatorImage, UnitThumb } from '../../public/js/ui/gameComponents.js';
import { OpCard } from '../../public/js/screens/settle.js';
import { LineupThumb } from '../../public/js/screens/result.js';
import { CHAR, BODY, manifest, chess } from '../helpers/pictureSkins.js';

data.setContent({ id: 'b'.repeat(64), values: { assets: manifest, chess: { [chess.chessId]: chess } } });
after(() => data.setContent(null));
const players = [{ playerId: 'one', skins: { [CHAR]: 'picture', [BODY]: 'picture' } },
  { playerId: 'two', skins: { [CHAR]: 'avatar' } }, { playerId: 'clear' }];
const options = { myId: 'one', players, localSkins: { [CHAR]: 'portrait' } };
const selected = (ownerId, extra = {}) => ({ skin: ownerSkin(CHAR, { ...options, ownerId, ...extra }) });

test('the picker offers the catalogue outfits, ignores manifest-only rows and retains the stored catalogue choice', () => {
  // 本分支的时装目录是代码模块 shared/skin-catalogue.js（generated, no URLs），manifest 只说明哪套文件已安装；
  // 上游 0.3.3 的 picker 直接从 manifest 的 skins 出行，本分支的 availableSkins 以目录为准（docs/SKINS.md 头、
  // public/js/ui/skins.js 头注释），manifest 里多出来的键不成为可选项。
  const OP = 'char_498_inside';
  const catalogue = skinsFor(OP);
  const kitchen = catalogue.find((s) => s.id === 'char_498_inside_kitchen_2');
  const summer = catalogue.find((s) => s.id === 'char_498_inside_summer_22');
  assert.ok(kitchen && summer, 'the catalogue holds 隐现\'s two outfits');
  const installed = { chars: { [OP]: { avatar: '/base-a.png', portrait: '/base-p.png', skins: {
    [kitchen.officialId]: { name: kitchen.name, avatar: '/skin-a.png', portrait: '/skin-p.png' },
    empty: { name: 'Metadata' },
  } } } };
  data.setContent({ id: 'z'.repeat(64), values: { assets: installed } });
  try {
    const rows = availableSkins(OP);
    assert.deepEqual(rows.map((r) => r.id), catalogue.map((s) => s.id), 'one row per catalogue outfit of the operator');
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    assert.equal(by[kitchen.id].installed, true, 'the manifest key (official id) says this outfit is installed');
    assert.equal(by[summer.id].installed, false, 'no files for it: listed, not selectable');
    assert.deepEqual(Object.keys(by[kitchen.id]).sort(), ['group', 'id', 'installed', 'name'], 'rows carry no URLs (shared/skin-catalogue.js)');
    assert.ok(!rows.some((r) => r.id === 'empty'), 'a manifest-only metadata row is not offered');
    assert.deepEqual(availableSkins(CHAR), [], 'char_x_picture is not in the catalogue, so the manifest gives it no rows');
    assert.equal(chosenSkin(OP, { [OP]: kitchen.id }), kitchen.id);
    assert.equal(chosenSkin(OP, { [OP]: 'empty' }), null);
    assert.equal(hasAnySkinChoices(), true);
    assert.equal(hasSkinChoices(OP), true);
  } finally {
    data.setContent({ id: 'b'.repeat(64), values: { assets: manifest, chess: { [chess.chessId]: chess } } });
  }
});

test('two owners, spectator, otherSkins and public clears never use the viewer choice', () => {
  assert.equal(chessPortraitUrl(manifest, chess, selected('one')), '/skin-p.png');
  assert.equal(chessPortraitUrl(manifest, chess, selected('two')), '/base-p.png');
  assert.equal(chessAvatarUrl(manifest, chess, selected('two')), '/skin-a.png');
  assert.equal(selected('one', { myId: 'spectator' }).skin, 'picture');
  assert.equal(selected('two', { otherSkins: false }).skin, null);
  assert.equal(selected('one', { otherSkins: false }).skin, 'picture');
  assert.equal(selected('clear', { skin: 'picture' }).skin, null, 'clear beats stale unit metadata');
  assert.equal(selected('unknown').skin, null);
  assert.equal(selected('unknown', { skin: 'picture' }).skin, 'picture');
  assert.equal(selected(undefined).skin, 'portrait', 'local picker');
  assert.equal(selected(null).skin, null, 'unowned catalogue');
});

test('normal / elite image layers fall back independently; removed or foreign skins use default pictures', () => {
  for (const [skin, a, p] of [['picture', '/skin-a.png', '/skin-p.png'], ['avatar', '/skin-a.png', '/base-p.png'],
    ['portrait', '/base-a.png', '/skin-p.png'], ['illustration', '/base-a.png', '/skin-i.png'],
    ['gone', '/base-a.png', '/base-p.png'], ['elite', '/base-a.png', '/base-p.png']]) {
    assert.equal(chessAvatarUrl(manifest, chess, { skin }), a);
    assert.equal(chessPortraitUrl(manifest, chess, { skin }), p);
  }
  // 本分支 assets.js 的图片助手按目录 id / 官方 id 找皮肤（shared/skins.js manifestSkinKey）；fixture 的 'picture' 等键
  // 不是目录 id，所以 avatarUrl 退回干员自己的头像；portraitUrl 没有皮肤层（竖版立绘走 assetUrls.js 的 skinPortraitUrl）
  for (const skin of ['picture', 'avatar', 'portrait', 'illustration', 'elite', 'gone']) {
    assert.equal(avatarUrl(manifest, CHAR, { skin }), '/base-a.png');
    assert.equal(portraitUrl(manifest, CHAR, { skin }), '/base-p.png');
  }
  // 目录 id 才让 assets.js 的 avatarUrl 换肤（data/assets.json 用官方 id 作键）
  const real = { chars: { char_498_inside: {
    avatar: '/op-a.png', portrait: '/op-p.png',
    skins: { 'char_498_inside@kitchen#2': { avatar: '/skin-a.png', portrait: '/skin-p.png' } },
  } } };
  assert.equal(avatarUrl(real, 'char_498_inside', { skin: 'char_498_inside_kitchen_2' }), '/skin-a.png');
  assert.equal(avatarUrl(real, 'char_498_inside', { skin: 'char_498_inside@kitchen#2' }), '/skin-a.png');
  assert.equal(portraitUrl(real, 'char_498_inside', { skin: 'char_498_inside_kitchen_2' }), '/op-p.png', 'portraitUrl keeps the operator\'s own picture');
  const elite = { ...chess, isGolden: true, assets: { avatar: `${CHAR}_2`, portrait: `${CHAR}_2` } };
  assert.equal(chessAvatarUrl(manifest, elite, { skin: 'elite' }), '/skin-a2.png');
  assert.equal(chessPortraitUrl(manifest, elite, { skin: 'elite' }), '/skin-p2.png');
  assert.equal(chessPortraitUrl(manifest, elite, { skin: 'avatar' }), '/base-p2.png');
  assert.equal(chessAvatarUrl(manifest, elite, { skin: 'portrait' }), '/base-a2.png');
  assert.equal(chessAvatarUrl({ chars: {} }, chess, { skin: 'picture' }), null);
  assert.equal(chessPortraitUrl(manifest, { charId: BODY }, { skin: 'portrait' }), '/backup-p.png');
});

test('picture-only outfits keep default Front / Back; model outfits retain their own pair', () => {
  // 不是目录 id 的 manifest 键（插件关掉、目录不认、或 fixture 的 raw 键）→ 干员默认模型，前后一致
  for (const skin of ['picture', 'avatar', 'portrait', 'illustration', 'elite', 'incomplete', 'gone']) {
    for (const back of [false, true]) assert.deepEqual(spineEntry(manifest, CHAR, { skin, back }), spineEntry(manifest, CHAR, { back }));
    assert.equal(hasBackSpine(manifest, CHAR, skin), true);
  }
  // 目录 id 才被 spineEntry / hasBackSpine 认（manifestSkinKey）：模型套保留自己的 Front / Back
  const model = (name) => ({ skel: `/${name}.skel`, atlas: `/${name}.atlas`, textures: [`/${name}.png`], anims: { idle: 'Idle' } });
  const real = { chars: { char_498_inside: {
    spine: { front: model('base-front'), back: model('base-back') },
    skins: {
      'char_498_inside@kitchen#2': { spine: { front: model('skin-front'), back: model('skin-back') } },
      'char_498_inside@summer#22': { avatar: '/skin-a.png' },
    },
  } } };
  assert.equal(spineEntry(real, 'char_498_inside', { skin: 'char_498_inside_kitchen_2' }).skel, '/skin-front.skel');
  assert.equal(spineEntry(real, 'char_498_inside', { skin: 'char_498_inside_kitchen_2', back: true }).skel, '/skin-back.skel');
  for (const back of [false, true]) {
    assert.equal(spineEntry(real, 'char_498_inside', { skin: 'char_498_inside_summer_22', back }).skel,
      spineEntry(real, 'char_498_inside', { back }).skel, 'a picture-only outfit keeps the operator\'s default model');
  }
  assert.equal(hasBackSpine(real, 'char_498_inside', 'char_498_inside_kitchen_2'), true);
  assert.equal(hasBackSpine(real, 'char_498_inside', 'char_498_inside_summer_22'), true, 'picture-only: the operator\'s Back');
});

test('fallback battle pictures resolve the stand-in / DIY body and owner, including toggles', () => {
  const standIn = { ownerId: 'one', avatar: BODY, spine: BODY, standInFor: CHAR, skin: 'gone' };
  assert.equal(unitArt(manifest, standIn, options), '/backup-skin.png');
  const diy = { ownerId: 'two', avatar: CHAR, spine: CHAR, diy: { charId: CHAR }, skin: 'gone' };
  assert.equal(unitArt(manifest, diy, options), '/skin-a.png');
  assert.equal(unitArt(manifest, diy, { ...options, otherSkins: false }), '/base-a.png');
  assert.equal(unitArt(manifest, diy, options), '/skin-a.png');
});

function* walk(v) {
  if (Array.isArray(v)) { for (const n of v) yield* walk(n); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  yield* walk(v.props?.children);
}
const imageOf = (v) => [...walk(v)].find((n) => n.type === OperatorImage);

test('shop, details, thumbnails and both result layouts carry the owning seat into picture resolution', () => {
  const card = ChessCard({ slot: { id: chess.chessId, price: 1 }, idx: 0, priv: { playerId: 'two' } });
  assert.equal(imageOf(card).props.ownerId, 'two');
  const detail = resolveDetail({ kind: 'unit', unit: { defId: chess.chessId, ownerId: 'two', skin: 'picture' } }, new Map());
  assert.equal(detail.ownerId, 'two');
  assert.equal(detail.skin, 'picture');
  assert.equal(imageOf(ChessDetail({ ...detail, bonds: [] })).props.ownerId, 'two');
  const member = resolveDetail({ kind: 'chess', id: chess.chessId, owner: 'two' }, new Map(), { priv: { playerId: 'one' } });
  assert.equal(member.ownerId, 'two');
  assert.equal(imageOf(UnitThumb({ id: chess.chessId, ownerId: 'two' })).props.ownerId, 'two');
  const u = { id: chess.chessId, kind: 'chess', skin: 'picture' }, gd = { m: manifest, chess: () => chess };
  // 本分支的结算阵容卡（screens/settle.js OpCard）还没有接入 OperatorImage/ownerId：unitView 不产出 art/avatar，
  // 卡上只画 Img；docs/SKINS.md 说结算行也跟随外观，源码与文档不一致（已作为源码问题上报）。
  assert.equal(imageOf(OpCard({ u, gd, i: 0, ownerId: 'two' })), undefined, 'the settlement lineup card resolves no operator picture yet');
  // 同盟战报的阵容行（screens/result.js LineupThumb → UnitThumb → OperatorImage）仍把席位带进图片解析
  const row = LineupThumb({ u, gd, ownerId: 'two' });
  assert.equal(imageOf(UnitThumb(row.props)).props.ownerId, 'two');
});
