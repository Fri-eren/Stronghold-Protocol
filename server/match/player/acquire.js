// server/match/player/acquire.js — PlayerState methods: gains and merges — copy counts, acquireChess (hand, overflow
// temp queue) and the chess merge (3 copies → the elite, on a consumed deployed copy's tile or in the hand;
// the reward offer), promotion, transformation (突变细胞: a destroy, then a gain), item upgrades, reward / item offers,
// acquireItem and the item merges (2 identical → the golden item; deferred merges at the next prep start).
// Installed on PlayerState.prototype by server/match/PlayerState.js (a method container: never instantiated; `this` is
// the player state).

import { pieceDir, parseDir, mergeTile } from '../board.js';
import { MAX_OFFER_SLOTS } from './common.js';
import { onMerge } from '../botEmotes.js';
import { equipmentRecipe } from '../../../shared/equipSlots.js';

/** 特质 effect keys that manage a chess's own sell price (third season: 海沫's +1/+2 per prep end, 温蒂's fixed 3/6). */
const SELL_PRICE_EFFECTS = new Set(['SERVER_SELF_SELL_PRICE_DELTA', 'SERVER_SELF_SELL_PRICE_FIXED']);

export class PlayerAcquire {
  /** Normal copies of a base chess currently owned (board/hand/temp). */
  countCopies(baseId) {
    let n = 0;
    for (const loc of this._chessLocations()) {
      const p = loc.piece;
      if (!this.gd.isGolden(p.id) && this.gd.baseIdOf(p.id) === baseId) n++;
    }
    return n;
  }

  /** Would acquiring one more normal copy of `chessId` complete a merge? */
  completesChessMerge(chessId) {
    const rec = this.gd.chess(chessId);
    if (!rec || rec.isGolden) return false;
    const need = this.gd.mergeCount(chessId);
    if (!(need > 1) || !this.gd.goldenIdOf(chessId)) return false;
    return this.countCopies(this.gd.baseIdOf(chessId)) + 1 >= need;
  }

  /**
   * Acquire a chess (buy, reward, effect grant). Takes pool copies (normal 1, elite goldenCopies) when available,
   * merges immediately when it completes a set, otherwise stows it (hand, overflow temp). Fires onGain (for the
   * elite when a merge happened, research 01 §7 "1+1+2"). Returns the owned piece (the elite after a merge) or null.
   * @param {string} chessId
   * @param {{ source?: string, toTemp?: boolean, fromPool?: boolean, silent?: boolean }} [opts]
   */
  acquireChess(chessId, { source = 'grant', toTemp = false, fromPool = true, silent = false } = {}) {
    const rec = this.gd.chess(chessId);
    // a DIY slot is only ever this player's own 自选 piece: a slot it has not filled has no body (甄选干员) to gain
    // 规程：本局被禁的干员任何获得路径都不收（0.4.0 上游 chessExcluded，含特质/策略/机变的显式赠送与池子外棋子）。
    if (!rec || (rec.isDiy && !rec.diyFor) || this.m.chessExcluded?.(rec) === true) return null;
    const base = this.gd.baseIdOf(chessId);
    const need = rec.isGolden ? this.gd.goldenCopies : 1;
    // the shared pool, or this player's stock of a slotted 自选 piece (player/diy.js poolOf)
    const taken = fromPool ? this.poolOf(base).take(base, need, { overdraw: true }) : 0;
    const piece = this.newPiece('chess', chessId, { poolCopies: taken });
    this.round.gainedChess++;
    let owned = piece;
    if (!rec.isGolden && this.completesChessMerge(chessId)) {
      owned = this._mergeChess(base, piece);
      if (!owned) return null;
    } else {
      this.stow(piece, { allowTemp: true, toTemp });
    }
    // Only a deployment brings a summoner's placeable summons (_moveChessToBoard → grantTokensFor): a bench copy
    // keeps none (user feedback 2026-11-18: they used to appear together with the operator in the 整备区).
    this.recompute();
    if (!silent) this.m.dispatch(this, 'onGain', { piece: owned, kind: 'chess', source });
    this.recompute();
    return owned;
  }

