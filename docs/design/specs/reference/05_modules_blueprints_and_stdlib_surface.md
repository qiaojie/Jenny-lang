# 第 05 章：模块、蓝图契约、包管理与内建 / 标准库表面（Modules, Blueprints, Packages & Stdlib Surface）

> **短代号**：`R05` ｜ **所属篇**：第一篇 · 语言基础与模块表面 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：双文件 `.jni` / `.jn` 模块配对、三级可见性与结构体字段可见性（`FV-1`–`FV-6`）、`.jni` 双区结构与契约验证、`Tapestry.toml` 包管理与能力边界、`.` 唯一路径与名字解析、零信任盲测隔离、`new` / `drop` 语义入口、内建核心语义表面以及最小标准库模块与 `std.mem` 受控白盒原语的权威正文；内建类型与方法签名清单以 [`R17`](./17_builtins_registry.md) 为单一真值源。
> **引用纪律**：本章为模块、包与标准库表面的权威正文；声明与控制流见 [`R01`](./01_declarations_expressions_and_control_flow.md)，类型底座见 [`R02`](./02_type_system.md)，Trait 与孤儿规则见 [`R03`](./03_traits_and_generics.md)，错误与效果体系见 [`R04`](./04_errors_and_effects.md)，所有权与视图见 [`R08`](./08_ownership_and_borrowing.md)–[`R09`](./09_views_and_origin.md)，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 双文件配对与三级可见性

每个模块由同目录同名（全小写 `snake_case`）的 `<mod>.jni`（蓝图）与 `<mod>.jn`（实现）配对组成：

| 修饰符 | 可见性 | `.jni`（`jenny_decl`） | `.jn` |
| :--- | :--- | :--- | :--- |
| 无（`fn` / `struct` / `enum` / `error` / `trait` / `type` / `const` / `static`） | 模块内私有 | **严禁出现**（报 `E0118_PRIVATE_ITEM_IN_BLUEPRINT`；`@builtin` 内建蓝图项豁免；`struct` 内部私有字段可写在 `.jni` 布局中，见 §1.1） | 直接定义实现（内部符号） |
| `pkg` | 包内跨模块 | **必须声明完整签名与契约**（包内共享蓝图） | 实现函数体；`.jn` 出现未在 `.jni` 声明的 `pkg` 项（含无配对 `.jni` 的包内 `.jn`）报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT` |
| `pub` | 公开导出 | **必须声明完整签名与契约** | 实现函数体；`.jn` 出现未在 `.jni` 声明的 `pub` 项或 `pub import`（含无配对 `.jni` 的包内 `.jn`）报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT` |

- **签名与声明一致（`E0114_BLUEPRINT_SIGNATURE_MISMATCH`）**：`.jn` 的实现与同键 `.jni` 声明必须逐成分一致，任一成分不同报 `E0114`：
  - **函数与方法签名**：函数名；`const` 修饰符（`.jni` 允许声明无体 `pub const fn` / `pkg const fn` 签名，配对 `.jn` 必须带函数体且两侧 `const` 修饰符必须一致，不一致报 `E0114`；`.jni` 蓝图任意位置禁止编写 `const fn` 函数体或 `const { ... }` 块，违者报 `E0105_JNI_PARSE_ERROR`，见 [`R19 §3`](./19_comptime_and_spin.md)）；`iter` 修饰符（`.jni` 仅声明无体 `pub iter fn` / `pkg iter fn` 签名，配对 `.jn` 两侧 `iter` 修饰符必须一致，不一致报 `E0114`，见 [`R01 §6.2`](./01_declarations_expressions_and_control_flow.md)）；`async` 修饰符（两侧 `async` 修饰符必须一致，不一致报 `E0114`）；类型形参、常量形参与 `...T` 类型参数包形参（个数、顺序、约束与**逐位名字**均须严格一致，改名即报 `E0114`；泛型约束位中的约束别名按展开后的规范约束集合比较，忽略顺序并按内建超 trait 闭包，一侧写别名一侧写展开形算一致）；接收者模态（`self` / `mut self` / `own self`）；形参个数与顺序，以及每个形参的**名字**、模态（默认只读 / `mut` / `own`）、类型；可变参数 `...args: T` 的有无、**名字**与类型（改名或类型不符报 `E0114`）；返回类型；错误域 `! E`。值形参与模板形参名均须严格一致，以便 `.jni` 契约直接按名共享作用域织入 `.jn` 函数体。类型按**展开别名后解析到的声明身份**比较（同名别名一致，跨模块同名异源类型不一致；全部复合类型序列化加括号消歧）；模态必须完全相同；`impl` 方法中的 `Self` 与 `Self.Name` 关联类型投影按本 `impl` 的目标类型与关联类型绑定展开后比较；trait `impl` 中省略 `pub` / `pkg` 的方法与 `.jni` 固有 `impl` 中省略 `pub` / `pkg` 的 `fn drop` 同样参与签名一致性比较；
  - **函数霍尔契约（`requires` / `ensures`）**：已在 `.jni` 声明的公开/包内函数（含自由函数、固有 `impl` 方法与 trait `impl` 方法），其 `requires` / `ensures` 契约**仅允许写在 `.jni`**；配对 `.jn` 中重复书写或单方面新增 `requires` / `ensures` 一律报 `E0114`（仅存于 `.jn` 的私有函数与 trait 继承契约规则不变）；
  - **属性与实现侧子句**（类别以 [`R16 §2`](./16_attributes_registry.md) 为准）：**声明属性**（如 `@operator`、`@non_suspendable`、`@tls`、`@verify`、`@unsafe_api`）在 `.jn` 可省略以沿用 `.jni`，两侧都写须一致（`@verify` 与 `@verify()` 归一化为 `@verify("contracts")` 后比较档位），`.jni` 未写而 `.jn` 同键声明新增报 `E0114`（仅存于 `.jn` 的私有函数/结构体允许直接标 `@verify`）；**实现属性**（如 `@safe`、`@trusted`）只写在 `.jn` 上、不参与配对比较、合并时保留，写在 `.jni` 蓝图上报 `E0112_UNKNOWN_ATTRIBUTE`；函数实现侧的 `mask [...]` 效果消解子句与 `decreases` 停机测度子句均归属 `.jn` 实现侧、不参与 `E0114` 配对比较——写于 `.jni` 蓝图一律在解析期报 `E0105_JNI_PARSE_ERROR`（其中 `.jni` 函数头写 `mask [Unsafe]` 先由 `.jni` 禁令报 `E0105`，不与 `E0611` 双报；`decreases` 亦禁写于无体 `trait` 方法或 `const fn`）；
  - **可见性**：`.jn` 可省略以沿用 `.jni`；两侧都写须一致，否则报 `E0114`；
  - **无体声明禁重述（`struct` / `enum` / `error` / `trait` / `type` / `const` / `static`）**：配对模块中 `.jn` 严禁重述 `.jni` 已声明的 `struct` / `enum` / `error` / `trait` / `type`、顶层 `const` / `static` 或 `impl` 关联常量，无论内容是否一致，违者一律在 `.jn` 重述处报 `E0317_DUPLICATE_NAME`（**本条明确取代既有 `D196` / `D197` / `D211` 允许 `.jn` 一致重述类型体、`trait` 与类型别名的裁定**）；字段可见性、字段默认值与 `invariant` 均唯一定义于 `.jni`（仅存于 `.jn` 的私有类型不受限）；
  - **`impl` 关联类型绑定（Q5=5A）**：配对 `impl` 实体中已在 `.jni` 声明的 `type Name = Type` 绑定，`.jn` 无需重述（前端权威合并自动沿用 `.jni` 绑定，不再由 trait 检查报 `E0511`）；`.jn` 重述 `.jni` 已声明的关联类型绑定，无论绑定类型是否一致，一律在 `.jn` 重述处报 `E0317_DUPLICATE_NAME`；`.jni` 未声明的绑定在 trait `impl` 中仍由 `E0511` 报告，固有 `impl` 中的单侧关联类型随私有成员从 `.jn` 合入（不新增 `E0115`）；
  - **未在蓝图声明的导出项、Q8 析构/对外 Trait `impl`、缺失实现与包模式无 `.jni` 禁令（`E0115` / `E0104` / `E0501`）**：
    - 配对模块中 `.jn` 声明未在 `.jni` 出现的 `pub` / `pkg` 项（顶层 `fn` / `struct` / `enum` / `error` / `trait` / `type` / `const` / `static`，`impl` 内 `pub`/`pkg` 方法与关联常量）或未在 `.jni` 声明的 `pub import` 重导出（**按解析后的目标模块身份与成员名集合比对**，兼容同包省略包名前缀写法；整模块重导出不放行成员重导出），一律报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`；私有项留在 `.jn` 不报；
    - **Q8 对外析构钩子、对外 `impl Trait` 与对外 `@operator("==")` 须在 `.jni` 声明**：配对模块中，对 `.jni` 声明的对外可见类型（`pub`/`pkg` `struct`/`enum`/`error`，经类型别名展开）的固有 `fn drop(own self)` 析构钩子（无论是否标 `pub`/`pkg`）、对对外可见名义类型（经类型别名展开、目标自身不含 `.jn` 模块私有类型实参）提供 2 参 `@operator("==")` 的 `impl`（含固有 `impl`、`impl Eq` 及由任意公开 / 导入 / `.jn` 私有 Trait 提供 2 参 `@operator("==")` 的 `impl`，无论是否标 `pub`/`pkg`，亦无论 Trait 泛型实参是否含 `.jn` 模块私有类型），以及实现对外可见 Trait（含语言内建 Trait、跨模块导入 Trait 与 `.jni` `pub`/`pkg` Trait，不含无 2 参 `@operator("==")` 的 `.jn` 模块私有 Trait）且目标类型与 Trait 实参均不含 `.jn` 模块私有类型的 `impl Trait for T`（目标类型覆盖 `.jni` 对外可见类型及内建/外部类型），均须在 `.jni` 声明，仅写在 `.jn` 一律报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`（私有辅助固有方法、私有类型或目标类型自身含 `.jn` 私有类型实参的 `fn drop` / `@operator("==")` / `impl Trait`，以及不含 2 参 `@operator("==")` 的 `.jn` 私有 Trait `impl` 或仅 Trait 实参含 `.jn` 私有类型且不提供 2 参 `@operator("==")` 的 `impl Trait` 仍留在 `.jn`）；
    - **缺失实现检查（`E0104`）**：配对模块中 `.jni` 声明的 `pub fn` / `pkg fn`、固有 `impl` 中无修饰符的 `fn drop`，以及 `impl Trait for T` 中显式声明的方法（空块盖章与由 `trait` 默认方法体提供的不报），若在配对 `.jn` 中缺失函数体，一律报 `E0104_MISSING_FUNCTION_IMPLEMENTATION`；
    - **包模式（存在 `Tapestry.toml`）下无配对 `.jni` 的 `.jn` 文件**：禁止声明任何顶层或 `impl` 内的 `pub` / `pkg` 项及 `pub import`（违者报 `E0115_PUB_ITEM_NOT_IN_BLUEPRINT`），且不可被同包或跨包其他模块 `import`（违者报 `E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`）；包内无 `.jni` 的入口脚本应写私有 `fn main()`（私有结构体内的字段可见性标注不受限）；**无清单单文件模式**（无 `Tapestry.toml`）豁免本条，允许直接写 `pub`；
