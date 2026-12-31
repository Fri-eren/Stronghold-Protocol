// server/match/match/botSim.js — Match methods: a bot's battle simulated on a human player's device (DESIGN §14,
// Match option `botSimDelegate`, env SP_BOT_SIM=host, off by default).
//
// The room's host browser runs the AI teams' battles with the same deterministic sim it already has loaded for its own
// field; the server builds the spec (the server's layout, seed and tick cap), sends it as one `b.botSim` frame and
// applies the answer as if it had simulated the field itself. Which seat executes is shared/botSim.js's policy
// (`botSimPlan`): the host while it is in the room and connected — a dead host still runs it — then the first
// connected human; with nobody connected the match pauses and seals one checkpoint to wait for a reconnect; with no
// human left the room is released by its owner (the lobby), not here.
//
// A task is live only while its executor is still that seat and the battle is still running. A timeout, a hand-over,
// a leaving executor, an errored or invalid answer make the match run that battle itself (`_botSimTakeOver`), and the
// task is dropped so a late or repeated answer is ignored — never applied twice. A dropped task is cancelled on the
// device (`b.botSimCancel`) so a stale simulation does not hold the browser's Worker.
//
// The two ends the match must provide: `_botSimApply(task, result)` (write the battle's outcome into the field, as the
// server-run path would) and `_botSimRunLocally(task)` (simulate it here instead). Both are called at most once per
// task; this module owns only the delegation bookkeeping.
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { botSimPlan } from '../../../shared/botSim.js';

/** Wall-clock ms an executor has to answer one delegated AI battle before the server runs it itself. */
export const BOT_SIM_TIMEOUT_MS = 15000;

export class MatchBotSim {
  /** The seat that runs the AI battles now (null when the match is paused for a reconnect). */
  botSimExecutor() {
    const plan = botSimPlan({ hostId: this.hostId || null, seats: this.botSimSeats() });
    return plan.executorId;
  }

  /** One seat row per player, in seat order, in the shape shared/botSim.js reads. */
  botSimSeats() {
    return (this.order || []).map((ps) => ({
      playerId: ps.playerId,
      isBot: !!ps.isBot,
      spectator: !!ps.spectator,
      left: !!ps.left,
      connected: !!ps.connected,
      botSim: ps.botSim !== false,
    }));
  }

  /**
   * Re-evaluate who executes (after a connect, a disconnect, a leave or a host change). Hands the live tasks over,
   * cancels them on the old device, or pauses the match and seals one checkpoint when nobody is connected.
   * @returns {{ executorId: string|null, paused: boolean, release: boolean }}
   */
  syncBotSimExecutor() {
    if (!this.botSimDelegate || this.disposed || this.ended) return { executorId: null, paused: false, release: false };
    const plan = botSimPlan({ hostId: this.hostId || null, seats: this.botSimSeats() });
    const next = plan.executorId;
    if (next !== this.botSimExecutorId) {
      for (const task of this._botSimTasks.values()) this._dropBotSimTask(task, next ? 'handover' : 'offline');
      this.botSimExecutorId = next;
      if (next) {
        this.onAudit?.('match.botSimExecutor', { executor: next });
        // the paused match resumes through the match's own offline resume; the new executor gets the next battle
      }
    }
    if (plan.paused && !this._botSimSealed) {
      this._botSimSealed = true;
      this._sealForBotSim();
    } else if (!plan.paused && this._botSimSealed) {
      this._botSimSealed = false;
    }
    return plan;
  }

  /** Pause + one checkpoint, so a host reconnect can continue instead of replaying from the last periodic save. */
  _sealForBotSim() {
    this.onAudit?.('match.botSimSealed', { round: this.round, phase: this.phase });
    this.log.info?.(`[match ${this.roomCode}] AI simulation paused: no player connected, sealed a checkpoint`);
    try { this.onCheckpoint?.('bot-sim-sealed'); } catch { /* a failed checkpoint must not stop the pause */ }
  }

  /**
   * Offer one AI battle to the current executor.
   * @param {{ playerId: string, spec: object, fieldId?: string, tickCap?: number }} o the bot seat and the battle spec
   * @returns {null|object} the task, or null when the server should simulate it itself
   */
  delegateBotBattle({ playerId, spec, fieldId = null, tickCap = null }) {
    if (!this.botSimDelegate || this.disposed || this.ended || this.requireCs) return null;
    if (!spec || typeof spec !== 'object') return null;
    const executor = this.botSimExecutorId || this.botSimExecutor();
    if (!executor) return null;
    const ps = this.players?.get(playerId);
    if (!ps || !ps.isBot) return null;
    const task = {
      id: `${this.battlePrefix}.${this.round}.${ps.seat}.${++this._botSimSeq}`,
      playerId, fieldId, spec, executor, timer: null, settled: false,
    };
    this._botSimTasks.set(task.id, task);
    task.timer = this.later(this.scaled(BOT_SIM_TIMEOUT_MS), () => this._botSimTimeout(task));
    if (!this.sendTo(task.executor, { t: 'b.botSim', taskId: task.id, playerId, spec, ...(tickCap ? { tickCap } : {}) })) {
      this._dropBotSimTask(task, 'unsent');
      return null;
    }
    this.log.info?.(`[match ${this.roomCode}] AI ${playerId} battle → ${task.executor}`);
    return task;
  }

  /**
   * The executor answered (C2S b.botSimResult): apply it, or take the battle over when the answer is unusable.
   * @returns {boolean} whether the answer was accepted
   */
  onBotSimResult(ps, msg) {
    const task = msg && this._botSimTasks.get(String(msg.taskId || ''));
    if (!task || !ps || ps.playerId !== task.executor || task.settled) return false;
    if (msg.error === true) { this._botSimTakeOver(task); return false; }
    if (!msg.result || typeof msg.result !== 'object') { this._botSimTakeOver(task); return false; }
    task.settled = true;
    this._dropBotSimTask(task, 'done', { cancel: false });
    this.onAudit?.('match.botSimResult', { playerId: task.playerId, executor: task.executor, fieldId: task.fieldId });
    this._botSimApply(task, msg.result);
    return true;
  }

  _botSimTimeout(task) {
    if (task.settled) return;
    this.onAudit?.('match.botSimTimeout', { playerId: task.playerId, executor: task.executor });
    this._botSimTakeOver(task);
  }

  /** The server runs that battle itself (a timeout, a hand-over, a leaving executor, an invalid answer). */
  _botSimTakeOver(task) {
    if (task.settled) return;
    task.settled = true;
    this._dropBotSimTask(task, 'takeover');
    this.onAudit?.('match.botSimTakeOver', { playerId: task.playerId, executor: task.executor });
    this._botSimRunLocally(task);
  }

  /** Remove a task; `cancel` also tells the device to drop the work (a settled answer needs no cancel). */
  _dropBotSimTask(task, reason, { cancel = true } = {}) {
    if (!task) return;
    if (task.timer != null) { try { this.cancelTimer?.(task.timer); } catch { /* already fired */ } task.timer = null; }
    this._botSimTasks.delete(task.id);
    if (cancel && task.executor) {
      this.sendTo?.(task.executor, { t: 'b.botSimCancel', taskId: task.id });
      this.onAudit?.('match.botSimCancel', { playerId: task.playerId, executor: task.executor, reason });
    }
  }
}
