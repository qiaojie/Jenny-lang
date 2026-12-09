# T-20261209-std-found-4-frozen-jni-orch 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-10 01:17:57 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单起草自查摩擦：docs/handoff/T-20261209-std-found-4-frozen-jni-orch.md 第 2、3 条与必读清单引用 tools/orchestrator/daemon.ts 承担状态流转与拦截，实际该文件仅管后台心跳与看门狗（未按 docs/rules/agent_collaboration.md §4 自查第 10 条核对文件职责），已在设计卡触点矩阵与请验收线确认项中纠偏至 state_machine.ts 与 preflight.ts。