- **契约唯一定义于 `.jni`**：公开/包内函数的 `requires` / `ensures` 不得在配对 `.jn` 中重写（违者 `E0114`），`struct` 的 `invariant` 随 `struct` 禁重述（违者 `E0317`），编译器统一以 `.jni` 契约自动织入 `.jn` 函数入口与出口；
- **`impl` 按完整目标模式配对与形参严格同名**：`.jn` 的 `impl` 块与 `.jni` 声明按完整目标模式（trait 维度 + 泛型实参；配对键计算仍按位置归一以确保精确落点）配对，`impl W<i32>` 与 `impl W<u8>`、固有 `impl` 与 trait `impl` 互不为配对（匹配与不相交规则见 [`R03 §1.5`](./03_traits_and_generics.md)）；配对后 `impl` 块自身的类型形参、常量形参及包形参须逐位严格同名且约束一致，改名报 `E0114`；
- **杜绝“为测试而 `pub`”**：私有辅助函数留在 `.jn`；测试写在同模块的 `.jni` `jenny_test` 区（§2.1），天然与 `.jn` 属于同一模块。

### 1.1 结构体字段可见性（`FV-1`–`FV-6`）

`struct` 字段沿用 §1 的三级可见性，**默认模块内私有**：

- **可见性判定（`FV-1`、`FV-2`、`FV-4`）**：设字段 `f` 声明在结构体 `S` 所属模块 $M_d$（包身份 $\text{pkg\_id}(M_d)$），使用点位于模块 $M_u$（包身份 $\text{pkg\_id}(M_u)$；同模块的 `.jni` 蓝图与 `jenny_test` 区均属于 $M_d$）：
  - `pub`：全包可见（同时仍受 `S` 本身的可见性交集约束）；
  - `pkg`：仅同包可见（$M_d = M_u$ 或 $\text{pkg\_id}(M_d) = \text{pkg\_id}(M_u)$ 且非空；无清单单文件模式下无包容器，跨文件不视为同包）；
  - 无修饰符：仅声明模块 $M_d$ 内部可见（$M_d = M_u$）。
- **七类受控站点与诊断分工（`FV-3`、`FV-5`、`FV-12`）**：字段检查一律**先判存在（`E0339` / `E0319`），再判可见（`E0519_FIELD_NOT_VISIBLE`）**，覆盖全部七类位置：
  1. **读字段**：`s.f`、`s?.f`，以及经 `heap` / `borrow` / `@safe` `arena` / `get()?` 透明解引用后的字段读；
  2. **写字段与可变 / 所有权消费**：`s.f = v`、`s.f += v`（含 `(*h).f = v`、`g.f = v`、`h.get_mut()?.f = v`、`@safe` `arena(mut)` 写）、`mut s.f`、`own s.f`、`drop s.f`，以及私有唯一所有者字段的覆写或 `.take()`；
  3. **记录字面量与 `new` 构造（`FV-5(b)`）**：`S { … }`、`new heap S { … }`、`new stack` 操作数中的结构体构造。显式指名不可见字段一律报 `E0519`（无论是否有默认值）；省略不可见字段且**无默认值**报 `E0519`（取代 `E0314`）；省略不可见字段且**有默认值**合法；字段名恰好为 `fill` 时按普通字段名受控；
  4. **模式解构**：`match`、`val` 解构、`if ... is`、`guard ... is` 中的结构体记录模式。显式指名不可见字段（含 `f: _`）报 `E0519`；省略不可见字段合法且不破坏穷尽性与不可反驳性；
  5. **函数类型字段调用**：`r.cb(args)` 与 `(r.cb)(args)` 均检查 `cb` 的字段可见性；
  6. **类型集约束字段投影（`FV-6`）**：`<T: S1 | S2>`（含经类型集别名展开）上的字段访问要求**每一个候选 `Si`** 上的该字段均对使用点可见，任一候选不可见即报 `E0519`（[`R03 §3.3`](./03_traits_and_generics.md)）；
  7. **委托子句（`delegate`）**：`delegate Trait to self.f`（`E0109` 门禁）检查字段 `f` 的存在性（`E0339`）与可见性（`E0519`）。
- **无隐式放宽（`FV-6`、`FV-7`、`FV-9`）**：类型别名与泛型实例化不改变定义模块；跨模块 `impl` 块（含同包其他模块对 `S` 的 `impl`）**不获得**访问 `S` 私有字段的特权（同包跨模块需共享字段时使用 `pkg`）；`pub import` 重导出保留源声明模块身份；私有字段仍与 `impl` 方法共享结构体成员命名空间（同名报 `E0317`）；
- **`.jni` 蓝图表示**：`pub` / `pkg` 结构体的私有字段正常写在 `.jni` 的 `struct` 声明中（无修饰符，不受 `E0118` 限制），以便下游直接确定内存布局、所有权与自动标记特征及 `invariant`；
- **枚举 / 错误变体载荷（`FV-10`）**：`enum` 与 `error` 记录变体字段随变体本身公开，不设可见性修饰符（文法走 `VariantField`，写 `pub` / `pkg` 报 `E0105`）；
- **内建不透明类型与运行期边界（`FV-9`、`FV-11`）**：内建不透明结构体（如 `Vec`、`String`、`SlotBuf`、`InlineBuf` 等）的内部布局字段继续报 `E0339`（`Range` / `RangeInclusive` 的 `pub start` / `pub end` 正常公开）；字段可见性纯属编译期静态规则，不改变已通过检查程序的运行期语义。

---

## 2. `.jni` 双区结构与两阶段契约验证

### 2.1 `.jni` 双区结构：`jenny_decl` 与 `jenny_test`

`.jni` 顶层是原生 Markdown（严禁 `///` 文档注释），形式化内容分两个职责正交的围栏区：

| 围栏 | 内容 | 工具链行为 |
| :--- | :--- | :--- |
| ```` ```jenny_decl ```` | `module` / `import` / `pub import`、`pub error` / `enum` / `struct` / `trait` / `impl`、`pub fn` 签名与契约。**严禁函数体与测试语句** | `jni_abi_hash`（SHA-256）仅对本区计算；上下文打包默认仅提取本区 |
| ```` ```jenny_test ```` | 单行断言 `<expr> => <expected>` / `<expr> => err(E.Variant)`；多行 `test "<描述>" { ... }`——块体按 `-> void!` 函数体处理，`?` 传播出的错误即该测试失败（不提供后缀 `!` 解包） | 仅测试模式编译执行；不导出符号、不进生产二进制 |

