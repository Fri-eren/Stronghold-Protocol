import { html, ResultDialog } from './components.js';
import { getUITheme, usesTerminalUI, isClosureUI, hasTerminalTheme } from './uiThemes.js';
import { InitialBattleResultCard } from './themes/initial/bannerCards.js';
import { BattleOverPopup } from './themes/initial/matchPopups.js';
import { ClosureBattleOverPopup } from './acClosureRound.js';
import { UrsusBanner } from './matchPopups.js';

export function ThemedResultDialog(props) {
  const kind = props.tone === 'red' ? 'loss' : props.tone === 'mint' ? 'perfect' : 'plain';
  if (hasTerminalTheme()) return html`<${InitialBattleResultCard} ...${props} kind=${kind} />`;
  // ursus: the theme pack's round_result prefab (iron_round_end_perfect / _miss / _done), themedResult.js stays the
  // router — the scene kernel is a dynamic import inside matchPopups.js UrsusBanner, so other profiles never load it.
  if (getUITheme() === 'ursus') return html`<${UrsusBanner} kind="ResultBanner" ...${props} leave=${300} />`;
  if (!usesTerminalUI()) return html`<${ResultDialog} ...${props} />`;
  const Component = isClosureUI() ? ClosureBattleOverPopup : BattleOverPopup;
  return html`<${Component} ...${props} kind=${kind} />`;
}
