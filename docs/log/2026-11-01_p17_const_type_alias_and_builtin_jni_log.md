# `P-17 v9`（编译期常量 `const`、受控常量泛型 `<T, const N: isize>`、类型别名 `type`、`isize`/`usize` 平台透明别名、类型集约束 `<T: A | B>`、`ptr<T>` 与内建蓝图直通）实施日志

> **日期**：2026-11-01
> **关联计划**：[`docs/plan/archive/p17_const_type_alias_and_builtin_jni_plan.md`](../plan/archive/p17_const_type_alias_and_builtin_jni_plan.md)
> **关联提案**：[`docs/design/archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md`](../design/archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md)（`v9`，已拍板）
> **关联验收报告**：[`docs/tests/2026-11-01_p17_verification_report.md`](../tests/2026-11-01_p17_verification_report.md)
> **Git 提交序列**：
> - `9172500`：`docs(p17): finalize P-17 v9 proposal and add implementation plan`
> - `da33873`：`feat(p17-1): expand grammar, diagnostics, attributes and parser for const, type alias, const generics and type union bounds`
> - `c2fc6aa`：`feat(p17-2): update next/10 SOT, cross-specs, @builtin closed schema and builtin-sync dual-path equivalence`
> - `8680298`：`feat(p17-3): implement CTFE, type alias/set, const generics, evalLayout, setCalls, static E0713 and corpus migration`
> - `9377920`：`feat(p17-4): fix independent acceptance findings B1-B4, Major 1 and Minor 1-2`

---

## 1. 背景与实施切片概览

[`P-17 v9`](../design/archive/v0.2-working-specs/proposals/const_and_executable_builtin_jni_proposal.md) 经过四轮独立复审后正式拍板，旨在彻底解决四大结构性问题：
1. **编译期常量 `const` 与全局状态 `static` 职责正交分离**：引入一等公民 `const NAME: T = Expr`（顶层、`struct` 体内、`impl` 块内），并将全局 `static` 收敛为带 `@tls` 的线程局部绑定或 `shared(mode) U` / `FiberLocal<U>` / `ThreadLocal<U>` 显式并发容器（违者报 `E0704` / `E0713`）；
2. **顶层 `type` 类型别名、`isize`/`usize` 平台透明别名与 `<T: A | B>` 类型集约束**：支持普通值类型别名（`ValueTypeAlias`）、平台条件别名（`isize` / `usize`）与类型集别名（`TypeSetAlias`：如 `SignedInt`、`Numeric`），以及泛型参数类型集并集约束 `<T: A | B>` 与跨模块参数化效果摘要 `EffectSummary.setCalls`；
3. **受控常量泛型 `<T, const N: isize>` 与 `[Expr]T`**：支持 12 个离散值类型/别名（8 个定宽整数、`isize`/`usize`、`bool`、`char`）作为常量泛型形参，统一 `Array<T, const N: isize>` 的内建蓝图表示；
4. **`@builtin` 封闭键值 Schema 与可执行 `library/builtin/*.jni`**：消除 `library/builtin/*.jni` 中 `pub static MAX: i64` 无初值伪语法与 `/* compiler-synthesized */` 魔法注释，实现 44 个定宽标量常量的机器可读初值、6 算子受控布局解释器 `evalLayout`，并在 `builtin-check` 中强制执行 `.jni` AST $\leftrightarrow$ `builtins.gen.ts` 逐项语义等价校验。

按照 [`docs/plan/archive/p17_const_type_alias_and_builtin_jni_plan.md`](../plan/archive/p17_const_type_alias_and_builtin_jni_plan.md)，实施拆分为 `P17-1`、`P17-2`、`P17-3` 三个原子子切片推进。

---

## 2. 子切片实施轨迹与关键工程决策

### 2.1 子切片 `P17-1`（`da33873`）：文法、诊断码、属性与前端 AST 扩充

