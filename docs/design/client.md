# DESIGN §9, §10, §13, §15 — Rendering, UI, local-client art, the 3D board

Part of [DESIGN.md](../DESIGN.md) (the index; section numbers are global).

启动画面首次以规程片头进入，之后按浏览器保存的版本选择片头。片头可跳过，减少动态效果和恢复对局时直接显示当前页面。
规程标题页接续片头末帧，大厅按当前版本显示规程分层背景或盟约昼夜场景。大厅自定义背景仍会盖在版本背景上。

## 9. Client rendering contract (public/js/render)

同盟概览的盟约图标按每位玩家的主题渲染。自己的条目读取当前页面主题，队友条目读取对应房间座位的 `uiTheme`。机器人、旧客户端或未报告主题的座位沿用查看者的主题。

2026-11-15 皮肤启用补充：本机图片读取棋子 ID 保存的选择（精锐回溯普通棋子 ID），远端图片继续按所属玩家读取，
不混入观看者的皮肤；商店及调配立绘读取同一已保存选择，优先于默认自定义立绘。
安装记录中的皮肤必须登记到素材清单，缺少 `.png` 扩展名的导入头像 URL 在安装及全量素材计划中统一补齐。
休整与作战棋盘都按普通棋子、当前棋子、实际干员的顺序查找本机皮肤。替补和自选只使用与上场干员匹配的外观。

2026-11-15 干员调配补充：第三期精锐列出官方表中该干员全部非初始模组，按本期模组等级读取属性、特性及天赋。
阿米娅按用户要求使用近卫模板，不再混用术师本体与其他形态模组。详情名字右侧提供“皮肤”入口，
弹窗复用现有立绘与战斗模型选择器，按棋子 ID 保存选择；锁定局内的配装规则不因外观入口改变。

2026-11-15：干员详情、观战装备计数、替换确认和同盟概览装备标记统一读取棋子 `equipSlots`；
“暴躁铁皮”普通形态 4 格、精锐形态 6 格。收起的同盟列表滚动条紧邻头像；交流弹窗显示在同盟概览之上。

2026-11-14 三图反馈修正：第三期干员/召唤物使用 10 格休整栏，装备独立使用 5 格装备台；
新增棋子从右侧空格分配，手动移动保留空洞。装备拖至休整栏干员时允许配发，落点按干员的存储索引发送。
装备入身后清除原装备台格位，回收时重新寻找空格，避免挤动已有物品。
临时溢出单独显示在装备台右侧（列 10–14），不占五格装备台、干员栏或第一行部署格；该临时显示位置为 [ASSUMED]。
普通与最终攻势镜像、点击和拖放使用同一布局映射。静置装备与干员按落脚位置的相机深度统一排序，
前排干员遮挡后排装备；仅拖拽中的装备临时置顶。下文 11-13 的左侧分配、跨区全部取消及装备置顶由此修正取代。

2026-11-13 本地修复：`shared/benchSlots.js` 保存独立于手牌索引的 `benchSlot`（0–9），干员和装备各自从左侧空格分配，新购入、出售和状态同步不压紧已有位置。`render/benchLayout.js` 将干员、召唤物排在干员整备行，装备排在五格装备台；保留服务端手牌索引与容量。同区拖动可以移至空格或交换同类占用格，服务器保存位置并同步到观战和重连；跨区拖放取消后回到原位。装备仍可配发给战场上的干员。临时整备区有单位时与装备错开放置。点击、落点动画、最终攻势左右镜像与观战使用同一显示布局。装备以透明素材图像显示，加载完成后不再包裹方块底板，显示在前排干员上方。

`render/boardOcclusion.js` 缓存三维地图实体几何的深度图，通过 Pixi 敌人滤镜执行遮挡；干员模型不接受烘焙地图遮挡，避免站位高度与装饰几何不一致造成裁切。相机、地图几何或可见性变化后更新，透明传送门不作为实体障碍，二维回退关闭遮挡。血条等界面提示保持独立。深度偏移 0.025 格为避免敌人脚底与地面互相裁切的 [ASSUMED] 显示容差。

指令指向反馈（2026-11-13）：箭尾随拖拽距离增长而渐隐，近距离保留较高可见度，头像外留白及遮罩防止箭头覆盖头像；目标提示条跟随实际盟约栏下缘定位。完整规则见 [主动指令](commands.md)。

策略指令交互（2026-11-12，用户四张截图及后续补齐要求）：左侧“查看”只开关说明；头像按原始中文说明中的“被动效果 / 点击使用 / 拖拽使用”分类。被动头像显示无法主动使用提示，主动头像通过 `g.command` 提交棋子 uid、商店栏位或棋盘格，拖拽显示箭头和目标提示。正数金币费用显示在头像上方，零金币且有次数的指令将服务器返回的剩余次数显示在头像下方；冷却及锁定状态独立显示。第三期全部 31 个主动指令已接入实际处理方法，费用、次数、冷却、目标校验与存档均由服务器负责。具体效果、来源、假定细节与验证见 [主动指令](commands.md)。

头像右上角显示连续完美通关回合数。1 至 4 回合显示三角徽标，5 回合起显示六角徽标，零回合隐藏。数字读取服务器 `m.public.players[].perfectStreak`。可露希尔使用主题包自己的蓝色底板、下沿装饰和高阶星标。徽标不接收点击，队伍滚动区域顶部为徽标预留空间。点头像展开的队伍信息位于决策弹层之上。

悬赏决策居中显示三列薄边卡片，常规候选占两行，三个候选只占一行。左侧保留玩家头像，标题与轮选状态居上，右侧可收起或恢复面板。折叠只影响界面显示，轮选时限继续由服务器控制。补给和指令决策使用无装饰边框的卡片。

对局工具栏（2026-11-12，用户截图）：所有模拟模式将设置与全屏入口放在顶部模拟名称右侧，空间不足时在名称区域内换行，避免侵入中间状态栏；对局底部不再提供玩法说明和服务器公告入口。底部交流、统计与控制台按实际尺寸避让商店：监听窗口、商店和工具栏尺寸及按钮增减，横向空间不足时将工具栏抬至商店上方；后续底部面板可通过 `data-hud-bottom-blocker` 参与避让。保留设置弹窗、全屏切换及商店折叠行为。

资金卡与收起商店（2026-11-11，用户三张参考图）：展开时右侧资金卡使用 `shopPanel/bg_open_1`，收起后使用 `shopPanel/bg_close`，顶部均以 `shopPanel/bg_money` 展示实时金币数；底部为青绿色收起/展开文字和当前快捷键，收起后左侧显示实际商店等级牌。按用户要求不添加小人或模型，保留背景。快捷键新增可重绑的收起/展开商店动作，默认为 A；旧设置已占用 A 时，保留原动作并给新动作分配空闲键，不重置整套设置。点击切换仍沿用原有商店折叠与镜头逻辑。

本局信息总览（2026-11-11，用户三张全屏参考图）：顶部左侧青绿色放大镜打开全屏深色遮罩总览，左栏独立滚动显示核心盟约、附加盟约及按盟约分组的禁用干员；可用盟约为青绿色圆盘，阵容不完整/本局禁用为灰色标记，成员按阶位从高到低排列。禁用名单来自共享 `matchInfoModel`，分组未覆盖的成员保留在末组，点击头像关闭总览并进入干员详情。右栏固定显示当前地图的三维预览、敌方领袖和特训类型，复用开局预览及敌方详情；关闭按钮和 Escape 返回对局，顶部敌方预览镜头按钮保持原行为。

盟约栏详情（2026-11-11，用户局部参考图）：点击顶部盟约后，选中项显示青绿色底部高亮，条下方居中展开宽幅半透明深色面板。头部显示分段盟约图标、名称、实际成员人数/下一门槛、激活状态及层数；中间保留原始富文本效果，有层数解析文案时使用当前效果；底部横排成员头像、罗马数字阶位和姓名，在场成员为青绿色边框。成员过多可横向滚动，点击成员仍打开对应详情，来自干员详情的盟约弹窗沿用原有停靠布局。

策略查看浮层（2026-11-11，用户局部参考图）：点击右侧策略头像或“查看”，在入口左侧展开深色半透明细边框信息框，显示当前策略名称及原始富文本描述，保留被动效果和数值颜色。再次点击、点击外部或 Escape 关闭；不再由该入口打开本局信息抽屉，顶部本局信息入口保留。

商店升级卡的可升级状态（2026-11-11，用户参考图）：沿用实际资金、升级价格及交互限制，资金足够且允许升级时显示青绿色高亮底板、发光等级框、金色价格与升级快捷键；资金不足或当前不可升级时显示灰色卡片及灰色价格。满级不进入可升级高亮，原有两次点击升级流程不变。

盟约栏圆环按首次激活所需人数分段（2026-11-11，用户局部参考图）：1 人为完整圆，2 人为两个半圆，3 人为三等分弧；每个有效成员点亮一段，未满足部分为灰色，达到门槛后全绿。读取当前盟约条目的门槛与成员数（含服务端提供的调和加成），不使用效果档位数量或叠加层数决定分段。独行超过人数上限失效时和本局禁用盟约保持灰色；圆内仍显示原有实际层数。

对局 HUD 参考皮肤（2026-11-11，用户提供的休整期截图）：`public/css/screens/battle-reference.css` 对齐顶部细状态栏、右上十段倒计时及准备按钮、左侧账号头像与生命值、右侧策略入口、底部灰色升级卡和青绿色商品边框、蓝色冻结与黄色刷新按钮。商店装备列移到干员列之前，按用户后续要求，资金列沿用原本的资金数值与收起按钮，不加入商店小人。边框和按钮素材通过 `battleAppearance` 解析当前资源包，价格、资金、生命值、快捷键提示与倒计时保留真实状态，不固化截图数值或改绑按键。商店宽度随实际商品数量收缩，原来的两次点击购买、冻结、刷新、准备确认、收起展开与镜头切换保持原行为；窄屏同步缩放。`tools/check-battle-reference-browser.mjs` 验证按钮交互、满级商店宽度和桌面/横屏截图。

同日细节修订按用户提供的三张目标局部图：冻结/刷新按钮只绘制一次原始底板，商店卡片使用竖纹底图、链环水印、青绿色名称底栏、独立职业符号和罗马数字等级；已购买或空栏位显示原始 `NO INFO` 底图，语义标签仍区分已购买与未填充。可晋升卡片沿用真实合并条件，显示金色底板。商店干员图片复用调配页的 `OperatorImage`，同一干员有精锐记录时使用调配页相同的图片记录，并实时跟随该玩家当前使用的皮肤；不再优先读取旧的独立商店立绘设置，自选和替补维持实际干员身份，图片缺失保留头像回退。`tools/check-shop-skin-browser.mjs` 验证皮肤切换、清除和不同玩家相互独立。右侧圆形策略入口已经展示本人的策略，效果列不再重复展示同一策略的小方框，其他增益及观察他人时的效果保留。

用户后续要求商店背景不透明：卡片底板、名称栏和装备栏使用不透明颜色，立绘不再套用渐隐遮罩。职业图标不再通过整体反色与混合模式显示；以 SVG 颜色矩阵将素材的暗色职业符号转换成白色，将白色栅格底及透明区保持透明，避免白框覆盖名称。

商店卡片叠放顺序按用户补充要求固定：不透明底板和名称底色在底层，干员图片在中层，盟约图标与文字在图片之上；名称底色由底板绘制，避免信息容器的背景遮住干员图片。

顶部局部参考修订：两个查看按钮使用小尺寸矢量放大镜，左侧青绿、右侧金黄，返回箭头及禁用状态保留。回合和生命值栏使用细线栅格，阶段牌采用双层倒角边框；盟约栏移到阶段牌正下方，显示灰底圆环、青绿档位、原有实际层数及名称，成员数和门槛保留在悬浮提示及详情中。滚动、折叠、查看队友和盟约详情入口继续使用原逻辑。

