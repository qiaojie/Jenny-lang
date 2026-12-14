# T-20261202-slice-c-solver-design · 决策单 Q3：规范裁定 · 切片 C 设计卡 v3 复核：Q2 三项返工全部落实（14 探针与 HEAD 逐格一致，S-4 已删），但对抗探针发现基

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261202-slice-c-solver-design
- 任务：T-20261202-slice-c-solver-design · 切片 C 设计卡 v3 复核：Q2 三项返工全部落实（14 探针与 HEAD 逐格一致，S-4 已删），但对抗探针发现基
- 当前阶段：ACCEPTING（独立验收与对齐基准）
- 分支与最新提交：orch/T-20261202-slice-c-solver-design @ 545f9ca8

## 2. 完整背景与具体现象

切片 C 设计卡 v3 已完成用户 Q2 要求的三项返工：把 ?null 与数值字面量合流改为无自然型的 ?opt_int / ?opt_float，配合 hasNaturalType 门控；14 个探针手推与 HEAD 逐格一致；删掉 S-4，s04 保持 2 条 E0345。卡中“预期差异封闭清单”只允许 Q1 批准的两项改正（S-3、D347）和崩溃消除，其余任何诊断差异都必须为 0。复核对抗探针发现两件事：一是一个基线既有的健全性缺陷，按卡实现会被修好，但它不在清单内；二是 HEAD 的一处级联条数，卡的规则推不准。?null 合流这块已连续三轮出现边角偏差（铁律 5）。

## 3. 实测证据与影响面

1) D349（新登记）：`val r: i64? = if c { null } else { 1.5 }`、`return (if c { null } else { 1.5 }) ?? 2`（函数返回 i64）、match 臂同形，HEAD b0381a12 与 merge-base 都零诊断；jrt 运行到 1.5 分支时报“illtyped：number 不能定型为 i64”。这违反 core/01 §1.1 第 4 条“浮点字面量出现在整数上下文报 E0313”。对照组 `val r: i64 = if c { 1 } else { 1.5 }`、`o ?? 1.5` 都正确报 E0313。卡中规则 N.1（?opt_float 遇 i64? 对浮点叶子报 E0313）会把它改为拒绝。探针 docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/rework2/d349_null_float_into_nullable_int.jn（期望 3 条 E0313，实得 0）。2) a3：`(if c { null } else { x }) == null` HEAD 只报壳级 E0345 ×1；按卡中规则 N.2 与 Phase 2c，还会再报 1～2 条 E0312。其余对抗格 a1～a16 中 14 格与卡一致；rework/r01～r10 和 s01～s04 全部一致。报告 docs/tests/2026-12-02_slice_c_solver_design_acceptance_rework2.md。

## 4. 备选方案详细对比

- **本单收尾并批准 D349 按规范改正：设计卡 v3 按已验收收尾；D349 作为第 3 项按规范改正，列入 C-2 白名单并随 C-2 关闭；HEAD 级联条数细节（含 a3）不再要求设计卡枚举，由 C-2 的 solver_diff 零差异门禁兜底、实施中逐条对齐 HEAD；这三条写进交接单补充要求，起草 C-1/C-2 时同步更新设计卡**（选项 A）：推荐。优点：结束对同一块规则的反复返工（铁律 5），主体模型已经过 30 格实测验证；健全性缺陷 D349 在重构中顺手修好。缺点：设计卡里留一处已知的条数偏差（a3）和一项白名单增补，要等实施单起草时改卡；切片 C 的改正项从 2 项变成 3 项。
- **再退回一轮修卡：批准 D349 列入 C-2 白名单，并要求补“壳级已报 E0345 则同组 null 不级联”的规则，手推 a3 与 HEAD 一致后再复核**（选项 B）：优点：设计卡在当前已知场景内完全自洽。缺点：第 4 轮反复修同一块规则，HEAD 的级联抑制本来就没有统一规则，下一轮很可能还能挖出新的边角偏差。
- **本单收尾，但 D349 保持现行：不列入切片 C 白名单，另起小单按规范修，切片 C 实施时须保持该误收**（选项 C）：优点：切片 C 的改正范围不再扩大。缺点：求解器要为保留一个健全性缺陷写特判，与重构目标相反；小单修在切片 C 之前还是之后也要协调（与 C-2 撞改 decl_check）。
- **暂停本单**（选项 D）：等 S2.8-0 盘点和实施窗口定了再一并处理；会推迟切片 C 实施单的起草。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q3.md
- plan.md 索引：docs/orchestrator/batches/B-20261202-slice-c-solver-design/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261202-slice-c-solver-design --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：本单收尾并批准 D349 按规范改正
- 拍板人：human，2026-12-02 18:35:21 +09:00
