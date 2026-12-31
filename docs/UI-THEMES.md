# Imported terminal, Closure and Ursus UI

The 2026-11-12 user-supplied `ac-ui-share-20261112.zip` supplies the art, fonts, Spine figure,
theme selector and visual components. Its 2,302 source-file checksums were verified before integration.
Source rights and notices remain in [ui-share-NOTICE.md](ui-share-NOTICE.md).

New browsers default to **卫戍协议终端**. The login screen's bottom-right **UI 切换** button above resource preload selects
the terminal, Closure or **乌萨斯齐心团**. Selection is saved
to `sp.ui-theme.v1` only after the chosen assets have been verified, then reloads the page.
A change in another tab does not restyle a running match.

The themes use the original grey **交流** plate, its white robot and chevrons, as requested on
2026-11-13. The current communication panel, text/emote handling and cooldowns are retained.
Both imported lobbies use the current personal/joint simulation selector and its matching action buttons.
Native bond ring images and the Closure blue palette are bound to the current bond component;
the strip stays centered without a second horizontal translation. Combat retains the strategy
portrait/details above the lower-right deployment-cost bar, with shared positioning variables.

## Integration

`public/js/ui/uiThemes.js` gates application startup on the manifest and verified downloads.
The source manifest is `public/ui-themes/20261113/manifest.json`; 2,178 shared source assets
are under `public/assets/ui-share-20261112/`. The original game's two communication sprites
are retained separately in its `communication/` directory. Four concurrent workers consume
134 small packs, validate each pack and file, retain partial downloads and reuse verified files.
LAN HTTP uses the existing pure-JavaScript SHA-256 implementation and a per-page memory cache
where secure-context browser APIs are unavailable.

The existing game-resource setting continues to own Service Worker registration. Its existing
fetch handler now checks the separate UI cache first, including single-range audio responses;
game data, API requests and other resource-cache behavior retain their existing paths.

Theme-specific HUDs and visual popups are adapted to the current components' props. Shop
confirmation, purchases, refresh/freeze/upgrade, strategies, shortcuts, simulation, observations,
map variants and terrain inspection keep the current branch's logic. The lobby's actual existing
simulation, room, loadout and achievement actions are wired into the new controls. The package's
local-only task-claim implementation is not exposed as a game reward action.

The imported rendering includes UI glow, SVG color filters, CSS timelines, the Closure Spine
canvas and voices on the existing voice channel. The archive supplies **no separate Three.js
map-lighting/postprocessing pipeline**. The game's current 3D scene, light and shadow renderer
remain responsible for map lighting; no replacement 3D pipeline is claimed.

Vite emits the UI manifest, CSS, fonts, packs and artwork into `public/build/` and rewrites
their runtime URLs to that build. The UI does not replace the current main/network modules
or depend on the donor site's `/_v024/` prefix, CDN or runtime import-map interception.

## 卫戍协议终端: the ac_n_initial theme pack (2026-11-27)

The **卫戍协议终端** profile's in-match screens (shop bar, top bar, countdown digits, round popup, downed plate,
final-assault boss plates, settle cards) draw the event's own variant-skin export instead of the older share pack's
re-encoded copies. The export comes from the client's
`ui/autochess/autochessvariantskin/[uc]ac_n_initial.ab` plus the plain `autochess{battle,common,outer}.ab` sprites
(client 26-10-20-11-10-38-04170990) and is staged in the theme-pack directory as `ac_n_initial/` (216 textures, 43
clips, 15 flattened prefabs, the shop Spine) and `sprites/`.

Integration:

* `node tools/import-initial-theme.mjs <theme pack directory>` installs the pack-relative files listed in
  `tools/initial-theme-assets.json` under `public/assets/ui-share-20261112/theme-library/`, rebuilds the
  `terminal-import` group of the manifest (part of the `initial` profile), and generates the runtime and shared-CSS artwork
  maps. Full share-pack paths identify the matched textures for the room, loadout, briefing, band draft, report and battle
  screens. Each replacement was checked against the supplied texture's appearance and dimensions, with a separate
  visual check for differently cropped panels. `--check` verifies the installation without writing.
* `public/js/ui/assetUrls.js` resolves a share-pack path through that map while the mounted profile is `initial`
  (`initialSpriteUrl`; the same helper serves the two modules that build paths by hand — `ui/themes/initial/bossPlates.js`
  and `ui/themes/initial/matchPopups.js`). `ui/battleAppearance.js` keeps feeding the `--battle-*` custom properties.
