// server/match/match/phases.js — Match methods: the round flow up to the prep — INFO_CHECK, the strategy draft
// (BAND_DRAFT: one countdown of BAND_TURN_SECONDS per turn, 队友已选, the highlighted strategy on a timeout, skips),
// BATTLE_CHECK and ROUND_START (the round's enemies — a normal wave or the boss pairing — planned before the players'
// round start).
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { PHASE, ERR } from '../../../shared/constants.js';
import { bondBanContext } from '../../../shared/bondBans.js';
import { checkSoloRoster, soloSelectedPicks } from '../../../shared/soloSetup.js';
import { KITTED_CHARS } from '../../sim/content/kits/index.js';
import { buildNormalWave, buildBossWave } from '../waves.js';
import { pairPlayers, bossPairSalt } from '../finalAssault.js';
import { createRng, deriveSeed } from '../../sim/rng.js';
import { OK, fail, DELAYS, BAND_TURN_SECONDS } from './common.js';

/** Single-pool diagnostics and old fixtures keep their readable/writable first-group fields. */
export function installDraftFacade(stage, fields) {
  for (const field of fields) Object.defineProperty(stage, field, {
    enumerable: true,
    get() { return this.groups[0]?.[field]; },
    set(value) { if (this.groups[0]) this.groups[0][field] = value; },
  });
  return stage;
}

export class MatchPhases {
  enterInfoCheck() {
    this.phase = PHASE.INFO_CHECK;
    for (const ps of this.order) if (ps.botControlled) ps.infoReady = true;
    // solo: no time limit (the player confirms); co-op: the official 25 s guard
    this.setDeadline(this.soloUntimed ? 0 : this.gd.timer('infoCheck'), () => this.enterBandDraft());
    this.markPublic();
    for (const ps of this.order) this.markPrivate(ps);
    this.flush(true);
    this.maybeEndInfo();
  }

  maybeEndInfo() {
    if (this.phase !== PHASE.INFO_CHECK || this.setupVote || this._infoAdvanceTimer) return;
    if (this.order.every((p) => p.isBot || p.left || p.infoReady)) {
      this.setDeadline(0);
      this._infoAdvanceTimer = this.later(0, () => {
        this._infoAdvanceTimer = null;
        if (this.phase === PHASE.INFO_CHECK && !this.setupVote) this.enterBandDraft();
      });
    }
  }

  nextDraftId(kind) { return `${kind}:${this.battlePrefix}:${this.round}:${++this.draftSeq}`; }

  // Active manual pickers precede AI, autoplay and disconnected seats. Only pending turns are reordered.
  manualDraftPicker(ps) { return !!ps && ps.alive && !ps.left && ps.connected && !ps.botControlled; }

  /** The fixed pool membership persists; only the living, present seats have a turn in this stage. */
  makeDraftGroups({ shuffle = true } = {}) {
    return this.poolGroups.map(({ id, playerIds }) => {
      // Left / eliminated seats remain visible in the order (their turn is skipped) so the draft view and the
      // room's seat order stay stable; only absent PlayerStates are dropped.
      const order = playerIds.filter((pid) => !!this.players.get(pid));
      if (shuffle) {
        if (!this.isSolo) this.rngDraft.shuffle(order);
        this.prioritizeDraftOrder(order);
      }
      return { id, playerIds: playerIds.slice(), order, idx: 0, picks: {}, untimed: this.soloUntimed,
        turnDeadline: 0, turnSeconds: 0, timer: null, token: 0, done: !order.length };
    });
  }

  draftGroup(playerId = null) {
    const groups = this.draft?.groups || [];
    return playerId == null ? groups[0] || null : groups.find((g) => g.playerIds.includes(playerId)) || null;
  }

  /** Optional request metadata prevents a stale stage or a read-only other-group page being submitted. */
  draftTargetError(stage, group, { draftId, groupId } = {}) {
    if (draftId != null && draftId !== stage.id) return fail(ERR.WRONG_PHASE);
    if (!group || (groupId != null && groupId !== group.id)) return fail(ERR.BAD_TARGET);
    return null;
  }

  clearDraftGroupTimer(group) {
    this.cancel(group.timer);
    group.timer = null;
    group.turnDeadline = 0;
    group.turnSeconds = 0;
    group.token++;
  }

