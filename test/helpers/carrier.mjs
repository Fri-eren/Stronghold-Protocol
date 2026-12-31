// test/helpers/carrier.mjs — 装备/整备区用例通用的「承载干员」。
//
// 第三期起有 规程（核心盟约两组禁选）：一局里被禁核心盟约的干员从任何获得路径都不收，server/match/match/infra.js
// 的 chessExcluded 让 acquireChess 直接返回 null。用例原先直接取「数据里第一个可见、非精锐、无召唤物的干员」，
// 一旦命中的是被禁的那名（seed 7 + band_amiya 下是折光/lethaniaShip），整条用例就在 null 上 TypeError。
// 这里按数据顺序跳过被禁的候选 —— chessExcluded 是纯判断（不下场、不占库存），所以挑人没有副作用。

/** 本局能获得的普通干员记录（按 data/chess.json 的顺序，跳过被 规程 禁选的）。 */
export function carrierRecords(ps, chess) {
  const out = [];
  for (const record of Object.values(chess)) {
    if (!record.visible || record.isGolden || record.tokens?.length) continue;
    if (ps.m?.chessExcluded?.(record) === true) continue;
    out.push(record);
  }
  return out;
}

/** 本局能获得的第一名普通干员记录。 */
export function carrierChess(ps, chess) {
  const [first] = carrierRecords(ps, chess);
  if (!first) throw new Error('no acquirable chess: every visible candidate is excluded by the mode rules');
  return first;
}

/** 获得一名承载干员（整备区空闲时进手牌），返回棋子。 */
export function acquireCarrier(ps, chess) {
  const record = carrierChess(ps, chess);
  const piece = ps.acquireChess(record.chessId, { fromPool: false, silent: true });
  if (!piece) throw new Error('carrier ' + record.chessId + ' could not be acquired');
  return piece;
}
