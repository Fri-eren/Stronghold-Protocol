// shared/botSim.js — who runs a match's AI battle simulation (SP_BOT_SIM=host) and what happens when that seat goes
// away: hand over to another connected human, pause and seal when nobody is connected, release when the room empties.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botSimPlan, canRunBotSim } from '../../shared/botSim.js';
import { MatchBotSim } from '../../server/match/match/botSim.js';

const seat = (playerId, extra = {}) => ({ playerId, connected: true, ...extra });
const room = (seats, hostId) => ({ hostId, seats });

test('the host runs it while it is in the room and connected — being dead changes nothing', () => {
  const plan = botSimPlan(room([seat('host'), seat('p2')], 'host'));
  assert.deepEqual(plan, { executorId: 'host', paused: false, release: false });
  assert.equal(canRunBotSim(seat('host', { alive: false })), true);
});

test('the host offline hands it to the first connected human in seat order', () => {
  const seats = [seat('host', { connected: false }), seat('p2', { connected: false }), seat('p3'), seat('p4')];
  assert.equal(botSimPlan(room(seats, 'host')).executorId, 'p3');
});

test('the host leaving the room hands it over too', () => {
  const seats = [seat('host', { left: true }), seat('p2'), seat('p3')];
  assert.deepEqual(botSimPlan(room(seats, 'host')), { executorId: 'p2', paused: false, release: false });
});

test('with no connected human the match pauses (and seals) instead of dropping the AI', () => {
  const seats = [seat('host', { connected: false }), seat('p2', { connected: false })];
  assert.deepEqual(botSimPlan(room(seats, 'host')), { executorId: null, paused: true, release: false });
});

test('once every human has left, the room may be released', () => {
  assert.equal(botSimPlan(room([seat('host', { left: true }), seat('p2', { left: true })], 'host')).release, true);
  assert.equal(botSimPlan(room([], 'host')).release, true);
});

test('bots, spectators and a browser that cannot run a Worker never execute', () => {
  const seats = [seat('host', { isBot: true }), seat('spec', { spectator: true }), seat('p3', { botSim: false }), seat('p4')];
  assert.equal(botSimPlan(room(seats, 'host')).executorId, 'p4');
  assert.equal(canRunBotSim(null), false);
  assert.equal(canRunBotSim(seat('x', { botSim: false })), false);
  assert.equal(canRunBotSim(seat('x', { connected: false })), false);
});

// ---- the match methods: delegation bookkeeping (server/match/match/botSim.js) ----------------------------------

function fakeMatch({ seats, hostId = 'host' } = {}) {
  const sent = [];
  const applied = [];
  const local = [];
  const checkpoints = [];
  const timers = [];
  return {
    sent, applied, local, checkpoints, timers,
    match: Object.assign(new MatchBotSim(), {
      botSimDelegate: true, disposed: false, ended: false, requireCs: false,
      roomCode: 'TEST', round: 1, phase: 'prep', battlePrefix: 'm1', hostId,
      order: seats.map((s) => ({ playerId: s.id, isBot: !!s.bot, spectator: !!s.spectator, left: !!s.left, connected: s.connected !== false, seat: s.seat ?? 0 })),
      players: new Map(seats.map((s) => [s.id, { playerId: s.id, isBot: !!s.bot, seat: s.seat ?? 0, connected: s.connected !== false, left: !!s.left }])),
      _botSimTasks: new Map(), _botSimSeq: 0, botSimExecutorId: null, _botSimSealed: false,
      onAudit() {}, log: { info() {} },
      scaled: (ms) => ms,
      later: (ms, fn) => { const t = { ms, fn, cleared: false }; timers.push(t); return t; },
      cancelTimer: (t) => { t.cleared = true; },
      sendTo: (playerId, msg) => { sent.push({ playerId, msg }); return true; },
      onCheckpoint: (reason) => checkpoints.push(reason),
      _botSimApply: (task, result) => applied.push({ task, result }),
      _botSimRunLocally: (task) => local.push(task),
    }),
  };
}

