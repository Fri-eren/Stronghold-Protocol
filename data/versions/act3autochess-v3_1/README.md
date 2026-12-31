# 第三期上（act3autochess@V3_1）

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

## 2026-11-19：回合波次全部指到本期关卡，补上漏导入的 h05

问题（第三期的同盟模式一直在刷第一期的怪物）：

- `config.json` 从第二期整份拷来，回合的 `template` 写着第一期关卡 id。此前只有部分单人模式被改指过，于是
  **同盟模式（`mode_multi_funny/normal/hard/abyss`）的第 1–13 回合、训练模式**跑的都是第一期的怪物编成；
  单人 `mode_single_1` 的 R12 也漏改（还指着 `act1autochess_h05`）。
- 官方第 12 回合的隐藏关 `act3autochess_h05` 从来没有被建出来（客户端 `level_act3autochess_h05.bin` 一直在），
  所以即使改指也没有目标模板。
- 首领回合：R14 的 boss_1/2/3/6/7 与 R15 的 boss_8/9/10 仍指第一/二期战场（boss_4/12/13/17/15/16 已在本期）。

证据（本地客户端 79.2.0 `activity_table` FlatBuffers 的 battleDataDict，逐条解出每模式的关卡序列）：

- `level_act3autochess_01…07` 与 `h01` 各出现 **25 次**（= 25 个模式各一次），`h02…h06` 各 **24 次**
  （少掉的是只有 9 个回合的 `mode_single_funny`：R8 h01、R9 首领），`tr01…tr04` 各 **1 次**（训练模式 4 个回合）。
  即本期同盟与单人共用同一批普通/隐藏关卡，与第二期一致。
- 首领 `boss_X → level_act3autochess_h07_YY`（同盟）/ `…_S`（单人）逐条对出来 28 组：
  boss_1→h07_01、boss_2→h07_02、boss_3→h07_03、boss_4→h07_04、boss_6→h07_06、boss_7→h07_07、boss_11→h07_08、
  boss_12→h07_09、boss_13→h07_10、boss_8→h08_01、boss_9→h08_02、boss_10→h08_03、boss_14→h08_04、boss_15→h08_05。

修法（都可重复运行，`--check` 只报告）：

- 新增 `tools/repair-third-round-wiring.mjs`：把每期回合的 `template` 与 `bossTemplates` 按同名后缀换成本期模板
  （`act1autochess_*` / `act2autochess_*` → `act3autochess_*`，只在本期 waves.json 里有该模板时改）；
  训练模式按官方顺序 R1 tr01 → R2 tr02 → R3 tr03 → R4 tr04，并把训练关模板的 `kind` 写成 `training`。
  本期 templates 不存在的条目保持原样并在输出里点名。
- 新增 `tools/repair-third-missing-waves.mjs`：按官方关卡文件补建缺失的普通/隐藏/训练模板。出怪、路线、
  场景装置与关卡参数全部来自 `level_act3autochess_*.bin`（复用 `repair-third-wave-actions.mjs` 与
  `repair-third-devices.mjs` 的解码器），记录形状取同族模板，不猜数值。本次补建 `act3autochess_h05`。
- `tools/import-third-bosses.mjs` 增加入口守卫：作为模块被别的工具引用时不再执行它的两段 CLI 主流程
  （之前 import 就会跑 `--templates`），并把 `bossTemplateFromLevel` 导出以便复用。
- 结果：本期 config 里 **0 处**还指向第一/二期关卡；同盟 R1–R13、训练 R1–R3、单人 R12 全部跑本期关卡；
  首领回合里凡本期模板已导入的（boss_4/12/13/17/15/16）都指到本期 `act3autochess_h07_*` / `h08_*`。

验证：`node tools/repair-third-round-wiring.mjs --check`、`node tools/repair-third-missing-waves.mjs --check`、
`node tools/import-third-bosses.mjs --templates --check`、`node --test test/content/third-boss-routes.test.js`
（13/13，含两个计数守卫按新数据更新）、整个 `test/content/` 与 `test/data-versions.test.js`、
`node tools/matchrun.mjs --mode coop --difficulty HARD --lp 400 --check`。

## 2026-11-19：补齐第一/二期首领的本期战场，R14/R15 全部指到 act3 关卡

问题：上一轮把普通回合（1–13）全部指到本期关卡后，第 14 / 15 回合的首领战场仍有一半指着第一 / 二期：
boss_1/2/3/6/7 指 `act1autochess_h07_*`、boss_5 指 `act2autochess_h07_05`、boss_8/9/10 指 `act1autochess_h08_*`。
客户端里这些首领的本期关卡其实都在（`level_act3autochess_h07_01/02/03/06/07/08`、`h08_01…04` 的同盟与 `_S` 版），
只是从没导入；首领池本身也还是第二期的名单。

证据：客户端 activity_table 的 `battleDataDict` 逐条对出 28 组 `boss_X → level_act3autochess_…`
（boss_1→h07_01 … boss_11→h07_08、boss_12→h07_09、boss_13→h07_10、boss_8→h08_01、boss_9→h08_02、boss_10→h08_03、
boss_14→h08_04、boss_15→h08_05、boss_16→h08_06）；`bossInfoDict` 16 条（**没有 boss_5**）且权重都是 10。
同工作区的 0.4.0 副本 `Stronghold-Protocol/` 的第三期数据已按此导好，可直接对照。

修法：

- `tools/repair-third-missing-boss-waves.mjs` 从官方关卡文件建出 14 个模板（h07_01/02/03/06/07/08 的同盟版、
  h08_01…04 的同盟 + 单人版），出怪 / 分支 / 路线 / 装置全部来自关卡，记录形状取同族模板。
- boss_14（假想敌：械，隐秘核心）与其本体 `enemy_9029_acfnc_2` 从 0.4.0 副本导入（含图标、本地 Spine 覆盖与资产统计）。
- 首领池与模板表按官方 `bossInfoDict` 对齐：10 个战场首领（boss_1/2/3/4/6/7/11/12/13/17，权重 10）与
  6 个隐秘核心（boss_8/9/10/14/15/16）；**boss_5 离场**、boss_11 与 boss_14 入场——这正是
  `test/match/solo-opening.test.js` 早已断言的官方名单。
- `tools/repair-third-round-wiring.mjs`：训练模式的第 4 回合按 tr04 指；并给「首领回合引用的模板」补
  `tag: boss`（训练关 tr04 是按普通关卡建的，缺这个标签）。顺带修了本工具 `applyWaveRepairs` 的实参顺序
  （曾把 config 内容写进 waves.json，已回滚）。
- 两条有官方依据的规则放宽（都写了出处）：
  1. **飞行路线允许越过上方高台一行**：官方 `level_act3autochess_h07_01` 的护航飞行路线走 `[6,10] → [6,17]`，
     第一 / 二期的同名关卡亦然；WALK（会落地、会漏怪的单位）仍然必须全在 6×21 战场内。
  2. `PREFAB_GAP_POINTS` 从 3 条扩到 21 条：补齐的模板里，官方关卡自身的路点会踩到部分地图预制体封住的格子
     （与原有三条完全同构，solo 版 `_s` 早就在表里）；清单由「逐模板逐路点 × 该模板可能上场的每张战场」算出。
  3. 首领原地待命格子允许官方值：`h08_03`（假想敌：管）的领袖站 `[3,9]`，其余仍按 `[3,10]` 校验。
- 测试夹具：`test/match/commands.test.js` 用无禁选的池子重建（规程禁选会让 kazimier / ursus / iberia 的干员不在池子里，
  指令无目标 → SOLD_OUT），并给 `band_pudd` 一件确定的普通装备作目标。

结果：本期 config **0 处**还指向第一 / 二期关卡；R14/R15 的首领战场全部来自本期关卡。

验证：`node --test test/content/*.test.js test/data.test.js`（3036 个用例、0 失败）、
`node --test` 商店 / 卡池 / 回合 / 首领相关的 15 个 match 用例（151 个用例、0 失败）、
`node --test test/content/third-boss-routes.test.js`（13/13，含 32 个首领模板、21 条已记录预制体缺口）、
`node tools/check-third-bosses.mjs`（visible 3 / hidden 2 / nativeWaves 10，全部通过）、
`node tools/repair-third-boss-routes.mjs --check`（32 个模板、0 个与官方关卡不符）、
`node tools/import-third-bosses.mjs --templates --check`、`node tools/check-third-content.mjs`、
`node tools/check-version-references.mjs act3autochess@V3_1`（219 条已知缺口，不变）、
`node tools/matchrun.mjs --mode coop --difficulty HARD --lp 400 --check`、
`node tools/versions/snapshot.mjs save act3autochess@V3_1`。

## 2026-11-19：导入 7 个召唤物敌人，本季 summons 全部落地

问题：上一轮把官方 `randomEnemyAttributeDict` 的 `extraEnemyKeyList`（召唤 / 分裂追加的敌人）写回记录时，有 11 条记录
的召唤名单指不到目标 —— 本期数据里根本没有这 7 个敌人：`enemy_1221_dzomg`/`_2`（大君之赐 / 慷慨之赐）、
`enemy_1434_dsshel`（微核沉积者）、`enemy_1436_dsdivi`/`_2`（诡核集养者 / 异光体集养者）、
`enemy_1137_plasm`（畸变赘生物）、`enemy_1138_tumor`（畸变恶性瘤）。它们是召唤/分裂产物，不出现在波次里，
所以一直没被导入；`summons` 只能留空。

