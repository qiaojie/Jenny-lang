# 任务日志：`T-20261210-std-found-2a-generics-invariant`（`Std-Found-2a` 泛型、结构体不变式与类型集清障 8 项一次性根治）

- **任务 ID**：`T-20261210-std-found-2a-generics-invariant`
- **交接单**：[`docs/handoff/T-20261210-std-found-2a-generics-invariant.md`](../../handoff/T-20261210-std-found-2a-generics-invariant.md)
- **工作分支**：`orch/T-20261210-std-found-2a-generics-invariant`
- **基准 `HEAD`**：`6a239535`（对照基准 `develop`；Q1 拍板提交 `724d0eb8`）
- **当前阶段**：第 0 步（结构设计卡定稿，已合入用户决策 `Q1 = A`，待 `claude-acceptance` 独立核对）
- **实施方**：`agy-code`

---

## 1. 基线实测复现与 8 项精确根因矩阵

以下全部复现输出均于 `6a239535` 在 `/tmp` 临时探针经进程内 `runJennyInProcess` 实测得到：

| 项 | 台账 | 基线实测输出（`6a239535`） | 精确根因（`文件:行号`） | 根本修法与修法性质 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **`D415`** | `import std.cmp; std.cmp.min(10, 20)`：`check` 0 诊断；`jrt` 报 `unrunnable: 泛型函数 min 缺检查器实例化注解` | `resolver.ts:622` 已在多段 `FieldExpr` 成员节点 `c` 写 `c.declKey = "std::std.cmp:min"`，`call_sig.ts:340` 已在 `CallExpr` `e` 写 `e.inst.call`；但 `gen.ts:5872` `staticOwnerOf(c.target)` 对 `std.cmp` 返回 `null`（且 `gen.ts:5984` 仅允许单段 `identOwner && importAliases.has(rawOwner)`），导致掉进 `gen.ts:6192` 函数值路径 `staticPath(c)`，把 **`c`（`FieldExpr`）** 错传给 `genericFnLead(f, tps, c, st)` 而非 **`e`（`CallExpr`）** | **根本**：在 `gen.ts` `call(e)` 中统一对 `c.kind === "FieldExpr" && c.declKey !== undefined` 先查 `this.fns.get(unameOfKey(c.declKey))` 直走 `emitGenericFnCall(f, e, st, want)`（任意段数模块路径一次覆盖），同步处理多段未装载外部模块路径 `rt.extern`；移除 `gen.ts:5829` 对 `std::std.mem:${name}` 的硬编码特判，仅保留官方 `STD_PKG_ID` 内部 `__jn_mem_*` 原语与无包单文件内联测试（`c.declKey === undefined` 且 `this.fns` 无该声明）的兼容入口 |
| 2 | **`D416`** | `.jni` `jenny_decl` 含 `import std.cmp` 且 `jenny_test` 含 `struct Aux { k: i64 }` + `cmp.Reverse<i64>` + `cmp.min(1, 2)`：`check` 0 诊断；`jrt` 报 `13 项，通过 12，未通过 1（unrunnable 1）`（`未知的记录变体 cmp.Reverse` / `缺检查器实例化注解`）且混跑 `std.cmp` 12 条测试；C99 `jenny test` 报 `[C_COMPILE_FAILED]: undeclared function 'jn_fn_cmp_mod10_...'` | ① `resolve/stamp_package.ts:111-114` `isBlueprintTestSeg` 靠启发式 `m.items.every(it => it.kind === "BlueprintTestBlock" \|\| it.kind === "BlueprintAssert")` 猜测 `jenny_test` 段，一旦出现辅助 `struct`/`enum`/`fn`/`impl` 立即误判为 `false`，使 `pair = []`，`jenny_test` 丢失同文件 `jenny_decl` 的全部 `import` 与声明；② `gen.ts:590,811` 在 `pkg === null` 时无 `module` 头测试段盲取 `inputs[0]` 的 `modHead` 而非同物理文件 `jenny_decl` 的 `modKey`；③ `gen.ts:681` 与 `c99/{context,emit_stmt}.ts` 默认收集全依赖测试块（用户决策 **`Q1 = A`** 已拍板双端统一默认 `entryOnly = true`） | **根本**：① `stampInputs(files, pkg, testSegs?)` 接收由 `gen.ts` 按 `inp.fenceKind === "jenny_test"` 精确构造的 `ReadonlySet<ModuleFile>`（零启发式猜测），并让无 `module` 头测试段按同物理文件 `jenny_decl` 继承 `modKey`；② 按用户决策 **`Q1 = A`**（[`T-20261210-std-found-2a-generics-invariant_Q1.md`](../../orchestrator/batches/B-20261210-std-found-2/decisions/T-20261210-std-found-2a-generics-invariant_Q1.md)），`jrt`（`GenOptions.testEntryOnly`）与 `C99`（`C99EntryMode.entryOnly`）双端统一默认 **`true`**（仅收集入口模块自身的 `BlueprintTestBlock` / `BlueprintAssert`），保留显式 `false` 全依赖开关（按 AST 对象身份去重），同步更新 `p1b_codegen_tests.ts:850-914` |
| 3 | **`D417`** | `pub type MyWrap<T> = Wrap<T>; val w: MyWrap<i64> = MyWrap.default()`：`check` 报 `E0348: 关联调用宿主：类型在本位置推不出` | ① `verify/decl_check/context.ts:573-580` `resolveNominalHost` 写死 `al.typeParams.length === 0`，遇到泛型类型别名原样返回 `"MyWrap"`，在 `member_access.ts:106` 落入 `unresolvedHost` 报 `E0348`；② `backend/js/gen.ts:1362-1375` `resolveOwnerName`（及 `lower/gc_guards.ts:253` `resolveOwnerNameInCtx`）只查非泛型 `this.typeAliases`，不查 `this.rawTypeAliases`；③ `sema/type_subst.ts:1076` `resolveStaticTypePathHead` 在部分特化别名（`probeAlias.typeParams.length !== implArgs.length`，如 `type IntPair<T> = Pair<i64, T>`）下实参对齐错位 | **根本**：① `context.ts:resolveNominalHost` 对所有单目标值类型别名（排除 `typeSets` / `boundAliases`，带 `seen` 防环）循环展开至目标名义类型，并在 `call_sig.ts` 保留部分特化别名的固定类型实参约束；② `gen.ts:resolveOwnerName` 与 `gc_guards.ts:resolveOwnerNameInCtx` 同步支持经 `rawTypeAliases` 展开泛型值类型别名；③ `sema/type_subst.ts:resolveStaticTypePathHead` 补齐部分特化别名的实参对齐 |
| 4 | **`D418`** | `struct Pos { pub x: i64; invariant self.x > 0 }`：`Pos { x: -1 }` 在 `jrt` 判 `pass`、C99 报 `CONTRACT_VIOLATION`；`pub fn corrupt(mut self)` 将 `self.x = -5` 在 `jrt` 与 C99 均返回 `-5`（未拦截） | `backend/js/` 对 `InvariantClause`/`InvariantBlock` 零命中；且 `gen.ts:818` 配对收集 `.jni`/`.jn` 时后读入的 `.jn` 重述 `StructDecl` 若省略 `invariant` 会覆盖 `.jni` 的 `invariant`；另 `c99/emit_stmt.ts` 虽在构造点（`emit_expr.ts:3591`）织入了 `invariant`，但未在 `pub fn` 实例方法入口/出口织入（连带修复，见 §3） | **根本**：① `gen.ts:collect()` 合并保留 `.jni` `StructDecl` 的 `InvariantClause`/`InvariantBlock`（同核查 `c99/context.ts`）；② `gen.ts` 为每个带 `invariant` 的 `StructDecl` 生成唯一辅助函数 `INV_<struct>(...__td, ...__ts, $self)`，在 `construct(e)` 完成点（已入 `rt.tmp` 托管保零泄漏）与所有非 `drop` 钩子的 `pub fn` 实例方法入口及正常/`raise` 出口（`own self` 仅入口）调用，违例抛 `J.Fault("CONTRACT_VIOLATION", ...)`；③ 连带在 `c99/emit_stmt.ts` 同步为非 `drop` 钩子 `pub fn` 实例方法入口/出口织入 `invariant`（与 `jrt` 1:1 对齐 `R05 §2.2`） |
| 5a | **`D421`** | `impl HasU for i64 { type Unsigned = u64 }`; `fn f<T: SignedInt + HasU>(a: T) -> T.Unsigned { return id_u(a.to_u()) }`：`check` 0 诊断；`jrt` 报 `unrunnable: 字典名 Unsigned 不在候选 [u16, u32, u64, u8] 中`；C99 报 `[ASSOC_PROJ_UNRESOLVED] 单态化实参残留未归约关联类型投影 i64.Unsigned` | ① **中立层 `sema/type_subst.ts:93-98, 121`**：`isConcreteAssocProj` 要求 `t.declKey !== undefined`，原语/内建宿主（`i8..i64`/`u8..u64`/`isize`/`usize`/`f32`/`f64`/`bool`/`char`/`str`/`String`/`Vec` 等）无 `declKey`，导致 `i64.Unsigned` 被误判为抽象投影而不归约；`sema/type_names.ts:49` `nomName` 对无 `declKey` 的 `i64.Unsigned` 取末段 `"Unsigned"`；`tryResolveConcreteAssocProj` 未对 `isize`/`usize` 按 `targetPtrBytes` 归一查找桶；② **`backend/js/gen.ts:5540` `dictCode`**：对抽象关联投影 `T.Unsigned` 未从运行期类型字典解引，直接发 `rt.dictOfType("Unsigned")` | **根本**：① 中立层 `sema/type_subst.ts` 扩展 `isConcreteAssocProj` / `concreteAssocProjDeclSegs` / `replaceProjHead` / `tryResolveConcreteAssocProj` 覆盖原语与内建具体宿主（含 32/64 位 `isize`/`usize` 桶归一），并同步修正 `sema/type_names.ts:nomName` 与全仓 `isConcreteAssocProj` 消费点对 `declSegs` 的读取；② `gen.ts` `emitImpl` 为每个 `AssocTypeBinding` 发射 `rt.defineAssoc(...)`，`dictCode` 对 `T.Assoc`（含多跳 `T.A.B`）发射 `rt.dictOfAssoc(__td<i>, "Assoc", traitKey, st)`，经 `jrt.ts` 解引真实运行期 `TypeDict`（`name: "u64"`）供 `tsIndexArg` 与 `sizeof`/`typeid` 消费；③ `mono.ts` 自动复用扩展后的 `reduceTypeWithAssoc` 将 `i64.Unsigned` 彻底归约为 `u64` |
| 5b | **`D414` + 退役 `T21`** | `sizeof<Holder.Item>()`：`check` 报 `E0340`（`T21`）；`typeid<Holder.Item>()` 报 `E0344` | `verify/decl_check/decl_index.ts:160` `typeQueryContext.resolveType` 与 `backend/js/gen.ts:1527` `resolveTypeFull` 仅展开类型别名、未接入中立层 `sema/type_subst.ts#reduceTypeWithAssoc`；`sema/type_id.ts:676` 挂有 `// TEMP(T21)` | **根本**：与 `D421` 共用唯一中立层归约器 `sema/type_subst.ts#reduceTypeWithAssoc`（`{ strict: false }`）接入 `decl_index.ts:160`、`gen.ts:1527` 与 `check.ts:1478`（`typeid` 视图/非法目标检查前先经 `resolveType` 归约）；删除 `sema/type_id.ts:676` 的 `// TEMP(T21)` 注释（保留防未归约投影的正常安全兜底）；更新 `tests/c99/p1a_lower_tests.ts:304-410` 三条探针为三端均按 `u8` 放行对拍 |
| 6 | **`D440`** | `fn ilog2<T: UnsignedInt>(n: T) -> isize { return (T.BITS.as<isize>() - 1) - n.leading_zeros() }` 以 `u8` 调用：`check` 0 诊断；`jrt` 报 `illtyped: 整数 isize 不能隐式进入 u8` | `backend/js/gen.ts:5404-5445` `exprTypeSetParam` 绕过前端已写入的 `e.ty`，按 AST 形状写影子推断：L5439 对任意 `CallExpr` 盲目返回接收者的类型集形参 `"T"`，导致 `n.leading_zeros()`（实际 `e.ty = isize`）被当成类型 `T`，外层 `BinaryExpr` / `UnaryExpr` / `ValStmt` / `VarStmt` / 链式 `CallExpr` 全部误走 `switch (__ts_T)` 按 `u8` 定型 | **根本**：在 `gen.ts:exprTypeSetParam(e)` 入口唯一优先消费检查器标注 `const ty = this.tyOf(e); if (ty !== null) return this.bareTypeSetParam(ty);`（消除影子类型推断）；未定型回退分支中 `CallExpr` 仅在明确返回 `Self` 时返回接收者类型集形参，不再盲返 |
| 7 | **`D441`** | `fn bits_of<T: UnsignedInt>(_x: T) -> u32 { return T.BITS }`：`check` 0 诊断、`jrt` pass；C99 报 `[UNRESOLVED_IDENT] 未解析标识符 T` | `backend/c99/emit_expr.ts:2104`（`emitFieldExpr`）调用 `resolveStaticTypePathHead` 时传入 `(t) => ctx.resolveType(t)` 而非 `(t) => ctx.substType(t)`，导致单态化函数体内的类型形参 `T` 未按 `ctx.activeFn.typeEnv` 代换为具体标量 `u8`，`tryEmitScalarAssocConst` 未命中后掉入普通标识符查找报 `UNRESOLVED_IDENT`；同文件 L4277（静态调用）与 `mono.ts:1522, 1542, 1687` 存在同源漏传 `substType`/`subTy` | **根本**：`c99/emit_expr.ts:2104, 4277` 改为传入 `(t) => ctx.substType(t)`，`mono.ts:1522, 1542, 1687` 改为传入 `subTy`；完整覆盖标量常量 `T.BITS`/`T.MIN`/`T.MAX`（含 32/64 位 `isize`/`usize`）、浮点常量与 `char` 常量及类型集静态关联调用 |
| 8 | **`D442`** | `fn zero_of<T: Int>() -> T { return T.default() }`：`check` 报 `E0339: 类型形参 T 的候选集或 Trait 约束未声明关联函数 default`（注：实例方法 `a.clone()`/`eq`/`cmp`/`hash` 实测已 0 诊断通过） | ① `verify/decl_check/member_access.ts:58` 检查类型集静态关联函数时只查了 `BUILTIN_FUNCS` 和 `pickProvider`，漏了内建协议 `Default.default()`（`satisfiesTrait(..., "Default", ...)`）；② `verify/decl_check/call_sig.ts:1581` `typeSetAssocFuncSig` 只查了 `BUILTIN_FUNCS`，未处理全体候选均满足 `Default` 的 `T.default()` 签名 `{ params: [], paramModes: [], ret: tpTy }`；③ `gen.ts:5908` 走 `rt.callStatic(cand.head, "default", ...)` 对复合候选无法传完整字典（可对 `default` 优先传 `__td${tpStaticIdx}`）；④ `mono.ts:1687, 1719` 未把 `subTy` 传入 `resolveStaticTypePathHead` 且仅对 `recvConcrete` 调 `recordDerivedTrait("Default", ...)` | **根本**：① `member_access.ts:58` 与 `call_sig.ts:1581` 统一经 `satisfiesTrait(dc, cand, "Default", ...)` 识别全体候选共同满足的 `Default.default()`（覆盖 `Int`/`SignedInt`/`UnsignedInt`/`Float`/`Numeric` 及自定义实现 `Default` 的 `<T: A | B>`）；② `gen.ts:5894` 对类型集 `T.default()` 传 `__td${tpStaticIdx}` 走 `rt.callStatic(__td, "default", [], st)`；③ `mono.ts:1687, 1719` + `c99/emit_expr.ts:4277` 经 `subTy`/`ctx.substType` 代换 `T` 并触发 `recordDerivedTrait("Default", ...)` 与 `ensureDefaultFn` |

