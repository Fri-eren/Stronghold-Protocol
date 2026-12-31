# Golden results

The simulation is deterministic: the same seed and inputs give the same battle and the same match, bit for bit. These
files record the exact outcome of a fixed corpus of seeded scenarios, so a change that alters gameplay — even one meant
to be a pure refactor that only reorders random draws, hook order or iteration order — fails loudly instead of slipping
through.

- `tools/golden.mjs` builds the corpus from `data/*.json` (fixed order, fixed seeds) and reduces every scenario to a
  digest. Its header documents the families and the digest fields.
- `test/golden/<family>.json` hold the digests (`roster`, `bonds`, `fields`, `matches`, `standins`, `diy`).
- `test/golden.test.js` recomputes them and compares. On a mismatch it prints the scenario, the field and old → new.

2026-10-07 移植 xinhai-ai/Stronghold-Protocol `57d75e52` 的 #282 联防修复：保留本回合地形和各援助者的设备改造，逃脱模板只提供重入批次与路线。当前分支完整比对确认 6 个 matches 改变：
`coop2-NORMAL-3`、`coop2-HARD-4`、`coop3-ABYSS-5`、`coop4-ABYSS-7`、`coop2-NORMAL-8-serverrun`、`coop2-NORMAL-14-standins`。
同时修正黄金场景构造，让 `unite-1`、`unite-2` 也传入本回合 stageId；仅更新这 8 个基线，其余 275 场景不变。差异来自保留阻挡物后的寻路、伤害与漏怪变化及后续回合结果。

2026-10-18 修 凛御银灰 S3 变革已至 打不到空中单位（用户试玩：全是飞行敌人的波次它一次都不放）。数据里 S3 的触发是
`ACTIVE_RANGE`，而它的条件（「技能要跑的范围里有敌人」）用干员**基础** profile 判定——他是近战 PIONEER（`canHitFly` false），
飞行单位永远不算，技能一直就绪却永不释放；S3 的 `targeting` 也没声明 `canHitFly`，即便开启也打不到。**引擎保持与上游一致**，
修法照上游自己处理同类问题的先例（`821ab827` 赤刃明霄陈 S3，`op-chen3.js`）：kit 用 `skill.addTriggerRange` 把 S3 的攻击格
作为内容触发范围交给引擎（条目 `{ keys, profile: AIR }`），再加 `targeting.canHitFly` 与 beforeAttack 里用 `AIR` 选直线的
敌人。逐 tick 判定，没有自建的定时器。完整重算 287 场景，只有 `roster-043` / `roster-044`（都带 `chess_char_5_14`）改变，
且**结果与最初那版引擎内修法逐字节相同**（击杀 60→64、漏怪 4→0、`statusApplied` 保持 3252）——换机制不换结果。

## The corpus

2026-12-08 塔露拉在规程中恢复灼燃损伤、怒火和足迹。爆发与足迹改变了击倒、漏怪、首领伤害及由此产生的对局结果。

- 上下半共同变化的阵容场景为 `roster-022`、`roster-024`、`roster-047`、`roster-058`、`roster-060`。上半另有 `roster-045`，下半另有 `roster-046`。
- 上下半共同变化的战场为 `boss-boss_1-pair`、`boss-boss_3-solo`、`boss-boss_7-pair`、`hidden-boss_9-solo`、`boss-boss_12-pair`、`hidden-boss_14-pair`、`hidden-boss_16-solo`。
- 上半整局场景为 `solo-HARD-1`、`coop4-FUNNY-6`、`coop2-NORMAL-8-serverrun`、`coop2-ABYSS-10-boosted`。下半为 `solo-NORMAL-1`、`solo-NORMAL-2`、`solo-HARD-1`、`solo-HARD-2`、`solo-ABYSS-1`、`coop4-FUNNY-6`。

2026-12-08 汲取者装备吸血无视禁疗，改变了有相关装备的 `roster` 和 `standins` 场景。伊桑售出、异客发奖和吸血结算影响了整局的阵容、随机抽取和战况。关闭本次改动后，下列场景与原基准一致。

