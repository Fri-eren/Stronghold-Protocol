# 第三期下（act3autochess@V3_1_1）

## 2026-12-10：补上客户端自带的两张地图 m07 / m08

客户端（v080 / Change 129750 = 本期）的卫戍协议战场资源共有 **12 张图**，官方 `stageDatasDict` 只登记了 10 张
（`m01–m06、m09–m12`）。`m07` / `m08` 的关卡二进制（`level_act3autochess_m0[78]` 与各自 `_sub_0[123]`，取自热更
`anon` 包）、三套 prefab 与场景包都在，但从未导入，所以打不到。

做法：`tools/third-map-build.mjs`（`build-third-maps.mjs` 解码的纯函数版，在 10 张既有地图上逐字节对拍通过）+
`tools/repair-third-new-maps.mjs` 按两张图**自己的** prefab 建出 `stages.json` 记录：`rows` / `rowsByKind`（普通 / 联防 /
首领三块）、`sceneByKind`、`sourceLayout`，以及它们自己的 `config.enemy_place_rect` / `boss_enemy_place_rect` /
`bossPreviewRows`（怪物存放位置与首领战场不沿用旧图坐标）。`devices` / `mapChars` / `special` 由
`tools/repair-third-devices.mjs --dir data/versions/act3autochess-v3_1_1 --numbers 01,…,12` 从同一批 prefab 解出。
两张图进入所有会抽通用地图池的模式（池中含 `m06` 的），权重 50；上半（V3_1）仍是 10 张的冻结快照。

3D 场景：`m07` / `m08` 的网格 prefab 属于客户端的按需美术包（`hot_update_list` 里的 `lpack_lart2`），本机未下载，
所以 `public/assets/local/scene` 里暂时没有这两组场景，渲染会退回程序化棋盘（`tools/local-extract/third_maps.py` 已按
目录取 `*.ab` 并会在缺包时跳过，补下载后重跑该脚本 + `tools/register-third-scenes.mjs` 即可）。

验证：`node tools/repair-third-new-maps.mjs --check`、`node tools/repair-third-devices.mjs --dir … --check`、
`node tools/repair-boss-route-fit.mjs --check`、`node tools/repair-third-boss-routes.mjs --check`、
`node --test test/content/third-new-maps.test.js`（4/4，两张图各真打一局普通波次与一局最终攻势）、
`node tools/versions/snapshot.mjs verify act3autochess@V3_1_1`；Golden 6 个套件不变。

## 2026-12-10：首领 / 隐秘核心路线按本作地图几何拟合

问题：官方关卡文件把首领战场的路线画在关卡自己的 6 行 × 17 列地图上，本作播的是各地图 6 行 × 21 列的首领战场
（`stages.json` 的 `rowsByKind.boss`），而同一份路线要在这张模板可能抽到的每一张图上都成立。10 张图的中央房间一致
（行 3–4、列 9–11 的 `tile_floor`），东西走道宽窄不一：`(4,6)` / `(4,14)` 在 m01 / m05 / m06 / m12 是围栏或禁入格，
`(3,8)` / `(3,12)` 在 6 张图上是墙，`h07_08` / `h08_04` 的部件路线起点终点同样有 5–6 张图不可通行。走不到路点的地面单位
会退回「忽略障碍」流场（`server/sim/ai.js` 的 `legField`），于是沿墙走、卡在墙前。

修法：新增 `tools/repair-boss-route-fit.mjs`，对每个首领 / 隐秘核心模板取「可能上场的每张地图的 boss 变体」，把每个不合法
路点挪到最近的、在所有这些地图上都可通行、且与该路线前后路点在每张图上都 8 邻域连通的格子（曼哈顿位移最小，逐行、再逐列
打破平手；`--check` 只报告）。**地图（`stages.json`）一个字节都不改**，被替换的官方坐标逐条记进 `waves.json` 的
`routeFit`。`tools/repair-third-boss-routes.mjs` 解码官方关卡后套用同一份拟合，其 `--check` 现在同时覆盖上半与下半；
`PREFAB_GAP_POINTS` 因此清空。

