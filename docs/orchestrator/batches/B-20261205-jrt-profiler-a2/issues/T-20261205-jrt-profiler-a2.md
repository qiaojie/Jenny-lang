# T-20261205-jrt-profiler-a2 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：预检失败

- 发现于：PREFLIGHT，2026-12-05 22:00:25 +09:00
- 现象：regress 未全绿（退出码 1）： / | # | 项 | 结果 | 耗时 | 摘要 | / | :-: | :--- | :-: | --: | :--- | / | E1 | 文法真值源 | ✅ | 5.9s | grammar-check：四方一致（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物），注册表 covers 校验通过，零漂移。 | / | E2 | 诊断登记 | ✅ | 1.0s | diag-check：注册表 144 码 / 28 别名 / 27 panic 名，生成物、编译器与规范引用一致。 | / | E3 | 属性登记 | ✅ | 0.7s | attr-check：登记表 11 个属性，生成物与规范引用一致。 |

## P2：流程摩擦

- 发现于：IMPLEMENTING，2026-12-05 22:03:34 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】compiler/tools/check_perf_guard.ts（regress E38）与 tools/orchestrator.ts 并行批执行机制冲突：E38 要求单机 2 核空闲口径的固定墙钟阈值（add500 ≤ 2s、meth400 ≤ 5s）且主控预检强制 46/46 全绿，实际三组并行批次在 2 核宿主机同时跑 regress 使 load average 达 5.5–7.5，连未改动的 develop（1182a735）都稳定触发 E38 失败卡住流转；未越界修改测试基建，已补充 HEAD 与 develop 同负载 /usr/bin/time -p 对照证据并报 NEED_HUMAN（RUNTIME_ERROR）。

## P3：运行异常

- 发现于：IMPLEMENTING，2026-12-05 22:03:34 +09:00
- 现象：JrtProfiler 切片 A2 实现与除 E38 外的全部门禁均已通过（b6d513bd），因 2 核宿主机三批次并：本单 JrtProfiler 切片 A2（核心实现 ae277352、收口文档 0ab1c28c、日志补记 b6d513bd）全部代码、测试（E45 22/22）、文档与台账均已完成且 preflight.ts 退出码 0（impact_s

## P4：流程摩擦

- 发现于：ACCEPTING，2026-12-06 00:32:09 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】用户决策 Q1 要求“验收期低负载复测 E38”，但验收会话期间宿主机一直有其他批次在跑（负载 2.3–3.4），验收线没有手段让机器降到单载；最后改为与基线交替各跑 6 轮、并补测 user CPU 时间来判断，没能拿到单载 46/46 的实测。

## P5：验收返工

- 发现于：ACCEPTING，2026-12-06 00:32:10 +09:00
- 现象：验收线退回：E45 补锁 Runtime.exit() 入口的 onScopeExiting（撤回后必须变红）：函数先声明带用户 drop 的局部，drop 体内要有可计步数（如小循环），再在 while 里 return（建议 ?、raise 早退各加一例）；断言被打断那个循环在 topLoops 里的 steps，以及 whole/target 的 inLoopAbstractSteps 精确值（参照报告 H07 实测：循环 steps=9、inLoop=20；撤回后变为 22/22）；不要用 inLoopSemanticAllocs，drop 不分配，这个断言是空转的。；E45 补锁测试体 curModKey="<test>"（撤回后必须变红）：在非空 targetModKeys 下，测试体里定义并直接调用的闭包，断言 targetInclusive 的 abstractSteps===0 且 totalCalls===0；同一闭包作为回调传给目标模块函数时，断言计入 target（参照 H06 的 t_closure_direct / t_closure_cb）。；E45 补锁热点榜次级排序键：构造 selfSteps 相同而 inclusiveSteps 不同的两个函数，以及 steps 相同而 trips 不同的两个循环，断言 topFunctions / topLoops 的精确顺序；删掉 inclusiveSteps 次键或 trips 次键都必须变红。；在任务日志里补记以上 3 项的撤回变异实测（变红的断言原文）。；返工提交后重跑 E45 与全量 regress；E38 请在宿主机负载较低时跑一次，并记录 load average。

## P6：预检失败

- 发现于：PREFLIGHT，2026-12-06 01:04:37 +09:00
- 现象：regress 未全绿（退出码 1）： / | # | 项 | 结果 | 耗时 | 摘要 | / | :-: | :--- | :-: | --: | :--- | / | E1 | 文法真值源 | ✅ | 0.8s | grammar-check：四方一致（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物），注册表 covers 校验通过，零漂移。 | / | E2 | 诊断登记 | ✅ | 0.3s | diag-check：注册表 144 码 / 28 别名 / 27 panic 名，生成物、编译器与规范引用一致。 | / | E3 | 属性登记 | ✅ | 0.3s | attr-check：登记表 11 个属性，生成物与规范引用一致。 |

## P7：运行异常

- 发现于：IMPLEMENTING，2026-12-06 01:06:06 +09:00
- 现象：实施线声称完成，但没有产生新提交：阶段 IMPLEMENTING 里 agy-code 返回了回执，但 orch/T-20261205-jrt-profiler-a2 上没有新提交。

## P8：流程摩擦

- 发现于：IMPLEMENTING，2026-12-06 01:32:33 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】tools/orchestrator.ts 主控预检退回与无新提交熔断口径叠加：主控预检因环境瞬时负载波动（E38）打回 IMPLEMENTING 时，实施线无须改代码，若不制造空提交直接回 PASS 会触发“实施线声称完成，但没有产生新提交”的 RUNTIME_ERROR 熔断（Q2），且该自动熔断单默认仅提供回到 IMPLEMENTING 的 resume 选项而无直通 ACCEPTING 的选项；已补记 Q2 文档提交（cd6adfe4）并通过 NEED_HUMAN 提供 next_stage: ACCEPTING 选项承接用户拍板。

## P9：运行异常

- 发现于：IMPLEMENTING，2026-12-06 01:32:33 +09:00
- 现象：已补记用户 Q2 拍板（cd6adfe4）；因返工轮 c45ff462/afbef839 已实测低负载 46/46、4 ：返工轮全部 5 项清单已完成并提交（E45 补锁 3 处至 25/25 提交 c45ff462、返工日志与交接汇总 afbef839、Q2 补记 cd6adfe4），且已在低负载（load average 1.43）下拿到 c45ff462

