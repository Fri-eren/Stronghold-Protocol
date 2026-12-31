# 新增自选干员（2026-11 卡池）：塔露拉 / 冻河 / 国度

本安装包在官方「卫戍协议：盟约」数据之外，加入了三名 2026-11-01 上线的新干员，作为**自选编队（自选池）**的可选干员：

| 干员 | charId | 星级 | 职业 · 分支 | 盟约 | 来源 |
|---|---|---|---|---|---|
| 塔露拉 | `char_4247_oxi` | 5★ | 近卫 · 本源近卫 | 奥术 / 协防干员 | 限定寻访「将雪投火」 |
| 冻河 | `char_4244_tocka` | 5★ | 辅助 · 游击手 | 协防干员 | 标准寻访 |
| 国度 | `char_4246_dminon` | 5★ | 特种 · 伏击客 | 协防干员 | 活动「时间啊，向前！」 |

进入 **干员调配 → 自选编队**，在 5 阶 / 6 阶自选槽里点“选择干员”，即可看到三人（带「已持有」标记与盟约图标），
可任选三个技能；国度在精锐（6 阶槽 / 精锐形态）时还可选模组「空瓶罐们」。

## 做了什么

1. **数据**（`data/backups.json`）：三人的 `units` 记录（E2 Lv1 rank4 / E2 Lv60 rank7 模组1级 / rank7 模组3级 三套形态）、
   `diy.operators` 与 `diy.ownedPool` 条目。面板取自 PRTS（精英化满级值 + 信赖 + 潜能），E2 Lv1 取 E1 满级值、
   E2 Lv60 按 E2 阶段线性插值（官方同款线性成长）。
2. **美术**（`public/assets/`，从本机《明日方舟》PC 客户端解包）：
   - 头像 E0/E2：`char/avatar/char_4247_oxi(_2).png` 等；
   - 立绘：`char/portrait/*_1.png`、`*_2.png`；
   - 战斗 Spine（Front/Back，含 Idle/Attack/Skill_1..3/Start/Die 等动作）：`spine/op/<charId>/{front,back}/`；
   - 技能图标：`skill/skchr_oxi_1..3.png`、`skchr_tocka_1..3.png`、`skchr_dminon_1..3.png`；
   - 分支图标：`prof/sub/primguard.png`（本源近卫）、`prof/sub/supportiveranger.png`（游击手）。
3. **清单**：`data/assets.json` 增加三人的 `chars` 条目（含 Spine 的 anims / animations / hits / 动作时长）与 9 个技能图标。
4. **官方特效**：`public/assets/local/fx/` + `data/local-fx.json` / `fx/index.json` 由本机客户端提取，三人的
   攻击/技能特效（`oxi_*`、`tocka_*`、`dminon_*` 共 60 个 prefab）已入库并按 charId 索引，战斗里会自动播放。
5. **技能实现**（`server/sim/content/kits/ops/op-*.js`）并注册进 `server/sim/content/kits/index.js`：
   - 塔露拉：灼燃损伤 + 【怒火】增伤、灼燃爆发后的“足迹”、S1 恐惧、S2 受击反打、S3 “簇火”引导；
   - 冻河：触发型效果（屏障 + 反击晕眩 / 攻速 / 技力）、S3 四目标物理晕眩；
   - 国度：“国度”地形（攻速削减 + 每秒法术伤害）、离场爆发、S2 禁闪避、S3 国度扩散。

## 已知取舍（[ASSUMED]）

- 塔露拉、冻河在 PRTS 上暂无模组，因此自选槽的模组项只有“不装备模组”。国度只有「国度证章」与「空瓶罐们（AMB-X）」。
- 攻击范围 `y-3`（国度 S2）在数据表里没有现成网格，按其“扩大”语义用 y-1 外扩一圈近似；
  `3-18`（冻河）取自客户端数据里同范围编号的干员。
- 「触发型效果」在引擎里没有通用实现，由冻河 kit 内部按 PRTS 备注实现；极端交互（多冻河互相转移、技能自动开启的完整语义）做了简化。
- 三人均为 5★，而官方自选池的“已持有”列表原本只列 6★；这里按你的要求把它们放进了自选池（`ownedPool`），
  不影响原有干员。
