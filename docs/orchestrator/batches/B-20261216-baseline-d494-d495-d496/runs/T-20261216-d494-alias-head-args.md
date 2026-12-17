# T-20261216-d494-alias-head-args 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261216-d494-alias-head-args.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261216-baseline-d494-d495-d496
- 工作分支：orch/T-20261216-d494-alias-head-args；最新提交：a2c64030
- 当前阶段：MERGED（已并入 develop）；返工 3 次；预检重试 0 次；第 0 步退回 0 次；基线分流 1 次
- 耗时拆解：总 7h28m（Agent 5h7m + 测试 2h21m）；消耗：agy 3.49M · claude 11.05M ($13.29)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-17 11:34:13 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-17 11:34:14 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-17 11:34:17 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261216-d494-alias-head-args 与独立 worktree，本单不需要第 0 步 |
| 2026-12-17 12:52:19 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 51a3fa17 |
| 2026-12-17 12:52:43 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-d494-alias-head-args |
| 2026-12-17 13:26:43 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-12-17 14:42:24 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 6fa2c00b |
| 2026-12-17 14:42:48 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-d494-alias-head-args |
| 2026-12-17 15:20:54 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（SOUNDNESS_REDLINE）；决策单 docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d494-alias-head-args_Q1.md |
| 2026-12-17 15:30:37 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；按推荐 |
| 2026-12-17 16:28:30 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 58b2125e |
| 2026-12-17 16:28:55 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-d494-alias-head-args |
| 2026-12-17 18:05:38 +09:00 | ACCEPTING | BLOCKED_HUMAN | claude 超时，现场保留；决策单 docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d494-alias-head-args_Q2.md |
| 2026-12-17 18:09:33 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q2：选 A，续跑（→ ACCEPTING）；继续 |
| 2026-12-17 18:45:40 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 3 轮，→ IMPLEMENTING）：验收线退回（验收线判定可自动返工（test_gap，非同根因）：实现已用 258 格探针核对正确、无健全性缺陷，只缺三处测试锁和一处文字更正，返工条目已写明用例形态、期望码与变红条件，不需要改 compiler/src。） |
| 2026-12-17 19:10:44 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 c1f838c3 |
| 2026-12-17 19:11:09 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-d494-alias-head-args |
| 2026-12-17 19:18:20 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（1bc3a88f，未推送） |

## 主控实测

- 自检分步耗时：preflight 5m14s · regress 16m · regress --catalog 0s；合计 21m14s
- verify：通过 @4e3c3728（第 1 次，1274.4s；regress 52/52）
- 预检分步耗时：preflight 16s · regress --catalog 0s；合计 16s
- preflight：退出码 0；regress 52/52（复用 4e3c3728）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --fast） 2m11s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 51s · fuzz --gc-fault 23s；合计 3m27s
- patch_census：| 合计 | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
- impact_scan：可比 7298 个，预测外 0 处
- fuzz：种子 862887007，健全性缺陷 0/0
- fuzz_gc_fault：种子 862887008，健全性缺陷 0/0
- regress --full --fast：52/52（全量复用 PREFLIGHT 在 4e3c3728 上的实测；E16x --full --fast 本次实跑通过）

## 任务告知与需留意事项

- 同根顺手一并修复相邻台账 D454（具体别名调用泛型关联函数 BI.make() 此前误报 E0345），已同步将 D494 与 D454 推进至待验收并补齐单文件与跨模块双后端用例。
- 全仓 impact_scan 仅 3 处预期内正向变化：除 D494 与 D454 基线探针外，可空类型别名静态调用探针 q03b_static_path_alias.jn 因类型头完整保留目标类型由 E0348 转为零诊断（其 jrt 运行期可空分派仍归独立台账 D456，未扩改）。
- 新增正例 E0339-P69.jn 改用显式返回 Bx<T> 以避开基线既有的 Self~Bx 返回位能力跳过（保证 E34 归零），Self 返回形态已由双后端专项套件与 E50 黄金差分覆盖。
- 台账 D502（返工 F1 同一入口根治）与 D504（返工 F2 同源自然覆盖，探针 K07/K08 双端实测通过）均已在 docs/ledger/compiler.md 推进至待验收。
- 因 R05 §1 Q4=4A（E0317）已静态禁止 .jn 重复声明 .jni 关联常量，第 1 轮新增的配对 implConsts 去重代码（V2）属不可达死代码，本轮已直接删除。
- D503（H41/J01/J02）与 D505（C07）属与本单根因独立的既有台账，保持开放未触碰。
- 台账 D502、D504（K07/K08/I03 双端通过且不带实参多 impl 失败关闭）、D506、D507 均已在 docs/ledger/compiler.md 推进至待验收，D508（及 D503/D505）保持开放未触碰。
- borrow_cfg/build.ts 内置的 implIdFor 活体一致守卫已覆盖全量 3720 单元并在返工中自动捕获修正了 TypeDyn 键格式差异（E0513-N15.jn）。
- 启用失配 implId 必报 E0348 后，impact_scan 暴露模块限定常量/单元变体调用 self 实例方法在 borrow_cfg 降为 opaque 路径的问题，已在 borrow_cfg/types.ts#builtinSig 按精确 implId 补全命中并清零影响扫描意外变化。
- 本轮仅补测试锁与文字更正，未修改 compiler/src 源码与台账文件（D494/D454/D502/D504/D506/D507 维持待验收）。
- 关闭台账 D494、D454、D502、D504、D506、D507，修法性质均为根本，没有补丁和临时措施。
- 仍开放的基线既有条目 D503、D505、D508、D509、D510、D511 与本单根因独立，均不是健全性缺陷，待后续排期。
- 合入后一些以前零诊断的错误程序会开始报错：经别名头或模块限定常量接收者漏写 own / mut、移交后再用、返回视图逃逸。
- 有多个 impl 时，省略类型实参的构造直接调用 const fn 由静默取值改为报 E0355，诊断文案与实际原因不符，已记在 D508。
- docs/plan/todo.md 中对应待办是覆盖 D494、D495、D496 三单的整批一行，本单没有单独的行，所以未勾选，待批次收尾时处理。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器单次验收调用上限为 3600 秒，而确认“全量门禁也锁不住”需在变异副本上再跑一次约 18 分钟的全量回归，加上两侧探针与逐刀变异后，上次调用在回归途中被终止，经 Q2 续跑后重跑完成。