---

## 2. 流水线逐阶段触点审计与零平行状态表证明

### 2.1 全仓 `grep` 检索清单与逐文件处置表（`implementation_sop.md §4.2 #3`）

检索命令均基于 `grep -rn`（导出副本无 `.git`、本机无 `rg`，确保验收线同口径复核）：

1. **`TEMP(T` 扫描**（`cd compiler && grep -rn "TEMP(T" src/`）：
   - `compiler/src/sema/type_id.ts:676`：**改**（随 `D414` 退役 `T21`，移除 `// TEMP(T21)` 标注，保留未归约投影的正常安全返回 `null`）。全仓 `compiler/src/` 命中 1 处 → 改后 **0 处**。
2. **`isConcreteAssocProj` / `isAbstractAssocProj` 扫描**（`cd compiler && grep -rn "isConcreteAssocProj\|isAbstractAssocProj" src/`）：
   - `compiler/src/sema/type_subst.ts`：**改**（新增 `isBuiltinConcreteAssocHost` / `concreteAssocProjDeclSegs`，扩展 `isConcreteAssocProj`、`isAbstractAssocProj`、`replaceProjHead`、`tryResolveConcreteAssocProj`，补 `isize`/`usize` 按 `targetPtrBytes` 桶匹配）
   - `compiler/src/sema/type_names.ts`：**改**（`nomName` 在 `declKey === undefined && declSegs !== undefined` 时取宿主段而非末段，避免原语具体投影取成关联类型名）
   - `compiler/src/sema/type_id.ts`：**改**（删除 `// TEMP(T21)` 注释；`evalLayout` / `canonicalTypeParts` 复用扩展后的 `isConcreteAssocProj`）
   - `compiler/src/sema/param_placement.ts`：**不改**（仅作布尔判定 `isConcreteAssocProj(expanded)`，自动受益于扩展定义，且不读 `declSegs!`）
   - `compiler/src/verify/decl_check/decl_index.ts`：**改**（L160 `typeQueryContext.resolveType` 接入 `sema/type_subst.ts#reduceTypeWithAssoc`；L608, 688 `declSegs!` 改用 `concreteAssocProjDeclSegs`）
   - `compiler/src/verify/decl_check/context.ts`：**改**（L397 `t.declSegs!` 改用 `concreteAssocProjDeclSegs(t)`，防原语具体投影无 `declSegs` 时切片异常）
   - `compiler/src/verify/decl_check/decl_rules.ts`：**改**（L114 `t.declSegs!` 改用 `concreteAssocProjDeclSegs(t)`）
   - `compiler/src/verify/decl_check/bounds.ts`：**改**（L1378 `t.declSegs!` 改用 `concreteAssocProjDeclSegs(t)`）
   - `compiler/src/verify/decl_check/type_utils.ts`：**改**（L250 `t.declSegs!` 改用 `concreteAssocProjDeclSegs(t)`）
   - `compiler/src/verify/decl_check/ctfe.ts`：**改**（L486-508 `declSegs!` 改用 `concreteAssocProjDeclSegs(cur)`，消除原 L499-508 原语投影补丁分叉）
   - `compiler/src/verify/decl_check/impl_pat.ts` / `call_sig.ts` / `member_access.ts`：**不改**（`isConcreteAssocProj` 调用点仅作布尔判断、不解引用 `declSegs!`）
   - `compiler/src/verify/gc/gc_cycle_graph.ts`：**核对/小改**（L137 若解引用 `exp.declSegs!` 则改用 `concreteAssocProjDeclSegs(exp)`）
   - `compiler/src/frontend/blueprint_signature.ts`：**改**（L156 `t.declSegs!` 改用 `concreteAssocProjDeclSegs(t)`）
   - `compiler/src/backend/lower/gc_typeinfo.ts` / `mono.ts` / `layout.ts`：**不改**（`isConcreteAssocProj` 仅作布尔判断，已全部调用 `reduceTypeWithAssoc`）
