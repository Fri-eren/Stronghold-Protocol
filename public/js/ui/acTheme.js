// 卫戍协议终端主题（2026-11 主题包）: which variant skin the match UI wears, and where its official sprites are.
// A theme build sets <html data-ac-terminal-theme="…"> (js/ui/acTerminalTheme.js, imported from index.html); the plain
// build has no attribute and every component keeps its default look. The skins are the event's own
// [uc]ac_s_closur (「全能的」可露希尔) and [uc]ac_n_iron (乌萨斯齐心团) packs, copied 1:1 into img/official/hub/ac/theme/.
// Components read the id when they mount (a theme never changes during a match).

export const AC_THEME = Object.freeze({ CLOSURE: 'ac_s_closur', URSUS: 'ac_n_iron' });

// Closure's clips are grouped for its existing shop and banner hooks.
export const THEME_VOICE_LINES = Object.freeze({
  start: ['CN_001', 'CN_002', 'CN_003'],
  perfect: ['CN_004', 'CN_005'],
  imperfect: ['CN_006', 'CN_007'],
  bossRound: ['CN_008'],
  hiddenRound: ['CN_009'],
  promo: ['CN_010', 'CN_011'],
  buy: ['CN_012', 'CN_013'],
  upgrade: ['CN_014', 'CN_017'],
  countdown: ['CN_018'],
  elite: ['CN_019'],
  bond: ['CN_020'],
  freeze: ['CN_021'],
});

// ac_n_iron rows from activity_table.autoChessData.skinSoundPreviewDict and skinVoiceTriggerDataDict.
export const URSUS_VOICE = {
  start: { clips: ['CN_001', 'CN_002', 'CN_003'], probability: 1, cd: 0, priority: 1 },
  perfect: { clips: ['CN_004', 'CN_005'], probability: 0.8, cd: 200, priority: 5 },
  imperfect: { clips: ['CN_006', 'CN_007'], probability: 0.8, cd: 200, priority: 8 },
  bossRound: { clips: ['CN_008'], probability: 1, cd: 0, priority: 2 },
  hiddenRound: { clips: ['CN_009'], probability: 1, cd: 0, priority: 6 },
  sameOperator: { clips: ['CN_010', 'CN_011'], probability: 0.3, cd: 10, priority: 10 },
  buyLow: { clips: ['CN_012'], probability: 0.2, cd: 10, priority: 12 },
  buyHigh: { clips: ['CN_013'], probability: 0.3, cd: 10, priority: 11 },
  upgrade: { clips: ['CN_014', 'CN_017'], probability: 1, cd: 10, priority: 4 },
  countdown: { clips: ['CN_018'], probability: 0.5, cd: 0, priority: 7 },
  elite: { clips: ['CN_019'], probability: 0.4, cd: 5, priority: 9 },
  bond: { clips: ['CN_020'], probability: 1, cd: 0, priority: 3 },
  freeze: { clips: ['CN_021'], probability: 0.5, cd: 15, priority: 13 },
};

const DIR = { ac_s_closur: 'almighty_closure', ac_n_iron: 'ursus_qixintuan' };
const BASE = new URL('/assets/ui-share-20261112/img/official/hub/ac/theme/', globalThis.location?.origin || 'http://localhost').href;

/** The active theme id ('ac_s_closur' | 'ac_n_iron'), or '' for the default look. */
export function acThemeId() {
  if (typeof document === 'undefined') return '';
  const id = document.documentElement.getAttribute('data-ac-terminal-theme') || '';
  return DIR[id] ? id : '';
}

/** URL of one of the theme's sprites (`name` without .png), or '' when no theme is active. */
export function acThemeArt(name, id = acThemeId()) {
  if (id === AC_THEME.URSUS) return '/assets/ui-share-20261112/theme-library/ac_n_iron/textures/' + name + '.png';
  return DIR[id] ? `${BASE}${DIR[id]}/${name}.png` : '';
}
