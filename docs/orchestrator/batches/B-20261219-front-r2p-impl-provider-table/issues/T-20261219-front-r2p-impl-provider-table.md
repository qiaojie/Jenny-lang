# T-20261219-front-r2p-impl-provider-table 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：运行异常

- 发现于：IMPLEMENTING，2026-12-19 21:16:33 +09:00
- 现象：agy 调用超时（7200 秒（含宽限 30m 无操作））：阶段 IMPLEMENTING 里 agy 超过 7200 秒（含宽限 30m 无操作）仍未返回，已终止子进程。worktree、原始日志与会话都已保留，没有重来。

## P2：验收返工

- 发现于：ACCEPTING，2026-12-19 22:25:42 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：【健全性】sema/impl_providers.ts#typeTreeContainsUserEq 的去重键恢复为含全部类型实参的稳定序列化，不得只用类型头加实参个数。常驻用例：Box<Box<K>>、Box<Box<K>?>、Opt<Opt<K>>、Box<(Box<K>, i64)>（K 带用户 ==）须为 FV_UNSUPPORTED_CONSTRUCT，Box<Box<i64>> 须仍证毕；附撤回变异自证。复跑 run_fv.mjs。；按 R03 §1.5 IT-4 与交接单 §2.2，trait 有默认体时无体声明桩依次回落 ② 固有方法、③ 默认体：探针 H31、H33 在检查、jrt、C99 上得 5，效果与借用同口径，补常驻用例。H34（trait 无默认体）维持现状等 G-67 裁定；若两者无法分开处理，报 NEED_HUMAN。；补 D529 常驻测试：未导入的依赖模块写 impl Eq for W<K>，下游比较报 E0339，含聚合分量一例；重做“autoDeriveBlocked 只收已导入模块”变异并确认变红；更正日志 M7 说明与单测文件头“D529/D530 全部闭环”的表述。；补换入口文件的确定性测试：同一多模块包从不同入口结算，表内共有键逐键一致（交接单 §5 第 3 条原有要求，行为实测正确，只缺测试）。

## P3：运行异常

- 发现于：IMPLEMENTING，2026-12-19 22:27:27 +09:00
- 现象：实施线声称完成，但没有产生新提交：阶段 IMPLEMENTING 里 agy-code 返回了回执，但 orch/T-20261219-front-r2p-impl-provider-table 上没有新提交。

