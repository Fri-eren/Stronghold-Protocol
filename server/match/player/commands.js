import { ERR } from '../../../shared/constants.js';
import { bandCommand } from '../../../shared/bandCommand.js';
import { deployDeviceActive } from '../../../shared/deployMap.js';
import { stageForKind } from '../../../shared/stageVariant.js';
import { assignBenchSlots } from '../../../shared/benchSlots.js';
import { tileKey, canPlace, fieldTile } from '../board.js';
import { normalizeLegendEntry } from '../../sim/grid.js';
import { OK, fail } from './common.js';
import { makeCtx } from '../effectsMeta.js';
import { triggerGainEffects, runGarrisonsOf } from '../../sim/content/garrisons/meta.js';
import { N_ } from '../../../shared/i18n.js';
import { pieceBonds } from '../bondsMeta.js';

const REGULATION = 'act3autochess';
// The same strategy IDs supply the random commands for Followers and the dice.
const RANDOM_COMMAND_IDS = new Set([
  'band_amiya', 'band_emperor', 'band_qalaisa', 'band_ioleta', 'band_survive',
  'band_price', 'band_transfer', 'band_dance', 'band_copy', 'band_evolve',
  'band_takecare', 'band_shield', 'band_weakness', 'band_treasure', 'band_upgrade',
  'band_breakaway', 'band_fund', 'band_gain', 'band_prepfin', 'band_mess',
  'band_substitute', 'band_sell', 'band_support', 'band_high', 'band_equipment',
  'band_pudd', 'band_closeout', 'band_bonus', 'band_yan', 'band_mlynar',
  'band_kjerag', 'band_bond', 'band_lethania', 'band_ursus', 'band_limit',
]);
const BONDS = { band_yan: 'yanShip', band_yan2: 'yanShip', band_egir: 'egirShip', band_kazimier: 'kazimierzShip', band_lethania: 'lethaniaShip', band_ursus: 'ursusShip', band_iberia: 'iberiaShip' };
const REPEAT = new Set(['band_closeout', 'band_kazimier', 'band_lethania', 'band_ursus']);
const roundText = band => String(band?.desc || '');
const stateKey = id => `command:${id}`;
const TREASURE_TOKEN = 'command_treasure';
// aceffect_band_100 (skill_add_pos_effect_enemy) names the official visual.
const TREASURE_MODEL = 'enemy_9038_achest';

function treasureAppearance(gd) {
  const rec = gd.enemy(TREASURE_MODEL);
  return {
    name: rec?.name ?? '“模拟宝藏”', // i18n-ignore: original game entity name
    spine: rec?.spine ?? TREASURE_MODEL,
    avatar: rec?.iconId ?? TREASURE_MODEL,
  };
}

function treasureTilePassable(player, row, col) {
  const field = player.m.deployFieldOf(player);
  const stage = stageForKind(player.m.stage, field === 'normal' ? 'normal' : 'boss');
  if (!stage) return true; // Same open-board fallback as buildDeployMap.
  const [r, c] = fieldTile(field, row, col);
  const glyph = stage.rows?.[r]?.[c];
  if (!glyph || normalizeLegendEntry(glyph, (stage.legend ?? stage.tiles)?.[glyph]).pass !== 'ALL') return false;
  return !(stage.devices || []).some(d => d?.pos?.[0] === r && d.pos[1] === c
    && (d.role === 'platform' || d.role === 'mound' || d.role === 'crate')
    && deployDeviceActive(d, player.deviceOverrides));
}

export class PlayerCommands {
  commandBandId() {
    if (this.counters['command:override']) return this.counters['command:override'];
    if (this.bandId !== 'band_random') return this.bandId;
    const offer = this.counters['command:random'];
    return offer?.offerRound === this.m.round ? offer.selected : null;
  }

  effectBandId() {
    return this.commandBandId() || this.bandId;
  }