1. **文法单一真值源（[`next/00_syntax_and_control_flow.md`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md)）**：
   - 将 `const` 收入 §1.2 全局保留字表（保留字总数 49 $\to$ 50）；
   - §1.3 将 `isize` / `usize` 更新为按目标平台字长展开的透明类型别名（64 位下展开为 `i64` / `u64`，32 位下展开为 `i32` / `u32`）；
   - 附录 A EBNF 新增 8 条产生式（134 $\to$ 142）：`ConstDecl`、`TypeAliasDecl`、`TypeAliasRhs`、`PlatformTarget`、`ConstGenericParam`、`ConstIntType`、`TypeUnionBound`、`ConstArgExpr`；
   - 扩充 `StructMember` 与 `ImplDecl` 支持 `ConstDecl`，扩充 `BaseType` 定长数组为 `"[" , Expr , "]"`，扩充 `AttrArg` 支持 `Ident = (Literal | Ident)` 键值形式，为 `EnumDecl` / `ErrorDecl` / `TraitDecl` 补齐 `[ AttributeList ]`。
2. **诊断码与属性真值源（[`next/08`](../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)、[`next/09`](../design/archive/v0.2-working-specs/specs/next/09_attributes_registry.md)）**：
   - 新登记 3 个现行诊断码：`E0342_CYCLIC_TYPE_OR_CONST`、`E0343_TYPE_SET_IN_VALUE_POSITION`、`E0344_NON_CONST_EXPR`（诊断码总数 113 $\to$ 116）；
   - 新登记 `@builtin` 属性（属性总数 10 $\to$ 11，限定 `ownerPkg === "<builtin>"`）。
3. **前端 AST 与解析器（`surface_ast.ts`、`rd_parser.ts`、`printer.ts`、`desugar.ts`、`feature_gate.ts`）**：
   - 在 `rd_parser.ts` 中实现 `<T, const N: isize>`、`<T: A | B>`、顶层/结构体内/`impl` 块内 `const`、顶层 `type Name = ...`（普通别名、`|` 并集、平台条件块）、`[Expr]T` 数组类型长度表达式，以及类型实参列表中字面量与括号常量表达式 `ConstArgExpr` 的无歧义解析。

### 2.2 子切片 `P17-2`（`c2fc6aa`）：`next/10` 真值源、跨卷同步与 `builtin-sync` 双路门禁

1. **内建真值源（[`next/10_builtins_registry.md`](../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md)）与跨卷同步**：
   - 更新 `next/10` 表 1–表 4：登记 26 个内建类/特征（含 `ptr<T>`、`Array<T, const N: isize>`、`Slice<T>`、`Nullable<T>`、`Result<T, E>`、`DynObject<Trait>`、`HeapBox<T>`、`UniqueMove`、`Default`、`Clone`）、3 个内建错误、50 个关联常量（44 个定宽标量常量全部给出机器可读初值，如 `i8.MIN = -128`、`i64.MIN = -9223372036854775807 - 1`、`char.MIN = '\0'`、`f64.INFINITY = 1.0 / 0.0`；`isize`/`usize` 的 6 个关联常量通过透明别名自动继承 `i64`/`u64` 或 `i32`/`u32`）、5 个标量类型集别名（`SignedInt`、`UnsignedInt`、`Int`、`Float`、`Numeric`）以及 339 个内建方法（所有 `.len()`、`.cap()`、下标、`repeat(n: isize)`、`truncate(len: isize)`、`SlotPut.Placed(isize)` 统一为 `isize`）；
   - 同步更新 `core/01`、`core/04`、`surface/03`、`next/01`、`next/02` 中的规则与规范示例（将 `static` 常量示例更新为 `const`，补入 `EffectSummary.setCalls` 与 `Default`/`Clone` 语义）。
2. **`builtin_sync.ts` 升级与 `.jni` $\leftrightarrow$ `builtins.gen.ts` 双向语义等价门禁**：
   - 生成的 `library/builtin/{marker,scalars,string,vec,slots}.jni` 100% 合法可解析，零魔法注释；
   - `builtin-check` 除逐字节比对生成物外，新增 **解析 `library/builtin/*.jni` AST 并校核 `@builtin` 封闭键值 Schema 及与 `builtins.gen.ts` 的双向语义等价性**。

### 2.3 子切片 `P17-3`（`8680298`）：CTFE、类型集约束、`evalLayout`、`setCalls`、`jrt` 与语料迁移

