// shared/cosmetics.js — 名片 / 名字外观 catalogues (P2, 2026-10-29).
//
// The account record keeps `namecardId` and `nameStyleId`; the ids are validated against these lists on the server (an
// unknown id is refused, never stored) and the client renders the entry it finds. The art is a PLACEHOLDER for now:
// `art: null` draws a generated gradient tile (ui/accounts.js), and replacing the art later is one field per entry — no
// protocol change. Ids are stable forever: they are what the account stores, so renaming a card must keep its id.

import { N_ } from './i18n.js';

/** @typedef {{ id: string, name: string, group: string|null, art: string|null, tint: string }} CosmeticEntry */

export const NAME_CARD_DEFAULT = 'default';
export const NAME_STYLE_DEFAULT = 'default';
export const UI_THEME_IDS = Object.freeze(['initial', 'closure', 'ursus']);
export const isUITheme = (value) => UI_THEME_IDS.includes(value);

/** 名片 (the banner behind the name in the lobby, the seat card and the result screen). */
export const NAME_CARDS = Object.freeze([
  Object.freeze({ id: NAME_CARD_DEFAULT, name: N_('默认名片'), group: null, art: null, tint: 'linear-gradient(135deg, #101614, #1b2723)' }),
  Object.freeze({ id: 'card-star', name: N_('☆超新星☆'), group: N_('☆超新星☆'), art: null, tint: 'linear-gradient(135deg, #3a1030, #d04a8a 60%, #ffd6e8)' }),
  Object.freeze({ id: 'card-hunt', name: N_('追迹者'), group: N_('荒野追猎'), art: null, tint: 'linear-gradient(135deg, #2b1a10, #8a5a2b 60%, #f0d9a8)' }),
  Object.freeze({ id: 'card-raid', name: N_('突击队'), group: N_('荒野追猎'), art: null, tint: 'linear-gradient(135deg, #1a2226, #2f6f5a 60%, #9fe3c8)' }),
  Object.freeze({ id: 'card-night', name: N_('夜航'), group: N_('荒野追猎'), art: null, tint: 'linear-gradient(135deg, #0d1424, #26407a 60%, #b8d0ff)' }),
]);

/** 名字外观 (the name's colour and decoration in the same places). */
export const NAME_STYLES = Object.freeze([
  Object.freeze({ id: NAME_STYLE_DEFAULT, name: N_('默认名字'), group: null, art: null, tint: null }),
  Object.freeze({ id: 'style-gold', name: N_('鎏金'), group: N_('名字外观'), art: null, tint: 'linear-gradient(90deg, #ffe9a8, #e0a800)' }),
  Object.freeze({ id: 'style-mint', name: N_('薄荷'), group: N_('名字外观'), art: null, tint: 'linear-gradient(90deg, #b6ffe4, #35d9a5)' }),
  Object.freeze({ id: 'style-ice', name: N_('霜蓝'), group: N_('名字外观'), art: null, tint: 'linear-gradient(90deg, #d6f0ff, #4aa8ff)' }),
]);

const has = (list, id) => list.some((entry) => entry.id === id);
/** True when `id` names a card the server knows (null/undefined = keep). */
export const isNameCardId = (id) => id === undefined || id === null || has(NAME_CARDS, id);
/** True when `id` names a name style the server knows. */
export const isNameStyleId = (id) => id === undefined || id === null || has(NAME_STYLES, id);
/** The entry the account's id names, or the default one (an id the catalogue lost falls back, never breaks a screen). */
export const nameCardOf = (id) => NAME_CARDS.find((entry) => entry.id === id) || NAME_CARDS[0];
export const nameStyleOf = (id) => NAME_STYLES.find((entry) => entry.id === id) || NAME_STYLES[0];
