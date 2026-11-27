# T-20261127-jrt-strict-eq-binop 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-28 01:19:06 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】acceptance_sop.md §6.1 says out-of-scope existing issues found during review should be registered in the ledger and the flow should continue without stopping, but the handoff lists "(b)-class checker defect with a 🔴 Major" as a NEED_HUMAN stop condition. I followed the handoff because it is more specific and stopped, and I asked in human_gate for the ledger entry to be handled by the implementation line, because this read-only review cannot register entries itself.

## P2：范围变更

- 发现于：STEP0_REVIEW，2026-11-28 01:19:06 +09:00
- 现象：The B2a design card is sound for expression-level eq/binop, ：B2a (T-20261127-jrt-strict-eq-binop) makes Runtime.eq / Runtime.binop in jrt.ts throw TypeConfusion when the two values 

