# QQ 账号与账号管理 API

本分支的标题页提供可选的 QQ 账号：`登录` / `注册`，登录后座位与大厅显示该账号的四位编号和 QQ 头像（头像由本服代理，QQ 号不会发给其他玩家）。**游客仍可直接进入**，账号只用来固定身份、让别人认出你，不是准入控制：知道地址的人依旧能进，访问控制请用 [ROOM_PROTECTION.md](ROOM_PROTECTION.md) 与 `ops/banned-ips.txt`。

本文说明运维面：账号文件的位置、**封禁 / 解封 / 重置密码 / 删除**这四个动作的本机管理 API，以及同一套动作的网页管理页、凭据与审计日志。

- 账号存储：`server/accounts.js`，JSON 文件，默认 `.state/server-<PORT>/accounts.json`（`SP_ACCOUNT_FILE` 可改）。
- 本机管理 API：`server/accountAdmin.js`，**只监听 `127.0.0.1`** 的独立 HTTP 端口，独立 Bearer 凭据，**默认不存在**。
- 网页管理页：`server/accountAdminWeb.js`，默认关闭；`SP_ACCOUNT_ADMIN_WEB=on` 时在游戏端口上提供 `/admin`，登录后使用同一套账号动作，不需要 shell，也不需要额外的公网端口。
- 客户端接口 `/api/account/*`（登录、注册、退出）与 `/api/avatar/<accountId>` 是公开的，与本文的管理端口无关。

## 在线战绩

默认关闭。服务器启动命令加 `--save-match-history` 才启用，玩家无需设置。登录账号、好友和房间恢复独立运行。关闭时原战绩快照和批次不会被读取或写入，浏览器继续保存本机战绩。

```powershell
.\scripts\start-windows.bat --save-match-history
```

```bash
bash scripts/start.sh --save-match-history
# 或直接启动服务器
npm start -- --save-match-history
```

Windows 计划任务安装时传 `-SaveMatchHistory`。Docker 或进程管理器可使用 `node server/index.js --save-match-history`。启用后账号同步最近 20 条战绩、终身经验和获赞数。干员调配、持有设置、自选编队及干员皮肤由浏览器保存，联机游戏仍可使用本次连接提交的配置。

## 备份账号游戏数据

停服后一起备份 `accounts.json`、`account-data.json`（若已生成快照）和整个 `account-data.json.changes/`。成功保存的改动可能只在批次目录里。新版可直接读取旧版 JSON，运行中每 128 批左右生成一次新快照。恢复时把快照和对应批次一起还原到同一路径，每套文件只供一个游戏进程写入。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `SP_ACCOUNT_FILE` | `.state/server-<PORT>/accounts.json` | 账号文件。不得位于 `public/`、`data/`、`shared/` 或内容包目录内；与状态文件 `SP_STATE_FILE` 放在一起方便一并备份 |
| `SP_ACCOUNT_DATA_FILE` | 与 `accounts.json` 同目录的 `account-data.json` | 启用在线战绩时使用的快照路径。变更批次保存在同路径加 `.changes` 的目录 |
| `SP_ACCOUNT_ADMIN_TOKEN` | 未设置 | 管理 API 的 Bearer 凭据，32–256 个非空白 ASCII 字符。**未设置就不创建监听端口，也没有网页管理页** |
| `SP_ACCOUNT_ADMIN_PORT` | `3002` | 本机管理 API 端口，只绑定 `127.0.0.1`；`0` 表示随机空闲端口（启动日志会打印实际端口） |
| `SP_ACCOUNT_ADMIN_WEB` | 未设置（关闭） | `on` 时在游戏端口开放 `/admin` 网页管理页。**默认关闭，必须显式打开**；需要同时设置 `SP_ACCOUNT_ADMIN_TOKEN` |
| `SP_ACCOUNT_AUDIT_FILE` | `.state/account-admin.jsonl` | 管理动作审计日志（JSONL 追加）。同样不得位于公开静态目录，也不能与账号文件同路径 |

