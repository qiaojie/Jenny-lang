# T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-12 00:31:21 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】docs/rules/implementation_sop.md §5 规定实施方仅在触及 E16X_FULL_TRIGGERS（10 个固定文件）或新增模块级可变状态时跑 regress --full 且禁止交接单将普通单实施门禁提升到 --full，但本单交接单 §4 第 1 条要求对常规编译器模块改动执行 regress.ts --full 与 spec_corpus --cross-check；已在设计卡“请验收线确认项”第 3 条提出口径确认，不阻塞第 0 步交付。

