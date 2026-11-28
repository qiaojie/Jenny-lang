# T-20261128-next00-matrix-sync 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：IMPLEMENTING，2026-11-28 16:37:49 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】tools/formal_check.ts sync 子命令未支持 --mode lean 参数，在仅装 Lean 未装 TLC 的执行机上写出 formal/vectors/f1_predicates.json（137937 字节）后会继续跑 formal/tla/export_traces.ts 并因缺 TLC 退出码 1；本单通过先用 sync 导出 Lean 向量再跑 formal_check.ts check --mode lean（X5 逐字节核验一致）绕过完成。

