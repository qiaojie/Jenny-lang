# T-20261127-formal-b1-gc-rc-guard 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261127-formal-b1-gc-rc-guard.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261127-formal-b1-gc-rc-guard
- 工作分支：orch/T-20261127-formal-b1-gc-rc-guard；最新提交：231b2357
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h23m（Agent 1h0m + 测试 23m）；消耗：agy 639.5k · claude 4.19M ($3.77)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-28 12:16:37 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-28 12:16:39 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-11-28 12:16:40 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261127-formal-b1-gc-rc-guard 与独立 worktree，先做第 0 步 |
| 2026-11-28 12:27:11 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 4dd0f7a4 并推送 |
| 2026-11-28 12:30:35 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-28 13:11:52 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 fe835165 |
| 2026-11-28 13:20:53 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261127-formal-b1-gc-rc-guard |
| 2026-11-28 13:40:36 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（a0f91fcd，未推送） |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：验收复用 PREFLIGHT 同提交 411777f8：--mode tla 通过（X6✅）
- regress --full --with-cli：42/42
- impact_scan：可比 6118 个，预测外 0 处

## 任务告知与需留意事项

- formal/tla/export_traces.ts 不在 tools/tsconfig.json 的 include 范围内，已单独执行严格 tsc --noEmit --erasableSyntaxOnly 确认 0 错误，后续改动该目录脚本需留意同步自检。
- 在 2 槽小世界下 T05–T07 触顶 RC_MAX=4 借用了 KA 守卫，已将其 targetSlice 标为 S2.5 并对 S2.4 的 10 条轨迹加失败关闭零守卫断言，S2.4 另配无守卫直达上限单测即可。
- runtime/04 §2.2 第 1 条所写 rc 归零时检出活跃 KB 在 W2-2 协议下属不可达的纵深防御分支，本单通过 M1 撤回 KA 验证缺失保活时确会触发悬垂访问（Inv_GuardNeverDangles 违例）。
- T05–T07 已从第 0 步的 S2.4 改标为 S2.5：2 槽小世界里不借助守卫时 rc 最多到 3，达不到 RC_MAX=4，所以 S2.4 消费的 10 条向量里没有无守卫的 REFCOUNT_OVERFLOW，S2.4 需另写单测。
- 门禁覆盖面提醒：next/03 §8.6 规定的 KA 先于 KB 获取次序，没有任何不变量或轨迹锁住（对调后只改变报出的故障码），S2.5 需补定向用例。
- export_traces.ts 自己生成诱捕 cfg，smallWorld 常量写死在脚本里，WeakCreate 的对称约简也写死了 ws=2；以后改 GcRcGuard.cfg 小世界参数时，这三处要一起改。
- 模型的 gen 退役时机是“到达 GenMax 后再死亡一次才退役”，与 next/03 §5.3 在安全上等价（变异 A8 已验证）；实现时按 gen==上限即退役落地。
- README §2.3 标为“提交态实测”的耗时其实来自工作区，导出副本耗时写在任务日志里；状态数和反例步数两边一致，验收线也复跑核实过。
