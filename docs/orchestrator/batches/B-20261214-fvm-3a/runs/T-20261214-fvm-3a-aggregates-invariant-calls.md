# T-20261214-fvm-3a-aggregates-invariant-calls 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261214-fvm-3a-aggregates-invariant-calls.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261214-fvm-3a
- 工作分支：orch/T-20261214-fvm-3a-aggregates-invariant-calls；最新提交：cb10f815
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 2 次；预检重试 0 次；第 0 步退回 1 次
- 耗时拆解：总 2h45m（Agent 1h46m + 测试 59m8s）；消耗：agy 2.48M · claude 23.73M ($12.42)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-14 02:47:39 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-14 02:47:40 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-14 02:47:41 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261214-fvm-3a-aggregates-invariant-calls 与独立 worktree，先做第 0 步 |
| 2026-12-14 02:58:14 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 e868e091 并推送 |
| 2026-12-14 03:03:12 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-14 03:39:41 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c67a9f13 |
| 2026-12-14 03:39:49 +09:00 | PREFLIGHT | IMPLEMENTING | 预检失败，带日志回实施（重试 1/2） |
| 2026-12-14 03:40:51 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 73e170e8 |
| 2026-12-14 03:49:43 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261214-fvm-3a-aggregates-invariant-calls |
| 2026-12-14 04:06:08 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-12-14 04:27:43 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 d27e928c |
| 2026-12-14 04:28:41 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261214-fvm-3a-aggregates-invariant-calls |
| 2026-12-14 04:40:35 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261214-fvm-3a/decisions/T-20261214-fvm-3a-aggregates-invariant-calls_Q1.md |
| 2026-12-14 11:13:50 +09:00 | BLOCKED_HUMAN | STEP0_IMPL | 决策 Q1：选 A，续跑（→ STEP0_IMPL）；按推荐 |
| 2026-12-14 11:19:02 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 630ab8e9 并推送 |
| 2026-12-14 11:22:39 +09:00 | STEP0_REVIEW | STEP0_IMPL | 第 0 步核对 MINOR_FIX，退回重写（第 1 次） |
| 2026-12-14 11:28:18 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 bc3a85b7 并推送 |
| 2026-12-14 11:29:55 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-14 12:01:46 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 3abae32e |
| 2026-12-14 12:07:35 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261214-fvm-3a-aggregates-invariant-calls |

## 主控实测

- 自检分步耗时：preflight 2m6s · regress 5m42s · regress --catalog 0s；合计 7m48s
- verify：通过 @6c0ff93f（第 2 次，468.3s；regress 50/50）
- 预检分步耗时：preflight 5s · regress 5m39s · regress --catalog 0s；合计 5m45s
- preflight：退出码 0；regress 50/50；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 0s · E16x 交叉校验（--full --fast） 1m59s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 54s；合计 2m56s
- patch_census：| 合计 | 102 | 43 | 5 | 214 | 166 | 33 | 13 |
- impact_scan：可比 9996 个，预测外 0 处
- fuzz：种子 382505001，健全性缺陷 0/0
- regress --full --fast：50/50（全量复用 PREFLIGHT 在 8d815df7 上的实测；E16x --full --fast 本次实跑通过）

## 任务告知与需留意事项

- 规范灰区（建议入台账）：未显式标 pub 的 impl Trait for S 方法与 pkg 函数当前按私有不变式语义处理（不作为 struct invariant 边界），与中立层显式 pub 判据对齐，建议由验收线/排期评估是否入台账跟踪。
- 按交接单要求继续保留 D474 返回点形参遮蔽失败关闭防线，不提前放宽。
- 无需更新台账（交接单未点名既有台账编号；P-41 提案覆盖 FVM-1..FVM-4 全线且本单严格不改规范目录）。
- 无需更新台账（交接单仅要求保留 D474 失败关闭防线，不关闭或改写 D474；P-41 提案覆盖 FVM-1..FVM-4 全线且本单严格不改规范目录）。
- 规范灰区（建议入台账）：未显式标 pub 的 impl Trait for S 方法与 pkg 函数当前按私有不变式语义处理（不作为 struct invariant 边界），与中立层显式 pub 判据对齐，建议评估是否入台账跟踪。
- 排查附带发现 sema/const_eval.ts:758 对 @operator("==") 使用带引号原串比较（x.text === "=="），因本单严禁触碰 compiler/src/sema/** 未越界改动，本单在 fv/adt.ts 中改经 core/operator_attr.ts#operatorOf 完整兜底，建议后续单排查 const_eval。
- 按交接单要求继续保留 D474 返回点形参遮蔽失败关闭防线，且无需更新台账。
- 新登记既有台账 D477（待用户裁定）：trait 默认体 @operator("==") 被无 @operator 的固有同名 fn eq 遮蔽时，静态检查器 IT-4 过滤与 jrt/C99 运行期调用默认体存在三方分歧，不在本单修复；fv 侧已通过省略 inherentCover 过滤保守失败关闭。
- 新登记结构债台账 D478（开放）：sema/const_eval.ts#explicitEqTypes 与 decl_index.ts#constPrivateExplicitEq（按补充 A 保持逐位不动）待后续将 src/sema/user_eq.ts 纳入 lower_import_guard.ts 的 LOWER_ALLOWED_SEMA_FILES / NEUTRAL_SEMA_GUARDED_FILES 后统一收敛。

## 流程摩擦

- 【流程摩擦·agy-code·编码与自检】tools/preflight.ts 第 2 项三件套闭环核对 / 提示词仅要求在任务日志写“无需更新台账” / 交接单对 D474 仅声明“保留失败关闭防线、不提前放宽”被 extractNamedLedgerIds 误判为需更新台账，且 hasStructuredLedgerExemption 拒绝带自定义加粗前缀 `- **台账与提案更新说明**：无需更新台账（...）` 的行格式 / 改为独立结构化行 `- 台账闭环：无需更新台账：...` 后重跑 preflight 全部通过。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §1 文件边界禁止改 compiler/src/sema/**，铁律 2 要求单一真值源，E43 第 9 条又只允许 fv 导入 sema/core、不能导入 verify/**；“分量是否有用户 Eq”的权威判定在 verify/decl_check 里，在本单边界内既不能复用也不能下沉，实施方只能自建判定表导致漏判复发；复核轮按铁律 5 交用户裁定。
