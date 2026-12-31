// ui/gameLogic/settings.js — settings defaults and sanitising. Re-exported from ../gameLogic.js.

import { VOICE_LANGS, sanitizeVoiceOverrides } from '../../voicePrefs.js';
export { VOICE_LANGS } from '../../voicePrefs.js';

import { clamp, isObj } from './shared.js';
import { DEFAULT_HOTKEYS, sanitizeHotkeys } from './shortcuts.js';
import { normalizeFrameRate } from '../../frameRate.js';


// ---- settings ------------------------------------------------------------------------------------------------------

/**
 * The operator voice dubs (settings 语音语言): 'cn' 中文 (`audio.voice`, the default), 'jp' 日本語 (`audio.voiceJp`),
 * 'en' English (`audio.voiceEn`) and 'kr' 한국어 (`audio.voiceKr`), each falling back to the Chinese line it lacks
 * (public/js/audio.js voiceLine). Not tied to the interface language. `voiceNative` is the 本土语言 switch: an
 * operator who has `audio.voiceNative` speaks that dub unless their own override says otherwise.
 */

/** 显示弹药与能量数量 (0.3.1): one switch; the retired `ammoCount` / `mysticEnergy` flags are read here and never returned. */
function ammoEnergyCountOf(r) {
  if (typeof r.ammoEnergyCount === 'boolean') return r.ammoEnergyCount;
  return r.ammoCount === true || r.mysticEnergy === true;
}



/**
 * The steps of 设置 →「文字大小」 (textSize): the interface text root `--t` of css/theme.css — 'sm' is the design's own
 * sizes (`--t: 1rem`), the others lift the phone's 40 px root by a floor and grow the desktop gently. Text only: the
 * layout root `1rem` (and with it the field camera, the detail card's side and the DOM fallback board) never moves.
 */
export const TEXT_SIZES = Object.freeze(['sm', 'md', 'lg', 'xl']);

/**
 * 设置「缩放大小」 (cameraZoom, 2026-10-29): a 0–100 slider where 50 is the official framing (the size the game always had).
 * The camera image is scaled about the board's centre by cameraZoomFactor(), so 0 = 0.5× (more of the field, smaller tiles)
 * and 100 = 1.5× (a bigger board; the HUD covers a little more of the edges). Client-only, never sent; the player picks
 * what their own screen needs (phone reports: 地图太小 / 可视角度过大，干员难以精确摆放).
 */
export const CAMERA_ZOOM = Object.freeze({ min: 0, max: 100, at: 50 });
/** The image scale of a cameraZoom value: 0.5 at 0, 1 at 50 (the official framing), 1.5 at 100. */
export function cameraZoomFactor(v) {
  const n = Number(v);
  const k = Number.isFinite(n) ? Math.min(CAMERA_ZOOM.max, Math.max(CAMERA_ZOOM.min, n)) : CAMERA_ZOOM.at;
  return 0.5 + k / 100;
}

