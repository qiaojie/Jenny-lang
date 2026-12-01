# T-20261201-s2-6-2a-lower-layer 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261201-s2-6-2a-lower-layer.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261201-s2-6-2a-lower-layer
- 工作分支：orch/T-20261201-s2-6-2a-lower-layer；最新提交：3a35a792
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 38m44s（Agent 31m44s + 测试 7m）；消耗：agy 625.8k

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-01 10:37:31 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-01 10:37:33 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-01 10:37:34 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261201-s2-6-2a-lower-layer 与独立 worktree，本单不需要第 0 步 |
| 2026-12-01 11:09:23 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 7b0b4cc4 |
| 2026-12-01 11:16:28 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-6-2a-lower-layer |

## 主控实测

- 预检分步耗时：preflight 1m32s · regress 5m28s · regress --catalog 0s；合计 7m
- preflight：退出码 0；regress 44/44；catalog 一致
- formal：preflight 第 9 项：未触及 formal/ 触发路径，跳过

## 任务告知与需留意事项

- 新登记过渡期临时措施 T18（gen.ts 11 个旧分析方法与 lower/gc_guards.ts 并存，代码已标 // TEMP(T18)），计划随 S2.6-3 接入 guardSites 时删除旧副本并退役。
- 对非 gc 复合体的可空类型（含 heap? B / heap? dyn / heap? fn）统一生成 nullable 外包内层描述符，避免运行期空指针解包歧义，完全兼容 S2.6-2b 的 14 种 GcTypeDesc 契约。
- 显式兼容检查器写入 NullExpr 的未注册哨兵类型 TypeName("null")（映射为 typeIdx=0 并跳过临时根），防止空字面量触发 FC-3 误报。
- 在不删改设计卡 §3.1 既有字段的前提下，为 LowerGcInput 补充 3 个可选只读索引字段（缺省自动推导），为 LoweredGcProgram 补充 handlePayloadTypeIdx / allocTypeIdx / unsupportedHosts、为 FnShadowPlan 补充 nullifyPoints，供 E44 断言与 S2.6-3 消费。
