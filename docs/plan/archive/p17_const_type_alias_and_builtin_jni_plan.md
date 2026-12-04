# `P-17 v9`（编译期常量 `const`、受控常量泛型 `<T, const N: isize>`、类型别名 `type`、`isize`/`usize` 平台透明别名、类型集约束 `<T: A | B>`、`ptr<T>` 与内建蓝图直通）实施计划

> **状态**：**已完成（2026-11-01，`P17-1` `da33873` / `P17-2` `c2fc6aa` / `P17-3` `8680298` 全部落地并通过 26/26 回归验收；实施日志见 [`docs/log/2026-11-01_p17_const_type_alias_and_builtin_jni_log.md`](../../log/2026-11-01_p17_const_type_alias_and_builtin_jni_log.md)，验收报告见 [`docs/tests/2026-11-01_p17_verification_report.md`](../../tests/2026-11-01_p17_verification_report.md)）**
> **依据提案**：[`docs/design/archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md`](../../design/archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md)（`v9`，已通过四轮独立评审并正式拍板）
> **所属阶段**：[`docs/plan/next_full_implementation_plan.md`](../next_full_implementation_plan.md) 阶段 2 入口前置底座（紧随 `S1.5` 之后）
> **工程纪律**：严格遵循 [`AGENTS.md`](../../../AGENTS.md) §2（`plan` $\rightarrow$ `log` $\rightarrow$ `tests` 与按子切片 Git 提交）与 §3.3（受影响规范卷、真值源生成物、编译器、`jrt`、语料与回测清单在同一子切片内切换）。

---

## 1. 目标与核心交付物（In-Scope）

将已拍板的 **[`P-17 v9`](../../design/archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md)** 完整合入正式规范卷、四大单一真值源生成管线、编译器前端/语义/效果推导与 `jrt` 参考执行底座：