  _drawCommandCards(count, exclude = null) {
    const ids = this.gd.bandIds().filter(id => id !== exclude && RANDOM_COMMAND_IDS.has(id));
    return this.m.rngMeta.shuffle(ids).slice(0, count).map(id => ({ kind: 'command', id }));
  }

  offerCommandReplacement(count) {
    if (this.personalChoice || this.gd.raw.config?.season !== REGULATION) return false;
    const cards = this._drawCommandCards(count, this.commandBandId());
    if (!cards.length) return false;
    this.personalChoice = { id: `${this.m.battlePrefix}.command.${this.m.nextUid()}`, kind: 'command', source: 'item', round: this.m.round, cards };
    this.dirty();
    return true;
  }

  offerRoundCommand() {
    if (this.gd.raw.config?.season !== REGULATION || this.bandId !== 'band_random') return;
    const previous = this.counters['command:random'];
    if (previous?.offerRound === this.m.round || this.personalChoice) return;
    const cards = this._drawCommandCards(2);
    if (!cards.length) return;
    // 「追随者们」重新抽到的指令必须是一张全新未使用的指令：用户报告官服里「每场模拟限1次」的指令用完后，
    // 之后再次刷到同一条会直接刷新成未使用，而原实现沿用了上一轮的次数（继承剩余使用次数）。因此生成候选后
    // 清空每个候选的指令状态（stateKey），次数 uses/roundUses、冷却 readyRound、折扣 discount 一并归零。
    // 投机骰子替换指令时沿用该指令已有的使用状态。
    for (const card of cards) delete this.counters[stateKey(card.id)];
    this.counters['command:random'] = { offerRound: this.m.round, selected: null };
    this.personalChoice = { id: `${this.m.battlePrefix}.command.${this.m.nextUid()}`, kind: 'command', round: this.m.round, cards };
    this.dirty();
  }

  commandView() {
    if (this.gd.raw.config?.season !== REGULATION) return null;
    const id = this.commandBandId();
    const band = this.gd.band(id);
    const meta = bandCommand(band);
    if (meta.mode === 'passive') return null;
    const s = this.counters[stateKey(id)] || {};
    const used = s.round === this.m.round ? s.roundUses || 0 : 0;
    const text = roundText(band);
    const lifeLimit = /每场模拟限1次/.test(text) ? 1 : Infinity;
    // [ASSUMED] A command without an explicit charge count has one charge per round; resettable paid commands repeat.
    const limit = id === 'band_dance' ? 1 + Math.floor(this.m.round / 4)
      : REPEAT.has(id) ? Infinity : Number(text.match(/每回合限(\d+)次/)?.[1] || 1);
    const base = id === 'band_kazimier' ? 6 : meta.cost || 0;
    let cost = base;
    if (['band_closeout', 'band_kazimier', 'band_ursus'].includes(id)) cost = Math.max(0, base - (s.discount || 0));
    if (id === 'band_lethania') cost += s.uses || 0;
    // A rolled 不稳定要素 is already usable. 昆图斯's starting strategy still unlocks in round 4.
    const followersMess = id === 'band_mess' && this.bandId === 'band_random' && !this.counters['command:override'];
    const unlockRound = followersMess ? 1 : Number(text.match(/第(\d+)回合解锁/)?.[1] || 1);
    let reason = null;
    if (this.m.round < unlockRound || (id === 'band_egir' && this.shop.level < 4)
      || (id === 'band_rich' && this.stats.gold < 60)
      || (id === 'band_iberia' && this.gd.raw.config?.version?.id === 'act3autochess@V3_1' && (this.bonds.iberiaShip?.count || 0) < 4)) reason = N_('指令尚未解锁');
    else if ((s.uses || 0) >= lifeLimit || used >= limit) reason = N_('指令使用次数已用尽');
    else if ((s.readyRound || 0) > this.m.round) reason = N_('指令正在冷却');
    return { bandId: id, ...meta, cost, revision: s.uses || 0, round: this.m.round,
      remaining: Number.isFinite(lifeLimit) ? Math.max(0, lifeLimit - (s.uses || 0)) : Number.isFinite(limit) ? Math.max(0, limit - used) : null,
      readyRound: s.readyRound || 0, available: !reason, reason };
  }