  syncDraftDeadline(stage) {
    // A shared public frame cannot have one current-turn countdown for multiple parallel groups.
    this.deadline = stage.groups.length === 1 ? stage.groups[0].turnDeadline || 0 : 0;
  }

  /**
   * Co-op keeps manual, connected humans ahead of AI / autoplay / offline seats inside each fixed group. With one
   * group and 「AI 队友最后选择」 off, the drawn order is left exactly as it was (the 4-player default).
   */
  prioritizeDraftOrder(order, from = 0) {
    if (!this.aiPicksLast && this.poolGroups.length <= 1) return false;
    // The room option treats every non-AI seat as human, including AI 托管 / disconnected / departed seats (the
    // option's original contract). The capacity branch's manual priority instead uses the live manual pickers.
    const humanFirst = this.aiPicksLast;
    const pending = order.slice(from);
    const manual = [];
    const automatic = [];
    for (const pid of pending) {
      const ps = this.players.get(pid);
      const first = humanFirst ? !!ps && !ps.isBot : this.manualDraftPicker(ps);
      (first ? manual : automatic).push(pid);
    }
    const next = [...manual, ...automatic];
    if (next.every((pid, i) => pid === pending[i])) return false;
    order.splice(from, pending.length, ...next);
    return true;
  }

  refreshDraftPriority(playerId = null) {
    if (this.emergencyFrozen) return;
    const d = this.phase === PHASE.BAND_DRAFT ? this.draft : this.phase === PHASE.SP_DRAFT ? this.sp : null;
    if (!d) return;
    for (const g of d.groups) {
      if (g.done || (playerId != null && !g.playerIds.includes(playerId))) continue;
      const turn = g.order[g.idx];
      if (!this.prioritizeDraftOrder(g.order, g.idx)) continue;
      if (turn === g.order[g.idx]) { this.markPublic(); continue; }
      if (this.phase === PHASE.BAND_DRAFT) this.startDraftTurn(g);
      else this.startSpTurn(g);
    }
  }


  /**
   * The strategy draft (user playtest #4 item 4): ONE countdown — every turn has the same clock, BAND_TURN_SECONDS, and
   * m.public.deadline is the current turn's end (= draft.turnDeadline; the step header and the turn indicator show the
   * same number). No separate step cap: the turns bound the step (≤ (seats + skips) × turn). AI seats pick at once. A
   * turn that runs out takes the strategy the player has highlighted (g.bandFocus) while it is free, else the default
   * (timeoutBand). Solo, and any single-human match (soloUntimed): untimed. Solo also keeps seat order and has no skip.
   */
  enterBandDraft() {
    if (this.phase !== PHASE.INFO_CHECK) return;
    if (this.soloSetup) this.soloSetup.step = 'band';
    this.phase = PHASE.BAND_DRAFT;
    // The opening is settled, so no reroll cooldown outlives this phase.
    this._rerollStartAt.clear();
    const skips = this.isSolo ? 0 : this.gd.bandDraft.skipsPerPlayer;
    const untimed = this.soloUntimed;
    const groups = this.makeDraftGroups();
    for (const g of groups) g.skipsLeft = Object.fromEntries(g.order.map((pid) => [pid, skips]));
    this.draft = installDraftFacade({
      id: this.nextDraftId('band'), groups, picks: {}, untimed,
      /** playerId → the strategy highlighted in the draft screen (g.bandFocus) */
      focus: new Map(),
    }, ['order', 'idx', 'skipsLeft', 'turnDeadline']);
    this.setDeadline(0);
    for (const g of groups) this.startDraftTurn(g);
    this.markPublic();
  }

  /**
   * The co-op room option 「AI 队友最后选择」 compatibility helper (GitHub #338). Group drafts use
   * prioritizeDraftOrder; this keeps the old single-list callers working.
   * @param {string[]} order
   * @returns {string[]}
   */
  humansFirst(order) {
    if (!this.aiPicksLast) return order;
    const bot = (pid) => !!this.players.get(pid)?.isBot;
    return [...order.filter((pid) => !bot(pid)), ...order.filter(bot)];
  }

