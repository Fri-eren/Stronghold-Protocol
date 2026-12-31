// server/match/player/round.js — PlayerState methods: the round lifecycle the match calls — startRound (income, pending
// coins, the shop, summon stacks topped up), endPrep, eliminate (every copy back to the pool), recompute (legality,
// out-of-range summons, temp pieces into free hand slots, bonds; onActiveBonds when the set of active bonds changed),
// the bond views — and battleInput (the player's PlayerBattleInput: board units with their loadout, their 补位 mark or
// their 自选 pick, carried 联防 state, the reached layers).
// Installed on PlayerState.prototype by server/match/PlayerState.js (a method container: never instantiated; `this` is
// the player state).

import { boardOrder, pieceDir } from '../board.js';
import { assignBenchSlots } from '../../../shared/benchSlots.js';
import { computeBonds, bondSnapshot, activatedLayers, bondsWithGains, effectiveBondEffectKey, effectiveBondParams } from '../bondsMeta.js';

export class PlayerRound {
  startRound(r) {
    this.commandRoundStart(r);
    this.round = { refreshes: 0, buys: 0, sells: 0, spent: 0, gainedChess: 0, arts: 0 };
    this.consoleRoundUses = 0;
    this.pendingLayerGains = null; // settled (or lapsed) at the last SETTLE
    if (r > 1) this.shop.upgradePrice = Math.max(0, this.shop.upgradePrice - 1);
    // onIncome handlers may rewrite ev.income / ev.pending (e.g. 老鲤 withholds R1–R2 income until R3)
    const ev = { round: r, income: this.gd.income(r), pending: this.pendingFunds };
    this.pendingFunds = 0;
    this.m.dispatch(this, 'onIncome', ev);
    const nonNeg = (v) => (Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);
    this.addFunds(nonNeg(ev.income) + nonNeg(ev.pending), { reason: 'income' });
    // temp is NOT wiped here: the last prep's deadline resolved what the player could act on (endPrep); what overflowed
    // after it (battle-result grants, SETTLE merges, returned equipment) is shown and usable in this prep (tempDue).
    // Queued reward offers (a promotion's pick, a strategy's special refresh, an item offer) are kept until picked —
    // they do not lapse at the prep deadline (PRTS 卫戍协议/帮助: the temporary shop leaves its state when one is bought;
    // community report relayed by the maintainer on 2026-10-15) — so an offer left with 稍后 is shown again in this prep
    this.ready = false;
    // summon stacks removed from temp at the last prep deadline come back (PRTS 卫戍协议/帮助 §手牌区 "干员所属召唤物会于
    // 下一回合返还"); full hand ⇒ temp. Only a deployed operator owns summons (user feedback 2026-11-18)
    for (const p of this.board.values()) if (p.kind === 'chess') this.grantTokensFor(p);
    this.rollShop({ keepFrozen: true });
    this.shop.frozen = false;
    for (const s of this.shop.slots) if (s) s.frozen = false;
    this.recompute();
  }

  /**
   * Prep deadline (Match.endPrep, after the <休整期结束时> onPrepEnd effects): the temp pieces due at this prep are
   * resolved; what overflowed after Ready or during onPrepEnd stays for the next prep, which `prepsEnded` now names.
   */
  endPrep() {
    this.commandPrepEnd();
    this.resolveTemp();
    this.prepsEnded++;
    for (const uid of [...this._tempDue.keys()]) if (!this.temp.some((p) => p && p.uid === uid)) this._tempDue.delete(uid);
    // (queued reward offers stay: they last until picked, startRound)
    this.clearUnfrozenShop();
    if (!this.gd.leftoverKeptBands.includes(this.effectBandId())) this.funds = 0;
    this.ready = true;
    this.dirty();
  }

