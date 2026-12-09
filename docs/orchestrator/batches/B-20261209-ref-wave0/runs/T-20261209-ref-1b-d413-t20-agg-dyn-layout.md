# T-20261209-ref-1b-d413-t20-agg-dyn-layout 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261209-ref-1b-d413-t20-agg-dyn-layout.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261209-ref-wave0
- 工作分支：orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout；最新提交：8a61e68d
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 1 次；预检重试 1 次；第 0 步退回 0 次
- 耗时拆解：总 54m20s（Agent 32m33s + 测试 21m47s）；消耗：agy 490.0k · claude 6.09M ($3.26)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-10 01:05:49 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-10 02:19:10 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-10 02:19:10 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout 与独立 worktree，本单不需要第 0 步 |
| 2026-12-10 02:39:10 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c7a60d43 |
| 2026-12-10 02:39:23 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout |
| 2026-12-10 02:57:33 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回 |
| 2026-12-10 03:06:54 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 ce8cce71 |
| 2026-12-10 03:07:10 +09:00 | PREFLIGHT | IMPLEMENTING | 预检失败，带日志回实施（重试 1/2） |
| 2026-12-10 03:08:37 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 8b307893 |
| 2026-12-10 03:14:03 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261209-ref-1b-d413-t20-agg-dyn-layout |

## 主控实测

- 自检分步耗时：preflight 1m21s · regress 4m54s · regress --catalog 0s；合计 6m15s
- verify：通过 @d633b107（第 1 次，375.0s；regress 50/50）
- 预检分步耗时：preflight 10s · regress 5m9s · regress --catalog 0s；合计 5m19s
- preflight：退出码 0；regress 50/50；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --fast） 37s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · fuzz 2m33s · fuzz --gc-fault 9s；合计 3m21s
- regress --full --fast：50/50（全量复用 PREFLIGHT 在 0efe49f8 上的实测；E16x --full --fast 本次实跑通过）
- patch_census：| 合计 | 97 | 38 | 6 | 215 | 163 | 53 | 13 |
- impact_scan：可比 8879 个，预测外 0 处
- fuzz：种子 847416006，健全性缺陷 0/0
- fuzz_gc_fault：种子 847416007，健全性缺陷 0/0

## 任务告知与需留意事项

- 交接单示例中的 struct MutPair { d: mut dyn Show, k: i64 } 依现行 P-38 Q4（E0203，首版仅允许元组持有独占视图）本身不合法，正例改以 (mut dyn Show, i64) 与 mut dyn Show ! QueryErr 覆盖 mut dyn、以 struct Pair / Hb 覆盖结构体栈 dyn 字段。
- 统一聚合内 TypeDyn 布局时顺手对 evalLayout 与 layout.ts 的 TypeResult ok 载荷及 layout.ts 的 TypeSlice 元素校验一并传入 inAggregate=true，根治了 dyn Show ! Err 在 check/jrt 通过但 C99 报 LAYOUT_UNRESOLVED 的同源分叉（已由变异 M3 实证），同时保持 TypeNullable 传 false 以守住裸 (dyn)? 的 E0302 拒绝。
- 本单仅向本批次 fuzz_seeds.json 追加登记实施期新种子 847416005，未改动全局 docs/tests/fuzz_seeds.json。
- 本轮返工仅补齐 E49（p1a_lower_tests 61/61）常驻三端对拍锁及文档，未改动编译器实现与台账状态；M4 撤回变异确认可精准捕获 TypeSlice 元素 inAggregate 回归。
