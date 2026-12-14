# T-20261125-assoc-proj-category · 决策单 Q1：规范裁定 · 完成 T-20261125-assoc-proj-category 第 0 步设计卡、正交与 5 维模块实测及 4627

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261125-s2-wave1b
- 任务：T-20261125-assoc-proj-category · 完成 T-20261125-assoc-proj-category 第 0 步设计卡、正交与 5 维模块实测及 4627
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261125-assoc-proj-category @ 0bc2ba67

## 2. 完整背景与具体现象

任务 T-20261125-assoc-proj-category 已完成第 0 步全量触点清查、设计卡、42+5 组正交与 5 维模块实测以及隔离原型全仓影响面预扫（4627 文件）。发停原因有三项需项目负责人一次性拍板：（1）交接单 §“用户已定”第 35 行注明“抽象关联类型投影与裸类型形参同口径”开跑前待用户确认且第 78 行要求未确认时发 NEED_HUMAN，但交接单尚未补记确认；（2）统一单级与多级投影（T.It.Item）的约束解析后，既有语料 compiler/tests/spec_corpus/E0203/E0203-N43.jn（trait Inner { type Item: NonView } + trait Outer { type It: Inner }）由报 E0203 变为 0 错，与交接单第 65 行“D247/D248 语料 E0203-N30～N44 结论不变”直接冲突；（3）既有复现探针 docs/design/archive/v0.2-acceptance-probes/2026-11-25_wave1b_repro/d254.jn 在消除 E0348 后暴露真实健全性错误 E0207_LOCAL_VIEW_RETURN_ESCAPE（因其 Iter.Item 无 NonView 约束而 it 为局部绑定，返回 it.next() 在具体实现绑定 str 借用 self 字段时会产生悬垂视图），与 README 预期的“零错误通过”不一致。此外，将 ownership_checker.classify 统一委托给带作用域的 borrow_cfg/types.ts#storageClass 后，会一并堵住裸形参复合包装 Bx<T>/T? 隐式复制触发 jrt READ_MOVED 的同源漏洞且全仓 0 误伤，请一并确认纳入本单。

## 3. 实测证据与影响面

规范条款：next/01 §1.1、§1.2、§2.2、§4.1 K1、§4.3，core/02 §1、§3.3、§3.4，core/03 §1.1–§1.3、§3.3、§3.3a。隔离原型（基于 git archive HEAD 导出副本，工作树零改动）实测：tsc 0 错，bound_entry_guard 44 文件 0 绕过，state_guard 15/15 一致，patch_census 全部 7 列 +0（S=51/F=21/T=6/R=282/W=104/K=36/G=9），predicates 21/21 与 flow_summary T1–T58 全过；全仓 impact_scan 4627 文件中 4622 个完全相同，仅 5 个文件变化：新增拒绝 1（d256.jn：0→1，+E0201_USE_AFTER_OWN）、新增接受 2（d255.jn：1→0，-E0203_VIEW_STRUCT_ESCAPE；E0203-N43.jn：1→0，-E0203_VIEW_STRUCT_ESCAPE）、其他诊断变化 2（d254.jn：1→1，-E0348_TYPE_NOT_PROVABLE/+E0207_LOCAL_VIEW_RETURN_ESCAPE；E0345-N320.jn：1→2，未归一歧义具体投影 OwnedBuf.Item 失败关闭按 unique 归类新增 E0211_IMPLICIT_MOVE_FORBIDDEN，原有 E0345 保留）。正交验证：d254.jn 补写 type Item: NonView 或将 it 改为形参时均 0 错通过且 jrt 实跑 main pass；42+5 组正交探针及 5 维模块形态（本地、成员导入、模块限定、跨包同名、配对 .jni/.jn）全部符合规范。涉及主要符号：verify/bound_alias.ts#resolveAssocProjBounds、verify/predicates.ts#abstractParamBounds、verify/decl_check/bounds.ts#satisfiesTrait/abstractBoundsOf、verify/borrow_cfg/types.ts#storageClass/resolveCoreAssocBounds/abstractNameMayBeView/resolveBoundMethodSig、verify/ownership_checker.ts#classify/ownMoves。

## 4. 备选方案详细对比

- **（推荐）确认四项口径并直进实施：统一单级/多级投影、更新 E0203-N43.jn、确认 d254.jn 报 E0207 健全、保留 Bx<T>/T? 同源修复**（选项 A）：优点：全编译器保持唯一入口与单级/多级严格同口径，无任何特判补丁；E0203-N43.jn 改为无 NonView 的多级失败关闭反例并另补有 NonView 正例，d254.jn 守住视图逃逸健全性底线并补 NonView/形参正例，同时 0 回归关闭 Bx<T>/T? 漏洞；第 0 步日志已提交，拍板后无需重跑第 0 步直接进入 IMPLEMENTING。代价：需修改 1 条既有语料 E0203-N43.jn 并更新 d254 的正向验收口径。
- **确认抽象投影同口径与 d254 报 E0207，但仅对 borrow_cfg 视图判定的多级投影保留单级豁免以保持 E0203-N43.jn 不变**（选项 B）：优点：不改动任何 D247/D248 既有语料文件（E0203-N43.jn 保持 E0203）。代价：borrow_cfg 的 isView 与 predicates/storageClass/call_sig 在多级投影上出现口径分裂（同一 T.It.Item 在 decl_check 视为 NonView、在 borrow_cfg 仍判可能视图），需要保留一处显式特判分支。
- **暂挂本单，先单独修订规范或交接单后再启动实施**（选项 C）：优点：可先将正式规范条款与交接单逐字修订完毕再放行实施。代价：暂停当前批次波次推进。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-assoc-proj-category_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261125-s2-wave1b/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261125-assoc-proj-category --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按建议
- 拍板人：human，2026-11-25 18:30:39 +09:00