  /**
   * 精英化 keeps the sale price (owner decision 2026-11-19: 「精锐之后是按最高售价的那个干员×2」). When the merged
   * operator's own 特质 manages its sell price (海沫 SERVER_SELF_SELL_PRICE_DELTA, 温蒂 SERVER_SELF_SELL_PRICE_FIXED),
   * the elite starts at twice the highest price among the consumed copies — never below its own catalogue price — and
   * its own 特质 continues from there: 海沫's elite gains +2 per prep end up to 8, the cap on the PRICE it already has
   * (garrisons/meta.js SERVER_SELF_SELL_PRICE_DELTA). An operator without such a 特质 keeps the catalogue price, and a
   * copy's counters go away with the copy (pieces.js sellPriceOf).
   * @param {any} elite the new elite piece
   * @param {any[]} copies the consumed normal copies
   * @param {string} baseId the normal form's chess id
   */
  _inheritSellPrice(elite, copies, baseId) {
    const rec = this.gd.chess(baseId);
    const priced = !!rec && Array.isArray(rec.garrisonIds)
      && rec.garrisonIds.some((gid) => SELL_PRICE_EFFECTS.has(this.gd.garrison(gid)?.effectKey));
    let best = 0;
    if (priced) for (const p of copies) if (p) best = Math.max(best, this.sellPriceOf(p));
    for (const p of copies) {
      if (!p) continue;
      delete this.counters[`gar:sell:fixed:${p.uid}`];
      delete this.counters[`gar:sell:delta:${p.uid}`];
    }
    const table = this.gd.sellPrice(elite.id);
    if (priced && best * 2 > table) this.counters[`gar:sell:fixed:${elite.uid}`] = best * 2;
  }