做法（记录 + 素材都取自同工作区的 0.4.0 副本 `Stronghold-Protocol/`，该副本的同一套导入管线已有这 7 条）：

- 记录：把 7 条完整记录（`stats`/`abilities`/`talents`/`skills` 等 29 个字段）按原文件的键顺序插进
  `data/versions/act3autochess-v3_1/enemies.json`（不重排既有记录）。
  数值先与客户端 `enemy_database` 解码表逐条核对：7 条的名字与 maxHp/atk/def/res/移速/攻击间隔/阻挡/重量**全部一致**。
- 素材：`public/assets/enemy/icon/*.png`（7 张）与 `public/assets/spine/enemy/*`（7 组）从副本复制；
  `public/assets/local/spine/enemy/*`（7 组，本地客户端独有的模型）连同 `data/local-assets.json` 的 7 个
  `spine/enemy/<key>` 分组一起补上（`count` 3220 → 3241），`data/assets.json` 的 7 条敌人条目合并进来，
  `stats.enemies` 299 → 306、`stats.enemiesWithSpine` 287 → 294。
- 之后重跑 `tools/repair-third-enemy-attributes.mjs`：11 条记录的 `summons` 落地
  （萨卡兹子裔集恨者 → 大君之赐、微核饲育者 → 微核沉积者 + 诡核集养者 + 灾厄沉积者、变异巨岩蛛 → 畸变赘生物 …），
  7 条新记录同时拿到官方 `beFactor`/`be`/`isFlyEnemy`。

验证：`node tools/repair-third-enemy-attributes.mjs --check`（295 条敌人全部与官方字典一致）、
`node tools/check-third-content.mjs`、`node tools/check-version-references.mjs act3autochess@V3_1`
（219 条已知缺口，不变）、`node --test test/content/third-enemy-assets.test.js test/data.test.js`（38/38）、
`node tools/versions/snapshot.mjs save act3autochess@V3_1`。

### 同一轮的测试跟进（数据一变就暴露的既有用例）

- `test/helpers/carrier.mjs`：装备/整备区用例原先直接取「数据里第一个可见干员」，第三期 规程（核心盟约两组禁选）
  一旦把那名干员禁掉，`acquireChess` 返回 null，用例整条 TypeError（`third-equipment-bench` 10 条、
  `third-items-combos` 1 条）。新的 helper 按数据顺序跳过本局被禁的候选（`chessExcluded` 是纯判断，没有副作用）。
- `test/content/third-garrisons.test.js` / `third-bands.test.js` 的 `prep()` 清掉本局抽到的禁用名单
  （`m.disabledBonds = new Set()`）：这几条用例要按 id 拿固定盟约的干员验证特质，与随机禁选无关。
- `test/content/third-boss-routes.test.js` 的两个计数守卫按新数据更新：boss/hidden 模板 43 → 44（补了 h05），
  去重后的首领战场下限 30 → 29（单人池不再与本期模板重复计数）。
- 结果：`node --test test/content/*.test.js` **3006/3006 通过**（此前 17 条失败）。

未做（需要维护者决定 / 新一轮导入）：

- R14 的 boss_1/2/3/5/6/7 与 R15 的 boss_8/9/10 仍是第一/二期战场：本期这些首领的战场模板
  （`h07_01/02/03/06/07/08`、`h08_01…04` 的同盟与 `_S` 版）还没导入。按官方关卡文件试建过一版，
  但官方 `level_act3autochess_h07_01` 的飞行路线会走到 6 行战场之外（第一期的同关卡同样如此），与
  `repair-third-boss-routes.mjs` 的棋盘自检和 `test/content/third-boss-routes.test.js` 的
  「坐标都在 6×21 战场内」冲突；先要决定这类飞行路线是否放行，再导入，因此本轮回退、未提交。
- 首领池的组成：官方 `bossInfoDict` 里没有 boss_5（也没有任何 `h07_05` 关卡引用），而我们的池子还带着它
  （权重沿用上一季）；官方池里的 boss_11（h07_08）、boss_14（h08_04）数据里没有。改池子会改首领权重，
  需要官方每模式的权重（`modeDataDict` 未解），所以只记录、不改。
