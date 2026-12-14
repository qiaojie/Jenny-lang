# T-20261129-std-prep-jrt-fixes 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收返工

- 发现于：ACCEPTING，2026-11-29 04:26:11 +09:00
- 现象：验收线退回：jrt_tests.ts 补“arena 保持存活、只让守卫退出作用域”的场景（可参照 docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/h06_guard_live.ts），断言 rt.eq(<已释放守卫>, "item") 抛 Violation("UAF") 且消息含“读/写守卫”，视图守卫（arena str/[]T）与单对象守卫（view === null）各一条；实测撤回 unwrapArenaGuard 中 `!v.res.live` 分支后该用例必须变红，并记入任务日志撤回变异表。；exec_tests.ts D323 跨模块段在 checkFile(mainJni) 之外补 checkFile(mainJn) 零诊断前置校验（受 D324 影响，.jni 入口不检查 .jn 实现体）。；任务日志更正 FC-2 行的验证覆盖描述（现写 #108 已锁住，实测由底层块已释放校验触发），按提交态实测重报 E18 / E20 数字。

