import { startServer } from '../server/index.js';
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
/* global window */
const server = await startServer({ port: 0, host: '127.0.0.1', quiet: true, clientBuild: false });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true, args: ['--no-first-run', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
try {
  mkdirSync('test/e2e/out', { recursive: true });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000 });
  page.on('pageerror', e => console.log('PAGE ERROR', e.message));
  page.on('console', m => { if (['error', 'warn'].includes(m.type()) || m.text().includes('frame failed')) console.log('CONSOLE', m.text().slice(0, 1600)); });
  await page.goto(`http://127.0.0.1:${server.port}/dev/render-demo.html?scene=prep&stage=act2autochess_m01&panel=0`);
  await page.waitForFunction('window.__demo?.ready || window.__demo?.error', { timeout: 60000 });
  await new Promise(r => setTimeout(r, 5000));
  const bench = await page.evaluate(async () => {
    const { view, scene } = window.__demo;
    const results = [];
    for (const side of [null, 'L', 'R']) {
      view.setCamera(side ? 'bossPrep' : 'prep', { instant: true, ...(side ? { side } : {}) });
      await new Promise(r => setTimeout(r, 500));
      scene.state.hand.forEach((piece, idx) => {
        if (!piece) return;
        const v = view.debug.views.get(`p:${piece.uid}`);
        const point = v instanceof Object && view.debug.cam.project(v.x, v.y, v.z);
        const hit = view.debug.pick.pieceAt(point.x, point.y);
        results.push({ idx, side, kind: piece.kind, x: v.x, y: v.y, picked: hit?.uid === piece.uid });
      });
    }
    view.setCamera('prep', { instant: true });
    return results;
  });
  assert.ok(bench.every(p => p.picked), JSON.stringify(bench));
  assert.ok(bench.filter(p => p.kind === 'item' && !p.side).every(p => p.y >= 8));
  console.log('BENCH PASS', bench.length, 'normal / left / right slot picks');
  await new Promise(r => setTimeout(r, 500));
  await page.evaluate(() => {
    window.__blockedDrops = [];
    window.__demo.view.on('pieceDrop', e => window.__blockedDrops.push(e));
  });
  for (const equipment of [false, true]) {
    const points = await page.evaluate(equipment => {
      const { view, scene } = window.__demo;
      const piece = scene.state.hand.find(p => p && (p.kind === 'item') === equipment);
      const v = view.debug.views.get(`p:${piece.uid}`);
      const canvas = view.debug.app.view.getBoundingClientRect();
      const bounds = view.pieceScreenRect(piece.uid);
      const source = equipment ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
        : { x: canvas.left + v.screen.x, y: canvas.top + v.screen.y };
      const target = view.debug.cam.project(equipment ? 0 : 4, equipment ? 7 : 8, 0.16);
      return { source, target: { x: canvas.left + target.x, y: canvas.top + target.y } };
    }, equipment);
    await page.mouse.move(points.source.x, points.source.y);
    await page.mouse.down();
    await page.mouse.move(points.target.x, points.target.y, { steps: 12 });
    await page.mouse.up();
    await new Promise(r => setTimeout(r, 300));
  }
  assert.deepEqual(await page.evaluate(() => window.__blockedDrops), []);
  console.log('REGION PASS: both cross-region mouse drops cancelled');
  for (const equipment of [false, true]) {
    const points = await page.evaluate(equipment => {
      const { view, scene } = window.__demo;
      const piece = scene.state.hand.find(p => p && (p.kind === 'item') === equipment);
      const v = view.debug.views.get(`p:${piece.uid}`);
      const canvas = view.debug.app.view.getBoundingClientRect();
      const bounds = view.pieceScreenRect(piece.uid);
      const target = view.debug.cam.project(equipment ? 8 : 9, equipment ? 8 : 7, 0.16);
      return { uid: piece.uid, source: equipment ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
        : { x: canvas.left + v.screen.x, y: canvas.top + v.screen.y },
        target: { x: canvas.left + target.x, y: canvas.top + target.y } };
    }, equipment);
    await page.mouse.move(points.source.x, points.source.y); await page.mouse.down();
    await page.mouse.move(points.target.x, points.target.y, { steps: 12 }); await page.mouse.up();
    await new Promise(r => setTimeout(r, 600));
    const position = await page.evaluate(uid => {
      const { view, scene } = window.__demo;
      const piece = scene.state.hand.find(p => p?.uid === uid);
      // Re-send the full authoritative state, like a later server update.
      view.setPrep(JSON.parse(JSON.stringify(scene.state)), { editable: true, canPlace: () => true });
      const v = view.debug.views.get(`p:${uid}`);
      return { slot: piece.benchSlot, x: v._home.x, y: v._home.y };
    }, points.uid);
    assert.equal(position.slot, equipment ? 4 : 9, JSON.stringify(position));
    assert.equal(position.x, equipment ? 8 : 9, JSON.stringify(position));
  }
  console.log('MOVE PASS: operator and equipment retain arbitrary empty-pad positions after state refresh');
  const equipmentArt = await page.evaluate(() => [...window.__demo.view.debug.views.values()]
    .filter(v => v.info?.kind === 'item').map(v => ({ icon: v.info.icon, source: v.plate.texture.baseTexture.resource?.source?.constructor?.name })));
  assert.ok(equipmentArt.length > 0 && equipmentArt.every(a => a.icon && a.source !== 'HTMLCanvasElement'), JSON.stringify(equipmentArt));
  console.log('ART PASS', equipmentArt);
  const stage = JSON.parse(readFileSync('data/versions/act3autochess-v3_1/stages.json', 'utf8')).act3autochess_m01;
  await page.evaluate(stage => window.__demo.view.setStage(stage), stage);
  await new Promise(r => setTimeout(r, 2500));
  const occlusion = await page.evaluate(async () => {
    const d = window.__demo.view.debug;
    const board = d.board3d;
    const T = board.THREE;
    const actor = [...d.views.values()].find(v => v.info?.kind === 'op' && v.y > 9);
    const originalFilters = actor.root.filters;
    const count = () => {
      d.app.renderer.render(d.app.stage);
      const { x, y, s } = actor.screen;
      const gl = d.app.renderer.gl, ratio = d.app.renderer.resolution;
      const w = Math.ceil(s * ratio), h = Math.ceil(s * 1.5 * ratio);
      const data = new Uint8Array(w * h * 4);
      gl.readPixels(Math.floor((x - s / 2) * ratio), Math.floor(gl.drawingBufferHeight - y * ratio), w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
      let alpha = 0;
      for (let n = 3; n < data.length; n += 4) alpha += data[n];
      return alpha;
    };
    const wall = new T.Mesh(new T.BoxGeometry(3, 0.2, 5), new T.MeshBasicMaterial({ color: 0x333333 }));
    wall.position.set(actor.x, actor.y - 0.7, 2);
    board.scene.add(wall);
    await new Promise(r => setTimeout(r, 200));
    const clipped = count();
    actor.root.filters = null;
    const unclipped = count();
    actor.root.filters = originalFilters;
    board.scene.remove(wall); wall.geometry.dispose(); wall.material.dispose();
    return { clipped, unclipped };
  });
  assert.ok(occlusion.clipped >= occlusion.unclipped * 0.98, JSON.stringify(occlusion));
  console.log('OPERATOR VISIBILITY PASS', occlusion);
  await new Promise(r => setTimeout(r, 200));
  await page.screenshot({ path: 'test/e2e/out/bench-occlusion.png' });
  const ice = JSON.parse(readFileSync('data/versions/act3autochess-v3_1/stages.json', 'utf8')).act3autochess_m09;
  await page.evaluate(stage => window.__demo.view.setStage(stage), ice);
  await new Promise(r => setTimeout(r, 2000));
  for (const side of [null, 'L', 'R']) {
    const result = await page.evaluate(async side => {
      const { view, scene } = window.__demo;
      view.setCamera(side ? 'bossPrep' : 'prep', { instant: true, ...(side ? { side } : {}) });
      await new Promise(r => setTimeout(r, 500));
      const operators = [...view.debug.views.values()].filter(v => v.info?.kind === 'op');
      const cropped = operators.filter(v => v.root.filters?.some(f => f.enabled));
      const piece = scene.state.hand.find(p => p?.benchSlot === 9 && p.kind !== 'item');
      const v = view.debug.views.get(`p:${piece.uid}`);
      return { cropped: cropped.length, slot: piece.benchSlot, x: v._home.x, y: v._home.y };
    }, side);
    assert.equal(result.cropped, 0);
    assert.equal(result.x, side === 'R' ? 11 : 9);
    assert.equal(result.y, side ? 0 : 7);
    await page.screenshot({ path: `test/e2e/out/bench-ice-${side || 'normal'}.png` });
  }
  console.log('ICE PASS: operators remain complete and manual slots persist on normal / left / right boards');
} finally { await browser.close(); await server.close(); }
