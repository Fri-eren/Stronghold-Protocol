# 开发者控制台（Developer Console）

从「卫戍协议 20」移植的同款开发者控制台，包含两层：

1. **对局内发放面板**（房主在「同盟设置」里开启后，对局左下角 HUD 出现红色的控制台按钮）：
   - 「干员」「装备」「盟约层数」三个检索页，点条目即发放（走商店同一套原语：进手牌 / 进整备区 / 加层数）；
     发放的棋子与装备**不占用共享库存**（`acquireChess` / `acquireItem` 的 `fromPool: false`，件上带
     `itemPoolCopies: 0`），队友能买的份数不受影响；
   - 「对局」页：设置金币、跳转回合、结束本回合（跳转回合在信息确认 / 编队阶段、或战斗正在进行时被拒，回
     `WRONG_PHASE`；结束本回合在准备期触发准备截止，战斗期直接结算所有仍在打的战场）；
   - 每回合和整局均不限次数。服务器校验房间开关、操作阶段、目标 ID 和整备区容量。
   - 发放干员、装备或盟约层数会在顶部播报「{玩家}博士通过控制台获得了…」。使用次数供对局状态和存档记录。
2. **只读调试面板**（本机开关，房间与对局右下角，快捷键 **F8**）：
   - 诊断命令：`room` `match` `players` `me` `fields` `battle` `render` `version` `prefs` `copy` `clear`；
   - 作弊命令（仅房主、且房间已开启开发者控制台）：`gold` `chess` `item` `bond` `round` `phase` `lp` `hp` `teamLp` `level` `bounty` `strategy` `timers` `end` `raw`；
   - 作弊命令通过 `g.test` 由服务器应用。开启控制台的普通对局中，房主可连续执行同一条命令。

## 怎么用

1. **开启（房间层）**：进房后点底部 ⚙「同盟设置」→「开发者控制台」→「已关闭」点成「已开启」（客户端发
   `room.console.enable` / `room.console.disable`）。单人房间自己的座位就能改，其余房间需要房主；开局后固定，
   正在排队匹配的房间不能开启。
2. **开局**后 HUD 出现红色控制台按钮，打开即可发放。
3. **本机调试面板**：设置 →「开发者控制台」开关（默认关）→ 之后房间/对局右下角出现 DEV CONSOLE，按 F8 展开/收起。
4. 普通房间的 `g.test` 默认允许房主使用（与官方测试模式同一套命令）；公开服可用环境变量 `SP_DEV_COMMANDS=0` 关闭。

## 服务端

| 位置 | 作用 |
|---|---|
| `shared/constants.js` | `CONSOLE_ROUND_LIMIT` / `CONSOLE_TOTAL_LIMIT` 为 0，表示不限次数 |
| `shared/protocol.js` | `room.console.enable` / `room.console.disable`、`g.console { kind, id?, amount? }` |
| `server/lobby.js` | `Room.consoleEnabled`、`enableConsole` / `disableConsole`（单人房自己的座位或房主；开局前；排队中不能开）、room.state 字段、Match 选项、`g.test` 放行 |
| `server/match/match/console.js` | `MatchConsole.consoleGrant` / `consoleEndRound` 处理校验、发放和播报 |
| `server/match/Match.js` | `consoleEnabled`、`devCommands`（`SP_DEV_COMMANDS`）、命令审计 |
| `server/match/player/views.js` | `m.private.console`（enabled / 用量 / 上限） |
| `server/match/player/round.js`、`PlayerState.js` | 每回合 / 全场计数 |
| `server/match/host/proxy.js` | 把 `consoleEnabled` 透传给 Worker 对局 |

## 客户端

| 位置 | 作用 |
|---|---|
| `public/js/ui/console.js` | 发放面板（`ConsoleModal`） |
| `public/js/ui/devConsole.js` | 只读调试面板（`DevConsole`，F8） |
| `public/css/dev-console.css` | 调试面板样式 + 同盟设置里的开关 |
| `public/css/screens/game.css`（末尾） | 发放面板样式、`.gm__console` 按钮 |
| `public/js/screens/room.js` | 「开发者控制台」一行（房主；单人房为自己；开局前），发 `room.console.enable` / `room.console.disable` |
| `public/js/screens/game.js` | HUD 控制台按钮、`ConsoleModal`、`DevConsole` |
| `public/js/ui/settings.js` | 设置里的本机开关 |
| `public/js/ui/gameActions.js` | `actions.console(kind, id, amount)` |

## 验证

两个脚本都用真实 WebSocket 走一遍（先 `PORT=3999 node server/index.js`，再 `node tools/console-e2e.mjs`；
自选干员那条是 `node tools/console-e2e-diy.mjs`；地址可用 `SP_URL` 覆盖）：

```
hello → room.create → room.console.enable（room.state.consoleEnabled 变 true）→ room.contentReady { cs } → room.start
→ m.private.console { enabled: true, roundUses: 0, roundLimit: 0, totalLimit: 0 }
→ g.console funds / chess / item / bond 成功并计数 → 非法 kind 被拒（BAD_MSG）
→ g.test funds 成功（房主、devCommands）
→ 第二个房间：room.console.enable 再 room.console.disable（state 回到 false）→ 开局后 g.console 被拒（BAD_MSG）
```

`room.contentReady { cs }` 是开局前的必经一步（页面载入并校验房间的内容集），漏掉它 `room.start` 会回
`CONTENT_NOT_READY`；脚本从 `room.state.content.cs` 取值照做。自选槽那条同理，只是先 `room.diy` 放好
5 阶槽位，再发 `g.console chess chess_char_5_diy1_a`，看手牌里出现该槽位的棋子。

## 与「卫戍协议 20」的差异

- 未移植「测试木偶」：它依赖 20 版 `battleRunner.debugSpawn`（在浏览器运行中的战场注入敌人），本版 runner 没有该接口；发放面板的「对局」页因此只有金币 / 跳转回合 / 结束本回合。
- 调试面板的开关放在「设置」里（20 版只写了 localStorage，没有入口）。
- 同盟设置里的 ⚙ 在本版单人房间也会出现（20 版只在有同盟选项时出现），否则单人房无法开启。

## 自选干员（塔露拉 / 冻河 / 国度）在控制台里的位置

控制台的「干员」列表 = 商店棋子（`data/chess.json`）+ **你自己已填好的 4 个自选槽**。三名新干员是自选干员
（只在 `data/backups.json` 的 `units` 里，不是商店棋子），所以：

- 先在**干员调配 → 自选编队**把他们放进 5 阶 / 6 阶槽位；
- 再进对局打开控制台，列表里就会以该槽位出现他们的名字（如「塔露拉」，ID 是 `chess_char_5_diy1_a`，含普通/精锐两条）；
- 点一下发放，得到的是这个自选槽的棋子（客户端用你的选择解析成该干员）。

没放进自选槽时，控制台里没有他们——没有可发放的棋子记录，服务器也不会凭空造一个商店之外的干员。
`tools/console-e2e-diy.mjs` 是这个流程的端到端测试：塔露拉进 5 阶自选槽 → 开局 → `g.console chess chess_char_5_diy1_a`
→ 手牌里出现该槽棋子。