* The Closure and Ursus profiles are untouched: the map is consulted only when `getUITheme() === 'initial'`.

`node tools/check-initial-theme-browser.mjs` boots an isolated source-client server, plays the match screen through
`PREP` / `ROUND_START` / `UNITE` / `FINAL_ASSAULT` / `SETTLE`, and fails on any `/img/official/hub/ac/` request
outside the names below, on a failed `/theme-library/` request, or when the top bar, shop or level card stops naming the
imported artwork. Passing line: `INITIAL THEME CHECK PASSED`. Set `INITIAL_THEME_FAST=1` to render the solo fast
simulation in the same check. The desktop preparation layout uses the supplied 1922 × 1081 game viewport as a
reference for the ready button, the shop panels and the spacing above the cards. The keycaps show the configured
shortcuts on desktop, and the ready position also accounts for preparation phases without a countdown.

The terminal match now samples the installed animation JSON at its source frame rate through
`public/js/ui/themes/initial/motion.js`. `shopMotion.js` binds the tracks for folding and opening, single and whole stock
refreshes, special offers, frozen cards and upgrade/purchase confirmation to the shop's live slots. The HUD binds ready
feedback, the countdown chevrons, LP loss and escaped-enemy feedback. These bindings play from the confirmed match state
and respect reduced motion. Frozen cards use the exported frost, icon and outline sprites. The refresh button uses
the exported button surface and sweep mask. The refresh button clips its sweep to the same sprite geometry as its
background. The upgrade card uses the confirmation chevron and the two exported rising arrows. The folded shop
uses the complete money sprite, the exported side level badge and the expand caption. The open shop uses the
normal upgrade frame and textured card backing, with operator bond labels above the name strip.
The enemy preview keeps its button sprite and dimensions on hover.
The special refresh sweep uses a gradient for its shader effect.
Unity-specific particle systems remain in the source exports.

The shop bar's pixel pass (2026-11-29, user reference: an official 1922-wide shop capture) sizes its parts from
that capture: the price hexes shrink to the exported badge (.hex --hex-h 23 design units, ≈47 × 35 at 1922, the
upgrade badge included), the operator bond row stacks one label per line above the name strip (the official card
prints 「阿戈尔 / 灵巧」 on two lines) with a 13-unit glyph, the portrait box follows the prefab frame
(39.7 % / 1.1 % / 59 % / 97.9 % of the card), and the level card keeps LEVEL inside a taller frame (21 %–62 %) with
the roman numeral on its own line at 33 %. The level card's and the folded shop's keycaps use the dark keycap style
instead of the light web-theme one.

The 作战 capsule used to lose its plate for a frame at every phase change (2026-11-29 report). `PhaseCapsule` returned a
single node for 休整 and a `[glow, capsule]` pair for 作战, so the change remounted the capsule and its plate image was
rasterised from scratch; the 休整 plate was also 2.04rem wide against 作战's 2.325rem, forcing a resize every time.
Now every phase returns the same two children (a colourless glow layer plus the capsule), the animation key sits on the
scene overlay (so the scene still replays), the plates and the battle/coop icons are decoded during preload, both plates
share the export's 1:1 box (2.325rem = 157 × .015rem, the label .32rem), and each phase fades its plate's own fill
under the sprite for 200 ms, so a raster gap shows the plate's colour instead of a hole. The fill must not persist: the
plate sprite has transparent margins, and a permanent `background-color` drew a box around the plate that the reference
does not have (2026-11-29 report, 「为什么会有一个超出底片的方框」). The `frame_mid_normal` 9-slice box is gone for the
same reason — the export's plate is the bar's own silhouette and only the halves' `frame_left` rails meet it.

