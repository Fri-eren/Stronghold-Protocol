// 「全能的」可露希尔 (closure) theme: the leader plates and the run's end, shared whole from the default theme.
//
// Both themes draw the same 最终攻势 / 隐秘核心已解锁 / 结局 plates (ui/themes/initial/bossPlates.js documents them, the
// art and the timings), so this module forwards the default implementation and overrides only FinalAssaultPlate, which the
// closure theme shows with its own cue. Keeping one implementation means a fix or a sprite change lands in both themes,
// and the art preloaded by uiThemes.js (preloadBossPlateArt) is the art these plates read.
import { html } from '../../components.js';
import { AC_THEME, acThemeId } from '../../acTheme.js';
import { ClosureFinalAssaultCue } from '../../acClosureBoss.js';
import { FinalAssaultPlate as DefaultFinalAssaultPlate } from '../initial/bossPlates.js';

export * from '../initial/bossPlates.js';

/**
 * 最终攻势: the closure theme's own cue, else the default plate.
 * @param {{ rows: { player: any, lp: number }[], total: number, bossId?: string|null, myId?: string|null, onDone?: Function }} props
 */
export function FinalAssaultPlate(props) {
  if (acThemeId() === AC_THEME.CLOSURE) return html`<${ClosureFinalAssaultCue} ...${props} />`;
  return html`<${DefaultFinalAssaultPlate} ...${props} />`;
}
