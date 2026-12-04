# T-20261204-p38-1-mut-slice-core 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-04 09:43:07 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】提案 §7.1 要求 P38-1 期间“按 SOP 暂登 FMxx（formal_lags）”，但 formal_diff.gaps.json 是双向棘轮：没有实际向量差异的豁免条目会被 E42 直接判红，两者无法同时照做；核对时裁定为只在 docs/ledger/formal.md 登记 FMxx，不加 gaps 条目。

