# T-20261205-spec-clean-1-foundation 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：IMPLEMENTING，2026-12-05 15:08:02 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】交接单 §4.3 写明运行 preflight.ts --base origin/develop，而本批前序单仅合入本地 develop 未推送远端，导致 --base origin/develop 会混入前序单改动；本单按提示词口径使用 --base develop 完成预检。

