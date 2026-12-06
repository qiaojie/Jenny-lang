# T-20261205-slice-c-2-literals-shells 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-06 18:04:34 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §2 第 3 条写“不修改 docs/design/specs/”，但回测清单 regression_catalog.md 也放在 docs/design/specs/tests/ 下，按惯例新增语料后要更新 E16 行；交接单没说这个目录是否算在禁改范围内。已在 step0_notes 第 5 条按条文本意裁断：禁改指规范卷正文，可以只更新 E16 计数行。

## P2：验收返工

- 发现于：ACCEPTING，2026-12-06 20:10:36 +09:00
- 现象：验收线退回：在 solver.ts 根本修复字面量移位在只读求解里的自然型兜底：solveInferExpr 的 Phase 2b、solveArrayLitInfer、泛型兜底（collectProbeInfers / solveParamFallbackInfer）遇到挂起 Shift 约束的 general 结果变量时，要把左操作数的 ?int 默认化为 i64（例如让 Phase 2b 像处理 PeerEq 那样遍历未完成的 Shift，或者让 hasNaturalType 看穿挂起 Shift 的结果变量）；不得在 CastExpr 或元组分支按语法形状特判。验收报告的留出探针 run.sh 须全绿（R09 恢复报 E0345）。；在 compiler/tests/spec_corpus/ 补正例语料锁（先红后绿、一分支一文件，带 test 实跑断言），覆盖 .as<T>() 接收者、元组分量、两元素都是移位的数组字面量、泛型实参元组四个位置。；给 9faf207f 的算术不提升可空守卫补反例语料锁（如 a: i64? 时 val c: i64? = 1 + a 期望 E0345），让撤回守卫能让 spec_corpus 变红。；修完后重跑 solver_diff --base <merge-base>（白名单外差异须仍为 0）、regress 和留出探针 run.sh，并在任务日志里记录条目 1 的撤回变异（撤回后条目 2 的语料须变红）。

## P3：健全性红线

- 发现于：ACCEPTING，2026-12-06 20:57:25 +09:00
- 现象：第 2 轮验收仍有健全性缺陷（1 个）：已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍存在本单健全性缺陷（验收线退回（含健全性缺陷 1 个，自主返工））。复核轮仍有本单健全性缺陷 1 个，按健全性红线必须交用户裁定。

## P4：返工上限

- 发现于：ACCEPTING，2026-12-06 21:36:54 +09:00
- 现象：切片 C-2 二轮复核：结构修法（移位结果直接复用左操作数类型）根治了浮点放行缺陷，本单健全性缺陷清零，前两轮 95 项：切片 C-2 已是第 3 轮验收（返工总上限 3 轮）。本轮实施方按决策 Q1=A 做了结构修法：solver.ts 的 collectExprInfer 移位分支直接复用左操作数的 InferTy，runPhase2a 的 Shift 把

## P5：额度上限

- 发现于：ACCEPTING，2026-12-06 21:38:20 +09:00
- 现象：claude 撞上额度上限（You've hit your 5-hour limit · resets 10:10pm (Asia/Tokyo)），自动等待至 2026-12-06 22:15:00 +09:00（第 1 次）

