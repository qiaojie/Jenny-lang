# T-20261216-d495-fn-type-impl-overlap 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261216-d495-fn-type-impl-overlap.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261216-baseline-d494-d495-d496
- 工作分支：orch/T-20261216-d495-fn-type-impl-overlap；最新提交：f43ce8b8
- 当前阶段：ACCEPTING（独立验收与对齐基准）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 4h36m（Agent 3h12m + 测试 1h24m）；消耗：agy 1.31M · claude 6.97M ($7.59)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-17 11:34:13 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-17 19:18:28 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-17 19:18:30 +09:00 | PREPARE | IMPLEMENTING | 建好 orch/T-20261216-d495-fn-type-impl-overlap 与独立 worktree，本单不需要第 0 步 |
| 2026-12-17 20:06:47 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 3ec91a1b |
| 2026-12-17 20:07:12 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-d495-fn-type-impl-overlap |
| 2026-12-17 20:33:48 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮，→ IMPLEMENTING）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-12-17 21:28:42 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 5caabca2 |
| 2026-12-17 21:29:06 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-d495-fn-type-impl-overlap |
| 2026-12-17 21:59:57 +09:00 | ACCEPTING | BLOCKED_HUMAN | Agent 上报 NEED_HUMAN（REWORK_LIMIT）；决策单 docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d495-fn-type-impl-overlap_Q1.md |
| 2026-12-17 22:44:14 +09:00 | BLOCKED_HUMAN | IMPLEMENTING | 决策 Q1：选 A，续跑（→ IMPLEMENTING）；再修一轮 |
| 2026-12-17 23:31:28 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 466a805a |
| 2026-12-17 23:31:53 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261216-d495-fn-type-impl-overlap |
| 2026-12-18 00:40:14 +09:00 | ACCEPTING | BLOCKED_HUMAN | claude 回执非法；决策单 docs/orchestrator/batches/B-20261216-baseline-d494-d495-d496/decisions/T-20261216-d495-fn-type-impl-overlap_Q2.md |
| 2026-12-18 00:49:41 +09:00 | BLOCKED_HUMAN | ACCEPTING | 决策 Q2：选 A，续跑（→ ACCEPTING）；误杀SIGTERM恢复验收 |

## 主控实测

- 自检分步耗时：preflight 5m43s · regress 16m37s · regress --catalog 0s；合计 22m20s
- verify：通过 @570f68dc（第 1 次，1339.9s；regress 52/52）
- 预检分步耗时：preflight 16s · regress --catalog 0s；合计 16s
- preflight：退出码 0；regress 52/52（复用 570f68dc）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full） 5m2s · regress --catalog 0s · 导出基准树 1s · patch_census 1s · fuzz 53s · fuzz --gc-fault 26s；合计 6m24s
- patch_census：| 合计 | 108 | 45 | 7 | 214 | 173 | 39 | 13 |
- impact_scan：可比 7333 个，预测外 0 处
- fuzz：种子 862887016，健全性缺陷 0/0
- fuzz_gc_fault：种子 862887017，健全性缺陷 0/0
- regress --full：52/52（全量复用 PREFLIGHT 在 570f68dc 上的实测；E16x --full 本次实跑通过）

## 任务告知与需留意事项

- 历史复现探针 b03_fn_type_impl_overlap.jn 写作于 R05 落地前并含 pub fn main()，修复后 E0317 已完全消除，仅余历史写法触发的 E0115（已纳入 impact-predict）；常驻语料与双端测试均改用私有 fn main() 并内置零诊断前置校验。
- 顺手同源修复：C99 侧泛型特化静态关联函数（如 impl<T> W<fn(T) -> T> 上的 W.mk()）此前在单态化与调用发射阶段仅按宿主头拼实参而报 UNKNOWN_STATIC_CALL，现已统一优先复用检查器写入的 implId 实例化目标类型，双端全绿。
- F2 按声明身份与别名展开统一编码配对键中的所有 TypeName（未做错误域特判），顺带使基线既有项 K04（台账 D513，普通类型实参跨模块配对）在 check/jrt/C99 实测亦全绿；本单未改动 D513 台账状态，供验收线与负责人评估是否顺手关闭。
- 因 F2 需向配对检查传入已贴 declKey 的文件 AST，本轮触及 check_file.ts（E16X_FULL_TRIGGERS），已按 SOP §5 额外实跑 spec_corpus --cross-check（3650×5 + CLI 16 差异 0）。
- 按 Q1 选 A 并将 D514 并入本单根治，docs/ledger/compiler.md 中 D514 已推进至待验收并追加状态轨迹；顺带排查同源修齐了 normPatternKey、user_eq.ts#serializeTypeExprKey、bound_alias.ts、type_id.ts#layoutInstKey/canonicalTypeKey(TypeResult)、predicates.ts#predInstKey、context.ts#tyNoteKey、decl_index.ts#assocBoundKey、layout.ts#fallbackTypeKey 的函数类型/dyn/Result 键遗漏。
- 基线既有项 D513 探针 K04 仍保持双端通过，本单未改写 D513 台账状态，待验收线定论后一并处置。