1. **预装载 `library/builtin/*.jni` 与 `@builtin` 门禁（`resolver.ts`、`decl_check.ts`）**：
   - 用户模块使用 `@builtin` 一律报 `E0112_UNKNOWN_ATTRIBUTE`；
   - 用户顶层声明与预导入内建公开名重名报 `E0317_DUPLICATE_DECLARATION`；
   - 用户代码直接引用非 `pub` 内部辅助声明（`ptr`、`Slice`、`Array`、`Nullable`、`Result`、`DynObject`、`HeapBox`）报未知类型，直接访问私有内建字段（`_ptr`/`_len`/`_cap`/`_data`）报 `E0339_UNKNOWN_MEMBER_OR_METHOD`。
2. **`type` 别名分类、环检测（`E0342`）、值位置门禁（`E0343`）与 `isize`/`usize` 透明展开**：
   - 在 `decl_check.ts` 构建 `TypeAliasDecl` 与 `ConstDecl` 的依赖图，DFS 检出循环引用报 `E0342_CYCLIC_TYPE_OR_CONST`；
   - 递归区分 `ValueTypeAlias` 与 `TypeSetAlias`：凡直接或间接包含 `|` 并集或引用 `TypeSetAlias` 的别名归为 `TypeSetAlias`，出现在变量/形参/返回值/字段/数组元素/`sizeof`/`new` 等值类型位置时立即报 `E0343_TYPE_SET_IN_VALUE_POSITION`；
   - `isize`/`usize` 在类型等价性、字面量期望定型、关联常量与方法查找、运算符检查及 `predicates.ts` 中按当前目标平台字长（默认 64 位 `i64`/`u64`，支持 `setTargetPointerBits(32)` 切换为 `i32`/`u32`）完全透明展开。
3. **CTFE 编译期常量求值器（`E0344`）与受控常量泛型 `<T, const N: isize>`**：
   - 支持整数字面量、浮点字面量、布尔/字符/字符串字面量、已声明 `const` 与标量关联常量、泛型体内 `const N` 形参、`sizeof`/`alignof`/`typeid`、一元/二元算术与位运算（整数除零、负数移位、有符号/无符号定宽溢出均在编译期拦截并报 `E0344_NON_CONST_EXPR`，IEEE 754 浮点支持 `1.0 / 0.0`、`0.0 / 0.0`）、`.as<U>()` 转换、复合定长数组与元组常量；
   - 定长数组类型 `[Expr]T` 与常量泛型实参 `<T, Expr>` 强制经 CTFE 求值，非常量或负数组长度报 `E0344_NON_CONST_EXPR`，不同常量值（如 `[4]i32` vs `[8]i32`）严格区分类型。
4. **类型集约束 `<T: A | B>` 与跨模块效果摘要 `EffectSummary.setCalls`**：
   - 定义处对 `<T: A | B>` 候选集 $S = \{C_1, \dots, C_k\}$ 逐一校验体内二元算符、一元算符、`.as<U>()`、关联常量与方法的全体候选支持性及返回类型精确一致性（不一致报 `E0339`/`E0312`）；实例化点校验实参 $A \in S$（违者报 `E0515_TRAIT_BOUND_UNSATISFIED`）；
   - `effect_inferencer.ts` 扩展 `EffectSummary.setCalls: SetCallEntry[]`，在具体候选实例化时精确查询 $(C_m, \text{op})$ 的效果集并校验包级 `allow_effects`（违者报 `E0204_EFFECT_GRANT_VIOLATION`），在泛型转发时重绑定外层形参。
5. **6 算子受控布局解释器 `evalLayout`（`type_id.ts`）**：
   - 实现 `scalar(N)`、`fields`、`array(T, N)`、`nullable(T)`、`result(T, E)`、`enum` 六大算子及 32/64 位指针字长自适应：
     - `sizeof<Ordering>() == 1`、`alignof<Ordering>() == 1`（无载荷枚举 `1B`）；
     - `sizeof<SlotPut<i64>>() == 16`、`alignof<SlotPut<i64>>() == 8`（带载荷枚举 tag + 载荷对齐）；
     - `sizeof<i32 ! BoundsError>() == 16`、`sizeof<[16]u8 ! BoundsError>() == 24`（`result(T, E)` 按 `max(sizeof(T), 8)` 与 `max(alignof(T), 8)` 计算）；
     - `sizeof<heap fn(i64) -> i64>() == 24`（64 位）/ `12`（32 位）。
