// Room capacity over the real WebSocket lobby: 4 / 8 / 10 / 16 / 20 seats, create + host resize.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { startServer } from '../server/index.js';
import { TestClient } from './helpers/wsClient.js';
import { DEFAULT_SEATS, ROOM_CAPACITIES, MAX_SEATS } from '../shared/constants.js';

let srv;
const clients = new Set();
async function player(name) {
  const c = await TestClient.connect(`ws://127.0.0.1:${srv.port}/ws`);
  clients.add(c);
  await c.hello(name);
  return c;
}
async function closeAll() {
  for (const c of clients) { try { await c.close(); } catch { /* already closed */ } }
  clients.clear();
}

before(async () => { srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true }); });
after(async () => { await closeAll(); await srv?.close(); });

test('a co-op room is created at the default capacity and resized by the host', async () => {
  const host = await player('Host');
  assert.equal((await host.request({ t: 'room.create', mode: 'coop', difficulty: 'NORMAL' })).t, 'ok');
  let st = await host.waitFor('room.state');
  assert.equal(st.capacity, DEFAULT_SEATS);
  assert.equal(st.seats.length, DEFAULT_SEATS);

  assert.equal((await host.request({ t: 'room.setCapacity', capacity: 20 })).t, 'ok');
  st = await host.waitFor('room.state', (s) => s.capacity === 20);
  assert.equal(st.seats.length, 20);

  assert.equal((await host.request({ t: 'room.setCapacity', capacity: 8 })).t, 'ok');
  st = await host.waitFor('room.state', (s) => s.capacity === 8);
  assert.equal(st.seats.length, 8);

  for (const capacity of [0, 3, 12, 21, 100, '20']) {
    const r = await host.request({ t: 'room.setCapacity', capacity });
    assert.equal(r.t, 'error', `capacity ${capacity}`);
    assert.equal(r.code, 'BAD_MSG');
  }
});

test('鸭爵重复生效 is a host-only opt-in for 4+ seat co-op rooms', async () => {
  const host = await player('DuckHost');
  assert.equal((await host.request({ t: 'room.create', mode: 'coop', difficulty: 'NORMAL' })).t, 'ok');
  let st = await host.waitFor('room.state');
  assert.equal(st.duckStack, false);
  assert.equal((await host.request({ t: 'room.setDuckStack', on: true })).t, 'ok', 'the 4-player room supports it');
  await host.request({ t: 'room.setCapacity', capacity: 20 });
  st = await host.waitFor('room.state', (s) => s.capacity === 20);
  assert.equal(st.duckStack, false);
  assert.equal((await host.request({ t: 'room.setDuckStack', on: true })).t, 'ok');
  st = await host.waitFor('room.state', (s) => s.duckStack === true);
  assert.equal(st.duckStack, true);
  assert.equal((await host.request({ t: 'room.setCapacity', capacity: 4 })).t, 'ok');
  st = await host.waitFor('room.state', (s) => s.capacity === 4);
  assert.equal(st.duckStack, false, 'shrinking to four clears it');
});

test('create accepts every offered capacity; solo rooms still hold one seat', async () => {
  for (const capacity of ROOM_CAPACITIES) {
    const host = await player(`C${capacity}`);
    assert.equal((await host.request({ t: 'room.create', mode: 'coop', difficulty: 'NORMAL', capacity })).t, 'ok');
    const st = await host.waitFor('room.state', (s) => s.capacity === capacity);
    assert.equal(st.seats.length, capacity);
    await host.request({ t: 'room.leave' });
  }
  const solo = await player('Solo');
  assert.equal((await solo.request({ t: 'room.create', mode: 'solo', difficulty: 'NORMAL', capacity: 20 })).t, 'ok');
  const st = await solo.waitFor('room.state');
  assert.equal(st.capacity, 1);
  assert.equal(st.seats.length, 1);
});

test('a 20-seat room fills with humans and AI, refuses a lower capacity over an occupied seat, then starts', async () => {
  const host = await player('BigHost');
  assert.equal((await host.request({ t: 'room.create', mode: 'coop', difficulty: 'NORMAL', capacity: 20 })).t, 'ok');
  await host.waitFor('room.state', (s) => s.capacity === 20);
  for (let i = 0; i < 19; i++) assert.equal((await host.request({ t: 'room.addBot' })).t, 'ok');
  const full = await host.waitFor('room.state', (s) => s.seats.every(Boolean));
  assert.equal(full.seats.filter(Boolean).length, 20);

  const refused = await host.request({ t: 'room.setCapacity', capacity: 8 });
  assert.equal(refused.t, 'error');
  assert.equal(refused.code, 'BAD_TARGET');

  assert.equal((await host.request({ t: 'room.start' })).t, 'ok');
  const pub = await host.waitFor('m.public', (p) => p.playerCount === 20, 30000);
  assert.equal(pub.players.length, 20);
  assert.equal(pub.poolGroups.length, 5);
  assert.ok(pub.poolGroups.every((g) => g.playerIds.length === 4));
});
