# T-20261117-p26-field-visibility 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-11-26 18:46:28 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】第 0 步提示词 4b 要求从本批次 docs/orchestrator/batches/B-20261126-p26-field-visibility/fuzz_seeds.json 取未用种子并规划追加，但该文件在 STEP0_IMPL 阶段尚未由编排器预创建（延迟到首次 allocateFuzzSeed 时建表）；已按 tools/orchestrator/store.ts 的 batchSeedRange 计算确定性号段 [941491000, 941492000) 并在设计卡规划实施期新建/追加登记 941491000 与 941491001，未触碰全局 fuzz_seeds.json。

## P2：流程摩擦

- 发现于：ACCEPTING，2026-11-26 20:04:11 +09:00
- 现象：【流程摩擦·orchestrator·独立复核】验收线新登记台账仍用占位号（D_NEW_1、D_NEW_2），已由主控领号替换为 D285、D286；验收线可直接运行 node tools/ledger_seq.ts alloc 领正式号

