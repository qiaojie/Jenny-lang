# T-20261205-slice-c-4-explicit-stack-perf 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-slice-c-4-explicit-stack-perf.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-slice-c-solver
- 工作分支：orch/T-20261205-slice-c-4-explicit-stack-perf；最新提交：eb555306
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h19m（Agent 1h51m + 测试 27m56s）；消耗：agy 746.8k · claude 11.31M ($5.25)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 20:08:50 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-07 01:26:15 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-07 01:26:17 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261205-slice-c-4-explicit-stack-perf 与独立 worktree，本单不需要第 0 步 |
| 2026-12-07 02:29:47 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 74eb5bfc |
| 2026-12-07 02:39:28 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-slice-c-4-explicit-stack-perf |
| 2026-12-07 04:18:23 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（793ec2e8，未推送） |

## 主控实测

- 自检分步耗时：preflight 1m38s · regress 4m55s · regress --catalog 0s；合计 6m34s
- verify：通过 @3c7dd440（第 3 次，394.0s；regress 47/47）
- 预检分步耗时：preflight 2m5s · regress 4m22s · regress --catalog 0s；合计 6m27s
- preflight：退出码 0；regress 47/47；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 2s · E16x 交叉校验（--full --fast） 37s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 28s；合计 1m9s
- regress --full --fast：47/47（全量复用 PREFLIGHT 在 4e4d9ea4 上的实测；E16x --full --fast 本次实跑通过）
- patch_census：| 合计 | 78 | 29 | 5 | 237（-6） | 123（-4） | 47 | 12 |
- impact_scan：可比 8354 个，预测外 0 处
- fuzz：种子 464971010，健全性缺陷 0/0

## 任务告知与需留意事项

- ty_audit 在 benchmarks 集检出的 6 处 IdentExpr 缺 ty 均来自 bf2ce324 新增的 benchmarks/std_probes/math_scale.jni 中已解析模块路径前缀 math（非值位置，与 C-3 终态一致，非本单回归），其余 6 个核心输入集 117,983 节点覆盖率全为 100.0%、写入冲突 0。
- 端到端 jenny check CLI 左深加法链上限由 544 项升至 946 项，947 项爆在下游 ownership_checker.ts:3577（containsUserDrop）；经 coreOf 的 decl_check 单独调用达 2,905 项（2,906 项爆在上游 core/lower.ts:59），直造 Core AST 达 5,000+ 项无 decl_check 爆栈，均严守交接单范围未改动上游与下游。
- 除交接单点名模块外，顺手将实际先于 checkTopDecls 爆栈的 bounds.ts walkTypes 以及 synth.ts synthSettled/isDeferrableLitExpr/bindCond、check.ts runCheckStack/litFits、type_utils.ts placeKey、unprovable.ts probeRef 一并显式栈化并清理死代码 decl_index.ts:resolveAssocBinding，双树对拍 0 差异。
- C.3 patch_census 中 decl_check* 旁注表 T 已归零（4→0，全仓 5 达最优目标）、K 恒 0、R 全仓 -27、W 全仓 -5；S/F/W 绝对值高于设计卡乐观目标系正则计入 shellOf 后的 coalesce/EXPR_KINDS 及常规 TypeExpr/Pattern/Stmt switch，切片 C 期间全仓 S 净增 0、W 净降 5。
- 本批次 fuzz 新种子 464971009 已追加登记至批次 fuzz_seeds.json（phase: IMPLEMENTING），未改写全局 fuzz_seeds.json。
- 新登记 D393（⚪ 结构债，开放）：左深链每层二元节点都重新收集并求解整棵左子树，导致纯字面量深链和带错深链的检查耗时约为三次方。900 项字面量链要 191～227s（merge-base 只要 3.8s），带错字段链 900 项要 951s（基线 127s）；检查结论与基线一致，不是健全性问题，不阻塞 D139。
- 实施日志说本单“消除 O(N²) 重复求值”，这只对合法的变量链、方法链和字段链成立；纯字面量链在基线被 depth>24 截断掩盖（快但会误报 E0348），本单按交接单去掉截断后问题才显出来。
- synthMemo 在同一次 inSettleExtent 内跨语句存活，命中时只比 env 的身份和尺寸；撤回变异 V4 证实现行语言下没有可观测影响，但将来放开遮蔽或在原 env 上撤销窄化时需要复核。
- 端到端 CLI 仍会在下游 ownership_checker.ts 和 borrow_cfg 爆栈（例如 && 链 900 项、方法链 900 层），基线同样如此，交接单 §2 已明确排除在本单范围外。
- E38 耗时守卫的三个探针都是合法程序，覆盖不到纯字面量深链和报错路径的耗时。
- 收尾：D139 状态追加为已验收（根本），切片 C 的 9 条同根台账已全部验收；todo.md 中切片 C 的三处待办已勾选。