结果（本期模板）：`h07_02` 的等待点 `(4,6)`/`(4,14)` → `(4,9)`/`(4,11)`；`h07_08` / `h08_04` 的部件 `(4,8)`→`(4,9)`、
`(4,3)`→`(2,3)`、`(4,12)`→`(4,11)`、`(4,17)`→`(2,17)`；`h08_01` 的两只手 `(3,8)`/`(3,12)` → `(3,9)`/`(3,11)`，
正好夹住站在 `(3,10)` 的胄。首领本人的路线不变。

验证：`node tools/repair-boss-route-fit.mjs --check`、`node tools/repair-third-boss-routes.mjs --check`（上下半各 32 个模板、
0 处与官方关卡不符）、`node --test test/content/third-boss-routes.test.js`（15/15）、
`node --test test/content/boss-route-fit.test.js`（4/4）。

数据导入自随附的 V3_1_1 更新包（活动表 Change 129750），以第三期上半快照为基线。下半版有 312 条棋子、345 条特质、61 条策略和 26 条盟约，包含镜匠的普通与精锐形态。

更新包的 32 条重建棋子沿用包内官方数值，其余 280 条沿用上半快照数值。从本机客户端 80.0.0（Change 129750）补入暴击敌池和七处特种敌人分组字段。联合政府军犬pro 的波次战力参数来自客户端活动表，基础面板来自缓存的敌人数据库。

本机素材已补齐镜匠和截云的头像、半身像、正反面战斗模型与技能图标，以及联合政府军犬pro 的图标与战斗模型。镜匠和截云各两项技能的客户端特效已登记到本机特效索引，联合政府军犬pro 也已登记受击特效。两名干员各有两项原创网页版技能，普通和精锐形态共用对应的技能实现。技能名和说明由同一版本的棋子数据提供。逐项差异与已知事项见原更新包的 CHANGES.md、AUDIT.md 和未做清单.md。

自选编队增加莫菲丝、结城理、丰川祥子、若叶睦和羽毛笔。5 阶与 6 阶槽位均可选用这五名干员，属性按素材表的无潜能口径生成，并使用各槽位的技能等级与模组等级。莫菲丝归入维多利亚，其余四人采用协防盟约。

网页版战斗实现卡尔顿的召唤、堆叠和噩梦结束时的伤害，结城理的替身切换与治疗，以及丰川祥子和若叶睦共享的 Fever。Fever 蓄满 450 点后，由符合条件的自动施技开启 20 秒。音符飞行和技能时序按网页版战场适配。结城理三技能遵循规程的自动施技条件，塔纳托斯形态下受致命伤时接续俄耳甫斯。相关机制参考 [PRTS 莫菲丝](https://prts.wiki/w/莫菲丝)、[PRTS 结城理](https://prts.wiki/w/结城理)与 [PRTS 三角初华](https://prts.wiki/w/三角初华)。

技能、模组图标、Fever 音乐和卡尔顿的战斗模型使用本机素材。Fever 开启时播放本机伴奏并压低战场背景音乐，五名不同的 Ave Mujica 成员同时符合条件时从当前进度切换到人声版。停止施技、Fever 结束或退出战场时恢复原背景音乐。恢复素材时，可运行 `tools/local-extract/regulation_diy.py` 提取图标及音乐，并用 `tools/local-extract/extract.py` 的 `--only spine/token/token_10073_morphs_ghost` 提取卡尔顿模型。技能特效用 `--only fx --fx-units char_4152_morphs,char_4217_makoto,char_4182_oblvns,char_4183_mortis,char_421_crow,token_10073_morphs_ghost` 加入现有本机特效索引。

重新导入棋子数据后，运行 `node tools/versions/apply-v3_1_1-web-skills.mjs` 写入网页版技能记录。准备目录及数值源可用时，运行 `node tools/add-regulation-diy.mjs` 生成新增自选干员的数据，并同步各版本与冻结快照。

用 `node tools/build-data.mjs --version act3autochess@V3_1_1 --offline` 从冻结快照重建，用 `node tools/versions/snapshot.mjs verify act3autochess@V3_1_1` 核对文件。
