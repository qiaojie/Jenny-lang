# T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-12 00:31:21 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】docs/rules/implementation_sop.md §5 规定实施方仅在触及 E16X_FULL_TRIGGERS（10 个固定文件）或新增模块级可变状态时跑 regress --full 且禁止交接单将普通单实施门禁提升到 --full，但本单交接单 §4 第 1 条要求对常规编译器模块改动执行 regress.ts --full 与 spec_corpus --cross-check；已在设计卡“请验收线确认项”第 3 条提出口径确认，不阻塞第 0 步交付。

## P2：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-12 00:36:12 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 第 1 条要求实施阶段因触及 package.ts、ownership、gen.ts、c99 而跑 regress --full 和 spec_corpus --cross-check，但 implementation_sop.md §5 明确写了“交接单不得把普通单的实施方门禁提升到 --full”，这几个文件也都不在 E16X_FULL_TRIGGERS 里，docs/rules 也没有任何条款提到 spec_corpus --cross-check。按更具体的 SOP 条文裁断：实施阶段只跑标准门禁，--full 归验收线，答复写在 step0_notes 第 3 条。

## P3：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-12 00:36:12 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单写的 fuzz 号段是闭区间 [998320000, 998321000]，设计卡写成半开区间，batch fuzz_seeds.json 里只有 seed_range 数组，没写开闭口径。step0_notes 第 12 条规定以 fuzz_seeds.json 为准，首号取 998320000。