6. **`static` 职责收敛（`E0704` / `E0713`）与 `SlotPut` 元组变体修复**：
   - 顶层不带 `@tls` 的 `static` 仅允许 `shared(mode) U`、`FiberLocal<U>` 或 `ThreadLocal<U>`（其余类型报 `E0704_CROSS_DOMAIN_SEND`），且 `ThreadLocal<U>` 与 `@tls static` 强制满足 `¬DomainBound(U)`（违者报 `E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`），`E0704` 与 `E0713` 语料由 `gap` 升格为 `run`；
   - 修复 `decl_check.ts` 与 `gen.ts` 中 `SlotPut<T>` 的历史记录变体偏差，统一为 `SlotPut.Placed(isize)` / `SlotPut.Full(T)` 元组变体。

### 2.4 子切片 `P17-4`（`9377920`）：独立验收问题全量修复（B1–B4、Major 1、Minor 1–2）

针对独立验收报告（[`docs/tests/2026-11-01_p17_independent_acceptance.md`](../tests/2026-11-01_p17_independent_acceptance.md)）检出的 4 项 Blocker、1 项 Major 与 2 项 Minor，逐一落地根治：

1. **Blocker B1（`result(T, E)` 布局公式与 `P-17 v9` §2.2 / §4.4 #5 对齐，`type_id.ts`）**：
   - 将 `evalResultLayout` 修正为 `align = Math.max(ok.align, 8); size = alignUp(alignUp(8, align) + Math.max(ok.size, 8), align)`（其中 `void` 为 `{ size: 0, align: 1 }`）；
   - 修正后：`void ! BoundsError` = `16B`、`i32 ! BoundsError` = `16B`、`i64 ! BoundsError` = `16B`、`String ! StrError` = `24B`（64 位）/ `16B`（32 位）、`Vec<u8> ! MyErr` = `32B`（64 位）/ `24B`（32 位）、`[3]i64 ! AnyError` = `32B`。
2. **Blocker B2（三轨闭包布局区分 `fn` / `gc fn` 与 `heap fn`，`type_id.ts`）**：
   - 遵循 `next/00 §6` 与 `P-17 v9` §4.4 #5：栈轨 `fn(...) -> R` 与托管轨 `gc fn(...) -> R` 均为 `2 * P`（64 位 `16B` / 32 位 `8B`），仅独占堆轨 `heap fn(...) -> R` 为 `3 * P`（64 位 `24B` / 32 位 `12B`）。
3. **Blocker B3（普通无载荷 `enum` 最小无符号整数判别式统一进 `evalEnumLayout`，`type_id.ts`）**：
   - 删除普通枚举固定 `4B` 的旧分支，统一使用 `evalEnumLayout` 按变体数 $V$ 选择最小判别式：$V \le 256 \implies \texttt{u8}\ (1\text{B}, \text{align } 1)$；$256 < V \le 65536 \implies \texttt{u16}\ (2\text{B}, \text{align } 2)$；$V > 65536 \implies \texttt{u32}\ (4\text{B}, \text{align } 4)$；带载荷枚举按 `align = max(tagAlign, maxPayloadAlign)` 与 `alignUp(alignUp(tagSize, maxPayloadAlign) + maxPayloadSize, align)` 计算。
4. **Blocker B4（`sizeof<T ! E>()` / `alignof<T ! E>()` / `typeid<T ! E>()` 文法与解析打通，`next/00` & `expr_core/index.ts`）**：
   - 更新 `next/00` 附录 A `TypeQueryExpr = ( "sizeof" | "alignof" | "typeid" ) , "<" , TypeExpr , [ "!" , ErrorSpec ] , ">" , "(" , ")" ;`，运行 `grammar-sync` / `grammar-check` 同步；
   - 在 `expr_core/index.ts` 的 `typeQueryNud` 中支持可选 `! ErrorSpec` 解析并构造 `TypeResult`。
