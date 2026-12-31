import { uiUrl } from './assetUrls.js';

import { AC_THEME, acThemeArt, acThemeId } from './acTheme.js';

const initialSprites = {
  ready: 'ready_bg', card: 'bg_black', frame: 'chess_frame_normal', 'frame-gold': 'chess_frame_level_six',
  empty: 'bg_empty', 'funds-open': 'bg_close', 'funds-closed': 'bg_open', money: 'bg_money',
  freeze: 'frozen_bg_normal', refresh: 'refresh_bg_normal',
};

const ursusSprites = {
  'funds-open': 'btn_big_close', 'funds-closed': 'btn_big_close',
  ready: 'btn_ready', card: 'bg_back', frame: 'chess_frame_normal',
  'frame-gold': 'chess_frame_level_six', empty: 'card_empty',
  freeze: 'frozen_bg_normal', refresh: 'refresh_bg_normal', level: 'upgrade_normal',
};

export function battleAppearance(manifest) {
  const theme = acThemeId();
  const sprites = { card: 'shopCard/bg_black', frame: 'shopCard/frame_lv1', 'frame-gold': 'shopCard/frame_lv2', empty: 'shopCard/bg_empty',
    cost: 'autochess/cost_bg_1', 'cost-poor': 'autochess/cost_bg_2',
    'funds-open': 'shopPanel/bg_open_1', 'funds-closed': 'shopPanel/bg_close', money: 'shopPanel/bg_money',
    freeze: 'shopPanel/frozen_bg_normal', refresh: 'shopPanel/refresh_bg_normal', level: 'shopPanel/level', ready: 'prepReady/ready_bg' };
  return Object.entries(sprites).flatMap(([name, key]) => {
    let url;
    if (theme === AC_THEME.URSUS && ursusSprites[name]) url = acThemeArt(ursusSprites[name], theme);
    else if (!theme && initialSprites[name]) url = '/assets/ui-share-20261112/theme-library/ac_n_initial/textures/' + initialSprites[name] + '.png';
    else url = uiUrl(manifest, key);
    return url ? [`--battle-${name}:url(${JSON.stringify(url)})`] : [];
  }).join(';');
}

