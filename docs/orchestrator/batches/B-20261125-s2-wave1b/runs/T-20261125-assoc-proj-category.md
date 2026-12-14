# T-20261125-assoc-proj-category 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261125-assoc-proj-category.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261125-s2-wave1b
- 工作分支：orch/T-20261125-assoc-proj-category；最新提交：05072cb2
- 当前阶段：READY_TO_MERGE（等待用户合并）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h15m（Agent 1h44m + 测试 31m21s）；消耗：agy 2.07M · claude 12.08M ($5.94)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-25 17:53:20 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-25 17:53:22 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-25 17:53:23 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261125-assoc-proj-category 与独立 worktree，先做第 0 步 |
| 2026-11-25 18:28:41 +09:00 | STEP0_IMPL | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-assoc-proj-category_Q1.md |
| 2026-11-25 18:30:39 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按建议 |
| 2026-11-25 18:57:38 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 b9808b4c |
| 2026-11-25 19:02:51 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261125-assoc-proj-category |
| 2026-11-25 19:17:56 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回（含健全性缺陷 2 个，自主返工） |
| 2026-11-25 19:42:05 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 efb79161 |
| 2026-11-25 19:47:15 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261125-assoc-proj-category |
| 2026-11-25 20:00:37 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（REWORK_LIMIT）；决策单 docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-assoc-proj-category_Q2.md |
| 2026-11-25 20:25:07 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q2：选 A，续跑（→ ACCEPTING）；继续 |
| 2026-11-25 20:26:23 +09:00 | ACCEPTING | MERGE_GATE | 独立验收通过（PASS_WITH_NOTES） |
| 2026-11-25 20:36:05 +09:00 | MERGE_GATE | READY_TO_MERGE | 预演合并门禁全绿，终态已推送 orch/T-20261125-assoc-proj-category |

## 主控实测

- preflight：退出码 0；regress 40/40；catalog 一致
- regress --full：40/40
- patch_census：| 合计 | 51 | 21 | 6 | 289（+7） | 106（+2） | 36 | 9 |
- impact_scan：可比 4625 个，预测外 0 处
- fuzz：种子 20280024，健全性缺陷 0/0
- merge_gate：预演合并 regress --full --with-cli 40/40

## 预期外情况

- 【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-assoc-proj-category.md §“用户已定”第 35 行注明规范口径开跑前请用户确认且第 78 行要求未确认时发 NEED_HUMAN，但编排器在确认结果未补记进交接单的情况下已启动 STEP0_IMPL；本轮完成全部第 0 步设计卡与隔离原型实测并提交日志后，合并所有待裁定项一次性发出 NEED_HUMAN。
- 【流程摩擦·agy-code·第 0 步：写设计卡】docs/handoff/T-20261125-assoc-proj-category.md 第 65 行（要求 E0203-N30～N44 结论不变）及 docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/README.md（预期 d254.jn 零错误）与“单级/多级投影统一入口”及 core/03 §3.3 视图逃逸健全性存在实质冲突；本轮未擅自改写语料或加特判，已附完整实测证据交由 NEED_HUMAN 裁定。
- 编写多级投影正例 E0203-P14 时顺手发现 impl 签名校验 keyNorm 仅归一单级 Self.X、未归一多级 Self.It.Item，已复用 resolveAssocChain 一并根治。
- 将 borrow_cfg/types.ts#abstractCoreBounds 限定为仅对当前作用域类型形参根（scope.allTypeParams）生效后，未归一具体投影 E0345-N320 不再叠报 E0211，全仓 impact_scan 精确收敛到 d254/d255/d256 三份复现探针。
- 【流程摩擦·claude-acceptance·独立复核】交接单“用户已定”第 2 条要求验收线把规范口径的确认结果补记在该节，但编排模式只允许验收线追加交接单末尾的结论；已改为在验收报告 §2 和交接单 `## 验收结论` 里补记 Q1 确认结果，原节不动。
- 【流程摩擦·claude-acceptance·独立复核】主控确定性门禁全绿、impact_scan 预测外变化为 0，却没能发现本单引入的视图容器健全性回归（全仓没有对应样本），只能靠留出探针发现；已在返工条目里要求补语料，作为门禁覆盖面的提醒上报。
- 【流程摩擦·claude-acceptance·独立复核】交接单“需要停下来问”第 2 条要求保守误拒时停下来问，验收 SOP §5 第 4 条又只允许 1 轮自动返工，但 SOP 只为健全性缺陷规定了第 2 轮熔断去向，“第 2 轮出现非健全性的本单误拒”该怎么处理没有写；我按交接单给 NEED_HUMAN，gate_type 选 REWORK_LIMIT。
- 新增台账 D259（Minor，误拒）：借用层的泛型类型字段投影没有记录所属 trait，宿主或形参同时满足两个都声明 Item 的 trait 时，复制误报 E0211（探针 r07 / r07d）；用户 Q2 选 A，定登记留后续单。