  _commandState() {
    const id = this.commandBandId();
    const key = stateKey(id);
    return this.counters[key] || (this.counters[key] = {});
  }

  _commandCandidates({ tier = null, maxTier = this.shop.level, bond = null, exclude = null } = {}) {
    return [...this.pool.entries].filter(([, e]) => e.left > 0).map(([id]) => this.gd.chess(id))
      .filter(c => c && !c.isGolden && !c.isDiy && c.chessId !== exclude && (tier == null || c.tier === tier)
        && c.tier <= maxTier && (!bond || c.bonds?.includes(bond)));
  }

  _commandPick(options) {
    const list = this._commandCandidates(options);
    if (!list.length) return null;
    return list[Math.floor(this.m.rngMeta() * list.length)].chessId;
  }

  _commandSlot(id) {
    return { kind: 'chess', id, basePrice: this.gd.chessPrice(id), frozen: false, sold: false };
  }

  _commandEffect(kind, data) {
    const effect = { id: `command:${this.commandBandId()}:${this.m.nextUid()}`, key: 'command', battle: true,
      iconKind: 'band', iconId: this.commandBandId(), name: this.gd.band(this.commandBandId())?.effectName || this.commandBandId(),
      data: { ...data, kind, round: this.m.round } };
    this.effects.push(effect);
    return effect;
  }

