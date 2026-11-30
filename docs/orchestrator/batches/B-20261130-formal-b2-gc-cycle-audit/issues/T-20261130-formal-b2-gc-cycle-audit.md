# T-20261130-formal-b2-gc-cycle-audit 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：ACCEPTING，2026-11-30 18:32:12 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】编排器用 GIT_CONFIG_COUNT/KEY_0/VALUE_0 环境变量把 core.hooksPath 强制指向验收 worktree 钩子；这些变量会传进 preflight_hooks_tickets_test.ts 新建的临时迷你仓库，首笔提交被验收写入规则拒绝，测试直接抛异常。SOP 和提示词都没提到这点；验收线用 env -u 去掉这三个变量后才完成复核。

## P2：验收返工

- 发现于：ACCEPTING，2026-11-30 18:32:13 +09:00
- 现象：验收线退回：R1：AuditVectorEval / formatAuditVectorJson 按第 0 步 §0.6 补齐以下字段，全部由 Lean 同源函数现场计算，作用域出口用例另导出 exitPlan，重新 sync 后与 Lean 源同批提交：graph（GcObj 的 id/rc/gcEdges；盒的 owner{kind,id}/gcEdges；非 free 句柄的 state/owner/gcEdges；带 rooted 的影子根与栈复合根）、auditorVariant（full/omit_shadow_root/omit_composite_root/omit_deferred_handles/omit_all_handles/omit_box_penetration/overmark{extraMarked}）、逐对象 objects[{id,marked,rc,internalInDeg,balanced}]。；R2：补回 next/03 §13.3 跨界环 gc0 持 Live h0 且 h0→gc0，以及对应的 Deferred 变体，full 下应全标记；补回 omit_all_handles、整环多标掩盖泄漏（OVERMARK 类）、复合根重边、Deferred 经盒可达四类用例。删掉或合并的用例在任务日志逐条写明理由。；R3：统一 GcCycleAudit.lean 卷首注释第 6 条、classifyVerdict、formal/README.md、JSON verdictRules 的标签名与判定顺序；与第 0 步确认项 4 不同之处（新增 allMarkedReachable 输入、改名）在任务日志说明。；R4：按实际用例号重写任务日志 §1.1 确认项 4 一行和 §1.3 的 S2.6 C.4 对照表，交接单完成情况汇总同步更新。；R5：给 9 个手填 rcField 的向量私有状态补 ReachableState 证明，或至少在 gcCycleProbes 里加可判定的 RcConserved/EdgesWellFormed 检查覆盖全部 20 个状态。；返工后重跑 node tools/formal_check.ts check --mode lean，在日志里写明实测的向量字节数与用例数。

