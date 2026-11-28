# T-20261127-formal-b1-gc-rc-guard 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261127-formal-b1-gc-rc-guard.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261127-formal-b1-gc-rc-guard
- 工作分支：orch/T-20261127-formal-b1-gc-rc-guard；最新提交：411777f8
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 1h3m（Agent 54m59s + 测试 8m56s）；消耗：agy 639.5k · claude 799.9k ($1.40)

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

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：preflight 第 9 项（411777f8）：--mode tla 通过（X6✅）

## 任务告知与需留意事项

- formal/tla/export_traces.ts 不在 tools/tsconfig.json 的 include 范围内，已单独执行严格 tsc --noEmit --erasableSyntaxOnly 确认 0 错误，后续改动该目录脚本需留意同步自检。
- 在 2 槽小世界下 T05–T07 触顶 RC_MAX=4 借用了 KA 守卫，已将其 targetSlice 标为 S2.5 并对 S2.4 的 10 条轨迹加失败关闭零守卫断言，S2.4 另配无守卫直达上限单测即可。
- runtime/04 §2.2 第 1 条所写 rc 归零时检出活跃 KB 在 W2-2 协议下属不可达的纵深防御分支，本单通过 M1 撤回 KA 验证缺失保活时确会触发悬垂访问（Inv_GuardNeverDangles 违例）。
