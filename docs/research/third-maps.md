# 第三期上地图接入

三期地图池在客户端里是 **12 张**：`m01–m06、m07–m08、m09–m12`。官方 `stageDatasDict` 只登记了其中 10 张
（`m01–m06、m09–m12`），`m07` / `m08` 有关卡二进制、三套 prefab 与场景包却从未进过本作的数据；2026-12-10 起它们由
`tools/repair-third-new-maps.mjs` 导入**第三期下半**（V3_1_1），上半仍保持 10 张的快照。下面这段是 10 张时期的历史说明。每张地图按阶段引用独立的客户端预制体：普通战场 `_sub_01`、联合战场 `_sub_02`、首领战场 `_sub_03`，共 30 个场景。数据位于 `data/versions/act3autochess-v3_1/stages.json`，模式地图池位于同目录的 `config.json`。 联防（`unite`）使用本期自有的逃离关卡波次 `act3autochess_escaped_single` / `_multi`（`tools/repair-third-unite.mjs` 维护），但战场仍是本回合抽到的地图。

三期个人战场保留原生预制体的横向布局：敌方预览在红门右侧，运行坐标为行 8–12、列 12–18。`config.previewPlacement = right` 驱动预览网格、敌人站位、可见区域和相机；旧赛季继续使用行 14–18、列 7–13。场景注册不再把三期预览区平移到旧位置，`S3_PEN` 的显隐范围由明确的 `groupRects` 给出，避免外围大面片的包围盒导致整块预览区被错误隐藏。运行 `node tools/check-third-pen.mjs` 检查各地图站位及旧赛季兼容。

第三期首领预制体 `_sub_03` 原生是 13 行 × 21 列。部署棋盘之后，敌方预览在行 7–11、列 7–13，红门在 `(8,7)` 和 `(11,7)`。`boss_enemy_place_rect` 和 `bossPreviewRows` 取自这张预制体的关卡二进制，渲染器在备战时用它们放置小怪和红门。首领场景始终保留完整网格模型。旧版场景包若曾把行 6.5 以上的三角面划入 `S3_PEN` 并向后移动七格，加载时恢复其原始坐标。更新已有版本的数据可运行 `node tools/build-third-maps.mjs --boss-preview`。

场景互动物品（阻隔工事 / 射击台 / 气流 / 沼泽控制 / 盟约寒风）与地图角色（预备干员-医疗 / Touch）来自三条预制体的 `predefines`（tokenInsts / characterInsts），由 `tools/repair-third-devices.mjs` 解出后按战场写入 `devicesByKind` / `mapCharsByKind`，首领波次的触手落点来自对应关卡的同一张表。

客户端主关卡是 36 行 × 55 列的组合布局，不能直接作为当前引擎的 19 行 × 21 列棋盘。`rowsByKind` 与 `sceneByKind` 分别保存各阶段适配后的格子和场景引用；`shared/stageVariant.js` 供模拟器和浏览器共同选择。首领战场（`_sub_03`）的敌人路线另有一套坐标：关卡二进制里的路线是 6 行 × 17 列的关卡本地坐标，棋盘坐标 = 关卡 + `(1,2)`——10 张图上蓝门 `(2,2)`/`(2,18)`、传送入口 `(1,3)`/`(1,17)`、出口 `(2,10)`/`(5,10)` 与预制体逐一吻合，解码与换算见 `tools/repair-third-boss-routes.mjs`。地形网格与场景模型使用相同平移，非当前战场的出入口不会残留。返回准备阶段恢复普通战场，异步加载过期场景不会覆盖当前阶段。