3. **`InvariantClause` / `InvariantBlock` 扫描**（`cd compiler && grep -rn "InvariantClause\|InvariantBlock" src/`）：
   - `compiler/src/core/ast.ts` / `frontend/surface_ast.ts` / `frontend/ast_printer.ts` / `frontend/blueprint_signature.ts` / `syntax/core_decl/index.ts` / `grammar/*`：**不改**（AST/语法/蓝图签名比对已完整）
   - `compiler/src/verify/decl_check/decl_rules.ts` / `post_inst.ts`：**不改**（静态检查与实例化后复查已完整）
   - `compiler/src/backend/lower/mono.ts`：**不改**（L781, 2111 已扫描 `StructDecl` 全部 `InvariantClause`/`InvariantBlock` 入队单态化）
   - `compiler/src/backend/c99/emit_expr.ts`：**不改**（L3594 构造完成点已完整织入）
   - `compiler/src/backend/c99/emit_stmt.ts`：**改（§4.3 连带修复）**（为非 `drop` 钩子的 `pub fn` 实例方法入口与出口织入 `invariant`，与 `jrt` 1:1 对齐）
   - `compiler/src/backend/js/gen.ts`：**改**（新增 `INV_<struct>` 生成、配对 `.jni` `invariant` 保留合并、`construct(e)` 与 `pub fn` 实例方法入口/出口调用）
4. **`resolveStaticTypePathHead` / `resolveOwnerName` / `stampInputs` / `exprTypeSetParam` 扫描**（`cd compiler && grep -rn "resolveStaticTypePathHead\|stampInputs\|resolveOwnerName\|exprTypeSetParam" src/`）：
   - `compiler/src/sema/type_subst.ts`：**改**（`resolveStaticTypePathHead` 处理部分特化泛型别名实参对齐）
   - `compiler/src/resolve/stamp_package.ts`：**改**（`stampInputs` 接收 `testSegs?: ReadonlySet<ModuleFile>`，消除 `jenny_test` 含辅助声明的启发式误判）
   - `compiler/src/backend/js/gen.ts`：**改**（传 `testSegs`；`resolveOwnerName` 查 `rawTypeAliases`；`exprTypeSetParam` 优先消费 `e.ty`；`call(e)` 统一多段 `c.declKey` 模块函数与删 `std::std.mem` 特判；`dictCode` 与 `emitImpl` 打通 `rt.dictOfAssoc`；`resolveTypeFull` 接入 `reduceTypeWithAssoc`）
   - `compiler/src/backend/lower/mono.ts`：**改**（L1522, 1542, 1687 传 `subTy` 给 `resolveStaticTypePathHead`；L1719 同步对 `resolvedStaticHead` 的 `default` 调 `recordDerivedTrait("Default", ...)`）
   - `compiler/src/backend/lower/gc_guards.ts`：**改**（L253 `resolveOwnerNameInCtx` 同步支持经 `rawTypeAliases` 展开泛型值类型别名，避免与 `gen.ts` 漂移）
   - `compiler/src/backend/c99/emit_expr.ts`：**改**（L2104, 4277 传 `(t) => ctx.substType(t)` 给 `resolveStaticTypePathHead`）
   - `compiler/src/backend/c99/emit_pat.ts`：**不改**（L148 仅用于错误变体模式，不涉类型形参静态常量/关联调用）
   - `compiler/src/backend/js/run.ts`：**不改**（仅注释引用 `stampInputs`）
5. **`BlueprintTestBlock` / `entryOnly` 测试收集口径扫描（按用户决策 `Q1 = A`）**（`cd compiler && grep -rn "entryOnly\|entryBlueprintFiles" src/ tests/`）：
   - `compiler/src/backend/js/gen.ts`：**改**（`GenOptions` 新增 `testEntryOnly?: boolean`，默认 `true`，仅收集入口模块自身 `BlueprintTestBlock`/`BlueprintAssert`；`testEntryOnly === false` 收集全部并按 AST 身份去重）
   - `compiler/src/backend/c99/types.ts`：**改**（更新 `C99EntryMode` `entryOnly` 注释为默认 `true`）
   - `compiler/src/backend/c99/context.ts`：**改**（L865 改为 `this.entryMode.entryOnly !== false` 走 `entryBlueprintFiles ?? blueprintFiles ?? []`）
   - `compiler/src/backend/c99/emit_stmt.ts`：**改**（L2826 改为 `ctx.entryMode.entryOnly !== false` 走 `entryBlueprintFiles ?? blueprintFiles ?? []`）
   - `compiler/src/backend/c99/index.ts`：**改**（L135 `runC99BlueprintTests` 支持透传可选 `entryOnly?: boolean`，默认 `true`）
   - `compiler/src/check_file.ts` / `compiler/src/jenny_cli.ts` / `compiler/tools/c99_diff.ts`：**不改**（`check_file.ts:622` 已精确区分 `entryBlueprintFiles`；`jenny_cli.ts` 与 `c99_diff.ts` 均以入口文件为第 0 输入，双端默认 `entryOnly = true` 后天然 1:1 对齐）
   - `compiler/tests/c99/p1b_codegen_tests.ts`：**改**（L850-914 默认对拍改为 1 条，显式 `entryOnly: false` 保留全依赖 2 条与菱形去重 3 条回归锁）

### 2.2 零平行状态表与 `E37` / `E43` 守卫证明

1. **零新增平行状态表**：
   - `D414` + `D421` 全部复用唯一中立层 `sema/type_subst.ts` 的 `AssocTypeIndex` / `buildAssocTypeIndex` / `tryResolveConcreteAssocProj` / `reduceTypeWithAssoc`，`verify/decl_check/decl_index.ts`、`backend/js/gen.ts`、`backend/lower/mono.ts`、`backend/c99/context.ts` 四端共享同一套归约算法；
   - `D415` 直接复用 `resolver.ts:622` 已落盘在 Core AST `FieldExpr.declKey` 与 `CallExpr.inst.call` 的唯一身份与实例化注解，不新增任何模块路径侧表；
   - `D416` 直接消费 `GenInput.fenceKind`（来自 `fence_extractor.ts` 单一来源），消除 `stamp_package.ts` 的启发式段猜测；
   - `D418` 直接读取 `StructDecl.members` 的 `InvariantClause`/`InvariantBlock` 发射单一辅助函数 `INV_<struct>`，不新增运行期不变式侧表；
   - `D440` 删除 `exprTypeSetParam` 的影子 AST 推断依赖，直接消费前端写入的 `e.ty`。
2. **`E37`（全局状态零新增）**：不新增任何模块级可变变量，**零触碰 `compiler/src/state_reset.ts`**。
3. **`E43`（导入方向守卫零违规）**：`sema/type_subst.ts`、`sema/type_names.ts`、`sema/type_id.ts` 保持零 `verify/`、零 `backend/` 导入；`runtime/jrt.ts` 新增的 `defineAssoc`/`dictOfAssoc` 仅消费纯运行期字符串/字典对象，零新增 `src/` 导入；`backend/js/` 不增加 `BACKEND_JS_WHITELIST` 条目。

---

## 3. 改什么 / 不改什么

### 3.1 改什么

