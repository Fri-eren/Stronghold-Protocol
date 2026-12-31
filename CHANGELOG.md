## 未发布

### 修复（歌蕾蒂娅·猎人战法：六人阿戈尔不召唤整备区干员，2026-12-11）

- 现象：选「歌蕾蒂娅」（`band_egir`，猎人战法）凑到 6 名不同【阿戈尔】干员后，六人档那句「前3名【阿戈尔】干员首次被击倒时召唤整备区最右侧一名可部署至当前位置的【阿戈尔】干员」完全不生效：干员被击倒后既不复活、也没有替补上场（盟约面板仍写着复活，是因为战法已把 `bondeffect_egir` 换成 `bondeffect_egir_2`，第一方向的复活本来就不再生效）。
- 原因：`server/match/player/round.js` 的 `battleInput` 只在**卡西米尔六人换人**和**特质换人**（`act3autochess_gar_effect_switchhand_triggergar` / `…switchcharinhand`）两种情况下把整备区棋子作为 `bondReserve` 放进 BattleSpec；阿戈尔-第二方向不在名单里，`Battle.deployReserve` 在战斗中找不到任何候选，`content/bonds/core.js` 的 `installEgir` 召唤分支于是静默什么都不做。
- 修法：`battleInput` 先按替换后的效果记录自己的黑板（新增 `bondsMeta.effectiveBondParams`，读 `bondeffect_egir_2` 的 `power_bond_char_cnt` / `switch_cnt_max`）判定「阿戈尔-第二方向已生效且到六人档」，再把整备区棋子按 `reserveSlot`（最右侧优先）作为 `bondReserve` 带入战斗；没选歌蕾蒂娅或不足六人的局面不带（第一方向只需复活）。
- 回归：`node --test test/content/third-bonds.test.js`（46/46。新增 2 例：① 选歌蕾蒂娅 + 6 名阿戈尔时 BattleSpec 里出现 `bondReserve` 的整备区阿戈尔，真打一场后击倒成员，该干员落到被击倒者的格子上场、被击倒者不再复活；② 不选歌蕾蒂娅时没有整备区单位进入 BattleSpec，首次被击倒照常原地复活）。相关 bond/band 套件 158 例、全量 `npm test` 与 `npm run golden` 均无回归。

### 数据（按 PRTS 敌方资料更新记录核对第三期，2026-12-10）