  draftTurn(playerId = null) {
    const g = this.draftGroup(playerId);
    return g && !g.done ? g.order[g.idx] ?? null : null;
  }

  /** Real ms of one strategy-draft turn (BAND_TURN_SECONDS × timerScale). */
  bandTurnMs() { return this.scaled(BAND_TURN_SECONDS * 1000); }

  startDraftTurn(group = this.draftGroup()) {
    const d = this.draft;
    if (this.phase !== PHASE.BAND_DRAFT || !d || !group) return;
    const g = group;
    this.clearDraftGroupTimer(g);
    // Test mode: a callback held while timers are off must not expire a stale turn.
    if (this.test) this.setDeadline(0);
    while (g.idx < g.order.length) { // loop-cap: draft order (each pass advances g.idx)
      const ps = this.players.get(g.order[g.idx]);
      if (ps && ps.alive && !ps.left && !d.picks[ps.playerId]) break;
      g.idx++;
    }
    if (this.poolGroups.length > 1) this.prioritizeDraftOrder(g.order, g.idx);
    g.done = g.idx >= g.order.length;
    if (g.done) {
      this.syncDraftDeadline(d);
      this.markPublic();
      if (d.groups.every((x) => x.done) && !d.finishPending) {
        d.finishPending = true;
        this.finishBandDraft(false);
      }
      return;
    }
    const token = g.token;
    g.turnSeconds = g.untimed ? 0 : this.bandTurnMs() / 1000;
    if (!g.untimed) {
      const ms = this.bandTurnMs();
      g.turnDeadline = this.sched.now() + ms;
      const expire = () => {
        if (this.phase !== PHASE.BAND_DRAFT || this.draft !== d || token !== g.token) return;
        const pid = this.draftTurn(g.playerIds[0]);
        if (pid) this._applyBand(this.players.get(pid), this.timeoutBand(pid));
      };
      // Test mode drives a single pending group through the phase timer (g.test timers / advance). That slot holds
      // one callback, so with several parallel groups the other turns keep their own real-time timers.
      if (this.test && d.groups.filter((x) => !x.done).length <= 1) {
        this.setDeadline(ms / 1000 / (this.timerScale || 1), expire);
        g.turnDeadline = this.deadline;
      } else {
        g.timer = this.later(ms, expire);
      }
    }
    this.syncDraftDeadline(d);
    const cur = this.players.get(g.order[g.idx]);
    if (cur && cur.botControlled) this.scheduleBandBot(g);
    this.markPublic();
  }

  /** An AI seat's (or an AI 托管 seat's) turn: it picks at once (nobody waits on the AI). */
  scheduleBandBot(group = this.draftGroup()) {
    const d = this.draft;
    const g = group;
    if (!d || !g || g.done) return;
    const token = g.token;
    this.later(0, () => {
      if (this.phase !== PHASE.BAND_DRAFT || this.draft !== d || token !== g.token) return;
      const ps = this.players.get(g.order[g.idx]);
      if (!ps || !ps.botControlled) return;
      const fallback = () => {
        // an AI seat the room designated a strategy for (room.setBotBand) takes it — held for it, so still free
        const own = this.designatedBand(ps);
        if (own) { this._applyBand(ps, own, { dedupe: true }); return; }
        // a strategy a teammate already took is not selectable (队友已选): the bot re-draws, else the first free one
        let id = this.bot.pickBand(this, ps);
        for (let k = 0; k < 8 && this.bandTaken(id, ps.playerId); k++) id = this.bot.pickBand(this, ps);
        if (this.bandTaken(id, ps.playerId)) id = this.gd.bandIds().find((b) => !this.bandTaken(b, ps.playerId)) || id;
        this._applyBand(ps, id, { dedupe: true });
      };
      if (this.bot.decide?.(this, ps, { kind: 'band',
        valid: () => this.phase === PHASE.BAND_DRAFT && this.draft === d && token === g.token,
        complete: () => token !== g.token || !!this.draft?.picks[ps.playerId], fallback })) return;
      fallback();
    });
  }

