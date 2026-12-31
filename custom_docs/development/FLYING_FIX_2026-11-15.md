# 飞行模型遮挡与第三期对空修复

用户反馈：飞行敌人可正常移动，但模型被高台遮住；卡达等多名对空干员无法攻击飞行目标。

## 修复

- `public/js/render/boardOcclusion.js` 仅对地面敌人启用地图深度裁剪。飞行敌人跳过滤镜；同一模型落地后恢复遮挡。地图、路线、飞行高度与模拟坐标不变。
- 第三期多名干员错误的 `canHitFly: false` 覆盖了职业默认值。`tools/build-data.mjs --repair-third-targeting` 使用本地官方 `character_table.json` 与当前特性文本恢复标记。
- 完整构建与定向修复共用 `tools/lib/attack-classification.mjs`，不修改战斗引擎索敌规则。
- 修复 53 名干员普通、精锐共 106 条记录。与修复前快照逐字段比较，只有 `canHitFly` 改变；再次执行修复返回 0 条变更。

## 验证

- 101 项测试通过：卡达、蓝毒、艾雅法拉、耶拉普通及精锐形态实际伤害纯飞行目标；地面限定职业、飞行路线、起飞/落地滤镜切换及相关文档检查。
- Edge + WebGL 实测：真实第三期 3D 地图中，飞行模型滤镜关闭、地面模型滤镜开启；页面无异常。截图：本机 `.cache/flying-occlusion-fixed.png`。
- 生产构建、类型检查、导入边界通过；修改文件 ESLint 无错误，build-data 保留原有一条注释警告。
- 黄金快速检查：roster 19、bonds 23、fields 6、matches 10、standins 5 个场景匹配；默认版本 DIY 场景 `diy-140` 与当前黄金基线不一致。本次未改默认版本数据或黄金期望，未将该检查报告为全通过。
- 日志：本机 `.cache/flying-regression.log`、`flying-browser.log`、`flying-build.log`、`flying-golden.log`。

服务端会缓存版本数据，已有对局也保存自己的战斗规格；重启服务并刷新页面后，新开对局使用修复后的数据。
