# T-20261128-d301-tree-only-type-position 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261128-d301-tree-only-type-position.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261128-d301-tree-only-type-position
- 工作分支：orch/T-20261128-d301-tree-only-type-position；最新提交：fb1a26dd
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 42m26s（Agent 39m5s + 测试 3m21s）；消耗：agy 735.6k · claude 528.1k ($0.79)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-28 23:32:06 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-28 23:32:08 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-28 23:32:09 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261128-d301-tree-only-type-position 与独立 worktree，先做第 0 步 |
| 2026-11-28 23:48:51 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 34a3df1e 并推送 |
| 2026-11-28 23:50:09 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-28 23:52:52 +09:00 | IMPLEMENTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261128-d301-tree-only-type-position/decisions/T-20261128-d301-tree-only-type-position_Q1.md |
| 2026-11-28 23:54:53 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；不按 allowVnext 抑制 E0713 |
| 2026-11-29 00:13:24 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 cc6d36ae |
| 2026-11-29 00:16:48 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-d301-tree-only-type-position |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 用户决策 Q1 选 A 已落盘：不按 allowVnext 抑制 E0713，新增 E0713 反例均带 vnext 标记并补 E0109-N17 验证非 DomainBound 的 ThreadLocal<i64> 仅报 E0109。
- D301 裁定 A 后 h.get_mut()?.rd.bump() 在良型程序中不可达，E0106-N63 已改写为经 borrow(mut) Holder 投影保住原规则检验，ownership_checker 中的只读 guard 投影检查转为纵深防御保留。
- 既有 E0335-N19 因返回类型行也会报 E0335 而不再单独隔离泛型 new gc 构造点分支，本单已补 E0335-N36 独立锁死该分支（撤回变异红 1 条）。
- 跨模块非泛型非法别名在单文件检查下基线对 arena 等其他谓词亦不跨文件补报，属不同根因，本单仅在 D301 范围内对 E0335/E0713 展开补查。