- 上半 `roster-015`、`roster-029`、`roster-044`、`standin-10`、`coop2-NORMAL-3`、`coop4-FUNNY-6`、`coop2-NORMAL-70-diy`。
- 下半 `roster-008`、`roster-022`、`roster-044`、`standin-10`、`solo-HARD-2`、`coop4-FUNNY-6`、`coop2-NORMAL-8-serverrun`、`coop2-NORMAL-14-standins`。

2026-12-09 维式重锤恢复灼燃等装备效果，汲取者装备计入附加伤害，莫菲丝增加卡尔顿阻挡的攻击目标。这些变化影响伤害、恢复、击倒和漏怪。整备回归用例覆盖机械师发奖时的盟约库存回退。

- 第三期上下半共同更新的阵容编号为 `004`、`011`、`012`、`018`、`025`、`027`、`033`、`040`、`047`、`049`、`052`、`054`。上半另有 `020`、`045`，下半另有 `005`、`019`、`031`、`041`。
- 共同更新的战场为 `boss-boss_1-pair`、`boss-boss_1-solo`、`boss-boss_2-solo`、`boss-boss_3-pair`、`boss-boss_4-pair`、`boss-boss_7-solo`、`hidden-boss_8-pair`、`hidden-boss_9-pair`、`hidden-boss_10-pair`、`boss-boss_11-pair`、`boss-boss_11-solo`、`boss-boss_12-pair`、`boss-boss_13-pair`、`hidden-boss_14-pair`、`hidden-boss_15-pair`、`hidden-boss_15-solo`、`hidden-boss_16-pair`、`hidden-boss_16-solo`、`boss-boss_17-pair`、`unite-1`。下半另有 `boss-boss_12-solo`。
- 共同更新 `standin-02`、`standin-05`、`standin-07`、`diy-079`、`diy-080`、`coop2-NORMAL-5-coverage-diy`。上半另有 `bond-kazimierzShip-high`，下半另有 `coop4-FUNNY-6`、`coop2-NORMAL-14-standins`。
- 莫菲丝也影响第一期上半的 `diy-093`、`diy-094`，第一期下半的 `diy-096`，第二期上半的 `diy-124`、`diy-125` 和第二期下半的 `diy-140`、`diy-141`。

2026-12-09 暴躁铁皮的装备结算、云迹二技能的目标数、克莱门莎与塔露拉的三技能施放条件改变了以下场景。

- 第三期上下半共同更新 `roster-021`、`boss-boss_1-pair`、`boss-boss_3-pair`、`boss-boss_6-solo`、`hidden-boss_9-pair`、`hidden-boss_9-solo`、`boss-boss_11-solo`、`hidden-boss_14-pair`、`hidden-boss_16-pair`。
- 第三期上半整局更新 `coop2-NORMAL-8-serverrun`、`coop2-ABYSS-10-boosted`。下半更新 `solo-NORMAL-1`、`solo-NORMAL-2`、`solo-HARD-1`、`solo-ABYSS-1`、`coop4-FUNNY-6`、`coop2-NORMAL-70-diy`。
- 第二期下半更新 `diy-135`、`diy-136`。

2026-12-09 雪山巨人的绕障与圆形攻击范围改变了第三期上半的 `bond-kjeragShip-high`、`coop2-NORMAL-3`、`coop4-ABYSS-7`、`coop2-NORMAL-1-coverage-standins` 和 `coop2-NORMAL-1-unowned-roster`。战场 #09 的领袖巡逻另有首领回归用例验证左右两侧实际经过的地块。

2026-12-09 云迹二技能按起飞后的攻击范围自动施放。第三期上下半更新 `roster-005`、`roster-007`、`bond-miraShip-high` 和 `coop2-ABYSS-10-boosted`。上半另有 `bond-skillfulShip-low` 和 `bond-skillfulShip-high`。

