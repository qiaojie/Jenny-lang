# T-20261213-fvm-2-scalar-loop-smt-z3 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-13 18:28:25 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md §0/§2.2 严禁修改 compiler/src/fv/** 与 compiler/tests/fv/** 之外的文件，同时 §4 #1 要求 regress.ts --full 全绿，但 FVM-1 遗留在 compiler/tests/parser/run_tests.ts:546-564（E8）的占位断言在真实 runVerifyCli 上线后必红，导致两条要求无法同时满足；已按协作规范停单上报 NEED_HUMAN(SCOPE_CHANGE)。

## P2：范围变更

- 发现于：STEP0_IMPL，2026-12-13 18:28:25 +09:00
- 现象：完成 FVM-2 第 0 步触点扫描、Z3 5.4.1 / for 区间 / prepareCheckedCorePro：FVM-2（T-20261213-fvm-2-scalar-loop-smt-z3）第 0 步触点扫描发现，现行回归门禁 E8 运行的 compiler/tests/parser/run_tests.ts（第 546–564 行）仍硬编码断

