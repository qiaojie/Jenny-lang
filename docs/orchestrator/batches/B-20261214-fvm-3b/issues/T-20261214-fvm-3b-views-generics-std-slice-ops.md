# T-20261214-fvm-3b-views-generics-std-slice-ops 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-14 15:10:37 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单口径冲突：§1 红线严禁触碰 docs/design/specs/**（且 batch.json 将其列入 regress_affecting_paths），而 §4 #3 要求同步 docs/design/specs/proposal 卷首与总表状态行；已在设计卡“请验收线确认项 #4”建议沿用 FVM-2/FVM-3a 惯例由验收收口回填。