Bond-layer audio (#482): live own preparation gains arrive as `m.layer`; the displayed battle's `layer` tuples
play the same `bondUp` cue. A gain of several layers plays once, including gains to inactive bonds. The official
`ON_ACT1AUTOCHESS_ADD_BOND` bank allows one sound and replaces the oldest; there is no added cooldown. Existing
bond activation cues use this same channel. State snapshots, settlement backfill and buffered field-entry events
do not generate layer cues. Field entry, leaving the game and muting cancel playing or still-decoding layer audio.

`import { createFieldView } from './render/app.js'`

对局中的绘制异常，或页面在前台连续五秒没有完成一次绘制时，棋盘切换到简化视图。简化视图接续当前布阵或战斗数据，
本局保持使用简化视图，以免反复重建故障渲染器。切到后台时暂停检测，返回前台后重新计时。

```js
const view = await createFieldView(canvasHost /* HTMLElement */, { data, assets, audio })
view.setStage(stage)                         // draw tiles (procedural), devices
view.setCamera(kind /* 'prep'|'normal'|'unite'|'boss' */, { rect, side, half, shop, ms })  // animates camera; shop: false = the
                                             //   folded shop's prep camera (official shop-collapsed framing, §21.27);
                                             //   ms overrides the flight duration — the shop fold / unfold zoom takes
                                             //   the short FOLD_CAMERA_MS (render/app/tune.js, GitHub #602);
                                             //   'pen' pans to the enemy preview pen in 0.25 s (see below)
view.setPrep(privateState, { editable })     // render hand/temp/board pieces as chibis (spine or fallback); editable enables drag;
                                             //   a merge's new elite on the board plays fx.promote instead of fx.deploy (render/promote.js, §20.11),
                                             //   also after a battle (a merge between two preps: the last prep state is kept, §20.14);
                                             //   an operator new on the bench, a merge's elite and a piece put on another board tile land (§31.8)
view.replayDeploys(uids)                     // the round start: the own board's pieces land one after another, 50 ms apart (§31.8)
view.enterBattle(fieldMeta)                  // switch to battle rendering for m.field
view.pushSnapshot(snap) ; view.pushEvents(ev)   // interpolated rendering (100 ms buffer)
view.highlightTiles(tiles, style)            // legal/illegal placement, range preview
view.on('pieceDragStart'|'pieceDrop'|'pieceDragEnd'|'pieceClick'|'pieceHover'|'tileHover', fn)
   // pieceDrop: { uid, target: {area:'board',row,col}|{area:'hand',idx}|{area:'outside', clientX, clientY} }
   // area 'outside' lets the DOM UI decide: released off the grid or over DOM covering the canvas (the shop bar), mouse
   //   and touch alike — there is no drag-to-sell, the piece goes back
   // the drop target, its highlight and tileHover while dragging = the tile under the POINTER; an item dropped on a
   //   tile equips the unit standing on it (§18.1); a dragged unit follows the pointer and is never snapped to a tile
   //   (the free deploy drag, 2026-10-15; it replaces §27.62): its feet DRAG_HOLD_TILES below a finger,
   //   DRAG_HOLD_MOUSE_TILES below a mouse, closing the gap at DRAG_FOLLOW_RATE (render/app/tune.js); dropped, it
   //   glides onto its tile; an item plate on the pointer
view.pieceScreenRect(uid)                    // the drawn body's rect { left, top, right, bottom, width, height, x, y } (tooltips / overlays)
view.tileScreen(row, col)                    // { x, y, s, poly } client px of a tile top (direction wheel geometry)
view.holdPiece(uid, {row,col}|null)          // keep a dropped piece on a tile while its direction is chosen
view.settlePending(uid, sentAt?, graceMs?) ; view.cancelPending(uid, sentAt?)
   // the hold of a plain drag-and-drop (no direction step): a dropped piece stays on the slot of its drop target until
   //   the next m.private shows it THERE — a state older than the answer must not pull it back to where it came from,
   //   which is what a round trip longer than the gap between two states used to show (a deployed server: a piece
   //   dropped twice bounced home and back). The reply ends the hold: ok → within graceMs (the state that carries the
   //   move is written before the reply), error → at once. DROP_PENDING_MS is the safety net for a state that never
   //   confirms the slot; the rule itself is render/app/pendingDrop.js, its test test/render/pending-drop.test.js.
view.setPieceDir(uid, dir)                   // show a prep piece facing UP|RIGHT|DOWN|LEFT (wheel preview / stored dir)
view.resize() ; view.destroy()
```

`SnapshotBuffer` uses only the `teleport` fx with `kind: 'parasite'` and a unit id as an attachment position cut,
including moves shorter than the usual 2.5-tile snap threshold (假想敌：淤困). The cut survives cosmetic event
consumption and prevents the new position from being extrapolated as walking until the next snapshot confirms
movement. Other teleport effects retain the normal distance-threshold interpolation rule.

`createFieldView(host, { …, signal })` takes an `AbortSignal` (0.2.2, GitHub PR #302 by @siruimei07): an abort during the build — the Pixi load, the manifest, the fonts, the board art and the 3D board waits — destroys what the attempt made (the canvas, the ticker, the listeners, the observers) and rejects, a failure while it is built releases the same partial resources, and `view.destroy()` is idempotent. `ui/fieldHost.js mountFieldView(host, { signal })` aborts that signal when the engine fails, times out (12 s) or the owner unmounts, disposes a view a factory returns after that, and never clears the other children of `host` — the simplified view and a newer mount share it.

Asset URLs: the client takes every art, model and audio URL from `data/assets.json` and `data/local-assets.json` and builds none itself, so whatever the server puts in front needs nothing on this side. This fork serves them two ways (docs/ASSETS.md "Manifest URLs and cache busting"): a local install prefixes them with its release (`/_v/<tag>/assets/…`, server/assetVersion.js — the prefix names the whole release, so a URL derived from another file keeps it), and a CDN install asks `<base>/assets/…?v=<file hash>` per file (shared/assetCdn.js, `.assets-manifest.json`). Either way `validSpine` still sees `.skel`, pixi-spine finds the atlas and its pages beside the skeleton, and audio is fetched as the extension-less `/media/…` form. The two URLs the client derives from another file's — the 3D board's `tiles.json` beside the atlas and the token death sound beside `charDie` — are served `no-cache` (the board) or rebuilt on the *target* file's address (`public/js/audio.js tokenDieUrl`: charDie's own hash and query never apply to the file it names).

Boss combat and Hidden Core offer left, overview and right cameras in both client-side and streamed combat. A field with one player starts on that player's half and labels the other half 无人在家. A pair starts on overview.

Enemy preview pen (`render/pen.js`, `render/app/view.js`; research 09 §2): in prep the next round's enemies (`m.private.nextEnemies`; a scouted teammate's from their `m.field`) idle in the pen, rows 14–18 × cols 7–13, no bars, facing left. The pen shows with the prep camera — the own board, its shop-folded framing (the deploy fold included), a scouted teammate's board (their pen), back from the pen view (返回战场) — and with the pen camera (🔍▶▶, `setCamera('pen')`): the 3D board builds the pen block (`boardArea` → `AREAS.normal`: rows 13–18 × cols 6–14, the pen's two red gates (15, 7) / (18, 7) also present), the 2D board draws its rows (`bandFor` / `fieldRows` 6–18: the same pen in both, only the lit rect moves) and its figures show (`showsPen` / `penShown`; `view.stats().penHidden`). At the official prep framing its front rows stand at the top right of the view, beyond the board behind the upper gate, as in the official 休整期 (research 09 §2.1; the maintainer's recording, decision of 2026-10-15), so 🔍▶▶ pans to what is already in view. The battle cameras hide the preview figures. Legacy Final Assault / Hidden Core prep shows the round's leader on its spawn tile (`leaderShown`). Opening the preview uses `bossPen` on the same arena. Third-season boss prep shows its own preview tiles above the field, at rows 7–11 and columns 7–13. Third-season boss combat keeps the complete authored scenery. A camera flight keeps both ends' areas and rows and shows the pen when either end does (`restView` / `flightView`), except a flight from the prep camera into a battle camera: the pen goes with the battle start (`enterBattle` also empties its figures) and comes back as the next prep's flight begins. Superseded: user playtest #2 item 6 (2026-09-29) kept the pen to the pen camera ("the battlefield with the waiting enemies above it looked wrong — after 返回战场 and in every battle"); the maintainer's decision of 2026-10-15 reversed that for the prep camera, battles stay as they were (DESIGN §32.14.30). The DOM fallback (simplified view) still shows its pen only behind 🔍▶▶. Gate collection is independent of the pen block and figures: the 3D board keeps S/E gates from the whole grid across ordinary battle cameras (PR #595, §35.69 / §35.110); only `AREAS.boss` limits gates to its own arena. The 2D fallback keeps collecting its wire boxes from drawn rows.

Visuals: oblique perspective board (tilted ~30°, trapezoid tiles), raised highland blocks with side faces, road/floor/forbidden styles per research 07 §7, pulsing red gates, blue objective (3D board: `materials.js gateMaterial` after the client's `Torappu/Particles/Additive` / `AlphaBlend` — 2 · _TintColor · texture on the texture's stored values, alpha clamped; the start box tinted red (1, 0, 0) with alpha 0.134 → 0.229, the objective's additive part blue (0, 0.0897, 1) with 0.16 → 0.097, its alpha-blended part (1, 1, 1, 1), from the client's 2 s clip, `scene.js GATE_TINT` — the clip's keys are cubic segments with flat ends, a smoothstep between the two values (`gatePulse`); before, an untinted texture × a gain tuned by eye left the red box's dashes and glyph white, GitHub PR #571 comments; **[ASSUMED]** which of the clip's two renderers is which box, and white vertex colours), dashed hand pads. Units: Spine (Front/Back rule, feet anchored — flying units hover `FLY_HOVER` 1.3 tiles up, the client's 0.35 in character space, research 12, §25.13.5 — an enemy flyer from the road whatever tile it crosses (GitHub #277) —, shadow sprite on the ground), elite gold outline glow, tier chip, HP bar (green ally / red enemy), SP bar (skill ready glow; while an ammo skill runs it is the magazine instead — a yellow cell per round, emptying from the right, `b.snap ammo`, and the skill draws no standing aura, UnitInfo `ammoSkill`; with 设置「弹药数量」 on, its count `left/magazine` under it, §31.9), 斩业星熊's 我执 pool as a red bar over her drained HP bar (`b.snap neg`), 伺夜's 狼群 count as a row of diamonds under the bars, the lit ones the 狼影 left (`b.snap wolves`; 0.2.2, GitHub PR #303 / #378 / #383), 魔王's 「微尘」 as that many sprites of her own `C_Eff_Moire_B` region circling her at 1.15 tiles and 30°/s (the hidden 5★'s own orbit; S2's `outside_radius` widens it to 2 tiles, `b.snap motes`: 3, six while S2 runs, one less for six seconds after a mote touches an operator — a decoration only: the 4★'s collision is a whole-circle check, and the hidden 5★'s ring is not drawn yet), status icons, the element gauge row under the bars — icon + white bar of the remaining 元素值, element-coloured refill during a 爆发冷却 (§18.3, §20.8); enemies drawn × their official prefab factor (enemies.json `modelScale`, §20.4); an enemy's mode — the `form` of a sim fx (`shared/protocol.js fxForm`), or UnitInfo `form` for a view built later through `render/app/info.js renderInfo` — switches clip sets (`render/units.js FORMS`: 掠海漂移体 crawl, 暴鸰 bombed, 转译基底's forms, the 逐火 embers, the leaders' 重生, 守墓石像, the 孤岛风云 prisoners' warning and 解放; closing clips timed from the fx `dur`), a one-off cast (`PROJ[kind].once`) plays once, and a local-only model's web alias is tinted (`ALIAS_TINT`: 灼热 / 炽焰源石虫, §21.14); damage numbers (phys orange-white, arts purple, true white, heal green); projectiles drawn per kind, hit sparks and melee slashes, skill activation bursts and auras (§17.3); death fade for enemies, summons and devices — a knocked-out operator stays on its tile in its held Die pose under a redeploy ring (§18.3); leak flash at the objective. Fallback when Spine missing/failed: avatar in a rarity-coloured diamond with bob/lunge tweens — a failed or timed-out model is loaded again (bounded), and a view re-resolves its model and avatar when the asset manifest arrives late or the tab is shown again (§21.27). 60 fps target with ≤ 120 units (a crowd draws its Spine units through the cached atlas, `render/impostor.js`, each refreshed every k-th frame: the refresh turns follow this frame's update order — `ctx.impostorSlot()`, a counter reset at the start of every frame — so a frame refreshes ⌊n/k⌋ or ⌈n/k⌉ of n units instead of whatever random per-unit phases gave, and a unit not refreshed for 2k frames is refreshed regardless; GitHub PR #334 by @Cloudnyco, issue #327 step 1 — its step 2, a time budget by priority, is not done; a model whose pose cannot change — `SpineActor.poseHeld()`: a knocked-out operator in the held end of its Die clip, a frozen model — is neither re-posed nor redrawn, only its clock runs, until a new clip, a revive, a wind-up, a form's closing clip, a clipping switch or a zoom past the impostor's rescale threshold; an impostor's slot is sized from every clip the unit can play — measured once per skeleton, a few frames after the model loads (`render/spine.js clipBounds`, sampled within a 2.5 ms frame budget; until then the unit is drawn directly); no model shows its setup pose (one frozen before its first update — built while stunned without a stun clip — shows its clip's first frame) —, a clip too large for that box (`render/units.js impostorBox`: mostly a deploy drop from above) is drawn directly while it plays, and the atlas draws every slot clipped to its own rectangle (a scissor rect; every batch flush gets its own vertex buffer, which Apple GPUs need), so no pose is cut and nothing is left in another unit's slot (GitHub #542, §31.6); the redeploy rings draw one shared rasterised label per number, `render/textures.js downLabel`, the same pixels as a Text of their own). Picking (which unit a press / hover / dropped item is on) and the drag target follow one rule, `render/pick.js` — the tile under the pointer (§18.1); the Spine store never hands out a skeleton whose unload is in flight (§17.1).

Enemy skill clips (§35.19, §35.48): a sim ['cast', id, slot] swaps the unit's `skill` role to its slot's clip
(`anims.skills[slot]`, `UnitView.setSkillSlot`), which the SKILL anim code right after plays. A slot marked `strike` is an
attack-class skill the sim casts inside one of its attacks (its `before` hook, no skill window: 杰斯顿·威廉姆斯, “碎铳之簧”):
the 'atk' of that tick plays the slot's clip in place of the attack clip (`UnitView.onCast` within `STRIKE_WINDOW`; the
wind-up look-ahead `app.js onUpcoming` passes a cast of the attack's tick to `windUp`; `SpineActor.castStrike`), the next
plain attack its attack clip again. A form's clip set without a `skill` role (锏's second form) keeps the slot clips.

An attack-turn cast (§35.57) instead sends `['cast', id, slot, dur, clip]`, with no accompanying 'atk'. `clip` is the
official ability's clip length in seconds; `UnitView.onCast` plays `anims.skills[slot]` (else `anims.skill`) once at its
own speed through `SpineActor.castStrike` / `attack`. When `clip` is 0 the ability names no animation and the model
plays its attack clip [ASSUMED]. `app/windup.js` / `UnitView.windUpCast` start the clip ahead of the cast so its strike
frame aligns with the event; rendering consumes that wind-up without restarting it. Subsequent plain attacks keep
their attack clip.

The pre-game text fit (§35.56): while a strategy status shows, the draft's step name gives way at 大 / 特大 at any
width, and at heights ≤ 640 px; 小 / 中 retain it in taller windows. The guide button keeps its width. On short screens
(≤ 520 px tall), the briefing's step name may wrap, its header grows, and the 机变 timing line sits below its title.
Korean card text wraps between words; Japanese follows strict line breaking. [ASSUMED] font caps and the briefing
reroll banner's bottom margin follow the measured header / footer geometry (history §35.56).

Picture-only outfits (B6, §35.4): per the maintainer's 2026-10-18 option A, a `skins` record with pictures and no
Spine is wearable, labelled 「仅更换头像与立绘」. Owner-specific cards / panels / results read that seat's choice;
missing pictures and the battle model use the effective operator's defaults. #686's visibility switch and
stand-in / DIY resolution remain in force. [ASSUMED] E2 picture and illustration fields count too; metadata alone
does not. Official field separation and the exact fallback / live-update contract: [SKINS.md](../SKINS.md).

### Official battle effects (官方特效; render/vfx, 0.3.0)

`public/js/render/vfx/` plays the official battle effect prefabs that `tools/local-extract/fx.py` extracts from the
player's own client (the format: DESIGN §33, docs/design/vfx-format.md) on the 3D board. It is client-only: it draws
events the field view already receives, and the simulation, the protocol and the golden results do not change. The
history and the open points: DESIGN §32.14.25.

- **Files.** `available.js loadFxList` fetches `data/local-fx.json` once per page (the served view carries hashed URLs;
  an empty `{ groups: {} }` or a 404 means none; without it the Phase 1a `fx` groups of `data/local-assets.json` serve).
  `library.js FxLibrary` loads `index.json`, `textures.json`, the descriptors (compiled once per prefab:
  `effect.js compileEffect`), meshes (`normalizeMesh`: colours written as bytes are read as 0…1) and the WebP textures
  (`tex/half/` on the light tier) as they are needed. At the prep → battle switch the battle's units' keys are loaded
  (`wiring.js begin`; a unit that joins later, at its spawn event: `more`) and their programs and textures go to the
  GPU a few per frame (`system.js warm`, `WARM_MS` 2 ms); a texture on the GPU is not decoded again.
- **Simulation.** `psys.js` interprets Unity's ParticleSystem: the main module, emission (rate over time and distance,
  bursts with cycles and probability), the shapes, velocity / limit velocity / force / inherit velocity / noise /
  rotation / size / colour over lifetime and by speed, texture sheets, trails, sub-emitters, prewarm, start delay,
  simulation spaces and scaling modes, in fixed sub-steps of at most 1/30 s with a seeded generator. `clips.js` samples
  the prefabs' clips (transforms, active flags, material, renderer and system properties). `effect.js Effect` runs the
  hierarchy and the behaviours: ParticleEffect (delays, loop and stop fade, max lifetime, direction helpers, spawn
  location), ProjectileEffect, FxDelay, FxUVTweener(Advance), FxUVRotation, FxLODSetting, FollowMountPoint /
  FollowOwner, FollowDirection, OnPlay / OnFinish emitters, the Switchable*Effect variants, ColorModifier and
  PauseEffectIf (its CheckType conditions that a view can answer: facing, abnormal flags, sleep).
- **Clock.** The battle clock: the advance of the interpolated render time each frame (`app.js frameBody`, at most
  0.25 s), so the effects follow the game speed and stop with a paused or stalled battle.
- **Drawing.** Two passes in the Pixi stage, `vfxGround` (renderers lying flat within 0.25 of the ground, and those
  the client sorts before the units — a lower sorting layer, or the Default layer with a negative order: DESIGN §33.6
  — under the units) and `vfxOver` (the rest, over the units and the procedural fx), drawn with raw WebGL2 in Pixi's
  context
  (`gl.js FxGL`; Pixi's state is reset after the pass) and the board's camera: `system.js unityViewProj` maps the
  Unity battle frame (board frame through C = diag(1, 1, −1) about the centre (10, 9)) through `projection.js`'s
  camera, pixel for pixel. The entries of every live effect are sorted as Unity sorts them (sorting layer, order,
  render queue, distance back to front) and contiguous draws of one material are merged; a ZTest material tests
  against a depth pre-pass of the board's tile heights. The Pixi canvas is transparent over the three.js board, so the
  blend factors are rewritten for premultiplied compositing: a straight alpha blend becomes (One, OneMinusSrcAlpha),
  additive blends keep the destination alpha, and the Multiply family darkens through (Zero, SrcColor).
- **Shaders.** `glsl.js` holds GLSL ES 3.0 programs written for the client's particle shader families (no official
  source is in the repository): basic, legacy premultiplied / alpha-blended, standard unlit, dissolve (tween, vertex
  colour, double, custom data), disturb (origin, anchor, custom data, ramp), ramp, mask, rim, flipbook and multiply,
  with `_Time` on the battle clock, the custom vertex streams and FxUVRotation as DESIGN §33.6 / §33.11 resolve them.
  A shader of no ported family (GrabPass distortion, RGB split, blur, toon, matcap, outline, …) draws with the basic or
  dissolve program by its name and is logged once (`materials.js fallbackLog`).
- **Wiring** (`wiring.js FxWiring`, from index.json §33.12). An attack: its cast rows on the attacker — the
  ON_CAST_START ones when the attack's wind-up starts its Spine clip (`app.js onUpcoming` → `castStart`, as far into the
  effect as the clip started), the ON_SPELL_ON ones at the 'atk' event; a NONE row's first slot, a directional row's
  slot for the facing, `hookEffectAfterFirstAttack` / `onlyOnce` by the unit's attack count; a looping row, and a
  looping prefab on a one-shot row, stops at the cast's end: the clip's end at its own speed, else after 0.6 s —, its
  `castTarget` / `inputTarget` rows on the target, its projectile's flying effect (the projectile class's own, not a
  chain line or a harpoon's rope: `flight.js projectileParts`) flown from the muzzle — the bone where the model draws it
  at the attack clip's strike frame — to the target's HitPoint in the sim's flight time (homing, the client's Paracurve
  arc and AmiyaS2 wobble) with `onHit` on arrival — a harpoon's rope stretched from the shooter's point to the head
  (its LineRenderers' end points: `effect.js linkLines`), its `toTargetOnStart` / `toTileOnStart` on the target and
  its tile as it starts, a timer projectile's hit at the end of its life (§33.16) —, its hit rows when a melee or
  direct blow's damage lands (else the generic hit by damage type) — a projectile attack's with its projectile's hit, the
  damage or heal the sim lands for a shot before its drawn hit covered by it (round 46, §33.16 "Hits against the sim's
  timing") —; a direct ranged attack with official rows draws no procedural shot; a chain's bounces after an official
  shot of a chain projectile draw its line and hit (`wiring.chain`). One attack on several targets — the sim sends an
  'atk' per target in one tick — casts once (its target rows play on each). Index version 2 (0.3.0 Phase 3c, §33.16): a
  melee blow of a unit that is blocked or blocks (UF.BLOCKED), and every attack of a mode without `attack`, plays the
  mode's `combat` (so does a 领主's ranged-kind 'atk' on the enemy it blocks, round 46); a group ability plays the sub-abilities that fire (a Parallel group all, a Random group one picked by
  a seed of the unit's id and attack count, the others the one that fits the attack's kind) and flies the first one's
  projectile; a MultiHit emitter's hit groups play by the hit's order in the blow's frame (group min(k, last); in turn
  with `useLoopHitEffect`, seeded with `useRandomHitEffect`, the first only with `oncePerTarget`) and its rows without a
  group on every hit; an UberAnimation replace group's rows play with their animation (index v3: `loopType` 0 in turn, 1
  a seeded pick); an InCertainMode emitter's rows only in its mode; a VigilWolf row bound to a buff of its owner never.
  Index version 3 (Phase 3d): a group's `select` picks its sub-ability (parallel all with its main first, random seeded
  and never the previous one with `diffFromLast`, loop / sequential in turn, the first of the attack's kind else, a
  burst attack left out); a shot leaves from its ability's `mount` (a `mountGroup`'s points in turn or at random) and a
  multi attack flies its `additionalTimes` follow-up shots every `triggerDelta` s. Also the generic heal hit, the status
  loops (`generic.status` by the sim's status names) on the unit's mount point while they last, and the unit's own death
  / deploy effect or the generic one. A drawn official hit replaces the procedural spark and slash (the numbers stay);
  what index.json does not drive — a unit it does not list, a chain no official shot opened, an enemy skill no signal opens (Skills,
  below), a talent no signal binds (Talents) — stays procedural. `mounts.js` reads the skin's points (HitPoint, Muzzle,
  HeadPoint, Special points; front / back skeleton, mirrored for a unit facing left) at the unit's feet — a point a
  BoneFollower keeps on a Spine bone where the model draws that bone (`UnitView.boneOffset`) —; an effect with a
  FollowMountPoint follows its point, a weapon effect (and a MUZZLE_POINT / Special-point spawn) with the point's
  rotation; a mode's facing variant plays for the unit's facing (DESIGN §32.14.36). An effect played before its prefab
  loaded is placed by index.json's summary (`prefabs[key].spawn`, its FollowMountPoint's `follow` point from the first
  frame) and takes up its rotation, direction and pause behaviours once loaded (round 46).