- 非中文语言包没有这三人的译文，切到其他语言时显示中文原文。
## 验证

```sh
# 数据：4 个槽位 × 3 技能 × 各自形态/模组 全部能合成出记录（30 例）
node .author/verify-data.mjs

# kit：三名干员都注册且三技能齐全
node .author/kit-lint.mjs

# 战斗：3 人 × 3 技能 × 普通/精锐 × 模组 = 33 场，全部非 generic、无异常、不变量成立
node .author/smoke.mjs

# 技能确实释放并造成伤害（含塔露拉的元素损伤、国度各模组）
node .author/cast.mjs

# 各自的细项测试：塔露拉 15 例 / 冻河 9 例 / 国度 1023 项断言
node .author/test-oxi.mjs && node .author/test-tocka.mjs && node .author/test-dminon.mjs
```

结果：数据 30/30、smoke 33/33、cast 24/24、三人细项测试全过；服务器 `PORT=3999 node server/index.js`
启动无报错，`/sim/content/kits/ops/op-*.js` 与 `/assets/...` 均可正常取到。

> 说明：`node tools/doctor.mjs` 的“文件校验 MANIFEST.json”会报 1 个文件不一致（`data/backups.json`）——
> 这是本安装改过数据文件的正常结果，不影响启动（只有安装了待应用的更新包时才会校验并拒绝启动）。
## 2026-11-04 补：战斗语音 + 塔露拉技能特效

### 战斗语音（从本机客户端解包）

三名干员原来没有任何语音，现按 PRTS「语音记录」的语音编号从客户端
`Arknights_Data/PersistentData/Bundles/audio/sound_beta_2/voice_cn/<charId>.ab` 提取：

| 槽位 | 语音 | 说明 |
|---|---|---|
| `select` | CN_021 / CN_022 | 选中干员 1 / 2 |
| `skill1`–`skill4` | CN_025–CN_028 | 作战中 1–4 |
| `start` / `faceEnemy` / `place` | CN_019 / CN_020 / CN_023–024 | 行动出发 / 行动开始 / 部署 |
| `resultFour`…`resultLose` | CN_029–CN_032 | 四星 / 三星 / 二星 / 失败 |

文件在 `public/assets/audio/voice/cn/<charId>/cn_0NN.wav`（客户端原本是 FSB，UnityPy 解出 WAV，未再压 mp3），
清单写进 `data/assets.json` 的 `audio.voice[charId]`。语音语言选日语/英语时没有该语言的录音，会按既有规则回落到中文。

### 塔露拉技能特效

原来的客户端特效提取漏了她 S3「簇火」的命中与拖尾两个 prefab（技能通过姿态 buff 的弹道生成，索引抓不到），
而 S1/S2 的命中效果也没有被绑定到 kit 的 fx 上，所以在对局里看起来“技能没有特效”。现已：

1. 从客户端补提取 `oxi_skill_03_hit_01`、`oxi_skill_03_trail_01`（以及冻河 12 个、国度 1 个漏掉的 buff / hit 特效）；
2. 在 `public/js/render/vfx/skills.js` 的 `FX_BINDINGS` 里给 `skchr_oxi_1/2/3` 增加绑定：
   S1 的 `aoe` → `oxi_skill_01_hit_01`；S2 的 `aoe` → `oxi_skill_02_hit_01`；
   S3 的 `beam` → `oxi_skill_03_trail_01`、`aoe` → `oxi_skill_03_hit_01`。

绑定只在技能持续期间、官方特效开启时生效；哪怕官方特效关掉，kit 自带的 beam / aoe / zone 仍会画出来。
官方特效只在 3D 棋盘上绘制（设置里的「官方特效」），2D 棋盘只显示程序化特效——如果看不到官方特效，先确认这两项。
## 2026-11-19 补：簇火拖尾不再因加载先后退回程序化

