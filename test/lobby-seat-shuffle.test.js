
// test/lobby-seat-shuffle.test.js — 座位随机: when a match runs TWO OR MORE pool groups (6 players up), the lobby draws
// the occupied seat numbers from the match seed's own 'seats' stream, so the pool groups and the draft order follow a
// draw rather than who clicked a seat first. A single-group match (up to five players) keeps its room seats; a restored
// checkpoint keeps the seats it saved (server/matchRestore.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { startServer } from '../server/index.js';
import { TestClient } from './helpers/wsClient.js';
import { createRng, deriveSeed } from '../server/sim/rng.js';
import { shuffleSeats } from '../server/match/pool.js';

const SEED = 4242;
let srv;
const clients = new Set();
async function player(name) {
  const c = await TestClient.connect('ws://127.0.0.1:' + srv.port + '/ws');
  clients.add(c);
  await c.hello(name);
  return c;
}

before(async () => { srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, seedFn: () => SEED }); });
after(async () => { for (const c of clients) { try { await c.close(); } catch { /* already closed */ } } clients.clear(); await srv?.close(); });

/** Create a room (capacity when given), fill it with the guests, start it, and return the final room state and m.public. */
async function startRoom(host, capacity, guests) {
  const create = { t: 'room.create', mode: 'coop', difficulty: 'NORMAL' };
  if (capacity) create.capacity = capacity;
  assert.equal((await host.request(create)).t, 'ok');
  const room = await host.waitFor('room.state');
  for (const g of guests) {
    assert.equal((await g.request({ t: 'room.join', code: room.code })).t, 'ok');
    await g.request({ t: 'room.ready', ready: true });
  }
  const n = guests.length + 1;
  const st = await host.waitFor('room.state', (s) => s.seats.filter(Boolean).length === n);
  await host.request({ t: 'room.ready', ready: true });
  assert.equal((await host.request({ t: 'room.start' })).t, 'ok');
  const pub = await host.waitFor('m.public', (p) => p.playerCount === n, 15000);
  return { st, pub };
}

const seatsOf = (list) => list.map((x) => [x.seat, x.playerId]).sort((a, b) => a[0] - b[0]);

test('two or more pool groups (6 players): the seats are drawn at random from the match seed', async () => {
  const host = await player('BigSeatHost');
  const guests = [];
  for (const name of ['B1', 'B2', 'B3', 'B4', 'B5']) guests.push(await player(name));
  const { st, pub } = await startRoom(host, 8, guests);
  const entries = st.seats.filter(Boolean).map((s) => ({ seat: s.seat, playerId: s.playerId }));
  assert.equal(entries.length, 6);
  const expected = seatsOf(shuffleSeats(entries.map((e) => ({ ...e })), createRng(deriveSeed(SEED, 'seats'))));
  const actual = seatsOf(pub.players);
  assert.deepEqual(actual.map((x) => x[0]), [0, 1, 2, 3, 4, 5], 'a permutation of the six seats');
  assert.deepEqual(actual, expected, 'the seed decides who sits where');
  const before = new Map(entries.map((e) => [e.playerId, e.seat]));
  assert.ok(actual.some(([seat, id]) => before.get(id) !== seat), 'at least one seat moved');
});

test('one pool group (4 players): the room seats stand', async () => {
  const host = await player('SmallSeat');
  const guests = [];
  for (const name of ['S1', 'S2', 'S3']) guests.push(await player(name));
  const { st, pub } = await startRoom(host, null, guests);
  const expected = seatsOf(st.seats.filter(Boolean).map((s) => ({ seat: s.seat, playerId: s.playerId })));
  assert.deepEqual(seatsOf(pub.players), expected, 'no second group, no draw');
});
