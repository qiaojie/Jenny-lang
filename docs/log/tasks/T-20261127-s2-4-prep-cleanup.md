# T-20261127-s2-4-prep-cleanup：S2.4 前编译器清障——`D127` + `D232` 泛型实例化后复查（含函数体，唯一入口）、`D289` + `D291` `jrt` 闭包调用代码生成

- **Agent：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收（用户决策 Q1 选 A 已确认 5 处 `docs/tests/` 历史反例探针变化并更新 `impact-predict`，`preflight` 全部 8 项通过）
- **来源：** [交接单](../../handoff/T-20261127-s2-4-prep-cleanup.md)、[排雷文档](../../plan/archive/2026-11-26_wave2_gc_readiness.md) `W2-16` / `§9.2 Q8`、台账 [`D127`](../../ledger/compiler.md#d127) / [`D232`](../../ledger/compiler.md#d232) / [`D289`](../../ledger/compiler.md#d289) / [`D291`](../../ledger/compiler.md#d291)
- **分支和起点：** `orch/T-20261127-s2-4-prep-cleanup`，基准 `HEAD` = `70900f3d`（对照 `origin/develop`）

---

## 0. 结构设计卡（第 0 步）

> 本单触发[实施 SOP](../../rules/implementation_sop.md) §4.2（跨阶段合并/消除多处平行的实例化后检查与 `typeid` 旁路，收敛为唯一入口；以及 `gen.ts` 消除残缺 `TypeFn` 字段特判并统一函数值调用路径）。两组根因无关，实施时各做一次独立提交。

### 0.1 基准现状与根因定位（`HEAD` `70900f3d` 实测）

#### 第一组：`D127` + `D232`（泛型实例化后复查缺失与漏判）

当前编译器里，实例化后复查**分裂在 3 处残缺实现**，无一复查函数体，且均漏判 `D232` / `TreeOnly` / 嵌套实例化：

1. **`compiler/src/verify/decl_check/bounds.ts:968-986, 1290-1312`（`checkErrorDeclsAndTypeTree` → `walkTypes`）**：
   - 仅从当前文件 `dc.in.file.items` 收集 `StructDecl` / `EnumDecl` / `TypeAliasDecl` 到局部表 `generics`，**未覆盖配对 `.jni` / 导入模块中的泛型声明**；
   - 第 973/976/985 行用唯一名 `uOf(dc, d.name)` 存表，第 1290 行却用裸末段名 `generics.get(head)` 查表（跨模块/模块限定路径不匹配）；
   - 仅调用 `nestedRefAfterSubst`，不查 `TreeOnly` 进 `handle`（`E0335`）、`DomainBound` 进 `ThreadLocal`（`E0713`），也不对代入后出现的新泛型实例化（如 `Wrap<handle S>` 内部字段 `n: N<T>`）递归复查。
2. **`compiler/src/verify/decl_check/type_utils.ts:396-446`（`nestedRefAfterSubst`）**：
   - `TypeNullable` 分支（`:432-437`）**只检查 `inner.ctor === "borrow"`**，完全遗漏 `handle U`（弱柄，非 `own`）、`arena U` / `arena(mut) U` / `arena []U` / `arena(mut) []U` / `arena str`、`gc(weak) U` 与 `dyn P`（`TypeDyn`）——导致 `v01_opt_handle.jn`、`v02_opt_dyn.jn`、`N<arena S>`、`N<gc(weak) S>` 全部零诊断漏报；
   - `TypeRef` 分支（`:405-424`）未检查非 `heap`/`gc` 引用构造器代入 `dyn` / `fn`（如 `type HA<T> = handle T` 代入 `HA<dyn Sh>`）。
3. **`compiler/src/verify/decl_check/operators.ts:225-238`（`instantiateSig`）**：
   - 仅对签名 `[...paramPats, retPat]` 调 `nestedRefAfterSubst`，**完全不遍历函数体 / 闭包体**——导致 `r06_body_opt_borrow.jn`、`g1_body_opt_*`、`g1_closure_opt_handle`、`a8_body_only` / `a8_body_opt` 漏报；
   - 泛型 `impl<T> W<T>` 上的非泛型方法（`m.typeParams.length === 0`，`operators.ts:310`）与 `selProv !== null && am.typeParams.length === 0` 的泛型关联函数（`call_sig.ts:547`）根本不进 `instantiateSig`，完全跳过实例化后复查；
   - 泛型算符（`operators.ts:342` `opCallOf`）亦不触发实例化后复查。
4. **`compiler/src/verify/decl_check/context.ts:50, 134-143, 467-483` + `check.ts:1173, 1200-1205`（`fnTypeidParams` 旁路）**：
   - 单独开了一张 `DeclCheckInputs.fnTypeidParams` 侧信道表，且仅在 `check.ts:1164-1208` 对直接 `IdentExpr` 自由函数调用且形参为裸 `T` 的值实参检查 `typeid<T>()`——导致显式 `tid<str>()`（`h12_typeid_view_neg.jn` 第 9–10 行）、`impl` 方法 `c.tid<str>()`、泛型转手 `outer<str>()` 全部漏报。

#### 第二组：`D289` + `D291`（`jrt` 闭包调用代码生成缺陷）

1. **`D289` 根因（`compiler/src/backend/js/gen.ts:4248-4253`）**：
   - `call()` 在 `c.kind === "FieldExpr"` 方法分派分支末尾仅写了 `this.memberTy(recvDeclTy, c.name)?.kind === "TypeFn"`：
     - 结构体字段为 `heap fn(...)`（AST 为 `TypeRef(ctor="heap", inner=TypeFn)`）、`gc fn(...)`（未来 S2.4）、类型别名 `type Cb = heap fn(...)`、`Box<heap fn(...)>` 泛型字段或窄化后的 `heap? fn(...)` 时均不命中，落入第 4282 行 `rt.call(recv, "f", ...)` 报 `illtyped  jrt：未定义的方法 rec.f`；
     - **附带双求值缺陷**：第 4211 行已执行 `recv = this.gplace(c.target)`，第 4251 行对栈 `fn` 字段又执行 `this.gp(c).code`（再次 `this.gplace(c.target)`）。实测 `u4_rvalue_stack_fn_holder.jn`（`mk_h(mut c).f(5)`）因 `mk_h` 被求值两次导致 `assert(c == 1)` 失败！
   - 对照：`decl_check/check.ts:1138-1141` 在类型检查阶段已经把函数值被调者（含 `TypeFn` 与 `TypeRef(inner=TypeFn)`，别名已展开、字段窄化已反映）的 `ty` 写在了 `e.callee.ty` 上。
2. **`D291` 根因（`compiler/src/backend/js/gen.ts:4297-4304`）**：
   - 函数值调用分支第 4298 行写 `const fv = this.gp(c).code;` 而非 `const fv = this.gplace(c);`：
     - 当 `c` 是右值表达式（`mk(k)`、`a.mk(k)`、`fac.get_f()`、链式 `mk(1)(2)`、`new heap fn(...)`）时，`gp(c)` 返回 `{ code: "$t...", isPlace: false }`，**未放入 `rt.tmp(...)` 语句级临时槽**（对照第 4211 行右值接收者与第 4342 行 `arg` 均走 `gplace` → `rt.tmp`）；
     - 因此语句出口 `rt.tend($m, st)` 及 `return` / `?` / `raise` 经 `rt.unwindTo` → `rt.exit` → `rt.tend` 时均不析构该 `heap fn` 盒，导致 `[LEAK] box fn`。
     - 而 `rt.callFn(f0, args, site)`（`compiler/runtime/jrt.ts:5328`）首行即 `const f = this.val(f0, site)`，原生支持 `Loc`（读槽不消费）与 `Val`；`dropValue`（`jrt.ts:2177`）对栈 JS 函数为无操作、对 `box(hfn)` 逆序析构捕获环境并释放堆块。

---

### 0.2 触点扫描与流水线逐阶段核对（确认零新增平行状态表）

#### 涉及规范条款（不改规范）
- `next/00 §1.7`（`E0301` / `E0302` / `E0331` / `E0353`）与 `§1.7.1`（构造器组合矩阵、外层 `?` 规则与第 3 条 `E0305`）；
- `next/01 §3.1 第 4 条`、`§4.1 第 4 条`（两阶段良构谓词：`TreeOnly`、`DomainBound`、`E0305`、`typeid<T>()` 的 `E0340`、及预留给 S2.4 的 `E0213`）；
- `next/01 §2.2`（`typeid<T>()`）、`next/05 §5.3`（`TreeOnly` 非树宿主 `E0335`）、`next/02 §5.1 / §7.2`（`DomainBound` `E0713`）；
- `P-33` 拍板 Q4-A1（实例化后才出现的组合违例统一报 `E0305`）与 `§9.5`（`arena?` 归层 2 `E0305`）；
- `core/03 §3.4`（语句级临时对象封锁与出口析构）。

#### 编译器流水线逐阶段核对（对照 `compiler_architecture_guide.md §1`）
| 阶段 | 模块 | 本单是否触及 | 下游影响 / 状态表核对 |
| :--- | :--- | :-: | :--- |
| 1. 前端与门禁 | `lexer.ts` / `rd_parser.ts` / `feature_gate.ts` / `syntax_checker.ts` | 否 | 无文法与门禁变更 |
| 2. Core 去糖与解析 | `core/ast.ts` / `core/lower.ts` / `resolve/resolver.ts` / `module_paths.ts` | 否 | **0 新增 AST 节点或字段**（因此 0 AST 构造/浅拷贝触点扩散） |
| 3. 类型良构与检查 | `verify/decl_check/post_inst.ts`（新建）、`bounds.ts`、`operators.ts`、`decl_rules.ts`、`decl_index.ts`、`check.ts`、`context.ts`、`type_utils.ts`、`codes.ts`；同步清理 `compiler/tools/decl_split.ts`、`decl_split_manifest.ts` | **是** | **净减 2 张旁注/局部表**：删除 `bounds.ts:968` 按裸名查找的局部 `generics` 表与 `context.ts:50` 的 `fnTypeidParams` 侧信道表（`DeclCheckCtx` 叶字段 29 → 28）；`post_inst.ts` 无模块级可变状态（过 E37），约束展开经 `expandTypeParamConstraints`（过 E40），不新建平行索引表，直接消费 `dc.in.idx`（`DeclKey` 唯一名）与 `dc.ledger.callInst` / `dc.ledger.ctorInst` |
| 3b. 所有权 / 边界 / 效果 | `borrow_cfg/`、`ownership_checker.ts`、`bounds_prover.ts`、`effect_inferencer.ts` | 否 | 仅消费既有 `e.ty` / `e.inst`，无影响 |
| 4. 参考后端 | `backend/js/gen.ts`（`call` 与轻量辅助） | **是** | 无新增表/侧信道；删除 `gen.ts:4249-4253` 残缺特判，字段闭包与右值闭包合流到 `gplace(c)` + `rt.callFn` 单一路径；`runtime/jrt.ts` 无需改动 |
| 5. 生成物与库 | `grammar/`、`diagnostics/registry.gen.ts`、`sema/builtins*.gen.ts`、`library/`、`benchmarks/` | 否 | 四个 `*-check` 零漂移；`Tuple<...T>`（`library/builtin/scalars.jni:1070`）通过参数包守卫不崩溃不误报 |

---

### 0.3 改什么与不改什么

#### 改什么

**第一组（提交 1：`feat(compiler)`，`D127` + `D232`）**
1. **新建唯一入口模块 `compiler/src/verify/decl_check/post_inst.ts`**（层 3，import `codes.ts`、`type_utils.ts`、`impl_pat.ts`、`decl_index.ts`、`context.ts`、`ctfe.ts`、`bounds.ts`、`../predicates.ts`、`../bound_alias.ts`；无模块级可变状态）：
   - **唯一对外入口**：
     ```ts
     export type PostInstTarget =
       | { readonly kind: "type"; readonly type: TypeName; readonly failedBoxableParams?: ReadonlySet<string> }
       | {
           readonly kind: "fn";
           readonly fn: FnDecl;
           readonly label: string;
           readonly typeParams: readonly TypeParam[];
           readonly args: readonly TypeExpr[];
           readonly selfTy?: TypeExpr | null;
           readonly selfTraitKey?: string | null;
         };

     export function checkPostInstantiation(
       dc: DeclCheckCtx,
       target: PostInstTarget,
       span: SourceSpan,
       state?: PostInstState,
     ): boolean;
     ```
     - 返回值表示是否在当前调用处触发了 `E0305`（供 `bounds.ts:1314` 泛型类型别名展开防叠报，取代旧 `reportedE0305` 标志）。
     - 内部维护仅在单次检查栈上存活的 `PostInstState`（`visited: Set<string>` 以 `(declKey, canonicalArgKeys)` 防止递归泛型类型/函数无限展开，`depth: number` 上限 16，`rootSpan: SourceSpan` 始终指向最外层实例化点，`reportedKeys: Set<string>` 按 `(span, code)` 去重防同一实例化点同码刷屏）。
   - **表驱动两阶段谓词登记表（S2.4 扩展零改入口）**：
     分成三张静态只读规则表，入口函数按表迭代执行，**S2.4 只需往表里追加行，不改 `checkPostInstantiation` 主逻辑与 AST 遍历器**：
     1. **`POST_INST_TYPE_RULES: readonly PostInstTypeRule[]`**（作用于实例化代入后的每一棵 `TypeExpr` 及其子树，同时拿到原始未代入 `origTy` 与代入并展开别名后的 `substTy`）：
        - `row_ref_ctor_matrix`（`E0305`）：`origTy` 为 `TypeRef` 且代入产生（`substInner !== origTy.inner`）以下任一违例：① 直接嵌套另一 `TypeRef`；② `nullableInner(ctor, substInner)`（直接内层 `T?`）；③ 非 `heap`/`gc` 引用构造器的直接内层为 `TypeDyn` / `TypeFn`（`arena` / `handle` / `borrow` / `gc(weak)` / `shared` / `raw`）；④ 无约束泛型类型别名代入视图进非 `shared` 引用构造器（排除 `heap`/`gc` `dyn`/`fn` 与 `arena []T` 切片）。
        - `row_outer_nullable`（`E0305`，关闭 `D232`）：`origTy` 为 `TypeNullable` 且代入发生（`substInner !== origTy.inner`），`substInner` 为禁止外层 `?` 的类型：
          - `TypeRef` 且 `ctor === "borrow"`（`borrow?` / `borrow(mut)?`）；
          - `TypeRef` 且 `ctor === "handle" && !params.includes("own")`（弱柄 `handle?`；主柄 `handle(own)?` 合法放行）；
          - `TypeRef` 且 `ctor === "arena"`（`arena? T` / `arena(mut)? T` / `arena? []T` / `arena(mut)? []T` / `arena? str`）；
          - `TypeRef` 且 `ctor === "gc" && params.includes("weak")`（`gc(weak)?`，`--allow-vnext` 生效）；
          - `TypeDyn`（`dyn P?`；而 `heap dyn P` 为 `TypeRef(heap, TypeDyn)`，其外层 `?` 即 `heap? dyn P`，合法放行！）。
        - `row_handle_tree_only`（`E0335`，关闭 `D127` `r12`）：`origTy` 为 `TypeRef` 且 `ctor === "handle"`，代入发生（`substInner !== origTy.inner`）且 `treeOnlyType(predIx, substInner) === "yes"` → 报 `E0335`。
        - `row_thread_local_domain_bound`（`E0713`）：`origTy` 为 `TypeName` 且 `nomName(origTy) === "ThreadLocal"`，类型实参经代入后 `domainBoundType(predIx, substArg) === "yes"` → 报 `E0713`。
        - *（预留给 S2.4，本单不加）*：`row_gc_tree_only`（`TypeRef(gc)` + `treeOnly === "yes"` → `E0335`）。
     2. **`POST_INST_EXPR_RULES: readonly PostInstExprRule[]`**（作用于泛型函数 / 方法 / 闭包体中每个被遍历的 `Expr` 节点）：
        - `row_type_query`（`E0340`，取代 `fnTypeidParams` 旁路）：`TypeQueryExpr`：
          - `op === "typeid"`：代入 `targetType` 后若为 `void` / `never` 或 `isViewType(predIx, substTarget) === "yes"` → 报 `E0340`；
          - `op === "sizeof" | "alignof"`：按第 0 步核对补充 #2 判据严格收窄为 next/01 §2.2 第 1 条与 next/08 `E0340` 封闭列表（`void` / `never` / 裸 `dyn Trait` / `mut dyn Trait`），不以 `evalLayout === null` 扩报。
        - `row_new_expr`（`E0305` / `E0335`）：无显式类型标注的 `NewExpr`（从 `e.operand.ty` / `e.ty` 取得未代入类型再做代入）：
          - `head.ctor === "handle"` 且 `e.operand.kind !== "ClosureExpr"`：代入内层类型为 `TreeOnly` → 报 `E0335`；
          - `head.ctor === "heap"` 且 `e.operand.kind !== "ClosureExpr"`：代入内层类型为 `TypeRef` / `nullableInner` → 报 `E0305`；
          - `head.ctor === "heap"` 且 `e.operand.kind === "ClosureExpr"`：检查闭包捕获项（`own` / `copy`），若捕获绑定类型代入后为 `TreeOnly` → 报 `E0335`；若 `e.ty` 为 `heap dyn` 擦除且代入源类型为 `TreeOnly` → 报 `E0335`。
        - *（预留给 S2.4，本单不加）*：`new gc ...` / `new gc fn[...]` → `E0335`。
     3. **`POST_INST_DECL_RULES: readonly PostInstDeclRule[]`**（作用于被实例化的具名 `StructDecl` / `EnumDecl` 整体及其具体实参 `subst`）：
        - 当前为空数组 `[]`（接口与调用钩子完整就位）。
        - *（预留给 S2.4，本单不加）*：`row_drop_hook_gc`（若该具名类型存在用户 `drop` 钩子且 `mayContainStrongGc(predIx, instantiatedType) === "yes"` → 报 `E0213`）。
   - **函数体内（及声明内）全部 AST 类型与表达式消费点清单**：
     - **声明级**：`StructDecl`（非 `isPack` 的 `FieldDecl.type`、`FieldDecl.default`、`ConstDecl.type`、`InvariantClause` / `InvariantBlock`）；`EnumDecl`（`VariantDecl.tuplePayload[]`、`VariantDecl.recordPayload[].type`）；`TypeAliasDecl`（`targets[0]`）；`FnDecl`（`params[].type`、`params[].default`、`variadic?.type`、`ret?.type`、`ret?.error`、`contracts[]`、`body`）。
     - **函数体 / 闭包体 AST 遍历（全树递归，严格跳过 `NON_CHILD_KEYS`）**：
       1. 绑定与循环类型标注：`ValStmt.typeAnn`、`VarStmt.typeAnn`、`ForStmt.itemType`、`ForStmt.secondType`；
       2. 闭包签名与嵌套闭包体：`ClosureExpr.params[].type`、`ClosureExpr.variadic?.type`、`ClosureExpr.ret?.type`、`ClosureExpr.body`；
       3. 构造头：`ConstructExpr.head`（`RecordHead.type`、`ArrayHead.elem`）；
       4. 显式泛型实参位：`CallExpr.typeArgs[]`；
       5. 显式类型转换：`CastExpr.toType`；
       6. 类型查询算符：`TypeQueryExpr.targetType`（含 `typeid` / `sizeof` / `alignof`）；
       7. 模式中的类型路径：`PatternVariant.type`（覆及 `MatchExpr`、`IsTestExpr`、`GuardStmt`、`ValStmt`）；
       8. `NewExpr`（含无类型标注的 `new handle own x`、`new heap own x`、`new heap fn[...]`）；
       9. **嵌套泛型类型递归**：代入后的任何 `TypeName` 若带实参（如 `N<T>` 变为 `N<handle S>`、`Opt<T>` 变为 `Opt<dyn Sh>`），递归重入 `checkPostInstantiation`；
       10. **传递泛型调用与构造递归**：体内任意 `CallExpr` / `IdentExpr`（作值）/ `ConstructExpr` / `FieldExpr`（变体）若带有 `e.inst?.call` 或 `e.inst?.ctor`（由 `checkTopDecls` 已提交），将其 `implArgs` / `dictArgs` / `ctorArgs` 用当前 `subst` 代换后，递归重入 `checkPostInstantiation`；
       11. **泛型算符**：体内或顶层的 `BinaryExpr` / `UnaryExpr` / `IndexExpr`（含复合赋值）若解析到泛型 `impl<T>` 用户算符，统一经 `checkPostInstantiation` 复查其算符方法体。
   - **唯一接入点收口**：
     - `bounds.ts`（`walkTypes` `TypeName` 处）：删除局部 `generics` 表与内联 `nestedRefAfterSubst`，改调 `checkPostInstantiation(dc, { kind: "type", type: t, failedBoxableParams }, tSpan)`；
     - `decl_rules.ts`（`settleModuleChecks` 处，全模块 `checkTopDecls` 定型提交完毕后）：遍历 `dc.ledger.callInst`（自由函数、模块限定函数、泛型函数作值、`impl` 实例方法含 `m.typeParams.length === 0` 的泛型 `impl` 方法、关联函数）、`dc.ledger.ctorInst`（推断实参的泛型构造/变体）以及记录的泛型算符实例化，逐一调 `checkPostInstantiation`；
     - 删除 `operators.ts:225-238` 重复的 `nestedRefAfterSubst` 调用；
     - 删除 `context.ts:50, 134-143, 467-483` 与 `check.ts:1173, 1200-1205` 的 `fnTypeidParams` 旁路；
     - 删除 `type_utils.ts:396-446` 旧 `nestedRefAfterSubst`（避免第二套矩阵判定残留）；
     - 更新 `codes.ts:158` `FIX[E0305]` 提示文本，覆盖外层 `?` 撞上禁止外层可空类型（`borrow?` / `handle?` / `arena?` / `dyn?`）。
   - **与 P-29 `Tuple<...T>` 交叉处理**：`isPack === true` 的形参与字段在 `post_inst.ts` 中显式豁免位置参数映射（不崩溃、不误报）；`TypeTuple.items` 照常递归检查每个分量。

**第二组（提交 2：`feat(compiler)`，`D289` + `D291`）**
1. **`compiler/src/backend/js/gen.ts` `call()` 改造**：
   - 新增单一字段函数类型判定辅助 `private fnCalleeType(c: Expr): Extract<TypeExpr, { kind: "TypeFn" }> | null`：
     - 剥离 `resolveType`（展开类型别名）、剥离合法外层（若 `TypeNullable` 已窄化、剥 `TypeRef` 如 `heap fn` / `gc fn`），检查是否为 `TypeFn`；
     - 对 `FieldExpr`：优先读检查器提交的 `this.tyOf(c)`，缺省时回退 `this.memberTy(this.tyOf(c.target) ?? e.inst?.call?.recvTy, c.name)` 并过 `resolveType`（修复泛型字段/别名字段/窄化可空字段）。
   - 在 `c.kind === "FieldExpr"` 方法分派块入口（`:4133`，已位于 `staticOwner !== null` 之后）：
     - 若 `this.fnCalleeType(c) !== null`，**直接跳过方法分派块**，落入底部统一函数值调用路径！
     - 删除 `:4248-4253` 残缺且导致右值接收者二次求值的 `memberTy(...).kind === "TypeFn"` 特判！
   - 底部统一函数值调用路径（`:4297-4304`）：
     - 将 `const fv = this.gp(c).code;` 改为 **`const fv = this.gplace(c);`**（左值 `local_fn` / `h.f` / `o.b.f` / `arr[0]` 保持原 `Loc` 零多余临时；右值 `mk(k)` / `a.mk(k)` / `fac.get_f()` / 链式 `mk(1)(2)` / `new heap fn(...)` 经 `rt.tmp` 进入语句级临时槽，在语句出口 `rt.tend` 或提前 `return`/`?`/`raise` 经 `rt.unwindTo`→`rt.exit`→`rt.tend` 确定性析构，与右值接收者/操作数共用唯一临时槽路径）；
     - 若 `this.externTmps.has(fv)` 返回 `this.extValueUse()`；
     - 实参经 `this.tmp(this.argByParam(a, fnTy?.params[i] ?? null, fnGuardVars, fnDynVar))` 按形参声明类型求值并保左到右顺序，再交 `this.wrapCallWithGuards(\`rt.callFn(${fv}, [${args.join(", ")}], ${st})\`, ...)`。

#### 不改什么
1. **不放开 `gc` 门禁，不加 `gc` 相关谓词行**（`E0213` / `gc` `E0335` 留给 S2.4 往 `post_inst.ts` 规则表加行）。
2. **不改规范、诊断注册表（`next/08`）与文法（`next/00`）**（四个 `*-check` 零变更）。
3. **不碰 `D292` / `D294`**（模块限定常量 `a.K` 在 `jrt` 的问题，留在 Minor 清理批）。
4. **不加非泛型具体类型位置 `handle(own) Hold` 的 `walkTypes` `E0335` 检查**：基线 `spec_corpus` 中 `E0106-N63.jn`、`E0227-N35/N36/N37.jn` 均使用非泛型 `handle Holder` / `handle(own) Hold` 作为形参夹具且仅期望 `E0106` / `E0227`；本单仅在泛型实例化后（代入发生时）检查 `handle` 载荷的 `TreeOnly` → `E0335`（准确关闭 `r12` 与泛型 `mkh`），不改动具体非泛型形参行为。
5. **不顺手修扫描新发现的两条独立基线问题（已领号登记台账）**：
   - [`D299`](../../ledger/compiler.md#d299)（🔴 Major，运行期 `illtyped`）：`decl_check/call_sig.ts:88` `fnTypeOfBinding` 无条件剥离 `TypeNullable`，致未窄化的可空闭包 `f: heap? fn(...)` / `h.f` 可直调且 `null` 时运行时报 `illtyped`；根因在检查器而非 `gen.ts`，登记呈报高优单开清障单。
   - [`D300`](../../ledger/compiler.md#d300)（🟡 Minor，保守误拒）：`decl_check/member_access.ts:182` 对元组分量闭包调用 `t.p0(...)` 报 `E0339`；根因独立，登记入 Minor 清债池。

---

### 0.4 必做失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 防线目标 | AST / 运行期消费点 | 失败关闭动作 |
| :-: | :--- | :--- | :--- |
| **FC-1** | 唯一入口零旁路 | `bounds.ts`、`operators.ts`、`decl_rules.ts`、`check.ts`、`type_utils.ts` | 删除 `bounds.ts` 局部 `generics`、`operators.ts` 内联 `nestedRefAfterSubst`、`context.ts`/`check.ts` `fnTypeidParams` 与 `type_utils.ts` `nestedRefAfterSubst`；全仓仅 `post_inst.ts` 持有实例化后矩阵与两阶段谓词检查 |
| **FC-2** | 跨模块/配对声明按 `DeclKey` 查表 | `StructDecl` / `EnumDecl` / `TypeAliasDecl` / `FnDecl` / `ImplEntity` | 只从 `dc.in.idx` 按 `nomName(t)` / `implId` 查声明，禁止按裸末段名 `head` 或仅扫 `dc.in.file.items` |
| **FC-3** | 外层 `T?` 五类禁空全覆盖 + 合法可空零误拒 | `TypeNullable` 代入后 | `borrow` / `borrow(mut)` / 弱 `handle` / `arena` 族 / `gc(weak)` / `TypeDyn` 统一报 `E0305`；`heap` / `heap dyn` / `heap fn` / 强 `gc` / `handle(own)` / `raw` / 普通值与 `U?` 放行 |
| **FC-4** | 函数体 / 闭包体 / `impl` 方法体全 AST 类型位覆盖 | `ValStmt` / `VarStmt` / `ForStmt` / `ClosureExpr` / `ConstructExpr` / `CallExpr.typeArgs` / `CastExpr` / `TypeQueryExpr` / `PatternVariant` / `NewExpr` / `Param.default` / `contracts` | 通用 AST 递归必须跳过 `NON_CHILD_KEYS`，不遗漏嵌套块、`if`/`match`/`catch`/`while`/`for`/`rcheck`/`uncheck`/`mask`/`@safe` 内部语句与闭包体 |
| **FC-5** | 传递泛型实例化与防环终止 | 嵌套 `TypeName<…>`、`CallExpr`（`e.inst.call`）、`ConstructExpr`（`e.inst.ctor`）、泛型算符 | 代入后出现的新泛型实例递归重入 `checkPostInstantiation`；`visited` 按 `(declKey, canonicalArgKeys)` 判重 + 深度上限 16，防止自递归类型（`struct List<T> { next: heap? List<T> }`）或递归函数死循环 |
| **FC-6** | `Boxable` 失败不叠报 `E0305`，`TreeOnly` 照报 `E0335` | `StructDecl` / `EnumDecl` / `FnDecl` / `ImplDecl` 实例化 | 已声明 `: Boxable` 且实参不满足 `Boxable`（已报 `E0515`）的形参从 `E0305` 代入表剔除，避免同处叠报 `E0305`；但满足 `Boxable` 的 `TreeOnly` 实参（如 `G`）仍过 `row_handle_tree_only` 报 `E0335` |
| **FC-7** | 未定/抽象外层形参不误报、`Tuple<...T>` 参数包不崩溃 | 泛型体内部未闭合形参、内建 `@builtin struct Tuple<...T>` | 仍含外层自由类型形参的实参按抽象保留（`satisfiesTrait` / `predicates` 返 `unknown` 不误报）；遇 `tp.isPack === true` 跳过位置参数映射，不抛越界异常；`TypeTuple.items` 正常递归检查 |
| **FC-8** | 泛型算符与无方法级形参的泛型 `impl` 方法不漏检 | `impl<T> W<T> { fn m(self) … }`、`impl<T> W<T> { @operator("…") … }`、`impl<T> W<T> { fn mk() … }` | 结算阶段从 `callInst.implId` + `recvTy` 经 `matchPat` 恢复 `impl` 的 `theta` 实参，即使 `m.typeParams.length === 0` 也进入 `checkPostInstantiation`；`opCallOf` 命中泛型 `impl` 算符同样走唯一入口 |
| **FC-9** | `D289` 单点判定、不劫持静态路径、不双求值 | `gen.ts` `call()` `FieldExpr` 分支 | `fnCalleeType` 仅在 `staticOwner === null` 之后且在所有方法分派（含 Arena 内建方法与 `HANDLE_OBSERVERS`）最前方生效，不干扰 `E.V()`、`T.assoc()`、`mod.fn()`、`handle`/`gc(weak)` 与 `arena` 内建方法；命中即直接跳过方法分派（消除 `recv` 与 `gp(c)` 二次求值）；非函数字段与方法走原方法分派不变 |
| **FC-10** | `D291` 右值被调确定性析构、左值零重复析构 | `gen.ts` `call()` 函数值调用分支 | 统一经 `const fv = this.gplace(c)`：右值入 `rt.tmp` 随 `rt.tend` / `rt.unwindTo` 逆序析构（含正常返回、错误 `?`、链式 `mk(1)(2)(3)`、作实参），左值保持原 `Loc` 由 `rt.callFn` 只读不移出（防 `DOUBLE_DROP`） |

---

### 0.5 正交扫描矩阵与起点实测（`HEAD` `70900f3d`）

#### 矩阵 A：第一组 `D127` + `D232`（违例种类 × 出现位置 × 实例化方式，共 37 格，每格独立 `.jn` 文件实测）

> 检索口径：在临时目录逐格生成最小自包含 `.jn` 文件，逐个执行 `node compiler/src/jenny.ts check [--allow-vnext] <file>`，提取全部诊断码。

| 序号 | 探针格 | 违例种类 | 出现位置 | 实例化方式 | 期望结论 | 起点实测（`70900f3d`） | 起点判定 |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| A01 | `g1_field_opt_borrow` | `T?` ← `borrow S` | 结构体字段 | 显式实参 | `E0305` | `E0305` | 正确报错 |
| A02 | `g1_field_opt_borrow_mut` | `T?` ← `borrow(mut) S` | 结构体字段 | 显式实参 | `E0305` | `E0305` | 正确报错 |
| A03 | `g1_field_opt_handle` | `T?` ← `handle S` | 结构体字段 | 显式实参 | `E0305` | `OK(0)` | **起点漏报**（`D232`） |
| A04 | `g1_field_opt_handle_own` | `T?` ← `handle(own) S`（合法对照） | 结构体字段 | 显式实参 | `OK(0)` | `OK(0)` | 正例通过 |
| A05 | `g1_field_opt_arena` | `T?` ← `arena S` | 结构体字段 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A06 | `g1_field_opt_arena_mut` | `T?` ← `arena(mut) S` | 结构体字段 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A07 | `g1_field_opt_arena_slice` | `T?` ← `arena []S` | 结构体字段 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A08 | `g1_field_opt_arena_str` | `T?` ← `arena str` | 结构体字段 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A09 | `g1_field_opt_dyn` | `T?` ← `dyn Sh` | 结构体字段 | 显式实参 | `E0305` | `OK(0)` | **起点漏报**（`D232`） |
| A10 | `g1_field_opt_heap_dyn` | `T?` ← `heap dyn Sh`（合法对照） | 结构体字段 | 显式实参 | `OK(0)` | `OK(0)` | 正例通过 |
| A11 | `g1_field_opt_i64_ctrl` | `T?` ← `i64`（合法对照） | 结构体字段 | 显式实参 | `OK(0)` | `OK(0)` | 正例通过 |
| A12 | `g1_sig_opt_borrow` | `T?` ← `borrow S` | 函数签名 | 显式实参 | `E0305` | `E0305` | 正确报错 |
| A13 | `g1_sig_opt_handle` | `T?` ← `handle S` | 函数签名 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A14 | `g1_sig_opt_arena` | `T?` ← `arena S` | 函数签名 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A15 | `g1_sig_opt_dyn` | `T?` ← `dyn Sh` | 函数签名 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A16 | `g1_sig_opt_handle_own` | `T?` ← `handle(own) S`（合法对照） | 函数签名 | 显式实参 | `OK(0)` | `OK(0)` | 正例通过 |
| A17 | `g1_sig_opt_heap_dyn` | `T?` ← `heap dyn Sh`（合法对照） | 函数签名 | 显式实参 | `OK(0)` | `OK(0)` | 正例通过 |
| A18 | `g1_body_opt_borrow` | `T?` ← `borrow S` | 函数体局部绑定 | 显式实参 | `E0305` | `OK(0)` | **起点漏报**（`D127`） |
| A19 | `g1_body_opt_borrow_mut` | `T?` ← `borrow(mut) S` | 函数体局部绑定 | 显式实参 | `E0305` | `OK(0)` | **起点漏报**（`D127`） |
| A20 | `g1_body_opt_handle` | `T?` ← `handle S` | 函数体局部绑定 | 显式实参 | `E0305` | `OK(0)` | **起点漏报**（`D127`+`D232`） |
| A21 | `g1_body_opt_arena` | `T?` ← `arena S` | 函数体局部绑定 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A22 | `g1_body_opt_dyn` | `T?` ← `dyn Sh` | 函数体局部绑定 | 显式实参 | `E0305` | `OK(0)` | **起点漏报**（`D127`+`D232`） |
| A23 | `g1_body_opt_handle_own` | `T?` ← `handle(own) S`（合法对照） | 函数体局部绑定 | 显式实参 | `OK(0)` | `OK(0)` | 正例通过 |
| A24 | `g1_body_opt_heap_dyn` | `T?` ← `heap dyn Sh`（合法对照） | 函数体局部绑定 | 显式实参 | `OK(0)` | `OK(0)` | 正例通过 |
| A25 | `g1_body_infer_handle` | `T?` ← `handle S` | 函数体局部绑定 | 实参推断 | `E0305` | `OK(0)` | **起点漏报** |
| A26 | `g1_body_infer_dyn` | `T?` ← `dyn Sh` | 函数体局部绑定 | 实参推断 | `E0305` | `OK(0)` | **起点漏报** |
| A27 | `g1_closure_opt_handle` | `T?` ← `handle S` | 函数体内闭包体 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A28 | `g1_impl_method_opt_handle` | `T?` ← `handle S` | 泛型 `impl` 方法体 | 接收者推断 | `E0305` | `OK(0)` | **起点漏报** |
| A29 | `g1_impl_genmethod_opt_dyn` | `T?` ← `dyn Sh` | 泛型方法体 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A30 | `g1_alias_opt_handle` | `T?` ← `handle S` | 泛型类型别名 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A31 | `g1_alias_opt_dyn` | `T?` ← `dyn Sh` | 泛型类型别名 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A32 | `g1_alias_body_opt_handle` | `Opt<T>` ← `handle S` | 函数体局部绑定 | 别名+显式 | `E0305` | `OK(0)` | **起点漏报** |
| A33 | `g1_fwd_opt_handle` | `T?` ← `handle S` | 函数体局部绑定 | 经另一泛型函数转手 | `E0305` | `OK(0)` | **起点漏报** |
| A34 | `g1_treeonly_struct_boxable` | `TreeOnly` 进 `handle(own) T`（`T: Boxable`） | 结构体字段 | 显式实参 | `E0335` | `OK(0)` | **起点漏报**（`D127` `r12`） |
| A35 | `g1_treeonly_body_new` | `TreeOnly` 进 `new handle own x`（`T: Boxable`） | 函数体 `new` | 实参推断 | `E0335` | `OK(0)` | **起点漏报**（`D127`） |
| A36 | `g1_treeonly_fwd_new` | `TreeOnly` 进 `new handle own x` | 函数体 `new` | 经另一泛型函数转手 | `E0335` | `OK(0)` | **起点漏报** |
| A37 | `g1_typeid_explicit` / `_method` / `_fwd` | `typeid<T>()` ← `str` | 函数体 / 方法体 / 转手 | 显式 / 转手 | `E0340` | 3 格均 `OK(0)` | **起点漏报** |
| A38 | `g1_vnext_domainbound_struct` | `ThreadLocal<T>` ← `handle S`（`--allow-vnext`） | 结构体字段 | 显式实参 | `E0713` | `OK(0)` | **起点漏报** |
| A39 | `g1_vnext_opt_gcweak` | `T?` ← `gc(weak) S`（`--allow-vnext`） | 结构体字段 | 显式实参 | `E0305` | `OK(0)` | **起点漏报** |
| A40 | `g1_tuple_ctrl` | 泛型元组 `(T, i64)`（P-29 交叉对照） | 函数返回与体 | 实参推断 | `OK(0)` | `OK(0)` | 正例通过 |

另复测交接单 6 件既有复现件（`70900f3d`）：
- `a8_body_only.jn`、`a8_body_opt.jn`：定义处已报 2×`E0515`，调用点漏报 `E0305`；
- `r06_body_opt_borrow.jn`：仅 `W0201` 警告、0 错误（**漏报 `E0305`**）；
- `r12_struct_guard_handle.jn`：定义处报 `E0515`，实例化点 `H<G>` 漏报 `E0335`；
- `v01_opt_handle.jn`、`v02_opt_dyn.jn`：均为 `OK(0)`（**漏报 `E0305`**）。

#### 矩阵 B：第二组 `D289` + `D291`（被调形态 × 调用形态，17 格 `check` + `run` 起点实测）

| 序号 | 探针格 | 被调形态 | 调用形态 | 起点 `check` | 起点 `run`（`70900f3d`） | 归属 |
| :-: | :--- | :--- | :--- | :-: | :--- | :--- |
| B01 | `t12_d289_repro` | 结构体字段 `heap fn`（`h.f(4)`） | 直接调用 | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289`** |
| B02 | `c3_stack_fn_field` | 结构体字段栈 `fn`（`h.f(4)`） | 直接调用 | 0 诊断 | `✓ pass` | 回归保底 |
| B03 | `u4_rvalue_stack_fn_holder` | 右值结构体栈 `fn` 字段（`mk_h(mut c).f(5)`） | 直接调用 | 0 诊断 | `✗ fail：assert(c == 1) 失败`（二次求值） | **`D289` 同源消除** |
| B04 | `u3_rvalue_holder` | 右值结构体 `heap fn` 字段（`mk_h().f(5)`） | 直接调用 | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289`** |
| B05 | `c1_opt_field` | 可空字段窄化后（`if h.f != null { h.f(4) }`） | 直接调用 | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289`** |
| B06 | `c2_opt_local` | 局部可空 `heap? fn` 窄化后（`if f != null { f(4) }`） | 直接调用 | 0 诊断 | `✓ pass` | 回归保底 |
| B07 | `c4_nested_field` | 嵌套字段 `o.b.f(4)` | 直接调用 | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289`** |
| B08 | `c5_heap_holder` | 堆结构体字段 `h: heap Holder`, `h.f(4)` | 直接调用 | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289`** |
| B09 | `u2_borrow_holder` | guard 字段 `g: borrow Holder`, `g.f(4)` | 直接调用 | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289`** |
| B10 | `c7_alias_field` | 类型别名字段 `type Cb = heap fn(...)`, `h.f(4)` | 直接调用 | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289`** |
| B11 | `c8_generic_field` | 泛型结构体字段 `Box<heap fn(...)>`, `b.f(4)` | 直接调用 | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289`** |
| B12 | `g2_field_as_arg` | 结构体字段 `heap fn` | 作实参 `double_it(h.f(4))` | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289`** |
| B13 | `g2_field_fallible` | 结构体字段 `heap fn`（可失败） | `h.f(ok)?` | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289`** |
| B14 | `g2_field_chain` | 结构体字段 `heap fn` 返回 `heap fn` | 链式 `h.f(10)(20)` | 0 诊断 | `✗ illtyped：未定义的方法 rec.f` | **`D289` + `D291`** |
| B15 | `d291_callee_temp_heap_fn_leak` | 函数返回 `heap fn`（`mk(k)()`） | `return mk(k)()` | 0 诊断 | `✗ leak：[LEAK] box fn` | **`D291`** |
| B16 | `g2_mod_pkg` (`a.mk(4)()`) | 模块限定函数返回 `heap fn` | 直接调用 | 0 诊断 | `✗ leak：[LEAK] box fn` | **`D291`** |
| B17 | `c9_method_ret_fn` / `c10_chain_fn` / `c11_fallible_temp_fn` / `g2_temp_as_arg` | 方法返回 `fac.get_f()(5)` / 链式 `mk(1)(2)(3)` / 可失败 `mk(ok)()?` / 作实参 `add1(mk(5)(10))` | 全部 4 种调用形态 | 0 诊断 | 全部 `✗ leak：[LEAK] box fn`（`c10` 漏 2 个） | **`D291`** |
| B18* | `u1_unnarrowed_opt_field` / `g2_unnarrowed_local`（范围外） | 未窄化 `heap? fn` 字段/局部 | 直接调用 | 0 诊断（漏报） | `null` 时 `✗ illtyped` | 新登 [`D299`](../../ledger/compiler.md#d299) |
| B19* | `c6_tuple_field`（范围外） | 元组分量 `t.p0(t.p1)` | 直接调用 | `E0339`（误拒） | 拒绝执行 | 新登 [`D300`](../../ledger/compiler.md#d300) |

---

### 0.6 撤回变异与 Fuzz 种子规划

1. **撤回变异（4 刀，实施后在导出副本实测）**：
   - 第一组第 1 刀：撤回 `post_inst.ts` 对函数体/方法体遍历 → `a8_body_*` / `r06` 同构反例转红；
   - 第一组第 2 刀：撤回 `post_inst.ts` `row_outer_nullable` 中 `handle`/`dyn`/`arena` 分支 → `v01` / `v02` 同构反例转红；
   - 第二组第 1 刀：撤回 `gen.ts` `call()` 对 `fnCalleeType(c, e.inst?.call?.recvTy)` 的函数字段分流 → 字段闭包正例回到 `未定义的方法 rec.f`；
   - 第二组第 2 刀：撤回 `gen.ts` `call()` 函数值调用 `this.gplace(c)` 改回 `this.gp(c).code` → `mk(k)()` 正例回到 `[LEAK] box fn`。
2. **Fuzz 种子规划**：
   - 经查 `docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/` 在派发起点未预建 `fuzz_seeds.json`（见下方“流程摩擦”）；
   - 按 `tools/orchestrator/store.ts:593` `batchSeedRange("B-20261127-s2-4-prep-cleanup")` 确定性派生的本批次号段为 **`[228163000, 228164000)`**；
   - 实施阶段（`IMPLEMENTING`）将在本批次目录创建/写入 `docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/fuzz_seeds.json`，分配首个未用种子 **`228163000`**（`phase: "IMPLEMENTING"`）跑 `fuzz --n 3000`，**绝不修改全局 `docs/tests/fuzz_seeds.json`**。

---

### 0.7 影响面预测（`impact_scan` 默认与 `--allow-vnext`）

检索口径：用 Python 脚本全仓遍历全部 `.jn` / `.jni`（排除 `.git/`、`node_modules/`、`docs/design/archive/`），按以下特征逐一筛查并对命中文件实跑基线 `jenny check`：
- 泛型声明含 `T?` 且同文件出现 `handle` / `dyn` / `arena` / `borrow` / `gc(weak)`（14 个文件）；
- 泛型函数含 `typeid<` 且同文件出现 `str` / `[]`（12 个文件）；
- 历史复现目录 `docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_*.jn`（12 个）与 `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/*.jn`（25 个）；
- 含 `ThreadLocal<` 的泛型声明（0 个）；
- `library/` 与 `benchmarks/` 全量扫描：0 处会新增拒绝（`library/builtin/arena.jni` 的 `ArenaRef<T>.get_opt() -> T?` 仅针对 `arena T`，`T` 不能是 `handle`/`arena`/`dyn`）。

预期结果：
- **新增拒绝（3 文件）**：全部来自 `D127` / `D232` 的历史漏报复现探针（`r06_body_opt_borrow.jn`、`v01_opt_handle.jn`、`v02_opt_dyn.jn`）；`library/`、`benchmarks/`、`compiler/tests/spec_corpus/` 新增拒绝均为 **0**；
- **新增接受（0 文件）**：无；
- **其他诊断变化（6 文件）**：`a8_body_only` / `a8_body_opt` / `a8_boxed` 3 件复现探针在既有定义处 `E0515` 之外补齐调用点 `E0305`；`r12_struct_guard_handle.jn` 在既有定义处 `E0515` 之外补齐实例化点 `E0335`；`h12_typeid_view_neg.jn` 补齐显式 `tid<str>()` / `tid<[]i64>()` 的 2 条 `E0340`（2 → 4）；`h12b_typeid_view_inferred.jn` 的 `E0340` 落点由实参 `s`/`xs` 统一收敛到实例化调用点 `tidv(s)`/`tidv(xs)`。`--allow-vnext` 预期与默认口径一致（无额外 `gc(weak)` / `ThreadLocal<T>` 泛型探针文件存在）。

```json impact-predict
{
  "expected_new_reject": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/r06_body_opt_borrow.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/v01_opt_handle.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/v02_opt_dyn.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/h13b_shadow_generic_renamed.jn"
  ],
  "expected_new_accept": [],
  "expected_other_change": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_body_only.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_body_opt.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_boxed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_local.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/cases/h28.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p02_boxed_body_leak.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_review_probes/r12_struct_guard_handle.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/h12_typeid_view_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/h12b_typeid_view_inferred.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/h13a_shadow_generic_named_document.jn"
  ]
}
```

---

## 待裁定项

无。

---

## 做了什么

### 第一组：`D127` + `D232`（提交 `cb917c15`，修法性质：**根本解法**）
1. **新建唯一入口 [`compiler/src/verify/decl_check/post_inst.ts`](../../../compiler/src/verify/decl_check/post_inst.ts)**：
   - 对外唯一入口 `checkPostInstantiation`（`:669`）与模块结算入口 `settlePostInstantiations`（`:798`）；
   - 三张只读规则表：`POST_INST_TYPE_RULES`（`ref_ctor_matrix` / `outer_nullable` / `handle_tree_only` / `thread_local_domain_bound`）、`POST_INST_EXPR_RULES`（`type_query` / `new_expr_handle_tree_only` / `new_expr_heap_nested` / `new_heap_fn_capture_tree_only`）、`POST_INST_DECL_RULES`（当前空表，为 S2.4 `E0213` 留钩子）；S2.4 接入 `gc` 规则只需往表里加行，不改入口与遍历器；
   - `isForbiddenOuterNullable`（`:113`）按 P-33 Q4-A1 统一覆盖 `borrow` / `borrow(mut)` / 弱 `handle` / `arena` 族 / `gc(weak)` / 裸 `TypeDyn` → `E0305`，放行 `handle(own)?` / `heap? dyn` / `heap? fn` / 强 `gc?` / `raw?` / 普通值；
   - `type_query`（`:253`）按第 0 步核对补充 #2 将 `sizeof` / `alignof` 判据严格收窄至 next/01 §2.2 与 next/08 `E0340` 封闭列表（`void` / `never` / 裸 `TypeDyn`）；
   - `POST_INST_MAX_DEPTH = 16`（`:35`, `:687`）：有限自引用（`List<T>`）由 `visited` 一次闭环，多态递归超 16 层记入 `state.depthLimitHits` 并终止（不崩溃、不死循环、不自造新码，已知边界另登 `D302`）；
   - 零模块级可变状态（过 E37），约束展开经 `expandTypeParamConstraints`（过 E40），跳过 `tp.isPack === true` 与 `m.isPack === true`（P-29 `Tuple<...T>` 安全）。
2. **清除分散旁路并收口入口**：
   - `bounds.ts`：删局部 `generics` 表与内联 `nestedRefAfterSubst`，改调 `checkPostInstantiation`；
   - `decl_rules.ts`：`settleModuleChecks` 末尾调 `settlePostInstantiations` 统一覆盖自由函数、模块限定函数、泛型函数作值、`impl` 方法（含 `m.typeParams.length === 0`）、关联函数、推断实参构造与泛型算符；
   - `decl_index.ts`（`:225`, `:244`）：防止配对 `.jni` 无函数体蓝图桩覆盖已索引的 `.jn` 函数/方法实现体（补上配对 `.jni`+`.jn` 函数体复查）；
   - `operators.ts` / `type_utils.ts`：删旧 `nestedRefAfterSubst`；`context.ts` / `check.ts`：删 `fnTypeidParams` / `scanTypeidParams` 旁路并更新 `context.ts` 文件头叶字段计数注释（29 → 28）；`codes.ts`：更新 `FIX[E0305]` 文案；
   - 同步清理 `compiler/tools/decl_split.ts` 与 `compiler/tools/decl_split_manifest.ts` 的 `nestedRefAfterSubst` / `fnTypeidParams` 残留（第 0 步核对补充 #6）。
3. **新增 39 条规范语料**（一格一文件）：
   - `E0305-N17`～`N39`（23 条反例，含 `N34`/`N38`/`N39` 跨模块包、`N35`/`N37` 配对 `.jni`+`.jn`、`N36` `CastExpr` 目标）+ `E0305-P3`（合法对照含 `Tuple` / `List<i64>` / `handle(own)?` / `heap? dyn`）；
   - `E0335-N7`～`N13`（7 条反例，覆盖 `r12`、`new handle`、泛型转手、闭包体、`impl` 方法体、泛型别名、堆闭包捕获 `TreeOnly`）；
   - `E0340-N3`～`N8`（6 条反例，覆盖显式 `typeid<str>()`、`impl` 方法、泛型转手、闭包体内 `typeid`、`sizeof`/`alignof` 裸 `dyn`/`void`）+ `E0340-P5`（合法 `sizeof`/`alignof`/`typeid` 对照）；
   - `E0713-N4`（`ThreadLocal<T>` 实例化为 `handle S`）。

### 第二组：`D289` + `D291`（提交 `409e64c9`，修法性质：**根本解法**）
1. **`compiler/src/backend/js/gen.ts`**：
   - 新增单一入口 `fnCalleeType(c, recvFallback)`（`:4305`），置于 `c.kind === "FieldExpr"` 方法分派最前方（`:4133`，在 Arena 内建方法与 `HANDLE_OBSERVERS` 之前）；同时显式保护 `handle` / `gc(weak)` 与 `arena` 闭集内建方法不被宿主同名字段（如 `Custom.get` / `Custom.len`）劫持；
   - 删除原 `gen.ts:4248-4253` 残缺分支（只认裸 `TypeFn` 漏掉 `heap fn` / `gc fn` / 别名 / 泛型 / 窄化字段，且二次求值右值接收者），同源消除 `mk_h(mut c).f(5)` 双求值；
   - 函数值调用统一出口（`:4292-4302`）改用 `const fv = this.gplace(c)` + `argByParam`，右值被调者（`mk(k)()`、`a.mk(k)()`、`fac.get_f()()`、链式 `mk(1)(2)(3)`、`mk(ok)()?`）入 `rt.tmp` 语句级临时槽随语句出口 / `unwindTo` 确定性析构；左值与字段保持 `Loc` 零重复析构。
2. **新增运行级回归（[`compiler/tests/runtime/exec_tests.ts`](../../../compiler/tests/runtime/exec_tests.ts) #99、#100）**：
   - 覆盖 `D289` 全部字段形态（`heap fn` / 栈 `fn` / 右值结构体单求值 / 窄化可空 / 嵌套 / `heap` / `handle` `borrow` / 别名 / 泛型 / 同名 `len` & `get` + `handle Custom` `ho.get()` 对照 / 作实参 / 可失败 `?` / 链式）与 `D291` 全部右值形态（含多模块包 `a.mk(k)()`），通过 `checkerVerdict === "accepted"` 零诊断守门并断言返回值、零泄漏、零双析构。

### 第 0 步核对补充与台账 / 种子收口
- 经 `node tools/ledger_seq.ts alloc D` 领号新增台账 [`D301`](../../ledger/compiler.md#d301)（口径不一致）、[`D302`](../../ledger/compiler.md#d302)（多态递归深度上限 16 已知漏报）、[`D303`](../../ledger/compiler.md#d303)（仅 `.jni` 跨模块泛型函数体已知缺口）；
- 更新 [`D127`](../../ledger/compiler.md#d127) / [`D232`](../../ledger/compiler.md#d232) / [`D289`](../../ledger/compiler.md#d289) / [`D291`](../../ledger/compiler.md#d291) 总览为 `待验收` 并只追加状态轨迹；
- 新建本批次 [`docs/orchestrator/batches/B-20261127-s2-4-prep-cleanup/fuzz_seeds.json`](../../orchestrator/batches/B-20261127-s2-4-prep-cleanup/fuzz_seeds.json)（号段 `[228163000, 228164000)`，分配 `228163000`，`phase: "IMPLEMENTING"`），未改全局 `docs/tests/fuzz_seeds.json`。

---

## 补充正交扫描矩阵实测（回应第 0 步核对补充 #2、#3、#4、#5、#8）

| 序号 | 探针格 | 起点实测（`bfcf0e93`） | 现态实测（`409e64c9`） | 对应语料 / 结论 |
| :-: | :--- | :--- | :--- | :--- |
| S01 | `heap heap` × 局部绑定 / `new` / 闭包 / `impl` / 别名 / 转手 | 5 格仅 `E0515`（漏 `E0305`）；别名 `E0305` | 全部报 `E0305`（`a8_body_only`/`a8_body_opt`/`a8_boxed` 均 `E0515,E0305`） | `E0305-N29`～`N32` 等覆盖 |
| S02 | `TreeOnly` 进 `handle` × 闭包体 / `impl` 方法体 / 泛型别名 | 3 格均 `OK(0)`（起点漏报） | 3 格均 `E0335` | `E0335-N10`/`N11`/`N12`/`N13` |
| S03 | `arena` 族 & `gc(weak)` 外层 `?` × 函数体 / 别名 | 4 格均 `OK(0)`（起点漏报） | 4 格均 `E0305` | `E0305-N20`/`N21`/`N24`/`N33` |
| S04 | `CastExpr` `as` 目标 / `PatternVariant` / 闭包内 `typeid` | 均 `OK(0)`（起点漏报） | 均按规则报 `E0305` / `E0340` | `E0305-N36`、`E0340-N6` |
| S05 | `sizeof`/`alignof` 反例（裸 `dyn`/`void`）与正例（`i64`/`heap dyn`） | 反例 `OK(0)`（起点漏报）；正例 `OK(0)` | 反例 `E0340`；正例 `OK(0)` | `E0340-N7`/`N8`、`E0340-P5` |
| S06 | 多态递归 `poly_rec<W<T>>` & 自引用 `struct List<T: NonView>` | 均 `OK(0)` | 均 `OK(0)`，不崩溃不死循环（超 16 层记 `depthLimitHits` 登 `D302`） | `E0305-P3` + 台账 `D302` |
| S07 | 跨模块包（结构体 / 函数签名 / 含 `.jn` 函数体 / 仅 `.jni`）& 配对 `.jni`+`.jn`（结构体 / 函数体） | 起点均漏报 | 结构体/签名/配对函数体/含 `.jn` 跨模块函数体均报 `E0305`；仅 `.jni` 无 `.jn` 体按缺口登 `D303` | `E0305-N34`/`N35`/`N37`/`N38`/`N39` + `D303` |
| S08 | `D289` 字段名与内建方法冲突（`Custom.len` / `Custom.get` + `handle Custom` `ho.get()`） | `check` 0、`run` `未定义的方法 rec.len` | `check` 0、`run` `pass`（`154n`，`ho.get()` 仍走句柄观测方法） | `exec_tests.ts` #99 |
| S09 | `D291` 多模块 `a.mk(4)()` | `check` 0、`run` `[LEAK] box fn` | `check` 0、`run` `pass`（0 泄漏） | `exec_tests.ts` #100 |

---

## 失败关闭防线逐条落点核对（FC-1～FC-10）

- **FC-1**：`compiler/src/verify/decl_check/post_inst.ts:669`（`checkPostInstantiation`）、`:798`（`settlePostInstantiations`）；旧 `generics` / `nestedRefAfterSubst` / `fnTypeidParams` 已全部删除。
- **FC-2**：`post_inst.ts:699-703`（`nomName(t)` 查 `dc.in.idx`）、`:448-558`（`identName`/`modFnOf`/`implIdOf`）；`decl_index.ts:225,244`（保留带 `body` 实现体）。
- **FC-3**：`post_inst.ts:113-122`（`isForbiddenOuterNullable`）、`:203-217`（`outer_nullable`）。
- **FC-4**：`post_inst.ts:561-648`（`checkAstSubtree` 跳过 `NON_CHILD_KEYS`）、`:726-792`。
- **FC-5**：`post_inst.ts:35`（`POST_INST_MAX_DEPTH = 16`）、`:426-428`、`:625-637`、`:687-692`、`:710-712`、`:762-765`。
- **FC-6**：`post_inst.ts:345-374`（`buildSubstMaps` 分离 `substMap` 与 `e0305SubstMap`，约束展开经 `expandTypeParamConstraints`）。
- **FC-7**：`post_inst.ts:353`（`tp.isPack === true`）、`:729`（`m.isPack === true`）。
- **FC-8**：`post_inst.ts:464-556`（`implId` + `matchPat` 恢复 `impl` 形参）、`:815-865`（泛型算符 `BinaryExpr`/`UnaryExpr`/`IndexExpr`）。
- **FC-9**：`compiler/src/backend/js/gen.ts:4133`（`fnCalleeType` 置于 `FieldExpr` 方法分派最前方）、`:4305-4331`（保护 `handle`/`gc(weak)` 与 `arena` 内建方法）。
- **FC-10**：`compiler/src/backend/js/gen.ts:4294-4302`（`this.gplace(c)` + `argByParam` + `rt.callFn`）。

---

## 撤回变异实测（导出副本 `git archive 409e64c9`，4/4 全红）

| 刀次 | 撤回目标 | 对应探针 / 用例 | 撤回后实测结果 |
| :-: | :--- | :--- | :--- |
| M1 | 撤回 `post_inst.ts:789` `fn.body` 遍历 | `E0305-N22`（`r06` 同构）、`a8_body_only.jn` | `E0305-N22` `exit=1`（缺 `E0305`）；`a8_body_only` 退回仅 `E0515` |
| M2 | 撤回 `post_inst.ts:114,117` `isForbiddenOuterNullable` 的 `TypeDyn`/`handle` 分支 | `E0305-N17`（`v01` 同构）、`E0305-N18`（`v02` 同构） | `run 0/2 通过`（均缺 `E0305`） |
| M3 | 撤回 `gen.ts:4133` `fnCalleeType` 分流 | `exec_tests.ts` #99（`d289_direct` 等） | `exec_tests.ts` `exit=1`（回到 `未定义的方法 rec.f`） |
| M4 | 撤回 `gen.ts:4294` `this.gplace(c)` → `this.gp(c).code` | `d291_callee_temp_heap_fn_leak.jn` | `exit=1`（`✗ temp callee leaks：leak [LEAK] box fn 结束时仍存活`） |

---

## `patch_census` 与 `impact_scan` 实测（对照 `origin/develop`）

### `patch_census.py`
- 汇总：`S=51 (0)`、`F=21 (0)`、`T=7 (0)`、**`R=297 (-1)`**、**`W=111 (0)`**（`post_inst.ts +1` / `type_utils.ts -1`）、`K=38 (0)`、`G=9 (0)`。
- 逐文件变化说明：
  - `backend/js/gen.ts`：`R: 54 (-1)`（删除旧残缺 `TypeFn` 分支及对应补丁注释）；
  - `verify/decl_check/post_inst.ts`：`W: 1 (+1)` 与 `type_utils.ts`：`W: 5 (-1)`（`nestedRefAfterSubst` 统一收口迁入 `post_inst.ts` 唯一入口，净增量 0）。

### `impact_scan`（默认与 `--allow-vnext` 结果完全一致）
- 统计：当前树 `5777` 文件；可比 `5732`；只在当前 `45`（新增语料）；相同 `5718`；**新增拒绝 `4`**；**新增接受 `0`**；**其他诊断变化 `10`**。`library/`、`benchmarks/`、`compiler/tests/spec_corpus/` 变化均为 **0**。
- 与第 0 步 `impact-predict` 核对：
  - **命中原预测（9 个）**：新增拒绝 `r06_body_opt_borrow.jn`、`v01_opt_handle.jn`、`v02_opt_dyn.jn`（3 个）；其他变化 `a8_body_only.jn`、`a8_body_opt.jn`、`a8_boxed.jn`、`r12_struct_guard_handle.jn`、`h12_typeid_view_neg.jn`、`h12b_typeid_view_inferred.jn`（6 个）。
  - **经用户决策 Q1 选 A 确认并补入 `impact-predict` 的 5 个 `docs/tests/` 历史反例探针（均属 `D127` 预期内漏报收口，0 误报）**：
    1. `[新增拒绝]` `docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/h13b_shadow_generic_renamed.jn`（错误 `0→1`，+ `E0340`）：该探针首行注释明确期望 `tid<str>()` 报 1 条 `E0340`，原 `fnTypeidParams` 旁路漏报显式 `tid<str>()`，本单收口后按预期报出；
    2. `[其他变化]` `docs/design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/h13a_shadow_generic_named_document.jn`（错误 `1→2`，+ `E0340`）：同上，补齐第 14 行 `tid<str>()` 的 `E0340`；
    3. `[其他变化]` `docs/design/archive/v0.2-acceptance-probes/2026-11-15_spec_pending_markers_census_probes/a8_local.jn`（错误 `3→4`，+ `E0305`）：`Box { v: new heap U { v: 1 } }` 推断构造（`ctorInst`）同步补齐 `E0305`；
    4. `[其他变化]` `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/cases/h28.jn`（错误 `1→2`，+ `E0305`）：传递泛型别名 `HB2<str>` → `HB<str>` → `heap str` 补齐 `E0305`；
    5. `[其他变化]` `docs/design/archive/v0.2-acceptance-probes/2026-11-22_p33_owned_boxable_probes/p02_boxed_body_leak.jn`（错误 `2→3`，+ `E0305`）：原名即 `p02_boxed_body_leak`，补齐调用点 `f(own u)` 的 `E0305`。

---

## 提交

- `75823871`：`[agy-code] docs(tasks): T-20261127-s2-4-prep-cleanup 第0步结构设计卡、起点正交扫描与台账登记 D299/D300`
- `cb917c15`：`[agy-code] fix(compiler): D127 + D232 泛型实例化后复查收口为唯一入口（含函数体与外层 T?）`
- `409e64c9`：`[agy-code] fix(compiler): D289 + D291 jrt 闭包字段调用分派与右值被调临时槽`
- `13c9ee84`：`[agy-code] docs(tasks): T-20261127-s2-4-prep-cleanup 实施收口、台账更新（D127/D232/D289/D291/D301-D303）与批次 fuzz 种子登记`
- Q1 选 A 更新 `impact-predict` 提交：见本分支最新提交

---

## 验证

- **G2（编码前红灯）**：新增 34 条 Group 1 反例语料基线全红（`run 27/62`）；`exec_tests.ts` Group 2 测试基线红灯（`未定义的方法 rec.f`）。
- **G4（提交态全量回归）**：
  - `cd compiler && node tools/regress.ts`：**41 / 41 项通过**（总耗时 272.6s）：
    - 四大真值源（E1～E4、E26）：全部一致（`builtin-check`: 56 类 / 3 错误 / 50 常量 / 352 方法）；
    - E16 规范语料：`共 2465 条：run 2436/2436 通过；gap 25 条；known 4 条（未修 4，已修 0）`；
    - E19 类型检查：`tsc 0 错误`；
    - E20 参考执行：`100 passed`（含 `D289` + `D291` 全部正交格与多模块 `a.mk(k)()`）；
    - E23 参考执行·差分：健全性缺陷 **`0（内存）/ 0（类型）`**；
    - E24 差分模糊：健全性缺陷 **`0（内存）/ 0（类型）`**；
    - E36 `typeOf` 写入冲突：7050 单元，冲突 **`0`**；
    - E37 模块级状态守卫：15/15 一致；
    - E40 约束展开唯一入口守卫：47 文件，0 绕过；
  - `cd compiler && node tools/regress.ts --catalog`：出处 `309` 个 ID，清单 `309` 个 ID，一致；
  - `cd compiler && node tools/fuzz.ts --n 3000 --seed 228163000 --show 0`：变异体 `2052`（跳过 `948`），参考执行 `181832` 步，不可达变多 `0`，接受 `321`（干净 `223`，未验证 `98`），健全性缺陷 **`0（内存）/ 0（类型）`**；
  - `d291_callee_temp_heap_fn_leak.jn`：`jenny run` 2 项通过 2，未通过 0；
  - `cd compiler && node tools/docs_audit.ts`：失效链接 0 个（157 个文件）；
  - `node tools/preflight.ts --task T-20261127-s2-4-prep-cleanup --base origin/develop`：经 Q1 选 A 更新 `impact-predict` 后全部 8 项通过（退出码 `0`，预测外 0 处）。

---

## 没做 / 交接

- 未放开 `gc` 门禁、未加 `gc` 谓词行（留给 S2.4 直接往 `POST_INST_TYPE_RULES` / `POST_INST_EXPR_RULES` / `POST_INST_DECL_RULES` 加行）；
- 未改规范、`next/08` 诊断注册表与文法；未碰 `D292` / `D294`；
- 自检与全部门禁通过，交接给 `claude-acceptance` 做独立验收。

---

## 需留意事项（告知）

1. **新登记基线 🔴 Major 缺陷 [`D299`](../../ledger/compiler.md#d299)**：`decl_check/call_sig.ts:88` `fnTypeOfBinding` 无条件剥离外层 `TypeNullable`，未窄化 `heap? fn(...)` 可直调且 `null` 时运行时报 `illtyped`；根因独立，建议高优单开清障单。
2. **新登记基线 🟡 Minor 缺陷 [`D300`](../../ledger/compiler.md#d300)**：`decl_check/member_access.ts:182` 对元组分量闭包调用 `t.p0(...)` 误报 `E0339`；根因独立，已入 Minor 清债池。
3. **新登记口径不一致 [`D301`](../../ledger/compiler.md#d301)**（回应第 0 步核对补充 #1）：非泛型具体类型位置 `handle(own) TreeOnly`（`E0106-N63`、`E0227-N35`～`N37` 依赖）与 `ThreadLocal<DomainBound>` 零诊断，而泛型实例化后按 P-33 / 两阶段谓词报 `E0335` / `E0713`；本单不改具体类型位置行为，待用户裁定“类型位置统一拦还是仅构造点拦”。
4. **新登记已知漏报 [`D302`](../../ledger/compiler.md#d302) 与能力缺口 [`D303`](../../ledger/compiler.md#d303)**（回应第 0 步核对补充 #3、#4）：多态递归超 `POST_INST_MAX_DEPTH = 16` 截断记 `depthLimitHits` 不崩溃不自造码（`D302`）；外部依赖仅发布 `.jni` 无 `.jn` 时无法复查其泛型函数体（含 `.jn` 时已由 `E0305-N39` 覆盖，签名由 `E0305-N38` 覆盖，仅 `.jni` 缺口登 `D303`）。
5. **`D289` 同源顺带根治右值接收者双求值**：`mk_stack_holder(mut cnt).f(5)` 单次求值已由 `exec_tests.ts` #99 锁住。
6. **`next/08` `E0305` 说明文字滞后提醒**：本单不改规范，仅更新编译器 `codes.ts` `FIX[E0305]`，留待后续文档单（如 `S2.4-0`）同步回填 `next/08`。
7. **用户决策 Q1 选 A 补记**：`impact_scan` 较第 0 步初版预测多出的 5 个 `docs/tests/` 历史反例探针（`h13b_shadow_generic_renamed.jn`、`h13a_shadow_generic_named_document.jn`、`a8_local.jn`、`h28.jn`、`p02_boxed_body_leak.jn`）已获用户决策 Q1 选 A 确认为预期内 `D127` 漏报收口并补入 `impact-predict`（`library/`、`benchmarks/`、`spec_corpus/` 均为 0 变化）。

---

## 流程摩擦

- 第 0 步已报 `B-20261127-s2-4-prep-cleanup/fuzz_seeds.json` 缺预建；本编码阶段无新增流程摩擦。
