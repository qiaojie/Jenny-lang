# T-20261214-p23b-p39-2-iter-fn-into-iterate 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-14 02:57:59 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】编排提示词 4b 与 store.ts 要求批次 fuzz 种子登记表使用 schema_version: 1 和 allocations 字段，但本批次预建的 fuzz_seeds.json 实际使用了 used 字段且缺 schema_version；第 0 步未改动该表，已规划在实施期按规范格式补齐并请验收线确认。

## P2：流程摩擦

- 发现于：STEP0_IMPL，2026-12-14 02:57:59 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】实施 SOP §5 规定交接单不得把普通单的实施方门禁提升到 regress --full，但本单交接单 §4 #1 笼统写了 regress --full；经核实本单不触及敏感入口，已规划实施期按 SOP §5 走 orchestrator.ts verify 并将 --full 留归验收线。

