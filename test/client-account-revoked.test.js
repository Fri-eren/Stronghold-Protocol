// Account revocation on the client (public/js/net.js CLOSE_ACCOUNT_REVOKED, ui/connBanner.js): when an operator bans
// an account, resets its password or deletes it, the socket closes with 4004 and the page must stop reconnecting and
// explain why — the cookie is dead server-side, so a reconnect would only loop.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Net, CLOSE_ACCOUNT_REVOKED, errorText } from '../public/js/net.js';
import { ERR, ERR_TEXT } from '../shared/constants.js';
import { ACCOUNT_ERRORS } from '../public/js/ui/accounts.js';

/** A Net whose one socket is already open, so the next close event is the one under test. */
function opened(t) {
  const sockets = [];
  class Socket {
    constructor() { this.readyState = 0; sockets.push(this); }
    send() {}
    close(code) { this.readyState = 3; this.onclose?.({ code }); }
  }
  const net = new Net({ WebSocket: Socket });
  t.after(() => net.close());
  net.setName('Player');
  const ws = sockets[0];
  ws.readyState = 1;
  ws.onopen();
  return { net, ws, sockets };
}

for (const [reason, code] of [['banned', ERR.ACCOUNT_BANNED], ['password', ERR.ACCOUNT_SESSION_ENDED],
  ['deleted', ERR.ACCOUNT_SESSION_ENDED], ['', ERR.ACCOUNT_SESSION_ENDED]]) {
  test(`close 4004 (${reason || 'no reason'}) is final and says ${code}`, (t) => {
    const { net, ws, sockets } = opened(t);
    const errors = [];
    net.on('helloError', (error) => errors.push(error));
    ws.onclose({ code: CLOSE_ACCOUNT_REVOKED, reason });
    assert.equal(CLOSE_ACCOUNT_REVOKED, 4004);
    assert.equal(net.status, 'closed');
    assert.equal(net.lastError.code, code);
    assert.equal(net.lastError.message, ERR_TEXT[code], 'the banner shows the shared text');
    assert.equal(errors.length, 1);
    assert.equal(net.retryAt, 0);
    // no timer, and the manual reconnect APIs do not open another socket behind the player's back
    assert.equal(net._reconnectTimer, null);
    assert.equal(net._pingTimer, null);
    assert.equal(net._helloTimer, null);
    net.retryNow(); net.reconnectNow();
    assert.equal(sockets.length, 1);
  });
}

test('the panel and the banner share the ban text (one msgid, one translation)', () => {
  assert.equal(ACCOUNT_ERRORS.BANNED, ERR_TEXT.ACCOUNT_BANNED);
  assert.equal(errorText(ERR.ACCOUNT_BANNED), ERR_TEXT.ACCOUNT_BANNED);
  assert.equal(errorText(ERR.ACCOUNT_SESSION_ENDED), ERR_TEXT.ACCOUNT_SESSION_ENDED);
  assert.ok(ERR_TEXT.ACCOUNT_BANNED && ERR_TEXT.ACCOUNT_SESSION_ENDED);
});