  /**
   * Merge `need` normal copies of `baseId` (the incoming, not yet stowed piece first, then temp, hand, board) into
   * the elite — PRTS 卫戍协议/帮助 §干员的获得与精锐化: "发送1名【精锐】状态的该干员至手牌区（若消耗已部署至作战区的干员，
   * 则发送至作战区对应位置）" (the user's playtest #6 follow-up confirms it). The tile (`mergeTile`): when a consumed copy
   * stood on the board the elite takes its tile and facing — of several, the one that deploys first (the left board
   * column first, top to bottom within a column — Battle.start's order) [ASSUMED]. The incoming copy is never deployed (a 突变细胞 transformation
   * destroyed its carrier before the gain: that tile is no copy's). It replaces a deployed copy, so the deploy count
   * never grows. Otherwise the elite goes to the hand, overflow temp — outside PREP too (a SETTLE merge's elite waits in
   * temp through the next prep, tempDue). The copies' equipment returns to the hand ("干员晋级后已配发装备会回收至整备区";
   * overflowing into the expandable temp queue) and an identical normal pair among it merges like any gain
   * (checkItemMerges); their summons are removed, and an elite on the board
   * gets its own summon stack (grantTokensFor: its loadout, like any deployment). Returns the elite piece,
   * or null when the recipe is invalid or there are too few normal copies.
   * @param {string} baseId
   * @param {any} incoming the acquired, not yet stowed copy (null: only owned copies)
   */
  _mergeChess(baseId, incoming) {
    const need = this.gd.mergeCount(baseId);
    const goldenId = this.gd.goldenIdOf(baseId);
    if (!(need > 1) || !goldenId) return null;
    const locs = this._chessLocations().filter((l) => !this.gd.isGolden(l.piece.id) && this.gd.baseIdOf(l.piece.id) === baseId);
    const consumed = [];
    if (incoming) consumed.push({ piece: incoming, area: 'new' });
    for (const l of locs) { if (consumed.length >= need) break; consumed.push(l); }
    if (consumed.length < need) return null;
    let copies = 0;
    const items = [];
    for (const l of consumed) {
      copies += l.piece.poolCopies || 0;
      if (l.area !== 'new') this._detach(l);
      this.removeTokensOf(l.piece.uid);
      for (const it of l.piece.items || []) items.push(it);
      l.piece.items = [];
    }
    // a new piece: this round's per-piece counters start at 0, none is carried over from the copies — a newly merged
    // elite 拉普兰德 is a new 拉普兰德 and fires +8 on its own first manual refresh this round (GitHub #169; the owner's
    // decision of 2026-10-06; pieceRoundCount)
    copies += this.poolOf(baseId).take(baseId, Math.max(0, this.gd.goldenCopies - copies), { overdraw: true });
    const elite = this.newPiece('chess', goldenId, { poolCopies: copies });
    this._inheritSellPrice(elite, consumed.map((l) => l.piece), baseId);
    // the copies are gone; a refresh dispatch that saw them still runs their 刷新时 特质 (effectsMeta.js _garrisons, #627)
    for (const l of consumed) if (l.area !== 'new') l.piece.mergedInto = elite.uid;
    const deployed = consumed.filter((l) => l.key && !this.board.has(l.key)).map((l) => ({ key: l.key, dir: pieceDir(l.piece) }));
    const toTile = (t) => { elite.dir = parseDir(t.dir) || 'RIGHT'; this.board.set(t.key, elite); return 'board'; };
    const tile = mergeTile(deployed, (r, c) => this._legal(elite, r, c));
    const where = tile ? toTile(tile) : this.stow(elite, { allowTemp: true });
    const consumedUids = consumed.map(l => l.piece.uid);
    this._inheritSubstituteCommand(elite.uid, consumedUids);
    for (const it of items) this.stow(it, { allowTemp: true });
    // the returned equipment follows the auto-merge rule like any other gain ("已拥有2件同一初始装备时…自动合并")
    this.checkItemMerges();
    // A deployed elite receives its summon stacks after the returned equipment (a benched elite brings none: its
    // deployment does, placement.js _moveChessToBoard).
    if (where === 'board') this.grantTokensFor(elite);
    this.stats.merges++;
    this.pushRewardOffer('merge');
    // (named as everyone sees the elite: a chess this player fields as its stand-in by the stand-in's name — 0.2.0 补位,
    // the owner's recall of the official mode, 2026-10-06 [ASSUMED for the ticker])
    const rec = this.gd.chess(goldenId);
    const shown = rec ? this.fieldRecord(rec) || rec : null;
    this.m.tickerFor('GOLDEN_CHAR', [this.name, shown ? shown.name : goldenId], { playerId: this.playerId });
    this.m.dispatch(this, 'onMerge', { kind: 'chess', piece: elite, baseId, consumed: consumedUids, area: where });
    onMerge(this.m, this, { kind: 'chess' }); // AI bot says "害怕" on its 3rd chess merge of a round (enabled by default; SP_BOT_EMOTES=0 silences it)
    return elite;
  }

  /** Promote a normal chess piece to its elite in place (升华, 博士投影). Takes extra pool copies when available. */
  promote(piece) {
    if (!piece || piece.kind !== 'chess' || this.gd.isGolden(piece.id)) return false;
    const goldenId = this.gd.goldenIdOf(piece.id);
    if (!goldenId) return false;
    const base = this.gd.baseIdOf(piece.id);
    const extra = Math.max(0, this.gd.goldenCopies - (piece.poolCopies || 0));
    piece.poolCopies = (piece.poolCopies || 0) + this.poolOf(base).take(base, extra, { overdraw: true });
    piece.id = goldenId;
    this.recompute();
    // an elite on the board tops its summon stacks up to the elite's deploy limit, like an elite merged onto a tile
    // (_mergeChess → grantTokensFor): 麦哲伦 / 令 3 → 4, 望 6 → 7 with their modules (0.2.0 review round 17). A bench
    // piece has no summons to reconcile: the promotion waits for the deployment (user feedback 2026-11-18).
    if ([...this.board.values()].includes(piece)) this._reconcileTokensFor(piece);
    return true;
  }

