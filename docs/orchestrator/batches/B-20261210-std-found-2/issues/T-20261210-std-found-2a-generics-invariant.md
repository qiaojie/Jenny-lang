# T-20261210-std-found-2a-generics-invariant 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-10 13:30:03 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】docs/rules/implementation_sop.md §4.2 #3 建议用 rg / grep 检索，但当前 Linux 环境未安装 rg（command not found），已改用 grep -rn 并在设计卡统一记录同口径命令。

## P2：规范裁定

- 发现于：STEP0_IMPL，2026-12-10 13:30:03 +09:00
- 现象：完成 Std-Found-2a 第 0 步设计卡（8 项根因、全仓触点矩阵、14 条 FC 防线与零变化 impact-：本单交接单第 2 项（D416）要求“同步确保 jenny run <entry.jni> 在 jrt 侧仅收集入口模块自身的 BlueprintTestBlock，不混跑被导入依赖包的测试块”（源自 2026-12-08 标准库差距报告，

