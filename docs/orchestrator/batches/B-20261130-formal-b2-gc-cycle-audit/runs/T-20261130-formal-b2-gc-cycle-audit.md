# T-20261130-formal-b2-gc-cycle-audit 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261130-formal-b2-gc-cycle-audit.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261130-formal-b2-gc-cycle-audit
- 工作分支：orch/T-20261130-formal-b2-gc-cycle-audit；最新提交：0a44161b
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 4h23m（Agent 3h6m + 测试 1h16m）；消耗：agy 4.74M · claude 12.37M ($8.89)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-30 15:20:43 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-30 15:20:45 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-11-30 15:20:47 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261130-formal-b2-gc-cycle-audit 与独立 worktree，先做第 0 步 |
| 2026-11-30 15:31:32 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 8914f647 并推送 |
| 2026-11-30 15:35:31 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-30 17:46:42 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 9a50f726 |
| 2026-11-30 17:53:54 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261130-formal-b2-gc-cycle-audit |
| 2026-11-30 18:32:13 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-30 18:52:06 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 616c0439 |
| 2026-11-30 19:03:21 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261130-formal-b2-gc-cycle-audit |
| 2026-11-30 19:44:40 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（0c854b22，未推送） |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：验收复用 PREFLIGHT 同提交 fca8f91e：--mode lean 通过（X1✅ X2✅ X3✅ X4✅ X5✅）
- regress --full --with-cli：42/42（42 项复用 PREFLIGHT 同一棵树 fca8f91e 的实测；E16x 本次实跑通过）
- impact_scan：可比 6777 个，预测外 0 处

## 任务告知与需留意事项

- S2.6 合成析构契约告知：定理 ③ 充分性显式依赖复合局部释放单个 gc 字段后该槽立即置空并对 trace_fn 不可见（依据 next/03 §3.2 第 1 条、§2.2），已记入卷首注释、任务日志与交接单汇总，供 S2.6 设计卡与实施单固化为不变量。
- rcField : Nat 抽象与 B1 分工：GcCycleAudit.lean 将 rcField 建模为 Nat，抽象掉 u32 溢出上限（由 B1 GcRcGuard.tla 按 next/03 §2.2 第 5 条覆盖）。
- tools/orchestrator/gates.ts:497 通过 formalModeFor 自动继承 tools/preflight.ts 基于 tools/lib/formal_vectors.ts 的新分组，本单未改动 tools/orchestrator/。
- 基线既有无关测试漂移：全量运行 tools/tests/preflight_hooks_tickets_test.ts 时 162/164 通过（本单 case12 41/41 全绿），仅既有的 case6 失败 2 条断言，根因是 develop 基线上 compiler/src/check_file.ts:444 的 checkFile 签名已新增 gcOpts?: GcPolicyOptions 参数导致 case6 第 507 行硬编码 INJECT_ANCHOR 失配。因超出本单范围未顺手修改，供后续单独修复。
- S2.6 合成析构契约告知：定理 ③ 充分性显式依赖复合局部释放单个 gc 字段后该槽立即置空并对 trace_fn 不可见（依据 next/03 §3.2 第 1 条、§2.2），已记入卷首注释、任务日志与交接单汇总。
- 定理 ③ 出口计划覆盖边界：ScopeExitPlan 建模影子槽、非 gc 钩子及复合局部的 gc 字段与钩子字段，复合局部内嵌套的 heap B 盒字段与 handle(own) 主柄字段在 finishCompIfEmpty 中保守保持复合存活入根，供 S2.6 合成析构评审知情。
- rcField : Nat 抽象与 B1 分工：GcCycleAudit.lean 将 rcField 建模为 Nat，抽象掉 u32 溢出上限（由 B1 GcRcGuard.tla 覆盖）。
- tools/orchestrator/gates.ts:497 经 formalModeFor 自动继承 tools/lib/formal_vectors.ts 新分组，本单未改动 tools/orchestrator/；基线既有无关测试漂移（case6 锚点）已由验收线登记为 D328，本单无需更新台账。
- D328（基线既有的 preflight_hooks_tickets_test.ts case6 锚点漂移，首轮登记）仍开放，待排期。
- 定理③没有覆盖复合局部里的 heap B 盒字段和 handle(own) 字段的出口动作（保守处理），S2.6 合成析构引用③时需要知道这一点。
- 向量 graph 只导出 target 非空的影子槽和存活的栈复合，S2.6 消费方应把没出现的槽理解为不存在，而不是未登记的根。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器用 GIT_CONFIG_COUNT/KEY_0/VALUE_0 环境变量把 core.hooksPath 强制指向验收 worktree 钩子；这些变量会传进 preflight_hooks_tickets_test.ts 新建的临时迷你仓库，首笔提交被验收写入规则拒绝，测试直接抛异常。SOP 和提示词都没提到这点；验收线用 env -u 去掉这三个变量后才完成复核。