**m07 / m08（V3_1_1）. ** 客户端热更的 `dyn/gamedata/levels/activities/act3autochess/level_act3autochess_m07(.bytes)` 与其
`_sub_0[123]`（m08 同）给出两张新图的 36×55 主关卡与 6 行普通 / 联防 / 首领预制体，`battle/prefabs/levelprefabs/…` 与
`scenes/activities/act3autochess/…` 给出它们的三套 prefab 与场景包。`tools/repair-third-new-maps.mjs` 用与
`tools/build-third-maps.mjs` 完全相同的解码器（`tools/third-map-build.mjs`，在 10 张既有地图上逐字节对拍通过）把两张图
建成 19×21 的 `stages.json` 记录：`rows` / `rowsByKind`（普通 / 联防 / 首领三块）、`sceneByKind`、`sourceLayout`，以及
**它们自己的** `config.enemy_place_rect`、`boss_enemy_place_rect`、`bossPreviewRows` —— 怪物存放位置与首领战场全部来自
新图自己的 prefab，不沿用任何旧图的坐标。`devices` / `mapChars` / `special` 仍由 `tools/repair-third-devices.mjs` 从同一批
prefab 的 `predefines` 解出（该工具新增 `--dir` / `--numbers` 以便对下半的 12 张图运行）。两张图进入所有"会抽到通用地图"
的模式地图池（池里有 `m06` 的那些；训练 / 整活 / 单人前期模式仍只有 `m01`），权重 50。

**路线落点适配（2026-12-10）.** 关卡坐标 + `(1,2)` 只是坐标换算，不保证这个格子在**每张地图的首领预制体**上都能走：10 张图的中央房间完全相同（行 3–4、列 9–11 的 `tile_floor`），但东西两侧走道宽窄不一，例如 `(4,6)` / `(4,14)` 在 m01 / m05 / m06 / m12 是围栏或禁入格，`(3,8)` / `(3,12)` 在 6 张图上是墙。官方关卡把路线画在自己的 6×17 地图上，本作却要把同一份路线播在可能抽到的任何一张图上，于是地面护航 / 部件会沿墙走、卡在墙前（`server/sim/ai.js` 的 `legField` 退回「忽略障碍」流场）。`tools/repair-boss-route-fit.mjs` 把每个不合法路点挪到「在该模板可能上场的所有地图上都可通行、且与前后路点在每张图上都连通」的最近格（多数只挪 1 格：胄的两只手 `(3,8)`/`(3,12)` → `(3,9)`/`(3,11)`，正好夹住站在 `(3,10)` 的胄），被替换的官方坐标逐条记入 `waves.json` 的 `routeFit`。地图（`stages.json`）不改。校验：`node tools/repair-boss-route-fit.mjs --check`（6 个数据集）与 `node --test test/content/boss-route-fit.test.js`。

战场 #09 的领袖巡逻按玩家提供的路线图校正。左侧从蓝门边的巡逻点 (2,3) 返回中部 (3,9) 时，经 (2,5)、(4,7)、(5,8) 折回上沿。
右侧沿镜像路径，保留各领袖原有的巡逻顺序。位置使用项目的行、列坐标。

场景来自本机官方客户端，包含模型、材质贴图、独立组件记录的烘焙光照索引及 UV 变换。冰雪材质的主贴图 alpha 保存表面数据，渲染时按不透明材质输出，避免画布合成产生黑洞。当前网页渲染器对官方专用着色器仍有近似处理；地图接入不代表重建了官方各回合的完整敌人波次。

重建顺序（在项目根目录执行）：

```powershell
node tools/build-third-maps.mjs
$env:PYTHONUTF8 = '1'
& .cache/client-extract-venv/Scripts/python.exe tools/local-extract/third_maps.py
node tools/register-third-scenes.mjs
node tools/check-third-maps.mjs
```

提取脚本使用本机客户端路径 `E:/Hypergryph Launcher/games/Arknights Game`，需要 UnityPy、Pillow 和项目已有的解压依赖。原生关卡二进制默认从项目上级的 `gamedata/client/levels` 读取，也可作为 `build-third-maps.mjs` 的第一个参数传入。首次运行保留配置备份于 `.cache/third-maps-backup`。

浏览器验证使用实际 `BoardScene` 渲染全部 30 个场景，检查脚本异常和素材请求失败，并生成根目录的 `third-maps-preview.png`：

```powershell
$env:PORT = '3017'
node server/index.js
# 在另一终端执行；可通过 MAP_CHECK_URL 指定已有服务地址。
node tools/check-third-maps-browser.mjs
```

`check-third-maps.mjs` 验证 30 个地图/阶段的出入口连通性、渲染出入口范围、140 次地图抽取、场景缓冲布局、阶段恢复和旧赛季兼容。结构与浏览器结果分别见 `.cache/third-map-test-results.json` 和 `third-map-references.json`。
