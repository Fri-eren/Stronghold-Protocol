# 本站更新记录

上游 sganggs/Stronghold-Protocol 的官方版本记录见 [CHANGELOG.md](../../../CHANGELOG.md)；本文件只记录本站部署在其之上的自有改动。每次发布前在此追加条目。

## 未发布

### QQ 账号与账号管理

- 标题页新增可选的「登录 / 注册」QQ 账号面板：一个 QQ 号对应一个账号，昵称可重名，四位编号（`名字#编号`）是登录用的区分；游客入口照旧，账号不是准入控制（[custom_docs/operations/ACCOUNTS.md](../../operations/ACCOUNTS.md)）。
- 登录后座位、观战席与大厅显示该账号的四位编号和 QQ 头像；头像由本服代理缓存（`/api/avatar/<accountId>`），QQ 号不进入其他玩家的浏览器，也不随房间状态下发。
- 新增本机账号管理 API（`server/accountAdmin.js`）：封禁（永久／到期自动解除）、解封、重置密码（可指定或生成一次性随机密码）、删除账号、列表搜索与审计日志尾部。独立回环端口（`SP_ACCOUNT_ADMIN_PORT`，默认 3002）与**独立** Bearer 凭据 `SP_ACCOUNT_ADMIN_TOKEN`，不与房间管理的 `SP_ROOM_ADMIN_TOKEN` 共用；未设 token 时不创建监听端口。
- 新增可选的网页管理页 `/admin`（`server/accountAdminWeb.js` + `server/webadmin/`）：默认关闭，只有显式设置 `SP_ACCOUNT_ADMIN_WEB=on` 且设置了 `SP_ACCOUNT_ADMIN_TOKEN` 才出现；页面与游戏复用同一个 HTTPS 端口，不需要 shell，也不需要额外的公网端口。登录令牌只放在 JSON 请求体里，成功后换成 `HttpOnly; Secure; SameSite=Strict`、路径限定 `/api/account-admin` 的 12 小时会话 cookie；公网非 HTTPS 登录直接拒绝（本机 localhost 保留明文测试例外），写操作要求 `X-SP-Admin` 请求头并校验 `Origin`，同一 IP 15 分钟内输错 5 次限流。登录、退出、失败与四个账号动作共用 `SP_ACCOUNT_AUDIT_FILE`，网页动作记为 `actor: web`，不记录令牌或密码。
- `/admin` 增加「公告」tab（`server/announcementAdmin.js`）：显示当前来源、文件路径和生效公告；`file` / `agent` 源可编辑或撤下配置的公告文件（原子替换、约 1 秒热生效），`panel` 源只读；`announcements` 日程格式需显式勾选覆盖才能改成单条公告。保存/撤下记录 `announcement.update` / `announcement.disable` 审计，公告功能本身仍走原来的 `GET /api/announcement` 与面板/探针链路。
- `/admin` 增加「在线玩家」tab：列出当前连接的已登录账号和**游客**（名字、账号编号、ID、IP、房间、最后活动），支持把单个会话踢出（关闭码 `4004`，不是封禁，游客可重新进入）和按 1 小时/6 小时/1 天/7 天/30 天/永久封禁该 IP（IPv6 `/64`）；封禁立即断开同网络会话并阻止之后的页面/API/WebSocket 连接，同一 NAT 后的玩家会一起被挡。页面下方列出并允许解除所有生效中的 IP 封禁（含自动加入的防护封禁）；踢出与 IP 封禁/解封分别写 `player.kick` / `player.ipban` / `player.ipunban` 审计。
- 管理动作立即生效：封禁／重置密码／删除会以关闭码 `4004` 断开该账号的在线连接（原因 `banned` / `password` / `deleted`），座位按离开处理，停服排空期间写请求返回 503。账号记录带 `rev`（凭据版本），旧 cookie 在动作之后一律作废——解封后旧登录也不会复活，必须重新登录。
- 登录先校验密码再判断封禁：被封禁的登录返回 `403 {"code":"BANNED","until":…,"reason":…}`，猜账号的人仍然只看到「密码不正确」。客户端把 4004 当作终止状态，横幅说明原因并提供「刷新页面」，不再自动重连。
- 管理动作写 JSONL 审计（`SP_ACCOUNT_AUDIT_FILE`，默认 `.state/account-admin.jsonl`），只记动作、账号、QQ 号、昵称、actor 与来源 IP，不记密码或哈希；审计文件不得位于公开静态目录，也不能与账号文件同路径。
- 面板版开服脚本把 `SP_ACCOUNT_FILE` 指到 `/home/container/sp-private/accounts.json`，首次启动从旧 `.state/server-<端口>/accounts.json` 复制；`SP_HTTP_BAN_FILE` 同时指到 `sp-private`，解决脚本每次清理 `.state` 导致注册账号和 IP 封禁丢失的问题。