  useCommand(msg) {
    const gate = this._gate(); if (gate) return gate;
    const v = this.commandView();
    if (!v || msg.bandId !== this.commandBandId() || msg.round !== this.m.round || msg.revision !== v.revision) return fail(ERR.BAD_TARGET, 'stale command');
    if (!v.available) return fail(ERR.BAD_TARGET, v.reason);
    if (this.funds < v.cost) return fail(ERR.NO_FUNDS);
    const id = this.commandBandId();
    let loc = null, slot = null;
    if (v.mode === 'drag') {
      if (v.target === 'operator') {
        loc = this.find(msg.uid);
        if (!loc || loc.piece.kind !== 'chess' || !['board', 'hand', 'temp'].includes(loc.area)) return fail(ERR.BAD_TARGET);
      } else if (v.target === 'shopChess' || v.target === 'shopItem') {
        slot = this.shop.slots[msg.slot];
        if (!slot || slot.sold || slot.kind !== (v.target === 'shopChess' ? 'chess' : 'item')) return fail(ERR.BAD_TARGET);
      // 妮芙「溃心领域」(band_dance) 的恐惧地块按官服允许放在干员所在格（用户报告：原实现必须先把干员移开，
      // 否则报无效目标）；其余地块指令（宝藏探机 band_treasure）仍然只能放在空格上。
      } else if (!Number.isInteger(msg.row) || !Number.isInteger(msg.col)
        || !canPlace(this.deployMap(), 'all', msg.row, msg.col)
        || (id !== 'band_dance' && this.board.has(tileKey(msg.row, msg.col)))
        || (id === 'band_treasure' && !treasureTilePassable(this, msg.row, msg.col))) return fail(ERR.BAD_TARGET);
    }
    const piece = loc?.piece;
    let picked = null;
    if (['band_upgrade', 'band_evolve'].includes(id) && (!this.gd.goldenIdOf(piece.id) || this.gd.isGolden(piece.id))) return fail(ERR.BAD_TARGET);
    if (id === 'band_price' && this.counters['command:itemDiscount']) return fail(ERR.BAD_TARGET, 'discount already armed');
    if (id === 'band_transfer' || id === 'band_iberia') {
      picked = this._commandPick({ maxTier: this.gd.chess(slot.id)?.tier, tier: id === 'band_transfer' ? this.gd.chess(slot.id)?.tier : null,
        bond: id === 'band_iberia' ? BONDS[id] : null, exclude: slot.id });
    } else if (id === 'band_mess') picked = this._commandPick({ tier: Math.min(6, this.gd.chess(piece.id)?.tier + 1), maxTier: 6 });
    else if (id === 'band_yan2') picked = this._commandPick({ maxTier: this.gd.chess(piece.id)?.tier, bond: BONDS[id] });
    else if (['band_egir', 'band_kazimier', 'band_lethania', 'band_ursus', 'band_yan'].includes(id)) picked = this._commandPick({ bond: BONDS[id] });
    else if (id === 'band_support') picked = this._commandPick({ tier: Math.min(6, this.shop.level + 1), maxTier: 6 });
    if (['band_transfer', 'band_iberia', 'band_mess', 'band_yan2', 'band_egir', 'band_kazimier', 'band_lethania', 'band_ursus', 'band_yan', 'band_support'].includes(id) && !picked) return fail(ERR.SOLD_OUT);
    const traitType = id === 'band_gain' ? 'SERVER_GAIN' : 'SERVER_PREP_FIN';
    if (['band_gain', 'band_prepfin'].includes(id) && !(this.gd.chessRecord?.(piece.id) || this.gd.chess(piece.id))?.garrisonIds?.some(g => this.gd.garrison(g)?.eventType === traitType)) return fail(ERR.BAD_TARGET, 'no matching trait');
    const unsoldChess = this.shop.slots.filter(s => s?.kind === 'chess' && !s.sold);
    if (['band_rich', 'band_closeout'].includes(id) && !unsoldChess.length) return fail(ERR.SOLD_OUT);
    if (id === 'band_protect') {
      const peers = this.m.alivePlayers().filter(p => p !== this && p.lp < this.lp && p.lp > 0).sort((a, b) => a.lp - b.lp || a.seat - b.seat);
      picked = peers[0]; if (!picked) return fail(ERR.BAD_TARGET);
    }
    if (id === 'band_pudd' && (this.gd.item(slot.id)?.kind?.startsWith('consume_on_equip') || this.gd.item(slot.id)?.itemType !== 'EQUIP')) return fail(ERR.BAD_TARGET);
    if (id === 'band_equipment' && !this.shop.slots.some(s => s?.kind === 'item')) return fail(ERR.BAD_TARGET);
    if (id === 'band_breakaway' && !this.hand.some(p => p?.kind === 'chess')) return fail(ERR.BAD_TARGET);
    if (id === 'band_treasure' && this.effects.some(e => e.key === 'command' && e.data.kind === 'treasure' && e.data.row === msg.row && e.data.col === msg.col)) return fail(ERR.BAD_TARGET);
    // All rejection paths precede payment and mutation. Random rolls use only the seeded match stream.
    this.spend(v.cost);
    const state = this._commandState();
    let cooldown = Number(roundText(this.gd.band(id)).match(/冷却(\d+)回合/)?.[1] || 0);
    switch (id) {
      case 'band_price': this.counters['command:itemDiscount'] = 1; break;
      case 'band_fund': {
        const n = 1 + Math.floor(this.m.rngMeta() * 6); this.addFunds(n, { reason: 'command' }); cooldown = n; break;
      }
      case 'band_transfer': case 'band_iberia': this.shop.slots[msg.slot] = this._commandSlot(picked); break;
      case 'band_upgrade': this.promote(piece); break;
      case 'band_copy': {
        const wasElite = this.gd.isGolden(piece.id);
        const items = (piece.items || []).map(it => this.newPiece('item', it.id, { itemPoolCopies: 0 }));
        const copy = this.acquireChess(piece.id, { source: 'command' });
        if (copy) for (const item of items) {
          if (!wasElite && this.gd.isGolden(copy.id)) this.stow(item, { allowTemp: true });
          else copy.items.push(item);
        }
        break;
      }
      case 'band_mess': case 'band_yan2': this.transformChess(piece, picked); break;
      case 'band_jenga': for (const b of pieceBonds(this.gd, piece, this.m.rules)) this.addLayers(b, 9, { requireActive: true, reason: 'command' }); break;
      case 'band_sell': {
        const tier = this.gd.chess(piece.id).tier;
        const bonds = Object.keys(this.bonds).filter(b => this.bonds[b]?.active);
        this.sell(piece.uid);
        for (const b of bonds) this.addLayers(b, tier, { reason: 'command' }); break;
      }
      case 'band_gain': triggerGainEffects(makeCtx(this.m, this, { key: 'command', kind: 'band' }, 'onGain'), piece); break;
      case 'band_prepfin': this._commandEffect('prepfin', { uid: piece.uid }); break;
      case 'band_protect': {
        const lost = this.lp - picked.lp; this.lp = picked.lp;
        this.addFunds(Math.min(10, lost), { reason: 'command' });
        this._commandEffect('protect', { playerId: picked.playerId, hp: lost }); break;
      }
      case 'band_egir': case 'band_kazimier': case 'band_lethania': case 'band_ursus': this.acquireChess(picked, { source: 'command' }); state.discount = 0; break;
      case 'band_yan': case 'band_support': {
        this.shop.frozen = false; this.rollShop();
        const idx = Math.max(0, this.shop.slots.findIndex(s => s?.kind === 'chess'));
        this.shop.slots[idx] = this._commandSlot(picked); break;
      }
      case 'band_high': {
        const ids = [...new Set([...this.board.values()].filter(p => p.kind === 'chess').map(p => this.gd.baseIdOf(p.id)))];
        this.shop.frozen = false; this.rollShop();
        if (ids.length) for (let i = 0; i < this.shop.slots.length; i++) if (this.shop.slots[i]?.kind === 'chess') this.shop.slots[i] = this._commandSlot(ids[i % ids.length]); break;
      }
      case 'band_equipment': {
        const idx = this.shop.slots.findIndex(s => s?.kind === 'item'); this.shop.slots[idx] = this._rollItemSlot(); break;
      }
      case 'band_rich': case 'band_closeout': {
        const list = id === 'band_closeout' ? unsoldChess : this.m.rngMeta.shuffle(unsoldChess.slice()).slice(0, this.stats.gold >= 120 ? 2 : 1);
        for (const s of list) { s.sold = true; this.acquireChess(s.id, { source: 'command' }); }
        if (id === 'band_closeout') state.discount = 0; break;
      }
      case 'band_pudd': slot.sold = true; this._commandEffect('equipment', { itemId: slot.id }); break;
      case 'band_treasure': this._commandEffect('treasure', { row: msg.row, col: msg.col, uid: this.m.nextUid() }); break;
      case 'band_dance': this._commandEffect('fear', { row: msg.row, col: msg.col }); break;
      case 'band_survive': case 'band_evolve': case 'band_shield': case 'band_breakaway': case 'band_limit': {
        const kind = { band_survive: 'revive', band_evolve: 'elite', band_shield: 'shield', band_breakaway: 'substitute', band_limit: 'cap' }[id];
        this._commandEffect(kind, { uid: piece.uid }); break;
      }
      default: this._refund(v.cost); return fail(ERR.BAD_TARGET);
    }
    state.roundUses = (state.round === this.m.round ? state.roundUses || 0 : 0) + 1;
    state.round = this.m.round; state.uses = (state.uses || 0) + 1;
    state.readyRound = this.m.round + cooldown;
    this._afterSpend(v.cost, 'command'); this.recompute(); this.m.markPublic();
    return OK;
  }

