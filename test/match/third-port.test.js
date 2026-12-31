import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getVersionData, ROOT } from '../../server/data.js';
import { GameData } from '../../server/match/gamedata.js';
import { drawDisabledBonds } from '../../server/match/pool.js';
import { createRng } from '../../server/sim/rng.js';
import { stageForKind } from '../../shared/stageVariant.js';
import { mapPreviewCells } from '../../public/js/ui/briefingMap.js';
import { makeMatch } from './harness.js';

const data = getVersionData('act3autochess@V3_1');
test('third-season multiplayer ABYSS has a complete runtime mode and starts normally', t => {
  const mode = data.config.modes.mode_multi_abyss;
  assert.equal(mode.difficulty, 'ABYSS');
  assert.equal(mode.coef, 1.5);
  assert.equal(Object.keys(mode.rounds).length, 15);
  const h = makeMatch({ data, difficulty: 'ABYSS', humans: 1 }).start();
  t.after(() => h.m.dispose());
  assert.equal(h.m.phase, 'INFO_CHECK');
  // 官方规程开局：核心盟约两组二选一（10 → 5）+ 附加 5 个（config.bondBans）。
  assert.equal(h.m.disabledBonds.length, 10);
  for (const [boss, weight] of Object.entries(mode.bossWeights)) {
    if (!(weight > 0)) continue;
    assert.ok(data.bosses[boss].templates.mode_multi_abyss);
    assert.ok(data.waves[mode.rounds['14'].bossTemplates[boss]]);
    assert.ok(h.m.gd.bossPoolHp(boss, 1) > 0);
  }
  for (const stage of mode.stages) assert.ok(data.stages[stage].modes.includes(mode.modeId));
});
test('third-season modes draw the 规程 counts (单人两组各半 / 同盟标准 0 核心 / 险境以上 5 核心，附加 2 或 5)', () => {
  for (const id of Object.keys(data.config.modes)) {
    if (id.includes('training')) continue;
    const gd = new GameData(data, id);
    assert.equal(gd.regulationBondDraw, true, `${id}: version.rules.bondDraw = regulation`);
    const isCore = (b) => !!gd.bond(b)?.isCore;
    const counts = gd.bans(gd.difficulty);
    const available = gd.bondIds.filter(b => gd.bond(b).weight > 0 && !gd.mode.inactiveBondIds.includes(b));
    const coreCount = available.filter(isCore).length, addonCount = available.length - coreCount;
    for (let seed = 1; seed <= 20; seed++) {
      const bans = drawDisabledBonds(gd, createRng(seed));
      const nCore = bans.drawn.filter(isCore).length;
      assert.equal(bans.drawn.length - nCore, Math.min(counts.addon, addonCount), `${id} add-on bans`);
      if (gd.isSolo) {
        assert.equal(nCore, 0, `${id}: 单人抽签不预禁核心`);
        assert.deepEqual(bans.choice.groups.map(g => g.length), [Math.floor(coreCount / 2), Math.floor(coreCount / 2)], id);
      } else {
        assert.equal(nCore, Math.min(counts.core, coreCount), `${id} core bans`);
      }
      assert.ok(bans.drawn.every(b => gd.bond(b).weight > 0));
      const off = new Set([...bans.drawn, ...bans.staticOff]);
      for (const cid of gd.visibleChess) {
        const bonds = gd.chess(cid).bonds || [];
        const core = bonds.filter(isCore);
        // 官方：任一核心被禁即离开；没有核心盟约的才看附加盟约。
        const want = core.length ? core.every(b => off.has(b)) : bonds.length > 0 && bonds.every(b => off.has(b));
        assert.equal(bans.banned.includes(cid), want, `${id}:${cid}`);
      }
    }
  }
  // 名单：标准 = 极速 18/8；规程 1–4 同名单；规程 5–20 与险境以上 26 全开。
  const standard = data.config.modes.mode_multi_funny, fast = data.config.modes.mode_single_funny;
  assert.deepEqual(standard.activeBondIds, fast.activeBondIds);
  assert.equal(standard.inactiveBondIds.length, 8);
  assert.ok(!standard.inactiveBondIds.includes('arcaneShip'));
  for (const n of [1, 2, 3, 4]) assert.deepEqual(data.config.modes['mode_single_' + n].inactiveBondIds, fast.inactiveBondIds, 'single_' + n);
  for (const id of ['mode_single_5', 'mode_single_20', 'mode_multi_normal', 'mode_multi_hard', 'mode_multi_abyss']) {
    assert.equal(data.config.modes[id].activeBondIds.length, Object.keys(data.bonds).length, id);
    assert.equal(data.config.modes[id].inactiveBondIds.length, 0, id);
  }
});
test('third-season HARD starts and rerolls with ten drawn bonds and pool exclusions', t => {
  const h = makeMatch({ data, difficulty: 'HARD', humans: 1 }).start();
  t.after(() => h.m.dispose());
  assert.equal(h.m.phase, 'INFO_CHECK');
  assert.equal(h.m.disabledBonds.length, 10);
  assert.deepEqual(h.m.requestSetupReroll('p_0', 0), { ok: true });
  assert.equal(h.m.disabledBonds.length, 10);
  assert.ok(h.m.bannedChess.length > 0);
  assert.ok(h.m.bannedChess.every(id => !h.m.pool.has(id)));
  assert.deepEqual(h.m.handle('p_0', { t: 'g.infoReady', setupRevision: h.m.setupRevision }), { ok: true });
  h.runToPhase('BAND_DRAFT');
  assert.equal(h.m.phase, 'BAND_DRAFT');
});
test('all third-season map previews select the combat variant and registered scene dependencies exist', () => {
  const local = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/local-assets.json'), 'utf8'));
  for (const stage of Object.values(data.stages).filter((stage) => stage.active)) for (const kind of ['normal', 'unite', 'boss']) {
    const variant = stageForKind(stage, kind), cells = mapPreviewCells(stage, kind);
    assert.ok(cells.length > 0, `${stage.id}:${kind}`);
    for (const { r, c, tile } of cells) assert.equal(tile, variant.tiles[variant.rows[r][c]]);
    const group = local.groups[`scene/${variant.sceneId}`];
    assert.ok(group?.scene && group?.bin, variant.sceneId);
    for (const entry of Object.values(group)) assert.ok(fs.existsSync(path.join(ROOT, 'public', entry.path)), entry.path);
    const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', group.scene.path), 'utf8'));
    for (const mat of Object.values(doc.materials)) for (const key of ['map', 'normalMap', 'emissionMap', 'glossMap']) {
      if (!mat[key]) continue;
      const entry = local.groups['scene/tex'][mat[key]];
      assert.ok(entry && fs.existsSync(path.join(ROOT, 'public', entry.path)), mat[key]);
    }
  }
});
