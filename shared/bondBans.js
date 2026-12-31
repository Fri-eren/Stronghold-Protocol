// shared/bondBans.js — how a match's disabled-bond set removes an operator from the pools.
//
// 第一、二期 (「卫戍协议：盟约」): an operator leaves every pool iff ALL of its bonds are disabled (research 01 §A2).
// 第三期 (「卫戍协议：规程」): the official rule changed (PRTS 入门协议剧情 + PRTS 规程页「开始模拟」+ the community
// measurements quoted in docs/design/third-port.md): a core bond (核心盟约) that is greyed removes EVERY operator of
// that bond; an operator with several core bonds stays while at least one of them is lit; only an operator WITHOUT a
// core bond falls back to "all of its add-on bonds greyed". So the same disabled set removes far more operators than
// the legacy rule did.
//
// The version's rule comes from config.version.rules.bondDraw; a data set without it keeps the legacy behaviour.
// Pure: no Node APIs, shared by the server (pools, DIY stock) and the browser (the 自选编队 marks).

export const REGULATION_BOND_DRAW = 'regulation';
export const CORE_FIRST_OPERATOR_RULE = 'core-first';

/**
 * The match-opening operator exclusion rule, or null for the legacy seasons.
 * @param {any} config the version's config.json
 * @returns {Readonly<{ operatorRule: 'core-first' }>|null}
 */
export function bondBanRule(config) {
  const version = config && typeof config === 'object' ? config.version : null;
  const rules = version && typeof version === 'object' ? version.rules : null;
  // 0.4.0 上游同一开关：config.version.rules.bondDraw = 'regulation'（第三期）；第一、二期没有它，保持联合判定。
  if (!rules || rules.bondDraw !== REGULATION_BOND_DRAW) return null;
  return Object.freeze({ operatorRule: CORE_FIRST_OPERATOR_RULE });
}

/**
 * The { rule, isCore } context operatorBondBanned() takes, from anything shaped like the GameData view (a version
 * config plus bond(id) lookups) — the server's GameData and the browser's game-data helper both qualify.
 * @param {{ config?: any, bond?: (id: string) => any }|null|undefined} gd
 */
export function bondBanContext(gd) {
  return Object.freeze({ rule: bondBanRule(gd?.config), isCore: (id) => !!gd?.bond?.(id)?.isCore });
}

/**
 * Whether an operator leaves the card pool under the match's bond bans.
 * @param {string[]|undefined} bonds the operator's bond ids
 * @param {Set<string>} off every disabled bond id this match (drawn + the mode's static list)
 * @param {{ operatorRule: string }|null} rule bondBanRule() of the version
 * @param {(bondId: string) => boolean} isCore whether a bond id is a core bond
 * @returns {boolean}
 */
export function operatorBondBanned(bonds, off, rule, isCore) {
  const list = Array.isArray(bonds) ? bonds : [];
  if (!list.length) return false;
  if (!rule || rule.operatorRule !== CORE_FIRST_OPERATOR_RULE) return list.every((b) => off.has(b));
  const core = list.filter((b) => isCore(b));
  if (core.length) return core.every((b) => off.has(b));
  return list.every((b) => off.has(b));
}
