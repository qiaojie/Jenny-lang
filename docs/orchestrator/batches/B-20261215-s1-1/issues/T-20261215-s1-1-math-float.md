# T-20261215-s1-1-math-float 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：额度上限

- 发现于：ACCEPTING，2026-12-15 21:23:43 +09:00
- 现象：claude 撞上额度上限（You've hit your weekly limit · resets 11pm (Asia/Tokyo)），自动等待至 2026-12-15 23:05:00 +09:00（第 1 次）

## P2：流程摩擦

- 发现于：ACCEPTING，2026-12-15 23:24:34 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】std_test --holdout 的留出静态检查（checkHoldoutStatic）不接受浮点字面量直接作导入泛型函数的实参，对导入常量取负还会让工具进程崩溃，而同一份探针用 jenny check / jenny run 都能通过；验收线只好把整份探针改成经具体宽度包装函数调用，并把 -PI 改写成 0.0 - PI，才跑进 C2（缺陷已追加到 D483）。

