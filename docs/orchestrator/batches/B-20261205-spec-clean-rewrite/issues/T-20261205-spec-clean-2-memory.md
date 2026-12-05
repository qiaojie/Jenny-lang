# T-20261205-spec-clean-2-memory 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：IMPLEMENTING，2026-12-05 13:17:46 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】交接单 §4.3 要求对 preflight.ts 传 --base origin/develop，但编排模式仅合入本地 develop 而不推送远端，origin/develop 停留在第 1 单合入前，实操中改按提示词口径使用 --base develop 完成本单净差异预检。

