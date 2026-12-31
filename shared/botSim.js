// shared/botSim.js — where a match's AI battle simulation runs (DESIGN §14, SP_BOT_SIM=host).
//
// The room's host browser simulates the AI teams' battles (it already has the sim loaded for its own field); the server
// only hands out battle specs and reads the results back. This module is the pure policy: given who is in the room and
// who is connected, it names the executor — or says the match has to pause (sealed: the caller writes one checkpoint)
// and wait, or that the room ran out of humans and may be released.
//
// Rules (product owner, 2026-10-30):
//   * the executor is the host while the host is in the room and connected — a dead-but-spectating host still runs it
//     (a host often dies before the others);
//   * the host offline → the first connected human in seat order takes over; the host dying changes nothing;
//   * the host left the room → same hand-over;
//   * no connected human → pause and seal (a reconnect resumes on the next sync);
//   * no human left in the room at all → the room may be released.
// Bots and spectators never execute. An AI-handled human seat is still simulated by the server (it is not a bot), and
// a `ps.botSim === false` seat (a browser that announced it cannot run a Worker) is skipped.

/** Whether this seat may run the match's AI battles. */
export function canRunBotSim(seat) {
  return !!seat
    && !seat.isBot
    && !seat.spectator
    && !seat.left
    && seat.connected === true
    && seat.botSim !== false;
}

/**
 * Decide who runs the AI simulation.
 * @param {{ hostId?: string|null, seats?: Array<{ playerId: string, isBot?: boolean, spectator?: boolean, left?: boolean, connected?: boolean, botSim?: boolean }> }} room
 * @returns {{ executorId: string|null, paused: boolean, release: boolean }}
 *   `executorId` the seat that simulates the AI battles (null: none), `paused` the match must pause and seal a
 *   checkpoint, `release` no human is left in the room (dispose it once its state is written).
 */
export function botSimPlan({ hostId = null, seats = [] } = {}) {
  const list = Array.isArray(seats) ? seats.filter((s) => s && typeof s.playerId === 'string' && s.playerId) : [];
  const humans = list.filter((s) => !s.isBot && !s.spectator);
  const release = !humans.some((s) => !s.left);
  const host = hostId ? list.find((s) => s.playerId === hostId) : null;
  if (canRunBotSim(host)) return { executorId: host.playerId, paused: false, release };
  const next = list.find((s) => canRunBotSim(s));
  if (next) return { executorId: next.playerId, paused: false, release };
  // nobody can run it: with humans still in the room, freeze and wait for a reconnect
  return { executorId: null, paused: !release, release };
}
