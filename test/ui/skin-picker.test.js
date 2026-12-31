// test/ui/skin-picker.test.js — the 皮肤 section of 干员调配 / 自选编队 (docs/SKINS.md, public/js/ui/skins.js +
// ui/skinPicker.js), against a COMPOSED asset manifest: the rows one operator offers, the display rules that decide
// whether the section exists at all and what art each tile draws, and the markup of the enlarged preview.
//
// The manifest here is what a browser sees after the cosmetic layers are laid: `chars[<charId>].skins[<skinKey>]`
// (docs/PLUGINS.md §9). It is put in front of the data store as a content set — the same store the app reads — so the
// picker's own lookup path (`data.get('assets')`) is the one under test, not a copy of it.
//
// 本分支的显示规则（public/js/ui/skinPicker.js SkinSection）：不是上游的全局门 hasAnySkinChoices，而是按干员的
// renderable = !!(chessId && charId && (list.length || knownArt))——目录里这名干员有时装、或 manifest 有它的立绘，就画 section。
// 可选行只来自目录 shared/skin-catalogue.js（generated, no URLs），manifest 只说明哪套已安装（docs/SKINS.md 头）；
// hasAnySkinChoices / hasSkinChoices 仍是可测的判据，但 picker 不再拿它们做门。
import { readFileSync } from 'node:fs';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { data } from '../../public/js/data.js';
import { skinsStore, setSkin, clearSkin, setSkins, availableSkins, hasAnySkinChoices, hasSkinChoices, chosenSkin, parseStoredSkins, skinHasPictures } from '../../public/js/ui/skins.js';
import { chessAvatarUrl, chessPortraitUrl } from '../../public/js/ui/assetUrls.js';
import { spineEntry } from '../../public/js/assets.js';
import * as skinPicker from '../../public/js/ui/skinPicker.js';

const OPERATOR = 'char_498_inside';
const OTHER = 'char_003_kalts';
const ILLUSTR_ONLY = 'char_4058_pepe';
const SKIN = 'char_498_inside@kitchen#2';
const SKIN2 = 'char_498_inside@winter#1';
const ART_ONLY = 'char_498_inside@art#9';

/** The picker's own source: the gate is a rule about where it is applied, and the module is hook-driven (no Node render). */
const PICKER_SRC = readFileSync(new URL('../../public/js/ui/skinPicker.js', import.meta.url), 'utf8');
const FIXTURE_ID = 'x'.repeat(64);

test('the normative picker order keeps the 0.3.1 cultivation section immediately after skins', () => {
  const docs = readFileSync(new URL('../../docs/SKINS.md', import.meta.url), 'utf8');
  assert.match(docs, /潜能与练度 immediately follows 皮肤/);
  assert.doesNotMatch(docs, /with 潜能与练度 last/);
  // both screens draw the roster's shared CultivationSection — the 自选编队 picker no longer inlines the 0.3.1 detail
  // block — so 潜能与练度 immediately follows 皮肤 in each of them
  for (const file of ['loadout', 'diy']) {
    const src = readFileSync(new URL(`../../public/js/screens/${file}.js`, import.meta.url), 'utf8');
    const skin = src.indexOf('<${SkinSection}');
    assert.ok(skin >= 0 && src.indexOf('<${CultivationSection}', skin) > skin, `${file}.js: 皮肤 then 潜能与练度`);
  }
});

/**
 * The composed manifest (see the header): one installed catalogue outfit (SKIN ≡ char_498_inside@kitchen#2), two
 * manifest-only official keys the catalogue does not know (SKIN2 / ART_ONLY), an operator with a picture and no `skins`,
 * and one the plugin gave only a 立绘. 本分支的可选行只来自目录 shared/skin-catalogue.js，这些 manifest 键用来测
 * 「已安装 / 不成为行 / 回退」三种行为。
 */
