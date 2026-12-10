# T-20261210-std-found-2a-generics-invariant：`Std-Found-2a` 泛型、结构体不变式与类型集清障 8 项一次性根治（关闭 `D414`～`D418`、`D421`、`D440`～`D442` 并退役 `T21`）

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-std-found-2` 第 1 单，可与并行批 `B-20261210-ref-ownership` 零文件冲突并行开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-std-found-2a-generics-invariant`）
- **必读：**
  - [`docs/plan/2026-12-08_std_foundation_remediation_plan.md`](../plan/2026-12-08_std_foundation_remediation_plan.md) §3.2（`Std-Found-2a` 8 项规格）
  - [`docs/plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §5（`REF-Q2 = B`：`D414`/`T21` 并入本单与 `D421` 共用 `sema/type_subst.ts` 归约器）
  - [`docs/ledger/compiler.md`](../ledger/compiler.md) 条目 [`D414`](../ledger/compiler.md#d414)、[`D415`](../ledger/compiler.md#d415)、[`D416`](../ledger/compiler.md#d416)、[`D417`](../ledger/compiler.md#d417)、[`D418`](../ledger/compiler.md#d418)、[`D421`](../ledger/compiler.md#d421)、[`D440`](../ledger/compiler.md#d440)、[`D441`](../ledger/compiler.md#d441)、[`D442`](../ledger/compiler.md#d442) 及临时措施 `T21`
  - 核心触点：[`compiler/src/sema/type_subst.ts`](../../compiler/src/sema/type_subst.ts)（`buildAssocTypeIndex` / `tryResolveConcreteAssocProj` / `reduceTypeWithAssoc`）、[`compiler/src/sema/type_id.ts`](../../compiler/src/sema/type_id.ts)（`TEMP(T21)`）、[`compiler/src/verify/decl_check/decl_index.ts`](../../compiler/src/verify/decl_check/decl_index.ts)（`typeQueryContext.resolveType`）、[`compiler/src/backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts)（`genericFnLead` 与 `std.mem` 特判）、[`compiler/src/backend/lower/mono.ts`](../../compiler/src/backend/lower/mono.ts)、[`compiler/src/backend/c99/emit_expr.ts`](../../compiler/src/backend/c99/emit_expr.ts)
  - 现行规范：[`docs/design/specs/reference/03_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md)、[`docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md) §2.2
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** **必需（`step0_required: true`）**——第 0 步先在 `docs/log/tasks/T-20261210-std-found-2a-generics-invariant.md` 落盘设计卡，逐一写明 8 项的精确根因触点矩阵、零平行状态表证明（尤其 `D414` + `D421` 共用 `sema/type_subst.ts` 归约器与 `D418` `jrt` 结构体 `invariant` 织入点与 C99 1:1 对齐口径）、并行零冲突守界确认（**绝不修改 `verify/ownership_checker.ts`、`verify/borrow_cfg/build.ts`、`state_reset.ts`、`patch_census.py`**）、FC 防线与 `impact-predict` 代码块，经 `claude-acceptance` 核对通过后再编码。
- **落地的提案：** 无（纯编译器缺陷根治与退役最后一个在用临时措施 `T21`）。

---

## 要做什么

一次性清零阻挡正式版泛型 `std.math` / `std.cmp` / `std.time.Duration` 的 8 项编译器缺口，并在退役 `T21` 后使全仓在用 `TEMP(Txx)` 彻底归零：