  // `effects` are kept: a 信标 gift still pending is delivered to the teammate at the next round start (builtin_gift is
  // flagged afterElimination — GitHub #86); nothing else of an eliminated player is dispatched.
  eliminate(round) {
    this.alive = false;
    this.ready = false;
    this.eliminatedRound = round;
    const all = [];
    for (const p of this.board.values()) all.push(p);
    for (const p of this.hand) if (p) all.push(p);
    for (const p of this.temp) if (p) all.push(p);
    for (const p of all) {
      this.returnCopies(p);
      if (p.kind === 'item') this.releaseItemStock(p);
      for (const it of p.items || []) this.releaseItemStock(it);
    }
    this.board.clear();
    this.hand.fill(null);
    this.temp.fill(null);
    this._tempDue.clear();
    this.offers = [];
    this.bounties = [];
    this.personalChoice = null;
    this.shop.slots = [];
    this.funds = 0;
    this.pendingFunds = 0;
    this.recompute();
  }

  recompute() {
    this.deployMap(); // a change of the deploy field (a boss round's prep) marks the legality stale
    if (this._legalityStale) this._evictIllegal();
    this._liftOutOfRange();
    // a free regular hand slot pulls a temp piece in (PRTS 卫戍协议/帮助 §手牌区 "常规手牌区出现空位时自动移入")
    this._fillHandFromTemp();
    assignBenchSlots(this.hand);
    // the states the last recompute stored: the change since then is reported once (_reportActiveBonds)
    const before = this.bonds;
    this.bonds = computeBonds(this.gd, this);
    this.dirty();
    this._reportActiveBonds(before, this.bonds);
  }

  /**
   * onActiveBonds (docs/META.md §2.2): the set of active bonds differs between `before` and `after` — every path that
   * changes what the bonds count ends in recompute (a board edit in prep: place, move, swap, withdraw; buys, sells,
   * merges, transformations, temp moves, equipment, effects, an eviction). Bonds that light up pay their owed layer
   * milestones at once (维多利亚's hammers, 远见 / 奇迹's funds — the maintainer's report of 2026-10-15). Each recompute
   * reports the difference to the previous computed state, so a handler's own recompute (a hammer's onGain) reports
   * only what changed after it, and nothing twice. Never for an eliminated player (eliminate clears the board) nor a
   * detached copy (preview.js previewPlayer).
   */
  _reportActiveBonds(before, after) {
    if (!this.alive || typeof this.m.dispatch !== 'function') return;
    if (this.m.players && this.m.players.get(this.playerId) !== this) return;
    const activated = [];
    const deactivated = [];
    for (const id of this.gd.bondIds) {
      const was = !!(before && before[id] && before[id].active);
      const is = !!(after && after[id] && after[id].active);
      if (is && !was) activated.push(id);
      else if (was && !is) deactivated.push(id);
    }
    if (activated.length || deactivated.length) this.m.dispatch(this, 'onActiveBonds', { activated, deactivated });
  }

  activatedLayers() { return activatedLayers(this.bonds); }

  /**
   * The bond states the views show (m.private bonds, m.public players[].bonds): the computed states plus the pending
   * in-battle gains of this round's finished normal battle (bondsMeta.bondsWithGains). The 联防 field fights with them too
   * (battleInput `reached`); no other rule reads them.
   */
  bondsView() { return bondsWithGains(this.bonds, this.pendingLayerGains); }

  /** The battle record for an operator, including the body it fields and its owner's loadout. */
  _battleChessInput(piece, row, col, dir = pieceDir(piece)) {
    const unit = { uid: piece.uid, kind: 'chess', chessId: piece.id, row, col, dir, items: (piece.items || []).map(i => i.id) };
    const rec = this.gd.chess(piece.id);
    const pick = this.diyPickOf(piece.id);
    if (pick) unit.diy = { charId: pick.charId, skillIndex: pick.skillIndex, uniEquipId: pick.uniEquipId };
    else if (this.fieldsStandIn(piece.id)) unit.standIn = true;
    else {
      const { skillIndex, moduleId } = this.loadoutFor(rec);
      unit.skillIndex = skillIndex;
      unit.moduleId = moduleId;
    }
    const cv = unit.standIn ? null : this.cultivationFor(rec);
    if (cv) Object.assign(unit, { potential: cv.potential, cultivate: cv.cultivate });
    const skin = this.skinIdFor(rec);
    if (skin) unit.skin = skin;
    return unit;
  }