const MANIFEST = {
  chars: {
    [OPERATOR]: {
      avatar: '/a/inside.png', portrait: '/p/inside_1.png', illust: '/i/inside.png',
      spine: { front: { skel: '/s/inside/front.skel', atlas: '/s/inside/front.atlas', textures: ['/s/inside/front.png'], anims: { idle: 'Idle' } } },
      skins: {
        [SKIN]: {
          name: '厨房', group: '罗德厨房', avatar: '/a/kitchen.png', portrait: '/p/kitchen_1.png', illust: '/i/kitchen.png',
          spine: { front: { skel: '/s/kitchen/front.skel', atlas: '/s/kitchen/front.atlas', textures: ['/s/kitchen/front.png'], anims: { idle: 'Idle' } } },
        },
        // 目录外的官方 id：即使 manifest 给了模型，也不成为可选行（skinPicker 的列表来自目录），保留下来测「目录不认」的兜底
        [SKIN2]: {
          name: '严冬', group: '',
          spine: { front: { skel: '/s/winter/front.skel', atlas: '/s/winter/front.atlas', textures: ['/s/winter/front.png'], anims: { idle: 'Idle' } } },
        },
        // 目录外、只有图片的键：不成为行；仅图片的目录时装由本文件的真目录 id 用例单独覆盖
        [ART_ONLY]: { name: '只有画', group: '', avatar: '/a/art.png' },
      },
    },
    // 没有已装时装的干员：目录行仍在、只是都没装；选择器的 原始立绘 / 默认 前导磁贴照样画
    [OTHER]: { avatar: '/a/kalts.png', portrait: '/p/kalts_1.png' },
    // 只换了立绘、没有任何时装的干员：manifest 立绘（knownArt）让 section 显示，目录行未安装
    [ILLUSTR_ONLY]: { illust: '/i/pepe.png' },
  },
};

/** Swap the composed manifest for one block of assertions and put the fixture back (`data.setContent` is process-wide). */
function withManifest(assets, fn) {
  data.setContent({ id: 'y'.repeat(64), values: { assets } });
  try { fn(); } finally { data.setContent({ id: FIXTURE_ID, values: { assets: MANIFEST } }); }
}

before(() => { data.setContent({ id: FIXTURE_ID, values: { assets: MANIFEST } }); });
after(() => { data.setContent(null); setSkins({}); });

