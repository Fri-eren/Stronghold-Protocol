import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { restView, flightView } from '../../public/js/render/app/view.js';
import { parseSceneChunks, sceneGroupRects } from '../../public/js/render/board3d/load.js';
import { sceneGroupVisible } from '../../public/js/render/board3d/scene.js';
import { penZones, withBossPreviewTiles } from '../../public/js/render/pen.js';
import { stageForKind } from '../../shared/stageVariant.js';

const root = new URL('../../', import.meta.url);
const stages = JSON.parse(fs.readFileSync(new URL('data/versions/act3autochess-v3_1/stages.json', root), 'utf8'));

test('third-season prep → combat preserves the right-hand terrain while hiding preview figures', () => {
  const arenas = Object.values(stages).filter((stage) => stage.sceneByKind?.normal);
  assert.ok(arenas.length > 0, 'the third-season normal arenas are present');
  for (const stage of arenas) {
    assert.equal(stage.config?.previewPlacement, 'right', stage.id);
    const prep = restView('prep', stage), combat = restView('normal', stage);
    const flight = flightView('prep', 'normal', stage);
    assert.equal(prep.pen, true);
    assert.equal(combat.pen, false);
    assert.deepEqual(combat.area, prep.area, stage.id);
    assert.deepEqual(flight.area, prep.area, stage.id);
    assert.equal(flight.pen, false);
    assert.ok(combat.area.some((a) => a.c0 === 12 && a.c1 === 18), stage.id);
  }
});

test('third-season escaped templates keep the default field geometry', () => {
  for (const id of ['act3autochess_escaped_single', 'act3autochess_escaped_multi']) {
    const stage = stages[id];
    assert.ok(stage, id);
    assert.deepEqual(restView('prep', stage), restView('prep'), id);
    assert.deepEqual(restView('normal', stage), restView('normal'), id);
    assert.deepEqual(flightView('prep', 'normal', stage), flightView('prep', 'normal'), id);
  }
  assert.ok(restView('normal').area.every((a) => a.c1 <= 10), 'legacy normal fields still hide their separate pen');
});

test('third-season boss preparation uses its own upper preview tiles', () => {
  for (const stage of Object.values(stages).filter((s) => s.sceneByKind?.boss)) {
    const boss = stageForKind(stage, 'bossPrep');
    const prep = withBossPreviewTiles(boss);
    const { rect, zones } = penZones(prep);
    assert.deepEqual(rect, { r0: 7, r1: 11, c0: 7, c1: 13 }, stage.id);
    assert.deepEqual(zones.map(({ anchor }) => anchor), [[8, 7], [11, 7]], stage.id);
    assert.deepEqual(restView('bossPen', prep).area, restView('bossPrep', prep).area);
    assert.equal(restView('bossPrep', prep).pen, true);
    assert.equal(flightView('bossPrep', 'boss', prep).pen, false);
    assert.deepEqual(boss.rows.slice(0, 7), prep.rows.slice(0, 7));
  }
});

test('the scene loader restores the removed upper scenery in cached third-season boss assets', (t) => {
  const stage = stages.act3autochess_m05;
  const dir = new URL(`public/assets/local/scene/${stage.sceneByKind.boss}/`, root);
  if (!fs.existsSync(new URL('scene.json', dir))) return t.skip('local extracted scene required');
  const doc = JSON.parse(fs.readFileSync(new URL('scene.json', dir), 'utf8'));
  if (doc.runtimeAdapterVersion !== 2) return t.skip('adapter v2 scene required');
  const bytes = fs.readFileSync(new URL('scene.bin', dir));
  const bin = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const chunks = parseSceneChunks(doc, bin);
  const moved = doc.chunks.findIndex((chunk) => chunk.group === 'S3_PEN');
  assert.ok(moved >= 0);
  const original = doc.chunks[moved];
  const restored = chunks[moved];
  const storedY = new DataView(bin).getFloat32(original.offset + 4, true);
  assert.equal(restored.position[1], Math.fround(storedY - 7));
  assert.equal(restored.group, '');
  assert.equal(restored.index.length, original.tris * 3);
  assert.deepEqual(sceneGroupRects(chunks), {});
});

test('the extracted third-season right scenery group stays visible in the battle area', (t) => {
  const stage = stages.act3autochess_m01;
  const dir = new URL(`public/assets/local/scene/${stage.sceneByKind.normal}/`, root);
  if (!fs.existsSync(new URL('scene.json', dir))) return t.skip('local extracted scene required');
  const doc = JSON.parse(fs.readFileSync(new URL('scene.json', dir), 'utf8'));
  const bytes = fs.readFileSync(new URL('scene.bin', dir));
  const chunks = parseSceneChunks(doc, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const rects = { ...sceneGroupRects(chunks), ...doc.groupRects };
  assert.ok(rects.S3_PEN, 'the actual prefab contains the right scenery group');
  assert.equal(sceneGroupVisible(rects.S3_PEN, restView('normal', stage).area), true);
  assert.equal(sceneGroupVisible(rects.S3_PEN, restView('normal').area), false, 'old battle area cut this whole group away');
});
