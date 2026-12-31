// test/avatar-room.test.js — a logged-in player's QQ avatar is visible to the other players in the room.
//
// The account is bound at the WebSocket upgrade (server/index.js identifyAccount reads the HttpOnly cookie), its
// four-digit 编号 and /api/avatar/<id> path travel with the room seat (server/lobby.js), and every client's room state
// carries them — so a teammate's SeatCard draws the same picture the owner sees. The picture itself is proxied and
// cached by http/avatar.js (test/accounts.test.js); no test here talks to Tencent.

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { startServer } from '../server/index.js';
import { TestClient } from './helpers/wsClient.js';

const seatOf = (state, id) => (Array.isArray(state.seats) ? state.seats.find((s) => s && s.playerId === id) || null : null);

describe('QQ avatar in the room', () => {
  let srv, tmp, base, url;
  const open = new Set();
  const connect = async (cookie) => {
    const c = await TestClient.connect(url, { wsOptions: cookie ? { headers: { cookie } } : {} });
    open.add(c);
    return c;
  };
  const register = async (name, qq) => {
    const res = await fetch(`${base}/api/account/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, qq, password: 'secret123' }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.ok, true);
    return { account: body.account, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
  };

  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-avatar-room-'));
    srv = await startServer({
      port: 0, host: '127.0.0.1', quiet: true, stateFile: 'off', accountFile: path.join(tmp, 'accounts.json'),
    });
    base = `http://127.0.0.1:${srv.port}`;
    url = `ws://127.0.0.1:${srv.port}/ws`;
  });
  after(async () => {
    await Promise.all([...open].map((c) => c.terminate().catch(() => {})));
    open.clear();
    await srv?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  test('a seat carries the account #编号 and avatar path; guests carry neither', async () => {
    const { account, cookie } = await register('头像博士', '12345678');
    const cosmetic = await fetch(`${base}/api/account/cosmetics`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ namecardId: 'card-hunt', nameStyleId: 'style-gold' }),
    });
    assert.equal(cosmetic.status, 200);
    const host = await connect(cookie);
    const w = await host.hello(account.name);
    host.id = w.playerId;

    assert.equal((await host.request({ t: 'room.create', mode: 'coop', difficulty: 'NORMAL' })).t, 'ok');
    const state = await host.waitFor('room.state', (s) => s.hostId === host.id);
    const mine = seatOf(state, host.id);
    assert.equal(mine.tag, account.tag, 'the four-digit 编号 travels with the seat');
    assert.equal(mine.avatar, `/api/avatar/${account.id}`, 'the avatar is a same-origin path, never the QQ number');
    assert.equal(mine.namecardId, 'card-hunt');
    assert.equal(mine.nameStyleId, 'style-gold');
    assert.ok(!JSON.stringify(state).includes(account.qq), 'the QQ number never reaches a client');

    // a guest joining the same room sees the host's tag/avatar and carries none of its own
    const guest = await connect();
    const gw = await guest.hello('游客博士');
    guest.id = gw.playerId;
    assert.equal((await guest.request({ t: 'room.join', code: state.code })).t, 'ok');
    const seen = await guest.waitFor('room.state', (s) => s.seats.some((x) => x && x.playerId === guest.id));
    assert.equal(seatOf(seen, host.id).tag, account.tag, 'somebody else sees the tag');
    assert.equal(seatOf(seen, host.id).namecardId, 'card-hunt', 'the selected namecard travels to teammates');
    assert.equal(seatOf(seen, host.id).avatar, `/api/avatar/${account.id}`, 'and the avatar');
    const guestSeat = seatOf(seen, guest.id);
    assert.equal(guestSeat.tag, undefined, 'a guest has no 编号');
    assert.equal(guestSeat.avatar, undefined, 'a guest has no avatar');

    // the host's client sees the same (no local-only avatar)
    const hostView = await host.waitFor('room.state', (s) => s.seats.some((x) => x && x.playerId === guest.id));
    assert.equal(seatOf(hostView, host.id).avatar, `/api/avatar/${account.id}`);
  });

  test('a login after the socket opened reaches the room when the client reconnects (fresh cookie)', async () => {
    const { account, cookie } = await register('后登录', '87654321');
    const first = await connect();
    const w = await first.hello(account.name);
    first.id = w.playerId;
    await first.request({ t: 'room.create', mode: 'coop', difficulty: 'FUNNY' });
    const before = await first.waitFor('room.state', (s) => s.hostId === first.id);
    assert.equal(seatOf(before, first.id).tag, undefined, 'the socket opened before the login carried no cookie');

    // the browser reconnects with its token once the cookie exists (ui/accounts.js rebindSocket)
    const resumed = await connect(cookie);
    const rw = await resumed.hello(account.name, w.token);
    assert.equal(rw.playerId, first.id, 'same player, same seat');
    const after = await resumed.waitFor('room.state', (s) => seatOf(s, first.id)?.tag === account.tag);
    assert.equal(seatOf(after, first.id).avatar, `/api/avatar/${account.id}`);
    const changed = await fetch(`${base}/api/account/cosmetics`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ namecardId: 'card-night', nameStyleId: 'style-mint' }),
    });
    assert.equal(changed.status, 200);
    const refreshed = await connect(cookie);
    const fw = await refreshed.hello(account.name, rw.token);
    assert.equal(fw.playerId, first.id);
    const cardView = await refreshed.waitFor('room.state', s => seatOf(s, first.id)?.namecardId === 'card-night');
    assert.equal(seatOf(cardView, first.id).nameStyleId, 'style-mint', 'saving cosmetics refreshes the existing seat on reconnect');
  });
});