### 资源预载

- 修复仅必备资源部署（`SP_RESOURCE_TIERS`）下预载管理器的「说明」按钮在预载/检查进行中不出现：`restricted` 标记现在随资源清单加载立即发布，不再依赖 `inspectResources()` 完成。服务器端 `/healthz` 与 `/data/resource-manifest.json` 早已是 `restricted:true`，只是客户端状态没及时更新。
- 「同时预载」默认勾选，开始预载后包含必备与可选两类资源；保留已经保存的手动选择。
- 移植 xinhai 的资源管理更新（`234dc52b` 及后续相关变更）：首页／设置共用管理窗口，必备画面与可选音频、教程分类，分类进度与大小统计。
- 支持 ZIP 导入导出、完整性校验、跨站点与旧版本资源复用；导入后增量补齐缺少的文件，取消保留已经校验的进度。
- 保留本分支 CDN 版本缓存复用、严格 hash 校验、流式大小限制和暂停／恢复修复；补齐英文界面与 zip.js 第三方许可。

### 上游同步与维护

- 合并主上游 v0.2.1 的全部更新：满潜能干员、突袭跨半场、凋亡技力扣除、Touch 治疗范围、消耗道具替换、战斗加载期间的控制消息、界面与动画修复，以及增量更新包和程序文件校验。
- 联防采用上游保留本回合战场的实现，并保留本分支的拆箱／平台改造覆盖和浏览器／服务器一致性回归测试。
- 保留本分支的 CDN、运维探针、对局记录与持久化优化；新增文档沿用整理后的目录，设计修订见 [0.2.1](../../../docs/history/0.2.1.md)。
- 类型检查补全共用 Web API 的声明，修复已有的 `URL`、`AbortSignal` 类型缺失。
- 修复 Windows 增量／完整包的 ZIP 文件名编码：libarchive 显式使用 UTF-8，保留中文素材文件名。

### 界面与表现

- 维护公告改为进入游戏即全程显示（标题画面、大厅、同盟与对局）：维护通知在玩家进对局之前就能看到，不再只在对局内出现。配置方式不变（`SP_ANNOUNCEMENT_FILE`，`GET /api/announcement`），关闭记忆、30 秒轮询、到期自动隐藏等行为保持不变。
- 结算画面的「对局记录」按钮移到「返回同盟」右侧，两个按钮同为超大尺寸并排平分一行。
- 房间／观战席的「移除玩家」按钮不再浮在打开的设置弹窗之上：顶栏改用独立的层叠上下文，弹窗遮罩始终在它上面。
- 观战席的 QQ 头像补齐 `crossorigin`，与其他游戏内图片的跨域策略一致（否则部分浏览器在画布回退时拒绝加载）。

### 测试

- 修复上游 `client-wait` 测试在 Windows 上的计时抖动：`fakePage(95)` 的等待窗口会被三个 30ms 分片在 ~15.6ms 计时器粒度下覆盖，导致「至少切片 4 次」断言随机失败；等待改为 200ms（测试意图不变）。

### 服务端

- 公告支持远程中心源：设置 `SP_ANNOUNCEMENT_URL`（可选 `SP_ANNOUNCEMENT_POLL_MS`，默认 10 秒、钳制 3 秒～10 分钟）后由运维面板统一发布，按间隔拉取即热生效；断源或响应非法保留最后有效公告，显式 `enabled: false` 立即撤下，到期拦截不变；设置后本地公告文件不再参与（[custom_docs/development/CUSTOM_API.md](../../development/CUSTOM_API.md)、[custom_docs/operations/DEPLOY.md](../../operations/DEPLOY.md) §1.6）。

### 素材与部署