2026-12-05 第三期按实测更新装备库存、合成返还和固定赠装。装备获取、合成及后续编队变化影响上半的 `coop4-FUNNY-6`，以及下半的 `coop4-FUNNY-6`、`coop2-NORMAL-14-standins`、`coop2-NORMAL-1-coverage-standins`、`coop2-NORMAL-1-unowned-roster`。

2026-12-05 第三期上下半以实测阶数表取代 11 个干员的沿用库存。商店按剩余份数抽取，库存变化改变了阵容和后续战况，因此重算两版 `matches.json` 的全部 21 个场景。对照旧库存确认两版均为全部 21 个场景变化。

2026-12-05 承曦格雷伊精锐攻击增加第二段余震，上下半的 `roster-007` 及上半的 `bond-preciShip-high` 改变。下半装备特质恢复后改动整备期抽取和阵容，更新 `coop4-ABYSS-7` 和 `coop2-ABYSS-10-boosted`。

2026-12-05 修复暴躁铁皮「大丑的愤怒」的友伤，以及玛恩纳的技能范围触发。第三期上下半的默认技能和部分备选技能因此改变了战斗结果。

- 上半场景 `roster-013`、`roster-015`、`roster-050`、`roster-052`、`bond-kazimierzShip-high`、`bond-raidShip-high`、`bond-sargonShip-low`。
- 下半场景 `roster-013`、`roster-015`、`roster-051`、`roster-053`、`bond-docShip-high`、`bond-kazimierzShip-high`。
- 上下半共有场景 `boss-boss_2-solo`、`boss-boss_6-pair`、`hidden-boss_8-solo`、`boss-boss_11-pair`、`boss-boss_13-pair`。

2026-10-13 固定赠品装备库存改用主上游 0.2.5 的实现（`requirePool: false` + `isUnlimitedGiftItem`：赠品照常占 1/2 份、允许超过库存上限）。本分支 2026-10-11 移植 xinhai `1cf48618` 的「赠品占 0 份」provenance 模型整体移除，`piece.itemPoolCopies`、`pool.occupied()` 与 `test/match/passive-item-stock.test.js` 一起走；固定赠品的覆盖由上游的 `test/match/community-round30.test.js` 承担。完整重算 287 场景：与基线零变化——语料没有触发赠送与库存耗尽的交互路径。