- **`<expr> => err(...)` 单行错误断言静态校验**：单行错误断言形态为 `<expr> => err(E)` 或 `<expr> => err(E.Variant)`（`E` 经类型别名展开按声明身份比较）：
  1. 未声明的错误类型名由名字解析报 `E0347_UNDECLARED_NAME`；
  2. 路径超出两级（含多余路径段，如 `err(MyErr.Bad.Extra)`）或指定了该错误类型下不存在的变体名（如 `err(MyErr.Nope)`、`err(ArenaError.Nope)`、`err(AnyError.X)`）报 `E0339_UNKNOWN_MEMBER_OR_METHOD`；
  3. 左侧 `<expr>` 的静态类型不是可失败结果 `T ! E_ret`、操作数解析到的不是错误类型（非 `error` 声明且非 `AnyError`），或目标错误类型不在左侧返回错误域 `E_ret` 允许范围内（`T!` 或含 `AnyError` 的联合放行任意错误类型；单错误与不含 `AnyError` 的联合须按声明身份命中其中之一）报 `E0345_TYPE_MISMATCH`。
- **`assert(c)`**：测试区内建断言，`c` 为 `bool`，为假即本测试失败（与 `?` 传播出的错误同属测试失败，不属 [`R04 §6`](./04_errors_and_effects.md) 故障，不进生产代码）；`jenny_decl` 与 `.jn` 中无此内建名；`assert` 不是保留名，测试区若有用户声明的同名 `assert` 可见则按用户声明解析、内建让位；
- 测试区绑定同样适用 [`R01 §1.1`](./01_declarations_expressions_and_control_flow.md) 规则一（类型本行可见）与规则二（字面量上下文定型与自然型兜底）；
- **`.jni` 蓝图禁止编写 `@spin if`**：为保证模块对外契约跨平台 100% 静态一致，`.jni` 蓝图文件内的任何位置（含 `jenny_decl` 与 `jenny_test` 围栏）一律禁止出现 `@spin if`，违者报 `E0105`（`.jni` 解析错误变体 `E0105_JNI_PARSE_ERROR`，见 [`R19 §2`](./19_comptime_and_spin.md)）；平台实现差异应封装于配对的 `.jn` 实现文件内；
- 签名中不书写效果子句（效果实行全量推导，见 [`R04 §5`](./04_errors_and_effects.md)），副作用能力声明位于 `Tapestry.toml` 的 `allow_effects`（§3.3）。

### 2.2 契约语法（`jenny_decl` 内）与两阶段验证

- **`requires <cond> [else E.Variant]`**：前置条件；返回类型为 `T ! E` 时可写 `else` 自动映射——编译器在函数入口织入 `if !(cond) { raise E.Variant }`；
- **`ensures <cond>`**：正常返回时的后置承诺；内建 `result`（返回值）与 `old(expr)`（入前快照，供 `mut` 方法）。`old(expr)` 的 `expr` 须为 `TrivialCopy` 或 `SharedValue`（快照即复制或 `retain`）；`UniqueMove` 表达式无法快照，需比较时取标量投影（如 `old(self.items.len())`）；
- **`invariant <cond>` / `invariant { <cond1> <cond2> ... }`**：`struct` 内声明（块形式等于各表达式之合取），构造完成时与任何 `pub fn` 调用前后恒成立；
- **出口契约纯只读逻辑观察豁免（`D394`）**：在返回点与 `raise` 出口校验 `ensures` 或 `invariant` 契约表达式时，契约表达式对宿主与形参执行的**纯只读观察**（如返回 `mut []T` 视图的方法在其 `ensures result.len() == self.len()` 中读取 `self.len()`，或局部存在尚存活的 `mut` 视图时于出口检查宿主 `invariant`）豁免活跃独占视图读冲突检查（不触发 `jrt` 参考执行预言机故障 `EXCLUSIVE_VIOLATION`）；该豁免严格限定于纯只读访问，对已失效标签（`!alive`）的观测以及契约体内的任何写入冲突仍按原规则严格拦截。
- **`@verify` / `@trusted` 与函数 `decreases`（形式化验证规约面）**：
  - `@verify`（`声明` 属性，登记见 [`R16 §2`](./16_attributes_registry.md)）附着于 `FnDecl` 或 `StructDecl`，可选档位 `"panic_free"` / `"contracts"`（缺省）/ `"full"`；在配对 `.jni`/`.jn` 中仅 `FnDecl` 按声明属性参与 `E0114` 比较（`StructDecl` 依 §1 禁在配对 `.jn` 重述，违者报 `E0317`），仅存于 `.jn` 的私有函数/结构体允许直接标注；
  - `@trusted("非空理由")`（`实现` 属性，登记见 [`R16 §2`](./16_attributes_registry.md)）附着于 `.jn` 的 `FnDecl` 或 6 类简单语句，用于声明形式化验证 TCB 信任边界，禁写于 `.jni` 与控制流/块尾表达式（违者报 `E0112`），不触发 `W0307`；
  - 函数头 `decreases <expr>, ...` 仅允许写于有函数体的 `.jn` 函数实现（至多一条，不参与 `E0114` 配对），列表每项须定型为整型（否则报 `E0345_TYPE_MISMATCH`）；
  - 函数 `decreases` 与循环 `invariant` / `decreases` 须为纯表达式（禁止赋值、控制流跳转、`drop`、堆/域分配、`mut`/`own` 实参、调用含 `mut`/`own` 形参或非空 `EffectSummary` 的函数或用户重载算符、间接调用未知函数值，亦禁止使用仅限函数 `ensures` 的 `result` / `old(...)`；对经 Trait 约束泛型（`T: Tr`）或 `dyn Tr` 分派调用的只读方法，若 `Tr` 声明包的 `allow_effects` 允许效果集非空，静态无法保证实现无副作用，一律按非纯拒收，无清单单文件模式与内建 Trait 隐式为空集；违者均报 `E0801_IMPURE_SPEC_EXPR`）；在普通 `jenny check` / `run` / `build` 的 `jrt` 与 C99 后端中，`@verify`、`@trusted`、循环 `invariant` / `decreases` 与函数 `decreases` 均完全透明擦除、不改变运行期语义。
- **两阶段验证与内建故障例外**：用户契约在 Debug 构建织入**运行期断言**（违例触发可恢复级故障 `CONTRACT_VIOLATION`，见 [`R04 §6.5`](./04_errors_and_effects.md)）；编译期仅做朴素区间静态求证，证不出不报错；Release 构建可关闭用户运行期断言（性能收益归**目标值（待实测）**）。**内建尺寸 / 下标前置条件例外**：语言内建 `.jni` 蓝图上的尺寸 / 下标 `requires` 保留作前置条件说明与静态证明依据，但其运行期违例按 [`R04 §6.5`](./04_errors_and_effects.md) 报专用故障（尺寸类报 `BAD_LENGTH`，下标类报 `INDEX_OUT_OF_BOUNDS`）且始终检查（Release 不关闭，静态可证时省去），**不报 `CONTRACT_VIOLATION`**。

---

## 3. 包管理与能力授予边界

### 3.1 包根判定与无清单单文件模式

- **唯一物理包根标记 = `Tapestry.toml`**：编译器以入口文件所在目录为起点，沿父目录向上查找最近的 `Tapestry.toml`，找到的目录即为根包目录 `root_pkg_dir`。`mod.jni` / `pkg.jni` 仅在含 `Tapestry.toml` 的包根目录内充当根模块（Facade）文件，不单独将子目录提升为独立包；
- **无清单单文件模式**：向上查找至工作区 / 文件系统根仍未找到 `Tapestry.toml` 时进入无清单单文件模式——
  - 仅装载入口文件及其同目录同茎配对的 `.jni` / `.jn`，隐式包名为文件茎名，隐式能力授予集 `allow_effects = []`（纯计算模式）；
  - 第 0 层语言内建（`builtin`，见 §3.5 与 [`R17`](./17_builtins_registry.md)）全局预置免 `import`；允许显式 `import std.*` 纯计算子模块（如 `std.math`、`std.mem`），跨文件本地模块导入因无包清单寻址报 `E0504_UNEXPORTED_MODULE`。

### 3.2 逻辑模块路径、物理文件映射与模块级可见性（`vis`）

设包名为 `<pkg>`（取自 `[package].name`，缺省取包目录名）：

- **显式模块映射表 `[modules]`**：`Tapestry.toml` 可声明模块逻辑路径、物理相对路径与模块级可见性 `vis = "pub" | "pkg"`（路径不存在、重复键、两键指向同一模块文件或 `vis` 非法报 `E0514_INVALID_PACKAGE_MANIFEST`；文件顶部 `module` 头与 `[modules]` 逻辑名既不等于 `<键>` 也不等于 `<pkg>.<键>` 报 `E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`）；
- **缺省约定映射**：未列入 `[modules]` 的模块按包根目录树扫描 `.jni` / `.jn`——包根下的 `mod.jni` / `pkg.jni` 映射为根模块 `<pkg>`，子路径 `<a>/<b>.jni`（或 `src/<a>/<b>.jni`）映射为 `<pkg>.<a>.<b>`（根包内亦兼容省略 `<pkg>.` 前缀的相对模块名 `<a>.<b>`）；
- **模块级可见性缺省规则**：根模块 `<pkg>` 缺省 `vis = "pub"`；子模块 `<pkg>.<a>.<b>` 缺省 `vis = "pkg"`（包内可见、包外不可直接 `import`）。子模块对外可见仅有两种合法途径：① 在 `[modules]` 显式声明 `vis = "pub"`；② 由根模块通过 `pub import` 门面重导出。外部包直接导入未导出子模块报 `E0504_UNEXPORTED_MODULE`；
- **模块依赖图禁环、禁通配符与导入目标须具配对 `.jni`**：包内与跨包的 `import` 依赖图须为 DAG，含环报 `E0502_CIRCULAR_DEPENDENCY`；禁止通配符导入 `import a.*`（报 `E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`）；包模式下禁止 `import` 缺少配对 `.jni` 的本包或本地依赖包模块（违者报 `E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`，见 §1）。