describe('皮肤 picker: what one operator offers', () => {
  test('the catalogue outfits are the rows; manifest-only keys are not', () => {
    // 本分支的时装行来自目录 shared/skin-catalogue.js（generated, no URLs）；manifest 的 chars[charId].skins 只说明哪套已安装
    const rows = availableSkins(OPERATOR);
    assert.deepEqual(rows.map((r) => r.id), ['char_498_inside_kitchen_2', 'char_498_inside_summer_22']);
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    assert.equal(by['char_498_inside_kitchen_2'].installed, true, 'the kitchen outfit is installed (official-id manifest key)');
    assert.equal(by['char_498_inside_summer_22'].installed, false, 'no files: listed, marked 未安装');
    assert.equal(by['char_498_inside_kitchen_2'].name, '甜品大奖');
    assert.deepEqual(Object.keys(by['char_498_inside_kitchen_2']).sort(), ['group', 'id', 'installed', 'name'], 'catalogue rows carry no URLs');
    for (const id of [SKIN2, ART_ONLY]) assert.ok(!rows.some((r) => r.id === id), 'manifest-only official ids are not rows');
  });

  test('an operator with no installed outfit still lists its catalogue rows (the 默认 tiles are SkinSection\'s leading tiles)', () => {
    const rows = availableSkins(OTHER);
    assert.deepEqual(rows.map((r) => r.id), ['char_003_kalts_boc_6', 'char_003_kalts_sale_14']);
    assert.ok(rows.every((r) => !r.installed), 'this fixture manifest has none of them');
    // the picker's own leading tiles: 原始立绘 (商店立绘) and 默认 (战斗模型)
    assert.ok(PICKER_SRC.includes("{ id: '', name: t('原始立绘'), note: 'ORIGINAL', art: ownPortrait }"));
    assert.ok(PICKER_SRC.includes("{ id: '', name: t('默认'), note: 'DEFAULT' }"));
  });

  test('the operator\'s own 立绘 comes from chars[charId].portrait — the picker never draws an empty tile', () => {
    // SkinSection: const ownPortrait = chessOwnPortraitUrl(m, chess, false); const e2Portrait = chessOwnPortraitUrl(m, chess, true);
    assert.ok(PICKER_SRC.includes('const ownPortrait = chessOwnPortraitUrl(m, chess, false);'));
    assert.ok(PICKER_SRC.includes('const e2Portrait = chessOwnPortraitUrl(m, chess, true);'));
    assert.ok(PICKER_SRC.includes('const knownArt = !!(m?.chars?.[charId]);'), 'manifest art makes the section renderable without a catalogue outfit');
    // an operator the catalogue holds but this server has not installed: one row, none installed
    assert.deepEqual(availableSkins(ILLUSTR_ONLY).map((r) => r.id), ['char_4058_pepe_sightseer_2']);
    assert.ok(availableSkins(ILLUSTR_ONLY).every((r) => !r.installed));
  });

  test('a picture-only outfit is wearable: pictures change the cards, the battle keeps the default model', () => {
    const model = (name) => ({ skel: '/s/' + name + '.skel', atlas: '/s/' + name + '.atlas', textures: ['/s/' + name + '.png'], anims: { idle: 'Idle' } });
    const picsOnly = { chars: { [OPERATOR]: {
      spine: { front: model('base-front'), back: model('base-back') },
      skins: { [SKIN]: { name: '厨房', avatar: '/a/kitchen.png', portrait: '/p/kitchen_1.png' } },
    } } };
    withManifest(picsOnly, () => {
      const row = availableSkins(OPERATOR).find((r) => r.id === 'char_498_inside_kitchen_2');
      assert.equal(row.installed, true, 'a record with pictures counts as installed');
      assert.equal(skinHasPictures(picsOnly.chars[OPERATOR].skins[SKIN]), true, 'pictures, no model');
      assert.equal(spineEntry(picsOnly, OPERATOR, { skin: 'char_498_inside_kitchen_2' }).skel, '/s/base-front.skel', 'the default Front');
      assert.equal(spineEntry(picsOnly, OPERATOR, { skin: 'char_498_inside_kitchen_2', back: true }).skel, '/s/base-back.skel', 'the default Back');
      assert.equal(chessAvatarUrl(picsOnly, { charId: OPERATOR }, { skin: 'char_498_inside_kitchen_2' }), '/a/kitchen.png');
      assert.equal(chessPortraitUrl(picsOnly, { charId: OPERATOR }, { skin: 'char_498_inside_kitchen_2' }), '/p/kitchen_1.png');
    });
    // 模型套仍用自己的模型（docs/SKINS.md「Model outfits retain their model resolution」）
    const withModel = { chars: { [OPERATOR]: { skins: { [SKIN]: { name: '厨房', spine: { front: model('skin-front') } } } } } };
    assert.equal(spineEntry(withModel, OPERATOR, { skin: 'char_498_inside_kitchen_2' }).skel, '/s/skin-front.skel');
  });

  test('hasAnySkinChoices is the GLOBAL rule: one installed catalogue outfit anywhere is enough', () => {
    assert.equal(hasAnySkinChoices(), true, 'the kitchen outfit is installed');
    withManifest({ chars: { [OPERATOR]: { avatar: '/a.png', skins: { [SKIN2]: { name: '严冬' }, [ART_ONLY]: { name: '画', avatar: '/b.png' } } } } }, () =>
      assert.equal(hasAnySkinChoices(), false, 'manifest keys the catalogue does not know are not choices'));
    withManifest({ chars: {} }, () => assert.equal(hasAnySkinChoices(), false, 'an empty manifest'));
    withManifest({}, () => assert.equal(hasAnySkinChoices(), false, 'a manifest with no chars at all'));
  });

  test('hasSkinChoices stays the single-operator criterion (one installed catalogue outfit of THAT operator)', () => {
    assert.equal(hasSkinChoices(OPERATOR), true);
    assert.equal(hasSkinChoices(OTHER), false, 'catalogue rows, none installed');
    assert.equal(hasSkinChoices('char_002_amiya'), false, 'an operator the catalogue does not hold');
    assert.equal(hasSkinChoices(null), false);
    withManifest({ chars: { [OPERATOR]: { skins: { [SKIN]: { name: '厨房', avatar: '/a/kitchen.png' } } } } }, () =>
      assert.equal(hasSkinChoices(OPERATOR), true, 'a picture-only outfit counts'));
  });

  test('the section is gated per operator (catalogue outfit or manifest art), not by the global criterion', () => {
    assert.ok(PICKER_SRC.includes('const renderable = !!(chessId && charId && (list.length || knownArt));'), 'the per-operator gate');
    assert.ok(PICKER_SRC.includes('if (!renderable) return null;'), 'and a piece with nothing draws nothing');
    assert.ok(!PICKER_SRC.includes('if (!hasAnySkinChoices()) return null;'), 'the upstream global gate is gone');
    const skinsImport = PICKER_SRC.match(/import \{([^}]*)\} from '\.\/skins\.js'/) || [];
    assert.ok(skinsImport[1] && !/\bhasAnySkinChoices\b|\bhasSkinChoices\b/.test(skinsImport[1]), 'neither gate is even imported');
  });
});