- **Skills** (0.3.0 Phase 3b – 3d, `skillfx.js SkillFx`, owned by the wiring; the plans of `skills.js`, DESIGN §33.12
  and §33.16). A battle unit resolves once to its official skill and plan (its data record: `ctx.lookupDef`) and its
  秘术师 charge plan. ['skill', id, 1] plays the plan's `start` and `range` and starts its `loop` (held for the skill:
  stopped with the effect's own fade on ['skill', id, 0], the unit's death, leak or retreat, the battle's reset); 0
  plays `end`. A view built mid-battle (a reconnect, a watched field) starts the loops from the snapshot flag UF.SKILL;
  a passive loops while the unit is deployed (its start one-shots once per deployment; a PASSIVE skill its kit runs
  as a timed one — UF.SKILL seen — follows its events); `ready` loops while sp ≥ spMax > 0 and the skill is off. While
  the skill is on its attacks use the plan's mode (`modeName`; the old `S<n>` rule without a plan): a skill with an
  attack ability of its own replaces the mode's rows with its own for an attack of its kind (a heal, a shot, a blow — 斩业星熊
  S2's shield throw is no melee blow) — cast and range on the owner (ON_CAST_START rows with
  the wind-up: `app.js onUpcoming` sees a ['skill', id, 1] queued before the 'atk'), `aim` on the target, its hit
  groups on the target (the k-th HP 'dmg' — or 'heal' — on it in that frame plays group k; an element gauge fill is
  no hit), its own projectile for a ranged one —, else its `each` rows join the mode's; the buffs of its attacks loop
  on their targets for the blackboard's duration (a status loop of the same key takes over); `trigger` plays on the
  owner's damage (once a frame). An instant skill whose kit made no attack between 1 and 0 plays its attack's cast
  once. 深靛's stored energies (b.snap `energy`, sent whatever 设置「秘术师能量」 says): each store plays its one-shot and
  lights the next slot's loop at its Special point; an attack flies one projectile per stored energy from its slot
  beside the shot (the sim's 1 + n hits) and the slots go dark; a death or redeploy dims them. When the official layer
  shows a skill, its procedural activation burst and aura are not drawn, and neither are the kit 'fx' it stands for
  (`simFx`): a cast flash on the owner in the frame of the skill start or, tagged with the skill, while its loops play;
  a skill-tagged fx standing for the plan's `pulse` rows (its buff's ticks on the owner, its other hits away from it),
  which play there; and `skills.js FX_BINDINGS` (克莱门莎 S3's 'lock': her skill projectile's mark and three strikes on
  the tile, which also stand for her 'blast's there). A skill with nothing official (no plan, or none of its rows
  extracted) keeps the procedural burst and aura. An effect a plan reaches two ways (a buff's `_buffs` and
  `_extraBuffs`) plays once. A skill attack flies its ability's projectile (index v3 `projectileKey`, else the naming
  rule) and the buffs of its attacks last their `life` (LIMITED: its time or the record's blackboard key; INFINITY: the
  skill; IMMEDIATELY: once). Enemies (index version 2): an enemy's skills by its data record's `skills[].prefabKey`
  (the slots); a skill's window opens on ['cast', id, slot, dur?] (the sim sends it since 0.3.0 Phase 3d: SIM.md) or,
  for an enemy whose record has a single skill, when the snapshot's anim turns SKILL (the sim holds it 0.5 s after an
  ability fires): its start, range and loops play and the enemy's attacks in it use the skill's attack rows (with no
  attack in its first frame, its attack's cast plays); it ends once the anim leaves SKILL and its `dur` (else 0.3 s) is
  over, or on the enemy's death or leak. An enemy in a form whose name is one of its modes' attacks in that
  mode and plays that mode's copies of its skills. A summon's skill — its record's, else the only one its unit has —
  plays like an operator's.
- **Talents and abilities** (0.3.0 Phase 3d, `talentfx.js TalentFx`, owned by the wiring; the bindings of `talents.js`,
  DESIGN §33.16, index v3 §33.17). A battle unit's talents in force — an operator's by its record's talents through
  `talentKeys` (a module's with its module, the trait's always, a node valid with one skill only with it), an enemy's
  all — and its common / general abilities and trait play by `when`: deploy talents at the 'deploy' (an enemy's or a
  summon's 'spawn'; render/app.js `wiring.spawned`) once per life, with their loops while the unit stands; passive ones
  while it stands (a mode's copy, a general ability, while that mode is on); toggles while their checkers hold on the
  snapshot (HP ratio, UF.BLOCKED, the 隐匿 UF.STEALTH, a blocked checker's restore delay); an enemy's 重生 from the
  knock-out form fx (the handler's loop) to the stand-up fx (its end, the 无敌 loop for the enemy record's blackboard
  time, the buffs it leaves) — render/app.js hands every form fx to `wiring.form`, which also sets the unit's attack
  mode from the data (`talents.js formModes`: a 重生's second form, a husk's, 风丸's 替身 → Stand); a node a template casts on
  the sim's fx (a fatal blow's 'substitute' / 'undying', the stand-in's end 'swap' / 'dollEnd', the skill start, the
  deploy); a talent attack on the kit's 'extraAttack'; an arts barrier's talent until 'shieldBreak'. One effect plays
  once per spot whichever binding wants it. When the official rows draw a kit fx's or a form fx's moment, its procedural
  fx is skipped.
- **Floating units** (0.3.0 round 46, `funnelfx.js FunnelFx`, owned by the wiring; the plans of `funnels.js`, DESIGN
  §33.18). The 驭械术士's units are effect prefabs the official attack abilities show at the operator's Special points: at
  home their loops (a mode attack's FunnelEffectEmitter idle — its back and overload variants —, or a funnel shot's
  passive look, which TalentFx leaves to FunnelFx) follow the point where the model draws its bone, with the point's
  rotation (their FollowMountPoint, as the wiring places every one: `mounts.js`, DESIGN §32.14.36); with the owner's
  'atk' the attached units (荒芜拉普兰德) leave home and each lands with its 'dmg' after the body hit (the wolf's lunge),
  then comes back; a funnel shot flies from its mount (洛洛, 至简, 耶拉, 澄闪, 至简 S2's own);
  the kit's 'drone' fx are the remote units' hits (洛洛 S2, 耶拉 S2, 澄闪's skills: the unit beside the enemy, its groups in
  turn, the overload look; it returns after 2 s without a hit or at the skill's end); 荒芜拉普兰德 S3's 'drones' /
  'droneLock' / 'drone' drive her dispersed wolves (spread, chase, latch, hits, the trace and latched marks). Those kit
  fx (the light pillar, the reticle, the overload chevrons) are not drawn procedurally while the units' effects are
  there; without them the procedural look stays.
- **Budget.** Tier 完整 (`full`: up to 220 effects and 6,000 particles, full-size textures) and 精简 (`lite`: 90 and
  2,500, half-size textures, half the emission, the prefabs' FxLODSetting nodes off, no rim or distortion lookups).
  Past the caps a new one-shot is dropped (loops and projectiles always start), and so is a one-shot whose prefab
  loads more than 0.6 s late; a one-shot nobody stops ends after its authored duration, a looping prefab nobody owns
  after 8 s at the latest, and an OnPlayEmitter's looping effect with the effect that played it; finished instances
  are pooled per prefab (up to its `_preloadCnt`, at most 12).
- **Setting.** 设置「官方特效」 (`officialFx`: auto / off / lite / full; `tier.js resolveOfficialFx`: auto is 完整 on a
  desktop and 精简 on a touch device) shows only when the served list names effects. The files are the server owner's
  extraction (`tools/local-extract`), served to every player of that server: a remote player sees the host's effects,
  whatever client they have. The effects draw on the 3D board with WebGL2 only; the 2D board and the simplified board
  keep the procedural effects. A tier switch clears the effects; the skill loops that should run start again quietly.
- **Dev.** `public/dev/fx-viewer.html` plays any effect key (`?key=`, on a unit's mount points with `&unit=`;
  `?attack=<unit id>` repeats that unit's attack from index.json through the wiring; `?skilldemo=<unit id>&s=<slot>`
  cycles its skill through the wiring — on, an attack a second, off — with `&instant=1`, `&passive=1`, `&charge=<n>`,
  `&ready=1`, `&hits=<n>` (damage events per blow: a MultiHit attack's groups); an enemy's opens its window with the
  snapshot's SKILL anim and the 'cast' slot, `&block=1` for its combat, `&form=<form>` for a form's mode (skillCmd also
  drives talents: spawn, hp, flags, form, kitfx); `&tier=`,
  `&stress=<loops>,<hits per s>`); `public/dev/battle-perf.html` takes `&fx=off|lite|full|auto`
  and `tools/perfbench.mjs --fx`; `tools/vfx-skill-coverage.mjs` prints the roster's plan coverage and what the battle
  view plays of it.

---

## 10. Client UI (screens & components)

Look & feel: research 06 §11–§12 (near-black green-grey panels, mint `#4ed8af` accents, gold prices, bracket frames, hexagon badges, bond discs, 7-segment countdown). Fonts: Noto Sans SC (Google Fonts with local fallback), Bender/Novecento self-hosted for numerals and Latin micro-labels.

First paint (2026-11-16): the first screen paints in the local fallback faces with the base stylesheet. The optional
Google-hosted fonts are addressed only after `load` (`public/js/webFonts.js`; `display=swap` swaps them in), the web UI
theme pipeline (`ui/uiThemes.js`: a 110 KB manifest, the selector art pack and the profile CSS) runs in parallel with the
boot — only a stored non-default theme holds the render back — and PIXI / pixi-spine are prefetched when a room is entered
(`main.js` `warmGameData`), never at parse time. Measured on a throttled phone profile (2 Mbps, 4× CPU, 914×411 @3.5×):
the app on screen 9.8 s → 4.5 s and first paint 3.3 s → 2.0 s.

Screens: **Title** (season art backdrop, 开始 → nickname), **Lobby** (laid out like the event's entry, PR #643 split 6: the official entry backdrop `entry/entry_bkg_01` / `entry_bkg_02` and emblem `entry/season_logo` in radar rings — a dark field and the title's dot emblem without the art pack —, or one of the generated 大厅场景 (夜巡 / 霜原 / 烬野 / 静默, `ui/hubScene.js`, original drawings) and the player's own picture / video over it with its 暗度 (大厅背景与音乐, `ui/lobbyMedia.js`, PR #643 split 8 — the same dialog sets the player's own lobby music: `audio.setLobbyTrack`, every screen whose BGM key is `lobby`, decoded from the file's bytes; the files stay in this browser's IndexedDB, and the site CSP's `media-src 'self' blob:` is that video) —, the 成就统计 card — the lobby's statistics entry, the top bar has no 统计数据 chip (the maintainer's decision of 2026-10-21) — (a dusk scene with the emblem, the official trophy medal `medalIcon/*` and count — the same trophy number as 统计数据's 获得奖杯 — and the LV, counted from this browser's records as the settlement counts it; read without writing, again whenever 统计数据 closes; it opens the 成就统计 window — `screens/stats.js` AchievementDialog, a `Modal` under an orange banner with the profile, bond and strategy records of this browser, no gameplay-plugin match in its peak or strategy marks (`ui/stats.js` achievementRecords, also 统计数据's unless 含插件对局), loading chess / items / backups for the lineup, 查看完整统计 → 统计数据; on screens ≤ 520 px tall, where the left column gives way, a 成就统计 plate under the right column's two opens it [ASSUMED: remake layout]), the 好友 tile (server-backed, `ui/friends.js`: 好友 / 申请 / 黑名单 + 搜索, 在线数) and 作战提示 at the left (the 密钥加入 tile was removed 2026-10-29 — 同盟模拟 carries its own key entry, and `/?room=CODE` links join directly, `main.js` schedulePendingJoin), the light S.W.E.E.P.报告 / 干员调配 plates at the right, the 独立模拟 / 同盟模拟 entries at the bottom right (the cards follow 文字大小 as a whole — 2.3 × 1.34 `--t`, the icon .42 `--t`, the names .3 `--t` wrapping between words (Korean between words only, `word-break: keep-all`), the text below the icon (the card's top padding; on a short screen the decorative line beside it, .44rem), both cards one height; Japanese never starting a line with a small kana or ー (`line-break: strict`); on a short screen the entries are at least 128 px wide and their text is its 中 size plus a pixel a step (`--t-step`, theme.css); a plate's label wraps beside its glyph rather than an ellipsis; the title follows 文字大小 while it fits on one line clear of the side columns [ASSUMED: the sizes, §35.18 text-fit review and its review]); 独立模拟 opens 选择模拟协议 — a full-screen `Modal`: the selected difficulty's scene and brief at the left (`ui/protocolScene.js`: the official `modeChoice/*_rhodes_island` picture as an SVG `<image>`; around it original drawings [ASSUMED: no official source] — a survey grid, two squares of defenders (more with the difficulty, decoration only), a cable with a light running down it, a callout; the drawn hull when the picture fails to load; it comes up dark, then in the new colour, on each change), the four difficulty cards down the right (a 5.6rem column, at least 300 px [ASSUMED]; the chosen one slides out with the 已选定 stamp; where they do not fit their column — 大 / 特大, a small window, a long language — they drop their descriptions, then show their names only, the brief adding the chosen difficulty's effects and rounds: `pickCardFit`, `data-fit` [ASSUMED]), the test-room box in test mode, 开始独立模拟 —; 同盟模拟 (or 密钥加入) opens 选择同盟方式 — a full-screen `Modal`: a radar (original drawing, `ui/matchFlow.js`; its read-outs hold still with reduced motion) with 玩法说明, the 创建同盟 card, which creates the room at once at the remembered difficulty, changed by the host in the room (the event's 联合模拟, research 06 §3.2; the maintainer's decision of 2026-10-21 — `room.create` without a difficulty also starts at 标准, server/lobby.js `DEFAULT_DIFFICULTY` [ASSUMED]), the test-room box under it in test mode, and the 加入同盟 card: the key field (the project's `TextField`: IME-safe Enter, the normalised key written back, no length cap before `normalizeCode`, so a long pasted invite link keeps its key; its placeholder the field's name 同盟密钥 on a short screen and wherever the whole 输入同盟密钥 / 粘贴邀请链接 does not fit the field — `TextField placeholderShort`) with 观战, the recent keys, which only fill it, 加入同盟; the difficulty is remembered (`sp.pref.lobby.difficulty`: 独立模拟's pick and the host's room pick once the server took it); 转场 (PR #643): the hub and both dialogs come up from black, their panels sliding in one after another, and the 已选定 ring is drawn on each pick — none with reduced motion; a 设置 button left of 玩法说明 opens the title screen's settings dialog, GitHub #238; the S.W.E.E.P. plate opens the read-only **S.W.E.E.P.报告** — `screens/sweep.js`, a full-screen `Modal`: 盟约报告 / 策略报告 / 敌方资料 after the event's report screen, and the enemy codex whose per-stat letter grades are the official handbook bands, factions.json `handbookLevels` from enemy_handbook_table `levelInfoList`, the enemy's own number beside each), **Room** (laid out like the event's room: 4 tall seat cards — P#, 创建者, the ready state at the bottom, the name plate under the card; a doctor's card shows its 名片干员 portrait: the player's pick from 更换立绘 on one's own card (the project's `Modal`: search, rarity tabs, 默认, its tiles in one's own outfits, at least 6.6em of the names' font so the names wrap whole; a pref — `ui/seatArt.js cardStore` — sent as `room.card` by `ui/loadoutSync.js installCardSync`, which retries RATE / TIMEOUT / OFFLINE, and which the room sees as `room.state.seats[].card`) [ASSUMED: a pick kept in this browser stands in for the event's account assistant, 名片形象], else one of the 5★/6★ operators chosen by the player id, the same on every client (`ui/seatArt.js`) [ASSUMED: a remake rule]; the portrait wears the player's outfit (the maintainer's decision 4 of 2026-10-21, docs/SKINS.md: one's own card this browser's choice at once, another doctor's the map that seat published — `room.state.seats[].skins` — unless 「显示其他玩家的皮肤」 is off, the default art when this page lacks the appearance; `ui/seatArt.js seatCardSkin`, also on the draft's name cards); without the art pack the avatar frame; the card's text in flow — the badge, 更换立绘 and the tags at the top, the operator's name and the state at the bottom —, wrapping (Korean between words only, `word-break: keep-all`), capped on a short screen at their 中 size plus half a pixel a step above it (`--t-step`, theme.css), the avatar frame (2rem at 小, less as the text grows) shrinking first; the 连接中断 band in flow, hidden on a short screen where the state says it, as is a modded room's 插件内容就绪 tag and your plate's 你 tag (the corner mark says it, `role="img"` named 你 for screen readers); the state as wide as the card (it takes the art's side padding back); Japanese never starting a line with a small kana or ー (`line-break: strict`), and no last line of a single character where a line above can give it one (`text-wrap: pretty` on the paragraphs — the room's status line, 独立模拟's briefing, the hub's tips, 选择模拟协议's description and hint —, `pretty` on 选择模拟协议's big button label too, which grows with it, while the room's big button wraps plainly, since Safari's `pretty` broke its Japanese 「シミュレー|ション開始」 inside the word; `balance` on the short labels — 添加 AI 队友, 等待博士加入, the picker's names —, since WebKit's `pretty` adds lines to short labels; `balance`: Chrome 114+, Safari 17.5+, Firefox 121+; `pretty`: Chrome 117+, Safari 26+, Firefox wraps as before; Japanese strict in every dialog too, and Japanese phrase breaks — `word-break: auto-phrase`, Chrome 119+ — on 添加 AI 队友 and 选择同盟方式's note); on a phone an AI teammate's plate drops the name's 「AI·」 prefix (the avatar's badge and the AI 队友 tag say it) and English 「Copy」 sits higher in its button above 中 (2 px at 特大); 独立模拟's card 2.7 × `--t`, on a short screen at most 3.4rem as a co-op one, its briefing there up to `min(11rem, 62vw)` and tighter above 中 so it does not scroll, the difficulty's code in its title on one line [ASSUMED: the order and caps, §35.18 text-fit review and its reviews]; an empty seat: 邀请 (copies the key) and the host's 添加 AI 队友 (it wraps); the host's 移出 / 移除 AI 队友 at a card's top right —, the 同盟密钥 with 复制 / the link and 干员调配 at the top right, the bottom: the ready count and status, the difficulty pill and ⚙ 同盟设置 — the room's settings, since a co-op room is created before its difficulty is chosen: the host's pill (or ⚙'s 模拟难度 row) opens 选择模拟协议 with 确认, which sends `room.setDifficulty` and closes only once the server took it, its hint giving the server's rules (the other doctors ready again; a plugin mode is left); ⚙ lists the 模拟难度 and the co-op 「AI 队友最后选择」 switch (host, off by default); the others open both read-only (the cards disabled, 由创建者选择 / 由创建者设置) and get a toast when the host changes the difficulty [ASSUMED: a remake aid] —, the big 开始模拟 / 准备就绪 button (its label wraps onto a second line and the button grows rather than cutting it — its own rules in `css/screens/room.css`, 18–20 px on a short screen at 小 / 中 and a pixel more a step above [ASSUMED] —; never squeezed by the status line beside it, a spectator's 观战中 with its eye in the mark's place; a disabled reason in the project's Tooltip; ⚙ takes the event's 快速搜寻 place — matchmaking is dropped, PR #643 keep / drop list of 2026-10-15; a plugin mode shows as an orange chip beside the mode name); the same 设置 button; 转场 (PR #643, [ASSUMED]: the design and timings are the PR's, not a recording of the event): the room comes up from black, the seats rise one after another, and a seat that turns ready (or an AI teammate added while the room is open) flashes once — `ui/transitions.js` useRise, none with reduced motion), **Briefing** (INFO_CHECK, laid out like the event's, PR #643, video 6:29–7:51: a step header — exit and ping, the difficulty, 1/2 确认本局信息 — over one column of sections that come up one after another: 本局遭遇敌方 (the boss art, name, final-assault round, abilities, the stage and the special enemies with icon, name and description — the shared `ui/matchEnemies.js` block, §35.6; the name under each icon and the description in PR #828's Tooltip — hover, keyboard focus on the icon (focusable, named by the type, `aria-describedby` an `.sr-only` copy of the text) or a long press (≥ 450 ms) on touch, with a 10 px floor on phones —, the maintainer's decision of 2026-10-22 (decision 8 of 2026-10-21, variant (b)); [ASSUMED] the layout, no official screenshot of the screen), 核心盟约, 附加盟约 with the legend, 本局禁用干员; 已就绪 x/4 (no colon, research 06 §4.1) and 准备就绪 at the bottom; the setup reroll strip when it applies), **Band draft** (2/2 选择策略: the step header with 本局信息 beside the difficulty and the turn line at the right — 👆 请选择策略 with 跳过选择 / 无法跳过, X 正在选择策略… with an hourglass, 策略选择完成 · 正在进入模拟…; the order as name cards — the doctor's 名片干员 art from `ui/seatArt.js`, the avatar, the best trophy medal of this browser, the state box, a ✓ that flashes in on a pick; a 4-wide wall of strategy portraits with 已被选择 / SELECTED and the official orange corner badge (`statistics/strategyBadge`) on a strategy with its `bands.victorCount` of clears — `ui/stats.js` strategyBadgeIds, the stats page's rule, via `bandDraft.js` draftRecords, read in an idle callback after the screen is up — and 已通过模拟 N 次 in the detail pane [ASSUMED: local records in place of account data]; a tap opens the detail pane from the right — the order narrows —, 确认选择; after the own pick 已选定策略 replaces the wall; the official 请选择策略 band (`ui/turnBanner.js`) with the 轮到你 sound when the pick becomes the player's, co-op and solo alike (the maintainer's decision of 2026-10-21; [ASSUMED] for solo, the footage shows co-op turns only), once its art is in — the sprites are fetched as a room is entered (`main.js warmGameData`), the match screen opens and the draft mounts; a turn whose art is still loading plays the band as soon as it arrives (it never takes a click), up to 5 s (`TURN_BANNER_LATE_MS`, [ASSUMED]) after the turn began; 本局信息 opens the briefing's leader (name, abilities and final-assault round), battlefield, special enemies (icon, name and description), bond rows, legend and banned operators again in a read-only dialog — shared `ui/matchEnemies.js` and `ui/matchInfo.js` blocks, §21.28, §35.6; when the draft is over the screen stays `DRAFT_HOLD_MS` 0.7 s on 已选定策略 from the last draft snapshot — `gameLogic/draft.js` heldDraftPub —, inert, and goes to black), **协议启动！** (BATTLE_CHECK: the official battleReady/* boot screen as in the event's footage, video 7:43.3–7:46 — the Rhodes Island ship builds up near white out of the screen, shrinks into the ring as it darkens (transform and opacity only, so it stays smooth while the match screen sets up under it), the panel comes with a teal wash, the cards per doctor open out from their avatars with lines into the ship, 协议启动！ settles from large, 正在连接… last (in by 2.1 s); shown from the match screen's first frame and at least `BOOT_MIN_MS` 2.3 s — once its sprites are loaded, else the 协议启动 banner; `ui/protocolBoot.js`. The held draft and this minimum together are the official 3 s BATTLE_CHECK (activity_table enterStepList 协议启动 time 3, `timers.battleCheck`; the maintainer's decision of 2026-10-21), so it starts to leave as 回合开始 begins and the round-1 plate comes in under its 350 ms fade, inside 回合开始's 2 s — [ASSUMED] the 0.7 / 2.3 s split; PR #643 held 1.6 s + at least 3 s off the footage, where the event's client presumably also loads the battle behind 协议启动！), **Game** (Pixi field + DOM HUD: top bar laid out like the event's (PR #643 / #827, §35.18, video 8:01: [🔍] and [🔍▶▶] in bracket frames, + marks, one long band with 回合 N — the number flips on a change — on its left half and the LP tower on its right half — white in a normal round, never over the pending-leak red of GitHub #479 —, the phase capsule as a bevelled plate in the middle with its scenes kept on the pill inside it, and the official deco type above — `hudPanel/frame_deco_txt1` / `txt3` RHODES ISLAND TERMINAL SERVICE over the halves, `frame_deco_txt2` STRONGHOLD PROTOCOL over the plate, aria-hidden, the same words as text without the art pack — a text that gives way under 768 px, where it is wider than the narrowed band — (`ui/hud.js` DecoType); [ASSUMED] the deco placement, the colours, the flip and the second + mark, and the CSS frames, halves, round chip and plate standing in for the unpainted hudPanel `bg_check_btn` / `frame_mid_normal` / `frame_mid_boss` / `bg_round`; under 768 px the halves shrink to their content so a boss round's capsule clears the corners; the HUD waits hidden only while 协议启动！ shows and comes in as soon as it leaves — the plate drops in, the band opens to both sides, the frames slide out, the corners, the team column and the shop follow, ~1.2 s, order and timings [ASSUMED] —, `screens/game.js` hudIn; a capsule scene due meanwhile waits for it, so the round-1 回合开始 kettles and plate play over the visible bar (the maintainer's decision of 2026-10-21); never held behind a plugin window, none with reduced motion) with round/phase capsule (the kill counter reads 已解决 / the round's own enemies: a leak counts, a split child or summon is in neither number, §14; at each phase change the capsule plays a 2–3 s scene of the official hudPanel/trans_* sprites — kettles at 回合开始, the robot meeting the enemy at 作战 / 联防 — none with reduced motion or without the art pack, `ui/hud.js` capsuleFxKind)/LP (live during the own battle, §17.5)/timer/ready, and beside the latency a 观战席 capsule (eye + count, a roster with the host's ✕) while the room has spectators (GitHub #120); bond strip + popups; left team panel with LP/status/emote bubbles, click to watch (a boss round frames the viewer's pair in green, §15); bottom shop bar (level card, 3–5 chess cards — a slot the upgrade just opened is a bare frame until the next refresh, GitHub #332 —, item card, funds, refresh, freeze, collapse; 准备就绪 folds it and cancelling unfolds it, GitHub #138; picking up a piece on the own prep board — 部署干员 / 装备 / reposition, and a legal drop's direction wheel — folds it and zooms to the shop-collapsed prep camera for the interaction's duration, then restores the player's own fold state (the drag never writes it), GitHub #602); detail panel on click/hover (header with bonds, then 特质 — the operator's own effect — right under it, 特性, stats (live: the battle's own numbers / the start-of-battle ones in prep, §18.5), skill, module, equipped items, talents: §17.5); enemy preview drawer (next round enemies with counts, factions; its 本局信息 tab lists the briefing's disabled bonds and banned operators, §21.28); 机变 overlay (the official 悬赏决策 look, the event's video 9:59 – 10:16: the header 「name | description」 over the timing line, the player deciding or 当前轮到你决策 and the countdown at the right — the pick order is no list of its own but a ✓ (picked) / ••• (deciding) on the team panel's portraits, `choiceOverlay.js spMarks`; the official card: a charcoal card in a light frame, framed icon + name, the effect text — data `descRaw` — under it, the taker's round avatar on the top-right corner, a taken card flat grey; two taps — the armed card in a white frame with a ☑ 确认选择 strip, §18.2, §20.7; when a shared draft's pick comes round to the player, and as a solo draft opens (the maintainer's decision of 2026-10-22, decision 7 extended; [ASSUMED] for solo), the official 轮到你选 disc — effectChoose/* sprites, `ui/turnPopup.js` — pops over it for 1.2 s with the 轮到你 sound, after the round plate and the 机变阶段 banner when a draft opens on the player's turn (the wait restarts as each mounts: at most 2 s for the plate, 1.8 s for the banner; [ASSUMED] the order and the bounds), none without the art pack or with reduced motion); merge reward overlay (the promotion reward, or a special offer — 凯瑟琳's 定向投放 … — as item / chess cards under its source's label, with the count of offers queued behind it, §21.2); phase banners, and the official round plate at 回合开始 (`ui/matchPopups.js`, the `roundStartDialog` sprites: the robot · 回合 NN · 获得 +N, the income as m.private.funds rose since the phase before; a watcher — eliminated or a spectator seat — gets 观战中 under it and no 获得, GitHub #236; the 剩余 N 回合 strip from three rounds before the final assault; inside 回合开始's 2 s — in round 1 it comes in as 协议启动！ starts to leave, with the HUD's entry, never over the hidden top bar) and, for 联防, the same plate in orange with the official 联防 faces (`hudPanel/trans_coop4` / `trans_coop3`) and the banner's words; and, once their official art is in, 最终攻势 opens with the merged-LP plate and 隐秘核心 with 隐秘核心已解锁, and the run's end (击败了全部领袖！ / 未能击破隐秘核心 / 模拟中断) shows inside the server's pause before RESULT, never delaying it (`ui/bossPlates.js`); the round's result box at SETTLE (the official 「作战结束」 + 「全员无伤！」 / 「生命值减少 −N」 for the viewer's own LP — after a 联防 the server's charge, `m.public.uniteResult.losses` — with the matching BATTLEOVER sound; none in the boss rounds or for a viewer not in the round; GitHub #235, PR #112); ticker (by broadcast priority, highest first; a leader-damage line plays only in its round and a player's newer one replaces the older, §21.10); toasts; the 协议已失效 dialog when the player's own LP runs out while the team plays on (the project's Modal over the official map, an original pixel face — no sprite exists —, 继续观战 / 离开模拟; `ui/downedPlate.js`); emote wheel; settings (volume, quality, show damage numbers, the optional ammo count)), **Result** (the official settlement flow in the official `settle/*` art, each sprite with a text / CSS fallback, `screens/settle.js`: a radar intro; 个人战报 — the viewer's own outcome (模拟完成 / 模拟中断), rounds, leader medals, the ten lineup slots, bonds, trophies and the level settlement against the official 60 cumulative 卫戍认证 levels (`config.rewards.milestones`) with 每日防卫目标 (`config.rewards.daily`), counted from this device's official records [ASSUMED]; 同盟 — a card per seat, the team's rounds, time and date, the 「非官方」 mark and the `result.tab` plugin slot, 数据详情 = the full report `screens/result.js ResultView` (victory/defeat, rounds, per-player lineup, stats, titles), back to room; a spectator opens on 同盟).

In narrow desktop windows (width ≤ 900 px, height > 520 px), the hub's simulation descriptions wrap in full; both
reserve at least two lines to keep the cards aligned ([ASSUMED] layout, §35.60). Phones keep the short descriptions
specified above.

**Data readiness.** `data.js useData` subscribes and starts its loads, then schedules a render to re-read their
statuses: a warm-up that settles between the initial render and the subscription must not leave a resumed match on
正在载入模拟数据… (§35.59). Later settlements notify the same subscription.
S.W.E.E.P. also waits for the selected official version to match the checked set on the page: settled files can still
belong to the previous version while the new set downloads. During that interval it shows 正在读取报告…; a failed
version check shows 版本数据校验失败 and 重试 (§35.112).

**S.W.E.E.P. animation independence (§35.113).** The report, enemy codex, their detail panels and their Modal veils
show content immediately, with no opacity entry animation. Paused or disabled animations must leave the report,
its loading/error state, all tiles and newly selected details visible. Ready-data notifications keep the mounted
report and detail nodes; an ordinary update must not restart entry effects. The decorative mist may drift without
affecting content visibility; reduced motion stops it and the tile hover transitions. Other screens' entry effects
are inventoried in §35.113; this fix changes only S.W.E.E.P.

**S.W.E.E.P. at every aspect ratio (2026-11-19).** The official handbook page is the report in every viewport shape:
`public/css/screens/sweep-theme.css` no longer falls back to the compact report below 4:3. `--p` scales the 1280×720
page; a window narrower than 16:9 hands the height it leaves over to the tile list (more rows) and to the 盟约
description (its own 100 units plus half of that height), and the 对应干员 list keeps its 240.5 units and moves down by
the other half — down out of the description's way, never as far as the page's foot, where it would read as crammed.
装备一览 has no member list, so its effect text takes the whole column down to the page's foot, and every hero art is
clamped to its 180-unit plate: a grid item's automatic minimum size is the picture's own height, so a portrait icon
(装备 art is 137×157 and the like) grew past the plate and the item's name ran into it. Its tier badge, which hung over
the empty item-hero wrapper above the page's top edge, is dropped — the list already groups by tier. A 16:9 window
renders the bonds, strategy and enemy pages exactly as before; 装备一览 now shows its full effect text there too.

The room footer's version and difficulty pills share their height, padding, font size and radius, including the
short-screen text rules. The version's Tooltip wrapper carries the footer height so the child's percentage height
resolves correctly. [ASSUMED] The existing book glyph denotes the archived event period, also in the lobby switch
and room settings; the lobby retains its own top-bar sizing (§35.111).

Strategy-draft match information (§35.6): the read-only modal reuses the briefing's announced leader,
battlefield and special enemy blocks alongside the existing bonds and banned operators. Its body scrolls within
the viewport while the close button and turn status stay in view. The selected strategy is preserved, the turn
countdown keeps running, and a turn change closes the dialog. Background strategy controls become available
again after closing; the modal interaction is unchanged.

Settlement layout (§35.1, #745): preserve #698's official art and positions. Both translated outcome headings fit
inside bounded boxes; button backgrounds/inset decoration are missing-or-failed-sprite fallbacks only (keyboard
focus remains visible). Each of the two equipment slots constrains its icon with `object-fit: contain`.
The 下一步 button maps the face of its 297×86 art (rows 1–68, columns 1–268) onto its box; label and icon use layout rem, with the label registered as a text-size exception (§35.94).
[ASSUMED] Browser title budgets and uniform shrinking accommodate translation and text-size expansion; they are
not measurements of the official client.

**本分支的界面入口**：标题画面提供 QQ 账号登录 / 注册（游客仍可直接进入），大厅与座位显示账号编号和 QQ 头像；大厅与房间顶栏有维护公告按钮、大厅聊天与账号资料入口，管理面板可在游戏同一端口的 `/admin` 网页打开（`SP_ACCOUNT_ADMIN_WEB=on`）；对局内「交流」面板提供文字聊天。这些界面按本分支实现，细节见 [ACCOUNTS](../../custom_docs/operations/ACCOUNTS.md)、[ANNOUNCEMENTS](../../custom_docs/operations/ANNOUNCEMENTS.md) 与 README 的「本分支差异」。

盟约栏支持「收起／展开盟约」（GitHub #142）：收起时隐藏完整列表并关闭由列表打开的浮层，让原图标区域的指针事件到达棋盘，只保留至少 44×44 CSS px 的恢复按钮。折叠状态在本局阶段变化、观看队友时保留；展开后仍按当前观看对象显示最新盟约。按钮支持 Enter / Space，聚焦按钮时 Space 不触发准备或暂停。

A bond the mode never activates (标准: official `inactiveBondIdList`) reads 本局禁用 on shop / reward cards (struck through), detail chips and the popup — no 在场 count, no 当前效果 (§21.7); a strategy built around one carries a 本局禁用 tag and note in the strategy draft and stays selectable (bands.json `bondIds`, §21.26).

The strategy draft enables skip only on the viewer's turn, with quota left and another unpicked player to pass to.
The order list retains finished players for display; they do not keep the last player's skip button enabled.

Interactions (research 09 §1.2 / §5, which supersede the first draft): shop card, upgrade and 机变 card are two-tap (select → confirm, §18.2) — a tap anywhere on the card, its confirm strip included, is the card's tap (shop cards have no ⓘ corner; the armed bar sits above the detail card; a shop card that cannot be bought right now opens its detail on tap, §20.7); a press / drop goes by the tile under the pointer (§18.1); drag bench↔board — the dragged unit follows the pointer smoothly and is never snapped to a tile (the free deploy drag, 2026-10-15); a legal board drop (also onto the piece's own tile) opens the 4-direction deploy wheel (swipe UP/RIGHT/DOWN/LEFT with the rotated range striped orange; release in the centre, ✕ 点击取消 or Esc cancels); tap a unit's tile ⇒ underframe with **出售 +N** (and **撤退** on the board; items/Arts in the hand / temp: **销毁** — equipped items are locked, §6.2) plus its rotated range — the range follows the open detail card (`screens/game/range.js inspectRange`, GitHub PR #281): an own board piece in prep, and in battle or on a scouted board any ally operator / summon on the field with its current range (the live stats' `range` and `dir`, the snapshot's tile), never an enemy or a bench unit (UnitInfo `area` hand / temp); drag, the wheel and the pen hide it; no drag-to-sell; drag an item onto a unit's tile ⇒ equip that unit (both slots used ⇒ the replace dialog `ui/equipReplace.js` shows the incoming and the two equipped items; the player picks the one to replace — it is destroyed — `g.equip replaceUid`; cancel changes nothing); Arts are dropped on a tile and get the direction step; right-click or long-press ⇒ detail (or a tap on a shop card while the bar is locked); keyboard shortcuts — the defaults, which each player rebinds in 设置 → 快捷键 (`ui/gameLogic/shortcuts.js`, saved with the settings; §25.15) — `W` buy the hovered shop card directly (operators and items, no click; empty/sold slots and reward choices do nothing; existing funds/bench checks apply; §32.14.22), `R` refresh, `F` freeze, `D` level-up, `Q` retreat / `X` sell the selected own operator, or the operator under the pointer when nothing is selected (selection takes priority even over a different hovered piece; no selection or valid hovered operator means no action; board operators can retreat; board, bench and temporary-bench operators can be sold; selected items and summons do nothing without falling back to hover; a right-click / long-press on another own piece clears the selection (the field press) and opens that piece's detail, so Q / X then follow the hover; §35.49 supersedes §32.14.22), `Space` ready (in a solo battle: pause / resume, §14 Solo pause); `Esc` closes (fixed); none acts while a text field has the focus or a dialog is open, nor while spectating, eliminated, watching another board, or on AI autopilot (暂离 or the server's autoplay). While a promotion reward or a special refresh replaces the shop row, W buys only a visible shop card and never a hidden slot or a reward card (§32.14.22). All actions optimistic-free: UI waits for server state (latency is small).

The owner's `prepMapChars` (外勤医疗's 预备干员-医疗, or another displayed map-character variant) are read-only
preparation views: tapping one opens its existing operator-style detail card and highlights its attack range from
its board-space position and facing, including on a mirrored boss half. They cannot be dragged, sold or retreated
from this preview. The inspection affordance does not make the preview a combat unit; the battle sim still creates
the selected variant at battle start (§30.22).

Audio: autochess BGM per phase, UI SFX (buy/sell/refresh/level/merge/ready/timer), a prep piece's landing sound (its battle deploy sound, once per landing, in landing voices of its own that take over the oldest, §31.8), per-unit attack/hit SFX (throttled; an impact plays for a hostile attack's phys / arts / true damage only, never an operator's skill-mode file for a normal attack, ≤ 2 copies of one battle sound — §18.4; a skill cue that reaches the client before its unit — the sim emits a deploy-tick cast ahead of the unit's `['spawn']` — is held and sounds once when the unit is tracked, `AudioManager.pendingSkill`, GitHub PR #292 by @LimitlessHPPK; entering a field late hands the sound the buffered `spawn` tuples only, `screens/game/early.js audioEarly`, so no old death, deploy or cast replays), boss music in R14/15. While the music is silent — muted, or the BGM volume at 0 — no BGM is downloaded: the track the screen wants is remembered, a different one still playing stops, and the wanted track is fetched once the music is audible again (`AudioManager.bgmSilent`; about 14 MB a match for a player who turned the music off).

---

### 账号面板与好友 (2026-10-29)

「我的账号」(`ui/accounts.js` AccountPanel) 是一张名片卡 + 两行按钮：更换名片 / 名字外观 / 修改昵称 / 修改密码 / 退出登录，
下面是「干员配置与游戏设置自动保存到账号。」和整行的「统计数据」；昵称与密码的表单点按钮才展开，头像只读（用 QQ 头像，
没有上传功能）。改名与改密走 `POST /api/account/rename` / `/password`（改密后旧会话作废并换发 cookie）；
名片与名字外观是 `shared/cosmetics.js` 里的 id（`namecardId` / `nameStyleId`），账号面板、大厅 chip 都按它渲染，
素材未到位时用 `tint` 渐变占位，替换只改目录的 `art` 字段。

好友 (`ui/friends.js` + `ui/friendApi.js` + `server/friends.js` + `server/http/friends.js`)：列表按账号 id 存一份 JSON，
好友双向、申请带方向、黑名单单向（被拉黑者不能再申请）；接口 `GET /api/friends`、`GET /api/friends/search`、
`POST /api/friends/{request,accept,decline,remove,block,unblock}`。加好友三种入口：搜名字 / 名字#编号、直接输 **QQ 号**
（服务端精确命中账号）、结算界面按对局 playerId（服务端用 registry 映射到账号）。`online` 由 registry 里已连接的会话算出。

好友的「申请」页可以接受或拒绝收到的申请，也可以撤回自己发出的申请。搜索结果会随关系变化更新。
同盟房间的「邀请好友」支持按昵称或编号筛选好友，在线好友排在前面。大厅的「模拟邀约」可以加入或忽略收到的邀请。
在线时通过 `friends.invite` 推送，断线重连后也可以从好友接口读取。切换同盟需要确认。成功加入、忽略或房间已不存在时，移除对应邀请。

## 13. Local-client art (optional, host-side)

Title-screen asset download and asset-pack import (downstream request, 2026-10-14, PR #628) are **not** in this fork.
Upstream's **下载完整素材** predownloads the served manifest and **导入素材包** takes a local folder or zip; both keep
what they took in Cache Storage and let `public/sw.js` answer hashed `/assets/`, `/fonts/` and `/media/` URLs. This fork
serves no content-hash path segment (`/_v/<tag>/` locally, `?v=<file hash>` on a CDN — see
[ASSETS.md](../ASSETS.md) and [MERGE_0.3.0.md](../../custom_docs/development/MERGE_0.3.0.md)), so that worker would never match. What this
fork has instead is Settings → 资源: `public/js/resources/**` with `public/resource-sw.js` and
`/data/resource-manifest.json`. Reviving the pair is a port of its own, not a re-wire.

`tools/local-extract/extract.py` (Python: UnityPy + lz4 + Pillow; decodes Arknights' custom **LZ4AK** bundle compression via `aklz4.py`) extracts the art the web download does not include (some of it, most official HUD sprites among it, is on the public mirror too — §22.5) from a locally installed client (CrossOver Windows build or PlayCover iOS build) into `public/assets/local/**` and writes `data/local-assets.json` (`{ groups: { '<subdir>': { name: { path, w, h, kind } } } }`). Everything here is **optional**: clients must render correctly when the file or any entry is missing (fall back to the web assets / procedural art). The emotes and the guide pages below are on the public mirror too (§22.5): fetch-assets downloads them (data/assets.json `ui['emoticon/<dir>/<picId>']`, `ui['guide/<key>']`) and the client shows the local copy first, then that one (`data.js artUrls`); docs/DEPLOY.md §6 lists what still needs the client.
- `map/autochess/TX_autochessi_*` — the real autochess board atlas (`_D` diffuse 2048² with floor tiles, gold-framed high-ground plates, REINFORCEMENTS bench pads, EQUIPMENTS pads, crates, gates; `_N/_M/_E` normal/mask/emission; `common_D` device icons; `BG` backdrop). `map/autochesssand/*` — the textures and materials of the sand theme (the theme of nine of the eleven battlefield scenes, §15).
- `scene/<stageId>/` and `scene/tex/` — the official scene of a battlefield (§15 "Official battlefield scenes", DESIGN §30.21): `scene.json` (materials, key light, chunk records), `scene.bin` (the meshes in board space), the lightmap pages `lm<i>`, the reflection atlas `env`, and the materials' albedo, normal and metallic-gloss textures shared by the scenes. Read from the scene bundles `scenes/activities/<season>/level_<stage>/…`, which the client carries only while the season runs: `extract.py --only scene` takes them from the client or from `--scenes <dir>` / `.cache/official-scenes/*` (`tools/local-extract/fetch_scenes.py` downloads them from the official CDN's in-season version). The 0.2.5 full release zip includes the extracted files when the maintainer extracted them before packaging; a lite zip and a source install may fetch and extract them (`node tools/setup.mjs --scenes`). The repository never stores the bundles or the extracted files.
- `ui/{common,battle,outer}/*` — every sprite of the three official autochess UI bundles (tier chips I–VI, bond disc rings, frames, banners, HUD pieces, badges, backgrounds, mode art).
- `emoticon/<dir>/<picId>.png` — the 36 official battle emotes, 6 themes, plus 6 bundled Ciallo emotes (`shared/constants.js → EMOTE_THEMES / EMOTES`, `emoteArtPath`; data/emotes.json); official emotes are also downloaded from the mirror (§22.5); Ciallo files ship directly with both full and lite packages.
- `guide/autochess_{home,shop,handbook}_N.png` — the 19 official tutorial pages; stored squashed to 1024² — **display at 16:9** (the mirror copies too, §22.5). `extract.py` writes a WebP copy (lossy, quality 90) beside each page and the manifest lists the copy (`GUIDE_WEBP_MODE`; 25.6 MB → 4.2 MB); the viewer preloads only the next page (`ui/guide.js guidePreloadUrl`), not the previous one too.
- `projectiles/*` — battle projectile sprites.
- `spine/enemy/<id>/` — enemy models no web dump carries (灼热 / 炽焰源石虫, `extract.py ENEMY_SPINES`): manifest `enemies[id].spineLocal` (metadata from the committed `tools/assets/local-enemy-spines.json`); drawn instead of the tinted web alias when every file is listed (§21.14).
- `spine/token/<id>/` — token (summon) models no web dump carries (40: most 自选 summons, 凯瑟琳's 爬行号·防护单元, 凛御银灰's 风雪之眼; `extract.py TOKEN_SPINES`, the Front renderer's skeleton of each battle token prefab): manifest `tokens[id].spineLocal` (metadata from the committed `tools/assets/local-token-spines.json`); drawn instead of the avatar diamond when every file is listed (docs/ASSETS.md "Token models from the local client").
- `module/<TYPE>` — the official module (uniequip) TYPE icons (white glyphs; keys are the client's mixed-case file names, e.g. `PRI-X`, `mar-x`, `isw-a`), matched **case-insensitively** against a ModuleRecord's `typeName` by `assetUrls.moduleTypeIconUrl(local, typeName)` (Greek type letters map to the file's Latin letter: `ISW-α` → `isw-a`) — shown on the 干员调配 module cards / module info, the detail panel's 模组 row and the shop card's module tag; lettered tiles / type text without them.

---

## 15. Official 3D board scene (v2 visual target)

Findings (2026-09-28): 卫戍协议 levels have no scene bundle (`mapId` null; the official hot-update list contains none). The client **builds the board at runtime** from the stage grid using the map theme `arts/maps/map_autochess` (materials `MT_autochess` (albedo `TX_autochessi_D` 2048², normal `_N`, metallic/gloss `_M`, emission `_E`), `MT_autochess_common` (`common_D/_E`: device/gate icons), `MT_autochess_Transparent` (`Transparent_D/N/M/E`), `MT_autochessi_BG` (`TX_autochessi_BG`)), the background meshes `arts/maps/map_autochess/bkg_mesh.ab` (`S_Background_common`, `S_Background_shadow`) and `arts/maps/common/meshes/s_background_common.ab`, device meshes (`s_common_box_01` crate, `s_wind_device` blower, …), plus the standard gate/objective effects. The level's `options.configBlackBoard` carries the official camera framing (`default_pos_x/y`, `default_size`, `enemy_pos_x/y`, …).

Correction (2026-10-11, GitHub #532; PR #533 by @andrew05060414): the first finding above was made off season and is wrong. While a season runs, the official hot-update list carries **one prebuilt scene per battlefield** — `scenes/activities/act1autochess/level_act1autochess_m01…m07` and `scenes/activities/act2autochess/level_act2autochess_m01…m04` (each with `…/lightingdata.ab` and `…_lighting_settings.ab`; Android versions `25-11-21-15-21-44_ee1197`, `26-03-13-06-11-47_14fb99`, `26-04-13-12-31-42_e9b560`); the lists of 2026-09-13 and 2026-10-08 have none, and no 卫戍协议 level data either. The asset index of those versions (`<hash>.idx`: each bundle's dependencies) gives each scene's art: act1 m01–m07 and act2 m02 / m04 depend on `arts/maps/map_autochesssand` (m05 and act2 m04 also on `map_doss_shore`), act2 m01 on `map_lakegarden` + `map_syracuse_metro`, act2 m03 on `map_kxmr` + `map_lm_center`. **No battlefield scene depends on `arts/maps/map_autochess`** (the metal theme the procedural board below draws; in the current client the 矢量突破 scenes `act3break` use it). A scene holds the logic tiles (`(row,col)#tileKey` at anchor-local (col, row, −height), high ground 0.4), the art under `GraphicHolder` (static parts merged into "Combined Mesh (root: scene)" objects, lightmapped: Shadowmask mode, one directional key light), and three sub-graphics `HIDDEN@1…3` (`MapSubGraphicHolder`) that the game switches on: the left normal field, the right normal field and the boss field — the areas of `layout.js AREAS`.

Official battlefield scenes (`board3d/load.js loadScenePack`, `scene.js setScenePack`, `materials.js sceneMaterial`): when `data/local-assets.json` lists `scene/<stageId>`, the 3D board draws that scene instead of the procedural tiles, cliffs and background plane; the devices, gate / objective boxes, field edges and terrain overlays stay as below, and so do the device slabs — 射击台, 特制水上平台, 封印的地面 (`layout.js buckets.raised`, their sides reaching 0.08 under the scene's ground): they are runtime devices the scenes do not contain, while the scenes do model the 'h' high ground (act2 m01 / m02), which is not repeated (0.2.6, GitHub #569). The 射击台 is drawn as the official model on both boards when the local art has it (0.3.0, round 40, DESIGN §32.14.10): `trap_1106_achplat` of the 卫戍协议 device bundle `arts/maps/common/trap/trap_110.ab` (extracted to `mesh/trap_110`: the mesh at its prefab scale 0.01 — 1.05 tiles square, 0.465 high — its texture and its material), lit by `materials.js trapMaterial` (`Torappu/Scene/Trap/Shadow`: albedo × (`_Ambient` 0.895 + `_Diffuse` 0.197 · N·L) in display values, with an official scene's own key light; **[ASSUMED]** the formula, from the material's parameters, and no realtime shadow on the model); units stand on its top (`style.js TILE_H.platform` 0.465, on the 2D board too); without the model the slab of that height stays. The base part is always drawn; a `HIDDEN@n` part is drawn when its centre lies in one of the built areas. Chunks of those shown parts that share a material and a lightmap page are one mesh when the area is built (`load.js mergeSceneChunks`); water shares a mesh across pages because its shader has no lightmap. A switched-off part stays out of that mesh. Without the scene (not extracted, a load failure, an unknown `version`) the procedural metal board is drawn as before. The lit materials follow the official GLES program of `Torappu/Scene/StandardRealtimeShadow` (`shaders/standardrealtimeshadow.ab` of the in-season Android version, read 2026-10-12; `materials.js SCENE_LIGHT` has the formula): Unity's mobile Standard BRDF in display (gamma) values — the diffuse colour albedo × 0.779 · (1 − metallic) lit by the lightmap's baked light and by the key light · N·L · the baked shadow mask, the key light's specular highlight, and the reflection of the scene's default reflection cubemap by roughness and Fresnel (from 0.221), with N bent by the normal map, clamped to 1. The client is in gamma colour space: its PlayerSettings give gamma colour space (`m_ActiveColorSpace` 0) and an LDR camera, the scene's key light is Mixed / Shadowmask, and the lightmap pages are RGBM (`m_LightmapFormat` 2), which Unity reads there as 5 · A · RGB. Not drawn: emission maps, the units' realtime shadow map (`_ShadowStrength` scales only that one; the baked shadow is used whole), the vertex-colour blend (`_HG_VERTEX_COLOR_BLEND_ON`; **[ASSUMED]** read as a tile buried in sand that the client uncovers at run time by a rule not found yet — drawn as the program writes it, it covers every patterned tile of the field), the sky box, the map effects (`mapeff_*`) and the post-processing profile are not drawn; water is described below (0.3.0, GitHub #549; DESIGN §32.14.6); crates cast no shadow on a scene. `SCENE_LIGHT` `direct` 1 and `indirect` 1 are the scene's own light values (no tuning); `scenes.py decode_rgbm` writes the pages as 5 · A · RGB / `lightRange` (3.0) and marks scene.json `lightEncoding: 'gamma'`; **[ASSUMED]** a scene extracted before that (no `lightEncoding`: pages in the earlier linear reading, range 8) still draws through an approximate read-back in the shader (`SCENE_LM_V1`: within a few percent, bright), exact only after it is extracted again. Correction (2026-10-12, DESIGN §32.14.2): 0.2.5 added the two terms in linear light with gains 0.8 / 0.4 tuned by eye, which came out about half as bright as the client; 0.2.6 set both gains to 1, still in linear light (GitHub #549, PR #554 by @xcdoge); the sum is now made in display values as the client does. Measured against 0.2.5 (sand of 战场 act2autochess_m02: 97 against the client's ≈ 183 of 255; with the client's sum 196, and 170 under the focus falloff kept below). `scenes.py` writes each scene's default reflection cubemap decoded as the atlas `env.png` (scene.json `env`: size, mips, range; RGBM read as 5 · A · RGB × the scene's reflection intensity, the client's own pre-filtered mips) and the materials' normal (`normal_rgb`) and metallic-gloss maps to `scene/tex`; **[ASSUMED]** the tangent frame comes from screen-space derivatives, t along +u and b along +v, the bump's sign not checked against the client surface by surface (scene.bin has no tangents). A scene extracted before the atlas (no `env`) draws the plain sum albedo × (lightmap + key light · N·L · shadow), within about 10 % of the full formula. Measured on act2autochess_m02 (prep camera, 0–255; the client's screenshot in brackets, another framing): light stone tiles 186 (186), planks 203 (206), sand outside the field 164 under the focus falloff kept below (183). **[ASSUMED]** `SCENE_LIGHT.ambient` 0.5 (a mesh without a lightmap page); one reflection cubemap per scene, chosen at the board's anchor — the baked cubemap of the ReflectionProbe whose box holds the board at the probe's intensity (act2autochess_m01 / m03), else the scene's default reflection (scene.json `env.source`); a renderer outside the probe's box and the blend at its edge are not reproduced. The vertex-colour blend is, in that program, `mix(albedo, _BlendColor, smoothstep(_BlendRangeCtrl.x, _BlendRangeCtrl.y, colour.r) · _BlendStrength)` with the geometric normal — a tile buried in sand; it is not drawn because the meshes carry colour.r = 1 on tiles the client shows uncovered (which tiles the client uncovers, and when, is not known yet); the focus falloff outside the lit field rect also dims the scene (`uFocusDim` 0.72) — the client shows no such falloff, the owner chose to keep it (2026-10-12). Owner decision (2026-10-12): these extracted files belong to the 0.2.5 asset pack and may ship in the full release zip; a lite package or a source install may download and extract them on that machine. Missing extractor dependencies keep the metal board. The repository still never stores the official files.

Water (`materials.js waterMaterial`, `applyWaterMaterial`; issue #549, idea from PR #555): the board's water tiles
and the official scene's **StylizedWater surfaces use one shader**, with the active map's own deep/shallow colours,
normal tiling/strength and two scroll speeds, sun direction, glossiness, caustics and colour/sky intensity.
`load.js sceneWaterInfo` picks a surface by shader ending `/StylizedWater`, then material name `_water<digits>`;
a valid explicit `scene.json waterMaterial` wins. **[ASSUMED]** when there are multiple surfaces the board uses the
first matching shader record; scene meshes retain their individual records (including the yellow-green `water2`
in act1 m05 / act2 m04). `DynamicWaterTile` is a platform decal, not a surface: it cannot select the board water and
keeps its previous approximation. Only an active, successfully built scene changes the board water; preloading,
switching, replacing or removing packs cannot leave another stage's colours or a disposed reflection on it.
Missing records restore `WATER_DEFAULTS` (the procedural board's appearance); missing fields within a record use
`SCENE_WATER_DEFAULTS` (the extracted `MT_AutochessSand_water` values).

Water uses #571's colour convention: water colour, reflection, highlights and caustics combine in **display/Gamma
values**, clamp to 1, then exact sRGB `toLinear`, the existing linear focus falloff, and `<colorspace_fragment>`.
The scene's decoded reflection cube is shared with its lit materials, sampled with the actual camera reflection
and board z negated (`rd.x, rd.y, -rd.z`), multiplied by `env.range`; only a missing cube uses a two-stop sky
gradient. **[ASSUMED]** the scene cube stands in for the water's `_Skybox`; `WATER_TUNING` uses sky/specular/caustics
gains **0.15 / 0.6 / 0.2 with a cube**, **0.22 / 1.6 / 0.35 without**, with alpha lift **0.2**. These are provisional
values for screenshot review: reflection replaces a fraction of the base, rather than adding another sky, and the
smaller gains with a cube limit repeated brightening. Also **[ASSUMED]**: glossiness ×128 (minimum 2) as a Phong
exponent; wet blend `0.08 + 0.2 N·L` instead of shore depth; caustics tint `(0.55,0.85,0.9)` and distortion `0.08`;
specular tint `(0.5,0.6,0.65)`; display-space gradient `(0.10,0.12,0.15)` → `(0.30,0.36,0.44)`;
roughness mip curve `r(1.7−0.7r) × (mips−1)` (missing mip count: 7 levels); `_SunDir` interpreted as toward the sun
in the scene's Unity frame, with z negated into board space. The board's normal/caustics maps are reused and can
fall back independently; water-specific flow distortion, `_SkyCurvatureMask`, `_CausticCtrl`, foam and the separate
sun-disc controls are not reproduced. **[ASSUMED]** procedural defaults encode the old deep/shallow RGB as sRGB,
with caustics tint `(0.28,0.25,0.23)` and specular tint `(0.8,0.65,0.6)` approximating the old display output; they
retain the old tiling, scrolling, sun, fixed view, wet blend, exponent 40 and opacity 0.9, with no sky contribution.
Browser screenshot acceptance, including highlights and both water records, remains necessary; these are not a
claim of matching the official StylizedWater formula.

Target: a **real 3D board layer** rendered with three.js (vendored ESM, no CDN) underneath the existing Pixi layer:
- Geometry generated from `data/stages.json` like the official builder: LOW tiles = top quads; HIGH tiles = raised blocks with side walls; forbidden/void, fences, gates (red), objective (blue), hand/temp pads, special terrain; UVs mapped onto the official atlas regions (reuse/extend `public/assets/local/map/autochess/tiles.json`); normal + emission + metallic maps; lighting tuned to match official screenshots (key directional light, ambient/hemisphere, soft contact shadows); official background meshes & texture; device meshes (OBJ exported by `tools/local-extract`) with their textures; animated gate/objective effects.
- One camera model drives both layers: `public/js/render/projection.js` keeps its public API (`worldToScreen`, `screenToWorld`/tile picking, presets, transitions) but derives it from a three.js `PerspectiveCamera` initialised from the official configBlackBoard framing, so Spine units, FX, drag/drop and hit-testing stay aligned with the 3D board.
- Must degrade gracefully: when local-client art or WebGL2 features are missing, fall back to the current 2D atlas board; keep 60 fps (static geometry merged into few draw calls; textures mipmapped; DPR-aware).
- 画面质量 (`render/app/host.js`): the battle canvas draws at the greater of the screen pixel ratio and the camera zoom factor, subject to the quality cap (低 1, 中 1.5, 高 2, 原生 uncapped). This gives zoomed models additional samples on low-DPR displays. Cached Spine poses use the current battle canvas density, including after a live settings or screen change. The 3D board uses its own cap (`BOARD_RES`; 原生 = 2). `highQuality()` keeps 原生 on every 高 presentation path (clipping masks, the MSAA rule).
- Implemented (`public/js/render/board3d/*`, `render/app.js`): three.js is downloaded only when the local-art manifest lists the board atlas; the built 3D area, the drawn 2D rows and the lit rect follow `viewKind(kind, {rect})` (the field the camera actually shows: a 'prep' camera on rows ≤ 6 = `bossPrep`); the background plane is extended with mirrored copies and the clear colour matches the fog (no visible edge at any aspect); battle crates live in their own group (survive scene rebuilds) and follow the board mode (`switchableBox`: 3D mesh ⇄ 2D box on a mode switch or a lost WebGL context); quality 'low' drops shadows; `?board=2d|3d` overrides. The direction wheel's range stripes sit between the board canvas and the unit canvas.
- Done: Final Assault / Hidden Core prep takes place on your own half of the boss field (research 09 §1.2): pieces shown at boss-field positions (row − 7; right-hand player mirrored col → 20 − col, RIGHT ↔ LEFT), drop targets and wheel directions mapped back to board coordinates (`prepCamera` → `bossPrep` in public/js/ui/gameLogic.js; covered by the playtest2 browser tests). A scout of such a board (`m.field` prep of a boss round) comes in boss-field coordinates with the player's `side` and is framed the same way, the leader standing at its spawn (0.2.0, community report item 55). Both players of a pair are shown together, as in the battle (0.2.0, community report item 51): the partner's board stands on the other half (`m.private.bossMate` units, already in boss-field coordinates: mirrored on the right half, RIGHT ↔ LEFT; read-only `m:<uid>` views of `render/app.js syncMates`), the whole boss field is lit, a scout carries both halves (`mate`), and the team panel frames the pair's avatars in the official green (`ui/battle bg_team_border` tinted, a plain ring without the local art; `gameLogic teamFrameIds`) from the round's start through the fight.

---

Clipboard exports (`ui/clipboard.js`, §28.3) first use the secure Clipboard API. The textarea fallback for LAN
play stays inside the active modal/guide focus boundary; it copies only after focus and the complete selection
are verified, and cleans up / restores focus on both success and failure. Failure exposes the existing manual-copy UI.


Push/pull slides preserve the target's pre-hit facing through the waiting and moving phases (`keepFacing`, §28.9).
Explicit false and unmarked raw displacements face the travel direction. Normal snapshot facing resumes on landing.
[ASSUMED] unrecorded push sources and reverse-facing hook pulls use the same display rule as the cited examples.
心虚设计师 publishes `b.snap` `face` (±1) while it stands (#869, §35.108). The model uses that sign when it is not
sliding, so a block — which freezes velocity — still turns it with the front cut. The nine-field tuple is unchanged.

### Local preferences and recovery (§28.14, §28.18–20)

Settings persist `textSize` (sm/md/lg/xl; default sm), `voiceLang` (cn/jp/en/kr; default cn), `voiceNative` (the
本土语言 switch; default false) and `voiceOverrides` (charId → cn/jp/en/kr/native; default empty). CSS text uses `--t`;
the layout rem, camera and board geometry stay unchanged. Larger text and translated controls wrap within the settings
modal. The normal roster detail and chosen DIY cards expose each operator's voice preference, shared across that
charId's forms, listing only the dubs this server has and offering a preview. An absent override follows the global
preference after checking the own-language dub when the switch is on. Missing lines fall back to the Chinese file
of the same name. Operators with only a Japanese dub use Japanese in combat and previews. Changing the global
language does not clear per-operator choices.

异形屏适配 (`ui/screenFit.js`) persists `sp.pref.screenFit` — four whole pixel offsets `{ l, r, t, b }` in ±100 (inward
positive; the settings show each as a 0–100 slider, 50 = 0, 2 px a step) — on this device only. While any offset is
non-zero, `<html data-fit>` with `--fit-l/r/t/b` makes `.app-root` and the full-page panels (统计数据, 干员调配, 玩法说明)
the inset box and computes the layout rem from it (css/devices.css §5); dialogs and toasts keep the whole screen. The
board is sized from its host, and `fieldHost.js hudBands` measures the HUD from the host's top. All zero leaves no
attribute: the page is exactly the unmoved one.
The same preference holds 界面大小 (`ui`, 0.3.2, §35.43; reworked from PR #838): a percentage 75–100 in 5 % steps, 100
by default, set by hand only (no automatic factor, nothing reads visualViewport). Under 100 % `<html>` gets
`--sp-ui` (the fraction); theme.css and devices.css multiply both layout roots by it, so every rem and the HUD bands the
prep cameras keep clear follow. Every `max(<rem>, <N>px)` floor in public/css carries it: a size floor (width, height,
min-*, flex, grid tracks, custom properties) above 32 px as `max(<rem>, 32px, calc(Npx * var(--sp-ui, 1)))`, so a touch
target ≥ 32 px stays ≥ 32 px, one of 32 px or less stays `max(<rem>, Npx)` (it never shrinks); the others as
`calc(Npx * var(--sp-ui, 1))`, except a value that mirrors a size floor (the narrow-touch detail card's bottom above the
⚙ row, sweep's header band), which copies that floor exactly. The readability floors are the exemptions: font-size,
line-height and letter-spacing floors stay px. The size applies at 文字大小 小 only (`effectiveUi`): 中 / 大 / 特大 keep
their 64 / 76 / 88 px `--t` floors and the interface at 100 % (the row is disabled with a note; the stored size returns at
小), since those floors outgrew boxes that shrank; 小's `--t` (1rem, no floor) follows the layout. A drag moves only the
reading; the size applies on release (`pointerup` or `change`). The reading is dropped on `pointercancel` / blur and by
−, + and 重置, and ignored once the stored size changes (Chrome fires no `change` when a drag ends on its start value;
§35.45). A disabled row stores nothing, even on the `pointerup` Chrome still sends it (§35.47). On short screens
(≤ 520 px) the lobby's 选择同盟方式 / 选择模拟协议 column and the protocol brief divide their rem width by --sp-ui and keep
their unscaled size, since the text floors and px paddings inside do not shrink (§35.47). `test/ui/ui-size.test.js`
guards every floor. At 100 % no property is set: the page is the design itself.
Overrides are local listening preferences, absent from room loadouts and their exports.

干员调配's 卡片视图 (`screens/loadout.js` DeckView / DeckCard / TierMark / DeckBar, optional; PR #811, §35.18) persists
`sp.pref.loadout.view` — `'list'` (the default, the aligned rows) or `'deck'` — in this browser only. The deck lays the
干员调配 tab out after the event's 物资调配处: a group per tier scrolling sideways (two rows behind a tall tier marker),
the 甄选干员 cards of the 自选编队 slots closing tiers 5 and 6 (they open that tab), a bottom bar jumping to a tier, and
快速配置 — a column of the skills, the elite's modules or the 潜能 / 练度 selects beside every card, with the list rows'
own handlers. A card's picture is an `OperatorImage` portrait (the owner's picture-only outfit, B6). A card opens the
list's Detail in a drawer over the deck's left; on that tab Esc closes a popover, 快速配置, the drawer, then the
overlay, and leaving the tab (干员持有, the 甄选干员 card, `openLoadout(…, tab)`) closes all three, so one Esc there
closes the overlay. The tier marker is the official `shopLevelSprite/shop_level_tag_N` (data/assets.json) at its
design size, a CSS marker (NO. and the numeral, no slogan of our own) its fallback; [ASSUMED] that the event screen
draws this sprite (its name and look; activity_table `shopLevelDisplayDataDict` confirms one group per shop level).
While the match's loadout is locked the bottom bar carries a 「本局已锁定 · 下一局生效」 chip — the top bar's note is cut
short or hidden on narrow screens and gives way to the hints in 快速配置. The bar holds the tier at the deck's left edge
as its own state (DeckBarLive), so a scroll across tiers redraws the bar, not the 112 cards. ⓘ opens 「卡片视图说明」,
the remake's own tips (the official tutorial chapter keeps the name 调度手册). The opening 转场 is the card view's only
(maintainer's decision, 2026-10-21): the list keeps its 200 ms `lo-in`, and its ≤1000 px roster / detail toggle replays
nothing. [ASSUMED], with no screenshot or video of the event screen offline: the card frame and colours, the two-row
flow, the bottom bar, the 快速配置 columns, the 转场 timings, and ONE combined 甄选干员 card per tier where the official
data lists two DIY slots (`charChessDiySlotIdList`). Both views read and write the same loadout store, so the room and
the server see nothing new. Normal / elite level indicators read each form's `status.phase` and `status.level`:
`PromotionIcon` uses the official `elite/elite_0..2` sprites (missing art: `E0` / `E1` / `E2`), never a fixed two-bar
glyph or a phase inferred from shop tier. The tier badge reserves the full square image height above these indicators,
including at every text size and UI scale. Settlement uses the same icon and the resolved chess / stand-in / DIY
record's status; absent records have no phase icon and show `—` for level (§35.18 card-icon review).

Automatic combat screen wake lock restores the official mobile client's screen-awake experience. App requests it
for players and spectators when `isCombatPhase(phase)` holds for a valid ongoing match; an ended/absent room or an
existing result does not qualify. 设置 →「全屏时保持屏幕常亮」 (`fullscreenWakeLock`, default false) is an additional
opt-in for fullscreen on any app screen, persisted in `sp.pref.settings`. One App-level hook owns both reasons, so
overlapping combat and fullscreen keep the same lock. When neither reason holds, on hiding the page or unmounting,
release the lock and cancel a pending gesture retry; returning visible while active requests again. A failed normal
request retries once on the next pointer/touch gesture, and a failed retry stays silent. Late results are released.
The short fullscreen hint links to a tooltip describing HTTPS or a trustworthy local address, Screen Wake Lock API
support, foreground visibility, and possible system restrictions. Hover, keyboard focus, or a tap opens it; outside
input or Escape closes it. Only iOS/iPadOS shows the Low Power Mode caveat; device detection affects this text only.

The title and lobby offer explicit recovery of a previously saved local match seat. `sp.matches` stores bounded name /
room-code metadata indexed by token hash; the existing four-entry `sp.tokens` ring remains the authority. Recovery
rechecks BroadcastChannel claims before selecting the token in memory and reconnecting in the same document.
Only the server's `welcome` (`saveToken`) persists that selection and its first-welcome stamp (`sp.tokenWelcome`,
bound to the token hash). Refreshing or reconnecting the same token preserves that stamp. A tab with a session token
initializes with that token or null, never another recent token, and answers ownership queries during initialization.
An earlier welcome takes precedence; equal stamps prefer an already welcomed live document over a copied session,
then tab id breaks ties. A session token without a stamp still outranks a tentative shared-token selection. A pending
recovery yields when the original owner returns; a later welcomed holder also gives up its local claim and pending
reconnect. `hello.noReplace` prevents tentative recovery from evicting a connected session even if its hello is already
in flight; `hello.claimAt` preserves the earlier-welcome priority for established holders' in-flight reconnects. A stale
welcome never reaches the store or flushes queued game actions. Nickname persistence also waits for welcome, so a
refused recovery can return to the previous identity and nickname. It does not identify players by name or IP.
Without BroadcastChannel it refuses shared recovery. Server restart / expiry clears
obsolete metadata on the next welcome. A spectator never registers a recoverable player seat.

`manifest.json` enables browser installation. The maintainer's revised decision of 2026-10-10 is to
**沿用 0.2.x 的薄荷绿城堡并精修**: `public/icons/app.svg` keeps the existing three-battlement rook, inset tower
and splayed base in mint `#4ed8af` on dark `#0c0f0e`. Refinement B narrows the tower, balances the battlements,
thins the base and increases breathing room. It has no lettering, gradients or gloss and uses no official art,
logos, icons or fonts.
`tools/export-app-icons.py` exports 192/512 px PNGs for `any` and separate opaque `maskable` icons: the latter scale
only the mark to 87.5%, keeping every foreground pixel inside the central circle of radius 40% of the canvas.
The same master supplies 16/32/48 px PNG / ICO favicons and the 180 px Apple touch icon linked from `index.html`.
These project-owned assets live in `public/icons/` and ship in full and lite packages; ASSETS.md records their provenance.
The install button appears only for a live browser install offer and hides
in standalone/fullscreen windows or after installation. Every offer is consumed before awaiting the prompt, including
cancellation or failure. The install button does not register a service worker and does not make the server available
offline. HTTPS or
localhost and browser support still govern installation.

Imported-art index additions and old-version pruning serialize their full read/modify/write operations with the same
origin-wide Web Lock (`sp-imported-assets-v1:index`); the cache name and index JSON format stay unchanged. This prevents
cooperating tabs from losing index updates. It does not lock an import's file writes or cache clearing. A browser
without Web Locks keeps the previous sequential behaviour, without cross-tab serialization (ASSETS.md).

### Skill-mode sound and delayed models (§28.17, §28.22)

The audio manifest can carry `attacks` / `hits` plus independent `attackMix` / `hitMix` by skill index. Only an active
skill uses a mode bank. Impacts remember the mode at the time of the attack; an end event cancels a queued start for
an unknown unit, and a late-join snapshot restores the current mode. A mode without a bank falls back to its normal
sound. A selected mode with no mix uses its own default volume/probability, not the ordinary bank's mix.

A model that arrives after an actual deployment continues Start at the elapsed game time; after the clip's duration it
shows the current base pose. A subsequent attack/death supersedes that pending entrance. That change (0.2.3) added no
deployment sound or per-phase animation schedule; the prep landings of §31.8 below add both for prep pieces.

The simplified-view notice describes a renderer load failure, rather than declaring the device incapable of 3D.
On same-battle metadata refresh, remembered once-spawned device records also seed the renderer's new entry (§29.14).
This preserves device tile picking and live-HP cards; records explicitly supplied by the refresh take precedence,
and a different field never inherits the previous field's devices.
The same fallback covers import failure, timeout and WebGL initialization errors; a reload can retry.
It does not diagnose a particular user's GPU or persist a disabled renderer preference (§28.25).

### Local statistics

The statistics page is being progressively aligned with the [official statistics template](https://ak-webview.hypergryph.com/autoChess/act1autochess).

Accumulated play time appears first in the 战斗累计 tab, alongside the combat sums. It uses the same `duration.totalMs` aggregation and existing minute / hour formatting; the move changes no counting rule.

The overview displays `Dr. <nickname>` from the active session's `me.name` only. A successful history import
restores the newest usable self nickname from that file only when the current name is empty; an existing name wins.
Validate restored names with the title entry's sanitizer, update `me.name` and saved `sp.name`, and fill an empty
entry field without entering the lobby. Entering a nickname and server welcome already update both name locations.
Display 未知 while no current or usable imported name is available. 
The trophies icon uses the existing asset manifest. Compaction and export/import retain trophy awards; older already-compacted rows whose awards were discarded cannot be restored by this display. This is local recorded data, not an official account trophy balance.

A strategy earns its corner badge after 3 successful defenses (`bands.victorCount`; [research 01](../research/01-core-rules.md)).
The stats page, the lobby's achievement dialog and the strategy draft's wall (`screens/bandDraft.js` draftRecords) all read
`strategyBadgeIds`, so the three never disagree.

[ASSUMED] Alliance usage means active in the local player's final settlement: once per match, independent of layers;
inactive bonds retaining layers, teammates and partial quit snapshots do not count. The 0.3.0 storage version (v2, the
same step as the content set of §32.6) keeps `usedBondIds` when discarding full replay details; v1 full rows still work,
but discarded old bond data is not reconstructed. v3 (0.3.2, DESIGN §35.23) adds a record's official `version` (see
"Official versions" below). Records whose room mode is unknown (`roomMode` null) count in the
total but in neither mode row: a line under the rows gives their number (DESIGN §32.14.16).

Title-count display uses the following 20-award boundary, confirmed in the official statistics template:

| Count | Display behavior |
|---|---|
| Below 20 | Not full; fill grows with the count; no count highlight. |
| Exactly 20 | Full fill and count highlight. |
| Above 20 | Full fill and count highlight; the number continues to show the actual count. |

Community UI and recovery (§29.6): DIY reuses roster stats and skill previews; Swire's coins and, with 设置「秘术师能量」 on, a 秘术师's stored attack energies (GitHub #633, PR #636) show current/cap. The lobby player chip opens statistics and the responsive header keeps optional controls from overlapping its title. Settlement's summary scrolls separately from Return. Failed board art can retry, and failed three.js imports use two bounded fresh URLs. Failed engine initialization can remount on online/visibility, at most twice consecutively, cleaning up each previous view; explicit fallback/2D stays selected.

0.3.2 (§35.17, PR #664): a page reopened directly into a match can exceed the 12 s engine-import
deadline while its module graph is still downloading. Only a timeout fallback schedules automatic retries after 2 s and then
8 s [ASSUMED], with a two-attempt automatic budget separate from the existing two online/visibility retries. A long
outage must not consume those event retries before connectivity or the player returns. Hidden/offline pages do not
spend an attempt; their normal events resume recovery. Successful initialization resets both budgets. Each attempt
cleans up the previous view, and leaving the screen cancels its timer. Explicit `?render=fallback` never retries;
`?board=2d` still selects the 2D board inside the normal renderer. No simulation or match is restarted.
Non-timeout failures (including missing WebGL) do not schedule automatic retries. The fallback notice is shown once
per mounted match, not again after a loading/retry cycle. The event retry limit is independent of the delay list.

Replacing a field renderer also resets the game screen's entered-view identity. Frames are buffered while the replacement loads; after subscribing, the local runner re-shows full current metadata/snapshot, or the server resends the watched field. Real local and server-streamed battles preserve the same simulation object and clock through recovery, including enemies spawned before the new renderer existed.

§30.4: the HP tower retains current HP until settlement and shows pending loss separately. Shop refresh is single
flight per client until its promise settles (success or error); the button and R key share that state. DIY-only
potential/cultivation changes are exportable; spectator member resolution includes the owner's DIY selection.
Bond tooltips show banned visible members in one clamped scrollable compound box, stacked on narrow screens.
An open list updates on member changes; long-press lists persist for reading and close on outside tap/Escape.
The developer simulation checker and its bounded verification claims are specified in SIM §11 and history §30.5.

Operator attack clips play once per actual attack (§30.7), retaining their interval-based speed. A prepared wind-up
is consumed without replay; a later queued attack may start during the previous recovery. Without another attack
the actor returns to base/skill idle. Late operator events still start at the strike frame; no sim timing changes.

§54.31: Blemishine's S2 strikes use her official S2 mode's `Attack` (`Attack_Down` when facing down and available),
while `Skill_2` remains the cast; S3 retains `Skill_3`. Read only the effects index the field already loaded.
The same verified S2 mapping applies without it: the manifest's cast has OnAttack, so absence of that event alone
cannot identify this cast. The legacy index omits per-mode animation remaps and skin key-to-clip tables; until
those are exported, unverified skills retain their existing roles with or without the index [ASSUMED], rather than
treating every raw `Attack` key as the normal skeleton clip. Held loops (§54.4/§54.4.1) and distinct skill idles
(§23.13) keep their rules.
§35.20 additionally verifies the normal attack role for 德克萨斯 S1/S2 (`Attack_Loop`), 伺夜 S1/S2 (`Attack`,
Front DOWN `Attack_Down`), 归溟幽灵鲨 S1 (`Attack`, Front DOWN `Attack_Down`), 焰影苇草 S2 (`Attack`) and
耀骑士临光 S2 (`Attack_Loop`). Both Front and Back use the same verified rule, including the cast clips that
contain OnAttack. Index arrival/absence does not change this selection; Specter's initial Empty mode is a cast
transition, not her subsequent attack mode. The model's normal role preserves its Begin/End and downward variant.
[ASSUMED] Cosmetic models use their declared normal role; absent clips retain the old fallback. An explicitly
different plugin skill in the same slot does not inherit the mapping. No form, held loop, own idle, skill-start/end
animation or simulation timing changes. 郁金香's alleged S2 remains unimplemented (§35.21): the official tables
give her only S1; the `Skill_2` animation belongs to that skill's empty-target branch.

Connection recovery sits above the AI-away overlay and below global modals (§30.8), so a replaced session can
be reclaimed by pointer while away. This does not change the stacking behavior of modals nested inside a screen.

§30.20: 设置 →「官方伤害数字」 defaults off. Off, damage numbers stay the typed every-hit popups. On, and only
while 「显示伤害数字」 is also on, the field draws a red integer for a `dmg` tuple marked `'r'` and a yellow MISS
for a dodge fx whose payload is `num: 'm'` (PRTS 作战机制 「伤害红字（暴击）」). Ordinary hits and heals draw no
digits in that mode. The mark is computed in the sim; the random offset above the model is client-side. The
simplified board uses the same mark with a fixed slot. The title footer links the project repository in a new tab.

### Official versions (DESIGN §35.23, M1)

Presentation assets cover the union of the installed official builds by operator/enemy/icon identity, including
backups and summons; chess ids reused by another season never replace an operator's art. The shared manifest
contains each version's base/E2 pictures, skill and strategy icons and models; optional local models/effects use
the same local manifests and package pipeline. Adding earlier-version art preserves existing default-version
entries. Full illustrations/outfits remain cosmetic-plugin layers for all versions (§35.109, ASSETS.md "Id scope").

Version-dependent caches must follow the active data objects or resolved asset URLs (§36.3). Item plates in the
preparation area and scouted hands cache by icon URL, image readiness and frame colour, never by reused item id.
A removed icon returns to its placeholder; obsolete asynchronous loads cannot replace the current icon.
The renderer's composed stand-in / DIY lookups validate their chess and backups sources on reuse.

The page shows one official version's data at a time (`public/js/versions.js`): in the lobby this browser's choice
(`sp.pref.lobby.version`, a registry id of `shared/versions.js`) when welcome lists it, else the server's default
(welcome.versions' `default`), else 第二期下半 (`DEFAULT_VERSION`, a code constant); in a room the room's version
(`room.state.version`, absent = 第二期下半); a result shown after its room is gone (a kick, a grace timeout, a settlement
left open — also on a reloaded page that never saw the room) keeps the version its frames name (`m.result` / `m.public`
`version`, non-default only: `versions.js matchFrameVersion`; absent = 第二期下半, never the lobby's), and main.js records
it under that version; 统计数据's replay of a stored match shows its version while it is open (the store's
`replayVersion`, set when the row opens — in a room it equals the room's — and cleared when the replay or 统计数据 closes;
the lobby preference is never changed). Without
welcome.versions (a server that offers only 第二期下半) the switch does not exist and nothing below runs. A default server lists every version (G4, §35.23.11).

The lobby switch keeps the full season and part visible as 文字大小 grows: its width follows its label rather than a
fixed rem cap, and the top bar reserves that width beside its tools ([ASSUMED] presentation policy, §35.23.12). The hub
checks include all five languages, all four text sizes, and 界面大小 75 % at 小, with the switch inside the bar and its
hit target clear of the other controls.

**Data.** `content.js installContentSet` follows the version shown: 第二期下半 → the server's own files
(`data.setContent(null)`); another version → `loadVersionSet(cs, id)`: the version's `/cs/<cs16>/index.json` (it must
be `vanilla: true`, name the version expected, carry no plugins and no settings, and its composition must hash to the
cs — the room's `room.state.content.cs` in a room, welcome's entry in the lobby), every data file it lists — only under
`/data/versions/<slug>/`, no `..` — and its official-bounds snapshot under `/cs/<cs16>/`, each checked by size and
SHA-256 of its bytes before it is decoded. `data.js` then shows the files (`setContent({ id: cs, values })`; a
version's files take only the Chinese texts — `versionFiles`, the language folder is keyed by 第二期下半's ids — until
M3), and `contentSet` says `{ cs, kind: 'version', version, status, loaded, total }`. The set on screen stays until the
next one is checked (lobby 第一期 → a room of 第二期上半 never shows 第二期下半 in between); a gameplay plugin room still
starts from the server's files (its own path, `kind: 'plugins'`, unchanged). The last two checked version sets are kept
(`VERSION_CACHE`): a lobby ⇄ room round trip downloads and checks nothing twice. `room.contentReady { cs }` is sent only
for the room's own content (never from the lobby), again whenever this page's seat or spectator entry shows another
state (a reconnect, a page returning to a kept set). A set that fails is said once per set (「版本数据未能通过校验…」),
told `{ ok: false }`, and the page falls back to the server's files; the lobby chip offers 重试 (`retryContentSet`).
`pageVersion()` is the version of the data on screen. The battle runner simulates a version set on the page's own
Battle (`simContent` carries `version` and the bounds; no Worker: the set runs no script, so 作战统计 works) and warms up
on `room.content.cs` for a version room. `main.js warmGameData` fetches only the art list in a version room (the set
brings the game files). GameScreen waits for the version set (a spectator joining a running match, a reload or a
resume would otherwise draw frames with the lobby's data, whose chess ids name other operators). `diag.js contentLine`
adds ` version=<id>`.

**Lobby.** `ui/versionPicker.js`: VersionSwitch (the chip before 恢复本机对局; a single non-default entry is a plain tag;
载入中 n% / 校验失败 + 重试) and VersionPicker (the project's Modal: one row per enabled version — its name, the official
period line, 当前 / 服务器默认 / 预览 with 「核心规则已按该版本。悬赏抽取、部分数值和六名敌人的攻击前摇仍是推算」 [ASSUMED], and in a language other than
Simplified Chinese that its game texts are Chinese for now — only for the versions whose data carries no translations; 第二期下半's does). 预览 is on every row, 第二期下半 included (the user's decision of 2026-11-12). Both big titles follow that version (the user's request of 2026-11-12): the lobby's `hub-center__title` is `versionTitle(lobbyVersion(s))` and the title screen's 卫戍协议：<season> is `versionSeason()` — 「卫戍协议：规程」 for 第三期上, 「卫戍协议：盟约」 for 第二期, 「卫戍协议：启程」 for 第一期; the name comes from the registry label up to its half, so a period needs no second table.
选择模拟协议 lists `offeredDifficulties(config, roomMode)` of the version shown (its config's modes) and selects
`fallbackDifficulty` (the server's rule: the highest offered below, else the lowest) when the remembered difficulty is
not offered — `sp.pref.lobby.difficulty` changes only on a pick; the cards wait (spinner, disabled) while the version
loads, and when its set failed it says 版本数据校验失败 with 重试 (`retryContentSet`; the chip's 重试 is under the modal). `room.create` carries `version` only when welcome.versions exists, and `soloUnlimited: true` only when the
version's solo is timed and this browser's 「不限时」 pref (`sp.pref.lobby.soloUnlimited`, default off) is on. For that
version the dialog shows the switch, and the 独立模拟 card states the 300 s / 150 s rule or 不限时 (while the version's
data is not on screen the card states no time rule). A version whose solo is already untimed keeps 「休整期与机变阶段不限时」
on the long line and 「1 名博士」 on a phone. The 成就统计 card counts the season of the
version shown.

**Room.** `roomFacts.needsContent` (gameplay plugins or another version) gates ready, start, the seat tags and the
status line; `modded` stays the 非官方 mark. A version room's words: 版本数据载入中 / 就绪 / 校验失败, 「等待所有博士载入
「{version}」的数据」, the two GoButton tooltips, the invite 「…盟约·{version}【…】」. `ui/pluginTag.js VersionTag` (nothing for
第二期下半) sits beside the mode in the room top bar and beside UnofficialMark in the settlement and the result
[ASSUMED placement]. A timed solo (第一期) shows ⚙ 模拟设置 with the 「不限时」 switch (the host toggles `room.setSoloUnlimited`; everybody else reads
it). The solo briefing states the 300 s / 150 s rule, or the untimed line when the switch is on or the version's solo is
not timed; while that version's data is not on screen the briefing omits the time line and the gear stays hidden. The
version pill beside the difficulty and ⚙'s 版本 row open the picker in room mode. The compact pill may abbreviate its
visible name with an ellipsis (the existing `versions-fit` policy, now covered on default servers too, §35.23.12);
its accessible name and the picker's version names stay complete, and its control stays inside the footer and reachable.
The host's pick
sends `room.proposeVersion` (a RATE right after a switch — every page resends its settings, which share the server's
heavy-message budget — is tried once more after 1.2 s [ASSUMED]); off during a vote, with gameplay plugins (「请先关闭改变
玩法的插件」) and offline; read-only for everybody else. `ui/versionVote.js` (modelled on `ui/setupReroll.js`): the
strip between the 观战席 and the footer — title with agreed / voters, a countdown anchored at receipt from
`remainingMs`, the voters' chips, 同意切换 / 拒绝切换 for a voter who has not agreed, 取消投票 for the host, one request at a
time; on a short screen it floats over the seats. The settlement screen shows the same strip (`vervote--float`), so a
doctor still reading the result can vote. While 干员调配 or 统计数据 covers the room (fixed overlays at z 55), a voter or the
host sees the strip floating above it (`CoveredVersionVote`, `vervote--covered` z 56, mounted by main.js after the
overlays), so a vote never runs out unseen; it is its own `role="alertdialog"` (the overlays are aria-modal) and the
strip it covers is `aria-hidden` + `inert` meanwhile. The floating dialog takes focus on its section when it appears and
returns it when dismissed; the countdown is `aria-hidden`, so the live region never announces its ticks. A floating
strip never grows past the screen: on a short screen its text scrolls above the buttons, as does the room's own fixed
strip. Version tags wrap their whole name on short screens, keeping the part visible. Screens that memoise rows or
lookups of the data (干员调配, 干员持有, `useGameData`,
统计数据) key them by `data.contentId()` as well as the language, so an open one follows a version switch. A change of `room.version` toasts 「同盟已切换到「{version}」」 (never on entering
a room) and closes a result of the old version still on screen (`main.js onRoomState`). When the room's version is not
the lobby's, a banner says leaving restores it (a short screen gives the line up: the pill's tooltip says it). The plugin
panel disables the gameplay switches in a version room (「改变玩法的插件只能在第二期下半使用」) and shows only a
`kind: 'plugins'` set's download state.

**Settings by operator.** Chess ids are reused for other operators across versions (第一期下半's `chess_char_1_02_a` is
讯使, 第二期下半's 角峰), so the preferences use charId. `sp.pref.loadout` stores 第二期下半's skill and module choices in
`byChar` and the other versions' choices in `byVersion`, indexed by full version id. An older shared `byChar` initializes
each version's choices, and subsequent edits, imports and resets apply to the active version. Potential and cultivation
(`ops`) and ownership (`sp.pref.ownership`) are shared by operator. `loadoutStore.entries` / `notOwned` stay views by the chess ids of the
data on screen (`loadoutModel.charKeyMap` — a chess id → its operator, an operator → its loadout slot first —,
`entriesView`, `ownershipModel.notOwnedView`), rebuilt whenever that data changes (`installSettingsViews`, main.js) and
before a send; an edit is written back through the map of the view it was made on (`setEntries` / `setNotOwned` `base`;
`rebaseByChar` / `rebaseChars`), so an edit of a stale view is re-based, never filed under another version's operator;
operators the view does not show are kept. A v1 store (by 第二期下半's chess ids) migrates into that version through 第二期下半's
`/data/chess.json`, fetched directly (`loadDefaultCharMap`, never through data.js, which may show another version);
nothing is sent before it settles, and a store that could not migrate is not sent against another version's data. 自选
picks are per version (`diyModel.diyPrefKey`: `sp.pref.diy` for 第二期下半, `sp.pref.diy.<slug>` else; `diyVersion` =
`pageVersion()`). 导出 writes v2 (`byChar`, `notOwnedChars`; 自选 names a non-default `version`); 导入 reads v1 (mapped
through 第二期下半's chess, `importedEntries` / `importedNotOwned`) and v2. A v1 id that is not its operator's own chess in
第二期下半 (two operators have a hidden droppable chess there, chess_char_5_18_a / chess_char_6_10_a — the visible ones of
第二期上半) is dropped by the migration and a v1 import, so a mark on it never marks the visible chess. The v2 stores also
carry the v1 fields (`entries`, `notOwned`) by 第二期下半's chess ids whenever the page has that map (loaded for the
migration or a v1 import, or the server's own files on screen; else the copy stored before), which this build ignores
and an older build on the same origin reads (a rollback, builds side by side); older builds refuse a v2 export
(来自更新的版本). Every sync (loadout, 干员持有, 自选, skins, card)
waits for the data the server checks against (`canSendSettings`): never while the page's content loads; in a room once
the room's content is on the page; outside a room only while the page shows the server's default version (the server
checks outside-room settings against that version's data, `server/lobby.js dataFor` / `csOf`: 第二期下半's own files, or
on a server whose `SP_VERSION_DEFAULT` names another version that version's checked set) — and a room entered after the
lobby could not send them sends them then (not at every room entry: the server keeps the session's copy, and five sends
at once would spend the server's heavy-message budget an edit needs). A content change (a version switch, a room's set)
sends the seat-bound settings again (loadout, 干员持有, 自选: the server checks them against the room's data and drops them
on a switch); skins and the card go out then only when their payload changed (`installPrefSync` `seatBound: false`),
and their payload follows the data on screen: the skins map is filtered to its operators (`operatorCharIds`, the set
the server keeps, on the session too — a 第一期-only operator's skin goes out once a 第一期 room's data is on the page),
the card is '' when that data lacks the operator. The wire keys of `room.loadout` / `room.ownership`
stay the chess ids of the room's data. `room.loadout.version` identifies the version used by the sender; a room that
already switched rejects a delayed write for the previous version. A match only carries skill and module choices from its own version.

**Statistics.** Records of another version carry `version` (a registry id, never 第二期下半; not part of the record id;
`STATS_VERSION` 3, `MIGRATIONS[2]` rewrites nothing — a record without one played 第二期下半). 统计数据 has a version filter
(the version shown by default, every version with records, 全部版本: `recordsOfVersion`) narrowing every tab; history rows
carry the VersionTag. Re-viewing another version's settlement needs that version's data: outside a room the row offers
「切换到「X」查看」 (the page shows that version while the replay is open, `replayVersion`; the settlement opens once its data
is checked), in a room it is disabled with a hint, and a version this server does not offer (not in welcome.versions —
a server narrowed to 第二期下半 offers none) is not clickable (「这台服务器没有提供「X」，不能回看该局结算」). The replay's wait always keeps
返回统计: with 版本数据校验失败 + 重试 when the set failed, with the room's line when the room now plays another version.
Opening a row sets `replayVersion` in a room too (the room's version comes first, so nothing changes while seated): a
room left while the replay is open (a kick, the room closed) never moves the page to the lobby's version, so the
settlement stays mounted.
The peak alliance in 总览 and 成就统计 keeps its alliance and layers across version filters, but draws its lineup and
gear only when the loaded config names the record's version, including while a newly requested version downloads.
Otherwise it shows 「切换到「X」查看」: reused chess and item ids refer
to different operators and equipment. A record trimmed of its lineup needs no version switch. Alliance and strategy
ids keep their meaning; names absent from the shown version's data fall back to their ids.
The levels (`settle.js levelProgress` `season`), the lobby card and 成就统计 count one season (`recordsOfSeason`:
第一期 = both act1autochess versions, 第二期 = both act2autochess).

The guide shows 「玩法说明的图片来自第二期下半，「{version}」中部分规则不同」 for another version [ASSUMED: until the version
notes page of M3]. Tests: `test/ui/versions.test.js`, `version-content.test.js`, `loadout-charid.test.js`,
`version-vote.test.js`, `stats.test.js` / `lobby-hub.test.js` (versions), and in the browser `versions.e2e.test.js` and
the text-fit matrix `versions-fit.e2e.test.js` (four phones and two desktops, five languages, four 文字大小).

### Lobby backdrop and music (PR #643 split 8)

`ui/lobbyMedia.js`, a remake feature the event does not have (the Screens line above has its place in the lobby). The
files live in IndexedDB `sp-lobby-media` (one record per slot), the switches, scene and 暗度 in the pref `lobby.media`.
The database is opened at start only when the own backdrop or music is on, else when the dialog opens, so a visitor
who never opens it never creates it; every open and write has a timeout [ASSUMED: 8 s / 30 s], and a failed save says
「浏览器存储空间不足」 only for a `QuotaExceededError` (else 「浏览器存储不可用」). Checks when a file is chosen (the
limits [ASSUMED]; the pixel caps are #643's): 20 / 60 / 20 MB for picture / video / music; a still picture past 2560 px
on its longest side is re-encoded to 2560 on a canvas (a JPEG stays JPEG, anything else WebP — PNG where the browser
cannot write WebP — so transparency survives), while one that may move (any GIF, an APNG's `acTL`, the WebP VP8X
animation flag, an AVIF `avis` brand: `isAnimatedImage`, sniffed from the first 64 KiB) is never re-encoded and is
refused past 2560 px; a video is read up to `loadedmetadata` (iOS loads no more before playback) and refused above
1920×1080 pixels or 1920 on a side; music is refused past 6 minutes [ASSUMED] — first by its `<audio>` metadata when that
says it is more than 30 s longer, so a long file is never decoded, then by its decoded length. The music is decoded
once, in the audio manager's context (`audio.decodeBytes`), and that buffer is handed to `setLobbyTrack` as `decoded`
(no second decode); before any gesture it is checked in an OfflineAudioContext instead. A timeout and a file that does
not decode have their own messages. With reduced motion the video is started and paused at once (iOS paints no frame
before playback) and a moving picture is drawn once on a canvas (its first frame); the generated scene renders nothing
while the own backdrop covers it.

The own track sits in the audio manager's buffer cache like any track. `_buffer` records a decoded size only while its
entry is still cached, and `_trimBuffers` drops a size without its entry, so a track switched off, deleted or replaced
while it was read or decoding can no longer leave its PCM in the budget (a 4-minute song is ~90 MB, past the whole
budget: every sound was then evicted right after it was added, until a reload; #814 review). The loop that plays or is
being started (`bgmStarting`) is never evicted; it counts toward the 64 MB budget, but the other sounds always keep at
least half of it [ASSUMED], and when the budget is over, idle buffers above 16 MB (music) leave before the LRU walk [ASSUMED: the 16 MB line, a quarter of the budget]. Before, a track past the budget — the official 190.9 s
m_bat_kazimierz2_2_loop, or a long own song — flushed every sound and then itself on each start, because `bgm` is still
null while a track loads. The own music replaces every `lobby`-key screen and, in this browser, a cosmetic plugin's
`audio.bgm.lobby`; leaving the lobby screens, it is re-read from the stored file and decoded again on return when the
battle's sounds have pushed it out.

### Deploy animation replays (§31.8)

PR #416 by @Cromemadnd. A prep piece that lands plays its Start clip again with its landing sound, once per landing
(`render/units.js UnitView.land`): the sound its battle deployment makes (`audio.js deployCue` → `deploySfxUrl`, its own
ON_UNIT_BORN file else b_char_set / b_char_tokenset) through the SFX volume and mute, in landing voices of its own
(`LAND_VOICES` 3 at once [ASSUMED], a 160 ms cooldown per piece, not the battle limiter): a landing over the cap takes the
oldest one's voice (a 30 ms fade) instead of being dropped, so every landing of a round start is heard though most share
the 1.41 s b_char_set; the field view fetches the generic files ahead (`warmLandings`). A piece whose
Start still plays (on its model, owed to a model still loading, or cued less than a clip ago) keeps it and sounds nothing
more. Only an idle prep piece lands, never a battle unit or one attacking, dying, dragged or in another clip, and nothing
lands in a hidden tab. Battle deploys keep the silent `onDeploy`; audio.handleBattleEvents sounds them.

- Round start (the maintainer's confirmation from official play, 2026-10-13): during 回合开始 the own board's pieces land
  one after another in deployment order — operators by column from the left, top to bottom within a column, then the
  summons (`ui/gameLogic deployOrder`, the order of Battle.start) — `DEPLOY_REPLAY_MS` 50 ms apart [ASSUMED], chained
  timeouts (`render/app.js replayDeploys`). `screens/game.js` asks once its field-view wiring has run and marks the round
  only when the view has taken the sequence (`roundStartReplay`): a view or board not built yet is asked again during
  回合开始, a resync or re-render of the same round replays nothing. Own board only: never a scouted or watched
  teammate's board, a spectator seat, an eliminated player or the boss partner's half. The timers end with prep mode, a
  fresh prep scene and `destroy()`.
- [ASSUMED] (the PR author's account): an operator that arrives on the bench (a purchase, a reward, a grant) and a merge's
  elite land; so does a piece that a new state puts on a board tile it was not on (from the bench, another tile, a swap),
  when that state arrives. Turning in place, a retreat and bench moves do not.

### 缩放大小 (2026-10-29, replacing 镜头距离)

设置 →「缩放大小」 is a 0–100 slider (`cameraZoom`, default 50; `gameLogic/settings.js cameraZoomFactor` = 0.5 + v/100) that
scales the camera image about the board's centre (`render/projection.js zoomCamera`, applied by `presetCamera` to every
preset): 0 = 0.5× (more of the field, smaller tiles), **50 = 1× — every preset stays exactly as it always was**, 100 = 1.5×
(a bigger board, the HUD covering a little more of the edges). The player picks what their screen needs; the camera keeps no
HUD promise beyond the preset's own (a zoom > 1 pushes the prep band's edges under the bars by design). Client-only, stored
with the other preferences (`sp.pref.settings`), applied through `view.setSettings` → `resize()`; the DOM fallback view
draws its own schematic board and ignores it. The earlier 镜头距离 (a dolly-zoom that pulled the pinhole back) is gone: it
changed the lens, not the size, and the reports asked for size.

### 盟约条的滑动 (2026-10-29)

溢出列表的普通点击仍必须打开盟约详情。鼠标／笔仅在移动达到 4 CSS px 的拖动阈值后捕获指针；按下时提前捕获会把按钮点击重定向到容器，使盟约较多时无法打开详情。

The match bond strip shows up to seven and a half discs, and each row in the avatar overview shows up to six and a half.
Both lists support native touch panning, mouse and pen dragging, wheel scrolling and arrow keys when focused.
`ui/horizontalDrag.js useHorizontalDrag` starts dragging at a 4 px threshold and suppresses the click after a drag.
The 44 px ‹ › buttons that used to sit at either end are gone:
they covered the board and read as dark discs (2026-10-28 / 2026-10-29 reports). `.bstrip-scroll.is-left` / `.is-right`
drive an edge fade on the side the list continues, updated by the same scroll + ResizeObserver pass that used to enable or
disable the buttons. `ui/fieldHost.js HUD_REM.bondArrowPx` is therefore 0: the prep band's top is the strip's own
`bondStripBottom` floor again, which hands ≈ 12 px of height back to the prep camera on a 40 px-rem phone.

### 手机横屏的棋盘放大

The official prep camera is a 40° wide-angle framed for a 16:9 screen, so on a wider and shorter phone viewport (19.5:9 ≈
2.17) the playable band — bench row to far row, the same world lines `clearHud` keeps clear of the HUD — used to reach
only ~53 % of the height with the sand around it taking the rest (community report of 2026-10-29: "手机的地图还是太小了").
`render/projection.js fillBoard` runs before `clearHud` on the official prep / Final Assault prep camera: it zooms the
image about the centre of the space the HUD bands leave until the band fills it (`cap` 1.5), so nothing is cropped and the
HUD clearance still holds (`clearHud` then only pans the band into place). 1280×576 grows the tiles 54.5 → 63.5 px
(+16 %); a 16:9 or squarer viewport already fills that space, so the exact official camera is returned there (the gain
must exceed 2 % — desktop framing and its golden tests stay byte-identical). The remaining limit is the HUD itself: on a
576-high phone the top bar + bond strip + shop bar take ~36 % of the height; reclaiming more would mean sliding the far
row under the bond strip, which the camera deliberately does not do. Folding the shop (收起, the bar's own button — worth
~18 % of the height on a 19.5:9 phone, and the prep board then takes the official shop-collapsed camera) is the player's
lever, and the fold state is remembered (`shopFolded`, tri-state; `null` = never chosen, which stays unfolded). The bands
themselves stay constants: measuring the bar's rect caught it mid-transition when 部署时收起商店 folds it during a drag,
which left the dragged board framed against a half-folded band (2026-10-29, reverted). No phone-specific shrink of the bar
and no auto-folding either — a scaled bar anchored bottom right read as a broken layout.

### Optional ammo count (§31.9)

Selected-unit bond timers (#746, [§35.3](../history/0.3.2.md#353-optional-selected-unit-bond-timers-746)) are a separate
设置「盟约效果剩余时间」switch, default off (`sp.pref.settings.bondTimers`, only boolean true enables it).
The maintainer approved it on 2026-10-18. [ASSUMED] A convenience readout absent from the official HUD, like the
ammo count: labels, next-stack-expiry summary and upward rounding to 0.1 seconds are presentation choices.
Official `activity_table` → `activity.AUTOCHESS_SEASON.act2autochess.bondInfoDict` says Sargon stacks expire
independently, and Siracusa has deployment ASPD, equal-duration stealth and a separate ten-second post-stealth proc
window. Show Sargon's stack count + next expiry, and separate Siracusa rows; never a bond-wide Sargon countdown.
The card samples optional `b.snap.bondTimers` every 250 ms, holding the latest simulation values without wall-clock
extrapolation. Pause/speed, early removal, death, reconnect, spectators and watched fields follow the same snapshots
for in-page, Worker and server combat. No rows in prep, for expired effects or for dead/hidden/undeployed units.
The field's latest snapshot replaces the list (omission clears it); field re-entry discards stale metadata.
`shared/bondTimers.js` declares each exposed effect; currently only Siracusa/Sargon. No gameplay or golden change.

设置 →「显示弹药与能量数量」 (`ammoEnergyCount`) is one switch, off by default. It replaces 「弹药数量」
(`ammoCount`, PR #552 by @IceCodeNew) and 「秘术师能量」 (`mysticEnergy`, PR #636 by @zasx77771, GitHub #633).
The official HUD has neither number (the maintainer's decisions of 2026-10-13 and 2026-10-15). A saved profile is
read once: the merged switch is on when either old key was the boolean `true`; a stored boolean `ammoEnergyCount`
wins, and the old keys are not written back. [ASSUMED] that precedence, so turning the merged switch off stays off.

### Optional stored-energy count (§32.14.28)

设置 →「秘术师能量」 (`mysticEnergy`, PR #636 by @zasx77771, GitHub #633) defaults off — the official HUD has no such
number; the client shows a 秘术师's stored attack energies as an effect on the operator (the maintainer's decision of
2026-10-15). On, the count `stored/cap` sits in the row stack under the purse (`UnitView._updateEnergy`, b.snap `energy`
from `snapshot.js mysticView`: `trait.stored` against `profile.storeMax`, zero included), in a violet orb of its own;
the element gauge moves down by its height. Allies only; kits with a store of their own (维伊, 黑键) have no row. The
official effect is the default display: with 设置「官方特效」 on, the same readout lights 深靛's stored energies on the
operator (§9 "Official battle effects", Skills) whatever this setting says.

### Plugin studio gameplay previews (§32.9.1)

Gameplay authoring uses a separate editor module per template under `public/studio/js/editors/`. DSL inputs are
structured controls with server validation; script source is read-only. Trial replays feed actual field metadata,
`b.snap` and `b.ev` shapes into `render/app.js`. The studio never executes author battle scripts in its page.
UI-widget previews use the same `pluginFrame` host as the game, with fake data and memory-only preview storage; all
frame sandbox, navigation and message limits remain in force. The room's settings form is manifest-driven and shows
normalized values from the room, read-only for non-hosts and during a match. Vanilla pages load no extra studio code.

Authoring checks (DESIGN §32.9.1): numeric fields display the shared official bounds and positive step floor; invalid saves are refused. DSL validation network failures are explicit, and saving revalidates the current spec before writing. Unkeyed studio state reads omit script source. Trial replay remains a data-only renderer feed; sandbox simulation runs in the same SES executor as a formal match. Forge and catalogue entry points remain available beside the authoring templates.

### Combat metrics (作战统计) — ported from the xinhai-ai fork, on by default

设置 →「作战统计」 (`combatMetrics`, PR #618 by @robll-v1) now defaults **on** (YG, 2026-10-16; it shipped off for the
0.3.0 merge, the same kind of decision as 弹药数量 — the official HUD has no such panel). Off, the corner button is not
rendered and `trackCombat` is not called (no `damaged` hook, `battle.heal` is not wrapped), so the official HUD comes
back untouched. On, the corner's 作战统计 button (`gm__metrics`, `ui/combatMetrics.js`) opens a
modeless panel over the running battle: the fight keeps playing behind it, ✕ / Esc closes it, and the next frame's
prep keeps it usable.

`battle/metrics.js` (`trackCombat`) attaches in `prepare` only when the setting is on and the host is in-page.
`screens/game.js` pushes the switch with `setCombatMetrics` (the runner does not import the settings store). A
gameplay-plugin room (`room.content.vanilla === false`) simulates in a Worker: the page holds wire state only (time
and ids, no `damaged` hook and no `heal`), so the meter is not attached and the button stays hidden. A cosmetic plugin
keeps the vanilla content set and the in-page host, so the meter still runs, and so does a room of another official
version (DESIGN §35.23: its set is data only and runs on the in-page host). A `hud.right` ui-slot is a separate node
and is not gated by this setting. Turning the setting off mid-battle detaches the hook and restores `heal`. Turning it
on does not backfill a battle already prepared ([ASSUMED]: the hooks would have missed damage already dealt); the next
battle prepared after the switch is the first one counted.

`combatMetrics({ scope: 'battle' | 'match' | 'last', ownerId })` sits beside `currentBattle()` on the runner. A row is one
operator: the effective HP the sim's own counters lost (mitigation, silent damage and DoTs included; overkill, element
gauge fill and friendly damage excluded), the HP a heal actually restored (overheal and shields excluded), the local
battle seconds, and dps / hps; the bar under the name is segmented by damage type (物理 / 法术 / 真实 / 元素) and rows
sort by damage. Same-name operators merge per player (`combineCombat`), summons count toward their owner, and the panel
passes `myId` — it shows the own player only. 本局累计 keeps the last snapshot of every locally simulated battle
(evicted replicas included; a replayed battle replaces its snapshot, never adds a second) until the match really
restarts (a new match / a rewound round); a new round's prep clears only 当前战斗. 上一场战斗 reads the most recent battle
that ended: the finished battle still on screen at RESULT ranks above the snapshots 本局累计 remembered for earlier
rounds, a running battle is never 上一场 (it is 当前战斗), and a snapshot replaced by a later replay with more seconds
takes the latest slot again. With `ownerId`, snapshots whose `owners` do not list the player (a watched or evicted
replica of someone else's field) are skipped instead of winning the order. Its snapshots share 本局累计's reset. Nothing here is sent to the server or
enters b.progress / b.result, and a tracked battle's result and rendered events are byte-identical to an untracked one
(test/match/combat-metrics.test.js, test/match/runner.test.js). Ported from [xinhai-ai/Stronghold-Protocol](https://github.com/xinhai-ai/Stronghold-Protocol)
(其公开部署分支，作者 @临夏俨然) with thanks.

The card's own scale is the desktop one (12–16 px text, 340 px wide), which on a phone in landscape is out of the HUD's
scale: `theme.css` clamps `1rem` at 40 px there, so in-match text is 6–7 px, while the ported card kept its desktop
pixels and took 40 % of an 844 × 390 screen at twice that text size (GitHub #817). Short touch screens
(≤ 600 px tall, coarse pointer — phones, not tablets) therefore get the HUD's proportion instead: 9–12 px text, 24 px
thumbs, 36 px touch rows, 300 px wide (`screens/game.css`); 设置 → 文字大小 still lifts every size through `--t`.
Desktop, tablet and mouse-driven windows keep the original sizes.

### Forge compact metadata (0.3.1)

Forge import (CLI and the studio's explicit preview/import) and setup's startup/update gap preparation fetch missing
official tables only when out-of-roster operators need them (maintainer decision 2026-10-17, §54.33). The cache uses
the voice indexes' source/mirror policy; offline flags refuse downloads and failures retain the reported local fallback.
The studio's offline box clears the previous report and applies to preview and confirm. Gameplay never fetches tables.
The table set, validation limits and installation options are specified in [PLUGINS §16](../PLUGINS.md#16-forge-import).

Compact operators may declare `chess.hidden`, explicit `chess.ids.normal/elite`, exact `art.assets` and official
`origin` references ([PLUGINS §16](../PLUGINS.md#16-forge-import)). Hidden records remain addressable for grants,
but never enter shops, visible handbook/loadout lists or owned DIY selection. Explicit pair IDs drive upgrades.
[ASSUMED] Provenance is descriptive only, hiding applies to both forms and both identities, and borrowed voice
preferences belong to the borrowed bank. Evidence and migration: [0.3.1 history](../history/0.3.1.md).

[ASSUMED] One installed lang plugin may overlay each built-in language, in sorted plugin order; supplied UI/game-text
keys override and missing/invalid entries retain built-in text. Scope remains browser-local choice, independent of
room content and simulation. Pure geometry SDK helpers return frozen values and accept at most 1024 range cells.
Forge UI mounts without an equivalent slot require an explicit manual-adaptation report, separate from script copying.
Art/audio templates ship original CC0 sample media; the studio fills the target's first editable slot [ASSUMED].

### Finished battle presentation

The field view receives an explicit completion signal (`finishBattle`): the local runner's `done`, or the server's public field `live: false`. Missing snapshots and solo pause never imply completion. After rendering the final buffered snapshot/events, surviving units return to idle with temporary crowd-control and skill pose flags cleared for presentation only, retaining flight, stealth-driven forms and other persistent flags; knocked-out/dead poses remain. Official and plugin persistent effects stop, while one-shot effects advance on the presentation clock and are removed after at most two presentation seconds [ASSUMED]. Studio playback continues to use its external clock, including zero-time paused frames. This does not tick the simulation, delay results, or change golden outcomes.

The four-star Theresa mote ring follows the game clock (including pause and speed), converts its y-up offsets to
Spine display coordinates, and is recreated on model swaps. Its S2 radius of 2 tiles is [ASSUMED] from outside_radius;
the hidden five-star orbit is unchanged (PR #576).

The active-bond strip shows every entry in a horizontal scroller, with keyboard focus, touch panning and translated
arrow controls. Watched owners, harmony counts, morph members and disabled bonds retain their existing behavior (PR #678).
The strip's .08rem clip padding has matching negative margins to preserve the discs' and names' original height.
Prep and Final Assault prep reserve the arrows' 44 px floor and any taller measured bounds (including native scrollbars),
relative to the field host and safe-area insets. The minimum band remains while collapsed; desktop keeps the official
camera and original 2.16rem band when the strip already fits (§35.110).

Outside presses dismiss match detail cards, bond popups and the selected-piece underframe (PR #792, §35.93).
The underframe uses the viewport coordinates of the projected tile centre in both full-bleed and safe-area-inset HUDs.
The detail card and bond popup retain selection while used, so pointerdown cannot move a card before its click.
Other HUD controls, including Settings, still dismiss them; after closing Settings the player selects a unit again.
Field presses retain the existing origin rule: field-unit cards close, while shop/reward/bond-member cards stay (§35.110).

Attack pacing (PR #729): UnitInfo carries the actual attack interval in game seconds. A `rate` event after the ally
phase and before projectiles carries changes; its baseline is seeded by birth info. The renderer looks ahead through
the attack tick, including a rate later in that tick, without borrowing a later tick’s value. Its 0.2–6 second display
window is [ASSUMED]; damage, attack timing and targeting are unchanged.

Skill model fallback (#786, §35.90): when facing up, a skill with an authored Front clip and only an attack fallback
on Back uses Front through the skill clip and ending. Back-authored skills keep Back. [ASSUMED] This model choice
is presentation inferred from the available animation roles; simulation facing and targeting do not change.

Combat strategy HUD (2026-11-13, supplied reference screenshots): during COMBAT, UNITE, FINAL_ASSAULT,
HIDDEN_CORE and SETTLE, the strategy portrait sits above the lower-right deployment-cost strip. The portrait and
its adjacent 查看 button toggle the same strategy details; the portrait cannot use or aim a command there.
PREP restores the existing click/drag/passive command behavior. The cost strip shows the current integer DP
with a white C diamond, a large number and a decorative bottom rule; the rule is not a recovery-progress indicator.

Team overview (2026-11-13, supplied screenshots): clicking a collapsed player avatar expands a horizontal row for
every participant at the left-avatar strip's height. Columns are the account avatar/name/tag over the selected
namecard (live shop level at bottom right), active enabled bonds with live layers, deployed operators and a strategy
detail button. Elite operators use orange frames; ordinary equipment uses white slot fills and elite equipment uses
yellow fills. Special carriers with more than the standard two equipment slots omit the slot strip. Deployed DIY
operators retain their owner's chosen identity. Bench and shop contents are not part of this public overview.
The same slot colours and expanded-capacity rule apply to the battlefield's compact strip beside an operator's tier.
The avatar shows current LP and the pending deduction separately, along with the counted leaks during normal combat
or the leaker's remaining enemies during 联防.
Clicking another avatar in the expanded view requests observing through the existing combat/target validation;
clicking one's own avatar, outside the overview or Escape closes it. Own running combat and cross-group boss
restrictions remain. Namecards use the existing account cosmetics catalogue, whose art currently falls back to gradients.
Overview bond backgrounds are circular. Avatar squares share the namecard row height; the compact row size and
upward positioning for three/four participants keep four rows fully visible on landscape screens.

### Third-season terrain inspection

Ground clicks resolve special terrain by tileKey when special is absent. Terrain inspection uses the displayed normal/unite/boss map variant, with boss preparation board coordinates mapped back to that arena. Optimization, concealment, mire and infection cards explain the same authored blackboard parameters as combat. See §36.16.

The 3D board depth-tests the pixels of operators and enemies against foreground geometry. Raised and airborne sprites use their projected position. The dragged unit stays visible.

Concealment modules show drifting particles in both board renderers. In the m10 arena the cannon follows the authored position and facing. Its ground marker uses the same landing coordinates as the battle hazard, and the shell event plays an impact at that point. With the local client art installed the device draws the official `trap_196_cnnon` model (`mesh/trap_19`, prefab scale 0.01, 1.4 × 0.98 tiles; its barrel points +x, so the placement adds half a turn before `DIR_TURNS`) like the 射击台 and the 阻隔工事 do (`render/board3d/scene.js` `cannonGeometry`); without it the procedural prop stays the fallback: a stone plinth, the rotating carriage, two trunnion cheeks and a barrel above the carriage top with a muzzle collar and a dark bore (`scene.js` `cannonData`). The 2D board always draws that three-part prop (`render/tiles.js` `cannonParts` / `drawCannon`). The particles and the marker stay procedural. Its shot is drawn as a shell leaving the cannon's own tile (`fx0`/`fy0` of the `cannonShell` event) and landing on the hazard's tile after a cosmetic 0.9 game s (`render/fx/projectiles.js` `cannonShell`: muzzle flash, smoke, a ring closing on the spot, then a heavy blast with debris and scorch); the damage still resolves on the shot's tick [ASSUMED]. The normal FX extraction includes `trap_cnnon_attack_start` and `trap_cnnon_explode_1` from the client's trap effect bundle. The 3D board preloads both on stages with an active cannon when 官方特效 is on. `render/deviceFx.js` maps the authored firing animation to the cannon muzzle and plays the explosion at the landing tile in the official effect layer's Unity coordinates.

### Terminal / Closure UI profiles (2026-11-13)

New browsers use the imported terminal UI. The login screen offers Closure and Ursus above resource preload at bottom right. Profiles replace visual components while retaining this branch's game state, actions, strategy commands and terrain inspection. The profiles use the user-selected original grey communication plate with its white robot/chevrons and existing communication panel. Theme changes prepare verified assets, persist only on success, and reload. Another tab cannot change a running match's profile. Imported rendering covers UI glow, SVG filters, timelines and Closure Spine/voices. See [UI-THEMES](../UI-THEMES.md) and §36.17.

The imported bond strip uses native progress-ring sprites; Closure adds its blue activation palette and rank marks. The current collapse/scroll/detail interactions remain. Shared combat layout variables keep the strategy portrait and deployment-cost bar visible at bottom right in both profiles; combat communication stays at bottom left.

The deployment-cost white bar reads snapshot `dpProgress` (the existing DP fractional balance, 0–1). It fills as combat accrues DP, wraps after the next integer point, and remains full at the DP cap. It uses simulation snapshots so pause/speed and effects follow the same source as the number; no independent UI clock awards DP.

可露希尔盟约栏（2026-11-13，用户六张参考图）：盟约图标组围绕屏幕中线居中，折叠箭头不参与居中计算；点击后在条下方显示与网页原版一致的宽幅半透明详情，在场成员头像发光，选中盟约有主题色底光。激活后人数旁显示“阶段 I / II”，强化效果达到人数或层数条件时升阶，失效时清除阶段与发光；使用服务端激活状态、效果 blackboard 与当前版本数据，不改变模拟规则。第三期仅列首次激活门槛时，仍读取效果的强化条件。详情右上角加入对应盟约的淡色水印与主题色激活光，窄屏支持纵向滚动。

盟约栏精简（2026-11-13，用户两张截图）：移除“BONDS / 部署干员以激活盟约”空状态提示和展开／收起盟约按钮。无盟约时不绘制提示，出现盟约后直接显示图标，保留横向滚动和点击详情。


隐藏干员盟约名单修复（2026-11-14，用户提供截图）：隐藏干员不进入干员调配和商店刷新候选；
通过策略等途径实际获得后，在其所属盟约的成员表显示。读取场上、整备区和临时区的实际持有状态，
普通与精锐形态合并为一行；仅场上成员计入人数，含整备区的盟约同时计入整备区，临时区不计数。
不修改共享可见成员目录，失去最后一份后重新隐藏；观战仅展示可见的队友场上持有成员。


盟约说明尺寸调整（2026-11-14，用户图 2）：网页主题宽幅说明按 1600×900 基准使用 880 宽、430 最大高、顶部 170；在 1920×1200 为 1056×516、顶部 204，与参考图占位一致。保留正文和成员自然高度，超出面板纵向滚动，不再扩展至整备区。


队伍列表头像锚点修复（2026-11-14，用户图 2）：折叠头像栏和展开队伍列表共用屏幕高度 25% 的起点、头像尺寸和行间距。展开仅向右增加信息列，每名玩家头像的坐标和尺寸保持一致；四人布局不再独立上移，多人列表继续滚动。


20 人头像列表兼容（2026-11-15）：折叠与展开使用同一可滚动区域，滚到中段或末尾后展开、收起仍保持头像坐标和滚动位置；底部留出操作区，最后一名玩家可完整显示。观战返回按钮移出滚动行，避免改变滚动高度；折叠身份区使用 overflow:clip 并留出徽标绘制边界，消除末尾像素跳动。验证工具 tools/check-team-avatars-browser.mjs 覆盖三个主题、四种分辨率、列表顶部／中段／末尾和观战状态；完整交互另由 tools/check-team-overview-browser.mjs 验证。


第三期隐藏干员标记补正（2026-11-15，用户调配页截图）：“盟约·辅助干员”本期为 chess_char_3_23_a/b，旧导入误标为可见普通干员。通过 `node tools/build-data.mjs --repair-third-visibility` 重建普通／精锐的 isHidden=true、visible=false，并从盟约 visibleMembers 移除，保留实际成员关系。常规生成器同时按角色身份排除该干员及“暴躁铁皮”，避免编号换期后漏过滤；不进入调配和普通商店候选，获得后仍可在本属盟约成员表显示。`tools/check-hidden-loadout-browser.mjs` 验证真实卡片／列表界面和旧选中状态。

### 盟约条与顶栏休息胶囊（2026-11-27，用户官方截图两张）

**盟约圆盘**（initial 主题，ui/bondStrip.js + initial/css/screens/official-pages.css 第 21 节）：进度环改为主题导出的
bond_board/<N>_<k>.png「实际段」加同尺寸 <N>_<N> 灰色「总环」（对应 bond_icon_view_item 的 bg_total：0.63 灰、0.8
不透明），环框按导出比例 75/58 ≈ 1.06 × 盘径（此前 1.426，比 1.2rem 的槽还宽，相邻圆盘的弧互相压住）；无进度时
不再退回旧包的 1_0 贴图，只画总环。右上角小牌改读「已达成档位 / 首档人数」（bondTierTag），此前是「在场 / 下一档」，
越过下一档后会显示成 4/3。

**休息胶囊**（ui/themes/initial/hud.js 的 CapsuleScene + initial/css/screens/game.css）：底板与图标仍是导出的
bg_rest.png / icon_rest.png，「休息一下」改为白色（官方参考帧里文案是白色，薄荷色只在边框和图标上）；bg_round.png
是浅灰底板，回合数字改为深墨色（此前白字压在浅底上看不清）。动画按 ac_n_initial/animations/trans_rest.json
（4.233 s @30 fps）逐键复刻并拆到两次阶段切换：回合开始播 0–2.53 s（三只 trans_cup 依次下落、回弹、两次浮动，
错开 67 ms），休整期接 2.53 s 之后（三只飞出、bg_trans 辉光（0,.41,.29）熄灭、图标从遮罩上方落入再左移、文字
2.967 s 淡入并从 2 滑到 22 单位）。单位换算是 --k = 胶囊宽 / 157。

**胶囊尺寸按导出重新对表（2026-11-27 补）**：官方 `group_rest/bg` 就是 `bg_rest` 的 157×45 原生像素，胶囊盒此前
写成 2.24rem × .64rem（= 149×42 设计单位，比主题包小 5%），于是 `--k` 只有 1.19 而不是 1.25，trans_rest 里三只茶杯
（31×29）和它们的位移全都小一号。改成 2.355rem × .675rem（= 157×45 设计单位）并把 `--k` 归一为
`calc(2.355rem / 157)` 后，胶囊 196.25×56.25、茶杯 38.75×36.25、杯距 0/−42.5/+41.25 px，与主题包 prefab 的
1.25 映射逐项相等（实测 196×56 / 39×36）。动画本身（capfx 的 capfx-kettle-in/out、辉光、闪白、图标与文字归位）
早就是 trans_rest.json 的逐键值，未改。

**胶囊在框里的位置与计数文字（2026-11-27 补二）**：`.gtop__cap { top: -.06rem }` 把胶囊整体抬了 5 px，两侧
`frame_left` 导轨中心在 40.5 px、胶囊中心在 35 px，于是胶囊顶边压到导轨上方（截图里"胶囊浮在框外面"）。
归零后胶囊 12..68、导轨 14..67，两者中心重合，与主题包 `group_rest`（frame 63.75 高、胶囊 56.25 内缩 3.76）
的关系一致。另外击杀 / 敌方计数在 prefab 里是纯白 20 设计单位（`group_battle`、`group_coop` 的 `num_layout`
三个文本节点都是 (1,1,1,1)），此前按板色染成金黄；现在 / 总数改白，作战时"剩余数"仍按官方截图保留红色。

**顺带修的基础问题**：ui/uiThemes.js 关闭基础样式表时用 pathname === 斜杠开头的 game.css 路径，而线上 URL 带
/_v/<hash>/ 前缀，条件永不成立——基础网页 HUD 样式一直压在同名主题规则下面（休息胶囊被
.gtop__cap .capsule::before 的绿色渐变染绿即由此而来）。改为按路径尾部匹配。

### 商店条按官方参考重排（2026-11-27）

**此前的问题**：初始档案的对战商店条沿用导入包时期的写法——整条右边对齐成 1160 宽（LEVEL 卡落在屏宽 26%），
还要用 `:has()` 按卡片数把卡缩窄（2.04 / 1.8 / 1.56rem = 170 / 150 / 130 px）才塞得下，与主题包
`panel_shop_main` 的 prefab 布局对不上；`shop-layout.css` 的注释也写着「整条按 prefab 设计空间重排还没做」。

**参考系结论**：主题包 `ac_n_initial` 的 prefab RectTransform 与贴图原生像素 1:1（`chess_frame_normal` 155×191、
`upgrade_max` 111×189、`bg_close` 192×213、`bg_money` 120×47、`frozen_bg_normal` 167×72），而官方客户端在
1280 宽窗口下 1 设计单位 = 1 px（官方预览海报 1432 宽：LEVEL 卡实测 121×209 = 111.4×187.6 × 1432/1280）。
所以 `--p = min(100vw/1280, 100vh/720)` 的参考系是对的，错的是栏宽/对齐和几个部件的尺寸。
注意 `preview/anim.html` 的默认画布是 1920×1080：同一 prefab 的根节点会铺到 1920 宽，于是 155 单位的卡只占屏宽
8%（官方参考是 12%），看起来比官方**小 1/3**；对尺寸请把画布切到 1280×720，或直接用
`.state/theme-audit/ref/shop*.png`（脚本已按 1.25 映射烘好）。

**改法**（`public/ui-themes/20261113/initial/css/screens/official-pages.css` 第 24 节；同时删掉
`hub-official.css` 的 2.04 / 1.8 / 1.56rem 缩卡规则和第 10 节的 158 / 150 / 104 规则）：

* 整条铺满屏宽、贴底（栏根 1280 × 284.5 设计单位）；行内内容**右对齐到卡区右端**（主题包实测：4 张时
  LEVEL 卡 x = 416.25 px、6 张时 11.25 px，两者右缘都是 1367.5 px），卡区右边留 184 设计单位给收起板
  （`bg_close`），不再按卡片数改卡宽；
* 卡 155.4 × 187.6、LEVEL 111 × 189、收起板 192 × 213、金币 120 × 47、冻结 / 刷新 143.6 × 49.8，
  行间距 7 / 卡间距 6.6；
* 冻结 / 刷新 与卡区右端对齐（右缘 20 px），剩余可放置角色贴屏幕右缘。

**验证**：`node tools/check-initial-theme-browser.mjs`。逐项几何对比（`.state/theme-audit/`：ref 是主题包 prefab
包围盒按 1280→1600 帧 ×1.25 映射，game 是游戏 DOM 实测，1600×900）：卡 194×235 / ref 193.75×233.75、
LEVEL 139×236 @419,646 / ref 140×235 @416.25,652.5（4 张卡的状态）、金币 155×64、收起板 240×266、
冻结 180×62 @1210,542 / ref 180×61 @1213.75,543.13。

## 设置分类与光标

设置对话框按界面、声音、战斗显示、操作、外观、资源与反馈分组。顶部搜索匹配当前语言的设置名称和说明。桌面鼠标可在「外观」启用骷髅手指光标，开关保存在当前浏览器。文字输入、拖动和缩放使用系统光标。动画从 `data/local-assets.json` 的 `ui/cursor` 读取，素材缺失时浏览器继续使用系统光标。

「设置 → 外观」直接显示界面主题的预览卡片和应用按钮。应用主题时会下载所需资源并重新加载页面。