- 召唤物 7 条（`enemy_1221_dzomg`/\`_2\`、`enemy_1137_plasm`、`enemy_1138_tumor`、`enemy_1434_dsshel`、
  `enemy_1436_dsdivi`/\`_2\`）仍然没有敌人记录：本地没有它们的美术（图标/骨架），导入会让
  `test/content/third-enemy-assets.test.js` 失败，需要先从客户端抽素材再导入；在那之前 11 只敌人的 `summons` 留空。

## 2026-11-19：装备对局内售价与怪物数值按官方客户端重新校准

问题（两处都不是官方值）：

- **装备售价**：`tools/import-third-content.mjs` 找不到可复用的同 trap 完整模板时，按「1/2 阶 1、3/4 阶 2、5/6 阶 3」
  的等级公式兜底写价；另外 91 条 `known` 是第二期同 trapId 记录的价（装备 id 每期重排，trap 对得上、价格不对）。
  结果 28 件（15 普通 + 13 进阶品质）与官方 `purchasePrice` 不符，最直观的是第三期 5 件新六阶装备
  （不退者卫护系统 / 动能轰击弩 / 驱逐者防暴装备 / 汲取者之镰 / 天马之耀）在对局里卖 3 而官方是 6；
  进阶品质一律应为 5，却有 13 件按旧模板卖 1～3。
- **怪物数值**：第三期敌人由 `tools/import-third-content.mjs` 从 `干员数据/s3_enemies.json` 合并旧赛季同名记录而来，
  那份中间产物没有本期的 `randomEnemyAttributeDict`，于是 `beFactor`（官方 enemyBattleEffectivenessFactor）67 只沿用上一季、
  26 只新敌人取缺省 1，`isFlyEnemy` / `level` 同样是旧值。`beFactor` 不是展示字段：`server/match/waves.js` 的官方生成器
  按 P(k)/f(k)（`attrPower` / `beFactor`）换算替换数量，系数错就会多刷 / 少刷敌人；`be`（战力评分）也随之失真。

证据（本地客户端 79.2.0 的 `activity_table` FlatBuffers，2026-11-05 热更包）：

- 道具字典字段 4 = `purchasePrice`。定字段的依据：进阶品质 46 条恒为 5（二期官方 `purchasePrice` 的进阶一律 5），
  普通品质 1…6；且**二期 61 件同 trap 装备的解码值与官方 `purchasePrice` 逐件相同**（唯一例外是本期重配过价格的 M3茧甲 3→2）。
- `autoChessData.randomEnemyAttributeDict`（456 条）= `{enemyKey, level, extraEnemyIdentifier, extraEnemyKeyList,
  isFlyEnemy, enemyBattleEffectivenessFactor}`。与本项目已入库的第二期公开表（324 条）逐条比对：263 条一致，另 61 条差异
  正是本季的重配（例：法术大师A1 0.9→0.8、枯萎者 0.1→0.2、萨卡兹子裔集恨者 1→0.4、从众 1→0.25），字段位置由此确认。
- 本期 288 条敌人记录在这张表里全部能对上（0 条缺）；`level` 全为 0，与 `tools/build-data.mjs` 的敌人构建口径一致。

修法（都可重复运行，`--check` 只报告）：

- `tools/repair-third-item-fields.mjs` 增加 `price` 回填（并把它一直误称为 `rarity` 的解码字段正名为 `purchasePrice`）；
  28 件改写：普通 15 件、进阶 13 件，其中六阶 5 件 3→6，进阶 13 件→5。
- 新增 `tools/repair-third-enemy-attributes.mjs`：写回 `level` / `beFactor` / `isFlyEnemy` / `be`（按官方公式
  `round((maxHp·1 + atk·5 + def·3 + res·3) / beFactor)` 重算，275 条既有记录逐条复算无误）。共 174 处：
  `beFactor`×85、`be`×85、`isFlyEnemy`×4。本期补登的 13 条记录原本没有 `be`/`beFactor`，按记录形状插到 `tags` 之后，
  键顺序与其它记录一致（快照逐字节比较）。
- `tools/check-third-content.mjs` 增加两条「官方一处不差」断言：道具售价与敌人属性都必须与客户端解码表一致
  （客户端表不在本机时跳过并说明）。`attrPower` 不变 —— 它是面板属性算的 P(k)，与 `beFactor` 无关。
- 新增回归 `test/content/third-item-prices.test.js`（116 件官方售价全表 + 进阶 5 + 售价 1…6 + `GameData.itemPrice`
  在对局里取同一数目）与 `test/content/third-enemy-attributes.test.js`（85 条战力系数、4 条飞行标记、`be` 公式、
  `attrPower` 不变）。

验证：`node tools/repair-third-item-fields.mjs --check`、`node tools/repair-third-enemy-attributes.mjs --check`、
`node tools/check-third-content.mjs`（official item prices and enemy attributes match the client decode，456 条属性行）、
`node --test test/content/third-item-prices.test.js test/content/third-enemy-attributes.test.js`、
`node tools/versions/snapshot.mjs save act3autochess@V3_1`（2 changed：enemies.json、items.json）。

缺口（未做，需要新的官方源）：

- 官方 7 个召唤物 `enemy_1221_dzomg`/`_2`、`enemy_1137_plasm`、`enemy_1138_tumor`、`enemy_1434_dsshel`、
  `enemy_1436_dsdivi`/`_2` 本期没有敌人记录（本地没有它们的 enemy_database 面板），所以 11 只敌人的 `summons`
  仍留空，工具每次运行会在输出里点名。它们不出现在波次里，只作为召唤 / 分裂产物。
- 同盟模式的回合 → 波次映射（`battleDataDict`）仍未解，本期 `mode_multi_*` 继续跑第一期的波次模板 —— 属于内容导入
  而不是本次的数值校准，未改动。
- 客户端表换季（79.3 / 第四期）后，`repair-third-enemy-attributes.mjs` 的 `OFFICIAL_DICT`（456 条、首键
  `enemy_1000_gopro_2`）要重新确认，找不到字典时会直接报错而不是静默跳过。

## 2026-11-18：m10 盐坨子炮（定时炮击机关）与 m02 hidden 工事结论

问题：m10 的 `trap_196_cnnon`（盐坨子炮）在公开表里只有 1×1 的面板范围（`rangeId` 0-1）和空技能黑板，按同 key 装置记录生成不出可信攻击；此前 `role: null` 不生成，地图少一个官方机关。

证据：本地 `character_table` / `skill_table`（`sktok_cnnon`：`spCost` 6、`initSp` 0、`increment` 1、`maxChargeTime` 1，黑板为空）+ PRTS「盐坨子炮」装置机制：攻击间隔 6.0；出场按等级设初始炮击落点（等级 1/4 = 身前第 4 格、2/5 = 第 5 格、3/6 = 第 6 格）；炮弹落点半径 1.5 内所有我方单位受攻击力 100% 物理伤害（可对空、无视迷彩）；装置持有 不死 / 晕眩·寒冷·冻结·浮空·沉默·沉睡免疫 / 嘲讽 -1 / 不可重伤，并把所在地块通行类型改为无。m10 实例均为 `dir=DOWN`、`level=1` → 落点 普通 (9,6)、联防 (9,6)(9,14)、首领 (2,6)(2,14)，都在各自战斗矩形内；炮位 (13,6)/(6,6) 在矩形外。

修法：数据给 `trap_196_cnnon` 写 `role: "cannon"` + `shellOffset: 4` + `splashRadius: 1.5`（`tools/repair-third-devices.mjs` 内置官方等级→落点表）；`server/sim/content/devices.js` 的 `installCannons` 把它作为**定时炮击机关**：战斗开始后每 6 s 在固定落点开炮，半径 1.5 内所有我方单位（干员/召唤物/装置，含空中、含隐匿）受 100% ATK 物理伤害；只要求**落点**在战斗矩形内（通用 `inRect` 装置过滤不能用在炮位上）；装置 `inactive` 或落点出界时不触发。不生成敌方单位：官方特性「不容易受到我方单位的攻击」+ 不死 说明它不可被击杀，而本引擎会把常驻敌人当未清场并在超时记漏怪（`battle/lifecycle.js` 的 `_anyEnemyAlive` / `_timeout`）。

[ASSUMED]（未实现，均不改变可观测行为）：载客/传送（重量 ≤3 地面单位、半径 1.1、落点 0.4 边区域卸客并改写路径）、不死与各免疫、不可选中/嘲讽 -1、改写所在地块通行类型；落点按官方固定格计算，不做弹道飞行时间。

验证：`node tools/repair-third-devices.mjs --check`；`node --test test/content/third-devices.test.js`（盐坨子炮用例：6 s 节奏、半径内/外、空中、隐匿、召唤物、inactive/落点出界不开炮、战斗正常清场不漏怪、旧赛季不受影响）；`node tools/check-third-maps.mjs`。

### m02 的 hidden 工事/射击台（结论，不改代码）

m02 的 8 个 hidden 阻隔工事/射击台与一、二期同图完全同构（一期 m02 hidden 28、二期数据里的 m02 hidden 36，同样由 hidden 工事/射击台/炮台组成）。「模拟战场演变」卡数据（`choices.cards.tactic` 里的 `map_m02_1/2`，`kind: "terrain"`、`stageId: "act1autochess_m02"`，参数引用这些 alias）一、二、三期都存在，但 `server/match/choices.js` 的 `tacticDraftCards` 只在回合 `stageId` 等于卡片 `stageId` 时提供 terrain 卡；三期地图 id 是 `act3autochess_mXX`，所以这些卡不会出现在三期（三期 schedule 里的 `terrain_m0X_1` 名字在卡表中也不存在）。这是「模拟战场演变」卡表尚未按三期地图导入的数据缺口，不是三期少导装置；在卡片接入前 m02 开局没有这些工事是关卡 hidden 标记的忠实结果。

## 2026-11-17：联防改用本期自有 escaped 关卡

问题：`config.json` 的 `unite.templates` 是从上一季复制的，仍指向 `act1autochess_escaped_single` / `_multi`；三期其实已导入自有 `level_act3autochess_escaped_single` / `_multi`（同名波次模板带 N/E/S/T/NF/EF/SF/TF 占位槽与 [9,2] 偏移的棋盘路线），但从未被使用 —— 联防跑的是第一期的逃离波次构成。

修法：新增 `tools/repair-third-unite.mjs`（幂等 / `--check`）：把 `unite.templates` 指到本期两模板，并把它们的 `kind` 由 `normal` 改为 `escaped`；写入前用同一工具校验占位槽、`routeOffset` 与「每张图的联防战场上都可走」。`buildUniteWave` 通过 `gd.unite.templates` 读取，无需改玩法代码。

验证：`node tools/repair-third-unite.mjs --check`；`node --test test/content/third-unite.test.js`（26 个模式 × 1/2 帮手都出怪、路线索引有效；真打联防 1/2 帮手，全部在 (9,2) 蓝门漏出，无地面单位站在不可走格）。

说明：`shared/plugins/validate.js` 要求 `unite.templates` 里的 id 有一条 `kind: 「unite」` 的地图记录；三期 escaped 关卡是 5×17 的战场预制体而不是前两季的整张 19×21 棋盘，且联防战场用本回合地图（0.2.1 起不再用逃离关卡的地图），所以不造这条无用记录，`reference-gaps.json` 保留 2 条对应条目（已改为本期 id）。

## 2026-11-17：场景装置与地图角色（devices / mapChars）补齐

问题：三期 10 张地图只导出了地形格子，`devices` / `mapChars` 全空、`special` 为 `{}` —— 战场没有阻隔工事/射击台/气流/沼泽参数，`band_amedic`（盟约 61 · Touch）的预备干员-医疗没有地图站位（`spawnMapChar` 静默返回 null），昆图斯 `h07_04_s`「断裂生殖」的触手也只能随机落点。

修法：`tools/repair-third-devices.mjs` 解三块战场预制体（`level_<id>_sub_01/02/03.bin` 的 `predefines`：字段 0 characterInsts、字段 1 tokenInsts）里的预设实例，按 `build-third-maps.mjs` 的行偏移换算棋盘坐标，同 key 复用二期装置记录（数值与官方 character_table/skill_table 一致），写入 `devicesByKind` / `mapCharsByKind`（normal/unite/boss；普通战场同时作为默认 `devices` / `mapChars`），并从装置派生 `special`（m06 沼泽、m05 气流；感染/优化/隐匿仍读 tile 自己的黑板，不写进 special 以免覆盖）。`shared/stageVariant.js` 的 `stageForKind()` 按战场挑对应列表，无该字段的旧数据原样返回。同一工具也补波次级 devices：`act3autochess_h07_04` / `_s` 的 `devices`（各 4 个 `trap_039_dstnta`，偏移 [1,2] → (5,9)(5,11)(3,9)(3,11)），routes / spawns 等字段不动。

验证：`node tools/repair-third-devices.mjs --check`（幂等，含 waves）；`node --test test/content/third-devices.test.js test/terrain-season3.test.js test/data.test.js`；`node tools/check-third-maps.mjs`。测试逐条比对官方二进制（数量/key/alias/坐标/朝向/hidden）、装置落点（工事与射击台在低地场内，气流/沼泽/寒风/盐坨子炮在场外上一行）、normal/unite/boss 互不串味，并真跑战斗（工事阻挡并被撞毁、射击台阻挡+抬高、气流 ±30% 攻击与敌人 ×1.5/×0.5 移速、沼泽 special 驱动叠层）与 `band_amedic` 的三战场取位及 prep 视图。

[ASSUMED] 清单：

- `trap_196_cnnon`（m10 盐坨子炮）在一、二期都没有同 key 记录：工具内置其官方 character_table（phase 0 level 1）与 `sktok_cnnon` 技能记录；当时 `role` 留 null 不生成。2026-11-18 已按官方证据实现为定时炮击机关（见顶部小节）。
- 预定义实例的 `mainSkillLvl`（字段 9）未应用：复用的装置技能黑板在所写等级下不变（气流记录本身就是 2 级），唯一等级敏感的双眼皮在三期预制体里没有。
- `special` 每张图一份：三个战场的地形族与参数相同（m04/m06/m12 三块战场都有对应 tile，沼泽数值来自其装置）；若将来某图三块战场不同，需要 `specialByKind`。
- m02 的阻隔工事/射击台在官方关卡里是 hidden（由「模拟战场演变」卡激活），本期卡表未导入，所以 m02 开局没有它们 —— 这是关卡数据本身。
- 官方预制体里存在同一 alias 的多个实例（m03 `trap_1105_accrate#4` ×2、m05 `trap_013_blower#001/#002` ×2、m10 `trap_196_cnnon#2/#3` ×2）：工具原样保留官方 alias，按 alias 的 `deviceOverrides`（机变卡/机械援助）会同时作用于这些实例。
- 非单人 `act3autochess_h07_04` 模板不在 waves.json 里（boss_4 的 multi 回合仍回退一期 `act1autochess_h07_04`，那个模板带 devices）；2026-11-18 起该模板已由 `tools/import-third-bosses.mjs --templates` 从官方关卡生成（`boss_4` 的 multi 轮改指本期模板），本工具的 wave devices 同时覆盖 `h07_04` 与 `h07_04_s`，warning 消失。

