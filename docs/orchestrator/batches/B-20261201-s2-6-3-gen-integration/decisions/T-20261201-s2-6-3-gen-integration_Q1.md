# T-20261201-s2-6-3-gen-integration · 决策单 Q1：健全性红线 · S2.6-3 返工复核：缺陷 B（Vec 脱离元素镜像根）和缺陷 C（异常出口弹帧）已根治；缺陷 A 在关联函数 own

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261201-s2-6-3-gen-integration
- 任务：T-20261201-s2-6-3-gen-integration · S2.6-3 返工复核：缺陷 B（Vec 脱离元素镜像根）和缺陷 C（异常出口弹帧）已根治；缺陷 A 在关联函数 own
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261201-s2-6-3-gen-integration @ e994db83

## 2. 完整背景与具体现象

S2.6-3 首轮验收退回了三处缺陷：A 为 own 临时移交后影子根不清零，B 为 Vec 脱离元素漏根，C 为钩子故障时弹帧崩溃，三处都会让被接受的程序在默认 gcAuditMode="normal" 下误判失败。返工提交 2c73eb94 已根治 B 和 C。A 的修法是在 lower/gc_roots.ts 新增 resolveCallArgParamModes（约 150 行），在降级层按被调表达式的语法形状（内建 mem.replace / 函数值类型 / 实例方法 / 静态路径 / 自由函数，外加 fnsByName 裸名兜底）重新解析被调者，找出 own 形参位置，写进计划字段 FnShadowPlan.ownConsumedArgExprs；gen.ts 再据此在进被调前移交、清槽。验收 SOP §5 第 4 条规定：复核轮仍有本单健全性缺陷，或同一根因连续两轮复发（铁律 5），须熔断交用户，不得再打一轮补丁。

## 3. 实测证据与影响面

1) 探针 docs/tests/2026-12-01_s2_6_3_gen_integration_probes/rework/r06_assoc_own_only.jn：impl Sink { fn make(own x: gc Node) … }，main 中 return Sink.make(new gc Node { v: 3 })，jenny check 零诊断。待验树 4395ec69 在默认 normal 和 stress 下都报 [GC_AUDIT_DANGLING_ROOT] [STALE_SLOT_NOT_NULLED] 影子帧 #1(main) 槽位 <temp_arg#0>[0]；merge-base ef362225 基线 pass ret=6。2) 跨模块 rework/pkg2：assoc() 调 Mk.build(new gc gl.Node { v: 2 })，normal 和 stress 都报同一违例，基线 pass；同包里的 gl.eat(new gc …) 与本地同名借用函数 eat 都通过。3) rework/why.ts 实测：r06 的 main 计划 ownConsumedArgExprs 为 0 项，被调者是 FieldExpr Sink.make，declKey 和检查器 ty 都为空。4) r08：关联函数是借用形参、同名自由函数是 own，经裸名兜底被误判为 own，结果碰巧正确。5) 其余部分合格：首轮 20 个探针 × 两档共 40 次通过，2b 的 27 个旧探针两档通过；缺陷 B/C 加强探针 b01～b06、c01、c02、pair3 全部通过；撤回变异 MR1～MR4 都能被 E20/E18 新锁抓到。主控事实块 regress --full 44/44、impact_scan 0、新种子 fuzz 696003002 健全性缺陷 0。6) 范围外既有问题已登记 D331（检查器 TyCoverageError，基线同样崩溃）。

## 4. 备选方案详细对比

- **退回实施线做结构性修复：own 消耗判定改为读取检查器对调用点的解析结果（被调者签名的形参模态），去掉 lower/ 里按语法形状重新解析被调者的 resolveCallArgParamModes 和裸名兜底，并补关联函数、跨模块、同名异源各一格 E20 锁**（选项 A）：优点：判定只有一个权威来源，从根上消除漏判和同名误判，符合铁律 5。缺点：可能要让检查器在调用点多写一项注解（如被调者的形参模态），触及 sema/verify 写注解一侧，工作量和影响面都比局部修大，建议先出一段简短设计说明再实施。
- **退回实施线做局部修复：只在 resolveCallArgParamModes 的静态路径分支补上关联函数（含跨模块导入类型）的形参模态解析，补 r06/r07/pkg2 三格 E20 锁，保留现有结构**（选项 B）：优点：改动小，很快能收尾。缺点：平行解析表还在，裸名兜底的同名误判（r08）也还在，以后其他调用形态（如类型集分派、新内建）还可能漏，属于铁律 5 所说的连环补丁风险。
- **本单按现状收尾：把“关联函数 own 形参接收无名临时报 GC_AUDIT_DANGLING_ROOT”登记新台账，留后续单处理，T18/D330 按已验收收口**（选项 C）：优点：B、C 和 A 的大部分形态已经合格，S2.6 能按时合入。缺点：等于缩小已确认范围（铁律 8）；合入后默认 jenny run 下 T.f(new gc …) 这类被接受程序会以退出码 1 误判失败，审计默认开着时用户会直接看到。
- **暂停本单，等 S2.6 整体方案复盘后再定**（选项 D）：优点：留出时间统一考虑 own 消耗判定该放在哪一层。缺点：S2.6 收尾和后续 S2.7 都会顺延。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261201-s2-6-3-gen-integration/decisions/T-20261201-s2-6-3-gen-integration_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261201-s2-6-3-gen-integration/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261201-s2-6-3-gen-integration --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：结构性修复
- 拍板人：human，2026-12-01 21:16:10 +09:00