### 3.3 `Tapestry.toml` 清单规范与能力授予边界

永久禁止图灵完备构建脚本（代码生成 100% 走 `@spin` 内存沙箱落盘 `.spun/`）。每个包（根包与依赖包）的 `Tapestry.toml` 均可声明 `[package]`、`[modules]`、`[dependencies]`、`[ffi]` 与可选 `[build]`：

```toml
[package]
name = "my_app"
version = "0.1.0"
# 本包自身的能力上限：缺省 = 空集（无授予即无能力）
allow_effects = ["FileSystem", "IO"]

[modules]
"my_app" = { path = "mod.jni", vis = "pub" }
"my_app.internal" = { path = "internal.jni", vis = "pkg" }

[dependencies]
# 依赖条目的 allow_effects 构成调用方对该依赖包的调用点能力配额上限
std = { path = "../std", allow_effects = ["IO"] }

[ffi]
# 源码 import c "<header>" as <alias> 必须在此显式登记 headers 与 effects（否则报 E0505）
libm = { headers = ["math.h"], effects = [] }

[build]
# 托管堆收集策略：缺省 "cyclic"；封闭取值 "cyclic" | "rc_only" | "forbid"
gc_policy = "cyclic"
# rc_only 下是否输出级别 2 同构自递归提示：缺省 true
warn_gc_self_cycles = true
```

- **包唯一标识（`pkg_id`）与可见性隔离**：
  - 本地路径包唯一标识为 `path:<规范化绝对路径>`（真实路径、正斜杠、盘符小写）；版本库依赖为 `<name>@<version>`；无清单单文件模式为空串；
  - 标准库 `std` 为工具链内置包，标识固定为 `"std"`，任何包 `import std.<submod>` 均不必在 `[dependencies]` 声明；`std` 是保留名——`[dependencies]` 不得将其绑向外部目录，用户包 `module` 首段不得取 `std`（违者 `E0514`）；
  - **包级模块键** `<pkg_id>::<mod_path>` 与**声明身份键** `<包级模块键>:<声明名>` 是编译器内部全部符号表的键（无 `module` 头取 `<main>`）；
  - `typeid<T>()`（[`R03 §2.2`](./03_traits_and_generics.md)）与 64 位错误码（[`R04 §1.1`](./04_errors_and_effects.md)）的散列输入中，本地路径包标识取**相对本次构建入口包根**的正斜杠路径（入口根包 `path:.`，依赖 `path:deps/acme`），不含本机绝对路径；
  - `pkg` 级符号、`vis = "pkg"` 子模块同包判定及包级孤儿规则（[`R03 §1.1`](./03_traits_and_generics.md) `E0513`）严格比较 `pkg_id` 相等性。
- **`pub import` 门面重导出的伴随可见性**：经 `pub import sub.mod.{MyStruct, MyError, my_fn}` 重导出符号时，下游同时获得 `my_fn` 的签名与 `FlowImpl` 摘要、`MyStruct` 按 §1.1 规则对其可见的字段（保持原声明模块身份，不因重导出放宽）及在被重导出模块中声明的全部 `pub fn` 固有方法与 `impl Trait for MyStruct` 实例，以及 `MyError` / `enum` 全部变体构造器；
- **跨包 `Trait impl` 可见性隔离**：仅作用于跨包声明的 `Trait impl`（同包模块间维持传递可见；固有 `impl` 随宿主类型可见性决定）。跨包模块 `M` 中的 `impl Trait for Target` 对调用方可见，当且仅当满足以下任一条件（其余未公开重导出的依赖子模块 `Trait impl` 一律不可见）：
  1. `M` 是调用方直接 `import` 的模块，或经直接导入模块沿无花括号 `pub import` 链整模块重导出的公开模块；
  2. `Trait`（按声明身份键）经直接导入模块的花括号 `pub import sub.{Trait}` 重导出链对外可见；
  3. `Target` 为非内建用户类型、其声明身份键经直接导入模块的花括号 `pub import sub.{Target}` 重导出链对外可见，且该 `impl` 声明在 `Target` 的定义或重导出模块中；
  4. `Trait` 为内建标准 Trait（`Eq` / `Ord` / `Hash` / `Default` / `Clone`）且 `Target` 为非内建用户类型。

  上述判定统一作用于跨包方法调用、Trait 约束满足判定、`@operator` 解析、关联类型投影与关联常量查找；不可见的成员调用报 `E0339_UNKNOWN_MEMBER_OR_METHOD`，不可见的约束满足判定报 `E0515_TRAIT_BOUND_UNSATISFIED`；
- **全包能力上限、跨包双重门禁与 `[ffi]` 登记**：
  1. 全包 `[package] allow_effects` 声明自身上限（缺省 `[]`），跨包调用须同时满足依赖边配额与调用方自身上限（双重门禁，违者 `E0204_EFFECT_GRANT_VIOLATION`，详规则见 [`R04 §5.1`](./04_errors_and_effects.md)）；
  2. `[ffi]` 强制显式登记每条 `import c "<header>" as <alias>`（缺登记、无清单单文件模式或头文件不在 `headers` 报 `E0505_UNDECLARED_FFI_IMPORT`；非法字段 / 能力名 / 重复别名 / 悬空别名报 `E0514_INVALID_PACKAGE_MANIFEST`；`[ffi].<alias>.effects` 不可被 `mask [Unsafe]` 消解，见 [`R04 §5.2`](./04_errors_and_effects.md)）；
  3. **`[build]` 表 Schema 与 `gc_policy`**：封闭键集仅含 `gc_policy`（`"cyclic" | "rc_only" | "forbid"`，缺省 `"cyclic"`）与 `warn_gc_self_cycles`（布尔，缺省 `true`）；未知键、重复键或非法取值报 `E0514`。CLI `--gc-policy=<mode>` 与 `--allow-gc-self-cycles` 可覆盖根包（及无清单单文件模式）配置；整次构建以根包有效 `gc_policy` 统一编译全部传递依赖（`forbid` 全目标传染报 `E0520`，依赖包自身声明 `forbid` 时其源码亦禁 `gc`）；`(gc_policy, build_profile)` 强制纳入全部编译缓存与 `.jnsum` 指纹（详规则见 `R13 §11`）。

### 3.4 三平面契约（`.jni` + `.jn` + `.jnsum`）与发布产物

- **三平面职责正交**：
  1. **创作契约平面（`.jni`）**：承载对外类型、函数签名与霍尔契约，绝不写入编译器推导出的 `FlowImpl` 或 `EffectSummary`；
  2. **私有实现平面（`.jn`）**：承载函数体与模块私有辅助定义；
  3. **编译产物派生元数据平面（`.jnsum`）**：按模块拓扑序自底向上编译 `.jn` 产出，记录每函数的 `FlowImpl`（[`R09 §4.1`](./09_views_and_origin.md)）、`EffectSummary`（[`R04 §5.1`](./04_errors_and_effects.md)）及签名缓存依赖键 `sig_key`。相邻构建对比 `FlowImpl` 边集扩大时报 `W0202_FLOW_IMPL_WIDENED`；
- **包发布与验真**：源码包发布包含 `Tapestry.toml`、全部 `.jni` / `.jn` 与预编译 `.jnsum`；消费或入库时编译器重推 `.jn` 并校验与 `.jnsum` 完全一致且满足 `FlowImpl ⊆ FlowContract` 及 `allow_effects` 上限；
- **Trait 定义包 `allow_effects` 变更的 SemVer Major 与重编义务**：导出 `pub trait` 的库包以其 `[package] allow_effects` 作为抽象 Trait 方法的效果上限（[`R03 §1.4`](./03_traits_and_generics.md)），修改该集合属于**破坏性语义变更（SemVer Major）**；`.jnsum` 的 `sig_key` 须纳入被依赖 Trait 定义包的 `allow_effects` 指纹，下游升级后必须重跑效果校验。

### 3.5 语言内建层（`builtin`）与标准库包（`std`）正交分层

