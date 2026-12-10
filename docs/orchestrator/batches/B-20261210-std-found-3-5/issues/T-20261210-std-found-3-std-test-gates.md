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

