# T-20261126-paired-sig-closeout 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-11-26 21:09:17 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】第 0 步提示词 4b 与交接单完成标准 4 要求从本批次 docs/orchestrator/batches/B-20261126-paired-sig-closeout/fuzz_seeds.json 号段顺序取未用种子并规划追加，但编排器在 STEP0_IMPL 阶段尚未预创建该文件（延迟至首次 allocateFuzzSeed 建表）；已按 tools/orchestrator/store.ts:batchSeedRange 算出本批次确定性号段 [198873000, 198874000) 并在设计卡规划实施期创建并登记 198873000，未触碰全局 fuzz_seeds.json。

## P2：规范裁定

- 发现于：STEP0_IMPL，2026-11-26 21:09:17 +09:00
- 现象：完成 T-20261126-paired-sig-closeout 第 0 步全仓扫描、结构设计卡与 impact-pr：本单第 0 步按交接单 §3 第 2 条实测单文件与配对行为时，查出两处相互关联、需在开工前拍板的口径问题：

## P3：运行异常

- 发现于：MERGE_GATE，2026-11-26 22:35:34 +09:00
- 现象：预演合并冲突：orch/T-20261126-paired-sig-closeout 与最新 origin/develop 预演 --no-ff 合并时冲突，涉及：compiler/tests/spec_corpus/E0345/E0345-N350.j

