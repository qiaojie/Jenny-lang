# T-20261204-p38-2-jrt-oracle-and-formal 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-04 13:35:08 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单 docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md 多处引用不存在的 docs/ledger/formal_lags.md，仓库实际路径为 docs/ledger/formal.md（含 FM2），本步已按实际路径对账并记录。

## P2：流程摩擦

- 发现于：STEP0_IMPL，2026-12-04 13:35:08 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单 §4 #2 要求实施方跑 regress.ts --full --with-cli，与 docs/rules/implementation_sop.md §5 禁止将实施方门禁提升到 --full/--with-cli（本单未改动例外项）冲突，已在请验收线确认项 #4 提请核对线明确实施阶段实跑档位。

