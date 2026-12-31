// Capacity rules shared by the server and browser. See docs/PLAYER_CAPACITY.md for the fork's rules.
import { BASE_SEATS, MAX_SEATS, MAX_DRAFT_CARDS, ROOM_CAPACITIES } from './constants.js';

export { MAX_DRAFT_CARDS };

export const MIN_COOP_DRAFT_CARDS = MAX_DRAFT_CARDS;
export const GROUPED_POOL_MIN_PLAYERS = 6;
export const MAX_UNITE_ROUNDS = 5;
export const MAX_UNITE_HELPERS = MAX_UNITE_ROUNDS * 2;

/** Each fixed co-op group has its own six-card page, independent of room or living-player count. */
export function coopDraftCardCount() { return MIN_COOP_DRAFT_CARDS; }

// Seat-ordered groups of four; the last group holds the remainder (9 = 4 + 4 + 1). Return a copy so callers
// cannot alter later matches.
const POOL_GROUP_LAYOUTS = {
  6: [4, 2],
  7: [4, 3],
  8: [4, 4],
  9: [4, 4, 1],
  10: [4, 4, 2],
  11: [4, 4, 3],
  12: [4, 4, 4],
  13: [4, 4, 4, 1],
  14: [4, 4, 4, 2],
  15: [4, 4, 4, 3],
  16: [4, 4, 4, 4],
  17: [4, 4, 4, 4, 1],
  18: [4, 4, 4, 4, 2],
  19: [4, 4, 4, 4, 3],
  20: [4, 4, 4, 4, 4],
};

/** One shared pool for up to five; six or more use fixed groups of three, four or five. */
export function poolGroupSizes(players) {
  if (!Number.isInteger(players) || players < 1 || players > MAX_SEATS) throw new RangeError('invalid player count');
  if (players < GROUPED_POOL_MIN_PLAYERS) return [players];
  return POOL_GROUP_LAYOUTS[players].slice();
}

/** Every group of four (or the smaller remainder) keeps the complete original pool. */
export const poolCopyScale = (groupSize) => Math.max(1, groupSize / BASE_SEATS);

/** The opening pool-group count sets the Unite limit; later departures never lower it. */
export const uniteRoundLimit = (poolGroupCount) => Number.isInteger(poolGroupCount)
  ? Math.max(1, Math.min(MAX_UNITE_ROUNDS, poolGroupCount)) : 1;

/** Keep the original <=4 player unlock requirement; larger teams need proportionally more layers. */
export const coopHiddenLayerThreshold = (baseline, players) => Math.ceil(baseline * Math.max(1, players / BASE_SEATS));

// ----------------------------------------------------------------------------------------------------------------
// Compatibility with the 0.3.3 matchmaking capability handshake. Rooms themselves now use ROOM_CAPACITIES; the
// experimental party queue keeps its own opt-in list and capacity-version string so an older queued client is refused.
// ----------------------------------------------------------------------------------------------------------------
export const PLAYER_CAPACITIES = ROOM_CAPACITIES;
export const MAX_PLAYER_CAPACITY = MAX_SEATS;
export const PLAYER_CAPACITY_VERSION = 'capacity-3';
export const isPlayerCapacity = value => Number.isInteger(value) && PLAYER_CAPACITIES.includes(value);

/** @param {'solo'|'coop'} mode @param {object} [experimental] */
export function roomCapacity(mode, experimental) {
  if (mode === 'solo') return 1;
  const capacity = experimental && typeof experimental === 'object'
    ? Object.getOwnPropertyDescriptor(experimental, 'playerCapacity')?.value : undefined;
  return isPlayerCapacity(capacity) ? capacity : BASE_SEATS;
}