describe('皮肤 picker: the choice', () => {
  test('a stored id counts only while the catalogue offers it for this operator; anything else is 默认', () => {
    assert.equal(chosenSkin(OPERATOR, { [OPERATOR]: 'char_498_inside_kitchen_2' }), 'char_498_inside_kitchen_2');
    assert.equal(chosenSkin(OPERATOR, { [OPERATOR]: 'char_498_inside_summer_22' }), 'char_498_inside_summer_22');
    assert.equal(chosenSkin(OPERATOR, { [OPERATOR]: 'char_498_inside@gone#9' }), null, 'the plugin was switched off');
    assert.equal(chosenSkin(OPERATOR, { [OPERATOR]: SKIN }), null, 'the official id form is not a catalogue id (the store canonicalises on read)');
    assert.equal(chosenSkin(OPERATOR, { [OPERATOR]: 'char_003_kalts_boc_6' }), null, 'a skin of another operator');
    assert.equal(chosenSkin(OPERATOR, {}), null);
    assert.equal(chosenSkin(OPERATOR, { [OPERATOR]: '' }), null);
    assert.equal(chosenSkin(null, { [OPERATOR]: 'char_498_inside_kitchen_2' }), null);
  });

  test('clearSkin drops one entry and leaves the others; the live store is what chosenSkin reads by default', () => {
    setSkins({ [OPERATOR]: 'char_498_inside_kitchen_2', [OTHER]: 'char_003_kalts_boc_6' });
    assert.equal(chosenSkin(OPERATOR), 'char_498_inside_kitchen_2');
    clearSkin(OPERATOR);
    assert.equal(chosenSkin(OPERATOR), null);
    assert.equal(skinsStore.get().entries[OTHER], 'char_003_kalts_boc_6', 'the other operator is untouched');
    setSkin(OPERATOR, 'char_498_inside_kitchen_2');
    assert.equal(chosenSkin(OPERATOR), 'char_498_inside_kitchen_2');
    setSkins({});
    assert.deepEqual(chosenSkin(OPERATOR), null);
  });

  test('parseStoredSkins keeps non-empty string values (keys are not validated here)', () => {
    // 本分支只检查“值是非空字符串”这一半：空的棋子键也先留在本地 map（ui/skins.js parseStoredSkins），
    // 发往服务器时 skinChoicesOf 会丢掉没有对应干员的条目
    assert.deepEqual(parseStoredSkins({ a: 'x', b: '', c: 7, d: null, '': 'y', e: 'z' }), { a: 'x', '': 'y', e: 'z' });
    assert.deepEqual(parseStoredSkins(null), {});
    assert.deepEqual(parseStoredSkins([]), {});
    assert.deepEqual(parseStoredSkins('x'), {});
  });
});

describe('皮肤 picker: the enlarged preview', () => {
  test('the preview is the live battle-model frame (this branch has no standalone SkinPreview)', () => {
    assert.equal('SkinPreview' in skinPicker, false, 'the upstream preview component does not exist here');
    assert.equal(typeof skinPicker.SkinSection, 'function', 'the section is the export');
    assert.ok(PICKER_SRC.includes('data-testid="model-preview"'), 'the live frame');
    assert.ok(PICKER_SRC.includes('class="lo-model__art"'), 'the still layer');
    assert.ok(PICKER_SRC.includes('modelArt(charId, previewSkin, badModelArt)'), 'drawn from the chosen model/outfit with per-URL fallbacks');
    assert.ok(PICKER_SRC.includes('requestPreview(charId, previewSkin)'), 'and from render/spinePreview.js');
    assert.ok(PICKER_SRC.includes('mountPreview(boxNode, { assetId: charId, skinId: previewSkin'), 'the live Spine mount');
  });

  test('a piece with nothing to draw renders nothing (the section\'s renderable guard)', () => {
    assert.ok(PICKER_SRC.includes('if (!renderable) return null; // no slot, or a piece with neither a catalogue nor any art: nothing to show'));
    // the frame keeps one constant shape: the transparent pixel rather than an empty img
    assert.ok(PICKER_SRC.includes("const TRANSPARENT_PX = 'data:image/gif;base64,"));
    assert.ok(PICKER_SRC.includes('previewUrl || TRANSPARENT_PX'));
  });
});
