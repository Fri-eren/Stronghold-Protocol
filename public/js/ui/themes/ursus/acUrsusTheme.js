/**
 * 乌萨斯齐心团 theme entry (ac_n_iron).
 *
 * 与「全能的」可露希尔那套同一套机制：给 <html> 打 data-ac-terminal-theme="ac_n_iron"，
 * 其余组件用 acTheme.js 的 acThemeArt('…', 'ac_n_iron') 取图（目录 ursus_qixintuan/）。
 */

import { preloadImage } from '../../../image.js';
import { N_ } from '../../../../../shared/i18n.js';

export const AC_URSUS_ID = 'ac_n_iron';
export const AC_URSUS_ZH = N_('乌萨斯齐心团');

// 本工程把主题贴图导入在 /assets/ui-share-20261112/theme-library/ac_n_iron/textures/（tools/import-ursus-theme.mjs，
// 与 ui/acTheme.js 的 acThemeArt 同一目录）。预览页可以用 window.__AC_URSUS_ART__ 覆盖。
// 懒初始化：其他模块（acUrsusTape）在 import 期间就会调用 ursusArt，不能在顶层算。
const ART_BASE = '/assets/ui-share-20261112/theme-library/ac_n_iron/textures/';
// var：与 acUrsusTape.js 存在循环 import，装饰层可能在主题模块求值前就调用 ursusArt，
// let 会落入 TDZ，用 var（提升为 undefined）则安全。
var BASE = '';
function base() {
  if (!BASE) {
    const root = (typeof window !== 'undefined' && window.__AC_URSUS_ART__) || ART_BASE;
    const dir = root.endsWith('/') ? root : root + '/';
    BASE = new URL(dir, document.baseURI).href;
  }
  return BASE;
}

const PRELOAD = ['bg', 'bg_1', 'bg_2', 'bg_2_boss', 'bottom_bar', 'hp_bar', 'icon_hp', 'icon_rest', 'icon_battle',
  'icon_boss', 'count_num_back', 'count_num_front', 'round_plus', 'round_end_desc', 'tag_round_boss',
  'tag_round_end_miss', 'tag_round_end_perfect', 'font_ac_s_iron_1', 'mask_screen', 'matte', 'matte_glow',
  'btn_ready', 'btn_ready_light', 'btn_cancel', 'icon_cancel', 'btn_check_player_normal', 'btn_check_enemy',
  'matte_grey', 'bg_deco', 'bg_deco_grey', 'char', 'char_grey', 'bottom_deco', 'bottom_deco_grey',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function ursusArt(name) { return base() + name + '.png'; }

export function preloadUrsusArt() {
  if (typeof Image !== 'function') return;
  for (const n of PRELOAD) preloadImage(ursusArt(n));
}

export function applyUrsusTheme(root = document.documentElement) {
  root.setAttribute('data-ac-terminal-theme', AC_URSUS_ID);
}

export async function installUrsusTheme() {
  if (typeof document === 'undefined') return;
  if (window.__AC_URSUS__) return;
  applyUrsusTheme();
  preloadUrsusArt();
  const { installUrsusTape } = await import('./acUrsusTape.js');
  installUrsusTape();
  window.__AC_URSUS__ = { id: AC_URSUS_ID, art: ursusArt, preload: preloadUrsusArt };
}

// 接入约定：宿主（js/ui/uiThemes.js 的 startUITheme）在选定 ursus profile 后调用 preloadUrsusArt()；
// 装饰层 installUrsusTheme()（危险条纹/徽记/冲压字）不在对局 HUD 里自动挂——官方对局截图里没有这层，
// 需要时由页面自己调用。这里不做顶层自动安装，避免 import 即改 DOM。
