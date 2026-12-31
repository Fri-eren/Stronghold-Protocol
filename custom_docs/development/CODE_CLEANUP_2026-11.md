# 2026-11-15 废弃代码清理

本次根据模块引用、入口文件、导出符号、主题导入脚本和现有测试确认清理范围。

## 删除的文件

| 文件 | 原因 / 现有实现 |
| --- | --- |
| `public/js/ui/allyArt.js` | 无调用方；大厅使用 `matchFlow.js` 的 RadarScene / CreateArt / JoinArt。 |
| `public/js/ui/terminalLobby.js` | 无调用方；大厅从 `screens/lobby.js` 接入当前主题。 |
| `public/js/ui/lobbyMusic.js` | 无调用方；`main.js` 安装 `lobbyMedia.js`，音乐通过 `AudioManager.setLobbyTrack()` 播放。 |
| `public/js/ui/themes/initial/allianceScene.js` | 无调用方的主题副本。 |
| `public/js/ui/themes/closure/allianceScene.js` | 无调用方的主题副本。 |
| `public/js/ui/themes/initial/downedPlate.js` | 无调用方的主题副本。 |
| `public/js/ui/themes/closure/downedPlate.js` | 无调用方的主题副本。 |
| `public/js/ui/themes/initial/goalBanner.js` | 无调用方的主题副本。 |
| `public/js/ui/themes/closure/goalBanner.js` | 无调用方的主题副本。 |
| `public/js/ui/themes/closure/protocolScene.js` | 无调用方；当前包装模块使用 initial/protocolScene.js。 |
| `server/plugins/fxAssets.js` | readFxManifest / readFxAssets 无调用方；生产插件加载链没有引用该模块。 |

同步移除 AudioManager 中仅供旧 lobbyMusic.js 注册的 lobbyMusicOverride / lobbyMusicBgmStarted 回调。
主题导入工具只生成当前包装模块所需的副本，防止恢复上述废弃主题文件。

## 保留的兼容接口

- `Battle.loseHp`、旧位置参数形式和 `byEnemyAttack` 仍有内容代码、测试或插件 SDK 调用。
- `GameData.bossHpMul` 仍被最终攻势逻辑及测试使用；移除需要另行迁移测试的首领血量设置。
- Worker、进程入口、HTML 脚本和对外插件资源不能仅凭没有静态 import 就判断废弃。
- 数据版本、持久化迁移和本地偏好迁移继续保留。

## 验证

- 生产构建、导入边界、类型检查通过。
- 主题、CSP、文档一致性和文档路径检查：45 项全部通过。
- 修改文件的 ESLint 无错误；audio.js 原有一条未使用赋值警告。
- 全量 ESLint 存在 81 个错误、189 条警告，涉及预览页和多个浏览器检查脚本等文件。
- 音频与大厅媒体测试在恢复旧回调前后均为 52 项、50 通过、2 失败：缺失/不可解码音频抑制测试，以及大厅自定义背景 CSS 测试。日志位于本机 `.cache/cleanup-tests-before.log` 和 `.cache/cleanup-tests-after.log`。
- 构建保留现有 CSS 语法、大 chunk 等警告。Windows 默认临时目录出现访问拒绝后，改用项目 `.cache/cleanup-build-temp` 重试成功。

本次不修改战斗模拟和黄金结果，不提交或覆盖工作区已有的其他修改。

## 第二轮：错误修复与剩余文件清理

- 音频 HTTP 错误保留 status，404 等确定缺失的文件不再进入暂时性网络错误的重试分支。
- 移除 GLYPHS 重复的 console 键；预览页使用 location.reload() 刷新 iframe。
- 补齐大厅 CSS 的注释起始符，修复构建时的 CSS 语法告警。
- Puppeteer 检查脚本显式声明页面回调使用的浏览器全局；首领场景脚本通过 window.mapView 访问页面保存的视图。
- 主题 Worker 的 URL 基址兼容 location.origin 和 location.href。
- 修复测试中的 manifestEncode.mjs 旧文件名，补齐被两个提取测试引用的合成 fxFixtures 夹具。
- 提取测试检测 Python 是否可用；缺少 Python/Pillow 时报告跳过，不误报代码失败。
- 大厅减少动画断言检查所有相关媒体查询；资源入口断言覆盖现有主题按钮；大文件独占导入夹具超过当前桌面端 8 MiB 阈值。
- 特效纹理测试使用当前 rewriteAssetPaths 链路，验证 CDN 地址与版本查询参数保留，不再依赖已移除的 assetViews.js。
- 旧动画断言迁移到实际页面使用的 matchIntro.js；保留启动布局、素材、阶段显示、回调与减少动画检查。

再次删除的生产文件：

- public/js/ui/officialHub.js：没有调用方的旧大厅实现。
- shared/plugins/forgePanel.js：当前 Forge 导入器只生成待人工改写的只读面板骨架，未注入此 shim。
- shared/studio/scenario.js：独立工作台控制台及其路由不在当前运行时中。
- public/js/ui/turnBanner.js 及 themes/initial、themes/closure 下的 turnBanner.js：页面使用 matchIntro.js；主题导入脚本同步停止生成旧副本。

