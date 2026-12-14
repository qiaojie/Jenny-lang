# 任务日志：`T-20261202-p37-builtin-foundation-proposal`（推进 `P-36` 裁定清单与起草 `P-37` 内建底座补缺提案）

- **日期**：2026-12-02
- **Agent**：`agy-code`
- **基线**：`develop` @ `cfec213f`

## 1. 交付物

1. **新起草提案 [`P-37`（`v1`）](../../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)**：
   - 完整覆盖 [`builtin_gaps.md`](../../ledger/builtin_gaps.md) `BG1`～`BG6` 全部标准库 Phase 1 前置缺口，并同批纳入 `D170` 及实测新检出的 `D335`、`D336`；
   - 按 `spec_change_sop.md` §3 第 1 步写齐动机与基线实测、A/B/C 取舍、精确 `.jni` 声明与 L0 形式化规则、正反例对照表、触点清单、`Builtin-Prep-1/2/3` 正交三切片拆分、回测反查与 `P37-Q1`～`Q6` 决策项。
2. **归档 10 份基线实测探针**：[`docs/design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/`](../../design/archive/v0.2-acceptance-probes/2026-12-02_p37_builtin_probes/README.md)（`p1a`、`p1d`、`p1e`、`p1g`、`p1h`、`p1i`、`p1k`、`p2`、`p3`、`p4`）。
3. **台账与计划同步**：
   - 经 `ledger_seq.ts alloc D 2 --remote github` 原子领号登记 [`compiler.md`](../../ledger/compiler.md) **`D335`**（🔴 Major，可变切片绑定元素写入/`mut` 出借漏检 `Origin` 源根元素级冻结致 `[STALE_REF]` 悬垂）与 **`D336`**（🟡 Minor，`[N]T` 切片脱钩 `Cell` 致原地写回丢失），同步追加 `D170` 与 [`builtin_gaps.md`](../../ledger/builtin_gaps.md) `BG1`～`BG6` 轨迹；
   - 登记 [`proposal/README.md`](../../design/specs/proposal/README.md)（提案总数 36 → 37，更新 §1 与 §4.1），对齐 [`2026-11-28_phase1_std_construction_plan.md`](../../plan/archive/2026-11-28_phase1_std_construction_plan.md) 与 [`todo.md`](../../plan/todo.md)（修正 `s[i..j]` 非码点边界故障口径为现行 `core/01 §3` 既定的 `INDEX_OUT_OF_BOUNDS`）。

## 2. 自检实测

- **提案围栏语法解析核验**：
  - `node compiler/src/jenny.ts parse docs/design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md`：2 段共 38 项声明，**0 诊断通过**；
  - `parseTokens(..., { allowBuiltinAttr: true })` 核验 `P-37` 全部 6 段 `jenny_decl`（16 个顶层块）：**0 条 `E0105` 语法错误**（仅报提案 §3.2.1 / §3.6.1 明确拟扩充的 2 项 `ret_view = "static" | "none"` 封闭 Schema 预期提示）。
- **台账追加只读守卫与相对链接校验**：见下方收尾核验。