  /**
   * Transformation (突变细胞 "战斗结束后，装备者替换为高一阶的随机干员"; PRTS 卫戍协议：盟约 下半/PRTS盟约记录 备注 "生效时，原
   * 干员销毁，获得一名高一阶的随机初始干员（最高六阶）"): a destroy followed by a gain. The carrier is destroyed wherever it
   * stands — a board tile is freed (the deploy count drops), its summons are removed, its pool copies return. Its
   * equipment, the cell included, comes off first (PRTS 卫戍协议/帮助 "在失去该干员（干员出售、销毁、合并等）…时自动卸除"): to
   * the hand, overflowing into temp, auto-merging like any gain. Then `newId` is gained like any other gained operator
   * (acquireChess, onGain source 'transform'): the hand, then the expandable temp queue; it gets no summon card in the hand (only a deployment
   * brings one), and a merge it completes follows the ordinary rule (_mergeChess: the elite on a consumed deployed copy's
   * tile, else the hand — the carrier's freed tile is no copy's). Returned equipment waits in the same queue.
   * Official footage (bilibili BV1vzyVBuEN9, BV1Qkw1zMEoR; pointed out in PR #2): at the
   * next prep the carrier's tile is empty, one more deployment is left and the new operator waits in the 整备区.
   * @param {any} piece the carrier (an owned chess piece)
   * @param {string} newId chess id gained in its place
   * @returns {any} the gained piece (the elite when it completed a merge) or null
   */
  transformChess(piece, newId) {
    const loc = this.find(piece.uid);
    if (!loc || loc.piece.kind !== 'chess' || !this.gd.chess(newId) || this.m.chessExcluded?.(this.gd.chess(newId)) === true) return null;
    // Remove the original carrier, its summons, and its pool occupation.
    this._detach(loc);
    this.removeTokensOf(piece.uid);
    const items = piece.items || [];
    piece.items = [];
    this.returnCopies(piece);
    // its equipment comes off first (the returned pair auto-merges, which may free a slot for the gain)
    for (const it of items) this.stow(it, { allowTemp: true });
    this.checkItemMerges();
    // The replacement follows the ordinary acquisition path.
    const np = this.acquireChess(newId, { source: 'transform' });
    this.recompute();
    return np;
  }

  /** Normal item → golden version in place (整备). A golden occupies two shared copies and this piece
   * already occupies one, so the upgrade waits when no second copy is free. The caller keeps its charge. */
  upgradeItem(piece) {
    const rec = this.gd.item(piece.id);
    if (!rec || rec.isGolden) return false;
    const gid = rec.upgradeChessId || rec.goldenId;
    if (!gid || !this.gd.item(gid)) return false;
    // A direct upgrade spends one more copy of the shared stock — unless the piece holds none (a gift or a console
    // grant): a pure gift stays free, and a mixed one grew by exactly what it really occupied.
    const itemPool = this.m.itemPoolFor(this);
    const reserved = itemPool.occupied(piece);
    if (reserved > 0 && itemPool.left(piece.id) < 1) return false;
    if (reserved === 0) piece.itemPoolCopies = 0;
    else if (Object.hasOwn(piece, 'itemPoolCopies')) piece.itemPoolCopies = reserved + 1;
    piece.id = gid;
    this.recompute();
    return true;
  }