1. **主线 8 项**（见 §1 矩阵）：
   - `D415`：多段模块路径泛型函数调用与移除 `gen.ts` `std::std.mem` 局部特判；
   - `D416`：`.jni` `jenny_test` 含辅助 `struct`/`enum`/`fn`/`impl` 时的模块导入上下文合并 + 按用户决策 **`Q1 = A`** 将 `jrt`（`GenOptions.testEntryOnly`）与 `C99`（`C99EntryMode.entryOnly`）双端默认统一为仅收集入口模块自身蓝图测试（默认 `true`，保留显式 `false` 全依赖开关与 AST 身份去重）；
   - `D417`：泛型类型别名作路径头调用关联函数（`verify` + `jrt` + `mono`/`C99` 三端闭环）；
   - `D418`：`jrt` 结构体构造完成点与 `pub fn` 实例方法入口/出口 `invariant` 运行期断言织入；
   - `D421` + `D414` + 退役 `T21`：中立层 `sema/type_subst.ts` 扩展原语/内建宿主关联类型投影归约（含 32/64 位 `isize`/`usize`）、`decl_index.ts` 与 `gen.ts` 接入归约器、`gen.ts`/`jrt.ts` 补齐运行期 `T.Assoc` 字典解引 `rt.dictOfAssoc`、删除 `sema/type_id.ts:676` `// TEMP(T21)`；
   - `D440`：`gen.ts:exprTypeSetParam` 优先消费 `e.ty` 根治固定返回类型标量内建方法误按 `T` 定型；
   - `D441`：`c99/emit_expr.ts`（`emitFieldExpr` / `emitCallExprInner`）与 `mono.ts` 对静态路径头改传 `substType`/`subTy`，根治类型集 `T.BITS`/`T.MIN`/`T.MAX` 等常量报 `UNRESOLVED_IDENT`；
   - `D442`：`verify/decl_check/{member_access,call_sig}.ts` + `gen.ts` + `mono.ts` + `c99/emit_expr.ts` 打通类型集全体候选共有 `Default.default()`（`T.default()`）。
2. **第 0 步显式连带修复项（满足 `implementation_sop.md §4.3` 全部 4 项门槛）**：
   - **`backend/c99/emit_stmt.ts` 补齐 `pub fn` 实例方法入口/出口 `invariant` 织入**：
     - *同触点*：本单已修改 `backend/c99/` 并落地 `D418` `jrt ↔ C99` 1:1 对齐；
     - *规范明文*：`R05 §2.2` 明确规定 `invariant`“构造完成时与任何 `pub fn` 调用前后恒成立”；
     - *小改动*：约 25～30 行，复用 `D418` 同一组正反例与 `c99/emit_expr.ts:3592` 相同 `__jn_contract_fail("invariant", ...)` 发射口径；
     - *边界可控*：零前端诊断变化（`impact-predict` 为空），避免仅在 `jrt` 织入 `pub fn` `invariant` 而在 C99 漏织反而制造新双后端分叉。
3. **测试与台账收口**：
   - 更新 `compiler/tests/c99/p1a_lower_tests.ts:304-410` 三条 `Holder.Item` 探针为三端放行并断言 `sizeof=1`/`alignof=1`/`typeid==typeid<u8>()`；
   - 按 `Q1 = A` 更新 `compiler/tests/c99/p1b_codegen_tests.ts:850-914`（默认双端对拍 1 条，显式 `entryOnly: false` 保留全依赖 2 条与菱形去重 3 条锁；不动既有语料文件 `E0339-P54/case.jn`，保证 `impact_scan` 零改动文件）；
   - 为 8 项分别补齐正反例语料（`spec_corpus`）与双后端（`jrt` + `C99` 64/32 位）常驻回归锁（纳入 `E9`/`E16`/`E49`/`E50`）；
   - 更新 `docs/ledger/compiler.md` 中 `D414`～`D418`、`D421`、`D440`～`D442` 为 `→ **已修，待独立验收**`，`T21` 为 `→ **已退役，待独立验收**`。

### 3.2 不改什么（含并行零冲突红线）

- **绝不触碰并行批 `B-20261210-ref-ownership` 独占文件**：`compiler/src/verify/ownership_checker.ts`（及其拆分目录 `compiler/src/verify/ownership/`）、`compiler/src/verify/borrow_cfg/build.ts`、`compiler/src/state_reset.ts`、`docs/tests/patch_census.py`；
- 不修改 `library/builtin/scalars.jni`、`R02`/`R17` 或实施 `P-42`（留给 `Std-Found-2b`）；
- 不修改 `library/std/` 下任何标准库业务 `.jni`/`.jn`；
- 不修改全局 `docs/tests/fuzz_seeds.json`（仅向本批次 `docs/orchestrator/batches/B-20261210-std-found-2/fuzz_seeds.json` 追加种子 `855662000`）；
- 不修改与本单 8 项无关的其他台账条目（如 `D420`、`D435`、`D437`～`D439`、`G-60`）。

---

## 4. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | 对应项 | AST 消费点与检查位置 | 失败关闭动作（绝不静默放行 / 退化） |
| :-: | :-: | :--- | :--- |
| **FC-1** | `D415` | `backend/js/gen.ts#call`（`CallExpr` 被调为任意深度 `FieldExpr`，`c.declKey !== undefined`） | 若 `this.fns.get(unameOfKey(c.declKey))` 命中泛型函数但 `e.inst?.call` 缺失或 `dictArgs.length < tps.length`，由 `genericFnLead` 报 `Unrunnable`，绝不掉入函数值路径 `staticPath(c)` 或 `rt.call` 实例方法 |
| **FC-2** | `D415` | `backend/js/gen.ts#call`（已装载 `std.mem` 与非 `std` 包） | 删除 `c.declKey === "std::std.mem:..."` 特判后，仅允许 `stdMemIntrinsicOf(c.name, pkgId) !== null && c.declKey === undefined`（官方 `std` 包内 `__jn_mem_*`）或无包装载单测兜底走 `rt.mem*`；已装载模块调用必须经 `this.fns` 走真实函数体 |
| **FC-3** | `D416` | `resolve/stamp_package.ts#stampInputs` + `backend/js/gen.ts#generate`（`BlueprintTestBlock`/`BlueprintAssert`/测试区 `StructDecl`/`EnumDecl`/`FnDecl`/`ImplDecl`） | 严格按 `fenceKind === "jenny_test"` 识别测试段，测试段单向以同文件非测试蓝图段为 `pair`；绝不让 `jenny_decl`/`.jn` 反过来引用 `jenny_test` 内的辅助声明，防止 `.jn` 私有名经测试段串键 |
| **FC-4** | `D417` | `verify/decl_check/context.ts#resolveNominalHost`（全部 14 处消费点：`CallExpr` 关联调用、`FieldExpr` 关联常量/单元变体、`ConstructExpr`、`Pattern`、`post_inst`） | 仅展开单目标值类型别名；遇到 `typeSets` / `boundAliases` 保持原名交 `member_access.ts:43-51` 报 `E0343`；遇到别名环经 `seen` 立即终止不死循环；遇到非 `TypeName` 目标（如元组/切片别名）不强行展开，继续按原规则失败关闭 |
| **FC-5** | `D417` | `sema/type_subst.ts#resolveStaticTypePathHead` + `backend/js/gen.ts#resolveOwnerName` + `backend/lower/gc_guards.ts#resolveOwnerNameInCtx` | 泛型/部分特化值类型别名展开时保持实参槽位与目标名义类型严格对齐；未匹配静态调用在 `c99/emit_expr.ts:4359` 保持失败关闭抛 `C99CodegenError` 而不掉入 `emitIdentExpr` |
| **FC-6** | `D418` | `backend/js/gen.ts#collect`（配对 `.jni`/`.jn` 合并 `StructDecl`） | `.jn` 重述 `struct` 若省略 `invariant`，严禁覆盖 `.jni` 已声明的 `InvariantClause`/`InvariantBlock`（合并保留蓝图 `invariant`） |
| **FC-7** | `D418` | `backend/js/gen.ts#construct`（栈构造、`new heap`/`new gc`/`new handle`/`new arena`、字段/数组/元组内嵌构造） | `rt.rec(...)` 产出的记录须先由 `rt.tmp(...)` 托管再调 `INV_<struct>`；任一子句为假立即抛 `J.Fault("CONTRACT_VIOLATION", ...)`，由异常拆栈自动释放刚构造对象及其已持有字段，保证 **0 泄漏** |
| **FC-8** | `D418` | `backend/js/gen.ts#emitFn`/`emitReturnCode`/`raise` 与 `backend/c99/emit_stmt.ts#emitMonoFnDef`/`emitReturnStmt`（`pub fn` 实例方法） | 非 `drop` 钩子的 `pub fn` 实例方法入口对 `self`/`mut self`/`own self` 检查 `invariant`，正常出口（及 `mut self` 的 `raise` 错误出口）对 `self`/`mut self` 检查 `invariant`（`own self` 出口不检查防读已移动槽）；违例在双端均触发 `CONTRACT_VIOLATION` |
| **FC-9** | `D421` | `sema/type_subst.ts#isConcreteAssocProj` / `tryResolveConcreteAssocProj` / `reduceTypeWithAssoc`（`TypeName`、`TypeNullable`、`TypeRef`、`TypeArray`、`TypeSlice`、`TypeTuple`、`TypeResult`、`TypeFn`、`TypeDyn`） | 仅将明确闭集内建/原语宿主（含 32/64 位 `isize`/`usize` 桶归一）与带 `declKey` 用户宿主识别为具体关联投影；类型形参 `T.Assoc` 与 `Self.Assoc` 保持 `isAbstractAssocProj = true`；无法归约或歧义在 `strict: true`（`mono`/`c99`/`layout`）下必抛 `AssocProjUnresolvedError`，严禁静默退化到宿主类型 |
| **FC-10** | `D414`/`T21` | `verify/decl_check/decl_index.ts:160`、`verify/decl_check/check.ts:1458-1504`、`sema/type_id.ts:676`、`backend/js/gen.ts:1527`（`TypeQueryExpr`: `sizeof`/`alignof`/`typeid`） | 删除 `// TEMP(T21)` 后仍保留 `evalLayout`/`canonicalTypeParts` 对残留未归约/抽象投影返回 `null` / 失败关闭；`typeid<Holder.Item>()` 归约后仍须经 `isViewType` 与 `void`/`never` 检查（例如 `type Item = str` 必报 `E0340`） |
| **FC-11** | `D421` | `backend/js/gen.ts#dictCode` + `emitImpl` + `compiler/runtime/jrt.ts#dictOfAssoc`（泛型调用实参 `T.Assoc`、多跳 `T.A.B`、复合 `Vec<T.Assoc>`） | `dictCode` 遇到抽象投影 `T.Assoc`（或 `Self.Assoc`）必发射 `rt.dictOfAssoc(...)`，严禁落入 `rt.dictOfType("Assoc")`；运行期找不到唯一 `impl` 绑定时 `rt.dictOfAssoc` 显式抛 `Unrunnable` 失败关闭 |
| **FC-12** | `D440` | `backend/js/gen.ts#exprTypeSetParam`（覆盖 `ValStmt`、`VarStmt`、`UnaryExpr`、`BinaryExpr`、`CallExpr` 接收者、`IfExpr`、`MatchExpr`、`FieldExpr`） | 优先读取前端 `e.ty` 并经 `bareTypeSetParam(e.ty)` 判定，非 `T` 返回类型一律返回 `null`；无 `e.ty` 回退分支严禁对未知/非 `Self` 返回方法盲返接收者类型集形参 |
| **FC-13** | `D441` | `backend/c99/emit_expr.ts#emitFieldExpr`（L2104）与 `mono.ts`（L1522, 1542） | 静态类型路径头必经 `ctx.substType` / `subTy` 代换后再查 `tryEmitScalarAssocConst`（按 `ctx.ptrBytes` 区分 32/64 位 `isize`/`usize` 的 `BITS`/`MIN`/`MAX`）与关联常量表；代换后确为已知类型名但成员不存在时触发既有 `STATIC_MEMBER_UNRESOLVED` 失败关闭，绝不掉入 `emitIdentExpr` |
| **FC-14** | `D442` | `verify/decl_check/{member_access,call_sig}.ts`、`backend/js/gen.ts#call`、`backend/lower/mono.ts`、`backend/c99/emit_expr.ts`（类型集静态调用 `T.default()`） | 要求候选集非空且**每一个**候选均满足 `satisfiesTrait(dc, cand, "Default", ...)`，任一候选不满足（如 `<T: i64 \| NoDef>`、`<T: i64 \| heap i64>`）仍静态报 `E0339`；禁止为未实现 `Default` 的类型集放行 |
| **FC-15** | `D416`/`Q1=A` | `backend/js/gen.ts#generate`（L681）+ `backend/c99/{context,emit_stmt,index}.ts`（`BlueprintTestBlock`/`BlueprintAssert` 收集） | 双端默认 `entryOnly = true` 仅收集入口模块自身测试块，绝不混跑依赖包测试（彻底消除下游导入 `std.cmp` 等含私有测试辅助函数模块时的 C99 编译失败）；显式 `entryOnly: false` 时双端均按 AST 对象身份去重防菱形重复执行 |