  commandRoundStart(r) {
    if (this.gd.raw.config?.season !== REGULATION) return;
    this.effects = this.effects.filter(e => e.key !== 'command' || e.data.kind === 'treasure' || e.data.round >= r);
  }

  _inheritSubstituteCommand(eliteUid, consumedUids) {
    for (const effect of this.effects) {
      const d = effect.data;
      if (effect.key === 'command' && d?.kind === 'substitute' && d.round === this.m.round
        && consumedUids.includes(d.uid)) d.uid = eliteUid;
    }
  }

  commandPrepEnd() {
    if (this.gd.raw.config?.season !== REGULATION) return;
    const id = this.commandBandId();
    const s = this._commandState();
    if (id === 'band_closeout') s.discount = (s.discount || 0) + 1;
    if (id === 'band_kazimier') s.discount = (s.discount || 0) + 2;
    for (const e of this.effects.filter(e => e.key === 'command' && e.data.round === this.m.round)) {
      if (e.data.kind === 'prepfin') {
        const p = this.find(e.data.uid)?.piece;
        if (p) runGarrisonsOf(makeCtx(this.m, this, { key: 'command', kind: 'band' }, 'onPrepEnd'), p, 'SERVER_PREP_FIN');
      } else if (e.data.kind === 'protect') {
        const peer = this.m.players.get(e.data.playerId);
        if (peer?.alive) { peer.lp += e.data.hp; peer.dirty(); }
      }
    }
  }