The built client bundles the web sheets into one `/build/assets/index-*.css`, so `startUITheme` cannot switch
`/css/screens/game.css` off by name there (it only matches the source client's link). The web capsule's own octagon
(`clip-path` + the `--cap` fill) and its dark `::before` plate therefore painted over the exported `bg_battle` — the
作战 capsule read as "the hand-drawn plate is still there" (2026-11-29 report). The initial theme now neutralises those
decorations itself (`clip-path: none` on the capsule and `gtop__cap`, `content: none` on the capsule's pseudo-elements),
so the exported plate and `frame_mid_normal` show in both the source and the built client.

The portrait's feather is measured against the **card**, not the portrait box: top 0–5 %, bottom 52–82 % and a 30 %
left edge. The taller box (78 % → 97.9 % of the card) moved the old in-box 58–100 % ramp down with it, leaving the
art ~60 % opaque where the name strip begins — that read as no feather at all (user report 2026-11-29).

`capsuleMotion.js` maps the preparation, battle, co-op and boss transitions to `trans_rest`, `trans_battle`,
`trans_coop` and `trans_boss`. During round start and preparation, `trans_rest` drives the library's cup, glow and
flash layers while the same plate holds its size. The band measures the live capsule width and draws each rail as one continuous path.
The clips animate the content inside the frame while the rail follows the current phase's layout.

The rendered match banners share downloaded bytes and create a separate playback URL for each event. Round digits,
income and LP loss enter at the source clip's cues. Reduced motion plays the held frame, and unavailable media falls
back to a readable title. The final-assault announcement uses the live team LP merge plate alongside the boss phase's
top bar animation.

The top bar's sizes come from the 2026-11-28 **full-window** capture of the official client (1922 × 1112 with the title
bar, i.e. 1922 × 1081 of game): the two 查看 buttons draw the export's 82 × 45 sprites at their own pixels
(0.82 × 0.45rem), the 休息 capsule at 204 × 53 px, its label in the plate's mint — the text ink reads (65, 187, 158),
not the white an earlier single-frame reference suggested — the round chip at 47 × 21 and the LP cluster at .24rem;
the centre group sits .09rem higher than the old layout.

The two 查看 buttons (2026-11-28) are the export's own complete buttons — `btn_check_player_normal` (mint 🔍) and
`btn_check_enemy` (amber 🔍▶▶), 82 × 45 native, corner brackets included — drawn at that size in every state through
`.gtop__frame`. The base stylesheet's 81 × 44 `bg_check_btn` bracket frame and its 35 × 29 / 61 × 29 cutouts are gone
from this profile; the disabled 敌方情报 state has no grey cut in the export, so the amber plate is dimmed instead.

What still comes from the share pack, and why:

* `bg_open_shadow` (the folded shop tab's cast shadow) and `mosaic_disturb` (the final-assault plate's noise layer)
  have no counterpart in the export under any name or size — the only 128 × 128 textures it carries
  (`screen_tile_texture`, `img_screen_line`) are a tiled screen and scan lines, not mosaic block noise, and
  `disturb_img_bg_sheet` is the Closure skin's own copy. They keep their share-pack files, which stay in the
  `initial` group.
* The countdown is the export's own bitmap clock (2026-11-28): `ui/components.js NumFont` masks the 32 × 68 digit
  cells out of `ac_n_initial/textures/auto_chess_num_font.png` — the atlas carries no glyph metrics, so the ten cell
  origins were measured against the client's own `digit_0…9` cells (they land byte-identically apart from a few
  glow-edge pixels on 0 and 2) — `countdown.png` is the COUNTDOWN
  label and `bar_shadow.png` / `bar_solid.png` the seven-slot gauge clipped to Countdown's `--lit`. The terminal no
  longer requests the share pack's `numfont/digit_0…9` copies; the Closure profile's `.numfont__d` rules keep them,
  and the SVG SevenSeg stays for every other profile and screen.
* The in-match 交流 plate resolves through the export's own `emoji_btn` / `emoji_btn_disable`
  (`theme-library/sprites/battle/`) on the terminal profile; the share pack's `communication/` copy it replaces is the
  same drawing (identical pixels), so this only moves the source. The emote panel and the pop bubble draw
  `emoji_bkg` / `emoji_cell_bkg` / `emoji_bubble_bkg` from `theme-library/sprites/battle/` too (2026-11-28); the
  other profiles keep the game's local `ui/battle` extraction (`ui/emotes.js emoteUiSprite`).
* The HUD's phase icons and battle-start chevrons come from the export on the terminal profile: `hudPanel/icon_battle`,
  `hudPanel/icon_hp` and `prepReady/countdown_arrow` have no entry in the generated share catalog, so
  `ui/assetUrls.js uiUrl` falls back to `TERMINAL_SPRITE_KEYS` and draws `ac_n_initial/textures/icon_battle.png` /
  `icon_hp.png` / `countdown_arrow.png` (same canvases; until 2026-11-28 they came from the game asset pipeline).
