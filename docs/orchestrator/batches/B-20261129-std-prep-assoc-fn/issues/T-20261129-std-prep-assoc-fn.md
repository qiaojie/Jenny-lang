# T-20261129-std-prep-assoc-fn 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：IMPLEMENTING，2026-11-29 04:03:49 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】docs_audit.ts 链接检查将前序第 0 步核对补充（80d8d60b）中未加反引号的 Jenny 类型写法 `[](u8?)` 误判为失效 Markdown 链接 `u8?`；本次仅为其补齐行内代码反引号，未改任何原文语义。

## P2：验收返工

- 发现于：ACCEPTING，2026-11-29 04:27:23 +09:00
- 现象：验收线退回：新增一条一分支一文件的配对语料：.jni 写非 == 的 @operator（如 "+"），.jn 省略属性，在 .jn 函数体和 jenny_test 中使用该算符并断言能区分对错的运行结果（可参照 docs/design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_assoc_fn_acceptance_probes/h14_u1_operator_add/），同时纳入 exec_tests #124 或同等的 jrt 运行断言；在日志实测撤回 decl_index.ts opOfProv 中的 return ownOperatorOf(bpFn) 后，这条用例变红（E0339）。；FC-7 viaDefault 跳过分支（decl_index.ts:421 的 !(isBp && jnImplKeys.has(pk))）：补一条撤回后会变红的锁死用例；若实测确实没有可观测差异，在任务日志写明撤回实测与理由，由实施线决定删除该分支或保留并注明“防御性、无可观测差异”；两种情况都在撤回变异表补一刀记录。；更新任务日志的撤回变异表与回测清单，重跑 regress、--catalog 与 preflight。