  /**
   * Whether `bandId` was already picked by another player in this fixed pool group (or held for an AI seat there).
   * Cross-group repeats are legal.
   */
  bandTaken(bandId, playerId) {
    const g = this.draftGroup(playerId);
    // Single-group rooms keep the legacy stage-level picks map writable (tests and old diagnostics mutate it).
    const picks = this.poolGroups.length === 1 && this.draft?.picks ? this.draft.picks : (g?.picks || {});
    for (const [pid, id] of Object.entries(picks)) if (pid !== playerId && id === bandId) return true;
    for (const [pid, id] of this.botBands || []) {
      if (pid === playerId || id !== bandId || picks[pid]) continue;
      if (!g || g.playerIds.includes(pid)) return true;
    }
    return false;
  }

  /**
   * The designated strategies still held (room.setBotBand): bandId → the AI seat's playerId, for every AI seat that has
   * not picked yet; {} when the room designated nothing. m.public draft.reserved.
   * @returns {Record<string, string>}
   */
  reservedBands() {
    const out = {};
    const picks = this.draft?.picks || {};
    for (const [pid, id] of this.botBands || []) if (!picks[pid]) out[id] = pid;
    return out;
  }

  /** The strategy the room designated for this AI seat while it can take it, else null. */
  designatedBand(ps) {
    const id = ps && this.botBands?.get(ps.playerId);
    return id && this.gd.bandAllowed(id) && !this.bandTaken(id, ps.playerId) ? id : null;
  }

  /**
   * The strategy an automatic assignment gives `playerId` (a departing seat; a timed-out turn without a usable
   * highlight, timeoutBand): the official default 「华法琳」 while no teammate in its group holds it, else the first
   * strategy of the mode that nobody else in the group picked.
   * @param {string} playerId
   */
  defaultBand(playerId) {
    const def = this.gd.bandDraft.timeoutBandId;
    if (!this.bandTaken(def, playerId)) return def;
    return this.gd.bandIds().find((b) => !this.bandTaken(b, playerId)) || def;
  }

  /** What a turn that runs out assigns: the highlighted strategy while allowed and free, else defaultBand. */
  timeoutBand(playerId) {
    const f = this.draft && this.draft.focus instanceof Map ? this.draft.focus.get(playerId) : null;
    if (typeof f === 'string' && this.gd.bandAllowed(f) && !this.bandTaken(f, playerId)) return f;
    return this.defaultBand(playerId);
  }