* The 作战 / 联防 transition is drawn from the export's own layers, bound to the clips themselves (2026-11-29).
  `ui/themes/initial/capsuleMotion.js` plays `trans_battle.json` / `trans_coop.json` — the animations in
  `theme-library/ac_n_initial/` — against the live DOM, so every layer follows the clip's curves: the plate's own
  glow (`group_battle/bg_trans`, `trans_glow` 150 × 38, colour rgb(74,44,12) for 作战 / rgb(81,33,10) for 联防, drawn
  by `.capglow` behind the translucent `bg_battle`, and left at alpha 1 by the battle clip — that is what makes the
  作战 plate amber), its additive flash (`fx_trans`, 33 % at 0.1 s, 100 % at 1.57 s), the stage-2 dark inset
  (`root_stage2/bg_trans`, 143.78 × 36.42 black, 1.03–1.5 s), the `icon_sword_yellow` 40 × 39 at −42.5 units, the
  orange `text_matte` 116 × 35 (colour .8275/.4667/0 at node alpha .6) and the white 19 px label at +18 units (the
  prefab's text colour is [1,1,1,1]; the earlier gold #ffd23c was a video reading and was dropped to match the demo).
  The hand-drawn
  CSS keyframes in `screens/official-pages.css` stay only as the no-motion fallback: `motion.css` turns them off while
  `[data-source-motion]` is set. The 作战 announcement waits for its own `bg_battle` preload. The glow and additive
  flash share the plate's center and preserve the export's 22-unit end slices, while the matte uses the animation
  alpha once. The capsule scenes' sprites are drawn with `image-rendering: auto`: `icon_sword_yellow` is 40 × 39 (shown at
  1.5×), the tea kettles and the rest icon likewise, and nearest-neighbour steps turned their diagonals into stair edges
  (2026-11-29 report: 交叉剑有像素边). The engine filters these sprites bilinearly, so every capsule scene does too;
  the closure theme keeps its own `pixelated` copy.
* The initial theme's 领袖 capsule plays `trans_boss.json` at its exported 30 Hz on entry to either boss phase.
  `capsuleMotion.js` binds the `group_hud` transition plate (`bg_boss`), glow, flash, and both icon stages to their own
  DOM nodes. The warning icons and sword multiply their original sprite colors by the three sampled RGB channels.
  The stencil uses the sliced `mask` and a 28 × 35 `battle_repeatline` tile at native design scale. Its drawable width
  is the animated stencil width less 2.43 design units, and its opacity comes from `repeat_bg/m_Color.a`.
  The settled plate (`boss_bg`), number group and right-anchored HP group each have their own animation bindings.
  The clip's legacy `root_bar` width drives `hp_slider`, with a one-unit correction to match its exported width.
  The HP fill uses the live pool fraction and the tinted `white_sprite`. The two frame groups use separate sliced
  left/mid/right sprites and the exported decoration nodes. CSS expansion and pseudo-element fades are fallback styles.
  The preview interpolates animation keys linearly. Its manual Canvas view stretches the tiled image and keeps
  child layout based on the starting prefab rectangles, so check tiled and stretched anchors against `group_hud.json`.
* The in-match banners are baked animated WebPs (`public/assets/ui-share-20261112/terminal-motion/`) rendered from
  the theme pack's own prefabs by the preview renderer at 1.5× (`_state/bake-terminal-hires.mjs`): 模拟开始 2400 × 618
  (was 1600 × 412), 休整 / 完美 / 联防 / 结束 1200 × 582 (was 800 × 388), 轮到你选 1024 × 950, 最终攻势 / 领袖伤害
  likewise; sizes and hashes of the manifest's `initial-motion` group were re-synced (`_state/update-motion-manifest.mjs`).
  `screens/game.js` now warms the 模拟开始 clip when the match screen mounts: its 450 ms deadline used to fall back to the
  held still frame on a cold load, so the banner showed a static, upscaled picture (2026-11-29 report).
* The centred bond detail's ‹ › pager is the export's `sprites/battle/arrow` (87 × 133; the share pack's copy is that
  same drawing squashed to 87 × 86), fitted by its height instead of stretched. The legacy `goal-banner.css` (its
  banner is no longer mounted — the 全局作战目标 screen is a baked `terminal-motion` clip) also points its hatch tile at
  the export's `goal_round_tile` (143 × 143; the share copy is 144 × 144).
* Unmatched UI textures continue to resolve through the shared catalog. The source gallery also contains art for screens
  that the browser client does not currently render.
* In-match images the export does not carry continue to resolve from the game's own asset pipeline
  (`data/assets.json`, e.g. `modeIcon/mode_normal_icon` for the difficulty tag, `battle/sprite_shadow` for field unit
  shadows, `entry/bg_mountains_tiled` behind the title screen); they are not share-pack artwork, so they are not
  redirected.
