import { PHASE, ERR } from '../../../shared/constants.js';
import { checkSoloRoster, soloSelectedPicks, soloSlotIds } from '../../../shared/soloSetup.js';
import { bondBanContext } from '../../../shared/bondBans.js';
import { KITTED_CHARS } from '../../sim/content/kits/index.js';
import { bannedChessFor, createPoolGroups } from '../pool.js';
import { OK, fail } from './common.js';

export class MatchSoloSetup {
  initSoloSetup(bans) {
    if (!this.isSolo || !String(this.data.config?.season || this.data.config?.version?.id || '').startsWith('act3autochess')) return bans;
    // 规程抽取（0.4.0 上游）：pool.js 已经按 floor(核心数/2) 分成两组（10 → 5/5，极速 8 → 4/4），奇数余数保持激活。
    const fallback = this.gd.bondIds.filter(id => this.gd.bond(id)?.isCore && this.gd.bond(id)?.weight > 0 && !bans.staticOff.includes(id));
    const groups = Array.isArray(bans.choice?.groups) && bans.choice.groups.flat().length
      ? bans.choice.groups.map((g) => [...g])
      : [fallback.slice(0, Math.floor(fallback.length / 2)), fallback.slice(Math.floor(fallback.length / 2), Math.floor(fallback.length / 2) * 2)];
    const roster = { 5: [], 6: [] };
    for (const tier of [5, 6]) for (const id of soloSlotIds(this.data, tier)) {
      const pick = this.order[0]?.diy?.[id];
      if (pick) roster[tier].push(pick);
    }
    this.soloSetup = { groups, selected: 0,
      baseOff: bans.staticOff, addon: bans.drawn.filter(id => !this.gd.bond(id)?.isCore), roster, rosterSaved: false, step: 'info' };
    for (const ps of this.order) ps.setDiy({});
    return this.soloBans();
  }

  soloBans() {
    const s = this.soloSetup;
    const coreOff = s.groups[1 - s.selected];
    const drawn = [...coreOff, ...s.addon].sort();
    const staticOff = s.baseOff;
    const off = new Set([...staticOff, ...drawn]);
    // Official 第三期 rule (shared/bondBans.js "core first"): a greyed core bond removes every operator of it and only
    // an operator without a core bond falls back to "all of its add-on bonds greyed". The earlier owner rule ("any
    // disabled bond excludes") removed more operators than the official mode does.
    const banned = bannedChessFor(this.gd, off);
    return { drawn, staticOff, banned };
  }

  rebuildSoloPools() {
    // Older solo snapshots stored the operator-ban union in staticInactiveBonds.
    if (Array.isArray(this.soloSetup?.baseOff)) this.staticInactiveBonds = this.soloSetup.baseOff.slice();
    this.poolGroups = createPoolGroups(this.gd, this.order, { banned: this.bannedChess });
    this.playerPools = new Map(this.poolGroups.flatMap(g => g.playerIds.map(id => [id, g.pool])));
    this.pool = this.poolGroups[0].pool;
  }

  chooseSoloBonds(ps, group, revision) {
    if (!this.soloSetup || this.phase !== PHASE.INFO_CHECK || ps !== this.order[0] || ps.infoReady) return fail(ERR.WRONG_PHASE);
    if (![0, 1].includes(group) || revision !== this.setupRevision) return fail(ERR.BAD_TARGET);
    this.soloSetup.selected = group;
    const bans = this.soloBans();
    this.disabledBonds = bans.drawn;
    this.staticInactiveBonds = bans.staticOff;
    this.bannedChess = bans.banned;
    this.rebuildSoloPools();
    const off = new Set([...bans.staticOff, ...bans.drawn]);
    for (const player of this.order) { player.initDiyStock(off); this.markPrivate(player); }
    this.markPublic();
    return OK;
  }

  enterSoloDiy() {
    this.phase = PHASE.DIY_DRAFT;
    this.soloSetup.step = 'diy';
    this.setDeadline(this.soloUntimed ? 0 : 30, () => this.confirmSoloDiy(this.order[0], { 5: [], 6: [] }));
    this.markPublic();
    for (const ps of this.order) this.markPrivate(ps);
    if (this.order[0]?.botControlled) this.later(0, () => { if (this.phase === PHASE.DIY_DRAFT) this.confirmSoloDiy(this.order[0], { 5: [], 6: [] }); });
  }

  setSoloRoster(ps, roster) {
    if (!this.soloSetup || this.phase !== PHASE.DIY_DRAFT || ps !== this.order[0]) return fail(ERR.WRONG_PHASE);
    const result = checkSoloRoster(roster, this.data, this.diyKitted || KITTED_CHARS);
    if (!('ok' in result)) return fail(ERR.BAD_TARGET);
    this.soloSetup.roster = result.roster;
    this.soloSetup.rosterSaved = true;
    this.markPrivate(ps);
    return OK;
  }

  confirmSoloDiy(ps, indices) {
    if (!this.soloSetup || this.phase !== PHASE.DIY_DRAFT || ps !== this.order[0]) return fail(ERR.WRONG_PHASE);
    const off = new Set([...this.staticInactiveBonds, ...this.disabledBonds]);
    const result = soloSelectedPicks(this.soloSetup.roster, indices, this.data, off, this.diyKitted || KITTED_CHARS, bondBanContext(this.gd));
    if (!('ok' in result)) return fail(ERR.BAD_TARGET);
    if (ps.isBot) {
      if (Object.keys(result.picks).length) return fail(ERR.BAD_TARGET);
    } else if (!ps.setDiy(result.picks, { kitted: this.diyKitted || KITTED_CHARS })) {
      return fail(ERR.BAD_TARGET);
    }
    ps.initDiyStock(off);
    this.soloSetup.step = 'done';
    this.markPrivate(ps);
    this.enterBattleCheck();
    return OK;
  }
}
