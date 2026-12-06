# 复核报告（返工第 3 轮 / 用户 Q3 裁定后收尾）：T-20261202-slice-c-solver-design

- **验收方：** `claude-acceptance`（独立验收）
- **复核对象：** `orch/T-20261202-slice-c-solver-design` @ `8e5c44ad`。相对上轮复核提交 `0c1487f7`，只多了编排同步和用户决策 `Q3` 的记录（`545f9ca8`、`8e5c44ad`）。设计卡、编译器、规范都没有改动（`git diff --quiet 0c1487f7 HEAD -- docs/plan compiler library docs/design` 为真）。
- **前序报告：** [首轮](./2026-12-02_slice_c_solver_design_acceptance.md)、[第 1 轮复核](./2026-12-02_slice_c_solver_design_acceptance_rework.md)、[第 2 轮复核](./2026-12-02_slice_c_solver_design_acceptance_rework2.md)
- **用户决策：** [`Q1`](../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q1.md)、[`Q2`](../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q2.md)、[`Q3`](../orchestrator/batches/B-20261202-slice-c-solver-design/decisions/T-20261202-slice-c-solver-design_Q3.md)（选 A：本单收尾，批准 `D349` 按规范改正）
- **结论：** **已验收**（`PASS_WITH_NOTES`）。设计卡 [`slice_c_inference_engine_design.md`](../plan/archive/slice_c_inference_engine_design.md) v3 按用户 `Q3` 选 A 收尾，`Q3` 的三条补充要求已写进交接单“复核结论”。

## 1. 本轮核对

| 项 | 结果 |
| :--- | :--- |
| 主控事实 | 复用前轮：`regress --catalog` 一致；其余门禁因零源码改动未跑。本线也不重跑全量门禁，理由是编译器、规范与前三轮相同 |
| 设计卡相对上轮 | 无改动（v3，即上轮复核对象） |
| `rework2/` 探针复跑（HEAD） | `a3` E0345 ×1、`a8` 零诊断、`d349` 零诊断，与上轮一致 |
| `docs_audit` | 失效链接 0 个（200 个文件） |
| 用户 `Q3` 选 A 的落实方式 | 三条要求都落在后续实施阶段：`D349` 列入 `C-2` 白名单、级联条数交 `solver_diff` 兜底、起草 `C-1` / `C-2` 时同步改卡。本单不再改卡，所以写进交接单补充要求，并在 `D349` 台账轨迹上补记 |

## 2. 设计卡验收结论汇总（三轮累计）

- **现状盘点（A 节）：** 抽查 35 处 `文件:行号` 全部准确。`patch_census`（对 `r15-s4-accepted`）、E27/E28/E29、`SH/` 88 格、`spec_corpus` 2,795 条、`D139` 544 项都与卡一致。
- **求解器设计（B 节）：** `?opt_int` / `?opt_float` 加 `hasNaturalType` 门控的模型，经 `rework/r01`～`r10`、`s01`～`s04`、对抗 `a1`～`a16` 共 30 格实测验证，只有 `a3`（级联条数）和 `D349`（基线误收）两格不一致，两格都已由用户 `Q3` 定了处置。
- **迁移与拆单（C、D 节）：** 方案是离线双树对拍、不在生产代码里双跑；`C-1`～`C-4` 串行；零差异门禁和撤回刀齐全。白名单经 `Q1` / `Q3` 扩为 3 项按规范改正（S-3、`D347`、`D349`），加上崩溃消除。
- **修法性质：** 本单只写文档，不涉及代码修法；`patch_census` 增量为 0。

## 3. 台账处理

- 交接单点名的 `D41`、`D139`、`D308` 要等切片 C 实施单落地才会关闭，本单是设计卡，**不追加“已验收”**。
- `D349`：状态轨迹末尾追加用户 `Q3` 裁定，排期为随 `C-2` 关闭（只追加）。
- `D347`、`D348`：已在前轮补记排期，仍开放，本轮不重复计入。

## 需留意事项（告知）

1. 切片 C 的预期差异白名单按用户 `Q1` / `Q3` 共 3 项按规范改正：S-3 改报 E0313、`D347` 改报 E0345、`D349` 改报 E0313。起草 `C-2` 时须把 `D349` 补进设计卡 §3.5 的封闭清单和 §5.1 的白名单。
2. HEAD 的级联条数细节（含 `a3`：`(if c { null } else { x }) == null` 只报壳级 E0345 ×1）不在设计卡枚举，由 `C-2` 的 `solver_diff` 零差异门禁兜底，实施时逐条对齐 HEAD。
3. 切片 C 实施完成时应关闭的台账为 9 条：`D41`、`D139`、`D308`、`D282`、`D331`、`D327`、`D347`、`D348`、`D349`。
4. 拆单（`C-1`～`C-4`）和实施窗口（方案 1 与 `S2.8` 并行，还是方案 2 排在 `S2.8` 之后）尚待用户确认，确认后再起草实施单。

## 流程摩擦

无。