* The export's canvases differ from the share pack's re-encoded copies on 64 of the 123 files (53 are rescaled, 37 of them
  non-uniformly). The stylesheet boxes were measured off the share pack, so a handful of plates stretch by up to ≈7 %.
  The measurements are in `_work/initial-theme/tex-compare.md`; correcting them is a per-element calibration, not part
  of the import.

## Reproduction and checks

`tools/import-ui-share.mjs` imports the already-extracted archive from
`.cache/ui-share-import/ac-ui-share-20261112/`, verifies its checksums, prepares assets and
preserves manually adapted component files. The pre-integration source backup is
`.cache/ui-integration-backup-20261113/`. The archive remains unchanged.

Run `node tools/import-ursus-theme.mjs <theme pack directory>` after importing the shared
archive to register the supplied `ac_n_iron` export and selector thumbnail, and
`node tools/import-initial-theme.mjs <theme pack directory>` for the `ac_n_initial` one (see above). The Ursus profile
uses these textures for its shop, HUD, ready toggle, in-match popups and the bond row. The export's scene
and animation JSON are included in the verified packs for reference. The live UI uses the
game's existing components and transition timing. The importer also picks up the three `ac_n_iron-*.mp3`
previews as the opening announcements. To add the rest, pass the directory of `CN_*.wav` clips extracted from
the installed client's `audio/autochess_skin_se/ac_n_iron.ab` as the second argument. Reimports preserve those
clips if that argument is omitted. The Ursus profile pairs all 19 clips with the 13 triggers in the 规程 activity
table (`autoChessData.skinSoundPreviewDict.ac_n_iron`, `skinVoiceTriggerDataDict`). Post-battle and boss cues
play at 休整期 entry. A successful shop purchase selects the matching duplicate, low-tier or high-tier cue.
The game uses the table's probability, cooldown and priority on its voice channel. [ASSUMED] Cooldowns are in
seconds, lower priority numbers win, and high-tier purchases start at tier 4. The countdown uses the existing
10-second warning threshold.

The bond row's disc, by profile (2026-11-28 official capture of the terminal's in-match HUD, 1922×1112, 休整期):

* **initial** — the battle pack's scan-line plate (`bond_icon_bg`) under the ring sprite `bond_board/<N>_<k>.png`: a mint arc
  (81,225,175 in the sprite, (40,207,169) in the frame) over the sprite's own grey (150,150,150) track, a black glyph on the lit
  plate and a light one on a dark plate. The previous build drew a white SVG arc and a black-on-active glyph; the
  capture that reading came from was a dimmed strip (`.bstrip.is-frozen` drops the row to opacity .5, which reads as white).
  The number of arcs is the members the bond needs — 1 → one full circle, 2 → two arcs, 3 → three — which the
  `bond_board/<N>_<k>` sprite carries. An empty ring uses the desaturated full-track sprite when available, with
  a segmented SVG fallback.
  The stage mark is where the official frame puts it (2026-11-28): a bare white bar standing in the ring's 12
  o'clock gap, its centre on the ring's outer edge — one bar once the bond activates, two at its second stage — and
  nothing at all while it is inactive; a font glyph is never used (the font's I carries serifs and no fixed width). The
  row's top padding is deeper than the ring needs so the mark is not clipped by the strip's scroll box.
  The row is centered immediately below the phase capsule. In preparation it hides bench-only bonds and bonds
  with retained layers but no members. Horizontal scrolling starts at seven bonds, with six and a half slots visible.
  A bond opened from the strip uses a centered detail panel
  with `bg_skill_detail`, `bond_select`, avatar frames, tier sprites and the battle arrows. The arrows follow the
  displayed bond order. Details opened from an operator card keep the side placement.
* **closure** — the skin's `almighty_closure` plates over the same ring sprites, glyph recoloured through the cyan filter.
* **ursus** — the skin's own `bg_active`/`bg_inactive` (`theme-library/ac_n_iron/textures/`) with the progress arc in the
  official capture's pale mint (2026-11-28, 1922×1112 休整期: ring 179,214,206, ring opening widened to the skin's own
  12 o'clock slot, the same bare white stage bars as the terminal, no active-slot underline); the accent stays on the bond
  popup (chips, member frames, value colours).

`ui/assetUrls.js` answers `bond_board/*` straight from the share pack even for the initial profile: the export trims those
sprites to their bbox (27×55 / 27×40 / 27×27 …) while the HUD scales one into a square ring box, so the trimmed copy bows out
of the circle.

## 乌萨斯齐心团: the ac_n_iron theme layer (2026-11-28, repaired 2026-11-29)

The Ursus profile now draws the supplied `ac_n_iron` theme pack's own code layer, not just its textures:

* **CSS** — `public/ui-themes/20261113/ursus/css/screens/` holds the pack's `ac-ursus-theme.css` (tokens + decoration
  keyframes), `ac-ursus-scene.css`, `ac-ursus-anim.css` (30 AnimationClips baked to CSS), `ac-ursus-hud.css`,
  `ac-ursus-counter.css`, `ac-ursus-shop.css`, the card skin `ac-ursus-cards.css`, the boss/end-plate palette
  `ac-ursus-plates.css`, plus the host wiring layers `ac-ursus-gtop.css`, `ac-ursus-shop-wire.css` and
  `ac-ursus-banners.css`. All are listed in `profiles.ursus.css`
  after the share pack's `ursus.css`, which keeps the bond disc / popup light skin. `tools/import-ursus-theme.mjs`
  only owns the `ursus` asset group and preserves that CSS list: an earlier run replaced it with just the two shared
  sheets, which left every theme scene unstyled (2026-11-29 report — static nodes stacked at the top-left, the
  countdown under the ready button). `test/ui-themes.test.js` now asserts every screen sheet is linked and present.
