# T-20261216-d495-fn-type-impl-overlap 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收返工

- 发现于：ACCEPTING，2026-12-17 20:33:48 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：F1（健全性，本单引入）：fn(mut []i64)（可变切片类型）与 fn(mut ([]i64))（mut 模态）的身份键相同。把 type_subst.ts 的 computeImplId 与 normPatternKey、impl_pat.ts#serPat、surface_ast.ts#implEntityKey、decl_index.ts#assocBoundKey、context.ts#tyNoteKey 六处统一改成无歧义编码（如模态用“mut:”，建议抽公用函数）；探针 H02、H03、H17、N09、N10、N12 须符合，并补常驻语料与 d495 单测 T6 的键不撞车断言。验收线已在临时副本验证：只换分隔符，这 6 格即全部恢复。；F2（误拒，本单引入）：implEntityKey 的错误域按源码文字拼接，.jni 写 m.E1 而 .jn 写成员导入的 E1、或 .jn 写别名时，run 报 E0104。错误域须按声明身份（展开别名）比较；探针 P01、P10 恢复通过，P03、P07、P08、P09 保持通过；不得改 blueprint_signature.ts。若必须整体改动配对流程才能做到，停下报 NEED_HUMAN，不写特判。；F3（漏测）：撤回 implEntityKey 的模态、implEntityKey 的错误域、type_id.ts 的联合错误去重后，E0317 语料 69/69 与 d495 单测 6/6 仍全绿；补常驻用例锁住，可直接取探针 P09、P08、H19、H20。；F4（诊断打印）：ctfe.ts#showType 对 F1 的两个目标都打印成 W<fn(mut []i64) -> i64>（见探针 N01、N02），须输出不同文字（模态形参为只读切片或只读 dyn 时加括号），并加文案断言。；返工后运行 node docs/tests/2026-12-17_d495_fn_type_impl_overlap_acceptance_probes/run_probes.mjs compiler，计分 46 格须全部符合；在交接单文末追加“## 完成情况汇总（返工）”。

## P2：返工上限

- 发现于：ACCEPTING，2026-12-17 21:59:57 +09:00
- 现象：首轮退回的 F1～F4 全部修好、首轮 46 格计分探针全部符合、门禁 52/52；复核新增 23 格有 5 格不符，同：本单让只在形参模态（只读 / mut / own）或错误域上不同的函数类型，能作为互不重叠的 impl 目标各写同名方法。首轮退回的 F1～F4 已全部修好。复核发现另一处：R05 §1 规定契约只写在 .jni，由编译器自动织入对应函数；

## P3：运行异常

- 发现于：ACCEPTING，2026-12-18 00:40:14 +09:00
- 现象：claude 回执无法解析：阶段 ACCEPTING 里 claude 的输出没有解析成合法的 AgentReceipt，按设计一律进人工决策，不猜测、不盲信。

## P4：流程摩擦

- 发现于：ACCEPTING，2026-12-18 01:28:50 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】验收会话中途被误杀（退出码 143，决策 Q2 已处理），入库探针的全量重跑被打断，恢复后从头重跑了一遍。

