# T-20261210-ref-2-ownership-dag-and-cfg：`Ref-2` 拆解 `verify/ownership_checker.ts` 为无环 DAG 并消除 `borrow_cfg/build.ts` 7 个全局变量

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-ref-ownership` 唯一单，与并行批 `B-20261210-std-found-2` 零文件冲突并行开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-ref-2-ownership-dag-and-cfg`）
- **必读：**
  - [`docs/plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.6（`Ref-2` 规格）与附录 A.3-5（防 `K` 指标数字游戏化，以字段读写矩阵收窄为硬验收标准）
  - 同类成功拆层模板参考：[`docs/plan/archive/decl_check_split_design.md`](../plan/archive/decl_check_split_design.md)
  - 全部代码触点：[`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)（5,761 行）、[`compiler/src/verify/borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts)（7 个模块级可变全局变量）、[`compiler/src/state_reset.ts`](../../compiler/src/state_reset.ts)（L48–L54 `resetBorrowCfgState` 登记）、[`docs/tests/patch_census.py`](../../docs/tests/patch_census.py)（`DYNAMIC_DIRS`）
  - 既有上游消费方（保持导出签名兼容，不改语义）：[`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts)、[`compiler/src/verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)、[`compiler/src/verify/flow_summary.ts`](../../compiler/src/verify/flow_summary.ts)
  - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md` 落盘设计卡，须包含：① 用脚本对 `ownership_checker.ts` 现有 `class Checker` 全部 22 个可变字段做的**实测读写矩阵**（拆前 vs 拆后各目标子模块对每个字段的读/写权限，明确哪些单模块临时状态下沉为局部/子模块私有、跨模块 `OwnershipCtx` 显式拆分只读输入 / 账本 / 栈状态，杜绝把 22 个字段原样塞进一个大 `ctx` 凑 `K = 0`）；② 拟新建 `verify/ownership/` 下 6～7 个子模块的**严格无环 DAG 拓扑图**与导出边界（明确为 `FFI-2` `FfiLoan` 与 `P39-2` `yield own` 预留的扩展 Seam）；③ `verify/borrow_cfg/build.ts` 7 个全局变量（`opaquePaths`、`chainRefs`、`enumNames`、`selfAlias`、`typeAliases`、`declIdx`、`narrowSeq`）收敛为显式 `BorrowCfgBuildCtx` 的改造清单（含 `expandSurfaceTypeAlias` / `toCoreType` 调用方核对）；④ 并行零冲突守界确认（**绝不修改 `sema/`、`verify/decl_check/`、`backend/`、`library/`、`runtime/`、`docs/ledger/`**）；⑤ `impact-predict` 代码块（严格四类差异全 **0**），经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无（**纯结构重构，严格 0 行为变化**）。

---

## 要做什么

为 `M0.3.1` 的 `FFI-2`（`FfiLoan` / `ffiLoanRet`）与 `P39-2`（`yield own`）把 5.8K 行的单石所有权检查器拆清层次，并彻底清零 `borrow_cfg/build.ts` 的 7 个模块级全局变量（**严格 0 行为变化**）：

1. **按职责将 `compiler/src/verify/ownership_checker.ts` 拆分为拟新建 `verify/ownership/` 下的无环 DAG**：
   - 目标模块边界（以第 0 步实测读写矩阵与 DAG 证明为准，推荐 6～7 个子模块 + 薄入口 `ownership_checker.ts`）：
     - `context.ts`（显式 `OwnershipCtx`、存储分类 `classify`、`Binding` 帧栈操作与公共数据结构）；
     - `origin.ts`（`Origin` 溯源、`erasedOrigin`、`E0207` 视图逃逸与 `checkRetView` —— **预留 `FFI-2` `FfiLoan` / `ffiLoanRet` Seam**）；
     - `freeze.ts`（视图冻结锁 `frozenPlace`/`E0202`、同根写入冲突、预约冲突 `reserveConflict`）；
     - `move.ts`（`ownPlace`、`E0201`/`E0211`/`E0214`、绑定/赋值状态迁移 —— **预留 `P39-2` `yield own` Seam**）；
     - `call.ts`（`callApply`、`applyCallAbsorb`、`checkArg`、`checkCall`、`checkCallModes`）；
     - `flow.ts`（`checkFn`、`checkBranch`、`checkLoop`、`checkExpr` 控制流主干）；
     - `ownership_checker.ts` 瘦身为薄编排入口与稳定对外重导出（保持 `checkOwnership`、`OwnershipReport`、`SemaCode`、`DropStep`、`DropFact`、`FnDropFacts`、`FlowImpl` 既有导出签名不变，使 `sema/check.ts`、`effect_inferencer.ts`、`flow_summary.ts` 零破坏）。
   - **反数字游戏铁律**：严禁仅仅把 22 个 `private` 字段机械搬进单一可变大对象；按第 0 步读写矩阵将仅单模块使用的字段下沉、对跨模块字段明确区分只读输入 / 账本 / 栈状态，不留死转发壳，**`verify/ownership/` 与 `ownership_checker.ts` 之间 0 值循环**。
2. **消除 `compiler/src/verify/borrow_cfg/build.ts` 全部 7 个模块级全局变量**：
   - 将 `opaquePaths`、`chainRefs`、`enumNames`、`selfAlias`、`typeAliases`、`declIdx`、`narrowSeq` 收敛为显式传参的 `BorrowCfgBuildCtx`；
   - 删除 `resetBorrowCfgState` 并从 [`compiler/src/state_reset.ts`](../../compiler/src/state_reset.ts) `STATE_REGISTRY` 移除对应项（使 `E37` 状态守卫自动核验 `borrow_cfg/build.ts` 0 模块级可变状态、复位表净减 7 个全局变量）。
3. **监控脚本与架构图纸同步**：
   - 在 [`docs/tests/patch_census.py`](../../docs/tests/patch_census.py) `DYNAMIC_DIRS` 新增 `"verify/ownership"`，使补丁普查自动覆盖拆出的全部子文件；
   - 同步刷新 [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) 中 `verify/ownership/` 目录布局与 `borrow_cfg/build.ts` 全局状态描述（可顺带补齐 §3 速查表 `W0302_NONCANONICAL_SHARED` 漏写的一行说明）。

---

## 不做什么

- **纯结构重构硬红线**：严禁顺手修复任何借用/移动/诊断缺陷、严禁改动任何诊断文案或错误码、严禁新增 `FFI-2` 或 `P39-2` 的业务功能；
- **并行零冲突红线**：**绝不触碰 `compiler/src/sema/`、`compiler/src/verify/decl_check/`、`compiler/src/backend/`、`compiler/runtime/`、`library/`、`runtime/`、`docs/ledger/`**（由并行批 `B-20261210-std-found-2` 独占）；
- 不修改 `verify/borrow_cfg/ir.ts` 或 `verify/borrow_cfg/types.ts` 的语义结构（仅在 `build.ts` 内部消除全局状态）。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261210-ref-2-ownership-dag-and-cfg.md` 并通过 `STEP0_REVIEW`（含拆前/拆后字段读写矩阵对比与 DAG 拓扑证明）；
2. **零行为变化硬证**：`impact_scan` 四类差异全 **`0`**；`spec_corpus --cross-check`（`E16x`，5 遍同进程连续跑）差异 **`0`**；
3. **无环与清零硬证**：TS AST 导入图检测确认 `verify/ownership/` + `ownership_checker.ts` **0 值循环**（全仓 TS 值循环维持 2 处不增）；`E37`（`state_scan` / `state_guard`）通过且 `state_reset.ts` 净减 `borrow_cfg/build.ts` 全部 7 个全局变量；`patch_census.py` 已扫描全部 `verify/ownership/*.ts` 且不出现异常指标膨胀；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过；
5. 新种子 `fuzz`：从 `docs/orchestrator/batches/B-20261210-ref-ownership/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. 撤回变异自证（`/tmp` 副本，至少 3 刀）：① 在 `verify/ownership/origin.ts` 破坏一项 `E0207` 检查 → `E16` 精准变红；② 在 `verify/ownership/move.ts` 破坏一项 `E0201`/`E0211` 检查 → `E16` 精准变红；③ 在 `verify/borrow_cfg/build.ts` 临时重新引入一个未登记模块级 `let` → `E37` 守卫立刻变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。