---

## 5. 探针维度、Fuzz 种子规划与撤回变异计划

### 5.1 常驻正反例与双后端对拍维度

1. **`D415`**：多段模块路径 `std.cmp.min(10, 20)`、`std.cmp.min_by`、自建两段/三段包 `foo.bar.id(42)`（无约束 + Trait 约束 + 类型集约束）、多段模块泛型函数作值 `val g: fn(i64, i64) -> i64 = std.cmp.min`、管道 `10 |> std.cmp.min(20)`、`std.mem.swap`/`replace`/`take` 经多段与短路径在 `jrt` + C99 64/32 位全绿。
2. **`D416`**：`.jni` `jenny_decl` 含 `import std.cmp`（及自建跨包模块）、`jenny_test` 含辅助 `struct`/`enum`/`impl`/`fn` + `cmp.Reverse<i64>` + `cmp.min(1, 2)`；成对同构探针（有辅助 `struct` vs 无辅助 `struct`）；按 `Q1 = A` 锁定双端默认仅跑入口模块自身测试（`d416.jni` 双端均跑 1 条且通过，`E0339-P54` 双端默认 1 条、`entryOnly: false` 2 条、菱形去重 3 条）。
3. **`D417`**：泛型别名 `pub type Rev<T> = Reverse<T>`、`pub type R2<T> = Rev<T>`（多级别名）、部分特化别名 `pub type IntPair<T> = Pair<i64, T>`、内建泛型别名 `pub type MyVec<T> = Vec<T>` 调用 `Rev.default()` / `MyVec.new()` / 固有泛型关联函数；反例：类型集/约束别名作宿主仍报 `E0343`，实参推不出仍报 `E0345`。
4. **`D418`**：`H08`（泛型类型集 `struct W<T: A \| B> { v: T; invariant need(self.v) }`）与 `H08b`（普通结构体构造违例）、`InvariantBlock` 多子句合取、`new heap`/`new gc` 构造违例（断言 0 泄漏）、`.jni` 声明 `invariant` + `.jn` 省略重述的配对继承、`pub fn(mut self)` 出口破坏 `invariant`、`pub fn(own self)` 合法消费不误报、`drop(own self)` 不误触，全部在 `jrt` 与 C99 1:1 对拍。
5. **`D421` + `D414`/`T21`**：
   - `D414`/`T21`：`sizeof`/`alignof`/`typeid<Holder.Item>()`、`sizeof<Wrap<i64>.Item>()`、多跳 `Root.N2.N3`、`sizeof<i64.Unsigned>()`、`sizeof<isize.Unsigned>()`（64 位 `8`、32 位 `4`），三端一致；反例：`type Item = str` 时 `typeid<Holder.Item>()` 仍报 `E0340`，缺失绑定仍报 `E0340`。
   - `D421`：`HasUnsigned` 为 `i8`/`i16`/`i32`/`i64`/`isize` 绑定 `type Unsigned = u8/u16/u32/u64/usize`，在 `<T: SignedInt + HasUnsigned>` 体内将 `a.to_uabs()` 传给 `<U: UnsignedInt>` 的 `gcd_u`，在 `jrt` + C99（64/32 位）全绿；多跳 `T.A.B` 字典解引正例。
6. **`D440`**：`<T: UnsignedInt>` / `<T: SignedInt>` / `<T: Int>` 内调用 `leading_zeros`、`trailing_zeros`、`count_ones`、`count_zeros`、`leading_ones`、`trailing_ones` 参与 `return`、`val`/`var` 无标注绑定、二元算术 `(T.BITS.as<isize>() - 1) - n.leading_zeros()`、一元 `-n.leading_zeros()`、链式调用，以 `u8`/`i8`/`u16`/`u32`/`u64`/`usize`/`isize` 实例化在 `jrt` + C99 64/32 位全绿。
7. **`D441`**：`<T: UnsignedInt>` / `<T: SignedInt>` / `<T: Int>` / `<T: Float>` 内读 `T.BITS` / `T.MIN` / `T.MAX` / `T.EPSILON` / `T.INFINITY`，以全部定宽整数、`isize`/`usize`、`f32`/`f64` 实例化在 `jrt` + C99 64/32 位对拍全绿。
8. **`D442`**：`<T: Int>` / `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Float>` / `<T: Numeric>` 及 `<T: S1 \| S2>`（双 `impl Default`）调用 `T.default()`，双后端 64/32 位全绿；反例：`<T: i64 \| NoDef>` 调 `T.default()` 仍报 `E0339`。

### 5.2 Fuzz 种子规划（实施阶段执行）

- 批次号段：`[855662000, 855663000)`（[`docs/orchestrator/batches/B-20261210-std-found-2/fuzz_seeds.json`](../../orchestrator/batches/B-20261210-std-found-2/fuzz_seeds.json)，当前 `allocations: []`）；
- 已核对全局 [`docs/tests/fuzz_seeds.json`](../../tests/fuzz_seeds.json) 的 `historical_used_seeds` 与 `allocations`，确认 `855662000` 未使用；
- 实施阶段将分配种子 **`855662000`** 追加至批次表（`phase: "IMPLEMENTING"`），运行 `node tools/fuzz.ts --n 3000 --seed 855662000 --show 0`，绝不修改全局 `docs/tests/fuzz_seeds.json`。

### 5.3 撤回变异自证计划（`/tmp` 导出副本，至少 6 刀）

1. 撤回 `decl_index.ts:160` 关联投影归约接入 → `D414` `sizeof<Holder.Item>()` 探针变红；
2. 撤回 `gen.ts` `INV_<struct>` 织入 → `D418` `H08`/`H08b` 与 `pub fn` 违例探针变红；
3. 撤回 `sema/type_subst.ts` 原语具体投影识别（或 `gen.ts` `dictOfAssoc`） → `D421` 标量投影探针变红；
4. 撤回 `gen.ts#exprTypeSetParam` 优先读 `e.ty` → `D440` `ilog2(u8)` 探针变红；
5. 撤回 `c99/emit_expr.ts:2104` `ctx.substType` → `D441` `T.BITS` C99 探针变红；
6. 撤回 `member_access.ts:58` / `call_sig.ts:1581` `Default` 类型集检查 → `D442` `T.default()` 探针变红。

