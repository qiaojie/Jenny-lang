# T-20261210-ref-4b-lower-mega-fns：`Ref-4b` 拆解 `backend/lower/` 4 个巨型闭包函数（单函数 ≤ 500 行，不动 `arena_elide.ts`）

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-ref-c99-lower` 第 2 单，紧接 `T-20261210-ref-3-c99-emit-expr-split` 合入后开跑；与并行批 `B-20261210-std-found-3-5` 零文件冲突）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-ref-4b-lower-mega-fns`）
- **必读：**
  - [`docs/plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.8（`Ref-4b` 规格）、§1.2 铁律 2（严禁平移 `arena_elide.ts`）与附录 A.2-1 / A.3-8（单函数务实目标 **≤ 500 行**）
  - 全部代码触点：
    - [`compiler/src/backend/lower/mono.ts`](../../compiler/src/backend/lower/mono.ts)（2,297 行，`collectMonoProgram`）
    - [`compiler/src/backend/lower/gc_roots.ts`](../../compiler/src/backend/lower/gc_roots.ts)（1,518 行，`lowerModuleRoots`）
    - [`compiler/src/backend/lower/gc_guards.ts`](../../compiler/src/backend/lower/gc_guards.ts)（1,985 行，`analyzeGcGuards`）
    - [`compiler/src/backend/lower/layout.ts`](../../compiler/src/backend/lower/layout.ts)（1,276 行，`lowerInternal`）
    - [`compiler/src/backend/lower/index.ts`](../../compiler/src/backend/lower/index.ts)（保持对外公开导出签名不变）
  - 相关守卫：[`compiler/tools/lower_import_guard.ts`](../../compiler/tools/lower_import_guard.ts)（`E43`）、[`compiler/tests/lower/gc_lower_tests.ts`](../../compiler/tests/lower/gc_lower_tests.ts)（`E44`）、[`compiler/tests/lower/c99_abi_lower_tests.ts`](../../compiler/tests/lower/c99_abi_lower_tests.ts)（`E49`）
  - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)、[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261210-ref-4b-lower-mega-fns.md` 落盘设计卡，须包含：① 用 TS AST 脚本实测 4 个目标文件拆前最大单函数行数与内嵌闭包捕获状态清单；② 按清晰语义阶段拆解的阶段函数表与显式共享上下文结构体设计（务实拆至 **单函数 ≤ 500 行**，避免为凑行数制造无意义传参），并明确为 `P39-1` 第 6 类 `InlineBuf` GC 根（`gc_roots.ts`）、`M0.3.3` 静态消检 Pass 边界（`gc_guards.ts`）与 `FFI-3` `@repr(C)` `union`/位域（`layout.ts`）预留的清晰插槽；③ 零循环依赖与 `E43` 零违规证明；④ `--dump-lower` 与 `E44`/`E49`/`E50` 零输出差异验证方案；⑤ 并行零冲突守界确认（绝不触碰 `backend/js/arena_elide.ts`、`backend/c99/`、`verify/`、`sema/`、`runtime/`、`tools/`、`.agents/`、`library/`、`docs/ledger/`）与 `impact-predict` 代码块（严格四类差异全 **0**），经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无（**纯结构重构，严格 0 行为变化**）。

---

## 要做什么

抢在 `M0.3.1`（`P39-1` 第 6 类 `InlineBuf` GC 根 + `FFI-3` `@repr(C)` 布局）前，按清晰语义阶段拆解共用降级层 `backend/lower/` 的 4 个巨型闭包函数（**严格 0 行为变化**）：

1. **`compiler/src/backend/lower/mono.ts`（`collectMonoProgram` → 多阶段函数，全文件最大单函数 ≤ 500 行）**：
   - 将巨型嵌套闭包按语义阶段拆分为显式上下文（如 `MonoCtx`）驱动的顶层/子模块阶段函数：根入口种子收集（`seedMonoRoots`）、工作表展开（`expandWorklist`）、调用/算符/方法解析（`resolveCallAndOp`）、单态项物化（`materializeMonoItems`）。
2. **`compiler/src/backend/lower/gc_roots.ts`（`lowerModuleRoots` → 多阶段函数，全文件最大单函数 ≤ 500 行）**：
   - 按语义阶段拆出活跃集分析、安全点表收集、复合根宿主分派与影子帧布局（**为 `P39-1` 第 6 类 `InlineBuf` 活前缀根留出清晰分派插槽**）。
3. **`compiler/src/backend/lower/gc_guards.ts`（`analyzeGcGuards` → 多阶段函数，全文件最大单函数 ≤ 500 行）**：
   - 按语义阶段拆出共享路径借用识别、安全点覆盖分析与 `KA`/`KB` 守卫区间合成（**为 `M0.3.3` 静态消检留出明确 Pass 边界**）。
4. **`compiler/src/backend/lower/layout.ts`（`lowerInternal` → 按类型家族独立布局器，全文件最大单函数 ≤ 500 行）**：
   - 按 `struct` / `enum` / `ref_ctor` / `array_tuple` / `nullable_result` 拆出独立布局器函数（**为 `FFI-3` `@repr(C)` `union`/位域/`packed`/`align` 留出清晰扩展位**）；保持 `cConstPtr` 单一入口位置兼容 `E49 T14` 守卫（或同步核验 `T14` 扫描 `backend/lower/` 全绿）。
5. **架构图纸同步**：
   - 同步刷新 [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §2.5 中 `backend/lower/` 的最新地标函数清单，移除 4 处“排在 `Ref-4b` 拆解”的待办警示。

---

## 不做什么

- **严禁平移 `compiler/src/backend/js/arena_elide.ts`**（严格遵守重构计划铁律 2 与附录 A.2-1，守住 `jrt` 独立审计预言机，留待 `M0.3.3` 专项裁定）；
- **纯结构重构硬红线**：严禁借机修改任何单态化、布局、GC 根或守卫分析的行为逻辑，严禁提前实现 `InlineBuf` 根、静态消检或 `@repr(C)` 新特性；
- **并行零冲突红线**：**绝不触碰 `tools/`、`.agents/`、`library/`、`runtime/`、`compiler/src/backend/js/`、`compiler/src/backend/c99/`、`compiler/src/verify/`、`compiler/src/sema/`、`docs/ledger/`**。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261210-ref-4b-lower-mega-fns.md` 并通过 `STEP0_REVIEW`；
2. **函数长度与无环硬证**：TS AST 扫描确认 `mono.ts`、`gc_roots.ts`、`gc_guards.ts`、`layout.ts`（以及若新建的任何 `backend/lower/` 辅助子文件）全部顶层与嵌套函数长度均 **≤ 500 行**；`backend/lower/` **0 值循环**（全仓 `compiler/src/` 值循环维持 **1 处**）；`E43` 导入方向守卫 0 违规；
3. **零输出差异硬证**：对代表性全特性程序与 `benchmarks/seed_10` 全部 `B01`～`B10` 对比拆前/拆后 `--dump-lower` 与 `--emit-c` 产物 **0 差异**；`impact_scan` 四类差异全 **`0`**；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过（含 `E44` `gc_lower_tests`、`E49` `14/14`、`E50` Clang + GCC）；
5. 新种子 `fuzz`：从 `docs/orchestrator/batches/B-20261210-ref-c99-lower/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. 撤回变异自证（`/tmp` 副本，至少 4 刀，每文件 1 刀）：分别在 `mono.ts`、`gc_roots.ts`、`gc_guards.ts`、`layout.ts` 拆出的阶段函数中破坏一处逻辑 → `E44`/`E49`/`E50` 精准变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。