  /**
   * Queue a reward offer: `count` DIFFERENT chess of tier min(level + offset, maxTier) at price 0 (pick 1). Each is a
   * copy-weighted roll from the shared pool excluding the ones already drawn; a tier left without another chess tops
   * up from the tier below (user playtest #6 item 19: the official promotion reward never offers one operator twice —
   * the user's first-hand report; the normal shop's slots may repeat). The offer reserves no copies (the pick takes one).
   * The player's slotted 自选 pieces of the reward tier join the draw (player/diy.js diyStockEntries: copies left, then
   * the roll's tier — not the ordinary shop's shopLevel gate). 卫戍协议/帮助 干员晋升 names one temporary refresh one tier
   * above the 调度中心 and no separate pool; the owner decided on 2026-10-12 that the refresh includes 自选 of the newly
   * reached tier. 0.2.0 had [ASSUMED] the shop-level gate on this refresh too (DESIGN §25); §30.23 reverses that.
   * An offer built from explicit `ids` does not roll.
   */
  pushRewardOffer(source = 'merge', { tier = null, ids = null, label = null } = {}) {
    const ro = this.gd.rewardOffer();
    const t = Number.isInteger(tier) ? tier : Math.min(this.shop.level + ro.tierOffset, ro.maxTier);
    // an offer never shows one operator twice, whoever built the list (user playtest #6 item 19)
    const allowed = (id) => this.gd.chess(id) && this.m.chessExcluded?.(this.gd.chess(id)) !== true;
    let list = Array.isArray(ids) ? [...new Set(ids)].filter(allowed) : null;
    if (!list) {
      list = [];
      const fresh = (id) => !list.includes(id) && allowed(id);
      for (let i = 0; i < ro.count; i++) { // loop-cap: rewardOffer().count ≤ MAX_OFFER_SLOTS
        let id = null;
        for (let tt = t; tt >= 1 && !id; tt--) id = this.pool.roll(this.m.rngShop, { tier: tt, filter: fresh, extra: this.diyStockEntries() });
        if (id) list.push(id);
      }
    }
    if (!list.length) return null;
    const offer = { tier: t, source, label: typeof label === 'string' && label ? label : null, slots: list.slice(0, MAX_OFFER_SLOTS).map((id) => ({ kind: 'chess', id, price: ro.price, sold: false })) };
    this.offers.push(offer);
    this.dirty();
    return offer;
  }

  /**
   * Queue a free pick-one offer of items (凯瑟琳 定向投放, 娜仁图亚 见者有份); shown as shop.rewardOffer with slots of kind
   * 'item' under its `label` (the effect's name; player report #6 after 0.1.0).
   */
  pushItemOffer(ids, { source = 'effect', tier = null, label = null } = {}) {
    const list = [...new Set(Array.isArray(ids) ? ids : [])].filter((id) => this.gd.item(id) && this.m.itemPoolFor(this).canGain(id)).slice(0, MAX_OFFER_SLOTS);
    if (!list.length) return null;
    const offer = { tier: Number.isInteger(tier) ? tier : null, source, label: typeof label === 'string' && label ? label : null, slots: list.map((id) => ({ kind: 'item', id, price: 0, sold: false })) };
    this.offers.push(offer);
    this.dirty();
    return offer;
  }

  /** Item merge candidates: normal, mergeable, with a golden version. */
  _itemMergeable(id) {
    const rec = this.gd.item(id);
    if (!rec || rec.isGolden || rec.itemType !== 'EQUIP' || !rec.mergeable) return false;
    const n = Number.isInteger(rec.upgradeNum) ? rec.upgradeNum : this.gd.itemMergeCount;
    if (!(n > 1 && n < 100)) return false;
    const gid = rec.upgradeChessId || rec.goldenId;
    return !!(gid && this.gd.item(gid));
  }

  _itemLocations(id = null) {
    const out = [];
    const matches = (piece) => piece?.kind === 'item' && (id === null || piece.id === id);
    for (let i = 0; i < this.temp.length; i++) if (matches(this.temp[i])) out.push({ piece: this.temp[i], area: 'temp', idx: i });
    for (let i = 0; i < this.hand.length; i++) if (matches(this.hand[i])) out.push({ piece: this.hand[i], area: 'hand', idx: i });
    for (const holder of this.allChess()) for (const it of holder.items || []) if (id === null || it.id === id) out.push({ piece: it, area: 'equipped', holder });
    return out;
  }

  completesItemMerge(id) {
    if (!this._itemMergeable(id)) return false;
    const rec = this.gd.item(id);
    const n = Number.isInteger(rec.upgradeNum) ? rec.upgradeNum : this.gd.itemMergeCount;
    return this._itemLocations(id).length + 1 >= n;
  }

