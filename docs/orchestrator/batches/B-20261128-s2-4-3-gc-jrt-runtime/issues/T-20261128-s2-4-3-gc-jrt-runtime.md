# T-20261128-s2-4-3-gc-jrt-runtime 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：ACCEPTING，2026-11-28 22:17:26 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】The merge-step prompt says to run the relevant `*-check` commands, but it doesn't say where they live: there are none in tools/ or in any package.json. I found them in spec_change_sop.md (`node src/jenny.ts grammar-check` and the rest), and spec_corpus.ts is under compiler/tools/, not the top-level tools/ path the catalog row suggests. It took some searching, but every check ran.

## P2：验收返工

- 发现于：ACCEPTING，2026-11-28 22:38:29 +09:00
- 现象：验收线退回：锁住 FC-10：补一条撤回 FC-10（jrt.ts ownArg 去掉 st === "shared" 分支）就会变红的断言。二选一：（a）改 jrt_tests #106，断言 rt.ownArg(rt.place(s)) 返回的不是 Loc，且 String 底层计数加一；（b）在 exec_tests 加 --unchecked 端到端用例：被调方给自己的 own s: String 重新赋值后，调用方的 t 不变（写法见 docs/tests/2026-11-28_s2_4_3_gc_jrt_runtime_acceptance_probes/x1_fc10_unchecked.jn），并在豁免表写明为何绕过检查器。在 /tmp 副本实际撤回 FC-10，确认新断言变红，结果写进任务日志 §8.3。；刷新合并带入的 5 条过期 exec: skip（理由写“随 S2.4-3”）：W0308-P2、W0308-P4、E0520-P2 去掉 skip 真跑（验收线实测可通过）；W0308-P3 的理由改为指向 T17 / S2.7（正例构造了闭包捕获强环，窗口 2 判残余 fail）；W0308-P5 写明无可执行入口的原因或补入口。只改注释与入口，不改静态检验目标；同步回测清单 E16 行与任务日志。