2026-11-18 用户反馈：正式对局（3D 战场、设置「官方特效」开/自动）里 S3 只剩程序化小火球。不是 2D 回退也不是设置关闭，
而是 `render/vfx/skillfx.js` 的 `SkillFx._flightBinding` 在 `lib.def(oxi_skill_03_trail_01)` 还没编译出来时直接放弃这条 flight
（返回 false，交给 `render/fx/simfx.js` 的 `_oxiBolt` 画程序化小火球），只顺手把 prefab 预载给「下一次」。S3 的第一波由技能
`onStart` 立即发出（`server/sim/content/kits/ops/op-oxi.js` 的 `fireWave`），首条 flight 事件到来时 prefab 常还在开战 / 上场的
批量预载队列里（`FxLibrary.MAX_PARALLEL = 8`），于是第一波（sim 只发一条时就是用户看到的唯一一条）永远是程序化的。

现在：

- 清单里有、descriptor 未到的 prefab 按「加载中」处理：飞行先用 `index.json` 的 summary 放置，descriptor 一到位就由
  `OfficialFx.spawn` 的 `important` pending 启动接管（不会因等待超时被丢弃），不再整波退回程序化；
- 新增 `SkillFx.warmFlight(skillId)`：她的记录一建立（入场 / 开战 / 重连）和技能开始时就把 `projectile_chr_oxi_s_3_heatwave` 的
  主效果 `oxi_skill_03_trail_01` 预热，第一波起就能用官方拖尾（5 条 flight 各画一条）；
- 真的缺资源（清单里没有，或加载失败缓存了 null）或设置里关掉官方特效时，每个 flight 事件仍各画一枚程序化火球，
  `flightEnd` 只收自己 key 的那枚。

回归：`test/render/vfx-skillfx.test.js` 的 `flights (塔露拉 S3 簇火)` 5 例 + `test/render/vfx-procedural.test.js` 新增的
5 条 flight 程序化兜底 1 例，两个文件合计 47 项全过；细节见 `docs/history/0.3.3.md` §36.24。
## 2026-11-04 再补：簇火改成真正飞过去的弹道

原来 S3 是「瞬间对每行第一个敌人结算 + 一条整段的 beam」，看起来像原地爆，而且一波同时打满 5 行——都不对。
按 PRTS「每 2.67 秒在 5 行范围内，朝部署方向召唤簇火」（过载：间隔 2 秒、范围扩展到最多 13 行）改成：

- **一波 5 行**：带内**每一行各召唤一个簇火**（过载后带扩到 13 行，即一波 13 个）；波次间隔 2.67 s / 过载 2 s 不变；
- 每行的簇火**独立**在她身后最多 11 格的地块中心生成（越界时各自取本行最远的合法格，所以各行的生成坐标可能不一致），再朝**部署朝向**飞；速度取黑板 wave_speed（2.3 格/秒），碰撞半径 0.5（按格判定）；
- 弹道**边飞边判定**（每 0.1 s 前进 0.23 格，碰撞半径 0.55）：撞到还活着的地面敌人，就在它自己这一行的接触点爆炸并消失；
  敌人在飞行途中死了/走开了就**直接漏过**，火继续往前飞、打下一个，不会对着尸体炸；
  这一行始终没有敌人就飞到地图边界外 3 格，由 flightEnd 收掉
- 到达时间 = 距离 / 速度，**伤害在落点时刻结算**（`battle.after(flight, …)`），落点 0.9 格范围 130% 缓存攻击力的法术/元素伤害，同波次重复命中按 `sameWave` 递减；
- 视觉：每一发都发一个 flight fx（起点 fx0/fy0、终点 x/y、时长 dur），客户端 FX_BINDINGS 的 flight 用她自己的弹道 projectile_chr_oxi_s_3_heatwave（飞行主效果 oxi_skill_03_trail_01）沿直线逐帧推进（SkillFx._flightBinding / _flights，stick 跟随一个合成 view），不再是一格一格的静态贴片；沿途另有少量 spark（2D 棋盘只有这些程序化火花），落地时 aoe → oxi_skill_03_hit_01 爆开。