  /**
   * Acquire an item (buy, supply card, grant). Merges with an identical normal copy (hand/temp/equipped) into the
   * golden item. Third-season recipe partners also combine on gain, and the product enters the bench.
   * Returns the owned piece or null.
   * `deferMerge` (effectsMeta, while onPrepEnd is on the stack): stow it — hand, else temp — and do not merge in this
   * call, even when an identical normal copy is already owned. The next prep's start runs checkItemMerges. Nothing
   * already equipped is taken off for the fight about to start. Overflow waits in the expandable temp queue.
   * [ASSUMED] every prep-end item grant, not only Victoria's hammer (owner's decision 2026-10-04).
   * Earlier seasons let an already displayed offer overdraw and record the shortfall (#624).
   * In 规程, check stock again when the player takes an offer. The fixed gift uses `fromPool:false`.
   */
  acquireItem(itemId, { source = 'grant', toTemp = false, silent = false, deferMerge = false, requirePool = true, fromPool = true, displayed = false } = {}) {
    const rec = this.gd.item(itemId);
    if (!rec) return null;
    // Only the fixed operator-gift families can overdraw. Several unrelated strategy grants also pass
    // requirePool:false; they must retain their stock limit (for example commercial packaging).
    const regulation = this.gd.economy.regulationEquipmentStock === true;
    const unlimitedGift = !requirePool && this.gd.isUnlimitedGiftItem(itemId);
    const allowOverdraw = !regulation && displayed;
    const pool = this.m.itemPoolFor(this);
    const leftBefore = pool.left(itemId);
    const need = fromPool ? pool.need(itemId) : 0;
    if (fromPool && !unlimitedGift && !allowOverdraw && !pool.canGain(itemId)) {
      this.m.toast(this, 'warn', '装备库存不足，未获得该装备');
      return null;
    }
    // Provenance travels with the piece: a console grant / operator passive holds zero copies of the shared stock.
    let piece = this.newPiece('item', itemId, fromPool ? {} : { itemPoolCopies: 0 });
    // A prep-end grant may sit beside an identical copy until the next prep. The invariant counts only copies
    // without this mark, so the fight that is about to start is not reported as a missed merge.
    if (deferMerge) piece.deferMerge = true;
    const fusion = !deferMerge && rec.season3 ? this._itemFusion(piece, this._itemLocations()) : null;
    if (!fusion && !deferMerge && this.completesItemMerge(itemId)) {
      piece = this._mergeItem(itemId, piece);
      if (!piece) return null;
    } else if (!fusion) {
      this.stow(piece, { allowTemp: true, toTemp });
    }
    if (allowOverdraw && fromPool && !unlimitedGift) {
      const shortfall = leftBefore === Infinity ? 0 : Math.max(0, need - leftBefore);
      if (shortfall > 0) pool.owe(itemId, shortfall);
    }
    if (fusion) piece = this._fuseItems({ piece, area: 'new' }, fusion);
    this.recompute();
    if (!silent) this.m.dispatch(this, 'onGain', { piece, kind: 'item', source });
    return piece;
  }

  _itemFusion(item, owned) {
    const partners = owned.filter(loc => loc.piece !== item && !loc.piece.deferMerge);
    const recipe = equipmentRecipe(partners.map(loc => loc.piece), item, id => this.gd.item(id));
    if (!recipe) return null;
    const product = Object.values(this.gd.raw.items).find(it => !it.isGolden && it.itemType === 'EQUIP' && it.effectId === recipe.resultEffect);
    if (!product) return null;
    const partner = partners[recipe.partnerIndex];
    const pool = this.m.itemPoolFor(this);
    const fromPool = pool.occupied(item) > 0 || pool.occupied(partner.piece) > 0;
    return !fromPool || pool.canGain(product.id) ? { partner, product, fromPool } : null;
  }