`SP_ACCOUNT_ADMIN_TOKEN` **故意与 `SP_ROOM_ADMIN_TOKEN` 分开**：联机站的 Agent 拿着房间管理凭据，不该因此获得封禁、改密码、删账号的权力。两者可以设成不同的值；设置相同的值不会报错，但会让「哪一方能做什么」重新混在一起。

回环管理端口起不来（端口被占用等）只会记一条错误日志，游戏与登录照常：管理面是运维便利，不是游戏的前置条件。网页管理页是例外：显式设置了 `SP_ACCOUNT_ADMIN_WEB=on` 却没有 token 属于配置错误，启动时直接报错，避免带着一个没有凭据的管理页运行。

```bash
# /etc/stronghold/game.env（权限 600）
SP_ACCOUNT_FILE=/var/lib/stronghold/accounts.json
SP_ACCOUNT_AUDIT_FILE=/var/lib/stronghold/account-admin.jsonl
SP_ACCOUNT_ADMIN_TOKEN=<32 位以上随机串>
SP_ACCOUNT_ADMIN_PORT=3002
# 只有确实需要网页管理页时才打开：
SP_ACCOUNT_ADMIN_WEB=on
```

```bash
# 随机凭据
openssl rand -hex 32
```

改了环境变量要重启游戏服务。默认的本机管理端口只在本机可达：远程运维用 SSH 转发（`ssh -L 3002:127.0.0.1:3002 you@host`）或直接登录服务器，**不要**把 3002 转发到公网，也不要放进反向代理。没有 shell 的环境改用下面的[网页管理页](#网页管理页给没有-shell-的部署)，它复用游戏自己的 HTTPS 端口。

## 认证

```bash
export SP_ADMIN=http://127.0.0.1:3002
export SP_TOKEN=<与 SP_ACCOUNT_ADMIN_TOKEN 相同的值>

curl -s -H "Authorization: Bearer $SP_TOKEN" "$SP_ADMIN/api/accounts?limit=5"
```

- 没有 `Authorization: Bearer …` 或凭据不对：`401 {"error":"UNAUTHORIZED"}`（带 `WWW-Authenticate: Bearer`）。
- 路径不以 `/api/accounts` 开头：直接 `404`，与凭据无关。
- 写请求是 JSON-only（`Content-Type: application/json`）；用表单编码发会被 `415` 拒绝。
- 停服排空中：读还能用，写返回 `503 {"error":"SERVER_DRAINING"}`。

`actor`（可选，也可用请求头 `X-SP-Actor`）只是一个标签，写进审计日志，告诉未来的自己「是哪个人/脚本干的」；它**不是**凭据。

## 网页管理页（给没有 shell 的部署）

管理 API 也可以直接在游戏端口上通过网页使用：不需要 SSH，不需要额外转发端口，也不需要第二张证书。

```bash
# 在游戏的环境变量里同时设置两项，然后重启
SP_ACCOUNT_ADMIN_TOKEN=<32 位以上随机串>
SP_ACCOUNT_ADMIN_WEB=on
```

打开 `https://<游戏域名>:<端口>/admin`，把同一串 `SP_ACCOUNT_ADMIN_TOKEN` 粘贴进登录框即可。没有设置 `SP_ACCOUNT_ADMIN_WEB=on` 时，`/admin` 和其他未知路径一样是 `404`；只设置 `on` 而没有 token 会在启动时直接报错，不会带着一个没有凭据的管理页运行。

页面提供：账号搜索与分页、在线数、封禁（可选 1/3/7/30 天或永久 + 原因）、解封、重置密码（指定或生成一次性密码）、删除账号，以及最近的管理/登录审计。动作语义与下面的本机 API 完全相同，包括立即断开在线连接和作废旧登录。

`/admin` 另有两个 tab：

- **在线玩家**：列出当前有连接的会话，包括**游客**和已登录账号，显示名字、账号编号、ID、IP、房间和最后活动；可以把某个会话「踢出」。踢出只断开连接，不是封禁：已登录账号可以重新登录，游客可以直接重新进入。要长期拦住某个人请用账号封禁或 IP 封禁。IP 封禁可按 1 小时/6 小时/1 天/7 天/30 天/永久封禁该会话当前的 IP（IPv6 按 `/64`），会立即断开同一网络的在线会话，并阻止之后的页面、API 与 WebSocket 连接；同一 NAT / 出口 IP 后的其他玩家会一起被挡住。页面下方列出所有生效中的 IP 封禁（包括公开接口/升级防护自动加入的），可以逐条解除。`/admin` 页面和它的 API 对封禁 IP 保留访问，避免管理员封到自己的网络后无法解除。IP 封禁与公开接口防护共用 `SP_HTTP_BAN_FILE`（默认 `.state/http-ip-bans.jsonl`），页面解除会重写该文件。
- **公告**：显示当前公告来源、文件位置和正在生效的公告；当来源是 `file` 或 `agent` 时，可以直接编辑标题/正文/显示方式/到期时间并保存，或一键撤下。写入的是服务端配置的那个文件（原子替换，读取端约 1 秒内热生效），不会接受浏览器传来的路径。`panel` 源只读，发布仍走运维面板。当前文件如果是 `announcements` 日程格式，页面要求勾选「覆盖当前日程」才会改成单条公告，避免误删日程。公告保存/撤下同样写入账号审计（`announcement.update` / `announcement.disable`）。

安全约束：

- **公网只接受 HTTPS**：登录请求在直连 TLS（Node 自己用证书启动 HTTPS，例如面板开服脚本的 `SP_HTTPS_CERT`/`SP_HTTPS_KEY` 注入）或反向代理送来 `X-Forwarded-Proto: https` 时才处理；明确写着 `http` 的代理请求或公网明文请求返回 `403 {"error":"HTTPS_REQUIRED"}`，既不下发 cookie 也不消耗令牌尝试次数。唯一例外是本机回环（`localhost` / `127.0.0.1`）：为了方便本地测试允许 HTTP 登录，cookie 仍是 Secure（Chrome/Firefox 把 localhost 当作安全上下文并接受它）。
- **cookie**：`sp_admin`，`HttpOnly; Secure; SameSite=Strict; Path=/api/account-admin`，玩家页面和其它请求都带不上它。有效期 12 小时，最多 64 个会话，**进程重启后全部退出**。
- **令牌不进 URL、不进浏览器存储**：只出现在登录的 JSON 请求体和内存会话里；成功后输入框立即清空，cookie 是 HttpOnly，页面脚本读不到。
- **CSRF**：封禁/解封/改密/删除/退出以及公告保存/撤下都是 JSON `POST`/`PUT`/`DELETE`，且必须带 `X-SP-Admin: 1`；服务端同时检查 `Sec-Fetch-Site` 与 `Origin`（必须是本站）。跨站表单带不上自定义头，所以即使浏览器自动带上 cookie 也不能改任何账号或公告。
- **登录限流**：同一来源 IP 在 15 分钟内输错 5 次后返回 `429`（带 `Retry-After`）。正确令牌在计数之前校验，别人乱试无法把管理员锁在外面；成功登录会清零该 IP 的失败计数。
- **审计**：与回环 API 共用 `SP_ACCOUNT_AUDIT_FILE`。网页动作的 `actor` 记为 `web`，附带来源 IP；登录、退出、登录失败、公告变更、踢出玩家、IP 封禁/解封也各记一行。令牌、密码和哈希从不写入审计。
- **来源 IP**：直连时取 socket 地址；在反向代理后面时要正确设置 `TRUST_PROXY`，否则所有操作会记成代理的地址。

> 网页管理页与游戏复用同一个端口，因此**不要**为了它再开放 3002。回环 API 仍会按 `SP_ACCOUNT_ADMIN_PORT` 尝试启动（默认 `127.0.0.1:3002`），容器里端口冲突只会在日志里留一条错误，不影响网页管理页。多人共用时建议只用回环 API 并给每次操作写不同的 `actor`：网页页只有一个共享令牌，审计里的操作者统一是 `web`。
>
> 面板版开服脚本（`start-panel-简幻欢.sh`）已经代为打开这一项，并把令牌写到 `/home/container/sp-private/admin-token`（审计日志同目录）；从面板文件管理器读取令牌即可，不需要输命令。它还把 `SP_ACCOUNT_FILE` 指到 `/home/container/sp-private/accounts.json`，首次启动时从旧的 `.state/server-<端口>/accounts.json` 复制（不覆盖已有新文件），这样脚本清理 `.state` 时账号不会丢；`SP_HTTP_BAN_FILE` 也指到 `/home/container/sp-private/http-ip-bans.jsonl`，IP 封禁同样跨重启保留。阿里云脚本（`start-aliyun.sh`）默认把令牌、账号、审计放在 `/root/stronghold-private/`，代码和证书分别在 `/root/Stronghold-Protocol`、`/root/certs`；首次从旧目录 `/var/lib/stronghold` 升级时会自动复制旧数据，旧文件不删除。

管理页在线玩家接口（与页面共用登录 cookie、`X-SP-Admin` 和来源校验）：

| 方法与路径 | 作用 |
| --- | --- |
| `GET /api/account-admin/players` | 当前有连接的会话（含游客）：`playerId`、`name`、`guest`、`account`、`ip`、`roomCode`、`lastSeen` |
| `POST /api/account-admin/players/<playerId>/kick` | `{ reason? }`，用关闭码 `4004` / `kicked by operator` 断开该会话；不是封禁，游客可重新进入；写 `player.kick` 审计 |
| `GET /api/account-admin/ip-bans?limit=` | 生效中的 IP 封禁（默认 200，最多 500） |
| `POST /api/account-admin/players/<playerId>/ban-ip` | `{ durationMs?, reason? }`；不写 `durationMs` / 写 `0` = 永久；断开同 IP `/64` 的会话并阻止后续连接；写 `player.ipban` 审计 |
| `POST /api/account-admin/ip-bans/unban` | `{ key }`；解除一条 IP 封禁并持久化；写 `player.ipunban` 审计 |

管理页公告接口（与页面共用登录 cookie、`X-SP-Admin` 和来源校验）：

| 方法与路径 | 作用 |
| --- | --- |
| `GET /api/account-admin/announcement` | 当前来源、文件路径、文件结构（legacy/schedule/missing/invalid）、正在生效的公告 |
| `PUT /api/account-admin/announcement` | `{ enabled, title?, text?, displayMode?, expiresAt?, replaceSchedule? }`；`enabled:false` 即撤下；`panel` 源返回 409 |

## 接口

| 方法与路径 | 作用 |
| --- | --- |
| `GET /api/accounts?query=&limit=&offset=` | 账号列表，新建的在前；`query` 匹配 id、QQ 号、四位编号、`名字#编号` 精确匹配，名字与 QQ 号还支持子串 |
| `GET /api/accounts/<id>` | 单个账号 |
| `POST /api/accounts/<id>/ban` | 封禁：`{ reason?, until?, days?, actor? }`；两个期限都不给 = 永久 |
| `POST /api/accounts/<id>/unban` | 解封 |
| `POST /api/accounts/<id>/password` | 重置密码：`{ password?, actor? }`；不给就生成 12 位随机密码并在响应里**只出现这一次** |
| `DELETE /api/accounts/<id>` | 删除账号（不可恢复，QQ 号重新可用） |
| `GET /api/accounts/audit?limit=` | 审计日志尾部（默认 100，最多 500） |

列表页大小默认 50、最大 200；`limit` / `offset` 超出范围是 `400`。每个账号带 `rev`（凭据版本）与 `banned`（当前生效的封禁；过期或没有则为 `null`），列表与详情多一个 `online`：该账号现在占着几条会话（0 就是没在线）。

```bash
# 找账号
curl -s -H "Authorization: Bearer $SP_TOKEN" "$SP_ADMIN/api/accounts?query=12345678"
curl -s -H "Authorization: Bearer $SP_TOKEN" "$SP_ADMIN/api/accounts?query=%E5%8D%9A%E5%A3%AB%231234"
```

```json
{
  "serverNow": 1792935753038,
  "total": 1, "limit": 50, "offset": 0,
  "accounts": [
    { "id": "dzLebCIJnitaAhws", "name": "博士", "tag": "1234", "qq": "12345678",
      "createdAt": 1792935753014, "lastLoginAt": 1792935753014, "rev": 1,
      "banned": { "at": 1792935753038, "until": null, "reason": "外挂", "by": "ops" },
      "online": 0 }
  ]
}
```

### 封禁

```bash
# 永久，写清原因（最多 200 字）
curl -s -X POST -H "Authorization: Bearer $SP_TOKEN" -H 'Content-Type: application/json' \
  -d '{"reason":"使用外挂","actor":"ops"}' \
  "$SP_ADMIN/api/accounts/<id>/ban"

# 7 天：days 是面板用的简写，until 是绝对时间（epoch 毫秒），给一个即可
curl -s -X POST -H "Authorization: Bearer $SP_TOKEN" -H 'Content-Type: application/json' \
  -d '{"reason":"刷屏","days":7}' "$SP_ADMIN/api/accounts/<id>/ban"
```

响应：

```json
{ "account": { "…": "…", "rev": 2, "banned": { "at": 1792935753038, "until": 1793539999999, "reason": "刷屏", "by": "ops" } },
  "sessionsEnded": 1 }
```

- 封禁立刻生效：该账号**当前在线的连接被服务端断开**（关闭码 `4004`，原因 `banned`），客户端显示「该账号已被管理员封禁…」并停止自动重连；座位上的人被移出房间、房间按缺人规则处理。
- 之后登录返回 `403 {"ok":false,"code":"BANNED","until":…,"reason":"…"}`，面板显示封禁文案。先校验密码、再判断封禁，所以陌生人猜账号只会得到「密码不正确」，不会知道这个账号存在。
- 临时封禁到点自动解除，不需要再调用解封；记录里的 `banned` 会显示为 `null`。再次封禁会覆盖上一条。
- `until` 已经过去、`days` ≤ 0 或 > 3650、或期限不是数字：`400 INVALID_UNTIL` / `INVALID_DAYS`。

### 解封

```bash
curl -s -X POST -H "Authorization: Bearer $SP_TOKEN" -H 'Content-Type: application/json' \
  -d '{"actor":"ops"}' "$SP_ADMIN/api/accounts/<id>/unban"
```

解封只允许重新登录，**不会让封禁前的登录状态复活**：见下面的「凭据版本」。玩家刷新页面、重新登录即可。

### 重置密码

```bash
# 生成一个新密码（响应里只出现一次）
curl -s -X POST -H "Authorization: Bearer $SP_TOKEN" -H 'Content-Type: application/json' \
  -d '{"actor":"ops"}' "$SP_ADMIN/api/accounts/<id>/password"
# {"account":{"…":"…"},"password":"A0E71gLNpyam","generated":true,"sessionsEnded":1}

# 指定新密码（同样受 6–64 位的规则约束）
curl -s -X POST -H "Authorization: Bearer $SP_TOKEN" -H 'Content-Type: application/json' \
  -d '{"password":"new-secret-1"}' "$SP_ADMIN/api/accounts/<id>/password"
```

- 生成的是 12 位 base64url 字符，适合念给玩家或贴进工单，不会因为 URL/表单转义丢失字符。
- 生效时玩家的**在线连接被断开**（`4004` / `password`），旧密码立即失效。
- 密码本身从不写入审计日志，也不进游戏存档；把它交给玩家后就不会再出现。
- 太弱/太短的指定密码：`400 {"error":"WEAK_PASSWORD"}`。

### 删除

```bash
curl -s -X DELETE -H "Authorization: Bearer $SP_TOKEN" -H 'Content-Type: application/json' \
  -d '{"actor":"ops","reason":"用户要求注销"}' "$SP_ADMIN/api/accounts/<id>"
# {"deleted":true,"id":"…","name":"博士","tag":"1234","sessionsEnded":1}
```

- 记录、登录状态与头像一起消失（`/api/avatar/<id>` 变成 `404`），在线连接断开（`4004` / `deleted`）。
- **不可恢复**，且该 QQ 号重新变成可注册状态：玩家可以再用同一个 QQ 号建一个新账号（新的 id、编号可能不同）。想保留回溯能力就先用封禁，不要删。
- 需要「保留记录但永久拒绝登录」时：用 `ban` 且不给期限。

### 审计日志

```bash
curl -s -H "Authorization: Bearer $SP_TOKEN" "$SP_ADMIN/api/accounts/audit?limit=20"
```

每行一个 JSON 对象，追加写入 `SP_ACCOUNT_AUDIT_FILE`（默认权限 `600`）：

```json
{"at":"2026-10-25T09:12:18.038Z","action":"account.ban","accountId":"dz…","name":"博士","tag":"1234","qq":"12345678","actor":"ops","ip":"127.0.0.1","sessionsEnded":1,"reason":"刷屏","until":1793539999999}
```

- `action`：`account.ban` / `account.unban` / `account.password` / `account.delete`；网页管理页另有 `admin.login` / `admin.login.failed` / `admin.logout`（`actor` 为 `web`，带来源 IP）。
- 含 QQ 号与昵称（运维需要认人），**不含密码、不含哈希、不含管理令牌**：日志比凭据活得久。
- 写失败（磁盘满、权限）只在服务端日志里每 60 秒最多提示一次，不会让已经落盘的封禁「报失败」。
- 读接口只读文件最后 512 KB（最新约几百条）；更早的历史请直接查文件。文件只追加不轮转，长期运行请用 `logrotate` 或定期归档，避免占满磁盘。

## 凭据版本（`rev`）：为什么旧登录会立刻失效

会话是签名的 cookie，没有服务端会话表。账号记录里有一个 `rev`，签发的 cookie 带着当时的 `rev`：

- `ban`、`unban`、`password` 都会让 `rev` +1；读 cookie 时 `rev` 与账号不一致就当未登录。
- 所以**封禁前的 cookie 在解封后依然作废**，重置密码前的 cookie 在改密后立刻作废。玩家重新登录会拿到新的 `rev`。
- 已经断线、仍留在重连窗口里的会话会被直接丢弃（不是只断当前 socket）：旧令牌无法再「恢复」那个身份，座位按离开处理。

这是用最小的状态换取「管理动作立即生效」；代价是同一个账号在多台设备上会一起下线。

## 限制与注意

- **只管账号，不管人**：封禁针对一个账号，而且只拦住这个账号的登录与在线连接——被封禁的人仍可以游客身份进来玩。游客没有账号可封；换 QQ 号重新注册也拦不住。要限制某个人/某段网络，用 IP 名单（`server/netBlock.js` → `ops/banned-ips.txt`，见 [ROOM_PROTECTION.md](ROOM_PROTECTION.md)）或上游防火墙。
- **不是准入控制**：账号是自愿的，游客照常进入。需要「只允许登录玩家进入」得改代码，本分支没有这个开关。
- **账号文件是私有数据**：里面有 QQ 号与 scrypt 哈希（无明文密码）。不要放进 `public/`（服务端会拒绝这种配置），备份按个人信息对待。
- **一个 QQ 号一个账号**：删除后才能用同一个 QQ 号重新注册；昵称可以重复，四位编号是登录用的区分。
- **管理端口是本机信任边界**：回环地址不等于凭据。本机其他用户、SSH 转发、容器邻居都可能连上 3002，凭据始终要设；不运维时可以不设 token，让监听器干脆不存在。
- **网页管理页是公网入口**：打开 `SP_ACCOUNT_ADMIN_WEB=on` 后，`/admin` 和游戏同域，任何能访问游戏的人都能尝试登录。令牌至少 32 位随机字符，站点必须是 HTTPS；不用时把 `SP_ACCOUNT_ADMIN_WEB` 改回未设置并重启，页面立即消失（回环 API 不受影响）。
- **重启不影响封禁**：`rev` 与封禁写进账号文件，重启后仍在。会话 cookie 的签名密钥也存在同一个文件里，所以重启不会让所有人掉线（想强制所有人重新登录，就停服后删掉文件里的 `secret` 字段——**注意**这同时会作废所有已签发 cookie）。
