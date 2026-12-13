# T-20261212-fvm-1-frontend-attrs-guards-d466 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：规范裁定

- 发现于：STEP0_IMPL，2026-12-13 12:10:05 +09:00
- 现象：完成 FVM-1 第 0 步全仓触点扫描与设计卡并提交任务日志（473ab8eb8），因全仓实扫检出 D466 块结尾 ：本单需同步闭环已拍板选 A 的 D466（R14 §1.4 正文要求同一行书写多条语句时须使用 ; 分隔，但附录 A Block 产生式不含分隔记号、rd_parser.ts#parseBlock 宽松放行同行无 ; 语句如 x17）。第 

## P2：验收返工

- 发现于：ACCEPTING，2026-12-13 14:12:09 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：R1（E0801 漏报）：verify/spec_purity.ts 的方法调用解析落空时静默放行。跨模块/跨包用户类型的 mut self 方法（探针 e01/e02 的 c.tick()）、带 trait 约束的类型形参方法（d14）、dyn trait 方法（d18）都零诊断。改为使用 decl_check 已解析的被调声明或接收者模式，不再平行查表；做不到时，对查不到声明的用户/trait/dyn 方法以及 IdentExpr 分支末尾一律失败关闭报 E0801。补三类 E0801-N 语料（含 Tapestry 依赖包）和只读同形 E0801-P，并做撤回变异。；R2（解析器比 EBNF 宽）：parseLoopClauses 接受 decreases 在 invariant 之前（b06），parseFnDecl 接受 decreases 在 requires/ensures 之前（b07）。按附录 A（{InvariantClause}[DecreasesClause]；{ContractClause}[DecreasesClause]）收紧为报 E0105，补 2 条 E0105-N。若认为规范应改为不限顺序，须先提请用户裁定。；R3（文档）：R01 §2.3（01_declarations_expressions_and_control_flow.md 第 87 行）条件位构造抑制的规约子句列表补上 decreases，与 R14 §1.4.1 第 2 条一致。

## P3：返工上限

- 发现于：ACCEPTING，2026-12-13 15:21:20 +09:00
- 现象：FVM-1 返工复核：首轮三项返工（方法调用纯度改为读检查器的单源结果并失败关闭、子句顺序按文法收紧、R01 同步）均复：FVM-1 给循环 invariant/decreases 和函数 decreases 新增了纯度检查 E0801（R05 §2.2、R15：规约表达式不得调用含 mut/own 形参或非空 EffectSummary 的函数，不得间接调用

## P4：主控 fuzz 基线分流

- 发现于：ACCEPTING，2026-12-13 15:53:27 +09:00
- 现象：种子 741214003 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验收线查台账登记：type_defect_1（E0106/E0106-P32）

## P5：额度上限

- 发现于：ACCEPTING，2026-12-13 15:57:43 +09:00
- 现象：claude 撞上额度上限（You've hit your 5-hour limit · resets 5pm (Asia/Tokyo)），自动等待至 2026-12-13 17:05:00 +09:00（第 1 次）

