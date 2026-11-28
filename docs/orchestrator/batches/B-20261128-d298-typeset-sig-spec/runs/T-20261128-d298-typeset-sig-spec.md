# T-20261128-d298-typeset-sig-spec 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261128-d298-typeset-sig-spec.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261128-d298-typeset-sig-spec
- 工作分支：orch/T-20261128-d298-typeset-sig-spec；最新提交：b802dc15
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 56m25s（Agent 32m40s + 测试 23m45s）；消耗：agy 414.3k · claude 6.71M ($3.63)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-28 19:21:22 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-28 19:21:24 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-28 19:21:25 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261128-d298-typeset-sig-spec 与独立 worktree，本单不需要第 0 步 |
| 2026-11-28 19:38:22 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 6a9a7779 |
| 2026-11-28 19:41:45 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-d298-typeset-sig-spec |
| 2026-11-28 19:55:34 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-28 20:02:33 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 dcf8395b |
| 2026-11-28 20:07:16 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-d298-typeset-sig-spec |
| 2026-11-28 20:18:08 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），终态已推送 orch/T-20261128-d298-typeset-sig-spec |
| 2026-11-28 20:21:27 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- regress --full --with-cli：42/42
- patch_census：| 合计 | 54 | 22 | 7 | 282 | 113 | 39 | 9 |
- impact_scan：可比 6394 个，预测外 0 处

## 任务告知与需留意事项

- 新登记规范缺口 G-46：核对确认现行规范仅在 surface/02 §1.1 FV-6 提及类型集字段可见性（E0519），next/01 §3.3 未明文规定类型集字段访问存在性（E0339）与跨候选字段类型一致（E0345），按交接单 §3 只登记不补写。
- 新登记基线既有缺陷 D318：实测确认 call_sig.ts 的 typeSetAssocFuncSig 仅查内建关联函数，未接入用户 impl 关联函数，致值位调用 T.mk(...) 无论签名是否一致均报 E0348、语句位触发 TyCoverageError 崩溃；本单不改编译器，§4 关联函数正反例经内建 T.from_le_bytes 锁定。
- 既有台账告知延续（首轮已登）：规范缺口 G-46（类型集字段访问与跨候选字段类型一致未写入 next/01 §3.3）与基线缺陷 D318（类型集用户 impl 关联函数未接入 call_sig.ts）均留待后续单处理；返工轮未新增台账条目。
- D318 仍开放（基线既有）：类型集上用户 impl 关联函数 T.f(...) 在值位报 E0348，在语句位让 check 抛 TyCoverageError；修好前，规范“用户 impl 与内建同规则”在这条路径上与编译器不符。不计入本单健全性缺陷。
- G-46 仍待裁定：类型集字段访问与跨候选字段类型一致的规则，还没写进 next/01 §3.3。
- P-17 提案规则 3 的原文仍比现行规范宽；提案是已合入的历史文本，以 next/01 §3.3 为准。
- 形参个数和返回类型这两项比较由既有 D296 语料 N364、N367 覆盖，本单没有对这两处做撤回变异。