* **JS** — `public/js/ui/themes/ursus/` carries the pack's framework-free modules (`acUrsusTheme/Tape/Scene/Hud/Shop/Counter.js`).
  Their art base is retargeted to `theme-library/ac_n_iron/textures/`. `uiThemes.startUITheme` imports the entry and
  preloads the theme art for the profile; the decorative tape (`installUrsusTape`) is not installed in the match HUD
  (the official capture carries no hazard-strip layer).
* **Scenes** — `acUrsusScene.js` now renders the client's raw export under `theme-library/ac_n_iron/scenes/`
  (`ak-ui-scenes-rect` v2) and resolves UGUI geometry itself: `anchorMin/Max` + `anchoredPosition` + `sizeDelta`,
  `LayoutGroup` (child control / force expand / alignment / reverse), `ContentSizeFitter`, `LayoutElement`, and
  text preferred sizes measured from the live label. The older processed trees in
  `public/ui-themes/20261113/ursus/scenes/` had dropped the anchors and layout groups (0-width round / HP boxes), so
  the in-match bar was patched with per-node `translate` / forced sizes; those compensations are gone. Nine-sliced
  sprites use `border-image` from the sprite's `slice`.
* **Wiring** — `ui/hud.js` `UrsusTopBar` mounts `group_hud` (round / phase / LP, `trans_rest|battle|coop|boss`) and
  `panel_countdown` in the official places around the existing interactive controls; `ui/shopBar.js` mounts the shop
  cabinet (`acUrsusShop`) on the card row; `ui/matchPopups.js` and `ui/themedResult.js` route 回合开始 / 阶段 / 作战结束 to
  `ui/themes/ursus/ursusBanners.js` (`round_start` + `iron_round_start_in|_out`, `round_result` +
  `iron_round_end_perfect|_miss|_done`). Every pack module is a dynamic import behind `getUITheme() === 'ursus'`, so the
  initial and Closure profiles never request it.
* **Countdown / boss HUD (2026-11-29 follow-up)** — the countdown now draws the pack's own `0.png…9.png` glyphs in
  three independent drums (the `text_count_down` TMP slot is only a placeholder; the white `count_num_front` mask is
  hidden because the digits are drawn directly). The boss phase fills the prefab's `hp_slider` with the live
  `hud.boss` / `pub.bossHp` fraction and writes the pool's `hp / max` into `group_boss/group_normal/root_num`
  (the earlier code put the enemy kill count there and left the bar empty). The bend/phase banner now uses the pack's
  own `help_battle` prefab + `iron_help_battle` clip instead of a stripped `round_start` (which left an empty red
  title plate). The web final-assault/core/end/downed plates get the Ursus palette through `ac-ursus-plates.css`;
  the bond detail popup's ring, status, description, member frame and layer chip no longer read mint.