- **R2 素材上传改为增量**：放弃「每次发布全量重传 1.4 万个对象（约 4 小时）」的双 key 快照方案，改为仓库清单（`.assets-manifest.json`）记录每个文件的发布哈希，`node tools/r2-sync.mjs` 只上传变化的文件（通常几秒到几十秒）。CDN URL 从 `_v/<tag>/…` 前缀改为逐文件 `?v=<文件哈希>` 查询串：内容不变则 URL 不变（永久命中缓存），文件更新只有它自己的 URL 变化。清单由游戏服务器同源提供（`/assets-manifest.json?v=<tag>`，不可变缓存），页面在 `<head>` 预取；清单不存在时回退旧的 `.assets-cdn-version` / `_v/` 解析链，线上旧代码与已缓存资源不受影响。断点续传文件（`.cache/r2-sync-progress.json`）删除——清单本身就是续传状态；未知命令行参数现在直接报错退出（此前 `--help` 会被静默忽略并触发真实全量上传）。
- 合并上游 v0.1.4（9f93096）：沉睡不可阻挡、阿戈尔吞噬最终加算、高台特性放置、金标准测试网等。上游新增了干员战斗语音等素材引用，发布时需把新素材上传 R2（见 [custom_docs/operations/CDN.md](../../operations/CDN.md) §3.1：`node tools/r2-sync.mjs --bucket weishu --push`）。
- 修复：CDN 查询串模式下 `validSpine` 把带 `?v=` 的 Spine 条目判为非法，人物骨骼全部不加载。校验与骨骼派生路径改为容忍逐文件穿透查询串（仅允许 `?v=<16 位哈希>`，其余查询仍拒绝），真机验证骨骼经 CDN 加载正常。
- 修复：`tools/r2-sync.mjs` 的 OAuth 自动刷新指向不存在的 `node_modules/wrangler/bin/wrangler.js`（wrangler 并非项目依赖），从未生效过——长跑上传/删除在 token 过期后必然中断。现改为本地缺安装时经 `npx wrangler whoami` 刷新。
- 部署文档清理：[custom_docs/operations/CDN.md](../../operations/CDN.md) 只保留现行 R2 增量清单方案，移除已弃用的「以另一台游戏主机作素材 CDN（`SP_ASSETS_CDN_VERSION` 版本化）」旧方式说明及其 nginx 跨域配置片段。

## 2026-10-04 ～ 2026-10-06（0.1.3 之后、合并上游 v0.1.4 之前）

### 功能

- 对局记录：结算时自动保存最近 100 局到浏览器 IndexedDB，可查看阵容统计、导出 JSON（[custom_docs/guides/MATCH_HISTORY.md](../../guides/MATCH_HISTORY.md)）。
- 资源预载：按文件 hash 增量预载、断点续传、跨版本缓存别名复用，已接入 Cloudflare CDN 实测（[custom_docs/operations/CDN.md](../../operations/CDN.md)）。
- 同站四人纯真人匹配与中间页延迟 / 难度接口；同盟匹配等待超 10 秒提示可前往中间页创建同盟并发布房间号。
- 外部只读接口：按房间码查询实时状态 `GET /api/rooms/<房间码>/status`、延迟探测 `GET /api/ping`（[custom_docs/development/CUSTOM_API.md](../../development/CUSTOM_API.md)）。
- 可关闭的局内维护公告（`SP_ANNOUNCEMENT_FILE` 热加载）与 `GET /api/announcement`。
- 客户端可自定义游戏快捷键（设置 → 修改快捷键，8 个动作），默认键位与上游 Q / X 对齐并吸收其守卫逻辑。

### 素材与部署

- R2 素材 CDN：`tools/r2-sync.mjs` 版本化发布（双 key、断点续传、`_v/latest` 解析），`.assets-cdn-version` 随仓库发布（[custom_docs/operations/CDN.md](../../operations/CDN.md)）。
- v0.1.3 本地客户端美术随 Git 部署；nginx 运维备忘与多核配置示例（[custom_docs/operations/DEPLOY.md](../../operations/DEPLOY.md)）。

### 服务端性能与可靠性

- 会话、房间与对局检查点跨重启持久化；持久化编码移入专用 Worker、分片存储。
- Bot 布局增量求值、战斗 tick 闭包消除、`m.public` / `m.private` / `b.snap` 单次序列化、`/healthz` 线帧计数与内存诊断（[custom_docs/development/PERFORMANCE.md](../../development/PERFORMANCE.md)）。
- WebSocket 低等级 permessage-deflate 压缩（`SP_WS_COMPRESSION`）。
- Worker 池泄漏修复、资源清单 304 再验证。
