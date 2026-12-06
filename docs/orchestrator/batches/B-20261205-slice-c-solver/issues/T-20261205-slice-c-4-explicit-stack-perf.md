# T-20261205-slice-c-4-explicit-stack-perf 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：额度上限

- 发现于：ACCEPTING，2026-12-07 02:42:32 +09:00
- 现象：claude 撞上额度上限（You've hit your 5-hour limit · resets 3:10am (Asia/Tokyo)），自动等待至 2026-12-07 03:15:00 +09:00（第 1 次）

