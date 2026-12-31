import { N_ } from './i18n.js';
// Compat shim (stronghold-ui-hub package) — install ONLY when the target has no shared/randomMode.js, and copy it to
// public/shared/randomMode.js as well (the browser's /shared/ is that mirror in some setups).
// 无限火力 (a random mode of the original deployment) needs server support (room.setRandom). Without it the hub hides
// the 无限火力 entry by itself (lobby.js CAN_FIREPOWER); these values only let the module load — they are never shown.
/**
 * 无限火力 is OFF until the server implements it: shared/protocol.js has no `room.setRandom`, server/lobby.js has no
 * room `random`/`variant` state, and `room.create` takes neither field — so the mode could be picked but never played,
 * and every 模式分支 click failed with 无效的请求 (BAD_MSG). Flip this to true together with that server work; the lobby
 * entry and the room's variant switch read it (lobby.js CAN_FIREPOWER, room.js RoomOptions).
 */
export const RANDOM_MODE_ENABLED = false;

export const RANDOM_MODE = Object.freeze({
  totalRounds: 0,
  endurance: Object.freeze({ totalRounds: 0, leaders: [] }),
  marathon: Object.freeze({ totalRounds: 0, leaders: [] }),
  rounds: Object.freeze({ leaders: [] }),
  unsupported: true,
});
export const RANDOM_MODE_NAME = N_('无限火力');
