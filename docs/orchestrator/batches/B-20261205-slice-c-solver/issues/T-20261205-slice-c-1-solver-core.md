# T-20261205-slice-c-1-solver-core 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收返工

- 发现于：ACCEPTING，2026-12-05 22:47:26 +09:00
- 现象：验收线退回：B1：修正 solver.ts unifyTwoFreeVars 中 int⊔int、int⊔float、float⊔float（:806-820）合并后的数值叶子记账，让等价类能列出全部数值叶子 VarId（数值种类也带 numVars，或 numVarsOf 收集整个等价类），保证规则 N.1/N.2 对每个数值叶子都调用 bindNumericVarToFixed；探针 H01/H02/H09 在任意合流顺序下，各叶子提交后的 ty/coerce 必须一致（整数叶子为 U+NullLift）。；B2：修正 unifyFreeWithOther 的 InferNullable 分支（:875-885）：不能用已经链接到自身根的 numVars[0] 作种子；每个数值叶子（或新建的数值等价类）都要和 inner 合一；写入 solved 之前做 occurs check，并且不能覆盖内层合一刚建立的链接；探针 H12 必须零诊断、不崩溃，两个数值叶子都为 f64+NullLift。；B3：加强 solver_tests.ts：交换律/结合律用例要在 commitSession 后逐叶子比较 ty/coerce；把 H01/H02/H09/H12 收进单测；补 applyCompat want 侧 occurs check（:1016）的用例。；处理 Phase 2b-2 的 protectedNumVars（:1758）：实测是死代码，要么删除，要么补一个能让它生效的用例并说明理由。；返工后重跑 M1-1～M1-4、solver_diff 和验收探针 docs/design/archive/v0.2-acceptance-probes/2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts（须 13/13 符合），并更新任务日志的行号与实测数字。