1. **文法、诊断码、属性与内建真值源扩充（`next/00, 08, 09, 10`）**：
   * **`const` 编译期常量与 `static` 职责收敛**：`const` 收入 [`next/00 §1.2`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 全局保留字；支持顶层、`struct` 体内、`impl` 块内 `const NAME: T = Expr`（强制机器可读初值 `= Expr`）；全局不带 `@tls` 的 `static` 收敛为 `shared(mode) U`、`FiberLocal<U>` 或 `ThreadLocal<U>`（满足 `¬DomainBound(U)`，违者报 `E0713`）；
   * **顶层 `type` 类型别名与 `<T: A | B>` 类型集约束**：支持普通透明类型别名（`ValueTypeAlias`）、平台条件透明别名（`isize` / `usize`）与类型集别名（`TypeSetAlias`：含 `SignedInt`、`UnsignedInt`、`Int`、`Float`、`Numeric`）；循环依赖报 **`E0342_CYCLIC_TYPE_OR_CONST`**，类型集误用为值类型报 **`E0343_TYPE_SET_IN_VALUE_POSITION`**；
   * **受控常量泛型 `<T, const N: isize>` 与 `[Expr]T`**：支持 12 个离散值类型/别名（8 个定宽整数、2 个平台字长别名 `isize`/`usize`、`bool`、`char`）作为常量泛型形参，非常量实参或负数组长度报 **`E0344_NON_CONST_EXPR`**；
   * **`@builtin` 封闭键值 Schema 与可执行 `library/builtin/*.jni`**：在 `next/09` 登记 `@builtin`（仅 `ownerPkg === "<builtin>"` 可用，用户代码写 `@builtin` 报 `E0112`）；升级 `builtin-sync` / `builtin-check`，全量生成带 `@builtin` 属性、44 个定宽标量常量机器可读初值（含 `char.MIN = '\0'` 与 IEEE 754 `1.0 / 0.0` 等）、5 个类型集别名、`ptr<T>`、`Array<T, const N: isize>`、`Slice<T>`、`Nullable<T>`、`Result<T, E>`、`DynObject<Trait>`、`HeapBox<T>`、`UniqueMove`、`Default`/`Clone` 及 `.len()`/`.cap()` $\to$ `isize` 的 `library/builtin/*.jni` 与 `builtins.gen.ts`，并执行 `.jni` AST $\leftrightarrow$ `builtins.gen.ts` 逐项语义等价校验。
2. **语义检查、受控布局算子 `evalLayout`、参数化效果摘要 `EffectSummary.setCalls` 与 `jrt` 跑通**：
   * **CTFE 编译期常量求值器**：支持字面量、已声明 `const`/关联常量/`const N`、`sizeof`/`alignof`/`typeid`、整数与 IEEE 754 浮点算术（整数除零/溢出报 `E0344`）、位运算、比较逻辑、`.as<U>()`、复合数组 `[N]T { ... }` / `[N]T { fill: e }` 与元组常量；
   * **6 算子受控布局解释器 `evalLayout`（32/64 位自适应）**：实现 `scalar(N)`、`fields`、`array(T, N)`、`nullable(T)`、`result(T, E)`、`enum`（修复无载荷枚举如 `Ordering` 为 `1B`、`SlotPut<i64>` 为 `16B`、`result(T, E)` 联合对齐及 `heap fn` `24B` 布局）；
   * **类型集约束 `<T: A | B>` 分派与 `EffectSummary.setCalls` 跨模块效果推导**：在 `decl_check.ts` 校验全体候选的算符/方法/返回类型精确一致性，在 `effect_inferencer.ts` 记录并传播 `setCalls: [(T_j, op)]`（具体候选实例化时精确代入并校验 `E0204`，泛型转发时重绑定外层形参），在 `jrt`/`gen.ts` 实现候选序号 `__ts_Tj` 分派；
   * **统一 `SlotPut<T>` 元组变体与存量语料 `static` $\to$ `const` 迁移**：修复 `decl_check.ts` 与 `gen.ts` 中 `SlotPut` 的记录变体历史偏差，统一为 `SlotPut.Placed(isize)` / `SlotPut.Full(T)`；将存量语料中用于标量/字符串常量的顶层 `static` 一次性迁移为 `const`。

---

## 2. 子切片拆分与依赖顺序（3 个原子子切片）

```mermaid
flowchart LR
    P17_1["P17-1：文法、诊断码、属性与前端 AST 扩充\nnext/00, 08, 09 + grammar/diag/attr-sync\n+ const / type / <const N> / <T: A|B> / [Expr]T 解析"]
    P17_2["P17-2：next/10 内建真值源、@builtin 封闭 Schema 与 builtin-sync 升级\nnext/10, core/01, 04, next/01, surface/03\n+ isize/usize 透明别名 + 44 常量初值 + AST<->gen.ts 门禁"]
    P17_3["P17-3：CTFE、type 别名/类型集约束、evalLayout、EffectSummary.setCalls 与语料迁移\nresolver / decl_check / type_id / effect_inferencer / jrt\n+ E0342..E0344 + SlotPut 修复 + 全量回归验收"]

    P17_1 --> P17_2 --> P17_3
```

---

## 3. 各子切片详细实施清单

### 3.1 子切片 `P17-1`：文法（`next/00`）、诊断码（`next/08`）、属性（`next/09`）与前端解析器扩充

1. **[`docs/design/specs/next/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)**：
   * §1.2 关键字表：将 `const` 收入全局保留字表（49 $\to$ 50）；§1.3 内建标量说明更新 `isize`/`usize` 为平台字长透明别名；
   * §2.1 / §2.4 / 附录 A EBNF：新增 `ConstDecl`、`TypeAliasDecl`、`ConstGenericParam`、`TypeUnionBound`、`ConstArgExpr`；扩充 `StructDecl`/`ImplDecl` 成员含 `ConstDecl`；扩充 `BaseType` 定长数组长度为 `"[" , Expr , "]"`；扩充 `AttrArg` 为 `[ Ident , "=" ] , ( Literal | Ident )`；为 `EnumDecl`/`ErrorDecl`/`TraitDecl` 补齐 `[ AttributeList ]`；
   * 运行 `node compiler/src/jenny.ts grammar-sync` 与 `grammar-check`。
2. **[`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)**：
   * 新增登记 **`E0342_CYCLIC_TYPE_OR_CONST`**（现行）、**`E0343_TYPE_SET_IN_VALUE_POSITION`**（现行）、**`E0344_NON_CONST_EXPR`**（现行）；
   * 运行 `node compiler/src/jenny.ts diag-sync` 与 `diag-check`。
3. **[`docs/design/specs/next/09_attributes_registry.md`](../../design/archive/v0.2-working-specs/specs/next/09_attributes_registry.md)**：
   * 登记 `@builtin` 属性（附着位置：`struct`/`enum`/`trait`/`error`/`type`/`fn`；仅 `ownerPkg === "<builtin>"` 可用，用户代码使用报 `E0112_UNKNOWN_ATTRIBUTE`）；
   * 运行 `node compiler/src/jenny.ts attr-sync` 与 `attr-check`。
4. **前端 AST 与递归下降解析器（`surface_ast.ts`、`rd_parser.ts`、`desugar.ts`、`feature_gate.ts`）**：
   * 支持 `ConstDecl`（顶层、`struct` 体内、`impl` 块内）、`TypeAliasDecl`（普通与 `|` 并集）、`ConstGenericParam`（`<const N: IntType>`）、`TypeUnionBound`（`<T: A | B>`）、键值 `AttrArg`、`[Expr]T` 数组类型长度表达式、`<...>` 中的常量实参 `ConstArgExpr`（字面量与 `(Expr)`）。

### 3.2 子切片 `P17-2`：`next/10` 内建真值源、`@builtin` 封闭 Schema 与 `builtin-sync` 双路语义门禁

1. **规范卷同步更新**：
   * [`docs/design/specs/next/10_builtins_registry.md`](../../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md)：更新表 1–表 4（`isize`/`usize` 平台透明别名、`void`/`never` 保留字不生成 `StructDecl`、`.len()`/`.cap()`/下标与 `SlotPut.Placed(isize)` 统一为 `isize`、44 个定宽标量常量的机器可读 `= Expr` 初值、5 个标量类型集别名、`ptr<T>`、`Array<T, const N: isize>`、`Slice<T>`、`Nullable<T>`、`Result<T, E>`、`DynObject<Trait>`、`HeapBox<T>`、`UniqueMove`、`Default`/`Clone`）；
   * [`docs/design/specs/next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)、[`core/01_types.md`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)、[`core/04_errors_and_effects.md`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)、[`surface/03_stdlib_surface.md`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md)：同步 `Default`/`Clone` 语义、`<T, const N: isize>`、`<T: A | B>`、`EffectSummary.setCalls` 与 `isize` 长度/下标契约。
2. **`compiler/src/sema/builtin_sync.ts` 升级**：
   * 生成带 `@builtin(...)` 封闭键值 Schema 与 `pub const NAME: T = Expr` 初值的 `library/builtin/{marker,scalars,string,vec,slots}.jni` 及 `compiler/src/sema/builtins.gen.ts`；
   * 在 `builtin-check` 中实现 **§2.1 `@builtin` 封闭 Schema 机械校验** 与 **`.jni` AST $\leftrightarrow$ `builtins.gen.ts` 逐项语义等价门禁**。

### 3.3 子切片 `P17-3`：CTFE、类型别名/类型集约束、`evalLayout`、`EffectSummary.setCalls` 与全量验收

1. **名字解析、CTFE 与类型别名/类型集（`resolver.ts`、`decl_check.ts`、`predicates.ts`、`ownership_checker.ts`）**：
   * 预装载 `library/builtin/*.jni`（`ownerPkg = "<builtin>"`），拦截用户代码写 `@builtin`（`E0112`）、重名定义（`E0317`）、直接引用非公开内部类（`ptr`/`Slice`/`Array`/`Nullable`/`Result`/`DynObject`/`HeapBox`）或私有字段；
   * 实现 `type` 别名与 `const` 常量的 Tarjan/DFS 环检测（**`E0342_CYCLIC_TYPE_OR_CONST`**）、`ValueTypeAlias` vs `TypeSetAlias` 递归分类、值位置门禁（**`E0343_TYPE_SET_IN_VALUE_POSITION`**）与 CTFE 求值器（**`E0344_NON_CONST_EXPR`**）；
   * 实现 `isize`/`usize` 按目标字长（默认 64 位 `i64`/`u64`，支持 32 位 `i32`/`u32` 配置）透明展开；
   * 实现 `<T, const N: isize>` 与 `<T: A | B>` 定义处候选集检查与实例化检查（`E0515`）；
   * 闭合 `static` 顶层类型检查（允许 `shared(mode) U`、`FiberLocal<U>`、`ThreadLocal<U>` 且对 `ThreadLocal<U>` 检查 `¬DomainBound(U)` `E0713`）；
   * 修复 `SlotPut<T>` 为规范元组变体 `Placed(isize)` / `Full(T)`。
2. **受控布局解释器 `evalLayout`（`compiler/src/sema/type_id.ts`）**：
   * 实现 `scalar(N)`、`fields`、`array(T, N)`、`nullable(T)`、`result(T, E)`、`enum` 六大算子（含 `Ordering` `1B`、`SlotPut<i64>` `16B`、`result(T, E)` 联合布局、`heap fn` `24B` 及 32/64 位切换支持）。
3. **参数化效果摘要 `EffectSummary.setCalls`（`compiler/src/verify/effect_inferencer.ts`）与 `jrt` 后端（`gen.ts`、`jrt.ts`）**：
   * 在 `effect_inferencer.ts` 实现 `setCalls: [(T_j, op)]` 收集、具体候选代入与泛型转发重绑定（越界报 `E0204_EFFECT_GRANT_VIOLATION`）；
   * 在 `gen.ts` / `jrt.ts` 实现 `const` 折叠、`__const_N` 传递、`__ts_Tj` 类型集分派、`Default`/`Clone` 方法调用与 `SlotPut` 元组变体运行期支持。
4. **语料迁移与全量门禁验收**：
   * 存量语料中标量/字符串顶层 `static` 迁移为 `const`；
   * 补齐 `E0342`、`E0343`、`E0344` 的 `spec_corpus` 正反例及 `P-17 v9` §6 全部门禁单测；
   * 跑通 `regress.ts`、`spec_corpus.ts --strict`、`ref_exec.ts`、多种子 `fuzz.ts` 与 `regress.ts --catalog`，出具日志与验收报告。

---

## 4. 独立验收问题修复清单（子切片 `P17-4`）

根据 [`docs/tests/2026-11-01_p17_independent_acceptance.md`](../../tests/2026-11-01_p17_independent_acceptance.md) 独立复验报告（4 Blocker / 1 Major / 2 Minor），在子切片 `P17-4` 中逐项清零：

1. **Blocker B1（`result(T, E)` 布局公式修复，`compiler/src/sema/type_id.ts`）**：
   * 严格按 `P-17 v9` §2.2 & §4.4 #5 实现：`sizeof(E) = 16, alignof(E) = 8`（8B 错误码 + 8B 载荷），`align = max(alignof(T), 8)`（`T = void` 时 `size = 0, align = 1`），`size = alignUp(alignUp(8, align) + max(sizeof(T), 8), align)`。
   * 覆盖 `void ! E`（`16B`）、`i32 ! E`（`16B`）、`i64 ! E`（`16B`）、`String ! E`（64 位 `24B` / 32 位 `16B`）、`Vec<u8> ! E`（64 位 `32B` / 32 位 `24B`）、`[3]i64 ! AnyError`（`32B`）。
2. **Blocker B2（`gc fn` 与 `heap fn` 闭包三轨布局修复，`compiler/src/sema/type_id.ts`）**：
   * 栈局部借用闭包 `fn(...) -> R` 与托管闭包 `gc fn(...) -> R` 均为 `2 * P`（64 位 `16B`、32 位 `8B`，`{ env, call }`）；仅独占闭包 `heap fn(...) -> R` 为 `3 * P`（64 位 `24B`、32 位 `12B`，`{ env, call, drop_fn }`）。
3. **Blocker B3（普通无载荷 `enum` 最小判别式规则统一，`compiler/src/sema/type_id.ts`）**：
   * 移除 `Ordering` / `SlotPut` 按名字特判分支，所有内建与用户 `enum` 统一走 `evalEnumLayout`：按变体总数 $V$ 选择最小无符号整数判别式（$V \le 256 \implies \texttt{u8}\ (1\text{B}, \text{align } 1)$；$256 < V \le 65536 \implies \texttt{u16}\ (2\text{B}, \text{align } 2)$；$V > 65536 \implies \texttt{u32}\ (4\text{B}, \text{align } 4)$），无载荷枚举直接返回 `{ size: tagSize, align: tagAlign }`，带载荷枚举按判别式与载荷联合对齐计算。
4. **Blocker B4（`sizeof<T ! E>()` / `alignof<T ! E>()` / `typeid<T ! E>()` 解析器支持，`next/00` & `expr_core/index.ts`）**：
   * 在 [`docs/design/specs/next/00_syntax_and_control_flow.md`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 附录 A.6 将 `TypeQueryExpr` 产生式更新为 `( "sizeof" | "alignof" | "typeid" ) , "<" , TypeExpr , [ "!" , ErrorSpec ] , ">" , "(" , ")" ;` 并执行 `grammar-sync`；
   * 在 `compiler/src/syntax/expr_core/index.ts` 的 `typeQueryNud` 中消费可选 `! ErrorSpec` 并构造 `TypeResult`，打通源码级 `sizeof<T ! E>()` 端到端链路。
5. **Major 1（`<T: A | B>` 候选序号见证参数 `__ts_<Param>`、`switch` 分派与子集重映射表 `__map[__ts_U]`，`gen.ts` & `jrt.ts`）**：
   * 严格按 `P-17 v9` §2.4 规则 4：递归展开类型集别名并按 `(pkgModKey, canonicalKey)` 规范化去重排序得到 $S_j = [\tau_0, \dots, \tau_{n-1}]$；
   * 泛型函数签名注入 `__ts_<Param>` 见证参数（合并 `.jni` 蓝图约束）；函数体内针对 `T_j` 的关联常量、关联函数、实例方法、二元/一元算符、`.as<T>()` 强转与字面量强制转换生成穷尽 `switch (__ts_<Param>)`；
   * 泛型套泛型子集转发 `g<U: S_sub>` $\to$ `f<T: S_super>` 生成静态重映射数组 `__map[__ts_U]` 并传入被调函数。
6. **Minor 1 & Minor 2（单测断言修正、`evalLayout` 去特判与验收文档同步）**：
   * 修正 `compiler/tests/builtins/run_tests.ts` 中 `Vec<u8> ! MyErr` 的断言值（64 位 `32B` / 32 位 `24B`），补齐 `B1–B4` 与 `Major 1` 的源码级端到端单测，并同步更新实施日志与验收报告。

---

## 5. 子切片 `P17-5`：`FaultCode` 内建运行期故障码枚举登记与双路生成

1. **规范与第四真值源登记（`next/10`、`core/04`、`next/02`）**：
   * 在 [`docs/design/specs/next/10_builtins_registry.md`](../../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md) 表 1（`BUILTIN_TYPES`）登记 `FaultCode`（`现行`，`marker.jni`，`builtin_enum`，`TrivialCopy`，`enum (1B)`），1:1 对应 [`next/08_diagnostics_registry.md` §4](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 全部 14 个非退役运行期故障变体（`IntegerOverflow`、`DivideByZero`、`IndexOutOfBounds`、`ContractViolation`、`RefcountOverflow`、`OutOfMemory`、`StackOverflow`、`RuntimeBorrowViolation`、`BorrowCountOverflow`、`StackAllocBadLength`、`HandlePoolDestroying`、`HandleDestroyWithLiveGuard`、`FaultDuringTeardown`、`DomainSealedAccess`）；
   * 在 `next/10` 表 4（`BUILTIN_METHODS`）登记 `FaultCode.name(self) -> str`（返回静态字面量池中的标准大写故障名，如 `"DIVIDE_BY_ZERO"`，`Origin = ∅`）；
   * 在 [`docs/design/specs/core/04_errors_and_effects.md` §7.5](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) 与 [`docs/design/specs/next/02_concurrency_and_fiber.md` §3 & §11.4](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) 同步 `FaultCode` 与 `TaskError.Faulted(FaultCode)`。
2. **双路生成与编译器、`jrt` 接入（`builtin_sync.ts`、`predicates.ts`、`decl_check.ts`、`gen.ts`、`jrt.ts`）**：
   * 更新 `compiler/src/sema/builtin_sync.ts` 在 `library/builtin/marker.jni` 生成 `pub enum FaultCode` 与 `impl FaultCode { pub fn name(self) -> str }`，并在 `builtin-check` 中校验 `FaultCode` 14 个变体与 `PANIC_NAMES` 非退役集合一致；
   * 在 `predicates.ts`、`decl_check.ts`、`gen.ts` 与 `jrt.ts` 中接入 `FaultCode` 枚举变体、1B 布局（`sizeof<FaultCode>() == 1`）、自动合成 `Eq`/`Hash` 及 `.name(self) -> str` 执行语义；
   * 在 `compiler/tests/builtins/run_tests.ts` 新增 `FaultCode` 专项测试并跑通全量回归。
