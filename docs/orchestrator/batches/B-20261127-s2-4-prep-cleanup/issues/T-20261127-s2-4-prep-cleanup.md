# T-20261127-s2-4-prep-cleanup 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-11-27 11:22:20 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单完成标准 #3 与提示词 4b 要求从本批次 docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/fuzz_seeds.json 取未用种子，但该批次目录派发时未预建该文件；已核对 tools/orchestrator/store.ts 的 batchSeedRange 确定本批次号段为 [228163000, 228164000)，并规划在 IMPLEMENTING 阶段按同 schema 初始化该批次表登记首号 228163000，不改全局 fuzz_seeds.json。

