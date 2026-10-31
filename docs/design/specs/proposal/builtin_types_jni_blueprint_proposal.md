# 语言内建基础类型（`builtin`）文学化蓝图真值源与 `builtin` / `std` 分层设计提案（P-14）

> **状态**：**待评审（v1，2026-10-31）**
> **优先级**：**P0（语言内建底座与单一真值源闭环）**
> **建议实施阶段**：**阶段 1 末（`S1.4b` 收尾 / `S1.5` 前置）落地阶段 1 内建类型（`marker`、`scalars`、`string`、`vec`、`slots`）；阶段 2（M5）随 `S2.2`–`S2.3` 扩展存储域内建类型（`domains`）**
> **关联规范卷**：[`../surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md)（主改卷）、[`../core/01_types.md`](../core/01_types.md) §1–§8、[`../core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §3.3、[`../surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) §4.1、[`../next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) 附录 A、[`../next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.4

---

## 1. 背景与痛点剖析

在完成 `S1.4b-3`（重建阶段 1 最小标准库 `library/std/` 与落地 `E0339_UNKNOWN_MEMBER_OR_METHOD`）后，检视语言内建基础类型（`String`、`str`、`literal`、`Vec<T>`、`SlotBuf<T>`、切片 `[]T`、标量类型、四大标记 `trait` 等）的定义方式，暴露出三项结构性问题：

1. **内建基础类型只有编译器硬编码与规范 Markdown 表格，缺失显式 `.jni` 蓝图定义（违背单一真值源铁律 `R-E`）**：
   * 目前 `Vec<T>`、`SlotBuf<T>` / `SlotPut<T>`、`String` / `str` / `literal`、`[]T` 及标量的全部方法签名直接手写在编译器 [`compiler/src/sema/builtins.ts`](../../../../compiler/src/sema/builtins.ts) 中，同时在 [`surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md) 中以 Markdown 表格复述；
   * 仓库中不存在任何对应的 `.jni` 蓝图文件——既违背了 Jenny“以 `.jni` 文学化蓝图作为一等公民契约真值源”的核心架构法则（[`哲学与总纲.md`](../../哲学与总纲.md)），也使得编译器签名表与规范文档之间缺乏类似 `grammar-check` / `diag-check` / `attr-check` 的自动化对齐校验。
2. **`builtin`（语言内建底座）与 `std`（标准库包）概念混淆、跨卷路径自相矛盾**：
   * 现行 [`core/01 §8`](../core/01_types.md) 与 [`surface/03 §3/§5`](../surface/03_stdlib_surface.md) 将内建类型写为 `std.core.option`、`std.core.result`、`std.core.slots`，而 [`surface/02 §4.1`](../surface/02_modules_and_blueprint.md) 又写为 `std.option`、`std.result`、`std.vec`、`std.string`；
   * **核心矛盾**：`String`、`Vec<T>`、`SlotBuf<T>`、`TrivialCopy`、`Send`、`Sync` 等语言内建类型**不属于任何包**——它们在任何 `.jn` / `.jni` 源文件（包括无 `Tapestry.toml` 的单文件模式）中天然处于全局作用域，**无需 `import`、不绑定 `Tapestry.toml` 的 `[dependencies]`、也不经过包级能力门禁**；把它们塞进 `std` 包命名空间会导致“为什么用 `Vec` 不必 `import std.vec`、为什么单文件无清单模式也能用 `String`”的规则特例。
3. **原语类型与切片类型的 `impl` 文法缺口**：
   * 在现行 [`next/00` 附录 A](../next/00_syntax_and_control_flow.md) 中，`ImplDecl ::= 'impl' TypeParams? TypePath ('for' TypeExpr)? ...` 的目标被限制为 `TypePath`（仅接受普通标识符 `Ident` 路径）；
   * 这导致名义内建类型（`impl<T> Vec<T>`、`impl String`、`impl<T> SlotBuf<T>`）可以直接写进 `.jni` 的 `jenny_decl` 代码块，但**关键字原语类型与切片类型**（如 `str`、`literal`、`[]T`、`i64`）无法在 `jenny_decl` 中写出 `impl str { ... }` 或 `impl<T> []T { ... }`，而且用户代码也无法为 `str`、`i64`、`[]T` 实现自定义 Trait（如 `impl MyTrait for i64` 虽在 `for TypeExpr` 位合法，但固有方法块无法在 `.jni` 中统一声明）。

---

## 2. A/B/C 三角取舍评估（[`AGENTS.md`](../../../../AGENTS.md) §3.3 第 1 条）

| 维度 | 取舍与影响分析 |
| :--- | :--- |
| **A（AI 与开发者心智负担）** | **显著降低**：明确“**`builtin` 全局免导入、`std` 显式 `import std.<mod>`**”的一刀切心智模型，消除 `std.core.*` 幽灵模块路径；LLM 与开发者可直接阅读 `compiler/builtin/*.jni` 获取全部内建类型的精确签名與 `requires`/`ensures` 契约。 |
| **B（静态形式化安全与单一真值源）** | **严格增强**：将内建类型继文法（`next/00`）、诊断码（`next/08`）、属性（`next/09`）之后纳入**第四个单一真值源（`compiler/builtin/*.jni`）**，通过 `jenny builtin-sync` / `jenny builtin-check` 自动校验编译器 `builtins.ts` 的方法签名、形参模态（只读 / `mut` / `own`）与返回视图溯源规则。 |
| **C（运行期零成本与编译性能）** | **零额外开销**：仅规范编译期声明真值源与包边界划分，不改变任何内建类型的物理内存布局（如 `String` 16B 两态、`Vec` 24B）与后端代码生成。 |

---

## 3. 核心架构设计

### 3.1 法则一：`builtin`（语言内建底座）与 `std`（标准库包）正交二元分层

将 Jenny 的基础能力严格划分为职责正交的两层：

| 维度 | 第 0 层：语言内建层（`builtin`） | 第 1 层：标准库包（`std`） |
| :--- | :--- | :--- |
| **物理落盘位置** | **`compiler/builtin/*.jni`**（编译器内建蓝图目录） | **`library/std/`**（含 `library/std/Tapestry.toml`） |
| **包与模块归属** | **不属于任何包**（无 `Tapestry.toml`，顶部写 `// builtin` 或无包前缀声明） | 独立包 `std`，子模块为 `std.io`、`std.fs`、`std.net`、`std.env`、`std.process`、`std.math` 等 |
| **导入与可见性规则** | **全局预导入（Built-in Prelude）**：在所有 `.jn` / `.jni` 文件（含无清单单文件模式）中天然全局可见，**严禁也无需 `import`**；用户代码不得定义与 `builtin` 同名的顶层类型/特征（报 `E0316` / `E0317`） | **必须显式导入**：使用前必须写 `import std.<submod>`，未导入不可见 |
| **效果门禁（`E0204`）** | 纯内存/数值计算或由存储域专属规则（`AllocGC` / `AllocHandle`）管控，不经 `[dependencies]` 跨包边门禁 | 宿主能力子模块（`io`/`fs`/`net`/`env`/`process`）受 `[package] allow_effects` 与 `[dependencies].std.allow_effects` 双重门禁约束 |
| **覆盖范围** | 标量、`String`/`str`/`literal`、`[N]T`/`[]T`、`Vec<T>`、`SlotBuf<T>`/`SlotPut<T>`、`T?`/`T ! E`、四大标记 `trait`（`TrivialCopy`/`SharedValue`/`Send`/`Sync`）、基础内建 `error`（`AnyError`/`StrError`/`BoundsError`/`CastError`）、阶段 2 存储域句柄（`BumpArena<'a>`/`ArenaError`/`HandleError`） | 阶段 1：`io`、`fs`、`net`、`env`、`process`、`math`；<br>阶段 2/3/4 扩展：`mem`、`collections`（`HashMap`/`VecDeque`）、`fiber`、`sync`、`thread`、`time`、`simd` |

> **规范清理**：废止 [`core/01 §6–§8`](../core/01_types.md)、[`surface/02 §4.1`](../surface/02_modules_and_blueprint.md)、[`surface/03 §3/§5`](../surface/03_stdlib_surface.md) 中把内建类型挂在 `std.core.option` / `std.core.result` / `std.core.slots` / `std.vec` / `std.string` 下的历史残留写法，统一表述为**语言内建底座（`compiler/builtin/`）**。

---

### 3.2 法则二：`compiler/builtin/` 目录结构与全量内建类型蓝图清单

在 `compiler/builtin/` 下按职责建立 **5 个现行 `.jni` 蓝图文件**（阶段 2 随存储域放开新增第 6 个 `domains.jni`）：

| 蓝图文件 | 阶段 | 声明的内建类型、特征、枚举与错误 | 声明的内建关联函数与方法表面 |
| :--- | :---: | :--- | :--- |
| **`compiler/builtin/marker.jni`** | 阶段 1<br>*(现行)* | • 标记特征：`pub trait TrivialCopy {}`、`pub trait SharedValue {}`、`pub trait Send {}`、`pub trait Sync {}`<br>• 基础错误：`pub error AnyError {}`、`pub error BoundsError { OutOfBounds }`、`pub error CastError { OutOfRange }` | • 错误合成方法契约说明：`message(self) -> String`、`declared_message(self) -> literal`、`format(self) -> String`、`error_code(self) -> u32` |
| **`compiler/builtin/scalars.jni`** | 阶段 1<br>*(现行)* | • 标量类型：`i8`, `i16`, `i32`, `i64`, `isize`, `usize`, `u8`, `u16`, `u32`, `u64`, `f32`, `f64`, `bool`, `char`<br>• 切片视图：`[]T` | • 标量通用：`to_string(self) -> String`<br>• 切片 `[]T`：`len(self) -> i64`、`is_empty(self) -> bool`、`slice(self, start: i64, len: i64) -> []T`、`get(self, i: i64) -> T`、`get_opt(self, i: i64) -> T?`、`to_string(self) -> String` |
| **`compiler/builtin/string.jni`** | 阶段 1<br>*(现行)* | • 字符串三层：`String`、`str`、`literal`<br>• 错误类型：`pub error StrError { InvalidUtf8Boundary, OutOfBounds, DynamicLiteralPoolDisabled }` | • `String`：`from_str(s: str) -> String`、`as_str(self) -> str`、`slice(self, start: i64, len: i64) -> str`、`sub_string(self, start: i64, len: i64) -> String`、`push_str(mut self, s: str)`、`clear(mut self)`、`len(self) -> i64`、`is_empty(self) -> bool`、`hash(self) -> u64`、`get_literal(self) -> literal?`、`create_literal(self) -> literal`、`to_string(self) -> String`、`eq(self, other: String) -> bool`<br>• `str`：`len`、`is_empty`、`hash`、`slice`、`get_literal`、`create_literal`、`to_string`、`eq`、`as_str`<br>• `literal`：`len`、`is_empty`、`hash`、`to_string` |
| **`compiler/builtin/vec.jni`** | 阶段 1<br>*(现行)* | • 动态数组：`pub struct Vec<T>` | • 关联函数：`new() -> Vec<T>`、`with_capacity(cap: i64) -> Vec<T>`<br>• 实例方法：`push(mut self, own item: T)`、`pop(mut self) -> T?`、`len(self) -> i64`、`cap(self) -> i64`、`is_empty(self) -> bool`、`clear(mut self)`、`reserve(mut self, additional: i64)`、`truncate(mut self, len: i64)`、`insert(mut self, index: i64, own item: T)`、`remove(mut self, index: i64) -> T`、`get(self, i: i64) -> T`、`get_opt(self, i: i64) -> T?`、`as_slice(self) -> []T`、`to_string(self) -> String` |
| **`compiler/builtin/slots.jni`** | 阶段 1<br>*(现行)* | • 槽位结果：`pub enum SlotPut<T> { Placed(i64), Full(T) }`<br>• 槽位容器：`pub struct SlotBuf<T>` | • 关联函数：`new(cap: i64) -> SlotBuf<T>`<br>• 实例方法：`put(mut self, own x: T) -> SlotPut<T>`、`take(mut self, idx: i64) -> T?`、`is_occupied(self, idx: i64) -> bool`、`len(self) -> i64`、`cap(self) -> i64` |
| **`compiler/builtin/domains.jni`** | 阶段 2<br>*(M5 启用)* | • Arena 分配器：`pub struct BumpArena<'a>`<br>• 存储域错误：`pub error ArenaError { Invalid, Borrowed }`、`pub error HandleError { Invalid, Borrowed }` | • `BumpArena`：`new() -> BumpArena<'a>`、`with_capacity(bytes: usize) -> BumpArena<'a>`、`alloc_str(self, s: str) -> arena('a) str`、`allocated_bytes(self) -> usize` |

---

### 3.3 法则三：原语类型与切片类型在 `.jni` 中的 `impl` 语法支持

为了使 `compiler/builtin/scalars.jni` 与 `compiler/builtin/string.jni` 中的 `impl str { ... }`、`impl literal { ... }`、`impl<T> []T { ... }`、`impl i64 { ... }` 能够直接写在 `jenny_decl` 代码围栏内并被编译器标准解析器（`rd_parser.ts`）无特例解析，提供两个候选方案：

#### 方案 A（推荐）：在 `next/00` 附录 A 中将 `ImplDecl` 的目标扩充为允许内建原语与切片类型
1. **EBNF 产生式微调（[`next/00` 附录 A.2](../next/00_syntax_and_control_flow.md)）**：
   将原产生式：
   ```ebnf
   ImplDecl ::= 'impl' TypeParams? TypePath ( 'for' TypeExpr )? '{' ImplMember* '}'
   ```
   扩充为允许原语类型（`PrimitiveType`）与切片类型（`SliceType`）作为固有 `impl` 目标：
   ```ebnf
   ImplDecl   ::= 'impl' TypeParams? ImplTarget ( 'for' TypeExpr )? '{' ImplMember* '}'
   ImplTarget ::= TypePath | PrimitiveType | SliceType
   ```
2. **包级孤儿规则（[`next/01 §1.4`](../next/01_traits_and_generics.md)）防越权护栏**：
   - **固有实现（`impl Target { ... }`，无 `for`）**：内建原语类型（标量、`str`、`literal`）与切片类型（`[]T`）的固有 `impl` **仅允许出现在 `compiler/builtin/*.jni` 内建蓝图中**；任何用户包对内建原语或切片编写固有 `impl`（如用户在业务包里写 `impl i64 { fn my_fn(self) {} }`）一律按孤儿规则报 **`E0513_ORPHAN_IMPL`**；
   - **特征实现（`impl MyTrait for i64` / `impl<T> MyTrait for []T`）**：因为 `for TypeExpr` 本就支持任意 `TypeExpr`，只要 `MyTrait` 属于当前用户包，用户包即可合法地为标量或切片实现自定义 Trait。
3. **方法体省略语义**：
   - 在 `.jni` 的 `jenny_decl` 围栏中，`impl` 块内的方法本就只写无函数体签名（`pub fn len(self) -> i64`），现行解析器对 `.jni` 早已原生支持无体方法签名，无需额外语法规则。

#### 方案 B（备选，不改 EBNF）：仅 `Vec<T>`、`String`、`SlotBuf<T>` 进 `jenny_decl`，`str`/`literal`/`[]T`/标量用 `jenny fragment`
- 保持 `ImplDecl` 只接受 `TypePath` 不变；`str`、`literal`、`[]T`、标量方法因关键字限制不进 `jenny_decl`；
- **缺点**：`compiler/builtin/scalars.jni` 和 `string.jni` 中的 `str` / `[]T` 无法被 `jenny builtin-check` 自动解析核对，仍有一半内建方法留在机器校验之外。

**结论：推荐采纳方案 A**，仅需 1 条产生式微调即可实现 100% 内建类型的 `.jni` 结构化解析与孤儿规则闭环。

---

### 3.4 法则四：单一真值源校验工具（`jenny builtin-sync` / `jenny builtin-check`）

与现行三大真值源工具（`grammar-check`、`diag-check`、`attr-check`）完全对齐：

1. **蓝图声明示例（以 `compiler/builtin/vec.jni` 与 `compiler/builtin/string.jni` 为例）**：
   ````markdown
   # Built-in Type Blueprint: `Vec<T>`

   ```jenny_decl
   pub struct Vec<T> {
     len: i64
     cap: i64
   }

   impl<T> Vec<T> {
     pub fn new() -> Vec<T>
     pub fn with_capacity(cap: i64) -> Vec<T>
     pub fn push(mut self, own item: T)
     pub fn pop(mut self) -> T?
     pub fn len(self) -> i64
     pub fn cap(self) -> i64
     pub fn is_empty(self) -> bool
     pub fn clear(mut self)
     pub fn reserve(mut self, additional: i64)
     pub fn truncate(mut self, len: i64)
     pub fn insert(mut self, index: i64, own item: T)
     pub fn remove(mut self, index: i64) -> T
     pub fn get(self, i: i64) -> T
     pub fn get_opt(self, i: i64) -> T?
     pub fn as_slice(self) -> []T
     pub fn to_string(self) -> String
   }
   ```
   ````
2. **`builtin-check` 自动化门禁（纳入 `regress.ts`）**：
   - 解析 `compiler/builtin/*.jni` 中全部 `jenny_decl` 围栏（必须 0 词法/语法错误）；
   - 提取所有 `impl` 块的关联函数（无 `self`）与实例方法（`self` / `mut self` / `own self`），逐项比对 [`compiler/src/sema/builtins.ts`](../../../../compiler/src/sema/builtins.ts) 中的 `BUILTIN_FUNCS` 与 `BUILTIN_METHODS`：
     - 方法/关联函数集合必须双向全等（不多、不少）；
     - 类型参数列表、每个形参的模态（只读 / `mut` / `own`）与类型、返回类型必须严格一致；
     - 返回视图类型（`str` 或 `[]T`）的方法，其 `retView` 溯源规则（`selfPlace`：从拥有容器派生视图；`selfIn`：从只读视图继续切片）按接收者是否为视图类型自动推导并核对一致。

---

## 4. 受影响的规范卷与编译器触点清单

| 触点类别 | 文件路径 | 修改内容 |
| :--- | :--- | :--- |
| **L1 规范（主改卷）** | [`docs/design/specs/surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md) | 1. 卷名与导言明确区分“**语言内建类型表面（`compiler/builtin/*.jni`）**”与“**标准库包（`library/std/`）**”；<br>2. 删除 `std.core.slots`、`std.core.option`、`std.core.result` 旧模块路径表述，改为语言内建层（`compiler/builtin/`）；<br>3. §6 明确 `compiler/builtin/*.jni` 为内建类型与方法签名的单一真值源，由 `jenny builtin-check` 校验。 |
| **L0 规范** | [`docs/design/specs/core/01_types.md`](../core/01_types.md) §6–§8<br>[`docs/design/specs/core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §3.3 | 将 §6–§8 中的“`std.core.option` / `std.core.result` / `std.core.tuple` / `std.core.range` / `std.core.cmp`”及 `core/02 §3.3` 中的“`std.core` 白盒底座”统一修正为“**语言内建白盒底座（`compiler/builtin/`）**”。 |
| **L1 规范** | [`docs/design/specs/surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md) §4.1 | 明确无清单单文件模式与所有 Jenny 源文件天然享有 `compiler/builtin/` 全局内建类型（无需 `import`），而 `std.*` 仅指 `library/std/` 下的标准库模块（如 `std.io`、`std.math` 等）。 |
| **文法与 Trait 规范** | [`docs/design/specs/next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) 附录 A<br>[`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §1.4 | 1. `next/00` 附录 A：`ImplDecl` 目标扩充为 `ImplTarget ::= TypePath \| PrimitiveType \| SliceType`，运行 `grammar-sync`；<br>2. `next/01 §1.4`：明确内建原语与切片类型的固有 `impl` 仅限 `compiler/builtin/*.jni`，用户包编写固有 `impl` 报 `E0513_ORPHAN_IMPL`。 |
| **内建蓝图真值源** | `compiler/builtin/{marker,scalars,string,vec,slots}.jni` | 新建 5 个内建 `.jni` 蓝图文件，完整覆盖阶段 1 全部内建类型、特征、错误与方法签名。 |
| **编译器与回测** | `compiler/src/frontend/rd_parser.ts`<br>`compiler/src/module/package.ts`<br>`compiler/src/sema/builtin_sync.ts`<br>`compiler/src/jenny.ts`<br>`compiler/tools/regress.ts` | 1. `rd_parser.ts` 支持 `ImplTarget` 解析原语与切片类型；`package.ts` `checkOrphanImpls` 拦截非 `builtin` 的原语固有 `impl`（`E0513`）；<br>2. 新增 `builtin-check` 子命令与单测，校验 `compiler/builtin/*.jni` 与 `builtins.ts` 100% 一致，并接入 `regress.ts`。 |
