# 机房来源分级：可行性与边界

2026-10-17 核对仓库 `GeoLite2-Country.mmdb`：116.198.45.213、47.103.57.77、111.228.63.76、49.233.9.157、120.202.218.34、39.96.95.150、180.164.155.112 均返回 CN。报告中的“现有大陆库把这批攻击 IP 判为 ZZ，因此是住宅白名单”不适用于本仓库全球库。`server/geoip.js` 的 ZZ 只是 cn-only 模式下 IPv4 未命中的策略标记，不能证明机房身份。

Country 只识别国家。需要额外 ASN 数据才能查运营网络；ASN 仍不是精确的住宅/机房标签。同一个运营网络可能同时服务家庭、企业和 IDC，住宅代理也可能用于攻击。[MaxMind ASN 字段](https://dev.maxmind.com/geoip/docs/databases/asn/)与单独的[Hosting/匿名网络字段](https://dev.maxmind.com/geoip/docs/databases/anonymous-ip/)是不同数据产品。

国内服务器可以通过已有 Nginx GeoIP2 模块另读 ASN MMDB，记录 ASN 与“待确认机房”分类，先观察拒绝时的同时在线连接与正常会话，再启用差异化额度。未知 ASN 不自动当成机房；不按宽泛的电信/联通/移动 ASN 整体封禁；单独维护、校验 IPv4/IPv6 数据与回滚。当前仓库只带 Country，没有 ASN 或 hosting 数据，因此本次没有自动添加 IDC 黑名单。

CF 侧也支持 ASN 条件，但表达式使用数值，例如 `ip.src.asnum in {37963 45102}`，不是 `{AS37963 AS45102}`。Managed Challenge 应考虑页面导航与 API/WS 的区别，WebSocket 客户端无法显示交互挑战页面；需要单独验证登录后的升级链路。[Cloudflare ASN 自定义规则](https://developers.cloudflare.com/waf/custom-rules/use-cases/update-rules-customers-partners/)

“一小时 19 条 WS”是累计连接次数，不能推导同时并发 19。“只访问 1～2 个路径”也可能是 CDN、缓存或已打开的客户端，不单独据此永久封禁。CGNAT 共用同一公网出口，按 IP 的 4 条并发和平均 5 次新建/分可能限制真实玩家；这是用户当前明确指定的参数，未自动改成报告建议的 16 条。

## 粗分类：一条 ASN 记录 → cloud / isp / unknown（2026-10-17 已实现，未接准入）

三个库到手后先做的不是黑名单，是**能不能可靠地分三桶**。结论：能，但 cloud 这一桶只有一半可信，
isp 这一桶永远不能读成"家宽"。

| 桶 | 含义 | 判定依据 | 能不能直接封 |
|---|---|---|---|
| `cloud` | 托管 / 机房 / CDN / 云厂商：普通玩家不从这里上来 | 人工核对过的 ASN 表（74 个），或带边界的品牌名 | 可以，建议只认 `asn` / `name` 两级 |
| `isp` | 普通运营商：家宽、移动、企业专线、学校、政府混在同一个 ASN 里 | 有 ASN 记录且没命中主机特征 | 不可以。这一桶**不含任何家宽信息** |
| `unknown` | 查不到 ASN（未分配、部分 IPv6、私网） | 没有记录 | 不可以，如实当未知 |

再加一个 `confidence`：`asn`（人工表）> `name`（品牌整段匹配）> `weak`（只命中 HOST / xCLOUD / IDC 这类通用词，
默认不封）。代码：`server/geoipAsn.js` 读库、`server/netClass.js` 分类、`tools/geoip-classify.mjs` 出报告、
`test/net-class.test.js` 钉规则（真库用例走 `SP_ASN_TEST_DB`）。

### 实测（2026-10-17，1200 万随机 IPv4，8734855 次命中，64599 个不同 ASN）

| 结果 | ASN 数 | 地址空间占比 |
|---|---|---|
| `cloud` / `asn`（人工表，74 个） | 74 | 11.82% |
| `cloud` / `name`（品牌匹配） | 116 | 0.16% |
| `cloud` / `weak`（通用词，仅线索） | 1339 | 0.43% |
| `isp` | 63069 | 87.52% |

这些比例是**地址空间**权重，不是玩家权重：随机抽样会让 DoD（AS749）这种巨型段排到最前面；真正在玩的人
从哪里来，只能看自己的连接日志。查一台具体机器很直观：

```bash
node tools/geoip-classify.mjs 202.96.128.86     # isp   — Chinanet 家宽
node tools/geoip-classify.mjs 154.219.110.142   # isp   — cognetcloud INC,单词粘连让边界匹配失效,只能落默认
node tools/geoip-classify.mjs 103.236.75.12     # cloud — CHINANET SHAANXI province Cloud Base network(weak)
```

### 名字匹配为什么必须带边界（库里真实存在的撞车）

- 裸 `/CLOUD/` 命中一堆**家宽**品牌：`Cloud Telecom LTDA`、`Cloudlink Communications`、`Cloudlasers Broadband`、
  `Cloud 9 Wireless LLC`、`cloudsky superfast broadband`、`Cloud Net Cable and Telecom`。
- 裸 `/AMAZON/` 命中巴西运营商：`AMAZONET TELECOMUNICACOES`、`AMAZONIA TELECOMUNICACOES`、`AMAZONFIBER SERVICOS`。
- 裸 `/GOOGLE/` 命中 **Google Fiber**（AS16591），那是正经家用宽带；同理 `Alibaba Travel Company`（AS34947，伊朗旅行社）。
- 反向的坑：`Huawei do Brasil Telecomunicacoes` 名字带 Huawei，却是巴西运营商网络。

所以现在的顺序是：人工 ASN 表 → 品牌整段匹配 → 消费级词（FIBER / BROADBAND / WIRELESS / CABLE / TELECOM /
MOBILE）一旦出现就压回 `isp` → 通用托管词只到 `weak`。AS16591 单独进 `ISP_ASNS` 覆盖表，先于任何名字规则生效。

### 边界（别忘）

- **isp ≠ 家宽**。企业专线和中小机房与家宽用户共用 ASN，这一桶一个字节的家宽信息都没有。
- 公共 DNS、CDN 的出口都落在 cloud 桶（`114.114.114.114` 是 Zenlayer AS21859）；但玩家**经**公网 DNS 出网时
  看到的是自己的运营商地址，不是解析服务器地址。
- 云厂商的 VPN / WARP 出口也在这一桶：一个正常玩家可以合法地从 Cloudflare 或 M247 上来。封 cloud 桶的真实
  代价是"挂 VPN 的玩家进不来"，得先接受再谈封禁。
- MaxMind 的 Connection Type（宽带 / 企业 / 移动 / 卫星）与 Anonymous IP（托管 / VPN / 代理）是另外两个产品，
  需要账户与授权；当前仓库没有，也不该假装 ASN 能替代它们。

### 本次的决定

- 只做分类与观测：没有加任何自动封禁，也没有因为 `cloud` 桶放宽或收紧配额。
- 家宽不自动放宽，每 IP 仍然 4 条并发 WS（`SP_IP_MAX_SESSIONS_PER_IP`），与用户指定的参数一致。
- ASN 库不进玩家发行包、不进 `public/` / `data/` 等静态目录，只在本地分析时读取；规则认错的方向是安全的
  （认不出来只会落到 `isp`，不会把玩家误封）。

## 明确屏蔽名单：逐条 IP（默认开启；ASN / 国家两层已于 2026-10-27 移除）

分类器只是观测；真正执行的是这一层，名单是**枚举**出来的，判定就是查表，不做任何推断。

| 层 | 内容 | 数据 | 代码 |
|---|---|---|---|
| IP | 84 个扫描源（含被 CF 日志抓到的地址） | 硬编码 | `server/netBlock.js` `BLOCK_IPS` |

命中即 403。两个入口共用同一条判定：
HTTP 游戏文档（`server/http/routes.js`）与 WebSocket 升级（`server/http/websocket.js`），
判定本身在 `Network.networkBlocked()`（`server/net.js`），审计日志动作名 `connection.netBlock.denied`。
响应体与既有海外门禁**一字不差**（`FOREIGN_CONNECTIONS_DISABLED`），客户端不需要认识第四种拒绝；
原因只进日志。

ASN 与 TW/VE/EC 国家两层在 2026-10-27 按用户要求删除：仓库只带 `geoip/GeoLite2-Country.mmdb`（供
HTTP「仅中国大陆」接口门禁使用），既没有 ASN 库，国家库也只在显式配置 `SP_GEOLITE_COUNTRY_DB` 时才接入
这一层，所以 133 条 ASN 与 3 条国家规则在本机从未生效，只会在每次启动打印「不生效」警告。
Cloudflare 侧若仍按 ASN/国家拦截，看 `ops/cloudflare-net-block.rules`，与这里的代码互不影响。

### 开关与部署

- `SP_NET_BLOCK`：`on`（默认）/ `off`。
- 启动日志 `[netblock] on: 84 IP` 表示名单已生效；关闭时不打印这一行。
- 只拦新连接：已建立的 socket 不会被踢下线；名单变更后要让现有会话按正常流程离开。
- 名单是枚举的：新扫描源要人工维护，没有任何自动学习。

### 历史记录（已移除的两层）

原名单还包含 133 个机房 / 云 / 廉价 VPS / 防弹主机 ASN 与 TW/VE/EC 三个国家。核对时发现：
`AS6871`（英国电信家宽）、`AS4773`（新加坡移动）是正经消费级运营商，挡了会误伤真实玩家；
`114.114.114.114`、`223.5.5.5` 也曾在 ASN 集合里（公共 DNS，不能当「大陆放行」样本，测试已改用
`202.96.128.86`）。这批号码与集合随两层一起移除；要恢复，需要在 `server/netBlock.js` 里重新加入，
并自备 `GeoLite2-ASN.mmdb`。住宅代理本来也拦不住（出口就是普通家宽），边缘侧如需拦截请用 Cloudflare 规则。
