# T-20261209-std-found-4-frozen-jni-orch 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-10 01:17:57 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单起草自查摩擦：docs/handoff/T-20261209-std-found-4-frozen-jni-orch.md 第 2、3 条与必读清单引用 tools/orchestrator/daemon.ts 承担状态流转与拦截，实际该文件仅管后台心跳与看门狗（未按 docs/rules/agent_collaboration.md §4 自查第 10 条核对文件职责），已在设计卡触点矩阵与请验收线确认项中纠偏至 state_machine.ts 与 preflight.ts。

## P2：验收返工

- 发现于：ACCEPTING，2026-12-10 02:31:54 +09:00
- 现象：验收线退回：F1：frozen 模式下的 .jni 禁令（accept_rules.ts:checkStdFactoryTaskScope 的 frozen 分支、state_machine.ts:findFrozenBlueprintViolations）对 docs/tests/** 验收产物豁免；library/** 及其他位置的 .jni、library/std/Tapestry.toml、CHECKLIST.md 的 0 字节铁锁不变。scope、pre-commit、FC-3 入口与出口、runStdPreflightGate、computeStdAcceptanceFacts 的口径要一致。；F2：在 accept_rules.ts 导出一个“frozen 禁改路径”谓词作为唯一定义处，findFrozenBlueprintViolations 与 checkStdFactoryTaskScope 共用它，删掉重复的 FROZEN_NESTED_CHECKLIST_RE。；补测试（orch_std_frozen_jni_test.ts）：① 端到端，首轮验收提交 docs/tests/**/探针.jni 后 REWORK(IMPLEMENTING)，返工轮走到 MERGED；② 单元，frozen 下 docs/tests/**/*.jni 放行、library/std/**/*.jni 仍拦；③ runStdPreflightGate(frozen) 拦截工作树未追踪/已暂存未提交的 .jni 与 Tapestry.toml（锁住撤回变异 M3）。；返工后复跑 docs/tests/2026-12-09_std_found_4_frozen_jni_orch_acceptance_probes/frozen_holdout_probes.ts，H01–H06 全部通过，并在交接单末尾追加“## 完成情况汇总（返工）”。