## 2026-11-17：首领战场怪物路线修复（坐标换算 + 检查点类型）

最终攻势 / 隐秘核心的关卡二进制（`level_act3autochess_h07_*.bin`、`h08_*.bin`）里路线是 6 行 × 17 列的关卡本地
坐标，而 `tools/import-third-bosses.mjs` 原样写入，并把检查点类型表读错（`APPEAR_AT_POS` 丢弃、`DISAPPEAR` 当成
"patrol"），于是地面怪从 `(1,8)` 高台出生、沿 row0/row1 高台走、在 `(0,1)` 的 `tile_achand` 上漏水，从不进传送门。

`tools/repair-third-boss-routes.mjs` 重新解码官方关卡：棋盘坐标 = 关卡 + `[1,2]`（与 `rowsByKind.boss` 的 13×21
预制体一致：蓝门 `(2,2)`/`(2,18)`、传送入口 `(1,3)`/`(1,17)`、出口 `(2,10)`/`(5,10)`），检查点按 0 MOVE /
1 WAIT_FOR_SECONDS / 5 DISAPPEAR / 6 APPEAR_AT_POS / 8 PATROL_MOVE 映射（与第一、二期的同名路线数据一致），只重写
`act3autochess_h07_*` / `h08_*` 17 个模板的 `routes` / `extraRoutes`（`boss_4` 的非单人模板 `act3autochess_h07_04` 由 `tools/import-third-bosses.mjs --templates` 从官方关卡生成后为 18 个） 并写入 `routeSource` / `routeOffset`；
`import-third-bosses.mjs` 复用同一解码器，重导入不会回退。修后 `h07_09_s` @ `m01`：在 `(2,10)` 传送出口出生 →
走道路 → `(1,3)` 传送入口消失 → `(5,10)` 出现 → 走 `(2,2)` 蓝门漏怪，与第二期 `h07_05_s` 在同类棋盘上的行为一致。

自检：`--check` 同时校验棋盘（所有 WALK 路线的范围、出入口、可走格）；关卡自身地图上是道路、但部分地图的 21 列预制体把它封住的官方中途点共 3 个（分布在 2 个模板：`h07_02_s` 的 `(4,6)`，`h07_08_s` 分支路线的 `(4,12)`/`(4,17)`），列在工具的 `PREFAB_GAP_POINTS` 里（[ASSUMED] 以关卡地图为准，预制体差异属地图层），新增或消失的不一致都会让 `--check` 失败。
验证：`node tools/repair-third-boss-routes.mjs --check`（只比对不写盘，退出码非 0 表示与官方文件不一致）；
`node tools/import-third-bosses.mjs --templates --check`（`boss_4` 的 R14 多人/单人轮指向本期模板、触手装置 alias 可解析、全 boss/hidden `usedBy` 无重复）；
`node --test test/content/third-boss-routes.test.js`（坐标范围与出入口、检查点语义、与一/二期的坐标约定、真跑首领
战场：进传送门、蓝门漏怪、不站不可通行格、首领 `(3,10)`）。

## 2026-11-16：敌人图标 / 战斗模型补登

第三期敌人记录来自本地客户端导入，不经过素材管线所读的研究表（`docs/research/07-assets.json` 没有这几条），所以
`public/assets/spine/enemy/<id>/` 与 `public/assets/enemy/icon/<id>.png` 素材早已在磁盘上，`data/assets.json` 却没有
对应条目：战斗里只能画图标兜底（或干脆空模型）。`tools/repair-third-enemy-assets.mjs` 用素材管线自己的 Spine 读取器
（`tools/assets/spine.mjs` 的 `localSpineMeta`）解析磁盘模型，按生成器的相同字段补登：

- `enemy_10196_ubba_2`（搏命享受者）、`enemy_1424_lrboom`（恶尘源石虫）、`enemy_1435_dsflys`：图标 + 战斗 Spine；
- `enemy_9027_acfnca`（冲击之械）、`enemy_9028_acfncb`（量变之械）：只有图标（fx 单位，客户端没有独立骨架，行为与
  已登记的 `enemy_9029_acfnc` 一致）。

补登后重算 `data/assets.json` 的 `stats.enemies` / `enemiesWithSpine` / `spineModels`；工具只增不改、可重复运行。
回归 `test/content/third-enemy-assets.test.js`（每个三期敌人都有显示条目、磁盘模型能被 pixi-spine 读取、工具无待补项）。
验证：`node tools/repair-third-enemy-assets.mjs --check`。

## 2026-11-15：波次动作重新解码（战斗不出怪修复）

旧导入用第二期关卡结构当模板读取第三期 `level_act3autochess_*.bin`，部分关卡只留下动作列表的前几条（`h02` 7/17、
`h04` 2/21、`h06` 5/25、`07` 8/15），其余记录只写了 `preDelay`（引擎读取的是 `time`），有些 `count` / `routeIndex` 为 null。
后果有两个：

- 丢失的动作里有飞行占位（NF/EF/SF）。`server/match/waves.js` 按行动类型过滤：飞行回合会丢弃所有地面占位动作，模板若已
  没有飞行动作，这一回合就一个敌人都不出（例如 `mode_single_1` 第 5 号种子第 9 回合的 `act3autochess_h02`）。
- 只有 `preDelay` 的动作在引擎里一律按 `time = 0` 处理，整波敌人在第 0 秒一起出现。

`tools/repair-third-wave-actions.mjs` 直接按官方关卡 FlatBuffers 重新解码：根表字段 14 是波次（波表字段 3 是片段、
片段字段 1 是动作），动作的字段 2/3/4/5/6 分别是敌人 key、数量、出场延迟、间隔、路线；路线与中间点仍由
`repair-third-wave-routes.mjs` 的解码器按 `(9,2)` 棋盘偏移转换。它重写 `spawns`（使用引擎的 `time` 字段）、`routes`、
`extraRoutes`、`totalCount`、`slotCounts`，并补齐 `maxPlayTime` / `dp` / `characterLimit` / `moveMultiplier`；19 个普通、
隐藏、训练、联防模板全部来自官方关卡文件，`partial` 转为 false。Boss / 隐秘核心模板（`h07_*`、`h08_*`，带 `tag`）
仍由 `tools/import-third-bosses.mjs` 负责。

## 2026-11-15：冻结构建与版本保存机制

第三期没有可重放的镜像构建：Kengxxiao 的 gamedata 里没有 V3_1 的 `autoChessData`，本期数据来自本地客户端
`activity_table071163`、`level_*.bin` 解码，加上用户提供的 `干员数据/` 和多轮 `tools/import-third-*` / `repair-third-*` 修补，
因此改成**冻结快照构建**，与其他版本共用同一套 profile / `--version` 接口：

- `tools/versions/act3autochess-v3_1.mjs`：`build: { kind: 'frozen', snapshot: 'tools/versions/snapshots/act3autochess-v3_1/' }`；
  `pins` 为 null（不读镜像），`tables` 全 null，`expect` 记录 26 盟约 / 61 盟约牌 / 141 可见普通干员 / 35 功勋等级。
- `tools/versions/snapshots/act3autochess-v3_1/`：16 个构建产物逐字节保存（15 张玩法表 + `tuning.json`），
  `manifest.json` 记录每个文件的 SHA-256、大小、保存日期，以及快照来源（客户端 activity_table、三期关卡 `.bin` 汇总、
  `干员数据/*.json` 汇总）的哈希；数据目录里只留这 16 个文件，导入中间件 `stages.season3.json` / `levels.season3.json`
  移到 `tools/versions/act3autochess-v3_1/`。
- `node tools/build-data.mjs --version act3autochess@V3_1 --offline --out <目录>` 校验哈希后写出快照字节，
  与 `data/versions/act3autochess-v3_1/` 逐字节一致；`test/data-versions.test.js` 的离线重建用例即用这条路径。
- `node tools/versions/snapshot.mjs save|verify|restore|build|list` 是版本保存入口：改完数据 `save` 重新保存，
  `verify` 列出与快照不一致的文件，`restore` 把快照写回数据目录。
- `node tools/check-version-references.mjs act3autochess@V3_1 [--write]` 维护本期的已知引用缺口清单
  `tools/versions/act3autochess-v3_1/reference-gaps.json`（257 条，主要是替补形态尚未补齐）；数据校验测试按清单逐条比对，
  新增坏引用会失败、修好的条目必须从清单删掉。

