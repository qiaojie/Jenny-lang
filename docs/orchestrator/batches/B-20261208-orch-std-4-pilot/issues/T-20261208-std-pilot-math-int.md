# T-20261208-std-pilot-math-int 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：打包编码失败

- 发现于：IMPLEMENTING，2026-12-08 21:27:45 +09:00
- 现象：FAILED_BLIND_TEST：黑盒验收测试未通过（共 19 项，通过 15 项，失败 4 项）：
  断言 #2（被测函数 checked_abs_i64）：fail
  断言 #15（被测函数 <模块入口>）：illtyped
  断言 #17（被测函数 <模块入口>）：illtyped
  断言 #19（被测函数 <模块入口>）：illtyped

## P2：运行异常

- 发现于：IMPLEMENTING，2026-12-08 21:27:45 +09:00
- 现象：std_factory 编码闭环失败（FAILED_BLIND_TEST）：编码器 `primary-claude-haiku-low` 在目标模块 `library/std/math/int` 上返回 `FAILED_BLIND_TEST`（编译自愈 1 轮，揭盲自愈 1 轮）。

## P3：流程摩擦

- 发现于：ACCEPTING，2026-12-08 21:56:45 +09:00
- 现象：【流程摩擦·agy-acceptance·独立验收与对齐基准】交接单 docs/handoff/T-20261208-std-pilot-math-int.md（及 plan.md 附 1）要求对照 2026-11-28_phase1_std_construction_plan.md §4.1 的“Pilot 五问（Q1～Q5）”作实证小结，但现行 v4 计划并无 §4.1 与 Q5 定义、已拍板四问 Q1～Q4 实位于 2026-11-28_orchestrator_std_extension_plan.md §6；验收报告已按 Q1～Q4 逐条实证并补齐第 5 项 Wave 1A 准出综合研判。

## P4：流程摩擦

- 发现于：ACCEPTING，2026-12-08 21:56:45 +09:00
- 现象：【流程摩擦·agy-acceptance·独立验收与对齐基准】std_telemetry.ts 在 Q1=A 合入基线编译器修复（c6348346）续跑编码环后，直接把受前序编译器缺陷污染的首轮 attempts.jsonl 与续跑轮合并统计，导致 agy-flash-full 续跑首稿一次通过却仍记为 Func@1=❌、且遥测 Heal=1c/1b 与任务日志 L57 的“编译自愈轮次：0；揭盲自愈轮次：0”自相矛盾；验收报告已按两轮时间线拆分还原归因，建议后续为续跑引入 epoch 隔离口径。

