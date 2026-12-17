# T-20261216-d495-fn-type-impl-overlap 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261216-d495-fn-type-impl-overlap.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261216-baseline-d494-d495-d496
- 工作分支：orch/T-20261216-d495-fn-type-impl-overlap；最新提交：cbadd6c1
- 当前阶段：MERGED（已并入 develop）；返工 2 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 5h15m（Agent 3h51m + 测试 1h24m）；消耗：agy 1.31M · claude 8.61M ($12.76)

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
| 2026-12-18 01:28:55 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（d677b358，未推送） |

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
- 新登记 D515（Minor，基线既有，与本单根因独立）：.jni 只要带解析期警告（如 W0304），从 .jn 入口检查就跳过蓝图一侧，契约里的类型错误 check 不报，带契约的正确程序在 C99 上报 MISSING_EXPR_TYPE。
- 小漏测：契约键的可空写法撤回后 d495 常驻单测仍全绿，只有探针 R03 能抓到；代码已证实正确，不属 D514 核心分支，因此没有退回，补锁已记入 docs/plan/todo.md。
- D513 的关闭条件实测已满足（K04 与别名写法 Q05、Q22 双端通过），但交接单没有点名由本单关闭，条目仍开放，建议台账整理时关闭。
- D512（jrt 选 impl 时不区分只读与可变切片、不比较 dyn 目标）仍开放。
- 实施方顺带补齐的另外几处类型键里，抽查撤回的关联类型索引、约束签名、布局键、用户 Eq 键四处，d495 单测与新增探针都看不出差别，属预防性补齐。
- 形式化验证的 fv/call_graph.ts 共用同一个契约键，会随本单一起改变，只读了代码，未实测。
- todo.md 里“批 2”是三单合写的一行，本单没有勾选，留批次收尾时处理。

## 流程摩擦

- 【流程摩擦·claude-acceptance·独立验收与对齐基准】验收会话中途被误杀（退出码 143，决策 Q2 已处理），入库探针的全量重跑被打断，恢复后从头重跑了一遍。