验证：`node tools/build-data.mjs --version act3autochess@V3_1 --offline --out <tmp>` 后逐文件 `cmp` 全部一致；
`node tools/versions/snapshot.mjs verify act3autochess@V3_1` 通过；`test/data-versions.test.js` 中第三期的
档案/计数/引用检查通过（离线重建用例在普通终端运行，本沙箱的 `spawn` 受限）。

验证：`node tools/repair-third-wave-actions.mjs --check`（只比对不写盘）；`test/content/third-waves.test.js` 覆盖
「每个非 Boss 回合在飞行 / 地面两种抽取下都有敌人」「全部模板使用 `time` 且路线索引有效」「12 个种子的全部模式无空回合」；
`test/sim/third-fly-routes.test.js` 继续验证原生路线与实际飞行转向。修复前同一测试以
`mode_single_1 seed 5 R9 (act3autochess_h02): the wave has no enemies` 失败。

## 2026-11-11：恢复空中单位路线

`tools/repair-third-wave-routes.mjs` 从本地官方 `level_act3autochess_*.bin` 恢复 14 个普通、训练及联防波次模板的 `routes`、`extraRoutes` 和中间路径点。旧导入结果中这些列表为空，导致独立模拟中的飞行单位使用红门直达蓝门的默认路线。

原始普通波次路线以左侧蓝门为 `(0,0)`，按当前 10 张地图统一的蓝门位置转换到棋盘 `(9,2)`；转换同时应用于起点、终点和路径点。以 `act3autochess_03` 为例，飞行路线为 `(9,10)` → `(9,9)` → `(12,9)` → `(12,7)` → `(9,7)` → `(9,5)` → `(12,5)` → `(12,4)` → `(9,4)` → `(9,2)`。Node 与浏览器均验证全部 8 个转折点按顺序经过，最后正常漏入蓝门。`partial` 标记保留，用来表示波次其他尚未补齐的字段。

## 2026-11-11：特质参数恢复与战斗地图修复

`tools/repair-third-garrisons.mjs` 从本地官方 `activity_table071163` 重新读取 335 条特质。第三期特质表第 9 字段是黑板参数列表，旧导入程序把它误读成 `charLevel`，导致参数为空、战斗效果键丢失，获得时的叠层等效果无法执行。现在恢复浮点数、字符串、实际效果键、完整说明和所属棋子；例如 `garrison_111_b` 获得时增加坚守、不屈各 2 层，`garrison_34_b` 增加炎 4 层。范围内敌人被击倒的特质接入死亡事件，并按官方参数执行每场上限。

第三期普通战场的右侧预览区与场景相连。准备期切到战斗期后保留其地形区域，预览敌人仍按战斗视图隐藏；异步加载 3D 棋盘时也使用当前地图的区域配置，避免右侧场景整块消失。

参数恢复与第三期专属机制实现是不同的工作：尚无运行处理器的新增效果仍需后续实现，不能仅凭说明文字或参数已导入认定其完整支持。

数据来源：国服客户端 2026-11-05 热更包（`activity_table` 79.2.0）里 `autoChessData` 与 `AUTOCHESS_SEASON.act3autochess` 的 FlatBuffers 解码结果。

- 赛季：`act3autochess`，赛季名「规程」，`versionInfoDict.V3_1`（startTime 1794124800）
- 注册：`shared/versions.js` 的 `act3autochess@V3_1`，label「第三期上」

## 真实数据

| 文件 | 内容 |
|---|---|
| `bands.json` | **61 个盟约**（id / 中文名 / 图标来自客户端；46 个是本季新增，标了 `partial: true`，其余字段沿用同名旧盟约） |
| `chess.json` | **310 个棋子**：240 个沿用第二期上半的记录并更新了 `isGolden`/`bonds`/`garrisonIds`；70 个新棋子标了 `partial: true`，`charId` 等仍为空 |
| `config.json` | `season=act3autochess`、`seasonName=规程`、`version.id=act3autochess@V3_1` |

棋子的 `season3Status`（精英阶段/等级/技能等级/模组等级）和 `season3Desc` 来自客户端解码，原样保留。

## 占位数据（还是第二期上半的）

`stages / waves / enemies / items / garrisons / effects / choices / bosses / tokens / bonds / factions / tuning / backups` 都是 `act2autochess-v2_1` 的原样拷贝——第三期这些表还没解出来（`charShopChessDatas` 等段没对完）。

所以这个版本现在**能加载、能开局，但战场和敌人还是第二期的**。

## 已知缺口

1. 70 个新棋子缺 `charId`（→ 名字/稀有度/职业/面板都空着）。要补得先解出 `charShopChessDatas` 的 chessId→charId 映射。
2. 第三期的 `stageDatasDict` / `battleDataDict` / `bossInfoDict` 未解，所以没有 m01–m12 的关卡与波次。
3. 模式列表沿用第二期（`mode_training_1` … `mode_multi_hard`）。

## 启用

```
SP_VERSIONS=act3autochess@V3_1
```
（不设置时服务器只跑默认的 act2autochess，不影响现有内容。）

## 2026-11-08 追加：棋子命名 + 关卡模式

### 棋子命名

从客户端的 `charShopChessDatas` 里扫出 **157 组 chessId → charId**（`chess_char_6_diy6_a → char_4179_monstr` 这类），
再用 `character_table`（公开表 2026-11-01）补上 `charId/name/appellation/rarity/profession/subProfessionId/position/nationId`。

- 已命名：**271 / 310**
- 仍未命名：**37**（一部分是新干员，公开表 11-01 还没有；一部分是 `_b` 精锐形态，charId 要从对应的 `_a` 继承但没扫到）
- 未命名的条目保留 `partial: true`，没有瞎填

### 关卡模式（stageDatasDict）

`stages.season3.json`：10 张战场（m01–m06、m09–m12）的模式列表，来自客户端 `stageDatasDict`。
每张图都是同一组 19 个模式：

- **同盟模拟**：`mode_multi_normal` / `mode_multi_hard` / `mode_multi_abyss` / `mode_multi_funny`
- 单人模拟：`mode_single_5` … `mode_single_20`

（所有图的模式列表完全一致，所以"哪些图进哪个模式"要看 `modeDataDict`，不是 stageDatasDict。）

### 还没做

- `battleDataDict` 的波次（同盟模式每张图的回合/波次/敌人）
- `enemyInfoDict` 的敌人属性
- 单人 m01–m12 的关卡数据

## 同盟模拟：进度（2026-11-08 晚）

已完成：

- **模式表**（`modeDataDict`）：4 个同盟模式都有名字与解锁文案
  - `mode_multi_normal` 险境模拟 / `mode_multi_hard` 绝境模拟 / `mode_multi_abyss` / `mode_multi_funny`
  - 条目里还有 `AC-MP-2` 这类代号、背景图、解锁条件文案
- **关卡模式**：`stages.season3.json`（10 张图 × 19 个模式）
- **关卡文件**：从热更包抽出 92 个 `levels/activities/act3autochess/level_*.bin`

没完成（卡住）：

- `battleDataDict` 的"回合 → 波次 → levelId"结构还没定位对。我按"mode_* 键 + 数字键字典"扫到的都是 `modeDataDict` 的条目。
- 92 个关卡文件是**加密/二进制**（不是 LZ4AK、不是明文 JSON），还没找到解包方式。
- 不过 `activity_table` 里内嵌了带敌人 id 列表的关卡数据表（例如 `level_autochess_enemy_data` 里有 `enemy_1422_lrsldr` 等 8 个敌人 + 权重/颜色字段），这条路可能比解关卡文件更直接。

## 关卡文件格式破了（2026-11-08 晚）

之前以为 92 个 `level_*.bin` 是加密的，其实**和 gamedata 表同一种格式**：128 字节签名块 + FlatBuffers。

- `level_act3autochess_01.bin` 解出来是 22 个字段的表，`f3 = "chernobog"`（地图主题），里面有 tile 名（`tile_road`/`tile_end`）、坐标、敌人编成等
- 通用解码能出 66 KB 的结构，但字段名还是位置键（`f0/f1/…`）

**下一步**：拿第二期的关卡 JSON（镜像里 `levels/activities/act1autochess/level_act1autochess_01.json`）当 schema 模板，
把第三期关卡按同样字段顺序套出来——这样"回合 → 波次 → 敌人"就能落地。

## 关卡清单

`levels.season3.json`：52 个 levelId

| 类别 | 数量 | 说明 |
|---|---|---|
| normal | 7 | `level_act3autochess_01`–`07` |
| escaped | 2 | `_escaped_multi` / `_escaped_single` |
| hidden | 22 | `h01`–`h06`、`h07_01`–`h07_11`、`h08_01`–`h08_06` |
| single | 16 | 上面带 `_S` 的单人版 |
| training | 4 | `tr01`–`tr04` |
| enemy-data | 1 | `level_autochess_enemy_data` |

（同盟用不带 `_S` 的，单人用 `_S` 的——和第二期一致。）

## 波次：第一版（2026-11-08 夜）

用第二期关卡 JSON（`level_act1autochess_01.json`，22 个顶层键）当 schema 模板，把第三期 92 个关卡 flatbuffer 套出来，
产出 `waves.season3.json`：

- **19 / 92 个关卡**解出了敌人编成（含 7 张普通图 01–07、escaped、h01–h04/h06、tr01–tr04）
- 其余 73 个（h07/h08 系列、mXX 子关）结构不同（走 `branches`），模板没覆盖到，`actions` 为空