| 维度 | 第 0 层：语言内建层（`builtin`） | 第 1 层：标准库包（`std`） |
| :--- | :--- | :--- |
| **真值源与落盘** | 手改蓝图真值源 `library/builtin/*.jni`；经 `builtin-sync` 生成编译器表 `builtins.gen.ts` / `builtins_ast.gen.ts` 并自动回填汇总真值表 [`R17`](./17_builtins_registry.md) | 独立包 `library/std/`（含 `Tapestry.toml` 与各子模块 `mod.jni` + `mod.jn`） |
| **包归属与可见性** | 不属于任何用户包（严禁写 `import builtin.*`），内部属主 `ownerPkg = "<builtin>"`；全仓全局预置免 `import`，顶层同名声明报 `E0317_DUPLICATE_NAME` | 独立标准包 `std`，使用前须显式 `import std.<submod>` |
| **孤儿规则与 `impl` 约束** | 用户包对名义内建类型编写固有 `impl`、或手写 `impl` 8 项自动标记特征（`NonView` / `Boxable` / `ArenaStorable` / `TrivialCopy` / `SharedValue` / `UniqueMove` / `Send` / `Sync`）报 `E0513_ORPHAN_IMPL`；对原语 / 切片写固有 `impl` 在解析期报 `E0105_PARSE_ERROR`；允许为任何内建类型实现本包自定义 `Trait`（2 参 `@operator("==")` 除外，报 `E0513`，见 [`R03 §1.2`](./03_traits_and_generics.md)） | 遵循 [`R03 §1.1`](./03_traits_and_generics.md) 包级孤儿规则（`Trait` 或目标类型至少一方属于当前包，否则报 `E0513_ORPHAN_IMPL`） |
| **效果门禁（`E0204`）** | 纯计算或由存储域专属规则管控，不经 `[dependencies]` 跨包边门禁 | 宿主能力子模块受 `[package] allow_effects` 与 `[dependencies].std.allow_effects` 双重门禁约束 |

---

## 4. 路径与名字解析

1. **`.` 是唯一路径分隔符**：模块路径、导入（`import std.io.{read, write}`）、模块成员（`http.get(url)`）、类型成员（变体 `RingError.Full`、关联函数 `Vec.new()`、关联常量、关联类型 `T.Item`）、字段与方法一律用 `.`。`::` 已删除，出现即报 `E0110_FORBIDDEN_COLONCOLON_PATH`，解析器按 `.` 恢复后继续报告后续错误；
2. **导入只在调用方包自身名字空间解析**：包 `P` 里 `import <首段>.…` 的首段只能是三类之一——内置 `std`、`P` 自己 `Tapestry.toml` `[dependencies]` 声明的局部别名（传递依赖不可直接导入）、`P` 自己的模块；其余一律报 `E0347_UNDECLARED_NAME`（`[dependencies]` 中无本地 `path` 的版本库外部依赖保留蓝图不可用的外部成员通道）。`[dependencies]` 别名不得与本包 `<pkg>` 名或本包任一模块首段同名（`E0514`）；同包两文件声明同一 `module` 路径或同茎 `.jni` 与 `.jn` 的 `module` 头不一致报 `E0501`；
3. **名字四类**：
   - **值绑定**：局部 `val` / `var`、形参、`self`、闭包捕获项与形参、`for` 绑定、模式绑定、`catch e`；
   - **值声明**：本模块自由函数与常量，以及成员导入引入的值绑定；
   - **类型**：本模块声明或导入的类型、泛型形参、`Self`，以及内建类型名（标量、`str` / `String` / `literal`、`Vec`、`SlotBuf`、`SlotPut`、`InlineBuf`、`BumpArena`、`AnyError` 等）；
   - **模块**：`import` 引入的模块（取路径末段；路径各段可作限定前缀；末段相同而路径不同的两模块可同时导入；导入路径首段同样按模块名登记）、`import c … as X` 别名、包根 `std`；
4. **唯一性（声明处报错）**：
   - **跨层（`E0316_NAME_SHADOWS_OUTER_NAME`）**：值绑定不得与任一可见模块（含导入路径首段）、类型、值声明同名；泛型形参与嵌套类型声明不得与任一可见模块、类型同名。由此点分路径首段的含义不随内层声明改变；值绑定之间**跨作用域**遮蔽不受限；
   - **同层（`E0317_DUPLICATE_NAME`）**：同一作用域内的模块（含导入路径首段）、类型、值声明两两不得同名；**同一作用域内的值绑定同样两两不得同名**（含同一参数列表两个形参、同一模式两个绑定；放进内层块则属合法跨作用域遮蔽；函数形参与函数体为两层作用域）。**例外**：末段相同而路径不同的两个模块可同时导入不报 `E0317`（同路径重复导入不算冲突）；成员导入与同层其他名字重名仍报 `E0317`。同一模块内子模块、类型、函数、常量不得同名；同一类型的变体、关联函数、关联常量、关联类型与**同一 `struct` 的字段名及方法名**共享成员命名空间（重名在 `impl` 处报 `E0317`；内建不透明结构体的布局字段不在此列）；
5. **逐段解析**：首段按词法作用域由内向外查找，命中的种类唯一：值绑定 → 字段 / 方法链；值声明 → 自由函数调用 / 函数值或常量；类型 → 类型成员；模块 → 模块成员。类型位置首段只在类型与模块中查找；命名惯例不作为解析依据；
6. **泛型实参附着位置**：`TypePath` 每段可带泛型实参（`Foo<i64>.Output`、`std.codec.Foo<i64>.Output`），但只能附着在解析为泛型类型或泛型关联类型的段上；附着在模块段报 `E0318_GENERIC_ARGS_ON_MODULE`。多级关联投影 `T.Iter.Item` 逐段按上一段约束查成员；
7. **解析先于去糖**：名字解析在 desugar 之前完成，将每条点分路径分类为模块成员、变体构造、关联成员、值声明、字段链五类；只有字段链去糖为对值根的字段访问，所有权与类型检查只消费解析结果；
8. **外部成员、未声明名与歧义规则**：
   - 值位置、类型位置与构造位置的名字均须在可见作用域中找到，找不到报 `E0347_UNDECLARED_NAME`（局部绑定只在其声明语句之后可见；条件中 `x is P(v)` 的绑定在 `&&` 右侧与分支 / 循环体可见；未导入、未声明的裸类型名一律报 `E0347`，外部类型须成员导入或经已导入模块限定，值位置同样允许导入路径完整限定；`Option` / `Result` 归 `E0107`）；
   - 蓝图不可用的外部模块，成员导入登记为“外部成员”；**蓝图可用的模块按蓝图精确判定**：每条 `import` 逐段解析到蓝图声明（含 `pub import` 重导出），查不到在导入处报 `E0347`；函数当类型用、类型当值用、未导入路径、或单独模块名出现在值 / 类型位置（如 `return shapes`）均报 `E0347`；成员之后的未知段（变体、关联成员、字段）报 `E0339`；
   - **模块名歧义（`E0350_AMBIGUOUS_MODULE_NAME`）**：同时导入末段同名的两模块（`import geo.shapes` 与 `import ui.shapes`），或一导入的首段与另一导入的末段同名（`import shapes.util` 与 `import geo.shapes`）时，仅写冲突短名开头的引用报 `E0350`，须写完整区分路径（沿完整导入路径往下写如 `shapes.util.size` 不算歧义）；
9. **构造器词不在值命名空间**：`heap` / `gc` / `shared` / `handle` / `arena` / `raw` / `borrow` / `stack` 只在类型头与 `new` 头生效，可作局部名，不参与第 4 条唯一性检查。

---

## 5. 零信任盲测隔离与完整蓝图范例

### 5.1 零信任盲测隔离

- **编码盲测视角**：向实现者发起代码生成时物理剥离 `jenny_test`（仅提供 Markdown 说明与 `jenny_decl` 契约）；
- **自愈反馈脱敏**：契约违例只反馈数学契约公式；断言失败隐去测试字面量（`<REDACTED_TEST_LITERAL>`），只提供测试意图描述；
- **反硬编码审计**：针对 `.jn` 条件或返回值硬编码测试输入走捷径的行为，统一在构建与合入流水线的 Code Review 阶段进行语义审查；
- **三轮兜底**：`Pass@1` → `Heal@2` → `Heal@3` 连续失败则升级根因审计（蓝图欠规 / 测试缺陷 / 算法瓶颈）。

### 5.2 完整双文件蓝图范例

以下 `ring_buffer.jni`（蓝图）与 `ring_buffer.jn`（实现）为完整配对范例（经 `jenny check` 零诊断且 `jenny run` 全部蓝图测试通过）：

**蓝图文件 `ring_buffer.jni`**：

````markdown
# 定长环形缓冲区（`ring_buffer`）

容量 `cap` 必须大于 0；写满返回 `RingError.BufferFull`，绝不隐式扩容。

```jenny_decl
module ring_buffer

pub error RingError {
    InvalidCapacity,
    BufferFull,
}

pub struct RingBuffer<T: TrivialCopy> {
    slots: SlotBuf<T>,
    cap: isize,
    len: isize = 0,
    head: isize = 0,
    tail: isize = 0,

    invariant self.cap > 0
    invariant self.len >= 0 && self.len <= self.cap
}

impl<T: TrivialCopy> RingBuffer<T> {
    pub fn with_capacity(cap: isize) -> RingBuffer<T> ! RingError
        requires cap > 0 else RingError.InvalidCapacity
        ensures  result.len == 0

    pub fn push(mut self, item: T) -> void ! RingError
        requires self.len < self.cap else RingError.BufferFull
        ensures  self.len == old(self.len) + 1

    pub fn pop(mut self) -> T?
        ensures  if old(self.len) == 0 { result == null } else { self.len == old(self.len) - 1 }
}
```

