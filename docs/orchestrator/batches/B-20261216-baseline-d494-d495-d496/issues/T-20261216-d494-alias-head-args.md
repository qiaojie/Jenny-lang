# T-20261216-d494-alias-head-args 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：主控 fuzz 基线分流

- 发现于：ACCEPTING，2026-12-17 12:56:35 +09:00
- 现象：种子 862887001 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验收线查台账登记：type_defect_1（E0106/E0106-P32）

## P2：验收返工

- 发现于：ACCEPTING，2026-12-17 13:26:43 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：F1（健全性）：在 compiler/src/verify/borrow_cfg/types.ts 的 assocFnCandidate 这一个入口展开宿主别名（含嵌套、泛型、跨模块别名），或按 implId 取签名；类型头已解析成功而签名取不到时失败关闭。探针 S01～S17、H04～H06、H25 全部符合期望，代表格（至少含 E0211、E0201、E0106、E0207）补进规范语料，D502 推进到待验收。；F2（结果错误）：lookupConstMethod 按完整目标类型选 impl，涉及 verify/decl_check/ctfe.ts 与 sema/const_eval.ts，并核查 sema/spin_prune.ts 的同名实现。探针 K03、K04 通过并补测试；D504 若被同一改动覆盖则一并推进，否则保持开放并写明原因。；F3（回归）：compiler/src/backend/c99/emit_agg.ts 优先使用检查器写入的 implId，不再独立重选。探针 C01、C03、H07、H08 双端通过，并补进 E50 差分或专项。；补测试锁：E0515 的常量与函数拆成两个独立程序；补泛型别名头常量的可合一正例与不可合一反例，使报告中的撤回变异 V3、V4、V6 变红；V2（配对常量去重）给出能变红的用例，或删掉这段代码。；更新 impact-predict 并重跑门禁；运行 node docs/tests/2026-12-17_d494_alias_head_args_acceptance_probes/run_probes.mjs compiler 达到“不符 0”；在交接单末尾追加“## 完成情况汇总（返工）”。

