# P-30：`@spin` 编译期元编程完整提案（`@spin if` / `@spin expr` / `@spin fn`）

- **提案编号**：`P-30`
- **提案级别**：A 级（跨核心语义、表面文法、泛型特化与编译期求值边界的语言设计提案）
- **状态**：待评审（自检通过，待独立评审）
- **起草日期**：2026-11-17
- **关联任务**：[`docs/handoff/T-20261117-spin-proposal.md`](../../../handoff/T-20261117-spin-proposal.md)
- **前置与关联文档**：
  - 现行规范：[`next/00_syntax_and_control_flow.md` §3.6、附录 A.7](../next/00_syntax_and_control_flow.md)、[`next/01_traits_and_generics.md` §2.2、§3.1–§3.5、§4.1、§4.2](../next/01_traits_and_generics.md)、[`next/09_attributes_registry.md` §1.1](../next/09_attributes_registry.md)、[`surface/02_modules_and_blueprint.md` §2](../surface/02_modules_and_blueprint.md)、[`core/01_types.md` §1.4](../core/01_types.md)、[`core/02_ownership_and_borrowing.md` §3.1](../core/02_ownership_and_borrowing.md)
  - 关联提案：
    - [`P-07`（`compile_time_spin_and_syntax_tail_proposal.md`）](./compile_time_spin_and_syntax_tail_proposal.md)：§2.3 已拍板退役 `@spin dsl` 与 `@apply`；§2.1、§2.2 遗留的 `@spin fn` / `@spin if` / `@spin expr` 实施边界与 §5 待裁定项 1–3 由本提案（`P-30`）正式接续收口。
    - [`P-16`（`compile_time_reflection_and_meta_attributes_proposal.md`）](./compile_time_reflection_and_meta_attributes_proposal.md) 及评审报告 [`docs/tests/2026-11-02_stage2_proposals_review.md` §3.3](../../../tests/2026-11-02_stage2_proposals_review.md)：用户已裁定编译期反射（`typeinfo<T>()`、`@spin for`、`@meta`）顺延至阶段 3 之后。
    - [`P-17`（`const_and_executable_builtin_jni_proposal.md`）](./const_and_executable_builtin_jni_proposal.md)：已拍板并合入标量编译期常量求值（`evalConstVal`）与 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()`，并在 §2.4 预留与 `@spin` 的衔接接口。
    - [`P-29`（`variadic_type_params_and_tuple_declaration_proposal.md`）](./variadic_type_params_and_tuple_declaration_proposal.md)：在 §1.1、§4.5、§8 项 1 中将变长类型包 `...T` 的编译期展开留给 `P-30` 裁定边界。
  - 关联台账：[`docs/tests/2026-11-06_r15_deferred_issues.md`](../../../tests/2026-11-06_r15_deferred_issues.md) `D166`（第 274 行）
  - 实测探针集：[`docs/tests/2026-11-17_p30_spin_probes/`](../../../tests/2026-11-17_p30_spin_probes/README.md)（含 [`run_all.ts`](../../../tests/2026-11-17_p30_spin_probes/run_all.ts) 与 [`results_current.txt`](../../../tests/2026-11-17_p30_spin_probes/results_current.txt)）

---

## 1. 动机与现状实测

### 1.1 规范承诺与历史演进脉络

Spinning Jenny 在 [`next/00_syntax_and_control_flow.md` §3.6](../next/00_syntax_and_control_flow.md#L555-L612) 中以织布机纺纱（Spinning）为隐喻定义了 `@spin` 编译期元编程机制：

> 原文摘录（[`next/00_syntax_and_control_flow.md` 第 557–566 行](../next/00_syntax_and_control_flow.md#L557-L566)）：
> “**编译期与运行期使用同一套 Jenny 语法。** 不引入 Rust `macro_rules!` 式的模式匹配宏 DSL，也不要求编写独立的 proc-macro crate。编译期元编程统一收敛到 `@spin`（纺纱）关键字下：把类型与常量放进编译期纺车，纺出运行期直接使用的代码与静态数据。
> `@spin` 只包含三种能力，按使用频率从高到低排列：
> 1. **`@spin if`**：编译期条件分支（平台、构建配置、类型能力分派）；
> 2. **`@spin expr`**：编译期求值块（静态表生成、常量校验）；
> 3. **`@spin fn`**：纯编译期函数（在编译期解释器中执行的普通 Jenny 函数）。”

与此同时，泛型卷 [`next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) 将 `@spin if T is <IntrinsicPredicate>` 作为**泛型所有权与生命周期派发的核心抓手**：
- [`next/01` §2.2 第 287–291 行](../next/01_traits_and_generics.md#L287-L291)：将 `@spin if` / `@spin expr` 列为类型级分支在编译期折叠的配套能力；
- [`next/01` §4.1 第 498 行](../next/01_traits_and_generics.md#L498)：规定泛型参数默认按保守假设（`UniqueMove ∧ NeedsDrop`）检查，“只有显式标注 `T: TrivialCopy` 约束，或在 `@spin if T is TrivialCopy` 分支内，才允许按值隐式复制”；
- [`next/01` §4.2 第 569–577 行](../next/01_traits_and_generics.md#L569-L577)：给出泛型容器利用 `@spin if T is GcTrace` 与 `@spin if T is SharedValue` 在编译期消除无用 GC 扫描路径、特化引用计数克隆路径的规范示例。

围绕 `@spin` 的规范演进经历了四次关键节点：
1. **`P-07`（2026-10-31）**：[`compile_time_spin_and_syntax_tail_proposal.md` §2.3](./compile_time_spin_and_syntax_tail_proposal.md#L97-L119) 经用户拍板正式退役了 `@spin dsl` 与 `@apply`（因其退化为无卫生性保证的字符串拼接宏，违反 [`design_principles.md` §1、§5](../../../rules/design_principles.md)）；同文 §2.1–§2.2 将 `@spin fn`、`@spin if`、`@spin expr` 定性为 `S3` 延期项，并在 §5 留下 3 项待裁定问题（`T is ...` 在泛型定义点的检查语义、`@spin fn` 步数上限、`.spun/` 落盘机制去留）。
2. **`P-16` 及其阶段 2 评审（2026-11-02 / 2026-11-03）**：[`compile_time_reflection_and_meta_attributes_proposal.md`](./compile_time_reflection_and_meta_attributes_proposal.md) 试图引入 `typeinfo<T>()` 与 `@spin for` 做编译期结构体字段展开与自动序列化。在 [`docs/tests/2026-11-02_stage2_proposals_review.md` §3.3](../../../tests/2026-11-02_stage2_proposals_review.md#L123-L141) 中被指出致命冲突：在无约束泛型 `fn to_json<T>(val: T)` 内展开字段并直接调用 `field_val.to_string()`，既违反了 [`next/01` §3.3–§3.5](../next/01_traits_and_generics.md#L345-L450) 的“泛型定义处一次性完成类型检查、禁止调用未声明在 `TraitBounds` 中的成员”，又破坏了 [`next/01` §3.2](../next/01_traits_and_generics.md#L305-L344) 的“`--debug` 字典传递模式只编译一份机器码”不变式。用户于 2026-11-03 裁定 `P-16` 顺延至阶段 3 之后。
3. **`P-17`（2026-11-04 拍板，S2.1b-1 合入）**：[`const_and_executable_builtin_jni_proposal.md` §2.4](./const_and_executable_builtin_jni_proposal.md#L95-L152) 落地了 `const` 标量常量折叠器 `evalConstVal`（[`compiler/src/verify/decl_check.ts:1811-2126`](../../../../compiler/src/verify/decl_check.ts#L1811-L2126)），支持字面量、算术/位运算、`sizeof<T>()` / `alignof<T>()` / `typeid<T>()`，并在 `evalConstVal` 的 `default:` 分支（第 2120 行）将函数调用与 `SpinExpr` 统一拦在 `E0344_NON_CONST_EXPR` 下。
4. **`P-29`（2026-11-17）與台账 `D166`**：[`variadic_type_params_and_tuple_declaration_proposal.md` §4.5](./variadic_type_params_and_tuple_declaration_proposal.md#L337-L353) 引入变长类型参数 `...T`，明确将类型包编译期展开留给 `P-30`；同时台账 [`D166`](../../../tests/2026-11-06_r15_deferred_issues.md#L274) 登记了现行编译器中 `@spin` 解析放行但语义、类型覆盖与代码生成多层断链的现状。

### 1.2 编译器与参考执行（`jrt`）现状实测

通过走查编译器源码并运行 [`docs/tests/2026-11-17_p30_spin_probes/`](../../../tests/2026-11-17_p30_spin_probes/README.md) 下的 17 个探针（实测输出见 [`results_current.txt`](../../../tests/2026-11-17_p30_spin_probes/results_current.txt)），现行实现（分支 `S2.2`）在五个环节存在结构性断链：

1. **语法解析与门禁层（已解析、无 `E0109` 门禁，但丢弃可见性修饰）**：
   - [`compiler/src/syntax/spin_meta/index.ts:43-95`](../../../../compiler/src/syntax/spin_meta/index.ts#L43-L95) 将 `spin_meta` 特性的 `tier` 设为 `"mvp"`（第 91 行），无 `gate` 规则，因此 `@spin fn`（`SpinFnDecl`）、`@spin if` 与 `@spin expr`（`SpinExpr`）均正常产出 AST，不报 `E0109`。
   - 但 [`compiler/src/syntax/core_decl/index.ts:80-81`](../../../../compiler/src/syntax/core_decl/index.ts#L80-L81) 消费 `pub` / `pkg` 后调用 `p.dispatchDecl(vis)`，而 [`spin_meta/index.ts:22`](../../../../compiler/src/syntax/spin_meta/index.ts#L22) 的 `parseAtDecl(p: Parser)` 未接收 `vis` 参数，且 [`next/00` 附录 A.7 第 776 行](../next/00_syntax_and_control_flow.md#L776) 的 `SpinDecl` 产生式未包含 `[ Visibility ]` 与 `[ TypeParams ]`。
2. **名字解析层（`resolver.ts` 完全漏接 `SpinFnDecl`，导致形参与函数名均报 `E0347`）**：
   - 在 [`compiler/src/resolve/resolver.ts:188`](../../../../compiler/src/resolve/resolver.ts#L188)（`valueKeys` 收集）与 [`resolver.ts:815-832`](../../../../compiler/src/resolve/resolver.ts#L815-L832)（`collectTop` 模块级符号注册）中，均只处理了 `FnDecl | ConstDecl | StaticDecl`，未处理 `SpinFnDecl`，导致任何对 `@spin fn` 的调用均报 `E0347_UNDECLARED_NAME`（**实测**：[`p09_spin_fn_pure_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p09_spin_fn_pure_pos.jn)）。
   - 更严重的是，在 [`resolver.ts:729-763`](../../../../compiler/src/resolve/resolver.ts#L729-L763) 的 `walkTop` 中，`SpinFnDecl` 落入 `default: walkChildren(stack, d)`，**未建立函数形参作用域**，导致 `@spin fn` 函数体内引用自身的任何形参（如 `n`、`x`）全部报 `E0347_UNDECLARED_NAME`（**实测**：`p09`、`p10`、`p11`、`p12`、`p14a`、`p14b`、`p16`）。
   - 在 `@spin if T is TrivialCopy` 中，`IsTestExpr` 的左操作数 `T` 按值位置标识符被 `resolver.ts` 检查，报 `[E0347_UNDECLARED_NAME] T 是类型，不是值`（**实测**：[`p05_spin_if_generic_intrinsic_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p05_spin_if_generic_intrinsic_pos.jn)）。
3. **双向类型检查与常量求值层（`decl_check.ts` 拒绝定型且触发 `TyCoverageError` 内部错误）**：
   - 在 [`compiler/src/verify/decl_check.ts:5296-5297`](../../../../compiler/src/verify/decl_check.ts#L5296-L5297) 的 `synthRaw` 中，`case "SpinExpr": return null;` 直接返回 `null`；同时 `SpinExpr` 未纳入控制流壳 `shellOf`（[`decl_check.ts:4618`](../../../../compiler/src/verify/decl_check.ts#L4618)）。
   - 因此：
     - 当 `SpinExpr` 处于值位置（如 `val x: i32 = @spin if ...` 或 `@spin expr ...`）时，检查器报 `E0348_TYPE_NOT_PROVABLE`（**实测**：[`p01_spin_if_expr_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p01_spin_if_expr_pos.jn)、[`p08_spin_expr_basic_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p08_spin_expr_basic_pos.jn)）；
     - 当 `SpinExpr` 处于函数体块尾语句位置时，检查器不识别分支内的 `return`，报 `E0336_MISSING_EXPLICIT_RETURN`（**实测**：[`p02_spin_if_stmt_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p02_spin_if_stmt_pos.jn)）；
     - **当 `SpinExpr` 处于非块尾语句位置（后面还有显式 `return`）且体内无名字错误时**，`decl_check` 既不报错也不进入 `SpinExpr` 分支标定子表达式 `ty`，在检查末尾触发 [`compiler/src/verify/ty_coverage.ts:55-60`](../../../../compiler/src/verify/ty_coverage.ts#L55-L60) 的 **`TyCoverageError` 编译器内部错误（ICE）**（**实测**：[`p02b_spin_if_stmt_ice.jn`](../../../tests/2026-11-17_p30_spin_probes/p02b_spin_if_stmt_ice.jn)、[`p15_spin_if_ownership_sigma_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p15_spin_if_ownership_sigma_neg.jn)）。
   - 在 `evalConstVal`（[`decl_check.ts:1811-2126`](../../../../compiler/src/verify/decl_check.ts#L1811-L2126)）中，`SpinExpr` 与 `@spin fn` 调用落入 `default:` 分支，报 `E0344_NON_CONST_EXPR`（**实测**：[`p12_spin_const_and_array_len_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p12_spin_const_and_array_len_pos.jn)）。
4. **借用与所有权 CFG 层（`borrow_cfg/build.ts` 当作运行期双分支降级）**：
   - [`compiler/src/verify/borrow_cfg/build.ts:742-747`](../../../../compiler/src/verify/borrow_cfg/build.ts#L742-L747) 将 `SpinExpr` 降级为运行期 `branch` 节点同时遍历 `then` 与 `elseBranch`，未反映 `@spin if T is TrivialCopy` 等内建谓词对泛型类型参数 `T` 所有权属性环境的精化。
5. **代码生成与 `jrt` 后端层（`gen.ts` 抛 `Unsupported`）**：
   - [`compiler/src/backend/js/gen.ts:2807-2808`](../../../../compiler/src/backend/js/gen.ts#L2807-L2808) 未处理 `SpinExpr`，落入 `default: throw new Unsupported("表达式 SpinExpr", e.span)`；`SpinFnDecl` 在 `gen.ts` 中被完全忽略。

---

## 2. 三方取舍：主流系统语言编译期元编程对比与 Jenny 定位

围绕编译期条件分支与编译期函数求值，Rust、Zig、C++20 代表了三条截然不同的设计路线：

| 维度 | Rust（`#[cfg(...)]` + `const fn` / `const {}`） | Zig（`comptime` 全语言统一解释） | C++20（`if constexpr` + `consteval`） | Jenny（`P-30`：`@spin if` / `@spin expr` / `@spin fn`） |
| :--- | :--- | :--- | :--- | :--- |
| **语法形态** | 平台分支用属性 `#[cfg]`（Token 级裁剪）；值计算用 `const fn` 与 `const { ... }` | 统一用 `comptime` 关键字修饰块、形参或分支 | `if constexpr (cond)` 做分支；`consteval` 声明仅编译期函数 | 统一收敛于 `@spin if`、`@spin expr`、`@spin fn` 三种显式语法形态 |
| **未选中分支检查** | `#[cfg]` 未选中分支仅做解析，**不做名字解析与类型检查** | `comptime if` 未选中分支**不进入语义分析** | 模板内 `if constexpr` 未选中分支做基础语法/非依赖名检查，实例化时丢弃未选中分支 | **定义处双分支全量类型与所有权检查（Dual-Branch Sema）**；禁止死分支藏匿未声明名字或非法类型 |
| **泛型类型分派与定义处检查** | `const fn` 严格受限于 Trait bounds；不支持在泛型内按 `T is Copy` 改变所有权规则 | 依赖单态化后的 `comptime` 鸭子类型（Duck Typing），**放弃泛型定义处独立类型检查** | `if constexpr (requires { ... })` 允许在分支内调无约束成员，**依赖模板单态化展开** | `@spin if T is P` **仅限闭合内建谓词集**（如 `TrivialCopy`），分支内精化所有权属性，但**严禁绕过 `TraitBounds` 调用任意方法** |
| **与字典传递模式（`--debug`）兼容性** | 不支持泛型 `T` 上的 `#[cfg]` | 无字典传递模式，必须全量单态化 | 无字典传递模式，必须按模板实例生成代码 | **天然兼容**：双分支均在定义处通过类型检查，字典传递模式只需读取 `JnTypeDict` 中的内建谓词位即可单份代码运行 |
| **编译期函数身份** | `const fn` 同时是编译期与运行期函数，限制多 | 无独立声明语法，普通 `fn` 在 `comptime` 点按解释器跑 | `consteval` 仅编译期求值，不生成运行期符号；`constexpr` 双栖 | `@spin fn` 为**纯编译期函数**（对标 `consteval`），不生成运行期符号、不可转为运行期函数指针 |

### Jenny 的核心取舍依据

根据 [`docs/rules/design_principles.md`](../../../rules/design_principles.md) 与 [`docs/rules/lessons.md` §1、§3](../../../rules/lessons.md)：
1. **坚决不走 Zig `comptime` 鸭子类型与 C++ `if constexpr` 无约束成员分派路线**：[`next/01` §3.1–§3.5](../next/01_traits_and_generics.md#L293-L450) 确立了 Jenny 泛型的两大基石——**定义处一次性完整类型检查**与 **`--debug` 字典传递 / `--release` 单态化双模式指令级等价**。若允许在 `@spin if` 未选中分支中跳过类型检查，或允许对无约束 `T` 调用未在 `TraitBounds` 中声明的方法，字典传递模式（只编译一份泛型函数体）将无法生成类型安全的调用指令，且未覆盖分支中的拼写/类型错误会逃逸到特定平台或特定泛型实参下才爆发（[`lessons.md` §3.4](../../../rules/lessons.md)）。
2. **坚决不走 Rust `#[cfg]` 的“平台条件与类型谓词割裂、死分支不查语义”路线**：Jenny 用统一的 `@spin if` 承载构建配置分派与泛型内建属性分派（[`next/00` §3.6](../next/00_syntax_and_control_flow.md#L569-L586)），并对两侧分支执行完整的名字解析与类型检查。
3. **`@spin fn` 对齐 C++20 `consteval` 的纯编译期定位**：`@spin fn` 只在编译期求值器中运行，不落入运行期二进制，也不作为运行期一等函数值流转，从而无需为编译期辅助函数生成运行期 ABI 符号或字典包装。

---

## 3. 语义与推演（逐项回答交接文档 10 个核心问题）

### 3.1 问题 1：`@spin` 子集边界（本提案纳入 vs 排除/顺延）

#### 3.1.1 纳入 `P-30`（v1）的核心子集
`P-30` 将 `@spin` 严格收敛为以下三项闭合能力：
1. **`@spin if <SpinCond> { ... } [ else { ... } | else @spin if ... ]`**：编译期条件分支（可出现在表达式位置或函数体语句位置）。
2. **`@spin expr { ... }`**：编译期求值块（在编译期解释执行块内语句与尾表达式，并将结果回填为编译期常量 AST 节点）。
3. **`@spin fn name(...) -> RetType { ... }`**：纯编译期函数声明与编译期解释执行。

#### 3.1.2 明确排除或顺延的机制及理由

| 机制 | 处置结论 | 规范与架构理由 |
| :--- | :--- | :--- |
| **`@spin dsl` 与 `@apply`** | **永久退役**（维持 `P-07` §2.3 裁定） | 2026-10-31 用户已拍板退役（[`P-07` §2.3](./compile_time_spin_and_syntax_tail_proposal.md#L97-L119)）：字符串拼接式代码生成缺乏词法作用域与类型卫生性，会导致报错行号漂移与 AI 幻觉。 |
| **`.spun/` 隐藏目录源码落盘** | **建议退役**（见 §3.6 推演与 §8 裁定项 5） | `@spin dsl` 退役后，`@spin if` / `@spin expr` / `@spin fn` 仅在 AST 层做分支裁剪与常量值折叠，不产生新声明或新源码文本，无需写盘。 |
| **`@spin for`、`typeinfo<T>()`、`@meta`** | **顺延至阶段 3 之后**（维持 `P-16` 裁定） | 2026-11-03 用户已拍板顺延（[`2026-11-02_stage2_proposals_review.md` §3.3](../../../tests/2026-11-02_stage2_proposals_review.md#L123-L141)）：结构化反射与字段级展开涉及编译器自举期类型元表与泛型擦除边界，不在 `P-30` 范围内。 |
| **变长类型参数包 `...T` 的 `@spin` 折叠展开** | **预留接口，实现顺延至 `P-29` 落地后**（见 §3.9） | [`P-29` §4.5、§6](./variadic_type_params_and_tuple_declaration_proposal.md#L337-L441) 将 `...T` 拆为阶段 A–D 推进；`P-30` v1 先闭合单类型参数 `T` 与标量/复合常量的 `@spin` 求值，并为 `...T` 预留文法与类型接口。 |

---

### 3.2 问题 2：`@spin if` 的条件谓词集、分支语义与泛型交互（核心纸面推演）

#### 3.2.1 允许的条件谓词集（`SpinCond`）

`@spin if` 的条件表达式 `cond` 必须是类型为 `bool` 的**编译期可判定谓词表达式（`SpinCond`）**，由以下三类原子谓词经逻辑运算符 `!`、`&&`、`||` 及括号组合而成：

1. **普通编译期布尔常量表达式**：
   - 布尔字面量 `true`、`false`；
   - 引用模块级 `const`、调用 `@spin fn`、或对 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()` 进行算术与关系比较（`==`、`!=`、`<`、`<=`、`>`、`>=`）所得的 `bool` 表达式。
2. **闭合的平台与构建配置谓词（`spin.<key>` 内建只读查询）**：
   为避免用户随意拼写字符串导致静默走错分支（如把 `"x86_64"` 误写为 `"amd64"`），编译器内置只读命名空间 `spin`，仅提供以下闭合属性与查询，且其与字符串/整数常量比较时，检查器静态校验候选值合法性：
   - `spin.target_os: string`：枚举集合 `{"linux", "macos", "windows", "wasi", "freestanding"}`；
   - `spin.target_arch: string`：枚举集合 `{"x86_64", "aarch64", "riscv64", "wasm32"}`；
   - `spin.target_pointer_width: usize`：枚举集合 `{32, 64}`（与 `usize.BITS` 一致）；
   - `spin.target_endian: string`：枚举集合 `{"little", "big"}`；
   - `spin.profile: string`：枚举集合 `{"debug", "release", "test"}`；
   - `spin.gc_policy: string`：枚举集合 `{"cyclic", "rc_only", "forbid"}`（严格对齐 [`P-04` §3.1](./gc_acyclic_compile_option_proposal.md) 已拍板的三档 `gc_policy` 值）；
   - `spin.feature(name: string) -> bool`：实参必须是字符串字面量，且必须在当前包的 `Jenny.toml` `[features]` 表中已声明（未声明的 feature 名直接报错，防止拼写错误静默为 `false`）。
3. **闭合的类型内建谓词测试（`T is <IntrinsicPredicate>`）**：
   - 语法形态：`<TypeIdent> is <Target>`，其中左侧 `<TypeIdent>` 是当前泛型作用域内的类型参数 `T`（或关联类型 `T.Item`），右侧 `<Target>` **仅限以下两类**：
     - **编译器内建属性谓词（闭合集合，共 10 项）**：
       - 所有权三态与析构类（[`core/01` §3](../core/01_types.md)、[`next/01` §4.1](../next/01_traits_and_generics.md#L490-L520)）：`TrivialCopy`、`UniqueMove`、`SharedValue`、`NeedsDrop`；
       - GC 追踪类（[`next/01` §4.2](../next/01_traits_and_generics.md#L568-L577)、[`next/03` §2.5](../next/03_gc_and_managed_heap.md)）：`GcTrace`（即 `MayContainStrongGc` 的表面谓词名）；
       - 并发与存储域内建标记类（[`library/builtin/marker.jni`](../../../../library/builtin/marker.jni)）：`Send`、`Sync`、`ArenaStorable`、`TreeOnly`、`DomainBound`。
     - **具体类型（Concrete Type）**：如 `T is i32`、`T is f64`、`T is string`（等价于 `typeid<T>() == typeid<Concrete>()`，仅用于编译期分支选择，**不在分支内将 `x: T` 隐式重定型为具体类型**，以维持字典传递模式的统一表示）。
   - **明确禁止 `T is <UserTrait>`**：若 `<Target>` 是用户自定义的 `trait` 或标准库非内建属性 `trait`（如 `Eq`、`Hash`、`Display`），编译器拒绝在 `@spin if` 中使用 `T is MyTrait`，并提示改为泛型约束 `T: MyTrait`。

> [!IMPORTANT]
> **为什么在 `T is P` 中解析器与检查器不会与值模式的 `x is Pattern` 混淆？**
> 在 [`compiler/src/resolve/resolver.ts`](../../../../compiler/src/resolve/resolver.ts) 中，当 `IsTestExpr` 出现在 `@spin if` 的条件 `cond` 内，且左操作数 `e.target` 在当前作用域中解析为类型名（`lookup(stack, name) === "type"`）时，将其标记为**类型谓词测试（Type Predicate Test）**而非运行期值模式匹配（Value Pattern Test），右侧按类型/内建谓词名解析，彻底消除当前探针 [`p05`](../../../tests/2026-11-17_p30_spin_probes/p05_spin_if_generic_intrinsic_pos.jn) 报出的 `[E0347] T 是类型，不是值`。

#### 3.2.2 为什么 `@spin if T is <IntrinsicPredicate>` 不触发 `P-16` 的冲突？（三候选方案对比与纸面推演）

在 `P-16` 评审报告（[`docs/tests/2026-11-02_stage2_proposals_review.md` §3.3](../../../tests/2026-11-02_stage2_proposals_review.md#L123-L141)）中，`P-16` 之所以与 [`next/01` §3.1–§3.5](../next/01_traits_and_generics.md#L293-L450) 冲突，根本原因在于 `P-16` 企图在无约束泛型 `T` 上通过编译期分支调用**未在 `TraitBounds` 中声明的方法**（如 `val.to_string()`）或访问未知字段。

针对 `@spin if` 的两分支类型检查与泛型交互，我们对比三种候选设计方案：

| 维度 | 候选方案 A：死分支仅解析不查类型（C++ `if constexpr` / Zig 路线） | 候选方案 B（推荐）：**定义处双分支全量检查 + 内建所有权谓词环境精化（Dual-Branch Sema）** | 候选方案 C：泛型内完全禁止 `@spin if T is ...` |
| :--- | :--- | :--- | :--- |
| **非泛型 `@spin if` 死分支** | 未选中分支不跑 `resolver` 与 `decl_check`，死分支可含未声明标识符或类型错误 | **`then` 与 `else` 均完整跑过 `resolver`、`decl_check`、`ownership_checker`**；求值阶段再裁剪死分支 | 同 B |
| **泛型 `@spin if T is P` 定义处检查** | 定义处无法检查依赖 `T` 的分支，推迟到单态化后检查 | 定义处对两分支分别在精化谓词环境 $\Delta_{\text{pred}}$ 下完成完整检查；**禁止调用 `TraitBounds` 之外的任何成员（`E0339`）** | 泛型内直接报错禁止 |
| **与 `next/01 §3.2` 字典传递模式兼容性** | **不兼容**：未单态化时无法为死分支生成代码 | **完全兼容**：两分支均已通过定义处类型检查且不依赖额外 witness 方法，`--debug` 字典模式只需读 `JnTypeDict` 的谓词位即可单份代码执行 | 兼容，但废除了 `next/01 §4.1–§4.2` |
| **与 `next/01 §4.1–§4.2` 规范一致性** | 表面可执行，但违背 `next/01 §3.5` 定义处一次性类型检查 | **100% 契合** `next/01 §4.1`（`T is TrivialCopy`）与 `§4.2`（`T is GcTrace` / `SharedValue`） | **直接冲突**：导致 `next/01 §4.1–§4.2` 规范作废 |

**方案 B（Dual-Branch Sema + 内建所有权谓词环境精化）的严格形式化推演**：

设泛型函数定义处的类型上下文为 $\Gamma$（值绑定类型表）、$\Theta$（泛型类型参数及其声明的 `TraitBounds`）、$\Delta_{\text{pred}}$（类型参数的内建属性环境，默认按 [`next/01` §4.1](../next/01_traits_and_generics.md#L490-L502) 将无约束 $T$ 置于保守态 $\text{Default}(T) = \{\text{UniqueMove}, \text{NeedsDrop}\}$），借用与所有权状态映射为 $\sigma_{\text{in}}$（[`core/02` §3.1](../core/02_ownership_and_borrowing.md)）。

对于 `@spin if cond { B_then } else { B_else }`：

1. **定型规则（双向类型检查 `decl_check`）**：
   - 条件检验：$\Gamma, \Theta \vdash \text{cond} : \text{bool}$，且 $\text{cond}$ 满足 `SpinCond` 语法与编译期可判定性。
   - **双分支同型律**：无论 $\text{cond}$ 在当前编译目标下求值为 `true`、`false` 还是依赖泛型参数 $T$（编译期抽象值 ` symbolic_bool(T is P)`）：
     - 若 `@spin if` 处于**值位置**（期望类型 `want` 或合成类型）：必须有 `else` 分支，且 $\Gamma, \Theta \vdash B_{\text{then}} : \tau_1$ 与 $\Gamma, \Theta \vdash B_{\text{else}} : \tau_2$ **同时成立**，且 $\tau_1$ 与 $\tau_2$ 统一为同一类型 $\tau$（否则报 `E0345_TYPE_MISMATCH`，如探针 [`p03`](../../../tests/2026-11-17_p30_spin_probes/p03_spin_if_branch_type_mismatch_neg.jn)）；任何一侧分支含未声明名字或未约束泛型成员调用，定义处立即报 `E0347` 或 `E0339`（如探针 [`p04`](../../../tests/2026-11-17_p30_spin_probes/p04_spin_if_unselected_branch_err_neg.jn)、[`p06`](../../../tests/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn)）。
     - 若 `@spin if` 处于**语句位置**（`ExprStmt` 或无尾表达式块）：允许省略 `else`（等价于 `else {}`）；若两侧分支均以发散语句（`return` / `break` / `continue` / `panic`）结束，则整个 `@spin if` 标记为收敛发散出口（消除探针 [`p02`](../../../tests/2026-11-17_p30_spin_probes/p02_spin_if_stmt_pos.jn) 误报的 `E0336` 与探针 [`p02b`](../../../tests/2026-11-17_p30_spin_probes/p02b_spin_if_stmt_ice.jn) 的 `TyCoverageError` ICE）。

2. **所有权状态映射 $\sigma$ 与内建谓词精化规则（`ownership_checker` / `borrow_cfg`）**：
   - 当 `cond` 为 `T is P`（例如 `T is TrivialCopy`）时：
     - 进入 `B_then` 时，将内建谓词环境精化为 $\Delta_{\text{pred}}^{+} = \Delta_{\text{pred}}[T \mapsto P]$：
       - 若 $P = \text{TrivialCopy}$，则在 $B_{\text{then}}$ 内对 $x: T$ 的按值读取/传参按 [`core/01` §3.1](../core/01_types.md) 走平凡按位复制（$\sigma(x)$ 保持 `Owned`，不发生线性 Move），完全兑现 [`next/01` §4.1 第 498 行](../next/01_traits_and_generics.md#L498) 的规定！
       - 若 $P = \text{SharedValue}$，则在 $B_{\text{then}}$ 内对 $x: T$ 的复制走隐式 `rc_retain`（[`next/01` §4.2 第 573 行](../next/01_traits_and_generics.md#L573)）。
     - 进入 `B_else` 时，使用互补环境 $\Delta_{\text{pred}}^{-}$（保持保守假设 $\text{UniqueMove} \land \text{NeedsDrop}$）。
   - **汇合点（Merge Point）的 $\sigma$ 状态计算**：
     - 若 `cond` 在定义处已静态求值为常量 `true`（或 `false`）：在 `borrow_cfg` 中，只有被选中的分支向汇合点传播所有权状态 $\sigma_{\text{out}} = \sigma_{\text{then}}$（或 $\sigma_{\text{else}}$），但未选中分支仍以入口状态 $\sigma_{\text{in}}$ 独立运行一遍内部所有权合法性检查（确保死分支内部自身不写出 `use-after-move`）。
     - 若 `cond` 依赖泛型参数 $T$（如 `@spin if T is TrivialCopy`）：在泛型函数定义处，汇合点按 [`core/02` §3.1](../core/02_ownership_and_borrowing.md) 的标准 $\varphi$-Join 规则合并两侧出口状态：
       $$\sigma_{\text{out}}(v) = \sigma_{\text{then}}(v) \sqcup \sigma_{\text{else}}(v)$$
       例如：若在 `@spin if T is TrivialCopy` 的 `then` 分支复制了 $x: T$（$\sigma_{\text{then}}(x) = \text{Owned}$），而在 `else` 分支没有移动 $x$（例如通过只读借用处理，$\sigma_{\text{else}}(x) = \text{Owned}$），则汇合后 $\sigma_{\text{out}}(x) = \text{Owned}$；反之，若某一侧分支消费了线性资源 `own p` 而另一侧未消费，且汇合后再次读取 `p`，则 $\sigma_{\text{out}}(p) = \text{MaybeMoved}$，定义处直接报 `E0201_USE_AFTER_MOVE`（探针 [`p15`](../../../tests/2026-11-17_p30_spin_probes/p15_spin_if_ownership_sigma_neg.jn)）！

3. **与 [`next/01` §3.2](../next/01_traits_and_generics.md#L305-L344) 双编译模式（字典传递 vs 单态化）的精确对接**：
   - 在 [`next/01` §3.2 第 331–342 行](../next/01_traits_and_generics.md#L331-L342) 中，每个泛型类型参数 $T$ 的运行期类型字典 `JnTypeDict` 已经定义了布局与生命周期钩子：
     ```c
     typedef struct {
         size_t size;
         size_t align;
         uint64_t type_id;
         void (*drop_fn)(void*);      // TrivialCopy 类型为 NULL
         void (*retain_fn)(void*);    // 仅 SharedValue 类型非 NULL
         void (*trace_fn)(void*, void (*visit)(void*)); // 仅含 GC 引用类型非 NULL
     } JnTypeDict;
     ```
   - 在 `JnTypeDict`（及 `jrt` 的类型字典对象）中，10 个内建属性谓词可直接由一个编译期生成的 32 位位掩码字段 `uint32_t pred_mask`（或现有的 `drop_fn == NULL` / `retain_fn != NULL` / `trace_fn != NULL` 指针判空）以 $O(1)$ 零间接调用开销读取：
     - **`--debug` / `jrt` 字典传递模式**：泛型函数仍只编译**唯一一份代码**；`@spin if T is P` 编译为读取 `__tdict_T.pred_mask & PRED_P` 的布尔分支；
     - **`--release` 单态化模式**：在单态化代换具体类型 $T = \tau$ 时，`__tdict_T.pred_mask & PRED_P` 折叠为编译期常量 `true` 或 `false`，未选中分支被死代码消除（DCE）整块剥离，实现 [`next/01` §4.2](../next/01_traits_and_generics.md#L569-L577) 承诺的“在编译期彻底消除无用的 GC 扫描与引用计数分支”。
   - **指令级等价定理（[`next/01` §3.2 第 344 行](../next/01_traits_and_generics.md#L344)）保持严格成立**：对任意具体类型实参 $\tau$，字典传递模式下读取 $\tau$ 的 `pred_mask` 所选中的分支，与单态化模式下静态折叠选中的分支恒为同一分支，外部可观测行为 100% 一致。

---

### 3.3 问题 3：`@spin fn` 的纯度边界、能力集与类型系统定位

#### 3.3.1 允许的纯计算子集（Allowed Subset）
`@spin fn` 是编译期纯函数，其函数体内允许使用以下 Jenny 语言构造：
1. **数据类型**：
   - 全部内建标量类型：`i8`, `i16`, `i32`, `i64`, `isize`, `u8`, `u16`, `u32`, `u64`, `usize`, `f32`, `f64`, `bool`, `char`；
   - 不可变字符串 `string`（编译期字符串字面量、拼接、长度与字节切片读取）及切片视图 `[]T`（仅限借用编译期局部数组或常量数组）；
   - 固定长数组 `[N]T` 与元组 `(T1, T2, ...)`；
   - 纯值语义的 `struct` 与 `enum`（所有字段/变体载荷均属于上述编译期可承载类型，且未实现自定义运行期 `drop`）。
2. **语句与控制流**：
   - 局部绑定 `val` 与局部可变变量 `var`（仅限修改当前 `@spin` 求值栈帧内的局部变量或局部复合值字段/数组元素）；
   - 条件与模式匹配：`if / else`、`match`、`is` 模式测试、`@spin if`、`@spin expr`；
   - 结构化循环：`for`（区间 `a..b` / `a..=b`、数组/切片遍历）、`while`、`loop`、`break`、`continue`、`return`（全部受 §3.5 步数预算约束）；
   - 调用其他 `@spin fn` 函数，以及读取模块级 `const` 常量和 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()`。

#### 3.3.2 明确禁止的构造（Forbidden Constructs）
为保证编译过程 100% 确定性（Hermetic & Deterministic Compilation）与沙箱安全，`@spin fn` 与 `@spin expr` 体内严禁出现以下构造（在语义检查阶段直接拒绝，见探针 [`p11`](../../../tests/2026-11-17_p30_spin_probes/p11_spin_fn_side_effect_neg.jn)）：
1. **一切外部效果与运行期非确定性调用**：任何带有 `io`、`fs`、`net`、`time`、`rand`、`env`、`ffi`（`import c`）效果的函数调用，或调用非 `@spin fn` 的普通运行期函数；
2. **一切非栈帧区域内存分配**：`new heap`、`new gc`、`new arena`、`new handle`，以及 `rc` / `gc` / `arena` / `handle` 指针类型的构造；
3. **一切全局可变状态与并发原语**：读写 `static`（含 `Atomic<T>`）、`spawn`、`async` / `await`、通道（Channel）与锁（Mutex/RwLock/SpinLock）；
4. **运行期动态擦除对象**：`dyn Trait` 装箱与 `heap fn` 闭包装箱。

#### 3.3.3 `@spin fn` 在类型系统中的定位与调用规则
1. **不是运行期一等函数值**：`@spin fn` 仅存在于编译期符号表中，不生成运行期机器码/JS 函数，不能赋值给 `fn(...) -> R` 或 `heap fn(...) -> R` 类型的变量，也不能作为高阶函数实参在运行期传递。
2. **调用位置规则**：
   - 在**编译期上下文**（`const` 初值、固定长数组长度 `[N]T`、枚举显式判别值、`@spin if` 的条件、`@spin expr` 块内、另一个 `@spin fn` 体内）中，可直接调用 `f(arg1, arg2)`；
   - 在**普通运行期函数体的值位置**中：
     - **方案 3A（推荐，显式编译期边界）**：要求通过 `@spin expr { f(arg1, arg2) }` 显式包裹（或赋给局部/模块 `const`），使读者与 AI 一眼区分哪一次调用发生在编译期、哪一次发生在运行期（[`next/00` §3.6](../next/00_syntax_and_control_flow.md#L588-L607) 的规范示例正是如此书写）；
     - **方案 3B（隐式提升）**：允许在运行期表达式中直接写 `f(10)`，只要全部实参是编译期常量就自动在编译期求值，否则报 `E0344_NON_CONST_EXPR`。
     - 两方案的对比已列入 **§8 待裁定项 2** 供用户拍板。

---

### 3.4 问题 4：`@spin expr` 的求值时机、可产出值域与回填规则

1. **求值时机（Pipeline Phase）**：
   编译器流水线顺序为：
   $$\text{Lex/Parse} \longrightarrow \text{Resolver} \longrightarrow \text{DeclCheck (含双分支类型检查)} \longrightarrow \textbf{SpinEval / ConstFold} \longrightarrow \text{BorrowCFG / OwnershipCheck} \longrightarrow \text{Codegen}$$
   - `@spin expr { ... }` 先在 `resolver` 和 `decl_check` 中作为独立编译期作用域完成名字解析与双向类型检查（块尾表达式类型即为 `@spin expr` 的类型）；
   - 随后在 `SpinEval` 阶段由编译期解释器执行块内代码，求得编译期常量值 `ConstVal`，并将 AST 中的 `SpinExpr(form: "expr")` 节点原位折叠（或标注编译期求值结果 `constVal`）为对应的常量字面量/构造式 AST。
2. **编译期作用域隔离（禁止捕获运行期局部绑定）**：
   `@spin expr` 开启一道**编译期隔离屏障（Compile-Time Barrier）**：块内可以访问模块级 `const`、`@spin fn`、类型名及外层泛型参数 `T`（用于 `sizeof<T>()` 等查询），但**严禁读取外层运行期函数的形参或局部 `val` / `var` 绑定**。若引用了外层运行期绑定，检查器立即报 `E0344_NON_CONST_EXPR`（见探针 [`p16`](../../../tests/2026-11-17_p30_spin_probes/p16_spin_fn_non_const_arg_neg.jn)）。
3. **可跨过编译期→运行期边界回填的值类型（Liftable Value Domain）**：
   `@spin expr` 的最终产出值必须属于**可静态物化类型（Liftable Types）**：
   - 标量值：`i8`..`i64`、`u8`..`u64`、`isize`、`usize`、`f32`、`f64`、`bool`、`char` —— 回填为对应的 `LiteralExpr`（及精确类型标注）；
   - 字符串：`string` —— 回填为静态字符串字面量 `LiteralExpr(kind: "string")`；
   - 固定长数组 `[N]T`、元组 `(T1, ...)`、纯值 `struct` / `enum`（递归满足 Liftable）—— 回填为 `ArrayLitExpr`、`TupleExpr` 或 `ConstructExpr`（静态数据表，直接兑现 [`next/00` §3.6 第 590–597 行](../next/00_syntax_and_control_flow.md#L590-L597) 的 `CRC_TABLE: [256]u32` 示例！）；
   - **禁止作为 `@spin expr` 最终产出值逃逸的类型**：指向 `@spin expr` 块内局部变量的切片借用 `[]T`（块结束即失效）、函数类型、以及任何含运行期句柄/指针的类型。

---

### 3.5 问题 5：求值终止性、步数预算与确定性保证

由于 `@spin fn` 与 `@spin expr` 支持一般递归与 `while`/`for` 循环（图灵完备子集），必须防止非终止程序卡死编译器：

1. **双维度硬上限（Call Depth & Step Budget）**：
   - **最大调用栈深度（`MAX_SPIN_CALL_DEPTH`）**：默认 **`128` 层**；
   - **单次 `@spin` 根求值最大抽象机步数（`MAX_SPIN_STEPS`）**：默认 **`100,000` 步**（每执行一条语句、一次循环迭代、一次二元/一元表达式求值或一次 `@spin fn` 调用计 1 步）；
   - 可通过 CLI 参数 `--spin-step-limit=<N>` 或包配置 `Jenny.toml` 的 `[build] spin_step_limit = <N>` 调整（硬上限封顶 `10,000,000` 步）。
   - 超出深度或步数上限时，立即中止求值并报编译期诊断（指向触发超限的调用点与根 `@spin` 入口，见探针 [`p10`](../../../tests/2026-11-17_p30_spin_probes/p10_spin_fn_recursion_limit_neg.jn)）。
2. **算术故障与浮点确定性（Cross-Platform Determinism）**：
   - **整数算术**：编译期整数运算与 [`P-17` §2.4](./const_and_executable_builtin_jni_proposal.md#L120-L145) 保持严格一致——发生除零、模零、有符号/无符号溢出或移位越界（`< 0` 或 `>= BITS`）时，**不静默回绕，也不崩溃编译器**，而是捕获为编译期求值错误并报诊断码（附具体溢出/除零表达式位置）。
   - **浮点算术**：遵循 IEEE 754-2019 标准二进制浮点（`f32` binary32、`f64` binary64），采用 roundTiesToEven 舍入模式；产生 NaN 时统一规范化为静默正标准 NaN（Canonical Quiet NaN：`f64` 为 `0x7ff8_0000_0000_0000`，`f32` 为 `0x7fc0_0000`），确保在 x86_64、AArch64 与 WebAssembly 宿主上编译产出完全相同的位模式。

---

### 3.6 问题 6：`.spun/` 落盘机制的去留

[`next/00_syntax_and_control_flow.md` §3.6 第 609 行](../next/00_syntax_and_control_flow.md#L609) 曾写道：
> “**可审计产物**：所有 `@spin` 展开后的源码写入 `.spun/` 隐藏目录，报错直接指向生成后的真实行号。”

**推演与裁定建议**：
1. 这一条文最初是为 `@spin dsl` + `@apply` 生成新函数/新结构体文本而设计的。随着 [`P-07` §2.3](./compile_time_spin_and_syntax_tail_proposal.md#L97-L119) 正式退役 `@spin dsl`，`P-30` 保留的 `@spin if`、`@spin expr`、`@spin fn` **均不生成新的声明或拼接源码字符串**：
   - `@spin if` 仅在现有 AST 上选择已有分支，分支内每一行代码在原 `.jn` 源码中都有精确的 `SourceSpan`；报错直接指向原 `.jn` 行号远比指向 `.spun/` 生成文件更直观！
   - `@spin expr` 仅求值为常量值（标量或数组字面量），其类型已在原 `.jn` 位置定型。
2. 强制在默认编译过程中向工作区写入 `.spun/` 隐藏目录，会破坏只读沙箱测试环境（如语料并发回归、CI 只读挂载）并污染构建树。
3. **结论（推荐方案，见 §8 裁定项 5）**：从 [`next/00` §3.6](../next/00_syntax_and_control_flow.md#L609) 中**移除默认写入 `.spun/` 目录的要求**，改为内存内 AST 常量折叠并保留原始源码 `SourceSpan`；若开发者需审计折叠后的 AST，可通过按需 CLI 标志（如 `jenny check --dump-spun`）输出到标准输出或指定目录。

---

### 3.7 问题 7：与 `const`（`P-17`）、固定长数组 `[N]T`、枚举判别值、类型位置的关系

[`P-17` §2.4](./const_and_executable_builtin_jni_proposal.md#L95-L152) 目前在 [`compiler/src/verify/decl_check.ts:1811-2126`](../../../../compiler/src/verify/decl_check.ts#L1811-L2126) 中实现了初版 `evalConstVal`。`P-30` 将 `evalConstVal` 升级为统一的编译期求值引擎：

| 语法位置 | 是否允许 `@spin expr { ... }` | 是否允许直接调 `@spin fn(...)` | 是否允许 `@spin if` | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **`const X: T = <init>` 初值** | **允许** | **允许** | **允许**（值位置 `@spin if`） | `const` 初值天然处于编译期求值上下文（探针 [`p12`](../../../tests/2026-11-17_p30_spin_probes/p12_spin_const_and_array_len_pos.jn)） |
| **固定长数组类型 `[N]T` 的长度 `N`** | 经 `const N` 引用（或内联 `@spin expr`） | **允许**（如 `[calc_size(2)]u8`） | 不适用（类型语法位） | 类型语法中的数组长度 `Expr` 经统一 `evalConstVal` 求值为正整数 `usize` |
| **枚举变体显式判别值 `Variant = <expr>`** | **允许**（产出整数） | **允许**（产出整数） | **允许**（产出整数） | 判别值表达式交由统一 `evalConstVal` 求值 |
| **类型位置（如 `val x: @spin if ...`）** | **禁止** | **禁止** | **禁止** | `@spin` 是**值与控制流级**元编程，**不进入 `TypeExpr` 文法**；类型级条件统一走关联类型或内建类型族，保持类型语法 100% 静态可解析 |

---

### 3.8 问题 8：与 `.jni` 蓝图与模块可见性的关系

1. **模块可见性与 `SpinDecl` 文法补齐**：
   - 现行 [`next/00` 附录 A.7 第 776 行](../next/00_syntax_and_control_flow.md#L776) 的产生式为：
     `SpinDecl = "@spin" , "fn" , Ident , "(" , [ ParamList ] , ")" , "->" , TypeExpr , Block ;`
   - 缺少 `[ Visibility ]`（`pub` / `pkg`）与 `[ TypeParams ]`。`P-30` 将其修正为：
     ```ebnf
     SpinDecl = [ Visibility ] , "@spin" , "fn" , Ident , [ TypeParams ] , "(" , [ ParamList ] , ")" , "->" , TypeExpr , Block ;
     ```
   - 可见性语义与普通 `fn` 对齐：
     - 无修饰：模块私有（仅当前模块 `.jn` 内可调用）；
     - `pkg @spin fn`：同包跨模块可调用；
     - `pub @spin fn`：跨包/跨模块公开可调用（见探针 [`p14a`](../../../tests/2026-11-17_p30_spin_probes/p14a_pub_spin_fn_syntax.jn)、[`p14b`](../../../tests/2026-11-17_p30_spin_probes/p14b_spin_fn_cross_module.jn)）。
2. **`.jni` 蓝图文件中的 `@spin` 规则**：
   - 根据 [`surface/02_modules_and_blueprint.md` §2](../surface/02_modules_and_blueprint.md)，`.jni` 的 `jenny_decl` 围栏只承载对外契约签名与 `pub const` 编译期常量，不承载普通函数实现体。
   - 对于 `@spin` 在 `.jni` 中的边界：
     - **规则 8.1（禁止在 `.jni` 中写带函数体的 `@spin fn`）**：`@spin fn` 必须包含函数体 `Block`，因此在 `.jni` 的 `jenny_decl` 围栏中写 `@spin fn ... { ... }` 直接拒绝（探针 [`p13`](../../../tests/2026-11-17_p30_spin_probes/p13_spin_in_jni_blueprint_neg.jn)）。
     - **规则 8.2（跨模块导出 `pub @spin fn` 的蓝图配对方式——两候选见 §8 裁定项 4）**：
       - **方案 4A（推荐：`.jni` 声明无体签名 `pub @spin fn f(...) -> T`，`.jn` 提供实现体）**：与普通 `pub fn` 的 `.jni`/`.jn` 分离契约完全一致（[`surface/02` §2](../surface/02_modules_and_blueprint.md)）；当调用方模块导入并编译期求值 `m.f(x)` 时，若 `m.jn` 在当前包或源码依赖中已装载（`loadPackage`），求值器直接取 `m.jn` 中的函数体求值；若 `m` 是仅有 `.jni` 而无 `.jn` 实现的外部二进制模块，则 `.jni` 中的无体 `pub @spin fn` 不允许无源码求值（或要求编译期函数只在 `.jn` / 内联头中定义）。
       - **方案 4B（`@spin fn` 仅限模块内或同包 `.jn` 使用，不进 `.jni`）**：`.jni` 中完全禁止 `@spin fn`，跨模块对外只暴露求值完成后的 `pub const` 常量结果（[`P-17` §2.1](./const_and_executable_builtin_jni_proposal.md#L50-L72)）。
     - **规则 8.3（`.jni` 中的 `pub const` 初值）**：`.jni` 中 `pub const` 的初值表达式只允许写字面量、算术表达式或引用同文件已声明的 `pub const`（遵循 [`P-17` §2.1](./const_and_executable_builtin_jni_proposal.md#L50-L72)“`.jni` 自身即文档，常量值直接可读”原则），禁止在 `.jni` 的 `pub const` 右侧写复杂的 `@spin expr { ... }` 块（复杂计算应在 `.jn` 中算好或直接写成字面量常量）。

---

### 3.9 问题 9：与 `P-29` 变长类型参数 `...T` 的衔接边界

[`P-29`（`variadic_type_params_and_tuple_declaration_proposal.md`）§1.1、§4.5、§8 项 1](./variadic_type_params_and_tuple_declaration_proposal.md#L337-L353) 提出：`...T` 变长类型参数在 Stage 2.2 / Stage 3 初只作为不透明类型包用于函数签名转发（如 `spawn`、元组构造），而“在函数体内对 `...T` 做逐元素编译期展开”留给 `P-30`。

本提案对 `P-30` 与 `P-29` 的衔接边界规定如下：
1. **`P-30` v1 支持在 `...T` 上使用的编译期查询**：
   - 当 `P-29` 的 `...(T)` 元组物化落地后，`sizeof<(...)>()`、`alignof<(...)>()`、`typeid<(...)>()` 以及 `@spin if (...T) is TrivialCopy`（因为由平凡可复制元素构成的元组自身也是 `TrivialCopy`）**天然纳入 `P-30` v1 的 `@spin if` 与 `@spin expr` 支持范围**，无需任何额外语法！
2. **`P-30` v1 明确不纳入（顺延至阶段 3 之后）的变长包展开语法**：
   - 对参数包 `...args` 进行逐元素循环展开的 `@spin for arg in ...args { ... }` 或 C++17 式折叠表达式（Fold Expressions `... + args`），因其实质属于结构化编译期反射/AST 展开（与 `P-16` 的 `@spin for` 同构，且在字典传递模式下需要动态长度的类型字典数组循环），统一归入阶段 3 之后的 `P-16` / `P-30 v2` 范畴。

---

### 3.10 问题 10：文法、属性、诊断码与内建真值源影响

#### 3.10.1 表面文法（[`next/00_syntax_and_control_flow.md` 附录 A.7](../next/00_syntax_and_control_flow.md#L774-L780) 与 [`compiler/src/grammar/jenny_grammar.spec.ts`](../../../../compiler/src/grammar/jenny_grammar.spec.ts#L1520-L1540)）
将 `SpinDecl` 与 `SpinExpr` 产生式修订为（支持可见性修饰、泛型参数与 `else @spin if` 链式分支）：

```ebnf
SpinDecl = [ Visibility ] , "@spin" , "fn" , Ident , [ TypeParams ] ,
           "(" , [ ParamList ] , ")" , "->" , TypeExpr , Block ;
SpinExpr = "@spin" , "if" , Expr , Block , [ "else" , ( Block | SpinExpr ) ]
         | "@spin" , "expr" , Block ;
```

#### 3.10.2 属性登记表（[`next/09_attributes_registry.md` §1.1](../next/09_attributes_registry.md#L25-L45)）
- [`next/09` 第 35 行](../next/09_attributes_registry.md#L35) 已明确登记：`@spin` 属于**编译期元编程关键字前缀**（语法产生式 `SpinDecl` / `SpinExpr`），不是普通声明属性（`Attribute`），不走 `E0112_UNKNOWN_ATTRIBUTE` 表，维持现状不变。

#### 3.10.3 诊断码设计（复用 `E0344` vs 新增专用码，见 §8 裁定项 3）
目前 [`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md) 中 `E03xx` 段已分配至 `E0352`（`P-29` 拟用 `E0353`–`E0354`）。针对 `@spin` 的编译期错误，对比两种诊断码方案：
- **方案 3-Diag-A（最小增量，复用 `E0344_NON_CONST_EXPR` + 新增 1 个超限/副作用码 `E0355`）**：
  - 凡是 `@spin if` 条件非常量、`@spin expr` 捕获运行期变量、`@spin if` 使用非内建谓词 `T is UserTrait`、`.jni` 违规写 `@spin`，统一归入现行 `E0344_NON_CONST_EXPR`（通过精准子文案区分原因）；
  - 仅新增 **`E0355_SPIN_EVAL_ERROR`**（或拆分为 `E0355_SPIN_IMPURE_OR_FORBIDDEN` 与 `E0356_SPIN_EVAL_LIMIT_EXCEEDED`），专门报告 `@spin fn` 体内出现非纯操作（I/O、堆分配）或编译期求值超出递归深度（128）/步数上限（100,000）及编译期算术除零/溢出。
- **方案 3-Diag-B（零新增码，全部合入 `E0344_NON_CONST_EXPR`）**：
  - 不修改 `08_diagnostics_registry.md`，所有 `@spin` 编译期约束违规与求值超限均报 `E0344_NON_CONST_EXPR`。
- 推荐 **方案 3-Diag-A**（将“表达式不是常量”与“编译期函数含副作用/求值超步数上限”区分开，更利于 AI 根据诊断码自动修复）。

---

## 4. 正反例表（含现行编译器 + `jrt` 实测对照）

本节全部 17 个正反例均已编写为独立可执行的探针文件，存放于 [`docs/tests/2026-11-17_p30_spin_probes/`](../../../tests/2026-11-17_p30_spin_probes/README.md)，通过 `node docs/tests/2026-11-17_p30_spin_probes/run_all.ts` 采集的原始实测输出见 [`results_current.txt`](../../../tests/2026-11-17_p30_spin_probes/results_current.txt)。

| 编号 | 探针文件与场景 | 核心代码片段 | 现行编译器（`check`）与 `jrt`（`run`）**实测表现** | `P-30` 拍板后**目标表现（推导）** |
| :--- | :--- | :--- | :--- | :--- |
| **P01**（正例） | [`p01_spin_if_expr_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p01_spin_if_expr_pos.jn)<br>值位置 `@spin if` | `val x: i32 = @spin if true { 10 } else { 20 }`<br>`return x` | **实测**：`check` 拒绝 `[E0348_TYPE_NOT_PROVABLE]`；强行进 `jrt` 报 `UNSUPPORTED: 表达式 SpinExpr` | **推导**：`check` 接受（两分支同为 `i32`），编译期折叠为 `10`，`jrt` 运行 `r1()` 返回 `10` |
| **P02**（正例） | [`p02_spin_if_stmt_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p02_spin_if_stmt_pos.jn)<br>块尾语句位置 `@spin if` | `@spin if true { return 11 } else { return 22 }` | **实测**：`check` 拒绝 `[E0336_MISSING_EXPLICIT_RETURN]`；`jrt` 报 `UNSUPPORTED: 表达式 SpinExpr` | **推导**：`check` 接受（两侧分支均显式 `return`），编译期折叠为 `return 11`，`jrt` 返回 `11` |
| **P02b**（正例） | [`p02b_spin_if_stmt_ice.jn`](../../../tests/2026-11-17_p30_spin_probes/p02b_spin_if_stmt_ice.jn)<br>非块尾语句位置 `@spin if` | `var x: i32 = 0`<br>`@spin if true { x = 11 } else { x = 22 }`<br>`return x` | **实测**：`check` 触发**编译器内部错误（ICE）** `TyCoverageError: 3 个值位置的表达式没有类型（SpinExpr@5:5...）` | **推导**：`check` 接受（语句位置 `SpinExpr` 完整标定两分支 `ty`），折叠后 `jrt` 返回 `11` |
| **P03**（反例） | [`p03_spin_if_branch_type_mismatch_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p03_spin_if_branch_type_mismatch_neg.jn)<br>`@spin if` 两分支类型不同 | `val x: i32 = @spin if true { 42 } else { "hello" }` | **实测**：`check` 拒绝，但误报 `[E0348_TYPE_NOT_PROVABLE]`（未进分支比对类型） | **推导**：`check` 因 Dual-Branch Sema 在 `else` 分支精确拒绝并报 `[E0345_TYPE_MISMATCH]`（期望 `i32`，实得 `string`） |
| **P04**（反例） | [`p04_spin_if_unselected_branch_err_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p04_spin_if_unselected_branch_err_neg.jn)<br>`@spin if` 未选中分支含错误 | `val x: i32 = @spin if true { 42 } else { undeclared_ident + "bad" }` | **实测**：`check` 拒绝 `[E0347_UNDECLARED_NAME]`（`resolver` 遍历了死分支） | **推导**：`check` 拒绝 `[E0347_UNDECLARED_NAME]` 及 `[E0345_TYPE_MISMATCH]`（定义处双分支全检，死分支错误不逃逸） |
| **P05**（正例） | [`p05_spin_if_generic_intrinsic_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p05_spin_if_generic_intrinsic_pos.jn)<br>泛型内 `@spin if T is TrivialCopy` | `pub fn classify<T>(x: T) -> i32 {`<br>`  @spin if T is TrivialCopy { return 1 } ...`<br>`}` | **实测**：`check` 拒绝 `[E0347_UNDECLARED_NAME] T 是类型，不是值` 及 `[E0336]` | **推导**：`check` 接受；`classify<i32>(100)` 在单态化与字典传递模式下均返回 `1` |
| **P06**（反例） | [`p06_spin_if_generic_user_trait_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p06_spin_if_generic_user_trait_neg.jn)<br>泛型内无约束 `T is MyTrait` 并调方法 | `pub fn bad_dispatch<T>(x: T) -> i32 {`<br>`  @spin if T is MyTrait { return x.tag() } else { return 0 }`<br>`}` | **实测**：`check` 拒绝 `[E0347_UNDECLARED_NAME] T 是类型，不是值` 及 `[E0336]` | **推导**：`check` 拒绝，报 `[E0344]`（`@spin if` 禁止非内建 Trait 谓词 `MyTrait`）及 `[E0339_UNKNOWN_MEMBER_OR_METHOD]`（无约束 `T` 上禁止调 `tag()`） |
| **P07**（正例） | [`p07_spin_if_platform_cfg_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p07_spin_if_platform_cfg_pos.jn)<br>平台与配置谓词查询 | `val bits: i32 = @spin if spin.target_arch == "x86_64" { 64 } else { 32 }` | **实测**：`check` 拒绝 `[E0347_UNDECLARED_NAME] 名字 spin 未声明` | **推导**：`check` 接受（识别内建 `spin.target_arch`），在 x86_64 目标上折叠为 `64` |
| **P08**（正例） | [`p08_spin_expr_basic_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p08_spin_expr_basic_pos.jn)<br>`@spin expr` 编译期块求值 | `val x: i32 = @spin expr { val a: i32 = 6; val b: i32 = 7; a * b }` | **实测**：`check` 拒绝 `[E0348_TYPE_NOT_PROVABLE]`；`jrt` 报 `UNSUPPORTED: 表达式 SpinExpr` | **推导**：`check` 接受，编译期求值并折叠为 `42`，`jrt` 返回 `42` |
| **P09**（正例） | [`p09_spin_fn_pure_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p09_spin_fn_pure_pos.jn)<br>`@spin fn` 纯递归函数求值 | `@spin fn fib(n: i32) -> i32 { ... }`<br>`val x: i32 = @spin expr { fib(10) }` | **实测**：`check` 拒绝，报 7 处 `[E0347_UNDECLARED_NAME]`（形参 `n` 与函数名 `fib` 均未进作用域） | **推导**：`check` 接受，编译期求得 `fib(10) = 55`，`jrt` 返回 `55` |
| **P10**（反例） | [`p10_spin_fn_recursion_limit_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p10_spin_fn_recursion_limit_neg.jn)<br>`@spin fn` 递归超上限 | `@spin fn inf(n: i64) -> i64 { return inf(n + 1) }`<br>`val x: i64 = @spin expr { inf(0) }` | **实测**：`check` 因未绑定名字报 `[E0347_UNDECLARED_NAME]` | **推导**：`check` 在编译期求值深度达到 `128` 层时中止并报 `[E0355]`（或 `[E0344]`，编译期递归深度超上限） |
| **P11**（反例） | [`p11_spin_fn_side_effect_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p11_spin_fn_side_effect_neg.jn)<br>`@spin fn` 含 I/O 副作用与堆分配 | `@spin fn impure_io(x: i32) -> i32 { io.println("..."); return x }`<br>`@spin fn impure_alloc(x: i32) -> heap i32 { return new heap 1 }` | **实测**：`check` 因形参/函数名未注册报 `[E0347]` 与 `[E0312]`，未检查 `@spin fn` 纯度 | **推导**：`check` 拒绝，报 `[E0355]`（或 `[E0344]`，`@spin fn` 禁止调用带 `io` 效果的函数及 `new heap` 分配） |
| **P12**（正例） | [`p12_spin_const_and_array_len_pos.jn`](../../../tests/2026-11-17_p30_spin_probes/p12_spin_const_and_array_len_pos.jn)<br>用于 `const` 与固定长数组 `[N]T` | `const BUF_LEN: usize = @spin expr { calc_size(2) }`<br>`pub struct Packet { pub data: [BUF_LEN]i32 }` | **实测**：`check` 拒绝 `[E0347_UNDECLARED_NAME, E0344_NON_CONST_EXPR]` | **推导**：`check` 接受，`BUF_LEN` 编译期求值为 `8`，`[BUF_LEN]i32` 定型为 `[8]i32`，`jrt` 返回 `1` |
| **P13**（反例） | [`p13_spin_in_jni_blueprint_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p13_spin_in_jni_blueprint_neg.jn)<br>`.jni` 蓝图中写 `@spin fn` 体与 `@spin expr` | `.jni` 的 `jenny_decl` 段含 `@spin fn bad(...) { ... }` 与 `pub const C: i32 = @spin expr { 1 + 2 }` | **实测**：`check` 拒绝 `[E0347, E0344]`（未专门拦截 `.jni` 中的 `@spin fn` 实现体） | **推导**：`check` 拒绝 `.jni` 中带函数体的 `@spin fn` 与 `@spin expr` 块（报 `E0105_JNI` / `E0344`） |
| **P14a**（正例） | [`p14a_pub_spin_fn_syntax.jn`](../../../tests/2026-11-17_p30_spin_probes/p14a_pub_spin_fn_syntax.jn)<br>`pub @spin fn` 顶层可见性修饰 | `pub @spin fn exported_add(a: i32, b: i32) -> i32 { return a + b }` | **实测**：解析器静默丢弃 `pub`；`check` 因形参未进作用域报 `[E0347_UNDECLARED_NAME]` | **推导**：解析器保留 `vis: "pub"`，`check` 接受 |
| **P14b**（反例/边界） | [`p14b_spin_fn_cross_module.jn`](../../../tests/2026-11-17_p30_spin_probes/p14b_spin_fn_cross_module.jn)<br>跨模块调私有 `@spin fn` | `util/meta.jn` 定义私有 `@spin fn helper`，`main.jn` 调 `meta.helper(21)` | **实测**：`check` 拒绝 `[E0347_UNDECLARED_NAME]` | **推导**：私有 `@spin fn` 跨模块不可见报 `[E0347]`；若改为 `pub @spin fn`（按 §3.8 规则配对）则跨模块可编译期调用 |
| **P15**（反例） | [`p15_spin_if_ownership_sigma_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p15_spin_if_ownership_sigma_neg.jn)<br>`@spin if` 分支内消耗线性资源后继续使用 | `val p: heap Boxed = new heap Boxed { v: 42 }`<br>`@spin if true { val a: i32 = consume(own p) } else { ... }`<br>`return p.v` | **实测**：`check` 触发**编译器内部错误（ICE）** `TyCoverageError` | **推导**：`check` 无 ICE，所有权检查器在 `return p.v` 处准确报 `[E0201_USE_AFTER_MOVE]` |
| **P16**（反例） | [`p16_spin_fn_non_const_arg_neg.jn`](../../../tests/2026-11-17_p30_spin_probes/p16_spin_fn_non_const_arg_neg.jn)<br>`@spin expr` 捕获运行期变量 | `pub fn compute(rt_arg: i32) -> i32 {`<br>`  val y: i32 = @spin expr { double_it(rt_arg) } ...`<br>`}` | **实测**：`check` 因 `double_it` 未注册报 `[E0347_UNDECLARED_NAME]` | **推导**：`check` 拒绝，在 `rt_arg` 处报 `[E0344_NON_CONST_EXPR]`（`@spin expr` 禁止捕获运行期局部绑定） |

---

## 5. 落地触点清单（Touchpoint Checklist）

遵循 [`docs/rules/spec_change_sop.md` §3 第 1 步](../../../rules/spec_change_sop.md)，本提案拍板后需同批切换的规范、单一真值源、编译器与语料触点如下：

### 5.1 规范卷触点
1. **[`docs/design/specs/next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md)**：
   - **§3.6（第 555–612 行）**：补充 `@spin if` 闭合谓词集（`spin.*` 配置项、`T is <IntrinsicPredicate>` 10 项闭合集）、Dual-Branch Sema 双分支检查规则、`@spin fn` 纯度与不可一等化规则、`@spin expr` 编译期作用域屏障与可回填值域、步数上限（100,000 步）与递归深度上限（128 层），并移除第 609 行强制写入 `.spun/` 隐藏目录的表述；
   - **附录 A.7（第 774–780 行）**：更新 `SpinDecl`（增 `[ Visibility ]` 与 `[ TypeParams ]`）与 `SpinExpr`（增 `else @spin if` 链式产生式）。
2. **[`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md)**：
   - **§2.2（第 287–291 行）**：明确 `@spin if T is <IntrinsicPredicate>` 在字典传递模式下通过读取 `JnTypeDict.pred_mask`（或钩子非空判据）执行，在单态化模式下静态折叠；
   - **§3.2（第 331–344 行）**：在 `JnTypeDict` 结构说明中补充内建属性谓词掩码 `pred_mask` 及其与双模式等价定理的对应关系；
   - **§4.1（第 498 行）与 §4.2（第 569–577 行）**：明确 `@spin if T is TrivialCopy` / `GcTrace` / `SharedValue` 的定义处双分支检查与内建所有权谓词环境精化规则。
3. **[`docs/design/specs/surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md)**：
   - **§2**：明确 `.jni` 蓝图围栏对 `@spin fn` 与 `@spin expr` 的约束规则（按 §8 裁定项 4 落盘）。
4. **[`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)**：
   - 按 §8 裁定项 3 更新 `E0344` 说明或登记新增诊断码 `E0355`。
5. **[`docs/design/specs/tests/regression_catalog.md`](../tests/regression_catalog.md)**：
   - 新增 `@spin if`、`@spin expr`、`@spin fn` 的正反例回归条目。

### 5.2 单一真值源与同步工具触点
1. **[`compiler/src/grammar/jenny_grammar.spec.ts`](../../../../compiler/src/grammar/jenny_grammar.spec.ts#L1520-L1540)**：更新 `SpinDecl` 与 `SpinExpr` 产生式，运行 `ebnf-sync`；
2. **[`compiler/src/grammar/production_probes.ts`](../../../../compiler/src/grammar/production_probes.ts#L69)**：同步验证 `SpinDecl` / `SpinExpr` 产生式探针；
3. **[`compiler/src/diagnostics/registry.gen.ts`](../../../../compiler/src/diagnostics/registry.gen.ts)**：若新增诊断码，经 `diag-sync` 自动生成。

### 5.3 编译器与 `jrt` 实现触点
1. **AST 与前端解析**：
   - [`compiler/src/frontend/surface_ast.ts:426-434, 796-803`](../../../../compiler/src/frontend/surface_ast.ts#L426-L434) 与 [`compiler/src/core/ast.ts:630-638, 986-993`](../../../../compiler/src/core/ast.ts#L630-L638)：为 `SpinFnDecl` 增加 `readonly vis: Visibility | null` 与 `readonly typeParams: readonly TypeParam[]`；为 `SpinExpr` 增加可选编译期折叠结果槽或原位改写支持；
   - [`compiler/src/syntax/spin_meta/index.ts:22-87`](../../../../compiler/src/syntax/spin_meta/index.ts#L22-L87)：`parseAtDecl` 接收并传递 `vis: Visibility | null`；`parseSpinDecl` 解析 `[ TypeParams ]`；`parseSpinExpr` 支持 `else @spin if` 链。
2. **名字解析与模块路径**：
   - [`compiler/src/resolve/resolver.ts:188, 550-575, 729-763, 815-832`](../../../../compiler/src/resolve/resolver.ts#L188)：将 `SpinFnDecl` 纳入 `valueKeys`、`collectTop` 与 `walkTop`（建立类型参数与函数形参作用域）；在 `SpinExpr(form: "if")` 的条件中支持 `T is <IntrinsicPredicate>` 类型谓词解析；在 `SpinExpr(form: "expr")` 中建立编译期屏障（拦截对运行期局部变量的引用）；
   - [`compiler/src/resolve/module_paths.ts:339`](../../../../compiler/src/resolve/module_paths.ts#L339)：导出成员表支持 `pub @spin fn` / `pkg @spin fn`。
3. **双向类型检查、纯度校验与编译期求值**：
   - [`compiler/src/verify/decl_check.ts`](../../../../compiler/src/verify/decl_check.ts)：
     - 索引 `SpinFnDecl`（签名、纯度校验、函数体类型检查）；
     - 将 `SpinExpr` 纳入控制流壳/表达式定型（消除 `E0348`、`E0336` 误报及 `ty_coverage.ts` 的 `TyCoverageError` ICE）；
     - 实现 `@spin if` 双分支类型检查与 `spin.*` / `T is <IntrinsicPredicate>` 闭合谓词校验；
     - 扩展 `evalConstVal`（第 1811–2126 行）或独立 `spin_eval.ts` 模块，支持 `@spin expr` 块与 `@spin fn` 解释执行（带 128 层递归上限与 100,000 步预算）。
4. **借用与所有权 CFG**：
   - [`compiler/src/verify/borrow_cfg/build.ts:742-747`](../../../../compiler/src/verify/borrow_cfg/build.ts#L742-L747) 与 [`compiler/src/verify/ownership_checker.ts`](../../../../compiler/src/verify/ownership_checker.ts)：在 `@spin if T is TrivialCopy` / `SharedValue` 的 `then` 分支内精化 `T` 的内建所有权分类；对已静态折叠的 `@spin if` 在检查完未选中分支内部合法性后，仅将选中分支的出口 $\sigma$ 传播至汇合点。
5. **代码生成与 `jrt` 运行时**：
   - [`compiler/src/backend/js/gen.ts:925-990, 2807`](../../../../compiler/src/backend/js/gen.ts#L925-L990) 与 [`compiler/runtime/jrt.ts`](../../../../compiler/runtime/jrt.ts)：`gen.ts` 处理 `SpinExpr`（常量条件直接生成选中分支；泛型 `T is P` 条件生成读字典谓词分支；`@spin expr` 生成折叠后的常量值 literal/record/array）。

---

## 6. 实施拆分（Implementation Staging）

为严守 [`AGENTS.md` §3 铁律 4、5](../../../../AGENTS.md)（先写测试跑红再实现、小步闭环、杜绝连环补丁），建议拍板后分 **3 个独立实施切片** 推进：

| 切片编号 | 切片目标 | 覆盖范围与准出标准 |
| :--- | :--- | :--- |
| **切片 S3-Spin-1**<br>（文法、名字解析与语句位 ICE 修复 + `@spin if` 基础与平台谓词） | 打通 `SpinDecl` / `SpinExpr` 前端到检查器主干，消除 `TyCoverageError` ICE，落地非泛型 `@spin if` 与 `spin.*` 平台/配置谓词 | 1. 补齐 `SpinDecl` 的 `pub`/`pkg` 与泛型参数解析，以及 `else @spin if`；<br>2. `resolver.ts` 完整接通 `SpinFnDecl` 与 `SpinExpr`；<br>3. `decl_check.ts` 与 `gen.ts` 支持 `@spin if` 双分支检查与静态折叠；<br>4. 探针 `p01`、`p02`、`p02b`、`p03`、`p04`、`p07`、`p14a`、`p15` 全部达到目标表现，全量回归零退化。 |
| **切片 S3-Spin-2**<br>（泛型 `@spin if T is <IntrinsicPredicate>` 与 `JnTypeDict` 对接） | 落地 [`next/01` §4.1–§4.2](../next/01_traits_and_generics.md#L490-L577) 的泛型内建谓词分派与所有权环境精化 | 1. `resolver.ts` 与 `decl_check.ts` 识别 `T is <IntrinsicPredicate>`（10 项闭合集），拦截 `T is UserTrait`；<br>2. `ownership_checker.ts` 在 `T is TrivialCopy` / `SharedValue` 的 `then` 分支精化 `T` 的复制语义；<br>3. `gen.ts` 与 `jrt` 字典传递模式支持读取类型字典谓词；<br>4. 探针 `p05`、`p06` 达到目标表现。 |
| **切片 S3-Spin-3**<br>（`@spin expr` 与 `@spin fn` 编译期解释器及 `const` 合流） | 落地编译期纯函数与块求值引擎，打通 `const` 与 `[N]T` 数组长度 | 1. 实现带 128 层深度与 100,000 步预算的 `spin_eval` 解释器，并与 `evalConstVal` 合流；<br>2. 校验 `@spin fn` 纯度（拦截 I/O、堆分配、全局状态）与 `@spin expr` 变量捕获屏障；<br>3. 校验 `.jni` 蓝图约束与跨模块调用；<br>4. 探针 `p08`、`p09`、`p10`、`p11`、`p12`、`p13`、`p14b`、`p16` 全部达到目标表现，同步更新规范卷与 `spec_corpus`。 |

> **应急门禁备选**：若在进入 `S3-Spin-1` 之前需要先消除台账 [`D166`](../../../tests/2026-11-06_r15_deferred_issues.md#L274) 中的 `TyCoverageError` ICE，可在 `S2.2` 收尾片中用 5 行改动先将 `SpinDecl` / `SpinExpr` 挂入 `feature_gate.ts`（报 `E0109`），待 `S3-Spin-1` 实施时再打开门禁。

---

## 7. 回测反查（Regression & Cross-Spec Verification）

1. **与 [`docs/design/specs/tests/regression_catalog.md`](../tests/regression_catalog.md) 及现有 `compiler/tests/spec_corpus/` 反查**：
   - 经检索，现行 `regression_catalog.md` 第 61 行仅有一处注释提及 `@spin`（`// 注：若允许编译期反射，须走 @spin 元编程，运行期禁止越权`），`compiler/tests/spec_corpus/` 中尚无依赖 `@spin` 旧行为的用例。因此 `P-30` 的落地**不会破坏任何现行语料用例**。
2. **与 [`docs/design/specs/tests/35_k0_axiom_examples.md`](../tests/35_k0_axiom_examples.md) 及 [`37_p20_v3_arena_slice_delta_dry_run.md`](../tests/37_p20_v3_arena_slice_delta_dry_run.md) 反查**：
   - `P-30` 在 `@spin fn` 与 `@spin expr` 中明确禁止 `new arena` 与 `arena T` 指针逃逸；同时将 `ArenaStorable`、`TreeOnly`、`DomainBound` 纳入 `@spin if T is <IntrinsicPredicate>` 的 10 项闭合内建谓词集，与 37 号推演报告中的内建存储能力标记完全正交兼容。
3. **与 `P-04`（GC 策略）、`P-07`、`P-16`、`P-17`、`P-29` 反查**：
   - `spin.gc_policy` 的候选值 `{"cyclic", "rc_only", "forbid"}` 与 `P-04` 100% 对齐；
   - `P-07` §5 的 3 个待裁定项在本提案 §3.2、§3.5、§3.6 中全部给出闭环解答；
   - 不触碰 `P-16` 已被顺延的 `typeinfo<T>()` 与 `@spin for`；
   - 复用并扩展 `P-17` 的 `evalConstVal` 常量折叠管线，保持 `E0344_NON_CONST_EXPR` 诊断语义向后兼容；
   - 与 `P-29` §4.5 的 `...T` 边界清晰切分（支持 `sizeof<(...T)>()` 与 `(...T) is TrivialCopy`，顺延逐元素 `@spin for` 展开）。
4. **对工作区现有测试的实测影响**：
   - 本提案仅新增提案文档与 `docs/tests/2026-11-17_p30_spin_probes/` 探针目录，不改动 `compiler/` 与现行规范卷。

---

## 8. 待裁定项（Pending Decisions）

请用户对以下 5 项设计决策进行裁定（直接回复“按推荐裁定”或针对具体编号指定选项）：

| 编号 | 裁定议题 | 关联章节 | 候选方案对比 | 推荐方案 |
| :--- | :--- | :--- | :--- | :--- |
| **裁定 1** | **`@spin if` 的分支检查与泛型 `T is P` 边界**<br>（接续 `P-07` §5 项 1） | §3.2 | - **方案 1A（推荐：Dual-Branch Sema + 10 项闭合内建谓词精化）**：定义处对 `then` 与 `else` 两分支均执行完整名字解析、类型检查与所有权检查；`T is P` 仅限 10 个编译器内建属性谓词（`TrivialCopy`、`UniqueMove`、`SharedValue`、`NeedsDrop`、`GcTrace`、`Send`、`Sync`、`ArenaStorable`、`TreeOnly`、`DomainBound`）与具体类型，分支内精化 `T` 的所有权分类但严禁调用未在 `TraitBounds` 中声明的方法；字典传递模式读 `JnTypeDict.pred_mask`，单态化模式静态折叠。<br>- **方案 1B（死分支不查类型）**：未选中分支仅解析不查类型（违背 `next/01` 定义处检查原则，不推荐）。<br>- **方案 1C（泛型内完全禁止 `T is P`）**：废除 `next/01 §4.1–§4.2` 的 `@spin if T is TrivialCopy/GcTrace`（不推荐）。 | **方案 1A** |
| **裁定 2** | **普通运行期函数中调用 `@spin fn` 的语法边界** | §3.3.3 | - **方案 2A（推荐：显式编译期边界）**：在 `const`、`[N]T`、`@spin if` 条件、`@spin expr` 块、以及另一个 `@spin fn` 体内可直接调用 `f(x)`；在普通运行期函数的值位置调用 `@spin fn` 必须用 `@spin expr { f(x) }` 显式包裹（与 `next/00 §3.6` 规范示例一致，编译期/运行期边界一目了然）。<br>- **方案 2B（隐式编译期提升）**：允许在普通运行期表达式中裸写 `f(10)`，只要实参全为编译期常量即隐式在编译期求值，否则报 `E0344`。 | **方案 2A** |
| **裁定 3** | **编译期求值上限与诊断码分配**<br>（接续 `P-07` §5 项 2） | §3.5、§3.10.3 | - **方案 3A（推荐：深度 128 + 步数 100,000 + 新增 `E0355_SPIN_EVAL_ERROR`）**：默认最大调用栈深度 `128`、单次根求值最大步数 `100,000`（支持 `--spin-step-limit` 覆盖）；非常量表达式/捕获运行期变量复用 `E0344_NON_CONST_EXPR`，`@spin fn` 含非纯操作或求值超上限/算术故障新增 `E0355_SPIN_EVAL_ERROR`。<br>- **方案 3B（零新增诊断码）**：深度与步数上限同 3A，但所有 `@spin` 纯度与超限错误全部复用 `E0344_NON_CONST_EXPR`。 | **方案 3A** |
| **裁定 4** | **`pub @spin fn` 的 `.jni` 蓝图配对规则** | §3.8 | - **方案 4A（推荐：`.jni` 写无体签名 + `.jn` 写函数体）**：导出 `pub @spin fn` / `pkg @spin fn` 时，与普通 `pub fn` 一样在 `.jni` 的 `jenny_decl` 中声明无体签名 `pub @spin fn f(...) -> T`，在配对 `.jn` 中提供函数体（缺函数体报 `E0104`）；`.jni` 中禁止写带函数体的 `@spin fn` 与 `@spin expr` 块。<br>- **方案 4B（`@spin fn` 不进 `.jni`）**：`.jni` 中完全禁止出现 `@spin fn`，跨模块只通过 `pub const` 导出编译期计算结果，同包模块间直接通过 `.jn` 共享 `pkg @spin fn`。 | **方案 4A** |
| **裁定 5** | **`.spun/` 隐藏目录落盘机制去留**<br>（接续 `P-07` §5 项 3） | §3.6 | - **方案 5A（推荐：移除默认 `.spun/` 落盘）**：`@spin dsl` 已退役，`@spin if / expr / fn` 在内存 AST 中完成折叠并保留原始源码 `SourceSpan`，不再在默认编译时写入 `.spun/` 目录（仅保留可选调试参数如 `--dump-spun`）。<br>- **方案 5B（保留 `.spun/` 默认写盘）**：每次编译含 `@spin` 的模块时仍在磁盘生成 `.spun/<module>.jn`。 | **方案 5A** |
