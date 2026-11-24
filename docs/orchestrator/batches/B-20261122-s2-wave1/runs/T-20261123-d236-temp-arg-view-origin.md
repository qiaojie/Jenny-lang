# T-20261123-d236-temp-arg-view-origin 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261123-d236-temp-arg-view-origin.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261122-s2-wave1
- 工作分支：orch/T-20261123-d236-temp-arg-view-origin；最新提交：de1ee695
- 当前阶段：READY_TO_MERGE（等待用户合并）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h13m（Agent 1h43m + 测试 29m22s）；消耗：agy 1.61M · claude 18.00M ($8.71)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-24 01:50:00 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-24 01:50:00 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261123-d236-temp-arg-view-origin 与独立 worktree，先做第 0 步 |
| 2026-11-24 02:13:12 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SCOPE_CHANGE）；决策单 docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-d236-temp-arg-view-origin_Q1.md |
| 2026-11-24 11:47:58 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 A，续跑；继续 |
| 2026-11-24 11:49:21 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 20d941d6 并推送 |
| 2026-11-24 11:54:20 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-24 12:36:00 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 a5f30d67 |
| 2026-11-24 12:41:01 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261123-d236-temp-arg-view-origin |
| 2026-11-24 13:06:54 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-d236-temp-arg-view-origin_Q2.md |
| 2026-11-24 13:07:57 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q2：选 A，续跑；好的 |
| 2026-11-24 13:17:18 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 496cb7d9 |
| 2026-11-24 13:22:22 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261123-d236-temp-arg-view-origin |
| 2026-11-24 13:31:14 +09:00 | ACCEPTING | MERGE_GATE | 独立验收通过（PASS） |
| 2026-11-24 13:39:29 +09:00 | MERGE_GATE | READY_TO_MERGE | 预演合并门禁全绿，终态已推送 orch/T-20261123-d236-temp-arg-view-origin |

## 主控实测

- preflight：退出码 0；regress 40/40；catalog 一致
- regress --full：40/40
- patch_census：| 合计 | 51 | 22 | 6 | 270 | 105 | 35 | 9 |
- impact_scan：可比 4430 个，预测外 0 处
- fuzz：种子 20280015，健全性缺陷 0/0
- merge_gate：预演合并 regress --full --with-cli 40/40

## 预期外情况

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】按提示词“批量跑探针用 Bash(node *)、不要写文件”：我想用 node --input-type=module -e 内联脚本在系统临时目录跑 3 个补充探针（R1_dyn_named_inner、R7_fnval_req_temp 等）来复核实施方的正交扫描，被权限拒绝；只读阶段又不能写脚本文件，所以只复跑了仓库里现成的 run_probes.mjs，正交扫描其余格子和“全仓 impact_scan 零变化”只能按实施方自报数字核对，没有独立实测。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】第 0 步核对要求评审 impact-predict 是否合理，但实施方的原型修复代码只存在于他们自己的导出副本里，没有提交到分支，验收线看不到原型 diff，只能对照设计卡文字和现有代码推断改动点。
- 【流程摩擦·agy-code·编码与自检】fuzz.ts 的 withMain 会删去目录种子的 u.src 路径，但 fuzz.ts:869-871 仅跳过含 lib/ 或 Tapestry.toml 含 path = 的目录种子，未跳过同包多模块目录语料；变异同包 dep.jn 时 checkerVerdict 以 pkg=null 零诊断放行而 jrt 同装两文件跑出预期 UAF，造成 E24 误报。本单未改动测试基础设施 fuzz.ts，改为将新增跨模块语料 E0207-N61/N66 对齐 E0207-N30 的 path = "dep" 跨包布局，并将同包 case.dep 检验锁入 flow_summary_tests T52。
- 【流程摩擦·claude-acceptance·独立复核】验收 SOP §5 第 4 条要求带任何健全性缺陷都不能给“已验收”，但本轮发现的 D248 是基线就有、范围外、根因不同的缺陷，导致合格的修复只能挂“不通过（待用户裁定）”；我按规则给了 NEED_HUMAN，并把“另开单后按已验收收尾”列为推荐选项。
- 【流程摩擦·claude-acceptance·独立复核】带环境变量前缀的命令（D236_VERBOSE=1 node …）和 cd && ls && cat 被权限拒绝；我给探针脚本加了 --verbose / --only= 参数，查看文件改用 Read / Glob。
- 【流程摩擦·claude-acceptance·独立复核】交接单结论首行只能写三个固定词，“修复合格、因范围外既有缺陷待裁定”只能写成“不通过（待用户裁定）”，字面上容易被误读为修复不合格；我照写，并在结论正文里说明了原因。
- 【流程摩擦·agy-code·编码与自检】编排器 Q2 选 A 拍板（D236 按已验收收尾、D248 另开单）后，decide --choice A 仍将任务从 BLOCKED_HUMAN 路由回实施线返工轮而非直接进入验收收尾，多跑一轮实施与完整 regress/preflight；处理为不改已过验编译器源码，利用返工轮补齐验收报告 §5 建议的 A6 锁定语料 E0202-N91、注明 A2/A3/A5/A8 精度性质并同步台账与交接单汇总后交回验收线。
- 【流程摩擦·claude-acceptance·独立复核】编排器在用户 Q2 选 A（直接按已验收收尾）后，仍把任务退回实施线跑了一轮返工，而不是直达验收收尾；实施方顺便补了 A6 锁定语料，验收线照常复核。
- 【流程摩擦·claude-acceptance·独立复核】上一轮的导出副本已被清理，没法对两轮的编译器源码直接做哈希比对；我改为与 merge-base 重新 diff，逐处对照上一轮的审阅内容确认没有变化。
- 留出探针仍有 4 条与期望不符，全是已登记的既有问题：D248（健全性，用户 Q2 已定另开单）各 2 条、D249（误报 E0345）2 条，本轮没有新发现。
