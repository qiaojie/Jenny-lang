# T-20261216-front-r0-ledger-stdmath 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：范围变更

- 发现于：IMPLEMENTING，2026-12-16 18:21:16 +09:00
- 现象：R0 本单改动（std.math max_i64 契约修复、D493–D497 台账与 5 个复现探针迁回）已提交于 e：本单 T-20261216-front-r0-ledger-stdmath（前端重构 R0）范围内的全部工作——修复 library/std/math/mod.jn:24 的 max_i64 契约缺陷并补齐边界断言（先红后绿、jrt/c99