* **Shop bar (2026-11-30)** — the bar no longer paints the dark cabinet plate: after the cards shrank to the prefab's
  155 px the old plate left black bands around them. The row is transparent now, the rivet/tape decorations are hidden,
  and the profession/subclass line (`scard__class`) is shown again above the name strip (the web sheet hides its text
  span). The countdown's empty leading drum is hidden instead of leaving an unsized `<img>` frame, the red `filled_last`
  ring shows only in the last ten seconds, the ring's `Image.Type.Filled` sweep is rebuilt with a conic mask from
  the largest second value seen in the current countdown (so it starts full), and the HUD/countdown get a short CSS
  entrance plus per-drum roll;
  additive (`blend: add`) sprites use `mix-blend-mode: screen`; the full `trans_rest|battle|coop|boss` clips play on mount and on phase
  change (the host's four group actives match the prefab's own status sets).
* **Official-capture pass (2026-11-30)** — the shop cards now follow the official strip composition: one row for the
  bond(s), one row for the class glyph + name inside the red bar (the class name itself stays in the detail panel), a
  blue-gray bar for equipment, and circular gold-rimmed price badges instead of the web hexagon. Freeze/refresh use
  the pack's `frozen_bg_normal|unlock|disable` and `refresh_bg_normal|disable` plates; the ready pill uses
  `btn_ready` + `icon_ready`, shows the official `C` key (C is also accepted as an alias on the Ursus profile), and the
  countdown is three zero-padded drums (`055`, `040`) with the red bar only in the last ten seconds.
* **Shop skin (2026-11-29)** — `ac-ursus-cards.css` replaces the web card faces with the pack's own art:
  `chess_frame_normal` / `chess_frame_level_five` / `chess_frame_level_six` for operator cards, `card_empty` for empty
  and sold slots, `deco_item` for the equipment slot, `upgrade_normal` / `upgrade_disable` / `upgrade_max` for the
  LEVEL card, `level_normal` for its caption, and `chess_level_icon_1…6` for the tier badge. Card boxes follow the
  prefab's 155 × 187 and the LEVEL card its 136 × 205, scaled by `--bu`.