| family | what runs |
|---|---|
| `roster` | 49 battles: every visible chess record (normal and elite) with every selectable skill and module (DESIGN §16), 12 operators per battle on a real stage (all 11 in turn) against the round's real wave three times over, every non-leader enemy kind of `data/enemies.json` as extra spawns (half of them bounties), placeable summons on the board, every equipment item, band, battle-side 机变 card and stage map card in turn, bonds from the board |
| `bonds` | 46 battles: every bond at its activation threshold (1 layer) and at its top tier (999 layers) |
| `fields` | 22 battles: every Final Assault / Hidden Core leader on a pair and a solo template (shared pool, 200 s cap) and the 联防 field with 1 and 2 helpers on the round's stage, both halves (carried HP / SP, a knocked-out operator, two leakers' enemies) |
| `matches` | Full matches in virtual time: bot-only solo and co-op, server-run combat, boosted Hidden Core runs, partially owned human rosters and a human with no NORMAL operators (AI 托管, offline; `standIns` records the fielded stand-ins per round), and human 自选 picks with 调度中心 level 5 from the first prep (`diy` records shop draws and deployed pieces). `matchScenarios()` lists every configuration. |
| `standins` | 10 battles: every NORMAL chess record (normal and elite, 110) fielded as its 补位 stand-in (`standIn: true`: the stand-in's body, backup skill / module and kit — all 17 stand-ins, every skill a chess names for them), 12 per battle by strength band, laid out by the stand-in's position on a real stage, against the round's real wave three times over plus 8 ground enemy kinds (melee stand-ins always meet an enemy), an item each, bonds from the board |
| `diy` | battles of 自选 pieces (a DIY slot with its `diy` pick, `shared/diy.js`): every owned 6★ with an operator kit (`kits/index.js OPERATOR_KITS`) in each form of tiers 5 and 6 (normal; elite with no module and with each module) under each skill, then every prototype pick with a kit at its locked selection, normal and elite, 12 per battle against the round's real wave; a new operator kit adds its scenarios (the battle count grows with the kits) |

Battles go through the production BattleSpec path (`server/sim/spec.js`, as browsers and the server's headless fields
run them); matches construct `Match` directly with a `VirtualScheduler`. Every option is explicit, so a change to a
test-harness default never moves a digest.

What a digest ignores on purpose (it does not affect gameplay): object key order, engine unit ids (snapshot ids are
renumbered by first appearance, units are named by board uid or def id), board piece uids, the order of client events
within a tick (they are counted, not hashed) and wall-clock time. Damage / healing sums are rounded to integers and HP
to 2 decimals.

`npm test` runs the fast subset: the scenarios marked `"fast": true` in the golden files, selected by `isFast` in
`tools/golden.mjs`. `GOLDEN_FULL=1` checks everything. Use the listing commands below to inspect the current corpus
and fast subset.

## Workflow

```sh
node tools/golden.mjs --list                     # list the current corpus without running it
node tools/golden.mjs --fast --list              # list only the fast subset
GOLDEN_FULL=1 node --test test/golden.test.js   # the whole corpus (≈ 20 s with 4 worker threads)
node --test test/golden.test.js                 # the fast subset
npm run golden                                  # the same comparison from the tool (all families, a short report)
npm run golden:update                           # recompute and rewrite test/golden/*.json
node tools/golden.mjs --twice                   # determinism: the corpus twice in one process, the second pass reversed
```

- **A refactor commit must never change these files.** Run `GOLDEN_FULL=1 node --test test/golden.test.js` before
  committing it. If a digest moves, the refactor changed behaviour: find out why (the first differing value of `snaps`
  says when two runs parted, in 10-game-second steps) instead of updating the files.
- **An intended gameplay change** (a fix, new content, a data rebuild): run `npm run golden:update` and commit the
  changed files together with the change, saying in the commit message which scenarios moved and why. Until the
  official versions' M1 started, `test/versions-default-guard.test.js` (G1) also pinned the sha256 of these files and
  of the default `data/*.json` as the M0 merge check (DESIGN §35.22.2); M1 deleted it (§35.23), so these files and
  `test/golden.test.js` are the only pin again.
- **Reviewing the diff:** every scenario is a block of its own and every unit / enemy / round is one line, so a diff
  shows which scenarios moved and which values changed. A change confined to the scenarios that contain the touched
  operator, enemy or rule is expected; a change everywhere (every `rngDraws`, every `snaps`) means something global
  moved — the RNG draw order, the tick order, a shared rule.
- **Adding to the corpus** (a new family, more scenarios, a new digest field) changes the files by design: do it in a
  commit of its own, never together with a refactor.
- A new engine hook, event or chess record does not change the digests of the existing scenarios by itself — the
  hook list is frozen in the tool and the corpus is regenerated only on `golden:update` — but new data records do join
  the corpus there (the roster family enumerates `data/chess.json`).

The original stand-in / DIY seeds remain as outcome regressions even when they field no such operator. The
`coop2-NORMAL-1-unowned-roster` scenario supplies no owned NORMAL operators, so stand-in coverage does not depend on
the bot choosing one of a small set of missing operators. `coop2-NORMAL-5-coverage-diy` covers the DIY path.

Historical versions (0.3.2 M2): pass `--version <official-id>` to use the snapshot in an isolated process/worker.
The six corpora live under `<versionSlug>/`; root JSON files remain the default. Generate a historical corpus with
`node tools/golden.mjs --version act1autochess --update --twice`; the second pass reverses scenario order.
`test/versions-golden.test.js` checks corpus identity, engine errors and representative worker execution.

For 规程 `act3autochess@V3_1`, the solo scenarios use 极速模拟 and numbered levels 5, 14 and 20. Leader field cases follow each mode's current template list.