- 对照 [PRTS 敌方资料·更新记录](https://prts.wiki/w/卫戍协议·规程/PRTS盟约记录/敌方资料)（11月6日 / 12月2日）与领袖血量表逐条核对：**31 条里 28 条一致**（领袖 10 × 4 难度 + 6 个隐秘核心血量逐值相同；12月2日 6 条全部一致）。
- 两处不符，按 wiki 修正（新增 `tools/repair-third-wiki-enemy-updates.mjs`，`--check` 可复跑）：① 阿利斯泰尔，帝国余晖 补 `immunities.sleep`（wiki「额外拥有沉睡抗性」，本期 enemies.json 原本没有任何记录带 immunities）；② 矩兽 在 `act3autochess_h07_11` / `_s` 的 overrides 补 `blockCnt: 2`（wiki「占用阻挡数变为2」）。两处都出自 11月6日，**上半（V3_1）与下半（V3_1_1）都补**。
- 按 build 限定更新记录：下半核 11月6日 + 12月2日（32 条），上半只核 11月6日（23 条）；同一字段以后来的更新为准（马特奥的近卫 上半 50%/10s、下半 40%/15s）。上半确实停在 11月6日（链术师 85%、聚焦/棱镜 40%/50%、铳无 0.8 半径、乌萨斯无 24,000），且**领袖血量正好等于 wiki 表里被划掉的「更新前」值**。
- 回归：`node --test test/content/third-wiki-enemy-updates.test.js`（7/7：两个 build 各自 0 漂移、下半领袖血量、上半 11月6日 状态 + 「更新前」血量、矩兽 blockWeight 2 上下半、阿利斯泰尔拒绝沉睡但可被晕眩）；顺带修好 `third-devices.test.js` 里 `prepMapChars` 用例的 PlayerState 桩（缺 `commandTreasurePrepUnits`，15/15 通过）。

### 内容（第三期下半补上客户端自带的两张地图 m07 / m08，2026-12-10）

- 现象：客户端里卫戍协议战场一共 12 张，官方 stage 表只登记 10 张，`m07` / `m08` 的关卡、prefab、场景包都在却打不到。
- 修法：新增 `tools/third-map-build.mjs`（`build-third-maps.mjs` 的解码纯函数化，10 张既有地图逐字节对拍通过）与 `tools/repair-third-new-maps.mjs`；两张图的 `rows` / `rowsByKind` / `sceneByKind` / `sourceLayout` 与 `enemy_place_rect` / `boss_enemy_place_rect` / `bossPreviewRows`（怪物存放位置 + 首领战场）全部取自它们自己的 prefab，不沿用旧图坐标；`devices` / `mapChars` / `special` 由 `repair-third-devices.mjs` 新增的 `--dir` / `--numbers` 解出。两张图进入会抽通用地图池的模式（含 `m06` 的池），权重 50；上半保持 10 张冻结快照。
- 附带：`tools/local-extract/third_maps.py` 按目录取 `*.ab`（客户端包名带内容哈希后缀）并扩到 12 张；`tools/register-third-scenes.mjs` 的场景数断言改为按缓存推导（30 → 36）。
- 回归：`node --test test/content/third-new-maps.test.js`（4/4，含每张新图真打普通波次 + 最终攻势）、`repair-third-new-maps --check`、`repair-third-devices --dir … --check`、`repair-boss-route-fit --check`、`repair-third-boss-routes --check`、`snapshot.mjs verify act3autochess@V3_1_1`。Golden 6 个套件不变（场景都按 stageId 固定）。

### 修复（矩兽回合刷出不属于本版本的「后兽」，2026-12-10）

- 现象：矩兽（第三期 R14 首领）那局场上多出一个 100 万血、名叫「后兽」的首领级单位。
- 原因：后兽（`enemy_2123_dyjsww`）只是图鉴里的第一形态记录 —— 第三期没有任何关卡文件带这个 key（92 个关卡二进制 + 解码 JSON 全 0 命中），官方这回合只放矩兽；但 `server/sim/content/regulation-bosses.js` 的 `kitBeast` 在 spawn 时按图鉴自造了一只放在首领右侧。它的【自化】还会让碰到的每个护航变成「全场法术伤害 + 扣 1 点目标生命」。
- 修法：删掉这次自造 spawn（保留记录、`kitTail` 与图鉴数据）。0.4 分支早已如此（「矩兽 comes alone」），本仓库落后于它。
- 回归：`node --test test/content/boss-dyjs-alone.test.js`（2/2：6 个数据集 150+ 模板无任何波次/分支引用后兽；矩兽三个「模板 × 地图」各 200 秒，场上首领只有矩兽、后兽 0 次出场）。

### 修复（假想敌：弦 在 500 秒后走向蓝门，2026-12-10）

- 现象：矩兽（隐秘核心）那局打到 500 秒后，一个首领级单位从 (3,9) 沿西侧走廊走到左上角蓝门 (2,2)。
- 原因：官方关卡 `level_act3autochess_h08_03` 的路线 1 是「站 500 秒 → 走向蓝门」，管 / 矩兽靠「自缚」天赋站住，而**假想敌：弦**（`enemy_9022_acdumm`）没有自缚，于是 500 秒一到就起步；本作首领回合没有硬性结束时间（超过 150 秒只扣 LP），长局必然跨过 500 秒。
- 修法：`server/sim/content/bosses.js` 新增 `FIELD_FIXTURE`（目前只有弦），spawn 时挂 `boss:fixture`（`noMove`），让它像自缚首领一样留在站位；管倒下时仍由 `kitPipe` 的 death 钩子带走。`[ASSUMED]`。
- 回归：`node --test test/content/boss-chord-fixture.test.js`（2/2：3 个版本 × 5 组模板/地图各 560 秒，弦不移动也不漏怪；管被击倒后弦离场）。Golden 移动 1 个对局场景 `solo-HARD-9-boosted`（`teamLp` 205 → 206：弦不再漏怪扣 LP；击杀 378 → 377）。

### 修复（首领战场路线落点：按本作地图几何拟合，2026-12-10）

- 现象：最终攻势 / 隐秘核心的地面护航与首领部件在部分地图上贴着墙走或停在墙前；假想敌：胄 的两只手在 6 张第三期地图上站不上出生格。
- 原因：官方路线画在关卡自己的 6 行 × 17 列地图上，本作播的是各地图 6 行 × 21 列的首领战场，同一份路线必须在该模板可能抽到的每张图上都成立；10 张图的中央房间相同，东西走道宽窄不一（`(4,6)`/`(4,14)` 在 4 张图是围栏或禁入格，`(3,8)`/`(3,12)` 在 6 张图是墙），走不到路点的单位会退回「忽略障碍」流场沿墙走。
- 修法：新增 `tools/repair-boss-route-fit.mjs`，逐模板把不合法路点挪到「在所有可能上场的地图上都可通行、且与前后路点都连通」的最近格（位移最小、逐行逐列打破平手，`--check` 只报告），地图文件不改；被替换的官方坐标记入 `waves.json` 的 `routeFit`。`repair-third-boss-routes.mjs` 解码官方关卡后套用同一份拟合，`--check` 同时覆盖上半与下半（下半此前无守卫）。6 个数据集共 32 个模板、74 条落点记录。
- 回归：`node tools/repair-boss-route-fit.mjs --check`、`node tools/repair-third-boss-routes.mjs --check`（上下半各 32 个模板、0 处不符）、`node --test test/content/third-boss-routes.test.js`（15/15）、`node --test test/content/boss-route-fit.test.js`（4/4，含 64 场无头首领战斗）。Golden 移动 4 个战场场景（`boss-boss_2-pair/solo`、`hidden-boss_8-pair/solo`）与 1 个对局场景 `coop4-ABYSS-7`：`h07_02`（铳）与 `h08_01`（胄）的护航 / 部件落点改变所致。

### 第三期规程下半（2026-12-03）

- 导入 V3_1_1 更新包并设为本地大厅默认版本，保留第三期上半入口和旧存档恢复。
- 更新棋子阵容、特质、盟约、策略、装备、领袖生命值和关卡权重。
- 从本机客户端补齐下半版致命敌池、特种敌人分组、干员及敌人的模型、图标和特效。
- 修复下半版两项策略的盟约替换结算，并从网页版本数据移除赛季商店字段。
- 为镜匠和截云接入独立的原创网页版技能，并同步更新技能说明。

### 修复（第三期 m10 盐坨子炮：补齐开炮与落点特效，2026-12-02）

- 现象：炮开火时屏幕上只有落点处一个通用爆炸（`cannonShell` 归在 `blast` 原型下），炮身没有任何开火表现，看不到炮弹从
  炮口飞到落点的过程，落点也没有「炮击即将抵达」的收束提示。
- 修复（程序化，始终可用）：`cannonShell` 改用自己的原型（`render/fx/kinds.js`），`render/fx/projectiles.js` 的
  `cannonShell` 画出炮口闪光 + 烟、炮弹沿弹道飞向固定落点（0.9 游戏秒；落点有收束环与溅射半径脉动），落地由 `_shellBlast`
  打出重爆炸（火光、冲击波、碎石与焦痕）。仿真在 `server/sim/content/devices.js` 的 `fireCannon` 里带上 `fx0/fy0`（炮自身格）
  与 `t`（弹道时长）。伤害仍在开炮那一帧结算（[ASSUMED]：改到落地会移动 golden 战斗）。
- 修复（官方特效）：从 `battle/prefabs/effects/trap.ab` 解包 `trap_cnnon_attack_start` / `trap_cnnon_explode_1`
  （`python tools/local-extract/extract.py --only fx --fx-add-only --fx-jobs 1 --fx-keys trap_cnnon_attack_start,trap_cnnon_explode_1`，
  增量并入已提取的特效库）。新增 `render/deviceFx.js`：官方特效层可用时，炮位播开火 prefab、落点播官方爆炸，程序化的炮口闪光与
  爆炸让位（`render/app.js` 把 `onCannonShot` / `onCannonImpact` 交给 `render/fx`，由炮弹自己的飞行时序回调）；没有解包或
  「官方特效」关闭时自动退回程序化版本。
- 回归：`node --test test/render/fxproj.test.js` 28/28（新增：炮弹从炮位格起飞、飞满 `t` 才在落点爆炸、无 `fx0/fy0` 时原地发射、
  官方回调接管时不再画闪光/爆炸）；`test/render/devicefx.test.js` 2/2（新增：spawn 的 `pos`/`groundZ`/`ttl`，无图层 / 关闭 /
  缺 prefab 时返回 false）；`test/content/third-devices.test.js` 15/15（事件带 `fx0/fy0` 与 `t`，伤害时序不变）；
  `tsc --checkJs` 与 eslint 通过。
### 修复（第三期 m10 盐坨子炮：导入官方模型，程序化道具重做，2026-12-02）

- 现象：m10 地图上那门盐坨子炮在 3D 官方场景里只是个灰方块——炮管整根埋进炮座（0.46–0.64 的炮管压在 0.585 的炮座顶下），
  只从炮座背面露出一条橙色斜边；炮口是个比炮管还大的独立方块，像掉在炮座前面的零件。2D 板上更简陋：灰盒上一条悬空
  0.17 格的粗线，没有炮座托着，四个朝向都像一根飘着的棍子。
- 修复（官方模型）：客户端 `arts/maps/common/trap/trap_19.ab` 里就是 `trap_196_cnnon`（GameObject / Mesh / `MT_trap_196_cnnon` /
  `TX_trap_196_cnnon_D|N|M|E`）。`tools/local-extract/extract.py` 新增该 bundle 的提取任务（→ `mesh/trap_19`，`expected.mjs` 与
  `test/setup-local-freshness.test.js` 同步到 128 组），`node tools/local-extract/extract.py --only mesh/trap_19` 产出 1332 顶点的
  OBJ、materials.json、prefab.json 与贴图并写进 `data/local-assets.json`。`render/board3d/load.js` 的 `PACK_IMAGES.cannon` /
  `PACK_MESHES.cannon` + `materials.cannon` 装上它，`scene.js` 新增 `cannonGeometry()` 与 `mat.cannon`（`trapMaterial`），
  `_buildDevices` 有官方模型时把它并入 `meshes.cannons`（1.4 × 0.98 格、0.74 高，prefab scale 0.01）；官方网格炮管朝 +x，
  放置时先转半圈再套 `DIR_TURNS`，落点仍由 `cannonTarget` 计算。
- 修复（无本地美术时的兜底）：3D `cannonData`（新增 `block` / `westFace`）改成石质底座 + 可旋转炮架 + 两根炮耳 + 架在炮架
  顶上、明显高过炮架的炮管 + 炮口套环与暗色炮口（0.97 × 0.82 × 0.55 格）；2D `tiles.js` 新增 `cannonParts`，`drawCannon` /
  `boxSpan` 用同一套三段比例，炮管不再悬空，朝上（离开镜头）时先画炮管、朝下时后画。
- 回归：`node --test test/render/board3d.test.js` 23/23（新增：官方网格存在时只画 `meshes.cannons`、+x 炮管经半圈与
  `DIR_TURNS` 落到 −y、scale 0.01 与镜像；无美术时 m10 兜底道具立在 row-13 隔墙顶、炮管伸向 −y）；`test/render/tiles.test.js`
  8/8（新增：四个朝向的底座 / 炮架 / 炮管层高、炮管长 0.53 格、炮口环比炮管宽、绘制先后）；`test/render/board3d-scene.test.js`
  62/62、`test/resources/manifest.test.js` 28/28、`test/setup-local-freshness.test.js` 13/13；`tsc --checkJs` 与 eslint 通过。
  另外用软件光栅器把官方模型按游戏镜头放进 m10 官方场景里核对过位置与朝向。

### 内容（第三期出怪：怪组越限与前期占位怪，2026-12-02）

- 现象：第三期（规程）部分回合抽中的怪组战力超过关卡原始波次的预算，前期还会出现萨卡兹枯朽前锋、灵幛（15000 血）、
  孽罪奇美拉（20000 血）等模板占位怪，看起来像别的怪组混进来。
- 修复：抽怪时把关卡模板每个占位动作自身的战力预算与抽中怪组每一条替换怪的官方战力评分（P/f，如 73750、44500）
  逐条比较；任何一条单只怪超出该动作预算时，在同一类型、同一半场按权重改抽逐条都放得下的怪组；没有可放下的组则取
  单只怪战力评分最低、其次总战力最低的一组（73750 的单只怪不会再被塞进 27150 的特训动作）。改抽以整个特训条目为
  单位，普通 / 精英 / 特训三只始终来自同一条目（如注能魂灵法骸 → 魂灵涡流 + 聚焦魂灵残迹），不会出现魂灵涡流配
  灵幛 / 奇美拉这种跨组拼接；占位怪不再作为敌人出现；备战预览与实际战斗读取同一份改抽结果。
- 回归：`node --test test/content/third-waves.test.js` 13/13（占位怪不出场、逐条动作不超预算或取单只分数最低、
  13 回合隐藏分表逐类不超表、魂灵涡流与聚焦魂灵残迹 / 注能魂灵法骸同组、实局不跨组拼怪、超预算动作被丢弃而非出怪）。
  25 个第三期模式（标准 / 险境 / 绝境 / 终极、单人规程 1–20、极速）80 种子 × 13 回合扫描：普通 / 精锐 / 特殊 / 飞行各类 **0 次超表**，空波 0，单只 ≥60000 的怪 0 次，最高
  51150（萨卡兹子裔集恨者，所在动作 54300 内）；修复前单只 73750、单类最高超表 1.52 倍。`npm run golden` 全场景
  一致；`npx eslint server/match/waves.js test/content/third-waves.test.js`、typecheck 通过。

### 界面（卫戍协议终端：顶栏按官方整窗截图重校，2026-11-28）

- 现象：用户给了官方客户端整窗截图（1922 × 1112，含标题栏 → 游戏区 1922 × 1081）。按同一分辨率逐元素量，
  顶栏与官方对不上：查看按钮画成 123 × 68（导出精灵是 82 × 45 原生像素）、休息胶囊 236 × 68（官方 204 × 53）、
  「休息一下」写成白色（官方是薄荷色，字墨实测 (65, 187, 158)）、回合数字牌 .525 × .27rem（官方 47 × 21 px）、
  LP 组 .32rem（官方约 .24rem），且按钮比官方高 9 px、胶囊比官方低 13 px。
- 修复：初始主题 `official-pages.css` 按官方像素重设——查看按钮 0.82 × 0.45rem 且 `top: 0`；胶囊 2.04 × .53rem、
  padding .17/.24rem，文字改薄荷 `#4bb59b`；回合牌 .47 × .21rem / 字号 .17rem；LP 组 .24rem、图标 .24rem；
  中间组整体上移 .09rem、胶囊再上移 .04rem。胶囊左右 859..1062、宽 204 与官方逐像素对齐。
- 修复（第二条，按用户标示的参考）：官方那条顶栏是**一整条连续底板**——细亮线从左侧端盖贯穿到右侧，胶囊在中段
  把它盖住；此前是左右两块各自带边框的板子，中段被切成两截。现在把填充与两条亮线画在 `.gtop__band` 上，两半只保留
  外侧端盖（`::before`）与 `frame_deco_box` 的内部刻度（`::after`），`.gtop__cap` 不再自绘填充。
- 修复（第三条，细节对齐）：底板亮线改回左右两半（相距 45 px；此前画在 62 px 高的整条 band 上，线距比官方宽一半）；
  胶囊外圈重新启用官方 `frame_mid_normal` 九宫格板——官方那条线是**贴着胶囊斜切角绕过去**再接到底板直边，
  此前是直线在胶囊两侧断开留缝；这块板必须撑满容器宽度（216 px 时两侧各留 13.5 px 空隙），斜切端才正好落在
  两半横线的端点上；装饰字 `frame_deco_txt*` 放大 1.5 倍并提亮 1.6 档、上移 .04rem（官方字高 15 px，我们 8 px）；
  LP 数值 .24rem、图标 .25rem；「回合」标签 .18rem；band 高度钉死 .45rem，让胶囊上下探出底板（与官方一致）。
- 回归：`node tools/check-initial-theme-browser.mjs` → `INITIAL THEME CHECK PASSED`；`test/ui-themes.test.js` +
  `test/docs-consistency.test.js` 29/29 通过；1922 × 1081 下官方截图与本实现的顶栏叠图核对（一条连续底板、
  回合牌、胶囊、LP、两枚查看按钮的位置与宽度一致）。仍存差异：底板端盖的斜切形状、辉光强度、LP 塔图标大小，
  属逐像素微调。

### 界面（卫戍协议终端：两个查看按钮改用主题包自己的官方整图，2026-11-28）

- 现象：顶栏两枚 🔍 按钮此前是「共享包 `bg_check_btn` 的 81 × 44 括号框 + 游戏素材包 35 × 29 / 61 × 29 小图标」拼出来的；
  官方那两枚是**整张**按钮图（`btn_check_player_normal` 薄荷 🔍、`btn_check_enemy` 琥珀 🔍▶▶，均 82 × 45，括号已画在图里），
  两者尺寸与构图都不同；而 `bg_check_btn` 在官方导出里根本没有同名文件，属于 12 张「缺图」之一。
- 修复：初始主题的 `official-pages.css` 让 `.gtop__frame` 直接铺官方那两张整图，按钮自身尺寸取 1.23rem × .675rem
  （= 82 × 45 设计单位），normal / unfold / back 三种状态统一，内部小图标不再叠加；导出没有灰版按钮，
  休整期不可用的「敌方情报」改用整体压暗表现。`bg_check_btn` 在这个 profile 里彻底消失。
- 回归：`node tools/check-initial-theme-browser.mjs` → `INITIAL THEME CHECK PASSED`（局内 0 处共享包请求，
  `/theme-library/` 无失败请求）；1922 × 1112 与 1600 × 900 两种视口截图对比官方整窗截图，薄荷 / 琥珀两枚按钮的
  括号、图标、圆角与尺寸一致。

### 界面（同盟房间：大房间名片尺寸与设置面板被遮挡，2026-11-21）

- 现象：10 / 16 / 20 人同盟房间的席位名片按**席位数**均分宽度（`alliance-opening.css` 的
  `--w: min(16.5vw, calc((100vw - 17vw) / var(--n)))`），20 人房在 1600 px 宽时每张只有 66 px，像一排细长条；
  8 人房是 166 px。
- 修复：把分母封顶在 8 席 —— `calc((100vw - 17vw) / min(var(--n, 4), 8))`。10 / 16 / 20 人房于是使用与 8 人房
  完全相同的名片尺寸（实测 8 / 10 / 16 / 20 席均为 166×542），超出一屏的部分由既有的横向滑动承载。
- 现象：⚙「同盟设置」开着时再点某个 AI 席位的「自动选择」，会打开「指定 AI 策略」弹窗，而设置面板不会关闭；
  策略弹窗是顶层 dialog，于是压在设置面板上面。
- 修复：两者互斥（`screens/room.js`）——点 AI 策略先关设置面板，点 ⚙ 也先关策略弹窗。
  实测：设置打开 → 点 AI 策略 → 面板关闭、弹窗打开；反向路径同样不会并存。
- 回归：`test/ui/seat-art.test.js` 8/8；ESLint 0 错；typecheck 0 错。浏览器注入验证：四个席位数的名片尺寸逐一相等，
  且两处弹层不再共存。
- 现象：空席位上的「添加 AI 队友」按钮绝对定位在卡片底部（`bottom: .08rem`，相对卡片、不是相对名片框）；
  同盟房间里名片框（`.rseat__plate`）比卡片宽 32 px、高 80 px 且上移 20 px，于是按钮跨在框的下边缘，看起来没装在框里。
- 修复：按钮改为名片框的子元素（`rseat__plate--empty` 内），框用 `align-items / justify-content: center` 双向居中，
  按钮 `pointer-events: auto` 取回自己的点击，框本身继续 `pointer-events: none`（于是也不再需要当初为「框盖住按钮」
  加的 z-index）。任何主题下都自动在框内居中：实测按钮 167×46 完全落在 198×80 的框内、中心重合，点击仍触发 `room.addBot`。
### 界面（主题资源自检每次进游戏重跑，2026-11-21）

- 现象：使用非默认主题（「全能的」可露希尔 / closure）时，每次进入游戏都要把 profile 的 2178 个主题素材逐个 `cache.match` 校验一遍，
  加载页上显示「正在检查已有资源 N/2178」，而且这段挡在首屏渲染和进入动画前面。Chromium 实测批量 match 约 0.3 s；
  改成 `cache.keys()` 一次性列举反而要 0.46 s，所以瓶颈是"遍历"本身，不是单次查询。
- 修复（不重复遍历）：`public/js/uiThemePreload.js` 把一次完整校验的结果记进缓存本身（`/__sp-theme-verified__/<profile>`，值是
  manifest 版本 + 文件数 + 总字节 + 各分包 sha256 的折叠哈希）。下次进入只要记录与当前包相符，就只抽查 16 个分散条目再返回；
  记录缺失、与当前包不符或抽查落空时仍走完整校验。记录只在整趟校验确实找齐全部文件时写入，下载失败或中途取消不会留下"已校验"。
- 修复（不再挡动画）：`uiThemes.js` 的 `startUITheme()` 不再 `await` 整包校验，改为暴露 `startPackWalk()`；`main.js` 在进入动画
  一开始时调用它，校验与 71 MB 素材下载于是在动画播放期间后台进行（动画被跳过时用 3 s 定时兜底）。这趟校验本来只是缓存优化——
  同一批文件服务器也能直接给——不需要挡在首屏前面；主题样式、closure 模块和弹窗/立绘预加载照旧等待，所以不会出现主题闪变。
  它也不再往加载页写进度文字（那行只会闪在一个正在消失的屏幕上）；主题选择器仍显示自己的进度并等待它。
- 顺带修复：`uiThemes.js` 禁用 `battle-reference.css` / `game.css` 的循环对每个 `link[rel="stylesheet"]` 调 `new URL(link.href)`，
  而 `index.html` 的 web 字体样式表在 `webFonts.js` 激活前只有 `data-href`、没有 `href`——空串会抛「Invalid URL」，把整个
  `startUITheme()` 打成 reject（`ui.ready` 不再置真，主题下那两张样式表也不会被禁用）。现在跳过没有 href 的链接，并用
  `document.baseURI` 解析相对地址。
- 回归：`test/ui-themes.test.js` 新增 1 例（200 个文件的包，第二次进入只做抽样且记录写回缓存），原有 4 例全绿。
  索引已热时单次 `prepare` 580 ms → 5–7 ms。**按 `npm start` 实际服务的构建产物（`public/build`）实测**（此前探针误用源码模式，
  因此没复现出玩家的现象）：动画先出——cold 动画 0.9 s 出现、校验 0.71 s 起在后台跑、3.5 s 完成；warm 0.5–0.7 s 出动画，
  且加载页上不再出现任何检查文字。校验跑完后缓存仍是 2178/2178 且记录在，主题 `closure` 正确应用，零 pageerror、
  零 `[theme] failed to start`。源码模式下的对照（是否把校验挡在动画前）为 warm 794 → 597 ms、cold 3155 → 1352 ms。

### 界面（全屏提示每次进游戏都弹，2026-11-21）

- 现象：`public/js/ui/device.js` 的 `FullscreenPrompt` 不保存答复（原注释就写着 "No saved dismissal"），所以每次页面加载——
  也就是每次进游戏——都会在标题界面上弹一次「全屏游玩」，正好盖在进入动画前面。
- 修复：把答复记进偏好 `sp.pref.fullscreenPrompt`（`store.js` 的 `loadPref` / `savePref`）。点「暂不全屏」、成功进入全屏、
  或按 Esc 关掉都算答复，之后再进游戏不再询问。想让它再问一次：`localStorage.removeItem('sp.pref.fullscreenPrompt')` 或清站点数据。
  游戏内/标题栏的全屏按钮（`FullscreenButton`）不变，随时可以切换，所以"不再提示"不会让人失去入口。
- 测试：`test/ui/devices.test.js` 33/33 通过。因为同一个浏览器配置里现在只弹一次，5 处「等待全屏弹窗」的 e2e/检查脚本
  （`test/ui/announcement.e2e.test.js`、`test/ui/i18n.e2e.test.js`、`test/ui/modal.e2e.test.js`、
  `test/ui/nickname-policy.e2e.test.js`、`tools/check-lobby-themes-browser.mjs`）改为"在则关闭、不在则跳过"。
- 实测（构建产物、Edge）：全新配置首访弹一次并写入偏好；同一配置下刷新、以及新开标签页都不再出现，进入动画不再被打断。
- 手机 / 平板（触屏、无鼠标的 `touchOnly()`）：不再弹这个窗口，改成**第一次触摸就进全屏**
  （`installTouchFullscreen`，装在 `installDeviceSupport` 里）。浏览器只在用户手势里允许全屏，而这个手势正好是进入动画的
  「点击进入」或竖屏旋转提示的「点击进入横屏」——后者本来就会调 `fullscreen.enter`，Android Chrome 顺带锁横屏，
  所以「点横屏」现在等于「全屏 + 横屏」。同一次点击里的多个处理器不会各发一次请求：
`fullscreen.enter()` 现在合并并发的全屏请求（在飞的那次由后来者共享），旋转提示按钮 + 首次手势监听于是只发一次。
  成功后就不再打扰——玩家自己退出全屏不会被下一次点击拽回去，界面上的全屏按钮随时可以再进；只有**被拒绝**时才在后续点击里再试，
  最多 3 次，之后彻底放弃，免得对着永远不允许的浏览器反复请求。
  iPhone Safari 没有元素全屏、`standalone` 安装或已经全屏时都不接管。
- 手机竖屏仍然不放进场动画（16:9 的片子会变成一条），旋转到横屏后也不会补播——这是维护者定下的行为，本轮不变。

### 内容（第三期海沫：精锐继承售出价格，2026-11-19）

- 现象：海沫「<休整期结束时>自身售出价格+1（自身售出价格至多为4）」攒到 4 后合成精锐，精锐的售价回到目录价 1；
  维护者的规则：「精锐之后是按最高售价的那个干员×2」。
- 修复：精英化（`_mergeChess`）新增 `_inheritSellPrice`：特质在管售价的干员（`SERVER_SELF_SELL_PRICE_DELTA` /
  `SERVER_SELF_SELL_PRICE_FIXED`）合成时，精锐的固定售价 = 合成时售价最高的副本 ×2（海沫 4/4 → 8；三张各 1 → 2）；没有
  这类特质的干员合成后仍按目录价。`SERVER_SELF_SELL_PRICE_DELTA` 的「至多为N」改为限制**价格**而不是加成，精锐从继承价
  继续 +2 并在 8 停住。售价的读取（详情/棋子视图、实际出售所得、`ctx.sellPrice`）统一到 `PlayerState.sellPriceOf`；
  `server/match/audit.js` 的出售检查同步改读它。
- 回归：`test/content/third-garrisons.test.js` 新增 3 例（4/4 合成 8 且封顶、三张未成长合成 2 再 +2 到 8、普通干员
  仍按目录价），原有 19 例全绿。

### 测试与文档（既有失败清理，2026-11-18）

- `test/docs-consistency.test.js`：`docs/DATA.md` 的 waves / tokens / stages 表格在之前的编辑里被截断，补回缺失尾部；并把
  0.1.x–0.3.x 的历史条目补回 `CHANGELOG.md`（重复的发布小节已去重）。24/24 通过。
- `test/account-data.test.js`：账户数据存储新增 `flush()`（等待写回队列落盘），测试清理临时目录前先 drain，修掉
  「测试结束后异步写 `account-data.json.tmp` → ENOENT 未处理拒绝」的偶发失败；13/13 连续通过。
- `test/assets.test.js` / `test/assets-diy.test.js`：校验 manifest 路径时先剥掉 CDN 的 `?v=` 缓存参数（与
  `tools/setup.mjs checkAssets` 的既有做法一致）；`test/version-assets.test.js` 的版本数改为 5（含第三期 V3_1）。
- `npm run golden`：`golden:update` 后 9 个场景（见上）全部通过。

### 战斗（原地【移动】丢失占位记录，2026-11-18）

- 现象：`BattleTiles.relocate()` 在「原地【移动】」（目标格就是自己脚下）时先把 `_occ` 里自己的记录清空，又因为
  `occ === unit` 为真而不再写回，活着的干员于是不在占位表里；陈（赤刃明霄陈）S2 的贴身斩、德米特里 S3、
  Phantom2 T2 的原地移动用例都撞上 `invariant: occupancy map out of sync`。
- 修复：只在换格时清旧占位，并在 `occ === unit` 时写回自己的记录（`server/sim/battle/tiles.js`）。
  回归 `test/content/op_chen3.test.js`、`op_demetr.test.js`、`op_phatm2.test.js` 全绿。
- golden：`npm run golden:update` 更新了 9 个场景（`coop4-ABYSS-7`、`diy-136…143`）——原因包括三期数据修复
  （天赋 / 攻击分类）、36 名干员 kit 以及本期的自选干员与地图数据；`npm run golden` 已通过。

### 数据（第三期干员：天赋 / 攻击分类 / 36 名干员 kit，2026-11-17）

- 现象：第三期（V3_1）数据有三处系统性缺口。① 导入只给精锐棋子填了天赋：141 名可见普通棋子中 112 人 `talents` 为空，
  而他们的天赋从精英 1 就解锁（二期普通棋子 112/112 都有）。② 35 名法伤干员的 `dmgType` 仍是导入占位 `phys`
  （术战者 / 核心术师 / 本源术师 / 凝滞师 / 散射手 / 阵法术师…），`projectile` 全缺，阵法术师的 `attackKind` 写成
  `ranged`，于是普通形态在战斗里打物理、该停手的时候还在攻击。③ 36 名商店干员没有手写 kit（走通用 kit），
  另有 16 名（含地灵、瑰盐、妮芙）因三期默认技能索引与二期不同，kit 只写在 `skill` 的默认技落到通用近似。
- 修复：
  - 新增 `tools/repair-third-talents.mjs`：按棋子练度用官方角色表重建天赋，补齐 100 条普通棋子（其余 12 条的天赋在
    精英 2 才解锁，普通形态本就没有），数据快照重新冻结（`verify` 逐字节通过）。
  - 新增 `tools/repair-third-attack-types.mjs`：从官方角色表重建 `dmgType` / `attackKind` / `projectile` / `canHitFly`
    （70 处 `dmgType`、18 处 `attackKind`、208 处 `projectile`；二期数据 0 处不一致，作为基准）。
  - 36 名商店干员各新增 `server/sim/content/kits/ops/ver-<codename>.js`（进入 `VERSION_KIT_FILES`，按 charId 解析，
    不进自选池），S1/S2 与天赋按 PRTS + 客户端表实现；配套 `test/content/kits_third_<a–f>.test.js`。
  - 16 名默认技能索引不同（莎草、水月、灵知、卡涅利安、华法琳、塞雷娅、夕、归溟幽灵鲨、凛御银灰、引星棘刺、山、
    玛恩纳、妮芙、维娜、迷迭香、地灵）：`kits/index.js DEFAULT_SKILL_ALIASES` + `selectSkillSpec` / `skillSpecSource`
    把 kit 的默认技按 id 认领；妮芙补 S1/S3、地灵补 S2、瑰盐补 S1。
- 结果：第三期 141 名可见棋子全部有手写 kit（`PENDING_KIT_CHARS` 清空），`kit-coverage` 三期 141/141；
  `test/content/third-talents.test.js`、`third-attack-types.test.js`、`kits_third_defaults.test.js`、`third-kits.test.js` 回归；
  二期数据与 golden 场景不受影响（本次已跑 `npm run golden:update`，移动的 9 个场景见上一条）；三期
  `test/content/kits_third_*.test.js` 与 `third-*.test.js` 共 280+ 条断言通过（每名干员都有真实战斗断言）。

### 数据（第三期阿米娅改为医疗模板，2026-11-17）

- 现象：第三期 `chess_char_5_26_a/b`（阿米娅）先后被按术师 / 近卫模板录入，与游戏不符。客户端 `charShopChessDatas`
  的该格是 `charId char_002_amiya` + **`tmplId char_1037_amiya3`（医疗阿米娅）** + `defaultUniEquipId uniequip_002_amiya3`；
  游戏按模板显示与战斗，所以这一格是医疗阿米娅（咒愈师）。
- 修复：`tools/repair-third-modules.mjs` 的特例由近卫模板改为医疗模板（模板源新增 `tools/versions/third-medic-amiya.json`，
  取自官方 `char_patch_table` 的 `char_1037_amiya3`）：职业 MEDIC / 分支 `incantationmedic`（咒愈师）/ 远程 / 3-3 攻击范围 /
  技能 `skchr_amiya3_1` 哀恸共情、`skchr_amiya3_2` 慈悲愿景 / 模组 `uniequip_002_amiya3`（INC-X）/ 天赋诚挚期许；
  普通与精锐、补位、技能图标与形象同步。`PENDING_KIT_CHARS` 由近卫改为医疗（通用套件），第三期快照重新冻结
  （`node tools/versions/snapshot.mjs save act3autochess@V3_1`，`verify` 通过）。
- 形象与特效：`tools/repair-third-loadout-assets.mjs` 改为登记医疗形象（头像 / 立绘（仅有 E2 一套）/ Spine 前后 / 技能图标
  `skchr_amiya3_1`、`skchr_amiya3_2` / 分支图标 `sub_incantationmedic_icon` / 模块类型图标 INC-X）；官方特效用
  `extract.py --only fx --fx-add-only` 从本机客户端补 1 个单位、1 个皮肤挂点、15 个 prefab、2 个弹道、2 个技能。
- 回归：`test/ui/loadout.test.js` 的第三期阿米娅用例改为医疗断言（23/23）；`test/data.test.js`、
  `test/versions-keying.test.js`、`test/data-versions.test.js`（快照逐字节重建）、`test/content/third-garrisons.test.js` 通过；
  `npm run lint` 0 error。运行时复核（真实 sim）：普通攻击 11/11、8/8 播官方特效，两个技能均接管并播放
  `amiya3_skill_01_*` / `amiya3_skill_02_*`，无异常。
  说明：`npm run golden` 在本仓库**改动前**即有 12 个场景不一致（`coop4-ABYSS-7`、`diy-064/065/075/136–143`，
  与第三期数据无关），本次没有更新 golden；`test/docs-consistency.test.js` 的 7 个失败同为既有文档漂移（缺旧 CHANGELOG 段落），
  与本次改动无关。

### 客户端（开屏与首屏加载优化，2026-11-16）

- 现象：手机 4G 下从打开网页到出现标题/大厅要 8–10 秒（按 2 Mbps、4× CPU 的模拟记录为 **9.8 s**，首屏 3.3 s）。
  排查发现三个串行阻塞：① 界面主题（110 KB 清单 + 178 KB 主题美术包 + 约 20 KB 主题 CSS）在第一次渲染前 `await`；
  ② Google Fonts 的 CJK/显示字体（CSS 124 KB + woff2）在首屏前加载，等待上限 1.2 s 且与主 JS 抢带宽；
  ③ PIXI / pixi-spine（约 800 KB 脚本）在解析阶段就 `prefetch`，和首屏资源抢带宽。
- 修复：默认（web）主题的加载与第一次渲染并行，只有已保存非默认主题的玩家仍等待主题（样式决定整个界面）；
  字体样式表改为页面 `load` 后在空闲时再取，首屏先用本地回退字体（`font-display: swap` 自动替换）；
  PIXI 库改为进入房间时（`warmGameData`）预热，不再占开屏带宽。
- 界面/主题美术接入已有的 WebP 协商：`npm run optimize:images` 默认覆盖 `ui`、`ui-share-20261112` 与各类图标目录
  （新增 4403 份副本，305.8 MB → 62.0 MB，80%），`server/http/files.js` 同时对 `/build/assets/` 下的构建副本协商；
  标题背景 299 KB → 6 KB、大厅两张背景 964 KB → 79 KB / 443 KB → 62 KB。
- 结果（同一 2 Mbps、4× CPU、914×411@3.5× 模拟）：出现界面 **9.8 s → 4.5 s**，首屏 **3.3 s → 2.0 s**；
  字体与主题不再影响开屏时间（有无 Google Fonts 均为 4.5 s）。回归 `test/resources/precompressed.test.js`
  新增 `/build/assets/` 用例；`test/ui/graphics-quality.test.js` 与 web 字体/主题行为不变，浏览器实测 web / closure 主题均正常。

### 客户端（画面质量新增「原生」档，2026-11-16）

- 现象：手机浏览器里敌方模型（以及整幅战场）发虚。战场画布按 `min(devicePixelRatio, 上限)` 渲染，
  `QUALITY_RES.high = 2`，而手机屏幕的像素比通常是 2.6–3.5（用户诊断：914×411 @3.5×，Adreno 740），
  于是画布只画到 2 倍、浏览器再放大 1.75 倍显示；手机 DPR≥1.5 时还会关掉 MSAA。敌方模型细节多、颜色深，最明显。
- 设置「画面质量」新增第 4 档 **原生**：按屏幕真实像素比渲染战场画布（`QUALITY_RES.native = Infinity`），
  手机模型清晰度约翻倍；默认仍是「高」，老玩家行为不变。3D 棋盘的分辨率上限单独保留（`BOARD_RES` 原生 = 2，
  PBR 填充才是开销；其贴图有 mipmap，放大不明显）。`highQuality()` 让原生沿用「高」的全部表现（裁切遮罩、
  MSAA 规则、impostor 节奏）。
- 回归 `test/ui/graphics-quality.test.js`（原生是合法档位、默认仍为高、`QUALITY_RES`/`BOARD_RES` 数值、
  `highQuality`）；浏览器实测 914×411 @3.5× 下「高」画布 1828×822、「原生」3199×1439（=原生），
  敌方模型区域高频细节约 +2 倍。

### 数据（第三期敌人图标 / 战斗模型补登，2026-11-16）

- 现象：第三期有 5 个敌人的图标 / 战斗模型文件就在 `public/assets` 里，但 `data/assets.json` 没有条目（这些敌人只存在于三期
  版本数据，不经过素材管线所读的研究表），战斗里只能兜底成图标或空模型。
- 新增 `tools/repair-third-enemy-assets.mjs`：用素材管线自己的 Spine 读取器解析磁盘模型，按生成器相同结构补登
  `enemy_10196_ubba_2` / `enemy_1424_lrboom` / `enemy_1435_dsflys` 的图标 + 战斗 Spine，以及只有图标的
  `enemy_9027_acfnca` / `enemy_9028_acfncb`；重算 `stats.enemies` / `enemiesWithSpine` / `spineModels`，只增不改、`--check` 只报告。
- 回归 `test/content/third-enemy-assets.test.js`：每个三期敌人都有显示条目，磁盘模型通过 pixi-spine 读取，工具无待补项。

### 客户端（干员头像 / 立绘加载优化，2026-11-16）

- 现象：干员调配 / 商店 / 结算页一次画出几百张干员图片，打开慢、滚动时图片陆续蹦出来。头像 180×180 平均 58 KB，
  半身像 180×360 平均 122 KB（整套约 94 MB），每张都是整份 PNG；`<img>` 又用未版本化地址（`/assets/...`，1 天缓存），
  隔天再开会逐张重新校验。
- 新增 `npm run optimize:images`：在每张 PNG 旁写 `<file>.png.webp`（质量 82、保留透明）。首选
  `tools/optimize-images.py`（Pillow，和本地提取同一个可选依赖，包装脚本会找 `.venv-extract` / `py -3` / `python` /
  `python3`）；没有 Pillow 时改用本机 Chrome/Edge（`tools/optimize-images-browser.mjs`，临时回环服务器 +
  OffscreenCanvas 编码，不需要 Python）。本机对 1607 张干员图实测 139.7 MB → 25.7 MB（82%）：阿米娅头像 37 KB → 11 KB、
  立绘 124 KB → 26 KB。`--check` 只统计，`--all` 覆盖全部 PNG，`--prune` 清理孤立副本。
- `server/http/files.js`：请求 `Accept` 含 `image/webp` 时，同一 URL 直接发 WebP 副本（`Vary: Accept`、独立 ETag、
  缓存策略不变，`/_v/<tag>/` 仍 immutable）；副本缺失 / 比 PNG 旧 / 并不更小的仍发 PNG，Range 一律从 PNG 取。
  资产清单、CDN 地址和客户端 URL 都不用改，删掉 `.webp` 即回退。
- `Img`（`public/js/ui/gameComponents.js`）改为请求 `/_v/<artTag>/` 的 immutable 地址（配了 CDN 时是逐文件哈希），
  加 `decoding="async"`；版本化地址失败（文件在启动后被改过会 503）时自动回退普通地址。
- 回归：`test/resources/precompressed.test.js` 新增 WebP 用例（协商、Vary、ETag、304、Range、过期副本、无收益副本）；
  `node --test test/resources/precompressed.test.js` 通过；实际服务上 `Accept: image/webp` 返回 `image/webp` + `Vary: Accept`。

### 数据（第三期冻结构建与版本保存机制，2026-11-15）

- 第三期没有可重放的镜像构建（Kengxxiao gamedata 无 V3_1 `autoChessData`），数据来自本地客户端 FlatBuffers 解码与
  `干员数据/` + 多轮修补。新增 `tools/versions/act3autochess-v3_1.mjs` 构建档案：`build: { kind: 'frozen' }`、`pins: null`、
  `expect` 计数，并把它接入 `loadProfile` / `--version` 接口。
- 新增 `tools/versions/snapshot.mjs`：`save|verify|restore|build|list`。16 个构建产物逐字节保存在
  `tools/versions/snapshots/act3autochess-v3_1/`，`manifest.json` 记录 SHA-256、大小、保存日期及来源（客户端 activity_table、
  三期关卡 `.bin`、`干员数据/*.json`）哈希；`node tools/build-data.mjs --version act3autochess@V3_1 [--offline]` 校验后
  逐字节重建，`test/data-versions.test.js` 的离线重建用例因此覆盖第三期。
- 第三期数据目录回到「15 张玩法表 + tuning.json」的契约：`stages.season3.json` / `levels.season3.json` 移入
  `tools/versions/act3autochess-v3_1/`，`tools/build-third-maps.mjs` 改读新位置；`act3autochess_m01` 的 `modes` 只保留本期
  实际提供的模式（客户端 `stageDatasDict` 里的 `mode_training_2` 没有对应模式行），生成器加了同样的过滤。
- 新增 `tools/check-version-references.mjs` 与 `tools/versions/act3autochess-v3_1/reference-gaps.json`（257 条已知引用缺口，
  主要是替补形态未补齐）；`shared/plugins/validate.js` 不再假定 `chess.tokens` 一定存在（三期 226 条没有召唤物）。
- 回归：`test/data-versions.test.js` 的第三期档案/计数/引用/重建用例；`test/content/third-waves.test.js` 增加「出怪字段与
  第二期一致（time/key/count/interval/routeIndex/slot）」断言。

### 数据（第三期波次动作重解：战斗不出怪，2026-11-15）

- 现象：第三期（规程）部分回合进入作战后一个敌人都没有。原因：早期导入用第二期关卡结构读取
  `level_act3autochess_*.bin`，`h02` / `h04` / `h06` / `07` 只留下动作列表的一部分（7/17、2/21、5/25、8/15），
  其余记录只写了 `preDelay`，部分 `count` / `routeIndex` 为空。`server/match/waves.js` 读取 `time`，并按行动类型
  过滤占位动作——飞行回合会丢弃全部地面动作，模板缺少飞行动作时整波为空；只有 `preDelay` 的动作则一律在 0 秒出场。
- 修复：新增 `tools/repair-third-wave-actions.mjs`，按官方关卡 FlatBuffers 重新解码（波次字段 14、片段 3、动作字段 2–6），
  重写 19 个普通、隐藏、训练、联防模板的 `spawns`（引擎 `time`）、`routes` / `extraRoutes`、`totalCount` / `slotCounts`
  与关卡选项（`maxPlayTime` / `dp` / `characterLimit` / `moveMultiplier`）。Boss / 隐秘核心模板（带 `tag`）仍由
  `tools/import-third-bosses.mjs` 生成；`data/versions/act3autochess-v3_1/waves.json` 由该工具重建，不手改。
- 回归：新增 `test/content/third-waves.test.js`（每个非 Boss 回合在飞行 / 地面抽取下都有敌人、模板使用 `time`、
  路线索引有效、12 个种子的全部模式无空回合）；修复前同一测试报
  `mode_single_1 seed 5 R9 (act3autochess_h02): the wave has no enemies`。`test/sim/third-fly-routes.test.js` 改为覆盖
  全部第三期模板；`check-third-content` / `check-third-modes` / `check-third-maps` / `check-third-bosses` 通过。
  第二期及更早版本的数据未改动。

### 数据（第三期干员攻击范围按精英阶段校正，2026-11-13）

- 第三期 `data/versions/act3autochess-v3_1/chess.json` 里有 32 条棋子的 `rangeId` 取成了「上一精英阶段」的范围（143 名在册干员命中 27 名，精锐 `_b` 另有 5 条：旅骨 / 引星棘刺 / 锡人 / 陨星 / W）。现在按 `character_table[charId].phases[status.phase].rangeId` → `range_table[rangeId].grids` 重算（`status.phase` 就是 `autoChessData` 的 `evolvePhase`），并用 PRTS 干员页「攻击范围」节逐人复核：143/143 与客户端一致，客户端 `character_table` 没有的「暴躁铁皮」按 PRTS 记 1-1。新增审计 `tools/audit-third-ranges.mjs`（286 条棋子记录 + 143 名干员 + 143 份 PRTS 对照，0 mismatch）；`tools/audit-third-operator-data.mjs`、`tools/check-third-content.mjs` 仍通过。逐人三阶段范围与校正清单见提供方数据目录的 `../干员数据/s3_ranges.json` 与 `../干员数据/S3-RANGES.md`。回归：`test/data.test.js`、`test/data-versions.test.js`、`test/content/third-garrisons.test.js`、`test/content/kits_acrbot.test.js`、`test/ui/facing.test.js`、`test/sim/third-fly-routes.test.js`、`test/persist-seasons.test.js` 在改动前后各跑一遍，失败集合完全一致（3 个既有失败：第三期没有 `tools/versions/` 构建 profile、HTTP 缓存头、第二期下半的差异清单），本次改动没有引入新失败。

### 版本（第二期下半回到大厅的「版本」，2026-11-12）

- 正式启动入口（`server/index.js` 的 `SITE_VERSIONS`）漏了 `act2autochess`：它没有自己的 `data/versions/` 目录（数据就是根目录的
  `data/*.json`），被当成「不在版本表里」，于是 `welcome.versions`、`/healthz` 和大厅「版本」里没有「卫戍协议：盟约 · 下半」，
  `room.create` 也回 `VERSION_UNKNOWN`。现在版本表等于 `shared/versions.js` 注册表的五个 id，默认仍是第三期上；第二期下半的房间、
  对局与重启恢复都走默认版本的路径（设计记录见 [docs/history/0.3.3.md](docs/history/0.3.3.md) §36.12）。
- README 的入口说明随之改写：正式入口固定用 `SITE_VERSIONS`，`SP_VERSIONS` 只对通用引擎和 `startServer()` 生效。
- 回归 `test/persist-seasons.test.js`（站点版本表 = 注册表、第二期下半的房间能开、默认第三期上、继承 `SP_VERSIONS` 时仍列出五个版本；
  另一季的检查点照旧被拒绝）。
- 大厅正中的大字标题和标题画面的大字都跟着所选版本走了：第三期上是「卫戍协议：规程」，第二期是「卫戍协议：盟约」，第一期是「卫戍协议：启程」（`versions.js` 的 `versionTitle` / `versionSeason` 取注册表版本名里「 · 上半 / 下半」之前的部分，换季不用另加表）。
- 大厅「版本」的每一行都标「预览」了（原来只有第二期下半不标）：版本表不再有一个不提「悬赏抽取、部分数值和六名敌人的攻击前摇
  仍是推算」的特例。第二期下半的数据本来就有官方译文，所以其他语言下只有它不说「该版本的游戏文本暂时只有中文」（2026-11-12 用户的
  决定，`public/js/ui/versionPicker.js`）。

### 大厅（个人模拟 / 联合模拟 开关记住上次的选择，2026-11-10）

- 大厅的「个人模拟 / 联合模拟」开关原本把选中的一边放在 `LobbyModes` 自己的 `useState('solo')` 里，换屏、结算回到大厅都会重置成个人模拟。
  现在选中的一边写进本机偏好 `sp.pref.lobby.simGroup`（`public/js/screens/lobbyModes.js` `lobbyGroupPreference`），`LobbyModes` 改由
  `LobbyScreen` 受控渲染（`group` / `onGroup`），返回大厅仍停在上次那一边；没点过开关的浏览器沿用模式卡片的记忆
  （`sp.pref.lobby.simulation`，上次开的 独立模拟 / 同盟模拟），第一次进大厅仍是个人模拟。
- 回归 `test/ui/lobby-modes.test.js`（新增：开关按 `group` 画、点击回报 `onGroup`、个人 / 联合下中右两键的状态；
  `lobbyGroupPreference` 的优先级：开关记忆 > 模式卡片记忆 > 个人模拟）。

### 存档（选人阶段 `[persist] save failed … could not be cloned` 修复，2026-11-04）

- 原因：对局在 lane 线程里时，存档走跨线程 `capture`，要过线程的结构化克隆；选人阶段的分组对象上挂着
  `g.timer`（`SuspendableScheduler` 的条目 `{ fn, … }`），`fn` 是 `Match.later()` 的回调函数，克隆直接抛
  `DataCloneError`。错误由 worker 以字符串回复，`Lane.settle` 再包成 `Error`，所以日志里的栈指向 `matchPool.js`、
  真正失败的是 `Persister.encodeRoom` 的 `capture`。
- 修法：`snapshot.js` 新增 `cloneableStage`，拍快照时把 `draft` / `sp` / `setupVote` 的 `timer` 置空（不改动活对象；
  恢复按 `turnDeadline` 重新挂表）；`matchWorker` 的 `capture` 回复被克隆拒绝时改用自己编码的 `snapshot()`；
  `encodeRoom` 对这条降级路径记 `versionStats.fallbacks` 并在 `/metrics.persist` 暴露；`checkpointMatches` 逐房隔离，
  一个房间失败不再让整轮存档作废。
- 回归 test/persist-worker.test.js（新增：选人定时器不进快照、`capture` 被拒时仍能存、单房失败不影响同轮其他房间）。

### 好友（邀请改为 WebSocket 推送，2026-10-29）

- 邀请不再靠轮询发现：`POST /api/friends/invite` 成功后，服务端立刻给**被邀请账号的所有在线连接**发一条
  `friends.invite { code, from: {id,name,tag} }`，客户端 `net.on('friends.invite')` 直接弹 toast + 弹窗——延迟从
  「最多 8 秒」变成「即时」，没有邀请时**零流量**（只在邀请发生那一刻发一帧，几十字节）。
- 轮询降级为兜底：大厅/房间 60 秒、其它界面 120 秒，只用于补收「推送时不在线 / 断线重连错过」的邀请；
  推送过的邀请记入去重集合，兜底轮询不会再弹一次。
- 回归 test/friends-http.test.js（新增：邀请后目标账号的 socket 收到 friends.invite，且 code/from 正确）。
### 好友（邀请延迟，2026-10-29）

- 轮询从固定 20 s 改成**自适应**：大厅 / 房间里 8 s（进入大厅或房间时立刻查一次），其他界面 30 s，战斗界面暂停，
  标签页在后台时跳过；遇到 429 自动退避（最长 60 s），避免触发账号接口的限流。
- 仍会同时弹 toast 与弹窗，tile 显示 `+N` 邀请角标。
### 好友（邀请只在大厅失效修复，2026-10-29）

- 原因：轮询器用 `store.match.public` 当「是否在对局中」的判据，而这个字段**结算后仍然留着**，所以只要打过一局，
  之后在大厅的邀请轮询就一直提前返回；标题页是全新加载、`match.public` 为空，才看起来「只有登录界面有」。
  现在改用路由 `selectRoute(store) === 'game'` 判断，只有战斗界面跳过。
- 新邀请除了弹窗还会**弹一条 toast**（任何界面都看得见，避免弹窗宿主因切屏失效）：
  「好友邀请：{name} 邀请你加入同盟 {code}」。
- 大厅「好友」tile 在没有好友但有待处理邀请时显示 `+N` 角标。
- 轮询结果同步进 store（`data.invites`），面板里的邀请列表随之更新，不用手动刷新。
### 好友（邀请弹窗，2026-10-29）

- 收到好友邀请现在会**主动弹窗**：`startFriends()` 在启动后每 20 秒轮询 `GET /api/friends/invites`（只读邀请，比整份列表轻），
  出现新邀请（按 `邀请者+密钥` 去重）就弹出「好友邀请：{名字} 邀请你加入同盟 CODE」+「加入 / 忽略」；
  对局中不弹（`match.public` 存在时跳过），页面隐藏时也不轮询。
- 「加入」直接 `room.join`；「忽略」调 `/api/friends/uninvite`；面板里原有的邀请列表保持不变。
- 回归 test/friends-http.test.js（新增：空列表、邀请后带邀请者卡片与密钥）。
### 好友（报错刷屏修复，2026-10-29）

- 好友操作失败时不再重复弹两条：`run()` 以前 `throw error`，冒到 onClick 里变成 unhandled rejection，被全局兜底再弹一次
  「发生意外错误：ALREADY_REQUESTED」。现在只弹一条，且 `ALREADY_REQUESTED` / `ALREADY_FRIENDS` 视为成功不弹。
- 刷新合流：`refreshFriends()` 同一时刻只有一个请求，且 3 秒内不重复拉取（hub tile + 面板 + 结算同时挂载时不再打爆
  账号接口的限流，`RATE_LIMITED` 消失）；需要强制刷新时用 `refreshFriends({ force: true })`。
- 修掉邀请行的取值错误：payload 里的邀请行**本身就是**投影后的好友卡（`{id,name,tag,avatar,code,at}`），没有 `from` 字段；
  以前写成 `row.from.id` / `row.from.name`，一渲染就抛 `Cannot read properties of undefined (reading 'id')`。现在统一用 `row.id`。
### 好友（邀请进房 + 二次确认，2026-10-29）

- 房间的「邀请好友」现在真的能邀请：按钮打开好友面板的邀请模式（把房间密钥带进去），好友行多一个「邀请」；
  邀请存到对方账号的 invites（每个邀请者只保留最新一条，10 分钟过期，最多 8 条），对方打开好友面板会看到
  「{name} 邀请你加入同盟 CODE」+「加入 / 忽略」。加入走 `room.join`，忽略删掉这条。
- 接口：`POST /api/friends/invite {id, code}`、`POST /api/friends/uninvite {id}`；code 校验不合法 400 `BAD_ROOM_CODE`，
  被拉黑 403。`GET /api/friends` 的返回多了 `invites`（带邀请者的好友卡）。
- 好友的「删除」「拉黑」改成二次确认：第一次点变成「确认删除 / 确认拉黑」，4 秒内再点才执行，超时自动取消。
- 回归 test/friends-http.test.js（新增：邀请出现在对方 invites、非法 code 400、忽略后清空、被拉黑 403）。
### 收尾（2026-10-29）

- 清掉删除功能后留下的死代码：title.js 的游客流程残留（authMode / editName / start / name / error / valid / foreignBlocked /
  currentName，以及随之无用的 TextField、toast 导入），lobby.js 的 lanNote（只被已删除的密钥加入对话框显示）与对应导入。
- docs/design/client.md：大厅左栏条目更新（密钥加入 → 好友，并写明 `/?room=CODE` 直接加入），新增「账号面板与好友」一节。
- 验证：accounts 15/15、friends 5/5、friends-http 3/3、announcement 12/12、announcement-schedule 6/6、invite-link 1/1；
  tsc 0 error；ci-shards 平衡 1.00。已知未修（与本轮无关，先前就存在）：test/docs-paths、test/docs-consistency 失败。
### 大厅（邀请链接直接加入，2026-10-29）

- 邀请链接 `/?room=CODE` 的行为确认并固定为**直接加入**，不再有任何弹框：main.js 在启动时 `parseRoomParam(location.search)`
  写进 `ui.pendingJoin`，玩家进入（开始）且 socket 在线后自动 `room.join`；标题页只显示「收到同盟邀请 CODE · 输入代号后将自动加入」。
- 「加入失败」仍走 toastError（房间不存在 / 已满 / 你已在其他同盟）；成功后自动清掉 URL 的 `room` 参数。
- 新增回归 test/ui/invite-link.test.js（大小写、去空格、长度与字符集边界）。
### 大厅（2026-10-29）

- 删掉大厅左栏的「密钥加入」入口（同盟模拟里已经有自己的密钥加入），其对话框一并移除；「房间列表」保留，仍然可以按列表找房。
  见 public/js/screens/lobby.js（hub 的 tile 列表）。
### 好友（在线状态 / 结算加好友，2026-10-29）

- 好友列表带 `online`：服务端从 registry 里「已连接且登录」的会话取账号 id 集合，好友行标注在线，hub tile 显示真实「N 在线」。
- `POST /api/friends/request` 也接受 `{ playerId }`（对局内 id）：服务端用 registry 把它映射成账号再加好友，
  结算界面的「加好友」按钮因此可用（客户端本来拿不到对方的账号 id）。未知 playerId 返回 404。
- 回归 test/friends-http.test.js（新增：连接中的好友标 online、未知 playerId 404、有效 playerId 发出申请）。
### 好友（QQ 号加好友，2026-10-29）

- `POST /api/friends/request` 现在也接受 `{ qq }`（数字，前后空格会被去掉）：服务端按 QQ 号精确命中唯一账号再加好友，
  未知 QQ 返回 404 `ACCOUNT_NOT_FOUND`。这样即使看不到对方账号 id（客户端本来就拿不到），也能加好友。
- 好友面板新增一行「通过 QQ 号加好友」输入框 + 添加按钮（回车也行），成功提示「好友申请已发送」。
- 回归 test/friends-http.test.js（新增：带空格的 QQ 命中正确账号、未知 QQ 404）。
### 好友（P3 · 界面）

- 替换了 public/js/ui/friends.js 的占位 shim（原样返回 null / 抛「本服未接入好友服务」），现在是真实现：
  大厅 hub 的「好友 · N 在线」tile、好友面板（搜索 + 好友 / 申请 / 黑名单 三个页签 + 我的编号与获赞数）、
  房间的「邀请好友」按钮（openFriends.unavailable 已置 false）、结算的「加好友」入口（仍需账号 id，见下）。
- 面板每行：头像 + 昵称#编号 + 操作（加好友 / 接受 / 拒绝 / 删除 / 拉黑 / 移出黑名单），动作后直接用服务端返回的最新列表刷新。
- 已知限制：结算界面只有 match playerId，服务端出于隐私不把对方的账号 id 下发给客户端，所以结算的「加好友」目前会提示
  「对方的账号信息不可见」；下一步给 /api/friends/request 增加 playerId 解析（服务端 registry 里从会话映射到账号）即可打通。
### 好友（P3 · HTTP 接口）

- 新增 server/http/friends.js，挂在 /api/friends/* 下（只认 cookie 里的账号，body 不带 owner）：
  `GET /api/friends`（好友 / 收到 / 发出 / 黑名单 / 获赞，每条都投影成好友卡：id、昵称、编号、头像、名片、名字外观）、
  `GET /api/friends/search?q=`（按名字 / 名字#编号 / QQ 搜，带 `relation`: self/friend/incoming/outgoing/blocked/none）、
  `POST /api/friends/{request,accept,decline,remove,block,unblock}`（body `{id}`，统一返回投影后的最新列表）。
- 服务端启动时在账号目录旁建 friends.json（可用 SP_FRIENDS_FILE 覆盖），随 createRequestHandler 注入。
- 客户端传输层 public/js/ui/friendApi.js：loadFriends / searchPlayers / friendAction（401 会抛 FriendApiError）。
- 回归 test/friends-http.test.js（未登录 401、空列表、搜索带关系、申请→收件、接受→互为好友、拉黑后对方申请 403）。
### 好友（P3 · 服务端存储）

- 新增 server/friends.js：按账号 id 存好友 / 申请 / 黑名单 / 获赞（默认 .state/server-<PORT>/friends.json，原子写入）。
  语义：好友是双向的；申请有方向（发送方 outgoing、接收方 incoming）；黑名单也是单向的（被拉黑者不能加好友，也不能进入对方开的房间）。
  提供 request / accept / decline / remove / block / unblock / like / blocks。
- 名片目录：「一起去狩猎喵！」分组改名为「**荒野追猎**」，该组第一款改名「追迹者」（其余 突击队 / 夜航 保留）。
- 回归 test/friends.test.js（申请→接受、重复/自我/已是好友拒绝、拒绝清空、拉黑解除好友并禁止再申请、移除好友双向、获赞累加）。
### 账号（登录态保持，2026-10-29）

- 登录后标题页显示「已登录账号 · 以此名字进入」+ 头像 + 昵称#编号 + 「切换账号」，下面是「开始」——直接进大厅，不再要求重新登录；
  登录态由服务端 30 天有效的 HttpOnly cookie 保持，刷新 / 重开浏览器都一样。只有「退出登录」或「切换账号」才会登出（登出后刷新回登录页）。
  见 public/js/screens/title.js（acct / switchAccount）、public/css/screens/title.css（.title-account）。
### 账号（P1 · 面板改版，2026-10-29）

- 「我的账号」按参考稿重排：顶部是一张**名片卡**（头像 + 昵称#编号 + QQ，背景用当前所选名片的色/图），下面两行按钮
  （更换名片 / 名字外观 / 修改昵称 / 修改密码 / 退出登录，窄屏自动两列），再下面是「干员配置与游戏设置自动保存到账号」说明、
  整行「统计数据」；昵称与密码的表单改为**点按钮才展开**，面板默认只有按钮，和参考稿一致。
- 按之前的要求**没有**「上传头像」（头像固定用 QQ 头像），黑名单管理留到 P3 好友/黑名单一起做。
### 账号（P2 · 名片 / 名字外观（数据与选择））

- 新增目录 shared/cosmetics.js：名片 5 款（默认 / ☆超新星☆ / 一起去狩猎喵！ ×3）、名字外观 4 款（默认 / 鎏金 / 薄荷 / 霜蓝），
  每条带 id、名称、分组、`art`（现在是 null，占位用 `tint` 渐变）——素材到位后只改这一处 `art` 字段即可。
- 账号记录新增 `namecardId` / `nameStyleId`，出现在 /api/account/* 的公开投影里（缺省即 default）；服务端按目录校验，
  未知 id 直接拒绝（UNKNOWN_NAMECARD / UNKNOWN_NAMESTYLE）。接口：POST /api/account/cosmetics（只传改动的字段）。
- 面板新增「更换名片」「名字外观」两个按钮，打开选择器：网格展示目录、当前项标「使用中」、保存后写账号；大厅账号 chip 现在会
  按所选名片显示背景、按名字外观显示文字颜色。占位图用 CSS 渐变，无需任何素材文件。
- 回归 test/accounts.test.js（新增：默认值、保存、只改一项保留另一项、未知 id 拒绝、目录未知 id 回退）。
### 账号（P1 · 面板）

- 「我的账号」面板新增**修改昵称**（输入框 + 保存，成功后提示新名字，`#编号` 由服务端保持/重领）与**修改密码**（当前密码 + 新密码，
  成功后清空输入并提示）；错误按服务端 code 给出人话（昵称不合法 / 编号用尽 / 新密码太短 / 当前密码不对 / 登录过期 / 操作过频）。
  见 public/js/ui/accounts.js（renameAccount / changeAccountPassword / AccountPanel）。
- **移除游客功能**：标题页不再有「暂不注册，以游客身份进入」，代号的游客入口与欢迎语一并删除；大厅账号 chip 只显示「账号」。
  现在进入游戏必须先登录 / 注册（服务端接口未变）。
### 账号（P1 · 服务端）

- 账号新增**修改昵称**：只改显示名，#编号 保持不变；新名字与编号撞车时自动领下一个空编号（改名不会因为看不见的编号冲突而失败）。
- 账号新增**修改密码**：必须提供当前密码，新密码 6–64 位；改完之后此前签发的会话全部作废，并给当前浏览器换发新 cookie。
- 接口：POST /api/account/rename（{name}）、POST /api/account/password（{current,next}），身份只认 cookie。见 server/accounts.js
  （rename / changePassword）、server/http/account.js；回归 test/accounts.test.js（改名保持编号、错密码拒绝、旧密码失效、旧会话作废）。

### 公告

- 游戏内公告改成**列表 + 正文**两栏：左边「历史公告」列出最近 **10** 条（标题 + 时间，最新在前，可滚动、选中高亮），右边显示选中那条的
  正文（独立滚动），底部是「下次不再显示 / 刷新 / 关闭」；默认选中最新一条。历史越长也不会把正文或按钮挤小。
  服务端 `read.history(10)` 只返回已发布的条目（停用的跳过），公开接口 `GET /api/announcement` 多返回一个 `history` 数组；
  客户端 `announcementClient.js historySnapshot` 过滤后最多 10 条。见 `server/announcement.js`、`server/http/routes.js`、
  `public/js/ui/announcement.js`、`public/css/components.css`；回归 `test/announcement-schedule.test.js`（新增 history 用例：
  上限 10、停用跳过、最新在前）。

### 公告后台

- 后台（/admin → 公告）新增**公告列表**：按发布时间倒序列出每一条公告及其状态（生效中 / 未开始 / 已结束 / 已停用），可逐条**编辑**、

## 0.1.1 — 2026-10-03

修复 0.1.0 发布后玩家反馈的问题（共 32 条，其中 4 条核实后不是问题）。同时处理了 GitHub 上的 issue #1、#4、#5、#8，合并了 PR #10、#12，采纳了 PR #2、#7、#14 指出的问题。规则对照官方数据和 PRTS 核对；少数查不到出处的细节按推断实现，详见 [docs/DESIGN.md](docs/DESIGN.md) §21。

### 战斗

- 阵法术师（卡涅利安、薄绿、蜜蜡、圣聆初雪）开技能后每次攻击同时打到攻击范围内所有敌人，轰击术师（阿罗玛、协律）打整条直线上的敌人；以前只打一个目标再溅射。
- 卡涅利安蓄力开一技能时按官方不攻击，只保留高防御、高法抗。
- 深巡、雷蛇的二技能，号角的二、三技能，灰毫的一、二技能改为攻击范围内有敌人时就释放，不用等受到攻击（反馈的人很多，这是有意与官方「重装干员受到伤害时释放技能」不同的调整；GitHub issue #4、PR #12）。深巡一技能和其他重装干员的手动技能照旧在受到伤害时释放。
- 野鬃二技能沿她的朝向推开敌人，不再把身后的敌人推向保护目标点。
- 琳琅诗怀雅三技能的金币从她身边向外推开，落在她前方 2–4 格内的敌人和她阻挡的敌人身上。
- 飞行敌人按官方是「静态刚体」：能被打到，但推拉不动（薄绿、锏、崖心、歌蕾蒂娅等）。
- 维娜·维多利亚三技能在她周围每个能放近战干员的空位召唤一只黄金盟誓，最多 8 只。
- 玛恩纳三技能可以攻击飞行敌人，击倒敌人后的特性加成按官方计算。
- 烛煌三技能改为攻击一个目标并对周围半径 1.7 溅射，命中时显示火焰爆炸。
- 信仰搅拌机：源石溶剂的扣血改为受到伤害，能触发三技能，和莫斯提马一起能自动叠拉特兰；带「老朋友」模组时三技能范围不再多 1 格。
- 信仰搅拌机二技能剩余弹药不足 30 发时按官方仍能抵挡致命伤害（用掉剩余弹药并结束技能）；身上有不死效果时不消耗弹药。
- 余二技能不再把石像形态（自缚）的守墓石像传送到身边。
- 溅射、技能圆形范围等范围伤害打不到没被阻挡的隐匿敌人，和官方一致。
- 溅射半径按官方：投掷手 0.9、链术师跳跃 1.7、格雷伊 1.0、迷迭香二技能 1.5。
- 多名阿罗玛共用「首次攻击」标记，同一个敌人只会被加成并浮空一次。
- 深水区不能部署干员和召唤物，突袭的再部署和自动选的战术点只落在岸上。
- 战术家的援军（伺夜的狼群、缪尔赛思的流形）只能放在召唤者的攻击范围内。
- 蒂比起飞后地面敌人不会再选她为目标，普通攻击、溅射、技能范围、燃烧区域和要选中目标的减益都打不到她；飞行敌人、写明「无视无法选择」的效果和地面敌人的光环照常生效。
- 卢西恩、锏不会再因为身边只有起飞的蒂比就放出打不到人的范围技能。
- 被击倒的干员留在倒下的那一格，也在那一格再部署；突袭的再部署、援军、召唤物和装置不会落到倒地干员的格子上。
- 倒在已消失的召唤物（如浊心斯卡蒂的海嗣）初始位置上的干员会回到自己的初始位置躺下，不再挡住召唤物回来。
- 围栏（官方「围墙」）里的干员挡不住地面敌人，被推、拉到围栏边的敌人也会继续前进。

### 敌人

- 深池逐火战士的「余烬」继续往前走，挡住就能打，5 次伤害（护卫 10 次）击倒，10 秒内没打掉才满血站起来。
- 转译基底·α 原始形态不掉血，受到第 4 次物理伤害、第 4 次法术伤害或被阻挡时变成寻仇者、特战术师或幽灵，并换上对应模型。
- 锏、扎罗、复仇者、杰斯顿、守墓石像的重生和第二形态动画补齐；敌人重生时清空减速、恐惧等状态（击倒它的那一下附带的状态也不会留下），技能冷却从头开始。
- 鸭爵策略：圆仔无法被阻挡、不攻击；鸭爵受伤后移动速度 +300%；最终攻势和隐秘核心里也会替换，漏过去扣 1 点目标生命值。
- 暴鸰停下投弹，炸弹飞到目标身上才爆炸，投完以两倍速度继续飞；投弹前被晕眩等会打断。
- 战场#04「活性源石」下路的敌人和官方一样斜着走；几处领袖战出口也改成官方的斜线。
- 码头水手溺水、弧光锋卫失衡、孽罪奇美拉光环、狂暴宿主组长的掉血改为受到伤害（数值按官方）。
- 高准度伦蒂尼姆城防自行炮按官方轰炸：攻击范围内生命上限最高的干员周围 9 格，每 0.5 秒一发，最多 10 发。

### 盟约与道具

- 拉普兰德：获得她之后本回合的首次刷新也会叠叙拉古层数，每名拉普兰德各自计算。
- 昆图斯的突变细胞不会用完消失：每场战斗后装备者换成高一阶的随机干员，突变细胞和其他装备退回整备区，可以再次配发。
- 突变细胞换来的新干员和官方一样进入整备区，原来的格子空出来、可放置角色加 1，需要自己重新部署（人机和 AI 托管会照常部署它）；凑齐同名干员时照常合成精锐（PR #2 指出）。
- 标准模拟按官方禁用奥术等盟约，卡片和盟约详情标明「本局禁用」。
- 变形同构体配转职装备时，盟约成员列表和干员卡片算上装备者（标「同构」）。
- 带奥术法阵时，场上炎佑造成伤害也会使目标失去特殊能力 5 秒；带源石溶剂时炎佑每秒受到 60 点伤害。
- 阿戈尔的吞噬按官方是物理流失，会被目标的防御力减少。
- 晋升或被效果移除时退回的装备也会自动合成。
- 坚固维式重锤的锁血改为每次部署一次，被击倒再部署或被 M3茧甲、埃芒加德复活后又能锁血；和 M3茧甲一起装备时总是先锁血、再复活。
- 娜仁图亚策略下萨尔贡干员借给周围干员的坚固维式重锤同样每次部署锁血一次，借用到期时正在进行的锁血会持续满 8 秒。
- 整备期装备效果依次结算时，前面的效果移走了装备，后面的装备不会被跳过或错算；结算中途新配发或被挪动的装备也不会多结算一次（PR #2 指出）。

### 对局与决策

- 悬赏决策按 22 局官方截图的结构出卡：第 3 回合是 10 套固定的「接下来两场作战」组合之一，第 9 回合是 6 组首领悬赏之一，第 11 回合从截图里见过的 7 组「下场战斗」悬赏中抽；每组里出 6 张不同的卡，多轮悬赏不再出现。
- 绝境 / 终极第 11 回合按官方比例出悬赏决策、机密商店或战术决策（22 局里 14 / 4 / 4），不再出道具补给。
- 机密商店和战术决策和官方一样可能出现两张相同的卡，各算一张，可以分别被选走。第 11 回合的机密商店按官方：2 件 VI 阶、至少 1 件 V 阶和 1 枚盟约之币；第 11 回合的战术决策只出增益卡。
- 隐秘核心的「伤害超过 X%」播报只算这一场领袖的伤害，上一回合的播报不会拖到下一回合。
- 播报按官方优先级排队，领袖伤害播报不会被升级调度中心等播报挤掉。
- 修复联防中隐德来希的心烛在超时时被算成漏怪、导致战斗结果被服务器拒绝的问题。
- 修复叠层特质很强的阵容（如六谢拉格冻结流）一场作战叠层较多时，战斗结果被服务器误判为异常、改由服务器重算的问题。

### 界面

- 凯瑟琳升级后的 3 件装备显示为装备卡（「定向投放」）；其他免费挑选也标出来源，后面还排着的会显示「之后还有 N 项」。
- 干员详情卡的攻击范围小图实时显示技能期间的范围；整备期棋盘上的范围提示、转向轮盘和详情卡显示同一个范围。
- 网页卡顿、切到后台或中途进场观战时，不会再漏掉敌人的变身，也不会在切回来后补播早已结束的变身动画。
- 灼热 / 炽焰源石虫：整合包附带官方模型；从源码运行且没有提取本机客户端素材时，显示染成橙色 / 红橙色的源石虫。
- 干员调配界面的背景（薄荷绿光晕和网格）恢复显示：一条样式规则把它压成了 0 像素高，界面其他部分位置不变（PR #14 指出）。
- 素材放在其他域名（CDN、对象存储）时，图片按跨域方式加载，地图和 3D 棋盘不再显示为空白（PR #10）。
- 变形同构体的详情卡列出天赋栏里的对应关系：每个盟约由哪些装备搭配，本局禁用的盟约会标出；装在干员身上时高亮正在生效的那一组，各盟约装备的详情也写明与变形同构体一同装备时携带者视为哪个盟约的成员。
- 调和让核心盟约人数 +1 时，盟约详情写明「含调和 +1」，成员列表上方列出带来这 1 人的调和干员（如缪尔赛思）；查看队友的盟约时也一样。
- 选择策略时，围绕本局禁用盟约的策略（标准模拟下的潘格尼尼、克莱门莎、玛恩纳）标出「本局禁用」并在详情里说明，仍可选择。
- 准备阶段收起商店后，棋盘按官方收起商店时的视角放大，整备区留在收起的商店栏和左下角按钮上方，展开后恢复原视角；拖动干员或选择朝向时会等放下后再切换（GitHub #5）。
- 浏览器在后台回收页面、切回时重新加载后，干员不再一直显示为方块加水滴的占位图标：素材清单直接沿用已载入的游戏数据，下载失败会重试，模型下载失败或超时也会重试；在后台开始的战斗切回时干员直接显示模型（GitHub #8）。
- 选择策略时可以点「查看禁用盟约与干员」，再看一遍确认本局信息里的盟约和禁用干员（只读，倒计时照常进行，轮到下一位时自动关闭；GitHub issue #8 提出）；对局中左上角 🔍 的本局信息也按阶位列出禁用干员。

### 人机

- 人机更聪明：凑三张合精锐，买不起第三张时冻结商店，先合精锐再升级调度中心，认准一个主盟约并避开队友在做的盟约，按敌人防御 / 法抗挑输出，道具按用途配发，悬赏按收益和风险挑选。每次休整期的思考时间和以前一样。
- 人机遵守新规则：深水区、战术点范围、突变细胞、本局禁用的盟约、阵法术师的群攻。
- AI 托管不会为了腾地方销毁你的道具。
- 人机不再把本回合刚买的干员马上卖掉。
- 人机不再选择围绕本局禁用盟约的策略（标准模拟下的潘格尼尼、克莱门莎、玛恩纳）。

### 工具

- 领袖战性能测试在 CI（GitHub 的 Windows 机器较慢）上的门槛放宽到每帧 1.0 毫秒，并取三次运行中最快的一次；本地仍按 0.5 毫秒检查。
- 素材下载有文件失败时，不再悄悄删掉 data/assets.json 里的条目，而是列出这些条目并保留原文件；确实要缩小时加 --allow-shrink（PR #7 指出）。

### 核实后不是问题

- 源石溶剂两个白色合成金色后又多给一个白色：所有装备反复测试都没有复现。
- 医疗挡住会走动的领袖后不奶人、改打领袖：没有复现，医疗挡住敌人时照常治疗队友（与官方一致）。看到的大伤害来自其他干员：卢西恩被挡住后不再闪避。
- 休露丝的优惠被免费拿到的谢拉格干员用掉：没有复现，晋升奖励、寻呼模块、拟态物质等免费获得不会用掉，只有在商店购买才会。
- 深巡放在围栏里不攻击：没有复现，她照常攻击攻击范围内的敌人；看起来不打，多半是攻击范围朝着围栏或阻隔工事，或者没人打她所以技能不放（她的二技能现在攻击范围内有敌人就会释放，见「战斗」）。
- 另外三条只有一部分属实：烛煌三技能在战斗里一直按新范围攻击，错的只是详情卡的范围小图；奥术盟约的效果一直生效，看起来不生效是因为标准模拟禁用了它；坚固维式重锤的锁血一直有效，看起来没生效是因为以前每场战斗只锁一次，站在阿戈尔干员身前被开场吞噬时也会提前用掉。
