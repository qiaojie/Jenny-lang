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