/** keys: the in-match shortcuts' key map (ui/gameLogic/shortcuts.js; settings → 快捷键). voiceLang: VOICE_LANGS.
 *  voiceNative: the 本土语言 switch (default off).
 *  textSize: TEXT_SIZES (css/theme.css `--t`, applied by ui/settings.js applyTextSize).
 *  officialDamageNumbers: show only the numbers the official game shows (upstream 0.2.5, default off).
 *  ammoEnergyCount: 设置「显示弹药与能量数量」 (0.3.1) — the rounds left / the magazine under an ammo skill's bar
 *  (PR #552) and a 秘术师's stored attack energies (PR #636), one switch; off by default: the official HUD has neither
 *  number (the maintainer's decisions of 2026-10-13 and 2026-10-15). A stored boolean wins over the retired keys.
 *  bondTimers: selected-unit timed bond readouts (#746), off by default. [ASSUMED] Convenience HUD absent from
 *  the official game; maintainer approved 2026-10-18. Stored with the other preferences in sp.pref.settings.
 *  combatMetrics: 设置「作战统计」 (PR #618) — the local damage/healing meter. **On by default** (YG, 2026-10-16);
 *  turning it off drops the corner button and leaves the hooks unattached, so a player who wants the bare official HUD
 *  gets it back from the settings modal.
 *  prepDeployFold: 设置「部署时收起商店」 — picking up a piece on the own prep board folds the shop and zooms
 *  (GitHub #602, PR #646). Default on (the 0.3.0 behaviour). Off: the pickup changes neither the shop's fold nor the
 *  camera. [ASSUMED] the label; only an explicit false turns it off (a missing or junk value stays on).
 *  fpsLimit: the render cap 0|30|60|120 (frameRate.js FRAME_RATES; 0 = uncapped, display only).
 *  officialFx: 设置「官方特效」 (0.3.0, render/vfx): 'auto' (完整 on a desktop, 精简 on a touch device — render/vfx/tier.js),
 *  'off', 'lite' (精简), 'full' (完整); only shown when effects were extracted from the local client.
 *  preload / preloadOptional / preloadVoices / preloadAllVoices / preloadSkins / preloadSkinsAll / preloadFx:
 *  independent resource scopes. The master stays off on first visit. Voices migrate from the older optional-audio
 *  choice; presets change scope flags in one update and never start a paused download.
 *  otherSkins: 设置「显示其他玩家的皮肤」 (docs/SKINS.md), ON by default — draw the appearance another player chose instead
 *  of the operator's own model. A pure client preference (never sent): off, only this player's own pieces wear a skin.
 */
export const DEFAULT_SETTINGS = Object.freeze({ bgm: 0.6, sfx: 0.8, voice: 0.8, voiceLang: 'cn', voiceNative: false, voiceOverrides: Object.freeze({}), muted: false, damageNumbers: true, officialDamageNumbers: false, ammoEnergyCount: false, fullscreenWakeLock: false, bondTimers: false, combatMetrics: true, prepDeployFold: true, cameraZoom: 50, operatorFocusZoom: true, shopFolded: null, quality: 'high', officialFx: 'auto', fpsLimit: 0, otherSkins: true, arknightsCursor: false, danmaku: false, textSize: 'sm', preload: false, preloadOptional: true, preloadVoices: true, preloadAllVoices: false, preloadSkins: true, preloadSkinsAll: false, preloadFx: true, keys: DEFAULT_HOTKEYS });
const QUALITIES = ['native', 'high', 'medium', 'low'];
/** The values of 设置「官方特效」 (render/vfx/tier.js OFFICIAL_FX). */
export const OFFICIAL_FX_MODES = Object.freeze(['auto', 'off', 'lite', 'full']);

/**
 * Sanitize persisted settings.
 * @param {any} raw
 * @returns {{ bgm: number, sfx: number, voice: number, voiceLang: 'cn'|'jp'|'en'|'kr', voiceNative: boolean, voiceOverrides: Record<string, string>, muted: boolean, damageNumbers: boolean, officialDamageNumbers: boolean, ammoEnergyCount: boolean, fullscreenWakeLock: boolean, bondTimers: boolean, combatMetrics: boolean, prepDeployFold: boolean, operatorFocusZoom: boolean, quality: 'native'|'high'|'medium'|'low', officialFx: 'auto'|'off'|'lite'|'full', otherSkins: boolean, arknightsCursor: boolean,
 *   fpsLimit: 0|30|60|120, preload: boolean, preloadOptional: boolean, preloadVoices: boolean, preloadAllVoices: boolean, preloadSkins: boolean, preloadSkinsAll: boolean, preloadFx: boolean,
 *   textSize: 'sm'|'md'|'lg'|'xl', keys: Record<'buy'|'refresh'|'freeze'|'levelUp'|'retreat'|'sell'|'ready', string> }}
 */
