# T-20261205-slice-c-4-explicit-stack-perf 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261205-slice-c-4-explicit-stack-perf.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261205-slice-c-solver
- 工作分支：orch/T-20261205-slice-c-4-explicit-stack-perf；最新提交：4e4d9ea4
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h12m（Agent 46m50s + 测试 26m3s）；消耗：agy 746.8k

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-05 20:08:50 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-07 01:26:15 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-07 01:26:17 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261205-slice-c-4-explicit-stack-perf 与独立 worktree，本单不需要第 0 步 |
| 2026-12-07 02:29:47 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 74eb5bfc |
| 2026-12-07 02:39:28 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261205-slice-c-4-explicit-stack-perf |

## 主控实测

- 自检分步耗时：preflight 1m38s · regress 4m55s · regress --catalog 0s；合计 6m34s
- verify：通过 @3c7dd440（第 3 次，394.0s；regress 47/47）
- 预检分步耗时：preflight 2m5s · regress 4m22s · regress --catalog 0s；合计 6m27s
- preflight：退出码 0；regress 47/47；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- ty_audit 在 benchmarks 集检出的 6 处 IdentExpr 缺 ty 均来自 bf2ce324 新增的 benchmarks/std_probes/math_scale.jni 中已解析模块路径前缀 math（非值位置，与 C-3 终态一致，非本单回归），其余 6 个核心输入集 117,983 节点覆盖率全为 100.0%、写入冲突 0。
- 端到端 jenny check CLI 左深加法链上限由 544 项升至 946 项，947 项爆在下游 ownership_checker.ts:3577（containsUserDrop）；经 coreOf 的 decl_check 单独调用达 2,905 项（2,906 项爆在上游 core/lower.ts:59），直造 Core AST 达 5,000+ 项无 decl_check 爆栈，均严守交接单范围未改动上游与下游。
- 除交接单点名模块外，顺手将实际先于 checkTopDecls 爆栈的 bounds.ts walkTypes 以及 synth.ts synthSettled/isDeferrableLitExpr/bindCond、check.ts runCheckStack/litFits、type_utils.ts placeKey、unprovable.ts probeRef 一并显式栈化并清理死代码 decl_index.ts:resolveAssocBinding，双树对拍 0 差异。
- C.3 patch_census 中 decl_check* 旁注表 T 已归零（4→0，全仓 5 达最优目标）、K 恒 0、R 全仓 -27、W 全仓 -5；S/F/W 绝对值高于设计卡乐观目标系正则计入 shellOf 后的 coalesce/EXPR_KINDS 及常规 TypeExpr/Pattern/Stmt switch，切片 C 期间全仓 S 净增 0、W 净降 5。
- 本批次 fuzz 新种子 464971009 已追加登记至批次 fuzz_seeds.json（phase: IMPLEMENTING），未改写全局 fuzz_seeds.json。
