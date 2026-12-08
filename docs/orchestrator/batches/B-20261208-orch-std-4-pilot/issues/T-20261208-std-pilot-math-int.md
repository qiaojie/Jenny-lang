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