---

## 6. `impact-predict`

经全仓 `grep` 扫描 `compiler/tests/spec_corpus/`、`library/` 与 `benchmarks/`，现有语料中无触发 `D414`（`sizeof`/`alignof`/`typeid` 具体关联投影）、`D417`（泛型类型别名关联调用）或 `D442`（类型集 `T.default()`）的反例文件（`D414` 原 3 条探针位于 TS 测试 `compiler/tests/c99/p1a_lower_tests.ts`，不属 `impact_scan` 扫描范围）。因此预期现有语料零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

> **已拍板裁定记录（2026-12-10，决策单 [`T-20261210-std-found-2a-generics-invariant_Q1.md`](../../orchestrator/batches/B-20261210-std-found-2/decisions/T-20261210-std-found-2a-generics-invariant_Q1.md)，提交 `724d0eb8`）**：
> - **`Q1`（`D416` `jenny run`/`jenny test` 蓝图测试默认收集口径）→ 选 A**：`jrt`（`GenOptions.testEntryOnly`）与 `C99`（`C99EntryMode.entryOnly`）双端统一默认 **`true`**（仅收集入口模块自身的 `BlueprintTestBlock` / `BlueprintAssert`），保留全依赖可选开关（`false`，按 AST 身份去重），并同步更新 `p1b_codegen_tests.ts:850-914` 默认断言为 1 条（显式 `entryOnly: false` 保留 2 条与菱形 3 条回归锁）。

---

## 请验收线确认项

1. **连带修复 `backend/c99/emit_stmt.ts` 补齐 `pub fn` 实例方法入口/出口 `invariant` 织入（满足 `implementation_sop.md §4.3` 四项门槛）**：
   - *依据*：`R05 §2.2` 明确规定 `invariant` 在构造完成时与任何 `pub fn` 调用前后恒成立；`6a239535` 实测 `c99/emit_expr.ts:3591` 仅在构造完成点织入，`c99/emit_stmt.ts` 尚未在 `pub fn` 入口/出口织入（`pub fn corrupt(mut self)` 改坏 `self.x = -5` 返回 `-5`）。若本单只给 `jrt` 织入 `pub fn` `invariant` 而不补齐 C99，会引入新的双后端分叉。拟按 §4.3 同单补齐（约 25～30 行，零前端诊断变化，复用同一组双后端用例）。
2. **`D415` 移除 `std::std.mem` 特判的兼容边界**：
   - *依据*：交接单第 1 项要求移除 `gen.ts` 仅针对 `std::std.mem` 的局部特判。经核查，`tests/mem_and_traits/run_tests.ts:44` 与 `tests/runtime/exec_tests.ts:5526, 5883` 采用单文件内联 `load(inputs)`（未通过 `loadPackage` 装载 `library/std/mem/mod.jn`，故 `c.declKey === undefined` 且 `this.fns` 不含 `std::std.mem:swap`）。拟彻底删除 `c.declKey === "std::std.mem:..."` 硬编码特判，让所有已装载 `std.mem` 的多模块/CLI 调用统一走通用多段模块函数分派进入 `library/std/mem/mod.jn`（其内部 `__jn_mem_*` 走 `stdMemIntrinsicOf`），仅在 `c.declKey === undefined` 且 `this.fns` 无该声明时保留无包单文件内联测试的 `rt.mem*` 兜底。
3. **`D421` 原语关联投影在 32/64 位 `isize`/`usize` 下的宿主匹配口径**：
   - *依据*：`R03 §1.5 IT-6` 规定 `isize`/`usize` 为透明平台字长别名，匹配按当前 `targetPtrBytes` 展开。拟在 `sema/type_subst.ts#tryResolveConcreteAssocProj` 查询 `byHeadAndAssoc` 时按 `targetPtrBytes`（8B→`i64`/`u64`，4B→`i32`/`u32`）双向兼容匹配 `isize`/`usize` 与对应定宽整数宿主，使 `impl HasUnsigned for i64`（及 `i32`）自动覆盖 `isize.Unsigned` 的 64/32 位归约。

---

## 需留意事项（告知）

1. **业务裁定补记（`Q1 = A`，`724d0eb8`）**：经用户拍板，`jenny run <entry.jni>` 与 `jenny test <entry.jni>` 在 `jrt` 与 `C99` 双端统一默认切换为仅收集入口模块自身的 `BlueprintTestBlock`/`BlueprintAssert`（`entryOnly = true`），保留显式 `entryOnly: false`（`jrt` 侧 `testEntryOnly: false`）全依赖模式及 AST 对象身份去重，同步更新 `p1b_codegen_tests.ts:850-914` 默认断言为 1 条；`jrt` 与 C99 共用同一入口文件集定义（`resolve/stamp_package.ts#entryFilePathsOf` 与 `check_file.ts` `entryBlueprintFiles` 同源，禁止 `inputs[0]` 启发式）。
2. **`D418` 连带补齐 C99 `pub fn` 实例方法入口/出口 `invariant` 织入与配对 `.jni` 继承**：基线 C99 仅在结构体构造点织入 `invariant`，且 `.jn` 重述 `struct` 会覆写丢失 `.jni` 的 `invariant`；本单已按 `implementation_sop.md §4.3` 同单补齐并通过单一中立判定 `sema/type_subst.ts#structInvariantWeavePolicy` 保证 `jrt ↔ C99` 1:1 对齐；同时核实 `requires`/`ensures` 在双端均无 release 擦除开关，故 `invariant` 严格沿用同一契约口径（不设第二套开关）。
3. **`D415` 未装载单文件内联测试兼容说明（实施 SOP §4.1）**：`backend/js/gen.ts#call` 已彻底删除 `std::std.mem` 与 `"std"`/`"mem"` 字面串硬编码，所有已装载多模块调用经 `c.declKey` 直达 `library/std/mem/mod.jn`（其体内 `__jn_mem_*` 走 `stdMemIntrinsicOf`）；仅保留结构性无包单文件内联回退（`c.declKey === undefined && !this.fns.has(name)` 且为未解析裸名或未装载导入根/别名）以兼容 `tests/mem_and_traits/run_tests.ts` 与 `tests/runtime/exec_tests.ts:5526,5883`（属既有测试夹具兼容，非编译器热补丁；待单文件测试统一接入 `loadPackage` 后可一并移除）。
4. **基线 E49 发现的试探性路径与标量常量边界**：扩展 `isConcreteAssocProj` 覆盖封闭内建具体宿主后，`mono.ts` 与 `c99/emit_expr.ts` 试探性将 `f64.NAN.is_nan()` 的接收者 `f64.NAN` 当静态类型头解析会误触发 `ASSOC_PROJ_UNRESOLVED`；已通过试探性调用传入 `strictAssoc = false` 且在 `c99/emit_expr.ts` 遇到未归约 `isConcreteAssocProj(hostTy)` 时直落实例方法路径根治，全部真实类型位维持严格失败关闭。
5. **`TEMP(T21)` 正式退役**：全仓 `git grep "TEMP(T" compiler/` 实测为 **0**，剩余活跃临时措施清零。
6. **第 1 轮返工范围边界与中立收口**：`bpDeclForInv`（`c99/emit_stmt.ts#emitMonoFnDef`）与 `gen.ts#emitFn` 现统一通过中立层 `sema/type_subst.ts#lookupMethodBlueprintDecl` 仅按 `${ownerKey}.${fnName}` 查找实例方法蓝图声明，彻底消除跨模块同名顶层 `pub fn` 对私有方法不变式判定的串扰；验收线另行登记的基线既有缺陷 `D443`（`emit_stmt.ts#collectFnContracts` 裸名回退）按验收清单要求保持未触碰，留待后续专单处理。

---

## 流程摩擦

无（前序轮次已上报的 `rg` 未安装摩擦不重复上报）。

---

## 实施记录（编码阶段 `IMPLEMENTING`）

### 1. G2 先红后绿基线实测

在未修改任何编译器源码的 `beef2b96` 基线上先落 8 条 `spec_corpus` 语料与 15 项双端回归套件 `compiler/tests/c99/std_found_2a_tests.ts`：
- `spec_corpus` 新增 8 条：3 条正例全红（`E0340-P7` 报 `E0340,E0344`；`E0339-P64` 报 `E0339,E0348`；`E0348-P6` 报 `E0348`），5 条反例防线命中预期码（`E0340-N14/N15/N16` 报 `E0340`；`E0339-N219` 报 `E0339`；`E0343-N10` 报 `E0343`）。
- `std_found_2a_tests.ts`（15 项）：基线 **1 / 15 通过、14 / 15 失败**（仅 `D415_std_mem_swap_replace_take_dual` 因旧 `std::std.mem` 硬编码特判通过）。

### 2. 第 0 步核对补充（#1～#9）逐条处置结论