删除 test/ui/asset-import.test.js、test/ui/asset-download.browser.test.js：两者引用已不存在的 assetDownload.js、assetPack.js、assetViews.js。
对应的当前资源链路由 test/resources 下的 archive、index、cdn-import、tasks、worker-cache、pack-transport 等测试验证；同步移除分片表中的旧测试条目。
原套件中仍适用的缓存索引、并发锁、存储权限和 CSP 测试迁移至 test/ui/asset-cache.test.js，8 项全部通过。
assetCache.js 保留设置页仍使用的旧缓存维护；移除没有调用方的 shouldServeImportedAsset、registerImportedAssetWorker、contentTypeFor、putImportedAsset 及 IMPORTED_ASSET_PATH。旧注册函数指向的 public/sw.js 已不存在。
docs/PLUGINS.md 已注明被移除孤立模块所属的历史设计，避免把未接入的接口描述为当前功能。

### 第二轮验证及边界

- lint：0 错误、188 条警告；类型检查、导入边界通过。
- 生产构建通过，大厅 CSS 语法警告消失；保留现有 bundle 体积等构建提示。
- 当前资源链路、音频、Worker、提取桥接的专项检查：186 项，176 通过、10 项因环境条件跳过、0 失败。
- 加上动画、主题、CSP 和文档检查后的最终专项回归：236 项，226 通过、10 项跳过、0 失败（.cache/repair-final-tests.log）。
- 另加保留的缓存维护测试 8 项全部通过；合计专项检查 244 项，234 通过、10 项跳过、0 失败。
- 全量回归另发现素材文件/动画角色覆盖失败；版本素材断言仍固定为 4 个版本、229 个干员，而当前数据已有 5 个版本、269 个干员。实际素材覆盖缺口需要结合当前数据及本机素材处理，本轮未修改生成数据或下载素材。
- CI 分片检查报告 355 个测试文件未计时，占估算耗时约 11%，超过 10% 门槛；未伪造 CI 计时或放宽守卫。
- 诊断日志位于本机 .cache/repair-*.log。全量测试结果不能等同于专项验证通过。
- 全量诊断未完成；确认素材相关失败且耗时较长后已停止该轮长测，未留下后台测试进程。


## 第三轮：主题模块去重与根目录垃圾清理

### 主题模块去重

`themes/closure/bossPlates.js` 与 `themes/closure/matchPopups.js` 是 `themes/initial/` 同名文件的逐字节副本加少量包装：bossPlates 的 16 个导出里 15 个与 initial 完全相同，只有 `FinalAssaultPlate` 不同。这让同一处修复要在两个主题里各改一遍，而且 `uiThemes.js` 的 `preloadPopupArt` / `preloadBossPlateArt` 只填充 initial 模块的状态，closure 主题的组件读的却是自己副本的状态——预加载与渲染分属两份状态。

改动沿用 `ui/protocolScene.js` 已有的包装器写法：

| 文件 | 行数 | 做法 |
| --- | --- | --- |
| `public/js/ui/themes/closure/bossPlates.js` | 591 → 22 | `export * from '../initial/bossPlates.js'`，只保留 closure 自己的 `FinalAssaultPlate`（`acClosureBoss.js` 的 `ClosureFinalAssaultCue`） |
| `public/js/ui/themes/closure/matchPopups.js` | 362 → 51 | 同上，只保留 closure 自己的三个弹窗（`acClosureRound.js`）与 `preloadPopupArt` |

合计移除 880 行重复实现，公开导出面不变：bossPlates 16 个导出、matchPopups 12 个导出，名称与类型逐一比对一致。`blobOf` / `holdBlob` 没有任何调用方（`preloadPopupArt` 只用它们写 document 级 CSS 变量），因此状态合并不带来视觉变化。

未改动：`themes/closure/hud.js` 仍与 initial 重复约 348 行。唯一消费方 `ui/hud.js` 只用 `TopBar`，而 `TopBar` 与另 6 个函数确实不同，且各自依赖约 500 行私有状态和私有组件，无法按同一方式转发；要拆得先把共享实现移到第三个模块，留待后续。

### 根目录垃圾清理

以下 4 个文件在全仓库无任何引用（含 docs、测试、构建脚本），副本留存于 `.cache/refactor-backup/junk/`：

| 文件 | 内容 |
| --- | --- |
| `debug.log` | Chrome / puppeteer 缓存目录报错日志 |
| `_browser-test.mjs` | 指向线上部署的一次性页面探针 |
| `_clone-check.mjs` | 数据 structuredClone 一次性检查 |
| `probe-match-spec.tmp.mjs` | BattleSpec 抓取一次性探针 |

### 验证

- 浏览器内真实模块加载探针（Edge + `startServer` 提供的 `/js/`）：改动前后四个主题模块的导出名与类型逐一相同，页面零 pageerror。
- `test/ui/turn-popup.test.js`（动态 import `matchPopups.js` / `matchPlates.js`，会加载到本次改动的模块）4 项全通过。
- 全量 ESLint 0 错误 186 警告（改动的两个文件零告警）；类型检查通过；golden 291 个场景全部匹配。
- 本机全量测试在改动前即有 56 项失败：缺少 git 使 packaging / docs-paths 一类用例直接报 `git ls-files failed`，另有 i18n 与素材抽取相关漂移，因此全量套件在本机不是干净门禁，本轮以定向用例加导出面探针为据。
- `tools/check-lobby-themes-browser.mjs` 在本机改动前后都停在同一处失败（`.fullscreen-prompt` 30 s 超时），与本轮无关。
- `tools/check-imports.mjs --strict` 仍报 `server/sim/nodeData.js` 的 `node:fs` / `node:path` / `node:url` 三条既存违规（该文件最后修改于 2026-10-25），本轮未触碰。
