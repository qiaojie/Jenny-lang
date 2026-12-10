# T-20261210-std-found-2a-generics-invariant：`Std-Found-2a` 泛型、结构体不变式与类型集清障 8 项一次性根治（关闭 `D414`～`D418`、`D421`、`D440`～`D442` 并退役 `T21`）

- **来自 / 交给：** agy-design → agy-code（实施，含第 0 步设计卡）→ claude-acceptance（第 0 步核对 & 独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-std-found-2` 第 1 单，可与并行批 `B-20261210-ref-ownership` 零文件冲突并行开跑）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-std-found-2a-generics-invariant`）
- **必读：**
  - [`docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md`](../plan/archive/2026-12-08_std_foundation_remediation_plan.md) §3.2（`Std-Found-2a` 8 项规格）
  - [`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §5（`REF-Q2 = B`：`D414`/`T21` 并入本单与 `D421` 共用 `sema/type_subst.ts` 归约器）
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

## 第 0 步核对补充（claude-acceptance，2026-12-10）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 确认项 1（C99 emit_stmt.ts 补 pub fn 实例方法 invariant 织入）：同意按实施 SOP §4.3 作连带修复。依据 R05 第 80 行“构造完成时与任何 pub fn 调用前后恒成立”，4 项门槛都满足。要求：哪些方法需要织入（显式 pub、非 drop 钩子、实例方法；own self 出口不查）只能有一个判断函数，放在 jrt 与 C99 都能引用的中立位置或 lower 层，两个后端共用，不能各写一份。trait impl 中省略 pub 的方法按字面不织入；如认为有歧义，登记规范缺口，不自行扩大。
- 确认项 2（删除 gen.ts:5829 的 std::std.mem 硬编码特判）：同意。剩下的兜底条件只能是“c.declKey 为空且 this.fns 里没有该声明”这类结构性判断，不能出现 std.mem 字面串。这条兜底要在日志里按实施 SOP §4.1 标明是根本修法还是临时兼容；如果是临时兼容，要登记退役计划。还要用 tests/mem_and_traits/run_tests.ts 和 tests/runtime/exec_tests.ts:5526、5883 两类单文件内联用例，加上已装载 std.mem 的多模块用例，做双向回归。
- 确认项 3（isize/usize 按 targetPtrBytes 归一后再查找关联类型绑定）：同意，依据 R03 §1.5 IT-6（匹配按当前目标字长展开）。由于不相交判定按全部目标字长的并集算，同一 trait 不会同时出现 isize 与 i64 两个 impl，所以不存在歧义。探针要覆盖 --target-bits=32 和 64 两种字长下 sizeof<isize.Unsigned>() 与 D421 的执行结果。
- 触点补全（D421）：除设计卡列出的位置外，还有几处直接读 declSegs! 的地方，也要改用 concreteAssocProjDeclSegs 或同等处理：context.ts:488-489（expandTypeAlias）、ctfe.ts:670-672（showType）、gc_cycle_graph.ts:140-145（normType，设计卡写的是“核对/小改”，实际确有解引用，改为必改）、type_subst.ts:872（tryResolveConcreteAssocProj 内部）。逐处在日志 §2.1 补处置结论。
- D421 原语宿主闭集：设计卡写的“String/Vec 等”要改成明确枚举的闭集，并直接复用仓库里已有的内建标量或内建类型名单一来源，不要再手写一份新名单。闭集判定必须排除类型形参、Self 和模块限定路径头。另外，verify 里现有的两个兜底分支（context.ts:495-499 和 ctfe.ts:499-508：头不是类型形参的无 declKey 投影）要并入中立层，并证明新闭集覆盖面不比这两个分支窄，否则 impact_scan 会出现预测外的新报错。
- D416 jrt 入口判定：GenInput 目前没有入口标记。testEntryOnly 判断“入口模块”必须复用 check_file.ts:615-622 已经算好的 entryBlueprintFiles（或者让加载器把同一份入口集合透传给 gen.ts），不能用 inputs[0] 或模块名之类的启发式另做一套判断，保证 jrt 和 C99 同源。同时 grep tools/、compiler/tools/c99_diff.ts 和各门禁基线里依赖“连带跑依赖包测试”计数的地方，在日志里写明处置结论。
- D418 补充探针：invariant 的开关和擦除口径要与现有 requires/ensures 完全一致（gen.ts:2062、2619 的织入方式；C99 --release 或擦除契约时同步擦除 invariant）。补一条成对探针：同一个违例分别在 Debug 和擦除模式下跑 jrt 和 C99，结果要对得上。另外补“同类型的 pub fn 内部调用另一个 pub fn”的探针，确认两个后端的检查次数和报错位置一致。
- D421 运行期字典：rt.defineAssoc/rt.dictOfAssoc 的 impl 匹配必须复用 jrt 现有的 impl 分派和匹配逻辑（与 callStatic、见证字典同一路径），不能另写一套匹配规则。补泛型 impl 的关联类型绑定探针（如 impl<T> Tr for W<T> { type A = T }），确认解引用后是代入后的真实字典，找不到绑定时按 FC-11 报 Unrunnable，失败关闭。
- 撤回变异：交接单要求至少 5 刀，设计卡已列 6 刀。再加 1 刀“撤回 jrt 只跑入口测试的默认值（testEntryOnly 恢复全依赖）”，验证 p1b_codegen_tests 和 D416 成对探针确实会变红，覆盖 Q1=A 这条路径。

---

## 完成情况汇总

- **状态**：🔎 **自检通过，待独立验收**
- **代码提交**：`2961248a`、`a38d3ed0`（另含纯文档/台账/批次种子登记提交；工作区干净、零未追踪文件）
- **核心产出**：
  1. **`D415`**：`backend/js/gen.ts#call` 优先经 `c.declKey` 直达 `this.fns` + `emitGenericFnCall` 解决任意深度模块限定泛型自由函数调用，彻底移除 `std::std.mem` 与 `"std"`/`"mem"` 字面串硬编码。
  2. **`D416` + 用户决策 `Q1 = A`**：`resolve/stamp_package.ts#stampInputs` 按显式 `fenceKind === "jenny_test"` 识别蓝图测试段（允许辅助 `struct`/`fn`/`impl`）；新增同源 `entryFilePathsOf` 并统一 `jrt`（`GenOptions.testEntryOnly` 默认 `true`）与 C99（`C99EntryMode.entryOnly` 默认 `true`）默认仅收集入口模块自身蓝图测试，保留显式 `false` 全依赖 AST 去重模式。
  3. **`D417`**：`resolveNominalHost`、`resolveOwnerName`、`resolveOwnerNameInCtx` 与 `resolveStaticTypePathHead` 全链路展开单目标泛型值别名（含多级、部分特化与内建泛型别名），排除类型集与约束别名（FC-4）。
  4. **`D418`（含 C99 连带齐平）**：中立层 `sema/type_subst.ts#structInvariantWeavePolicy` 唯一判定，`jrt`（`INV_<struct>` + `construct` `rt.tmp`/`rt.take` 零泄漏 + `pub fn` 入口/出口/`raise`/`?`）与 C99（配对 `.jni` 不变式继承 + `pub fn` 入口/正常出口/`raise`/`?`）双端严格对齐，契约开关与 `requires`/`ensures` 保持一致。
  5. **`D414` + `T21` 退役 + `D421`**：中立层 `sema/type_subst.ts` 动态派生封闭内建具体宿主集与 `concreteAssocProjDeclSegs`（全仓 0 处 `declSegs!`），按 `targetPtrBytes` 双向归一 `isize`/`usize`，接入 `verify/decl_check/decl_index.ts` 与 `gen.ts` `typeQuery` 并移除 `// TEMP(T21)`（全仓 `TEMP(T*) = 0`）；`runtime/jrt.ts` 新增 `defineAssoc`/`dictOfAssoc` 复用 `selectDef`/`implDictsOf`（缺失抛 `Unrunnable` FC-11）。
  6. **`D440` / `D441` / `D442`**：`gen.ts#exprTypeSetParam` 优先信任 `e.ty` 并收紧未定型 `CallExpr` 固定返回回退；`mono.ts` 与 `c99/emit_expr.ts` 改传 `subTy`/`substType` 展开类型集关联常量（试探性静态头关闭严格关联抛错保 `f64.NAN.is_nan()`）；`member_access.ts` / `call_sig.ts` / `gen.ts` / `mono.ts` 全链路支持全体候选满足 `Default` 时直接调用 `T.default()`。
- **台账更新**：`docs/ledger/compiler.md` 已追加 `D414`–`D418`、`D421`、`D440`–`D442` → `已修，待独立验收`，`T21` → `已退役，待独立验收`；批次 fuzz 种子 `855662000` 已登记至 `docs/orchestrator/batches/B-20261210-std-found-2/fuzz_seeds.json`。
- **提交态实测数字（基于 `a38d3ed0`）**：
  - `node tools/orchestrator.ts verify`：✅ 通过（`290.9s`，已入账；`regress` **50 / 50**，`regress --catalog` **一致**，`impact_scan` 预期外 **0**，`patch_census` `S=98 F=38 T=6 R=215 W=161 K=54(+1) G=13`）
  - `spec_corpus --cross-check`：✅ 通过（`3230 × 5` 遍 + 16 条 CLI 壳抽检差异 **0**）
  - `fuzz --n 3000 --seed 855662000 --show 0`：变异体 `2036`，健全性缺陷 **0 / 0**，审计缺陷 **0**
  - 7 刀撤回变异（含 M7 `Q1=A`）：**7 / 7 KILLED**
  - 详细日志、FC-1～FC-15 落实表与第 0 步核对补充逐项处置见 [`docs/log/tasks/T-20261210-std-found-2a-generics-invariant.md`](../log/tasks/T-20261210-std-found-2a-generics-invariant.md)。

---

## 验收结论

- **结论：** 退回返工
- **验收线 / 日期**：`claude-acceptance`，2026-12-10；验收对象 `004608ad`（merge-base `93d8445c`）
- **报告**：[`docs/tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md`](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md)；留出探针 [`docs/tests/2026-12-10_std_found_2a_generics_invariant_probes/`](../tests/2026-12-10_std_found_2a_generics_invariant_probes/)
- **门禁（主控实测）**：`regress --full` 50/50、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `fuzz` `855662001` / `855662002`（`--gc-fault`）健全性 0/0、审计 0
- **已核实正确**：8 项主体修复与 `T21` 退役（五维留出探针 H01～H16 除 H15 外均符合预期；验收线 5 刀撤回变异全部精准变红；`TEMP(T` 与 `declSegs!` 均为 0）
- **退回原因**：`D418` 的 C99 连带织入引入 1 处 `jrt` ↔ C99 分叉。`compiler/src/backend/c99/emit_stmt.ts#emitMonoFnDef` 判断方法是否 `pub` 时，蓝图声明先查 `Owner.name`、查不到就按裸函数名回退，于是别的模块 `.jni` 里同名带契约的 `pub fn` 会让结构体的**私有**方法也被织入 `invariant`；探针 `pkg5_d418_c99_private_method_regression` 新树 `jrt` 返回 −9496、C99 误报 `CONTRACT_VIOLATION`，基线两端都是 −9496。不是内存 / 类型健全性缺陷，但违反本单 `D418` “双后端 1:1 对齐”的要求
- **返工清单**：
  1. `emit_stmt.ts` 的 `bpDeclForInv` 不再回退裸名，实例方法只按 `${ownerKey}.${name}` 取蓝图声明（与 `jrt` `gen.ts` 同口径，最好收进中立层两端共用）；在 `compiler/tests/c99/std_found_2a_tests.ts` 补常驻双端回归（形态同探针 `pkg5`，两端都返回 −9496）
  2. 为 `Q1=A` 补包内非入口模块的双端条数断言（形态同探针 `pkg6` 的 `jenny test sub/mod.jni`，两端都只跑 1 条），锁住 `entryFilePathsOf` 与 `check_file.ts` `entryBlueprintFiles` 的等价性
  3. 返工方须在本文末尾追加 `## 完成情况汇总（返工）`（`preflight` 第 2 项按此标题识别），任务日志补返工记录与提交态实测数字
- **新登记台账（基线既有、范围外，不计入本单）**：`D443`（C99 契约按裸函数名串挂，与返工第 1 条同源，本体留后续单）、`D444`（类型实参位具体关联投影误拒 `E0347`）、`D445`（C99 `Vec<T.U>.push(x.to_u())` 报 `EXT_OPAQUE_UNSUPPORTED`）、`D446`（单文件 `import std.*` 后固有 `impl` 误报 `E0513`）

---

## 完成情况汇总（返工）

- **状态**：🔎 **自检通过，待独立验收**
- **返工代码提交**：`9d3027ca`（另含纯文档/台账提交；工作区干净、零未追踪文件）
- **返工清单逐项处置**：
  1. **`D418` 实例方法蓝图查表去裸名回退并收进中立层（根本解决）**：在 `compiler/src/sema/type_subst.ts` 新增共用辅助函数 `lookupMethodBlueprintDecl`，`compiler/src/backend/c99/emit_stmt.ts#emitMonoFnDef`（`bpDeclForInv`）与 `compiler/src/backend/js/gen.ts#emitFn` 统一严格按 `${ownerKey}.${fnName}` 检索实例方法蓝图声明、不再回退裸名 `fnName`；在 `compiler/tests/c99/std_found_2a_tests.ts` 补常驻双端回归 `D418_private_method_no_bare_name_blueprint_collision`（`pkg5` 形态：另一模块 `.jni` 含带契约 `pub fn shift`，入口结构体私有方法 `shift` 中途破坏不变式、`pub fn` 收尾恢复，断言 `jrt` 与 C99 均返回 `-9496`；修复前实测 C99 复现 `CONTRACT_VIOLATION`、修复后双端均返回 `-9496`）。基线既有 `D443`（`collectFnContracts` 裸名回退）按验收指引保持未越界触碰。
  2. **`Q1 = A` 包内非入口模块双端条数回归锁**：在 `compiler/tests/c99/std_found_2a_tests.ts` 新增 `D416_Q1A_pkg_non_entry_module_entry_only_parity`（`pkg6` 形态：`jenny test demo6.jni` 双端均跑 2 条，`jenny test sub/mod.jni` 双端均只跑 `"sub twice"` 1 条），锁住 `entryFilePathsOf` 与 `check_file.ts#entryBlueprintFiles` 等价性；套件扩容为 `17 / 17` 并同步 `c99_abi_lower_tests.ts` `T15` 标签。
  3. **文档与台账同步**：更新 `docs/ledger/compiler.md` `D418` 状态轨迹、任务日志返工记录与本汇总。
- **提交态实测数字（基于 `9d3027ca`）**：
  - `node tools/orchestrator.ts verify`：✅ 通过（`294.7s`，已入账；`regress` **50 / 50**，`regress --catalog` **一致**，`impact_scan` 预期外 **0**，`patch_census` `S=98 F=41 T=5 R=214 W=161 K=32(+1) G=13`）
  - `compiler/tests/c99/std_found_2a_tests.ts`：**17 / 17 通过**（`9895ms`，`san=address+undefined`）；验收探针 `pkg5` 经 `dual.ts` 实测 `main_check | check=0 | jrt=pass:-9496 | c99=0:-9496`
  - `lower_import_guard.ts`：**44 文件 0 违规，40/40 自检通过**
  - 撤回变异 `M8`（导出副本还原 `bpDeclForInv` 裸名回退）：**KILLED**（`std_found_2a_tests.ts` 精准变红）
  - 详细返工记录见 [`docs/log/tasks/T-20261210-std-found-2a-generics-invariant.md`](../log/tasks/T-20261210-std-found-2a-generics-invariant.md)。

---

## 复核结论

- **结论：** 已验收
- **验收线 / 日期**：`claude-acceptance`，2026-12-10；验收对象 `9433f7ed`（返工代码提交 `9d3027ca`）
- **报告**：[`docs/tests/2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md`](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance_rework.md)（首轮报告 [`2026-12-10_std_found_2a_generics_invariant_acceptance.md`](../tests/2026-12-10_std_found_2a_generics_invariant_acceptance.md)）
- **门禁（主控实测）**：`regress --full` 50/50、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `fuzz` `855662003` / `855662004`（`--gc-fault`）健全性 0/0、审计 0
- **返工核对**：3 条返工清单全部落实。C99 与 `jrt` 现在共用中立层 `lookupMethodBlueprintDecl`，只按 `宿主.方法名` 取蓝图声明；探针 `pkg5` 两端都返回 −9496；`std_found_2a_tests` 17/17；复核轮新增 2 刀撤回变异全部变红；首轮五维探针逐行复跑结果不变
- **修法性质**：8 项与 `T21` 退役、返工修复均为根本解决，没有新增临时措施
- **台账收尾**：`D414`～`D418`、`D421`、`D440`～`D442` 总览改“已验收”并追加状态轨迹；`T21` 状态列追加“已验收”
- **仍开放（范围外、基线既有）**：`D443`～`D446`
