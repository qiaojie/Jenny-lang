# T-20261201-s2-6-2a-lower-layer 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261201-s2-6-2a-lower-layer.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261201-s2-6-2a-lower-layer
- 工作分支：orch/T-20261201-s2-6-2a-lower-layer；最新提交：84d7645c
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h27m（Agent 1h35m + 测试 51m56s）；消耗：agy 1.18M · claude 24.56M ($10.16)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-01 10:37:31 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-01 10:37:33 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-01 10:37:34 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261201-s2-6-2a-lower-layer 与独立 worktree，本单不需要第 0 步 |
| 2026-12-01 11:09:23 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 7b0b4cc4 |
| 2026-12-01 11:16:28 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-6-2a-lower-layer |
| 2026-12-01 11:41:05 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SPEC_RULING）；决策单 docs/orchestrator/batches/B-20261201-s2-6-2a-lower-layer/decisions/T-20261201-s2-6-2a-lower-layer_Q1.md |
| 2026-12-01 11:43:57 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-01 12:11:09 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 05d2e6e1 |
| 2026-12-01 12:18:12 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-6-2a-lower-layer |
| 2026-12-01 12:35:04 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 2 轮）：验收线退回（验收线判定可自动返工（test_gap，非同根因）：经五维探针核对，F1～F4 的实现产物都正确；剩下的是 3 处新功能缺测试锁（变异 B5/B7/B9 存活，已用区分程序确认非等价）、1 处 handle(own) 缺锁，外加删除或注明两处占位条目的小改动，都有明确的断言目标和变异验收点，实施线照做即可。和首轮 F3（守卫能力集合断言）不是同一根因。） |
| 2026-12-01 12:48:38 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 a789fdad |
| 2026-12-01 12:55:37 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-6-2a-lower-layer |
| 2026-12-01 13:08:22 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（c3e9ae54，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m30s · regress 5m23s · regress --catalog 0s；合计 6m54s
- preflight：退出码 0；regress 44/44；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 8m43s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · impact_scan 1m22s · fuzz 21s；合计 10m28s
- regress --full --with-cli：44/44（42 项复用 PREFLIGHT 在 e9d07f89 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 57 | 23 | 7 | 277 | 112 | 39 | 9 |
- impact_scan：可比 6777 个，预测外 0 处
- fuzz：种子 874191002，健全性缺陷 0/0

## 任务告知与需留意事项

- 新登记过渡期临时措施 T18（gen.ts 11 个旧分析方法与 lower/gc_guards.ts 并存，代码已标 // TEMP(T18)），计划随 S2.6-3 接入 guardSites 时删除旧副本并退役。
- 对非 gc 复合体的可空类型（含 heap? B / heap? dyn / heap? fn）统一生成 nullable 外包内层描述符，避免运行期空指针解包歧义，完全兼容 S2.6-2b 的 14 种 GcTypeDesc 契约。
- 显式兼容检查器写入 NullExpr 的未注册哨兵类型 TypeName("null")（映射为 typeIdx=0 并跳过临时根），防止空字面量触发 FC-3 误报。
- 在不删改设计卡 §3.1 既有字段的前提下，为 LowerGcInput 补充 3 个可选只读索引字段（缺省自动推导），为 LoweredGcProgram 补充 handlePayloadTypeIdx / allocTypeIdx / unsupportedHosts、为 FnShadowPlan 补充 nullifyPoints，供 E44 断言与 S2.6-3 消费。
- 按人工决策 Q1=A，在不删改设计卡 §3.1 任何既有字段前提下，于 LoweredGcProgram 追加 3 个只读默认方法展开字段（defaultMethodPlans / defaultMethodClosurePlans / defaultMethodClosureEnvTypeIdx）、于 GcGuardSiteInfo 增加可选 ownerImpl、于 GcGuardSiteIndex 增加 byDefaultMethod、于 LowerGcInput 增加可选 implConstNames，供后续 S2.6-3 gen.ts 消费。
- 沿用首轮已登记的过渡临时措施 T18（gen.ts 11 个旧纯分析方法与 lower/gc_guards.ts 过渡并存，待 S2.6-3 退役）；返工轮未新增临时措施或补丁，patch_census 全项 +0。
- 默认方法体内闭包不再向顶层 fnPlans 与 closureEnvTypeIdx 写首个 impl 占位条目，S2.6-3 发射默认方法体时须统一经 defaultMethodPlans / defaultMethodClosurePlans / defaultMethodClosureEnvTypeIdx / byDefaultMethod 取用，以保持 FC-7 失败关闭。
- 交给 S2.6-3：默认方法体及其闭包只能经 defaultMethodPlans / defaultMethodClosurePlans / defaultMethodClosureEnvTypeIdx / byDefaultMethod 取用，通用 fnPlans、closureEnvTypeIdx 里已经没有这些条目，查不到时要断言失败（FC-7）。
- match_pat_borrow、nullable_narrow、for_unique_iter 守卫的 site 列号仍跟 gen.ts 运行期 site 不同（同一行），S2.6-3 要统一。
- lower 静态排除了非 UniqueMove 元素的运行期 isUniqueAt 守卫（这个收窄是健全的），S2.6-3 接入后这些判断不再发射，要列进 impact_scan 预测。
- 配对 .jni/.jn 时，契约 impl 和实现 impl 会各展开一次默认方法，守卫条目成对出现（gen.ts 也一样），留给 S2.6-3 判断是否去重。
- patch_census 普查清单不含 backend/lower/**，建议后续补上；S2.6-2b 还没合入，RuntimeGcTypeDesc 运行时校验器对照留到 2b 或 S2.6-3 合入时补跑。
- 台账：compiler.md 的 T18 已追加“已验收（临时措施）”，计划随 S2.6-3 退役；本单没有新登记台账。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §5 第 6 条要求“patch_census 中 T 的增量与临时措施对应”，但 patch_census.py 的 T 列统计的是“以 AST 节点为键的旁注表”，跟台账临时措施编号无关，而且普查清单不含 backend/lower/，没法照字面核对；验收线改为分开核对：台账 T18 一行加 11 处 TEMP 注释，另行补测 lower 四个文件。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】主控事实块里的 fuzz 和 regress 覆盖不到还没有消费方的 lower/ 产物，验收线只能自己写“lower 报告 vs gen.ts 实际发射”的差分探针；为了截获 E20 源码，在 /tmp 临时副本里给 run.ts 的 parseSource 加了记录钩子，跑完已删除，没有进入提交。