  commandTreasurePrepUnits() {
    return this.effects.filter(e => e.key === 'command' && e.data?.kind === 'treasure').map(({ data }) => ({
      id: data.uid, uid: data.uid, kind: 'token', side: 'ally', ownerId: this.playerId, defId: TREASURE_TOKEN,
      area: 'board', x: data.col, y: data.row, maxHp: 1, ...treasureAppearance(this.gd),
    }));
  }

  commandBattleInput(input) {
    const effects = input.playerEffects.filter(e => e.key === 'command' && (e.data.round === this.m.round || e.data.kind === 'treasure'));
    for (const e of effects) {
      const d = e.data;
      if (d.kind === 'elite') {
        const u = input.units.find(u => u.uid === d.uid);
        if (u) {
          u.chessId = this.gd.goldenIdOf(u.chessId) || u.chessId;
          if (!u.standIn && !u.diy) Object.assign(u, this.loadoutFor(this.gd.chess(u.chessId)));
        }
      }
      if (d.kind === 'equipment') for (const u of input.units) if (u.kind === 'chess' && u.items.length < this.gd.equipPerChess) u.items.push(d.itemId);
      if (d.kind === 'substitute') {
        const target = input.units.find(u => u.uid === d.uid);
        // Resolve the visual bench slots at combat start, including legacy pieces without a saved slot.
        const bench = this.hand.map(p => p && { ...p });
        assignBenchSlots(bench);
        const reserve = bench.reduce((right, p) => p?.kind === 'chess' && (!right || p.benchSlot > right.benchSlot) ? p : right, null);
        d.reserve = reserve?.uid ?? null;
        d.reserveInput = reserve && target ? { ...this._battleChessInput(reserve, target.row, target.col, target.dir), commandReserve: true } : null;
        if (d.reserveInput && !input.units.some(u => u.uid === d.reserveInput.uid)) input.units.push(d.reserveInput);
      }
      if (d.kind === 'treasure') input.units.push({ kind: 'token', tokenId: TREASURE_TOKEN, uid: d.uid, row: d.row, col: d.col,
        def: { ...treasureAppearance(this.gd), untargetable: true, stats: { maxHp: 1, atk: 0, def: 0, res: 0, cost: 0, blockCnt: 0, bat: 1, aspd: 100, respawnTime: 0 }, rangeGrid: [] } });
    }
    return input;
  }

  settleCommandEffects(result) {
    if (!result || this.gd.raw.config?.season !== REGULATION) return;
    const units = new Map((result.unitsEnd || []).map(u => [u.uid, u]));
    this.effects = this.effects.filter(e => e.key !== 'command' || e.data.kind !== 'treasure' || units.get(e.data.uid)?.alive !== false);
  }
}
