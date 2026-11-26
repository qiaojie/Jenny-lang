# T-20261126-d287-d164-call-moved-tuple-cmp 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：IMPLEMENTING，2026-11-26 21:01:15 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】编排器与交接单 §2.5 / IMPLEMENTING 提示词要求实施方从本批次 docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json 的号段取未用种子并追加登记，但批次首次进入 IMPLEMENTING 时该文件尚未创建，文档未说明需按 tools/orchestrator/store.ts 的 batchSeedRange 算法自行新建该文件；本次因 D164 规范冲突先停单待裁定，待恢复编码时按 store.ts 同口径生成。

## P2：规范裁定

- 发现于：IMPLEMENTING，2026-11-26 21:01:15 +09:00
- 现象：完成 G0 基线核验与 D287/D164 根因定位及正交扫描，发现 D164 交接单对无约束整数字面量元组比较的预期与：实施 D164（字面量元组作比较操作数）时，发现本单交接单与现行规范 core/01 §1.1 在“两侧均为未约束整数字面量元组”的比较语义上直接冲突，无法自行择一：现行规范 core/01 §1.1（第 33、40 行）与 next/00

## P3：流程摩擦

- 发现于：IMPLEMENTING，2026-11-26 21:26:36 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】编排器与交接单 §2.5 / IMPLEMENTING 提示词要求实施方从本批次 docs/orchestrator/batches/B-20261126-wave1-tail/fuzz_seeds.json 的号段取未用种子并追加登记，但批次首次进入 IMPLEMENTING 时该文件尚未创建，文档未说明需按 tools/orchestrator/store.ts 的 batchSeedRange 算法自行新建该文件；本次已按同口径计算号段 [311762000, 311763000) 新建并登记种子 311762000。

## P4：流程摩擦

- 发现于：ACCEPTING，2026-11-26 21:46:56 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】The acceptance prompt says to exclude docs/ when copying the worktree for withdrawal mutations, but E28 (soundness_matrix.ts --matrix=type) reads docs/tests/2026-11-05_r13_probes.cases and crashed with ENOENT in a copy made that way; I copied docs/ into the temp copy as well to get it to run.