  _fuseItems(incoming, { partner, product, fromPool }) {
    const consumed = [incoming, partner];
    const pool = this.m.itemPoolFor(this);
    for (const loc of consumed) {
      if (loc.area !== 'new') this._detach(loc);
      pool.repay(loc.piece.id, pool.occupied(loc.piece));
    }
    const piece = this.newPiece('item', product.id, fromPool ? {} : { itemPoolCopies: 0 });
    this.stow(piece, { allowTemp: true });
    for (const loc of consumed) {
      const holder = loc.holder || null;
      this.m.dispatchItem(this, loc.piece, holder, 'onDestroy', { item: loc.piece, holder, reason: 'fuse' });
    }
    this.stats.itemMerges++;
    this.m.dispatch(this, 'onMerge', { kind: 'item', piece, itemId: incoming.piece.id, consumed: consumed.map(loc => loc.piece.uid) });
    return piece;
  }

  _mergeItem(itemId, incoming = null) {
    const rec = this.gd.item(itemId);
    const need = Number.isInteger(rec.upgradeNum) ? rec.upgradeNum : this.gd.itemMergeCount;
    const locs = this._itemLocations(itemId);
    const consumed = incoming ? [{ piece: incoming, area: 'new' }] : [];
    for (const l of locs) { if (consumed.length >= need) break; consumed.push(l); }
    if (consumed.length < need) return null;
    for (const l of consumed) if (l.area !== 'new') this._detach(l);
    // Earlier seasons carry reservations into the golden. 规程 frees the consumed originals.
    const goldenId = rec.upgradeChessId || rec.goldenId;
    const itemPool = this.m.itemPoolFor(this);
    const occupied = consumed.reduce((n, l) => n + itemPool.occupied(l.piece), 0);
    const releasesStock = this.gd.economy.regulationEquipmentStock === true;
    if (releasesStock) itemPool.repay(itemId, occupied);
    const reserved = releasesStock ? 0 : Math.min(itemPool.need(goldenId), occupied);
    const golden = this.newPiece('item', goldenId,
      reserved === itemPool.need(goldenId) ? {} : { itemPoolCopies: reserved });
    this.stow(golden, { allowTemp: true });
    this.stats.itemMerges++;
    this.m.dispatch(this, 'onMerge', { kind: 'item', piece: golden, itemId, consumed: consumed.map((l) => l.piece.uid) });
    return golden;
  }

  /** Merge identical equipment after equips or returns. At prep start also resolve owned recipe pairs. */
  checkItemMerges({ releaseDeferred = false } = {}) {
    if (releaseDeferred) for (const { piece } of this._itemLocations()) delete piece.deferMerge;
    // Bound the work by the actual inventory, including hidden overflow and equipped items.
    // A fixed twenty-merge limit left large batches of deferred prep-end rewards unmerged.
    const limit = this.hand.length + this.temp.length + this.allChess().reduce((n, p) => n + (p.items || []).length, 0);
    for (let guard = 0; guard < limit; guard++) {
      if (releaseDeferred && this.gd.regulationBondDraw) {
        const owned = this._itemLocations();
        let fused = false;
        for (const loc of owned) {
          if (!this.gd.item(loc.piece.id)?.season3) continue;
          const fusion = this._itemFusion(loc.piece, owned);
          if (!fusion) continue;
          this._fuseItems(loc, fusion);
          fused = true;
          break;
        }
        if (fused) continue;
      }
      const counts = new Map();
      const scan = (p) => { if (p && p.kind === 'item' && this._itemMergeable(p.id)) counts.set(p.id, (counts.get(p.id) || 0) + 1); };
      for (const p of this.hand) scan(p);
      for (const p of this.temp) scan(p);
      for (const holder of this.allChess()) for (const it of holder.items || []) scan(it);
      let did = false;
      for (const [id, n] of counts) {
        const rec = this.gd.item(id);
        const need = Number.isInteger(rec.upgradeNum) ? rec.upgradeNum : this.gd.itemMergeCount;
        if (n >= need) { if (this._mergeItem(id, null)) did = true; break; }
      }
      if (!did) return;
    }
  }
}