```jenny_test
test "invalid_capacity" {
    val r: RingBuffer<i64> ! RingError = RingBuffer.with_capacity(0)
    assert(r is err(RingError.InvalidCapacity))
}

test "fifo_and_full_guard" {
    var rb: RingBuffer<i64> = RingBuffer.with_capacity(2)?
    rb.push(10)?
    rb.push(20)?
    assert(rb.push(30) is err(RingError.BufferFull))
    assert(rb.pop() == 10 && rb.pop() == 20 && rb.pop() == null)
}
```
````

**配对实现文件 `ring_buffer.jn`**：

```text
module ring_buffer

impl<T: TrivialCopy> RingBuffer<T> {
    pub fn with_capacity(cap: isize) -> RingBuffer<T> ! RingError {
        val slots: SlotBuf<T> = SlotBuf.new(cap)
        return RingBuffer { slots: own slots, cap: cap }
    }

    pub fn push(mut self, item: T) -> void ! RingError {
        val idx: isize = self.tail
        val prev: T? = self.slots.set(idx, item)
        self.tail = (idx + 1) % self.cap
        self.len += 1
        return
    }

    pub fn pop(mut self) -> T? {
        if self.len == 0 {
            return null
        }
        val idx: isize = self.head
        val item: T? = self.slots.take(idx)
        self.head = (idx + 1) % self.cap
        self.len -= 1
        return item
    }
}
```

（实现 `.jn` 中 `requires` 校验、`ensures` 断言与 `invariant` 不变式均由编译器自动织入，无需手工重复。）

---

## 6. `new` 表达式统一入口与释放 / 取出语义

### 6.1 `new` 表达式统一入口

```jenny
pub struct Packet {
    pub id: i64,
    pub host: String,
}

pub fn alloc_demo(own p0: Packet) -> heap Packet {
    val p = new heap Packet { id: 1, host: "local" }
    val n = new heap i64 { 42 }
    val q: heap Packet = new heap own p0
    if p.id + *n > 0 {
        return own q
    }
    return own p
}
```

- **统一形态与现行类型头**：`new [(选项)] <类型头> <值>`，类型头与类型标注同形（[`R01 §2.3`](./01_declarations_expressions_and_control_flow.md)）。现行类型头覆盖原生堆独占 `new heap`、栈动态分配 `new stack [n]T { fill: v }`（`R10 §2`）、Arena 批量分配 `new arena(a)`（`R11 §1`）、句柄域分配 `new handle`（`R12 §2`）与托管堆分配 `new gc`（`R13 §1`）；`new shared[(mode)]` 随 `v0.4` [`C01 §6`](../candidate/01_concurrency_and_fiber.md) 生效；选项括注按类型头白名单校验，未知选项报 `E0308`；
- **操作数接管规则**：见 [`R08 §2.2.1`](./08_ownership_and_borrowing.md)——`TrivialCopy` 复制，其余须为临时值或显式 `own`，不做隐式 `retain`；`new heap own p` 且 `p: heap T` 报 `E0306_NEW_REDUNDANT_HEAP_BOX`；
- **声明处类型可见**：操作数是名义构造（记录字面量、类型构造、数组构造）时声明可免标注，否则须标注；`new heap 42` 不合法（裸字面量不是名义构造，`heap` 不为字面量提供类型）；
- **构造事务与字段规则**：先求值全部初始化式，再分配、移入（[`R08 §3.2`](./08_ownership_and_borrowing.md)）；字段缺省值规则与栈结构体字面量一致（[`R02 §4`](./02_type_system.md)）；`UniqueMove` 字段必须显式 `own` 传入（[`R08 §3.1`](./08_ownership_and_borrowing.md) 第 4 条），非空 `heap T` 字段无合法默认值；分配失败触发致命级故障 `OUT_OF_MEMORY`（[`R04 §6.5`](./04_errors_and_effects.md)）；
- **创建即唯一所有者（`new heap`）**：生命周期服从 [`R08`](./08_ownership_and_borrowing.md) 状态机，作用域出口析构 pointee 并释放堆壳，支持 `drop p` 提前销毁；
- **禁止直接嵌套引用构造器**：`heap heap T` 等报 `E0304_NESTED_REF_CTOR`（[`R02 §8.2`](./02_type_system.md)）。

### 6.2 与 `heap? T` 的配合

递归结构的空位写法为 `left: heap? AstNode = null`（$P$ 字节空位优化，[`R02 §6`](./02_type_system.md)）；判空与窄化规则见 [`R08 §2.4`](./08_ownership_and_borrowing.md) 与 [`§4.3`](./08_ownership_and_borrowing.md)。

### 6.3 释放与取出

- **释放（`drop x`）**：语句 `drop x` 提前执行 `x` 的作用域出口动作，之后 $\sigma(x) = \texttt{Moved}$（[`R08 §3.4`](./08_ownership_and_borrowing.md)）——`heap T` 析构 pointee 并释放堆壳，`Vec` / `SlotBuf` / `InlineBuf` / 自定义 `drop` 栈值做完整合成析构，`String` 按两态释放。用户定义的 `pub fn drop(own self)` 仅作析构钩子，不可直接调用（`E0220`）；对 `TrivialCopy` 或视图写 `drop` 报 `E0221`；函数调用形态 `drop(x)` 报 `E0111`；
- **取出**：`opt.take()`（`heap? T` / `T?` 槽位取出并置 `null`）、`v.pop()`、`buf.take(idx)`（`SlotBuf`）把值移交给调用方，不是释放操作。

```jenny
pub fn drop_and_reinit() -> isize {
    var buf: Vec<u8> = Vec.with_capacity(4096)
    buf.push(1)
    drop buf
    buf = Vec.with_capacity(64)
    return buf.cap()
}
```

---

## 7. 内建核心语义表面（签名真值源：[`R17`](./17_builtins_registry.md)）

本节阐释第 0 层语言内建核心类型的语义、所有权与故障边界；全部精确方法签名、错误通道、返回视图源（`retView`）、`drops` 标记与契约子句一律以 [`R17`](./17_builtins_registry.md) 及 `library/builtin/*.jni` 为单一真值源。

### 7.1 `Vec<T>`、`[]T` 与 `mut []T`

- **创建与容量**：`Vec.new() -> Vec<T>`、`Vec.with_capacity(cap: isize) -> Vec<T>` 创建空容器（`T` 由声明标注或调用上下文提供，如 `val v: Vec<i64> = Vec.new()`）；`len` / `cap` / `is_empty` 满足 `0 <= len() && len() <= cap()`；`with_capacity(cap)` 在 `cap < 0` 或超单次分配上限（含溢出）时触发可恢复级故障 `BAD_LENGTH`（始终检查，静态可证时省去）；
- **可变操作与故障边界**：`push`、`pop`、`clear`、`reserve`、`truncate`、`insert`、`remove`、`swap`、`as_mut_slice`、`extend_from_slice` 均为 `mut self` 可变借用（活跃视图存在报 `E0202_VIEW_INVALIDATION`，迭代冻结见 [`R08 §4.4`](./08_ownership_and_borrowing.md)）；`clear` 逐元素析构并置 `len = 0`；
  - **原地交换 `swap`**：`Vec<T>`、`[N]T` 为 `swap(mut self, i: isize, j: isize)`，独占可变切片 `mut []T` 为 `swap(self, i: isize, j: isize)`，只读 `[]T` 不提供 `swap`；在 `0 <= i < len && 0 <= j < len` 时原位交换两槽元素（`i == j` 为合法无操作，支持 `UniqueMove` 元素，越界触发 `INDEX_OUT_OF_BOUNDS`）；
  - **条件批量追加 `extend_from_slice(mut self, src: []T)`**：声明于 `impl<T: NonView + Clone> Vec<T>`（`T` 不满足 `Clone` 报 `E0515`），逐元素克隆追加，在第 $k$ 个元素 `clone` 触发可恢复故障时先按逆序析构本次已克隆的 $0..k-1$ 临时副本、保持原 `Vec` 长度与已有元素完好无损再传播故障；
  - **尺寸类 vs 下标类故障分界**：`reserve(additional)`（`additional < 0` 或超上限 / 溢出）与 `truncate(len)`（`len < 0`；`len >= len()` 为无操作）触发 `BAD_LENGTH`；`insert(index, …)`（`index < 0 || index > len()`）、`remove(index)`（`index < 0 || index >= len()`）与 `swap(i, j)` 越界触发 `INDEX_OUT_OF_BOUNDS`（均不报 `CONTRACT_VIOLATION`）；