* **Shop card pass (2026-11-30, second round; user reference: an official Ursus shop capture)** — three items:
  * The card watermark is the operator's **garrison ability icon**, not a hand-drawn glyph. The prefab's
    `group_char/garrison_icon` slot (70 × 70 at card (5.5, 27.5), colour (0.298, 0.255, 0.165), alpha .502) is filled
    with the export's own small icon — `theme-library/sprites/common/s_icon_{bond,battle,gold,support}.png`, picked by
    the operator's `garrisons[0].eventTypeIcon` through `garrisonTypeIconKey` — drawn 53 × 53 contained and centred on
    the node (the glyph reads ≈54 × 35 design px, 1.7 × the 31 × 21 sprite; the demo page reaches the same 55.7 × 35
    with a 64 box). `ui/shopBar.js` emits `data-ability` and the stylesheet masks the icon; the initial profile keeps
    its `initialSpriteUrl` mapping and the other profiles keep the old SVG fallback.
  * The price badge now sits where `root_cost` puts it (card (52.5, −12.5) 120 × 40, badge right-aligned): 44 × 36
    `cost_bg_1` with its right edge 17.5 design px past the card's right edge and its top at −10.5 (was right −23 /
    top −3, i.e. 5.5 right and 7.5 low).
  * **Top-bar scenes clip their content (2026-12-01; user report: some UI shows up where it should not while the
    top bar animates).** `acUrsusScene` ignored the export's Unity `RectMask2D` nodes (`clip: true`): `group_hud`
    marks five — `root_hp/light_mask` plus `root_mask` in the rest / battle / coop groups and in the boss
    transition. Without the clip, the transition clips' sliding content painted outside its window: the 作战 / 联防
    `n/m` counters, the final assault's boss HP numerals and icon (up to 170 design px of slide), and the LP light
    band, which starts 125.7 design px left of its mask and therefore lit the banner. Mask nodes now get
    `overflow: hidden` (they carry no sprite, so only the subtree is clipped — the same result as
    `showMaskGraphic = false`). Every Ursus scene goes through that renderer, so the round banners, the shop scene
    and the countdown get their masks too.
  * **The shop's left plate and the 收起 card's height (2026-12-01; user compared against the pack's demo page).**
    The unfolded shop now draws the export's `state_unfold/group_bg/deco_left` (`back_left`, 863 × 112, anchored at the
    canvas' bottom-left) as a `.gm__hud::before` layer behind the bar — that dark red slanted plate at the bottom left
    of the screen was missing entirely, so the goods row's left side was bare. The 收起 card is now as tall as the
    operator cards: its poster kept the 185:207 aspect at 173.5 design px, 13.5 px shorter than the 187-px cards the
    user pointed at (the figure and the 收起 capsule stay bottom-anchored, the poster stretches 7.8 % vertically).
  * **The bottom-left corner hides while a shop is open (2026-12-01; user report, follow-up).** The official client only
    shows the corner tools (交流, and the 作战统计 / 控制台 buttons when they exist) once the shop is collapsed (or in a
    phase that has no shop). The rule is `.gm:has(.shopbar:not(.is-collapsed)) .gm__corner` plus the Closure profile's
    `.gm:has(.cshop:not(.is-collapsed)) .gm__corner`; the standard bar renders `.shopbar-tab` once folded, and the
    Closure shop keeps its `.cshop` node with `is-collapsed`, so both selectors cover folded states. The same rule is
    copied into the base, initial and Closure `screens/game.css`: a profile swaps the base sheet for its own copy in
    the source client, while the built client cannot drop the bundled base sheet — three copies keep the behaviour
    identical in both.
  * **Countdown last-ten-seconds state (2026-12-01).** `acUrsusCounter.set()` added the *old* warn token —
    `classList.add(warn)` with `warn === ''` on the first second at or below ten — which throws
    `DOMTokenList` and aborted the rest of the update, so the ring fill, the percentage and the
    `countdown_color_switch` clip never ran while the clock was red. It now adds the new token.
  * The LEVEL card is rebuilt from the prefab's `group_upgrade` nodes: `level_normal` (13.5, 14.5) 85 × 25,
    `frame1_normal` (20.5, 35.5) 73 × 80 — the cyan frame was missing entirely — the numeral stays the host's roman
    text, centred at the prefab's `img_num` (56, 75) and sized from the official capture's ≈41-design-px bar (the
    export's `upgrade_lv_N` images are 35 × 43 *slanted* bars, which the official card does not show), `frame2_normal`
    (11.5, 114.6) 89 × 41, and the plate (`upgrade_normal` 136 × 205) is offset **16** design px left of the node
    centre — the prefab's own 6.8 plus the extra 9.2 the official capture needs for its 12 px gap to the first card
    (it used to be drawn 6.7 px right and overlapped that card). `upgrade_disable` / `upgrade_max` already print
    LEVEL, the X frame and the button frame, so those three layers are hidden in those states (they used to double up
    on the printed art). The first tap swaps to the `_certain` sprites (`level_certain` / `frame1_certain` /
    `frame2_certain`) for 确认升级.

Known gaps against the 2026-11-28 capture: the final-assault/core/end plates are still the web DOM with the Ursus
palette (the pack has no standalone prefab for them; the official cue is the top bar's `trans_boss`); the bond popup
keeps the web wide-panel geometry; multi-leader boss pools stack one bar per leader in the Ursus HUD (the summed `hp / max` stays in `root_num`).
The first tap's 确认购买 overlay is still the web gold strip: the official capture shows a lifted card with a flat
amber plate over its bottom fifth, which is close but not identical (the export's `btn_double_check/group_able` art —
matte, `char` silhouette, notch bar — is not what that capture shows, and its amber text plate has no single sprite,
so this needs its own pass). The official capture's LEVEL-card inner elements also read ≈20 % smaller than the
export's `group_upgrade` nodes (its plate and price badge keep their size); the profile follows the export and the
demo page, which agree with each other.

`test/ui-themes.test.js` checks defaults, cross-tab isolation, verified/cache-resumed downloads,
corruption and cancellation handling, LAN fallback and the audio-range worker, plus the Ursus profile's screen
stylesheets and its phase-group path matching.
`tools/check-ui-share-browser.mjs` checks actual themed rendering and authoritative shop updates,
the grey communication button/panel, lobby/selector, verified cache contents,
pause/resume, persisted switching and startup after reload at desktop and mobile-landscape sizes.
Set `UI_THEME_CHECK=closure` for the Closure path. Local checks do not constitute a completed
multi-player match or a public deployment.

Closure television/ready and freeze/refresh controls use a compact 75% presentation. Tool scaling is independent of the card row and keeps the deployment-limit label clear; short screens retain readable labels.

Closure bonds now centre independently of the collapse control and open the wide reference detail panel. Active effects show a stage badge, Closure cyan/purple glow and on-board member highlights. `tools/check-closure-bonds-browser.mjs` checks positioning, stage transitions (including third-season effect gates), member actions, closing and collapsing at desktop and landscape widths.

The bond strip no longer renders an empty-state prompt or a collapse/expand control. Available bonds remain visible and open their details directly.