1. **多段模块限定路径泛型函数调用实例化注解（关闭 [`D415`](../ledger/compiler.md#d415)）**：
   - 修复 `verify/decl_check/` 回写与 `backend/js/gen.ts` `genericFnLead` 对多段嵌套 `FieldExpr` 模块路径（如 `std.cmp.min(10, 20)`、`foo.bar.id(42)`）的实例化注解挂接与读取；
   - 移除 `backend/js/gen.ts` 中仅针对 `std::std.mem` 的局部特判兜底，统一按多段模块路径解析。
2. **`.jni` `jenny_test` 含辅助 `struct` 时的模块导入上下文合并（关闭 [`D416`](../ledger/compiler.md#d416)）**：
   - 修复 `backend/js/gen.ts` 合并 `.jni` 的 `jenny_decl` 与 `jenny_test` 时，当 `jenny_test` 声明辅助 `struct` 导致模块导入作用域丢失（报 `未知的记录变体` / `缺检查器实例化注解`）的缺陷；
   - 同步确保 `jenny run <entry.jni>` 在 `jrt` 侧仅收集入口模块自身的 `BlueprintTestBlock`，不混跑被导入依赖包的测试块。
3. **泛型类型别名作路径头调用关联函数（关闭 [`D417`](../ledger/compiler.md#d417)）**：
   - 在 `verify/decl_check/` 解析关联函数路径头 `Alias.assoc()`（如 `pub type Rev<T> = Reverse<T>; val d: Rev<i64> = Rev.default()`）时，先展开泛型类型别名至目标名义类型，再与期望返回类型合一推导类型实参；确保 `jrt` 与 C99 双后端一致运行通过。
4. **`jrt` 结构体 `invariant` 运行期断言织入（关闭 [`D418`](../ledger/compiler.md#d418)）**：
   - 按 [`R05 §2.2`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md) 在 `backend/js/` 为结构体构造完成点及 `pub fn` 实例方法入口/出口完整织入 `InvariantClause` / `InvariantBlock` 运行期断言（`--unchecked` 擦除语义与既有契约一致），违例抛出 `CONTRACT_VIOLATION`，与 C99 后端 1:1 对齐（`H08` / `H08b` 双后端行为完全一致）。
5. **原语标量关联类型投影归约与泛型字典传递（关闭 [`D421`](../ledger/compiler.md#d421)） + `verify`/`jrt` 接入投影归约器并退役 `T21`（关闭 [`D414`](../ledger/compiler.md#d414)）**：
   - **中立层 `compiler/src/sema/type_subst.ts`**：扩展 `buildAssocTypeIndex` / `tryResolveConcreteAssocProj` / `reduceTypeWithAssoc` 覆盖原语标量宿主（`i8..i64`/`u8..u64`/`isize`/`usize`/`f32`/`f64`/`bool`/`char`/`str`）上的 `impl Trait for Scalar { type Assoc = ... }`，使 `i64.Unsigned` 归约至 `u64`；
   - **`verify/decl_check/decl_index.ts` 与 `backend/js/gen.ts` 接入中立层归约器（`D414` + 退役 `T21`）**：将 `typeQueryContext.resolveType`（及 `gen.ts` 布局/类型查询侧）接入 `reduceTypeWithAssoc`，使 `sizeof<Holder.Item>()`、`alignof<Holder.Item>()`、`typeid<Holder.Item>()` 在 `check`、`jrt`、C99 三端均按目标类型求值放行，删除 `compiler/src/sema/type_id.ts` 处 `// TEMP(T21)` 临时标注（保留防未归约抽象投影的正常安全兜底）；
   - **`backend/js/gen.ts` + `backend/lower/mono.ts`（`D421`）**：泛型函数体内将 `T.Assoc`（如 `T.Unsigned`）传给受类型集约束的泛型函数（如 `<U: UnsignedInt>`）时，`gen.ts` 从外层类型/见证字典解引槽位真实字典（严禁发字面串 `"Unsigned"`），`mono.ts` 单态化代换后确保原语关联投影彻底归约不报 `[ASSOC_PROJ_UNRESOLVED]`。
6. **类型集泛型内固定返回类型的标量内建方法定型（关闭 [`D440`](../ledger/compiler.md#d440)）**：
   - 修复 `backend/js/gen.ts` 对类型集接收者 `n: T` 调用返回固定类型（非 `Self`，如 `leading_zeros` / `trailing_zeros` / `count_ones` / `count_zeros` / `leading_ones` / `trailing_ones` 返回 `isize`）的标量内建方法时，误按 `__td.T` 做 `coerce` 定型的缺陷；改为严格按内建签名真实返回类型定型。
7. **类型集泛型体内 `T.BITS` / `T.MIN` / `T.MAX` 等关联常量 C99 发射（关闭 [`D441`](../ledger/compiler.md#d441)）**：
   - 修复 `backend/c99/emit_expr.ts`（及 `mono.ts` 如需常量替换），在单态化函数体内对已绑定为具体标量的类型形参 `T` 读取内建关联常量 `T.BITS` / `T.MIN` / `T.MAX`（含 32/64 位 `isize`/`usize` 及浮点常量）时直接发射具体标量常量值，不再掉入标识符查找报 `UNRESOLVED_IDENT`。
8. **类型集全体候选共有内建协议关联调用 `T.default()`（关闭 [`D442`](../ledger/compiler.md#d442)）**：
   - 在 `verify/decl_check/` 核查并打通类型集（`Int`/`SignedInt`/`UnsignedInt`/`Float`/`Numeric`）全体候选成员共同实现的内建协议静态关联函数（如 `T.default()`），无需冗余叠写 `+ Default` 即可通过静态检查并在 `jrt` + C99 双后端正确执行。
9. **测试与台账收口**：
   - 为 8 项分别补齐正反例与 `jrt ↔ C99`（含 32/64 位）双后端常驻回归锁（纳入 `E9`/`E16`/`E49`/`E50`）；
   - 在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 为 `D414`、`D415`、`D416`、`D417`、`D418`、`D421`、`D440`、`D441`、`D442` 状态轨迹追加 `→ **已修，待独立验收**`，为 `T21` 追加 `→ **已退役，待独立验收**`。

---

## 不做什么

- **并行零冲突红线**：**绝不触碰 `compiler/src/verify/ownership_checker.ts`（及其拆分后的 `ownership` 子目录）、`compiler/src/verify/borrow_cfg/build.ts`、`compiler/src/state_reset.ts`、`docs/tests/patch_census.py`**（由并行批 `B-20261210-ref-ownership` 独占）；
- 不修改 `library/builtin/scalars.jni`、`R02`/`R17` 或实施 `P-42`（留给紧接的 `Std-Found-2b`）；
- 不修改 `library/std/` 下任何标准库业务 `.jni`/`.jn`（本单只清编译器障碍）；
- 不改与上述 8 项无关的其他台账（如 `D420`、`D435`、`D437`～`D439`）。

---

## 完成标准

1. 第 0 步设计卡落盘于 `docs/log/tasks/T-20261210-std-found-2a-generics-invariant.md` 并通过 `STEP0_REVIEW`；
2. `git grep "TEMP(T21)" compiler/` 为 **0 处**（连同已退役的 `T20`/`T22`，全仓 `compiler/` 内 `TEMP(T` 计为 **0 处**）；
3. 8 项修复均有常驻正反例测试并经 `jrt` + C99（64 位及 32 位布局）对拍全绿，且 `H08` / `H08b`（`D418`）与 `D414` `sizeof`/`alignof`/`typeid<Holder.Item>()` 三端一致；
4. `node tools/orchestrator.ts verify` 全量 **`E1`–`E50`（50 / 50）** + `preflight` + `docs_audit` 通过，`impact_scan` **0 预测外变化**（仅允许预测清单内 `D414`/`D417`/`D442` 等明确修复项的误拒转通过）；
5. 新种子 `fuzz`：从 `docs/orchestrator/batches/B-20261210-std-found-2/fuzz_seeds.json` 分配 1 个未用号实跑 `fuzz.ts --n 3000`，健全性缺陷 `0 / 0`、审计缺陷 `0`；
6. 撤回变异自证（`/tmp` 副本，至少 5 刀覆盖不同核心项：`D414`/`T21`、`D418` `invariant`、`D421` 标量投影、`D440` 返回定型、`D441` C99 `T.BITS`）全部精准变红；
7. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

---

## 人工决策记录（Q1：完成 Std-Found-2a 第 0 步设计卡（8 项根因、全仓触点矩阵、14 条 FC 防线与零变化 impact-）

- **选择：** A（（推荐）jrt 与 C99 双端统一默认仅收集入口模块自身蓝图测试（entryOnly=true），保留全依赖可选开关）；动作：resume（→ STEP0_IMPL）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-10 15:39:30 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261210-std-found-2/decisions/T-20261210-std-found-2a-generics-invariant_Q1.md`