5. **Major 1（`__ts_<Param>` 候选序号见证协议、`switch (__ts_<Param>)` 穷尽分派与 `__map[__ts_U]` 子集重映射，`gen.ts` & `jrt.ts`）**：
   - 在 `gen.ts` 中递归展开类型集别名并按 `(pkgModKey, canonicalKey)` 典范序排列去重候选集 $S = [C_0, \dots, C_{k-1}]$（使 `i64 | i32` 与 `i32 | i64` 具有完全一致的序号 `0 -> i32, 1 -> i64`），同时合并 `.jni` 蓝图与 `.jn` 实现的泛型参数约束（`effectiveTypeParams`）；
   - 为每个类型集形参在生成函数签名注入 `__ts_<Param>` 见证形参；
   - 对泛型体内的 `coerce`、一元运算、二元运算、`.as<U>()`、`sizeof<T>()` / `alignof<T>()` / `typeid<T>()`、`T.CONST`、`T.f(...)` 与 `recv.m(...)` 生成基于 `switch (__ts_<Param>)` 的穷尽静态分派；
   - 在泛型子集转发调用 `mid<U: Small>` $\to$ `leaf<T: Big>` 时自动生成静态重映射表 `const __map_U_T = [...]` 并传入 `__map_U_T[__ts_U]`。
6. **Minor 1 & Minor 2（`type_id.ts` 6 算子收口、泛型实参字面量推导补齐与测试断言修正）**：
   - 将 `type_id.ts` 重构收口为 6 个正交算子函数（`evalScalarLayout`、`evalFieldsLayout`、`evalArrayLayout`、`evalNullableLayout`、`evalResultLayout`、`evalEnumLayout`）；
   - 在 `decl_check.ts` 的 `sigOf` 中补齐泛型调用实参的 `inferLiteralTargetType` 回退，修复无后缀浮点/整数字面量传入多参数类型集泛型函数时的 `E0313` 误报；
   - 修正 `tests/builtins/run_tests.ts` 中 `Vec<u8 ! MyErr>` / `Vec<Vec<u8> ! MyErr>` 的断言期望，并新增 `T14`（B1–B4 专项）与 `T15`（Major 1 专项）。

### 2.5 子切片 `P17-5`：`FaultCode` 内建运行期故障码枚举登记与双路生成

