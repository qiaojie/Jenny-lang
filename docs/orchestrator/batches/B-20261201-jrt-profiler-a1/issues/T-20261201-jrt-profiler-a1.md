# T-20261201-jrt-profiler-a1 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收返工

- 发现于：ACCEPTING，2026-12-02 20:45:59 +09:00
- 现象：验收线退回：compiler/tests/runtime/profiler_tests.ts 新增 heap Vec<i64>.clone()（或 heap String.clone()）用例，精确断言 explicitClones === 1、heapBoxes === 2、vecInstances === 2；并实测：把 jrt.ts builtin() 内建 valClone 分支的 `if (!internalClone) this.noteExplicitClone();` 改成无条件调用后，E45 必须变红（撤回变异 A2）。；把 profiler_tests.ts 4b 中的 `aggCopyInstances >= 1 && aggCopyFields >= 2` 改为（或新增）含嵌套结构体字段的按值复制用例，给出精确断言（外层复制 1 次 → aggCopyInstances === 1，aggCopyFields 为外层加内层子槽总数的精确值）；并实测：去掉 jrt.ts copy() 里的 `depth === 0` 条件后，E45 必须变红（撤回变异 A5）。；在任务日志补记上述两刀撤回变异的变红输出。

