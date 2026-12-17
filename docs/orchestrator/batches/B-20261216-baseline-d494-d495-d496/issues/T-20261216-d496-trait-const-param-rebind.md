# T-20261216-d496-trait-const-param-rebind 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：验收返工

- 发现于：ACCEPTING，2026-12-18 03:09:26 +09:00
- 现象：验收线退回：R1：compiler/src/sema/type_subst.ts 的 rebindTraitContractExpr 在 IdentExpr 分支替换常量表达式时，每个替换点须用整棵子树的独立副本（只复制根节点不够），消除 C99 的 GC_EXPR_DUPLICATE_EMIT；不要放宽 C99 的重复求值守卫。验收探针 A25、A29、A30、A31、A32 须符合。；R2：同一函数替换时须避免捕获：进入契约的局部绑定时，若该名字出现在当前生效的替换目标里（改名后的新名字，或复合表达式引用的 impl 形参），先把局部绑定改成不冲突的新名字再继续。覆盖 val / var、match、if is、guard is、for、catch、闭包形参与捕获项；值形参走同一处修复。验收探针 D01、D03、D05、D07、D09 须符合。；补双后端常驻用例：模块常量、关联常量、复合表达式、字面量各一例，Trait 级常量在同一条契约里至少引用两次；捕获场景含放行与违约两向，至少覆盖 val、match 与值形参。；补锁撤回变异：M7（字面量保留原形参类型）由字面量多次引用用例锁住；M3（TypeConstArg 裸名分支）与 M8（替身继承拓宽标注）补能区分的用例，构造不出来时在任务日志说明。；返工完成后运行 node docs/tests/2026-12-17_d496_trait_const_param_rebind_acceptance_probes/run_probes.mjs compiler，计分格须全部符合，并在交接单末尾追加“## 完成情况汇总（返工）”。D516～D519 不在返工范围。

