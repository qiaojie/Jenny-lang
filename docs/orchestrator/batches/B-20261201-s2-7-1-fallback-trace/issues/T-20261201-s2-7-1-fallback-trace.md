# T-20261201-s2-7-1-fallback-trace 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：运行异常

- 发现于：ACCEPTING，2026-12-02 00:33:52 +09:00
- 现象：claude 回执无法解析：阶段 ACCEPTING 里 claude 的输出没有解析成合法的 AgentReceipt，按设计一律进人工决策，不猜测、不盲信。

## P2：流程摩擦

- 发现于：ACCEPTING，2026-12-02 01:06:32 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】提示词要求长命令一律前台跑完，但 Bash 工具默认 120 秒超时，A4 那一刀的 exec_tests 跑超时后被工具自动转成了后台任务；等它结束后读了输出，之后的长命令都显式加大超时在前台跑。

## P3：流程摩擦

- 发现于：ACCEPTING，2026-12-02 01:06:32 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】本轮因用量受限中途中断，按用户决策 Q1（选 A）恢复续跑；基线副本路径由 /tmp/jenny_orch_export_y2V3t1 变为 /tmp/jenny_orch_export_az3YGb，之后的基线对照都改用新路径。

## P4：验收返工

- 发现于：ACCEPTING，2026-12-02 01:06:33 +09:00
- 现象：验收线退回：给 FC-S271-2 补 E18 回归锁：Runtime.gcAlloc 与 Runtime.gcFn 触发收集时，在途操作数（或环境盒）里只被它持有的 gc 子对象必须存活、不得置 DEAD；收集抛首次可恢复故障时，在途操作数必须被析构（钩子运行、所持 gc 引用的 rc 归还）。在导出副本上撤回 withTransientCompositeRoot 与 catch 里的 dropValue（gcAlloc、gcFn 各两处，共 4 刀），确认每刀变红，输出行记进日志；可参考 docs/tests/2026-12-01_s2_7_1_fallback_trace_probes/h10_inflight_root.ts 与 h11_inflight_fault_cleanup.ts。；buildValueTeardownSteps 的 vec / slotbuf 分支恢复基线次序：缓冲区 release 只在元素析构正常完成后执行，不放进 finally，以符合第 0 步核对补充 3 和交接单 §3。补一条 E18 等价断言：Vec<带钩子类型> 元素钩子抛故障时，rt.leaks() 与析构事件序列和基线相同（场景见 probes/p5.jn，基线 2 条 LEAK、无额外 buf 事件）。如果认为清扫正确性要求故障时释放缓冲区，不要保留现改动，改为停下报 NEED_HUMAN 并附规范依据。；更正任务日志 FC-S271-2 中“gcAllocFromLoc 保留 vLoc 在 rt.temps 由栈展开正常析构”的描述：实测 jrt 故障出口不回收 rt.temps（p6/p7 本单与基线一致），按实测改写并写明修法性质。

