# T-20261201-s2-7-1-fallback-trace 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261201-s2-7-1-fallback-trace.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261201-s2-7-1-fallback-trace
- 工作分支：orch/T-20261201-s2-7-1-fallback-trace；最新提交：ea9db0d1
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 2h38m（Agent 2h3m + 测试 34m50s）；消耗：agy 1.22M · claude 21.00M ($9.65)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-01 22:44:59 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-01 22:45:01 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-01 22:45:02 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261201-s2-7-1-fallback-trace 与独立 worktree，先做第 0 步 |
| 2026-12-01 23:00:40 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 a7796ecd 并推送 |
| 2026-12-01 23:07:04 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-02 00:12:43 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 ecb3d58f |
| 2026-12-02 00:19:51 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-7-1-fallback-trace |
| 2026-12-02 00:33:52 +09:00 | ACCEPTING | BLOCKED_HUMAN | claude 回执非法；决策单 docs/orchestrator/batches/B-20261201-s2-7-1-fallback-trace/decisions/T-20261201-s2-7-1-fallback-trace_Q1.md |
| 2026-12-02 00:51:11 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q1：选 A，续跑（→ ACCEPTING）；用量受限了，恢复继续 |
| 2026-12-02 01:06:33 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-12-02 01:21:34 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 079327c3 |
| 2026-12-02 01:28:32 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261201-s2-7-1-fallback-trace |
| 2026-12-02 01:41:50 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（97e1b321，未推送） |

## 主控实测

- 预检分步耗时：preflight 1m25s · regress 5m28s · regress --catalog 0s；合计 6m53s
- preflight：退出码 0；regress 44/44；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --with-cli） 8m42s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · impact_scan 1m22s · fuzz 20s；合计 10m27s
- regress --full --with-cli：44/44（42 项复用 PREFLIGHT 在 f24df9d1 上的实测；E16x 本次实跑通过）
- patch_census：| 合计 | 66 | 27 | 9 | 277 | 125 | 39 | 10 |
- impact_scan：可比 6865 个，预测外 0 处
- fuzz：种子 538787002，健全性缺陷 0/0

## 任务告知与需留意事项

- 留给 S2.7-2 的 9 个清扫/K7 驱动原语与 gcCollectCycles 签名及 GcSweepState/GcSweepObjPlan 续点游标结构已落地并详记于任务日志 §6，S2.7-2 可直接接入 formal/vectors/gc_teardown_k7_vectors.json 回放，无需重写清扫状态机。
- 新登记台账 D332（待裁定）：S2.4-3 gcRelease 归零级联遇二次可恢复故障仍排空剩余 destroyQueue（jrt_tests.ts:3524），与 core/04 §7.6 / B3 K7-D4 及 gcCollectCycles“二次故障立即升格中止”不一致，本单不动 gcRelease，待用户裁定。
- 新登记台账 D333（开放，点名交 S2.7-2 第 0 步第 2 条评估）：首次可恢复故障抛出后外层 rt.exit/tend 栈展开期间局部析构再发可恢复故障尚无单元级升格 FAULT_DURING_TEARDOWN。
- 新登记台账 D334（开放，基线既有）：实施期新种子 fuzz（seed=538787000，已登记至批次 fuzz_seeds.json，全局表未动）默认与 stress 两档均健全性缺陷 0/0，仅在检查器已拒变异体 E0345-P105.jn（形参模态→mut）上报 1 条 GC_AUDIT_DANGLING_ROOT，已在 origin/develop（f965b620）导出副本逐字 1:1 复现，非本单引入。
- 顺手连带修复（实施 SOP §4.3，核对补充 2）：compiler/src/jenny.ts:424 改用唯一入口 resolveEffectiveGcPolicy(pkg, gcCli.opts).effectivePolicy 同步透传至 load(...) 与 goldenHeader.gc_policy，并补 E20 #149 断言。
- P-12 待评审提案草案 docs/design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md:83,:128 残留旧清扫次序措辞，按核对裁断本单未改，后续评审 P-12 时同步。
- jrt 故障出口不回收 rt.temps（probes/p6.jn 与 probes/p7.jn 表现与 origin/develop 基线一致），已按实测更正任务日志 FC-S271-2 表述，与 D333 同属故障拆除片区并交 S2.7-2 第 0 步一并评估，本轮未另登记新台账。
- 返工补齐 FC-S271-2 四刀撤回验证（M-FC2-1～M-FC2-4）与 vec/slotbuf 故障路径基线等价锁后，E18 增至 131 passed，patch_census 7 列增量仍为 0。
- 本轮没有新登记台账；实施期登记的 D332（待裁定）、D333、D334（开放）仍开放，不是本单的关闭对象。
- jrt 在故障出口不回收临时值（基线同样如此），已写进任务日志，并点名与 D333 一起交 S2.7-2 第 0 步评估。
- 门禁覆盖面提醒：impact_scan 只比诊断，E23/E24/fuzz 不覆盖故障路径上的容器析构事件序列，目前靠 E18 里的返工等价用例和定点探针守住。
- P-12 提案草案 runtime_library_architecture_proposal.md:83、:128 的旧清扫次序措辞仍在，留待评审 P-12 时同步。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】提示词要求长命令一律前台跑完，但 Bash 工具默认 120 秒超时，A4 那一刀的 exec_tests 跑超时后被工具自动转成了后台任务；等它结束后读了输出，之后的长命令都显式加大超时在前台跑。
- 【流程摩擦·claude-acceptance·独立验收与对齐基准】本轮因用量受限中途中断，按用户决策 Q1（选 A）恢复续跑；基线副本路径由 /tmp/jenny_orch_export_y2V3t1 变为 /tmp/jenny_orch_export_az3YGb，之后的基线对照都改用新路径。