- **下标、受检读取与切片**：`v[i]`、`v.get(i)`、`v.get_opt(i)` 遵循 [`R02 §2`](./02_type_system.md) 下标三级模型；`v.as_slice() -> []T` 产出恒只读共享切片，`v.as_mut_slice(mut self) -> mut []T`（`[N]T` 同步提供）产出独占可变切片（`Origin = {v}`，存活期独占锁定宿主 `v`）；只读切片 `[]T` 提供 `len`、`is_empty`、`slice(start, len)`（`len < 0` 报 `BAD_LENGTH`，`start < 0` 或 `start + len > len()` 报 `INDEX_OUT_OF_BOUNDS`）、`get`、`get_opt`；独占可变切片 `mut []T` 额外提供 `swap`、`slice_mut`、`split_at_mut(mid) -> (mut []T, mut []T)`（`0 <= mid <= len()`，越界触发 `INDEX_OUT_OF_BOUNDS`，标 `disjoint_pair = "true"` 满足不重叠不变量）与 `as_slice() -> []T`（全部区间下标 `m[i..j]` 一律只读返回 `[]T`）；长度与判空均为方法（字段形 `.len` 非合法写法）；
- **遍历与元素所有权三分流**：支持 `for x in v`（借用）与 `for own x in own v`（消费）双范式（[`R08 §4.4`](./08_ownership_and_borrowing.md)–[`§4.5`](./08_ownership_and_borrowing.md)）；`v[i]` / `v.get(i)` 绑定时按 [`R02 §2`](./02_type_system.md) 三分流，`pop` 腾空槽位基于 [`R08 §3.3`](./08_ownership_and_borrowing.md) 外置活性边界。

### 7.2 `SlotBuf<T>`：用户层槽位能力通道

内建白盒槽位缓冲（堆上定容量 + 逐槽占用位图），向用户层暴露与 `Vec` 对等的槽位腾空 / 填入能力（表面层仍保持 [`R08 §3.3`](./08_ownership_and_borrowing.md) 位置公理）：

- **填入与满槽交回**：`SlotBuf.new(cap: isize) -> SlotBuf<T>` 创建全空槽位（`cap < 0` 或超单次分配上限报 `BAD_LENGTH`）；`put(mut self, own x: T) -> SlotPut<T>` 有空槽时占用一槽返回 `SlotPut.Placed(idx)`，满槽时以 `SlotPut.Full(x)` 原样交回元素；
- **取走、原位槽操作与查询**：`take(mut self, idx: isize) -> T?` 腾空槽位（空槽或越界返 `null`）；`set(mut self, idx: isize, own item: T) -> T?` 写入槽位并返回原值（原空则 `len + 1` 返 `null`，原满则 `len` 不变返旧值，`idx` 越出 `[0, cap)` 触发 `INDEX_OUT_OF_BOUNDS`）；`swap_slots(mut self, i: isize, j: isize)` 交换两槽位及其占用状态（占 / 空组合均合法，`i == j` 无操作，`len` 不变，越界触发 `INDEX_OUT_OF_BOUNDS`）；`clear(mut self)` 先摘槽清位再析构所有已占用槽并置 `len = 0`（保留 `cap`）；`is_occupied` / `len` / `cap` 查询活槽状态；
- **已占用槽读写下标**：`buf[idx]` 与 `buf[idx] = v`（及 `mut buf[idx]`、`buf[idx].f = v`、`buf[idx].mut_m()`）仅对**已占用且在界内**的槽位有效（越界或未占用触发 `INDEX_OUT_OF_BOUNDS`，故障时原槽占用状态与 `len` 不变）；`SlotBuf<T>` 不支持区间切片 `buf[i..j]`（报 `E0339`），不支持 `for x in buf` 直接迭代（报 `E0345`，遍历按 `0..buf.cap()` 配合 `is_occupied`）；
- **`SlotPut<T>`**：内建枚举 `enum SlotPut<T> { Placed(isize), Full(T) }`，取回元素写 `if r is SlotPut.Full(own x) { … }`；
- **边界与析构**：仅堆上分配；销毁时逐活槽析构；含 `GcTrace` 元素时按 `R13 §7` 参与复合根追踪。

### 7.3 `String` / `str` / `literal`

- **构造与子串**：`String.from_str(s: str) -> String` 拷贝入 RC 堆块（空串返回静态池空串）；`String.from_utf8(bytes: []u8) -> String ! StrError` 按 RFC 3629 严格校验（非法返回 `StrError.InvalidUtf8`）；`String.from_utf8_lossy(bytes: []u8) -> String` 将每段最大非法字节子序列替换为 `U+FFFD`；`s.as_str() -> str` 与 `s.slice(start, len) -> str ! StrError` 产出借用视图（`Origin = {s}`，[`R09`](./09_views_and_origin.md)）；`s.sub_string(start, len) -> String ! StrError` 返回独立拥有型子串（拷贝语义，[`R02 §3.2`](./02_type_system.md)）；
- **只读字节视图与高频零分配查询**：`String` / `str` / `literal` 统一提供只读字节视图 `as_bytes(self) -> []u8`（恒只读，写元素报 `E0106`，传入 `mut []u8` 报 `E0345`）、`byte_at(self, i: isize) -> u8`（越界抛 `INDEX_OUT_OF_BOUNDS`）、`is_char_boundary(self, i: isize) -> bool`（永不故障），以及 `trim(self) -> str`（剥离首尾 ASCII 空白 `0x09..=0x0D` 与 `0x20`）、`starts_with`、`ends_with`、`contains`、`find(self, pat: str) -> isize?`（返回首处匹配 UTF-8 字节偏移，空模式返回 `0`）；
- **追加与清空**：`push_str(mut self, s: str) -> void` 与 `clear(mut self) -> void`。因 `String` 底层块不可变（[`R02 §3.2`](./02_type_system.md)），`push_str` 让 `self` 改指“原内容 + `s`”的新 `String`，`clear` 让 `self` 改指静态空串 `""`，原块按 `drop` 释放一份持有，其他共享者看到的内容不变；
- **查询、拼接与字面量池**：`len`、`is_empty`、`hash`、`eq`、`to_string` 均为方法；`a + b -> String` 拼接；标量与序列提供 `.to_string() -> String`；`get_literal`、`create_literal`、`literal.enable_dynamic_pool` 见 [`R02 §3.1`](./02_type_system.md)；
- **可变构建器 `StringBuf`**：登记于 `library/builtin/string.jni`（免 `import`，取代旧草案 `StringBuilder`、不在 `std.str` 导出重复别名），提供 `new` / `with_capacity` / `from_str` / `len` / `cap` / `is_empty` / `as_str` / `as_bytes` / `byte_at` / `is_char_boundary` / `reserve` / `shrink_to_fit` / `clear` / `truncate` / `push_str` / `push_char` / `to_string` / `into_string` 及 `Default` / `Clone` / `Eq` / `Ord` / `Hash` / `FmtWrite` / `Display` / `Debug`；`with_capacity` / `reserve` 负值或溢出恒抛可恢复 `BAD_LENGTH`，`truncate` 非 UTF-8 码点边界返 `err(StrError.InvalidUtf8Boundary)`，`into_string` 在 `cap > len > 0` 时强制收缩至精确 `8 + byte_len` 字节（[`R02 §3.4`](./02_type_system.md)、[`RT-Vol.1 §2.3`](../runtime/01_allocator_and_string_rt.md)）。

### 7.4 `T?` 与 `T ! E` 的内建类型构造语义

| 语法 | 语言内建语义（`builtin`） | 出处 |
| :--- | :--- | :--- |
| `T?` / `null` / `x ?? d` / `if x is some(v)` / `opt.take()` | 内建可空类型构造器 `T?`（禁止写 `Option<T>`，报 `E0107`） | [`R02 §6`](./02_type_system.md)、[`R02 §9`](./02_type_system.md)、[`R17 §1`](./17_builtins_registry.md) |
| `T ! E` / `expr?` / `catch` / `if r is ok(v)` / `if r is err(e)` | 内建错误结果构造器 `T ! E`（禁止写 `Result<T, E>`，报 `E0107`） | [`R04 §1`](./04_errors_and_effects.md)、[`R04 §4`](./04_errors_and_effects.md)、[`R17 §1`](./17_builtins_registry.md) |

内建可空类型 `T?` 提供 `some(v)` / `null` 与 `.take()`（可空槽位移出并置 `null`，供单次消费范式）；错误侧 API（`error_code` / `variant_name` / `message` / `declared_message` / `format` / `to_any_error` / `into_parent` 等）由编译器合成（[`R04 §1.1`](./04_errors_and_effects.md)、[`R17 §4`](./17_builtins_registry.md)）；`format_with_trace()` 随 `v0.4` `ErrorTrace`（[`R04 §2.5`](./04_errors_and_effects.md)）生效。

### 7.5 `InlineBuf<T: NonView, const N: isize>`：内联定容有序缓冲区

内建白盒定容内联容器（零堆分配，物理布局 `{ len: isize, data: [N]T }`，用于栈上定容缓冲与标准库 `SmallVec<T, const N>` 等构造）：

