# T-20261201-s2-6-3-gen-integration 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：ACCEPTING，2026-12-01 20:01:50 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】jenny run CLI 没有运行 .jni 测试区 test 块的入口（--all 只驱动函数），配对 .jni/.jn 维度的留出探针只能另写 load + runOne 小脚本（pair.ts）来跑。

## P2：验收返工

- 发现于：ACCEPTING，2026-12-01 20:01:51 +09:00
- 现象：验收线退回（含健全性缺陷 2 个，自主返工）：缺陷 A：无名临时（temp_arg 影子槽与 stack_temp 复合根）被 own 实参或 gc 字段覆写消费时，必须在进入消费方之前（调用被调方之前、覆写析构旧值之前）置空或摘除，与具名 own x 的 nullifyPoints 同一口径；计划层缺点位就在 lower/gc_roots.ts 补，不要在 gen.ts 按语法形状特判；补 E20 锁（探针 w1/w2/w5/v4 在 stress 下 pass 并断言返回值）。；缺陷 B：jrt.ts dropDetachedCells（vec 析构 / clearVec / truncateVec）的批量脱离单元，在析构期间要有影子侧镜像根（参照 withTransientCompositeRoot / gcOverwriteInPlace 的机制 2，元素描述符从宿主 gcCompRoot.typeIdx 或 gc 对象描述符按路径解析）；不得放宽 gc_audit 比对口径，也不得把 inFlightOwners 算进影子根；补 E20 第 ⑳ 格 Vec 形态（作用域退出 / truncate / clear / gc 对象内 Vec truncate）与 E18 单测；如需改已验收的运行时语义，按交接单 §4 停下问。；缺陷 C：带影子帧的函数，函数体的任何异常出口都要弹出本帧（例如 gcShadowPush 之后的整个函数体包进 try/finally），同时保持 gcShadowPop 在 ensures 与 unwindTo 之后的顺序；补 E20 锁（x1_hook_fault_epilogue 报 fault INDEX_OUT_OF_BOUNDS，不是 jrt 内部断言）。；用 docs/tests/2026-12-01_s2_6_3_gen_integration_probes/run_probes.sh 复跑：p0*/v*/w* 在 default 与 stress 下全部 pass，x1 与基线一致；2b 探针 h06/h07 在 stress 下 pass。；任务日志 §3 的“U11”一行更正编号（交接单 U11 是 T18 退役），jrt_tests.ts 17 处 gcAuditMode: "off" 单独列为测试夹具适配。

## P3：流程摩擦

- 发现于：ACCEPTING，2026-12-01 21:15:03 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词要求长命令在前台跑完、不用后台任务，但 Bash 工具单条前台命令默认 120 秒超时；验收线第一次跑 exec_tests 撤回变异时没显式加长超时，命令被工具自动转到后台。处理方式是不另启副本、等它结束，之后显式传长超时在前台重跑。

## P4：健全性红线

- 发现于：ACCEPTING，2026-12-01 21:15:05 +09:00
- 现象：S2.6-3 返工复核：缺陷 B（Vec 脱离元素镜像根）和缺陷 C（异常出口弹帧）已根治；缺陷 A 在关联函数 own：S2.6-3 首轮验收退回了三处缺陷：A 为 own 临时移交后影子根不清零，B 为 Vec 脱离元素漏根，C 为钩子故障时弹帧崩溃，三处都会让被接受的程序在默认 gcAuditMode="normal" 下误判失败。返工提交 2c73eb