  /** g.bandFocus { bandId? }: the strategy the player highlights in the draft screen. */
  bandFocus(ps, bandId, opts = {}) {
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    const d = this.draft;
    const targetError = this.draftTargetError(d, this.draftGroup(ps.playerId), opts);
    if (targetError) return targetError;
    if (!ps.alive || ps.left) return fail(ERR.ELIMINATED);
    if (d.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (!(d.focus instanceof Map)) d.focus = new Map();
    if (bandId == null) { d.focus.delete(ps.playerId); return OK; }
    if (typeof bandId !== 'string' || !this.gd.bandAllowed(bandId)) return fail(ERR.BAD_TARGET);
    d.focus.set(ps.playerId, bandId);
    return OK;
  }

  pickBand(ps, bandId, opts = {}) {
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    const targetError = this.draftTargetError(this.draft, this.draftGroup(ps.playerId), opts);
    if (targetError) return targetError;
    if (!ps.alive || ps.left) return fail(ERR.ELIMINATED);
    if (this.draft.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (this.draftTurn(ps.playerId) !== ps.playerId) return fail(ERR.NOT_YOUR_TURN);
    if (typeof bandId !== 'string' || !this.gd.bandAllowed(bandId)) return fail(ERR.BAD_TARGET);
    if (this.bandTaken(bandId, ps.playerId)) return fail(ERR.BAD_TARGET, '队友已选'); // i18n-ignore: developer detail (players see ERR_TEXT)
    this._applyBand(ps, bandId);
    return OK;
  }

  _applyBand(ps, bandId, { dedupe = false } = {}) {
    const d = this.draft;
    const g = ps && this.draftGroup(ps.playerId);
    if (!d || !g || !ps.alive || ps.left || d.picks[ps.playerId]) return;
    let id = this.gd.bandAllowed(bandId) ? bandId : this.defaultBand(ps.playerId);
    if (dedupe && this.bandTaken(id, ps.playerId)) id = this.gd.bandIds().find((b) => !this.bandTaken(b, ps.playerId)) || id;
    d.picks[ps.playerId] = id;
    g.picks[ps.playerId] = id;
    ps.bandId = id;
    ps.lp = this.gd.startLp(id);
    this.markPrivate(ps);
    this.markPublic();
    this.startDraftTurn(g);
  }

  skipBand(ps, opts = {}) {
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    const d = this.draft;
    const g = this.draftGroup(ps.playerId);
    const targetError = this.draftTargetError(d, g, opts);
    if (targetError) return targetError;
    if (this.isSolo) return fail(ERR.WRONG_PHASE, 'no skip in solo');
    if (!ps.alive || ps.left) return fail(ERR.ELIMINATED);
    if (d.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (this.draftTurn(ps.playerId) !== ps.playerId) return fail(ERR.NOT_YOUR_TURN);
    if (!(g.skipsLeft[ps.playerId] > 0)) return fail(ERR.ALREADY, 'no skip left');
    const pending = g.order.slice(g.idx + 1).filter((pid) => !d.picks[pid]);
    if (!pending.length) return fail(ERR.BAD_TARGET, 'nobody to pass to');
    const manualPending = pending.filter((pid) => this.manualDraftPicker(this.players.get(pid)));
    g.skipsLeft[ps.playerId]--;
    g.order.splice(g.idx, 1);
    g.order.push(ps.playerId);
    // With another manual player pending the skip joins their queue (AI / offline seats stay behind); as the last
    // human it goes to the very end, exactly as the 4-player rule always did.
    if (manualPending.length) this.prioritizeDraftOrder(g.order, g.idx);
    this.startDraftTurn(g);
    return OK;
  }

  finishBandDraft(timeout) {
    if (this.phase !== PHASE.BAND_DRAFT) return;
    for (const g of this.draft.groups) this.clearDraftGroupTimer(g);
    for (const ps of this.order) {
      if (!ps.alive || ps.left) continue;
      if (!this.draft.picks[ps.playerId]) {
        // One after another in seat order, so each default sees earlier assignments within its group.
        const id = this.designatedBand(ps) || this.defaultBand(ps.playerId);
        this.draft.picks[ps.playerId] = id;
        this.draftGroup(ps.playerId).picks[ps.playerId] = id;
        ps.bandId = id;
        ps.lp = this.gd.startLp(id);
      }
      this.markPrivate(ps);
    }
    void timeout;
    if (this.soloSetup) { this.enterSoloDiy(); return; }
    if (!this.isSolo && String(this.data.config?.season || '').startsWith('act3autochess')) { this.enterAllianceDiy(); return; }
    this.enterBattleCheck();
  }

  enterAllianceDiy(restored = false) {
    this.phase = PHASE.DIY_DRAFT;
    if (!restored) for (const ps of this.order) ps.ready = ps.botControlled || ps.left || !ps.alive;
    // [ASSUMED] Use the same 30-second confirmation window as the solo squad step.
    this.setDeadline(this.soloUntimed ? 0 : 30, () => this.enterBattleCheck());
    this.markPublic();
    for (const ps of this.order) this.markPrivate(ps);
    if (this.order.every(ps => ps.ready || ps.left || ps.botControlled)) this.enterBattleCheck();
  }

  allianceDiyReady(ps, roster, indices) {
    if (this.isSolo || this.phase !== PHASE.DIY_DRAFT || this.soloSetup) return fail(ERR.WRONG_PHASE);
    if (ps.ready || ps.left || !ps.alive || ps.botControlled) return fail(ERR.ALREADY);
    if (roster !== undefined || indices !== undefined) {
      const kitted = this.diyKitted || KITTED_CHARS;
      const checked = checkSoloRoster(roster, this.data, kitted);
      if (!('ok' in checked)) return fail(ERR.BAD_TARGET);
      const off = new Set([...this.staticInactiveBonds, ...this.disabledBonds]);
      const selected = soloSelectedPicks(checked.roster, indices, this.data, off, kitted, bondBanContext(this.gd));
      if (!('ok' in selected) || !ps.setDiy(selected.picks, { kitted })) return fail(ERR.BAD_TARGET);
      ps.initDiyStock(off);
    }
    ps.ready = true;
    this.markPublic();
    this.markPrivate(ps);
    if (this.order.every(p => p.ready || p.left || p.botControlled)) this.enterBattleCheck();
    return OK;
  }

  enterBattleCheck() {
    this.phase = PHASE.BATTLE_CHECK;
    this.setDeadline(this.gd.timer('battleCheck'), () => this.startRound(1), { silent: this.soloUntimed });
    this.markPublic();
  }

  startRound(r, onStart) {
    this.phase = PHASE.ROUND_START;
    this.round = r;
    this.fields = [];
    this.watchers.clear();
    this.unitePlan = null;
    this.uniteResultView = null;
    this.sp = null;
    this.wave = null;
    this.bossWaves = null;
    this.bossPairsRound = null;
    const alive = this.alivePlayers();
    // the round's enemies (shared composition, generated now so the prep preview is exact). Planned BEFORE the players'
    // round start: its recompute() checks the board on the field the player deploys on this round (deployFieldOf reads
    // the boss pairing), so R14 → R15 never re-checks a boss-field board against the normal field (user playtest #5
    // item 7). rngWaves is used only here, so the order leaves every random stream unchanged.
    const isBoss = r === this.gd.bossRound || r === this.gd.hiddenRound;
    if (isBoss) {
      this._planBossWaves();
    } else {
      this.wave = buildNormalWave(this.gd, this.rngWaves, this.factions, r);
    }
    onStart?.();
    for (const ps of alive) ps.startRound(r);
    for (const ps of alive) this.dispatch(ps, 'onRoundStart', { round: r });
    // an eliminated player's pending 信标 gift still goes to its teammate (effects flagged afterElimination; GitHub #86)
    for (const ps of this.order) {
      if (ps.alive) continue;
      try { this.dispatcher.dispatchEliminated(ps, 'onRoundStart', { round: r }); } catch (e) { this.reportError('dispatch onRoundStart (eliminated)', e); }
    }
    for (const ps of alive) ps.recompute();
    this.setDeadline(DELAYS.ROUND_START / 1000, () => this.afterRoundStart(), { silent: this.soloUntimed });
    this.markPublic();
    // eliminated humans and spectator seats scout the board of the player they follow through the round's prep, not
    // their own empty board (community report of 2026-10-06, item 56; MatchWatch._followScout)
    for (const ps of this._viewers()) this._followScout(ps);
  }

  /** The round's pairs and their templates, generated before the prep preview / board validation. */
  _planBossWaves() {
    const r = this.round;
    const hidden = r === this.gd.hiddenRound && r !== this.gd.bossRound;
    const bossId = hidden ? this.hiddenBossId : this.bossId;
    // Pairing uses an independent seeded draw, consuming no shop, wave, draft or battle randomness. The Hidden Core
    // draws its pairs and sides anew (GitHub #845: the official R15 of BV1VCXyBjEN1 p1 pairs 1-2 / 3-4 after an R14 of
    // 1-4 / 2-3; DESIGN §35.27, superseding §30.12's kept partners) from a stream of its own, so the Final Assault's
    // draw is unchanged; a player who changes half keeps the board (bossFieldPlacement mirrors it, the halves' deploy
    // maps are identical). Only the round's first plan draws anew: a re-plan after a departure in its round start, 机变
    // draft or prep (platform.js _quit) keeps the intact pairs and re-pairs the orphan, as the Final Assault does.
    const fresh = hidden && this.bossPairsRound !== r;
    const groups = pairPlayers(this.alivePlayers(), createRng(deriveSeed(this.seed, bossPairSalt(this.gd, r))), fresh ? null : this.bossPairs);
    this.bossPairs = groups.map(g => g.map(p => p.playerId));
    this.bossPairsRound = r;
    this.bossWaves = groups.map((g) => ({
      players: g.map((p) => p.playerId),
      wave: buildBossWave(this.gd, this.rngWaves, this.factions, r, { bossId, solo: this.isSolo || g.length === 1 }),
    }));
  }

  afterRoundStart() {
    if (this.gd.spRounds().includes(this.round)) this.enterSpDraft();
    else this.enterPrep();
  }
}
