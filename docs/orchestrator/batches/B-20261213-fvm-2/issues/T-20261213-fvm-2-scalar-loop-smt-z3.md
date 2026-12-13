# T-20261213-fvm-2-scalar-loop-smt-z3 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-13 18:28:25 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md §0/§2.2 严禁修改 compiler/src/fv/** 与 compiler/tests/fv/** 之外的文件，同时 §4 #1 要求 regress.ts --full 全绿，但 FVM-1 遗留在 compiler/tests/parser/run_tests.ts:546-564（E8）的占位断言在真实 runVerifyCli 上线后必红，导致两条要求无法同时满足；已按协作规范停单上报 NEED_HUMAN(SCOPE_CHANGE)。

## P2：范围变更

- 发现于：STEP0_IMPL，2026-12-13 18:28:25 +09:00
- 现象：完成 FVM-2 第 0 步触点扫描、Z3 5.4.1 / for 区间 / prepareCheckedCorePro：FVM-2（T-20261213-fvm-2-scalar-loop-smt-z3）第 0 步触点扫描发现，现行回归门禁 E8 运行的 compiler/tests/parser/run_tests.ts（第 546–564 行）仍硬编码断

## P3：验收返工

- 发现于：ACCEPTING，2026-12-13 19:38:31 +09:00
- 现象：验收线退回（含健全性缺陷 2 个，自主返工）：缺陷 A（vir_lower.ts emitReturnEnsures 与 IdentExpr 的 lookupLocal 路径）：ensures 里除 result/old 外的名字必须解析到函数签名层的形参绑定，不能在返回点作用域按名字重查；在 D474 口径裁定前，最低要求是形参名在返回点被内层绑定遮蔽、且 ensures 引用了它时报 FV_UNSUPPORTED_CONSTRUCT；补 s03/s08/s10（含 .jni 配对）反例锁。；缺陷 B（vir_lower.ts collectTrustedWrites）：AssignStmt.value 与 ValStmt/VarStmt 初始值要和 ExprStmt 一样检查调用或未知副作用并失败关闭（或精确收集 mut 实参写入的局部变量并入写入集）；补 w04/w06 与复合赋值右侧调用 x += g(mut y) 的反例锁。；测试锁：在 z3_soundness_tests.ts 补齐能杀死 MB（BitVec 档无符号比较被改成有符号）、MF（删掉 void 落尾 ensures 检查）、MG（半开 for 隐含不变式 i <= hi 收紧为 i < hi）的反例，并在任务日志记录三刀复跑击杀结果。；（可选、不阻塞）@trusted val y = … 之后读 y 报“无法解析标识符”失败关闭（w02），属完备性缺口，可以顺手修，也可以在日志里注明留给 FVM-3a。

## P4：预检失败

- 发现于：PREFLIGHT，2026-12-13 20:11:27 +09:00
- 现象：        | `backend/js/gen.ts` | 9 | 5 | 0 | 47 | 14 | 14 | 1 | /         | `backend/lower/abi.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | /         | `backend/lower/cleanup.ts` | 6 | 2 | 0 | 0 | 4 | 3 | 0 | /         | `backend/lower/gc_guards.ts` | 7 | 3 | 0 | 0 | 5 | 0 | 1 | /         | `backend/lower/gc_roots.ts` | 6 | 2 | 2 | 0 | 5 | 0 | 0 | /         | `backend/lower/gc_typeinfo.ts` | 0 | 0 | 0 | 0 | 3 | 0 | 0 |