const bot = (id, seat = 1) => ({ id, bot: true, seat });
const human = (id, seat = 0, extra = {}) => ({ id, seat, ...extra });

test('the host delegates and an answer is applied once', () => {
  const { match, sent, applied } = fakeMatch({ seats: [human('host'), human('p2'), bot('bot1')] });
  match.syncBotSimExecutor();
  const task = match.delegateBotBattle({ playerId: 'bot1', spec: { seed: 1 }, fieldId: 'f1' });
  assert.ok(task);
  assert.equal(sent[0].playerId, 'host');
  assert.equal(sent[0].msg.t, 'b.botSim');
  assert.equal(match.onBotSimResult({ playerId: 'host' }, { taskId: task.id, result: { leaks: 0 } }), true);
  assert.equal(applied.length, 1);
  assert.equal(match.onBotSimResult({ playerId: 'host' }, { taskId: task.id, result: { leaks: 0 } }), false, 'no double apply');
  assert.equal(applied.length, 1);
});

test('a timeout runs the battle on the server and cancels it on the device', () => {
  const { match, sent, local, timers } = fakeMatch({ seats: [human('host'), bot('bot1')] });
  match.syncBotSimExecutor();
  const task = match.delegateBotBattle({ playerId: 'bot1', spec: { seed: 1 } });
  timers[0].fn();
  assert.equal(local.length, 1);
  assert.equal(sent.at(-1).msg.t, 'b.botSimCancel');
  assert.equal(match.onBotSimResult({ playerId: 'host' }, { taskId: task.id, result: { leaks: 0 } }), false);
});

test('a host disconnect hands over and cancels on the old device', () => {
  const { match, sent, local } = fakeMatch({ seats: [human('host'), human('p2', 2), bot('bot1')] });
  match.syncBotSimExecutor();
  match.delegateBotBattle({ playerId: 'bot1', spec: { seed: 1 } });
  match.order[0].connected = false;
  match.players.get('host').connected = false;
  match.syncBotSimExecutor();
  assert.equal(match.botSimExecutorId, 'p2');
  assert.equal(sent.at(-1).msg.t, 'b.botSimCancel');
  assert.equal(local.length, 0, 'the new executor gets the next battle');
});

test('nobody connected pauses and seals exactly one checkpoint', () => {
  const { match, checkpoints } = fakeMatch({ seats: [human('host', 0, { connected: false }), human('p2', 2, { connected: false }), bot('bot1')] });
  assert.equal(match.syncBotSimExecutor().paused, true);
  assert.deepEqual(checkpoints, ['bot-sim-sealed']);
  match.syncBotSimExecutor();
  assert.equal(checkpoints.length, 1);
  match.order[0].connected = true;
  match.players.get('host').connected = true;
  assert.equal(match.syncBotSimExecutor().executorId, 'host');
  assert.equal(match._botSimSealed, false);
});

test('an errored answer makes the server run the battle itself', () => {
  const { match, local } = fakeMatch({ seats: [human('host'), bot('bot1')] });
  match.syncBotSimExecutor();
  const task = match.delegateBotBattle({ playerId: 'bot1', spec: { seed: 1 } });
  assert.equal(match.onBotSimResult({ playerId: 'host' }, { taskId: task.id, error: true }), false);
  assert.equal(local.length, 1);
});

test('another seat cannot answer for the executor', () => {
  const { match, applied } = fakeMatch({ seats: [human('host'), human('p2', 2), bot('bot1')] });
  match.syncBotSimExecutor();
  const task = match.delegateBotBattle({ playerId: 'bot1', spec: { seed: 1 } });
  assert.equal(match.onBotSimResult({ playerId: 'p2' }, { taskId: task.id, result: {} }), false);
  assert.equal(match.onBotSimResult({ playerId: 'bot1' }, { taskId: task.id, result: {} }), false);
  assert.equal(applied.length, 0);
});
