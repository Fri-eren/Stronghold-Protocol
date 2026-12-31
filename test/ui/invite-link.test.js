// 邀请链接 (2026-10-29): ?room=CODE is parsed at boot (main.js parseRoomParam → ui.pendingJoin) and auto-joined once the
// player has entered and the socket is online — no lobby dialog, since 密钥加入 is gone from the hub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoomParam } from '../../public/js/screens/lobby.js';
import { ROOM_CODE_LEN } from '../../shared/constants.js';

const code = (n) => 'A'.repeat(n);

test('invite links: ?room=CODE is normalised, malformed or short codes are ignored', () => {
  assert.equal(parseRoomParam('?room=' + code(ROOM_CODE_LEN)), code(ROOM_CODE_LEN));
  assert.equal(parseRoomParam('?room=ab12'), 'AB12', 'upper-cased');
  assert.equal(parseRoomParam('?room=%20' + code(ROOM_CODE_LEN) + '%20'), code(ROOM_CODE_LEN), 'trimmed');
  assert.equal(parseRoomParam('?room=' + code(ROOM_CODE_LEN - 1)), null, 'too short');
  assert.equal(parseRoomParam('?room=' + code(ROOM_CODE_LEN + 3)), null, 'too long');
  assert.equal(parseRoomParam('?room=AB-12'), null, 'not alphanumeric');
  assert.equal(parseRoomParam(''), null);
  assert.equal(parseRoomParam('?x=1'), null);
});
