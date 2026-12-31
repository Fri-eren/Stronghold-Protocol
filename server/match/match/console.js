// server/match/match/console.js — Match method: g.console, the in-match developer console's grants
// (public/js/ui/console.js). One grant intent at a time; the server stays authoritative for the room's opt-in
// (room.console.enable → Match.consoleEnabled), valid ids and the preparation area.
//
// A grant uses the same primitives the shop uses (acquireChess / acquireItem / addLayers), never a shortcut into the
// state: a piece lands in a hand slot the player could also have bought, an item in the visible hand, and bond layers
// obey BOND_LAYER_CAP through addLayers. The ticker tells every teammate and spectator that a grant happened.
import { PHASE, ERR } from '../../../shared/constants.js';
import { msg } from '../../../shared/i18n.js';
import { OK, fail } from './common.js';

export class MatchConsole {
  /**
   * g.console { kind: 'chess' | 'item' | 'bond' | 'funds' | 'round' | 'end', id?, amount? }.
   * @param {import('../PlayerState.js').PlayerState} ps
   */
  consoleGrant(ps, kind, id, amount) {
    if (!this.consoleEnabled) return fail(ERR.BAD_MSG, 'console is disabled for this match');
    if (!ps || ps.isBot || ps.left || !ps.alive) return fail(ERR.ELIMINATED);
    if (this.phase === PHASE.LOBBY || this.phase === PHASE.RESULT || this.ended || this.disposed) return fail(ERR.WRONG_PHASE);
    if (kind === 'funds') {
      const n = Math.trunc(Number(amount));
      if (!Number.isFinite(n) || n < 0) return fail(ERR.BAD_TARGET, 'funds must be a non-negative integer');
      ps.addFunds(n - ps.funds, { reason: 'console' });
      ps.consoleRoundUses++; ps.consoleTotalUses++;
      ps.dirty();
      this.markPrivate(ps);
      return OK;
    }
    if (kind === 'round') {
      const n = Math.trunc(Number(amount));
      if (!(n >= 1)) return fail(ERR.BAD_TARGET, 'round must be >= 1');
      const res = this._testRound(ps, n);
      if (!(res && res.error)) { ps.consoleRoundUses++; ps.consoleTotalUses++; }
      return res;
    }
    if (kind === 'end') return this.consoleEndRound();
    let grantedName;
    let grantedAmount = null;
    let granted;
    if (kind === 'bond') {
      if (!this.gd.bond(id) || !Number.isInteger(amount) || amount <= 0) return fail(ERR.BAD_TARGET, 'bond amount must be a positive integer');
      const added = ps.addLayers(id, amount, { reason: 'console' });
      if (!(added > 0)) return fail(ERR.BAD_TARGET, 'bond is already at the layer limit');
      grantedName = this.gd.bond(id).name || id;
      grantedAmount = added;
      granted = true;
    } else if (kind === 'chess') {
      const rec = ps.gd.chess(id);
      // a filled 自选 slot resolves through this player's view; an empty slot has no body to grant
      const base = rec && ps.gd.chess(ps.gd.baseIdOf(id));
      if (!rec || rec.isHidden || !base || base.isHidden
        || (rec.isDiy ? !rec.diyFor || !base.diyFor : !(rec.visible || rec.isGolden) || base.isDiy || !base.visible)) {
        return fail(ERR.BAD_TARGET, 'unknown operator');
      }
      grantedName = rec.name || id;
      granted = !!ps.acquireChess(id, { source: 'console', fromPool: false });
    } else if (kind === 'item') {
      const rec = this.gd.item(id);
      if (!rec || rec.isDiy || rec.isHidden) return fail(ERR.BAD_TARGET, 'unknown equipment');
      grantedName = rec.name || id;
      if (!ps.hand.some((p) => !p) && !ps.temp.some((p) => !p)) return fail(ERR.HAND_FULL);
      granted = !!ps.acquireItem(id, { source: 'console', fromPool: false });
    } else return fail(ERR.BAD_MSG);
    if (!granted) return fail(ERR.HAND_FULL, 'console grant could not fit in the preparation area');

    ps.consoleRoundUses++;
    ps.consoleTotalUses++;
    this.tickerText(grantedAmount == null
      ? msg('{name}博士通过控制台获得了{item}', { name: ps.name, item: grantedName })
      : msg('{name}博士通过控制台获得了{item} {n} 层', { name: ps.name, item: grantedName, n: grantedAmount }), 2);
    ps.dirty();
    return OK;
  }

  /**
   * 结束本回合 (console 「结束本回合」): finish every live field of this round at once. A client field is taken over by
   * the server; in 休整期 it fires the prep deadline instead, which is the round's own transition.
   */
  consoleEndRound() {
    if (this.phase === PHASE.LOBBY || this.phase === PHASE.RESULT || this.ended || this.disposed) return fail(ERR.WRONG_PHASE);
    if (this.phase === PHASE.PREP) { this.prepDeadline(); return OK; }
    if (this.phase === PHASE.ROUND_START) { this.setDeadline(0); this.enterPrep(); return OK; }
    let n = 0;
    for (const f of this.fields || []) {
      if (!f || f.done) continue;
      n++;
      if (f.mode === 'client' && f.cc) this._runOnServer(f, 'console');
      else this._fieldDone(f);
    }
    return n ? OK : fail(ERR.WRONG_PHASE);
  }
}