1. **规范真值源登记与跨卷同步（`next/10`、`core/04`、`next/02`）**：
   - 在 [`docs/design/specs/next/10_builtins_registry.md`](../design/archive/v0.2-working-specs/specs/next/10_builtins_registry.md) §0.3、表 1（`BUILTIN_TYPES`）与表 4（`BUILTIN_METHODS`）正式登记 `FaultCode`（`enum`，`1B`，`TrivialCopy ∧ ¬IsView ∧ ¬NeedsDrop`，对应 `library/builtin/marker.jni`）与 `FaultCode.name(self) -> str`（返回 `next/08 §4` 标准 `SCREAMING_SNAKE_CASE` 故障名）；内建总数扩充至 **27 类 / 3 错误 / 50 常量 / 340 方法**；
   - 在 [`docs/design/specs/core/04_errors_and_effects.md`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §7.5 增补 `pub enum FaultCode`（14 个非退役运行期故障变体 `0..13`）与 `FaultCode.name(self) -> str` 的内建蓝图契约说明；
   - 在 [`docs/design/specs/next/02_concurrency_and_fiber.md`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) §5.3 将 `TaskError` 的 `Faulted` 变体升级为 `Faulted(FaultCode)`，使生产级 `panic = contain` 拆除隔离单元后父任务/监督树可通过结构化 `FaultCode` 精确匹配子任务故障原因。
2. **`builtin-sync` / `builtin-check` 双路生成与 `next/08 §4` `PANIC_LEVELS` 交叉门禁（`builtin_sync.ts`、`builtins.gen.ts`、`library/builtin/marker.jni`）**：
   - 在 `builtin_sync.ts` 中新增 `FAULT_CODE_NAME_MAP`（14 个 `PascalCase` 变体到 `SCREAMING_SNAKE_CASE` 故障名的 1:1 映射），向 `library/builtin/marker.jni` 发射 `pub enum FaultCode` 与 `impl FaultCode { pub fn name(self) -> str }`，向 `builtins.gen.ts` 导出 `FAULT_CODE_VARIANTS` 与 `FAULT_CODE_NAME_MAP`；
   - 在 `verifyJniAstAgainstRegistry` 中新增 `FaultCode` 枚举变体序列校验及 `Object.values(FAULT_CODE_NAME_MAP).sort()` 与 `next/08 §4` `Object.keys(PANIC_LEVELS).sort()` 的 1:1 双向一致性门禁。
3. **编译器与 `jrt` 运行时接线（`type_id.ts`、`predicates.ts`、`decl_check.ts`、`desugar.ts`、`gen.ts`、`jrt.ts`）**：
   - `type_id.ts`：注册 `FaultCode`（`1B`）及 `FaultCode?`（14 个变体 < 255，判别标签 `255` 表 `null`，保持 `1B` 空位优化）；
   - `predicates.ts`：将 `FaultCode` 纳入 `SCALARS`（满足 `TrivialCopy`、`Send`、`Sync`、`ArenaStorable`、`¬IsView`、`¬NeedsDrop`）；
   - `decl_check.ts` / `desugar.ts` / `gen.ts` / `jrt.ts`：注册 `FaultCode` 14 个无载荷变体，支持穷尽 `match` 静态检查与 `FaultCode.name(self) -> str` 运行期方法调用，并新增 `T16` 专项测试（`16/16` 全绿）。

---

## 3. 遇到的摩擦点与修复记录

1. **`evalConstVal` 与 `evalConstTypeQuery` 互递归导致调用栈溢出**：
   - **现象**：运行 `sema` 测试时，`const` 初值中含 `sizeof<[N]i32>()` 触发 `RangeError: Maximum call stack size exceeded`。
   - **根因**：`evalConstVal` 遇到 `TypeQueryExpr` 调用了 `evalConstTypeQuery(e, idx.typeQueryContext)`，而 `evalConstTypeQuery` 原本只是包装调用 `ctx.evalConstInt(e)`，后者又回调 `evalConstVal(e, ...)` 形成死循环；此外 `idx.typeQueryContext.evalConstInt` 返回了 `bigint` 而非 `number`。
   - **修复**：在 `decl_check.ts` 的 `evalConstVal` 中对 `TypeQueryExpr` 直接调用 `evalTypeId` / `evalLayout`，并将 `idx.typeQueryContext.evalConstInt` 修正为返回 `Number(v.v)`。
2. **`new stack [n]T` 触发 `E0344_NON_CONST_EXPR` 误报（`E0309`/`E0310` 语料回归）**：
   - **现象**：`spec_corpus` 中 `E0309-N1/P1` 与 `E0310-N1/P1` 使用了 `new stack [n]i64 { fill: 0 }`（其中 `n` 为运行期形参），被 `checkConstruct` 中的 `ArrayHead` 常量长度检查误报 `E0344`。
   - **根因**：`new stack [n]T` 是规范允许的唯一运行期长度栈数组分配形式，不应按定长数组类型 `[N]T` 要求 `n` 为编译期常量。
   - **修复**：在 `checkConstruct(e, inNewConstruct)` 中传入 `inNewConstruct` 标志，当位于 `NewExpr` 内部时豁免 `ArrayHead` 的编译期常量长度要求（仅对字面量负数检查非负性）。
3. **`E0344-P1.jn` 数组填充语法与诊断常量名对齐**：
   - **现象**：新写的 `E0344-P1.jn` 误写了 Rust 风格的 `[0; 16]` 触发 `E0105`；`tests/builtins/run_tests.ts` 中 `T11`–`T13` 使用了简写诊断码名及 `i32(10)` 函数式转型写法。
   - **修复**：将 `E0344-P1.jn` 修正为 Jenny 合并构造语法 `[BUF_LEN]u8 { fill: 0 }`；将 `run_tests.ts` 中的诊断常量对齐至 `next/08` 完整名称（`E0112_UNKNOWN_ATTRIBUTE`、`E0343_TYPE_SET_IN_VALUE_POSITION`、`E0344_NON_CONST_EXPR`、`E0515_TRAIT_BOUND_UNSATISFIED`、`E0704_CROSS_DOMAIN_SEND`、`E0713_DOMAIN_BOUND_IN_THREAD_LOCAL`）并使用 `i32 { 10 }` 标量构造语法。