样例（`level_act3autochess_01`，回合 1）：

```json
{"bgm":"chernobog","waves":1,"actions":[
 {"key":"enemy_1007_slime","count":2,"preDelay":3,"interval":5},
 {"key":"enemy_1422_lrsldr","count":2,"preDelay":12,"interval":3,"routeIndex":1},
 {"key":"enemy_1005_yokai","count":2,"preDelay":12,"interval":3,"routeIndex":2}]}
```

字段含义（对齐第二期关卡 JSON）：`key`=敌人 id、`count`=数量、`preDelay`=出场延迟、`interval`=间隔、`routeIndex`=路线。

## 下一步

1. 用第二期 `h07_01` / `m01_sub_01` 这类带 branches 的关卡 JSON 当模板，把剩下 73 个补上；
2. `battleDataDict` 的回合 → 关卡映射还没解（决定"第 N 回合打哪张图"）；
3. 敌人属性（`enemyInfoDict` / 关卡 `enemyDbRefs`）。

### 补充（同夜）：branches 模板也试了

用第二期 `level_act1autochess_h08_01.json`（带 `branches`、wave 字段更全）当模板又跑了一遍 92 个关卡，
结果还是那 19 个有动作——说明剩下 73 个不是"模板不够全"，而是**关卡表本身的字段布局不同**
（`waves` 解出来是对象而不是数组，`routes` 也一样，像是中间插了字段）。

**同盟可用进度**：普通关 01–07 + `escaped_multi` + h01–h04 + h06 已有敌人编成；
缺 h05、h07_*、h08_*（这 3 组是后期波次）。

下一步要么逐关卡对槽位（把每个关卡的 vtable 槽位和二期同名关卡比对，找出插入点），要么等镜像更新。

### 单关卡调试结论（h08_01）

对比 `level_act3autochess_01`（能解）和 `h08_01`（不能解）的根表槽位：

```
01    : 0:table[13] | 3:str=chernobog | 5:table[2] | 10:vec[3] | 11:vec[2] | 13:vec[7] | 14:vec[1] | 15:vec[2] | 16:table[4] | 17:table[4]
h08_01: 0:table[13] | 3:str=act2mainss_boss1 | 5:table[2] | 10:vec[37] | 11:vec[9] | 13:vec[13] | 14:vec[1] | 15:vec[9] | 16:table[4] | 17:table[4]
```

**根表布局完全一致**（22 个槽位、类型相同），所以之前"中间插了字段"的猜测是错的。

差别在 `waves` 里：h08_01 的 waves 是 1 个元素、元素表有 4 个字段，但解码器在这个子表上返回 null
（模板里的 wave 形状对不上，或者 vtable 校验把它判掉了）。所以问题在 wave 子结构，不在根表。

下一步：不用模板，直接按"4 字段 wave + fragments/actions"手写这段解码。

## 按项目 schema 合并（2026-11-08 夜）

不再用 sidecar 文件，直接写进项目自己的三个数据文件（结构对齐 `act2autochess-v2_1`）：

| 文件 | 现状 |
|---|---|
| `stages.json` | 23 条 = 二期 13 条 + **第三期 10 条**（`act3autochess_m01`–`m12`，带 `modes`；`rows/tiles/size` 还是空的，标了 `partial: true`） |
| `waves.json` | 57 条 = 二期 38 条 + **第三期 19 条**（`act3autochess_01`–`07`、`escaped_*`、`h01`–`h04`/`h06`、`tr01`–`tr04`，带 `spawns`；`routes/dp` 等标了 `partial`） |
| `enemies.json` | 还是二期的（第三期敌人属性没解出来） |
| `chess.json` / `bands.json` | 第三期真实数据（271 个棋子已命名、61 个盟约） |

样例（`waves.act3autochess_01`）：

```json
{"id":"act3autochess_01","kind":"normal","bgm":"chernobog",
 "spawns":[{"key":"enemy_1007_slime","count":2,"preDelay":3,"interval":5,"routeIndex":null}, …],
 "totalCount":6,"partial":true}
```

中间产物（140MB 的 waves.season3.json、369MB 的解码缓存）已删，目录回到正常大小。

## 干员/盟约修正（2026-11-08 深夜）

**问题原因**：`chess_char_X_YY` 的编号是**每期重排**的。我之前按 id 把第二期的 240 条记录套到第三期，
结果名字来自第二期、盟约来自第三期，两边对不上，数量也不对。

**修正**：`chess.json` 整表按第三期重建——

- 名字/稀有度/职业：来自第三期 `charShopChessDatas` 的 `chessId → charId`（槽位 5），再查 `character_table`
- 盟约：用 PRTS「卫戍协议·规程/PRTS盟约记录」按干员反查（244 条命中，`bondsSource: "wiki"`）；
  没查到的 66 条保留客户端解码值并标 `bondsSource: "client"`（未核实）
- 精锐形态（`_b`）与本体同名同盟约；DIY 占位（`_diy`）标记隐藏、不计入干员数

**盟约表**：补了第三期新增的 4 个（`lethaniaShip` 莱塔尼亚、`ursusShip` 乌萨斯、`iberiaShip` 伊比利亚、`docShip` 聚合），
`bonds.json` 27 条，棋子里引用的盟约 **0 个未解析**。

当前：310 条棋子 / 286 可见 / 282 有名字。

## 特质（garrison）补齐（2026-11-08 深夜）

客户端的 `garrisonDataDict` 解出 **335 条特质定义**（desc / eventType / effectKey / charLevel / descRaw），
第三期棋子里引用、但 `garrisons.json` 里没有的 **157 条**已补进去。

现在：`garrisons.json` 386 条，棋子引用的 **329 个 garrison id 全部能解析**（之前缺 154 个，UI 上就是"特质空白"）。

例：`chess_char_4_01_a`（余）→ `garrison_08_a` → "技力自然恢复速度+0.15/秒"。

### 还没对上的

- 棋子记录里缺 `trait` 字段（分支特性，如"能够阻挡三个敌人"）。`character_table` 的 `phases` 里没有这个字段，得另找来源（`char_master_table` / `uniequip_table`）。
- 客户端里每个棋子还有一段 `desc`（如"<战斗中>…【莱塔尼亚】【精准】层数+2"），和 garrison 的 desc 不是一回事；哪一个是界面上的「特质」，需要按游戏实际显示确认。

## 原型干员 / 持有干员

游戏里未持有该干员时回退到**原型干员**（固定养成状态），已持有则用玩家自己的练度。
项目数据里对应的是棋子的 `backup` 字段（`{charId, tmplId, skillIndex, uniEquipId, potRank}`）。
第三期这 310 条目前 `backup` 是空的——客户端 `charShopChessDatas` 的条目里有两组 `charId + uniequipId`（原型 / 持有），
但还没确认哪组是原型，所以没填。

### 特质字段（2026-11-08 深夜，已确认）

游戏里调度中心显示的「特质」= 棋子记录里的 `desc`（带【盟约】层数那段），不是 garrison 的 desc。
已写入棋子的 `trait`：

```json
"trait": {
  "desc": "<战斗中>攻击范围内每有一名敌人被击倒使已激活的【莱塔尼亚】【精准】层数+1（每回合至多叠加8层）",
  "descRaw": "<战斗中>…层数<@ba.vup>+1</>（每回合至多叠加8层）",
  "bb": {}, "bbStr": {}, "rangeGrid": null, "moduleDesc": null
}
```

- `desc`：去掉 `<@ba.*>` / `</>` 后的可读文本，保留 `<战斗中>` 这类触发标签
- `descRaw`：原样（带颜色/数值标签）
- 已填 **289 / 310**（其余 21 条客户端里就没有 desc，多为 DIY 占位）

### 特质修正（2026-11-08 深夜，根因）

界面上的「特质」区块 = **garrison 记录**（`GarrisonBlock`：`eventTypeIcon` 图标 + `eventTypeDesc` 标签 + `descRaw` 文本）。

问题出在 **garrison id 也是每期重排的**：第二期的 `garrison_08_a` 是"技力自然恢复速度+0.15/秒"，
第三期的 `garrison_08_a` 才是"…【莱塔尼亚】【精准】层数+1…"。我之前只补缺失的、保留了二期的同名记录，所以显示错。

**修正**：`garrisons.json` 整表按第三期重建（335 条），二期只保留第三期没有的 51 条，共 386 条。

验证（余 / `chess_char_4_01_a`）：

```
garrison_08_a  icon_bond  持续叠加  <战斗中>攻击范围内每有一名敌人被击倒使已激活的【莱塔尼亚】【精准】层数+1</>（每回合至多叠加8层）
```

和游戏里截图完全一致。

同时把之前误填进棋子 `trait` 的那段（那是"特性"字段，不是特质）清空了。

## 按官方干员列表重建（2026-11-08 深夜）

第三期的干员列表在 `charShopChessDatas`（**312 条**，比 `charChessDataDict` 的 310 多 `chess_char_4_28_a/b`）。

每条里有两组干员，正是"原型 / 持有"的机制：

| 槽位 | 含义 |
|---|---|
| 0 | chessId |
| 1 | goldenId（精锐形态） |
| 2 / 3 | 阶 / 序号 |
| **5** | **本体干员 charId** |
| 8 | 本体模组 uniequipId |
| **9** | **原型干员 charId**（预备干员，未持有时的回退） |
| 12 | 原型模组 uniequipId |