| 核对项 | 实施处置与落点 |
| :-- | :-- |
| 1（`D418` 单一判定） | `compiler/src/sema/type_subst.ts#structInvariantWeavePolicy`（使用 `isDropHook`/`hostOfImpl`），`backend/js/gen.ts` 与 `backend/c99/emit_stmt.ts` 共用，trait impl 省略 `pub` 不编织 |
| 2（`D415` 删 `std::std.mem` 特判） | `backend/js/gen.ts#call` 删除 `std::std.mem` 与 `"std"`/`"mem"` 字面串；已装载多模块走 `c.declKey` → `this.fns` → `emitGenericFnCall`；结构性回退仅在 `c.declKey === undefined && !this.fns.has(name)` 生效；双向回归 `mem_and_traits`（11/11）+ `exec_tests`（201/201）+ `D415_std_mem_swap_replace_take_dual` 全绿 |
| 3（`isize`/`usize` 32/64 位归一） | `sema/type_subst.ts#tryResolveConcreteAssocProj` 按 `targetPtrBytes`（8→`i64`/`u64`、4→`i32`/`u32`）双向扩展 `headKeys`；`std_found_2a_tests` 覆盖 64/32 位 `sizeof`/`typeid<isize.Unsigned>()` 与 `gcd_signed` |
| 4（全仓 `declSegs!` 清理） | 全仓改用 `concreteAssocProjDeclSegs` / `concreteAssocProjHostName`：`sema/type_subst.ts:872`、`sema/drop_eff.ts:506`、`verify/decl_check/context.ts:211,398,488`、`decl_index.ts:609,688`、`decl_rules.ts:114`、`bounds.ts:1378`、`type_utils.ts:250`、`ctfe.ts:489,670`、`verify/gc/gc_cycle_graph.ts:140`、`frontend/blueprint_signature.ts:156`；实测 `grep -rn "declSegs!" compiler/src/` = **0** |
| 5（封闭内建具体宿主集） | `sema/type_subst.ts` 动态由 `NOMINAL_BUILTIN_TYPES` + `BUILTIN_TYPES`（去泛型实参并排除 `void`/`never`/`literal`/`BUILTIN_TRAITS`/`INTERNAL_BUILTIN_TYPES`/`BUILTIN_TYPE_SET_ALIASES`）+ `BUILTIN_ERRORS_ALL` + `Object.keys(BASE_BUILTIN_INDEX.decls.structs)` 派生，零手写名单；排除 `Self`、类型形参与模块前缀 |
| 6（`D416` `jrt` 入口判定同源 + 门禁基线扫描） | `resolve/stamp_package.ts#entryFilePathsOf` 与 `check_file.ts` `entryBlueprintFiles` 同源，透传至 `jenny_cli.ts`、`c99_diff.ts`、`tools/std_test/runner.ts` 与 `gen.ts`（`GenOptions.testEntryOnly` 默认 `true`，无 `inputs[0]` 启发式）；全扫 `tools/`、`compiler/tools/`、`compiler/tests/`：除 `p1b_codegen_tests.ts:850-914`（已按 Q1=A 更新默认 1 条 + 显式 `entryOnly:false` 2/3 条）外，`c99_diff.ts:2897` 原本即按 `entryBlueprintFiles` 判入口测试，其余工具零依赖全依赖测试计数 |
| 7（`D418` 契约擦除口径 + `pub fn` 互调探针） | 核查 `gen.ts:2062,2619` 与 `c99/emit_stmt.ts:1734,1982` 均无 `--release` 擦除开关，`invariant` 严格保持一致（零第二套开关）；`std_found_2a_tests` 补 `D418_release_erasure_parity_with_contracts`（Debug 与 C99 `release:true` 与 `requires` 同口径）与 `outer_calls_inner -> add_good -> get` `pub fn` 互调探针 |
| 8（`D421` 运行期字典复用匹配 + 泛型 impl / FC-11 探针） | `runtime/jrt.ts#defineAssoc`/`dictOfAssoc` 复用 `dictNode`/`normHead`/`selectDef`/`implDictsOf`，缺失抛 `Unrunnable`；`std_found_2a_tests` `D421_generic_impl_assoc_dict_deref_dual` 覆盖 `impl<T: Score> Boxed for Wrap<T> { type Inner = T }` 静态方法 `U.tag()` 解引用与直接 `dictOfAssoc` 缺失绑定 `Unrunnable` 断言 |
| 9（7 刀撤回变异含 `Q1=A`） | 导出副本实跑 M1～M7 全部 **7/7 KILLED**（含 M7 撤回 `jrt` `testEntryOnly` 默认值同时令 `std_found_2a_tests` 与 `p1b_codegen_tests` 双红） |

### 3. 失败关闭（FC-1～FC-15）逐条落实对照表

| 编号 | 落实文件与符号 | 验证覆盖 |
| :-- | :-- | :-- |
| FC-1 | `backend/js/gen.ts#call`（仅已解析 `c.declKey` 且在 `this.fns` 走直调；未解析多段路径不误入） | `D415_*` + M1 |
| FC-2 | `backend/js/gen.ts#call`（无 `std::std.mem` 字面串特判；已装载 `std.mem` 走 `library/std/mem/mod.jn`） | `D415_std_mem_*` + `mem_and_traits` + `exec_tests` |
| FC-3 | `resolve/stamp_package.ts#stampInputs`（`testSegs` 单向可见 `jenny_decl`，不反向泄漏 `.jn` 私有项）+ `entryFilePathsOf` | `D416_*` + `p1b_codegen_tests` + M2/M7 |
| FC-4 | `verify/decl_check/context.ts#resolveNominalHost`、`gen.ts#resolveOwnerName`、`gc_guards.ts#resolveOwnerNameInCtx`（排除 `typeSets`/`boundAliases`） | `E0343-N10` + `E0348-P6` + M3 |
| FC-5 | `sema/type_subst.ts#resolveStaticTypePathHead`（部分特化泛型别名先追名义宿主再挂 `implArgs`） | `D417_generic_type_alias_assoc_fn_dual` |
| FC-6 | `sema/type_subst.ts#structInvariantWeavePolicy`（显式 `pub`、非 `drop`、实例方法、`own self` 不检出口、`mut self` 检 `raise`/`?`） | `D418_pub_fn_*` + M4 |
| FC-7 | `backend/js/gen.ts#construct`（`rt.tmp` 托管后验 `INV_<struct>`，`rt.take` 移回，`new heap`/`new gc` 违约 0 泄漏） | `D418_construct_*`（ASan+UBSan+LSan / jrt 活块审计） |
| FC-8 | `backend/js/gen.ts#collect` + `backend/c99/context.ts`（`.jn` 省略 `invariant` 时继承配对 `.jni` 不变式） | `D418_pub_fn_entry_exit_drop_trait_nested_and_jni_merge` |
| FC-9 | `sema/type_id.ts#evalLayout`、`verify/decl_check/check.ts:1485`（抽象/未归约投影 `sizeof`/`alignof`/`typeid` 失败关闭 `E0340`） | `E0340-N15` + `E0340-N16` |
| FC-10 | `verify/decl_check/check.ts:1480`（`typeid` 对归约后视图类型 `str` 仍报 `E0340`） | `E0340-N14` |
| FC-11 | `runtime/jrt.ts#dictOfAssoc`、`backend/js/gen.ts#dictCode`（缺失绑定抛 `Unrunnable`；未归约具体投影返 `null`） | `D421_generic_impl_assoc_dict_deref_dual` |
| FC-12 | `backend/js/gen.ts#exprTypeSetParam`（优先信任 `e.ty` 并硬化未定型 `CallExpr` 固定返回检查） | `D440_*` + M6 |
| FC-13 | `backend/lower/mono.ts:241,1382,1522,1542,1687`、`backend/c99/context.ts:1109`、`backend/c99/emit_expr.ts:2104,4277,4365`（真实类型位维持 `strictAssoc=true`，仅试探性静态头放行标量常量） | `D441_*` + `core_tests` C01/C12 |
| FC-14 | `verify/decl_check/member_access.ts:58`、`call_sig.ts:1592`（存在未实现 `Default` 候选时仍报 `E0339`） | `E0339-N219` |
| FC-15 | `backend/js/gen.ts#call`（`T.default()` 经 `__td` 动态分派）+ `mono.ts:1720`（静态 `default` 登记派生 `Default`） | `D442_*` + `E0339-P64` |

### 4. 提交清单与 SOP §4.1 性质声明

- **提交 1**：`2961248a` `[agy-code] feat(compiler): Std-Found-2a 泛型、结构体不变式与类型集清障 8 项根治`（全部 8 项为根本解决，零新增 `// TEMP(...)`；退役 `T21`）。
- **提交 2**：`a38d3ed0` `[agy-code] fix(compiler): 试探性静态路径头不误把标量常量（f64.NAN）当关联投影与语料标注收口`（根本解决 `mono.ts`/`c99` 试探性表达式静态头与标量常量边界 + 语料 `// exec: driver` / 显式返回类型）。
- **提交 3**：文档、批次 fuzz 种子表与台账更新（本提交，严格仅含 `docs/` 文件，零代码改动，PREFLIGHT 复用 `a38d3ed0` `verify` 入账）。
- **`patch_census` 实测（`a38d3ed0` vs `develop`）**：`S=98 F=38 T=6 R=215 W=161 K=54(+1) G=13`（仅 `K +1`，零新增 `S`/`F`/`T`/`R`/`W`/`G` 补丁标记，`TEMP(T*) = 0`）。

