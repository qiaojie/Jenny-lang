# T-20261202-d332-release-abort 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收返工

- 发现于：ACCEPTING，2026-12-02 13:42:24 +09:00
- 现象：验收线退回：新增 E18（或 E20 .jn，要过检查器零诊断前置）用例，让出队对象的钩子故障不经 dropValue("rec")、直达 gcRelease catch（已验证可行的构造：带 drop 钩子的枚举作为 gc 载荷，见 docs/tests/2026-12-02_d332_release_abort_probes/h04_enum_hook.jn）。断言：故障名 FAULT_DURING_TEARDOWN 且报错带“原故障 <原名>”；队列其余对象钩子未运行、未置 DEAD；cur 不在 pendingFree；teardownCursor.phase === "Fatal"；claimedFullCleanup === false；fault 级 diag_event 恰好 1 条。；在导出副本上实测两刀撤回变异，都必须变红，输出行写进任务日志：M1（gcRelease 本层 isSecondRecoverableTeardownFault 分支改为按首故障续排）；M7（该分支去掉 commitTeardownFatal，只抛）。；改正 E20 #155：改用内联 new gc 构造，让子对象 rc=1、真正经 destroyQueue 排空（参考探针 h01_cascade.jn 的 H01/H02），改正注释；在任务日志写明该用例在 merge-base 基线上会失败（二次故障情形基线跑 4 次钩子、新代码 2 次）。；改正任务日志 §2.3 的 V1 描述：写清当时实际撤回的是整段 catch（含自身致命分支），并补记 M1/M7 实测。

## P2：流程摩擦

- 发现于：ACCEPTING，2026-12-02 14:21:07 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器 fuzz 基线重放脚本（tools/orchestrator/fuzz_replay.ts）只重放内存 / 类型缺陷，不处理 defects.json 里的 auditDefects，事实块因此只有“审计缺陷 1、退出码 1”，没有缺陷程序和基线证据；验收线在 /tmp 两侧副本各用同种子加 --out 重跑 fuzz，才拿到程序并完成基线对照。

## P3：流程摩擦

- 发现于：ACCEPTING，2026-12-02 14:21:07 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】验收提示词要求“不用后台任务、长命令前台跑完”，但 Bash 工具默认 120 秒超时后会自动把命令转到后台；一条变异复测命令（M7 下跑 E20）因此被转后台，验收线随即手动停掉，该项改由 E18 结果裁断，之后的长命令都显式加大了超时。

