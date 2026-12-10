# T-20261210-ref-3-c99-emit-expr-split：`Ref-3` 拆薄 `backend/c99/emit_expr.ts` 为 4 模块并打破 C99 三角值循环

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-ref-c99-lower` 第 1 单，与并行批 `B-20261210-std-found-3-5` 零文件冲突并行开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-ref-3-c99-emit-expr-split`）
- **必读：**
  - [`docs/plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.7（`Ref-3` 规格）与 §1.2（纯结构拆分 4 条铁律）
  - 同类刚验收范式参考：[`docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md`](../log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md)
  - 全部代码触点：[`compiler/src/backend/c99/emit_expr.ts`](../../compiler/src/backend/c99/emit_expr.ts)（5,052 行）、[`compiler/src/backend/c99/emit_stmt.ts`](../../compiler/src/backend/c99/emit_stmt.ts)（3,083 行）、[`compiler/src/backend/c99/emit_domains.ts`](../../compiler/src/backend/c99/emit_domains.ts)（967 行）、[`compiler/src/backend/c99/context.ts`](../../compiler/src/backend/c99/context.ts)、[`compiler/src/backend/c99/index.ts`](../../compiler/src/backend/c99/index.ts)（保持对外公开导出签名不变）
  - 相关守卫：[`compiler/tools/lower_import_guard.ts`](../../compiler/tools/lower_import_guard.ts)（`E43`）、[`compiler/tests/lower/c99_abi_lower_tests.ts`](../../compiler/tests/lower/c99_abi_lower_tests.ts)（`E49` `T14` 静态扫描 `backend/c99/*.ts`）
  - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261210-ref-3-c99-emit-expr-split.md` 落盘设计卡，须包含：① 用脚本扫描 `emit_expr.ts`、`emit_stmt.ts`、`emit_domains.ts` 全部函数清单与现有三文件值循环边表（当前实测：`emit_expr -> emit_stmt/emit_domains`、`emit_stmt -> emit_expr/emit_domains`、`emit_domains -> emit_stmt#emitScopeExitDrops`）；② 拆分为 4 个目标文件（`emit_coerce.ts`、`emit_call.ts`、`emit_agg.ts`、`emit_expr.ts`，每文件 **≤ 1,600 行**）的函数归属表，明确 `FFI-4`（`emit_call.ts`）与 `P39-1` / `FFI-3`（`emit_agg.ts`）预留扩展位；③ **打破 `backend/c99/` 全部值循环**的无环 DAG 拓扑证明（抽公共底层辅助模块 `emit_common.ts` 或经 `C99CodegenCtx` 显式注入只读发射回调表，使全仓 `compiler/src/` TS AST 真实值循环从 2 处降至 **1 处**，且不留死转发壳）；④ 零 `--emit-c` 语义差异核验方案（覆盖 `benchmarks/seed_10` 全部 `B01`～`B10` 与核心 C99 套件）；⑤ 并行零冲突守界确认（绝不触碰 `tools/`、`.agents/`、`library/`、`runtime/c99/`、`backend/lower/`、`backend/js/`、`verify/`、`sema/`、`docs/ledger/`）与 `impact-predict` 代码块（严格四类差异全 **0**），经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无（**纯结构重构，严格 0 行为变化**）。

---

## 要做什么

为 `M0.3.1`（`FFI-3`、`FFI-4`、`P39-1`）与 `P-06 v2` 提前把 5,052 行的 `emit_expr.ts` 拆清层次，并彻底打破 C99 后端的 3 文件值循环（**严格 0 行为变化**）：

1. **按职责将 `compiler/src/backend/c99/emit_expr.ts` 拆薄为 4 个模块（单文件均 ≤ 1,600 行）**：
   - 拟新建于 `compiler/src/backend/c99/` 目录下的 3 个子模块 + 瘦身后的 `emit_expr.ts`：
     - `emit_coerce.ts`（`coerceValToExpected`、可空 / `Result` / `dyn` 擦除与向下转型、转换链应用）；
     - `emit_call.ts`（调用分派、方法 / 关联函数 / 闭包 / 算符调用与实参落点编排 —— **为 `FFI-4` 与 `P-06 v2` `fmt.write` 预留独立文件**）；
     - `emit_agg.ts`（`ConstructExpr`、元组 / 数组 / 切片 / 结构体 / 枚举构造与字段 / 下标发射 —— **为 `P39-1` `InlineBuf` 与 `FFI-3` `union`/位域预留独立文件**）；
     - `emit_expr.ts`（瘦身为轻量主分派 + 标量 / 短路 / 控制流表达式）。
   - 不留 `export ... from` 死转发壳（`backend/c99/index.ts` 对外稳定 API 如 `generateC99Program`、`runC99BlueprintTests`、`dumpLowerSummary` 保持签名不变）。
2. **彻底打破 `backend/c99/` 3 文件值循环（`emit_expr <-> emit_stmt <-> emit_domains`）**：
   - 将 `emit_domains.ts` 依赖的底层辅助（如 `emitScopeExitDrops`）下沉至公共低层模块（如拟新建的 `emit_common.ts`）或经 `C99CodegenCtx` 显式注入只读发射回调表，使 TS AST 静态导入图校验确认 **`backend/c99/` 真实运行期值循环数为 `0`**，全仓 `compiler/src/` 真实值循环数由 2 处降至 **1 处（仅语言级 `call_sig <-> synth`）**；
   - 确保所有新增与重构后的 `backend/c99/*.ts` 均继续受 `E43` 导入方向守卫、`E49 T14` `cConstPtr` 守卫与 `patch_census.py`（`DYNAMIC_DIRS` 已动态覆盖 `backend/c99`）全量覆盖。
3. **架构图纸同步**：
   - 同步刷新 [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §2.7 中 `backend/c99/` 文件清单、行数与“0 值循环”现状描述（以及 §5 坑 9 移除已消除的 C99 三角值循环备注）。

---

## 不做什么

- **纯结构重构硬红线**：严禁顺手修复任何 C99 语义或能力缺陷（包括 [`D447`](../ledger/compiler.md#d447) 或 `D443` 等，均另单处理，严禁混入本单！）、严禁改动任何 C99 代码生成语义或错误码；
- **并行零冲突红线**：**绝不触碰 `tools/`、`.agents/`、`library/`、`runtime/c99/`、`compiler/src/backend/lower/`、`compiler/src/backend/js/`、`compiler/src/verify/`、`compiler/src/sema/`、`docs/ledger/`**（`backend/lower/` 留给紧接的 `Ref-4b`；`tools/` 与 `.agents/` 由并行批 `B-20261210-std-found-3-5` 独占）。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261210-ref-3-c99-emit-expr-split.md` 并通过 `STEP0_REVIEW`；
2. **文件体量与无环硬证**：`emit_coerce.ts`、`emit_call.ts`、`emit_agg.ts`、`emit_expr.ts` 每文件均 **≤ 1,600 行**；TS AST 导入图检测确认 `backend/c99/` **0 真实值循环**（全仓 `compiler/src/` 值循环 **1 处**）；
3. **零语义变化硬证**：`benchmarks/seed_10` 全部 `B01`～`B10` 与核心 C99 用例在拆分前/后 `--emit-c` 产物逐文件比对 **0 语义 diff**（若有局部仅行号/辅助顺序变动须逐项实证说明，理想为逐字节 0 diff）；`impact_scan` 四类差异全 **`0`**；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过（含 `E43`、`E48`、`E49` `14/14`、`E50` Clang + GCC）；
5. 新种子 `fuzz`：从 `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. 撤回变异自证（`/tmp` 副本，至少 3 刀）：① 在 `emit_coerce.ts` 破坏一处转换路径 → `E49`/`E50` 精准变红；② 在 `emit_call.ts` 或 `emit_agg.ts` 破坏一处发射路径 → `E49`/`E50` 精准变红；③ 在 `backend/c99/` 临时新增一条反向循环或 `verify/` 导入 → AST 环检测 / `E43` 守卫精准变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。
