import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, SITE_VERSIONS } from '../server/index.js';
import { getData } from '../server/data.js';
import { Lobby } from '../server/lobby.js';
import { SessionRegistry } from '../server/net.js';
import { Match } from '../server/match/Match.js';
import { VirtualScheduler } from '../server/match/scheduler.js';
import { snapshotServer, restoreServer } from '../server/persist.js';
import { snapshotMatch, restoreMatch } from '../server/match/snapshot.js';
import { createRngFromState } from '../server/sim/rng.js';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { VERSIONS } from '../shared/versions.js';

const VERSION = 'act3autochess@V3_1';
const quiet = { info() {}, warn() {}, error() {}, debug() {} };
let server;
before(async () => { server = await startServer({ port: 0, host: '127.0.0.1', stateFile: 'off', workers: 0,
  versions: SITE_VERSIONS, quiet: true }); });
after(async () => { await server?.close(); });

class LocalMatch extends Match {
  constructor(opts) { super({ ...opts, scheduler: new VirtualScheduler(), botRehearsal: 0 }); }
}
function fixture() {
  const registry = new SessionRegistry();
  const lobby = new Lobby({ registry, versions: server.versions, content: server.content, getData,
    MatchClass: LocalMatch, log: quiet });
  return { registry, lobby };
}
function saved() {
  const h = fixture(), p = h.registry.create('SeasonProbe');
  p.connected = true;
  assert.deepEqual(h.lobby.create(p, { mode: 'solo', difficulty: '1', version: VERSION }), { ok: true });
  const room = h.lobby.getRoom(p.roomCode);
  assert.deepEqual(h.lobby.startMatchWith(room, null), { ok: true });
  const doc = snapshotServer(h);
  doc.matches[room.code] = snapshotMatch(room.match);
  h.lobby.shutdown();
  return doc;
}
function assertThirdSeason(room) {
  assert.equal(room.version, VERSION);
  assert.equal(room.content.version, VERSION);
  assert.equal(room.content.cs, server.versions.csOf(VERSION));
  const m = room.match;
  assert.equal(m.version, VERSION);
  assert.equal(m.data.config.version.id, VERSION);
  assert.ok(m.stageId.startsWith('act3autochess_'), m.stageId);
  assert.ok(Object.values(m.data.bonds).every((b) => b.name !== '拉特兰'));
  for (const mode of Object.values(m.data.config.modes)) {
    assert.ok(mode.stages.every((id) => id.startsWith('act3autochess_')));
  }
  const ps = m.order[0];
  for (let level = 1; level <= 6; level++) {
    ps.shop.level = level;
    for (let i = 0; i < 20; i++) {
      ps.rollShop({ keepFrozen: false });
      for (const slot of ps.shop.slots) {
        if (!slot || slot.kind !== 'chess') continue;
        const c = m.data.chess[slot.id];
        assert.ok(c, slot.id);
        assert.ok(!['能天使', '隐现'].includes(c.name), c.name);
        assert.ok(m.gd.visibleChess.includes(slot.id), slot.id);
      }
    }
  }
}

for (const [mode, difficulty] of [['solo', '1'], ['coop', 'NORMAL']]) {
  test(`new ${mode} rooms default to V3_1_1 and load its own roster`, () => {
    const h = fixture(), p = h.registry.create('HotfixProbe');
    try {
      p.connected = true;
      assert.deepEqual(h.lobby.create(p, { mode, difficulty }), { ok: true });
      const room = h.lobby.getRoom(p.roomCode);
      assert.equal(room.version, 'act3autochess@V3_1_1');
      assert.deepEqual(h.lobby.startMatchWith(room, null), { ok: true });
      assert.equal(room.match.data.chess.chess_char_1_20_a.charId, 'char_4169_caledo');
      assert.ok(room.match.gd.visibleChess.includes('chess_char_1_20_a'));
    } finally { h.lobby.shutdown(); }
  });
}

for (const legacy of [false, true]) {
  test(`third-season shops, bonds and maps survive restart${legacy ? ' with a legacy checkpoint lacking version fields' : ''}`, () => {
    const doc = saved();
    assert.equal(doc.rooms[0].version, VERSION);
    assert.equal(doc.matches[doc.rooms[0].code].version, VERSION);
    if (legacy) { delete doc.rooms[0].version; delete doc.matches[doc.rooms[0].code].version; }
    const h = fixture();
    try {
      const stats = restoreServer({ ...h, doc, log: quiet });
      assert.equal(stats.matches, 1);
      assertThirdSeason(h.lobby.getRoom(doc.rooms[0].code));
    } finally { h.lobby.shutdown(); }
  });
}

test('this installation offers second-season rooms (第二期下半) and still refuses checkpoints from another season before mutation', () => {
  assert.deepEqual(server.versions.ids, VERSIONS.map((v) => v.id));
  assert.equal(server.versions.defaultId, 'act3autochess@V3_1_1');
  assert.equal(server.versions.data('act2autochess')?.config?.season, 'act2autochess', '第二期下半 plays the vanilla data/*.json');
  const h = fixture(), p = h.registry.create('SeasonGuard');
  try {
    assert.deepEqual(h.lobby.create(p, { mode: 'solo', difficulty: 'NORMAL', version: 'act2autochess' }), { ok: true },
      '第二期下半 (second-season) rooms are offered by this installation');
    assert.equal(h.lobby.getRoom(p.roomCode).version, 'act2autochess');
    const doc = saved();
    assert.equal(restoreServer({ ...h, doc, log: quiet }).matches, 1);
    const m = h.lobby.getRoom(doc.rooms[0].code).match;
    const before = m.stageId;
    const checkpoint = snapshotMatch(m);
    checkpoint.version = null;
    assert.equal(restoreMatch(m, checkpoint, { createRngFromState, log: quiet }), false);
    delete checkpoint.version;
    checkpoint.stageId = 'act2autochess_m01';
    assert.equal(restoreMatch(m, checkpoint, { createRngFromState, log: quiet }), false);
    assert.equal(m.stageId, before);
  } finally { h.lobby.shutdown(); }
});

test('the normal server entry advertises all registered versions, V3_1_1 by default, even with an inherited second-season setting', { timeout: 45000 }, async () => {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise((resolve) => probe.close(resolve));
  const child = spawn(process.execPath, ['server/index.js'], { cwd: fileURLToPath(new URL('../', import.meta.url)),
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
      HOST: '127.0.0.1', PORT: String(port), SP_STATE_FILE: 'off', SP_VERSIONS: 'act2autochess', SP_VERSION_DEFAULT: 'act2autochess' } });
  const exited = once(child, 'exit');
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  try {
    let health;
    const end = Date.now() + 30000;
    while (Date.now() < end && child.exitCode === null) {
      try { health = await (await fetch(`http://127.0.0.1:${port}/healthz`)).json(); } catch { /* starting */ }
      if (health?.ok) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(health?.ok, output);
    assert.deepEqual(health.versions.enabled, VERSIONS.map((v) => v.id));
    assert.equal(health.versions.default, 'act3autochess@V3_1_1');
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM');
    await exited;
  }
});
