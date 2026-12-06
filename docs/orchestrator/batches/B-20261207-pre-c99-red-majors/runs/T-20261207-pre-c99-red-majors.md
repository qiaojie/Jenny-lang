# T-20261207-pre-c99-red-majors 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261207-pre-c99-red-majors.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261207-pre-c99-red-majors
- 工作分支：orch/T-20261207-pre-c99-red-majors；最新提交：5ed7bce2
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 58m34s（Agent 47m13s + 测试 11m21s）；消耗：agy 1.01M · claude 2.06M ($1.64)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-07 07:55:25 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-07 07:55:26 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-07 07:55:28 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261207-pre-c99-red-majors 与独立 worktree，先做第 0 步 |
| 2026-12-07 08:19:04 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 001c25e1 并推送 |
| 2026-12-07 08:22:20 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-07 08:54:09 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 01f4d5a1 |
| 2026-12-07 08:54:27 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261207-pre-c99-red-majors |

## 主控实测

- 自检分步耗时：preflight 12s · regress 4m1s · regress --catalog 0s；合计 4m13s
- verify：通过 @eeb03cf4（第 2 次，253.1s；regress 48/48）
- 预检分步耗时：preflight 11s · regress --catalog 0s；合计 12s
- preflight：退出码 0；regress 48/48（复用 eeb03cf4）；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 连带修复 borrow_cfg/build.ts:1697（Pass 2 coreImplId 补齐 canonImplBoundsSuffix）作用于所有 forType 为空且带泛型约束的固有 impl（不止常量泛型），已补非常量泛型反例 E0202-N157 与正例 E0202-P33 验证且全仓 8367 文件 impact_scan 新增接受为 0。
- 移除 D381 的 inFnWithBody 平行分流后，有体函数签名位与 .jni 及 Lean 4 预言机 mat.heap.opt.dyn 口径完全一致，已同步更新 E0302-N1.jn、E0515-N40.jn（impact_scan 归入内容不同）及 compiler/tests/sema/syntax_tests.ts:579 的断言；skip_gate 原 E0203-container 能力计数随删除 checkViewContainer 归零。
- D386 同步覆盖 effect_inferencer.ts 常量泛型形参位置对齐与 unifyImplTarget 常量匹配，顺手修复了跨包 ConstRes<4, i64>.drop 效果传导漏报 E0204 的同源缺陷（已由 flow_summary_tests T63 锁定）。
- 编码期观察到一处与本单无关的既有基线现象：在 trait 默认方法体中调用返回 void 的同 trait 方法（如 fn reset(mut self)）时，decl_check/unprovable.ts 的 fillExtOpaque 会在已接受单文件上触发 E0345/external-without-unloaded-import 跳过（返回非 void 如 i64 则正常），特此告知留待后续 decl_check 排期关注。