export function sanitizeSettings(raw) {
  const r = isObj(raw) ? raw : {};
  const vol = (v, d) => (Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, 0, 1) : d);
  return {
    bgm: vol(r.bgm, DEFAULT_SETTINGS.bgm),
    sfx: vol(r.sfx, DEFAULT_SETTINGS.sfx),
    voice: vol(r.voice, DEFAULT_SETTINGS.voice),
    voiceLang: VOICE_LANGS.includes(r.voiceLang) ? r.voiceLang : DEFAULT_SETTINGS.voiceLang,
    voiceNative: r.voiceNative === true,
    voiceOverrides: sanitizeVoiceOverrides(r.voiceOverrides),
    muted: typeof r.muted === 'boolean' ? r.muted : DEFAULT_SETTINGS.muted,
    damageNumbers: typeof r.damageNumbers === 'boolean' ? r.damageNumbers : DEFAULT_SETTINGS.damageNumbers,
    officialDamageNumbers: typeof r.officialDamageNumbers === 'boolean' ? r.officialDamageNumbers : false,
    ammoEnergyCount: ammoEnergyCountOf(r),
    bondTimers: r.bondTimers === true,
    combatMetrics: typeof r.combatMetrics === 'boolean' ? r.combatMetrics : DEFAULT_SETTINGS.combatMetrics,
    prepDeployFold: typeof r.prepDeployFold === 'boolean' ? r.prepDeployFold : true,
    // 设置「缩放大小」: an integer 0–100, 50 = the official framing (a saved 1.25 / 1.5 from the old 镜头距离 setting lands on
    // the nearest zoom, and a missing value keeps 50)
    cameraZoom: Number.isFinite(Number(r.cameraZoom))
      ? Math.min(CAMERA_ZOOM.max, Math.max(CAMERA_ZOOM.min, Math.round(Number(r.cameraZoom))))
      : DEFAULT_SETTINGS.cameraZoom,
    operatorFocusZoom: r.operatorFocusZoom !== false,
    // 手机横屏的棋盘大小 (2026-10-29): the player's 收起 choice for the shop bar, tri-state — null = never chosen, so a
    // wide, short screen starts folded (one big board) and everything else starts unfolded
    shopFolded: r.shopFolded === true ? true : r.shopFolded === false ? false : null,
    fullscreenWakeLock: typeof r.fullscreenWakeLock === 'boolean' ? r.fullscreenWakeLock : DEFAULT_SETTINGS.fullscreenWakeLock,
    otherSkins: typeof r.otherSkins === 'boolean' ? r.otherSkins : DEFAULT_SETTINGS.otherSkins,
    arknightsCursor: r.arknightsCursor === true,
    // 房间弹幕: a pure client preference (ui/roomDanmaku.js), off by default
    danmaku: r.danmaku === true,
    quality: QUALITIES.includes(r.quality) ? r.quality : DEFAULT_SETTINGS.quality,
    fpsLimit: normalizeFrameRate(r.fpsLimit),
    preload: r.preload === true,
    preloadOptional: typeof r.preloadOptional === 'boolean' ? r.preloadOptional : DEFAULT_SETTINGS.preloadOptional,
    preloadVoices: typeof r.preloadVoices === 'boolean' ? r.preloadVoices
      : typeof r.preloadOptional === 'boolean' ? r.preloadOptional : DEFAULT_SETTINGS.preloadVoices,
    preloadAllVoices: r.preloadAllVoices === true,
    // 皮肤 and 特效 default to on (DEFAULT_SETTINGS): only the master switch starts off, so a first visit caches
    // nothing until it is turned on — a saved `false` is respected either way.
    preloadSkins: typeof r.preloadSkins === 'boolean' ? r.preloadSkins : DEFAULT_SETTINGS.preloadSkins,
    preloadSkinsAll: r.preloadSkinsAll === true,
    preloadFx: typeof r.preloadFx === 'boolean' ? r.preloadFx : DEFAULT_SETTINGS.preloadFx,
    officialFx: OFFICIAL_FX_MODES.includes(r.officialFx) ? r.officialFx : DEFAULT_SETTINGS.officialFx,
    textSize: TEXT_SIZES.includes(r.textSize) ? r.textSize : DEFAULT_SETTINGS.textSize,
    keys: sanitizeHotkeys(r.keys),
  };
}