  /**
   * `reached`: the bonds carry the layers this round's own combat reached (bondsView: the pending in-battle gains, capped
   * like settle()) — the 联防 field (unite.js; PRTS 卫戍协议/帮助 §联防阶段 "将以其阵地当前的状态", [ASSUMED] the current
   * state includes those layers, as the strip shows them). The gains stay pending: settle() adds them once.
   */
  battleInput({ side = 'L', colOffset = 0, carry = null, reached = false } = {}) {
    // a terrain change not yet followed by a recompute (a content hook at the prep end) never fields an illegal board
    this.deployMap();
    if (this._legalityStale) this.recompute();
    const units = [];
    for (const { r, c, piece } of boardOrder(this.board)) {
      if (piece.kind === 'chess') {
        const u = this._battleChessInput(piece, r, c);
        if (carry && carry.has(piece.uid)) u.carryState = carry.get(piece.uid);
        units.push(u);
      } else if (piece.kind === 'token') {
        const u = { uid: piece.uid, kind: 'token', tokenId: piece.id, row: r, col: c, dir: pieceDir(piece), ownerUid: piece.ownerUid };
        if (carry && carry.has(piece.uid)) u.carryState = carry.get(piece.uid); // 联防: { sp } (unite.js)
        units.push(u);
      }
    }
    // 规程 replacement effects can deploy bench operators without changing the frozen bond counts.
    // Include their real loadouts in the spec so browser and server simulations resolve the same bodies.
    const third = this.gd.raw.config?.season === 'act3autochess';
    // 阿戈尔-第二方向 (歌蕾蒂娅's 猎人战法 swaps the record to bondeffect_egir_2): at its upper tier the clause summons
    // the rightmost deployable bench 【阿戈尔】 operator onto the knocked-out member's tile instead of reviving it
    // (content/bonds/core.js installEgir → Battle.deployReserve). Without the bench bodies in the spec the sim finds no
    // candidate and the clause silently does nothing, so the blackboard's own threshold / summon count gate them here.
    const egirBb = third ? effectiveBondParams(this.gd, this.bondEffectOverrides, 'egirShip') : null;
    const egirSummons = !!egirBb && Number(egirBb.switch_cnt_max) > 0 && this.bonds.egirShip?.active
      && (this.bonds.egirShip?.count ?? 0) >= Number(egirBb.power_bond_char_cnt);
    const replacements = third && ((this.bonds.kazimierzShip?.count >= 6 && this.bonds.kazimierzShip?.active)
      || egirSummons
      || [...this.board.values()].some(p => this.gd.chess(p.id)?.garrisonIds?.some(id => {
        const g = this.gd.garrison(id);
        return g?.effectKey === 'act3autochess_gar_effect_switchhand_triggergar'
          || g?.bbStr?.garrison_trigger_buff_key === 'act3autochess_gar_effect_switchcharinhand[trigger]';
      })));
    if (replacements) for (const [index, piece] of this.hand.entries()) {
      if (!piece || piece.kind !== 'chess') continue;
      const reserve = { ...this._battleChessInput(piece, 0, 0), commandReserve: true, bondReserve: true, reserveSlot: piece.benchSlot ?? index };
      units.push(reserve);
    }
    return this.commandBattleInput({
      playerId: this.playerId,
      seat: this.seat,
      side,
      colOffset,
      units,
      bonds: bondSnapshot(reached ? this.bondsView() : this.bonds, (bondId) => effectiveBondEffectKey(this.gd, this.bondEffectOverrides, bondId)),
      bandId: this.effectBandId(),
      playerEffects: this.effects.filter((e) => e.battle !== false).map((e) => ({
        id: e.id, key: e.key ?? null, source: e.iconKind ?? null, params: e.params ?? null, counter: e.counter ?? null, data: e.key === 'command' ? { ...e.data } : e.data ?? null,
      })),
      deviceOverrides: { ...this.deviceOverrides },
    });
  }
}