### 5. 提交态全量实测数字（基于提交 `a38d3ed0`）

1. **`node tools/orchestrator.ts verify`**：✅ **通过**（耗时 `290.9s`，主控已入账）：
   - `preflight`：通过（`impact_scan` 0 预期外变化；`patch_census` `S=98 F=38 T=6 R=215 W=161 K=54(+1) G=13`；`formal/` 未触及跳过）
   - `regress`：**50 / 50 通过**（含 `E16` 规范语料 `3230` 条 `run 3208/3208` `128/128` 码、`E19` `tsc 0 错误`、`E20` `exec_tests 201 passed`、`E23` 差分 `0/0` 健全性缺陷、`E24` 模糊 `0/0`、`E34` 能力缺口跳过 `0`、`E37` 状态登记 `16/16`、`E43` 导入守卫 `0` 违规、`E49` `c99_abi_lower_tests 15/15`〔含 `T15 std_found_2a_tests 15/15`、`T12 p1a_lower_tests 63/63`、`T13 p1b_codegen_tests 47/47`、`T09 core_tests 13/13`〕、`E50` C99-3 黄金差分 `75/75 + GCC` 全绿）
   - `regress --catalog`：**一致**
2. **`cd compiler && node tools/spec_corpus.ts --cross-check`**（因触及 `jenny_cli.ts`）：✅ **通过**，`3230 条 × 5 遍 + CLI 壳抽检 16 条差异 0`（`49.5s`）。
3. **批次新种子 Fuzz（`docs/orchestrator/batches/B-20261210-std-found-2/fuzz_seeds.json` 登记种子 `855662000`）**：
   - `cd compiler && node tools/fuzz.ts --n 3000 --seed 855662000 --show 0`：变异体 `2036`（跳过 `964`），接受 `326`（干净 `248` / 未验证 `78`），**健全性缺陷 `0`（内存）/ `0`（类型）**，**审计缺陷 `0`**，R5b 不可达语句变多 `0`。
4. **7 刀撤回变异（`/tmp` `git archive HEAD` 导出副本实跑）**：**7 / 7 KILLED**：
   - M1（撤回 `gen.ts#call` 多段 `declKey` 直调）：`std_found_2a_tests` 变红
   - M2（撤回 `stamp_package.ts` `testSegs` 识别）：`std_found_2a_tests` 变红
   - M3（撤回 `context.ts#resolveNominalHost` 泛型别名展开）：`E0348-P6.jn` 变红
   - M4（撤回 `type_subst.ts#structInvariantWeavePolicy`）：`std_found_2a_tests` 变红
   - M5（撤回 `type_subst.ts#concreteAssocProjDeclSegs` 内建具体宿主分支）：`E0340-P7.jn` 变红
   - M6（撤回 `gen.ts#exprTypeSetParam` `D440` 修复）：`std_found_2a_tests` 变红
   - M7（撤回 `gen.ts` `testEntryOnly` 默认 `true`）：`std_found_2a_tests` 与 `p1b_codegen_tests` **双红**
5. **额外自检**：`git grep "TEMP(T" compiler/` = **0**；`grep -rn "declSegs!" compiler/src/` = **0**；`tests/mem_and_traits/run_tests.ts` **11 / 11 通过**；并行批次红线文件零改动。

### 6. 没做 / 交接

- 状态：**🔎 自检通过，待独立验收**。
- 交接独立验收线重点复核：
  1. `D414`–`D418`、`D421`、`D440`–`D442` 8 项根治及 `T21` 退役（全仓 `TEMP(T*) = 0`）；
  2. `Q1 = A` 双端默认 `entryOnly = true` 与显式 `entryOnly = false` 全依赖菱形去重；
  3. 32 位原生宿主真机编译运行（当前 Linux arm64 宿主无 32 位链接器，本单已实测 32 位前端 check + 中立 layout/typeid + C99 32 位代码生成）。

---

## 返工记录（第 1 轮）

### 1. 返工根因与范围（根本解决）

验收报告指出 `D418` 在 C99 连带织入中存在 1 处 `jrt ↔ C99` 行为分叉：`compiler/src/backend/c99/emit_stmt.ts#emitMonoFnDef` 解析 `bpDeclForInv` 时，先查 `${ownerKeyForInv}.${inst.decl.name}`，未命中时错误回退到裸名 `ctx.blueprintContracts.get(inst.decl.name)`；当另一模块 `.jni` 存在同名带契约的顶层 `pub fn`（如 `pub fn shift`）时，结构体私有方法 `Pt2.shift` 会被误判为 `pub` 并织入 `invariant`（探针 `pkg5_d418_c99_private_method_regression` 中 `jrt` 返回 `-9496`，C99 误报 `CONTRACT_VIOLATION`）。

本轮按返工清单 1～3 根本解决（不触碰基线既有且范围外的 `D443` `collectFnContracts`）：
1. **中立层单源收口（根本解决）**：在 `compiler/src/sema/type_subst.ts` 新增 `lookupMethodBlueprintDecl<T>(blueprints, ownerKey, fnName)`（紧邻 `structInvariantWeavePolicy`），实例方法严格仅查 `${ownerKey}.${fnName}`、永不回退裸名；`compiler/src/backend/c99/emit_stmt.ts#emitMonoFnDef`（`bpDeclForInv`）与 `compiler/src/backend/js/gen.ts#emitFn` 两端同步改调该中立函数，保证实例方法蓝图声明查找语义 1:1 同源。
2. **双端常驻回归锁（`compiler/tests/c99/std_found_2a_tests.ts`，15 → 17 项；`c99_abi_lower_tests.ts` `T15` 标签同步更新）**：
   - `D418_private_method_no_bare_name_blueprint_collision`：按探针 `pkg5` 形态构造多模块包（另一模块 `.jni` 声明带 `requires` 的 `pub fn shift`，入口带 `invariant` 的结构体 `Pt2` 私有方法 `shift` 中途破坏不变式、`pub fn` 收尾恢复），断言 `jrt` 与 C99 均返回 `-9496`；
   - `D416_Q1A_pkg_non_entry_module_entry_only_parity`：按探针 `pkg6` 形态构造包根 `demo6.jni`（2 条蓝图测试）+ 子模块 `sub/mod.jni`（1 条 `"sub twice"`），对 `jenny test demo6.jni`（双端均跑 2 条）与 `jenny test sub/mod.jni`（双端均只跑 `"sub twice"` 1 条）做双端条数与标题断言，锁住 `entryFilePathsOf` 与 `check_file.ts#entryBlueprintFiles` 等价性。
3. **台账与文档闭环**：更新 `docs/ledger/compiler.md` `D418` 状态轨迹、本任务日志与交接单 `## 完成情况汇总（返工）`。

### 2. G2 先红后绿实测

- **先写用例跑红（修复代码前，仅含 2 条新回归）**：`std_found_2a_tests.ts` 实测 **16 / 17 通过、1 失败**——仅 `D418_private_method_no_bare_name_blueprint_collision` 精准变红（`jrt` 返回 `-9496`，C99 退出码 `1`，stderr 报 `CONTRACT_VIOLATION at demo5.jn:6:13: invariant`）。
- **修复后跑绿（提交 `9d3027ca`）**：
  - `npm run typecheck`：**0 错误**；
  - `std_found_2a_tests.ts`：**17 / 17 通过**（`9895ms`，`san=address+undefined`）；
  - `lower_import_guard.ts`：**44 个文件，0 违规，40/40 自检通过**；
  - 验收留出探针 `pkg5_d418_c99_private_method_regression` 经 `dual.ts` 复核：`main_check | check=0 | jrt=pass:-9496 | c99=0:-9496`。

### 3. 返工提交清单与提交态实测数字（基于代码提交 `9d3027ca`）

- **返工代码提交**：`9d3027ca` `[agy-code] fix(compiler): D418 返工收口实例方法蓝图查表去裸名回退并补非入口模块 Q1=A 回归锁`（5 files changed, +195/-7，根本解决，零新增 `// TEMP(...)`；本轮未触及 `E16X_FULL_TRIGGERS` 文件）。
- **返工文档提交**：本提交（严格仅含 `docs/ledger/compiler.md`、任务日志与交接单，零代码变动，PREFLIGHT 复用 `9d3027ca` `verify` 入账）。
- **提交态实测数字（基于 `9d3027ca`）**：
  1. **`node tools/orchestrator.ts verify`**：✅ **通过**（耗时 `294.7s`，主控已入账）：
     - `preflight`：通过（`impact_scan` 预期外变化 **0**；`patch_census` `S=98 F=41 T=5 R=214 W=161 K=32(+1) G=13`；`formal/` 未触及跳过）；
     - `regress`：**50 / 50 通过**（含 `E49` `T15 std_found_2a_tests 17/17`）；
     - `regress --catalog`：**一致**。
  2. **撤回变异 M8（`/tmp` `git archive HEAD` 导出副本实跑）**：将 `c99/emit_stmt.ts#emitMonoFnDef` 的 `bpDeclForInv` 撤回至旧逻辑（加回 `?? ctx.blueprintContracts.get(inst.decl.name)`）→ `std_found_2a_tests.ts` 精准变红（**M8 KILLED**）。
  3. **状态**：🔎 **自检通过，待独立验收**。