- **创建、容量与常量约束**：`InlineBuf.new() -> InlineBuf<T, N>` 与 `Default.default()` 创建空缓冲区（`len == 0 && cap == N`；无上下文标注时按 [`R01 §1.1`](./01_declarations_expressions_and_control_flow.md) 报 `E0311`）；容量 `N` 须为编译期 `isize` 常量且满足 $N \ge 0$ 与物理总尺寸 $\le \texttt{isize.MAX}$（否则报 `E0344`）；`T` 须满足 `NonView` 与隐式 $\lnot\text{IsExclusiveView}$（视图类型实参统一报 `E0515`）；禁止 `InlineBuf { ... }` 字段构造（`E0315`）与用户固有 `impl`（`E0513`）；
- **推进、插入、取出与满容分支**：
  - `len()` / `cap()` / `is_empty()` / `is_full()` 查询活前缀状态；
  - `push(mut self, own item: T)` 满容触发可恢复级故障 `BAD_LENGTH`（并先析构传入 `item` 防泄漏）；`try_push(mut self, own item: T) -> SlotPut<T>` 成功返回 `SlotPut.Placed(idx)`，满容以 `SlotPut.Full(item)` 原样交回；
  - `insert(mut self, idx: isize, own item: T)` 与 `try_insert(mut self, idx: isize, own item: T) -> SlotPut<T>` 先校验 `0 <= idx && idx <= self.len()`（违者触发 `INDEX_OUT_OF_BOUNDS`），再判满容（`insert` 触发 `BAD_LENGTH`，`try_insert` 返回 `SlotPut.Full(item)`）；
  - `pop(mut self) -> T?`、`remove(mut self, idx: isize) -> T`（`0 <= idx < len`，越界报 `INDEX_OUT_OF_BOUNDS`）、`swap(mut self, i: isize, j: isize)`（越界报 `INDEX_OUT_OF_BOUNDS`）、`truncate(mut self, new_len: isize)`（`new_len < 0` 报 `BAD_LENGTH`，`new_len >= len` 为无操作）与 `clear(mut self)`；
- **下标、切片与遍历**：支持 `b[i]` / `b[i] = item` / `b.get(i)` / `b.get_opt(i)`、`b.as_slice() -> []T` / `b.as_mut_slice(mut self) -> mut []T`、`b[i..j]` / `b[i..=j]`（区间切片返回只读 `[]T`）以及借用遍历 `for x in b` / `b.enumerate()`；不提供消费遍历 `for own x in own b`（报 `E0345`）；支持 `Clone`（条件 `T: Clone`），不自动合成 `Eq` / `Ord` / `Hash`；
- **所有权、析构与 GC 活前缀复合根**：恒为 `UniqueMove ∧ NeedsDrop ∧ ¬ArenaStorable`（禁入 `BumpArena`，报 `E0327`），`Send`/`Sync`/`DomainBound`/`TreeOnly`/`MayContainStrongGc` 按内建白盒容器规则透传元素类型 `T`（[`R06 §6.1`](./06_memory_model_and_axioms.md)）。`clear` / `truncate` / `drop` 先缩减 `len` 脱离容器再按 LIFO 逆序 `[len-1 .. 0]` 析构元素并清零腾空槽位；含 `GcTrace` 元素时按 [`R13 §7`](./13_gc_and_managed_heap.md) 规则 5 仅扫描 `[0, len)` 活前缀，绝不接触未初始化尾部 `[len, N)`。

---

## 8. 最小标准库模块表、`E0339` 与 `std.mem` 受控白盒原语

1. **第 0 层语言内建与第 1 层最小标准库模块边界**：
   - **第 0 层语言内建预置表面（`builtin`，免 `import`）**：登记于 [`R17`](./17_builtins_registry.md)，手改蓝图位于 `library/builtin/{marker,scalars,string,vec,slots,domains,arena}.jni`；
   - **第 1 层标准库包（`std`，须显式 `import std.<submod>`）**：
     - `std.io`（能力标签 `{IO}`）：终端标准输入输出（`println`、`print`、`eprintln`、`read_line`）；
     - `std.fs`（能力标签 `{FileSystem}`）：文件读写与存在性探测（`read_to_string`、`write_str`、`exists`）；
     - `std.net`（能力标签 `{Net}`）：网络套接字基础连接与收发（`connect`、`send`、`close`）；
     - `std.env`（能力标签 `{Env}`）：环境变量与命令行参数查询（`get_var`、`args_count`）；
     - `std.process`（能力标签 `{Process}`）：进程状态与退出码控制（`exit_code`、`pid`）；
     - `std.math`（能力标签 $\emptyset$）：纯数值计算辅助函数（`abs_i64`、`min_i64`、`max_i64`、`clamp_i64`）；
     - `std.mem`（能力标签 $\emptyset$）：受控白盒内存交换与替换原语（`swap<T>`、`replace<T>`、`take<T>`，见 §8.1）。
2. **已知类型未知成员 / 方法统一诊断（`E0339_UNKNOWN_MEMBER_OR_METHOD`）**：对任何已知类型（本包或导入包定义的 `struct` / `enum` / `error`、`dyn Trait`、内建标量、切片 `[]T` / `mut []T`、定长数组 `[N]T`、`Vec<T>`、`String` / `str` / `literal`、`SlotBuf<T>`、`InlineBuf<T, N>` 等），访问不存在的字段、调用不存在的实例方法或关联函数，编译期直接报 `E0339_UNKNOWN_MEMBER_OR_METHOD`（结构体构造字面量中的未知字段仍报 `E0314_CONSTRUCT_INIT_MISMATCH`）。

### 8.1 `std.mem` 受控白盒内存原语

由于普通用户函数无法仅凭表面语法从 `mut dest` 槽位中单向移出 `UniqueMove` 值而不触发 `E0214_PARTIAL_MOVE_OUT_OF_CUSTOM_DROP`，`std.mem` 提供三个由编译器支撑的受控白盒原语（蓝图位于 `library/std/mem/mod.jni`，适用于任意 `T` 含 `UniqueMove`）：

```text
// library/std/mem/mod.jni 契约签名
module std.mem

pub fn swap<T>(mut a: T, mut b: T)
pub fn replace<T>(mut dest: T, own src: T) -> T
pub fn take<T>(mut dest: T?) -> T?
```

使用示例：

```jenny
import std.mem

pub struct Boxed {
    pub value: i64,
}

pub fn swap_and_replace_demo() -> i64 {
    var a: heap Boxed = new heap Boxed { value: 10 }
    var b: heap Boxed = new heap Boxed { value: 20 }
    mem.swap(mut a, mut b)
    val prev: heap Boxed = mem.replace(mut a, own b)
    var slot: heap? Boxed = new heap Boxed { value: 30 }
    val taken: heap? Boxed = mem.take(mut slot)
    if taken is some(t) {
        return a.value + prev.value + t.value
    }
    return a.value + prev.value
}
```

1. **调用点静态借用与同根重叠检查（严格对齐 [`R08 §2.1`](./08_ownership_and_borrowing.md) “求值即进入”与 [`R08 §4.7`](./08_ownership_and_borrowing.md) 借用区间表）**：
   - **可写与未冻结检查**：`mut a`、`mut b`、`mut dest` 的目标必须为可写位置（根为 `var` 或 `mut` 形参，只读报 `E0106_READONLY_PARAM_MUTATION`），且未被跨语句活跃视图或借用绑定冻结（违者报 `E0202_VIEW_INVALIDATION`）；
   - **`mem.swap(mut a, mut b)` 同根重叠拦截**：第 1 个实参 `mut a` 求值后立即对 `a` 所在根绑定建立调用期预订（`CallReserve`）；求值第 2 个实参 `mut b` 时，若 `b` 与 `a` 共享同一根绑定（如 `mem.swap(mut x, mut x)`、`mem.swap(mut s, mut s.f)`、`mem.swap(mut arr[i], mut arr[j])`），直接报 `E0106_READONLY_PARAM_MUTATION`；
   - **`mem.replace(mut dest, own src) -> T` 同根重叠拦截**：第 1 个实参 `mut dest` 先对 `dest` 根绑定建立调用期预订（`CallReserve`）；求值第 2 个实参 `own src` 时，若 `src` 试图 `own` 消费与 `dest` 共享同一根绑定的路径（如 `mem.replace(mut x, own x)` 或 `mem.replace(mut s.f, own s)`），直接报 `E0201_USE_AFTER_OWN`；若 `src` 子表达式试图再次可变借用已预订的 `dest` 根绑定，报 `E0106_READONLY_PARAM_MUTATION`；
   - **`mem.take(mut dest) -> T?`**：要求 `dest` 为类型为 `T?` 的可写且未冻结位置；
2. **运行期零空洞与单次析构状态转移保证（守恒 $\Omega_1$）**：
   - `mem.replace(mut dest, own src)`：先求值 `src` 得到新值 $v_{\text{new}}$，再将 `dest` 原值 $v_{\text{old}}$ 移入返回槽并将 $v_{\text{new}}$ 写入 `dest`，**移出 $v_{\text{old}}$ 的瞬间不调用 `drop`、不改变引用计数**；$v_{\text{old}}$ 与 $v_{\text{new}}$ 在各自最终所属绑定离开作用域时各析构恰好一次；
   - `mem.swap(mut a, mut b)`：直接原位交换 `a` 与 `b` 槽位持有的底层值，**期间不触发任何 `drop`、`retain` 或 `release`**；
   - `mem.take(mut dest)`：等价于 `mem.replace(mut dest, null)`，将 `dest` 原值作为 `T?` 移出返回并将 `dest` 原地置为 `null`（满足 `ensures dest == null`）。
