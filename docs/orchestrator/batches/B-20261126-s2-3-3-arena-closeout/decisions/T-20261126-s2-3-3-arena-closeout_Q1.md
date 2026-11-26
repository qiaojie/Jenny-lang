# T-20261126-s2-3-3-arena-closeout · 决策单 Q1：规范裁定 · 完成 S2.3-3 第 0 步起点复测、gated 逐点清点、矩阵/fuzz/35 号/反例验证/D261 完整设计卡并

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261126-s2-3-3-arena-closeout
- 任务：T-20261126-s2-3-3-arena-closeout · 完成 S2.3-3 第 0 步起点复测、gated 逐点清点、矩阵/fuzz/35 号/反例验证/D261 完整设计卡并
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261126-s2-3-3-arena-closeout @ 46a24a82

## 2. 完整背景与具体现象

T-20261126-s2-3-3-arena-closeout（S2.3-3 Arena 收口）第 0 步设计卡已完成并提交（8b96255b），单单估算总工时约 115 分钟（在 120 分钟限额内，无须拆单），且无新增平行状态表。按交接单规定，第 0 步设计卡存在 3 项待用户拍板事项需在编码前定夺：① 两项源于 S2.3-2a 验收观察的规范空白已登记为 G-39（p.get_mut()?.m() / h.get_mut()?.m() 临时链式调 mut self）与 G-40（arena / handle 内建可空胖指针写 is null / match null）；② 35 号公理示例 A11-P1 实测因缺显式类型注解报 E0311，是否按历史迁移口径补齐类型注解与运行入口后一同翻为 mode=run。

## 3. 实测证据与影响面

全部数据为 HEAD 032d744e 实测：
1. Q1（G-39）：p.get_mut()?.bump()（arena(mut) Node）与 h.get_mut()?.bump()（handle Node）在 ownership_checker.ts:3911 → placeWriteError(:3383) 均报 E0106_READONLY_PARAM_MUTATION；对照 val g: Node = p.get_mut()?; g.bump()、p.get_mut()?.kind = 2、p.get()?.score() 均 0 诊断，且 jrt（gen.ts:4048）与 core/arena_access.ts:172 已按 method_recv 实现。规范 next/04 §4.2（L358–L366）列出 p.get()?.m(...)、val g = p.get_mut()? 与 p.get_mut()?.x = v，core/02 §3.5（L283/L287）与 next/05 §4.1（L347）仅定义左值 PlaceCall，均未明文规定临时链式 get_mut()?.m(...) 是允许还是 E0106。
2. Q2（G-40）：p is null（arena Node）与 h is null（handle Node）在 decl_check/patterns.ts:149（仅判 TypeNullable）均报 E0345_TYPE_MISMATCH，而 p == null / h == null 0 诊断。规范 core/01 §6 3a（L259）与 next/00 §5.1（L366 R5d）把 null 模式归于可空类型 U?，next/04 §4.1（L312）与 next/05 §1.1–§1.2（L75/L97）定义 arena/handle 为内建可空并允许 == null/!= null（C15 非窄化），但未说明 is null 与 match null 臂应放行还是报 E0345。
3. Q3（35 号 A11-P1）：docs/design/specs/tests/35_k0_axiom_examples.md L831 写 val n = node.get()? 缺 : Node，实测报 E0311（A11-N1/A12-N1/A15-N1 已实测精确命中 E0322/E0327/E0322 可直接翻 run）；同文件 A4-P1 与 A11-N2 曾按 E0311 迁移补全类型注解。
4. 其余起点复测：E0322–E0329 语料 60 条全 run（仅 E0329-P5 1 条 exec: skip）；skip_gate --census 为 gated 35/1（S2.3–S4.1 4 条全来自 ownership_checker.ts:4144 E0221 误标 heap dyn 与泛型形参、S3.4 31 条）；矩阵 E27 1169 / E28 3229 / E29 849（Arena 0 格）；fuzz.ts 30 算子（Arena 0 个）；101 条 Arena 反例干跑命中 30 captured + 5 LEAK（E0327-N1/N2/N3、E0515-N50、A12-N1）；D261 全仓检索 0 条既有语料翻转。

## 4. 备选方案详细对比

- **（推荐）Q1 允许临时链式 get_mut()?.m() 但另开单落地、Q2 维持 is null 限 T?（arena/handle 报 E0345 用 == null）、Q3 迁移 A11-P1 并翻 run，按单单推进**（选项 A）：优点：本单严守约 115 分钟预算不扩范围，Q1 留给独立单连同规范+arena/handle 双侧一起改干净，Q2 保持“内建可空不窄化、统一用 == null”语义清晰，35 号 4 条 Arena 条目全翻 run；缺点：Q1 需另排一小单落地。
- **Q1 允许临时链式 get_mut()?.m() 并直接并入本单修复（含 arena/handle 双侧），Q2 维持 is null 限 T?，Q3 迁移 A11-P1 翻 run**（选项 B）：优点：S2.3 收口同步消除 jrt 与检查器在 get_mut()?.m() 上的差异；缺点：同时动规范、ownership_checker 与 arena/handle 双侧语料，可能接近或超出单次 120 分钟编排限额。
- **Q1 与 Q2 均按现行严格行为收口（维持 E0106 与 E0345，本单补反例并记待回填规范），Q3 暂保持 A11-P1 为 mode=parse，按单单推进**（选项 C）：优点：改动最小、风险最低、零编译器语义变化；缺点：保留 p.get_mut()?.bump() 与 jrt 已有实现不一致的表达力限制，且 35 号仍留 1 条 Arena parse 尾巴。
- **暂停并拆分为两单（单 A：gated 清零+D261+矩阵+35 号；单 B：fuzz+反例运行级验证+准出），同时拍板 Q1/Q2/Q3 口径**（选项 D）：优点：每单工时压缩至 55–65 分钟、充裕容错，便于吸纳 Q1/Q2 改动；缺点：需人工拆交接单并多走一轮验收合并流程。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-s2-3-3-arena-closeout_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261126-s2-3-3-arena-closeout --choice A --note "简短说明"

## 拍板记录

- 选择：B（resume）
- 说明：Q1直接并入本单修复、Q2维持is null限T?、Q3迁移A11-P1翻run
- 拍板人：human，2026-11-26 16:09:37 +09:00