例：`chess_char_6_20_a` → 本体 `char_4193_lemuen`（蕾缪安），原型 `char_611_acnipe`（Stormeye，预备干员-狙击）。

**重建结果**：312 条 / 284 有名字 / 288 带 `backup`（原型）/ 特质走第三期 garrison（329 个引用全部可解析）。

```json
"chess_char_6_20_a": {
  "name": "蕾缪安", "charId": "char_4193_lemuen",
  "backup": {"charId": "char_611_acnipe", "uniEquipId": "uniequip_002_acnipe", "skillIndex": 1, "potRank": 0},
  "garrisonIds": ["garrison_..."], "bonds": ["..."], "bondsSource": "wiki"
}
```

未命名的 28 条：10 个 DIY 占位 + 新干员（公开表 11-01 还没有，如 `char_618_acrbot`）。

## 盟约改用客户端（2026-11-08 深夜）

PRTS 的「规程/盟约记录」还是第二期内容，不能用作第三期盟约来源——之前那版按 wiki 填的盟约作废。

**新来源**：第三期 `bondInfoDict`（27 个盟约，含 `powerIdList`），按干员的 `nationId`/`groupId` 反查：

```
sargonShip.powerIdList = ["sargon"]  →  nationId=sargon 的干员挂 sargonShip
```

- `bonds.json` 按第三期重建：27 个（聚合 / 莱塔尼亚 / 伊比利亚 / 乌萨斯 / 奥术 / 绝技 / 独行 / 协防干员 / 灵巧 / 助力 / 迅捷 / 不屈 / 奇迹 / 突袭 / 坚守 / 精准 / 调和 / 远见 / 投资人 / 卡西米尔 / 叙拉古 / 阿戈尔 / 拉特兰 / 谢拉格 / 维多利亚 / 萨尔贡 / 炎）
- 艾丝黛尔 → `sargonShip`（萨尔贡）✓

**缺口**：目前只匹配到"国家盟约"（13 个被用到）。"战斗风格盟约"（迅捷/精准/坚守/灵巧…）还没有映射来源，所以部分干员的盟约数量会比游戏里少。

## 特质错位的根因（2026-11-08 夜，已修）

游戏截图：艾丝黛尔（精锐）特质 = `<战斗中>每次开启技能时使已激活的【萨尔贡】层数+2（每回合至多叠加4层）`
而我们的数据给的是"转化2层【乌萨斯】"。

**原因**：`charChessDataDict` 里"键 → 记录"整体**错开了一个棋子编号**（错位 2 条 a/b 记录）。
所以每个干员都拿到了隔壁干员的特质/驻守/描述。

**修正**：按排序把记录整体前移一个棋子（`rec[key_i] = dec[key_{i+2}]`），再和 `charShopChessDatas` 的身份信息拼。

现在：

| 形态 | 特质 |
|---|---|
| 初始 | `<战斗中>…【萨尔贡】层数+1（每回合至多叠加2层）` |
| 精锐 | `<战斗中>…【萨尔贡】层数+2（每回合至多叠加4层）` |

和游戏截图逐字一致；盟约 = 萨尔贡。

327 个 garrison 引用全部可解析。

## 重做完成：从客户端直接解出第三期（2026-11-08 深夜）

**方法**：不再按位置猜字段，改成按**内容特征**定位。在 `activity_table071163` 里找到第三期的赛季数据块（37 个字段），
用"某个字段的值是以 `chess_char_` / `garrison_` / `*Ship` / `mode_` 开头的字典"来锚定每个槽位：

| 槽位 | 内容 | 条数 |
|---|---|---|
| 0 | modeDataDict | 26 |
| 2 | charChessDataDict（chessId→baseId） | 426 |
| 6 | stageDatasDict | 10 |
| 19 | bandDataListDict | 61 |
| 20 | bondInfoDict | 26 |
| 21 | garrisonDataDict | 335 |
| **27** | **棋子记录**（bondIds / garrisonIds / desc / status） | **310** |
| **28** | **charShopChessDatas**（charId / 模组 / 原型） | **155** |
| 33 | bossInfoDict | 16 |
| 34 | enemyInfoDict | 93 |

棋子记录 11 个字段：`chessId, identifier, isGolden, status, upgradeChessId, upgradeNum, ?, ?, bondIds, garrisonIds, desc`。

**验证**：用游戏截图逐条对——

- 一阶 19 人：折桠 艾丝黛尔 幽灵鲨 野鬃 慕斯 角峰 灰喉 深靛 卡达 摆渡人 夏栎 杰克 霜叶 拜松 褐果 烈夏 陨星 拉普兰德 地灵 → **和游戏完全一致**
- 二阶 24 人：折光 承曦格雷伊 星源 蓝毒 泡泡 莎草 雪猎 砾 复奏 奥斯塔 Miss.Christine 哈洛德 云迹 蛇屠箱 波登可 锡人 宴 渡桥 矩 星极 瑰盐 真理 铸铁 安哲拉 → **完全一致**
- 艾丝黛尔：`chess_char_1_02_a`，盟约 萨尔贡+独行，特质 `<战斗中>…【萨尔贡】层数+1（每回合至多叠加2层）`，精锐 +2（至多4层）→ **和截图逐字一致**

**当前数据**：棋子 310（284 有名字）/ 盟约 26 / 特质 335 / 盟约牌 61 / 关卡 10。

## 干员持有 / 替补（原型）补全（2026-11-08 深夜）

「干员持有」页只列**官方替补是另一个干员**的棋子（`isDroppableChess`），第三期共 **67 个**。
之前全部显示"无替补数据"，原因是三处：

1. `chessType` 缺失 → 加了 `NORMAL`/`PRESET`（有 charShopChessDatas 条目的为 NORMAL）
2. `status` 是数字键（`{0,1,2}`）→ 规范成 `{phase, level, skillLevel, equipLevel}`
3. `backups.json` 里没有第三期单位 → 重建

**backups.json**：13 个替补干员（Pith / Sharp / 郁金香 / Stormeye / Misery / 预备干员-近卫·重装·术师·医疗·狙击·先锋…），
每个带 `standsIn`（它替哪些棋子出场）和 `forms`（按棋子养成状态取属性）。

验证：67 / 67 都能解析，例如 `瑕光 → 预备干员-重装`（TANK）。

已知差异：各阶数量（3阶5 / 4阶22 / 5阶22 / 6阶18）和游戏截图（6 / 23 / 20）略有出入，待核。

## 2026-11-10 策略、装备、敌人资料合并

来源：用户提供的 `干员数据/`。可重复运行 `node tools/import-third-content.mjs`；校验运行 `node tools/check-third-content.mjs`。

- 61 个策略：按本地客户端解码表匹配策略 ID 与效果 ID，补齐名称、说明及图标；44 张用户提供的策略图片已登记。
- 116 条装备：按 trapId、品质及 effectKey 对齐，修正跨赛季复用装备编号造成的名称、图片及效果错配。组合装备引用也按 trapId 重映射。原有三期表备份保存在 `.cache/third-content-backup/`。
- 93 个三期敌人：合入所提供的名称、属性与图鉴能力文字；保留关卡仍引用的其他敌人记录。
- 补下载 58 张装备或敌人图标；校验 270 处图片引用通过，浏览器素材请求及脚本无错误。

数据展示覆盖不等于战斗机制全部实现。合并报告 `docs/research/third-content-import.json` 中仍有 44 个策略、47 条装备缺少完整效果黑板，需要进一步确认或实现其特殊机制。资料说明中的新增敌人技能、召唤及 AI 参数缺口仍存在；此次未从自然语言杜撰参数。装备缺少可复用完整模板时使用原有等级价格规则，并保留 partial 标记。

## 2026-11-10 三个新增领袖

## 2026-11-10 独立模拟规程等级 1–20

按用户最终要求开放 20 级。`tools/import-third-modes.mjs` 读取 `干员数据/s3_modes.json`，接入等级名称、代号、颜色、认证获取效率、模拟强度、准备时间、已有波次引用和每模式 Boss 血量。第 1–4 级无隐秘核心；第 5–20 级保留隐秘核心入口。等级选择发送具体编号至服务器，其他赛季仍使用原有难度。

UI：右侧滚动等级列表与当前选择高亮、左侧舰船、底部等级/认证获取效率/模拟强度；选择 13 级为 145% / +12，20 级为 150% / +19。没有额外伪造帐号解锁进度。

属性倍率已按用户要求沿用 `干员数据/band_effects.json`：`aceffect_enemy_3` 每层攻击 ×1.11、生命 ×1.20；保留兼容难度层的初始效果对应关系（1–8 级用 `aceffect_enemy_5`：攻击 ×0.70、生命 ×0.75；9–20 级用 `aceffect_enemy_4`：攻击/生命 ×0.80）。从原始 `kAtk/kHp` 重新计算，避免反复导入叠乘。认证获取系数不参与敌人属性计算，Boss 共享血池继续使用逐等级血量表。

资料 `S3-MODES.md` 明确注明三期逐回合触发表尚未解出，因此**回合叠加时点及等级到兼容难度层的映射仍沿用现有规则**。已读入补给线（×1.08 / ×1.30）与急行军（×1.30）的来源数值，但未给独立模拟虚构触发时点；高阶攻坚装备也未按名称猜测触发等级。缺少已适配三期波次的回合保留兼容波次。每个模式的 `enemyScaleSource` 记录来源与这一限制。

