# P-30：`@spin` 编译期元编程完整提案（`@spin if` / `@spin expr` / `@spin fn` / `@spin dsl` 与 `.spun` 两阶段架构）

- **提案编号**：`P-30`
- **提案级别**：A 级（跨核心语义、表面文法、泛型特化、编译期求值与 `.spun` 两阶段代码生成架构的语言设计提案）
- **状态**：待评审（自检通过，待独立评审）
- **起草日期**：2026-11-17
- **关联任务**：[`docs/handoff/T-20261117-spin-proposal.md`](../../../handoff/T-20261117-spin-proposal.md)
- **前置与关联文档**：
  - 现行规范：[`next/00_syntax_and_control_flow.md` §3.6、附录 A.7、附录 B.2](../next/00_syntax_and_control_flow.md)、[`next/01_traits_and_generics.md` §2.2、§3.1–§3.5、§4.1、§4.2](../next/01_traits_and_generics.md)、[`next/09_attributes_registry.md` §1.1](../next/09_attributes_registry.md)、[`surface/02_modules_and_blueprint.md` §2](../surface/02_modules_and_blueprint.md)、[`core/01_types.md` §1.4](../core/01_types.md)、[`core/02_ownership_and_borrowing.md` §3.1](../core/02_ownership_and_borrowing.md)
  - 关联提案：
    - [`P-07`（`compile_time_spin_and_syntax_tail_proposal.md`）](./compile_time_spin_and_syntax_tail_proposal.md)：§2.1–§2.3 关于 `@spin if`、`@spin expr`、`@spin fn`、`@spin dsl` 的设计及 §5 待裁定项 1–3 由本提案（`P-30`）正式接续并整体收口（同时纠偏 `P-07` §1/§2.3 当初未经实测即裁撤 `@spin dsl` 的草率结论）。
    - [`P-16`（`compile_time_reflection_and_meta_attributes_proposal.md`）](./compile_time_reflection_and_meta_attributes_proposal.md) 及评审报告 [`docs/tests/2026-11-02_stage2_proposals_review.md` §3.3](../../../tests/2026-11-02_stage2_proposals_review.md)：本提案通过“两阶段解析 → 按需实例化落盘 `.spun` → 二次解析实例函数”的架构，从根源上消解了编译期结构展开与 [`next/01` §3.2](../next/01_traits_and_generics.md#L305-L344) 字典传递模式的冲突。
    - [`P-17`（`const_and_executable_builtin_jni_proposal.md`）](./const_and_executable_builtin_jni_proposal.md)：已拍板并合入标量编译期常量求值（`evalConstVal`）与 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()`，并在 §2.4 预留与 `@spin` 的衔接接口。
    - [`P-29`（`variadic_type_params_and_tuple_declaration_proposal.md`）](./variadic_type_params_and_tuple_declaration_proposal.md)：在 §1.1、§4.5、§8 项 1 中将变长类型包 `...T` 的编译期展开留给 `P-30` 裁定边界。
  - 关联台账：[`docs/tests/2026-11-06_r15_deferred_issues.md`](../../../tests/2026-11-06_r15_deferred_issues.md) `D166`（第 274 行）
  - 实测探针集：[`docs/tests/2026-11-17_p30_spin_probes/`](../../../tests/2026-11-17_p30_spin_probes/README.md)（含 [`run_all.ts`](../../../tests/2026-11-17_p30_spin_probes/run_all.ts) 与 [`results_current.txt`](../../../tests/2026-11-17_p30_spin_probes/results_current.txt)）

---

## 1. 动机与现状实测

### 1.1 规范承诺与历史演进脉络（含对 `@spin dsl` 历史裁定的复盘纠偏）

Spinning Jenny 在 [`next/00_syntax_and_control_flow.md` §3.6 第 302–304 行](../next/00_syntax_and_control_flow.md#L302-L304) 中以织布机纺纱（Spinning）为隐喻定义了 `@spin` 编译期元编程机制：

> 原文摘录（[`next/00_syntax_and_control_flow.md` 第 302–304 行](../next/00_syntax_and_control_flow.md#L302-L304)）：
> “`@spin if cond { ... } else { ... }`（编译期条件分支，**取代旧 `#if`**）、`@spin expr { ... }`、`@spin fn` 声明；落盘目录 `.spun/`。文法见附录 A §A.7，语义见 [`../next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) 与元编程卷。”

与此同时，泛型卷 [`next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) 将 `@spin if T is <IntrinsicPredicate>` 作为**泛型所有权与生命周期派发的核心抓手**：
- [`next/01` §2.2 第 287–291 行](../next/01_traits_and_generics.md#L287-L291)：将 `@spin if` / `@spin expr` 列为类型级分支在编译期折叠的配套能力；
- [`next/01` §4.1 第 498 行](../next/01_traits_and_generics.md#L498)：规定泛型参数默认按保守假设（`UniqueMove ∧ NeedsDrop`）检查，“只有显式标注 `T: TrivialCopy` 约束，或在 `@spin if T is TrivialCopy` 分支内，才允许按值隐式复制”；
- [`next/01` §4.2 第 569–577 行](../next/01_traits_and_generics.md#L569-L577)：给出泛型容器利用 `@spin if T is GcTrace` 与 `@spin if T is SharedValue` 在编译期消除无用 GC 扫描路径、特化引用计数克隆路径的规范示例。

回顾 `@spin` 在阶段 1～2 的演进，曾出现过两处因“尚未想清楚 `@spin` 两阶段实现机制”而留下的历史遗留问题：

1. **对 `P-07` 草率裁撤 `@spin dsl` 的复盘与纠偏**：
   - 在 `next/00` 初版附录 A.7 中曾列有 `SpinDecl = ... | "@spin" , "dsl" , Ident , "{" , { DslRule } , "}" ;`，但因当时尚未设计 `DslRule` 的两阶段解析机制，在 `next/00` 附录 B.2 第 6 条挂账为“EBNF 产生式缺口”。
   - 2026-11-01 起草 [`P-07`（`compile_time_spin_and_syntax_tail_proposal.md`）§1 第 19 行、§2.3](./compile_time_spin_and_syntax_tail_proposal.md#L19) 时，为了快速清空附录 B.2 挂账，在未做任何实测或架构推演的情况下写下了“导致大模型幻觉率（`SHR`）飙升”的定性断语，并在提交 `a2ef4ca8`（`S2.0-1`）中将 `@spin dsl` 从附录 A.7 删去。
   - **重新评估结论**：这一断语缺乏实测依据（违反 [`AGENTS.md` §3 铁律 7](../../../../AGENTS.md)）。事实上，`@spin dsl` 与泛型编译期模板只要采用**“第一阶段仅解析 DSL 语法树 $\rightarrow$ 遇到具体类型实例化点时运行 DSL 并落盘 `.spun/<mod>.spun.jn` $\rightarrow$ 第二阶段对 `.spun` 生成的具体实例函数再做一次标准解析与全量语义/借用检查”**的两阶段架构，既不需要改造现有的所有权/借用检查器，也不会绕过任何内存安全门禁。
2. **对 `P-16` 与 `next/01` 字典传递模式冲突的根因复盘**：
   - 在 [`docs/tests/2026-11-02_stage2_proposals_review.md` §3.3](../../../tests/2026-11-02_stage2_proposals_review.md#L123-L141) 中，`P-16` 之所以被指出与 [`next/01` §3.2](../next/01_traits_and_generics.md#L305-L344) 冲突，是因为当时试图在**不落盘 `.spun`、靠 `JnTypeDict` 字典传递单次编译的普通运行期泛型函数 `fn`** 内部直接做任意字段反射展开。
   - 一旦区分**“模式 I：普通运行期函数内的内联 `@spin if` / `@spin expr`（兼容 `JnTypeDict` 字典传递，内存内折叠）”**与**“模式 II：`@spin dsl` 及 `@spin` 泛型模板函数（按具体类型实参两阶段展开落盘 `.spun`，二次解析为具体实例函数）”**，两条路径各司其职，冲突迎刃而解。

### 1.2 编译器与参考执行（`jrt`）现状实测

通过走查编译器源码并运行 [`docs/tests/2026-11-17_p30_spin_probes/`](../../../tests/2026-11-17_p30_spin_probes/README.md) 下的 18 个探针（实测输出见 [`results_current.txt`](../../../tests/2026-11-17_p30_spin_probes/results_current.txt)），现行实现（分支 `S2.2`）在五个环节存在结构性断链：

1. **语法解析与门禁层（`SpinFnDecl` / `SpinExpr` 无门禁放行，但丢弃可见性且拒解析 `@spin dsl`）**：
   - [`compiler/src/syntax/spin_meta/index.ts:43-95`](../../../../compiler/src/syntax/spin_meta/index.ts#L43-L95) 将 `spin_meta` 特性的 `tier` 设为 `"mvp"`（第 91 行），无 `gate` 规则，因此 `@spin fn`（`SpinFnDecl`）、`@spin if` 与 `@spin expr`（`SpinExpr`）均正常产出 AST，不报 `E0109`。
   - [`compiler/src/syntax/core_decl/index.ts:80-81`](../../../../compiler/src/syntax/core_decl/index.ts#L80-L81) 消费 `pub` / `pkg` 后调用 `p.dispatchDecl(vis)`，但 [`spin_meta/index.ts:22`](../../../../compiler/src/syntax/spin_meta/index.ts#L22) 的 `parseAtDecl(p: Parser)` 未接收 `vis` 参数，静默丢弃 `pub` / `pkg`（**实测**：[`p14a_pub_spin_fn_syntax.jn`](../../../tests/2026-11-17_p30_spin_probes/p14a_pub_spin_fn_syntax.jn)）；且 [`spin_meta/index.ts:57`](../../../../compiler/src/syntax/spin_meta/index.ts#L57) 遇到 `@spin dsl` 直接报 `E0105`（**实测**：[`p17_spin_dsl_two_phase.jn`](../../../tests/2026-11-17_p30_spin_probes/p17_spin_dsl_two_phase.jn)）。
2. **名字解析层（`resolver.ts` 完全漏接 `SpinFnDecl`，导致形参与函数名均报 `E0347`）**：
   - 在 [`compiler/src/resolve/resolver.ts:188`](../../../../compiler/src/resolve/resolver.ts#L188)（`valueKeys`）与 [`resolver.ts:815-832`](../../../../compiler/src/resolve/resolver.ts#L815-L832)（`collectTop`）中未登记 `SpinFnDecl`，导致任何对 `@spin fn` 的调用均报 `E0347_UNDECLARED_NAME`（**实测**：[`p09_spin_fn_pure_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p09_spin_fn_pure_pos.jn)）。
   - 在 [`resolver.ts:729-763`](../../../../compiler/src/resolve/resolver.ts#L729-L763) 的 `walkTop` 中，`SpinFnDecl` 落入 `default: walkChildren(stack, d)`，**未建立函数形参作用域**，导致 `@spin fn` 体内引用自身形参全部报 `E0347_UNDECLARED_NAME`（**实测**：`p09`～`p14`、`p16`）。
   - 在 `@spin if T is TrivialCopy` 中，`IsTestExpr` 的左操作数 `T` 被当作值位置标识符检查，报 `[E0347_UNDECLARED_NAME] T 是类型，不是值`（**实测**：[`p05_spin_if_generic_intrinsic_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p05_spin_if_generic_intrinsic_pos.jn)）。
3. **双向类型检查与常量求值层（`decl_check.ts` 拒绝定型且触发 `TyCoverageError` 内部错误）**：
   - [`compiler/src/verify/decl_check.ts:5296-5297`](../../../../compiler/src/verify/decl_check.ts#L5296-L5297) 的 `synthRaw` 对 `SpinExpr` 直接返回 `null`，且未纳入 `shellOf`（第 4618 行）：
     - 值位置 `SpinExpr` 报 `E0348_TYPE_NOT_PROVABLE`（**实测**：`p01`、`p08`）；
     - 块尾语句位置 `SpinExpr` 报 `E0336_MISSING_EXPLICIT_RETURN`（**实测**：`p02`）；
     - **非块尾语句位置 `SpinExpr`（后跟显式 `return`）触发 [`compiler/src/verify/ty_coverage.ts:55-60`](../../../../compiler/src/verify/ty_coverage.ts#L55-L60) 的 `TyCoverageError` 编译器内部错误（ICE）**（**实测**：[`p02b_spin_if_stmt_ice.jn`](../../../tests/2026-11-17_p30_spin_probes/p02b_spin_if_stmt_ice.jn)、[`p15_spin_if_ownership_sigma_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p15_spin_if_ownership_sigma_neg.jn)）。
   - `evalConstVal`（[`decl_check.ts:1811-2126`](../../../../compiler/src/verify/decl_check.ts#L1811-L2126)）对 `SpinExpr` 与 `@spin fn` 调用一律报 `E0344_NON_CONST_EXPR`（**实测**：`p12`）。
4. **借用与所有权 CFG 层**：[`compiler/src/verify/borrow_cfg/build.ts:742-747`](../../../../compiler/src/verify/borrow_cfg/build.ts#L742-L747) 将 `SpinExpr` 当作运行期双分支降级，未精化 `T is TrivialCopy` 等内建谓词。
5. **代码生成与 `jrt` 后端层**：[`compiler/src/backend/js/gen.ts:2807-2808`](../../../../compiler/src/backend/js/gen.ts#L2807-L2808) 对 `SpinExpr` 抛 `Unsupported("表达式 SpinExpr")`。

---

## 2. 三方取舍：主流系统语言对比与 Jenny 的双层 `@spin` 架构

| 维度 | Rust（`#[cfg]` + `const fn` + `macro_rules!`/`proc_macro`） | Zig（`comptime` 全语言统一解释） | C++20（`if constexpr` + `consteval` + 模板元编程） | Jenny（`P-30`：内联折叠 + 两阶段 `.spun` 白盒纺纱） |
| :--- | :--- | :--- | :--- | :--- |
| **语法体系** | 三套割裂体系：属性 `#[cfg]`、`const fn`、外置 `proc_macro` crate | 单一 `comptime` 关键字 | `if constexpr` + `consteval` + `<typename...>` 模板 | 统一收敛于 `@spin` 四种形态：`@spin if`、`@spin expr`、`@spin fn`、`@spin dsl` |
| **普通泛型内联分支** | 不支持在泛型内按 `T is Copy` 改变所有权移动规则 | 放弃泛型定义处类型检查，全靠单态化后鸭子类型检查 | `if constexpr` 未选中分支不查依赖类型，靠单态化展开 | **模式 I（内联折叠）**：定义处双分支全量检查（Dual-Branch Sema）+ 10 项闭合内建谓词精化，兼容 `--debug` 字典传递模式 |
| **DSL 与模板代码生成** | `proc_macro` 黑盒操纵 `TokenStream`，生成代码不落盘，报错行号与单步调试困难 | `comptime` 返回 `type` 匿名合成，无落盘源码 | 模板递归展开错误信息极长，无落盘源码 | **模式 II（两阶段 `.spun` 纺纱）**：阶段 1 只解析 DSL/模板语法树；遇到具体实例化点时运行 DSL 落盘 `.spun/<mod>.spun.jn`；阶段 2 二次解析 `.spun` 实例函数并走标准检查器 |
| **安全检查复用度** | `proc_macro` 展开后走类型检查，但宏定义本身跨 crate 编译慢 | 展开后按具体实例检查 | 展开后按模板实例检查 | `.spun/*.spun.jn` 为 100% 标准具体类型 Jenny 源码，**零改动复用现行 `resolver`、`decl_check`、`borrow_cfg` 与 `jrt`** |

---

## 3. 语义与推演（逐项回答交接文档 10 个核心问题）

### 3.1 问题 1：`@spin` 的完整能力边界与双模式分层架构

`P-30` 将 `@spin` 完整定义为四个正交语法构造，按其是否生成新声明/新实例函数划分为**两层执行模式**：

#### 模式 I：编译期值求值与内建条件裁剪（In-Place Folding，不生成新声明）
1. **`@spin if <SpinCond> { ... } [ else { ... } | else @spin if ... ]`**：编译期条件分支（平台配置与泛型内建属性分派）。
2. **`@spin expr { ... }`**：编译期求值块（静态表生成、复杂常量计算，结果原位折叠为常量字面量/构造式 AST）。
3. **纯值 `@spin fn name(...) -> RetType { ... }`**：返回标量、字符串、定长数组、元组或纯值 `struct`/`enum` 的纯编译期函数（与 `P-17` `evalConstVal` 统一求值引擎）。

#### 模式 II：两阶段 `.spun/` 代码纺纱（Two-Phase `.spun` Code Weaving，按具体实例化点生成代码）
4. **`@spin dsl <name>(...) { ... }` 与带类型/结构展开的 `@spin fn <name><T>(...)`**：
   - **第一阶段（初遍解析）**：编译器仅将 `@spin dsl` 定义与块级调用（或带结构展开的 `@spin` 模板函数）解析为编译期语法树节点（`SpinDslDecl` / `SpinTemplateDecl`），登记入模块编译期符号表，**不对未实例化的模板体强跑普通运行期函数的 `decl_check`**；
   - **按需实例化与 `.spun/` 落盘**：当且仅当遇到顶层/语句级 `@spin <dsl>` 调用或带**具体类型实参**的 `@spin` 模板调用时，编译期解释器运行该 DSL 语法树，按 `(模板标识, 规范化实参元组)` 计算哈希去重，将生成的标准 Jenny 源码格式化写入 **`.spun/<module>.spun.jn`**；
   - **第二阶段（二次解析实例函数 + 标准全量检查）**：编译器对 `.spun/<module>.spun.jn` 再次执行标准的 `lex -> parseTokens`，产出普通的具名 `FnDecl` / `StructDecl` / `ImplDecl`，并入模块 AST 后送入现行 `resolver` $\rightarrow$ `decl_check` $\rightarrow$ `ownership_checker`（`borrow_cfg`）$\rightarrow$ `effect_inferencer` $\rightarrow$ `jrt` / C99 后端。

---

### 3.2 问题 2：`@spin if` 的条件谓词集、分支语义与泛型交互（核心纸面推演）

#### 3.2.1 允许的条件谓词集（`SpinCond`）

`@spin if` 的条件表达式 `cond` 必须是类型为 `bool` 的**编译期可判定谓词表达式（`SpinCond`）**，由以下三类原子谓词经逻辑运算符 `!`、`&&`、`||` 及括号组合而成：

1. **普通编译期布尔常量表达式**：
   - 布尔字面量 `true`、`false`；
   - 引用模块级 `const`、调用纯值 `@spin fn`、或对 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` 进行算术与关系比较（`==`、`!=`、`<`、`<=`、`>`、`>=`）所得的 `bool` 表达式。
2. **闭合的平台与构建配置谓词（`spin.<key>` 内建只读查询）**：
   编译器内置只读命名空间 `spin`，仅提供以下闭合属性与查询，且其与字符串/整数常量比较时静态校验候选值合法性：
   - `spin.target_os: string`：`{"linux", "macos", "windows", "wasi", "freestanding"}`；
   - `spin.target_arch: string`：`{"x86_64", "aarch64", "riscv64", "wasm32"}`；
   - `spin.target_pointer_width: usize`：`{32, 64}`；
   - `spin.target_endian: string`：`{"little", "big"}`；
   - `spin.profile: string`：`{"debug", "release", "test"}`；
   - `spin.gc_policy: string`：`{"cyclic", "rc_only", "forbid"}`（严格对齐 [`P-04` §3.1](./gc_acyclic_compile_option_proposal.md) 已拍板的三档 `gc_policy` 值）；
   - `spin.feature(name: string) -> bool`：实参必须是字符串字面量，且必须在当前包 `Tapestry.toml` 的 `[features]` 表中已声明。
3. **类型谓词测试（`T is <Predicate>`）——区分普通运行期泛型函数与 `.spun` 模板函数**：
   - **在普通运行期泛型函数 `fn f<T>(...)` 内（模式 I，须兼容 `--debug` 字典传递单次编译）**：
     - 右侧 `<Predicate>` 仅限 **10 项闭合编译器内建属性谓词**：
       - 所有权三态与析构类（[`core/01` §3](../core/01_types.md)、[`next/01` §4.1](../next/01_traits_and_generics.md#L490-L520)）：`TrivialCopy`、`UniqueMove`、`SharedValue`、`NeedsDrop`；
       - GC 追踪类（[`next/01` §4.2](../next/01_traits_and_generics.md#L568-L577)、[`next/03` §2.5](../next/03_gc_and_managed_heap.md)）：`GcTrace`；
       - 并发与存储域内建标记类（[`library/builtin/marker.jni`](../../../../library/builtin/marker.jni)）：`Send`、`Sync`、`ArenaStorable`、`TreeOnly`、`DomainBound`；
       - 以及具体类型（如 `T is i32`，等价于 `typeid<T>() == typeid<i32>()`）。
     - **在普通泛型 `fn` 内禁止 `T is <UserTrait>`**：因为普通泛型 `fn` 在字典传递模式下只编译一份代码，未在签名 `TraitBounds` 中声明的用户 `Trait` 没有传入 `JnWitnessDict` 见证表（探针 [`p06`](../../../tests/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn)）。
   - **在 `@spin` 模板函数 / `@spin dsl` 内（模式 II，走两阶段 `.spun` 按需实例化落盘）**：
     - 因为模式 II 在遇到具体实参类型时才展开落盘为 `.spun/<mod>.spun.jn` 中的具体实例函数，展开时具体类型 $\tau$ 已经确定，因此模式 II 内还允许测试 $\tau$ 是否实现了任意已知 `Trait`（`T is MyTrait`），并在选中分支内生成对 `x.my_method()` 的调用——该调用在阶段 2 二次解析 `.spun` 实例函数时作为具体类型方法调用接受 `decl_check` 检验！

#### 3.2.2 普通泛型函数内 `@spin if T is <IntrinsicPredicate>` 的定义处双分支检查与字典传递兼容推演

针对普通运行期泛型函数 `fn f<T>(x: T)` 内的 `@spin if`（[`next/01` §4.1–§4.2](../next/01_traits_and_generics.md#L490-L577)），对比三种候选方案：

| 维度 | 候选方案 A：死分支仅解析不查类型 | 候选方案 B（推荐）：**定义处双分支全量检查 + 内建所有权谓词精化（Dual-Branch Sema）** | 候选方案 C：普通泛型内禁止 `@spin if T is ...` |
| :--- | :--- | :--- | :--- |
| **死分支语义检查** | 未选中分支不跑 `resolver` 与 `decl_check`，死分支错误逃逸 | **`then` 与 `else` 均完整跑过 `resolver`、`decl_check`、`ownership_checker`** | 同 B |
| **与 `next/01 §3.2` 字典传递模式兼容性** | **不兼容**：字典传递模式下单份代码无法跳过死分支 | **完全兼容**：两分支均已通过定义处类型检查且不依赖额外 witness 方法，`--debug` 字典模式读 `JnTypeDict.pred_mask` 即可单份代码运行 | 虽兼容，但迫使 `next/01 §4.1–§4.2` 的容器全部退化为 `.spun` 模板 |

**方案 B 的形式化推演**：
1. **双向定型（`decl_check`）**：
   - 值位置 `@spin if` 必须带 `else`，且 $\Gamma, \Theta \vdash B_{\text{then}} : \tau_1$ 与 $\Gamma, \Theta \vdash B_{\text{else}} : \tau_2$ 同时成立并统一为同一类型 $\tau$（否则报 `E0345_TYPE_MISMATCH`，探针 [`p03`](../../../tests/2026-11-17_p30_spin_probes/p03_spin_if_branch_type_mismatch_neg.jn)）；任一分支出现未声明名字或未约束成员调用立即报 `E0347` / `E0339`（探针 [`p04`](../../../tests/2026-11-17_p30_spin_probes/p04_spin_if_unselected_branch_err_neg.jn)、[`p06`](../../../tests/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn)）。
   - 语句位置 `@spin if` 允许省略 `else`；两侧均显式 `return`/发散时整体视为已收敛出口（消除探针 [`p02`](../../../tests/2026-11-17_p30_spin_probes/p02_spin_if_stmt_pos.jn) 的 `E0336` 误报與 [`p02b`](../../../tests/2026-11-17_p30_spin_probes/p02b_spin_if_stmt_ice.jn) 的 `TyCoverageError` ICE）。
2. **所有权状态 $\sigma$ 与内建谓词精化（`ownership_checker` / `borrow_cfg`）**：
   - 在 `@spin if T is TrivialCopy` 的 `then` 分支内，类型参数属性环境精化为 $\Delta_{\text{pred}}[T \mapsto \text{TrivialCopy}]$，允许对 `x: T` 按位隐式复制而不移动 $\sigma(x)$（兑现 [`next/01` §4.1 第 498 行](../next/01_traits_and_generics.md#L498)）；在 `else` 分支保持保守态 $\text{UniqueMove} \land \text{NeedsDrop}$。
   - 汇合点按 [`core/02` §3.1](../core/02_ownership_and_borrowing.md) 的 $\varphi$-Join 合并 $\sigma_{\text{out}} = \sigma_{\text{then}} \sqcup \sigma_{\text{else}}$（若常量条件已静态确定，仅选中分支向汇合点传播出口状态，但未选中分支仍独立检查内部所有权合法性，探针 [`p15`](../../../tests/2026-11-17_p30_spin_probes/p15_spin_if_ownership_sigma_neg.jn)）。
3. **与 [`next/01` §3.2](../next/01_traits_and_generics.md#L331-L344) `JnTypeDict` 的指令级等价对接**：
   - `JnTypeDict` 提供 `pred_mask: u32`（及现有的 `drop_fn` / `retain_fn` / `trace_fn` 钩子）：`--debug` / `jrt` 字典传递模式读取 `__tdict_T.pred_mask & PRED_P` 执行分支，泛型函数仍只编译一份代码；`--release` 单态化模式在代换具体类型后直接折叠为常量 `true`/`false` 并消除死分支，双模式可观测行为 100% 等价。

---

### 3.3 问题 3：`@spin fn` 的纯度边界、能力集与类型系统定位

1. **允许的纯计算子集**：
   - 标量类型（`i8`..`u64`, `isize`, `usize`, `f32`, `f64`, `bool`, `char`）、不可变字符串 `string`、切片视图 `[]T`（借用编译期局部/常量数组）、定长数组 `[N]T`、元组 `(T1, ...)`、无自定义运行期 `drop` 的纯值 `struct`/`enum`，以及模式 II 中的 AST 片段类型（`TokenStream` / `CodeFragment` / `Ident`）；
   - 局部 `val` / `var`、`if` / `match`、`for` / `while` / `loop`、调用其他 `@spin fn`、读取 `const` 与 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()`。
2. **明确禁止的构造**（探针 [`p11`](../../../tests/2026-11-17_p30_spin_probes/p11_spin_fn_side_effect_neg.jn)）：
   - 外部效果调用（`io`、`fs`、`net`、`time`、`rand`、`env`、`ffi`）及调用普通运行期函数；
   - 运行期区域内存分配（`new heap`、`new gc`、`new arena`、`new handle`）；
   - 读写全局 `static`、并发原语（`spawn`、`async`/`await`、通道与锁）、运行期动态擦除（`dyn Trait`、`heap fn`）。
3. **类型系统定位**：
   - `@spin fn` 不是运行期一等函数值（不可赋给 `fn(...) -> R` 变量或闭包装箱）；
   - 在编译期上下文（`const`、`[N]T`、`@spin if` 条件、`@spin expr`、另一 `@spin fn`）中可直接调用；在普通运行期函数值位置调用纯值 `@spin fn` 建议用 `@spin expr { f(...) }` 显式标出编译期求值边界（见 §8 裁定项 2）。

---

### 3.4 问题 4：`@spin expr` 的求值时机、可产出值域与回填规则

1. **求值时机**：在 `resolver` 与 `decl_check` 完成类型检查后、进入 `borrow_cfg` 与代码生成前，由编译期求值器 `SpinEval` 执行块内语句并将结果回填为常量 AST 节点。
2. **编译期作用域隔离屏障**：`@spin expr` 可访问模块级 `const`、`@spin fn`、类型名及外层泛型参数 `T`（用于 `sizeof<T>()` 等），但**严禁捕获外层运行期函数的形参或局部 `val`/`var` 绑定**（违者报 `E0344_NON_CONST_EXPR`，探针 [`p16`](../../../tests/2026-11-17_p30_spin_probes/p16_spin_fn_non_const_arg_neg.jn)）。
3. **可回填值域（Liftable Types）**：标量、`string`、定长数组 `[N]T`、元组、以及递归由上述类型构成的纯值 `struct` / `enum` 构造式（如生成 `[256]u32` CRC 查找表）；禁止回填指向编译期局部栈帧的借用切片或运行期指针类型。

---

### 3.5 问题 5：求值终止性、步数预算与确定性保证

1. **双维度硬上限**（探针 [`p10`](../../../tests/2026-11-17_p30_spin_probes/p10_spin_fn_recursion_limit_neg.jn)）：
   - 默认最大调用栈深度 **`MAX_SPIN_CALL_DEPTH = 128`**；
   - 单次 `@spin` 根求值（含单次 `@spin dsl` 展开）默认最大步数 **`MAX_SPIN_STEPS = 100,000` 步**（可通过 `--spin-step-limit=<N>` 或 `Tapestry.toml` `[build] spin_step_limit` 调整，硬封顶 `10,000,000` 步）。
   - 超限立即中止求值并报编译期诊断（指向触发超限的调用点与根 `@spin` 入口）。
2. **算术与浮点确定性**：
   - 编译期整数除零、模零、溢出、移位越界静态捕获报错，绝不静默回绕；
   - 编译期浮点运算遵循 IEEE 754 binary32/binary64 标准舍入并将 NaN 规范化为静默正标准 NaN（`f64` 为 `0x7ff8_0000_0000_0000`），保证跨平台构建 100% 比特级一致。

---

### 3.6 问题 6：`@spin dsl` 与 `.spun/` 两阶段解析落盘架构（核心设计）

针对 [`next/00` §3.6](../next/00_syntax_and_control_flow.md#L302-L304) 的 `.spun/` 落盘机制与 `@spin dsl`，本提案确立**“按需两阶段解析 + `.spun` 白盒落盘 + 二次解析实例函数”**的完整工程方案：

#### 3.6.1 为什么“两阶段解析 + `.spun` 二次解析”没有任何架构阻碍？

```mermaid
flowchart TD
    P1["第一阶段：初遍解析 (.jn)<br>1. 普通声明解析为常规 AST<br>2. @spin dsl 与 @spin 模板仅解析为 Spin AST 节点<br>（不强跑未实例化模板的 decl_check）"]
    P1 --> Trigger{"扫描到具体实例化点？<br>1. 顶层/块级 @spin dsl 调用<br>2. @spin 模板传入具体类型实参 (τ₁, τ₂, ...)"}
    Trigger -- "无实例化点" --> Normal["仅检查普通 AST"]
    Trigger -- "有具体实例化点" --> Eval["运行 Spin 解释器 (100,000 步沙箱)<br>按 (模板键, 规范化实参元组) 计算短哈希<br>生成具体 Jenny 源码写入 .spun/<mod>.spun.jn"]
    Eval --> P2["第二阶段：二次解析 .spun/<mod>.spun.jn<br>经标准 lex → parseTokens 产出普通 FnDecl / StructDecl / ImplDecl"]
    P2 --> Sema["并入当前模块 AST，走现行全量检查与后端<br>resolver → decl_check → borrow_cfg → effect_inferencer → jrt / C99"]
```

1. **第一阶段：初遍解析 DSL 语法树（解决当年 `DslRule` 无产生式的问题）**：
   - **声明端（`@spin dsl` 定义）**：
     ```jenny
     @spin dsl fsm(machine_name: Ident, body: TokenStream) -> CodeFragment {
         // 在编译期解析 body 中的状态转移记号，用 quote { ... } 生成 enum 与 impl 代码片段
         ...
     }
     ```
   - **调用端（`@spin <dsl_name>` 块或 `@spin` 泛型模板调用）**：
     ```jenny
     @spin fsm(InvoiceFsm) {
         Draft  -> Issued : on(Issue)
         Issued -> Paid   : on(Pay)
     }
     ```
   - 在第一阶段解析时，词法器仍使用标准 Jenny Lexer；解析器遇到 `@spin <dsl_name>(...) { ... }` 时，只需按花括号 `{ ... }` 配对深度将块内记号收集为平衡记号树 **`TokenTree`**（标识符、字面量、标点与嵌套 `()`/`[]`/`{}` 分组），**无需在 EBNF 中为每种业务 DSL 编写专门的 `DslRule` 产生式**！
   - 同理，带有 `@spin` 编译期结构展开的泛型模板函数在第一阶段只保存其函数体 AST，不在未给定具体类型 `T` 时强行送入 `decl_check`。

2. **按需触发与 `.spun/<module>.spun.jn` 白盒落盘**：
   - **模式 I（内联常量 `@spin expr` 与普通函数内 `@spin if`）**：仅涉及标量/复合字面量折叠或已有分支二选一，不生成新函数或新类型，直接在内存 AST 中原位折叠，**不写盘**，保持高频小编译零磁盘开销。
   - **模式 II（`@spin dsl` 与 `@spin` 模板函数实例化）**：当遇到具体调用点（如 `@spin fsm(InvoiceFsm) { ... }` 或调用 `@spin fn format_with` 传入具体实参类型 `(i64, str)`）时：
     - 编译期解释器执行 DSL/模板函数，生成 `CodeFragment`（由 `quote { ... }` 构造的标准 Jenny 代码树，内部局部变量自动附加卫生前缀 `_spin_hyg_<id>` 防止名字污染）；
     - 编译器按 `(module_path, template_name, canonical_args_key)` 计算确定性短哈希（如 `format_with__spin_7f3a9c12`），格式化输出至 **`.spun/<module>.spun.jn`**（采用内容哈希比对：若磁盘上已存在同内容文件则跳过写入，兼顾只读缓存与增量构建），并将原调用点改写为调用该具体实例函数。

3. **第二阶段：二次解析 `.spun/<module>.spun.jn` 实例函数并走标准检查管线**：
   - 编译器对生成的 `.spun/<module>.spun.jn` 调用现有的 `lex` 与 `parseTokens`，解析出标准的 `StructDecl`、`EnumDecl`、`ImplDecl`、`FnDecl`；
   - 将这些具体声明并入当前模块 AST，随后**原封不动送入现有的 `resolver.ts` $\rightarrow$ `decl_check.ts` $\rightarrow$ `ownership_checker.ts`（`borrow_cfg`）$\rightarrow$ `effect_inferencer.ts` $\rightarrow$ `gen.ts`（`jrt` / C99）**！
   - **架构收益**：
     - **零安全漏检**：生成的 `.spun` 代码也是普通 Jenny 代码，任何类型不匹配（`E0345`）、移动后使用（`E0201`）、视图悬垂逃逸（`E0207`）都会被现行检查器 100% 拦截；
     - **真实行号与调试体验**：编译器诊断直接指向 `.spun/<module>.spun.jn:行号`（同时附带展开源点 `@spin` 的位置提示），IDE 跳转定义与 `jrt` 单步调试直接停在 `.spun` 真实源码行上。

4. **具体类型可达律（Concrete-Type Reachability Rule）**：
   - 由于模式 II 的 `.spun` 展开需要已知具体类型实参：
     - 允许从普通运行期函数传入具体类型（如 `i64`、`OrderRecord`）调用 `@spin` 模板函数；
     - 允许从一个 `@spin` 模板函数内部将类型参数 `T` 转发给另一个 `@spin` 模板函数（因为外层 `@spin` 模板在实例化时 `T` 已代换为具体类型）；
     - **禁止在未标记 `@spin` 的普通运行期泛型函数 `fn normal<T>(x: T)` 内部，拿擦除态的 `T` 调用需要 `.spun` 实例化的 `@spin` 模板/DSL**（编译器直接报错提示：将外层 `fn normal<T>` 标记为 `@spin fn`，或改用 `TraitBounds` 约束）。

---

### 3.7 问题 7：与 `const`（`P-17`）、固定长数组 `[N]T`、枚举判别值、类型位置的关系

[`P-17` §2.4](./const_and_executable_builtin_jni_proposal.md#L95-L152) 的 `evalConstVal`（[`decl_check.ts:1811-2126`](../../../../compiler/src/verify/decl_check.ts#L1811-L2126)）与模式 I 的 `@spin` 求值器统一合流：
- **`const X: T = <init>` 初值、`[N]T` 固定长数组长度 `N`、枚举显式判别值 `Variant = <expr>`**：均支持 `@spin expr { ... }`、直接调用纯值 `@spin fn(...)`、以及值位置 `@spin if`（探针 [`p12`](../../../tests/2026-11-17_p30_spin_probes/p12_spin_const_and_array_len_pos.jn)）。
- **类型表达式位置（`TypeExpr`）**：不在类型位置写 `@spin if`（类型级生成统一由顶层 `@spin dsl` 生成具名类型声明到 `.spun/`）。

---

### 3.8 问题 8：与 `.jni` 蓝图与模块可见性的关系

1. **可见性修饰与文法**：
   - `@spin fn` 与 `@spin dsl` 均支持可选可见性前缀 `[ Visibility ]`（`pub` / `pkg` / 私有），修复现行解析器丢弃 `pub` 的缺陷（探针 [`p14a`](../../../tests/2026-11-17_p30_spin_probes/p14a_pub_spin_fn_syntax.jn)）。
2. **`.jni` 蓝图双平面边界（遵守 [`surface/02` §2](../surface/02_modules_and_blueprint.md)“`.jni` 是模块对外唯一完整契约”铁律）**：
   - **纯增量铁律（Additive-Only）**：任何 `@spin dsl` 严禁暗中篡改、删除或重命名已手写声明的 `struct` 字段或函数签名；
   - **公开契约在 `.jni`、生成实现在 `.jn` $\rightarrow$ `.spun/*.spun.jn`**：
     - `.jni` 的 `jenny_decl` 围栏中禁止直接写 `@spin fn` 的实现函数体或未展开的 `@spin dsl` 块（探针 [`p13`](../../../tests/2026-11-17_p30_spin_probes/p13_spin_in_jni_blueprint_neg.jn)）；
     - 若模块通过 `@spin dsl` 生成供跨模块调用的公开类型或公开函数，其对外公开签名须声明在 `.jni` 中（或通过 `pub @spin fn` / `pub @spin dsl` 在 `.jni` 中声明签名契约），而 `.jn` 中的 `@spin dsl` 负责在 `.spun/<mod>.spun.jn` 中纺出对应的实现体（由现行 `checkMissingImpls` `E0104` 自动校验配对完整性）。

---

### 3.9 问题 9：与 `P-29` 变长类型参数 `...T` 及 `P-16` 结构展开的衔接边界

得益于 §3.6 的**两阶段 `.spun` 实例化落盘架构**，`P-29` 与 `P-16` 的衔接变得极其清晰自然：
1. **在模式 I（内联折叠，不落盘 `.spun`）下**：
   - 当 `P-29` 的 `(...T)` 元组物化落地后，`sizeof<(...T)>()`、`alignof<(...T)>()`、`typeid<(...T)>()` 与 `@spin if (...T) is TrivialCopy` 直接可用。
2. **在模式 II（两阶段 `.spun` 实例化落盘）下**：
   - 无论是 `P-29` §4.5 预留的变长参数包逐元素展开（`@spin fn format_with<...T>(...args: T)`），还是 `P-16` 的结构体字段展开（`@spin for field in fields_of<T>()`），**只要声明为 `@spin fn` 模板，均可直接走两阶段 `.spun` 路线**：
     - 第一阶段仅解析模板 AST；
     - 在调用点拿到具体类型元组 `(i64, str)` 或具体结构体 `OrderRecord` 后，展开生成 `.spun` 中的具体函数 `format_with__spin_7f3a9c12(a0: i64, a1: str)` 或 `to_json__spin_OrderRecord(v: OrderRecord)`；
     - 第二阶段解析该 `.spun` 具体函数并走标准检查器与 `jrt`！
   - 这样既完全保留了 `next/01` 普通泛型函数的字典传递单次编译，又为 `P-29` 第二步与 `P-16` 提供了零冲突的落地底座。

---

### 3.10 问题 10：文法、属性、诊断码与内建真值源影响

#### 3.10.1 表面文法（[`next/00_syntax_and_control_flow.md` 附录 A.7](../next/00_syntax_and_control_flow.md#L774-L780) 与 [`compiler/src/grammar/jenny_grammar.spec.ts`](../../../../compiler/src/grammar/jenny_grammar.spec.ts#L1520-L1540)）
将 `SpinDecl` 与 `SpinExpr` 产生式修订为（解决当年 `DslRule` 悬空问题，用平衡块 `Block` / `TokenTree` 闭合）：

```ebnf
SpinDecl = [ Visibility ] , "@spin" , "fn" , Ident , [ TypeParams ] ,
           "(" , [ ParamList ] , ")" , "->" , TypeExpr , Block
         | [ Visibility ] , "@spin" , "dsl" , Ident ,
           "(" , [ ParamList ] , ")" , [ "->" , TypeExpr ] , Block ;
SpinExpr = "@spin" , "if" , Expr , Block , [ "else" , ( Block | SpinExpr ) ]
         | "@spin" , "expr" , Block
         | "@spin" , TypePath , [ "(" , [ ArgList ] , ")" ] , Block ;   (* @spin <dsl_name>(...) { ... } 块级 DSL 调用 *)
```

> 注：当 `@spin <dsl_name>(...) { ... }` 的花括号内部采用自定义声明式记号时，词法器按标准 Token 扫描，解析器在 `@spin <dsl_name>` 语境下按平衡花括号 `{ ... }` 捕获为 `DslBlock`（`TokenTree` 序列），不再遗留悬空的未定义非终结符 `DslRule`。

#### 3.10.2 属性登记表（[`next/09_attributes_registry.md` §1.1](../next/09_attributes_registry.md#L25-L45)）
- `@spin` 维持为元编程语法前缀（走 `SpinDecl` / `SpinExpr`），不走普通 `Attribute` 表。

#### 3.10.3 诊断码设计（见 §8 裁定项 3）
- 复用现行 `E0344_NON_CONST_EXPR` 报告 `@spin if` 条件非常量、`@spin expr` 捕获运行期局部变量、普通泛型函数内误用非内建谓词或违反“具体类型可达律”；
- 建议新增 **`E0355_SPIN_EVAL_ERROR`** 报告 `@spin fn` / `@spin dsl` 体内出现非纯操作（I/O、堆分配）、编译期求值超出递归深度（128）/步数上限（100,000）或编译期算术除零/溢出（备选：零新增码，全部复用 `E0344`）。

---

## 4. 正反例表（含现行编译器 + `jrt` 实测对照）

全部 18 个探针位于 [`docs/tests/2026-11-17_p30_spin_probes/`](../../../tests/2026-11-17_p30_spin_probes/README.md)，原始实测输出见 [`results_current.txt`](../../../tests/2026-11-17_p30_spin_probes/results_current.txt)。

| 编号 | 探针文件与场景 | 核心代码片段 | 现行编译器（`check`）与 `jrt`（`run`）**实测表现** | `P-30` 拍板后**目标表现（推导）** |
| :--- | :--- | :--- | :--- | :--- |
| **P01**（正例） | [`p01_spin_if_expr_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p01_spin_if_expr_pos.jn)<br>值位置 `@spin if` | `val x: i32 = @spin if true { 10 } else { 20 }`<br>`return x` | **实测**：`check` 拒绝 `[E0348_TYPE_NOT_PROVABLE]`；`jrt` 报 `UNSUPPORTED: 表达式 SpinExpr` | **推导**：`check` 接受，编译期折叠为 `10`，`jrt` 返回 `10` |
| **P02**（正例） | [`p02_spin_if_stmt_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p02_spin_if_stmt_pos.jn)<br>块尾语句位置 `@spin if` | `@spin if true { return 11 } else { return 22 }` | **实测**：`check` 拒绝 `[E0336_MISSING_EXPLICIT_RETURN]`；`jrt` 报 `UNSUPPORTED: 表达式 SpinExpr` | **推导**：`check` 接受，折叠为 `return 11`，`jrt` 返回 `11` |
| **P02b**（正例） | [`p02b_spin_if_stmt_ice.jn`](../../../tests/2026-11-17_p30_spin_probes/p02b_spin_if_stmt_ice.jn)<br>非块尾语句位置 `@spin if` | `var x: i32 = 0`<br>`@spin if true { x = 11 } else { x = 22 }`<br>`return x` | **实测**：`check` 触发**编译器内部错误（ICE）** `TyCoverageError: 3 个值位置的表达式没有类型` | **推导**：`check` 接受（完整标定两分支 `ty`），折叠后 `jrt` 返回 `11` |
| **P03**（反例） | [`p03_spin_if_branch_type_mismatch_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p03_spin_if_branch_type_mismatch_neg.jn)<br>`@spin if` 两分支类型不同 | `val x: i32 = @spin if true { 42 } else { "hello" }` | **实测**：`check` 误报 `[E0348_TYPE_NOT_PROVABLE]` | **推导**：`check` 因 Dual-Branch Sema 在 `else` 分支报 `[E0345_TYPE_MISMATCH]` |
| **P04**（反例） | [`p04_spin_if_unselected_branch_err_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p04_spin_if_unselected_branch_err_neg.jn)<br>`@spin if` 未选中分支含错误 | `val x: i32 = @spin if true { 42 } else { undeclared_ident + "bad" }` | **实测**：`check` 拒绝 `[E0347_UNDECLARED_NAME]` | **推导**：`check` 拒绝 `[E0347]` 及 `[E0345]`（死分支错误不逃逸） |
| **P05**（正例） | [`p05_spin_if_generic_intrinsic_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p05_spin_if_generic_intrinsic_pos.jn)<br>普通泛型内 `@spin if T is TrivialCopy` | `pub fn classify<T>(x: T) -> i32 {`<br>`  @spin if T is TrivialCopy { return 1 } ...`<br>`}` | **实测**：`check` 拒绝 `[E0347] T 是类型，不是值` 及 `[E0336]` | **推导**：`check` 接受；`classify<i32>(100)` 在单态化与字典传递模式下均返回 `1` |
| **P06**（反例） | [`p06_spin_if_generic_user_trait_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn)<br>普通泛型内无约束 `T is MyTrait` | `pub fn bad_dispatch<T>(x: T) -> i32 {`<br>`  @spin if T is MyTrait { return x.tag() } else { return 0 }`<br>`}` | **实测**：`check` 拒绝 `[E0347] T 是类型，不是值` 及 `[E0336]` | **推导**：普通 `fn` 内拒绝并报 `[E0344]` / `[E0339]`（提示加 `T: MyTrait` 约束或改标为 `@spin fn` 走 `.spun` 两阶段实例化） |
| **P07**（正例） | [`p07_spin_if_platform_cfg_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p07_spin_if_platform_cfg_pos.jn)<br>平台与配置谓词查询 | `val bits: i32 = @spin if spin.target_arch == "x86_64" { 64 } else { 32 }` | **实测**：`check` 拒绝 `[E0347] 名字 spin 未声明` | **推导**：`check` 接受，在 x86_64 目标上折叠为 `64` |
| **P08**（正例） | [`p08_spin_expr_basic_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p08_spin_expr_basic_pos.jn)<br>`@spin expr` 编译期块求值 | `val x: i32 = @spin expr { val a: i32 = 6; val b: i32 = 7; a * b }` | **实测**：`check` 拒绝 `[E0348_TYPE_NOT_PROVABLE]` | **推导**：`check` 接受，折叠为 `42`，`jrt` 返回 `42` |
| **P09**（正例） | [`p09_spin_fn_pure_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p09_spin_fn_pure_pos.jn)<br>`@spin fn` 纯递归函数求值 | `@spin fn fib(n: i32) -> i32 { ... }`<br>`val x: i32 = @spin expr { fib(10) }` | **实测**：`check` 报 7 处 `[E0347_UNDECLARED_NAME]`（形参 `n` 与 `fib` 未注册） | **推导**：`check` 接受，编译期求得 `fib(10) = 55`，`jrt` 返回 `55` |
| **P10**（反例） | [`p10_spin_fn_recursion_limit_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p10_spin_fn_recursion_limit_neg.jn)<br>`@spin fn` 递归超上限 | `@spin fn inf(n: i64) -> i64 { return inf(n + 1) }`<br>`val x: i64 = @spin expr { inf(0) }` | **实测**：`check` 因未绑定名字报 `[E0347]` | **推导**：`check` 在递归深度达 `128` 层时中止并报 `[E0355]`（或 `[E0344]`） |
| **P11**（反例） | [`p11_spin_fn_side_effect_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p11_spin_fn_side_effect_neg.jn)<br>`@spin fn` 含 I/O 副作用与堆分配 | `@spin fn impure_io(x: i32) -> i32 { io.println("..."); return x }`<br>`@spin fn impure_alloc(x: i32) -> heap i32 { return new heap 1 }` | **实测**：`check` 报 `[E0347, E0312]`，未查纯度 | **推导**：`check` 拒绝，报 `[E0355]`（禁止 `io` 效果与 `new heap` 分配） |
| **P12**（正例） | [`p12_spin_const_and_array_len_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p12_spin_const_and_array_len_pos.jn)<br>用于 `const` 与固定长数组 `[N]T` | `const BUF_LEN: usize = @spin expr { calc_size(2) }`<br>`pub struct Packet { pub data: [BUF_LEN]i32 }` | **实测**：`check` 拒绝 `[E0347, E0344_NON_CONST_EXPR]` | **推导**：`check` 接受，`BUF_LEN = 8`，`[BUF_LEN]i32` 定型为 `[8]i32`，`jrt` 返回 `1` |
| **P13**（反例） | [`p13_spin_in_jni_blueprint_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p13_spin_in_jni_blueprint_neg.jn)<br>`.jni` 蓝图中写 `@spin fn` 体与 `@spin expr` | `.jni` 的 `jenny_decl` 段含 `@spin fn bad(...) { ... }` 与 `pub const C: i32 = @spin expr { 1 + 2 }` | **实测**：`check` 拒绝 `[E0347, E0344]` | **推导**：`check` 拒绝 `.jni` 中带函数体的 `@spin fn` 与 `@spin expr` 块 |
| **P14a**（正例） | [`p14a_pub_spin_fn_syntax.jn`](../../../tests/2026-11-17_p30_spin_probes/p14a_pub_spin_fn_syntax.jn)<br>`pub @spin fn` 顶层可见性修饰 | `pub @spin fn exported_add(a: i32, b: i32) -> i32 { return a + b }` | **实测**：解析器丢弃 `pub`；`check` 报 `[E0347]` | **推导**：解析器保留 `vis: "pub"`，`check` 接受 |
| **P14b**（反例/边界） | [`p14b_spin_fn_cross_module.jn`](../../../tests/2026-11-17_p30_spin_probes/p14b_spin_fn_cross_module.jn)<br>跨模块调私有 `@spin fn` | `util/meta.jn` 定义私有 `@spin fn helper`，`main.jn` 调 `meta.helper(21)` | **实测**：`check` 拒绝 `[E0347_UNDECLARED_NAME]` | **推导**：私有 `@spin fn` 跨模块不可见报 `[E0347]`；标为 `pub @spin fn` 后跨模块可调用 |
| **P15**（反例） | [`p15_spin_if_ownership_sigma_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p15_spin_if_ownership_sigma_neg.jn)<br>`@spin if` 分支内消耗线性资源后继续使用 | `val p: heap Boxed = new heap Boxed { v: 42 }`<br>`@spin if true { val a: i32 = consume(own p) } else { ... }`<br>`return p.v` | **实测**：`check` 触发**编译器内部错误（ICE）** `TyCoverageError` | **推导**：`check` 无 ICE，在 `return p.v` 处准确报 `[E0201_USE_AFTER_MOVE]` |
| **P16**（反例） | [`p16_spin_fn_non_const_arg_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p16_spin_fn_non_const_arg_neg.jn)<br>`@spin expr` 捕获运行期变量 | `pub fn compute(rt_arg: i32) -> i32 {`<br>`  val y: i32 = @spin expr { double_it(rt_arg) } ...`<br>`}` | **实测**：`check` 因 `double_it` 未注册报 `[E0347]` | **推导**：`check` 在 `rt_arg` 处报 `[E0344_NON_CONST_EXPR]` |
| **P17**（正例） | [`p17_spin_dsl_two_phase.jn`](../../../tests/2026-11-17_p30_spin_probes/p17_spin_dsl_two_phase.jn)<br>`@spin dsl` 两阶段解析与 `.spun` 落盘 | `@spin dsl fsm(name: Ident) { ... }`<br>及具体调用点生成 `.spun` 实例 | **实测**：`parse` 拒绝 `[E0105]`（`@spin` 后期望 `fn`） | **推导**：阶段 1 解析 `SpinDslDecl`；有具体实例化时运行 DSL 落盘 `.spun/<mod>.spun.jn`；阶段 2 二次解析 `.spun` 实例函数并通过全量检查与 `jrt` 运行 |

---

## 5. 落地触点清单（Touchpoint Checklist）

### 5.1 规范卷触点
1. **[`docs/design/specs/next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md)**：
   - **§3.6（第 302–304 行）**：扩充为 `@spin` 双模式完整规范（模式 I 内联折叠 `@spin if` / `@spin expr` / 纯值 `@spin fn`；模式 II 两阶段 `.spun/` 实例化落盘与二次解析 `@spin dsl` / `@spin` 模板函数）；
   - **附录 A.7（第 774–780 行）**：更新 `SpinDecl`（补齐 `[ Visibility ]`、`[ TypeParams ]` 及 `@spin dsl` 分支）与 `SpinExpr`（补齐 `else @spin if` 与 `@spin <dsl_name>` 块调用）；
   - **附录 B.2 第 6 条（第 815 行）**：将原“裁撤 `@spin dsl`”更正为“由 `P-30` 采用两阶段解析 + `.spun` 实例化落盘 + 二次解析架构闭环”。
2. **[`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md)**：
   - **§2.2、§3.2、§4.1、§4.2**：明确普通运行期泛型函数内 `@spin if T is <IntrinsicPredicate>` 的定义处双分支检查与 `JnTypeDict.pred_mask` 对接，以及模式 II `@spin` 模板函数按具体类型两阶段生成 `.spun` 实例函数的分界（具体类型可达律）。
3. **[`docs/design/specs/surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md)**：
   - **§2**：明确 `.jni` 蓝图与 `.jn` / `.spun` 的配对规则（公开契约签名在 `.jni`，`.spun` 仅承载生成实现体或模块内部辅助声明）。
4. **[`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)**：
   - 按 §8 裁定项 3 更新 `E0344` 说明或登记 `E0355_SPIN_EVAL_ERROR`。
5. **[`docs/design/specs/tests/regression_catalog.md`](../tests/regression_catalog.md)**：
   - 新增 `@spin if`、`@spin expr`、`@spin fn`、`@spin dsl` 的正反例回归条目。

### 5.2 单一真值源与同步工具触点
1. **[`compiler/src/grammar/jenny_grammar.spec.ts`](../../../../compiler/src/grammar/jenny_grammar.spec.ts#L1520-L1540)**：更新 `SpinDecl` 与 `SpinExpr` 产生式，运行 `ebnf-sync`；
2. **[`compiler/src/grammar/production_probes.ts`](../../../../compiler/src/grammar/production_probes.ts#L69)**：同步验证 `SpinDecl` / `SpinExpr` 产生式探针；
3. **[`compiler/src/diagnostics/registry.gen.ts`](../../../../compiler/src/diagnostics/registry.gen.ts)**：若新增诊断码，经 `diag-sync` 自动生成。

### 5.3 编译器与 `jrt` 实现触点
1. **AST 与前端第一阶段解析**：
   - [`compiler/src/frontend/surface_ast.ts:426-434, 796-803`](../../../../compiler/src/frontend/surface_ast.ts#L426-L434) 与 [`compiler/src/core/ast.ts:630-638, 986-993`](../../../../compiler/src/core/ast.ts#L630-L638)：为 `SpinFnDecl` 增加 `vis`、`typeParams`；新增 `SpinDslDecl` 与 `SpinExpr(form: "dsl")`；
   - [`compiler/src/syntax/spin_meta/index.ts:22-87`](../../../../compiler/src/syntax/spin_meta/index.ts#L22-L87)：支持 `pub`/`pkg`、`[TypeParams]`、`@spin dsl`（块体按平衡 `{ ... }` 收集 `TokenTree` 或 AST）与 `else @spin if`。
2. **两阶段 `.spun` 展开驱动与第二阶段二次解析**：
   - [`compiler/src/check_file.ts`](../../../../compiler/src/check_file.ts) 与 [`compiler/src/backend/js/run.ts`](../../../../compiler/src/backend/js/run.ts)：在初遍解析后扫描具体 `@spin dsl` / `@spin` 模板实例化点，执行 `spin_eval` 生成 `.spun/<module>.spun.jn`，再调用 `lex` + `parseTokens` 二次解析 `.spun` 实例函数并合入模块 AST。
3. **名字解析、类型检查与编译期求值**：
   - [`compiler/src/resolve/resolver.ts`](../../../../compiler/src/resolve/resolver.ts) 与 [`compiler/src/resolve/module_paths.ts`](../../../../compiler/src/resolve/module_paths.ts)：接通 `SpinFnDecl` / `SpinDslDecl` 作用域与跨模块导出；支持 `T is <IntrinsicPredicate>`；
   - [`compiler/src/verify/decl_check.ts`](../../../../compiler/src/verify/decl_check.ts)：支持 `SpinExpr` 定型（消除 `TyCoverageError` ICE）、`@spin if` 双分支检查、以及与 `evalConstVal` 合流的 `SpinEval` 解释器（128 层深度、100,000 步预算）。
4. **借用检查与 `jrt` 后端**：
   - [`compiler/src/verify/borrow_cfg/build.ts:742-747`](../../../../compiler/src/verify/borrow_cfg/build.ts#L742-L747) 与 [`compiler/src/verify/ownership_checker.ts`](../../../../compiler/src/verify/ownership_checker.ts)：在 `T is TrivialCopy` / `SharedValue` 分支内精化 `T` 的复制语义；
   - [`compiler/src/backend/js/gen.ts`](../../../../compiler/src/backend/js/gen.ts) 与 [`compiler/runtime/jrt.ts`](../../../../compiler/runtime/jrt.ts)：支持内联 `SpinExpr` 代码生成；`.spun` 二次解析出的具体实例函数直接走现有 `FnDecl` 生成路径，零特判。

---

## 6. 实施拆分（Implementation Staging）

建议拍板后分 **4 个递进实施切片** 推进：

| 切片编号 | 切片目标 | 覆盖范围与准出标准 |
| :--- | :--- | :--- |
| **切片 S3-Spin-1**<br>（文法、名字解析与语句位 ICE 修复 + `@spin if` 基础与平台谓词） | 打通 `SpinDecl` / `SpinExpr` 前端到检查器主干，消除 `TyCoverageError` ICE，落地非泛型 `@spin if` 与 `spin.*` 平台/配置谓词 | 1. 补齐 `SpinDecl` 的 `pub`/`pkg` 与泛型参数解析，以及 `else @spin if`；<br>2. `resolver.ts` 完整接通 `SpinFnDecl` 与 `SpinExpr`；<br>3. `decl_check.ts` 与 `gen.ts` 支持 `@spin if` 双分支检查与静态折叠；<br>4. 探针 `p01`、`p02`、`p02b`、`p03`、`p04`、`p07`、`p14a`、`p15` 全部达到目标表现。 |
| **切片 S3-Spin-2**<br>（普通泛型 `@spin if T is <IntrinsicPredicate>` 与 `JnTypeDict` 对接） | 落地 [`next/01` §4.1–§4.2](../next/01_traits_and_generics.md#L490-L577) 的泛型内建谓词分派与所有权环境精化 | 1. `resolver.ts` 与 `decl_check.ts` 识别 `T is <IntrinsicPredicate>`（10 项闭合集），在普通 `fn` 内拦截 `T is UserTrait`；<br>2. `ownership_checker.ts` 在 `T is TrivialCopy` / `SharedValue` 的 `then` 分支精化 `T` 的复制语义；<br>3. `gen.ts` 与 `jrt` 字典传递模式支持读取类型字典谓词；<br>4. 探针 `p05`、`p06` 达到目标表现。 |
| **切片 S3-Spin-3**<br>（`@spin expr` 与纯值 `@spin fn` 编译期解释器及 `const` 合流） | 落地编译期纯函数与块求值引擎，打通 `const` 与 `[N]T` 数组长度 | 1. 实现带 128 层深度与 100,000 步预算的 `spin_eval` 解释器，并与 `evalConstVal` 合流；<br>2. 校验 `@spin fn` 纯度（拦截 I/O、堆分配、全局状态）与 `@spin expr` 变量捕获屏障；<br>3. 校验 `.jni` 蓝图约束与跨模块调用；<br>4. 探针 `p08`～`p13`、`p14b`、`p16` 达到目标表现。 |
| **切片 S3-Spin-4**<br>（`@spin dsl`、`quote` 与两阶段 `.spun/` 实例化落盘 + 二次解析管线） | 落地两阶段解析 → 按需实例化落盘 `.spun/<mod>.spun.jn` → 二次解析实例函数并走标准检查器与 `jrt` | 1. 解析 `@spin dsl` 与 `@spin` 模板语法树（平衡 `{ ... }` `TokenTree` 与 `quote { ... }` 插值）；<br>2. 在具体实例化点运行 DSL 并按哈希去重写入 `.spun/<mod>.spun.jn`；<br>3. 对 `.spun/<mod>.spun.jn` 执行二次解析并送入现行 `resolver` → `decl_check` → `borrow_cfg` → `jrt`；<br>4. 探针 `p17` 及 `P-29`/`P-16` 联动模板用例全部通过。 |

---

## 7. 回测反查（Regression & Cross-Spec Verification）

1. **与 [`docs/design/specs/tests/regression_catalog.md`](../tests/regression_catalog.md) 及现有 `compiler/tests/spec_corpus/` 反查**：
   - 现行 `compiler/tests/spec_corpus/` 中无依赖 `@spin` 旧报错的用例，落地不会破坏任何现行语料。
2. **与 [`docs/design/specs/tests/35_k0_axiom_examples.md`](../tests/35_k0_axiom_examples.md) 及 [`37_p20_v3_arena_slice_delta_dry_run.md`](../tests/37_p20_v3_arena_slice_delta_dry_run.md) 反查**：
   - 模式 I 在 `@spin fn` 与 `@spin expr` 中禁止 `new arena` 与 `arena T` 逃逸；模式 II 生成的 `.spun/*.spun.jn` 经二次解析后 100% 走现行 Arena / Handle / GC 检查器，不会产生任何内存安全豁免后门。
3. **与 `P-04`、`P-07`、`P-16`、`P-17`、`P-29` 反查**：
   - `spin.gc_policy` 候选值 `{"cyclic", "rc_only", "forbid"}` 与 `P-04` 对齐；
   - 完整接续 `P-07` §2.1–§2.3 与 §5，纠偏了 `P-07` 对 `@spin dsl` 的草率裁撤；
   - 通过两阶段 `.spun` 实例化落盘 + 二次解析架构，同时打通了 `P-16` 结构展开与 `P-29` §4.5 变长参数包展开的落地路径。

---

## 8. 待裁定项（Pending Decisions）

请用户对以下 5 项设计决策进行裁定（直接回复“按推荐裁定”或针对具体编号指定选项）：

| 编号 | 裁定议题 | 关联章节 | 候选方案对比 | 推荐方案 |
| :--- | :--- | :--- | :--- | :--- |
| **裁定 1** | **普通泛型函数内 `@spin if` vs `@spin` 模板/DSL 的双轨分界**<br>（接续 `P-07` §5 项 1 与 `P-16`） | §3.1、§3.2、§3.6 | - **方案 1A（推荐：模式 I 内联双分支检查 + 模式 II 两阶段 `.spun` 实例化二次解析）**：<br>  ① 在普通运行期泛型函数 `fn f<T>` 内（模式 I，兼容 `--debug` 字典传递单次编译），`@spin if` 采用定义处双分支全量检查（Dual-Branch Sema），`T is P` 限定为 10 项闭合内建属性谓词（读 `JnTypeDict.pred_mask`）；<br>  ② 在 `@spin dsl` 与 `@spin fn` 泛型模板内（模式 II），采用**两阶段解析**：第一阶段只解析语法树；当遇到具体类型实例化点时运行 DSL 落盘 `.spun/<mod>.spun.jn`；第二阶段对 `.spun` 实例函数做二次解析并送入现行全量检查器与 `jrt`（遵守“具体类型可达律”）。<br>- **方案 1B（仅做模式 I，不做 `@spin dsl` 与两阶段 `.spun`）**：砍掉 `@spin dsl`（不推荐）。 | **方案 1A** |
| **裁定 2** | **普通运行期函数中调用纯值 `@spin fn` 的语法边界** | §3.3 | - **方案 2A（推荐：显式编译期边界）**：在 `const`、`[N]T`、`@spin if` 条件、`@spin expr` 块、以及另一个 `@spin fn` 体内可直接调用 `f(x)`；在普通运行期函数的值位置调用纯值 `@spin fn` 写 `@spin expr { f(x) }` 显式标出编译期求值边界。<br>- **方案 2B（隐式编译期提升）**：允许在普通运行期表达式中裸写 `f(10)`，只要实参全为编译期常量即隐式在编译期求值，否则报 `E0344`。 | **方案 2A** |
| **裁定 3** | **编译期求值上限与诊断码分配**<br>（接续 `P-07` §5 项 2） | §3.5、§3.10.3 | - **方案 3A（推荐：深度 128 + 步数 100,000 + 新增 `E0355_SPIN_EVAL_ERROR`）**：默认最大调用栈深度 `128`、单次根求值最大步数 `100,000`（支持 `--spin-step-limit` 覆盖）；非常量表达式/捕获运行期变量复用 `E0344_NON_CONST_EXPR`，`@spin fn`/`@spin dsl` 非纯操作或求值超上限/算术故障新增 `E0355_SPIN_EVAL_ERROR`。<br>- **方案 3B（零新增诊断码）**：深度与步数上限同 3A，但所有 `@spin` 错误全部复用 `E0344_NON_CONST_EXPR`。 | **方案 3A** |
| **裁定 4** | **`pub @spin fn` / `@spin dsl` 与 `.jni` 蓝图的配对规则** | §3.8 | - **方案 4A（推荐：公开契约签名在 `.jni`，生成实现在 `.jn` $\rightarrow$ `.spun`）**：跨模块公开的 `pub @spin fn` / `pub @spin dsl` 在 `.jni` 中声明无体签名，在配对 `.jn` 中提供定义；`@spin dsl` 生成的公开类型/方法在 `.jni` 中声明签名契约，`.jn` 中用 `@spin dsl` 纺出 `.spun/<mod>.spun.jn` 实现体；`.jni` 中禁止直接写 `@spin fn` 函数体或未展开的 `@spin expr`。<br>- **方案 4B（`@spin` 不进 `.jni`）**：`.jni` 中完全禁止出现 `@spin`，只允许模块内或同包 `.jn` 直接共享。 | **方案 4A** |
| **裁定 5** | **`.spun/` 隐藏目录落盘的触发粒度**<br>（接续 `P-07` §5 项 3） | §3.6 | - **方案 5A（推荐：按模式分流——模式 II 生成代码必落盘 `.spun/`，模式 I 纯标量内联折叠不写盘）**：`@spin dsl` 与生成新实例函数的 `@spin` 模板在实例化时格式化写入 `.spun/<module>.spun.jn`（带内容哈希比对缓存）并执行二次解析；仅做标量/常量值折叠的 `@spin expr` 与普通函数内 `@spin if` 在内存 AST 中直接折叠（可通过 `--dump-spun` 按需导出）。<br>- **方案 5B（无论模式 I/II 每次编译一律重写 `.spun/`）**：连简单的 `@spin if true { 1 } else { 2 }` 也整文件重写 `.spun/`。 | **方案 5A** |

---

## 附录 B：独立评审（`claude-acceptance`，2026-11-17）

- **评审基线：** `a504baff`（与探针基线之间没有编译器改动）。
- **结论：须修订，现稿不能交用户拍板。** 现状实测可靠；模式 I 的主体思路（闭合内建谓词、定义处两分支都检查、经类型字典分派）成立。主要问题有三：
  1. 把三件性质不同的事捆成一个裁定项；
  2. 两分支都检查与“取代 `#if`”的平台条件编译互相矛盾；
  3. 改写了 P-07 已拍板、已合入的结论。

  共 4 项 Major、5 项 Minor。

### B.1 复测

- **18 个探针：** 在评审基线上重跑 `run_all.ts`，诊断码、内部错误、`jrt` 不支持的构造与 `results_current.txt` 一致，含 `p02b` / `p15` 的 `TyCoverageError` 内部错误。
- **代码事实：** `spin_meta` 无门禁、`parseAtDecl` 丢 `pub`、`resolver` 不登记 `SpinFnDecl`、`synthRaw` 对 `SpinExpr` 返回空、`gen.ts` 不支持，与 D166 和验收线此前实测相符。
- **P-07 删除 `@spin dsl` 的提交：** `a2ef4ca8`（S2.0-1）属实。

### B.2 Major

**M1　三件性质不同的事捆在“裁定 1”一项里，而且没有给出最关键的取舍。** 裁定 1 只有“1A 全做 / 1B 砍 `@spin dsl`”两个选项，实际包含三件事：
1. **模式 I：** 普通泛型函数里的 `@spin if T is <内建谓词>`，两分支都在定义处检查。这与 next/01 §3.3 的“定义处严格约束检查”一致。
2. **模式 II 的 `@spin` 模板函数：** 第一阶段“不对未实例化的模板体跑 `decl_check`”，到实例化点才检查生成的代码。这是 C++ 模板式的“实例化时检查”，**改变了 next/01 §3.3（S1.5 关闭 `01/🟠-3`）定下的“泛型在定义处检查”原则**，错误会出现在生成的 `.spun` 文件里。提案只写了收益（零改动复用检查器、真实行号），没写代价：
   - 定义处看不到错误；
   - 诊断位置在生成代码里；
   - 与 lessons、design_principles 里“对 AI 编码友好、错误靠近写错处”的取舍关系。
3. **`@spin dsl`：** 推翻 S2.0 已拍板并合入的裁撤（见 M3）。

**要求：** 拆成三个独立裁定项，各自写取舍。第 2、3 项各给出“不做”的后果，以及有没有更小的替代（例如模板只允许受约束的参数包展开，定义处仍检查；DSL 先只开放“生成具名声明”的有限形态）。

**M2　“两分支都检查”与“取代 `#if`”的平台条件编译互相矛盾。**
- §3.2.1 把平台谓词 `spin.target_os` 等与类型谓词放在同一套 `@spin if` 里；§3.2.2 规定两分支都完整跑 `resolver` / `decl_check` / `ownership_checker`。
- 条件编译的主要用途恰恰是“另一个平台的分支引用本平台没有的名字”，例如 `@spin if spin.target_os == "windows" { win.CreateFileW(…) } else { posix.open(…) }`。在 Linux 上检查 Windows 分支，`win` 模块或 FFI 头不存在，就会报 `E0347`。按现稿，跨平台代码写不出来。
- **要求：** 区分两类条件：
  - 平台 / 配置条件在名字解析之前裁剪，未选中分支只解析、不检查。必要时再规定“所有目标都要各检查一遍”的 CI 口径；
  - 类型谓词条件两分支都检查。

  写进 §3.2，并补正反例。

**M3　改写了 P-07 §2.3 已拍板的结论。**
- 提交 `157222b9` 把 P-07 §2.3 的小标题“拍板结论”改成“阶段 2（`S2.0`）历史处置记录”，并写“结论过于草率，予以撤回”。§2.3 已于 S2.0 合入 next/00、next/09（`a2ef4ca8`）。
- 是否推翻要用户裁定（`AGENTS.md` 铁律 3）。本单交接也写明“P-07 §2.3、§3 不动”。正文 §1.1 还以“违反铁律 7”定性当时的工作，这一点未经核实，也不属于提案内容。
- **要求：**
  - 撤回对 P-07 §2.3 的改写：恢复“拍板结论”原样，只在卷首或文末追加“P-30 提议推翻，待用户裁定”；
  - P-30 里把重新引入 `@spin dsl` 写成“建议推翻 S2.0 的裁定”，列入待裁定（M1 第 3 项）；
  - 删去对当时工作的定性。

  **若重新引入 `@spin dsl` 是用户另行指示的，请在交接或提案里给出指示出处，验收线据此改判。**

**M4　交接单要求回答的问题有三处没有答到。**
1. **规范归宿**（交接第 7 问：专卷还是并入 next/00、next/01，并给理由）：§5.1 只列了改 next/00 §3.6 与 next/01，没有比较、没有理由。模式 II 加上 DSL 的规模，并入 next/00 一节是否合适，需要论证。
2. **门禁计划**（第 8 问：从 `D166` 落地后的 `E0109` 到逐步放开）：没有写。§6 的四个切片也没写各切片放开哪些形态、其余形态继续门禁。
3. **`jrt` 怎样验证 `@spin` 的结果**（第 9 问）：没有写。
   - 模式 I 在字典模式下要在运行期读 `pred_mask`，`jrt` 必须建模；
   - 编译期求值器 `SpinEval` 的结果需要独立核对。可以用 `jrt` 在运行期执行同一 `@spin fn` 做差分，否则编译期求值器的错误没有裁判。

### B.3 Minor

1. **引用与原文不符**（违反交接单的写作要求）：
   - §1.1 引“next/01 §2.2 第 287–291 行将 `@spin if` / `@spin expr` 列为……配套能力”：该处是 `gc dyn` 的示例代码，与 `@spin` 无关；
   - §1.1 用引号引的 next/01 第 498 行原文是“`@spin if T is <特征>` 分支内按收窄后的特征判定（标准库容器的特征分流即依赖此条，§4.2）”，提案引成了另一句话；
   - §3.2.1 写 `gc_policy` 三档是“P-04 §3.1 已拍板”，P-04 卷首是“未拍板，待修订到 `v4`”。

   请逐处改正：用原文，或改为转述并去掉引号。
2. **类型名：** `spin.target_os: string` 等处的 `string` 不是 Jenny 类型，应为 `str`（编译期字面量）。§3.3、§3.4 的值域列表同。
3. **`T is i32` 的分支精化：** 写成“等价于 `typeid` 比较”，但没说选中分支里 `T` 是否收窄为 `i32`（能否写 `x + 1`）。要写明。
4. **`JnTypeDict` 布局变更**（加 `pred_mask`）要列进 next/01 §3.2 的触点，并写明 `type_id` / 九元组键（S1.4c-2）是否受影响。
5. **`E0355` 的号：** 建议名照写，号在合入时由 next/08 分配，不预写死。

### B.4 对 §8 待裁定项的意见

- **裁定 1：** 按 M1 拆分以后再给意见。
- **裁定 2～5：** 方向可以，但都依赖裁定 1 的拆分结果；建议在 `v2` 里重新编号。

### B.5 用户澄清（2026-11-17）

用户回复评审：“`@spin dsl` 需要重新评估。”据此改判 M3：

1. **范围：** P-30 重新评估 `@spin dsl` 是用户要求的，属于本案范围。M3 中“请给出指示出处”一句销项。
2. **仍须修改的部分：**
   - 重新评估的**结论**（恢复，或维持 S2.0 的裁撤）仍要用户拍板（铁律 3）。
   - P-07 §2.3 的正文仍须恢复原样，包括“拍板结论”小标题。在卷首或 §2.3 末尾追加一句：“用户 2026-11-17 指示重新评估，由 P-30 接续，结论待裁定”。
   - “草率、撤回”的定性和“违反铁律 7”的说法照旧删去。
3. **`v2` 里的重新评估至少要回答：**
   - S2.0 裁撤时的理由（SHR 风险）现在是否仍然成立。要有实测或推演，不能只靠断言。
   - 两阶段 `.spun` 怎样处理以下几件事：
     - 诊断定位到 DSL 源码；
     - 增量编译与缓存失效；
     - 生成代码进不进版本库；
     - 沙箱与步数上限。
   - 最小可行形态，例如只生成具名声明、不生成表达式，以及它与 P-16 `@spin for`、P-29 `...T` 的分工：哪些需求不用 DSL 就能满足。
   - 不做 DSL 的后果：哪些标准库或用户场景写不出来，举出实例。

### B.6 用户裁定更正（2026-11-17，取代 B.5）

用户说明：“`@spin dsl` 重新评估过了，原来的裁撤不成立，所以加回来了。”恢复 `@spin dsl` 是**用户的裁定**，不是起草方自行推翻。据此作以下调整：

1. **M3 销项。** `157222b9` 对 P-07 §2.3 的改写保留，但措辞要改：
   - 把“结论过于草率，予以撤回”和“违反铁律 7”，改为“用户 2026-11-17 重新评估后裁定恢复 `@spin dsl`，S2.0 的裁撤不再成立”；
   - 保留“S2.0 历史处置记录”。

   P-30 §1.1 第 1 条同样改为引用用户裁定。
2. **M1 第 3 项（`@spin dsl` 是否恢复）销项**，不再作为待裁定项。M1 第 1、2 项不变：模式 I，以及 `@spin fn` 泛型模板“实例化时检查”的取舍，仍须拆开写。
3. **B.5 作废。** B.5 第 3 条列的重新评估问题不再要求；其中涉及方案本身的部分并入下面的 B.7。

### B.7 `@spin dsl` 方案评审

- **前提：** 恢复 `@spin dsl` 已定。本节只评方案（§3.1 模式 II、§3.6、§3.8、§3.10.1、§6 S3-Spin-4）。
- **结论：** “两阶段 + `.spun` 落盘 + 二次解析后走现行检查器”这个骨架可行，生成代码不享有安全豁免，这一点成立。但目前只有骨架：
  - DSL 本身用什么语言写、调用点能出现在哪里、展开与名字解析的先后顺序、生成名字的卫生、生成的公开 API 与 `.jni` 怎样配对，五件事都没有定义。
  - p17 探针只有一个空壳声明，没有调用点，§3.6.1“没有任何架构阻碍”的说法没有证据。

  共 5 项 Major、6 项 Minor。

#### B.7.1 Major

**DM1　元语言没有定义。**
- `Ident`、`TokenStream`、`CodeFragment`、`quote { ... }` 在规范里都不存在。§3.6 示例的 DSL 体是 `...`，p17 的体是一个裸标识符。
- 至少要写清：
  1. 这几个类型是什么，提供什么操作：遍历和匹配记号、取记号种类和字面值、前看，以及带位置报错（例如 `spin.error(tok, "…")`）；
  2. `quote` 的插值语法：标识符、表达式、类型、重复展开怎么拼接；输出是记号树还是已解析的 AST，语法错误在哪一步、以什么位置报出；
  3. 与沙箱规则的冲突：
     - P-07 §2.2 要求 `@spin fn` 的参数与返回值满足 `TrivialCopy ∧ ¬IsView`，并禁止动态堆分配；
     - P-30 §3.3 也禁止 `new heap`；
     - 但记号流和代码片段的长度没有上限，需要“编译期解释器内部托管、不进运行期”的明文例外。
  4. 步数上限对不上：P-07 §2.2 是 $10^6$，P-30 是 100,000。P-07 §2.2 的 `E0344_SPIN_FN_IMPURE`、`E0345_SPIN_EVAL_STEP_LIMIT` 与现行 `E0344_NON_CONST_EXPR`、`E0345_TYPE_MISMATCH` 撞号。要写明 P-30 取代哪些条目。

**DM2　调用点能出现在哪里、展开后替换成什么，没有规定。**
- §3.10.1 文法把 `@spin <dsl>(...) { ... }` 放在 `SpinExpr`（表达式）里，但 fsm 示例生成的是 `enum` + `impl`，是声明。§3.6 第 2 条“把原调用点改写为调用该具体实例函数”只适用于模板。
- 要按位置分开规定：
  - 声明位：产出声明，调用点消失；
  - 语句位和表达式位：产出什么？能否引用调用处的局部变量？
- 文法本身有两处矛盾：
  - 产生式写的是 `Block`（按语句解析），注释却说按 `TokenTree` 捕获；
  - `"@spin" , TypePath` 与 `@spin if` / `expr` / `fn` / `dsl`，以及 P-16 的 `@spin for` 共用同一个前缀，DSL 名字不能取这些词，要写明保留字规则。

**DM3　展开顺序和名字解析的先后没有定义，“零改动复用现行检查器”不成立。**
- DSL 生成的声明会被普通代码引用（`InvoiceFsm.Draft`），所以只靠记号输入的 DSL 必须在 `resolver` 之前展开。
- 但 DSL 定义可能在别的模块（要先解析模块图），DSL 体可能调用别的 `@spin fn` 或读类型信息（要先有类型）。
- 模板按“具体类型实参”实例化时，要先对调用处做类型推断，也就是在 `decl_check` 中途注入新声明。
- 要给出阶段模型，例如：
  1. 解析全部文件；
  2. 建模块图，登记 `@spin` 声明；
  3. 展开只依赖记号的 DSL，直到不动点。生成代码里可以再含 `@spin` 调用，因此要有展开深度上限和循环检测；
  4. 名字解析与检查；
  5. 依赖类型的模板实例化，限定只产出不引入新公开名字的实例函数，并写明重入检查器的方式。
- 同时写明 `decl_check` 中途合入声明对 E31、E37（模块级状态）的影响。

**DM4　卫生规则只覆盖了局部变量。**
- `_spin_hyg_<id>` 只给局部变量加前缀。生成代码里的**自由名字**（调用 `Vec`、DSL 所在包的辅助函数、调用方的类型）在哪里解析，没有规定。
- 跨包使用时，生成代码落在调用方模块的 `.spun/<mod>.spun.jn` 里，会出现两种问题：
  - 引用 DSL 包的私有辅助函数，按现行可见性会失败；
  - 被调用方的同名声明截获。
- 建议：
  - `quote` 里写死的名字按 DSL 定义处解析：路径限定，并规定可见性怎么算；
  - 调用方经 `Ident` 实参传入的名字按调用处解析；
  - 生成的公开名字只能来自调用方实参或带卫生前缀；
  - 与手写声明重名报 `E0317`。

  §3.8 的“纯增量铁律”要落到这几条可检查的规则上。

**DM5　DSL 生成的公开 API 怎样与 `.jni` 配对，这是 Jenny 分层的核心，§3.8 和裁定项 4 没有说清。**
- 方案 4A 要求生成的公开类型和方法“在 `.jni` 中声明签名契约”。对 fsm 来说，就是用户要在 `.jni` 里手写整个 `enum` 和 `impl` 签名，DSL 只省掉实现体。这是否就是本意，提案没说。
- 括号里的“或通过 `pub @spin dsl` 在 `.jni` 中声明签名契约”也没有展开：`.jni` 读者怎样不跑编译器就看到生成出来的 API？
- 至少要比较三种做法，作为裁定项：
  1. 手写 `.jni`，DSL 只生成实现；
  2. 工具把生成 API 落成 `.spun/<mod>.spun.jni`，并入蓝图检查。代价是 `.jni` 不再是可直接阅读的唯一契约（surface/02 §2）；
  3. 允许 `.jni` 里出现 DSL 调用。p13 现在是禁止的。

  各自写对 AI 编码可读性的影响。

#### B.7.2 Minor

1. **证据不足。** §3.6.1 说“没有任何架构阻碍”，但 p17 只有一个声明、没有调用点和展开。建议在导出副本上做最小原型：解析器按平衡括号捕获 `TokenTree`，再加一个声明位 DSL 的展开 → 二次解析 → 检查闭环，并附上实测。
2. **`.spun` 文件的生命周期：**
   - 进不进版本库；
   - 同一模块多个调用点写进一个文件时，顺序是否确定；
   - 过期内容怎样清理；
   - 手改 `.spun` 会怎样；
   - 缓存键除了实参，还要包含 DSL 定义及其传递调用的 `@spin fn` 的内容哈希和编译器版本。
3. **诊断回指：** “附带展开源点”要规定格式。诊断里应同时给出 `.spun` 行、调用点、DSL 定义里对应的 `quote` 位置。编码 AI 读诊断时应当能回到它能改的源码。
4. **词法约束：** DSL 块内必须是合法的 Jenny 记号且括号平衡，例如不能出现孤立的 `'`、不能有未闭合的字符串。要写明，并给出反例。
5. **产出规模上限：** 步数之外，还要限制单次展开的记号数或行数，防止一次小调用生成巨量代码。
6. **分工：** 与 P-16 `@spin for` + `@meta`（P-07 §2.3 当年为序列化、ORM 指定的路线）、`@spin fn` 模板、`@apply`（已退役）怎么分工，给出“什么场景用哪个”的判定表，避免同一件事有三种写法。

#### B.7.3 建议

建议裁定项新增“DSL 的第一版形态”：
- **声明式规则（推荐先做）：** “模式 → `quote` 模板”，类似 `macro_rules`。输入文法写在定义里，读者和 AI 看定义就知道能写什么；展开必然终止；不需要 DM1 中命令式的记号流 API。
- **命令式处理：** 按记号流写任意编译期程序。

建议第一版只做声明式，命令式放到后续切片。S3-Spin-4 相应拆成两个切片。