改动的文件：`server/sim/content/kits/ops/op-oxi.js`（`fireWave`）、`public/js/render/fx/kinds.js`（`spark` 种类，官方特效关闭时的兜底火花）、
`public/js/render/vfx/skills.js`（`skchr_oxi_3` 的 `spark`/\`aoe\` 绑定）。节奏（2.67s / 过载 2s）不变，只是每一发的命中时刻往后推了 `距离/2.3` 秒；
`.author/test-oxi.mjs` 的 S3 用例已按弹道调整（固定靶 + 手动开技能 + 过载窗口后移），15 项全过。
## 2026-11-04 三补：国度圈跟人 / 足迹圈不再叠 / 怒火元素加成

- **国度的 S3 圈**：原来只在施放瞬间画一次（判定却每 0.25s 按她的射程重建），她一动圈就留在原地。现在同一个 client key 每 0.5s 重发（dur 1.2），客户端原地更新位置，圈跟着她走。
- **我即火焰的足迹圈**：原来每次重发都不带 key，客户端当成新圈叠上去（上限 24 个）。现在带 oxi:foot:<敌人id>，同一个圈原地移动/续期。
- **怒火对元素伤害也生效**：天赋写的是"法术和元素伤害逐渐提升"，但引擎的 artsDealtMul 只作用于 phys/arts（calculation.js），S3 把伤害转成元素时吃不到这 18%。现在 S3 的元素分支手动乘上 unit.s.artsDealtMul。

注：按作者要求全部按官方规则来，未做「击杀即爆发」的改动；灼燃槽未满就死亡的敌人不会触发我即火焰。
## 2026-11-04 四补：过载时技力条变红

- shared/constants.js 新增 UF.OVERLOAD（1024）。
- server/sim/snapshot.js：单位身上有 overload 标签的 buff 时置位。
- 塔露拉 S3 进入过载（overload_after 之后）时挂一个 skill:oxi:s3overload、tags ['overload','skill'] 的 buff，技能结束移除。
- 客户端 render/units.js：技能进行中且带 UF.OVERLOAD 时，技力条用 COLORS.spOverload（红 0xff4b3e）而不是原来的橙色 spActive。

号角 S3（horn）/ rockr 等也有过载，需要同样效果的话，给它们的过载 buff 加上 overload 标签即可。
## 2026-11-04 五补：足迹改成「地板格子」特效

- 原来用 fx kind 'zone'（一个大圆盘），在对局里看不出"足迹"的样子。
- 现在新增 fx kind 'footprint'（render/fx/kinds.js + simfx.js）：sim 把被标记的格子 [[r,c]…] 直接发过来，客户端用 tileFlash 把这些格子地面点亮、在 foot_duration 内淡出——就是一片一片的足迹。
- 塔露拉 T2 的 mark() 现在收集本格列表并发 'footprint'（每 0.9s 一次，跟着敌人走），伤害判定仍按同一批格子每 0.3s 结算。
- 注意：foot_duration 取自数据是 4 秒（PRTS「持续4秒」），不是 3 秒。
## 2026-11-04 六补：足迹的落点改成全场随机可通行地面

PRTS 原文只说「于可通行地面留下持续3秒的“足迹”（最多25格）」，没有说落在爆发敌人脚下或它周围。之前按 5×5 方块铺在敌人脚下，所以看到“不该亮的格子也亮了”。

现在：任意敌人灼燃爆发时，用 battle.rng 在**全场可通行地面**里随机撒最多 25 格（确定性，回放一致），每格持续 foot_duration 秒，每 0.3s 对站在其上的地面敌人造成 footprint_ratio × 当前攻击力 的法术伤害；视觉走 footprint fx（格子地面高亮）。数据里 foot_duration 正常 3 秒、潜能加成后 4 秒，我们用的是潜能后的 4 秒/15%。
## 2026-11-04 七补：足迹 = 走去过的路 + 客户端同款特效

- 语义更正：足迹不是撒在敌人脚下、也不是全场随机，而是**灼燃爆发后 5 秒内这只敌人走过的路**——每进入一个新的可通行格子就留一个足迹，最多 25 格，每格持续 foot_duration 秒。
- 特效改成客户端同款：客户端索引里塔露拉的常驻能力 oxi_fire_field_lease（TimedTileLeaseAbility）用的循环特效是 oxi_buff_01，现在 render/vfx/wiring.js 的 _footprints() 会把这个 prefab 逐格播放、按 foot_duration 收起；prefab 还没加载时退回程序化的格子高亮（render/fx/simfx.js 的 footprint）。
- 伤害判定不变：这些格子上每 0.3s 对地面敌人结算 footprint_ratio × 攻击力 的法术伤害。
## 2026-11-04 八补：打成插件包 oxi-pack

三位干员已打成脚本插件 plugins/oxi-pack（class=script，permissions=[sim.code, data.add]）：

- operators/oxi.json / tocka.json / dminon.json：charId 走插件命名空间 char_x_oxi_pack_*，技能 id 改为 skx_oxi_pack_*（prefabId 保持官方 skchr_* 以复用特效绑定），normal=E2 1级4技能、elite=E2 60级7技能，art.ref 借用安装内同名资源；
- sim/index.js：三个 kit 全部内联（入口只允许 import sp:sdk@1），用 kit/dir/constants 替换原来的 tier1/constants/dir 导入，并自带 isHpLoss、bodyInRange 两个助手；
- check --strict 干净（0 problem / 0 warning），pack 生成 plugin.lock.json 与 plugins/_dist/oxi-pack-0.1.0.zip（32.7 KB）；
- SP_PLUGIN_SCRIPTS=sandbox 启动可正常加载：日志 [plugins] oxi-pack 0.1.0 (script, loaded)。

开源拷贝在 D:/卫戍协议测试/oxi-pack-open/（文件夹 + zip + README + LICENSE）；插件不含任何官方美术/语音/特效。

## 2026-11-19 补：S3 的发动条件与按地图裁剪的簇火行数

用户 2026-11-18 实机反馈：塔露拉 S3「日冕重烈」在技能范围内有敌人时不会发动，过载之后的簇火数量也没有按地图行数限制。

- **发动条件**：数据里 `skchr_oxi_3` 是 MANUAL、无自身技能范围，生成记录落到基础策略 DEFAULT（要等普攻/阻挡），敌人只在技能带内时整局不发动。
  按用户在正式服的观察「技能范围内有敌方单位就会发动」，kit 改为 `SKILL_RANGE`，触发网格 = 她所处的 5 行带、朝部署方向延伸；
  隐匿／不可选中／飞行单位同样计入（技能范围策略的官方定义）。数据没有这格范围，代码中标 `[ASSUMED]`。
- **簇火行数**：官方同版 skill_table 的黑板是 `normal_half_width: 2`（5 行）与 `overload_half_width: 6`（13 行），PRTS 备注按「行/列」分别生成。
  现在 `laneOffsets` 按朝向取横向行/列，只保留地图上确有地面可走格的行/列：普通战场 9–12 行加上其下的高台行 8 共 5 行，过载 13 行裁到地图实际行数——
  「过载最多13行，地图只有5行的时候以5行」；朝上/朝下时同一规则作用于列，最多 9 列（玩家半场 2–10 列）。
- **「只有一个小火球」的根因**：第三期 `data/versions/act3autochess-v3_1/chess.json` 的 `chess_char_6_16_a/b` 是塔露拉，S3 黑板沿用官方技能表键名
  （`normal_half_width` / `overload_half_width` / `heatwave_atk_scale` / `normal_interval`），而 kit 只读自选记录的重命名键（`rows` / `overload_rows` 等），
  于是 `rows` 缺省成 1、`overload_after` 成了 Infinity：每波只有 1 条簇火、永不过载。现在两套键名都读，弹道/爆炸用官方表的
  `projectile_range` 0.5、`range_radius` 1.5、`wave_speed` 2.3、`wave_exit_distance` 5（爆炸半径此前 0.9 没有官方依据）；
  `overload_after` 官方黑板没有，沿用 15 秒并标 `[ASSUMED]`。
- 回归：`test/content/op_oxi.test.js` 新增 7 例，文件 9/9 通过；golden 仅移动 `diy-139`（已 `--update --twice` 更新）。修改只影响塔露拉
  （`char_4247_oxi` 的自选位与第三期 `chess_char_6_16_a/b`）。插件包 `oxi-pack` 里的内联 kit 是 2026-11-04 的旧版，不含本次修正；插件安装需重新打包才会带上。