验证：`node tools/check-third-modes.mjs`；`BOSS_CHECK_BROWSER` 指定浏览器后运行 `node tools/check-third-modes-browser.mjs`（测试服务器 3019）。预览：`docs/research/third-protocol-level-{1,13,20}.png`。

### 新增领袖接入记录

2026-11-10 Boss 休整场地修正：渲染器按休整镜头选择 Boss 场景 `sub_03`，切回普通休整恢复 `sub_01`。服务端 `buildDeployMap` 与客户端 `deployMap` 都先选取部署区域对应的地图变体，再转换棋盘坐标，避免普通地图中已清空的 Boss 行导致无法部署。验证覆盖 10 张地图的左右部署场及渲染器的普通/Boss/右半场切换，浏览器验证工具为 `tools/check-third-boss-field-browser.mjs`。

- `boss_12` 假想敌：茧、`boss_13` 假想敌：鳍、`boss_17` 矩兽：补齐敌方资料、说明、图鉴能力、头像及 Spine 模型。
- 从本地客户端解码 `h07_09 / h07_10 / h07_11` 的单人和多人六套波次、路线、护卫和分支，并接入三期六种常规模拟模式的最终攻势抽取池。其他赛季不变。
- 茧：每场地优先攻击当前生命最高的三名干员；每损失 25% 生命获得限时物法闪避；淤困捕食生成可被摧毁、会自损的淤困之茧，解除缠缚时恢复攻击、阻挡和技能。
- 鳍：法术普攻及神经损伤；未被阻挡时获得减伤盾，被阻挡后消耗盾并强化下一击；离子环波造成范围法术伤害与神经损伤。
- 矩兽：异常状态时长缩短，移动/停止时切换减伤；周期践踏、被阻挡时的额外冲击、首次半血强化，以及被击倒或漏入目标点时的清场与全场冲击。
- 当前接入的是**最终攻势普通版本**；茧、鳍的隐秘核心强化版本最初未注册（2026-11-12 已补齐，见下节）。淤困之茧没有独立公开头像时沿用茧的头像。

导入：`node tools/import-third-bosses.mjs`。机制与六套波次模拟校验：`node tools/check-third-bosses.mjs`。浏览器校验：`node tools/check-third-bosses-browser.mjs`（`BOSS_CHECK_URL` 指向测试服务器，可通过 `BOSS_CHECK_BROWSER` 指定浏览器）。来源记录在 `docs/research/third-boss-import.json`，图鉴及模型预览为同目录的 `third-boss-preview.png`、`third-boss-models.png`。

## 2026-11-12 第三期战斗特效补入

从本机国服客户端（`26-10-20-11-10-38-04170990`，含热更目录 `Arknights_Data/PersistentData/Bundles`）用
`tools/local-extract/extract.py --only fx --fx-set used --fx-add-only --fx-jobs 1` 补齐第三期单位的官方战斗特效：

- `public/assets/local/fx/`：新增 683 个特效预制体、1027 张贴图、254 个网格（索引 617 个单位），
  `data/local-fx.json` 同步更新为 10455 条文件记录。
- 三个新增领袖 `enemy_9035_acspider` / `enemy_9037_aceel` / `enemy_2124_dyjsfg` 与召唤物
  `enemy_9036_acweb`（无独立模型，仅受击特效）已进入 `index.units`；它们的技能
  Net / Discharge / PowerAtk / ShieldGen / CombatAoe 的特效窗口由 `render/vfx` 按施放事件播放。
- 为读取热更包，`tools/local-extract/fx.py` 增加可选覆盖层 `AK_OVERLAY_BUNDLES`（默认关闭）与
  `--fx-jobs 1` 的单进程导出路径；不设置环境变量时行为不变。

验证：`node tools/check-third-bosses.mjs`（三个领袖与六套原生波次）、`node tools/check-third-modes.mjs`
（20 级规程与领袖血量）。浏览器校验脚本需要本机 Chrome，当前沙箱禁止子进程启动浏览器，未运行。

## 2026-11-12 隐秘核心领袖（boss_15 / boss_16）

`tools/import-third-bosses.mjs` 现在同时导入第三期的两位隐秘核心领袖，并在既有隐秘核心卡池（boss_8/9/10）之上
追加本期的两位：

| Boss | 敌人 ID | 原生关卡（多人 / 单人） | 血池 FUNNY / NORMAL / HARD / ABYSS |
|---|---|---|---|
| `boss_15` 假想敌：茧 | `enemy_9035_acspider_2` | `act3autochess_h08_05` / `_s` | 567,720 / 1,892,400 / 4,731,000 / 7,885,000 |
| `boss_16` 假想敌：鳍 | `enemy_9037_aceel_2` | `act3autochess_h08_06` / `_s` | 444,600 / 1,482,000 / 3,705,000 / 6,175,000 |

- 数据来源：本地客户端 `activity_table071163` 的 `bossInfoDict`（血池、权重）、`h08_05/06` 关卡
  （波次、路线、护卫）、`enemy_handbook_table`（图鉴）与 `enemy_database`（`_2` 的属性/技能/黑板）。
- 卡池：第三期 `mode_multi_*` 与 `mode_single_5…20` 的 `hiddenBossWeights` 在保留既有隐秘领袖（boss_8/9/10，权重 50/40/40）的同时，
  追加两位各 10；`hiddenRound`（15）的 `bossTemplates` 指向各自的 h08 关卡（旧的 8/9/10 条目原样保留）。规程 1–4 仍无隐秘核心。
- 美术：茧的完全体在客户端有独立骨架 `enemy_9035_acspider_2`（816×816，预乘贴图）；
  鳍的完全体复用 `enemy_9037_aceel` 的骨架与图集，`assets.json` 中指向基础模型。
- 机制（`server/sim/content/thirdBosses.js`）：茧的 4/8 目标、80 % 闪避、Net 3/6 目标由 `_2` 黑板自动生效，
  另加攻击中毒（50 / 5 s）与【悲惨之雨】（25 s、每 0.5 s 75 真实伤害、攻速 −50）；鳍的护盾 70 % / 1.75 倍、
  链式攻击（2 跳、0.75 衰减、1.5 格）、连续目标充能（每层 +20 % 攻击与 +1 跳，上限 5）与 30 s 雷暴。
  `[ASSUMED]`：酸雨覆盖全部场地、毒为法术伤害、链跳次数上限与雷暴目标选取按“最密集的一簇”实现，
  这些细节官方文本没有给出完整数值；实现处均有注释。
- 验证：`node tools/check-third-bosses.mjs` 现在覆盖 5 位领袖、10 套原生波次，以及隐秘核心的
  酸雨/中毒/链跳/雷暴断言；`node tools/check-third-modes.mjs` 保持 20 级规程通过。
- 浏览器校验：`node tools/check-third-bosses-browser.mjs`（需要本机 Chrome 与 3019 测试服务器）。

## 2026-11-19 三期领袖的受击区与「淤困之茧」的显示

来源：上游 0.4.0 正式版（本机 `../Stronghold-Protocol`，CHANGELOG 0.4.0 §37.218「规程的假想敌·茧、假想敌·械改为 5×3
受击区，后兽改为 3×3」）与该版本的三期敌人记录、素材清单。修复 `node tools/repair-third-boss-visuals.mjs`（`--check` 幂等）：

- `hitArea`：`enemy_9035_acspider` / `_2`（茧）与 `enemy_9029_acfnc`（械）补上巨型单位统一的
  `{ w: 4.95, h: 2.95, dx: 0, dy: 1 }`（5×3 格）；`enemy_9037_aceel` / `_2`（鳍）与 `enemy_2124_dyjsfg`（矩兽）
  按上游不是巨型单位，不带受击盒。引擎 `server/sim/body.js` 与客户端拾取读同一字段，修复前领袖只占 1 格。
- `attackAnim`：由 `data/assets.json` 的骨架片段回填（茧 `Attack` 1.9 s / 命中 0.567 s，鳍 1.367 / 0.967，
  矩兽 1.5 / 0.6）；械的模型只在本地客户端、清单没有片段，按上游记录补 `A_Attack`（3.333 s / 0.733 s）。
- `summons`：茧登记 `enemy_9036_acweb`、械登记 `enemy_9027_acfnca` / `enemy_9028_acfncb`——客户端权威战斗只允许
  记录里列出的内容召唤（`server/match/fields.js`）。`spine` 也显式写出。
- 「淤困之茧」`enemy_9036_acweb` 自己的骨架只在客户端，清单用 `spineAliasOf` 借茧的骨架，此前按领袖原尺寸画成
  第二只巨型茧。现给它 `modelScale: 0.25` 并在客户端 `ALIAS_TINT` 里加丝茧色（`[ASSUMED]` 外观）。
- 模型体积：与上游是同一份骨架（逐字节相同）且上游也没有 `modelScale`，因此领袖的视觉尺寸与上游一致；
  此前的「过大」来自那只等大的茧副本。
- 验证：`node --test test/content/third-boss-visuals.test.js`（6 用例）、`node tools/check-third-content.mjs`、
  `node --test test/data-versions.test.js`，然后 `node tools/versions/snapshot.mjs save act3autochess@V3_1`。
