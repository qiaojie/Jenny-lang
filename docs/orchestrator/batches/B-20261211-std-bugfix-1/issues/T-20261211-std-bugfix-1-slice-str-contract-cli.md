# T-20261211-std-bugfix-1-slice-str-contract-cli 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-11 03:26:11 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单验收标准第 1 条要求跑 node compiler/tools/regress.ts --full --with-cli，但 regress.ts 已于 2026-12-06 退役 --with-cli 并直接报错退出；设计卡已按现行 regress.ts --full 规划并在任务日志“流程摩擦”单列。

## P2：流程摩擦

- 发现于：STEP0_IMPL，2026-12-11 03:26:11 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】本批次 docs/orchestrator/batches/B-20261211-std-bugfix-1/fuzz_seeds.json 初始结构为 {batch_id, seed_range, entries: []}，与提示词 4b 及 tools/orchestrator/store.ts 要求的 {schema_version: 1, allocations: [...]} 不一致；当前表为空，实施阶段写回种子 331177000 时将按 store.ts 规范格式落盘。

