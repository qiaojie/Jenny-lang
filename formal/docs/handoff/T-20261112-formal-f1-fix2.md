# T-20261112-formal-f1-fix2：补强 `F1` 三条不承载内容的定理（组合矩阵、擦除点 `DropEff`、出口 `DropEff`）

- **来自 / 交给：** claude-acceptance → antigravity（实施方由用户调度，可改派）
- **分支和起点：** `formal`，本文档所在提交
- **必读：**
  1. [`formal/docs/tests/2026-11-12_f0_f3_independent_review.md`](../tests/2026-11-12_f0_f3_independent_review.md) §3 的 Major-3 与 m5
  2. [`formal/docs/plan/layered_restructure_requirements.md`](../plan/layered_restructure_requirements.md) §3（定理的形状）
  3. [`docs/design/specs/next/00_syntax_and_control_flow.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) §1.7.1
  4. [`docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md`](../../../docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md) §3.4 与附录 F（`P20-R1`、`R6`、`R11`）
- **结构设计卡：** 不适用（第 2、3 项的定理陈述先写进任务日志开头，再动手）

## 要做什么

只改 [`formal/JennyCore/Predicates.lean`](../../JennyCore/Predicates.lean)，探针数变了再同步 `Main.lean` 与 `formal/README.md`。

1. **组合矩阵的完备性。** 现在的 `alias_subst_commutes_combination_check` 只是 `congrArg`。保留它（可改名为交换律），另外证明矩阵本身的性质：
   - 写一个与 `checkNF` 独立的规约谓词 `Forbidden : STy → Prop`，按 `next/00` §1.7.1 和 `P20-R1` / `R6` / `R11` 逐条列出禁止形态（`handle T?`、`borrow? T`、引用构造器直接嵌套等），每条注明出处；
   - 证明 `checkNF phase t = none → ¬ ∃ 子项 s, Forbidden s`（对无别名、无参数的 `t`），再用交换律推到“别名展开加泛型代入之后仍然拦截”；
   - 诊断码精确性：每类禁止形态得到的是规范写的那个码。
2. **擦除点 `DropEff`。** 现在 `runtimeDrop` 就定义为 `constructDrop`。改成：定义带具体载荷类型的运行期值（擦除载体里记着真实的 `T` 或 `Env`），析构时跑真实载荷的钩子；定理是“构造点收费 ∪ 持有者的 `dropEff` ⊇ 这个值析构时实际跑的效果”。给一个配对反例：构造点不收费时，上界被突破。
3. **出口 `DropEff`。** 现在“运行期”是静态函数加掩码，六种出口映射到同一个掩码。改成：定义一个小的值级析构语义（值按类型递归析构，已移走的部分跳过），六种出口各自说明哪些值被析构；定理是每种出口实际跑的效果 ⊆ 该作用域静态计入的 `DropEff`。故障展开那一条：如果只是“不记账”的约定，就写成文档里的边界，不要写成 `[] = []` 的定理。
4. **`T ! E`。** 给 `STy` 加结果类型，六谓词和组合矩阵对它的行按 `predicates.ts` 的 `TypeResult` 分支。已有归纳证明要补这一支。
5. **与 `predicates.ts` 的对账表。** 在任务日志里列出 `STy` 每个构造器 × 八个谓词的值，旁边写 `compiler/src/verify/predicates.ts` 对应分支的答案和行号，标出不一致的格。只读对账，不改 `predicates.ts`；不一致的格登记给用户。

## 不做什么

- 不改 `HandleBorrow.lean`、`ArenaBrand.lean`、`F0` 四个文件。`ArenaBrand.lean` 因第 4 项编译不过时，只做让它通过的最小改动并在日志里写明。
- 不改 `compiler/`、顶层 `docs/`、仓库 `MEMORY.md`。
- 不引入 `sorry`、`admit`、自定义 `axiom`、`unsafe`、`native_decide`。
- 规范没写的组合不臆造答案，记为待裁定（沿用 `stage4Raw` 的做法）。

## 完成标准

1. `cd formal && lake build` 退出码 0，无 warning；`lake exe jenny_proto` 退出码 0。
2. 第 1～3 项的新定理 `#print axioms` 只有三条标准公理。
3. 撤回变异（导出副本上）：从 `checkNF` 里删掉任一条禁止规则，第 1 项的完备性定理编译失败；把构造点收费改成空，第 2 项的定理编译失败。日志记失败的定理名。
4. 任务日志里有第 5 项的对账表。
5. `git diff --name-only` 只出现 `formal/` 下的路径。

## 完成后

1. 建任务日志 `formal/docs/log/tasks/T-20261112-formal-f1-fix2.md`，在本文档末尾写“完成情况汇总”，状态只写 `🔎 自检通过，待独立验收`，更新 [`README.md`](./README.md) 状态列。
2. 实现用 `[grok-impl] feat(formal): ...`，日志与汇总用 `[grok-impl] docs(tasks): ...`，结尾带 `Agent:`、`Task: T-20261112-formal-f1-fix2`，不推送。
3. 告诉用户结果，交给 `claude-acceptance`。

---

## 完成情况汇总

- **当前状态：** 🔎 自检通过，待独立验收
- **实施 Agent：** `antigravity`（按 [`README.md`](./README.md) 2026-11-12 用户返工改派）
- **实现提交：** `f20c9ccf`（`[antigravity] feat(formal): F1 二次补强——独立 Forbidden 组合矩阵完备性与精确码、擦除载体及六受控出口值级 DropEff、T ! E`）
- **任务日志（含完整 `41 × 8` `predicates.ts` 对账表与差异清单）：** [`formal/docs/log/tasks/T-20261112-formal-f1-fix2.md`](../log/tasks/T-20261112-formal-f1-fix2.md)
- **逐项完成摘要：**
  1. **组合矩阵完备性与诊断码精确性：** 保留 `alias_subst_commutes_combination_check`；新增零调用 `checkNF`/`optOuter`/`cell` 的独立规约谓词 `Subterm`、`ForbiddenAt`（逐条标注 `next/00` §1.7/§1.7.1、`next/02` §5.1、`next/04` §4.1–§4.2/§6.2/§8.2、`P20-R1`/`R2`/`R6`/`R11` 出处）与 `Forbidden`，补齐 `opt .dyn => E0302` 与 `.alias1` 递归检查，完成 `checkNF_complete_no_forbidden`、`checkNF_nf_complete`、`check_subst_unfold_complete`、`checkNF_diag_exact`、`checkNF_some_has_forbidden` 与 `checkNF_eq_none_iff_no_forbidden`。
  2. **擦除点 `DropEff`：** 引入携带真实具体类型与载荷/环境值的值级语义 `DVal` / `ValTyped` / `execValDrop` / `execCarrierDestroy`（不读取静态 `dropEff`），完成 `erased_construct_dropEff_sound` 与未收费反例 `erased_construct_uncharged_unsound`。
  3. **出口 `DropEff`：** 定义六类行为各异的受控出口 `CtrlExit` / `execCtrlExit`（块尾 LIFO、`return` 移走返回槽后 LIFO、`?` `ok`/`some` 续行与 `err`/`none` 早退 LIFO、`raise` 移走错误槽后 LIFO、覆写单槽、显式 `drop` 单槽），完成 `val_dropEff_sound`、`ctrl_exit_dropEff_sound`、`explicitDrop_then_blockEnd_sound` 与 `dropEff_monotone_sound`；移除空洞 `fault_unwind_not_in_account` / `guard_return_not_recounted` 并转为显式模型边界文档。
  4. **`T ! E`（`STy.result`）：** 补齐 `STy.result (ok err : STy)` 在八谓词、组合矩阵、`dropEff`、代换/展开与全部归纳证明中的分支；`ArenaBrand.lean` 仅做 `arenaStorableP07` 与 `arenaStorableP07_implies_trivialCopy` 的 `+11` 行最小编译适配。
  5. **`predicates.ts` 全表对账：** 已在任务日志 §5 产出 `41 × 8` 完整对账表与 `D-1`～`D-7` 差异登记表（只读对账，未改 `compiler/`）。
- **门禁与撤回变异实测：**
  - 提交态与独立导出副本干净构建：`cd formal && lake build` 退出码 `0`（23 jobs，无 warning）；`lake exe jenny_proto` 退出码 `0`（`F0 17/17 AND F1 71/71 F2 29/29 F3 74/74 PROBES PASSED`）。
  - 公理审计：`Predicates` 全部 43 条公开 `theorem` 仅依赖标准公理 `{propext, Classical.choice, Quot.sound}`（其中第 2、3 项新定理仅依赖 `[propext]`），0 `sorryAx` / `ofReduceBool`。
  - 导出副本撤回变异：删去 `optOuter` 或 `cell` 禁止规则均使 `checkNF_complete_no_forbidden` 与 `checkNF_diag_exact` 编译失败；把 `constructDrop` 改成空列表使 `erased_construct_dropEff_sound` 编译失败。
