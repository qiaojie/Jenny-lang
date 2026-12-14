# T-20261202-slice-c-solver-design · 决策单 Q1：规范裁定 · 切片 C 设计卡的现状盘点经抽查准确（35 处行号；patch_census、矩阵、spec_corpus、D139 的

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261202-slice-c-solver-design
- 任务：T-20261202-slice-c-solver-design · 切片 C 设计卡的现状盘点经抽查准确（35 处行号；patch_census、矩阵、spec_corpus、D139 的
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261202-slice-c-solver-design @ e3a8e49b

## 2. 完整背景与具体现象

切片 C 的定位是“不改语言语义”的检查器内部重构，交接单规定：发现现行实现与规范不一致、必须在保持现行和按规范改正之间二选一时，要停下来问用户。设计卡写“待用户裁定项：无”，并声称重构后诊断零差异。验收时按卡中 §3.1.3 的合一表手推了 20 个 G-41 程序和 7 个 SH 矩阵格，发现两处需要用户定方向的分歧，另有一处卡写错（这一处可以直接修卡，不需要裁定）。

## 3. 实测证据与影响面

1) 现行实现自身不一致（报 E0313 还是 E0345）：`(if c { (x, 1) } else { (2.5, 3) }).p1`（x: i64）在 HEAD b0381a12 报 1 条 E0345（`(i64, i64)` 与 `(f64, i64)` 没有公共类型）；把臂 0 换成已定型的 `t: (i64, i64)`，即矩阵格 SH/if/noexp/mix_cont_bad_f，HEAD 报 E0313。卡的规则（Fixed(i64) ⊔ ?float 报 E0313）对两者都报 E0313，会改变前者的报错码。探针 docs/design/archive/v0.2-acceptance-probes/2026-12-02_slice_c_solver_design_acceptance_probes/s03_tuple_lit_float_join.jn。2) 现行实现与规范不一致（D347）：`id(null) == null`、`id(null) == 5`、`id(null) == o` 在 HEAD 和 merge-base 699aaf6a 上都零诊断接受，jrt 实跑也通过；但 next/01 §3.5（D122）规定 null 不参与类型实参推断，core/01 §1.1 也写明 `eqq(null, null)` 无法推出形参要报 E0345。卡中 FC-5 按规范实现后会改为拒绝，接受集合因此变化。探针 d347_generic_null_cmp.jn（期望 4 条 E0345，实得 1 条）。3) 卡错（可直接修，不需裁定）：`(if c { null } else { 1 }) == 1` 卡写 E0312，HEAD 报 E0345 ×1，符合 core/01 §1.1；`(if c { null } else { null }) == 1` HEAD 报 E0345 ×2。其余抽查：35 处行号、patch_census、E27/E28/E29、SH 88 格、spec_corpus 2795 条、D139 544 项全部与卡一致。

## 4. 备选方案详细对比

- **现在裁定：两处都按规范和一致性改正（壳内元组统一报 E0313；比较位泛型 null 实参报 E0345，D347 随切片 C 关闭），写进 C-2/C-3 的预期差异白名单；退回实施线修卡（修合一表 ?null 行、补条数口径、noteCall 计数改为 21、如实说明 slots 计数、A.5 补 D348），修完再复核**（选项 A）：推荐。优点：方向一次定下，修卡后可直接复核收尾；两处改正都只是“更严”或“报错码统一”，不会放过非法程序。缺点：切片 C 的定位从“零语义差异”变成“零语义差异 + 两处列明的改正”，用户要接受范围上这一点扩大。
- **现在裁定：两处都保持现行行为（s03 维持 E0345；id(null) == null 维持接受，D347 另起小单按规范修），退回实施线修卡，要求求解器专门复现现行行为**（选项 B）：优点：严守“零语义差异”的原始定位。缺点：求解器要为保持现行而写特判，与切片 C 消除补丁的目标相反（铁律 5、patch_census 都会受影响）；D347 的误收会继续存在，直到另起的小单修好。
- **暂不裁定：先退回实施线修卡，把这两处分歧连同建议方案正式写进卡的“待用户裁定项”，复核后再统一呈报**（选项 C）：优点：裁定材料由卡统一整理，更完整。缺点：多一轮往返，复核后还要再找用户拍板一次。
- **按现状放行设计卡，分歧留到 C-2/C-3 实施单第 0 步再处理**（选项 D）：不推荐。卡的语义保持论证有已知错误，实施单照它实现会改变诊断，返工风险会推迟到代码阶段才暴露。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261202-slice-c-solver-design/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261202-slice-c-solver-design --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：两处都按规范和一致性改正
- 拍板人：human，2026-12-02 17:31:31 +09:00
