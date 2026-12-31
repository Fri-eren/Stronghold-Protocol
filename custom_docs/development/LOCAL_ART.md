# 本地素材优先渲染（弱网不降级）—— 2026-10-30

弱网下棋盘退回 2D、干员变卡片、皮肤丢失，根因不在协议而在「素材当时在不在本地」。本文记录这条链路的做法。

## 问题

| 环节 | 原行为 | 后果 |
|---|---|---|
| 素材请求 | `/assets/**` 只有 `public, max-age=86400`（1 天） | 隔天/换版本后全部回源 |
| 地图 JSON / 几何 | `fetch(url, { cache: 'no-cache' })` 强制校验 | 弱网卡在加载 → 退回 2D 棋盘 |
| 图片 | `loadImageElement` 15 秒超时后抛错 | 调用方退回占位图 → 人物成卡片、皮肤丢 |
| 预载 | `resources/` 整包（manifest + Service Worker）默认关闭 | 不主动预载的玩家几乎没有本地缓存 |

## 设计

三层，从轻到重，互不重复：

1. **本地素材层**（`public/js/localArt.js`，默认生效、无需玩家操作）
   - `sp-local-art-v1` Cache Storage；只收同源 `/assets/**`、`/fonts/**`，带 `?sp=` 的完整性重试直通网络。
   - `localArtBlobUrl()`：命中即给 `blob:` URL，渲染零网络、不吃加载超时。
   - `localArtFetch()`：cache-first，给地图 JSON/几何用。
   - `rememberLocalArt()`：失败记忆（不每帧重试）、并发去重、永不抛错。
   - `prefetchLocalArt()`：有界并发（默认 3–4）+ `signal` + 进度回调。
2. **预热**（把常用素材提前变成本地）
   - 大厅空闲：`render/board3d/prefetch.js` 的 `warmBoardArt()` —— 14 张 atlas/贴图 + `tiles.json` + 4 张表，共 19 个文件。
   - 干员调配：`ui/skins.js` 的 `setSkin()` 里预热**刚选中的那一套**。
   - 备战阶段：`render/spinePrefetch.js` 收集本局干员（`collectCharIds`），按「自己的选择 > 该座位玩家的选择 > 默认模型」取皮肤（`skinChoicesFor`），并发 3 灌进缓存。
   - 一个干员多套皮肤只下用到的那套；缓存记忆键是「干员|皮肤」，换皮肤会补下新的那套。
3. **整包预载**（`resources/`，玩家主动、可离线）
   - `resource-sw.js` 从资源包应答时打 `X-SP-Resource: 1` 标记；本地素材层识别到该标记就**不再存第二份**，预载过整包的玩家不会双份占盘。

## 数据量与预算

| 项 | 数值 |
|---|---|
| 本地缓存预算 | `LOCAL_ART_LIMIT_BYTES` = 512MB（只统计，未做 LRU 淘汰） |
| 棋盘预热 | 19 个文件（几 MB） |
| 单干员单套模型 | 约 0.6–1.5MB |
| 一局预热 | 4–8 名干员 ≈ 3–10MB |
| 整包 full（对比项） | 约 1.44GB，含全部皮肤 |

## 行为约定

- 没装某套皮肤 → `spineEntry` 回落默认模型，不报错、不 404 循环。
- 未预载 → 就用默认模型（维护者 2026-10-30 的规则）。
- Pack 玩家 → 全部走资源包，本地层空转，不重复下载。
- 首次访问仍需要网络（缓存是空），此后只要显示过一次就不再回源。

## 测试

`node --test`（本机无法跑浏览器套件，均为纯逻辑 + Cache API 假实现）：

- `test/ui/local-art.test.js`：路径过滤、去重存储、失败记忆、blob 复用、cache-first、有界并发、统计/清理、**pack 应答不重复存**。
- `test/ui/board-prefetch.test.js`：19 个 URL、无清单时为空、确实写进缓存。
- `test/ui/spine-prefetch.test.js`：状态遍历取干员 id、只下选中皮肤、换皮肤补下、队友选择只填没有本地选择的单位。

## 已知未做

1. 512MB 的 LRU 淘汰（现在只统计不淘汰）。
2. Pack 完整时整体跳过预热（省一次 SW 查询，非正确性问题）。
3. `test/ui/image-policy.test.js` 仍有**既有**失败：`ui/lobbyMedia.js` 自己 `new Image()`，属于 2026-10-29 的 UI 工作，未在本文范围内重构。
