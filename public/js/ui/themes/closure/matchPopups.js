// 「全能的」可露希尔 (closure) theme: the in-match popups, shared whole from the default theme.
//
// The 回合 / 阶段 / 作战结束 plates are the same windows in both themes (ui/themes/initial/matchPopups.js documents them,
// the official sprites and the timings), so this module forwards the default implementation and overrides only the three
// plates the closure theme draws itself (ui/acClosureRound.js), plus the extra art its preload fetches.
import { html } from '../../components.js';
import { AC_THEME, acThemeId } from '../../acTheme.js';
import { ClosureRoundPopup, ClosurePhasePopup, ClosureBattleOverPopup, preloadClosureRoundArt } from '../../acClosureRound.js';
import { RoundPopup as DefaultRoundPopup } from '../initial/matchPopups.js';
import { PhasePopup as DefaultPhasePopup } from '../initial/matchPopups.js';
import { BattleOverPopup as DefaultBattleOverPopup } from '../initial/matchPopups.js';
import { preloadPopupArt as preloadDefaultPopupArt } from '../initial/matchPopups.js';

export * from '../initial/matchPopups.js';

/**
 * Fetch the plates' sprites ahead of their first use (screens/game.js, once a match screen opens); the closure theme
 * fetches its own round-start art as well. A missing pack (no ui sprites) fetches nothing.
 */
export function preloadPopupArt() {
  if (acThemeId() === AC_THEME.CLOSURE) preloadClosureRoundArt();
  preloadDefaultPopupArt();
}

/**
 * The round-start plate: the closure theme's own round-start window, else the default one.
 * @param {{ round: number, gain?: number|null, left?: number|null, sub?: any, watching?: boolean, onDone?: Function }} props
 */
export function RoundPopup(props) {
  if (acThemeId() === AC_THEME.CLOSURE) return html`<${ClosureRoundPopup} ...${props} />`;
  return html`<${DefaultRoundPopup} ...${props} />`;
}

/**
 * A phase plate: the closure theme's faces plate for 联防, else the default one.
 * @param {{ tone?: 'mint'|'orange'|'red'|'gold', faces?: boolean, title: any, sub?: any, chev?: boolean, duration?: number, onDone?: Function }} props
 */
export function PhasePopup(props) {
  if (acThemeId() === AC_THEME.CLOSURE && props.faces) return html`<${ClosurePhasePopup} ...${props} />`;
  return html`<${DefaultPhasePopup} ...${props} />`;
}

/**
 * 作战结束 at SETTLE: the closure theme's own plate, else the default one.
 * @param {{ kind?: 'perfect'|'loss'|'plain', loss?: number, title: any, sub?: any, onDone?: Function }} props
 */
export function BattleOverPopup(props) {
  if (acThemeId() === AC_THEME.CLOSURE) return html`<${ClosureBattleOverPopup} ...${props} />`;
  return html`<${DefaultBattleOverPopup} ...${props} />`;
}
