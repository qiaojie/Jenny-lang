# T-20261210-std-found-3-std-test-gates 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-10 20:36:25 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单“结构设计卡”与“要做什么”两处示例的键名和开关写法不完全一致（一处写了 max_scale_ratio=2.0 与 --check-english，另一处和完成标准写了 --max-step-ratio 与 --english-only），已在设计卡收敛为唯一键名 max_step_ratio 并以 --english-only 为主开关兼容 --check-english 别名，同步交验收线确认。

## P2：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-10 20:38:41 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】铁律 5 与实施 SOP §4.1 要求临时补丁登记退役计划，但本单交接单的并行红线禁止改 docs/ledger/，holdout C99 装配和 assert 名归一化这两项临时措施没法当场登记台账；step0_notes 已改为先记入任务日志和交接汇总，合入后另行补登记。

## P3：流程摩擦

- 发现于：IMPLEMENTING，2026-12-10 22:40:54 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】tools/tests/orch_verify_and_cache_test.ts 第 5 节“编排会话外调用 verify”未在子进程中清除父进程继承的 JENNY_ORCH_VERIFY_URL/TOKEN，在编排 IMPLEMENTING 会话内直接跑 npm --prefix tools test 时会误连真实 verify 服务报 37/38 假红，清除这两个环境变量重跑即 38/38 全绿（本单未越界修改该既有单测）。

## P4：验收返工

- 发现于：ACCEPTING，2026-12-10 23:06:00 +09:00
- 现象：验收线退回：R1：tools/std_test/budget.ts#parseBlueprintHeaderMeta 对两种情况失败关闭——.jni 首个代码围栏之后出现 <!--\s*std_test 标记，以及头部出现 <!--\s*std_test 但没有闭合的 -->。两种情况都记 parse_errors，使 c5_budget.passed=false、gate_passed=false、退出码 1，诊断写明“预算标记必须位于首个代码围栏之前”；std_test_test.ts 补对应用例（参照验收报告 H03/H05 夹具），并同步 tools/README.md 第 6 节。；R2：新增用例，对真实小模块调用导出的 runC6C99Gate，传入伪造的 jrtTestRecords（多一条用例、改一个用例名或改一条通过态），断言 report.passed===false、bits64.parity_mismatches 非空、failures 含“双端分叉”；撤回 runC99ForTargetBits 中蓝图 checkBackendParity 接线（W2）后必须变红。；R3：新增 preflight 端到端用例：max_allocs=0，蓝图用例不分配，@N= 规模点分配。断言退出码 1，且 c5_budget.violations 含 scope=scale、metric=max_allocs；同一夹具在 coding 阶段退出码 0、终端不出现规模探针名。撤回 max_allocs===0 规模点校验（W7）后必须变红。；R4：7e 补一组总数和通过数都相等、但各键计数分布不同的反例（如 jrt {m.jni:10, m.jni:10, m.jni:12} 对 c99 {assert#1@L10, assert#2@L12, assert#3@L12}），断言报出分叉；把 checkBackendParity 改成 Set 去重（W8）后必须变红。；R5：在 /tmp 副本重跑 W2/W7/W8 和 R1 的撤回自证，全部变红；任务日志补实测数字，交接单末尾追加“## 完成情况汇总（返工）”。

