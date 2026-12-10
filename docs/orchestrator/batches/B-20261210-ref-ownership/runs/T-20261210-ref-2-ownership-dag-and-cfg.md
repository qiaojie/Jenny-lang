# T-20261210-ref-2-ownership-dag-and-cfg 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261210-ref-ownership
- 工作分支：orch/T-20261210-ref-2-ownership-dag-and-cfg；最新提交：57aba69e
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 35m1s（Agent 29m34s + 测试 5m27s）；消耗：agy 602.2k · claude 2.49M ($1.95)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-10 13:22:23 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-10 13:22:25 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-10 13:22:25 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261210-ref-2-ownership-dag-and-cfg 与独立 worktree，先做第 0 步 |
| 2026-12-10 13:32:50 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 4d8245a6 并推送 |
| 2026-12-10 13:36:58 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-10 13:57:18 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 b66815b2 |
| 2026-12-10 13:57:39 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261210-ref-2-ownership-dag-and-cfg |

## 主控实测

- 自检分步耗时：preflight 1m32s · regress 3m39s · regress --catalog 0s；合计 5m11s
- verify：通过 @23cb7b69（第 1 次，311.0s；regress 50/50）
- 预检分步耗时：preflight 16s · regress --catalog 0s；合计 16s
- preflight：退出码 0；regress 50/50（复用 23cb7b69）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- verify/borrow_cfg/ir.ts 在 BcModule 上新增了 1 个可选只读元数据字段 typeEnv?: BcTypeEnv（未改任何 IR 语义节点或 borrow_cfg/types.ts），系交接单“禁触 sema/check.ts、清零 build.ts 全局状态、不改 IR 语义结构”约束交汇下的工程裁断（已获第 0 步核对补充 #1 放行）。
- callApply 与 calleeKey 因与 originOfCore / loanOf 构成 8 方法互递归 SCC，按无环要求归入 verify/ownership/origin.ts（偏离计划 §4.6 原列于 call.ts），理由已同步记入任务日志与 compiler_architecture_guide.md。
- 同步更新了 4 处受拆层影响的既有测试与守卫（run_tests.ts FC-10 迁至扫描 27 字段并加下限断言、lower_import_guard.ts 40/40 与 jrt_tests.ts:1984 覆盖 verify/ownership/、tools/tests/ref0_guards_test.ts 27/27 扩扫 verify/ownership/*.ts、type_tests.ts:97 透传 model.typeEnv），并行禁区改动为 0。
- 已更正第 0 步中关于 jrt_tests.ts Arena 一致性用例调用前未跑 buildBorrowCfg 的描述，并在导出副本实测确认 BASE 与 CUR 的 checkedFiles=265、totalMatchedBorrowGets=18 完全一致。

## 流程摩擦

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单自身口径冲突：一边写“不修改 ir.ts 语义结构，仅在 build.ts 内部消除全局状态”，一边禁止改 sema/check.ts，又要求 build.ts 零模块级可变状态。三条同时满足就只能经 BcModule 挂元数据、改动 ir.ts，实施方只好列成请验收线确认项，本轮在 step0_notes 裁断放行。
