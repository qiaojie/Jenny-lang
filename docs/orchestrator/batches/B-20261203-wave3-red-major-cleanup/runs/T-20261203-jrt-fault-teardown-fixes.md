# T-20261203-jrt-fault-teardown-fixes 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261203-jrt-fault-teardown-fixes.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261203-wave3-red-major-cleanup
- 工作分支：orch/T-20261203-jrt-fault-teardown-fixes；最新提交：14197b8e
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h39m（Agent 1h30m + 测试 9m18s）；消耗：agy 1.45M · claude 16.75M ($8.05)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-03 23:45:20 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-03 23:45:23 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-03 23:45:24 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261203-jrt-fault-teardown-fixes 与独立 worktree，先做第 0 步 |
| 2026-12-04 00:04:07 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 92b6235b 并推送 |
| 2026-12-04 00:08:28 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-04 00:52:59 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261203-wave3-red-major-cleanup/decisions/T-20261203-jrt-fault-teardown-fixes_Q1.md |
| 2026-12-04 00:54:02 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q1：选 A，续跑（→ ACCEPTING）；按推荐 |
| 2026-12-04 01:26:03 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（a7f64f97，未推送） |

## 主控实测

- 验收事实分步耗时：导出待验树 0s · regress --full --with-cli 7m49s · regress --catalog 0s · 导出基准树 0s · patch_census 0s · impact_scan 1m17s · fuzz 12s；合计 9m18s
- regress --full --with-cli：46/46
- patch_census：| 合计 | 69 | 27 | 9 | 273（-2） | 125 | 41 | 11 |
- impact_scan：可比 7790 个，预测外 0 处
- fuzz：种子 675988005，健全性缺陷 0/0

## 任务告知与需留意事项

- 合并后台账同时带有基准的 D369/D370（mut dyn 独占性漏洞，计划随 P-38 一起根治）和本单的 D371（arena 守卫视图被 own 移交后仍可复读，用户已在 Q1 裁定为基线既有缺陷，另案高优排期），三条都还是开放的 🔴 Major。
- develop 这次合进来的内容只有文档、提案和探针（P-38 评审材料、交接单、日志、todo），没有改编译器或标准库代码，所以对本单的回归结果预计没有影响，以主控实测为准。
- 新登记 🔴 Major D372（基线既有，范围外，merge-base 50757e0e 1:1 复现）：局部变量或普通结构体字段上的 gc? T / gc? fn 调用 .take() 时，检查器零诊断接受，jrt 报 illtyped；根因是 gen.ts 先对接收者做载荷自动解引用再按方法分派，与本单 D357 根因独立，不计入 soundness_defects。
- D357 新增的 gcEnterMethodGuard take→Reserve 分支目前只在 D372 的失败路径上可达，撤回它 E20 仍全绿；已写进 D372 关闭条件，修复时一并锁定。
- D371（🔴 Major）与 D334（🟡 Minor）仍开放，用户已在决策 Q1 选 A 裁定为范围外，D371 另案高优排期。
- T19 退役后，固定种子 --gc-fault 回归项还没接入主控门禁，由本单合入后单开的 gates.ts 手动小单承接。
- 行为口径变化（与 core/04 §7.6、D332 一致）：可恢复故障拆除后的泄漏现在一律报 leak；容器内多个元素的钩子先后故障时，从原来只报首个故障变为升格 FAULT_DURING_TEARDOWN。下游测试或语料如出现差异，属于预期变化。
- 撤回变异证据修正：实施方称撤回钩子帧展开时 p03_ret_ensures 同构用例会报 GC_AUDIT_MISSED_ROOT，实测该用例仍是绿的，这一刀是由 double_hook_frame 用例抓到的，结论不受影响。
