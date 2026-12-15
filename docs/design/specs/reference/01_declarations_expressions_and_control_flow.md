# 第 01 章：声明、表达式、控制流、模式与闭包（Declarations, Expressions, Control Flow, Patterns & Closures）

> **短代号**：`R01` ｜ **所属篇**：第一篇 · 语言基础与模块表面 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：变量与顶层声明、函数签名与终止性、表达式体系、控制流、模式匹配、三轨闭包、管道操作符与生成器 `iter fn` / `yield` 展开语义的权威语义正文；并发异步 `.await` 衔接随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效，`|>` 惰性流源位与 `iter fn (mut self)` / 非接收者 `mut`/`own` 形参处于 `E0109` 门禁。
> **引用纪律**：本章为声明与控制流语义的权威正文；词法、关键字、禁用语法、ASI、14 级优先级与完整 ISO EBNF 见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 声明与函数

### 1.1 `val` / `var`、声明处类型可见与字面量定型入口

- `val`：局部不可变运行期绑定（默认推荐）；`var`：局部可变运行期绑定；`const`：编译期常量声明与受控常量泛型形参（见 §1.4）。废除 `let`（`E0102_FORBIDDEN_LET_BINDING`）；**函数签名、方法签名、结构体字段、`const` 与 `static` 声明禁止省略类型**（100% 上下文局部性）。
- **规则一：结果类型本行可见**。`val` / `var` 绑定的类型必须在声明这一行看得见：书写显式类型标注，或初始化式为**名义构造**——其结果类型完整写在初始化式里。名义构造（免标注）仅有六种：
  1. 结构体 / 变体记录字面量：`Point { x: 1, y: 2 }`、`NetEvent.Message { sender: s, payload: own b }`；
  2. 变体构造：位置变体 `NetEvent.Ping(1)`、单元变体 `NetEvent.Connected`——判据是该路径经名字解析（[`R05 §4`](./05_modules_blueprints_and_stdlib_surface.md)）为枚举或错误变体，`Limits.MAX` 这类关联常量、`Type.func()` 静态函数都不算；
  3. 类型构造 `T { v }`：`i64 { 42 }`（`T` 限 `ConstructableScalar`，见 [`R02 §1.2`](./02_type_system.md)）；
  4. 数组构造 `[N]T { … }`：`[3]i64 { 1, 2, 3 }`、`[256]u8 { fill: 0 }`；
  5. `new <类型头> <名义构造>`：`new heap Packet { … }`、`new heap i64 { 42 }`、`new stack [n]u8 { fill: 0 }`、`new arena(a) Node { … }`（`new arena(a)` 产出 `arena(mut) V`，结果类型本行可见，免标注）；
  6. 签名完整写出的闭包字面量：`fn(x: i64) -> i64 => x + 1`。

  名义构造外加分组括号仍是名义构造（`val x = (Pt { a: 1 })`，括号透明，见 §2.7）。

  上述构造头若是泛型结构体或枚举，免标注的前提是本行写出全部类型实参（`val b = Box<i64> { value: 1 }`）；省略实参时须标注（`val b: Box<i64> = Box { value: 1 }`），实参由标注提供，不从字段推导。泛型枚举的位置或单元变体（`Maybe.Some(1)`）属于表达式位置路径，关联路径不支持在类型段写类型实参（§1.2），故须标注。其余初始化式——变量引用（含 `own x`）、函数 / 方法 / 静态函数调用、关联常量、运算、`if` / `match` 表达式、裸字面量、`new` 作用于非名义构造（`new heap own p`）——都须标注，违者报 `E0311_DECL_TYPE_NOT_VISIBLE`。判定仅依赖语法形态与名字解析，**不需要类型推导**。
- **不受规则一约束的绑定**：模式绑定（`if x is some(v)`、`match` 分支、`val (a, b) = pair` 解构、`catch e`）、`for` 元素变量、形参与字段、闭包形参——它们的类型由被解构 / 被遍历的值或所在签名决定。`for` 变量可逐个标注（`for i: i64 in 0..10`、`for own k: K, own v: V in own m`）；纯字面量区间不标注时按规则二取自然型 `i64`。
- **规则二：字面量先按上下文约束定型，无约束时数值字面量取自然型**。表达式中的字面量不写类型，先由上下文约束求解；求解结束后仍无约束的数值字面量取自然型（整数 `i64`、浮点 `f64`），标量、元组、数组与任意嵌套适用同一规则；没有自然型的字面量（`null`、空数组字面量 `[]` 及含此类无约束元素的容器等）无约束时报 `E0312_LITERAL_TYPE_UNDETERMINED`。约束来源与完整求解规则见 [`R02 §1.1`](./02_type_system.md)。
- **`val` 解构绑定与不可反驳模式**：`val` 右侧允许模式解构（产生式见 [`R14 附录 A`](./14_grammar_reference.md) `ValStmt`），解构出的绑定语义同 §4.3 与 [`R08 §4.1`](./08_ownership_and_borrowing.md) / [`R08 §4.3`](./08_ownership_and_borrowing.md)（不带 `own` 按四分流借用，带 `own` 消费宿主并整体置 `Moved`）。**`val` 只接受不可反驳模式**：标识符、`_`、元组解构、结构体字段解构（子模式同样须不可反驳）。字面量、`null`、`some` / `ok` / `err`、枚举或错误变体模式写在 `val` 中报 `E0320_REFUTABLE_PATTERN_IN_VAL`，须改写为 `guard x is P else { … }` 或 `if x is P { … }`；语言不采用“匹配失败即 panic”。

### 1.2 函数签名、参数、显式 `return` 终止性与静态不可达代码

- **参数三态与接收者**：参数三态（默认只读借用 / `mut` / `own`）与方法接收者规则（`self` / `mut self` / `own self`，只标意图不标存储域，类型恒为 `impl` 目标 `T`，禁止 `impl heap T`）以 [`R08 §2`](./08_ownership_and_borrowing.md) 为权威，文法见 [`R14 附录 A`](./14_grammar_reference.md) `Param` / `FnHeader`。Effect 实行全量编译期推导与模块边界授予（[`R04 §5`](./04_errors_and_effects.md)），函数签名不携带效果子句，块级 / 函数级 `mask [...]` 保留。
- **具名参数与默认参数**：调用处可携带形参名标签 `param: expr`（如 `resample(frame, ratio: 0.5, high_quality: true)`）；**实参为裸布尔字面量（`true` / `false`）或跳过前方默认参数时，必须书写参数名标签**；默认参数在声明处给出（`fn f(x: i64, retries: i64 = 3)`），调用处可省略尾部默认参数。
- **具名函数与多行闭包的显式 `return` 终止性（六条）**：返回类型非 `void` 的具名函数与多行闭包，**所有控制流出口必须显式 `return expr`**（杜绝“少写分号变成返回值”陷阱；与 §2.2 的块尾值规则不冲突：`return` 约束函数体出口，块尾值约束值位置分支块）。出口是否“显式 `return`”按语法级终止性六条判定：
  1. **原子终止语句**：`return expr`、`raise expr`、`break`、`continue`、返回 `never` 的调用、handler 块终止的 `?:` / `catch` 语句表达式；
  2. **块终止**：块内含终止语句，或块尾语句本身终止；
  3. **分支终止**：`if-else` 两分支都终止才终止；穷尽 `match` 全部分支终止才终止（未穷尽的 `match` 必有逃逸出口）；`guard` 自身不终止后续语句（`else` 块发散与否只约束 `guard` 本句，见 §3.2）；
  4. **循环**：`while true { B }` 当 `B` 不含指向本循环的 `break` 时终止（无落出出口，`while (true)` 同判，括号透明见 §2.7）；其余 `while` / `for` 不终止；
  5. **透明块**：`mask`、`uncheck`、`rcheck` 透传内块终止性；
  6. **`iter fn` 豁免**：`iter fn` 自然落出即迭代结束，不要求显式 `return`。
- **静态不可达代码**：块内上述第 1 条原子终止语句（`return`、`raise`、`break`、`continue`、返回 `never` 的调用）以及第 2、3 条块终止、双分支均终止的 `if-else`、全臂均终止的穷尽 `match` 之后的同层后续语句永远不会执行。它们**照常执行名字解析与类型检查**（`E0347`、`E0345` 等照报，保持全树定型），但**所有权与借用状态机不遍历**它们（[`R08 §3`](./08_ownership_and_borrowing.md)），其中的移动与借用不报 `E0201` / `E0202` / `E0211` 等；**不新设警告码**（不报“死代码”）。无落出出口的 `while true`（第 4 条）之后的语句，所有权遍历保守处理（可能多报，不会漏报），不在本条豁免之内。
- **错误类型作泛型参数与绑定类型注解位**：类型形参不写 `<T ! E>`，错误类型作为普通类型形参声明 `<T, E: Error>`；错误联合 `T ! E` 允许出现在**返回位置**、**类型实参位置**（如 `Fiber<void ! AnyError>`、`CompletionSender<T ! E>`）与**绑定类型注解位置**（如 `val r: i32 ! E1 = f(x)`）。
- **关联路径与显式泛型调用边界**：关联路径的类型段不写类型实参（`Vec<i64>.new()`、`W<u8>.mk()` 均非合法文法，报 `E0105`，见 [`R03 §1.5`](./03_traits_and_generics.md)），无自身泛型形参的关联函数亦不写类型实参（如 `Vec.new<i64>()`，应由声明处标注 `val v: Vec<i64> = Vec.new()` 或调用上下文提供类型）；函数或方法自身声明了类型形参 / 常量形参时的显式泛型调用 `f<A>(x)` / `p.m<A>(x)` 规则见 [`R14 §1.5.1`](./14_grammar_reference.md)；构造头 `Box<i64> { value: 1 }` 属类型位置，不受影响。

### 1.3 类型与契约声明概览

`pub error` / `pub enum` / `pub struct` / `pub trait` / `impl` 声明文法见 [`R14 附录 A`](./14_grammar_reference.md) §A.2。各声明的语义权威分属：结构体与枚举见 [`R02 §4`](./02_type_system.md)–[`§5`](./02_type_system.md)；`error` 三层签名与 `AnyError` 见 [`R04 §1`](./04_errors_and_effects.md)–[`§2`](./04_errors_and_effects.md)；`trait` / 泛型 / `impl` / `delegate` 见 [`R03 §1`](./03_traits_and_generics.md)–[`§3`](./03_traits_and_generics.md)；`pub error` 载荷绑定双态（借用 / `own` 消费）见 §4.3。

### 1.4 `const`、`type`、`static` 声明与属性

- **`const`（编译期常量）**：`[属性] [可见性] const 名: 类型 = 编译期常量表达式`。允许出现在模块顶层、`struct` 体内与 `impl` 块内；类型标注 `: T` 与机器可读初值 `= Expr` 在所有位置（含内建蓝图）一律必写。常量声明类型 `T` 必须满足可回填值域 **`(TrivialCopy ∧ ¬IsView) ∨ literal`**（含全部标量、`bool`、`char`、`literal`、可空 `T?`、定长数组 `[N]T`、元组，以及字段/载荷递归满足该条件的纯值 `struct` / `enum`；严禁 `String`、`[]T`、`mut []T`、`str` 及运行期存储域引用，违者报 `E0344_NON_CONST_EXPR`）。初值须满足统一 `ConstEval` 规则（含 `const fn` 调用与 `const { ... }`；循环依赖报 `E0342_CYCLIC_TYPE_OR_CONST`，非常量引用或不经 `const fn`/`const { ... }` 的直接标量常量除零 / 溢出报 `E0344_NON_CONST_EXPR`，进入 `const fn`/`const { ... }` 后的求值故障报 `E0355_SPIN_EVAL_ERROR`，详见 [`R19 §3`](./19_comptime_and_spin.md)）。
- **`type`（顶层值类型别名、类型集别名与 Trait 约束别名）**：`[属性] [可见性] type 名[<泛型形参>] = ( TypeParamConstraint | TypeExpr )`。文法上 `TypeParamConstraint` 与 `TypeExpr` 在单名形式（如 `type E = Eq`、`type MyInt = SignedInt`）上重叠，**右侧归属按名字解析与递归分类结果判定，文法不区分**：
  1. **`ValueTypeAlias`（普通透明值类型别名）**：递归展开后既非类型集也非约束别名（含 `isize` / `usize` 平台字长透明别名），可用于任何值类型位置，允许带 `<泛型形参>`；
  2. **`TypeSetAlias`（类型集别名）**：语法上带 `|` 且无 `+`，或单目标递归指向另一 `TypeSetAlias`（如 `SignedInt`、`Numeric`、`type MyInt = SignedInt`），不允许带泛型形参（报 `E0343`），仅允许用于泛型约束 `<T: ...>`、关联类型约束或另一 `type` 右侧（误用于值位 / `dyn` / `impl` / 类型查询报 `E0343_TYPE_SET_IN_VALUE_POSITION`）；
  3. **`BoundAlias`（Trait 约束别名）**：语法上带 `+`（含允许的 `TypeUnionBound + TraitBounds`，`|` 紧于 `+`；禁止反向混写 `Tr + A | B` 与非 `TypePath` 接 `+`，报 `E0105`），或单目标递归指向 trait 或另一 `BoundAlias`（如 `type E = Eq`、`type Key = EH`），不允许带泛型形参（声明处报 `E0343`），循环依赖报 `E0342_CYCLIC_TYPE_OR_CONST`，完整语义见 [`R03 §1.1`](./03_traits_and_generics.md)。
- **`static`（运行期静态存储槽 / 局部存储键描述符）**：`[属性] [可见性] static 名: 类型 = 初始化式`。`static` 为上下文关键字（只在顶层声明开头生效），类型标注与初始化式必写，绑定不可重赋值。不带 `@tls` 的全局 `static` 只允许 `shared(mode) T`、`FiberLocal<T>` 或 `ThreadLocal<T>`（其中 `ThreadLocal<T>` 须满足 `¬DomainBound(T)`，违者报 `E0713`；前两者随 `v0.4` 并发生效）；`@tls static` 为 `JnGcHeapDomain` 域局部存储槽（详见 [`R06 §6.2`](./06_memory_model_and_axioms.md)–[`§6.3`](./06_memory_model_and_axioms.md) 与 [`C01 §5.2`](../candidate/01_concurrency_and_fiber.md)、[`§7.2`](../candidate/01_concurrency_and_fiber.md)）。编译期常量一律使用 `const`，不再由 `static` 兼任。
- **属性**：`@名字` 或 `@名字(参数, …)`（支持键值属性参数 `key = val`），可附着于函数、结构体、枚举、错误类型、特征、类型别名、`const` 与 `static` 声明之前。文法只定外形；**全部合法属性名、附着位置与参数格式以 [`R16`](./16_attributes_registry.md) 为单一真值源**，未登记的属性名、放错位置或参数不符报 `E0112_UNKNOWN_ATTRIBUTE`。`@spin` 为保留名，走独立产生式（§2.6、[`R14 附录 A`](./14_grammar_reference.md) §A.7）。

---

## 2. 表达式体系

### 2.1 `if` / `match` 值表达式

`if / else` 与 `match` 是一等值表达式，可直接参与赋值或 `return`，取代三元运算符：

```jenny
pub fn clamp_score(raw: i32) -> i32 {
    val normalized: i32 = if raw < 0 { 0 } else if raw > 100 { 100 } else { raw }
    return normalized
}
```

### 2.2 块尾值规则、块尾值 × ASI 消歧与丢弃型 `*e`

`Block = "{" { Stmt } [ Expr ] "}"`：块的**尾表达式**（无显式 `;`、无 `return`）即该块的值。约束与消歧规则如下：

1. **适用位置**：尾表达式仅在**值位置**的块中有意义：`if` / `match` 分支块、`fn(...) => expr` 的多行等价块；
2. **块尾值 × ASI 消歧**：仅显式书写的 `;` 才将块尾表达式贬为语句（此时块值为 `void`）；块尾表达式之后若仅由 ASI 注入隐式分号即遇闭合 `}`，该表达式仍按块尾值解析（与 [`R14 §1.4`](./14_grammar_reference.md) 对齐）；
3. **函数体与多行闭包体不豁免**：具名函数体与多行闭包体返回非 `void` 时所有出口仍须显式 `return`（§1.2）；函数体尾部的裸表达式不产生返回值；
4. **丢弃型 `*e` 告警**：独立成行的表达式语句（含语句位 `if c { *p1 } else { *p2 }` 的块尾）中写出的 `*e` 无副作用，报 `W0305_UNUSED_VALUE`（属语义检查而非语法错误，`@safe` 不消警），提示检查上一行是否因自动分号截断了二元乘法 `*` 或漏写了 `= rhs`（[`R08 §2.3.1`](./08_ownership_and_borrowing.md) 第 7 条）。

### 2.3 字面量、构造表达式、`new` 与条件位构造抑制消歧

- **字面量**：标量字面量（整数含 `0x`/`0b`/`0o` 前缀与 `_` 分隔、浮点、字符、字符串含双引号单行与反引号免转义单/多行、`true` / `false` / `null`）、数组字面量 `[e1, e2, ...]`、元组 `(e1, e2, ...)`；
- **双形态插值字符串表达式 `InterpStringExpr`（`f"..."` 与 `` f`...` ``，[`R14 §1.6`](./14_grammar_reference.md)）**：
  - 仅限运行期值表达式 `PrimaryExpr` 位置（严禁进入模式、`import`、属性实参、`ErrorVariant`、`BlueprintTest` 与 `const` 初值，违者报 `E0105`），且不豁免 §1.1 规则一（无标注 `val s = f"..."` 报 `E0311`）；
  - **0 槽退化**：不含 `{expr}` 槽时静态定型为 `literal`（0 堆分配，兼容 `literal`/`str`/`String`）；
  - **含槽（$m \ge 1$）按期望类型定型**：当期望类型为 `str`、`str?` 或 `str ! E` 时定型为 `Temp_stmt` 临时借用视图 `str`（经常规规则自动可空/错误提升，语句末释放底层缓冲；跨语句逃逸如 `val s: str = f"..."` 或 `return f"..."` 由 [`R09 §3.5`](./09_views_and_origin.md) 报 `E0207_LOCAL_VIEW_RETURN_ESCAPE`）；其余位置定型为 `String`；
  - **逐槽约束与左到右预求值（`eval_ro_or_temp`）**：每个槽表达式类型 $T_k$ 须满足 `T_k: Display`（否则报 `E0515_TRAIT_BOUND_UNSATISFIED`，若 $T_k: Debug$ 则提示改写为 `{fmt.debug(expr)}`）；先严格按从左到右求值全部槽（具名位置原地只读借用、绝不对 `UniqueMove` 隐式 move；右值物化至 `Temp_stmt` 临时槽并在出口逆序 LIFO 析构），再顺序写出至内存 `StringBuf`（若用户 `impl Display.fmt_display` 主动返回 `err(FmtError)` 则触发可恢复故障 `FORMAT_ERROR_IN_MEMORY`）并冻结或借出 `as_str()`；
  - **`@std_fmt_sink("write" | "writeln")` 流式直写等价下沉**：当调用目标按声明身份匹配官方 `std` 包带 `@std_fmt_sink` 属性的函数且末实参为直接书写的 `InterpStringExpr` 时，在借用检查阶段（下沉前）统一校验全部槽的 `PlaceRoot`/`Origin` 不与首实参 `mut out` 写入根相交（相交统一报 `E0106_READONLY_PARAM_MUTATION`，与非下沉调用 100% 同判），再按相同先左到右预求值次序展开为产出 `void ! FmtError` 的块值表达式（`"writeln"` 末尾追加 `"\n"`），零中间 `StringBuf`/`String` 堆分配；
- **构造表达式 `ConstructExpr`**：结构体 / 变体记录字面量 `TypePath { field: expr, ... }`（支持字段名简写 `{ field }`）、类型构造 `i64 { 42 }`、数组构造 `[3]i64 { 1, 2, 3 }` / `[256]u8 { fill: 0 }`；初始化项按构造头种类在语义层解释（[`R02 §1.2`](./02_type_system.md)、[`§2.1`](./02_type_system.md)、[`§4`](./02_type_system.md)）。数组构造头与数组字面量撞形时试探解析 `"[" Expr "]" TypeExpr "{"`，完整匹配才为数组构造；
- **对象创建 `new <类型头> <值>`**：统一承载各存储域对象创建（`new heap`、`new stack [n]T { fill: v }`、`new arena(a)`、`new handle`、`new gc`，以及随 `v0.4` 并发启用的 `new shared[(mode)]`；选项括注 `new(...)` 按类型头白名单校验，未知选项报 `E0308`；堆闭包写 `new heap fn[...]`，托管闭包写 `new gc fn[...]`）。结果类型与操作数接管规则见 [`R05 §6`](./05_modules_blueprints_and_stdlib_surface.md)、[`R08 §2.2.1`](./08_ownership_and_borrowing.md) 及各存储域专章 `R10`–`R13`；
- **条件位一律抑制构造表达式（解析消歧规则）**：在 `if`、`while`、`guard`、`for`、`match` 的条件 / 源位置、`@spin if` 条件位置以及规约子句（`requires` / `ensures` / `invariant` / `decreases`）中，**`{` 一律视为块起始而不解析为构造表达式**。该抑制覆盖全部构造形态——点分路径记录字面量、类型构造、数组构造与 `new … { … }`；确需在条件位书写构造表达式时须外加圆括号（与 [`R14 §1.4`](./14_grammar_reference.md) 对齐）。

### 2.4 错误与可空操作符：`?` / `??` / `catch` / `?.`

错误语义权威为 [`R04 §4`](./04_errors_and_effects.md)，文法与优先级位置见 [`R14 §1.5`](./14_grammar_reference.md) 与 [`R14 附录 A`](./14_grammar_reference.md)（`PostfixOp` / `NullCoalesceExpr` / `CatchExpr`）：

| 形式 | 语义 |
| :--- | :--- |
| `expr?` | 传播：`T ! E` 出错时以当前函数错误类型返回；`T?` 为 `null` 时提前返回 `null` |
| `opt ?? fallback` | `T?` 默认值回退；右操作数可为 `return [expr]` / `break` / `continue` 提前中断 |
| `res catch [err] { ... }` | `T ! E` / `T!` 就地拦截恢复；简写 `val port: i64 = parse(s) catch 8080` |
| `p?.field` | 按左侧静态类型分派：`T?` 为可空链式访问（`p == null` 时整体为 `null`）；`T ! E`（含 `T!`）为先 `?` 传播再访问成员；`T? ! E` 为先传播再接可空链 |

**`?.` 按左侧静态类型分派**：

1. **左侧是 `T ! E`（含 `T!`）**：`x?.f`、`x?.m(...)` 表示先按 `?` 传播错误（通道相容见 [`R04 §4`](./04_errors_and_effects.md)，当前函数无错误通道或通道不相容报 `E0345`），再访问成员，字段与方法皆可，等价于 `(x?).f`、`(x?).m(...)`（例如 `x.get()?.f`、`h.get_mut()?.f = v`）；
2. **左侧是 `T?`**：为可空链式访问，仅支持字段访问（见下条）；
3. **左侧是 `T? ! E`**：先 `?` 传播（通道相容同第 1 条）得到 `T?`，**之后接可空链**：`x?.f` 等价于 `(x?)?.f`，结果为成员类型的可空包（`p == null` 时整体为 `null`）；`x?.m(...)` 因接在可空链上，按 `T?` 规则报 `E0351`；
4. **左侧类型推不出**：报 `E0348`，不猜测；
5. **去糖顺序**：分派由静态类型决定，解析节点保持 `OptChainExpr` 不变；检查器在定型和检查之前把左侧为 `T ! E` 的 `?.` 由内向外去糖为“传播后访问成员”（`T? ! E` 去糖为“传播后的可空链”），连续多个 `?.`（`a()?.b()?.c`）与逐层加括号等价，语句位置、实参、绑定初值、条件等一切位置同判，下游（借用控制流、代码生成）均按去糖后的树处理。

**`T?` 上的 `?.` 仅支持字段访问**：可选链后不得接调用——`p?.m(...)`、`p?.f(x)`（`f` 为函数值字段）一律报 `E0351_OPT_CHAIN_METHOD_CALL`，文法不变。须改写为先判空再调：`if p != null { p.m(...) }`、`match p { null -> … some(q) -> q.m(...) }`，或给默认值 `(p ?? default).m(...)`。

**求值顺序**：一律从左到右，接收者先于实参，实参与复合字面量初始化式按书写顺序，二元运算先左后右；调用中各实参在求值完成时即进入借用 / 移交状态（规则本体见 [`R08 §2.1`](./08_ownership_and_borrowing.md)）。

**`catch` 结合位置**：`catch` 是低优先级后缀构造，作用于其左侧完整表达式（含 `|>` 与 `.await` 链）：`provider.authenticate(token).await catch err { ... }` 解析为 `(provider.authenticate(token).await) catch err { ... }`。

### 2.5 下标、调用与契约内表达式

- **下标 `seq[i]`**：下标表达式须兼容 `isize`，语义三级模型（`get` / `get_opt` / `seq[i]` / `uncheck` 围栏免检）见 [`R02 §1`](./02_type_system.md)–[`§2`](./02_type_system.md)；
- **调用**：自由函数 `f(a, b)`、方法 `x.m(a)`、具名实参 `f(ratio: 0.5)`（§1.2 强制具名规则）；
- **契约内表达式**：`old(expr)` 与 `result` 仅出现在 `ensures` / `invariant` 契约上下文中（[`R05 §2.2`](./05_modules_blueprints_and_stdlib_surface.md)）。

### 2.6 `@spin` 编译期表达式与 `.await` 挂起表达式

- **`@spin` 编译期分支与元编程**：`@spin if cond { ... } else { ... }`（编译期条件裁剪，取代预处理器条件编译）、`@spin fn` 与 `@spin for` 声明/展开（原 `@spin expr` 已退役，编译期纯值求值改归 `const fn` / `const { ... }`）；完整语义与门禁边界见 [`R19`](./19_comptime_and_spin.md)，文法见 [`R14 附录 A`](./14_grammar_reference.md) §A.7；
- **挂起表达式 `.await`**（*随 `v0.4` [`C01 §1`](../candidate/01_concurrency_and_fiber.md) 生效，当前受 `E0109` 门禁*）：`Expr.await` 产生式见 [`R14 附录 A`](./14_grammar_reference.md) `PostfixOp`，语义（挂起点、帧编号、取消协议）全部归 [`C01 §1`](../candidate/01_concurrency_and_fiber.md)。

### 2.7 分组括号透明

**一般规则**：分组括号 `( e )`（[`R14 附录 A`](./14_grammar_reference.md) `PrimaryExpr` 的括号分支）只决定优先级与结合，**不改变判定**——凡按表达式形态判定的规则（名义构造、语法区间、`while true` 发散、`new` 的操作数形态、负号字面量的移位量、堆闭包捕获、类型兼容、视图溯源、契约比较等），`(e)` 与 `e` 结论相同。

**例外（条文明写了括号的作用，保持不变）**：

1. **负号字面量**：`-(128)` 不是“一元负号直接作用于整数字面量”（[`R02 §1.1`](./02_type_system.md) 第 3 条），按对字面量 `128` 取负的运算处理；外层括号 `(-128)` 透明；
2. **`iter fn` 调用作迭代源**：`for x in (v.iterate())` 的迭代源不是直接的 `iter fn` 调用（§6.2，报 `E0349`）；
3. **`iter fn` 调用作管道流源**：加括号的流源按普通实参处理（§6.1、§6.2）。

**典型括号透明生效情形**：`val x = (Pt { a: 1 })` 仍为名义构造（§1.1）；`for i in (0..3)` 仍为语法区间（§3.1）；`while (true) { … }` 与 `while true` 同样发散（§1.2 第 4 条）；`new stack ([n]T { fill: v })` 仍是合法操作数（`R10 §2`）；`1 << (-1)` 的移位量仍是编译期负常量（[`R02 §1.1`](./02_type_system.md) 报 `E0313`）；`new heap (fn[k]() => k)` 同样检查堆闭包捕获（§5.4 报 `E0205`）；`impl` 契约 `requires (k) > -1` 与 trait 契约 `requires k > -1` 等价（[`R03 §1.4`](./03_traits_and_generics.md)）。

---

## 3. 控制流

### 3.1 循环原语：`for .. in` 与 `while`

废除三段式 `for`、`do-while`、`loop` 关键字：

1. **区间迭代**：`for i in 0..n`（左闭右开）、`for i in 0..=n`（闭区间）；`for i in (0..n)` 同判（括号透明，§2.7）；
2. **容器遍历**：`for item in c`（借用绑定，冻结公理见 [`R08 §4.4`](./08_ownership_and_borrowing.md)）、`for own item in own c` / `for own (k, v) in own c`（消费式遍历，见 [`R08 §4.5`](./08_ownership_and_borrowing.md)）、`for i, item in c.enumerate()`（双绑定）。借用遍历 `for ... in c` 按内建或用户固有 `impl` 的 `iter fn iterate(self)` 协议脱糖，消费遍历 `for own ... in own c` 按 `iter fn into_iterate(own self)` 协议脱糖，带序号遍历对应 `iter fn enumerate(self) -> (isize, T)`；
3. **条件循环**：`while cond { ... }`；无限循环统一写 `while true { ... }`（编译器静态识别，享有与专用 `loop` 等同的到达性分析与 `never` 推导——其 MIR 等价性为**目标值（待实测）**）；
4. **标签跳转**：循环标签写为 `:outer for ...` / `:outer while ...`，跳出或继续写 `break :outer` / `continue :outer`；
5. **循环不变式与停机测度（`invariant` / `decreases`）**：`while` 与 `for` 循环头在条件或迭代源之后、循环体 `{` 之前可附零条或多条 `invariant <expr>` 与至多一条 `decreases <expr>, ...`（`decreases` 为上下文关键字；循环头子句之间及循环头与 `{` 之间由解析器吸收换行，见 [`R14 §1.4`](./14_grammar_reference.md) 与附录 A；重复 `decreases` 或空列表报 `E0105`）。每条 `invariant` 在循环体作用域内（`for` 含迭代绑定，`while x is P` 含模式绑定）必须定型为 `bool`，`decreases` 列表每一项必须定型为整型（否则报 `E0345_TYPE_MISMATCH`）；所有循环 `invariant` / `decreases` 表达式必须纯且无副作用、不得使用 `result` 或 `old(...)`（违者报 `E0801_IMPURE_SPEC_EXPR`）。在普通 `jenny check` / `run` / `build`（`jrt` 与 C99 后端）中，循环 `invariant` / `decreases` 与 `@verify` / `@trusted` 一并在代码生成阶段完全透明擦除、零运行期开销，供独立形式化验证通道（`jenny verify`）消费。

迭代冻结与三态遍历的语义权威（冻结公理、`for own` 消费移交、提前 `break` 的剩余元素析构）为 [`R08 §4.4`](./08_ownership_and_borrowing.md)–[`§4.5`](./08_ownership_and_borrowing.md)。

### 3.2 `guard` 提前返回

- `guard cond else { ... }`：`else` 块必须以 `return` / `break` / `continue` / `raise` 发散（`never` 收口）；发散性按 §1.2 语法级终止性六条判定，不发散报 `E0338_GUARD_ELSE_NOT_DIVERGING`；
- `guard x is Pattern else { ... }`：解构绑定延续到 `guard` 之后的整个剩余作用域，绑定语义见 §4.3。

### 3.3 不设 `defer`

一切资源清理 100% 收口于 `fn drop(own self)` 的 RAII 级联析构（[`R08 §3.2`](./08_ownership_and_borrowing.md)）——同一语义只保留一种写法，且避免 `defer` 在循环体内的误用陷阱。

---

## 4. 模式匹配与 `guard` / `if is`

### 4.1 模式语法全集、裸标识符消歧与类型头规则

模式产生式以 [`R14 附录 A`](./14_grammar_reference.md) `Pattern` / `PatternList` / `FieldPatternList` 为单一真值源：

- 通配 `_`、字面量模式（含字符串字面量，求值序见 [`R02 §3.2`](./02_type_system.md)）、`null` 模式；
- **绑定模式与裸标识符消歧**：裸标识符 `v`、显式 `val v`、消费 `own v`（§4.3）。**单个裸标识符恒按绑定模式消歧**，含 `.` 的才是变体 / 类型路径；裸标识符 `v` 与 `val v` 完全等价，均引入默认绑定，`own v` 才是消费绑定；
- 变体模式：`E.A(v)`（位置负载）、`E.A { field, other: p }`（具名负载，支持字段名简写或 `名: 子模式`）；
- **元组模式与分组模式**：`(p0, p1, …)`（至少两项，按分量位置递归匹配元组类型 `(T0, T1, …)`，元数不符报 `E0319`，非元组 / 引用壳分别报 `E0345` / `E0216`）与单元素分组模式 `(p)`（透明分组，不构一元组）；空 `()` 不是模式，解析期报 `E0105`；
- 可空 / 结果构造模式：`some(p)` / `ok(p)` / `err(p)`（`some` / `ok` / `err` 为模式位与构造表达式位上下文关键字，详见 [`R14 §1.2`](./14_grammar_reference.md)）。

**判空的前置类型**：`some(...)` 模式与 `null` 模式（`x is null`、`match` 的 `null` 臂）严格要求被测表达式的静态类型是可空类型 `U?`（含可空引用 `heap? U`、`gc? U`、`handle(own)? U` 等）；`== null` / `!= null` 另允许用于三类内建可空指针（`arena` 族、弱柄 `handle U` 与托管弱引用 `gc(weak) U`，C15 布尔判等、不做类型窄化），但对内建可空指针写 `is null` / `match ... { null -> ... }` 报 `E0345_TYPE_MISMATCH`（提示改用 `== null` / `!= null`）；被测表达式是非空类型或裸类型形参 `T` 时统一报 `E0345_TYPE_MISMATCH`（要判空的泛型写 `T?`）。类型层规则见 [`R02 §6`](./02_type_system.md)。

**模式类型头相容**：`match`、`if is`、`guard is` 与 `val` 解构中的结构 / 变体模式，其类型头须与被测位置的静态类型相容（先展开双方类型别名，按声明身份比较，跨包同名异源类型不相容，见 [`R02 §1.4`](./02_type_system.md) 第 1 条），不相容报 `E0345_TYPE_MISMATCH`：

1. **显式泛型实参**：模式头显式写出泛型实参（如 `Box<bool> { v }`、`Opt<bool>.V(k)`）时，实参须与被测类型的泛型实参一致，否则报 `E0345`；省略泛型实参按被测类型实例推导；
2. **错误与错误联合**：被测类型为 `AnyError` 时只允许匹配具名 `error` 变体，匹配结构体或普通枚举报 `E0345`；`T ! (E1 | E2)` 的 `err(...)` 子模式只允许匹配该联合内的成员错误变体（含 `AnyError` 成员放行具名 `error` 变体），其余报 `E0345`；
3. **泛型形参**：裸类型形参 `T` 与类型集约束形参（如 `T: Ints`）按定义处检查，作被测值直接匹配具体结构 / 变体模式报 `E0345`（[`R02 §1.4`](./02_type_system.md) 第 4 条）；
4. **引用壳与 `dyn`**：`heap` / `arena` / `borrow` / `handle` / `gc` 等存储与借用壳的模式匹配见 [`R08 §2.3.1`](./08_ownership_and_borrowing.md) 第 5 条与 `R12 §2`；`dyn Trait` 向下转型与限定变体拒绝见 [`R03 §2.3`](./03_traits_and_generics.md)。

**结构体的恒真类型测试**：被匹配位置的静态类型就是结构体 `R` 时，`is` / `match` / `guard` 里的裸 `R`（文法里单个裸标识符恒为绑定模式，此处为名字恰与类型同名的绑定）与空记录 `R {}` 是恒成立的类型测试，没有可解构的内容，报 `E0319_PATTERN_SHAPE_MISMATCH`，提示去掉这次测试或写出字段 `R { a }` 解构。嵌套位置（字段模式 `inner: R {}`、变体载荷 `E.P(R {})`）按该位置的静态类型同判。`match` 臂顶层单独写的 `R` 仍按绑定名，与类型同名报 `E0316`；`dyn` 向下转型只收 `R(v)`；被匹配值是泛型 `T`、枚举或 `dyn` 时静态类型不是 `R`，不在此列。

**模式形状规则**：具名字段变体（`Rejected { reason, parent }`）只能用字段模式解构，元组变体只能用位置模式；形状不符（位置模式套具名变体、字段模式套元组变体、位置模式个数与声明不符）报 `E0319_PATTERN_SHAPE_MISMATCH`。

### 4.2 `match`：穷尽性与值表达式

- `match` 必须**穷尽**（编译期检查 `E0337_NON_EXHAUSTIVE_MATCH`；`_` 通配或**不可反驳绑定臂** `n -> …` 收口）；严禁 `if let` 旧语法。**带 `if` 守卫的臂一律不计入穷尽**——穷尽判定只看未加守卫的臂。按被匹配值类型分域判定：
  - **有限域可枚举**：枚举须覆盖全部变体；`T?` 须 `some(…)` + `null` 两臂；`T ! E` 须 `ok(…)` + `err(…)` 两臂；`bool` 须 `true` + `false` 两臂；结构体为单构造域，未加守卫的同型解构臂即穷尽；
  - **非有限域或已知不可枚举**（标量整型 / 浮点 / 字符、`str` / `String` / `literal`、切片 / 元组 / 数组 / 函数 / `dyn` / 引用构造器、内建名义类型）：必须由 `_`、裸绑定臂或**全不可反驳子模式的无守卫元组臂**（如 `(a, b) -> …`、`(_, _) -> …`，保守不做乘积域穷尽性）收口；
  - **被匹配值类型在本处不可见**（未解析 / 导入类型）：免报。
- `match` 臂形式为 `Pattern [if guard_expr] -> (Expr | Block)`（臂分隔符为 `->`，与闭包单行体 `=>` 区分；作为值表达式时各臂类型必须一致）：

```jenny
pub enum NetEvent {
    Connected,
    Ping(i64),
}

pub fn describe_event(ev: NetEvent) -> str {
    val desc: str = match ev {
        NetEvent.Ping(ms) if ms > 1000 -> "slow"
        NetEvent.Ping(_) -> "ok"
        _ -> "other"
    }
    return desc
}
```

### 4.3 绑定语义

`match` / `if x is P` / `guard x is P else` 三处引入的解构绑定，其所有权语义统一由 [`R08 §4`](./08_ownership_and_borrowing.md) 借用绑定演算规定：

- 默认（裸标识符 / `val` 标记）按载荷特征四分流（[`R08 §4.1`](./08_ownership_and_borrowing.md)）：`UniqueMove` 载荷为**借用绑定**，类型不变、状态 `Borrowed(host)`、三禁忌（禁 `own` / 禁 `mut` / 禁逃逸），宿主在对应分支 / 表达式求值期间锁定；`TrivialCopy` 载荷按值拷贝、`SharedValue` 载荷自动 `retain`，二者是独立新值，不锁宿主；视图载荷按位复制，`Origin` 继承宿主；
- **`own` 标记 = 消费型模式绑定**（如 `if msg is Message.Data(own buf)`）：获得完整所有权，合法前提是该位置的值本身可消费；
- **`&&` 链绑定传递与 `own` 作用域限制**：`x is P(v) && v.field > 0` 中左侧绑定向右侧传递（[`R14 §1.5`](./14_grammar_reference.md) 第 10 级）。左侧是 `own` 绑定（`x is P(own v) && …`）时，右侧只按只读借用使用 `v`，整个条件为真才移出（[`R08 §4.3`](./08_ownership_and_borrowing.md)）。`own` 绑定只能写在有作用域的位置：写在 `||` 的操作数里、`!` 下面、值位置或 `match` 臂守卫里的 `is` 没有作用域，报 `E0211`。

### 4.4 `if is` / `guard is` 与 `is TypePath { ... }` 字段模式消歧

**`is TypePath { ... }` 字段模式与块起始的解析消歧规则**：

1. **`guard` 条件位**：在 `is TypePath` 后出现的 `{ ... }`，凡按字段模式语法成立即无条件采纳为字段模式（`else` 已显式分隔分支块）；
2. **`if` / `while` 条件位**：仅当 `{ ... }` 解析为**非空** `FieldPatternList`、其闭合 `}` 后紧跟 `{`、`&&`、`||` 或 `)`，且整体条件最终仍接分支块 `{` 时才采纳为字段模式，否则 `{` 回退解释为分支块起始（与 [`R14 §1.4`](./14_grammar_reference.md) 对齐）。

示例：

```jenny
pub error NetError { Malformed }

pub struct Node {
    pub id: i64,
    pub next: heap? Node,
}

pub enum Packet {
    Data(i64),
    Empty,
}

pub fn handle_packet(node: Node, pkt: Packet) -> i64 ! NetError {
    var acc: i64 = 0
    if node.next is some(p) {
        acc += p.id
    }
    guard pkt is Packet.Data(payload) else {
        raise NetError.Malformed
    }
    return acc + payload
}
```

---

## 5. 闭包三轨

### 5.1 零隐式捕获铁律（`E0212`）与捕获项全集

闭包统一用 `fn` 关键字（避免与 `|` / `||` / `|>` 冲突）。**未写 `[...]` 的闭包强制零捕获**（纯函数，`env_ptr = NULL`）；引用外层变量而未声明即报 `E0212_IMPLICIT_CLOSURE_CAPTURE_FORBIDDEN`，修复建议提示补齐 `fn[k](...)`。

**闭包参数类型可省略的唯一情形**：闭包字面量**直接作为实参**、且对应形参（含 `|>` 注入后的形参）是已知的函数接口类型时，参数类型由该接口类型逐位给出，可以省略；其余位置（绑定到变量、作返回值、存入字段）必须写全。期望类型只来自被调函数的形参类型，不来自返回值或后续使用。

| 捕获语法 | 语义 | 外层变量状态 | 允许轨道 |
| :--- | :--- | :--- | :--- |
| 无 `[...]` | 零捕获纯函数 | 无 | `fn` / `heap fn` / `gc fn` |
| `fn[v](...)` / `fn[k = expr](...)` | 只读借用捕获 | `v` 在闭包存活期锁定为借用（[`R08 §4.6`](./08_ownership_and_borrowing.md)） | 仅栈轨 `fn`（禁逃逸，`E0205`） |
| `fn[mut w](...)` | 可变借用捕获 | 要求 `var w` 且 `σ(w) = Alive`，闭包存活期独占锁定 | 仅栈轨 `fn`（禁逃逸，`E0205`） |
| `fn[copy k](...)` / `fn[copy alias = expr](...)` | 按值拷贝捕获，要求 `TrivialCopy(k) ∨ SharedValue(k)`（后者织入 `retain`）；不满足（含视图）报 `E0225_COPY_CAPTURE_NOT_COPYABLE`；只读借用捕获 `fn[k = expr]` 的初始化器为右值时按语句级临时封锁处理（[`R09 §3.5`](./09_views_and_origin.md)，`E0207`） | 与外层彻底解耦，不构成借用绑定 | 全部轨道 |
| `fn[own p](...)` | 所有权移入捕获（要求 `UniqueMove` 或值结构体；`gc fn` 下须满足 `¬TreeOnly(p)`，违者报 `E0335`，随闭包环境销毁合成析构、体内视同成员禁再次移出） | `p` 立即置 `Moved`；闭包销毁时级联 `drop` | `heap fn` / `gc fn`（`arena × fn` 见 [`R02 §8`](./02_type_system.md)，报 `E0304`）；**`v0.4` 并发受控例外**：直接作为实参传给 `FiberScope.spawn_local` / `spawn_parallel` 的闭包字面量允许 `own` 捕获，环境随投递移入子任务帧（[`C01 §4`](../candidate/01_concurrency_and_fiber.md)），`spawn_parallel` 要求 `own` 捕获项 `Send` |

**`gc fn` 捕获显式化规则**：与 `new heap fn` 完全对齐——`new gc fn[...]` **只收 `[copy x]`（`TrivialCopy ∨ SharedValue`，含 `gc T` 与 `gc(weak) T`，其中 `gc T` 捕获即 `rc++`、闭包销毁时 `rc--`）与 `[own v]`（`¬TreeOnly(v)`，违者报 `E0335`）**；在 `new gc fn` 上裸写 `[x]`（即使 `x: gc T`）一律按栈借用捕获报 `E0205_STACK_CLOSURE_ESCAPE`。

**捕获借用绑定时的环境存储**：被捕获的名字本身是借用绑定（`for` 元素、模式绑定）时，闭包环境存的是该绑定**所借位置**的地址（对被借元素再借用），而不是绑定槽的地址——绑定槽可能位于更短命的帧上且每轮迭代被覆盖。此规则对全部栈闭包成立，与 [`R08 §4.3`](./08_ownership_and_borrowing.md) “借用绑定的 `Origin` 追溯到宿主”一致。

### 5.2 多级嵌套捕获四公理

1. **逐层显式接力**：内层闭包只能捕获直接外层作用域已有的变量；需要更外层变量时，中间层必须在自己的 `[...]` 中接力——每层闭包头部的 `[...]` 都是其环境结构体字段的完整清单；
2. **权限单调递减与重借用**：`Perm(L2, v) ≤ Perm(L1, v)`；`[v]` / `[copy v]` 之内不能再 `[mut v]`（违者 `E0106`）；`[mut v]` 之内 `[mut v]` 构成栈上重借用，内层存活期冻结外层直接访问；
3. **`[own p]` 宿主成员绑定（消灭 `FnOnce` 分裂）**：`own p` 绑定在闭包对象自身生命周期上（随闭包销毁而 `drop`）；在闭包体内 `p` 视同成员字段，允许内层栈闭包按 `[p]` / `[mut p]` 借用，但**静态禁止在可重入闭包体内 `own p` 将其单独移出（`drop p` 同理）**；单次消费范式为捕获可空槽位 `heap? T` 并在体内 `if slot.take() is some(p) { ... }`；
4. **字段捕获初始化器**：方法内捕获 `self` 的字段用 `[copy limit = self.limit]` 显式别名，不冻结整个 `self`。

### 5.3 签名擦除、三轨 ABI 与正例

- `fn[...](...)` 是**值构造语法**；`fn(A) -> B` 是**函数接口类型**。接收方高阶函数的形参签名**永远不写 `[...]`**；接口类型的参数可带模式、不写名字，如 `fn(mut FiberScope) -> void ! TaskError`。函数接口类型必须**完全一致**：元数、形参类型、模式、返回类型、错误规格均须相同，嵌套的 `fn` 同样适用。`fn(T)` 与 `fn(own T)`、`fn(mut T)` 互不相同，赋值、传参、返回、`if` 和 `??` 各臂都不做转换，不符报 `E0345`。`heap fn` 与栈 `fn` 适用同一条规则。
- **子类型适配**：`heap fn(A) -> B <: fn(A) -> B`（独占堆闭包可自动借用上行为栈接口）；`gc fn(A) -> B` 保持托管类型传递，禁止脱壳或经 `*f` 借出擦除为栈接口 `fn(A) -> B`（一律报 `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`，见 [`R03 §2.1`](./03_traits_and_generics.md)、`R13 §8`）。

| 接收方形参类型 | 意图 | 可传入的闭包值 | 物理布局（结构性事实） |
| :--- | :--- | :--- | :--- |
| `f: fn(A) -> B` | 仅调用期同步执行，绝不逃逸存储 | 零捕获 `fn(...)`、栈借用 `fn[a, mut b](...)`、`new heap fn[...]`（自动借用）；严禁 `gc fn` 及 `*gc_fn`（`E0215`） | `2P`（64 位 16B）`{ env, call }` |
| `own f: heap fn(A) -> B` | 接管唯一所有权，跨线程发送或延后销毁 | 零捕获 `fn(...)`、`new heap fn[own p, copy k](...)`；严禁栈借用闭包（`E0205`） | `3P`（64 位 24B）`{ env, call, drop_fn }` |
| `f: gc fn(A) -> B` | 多所有者共享保存回调 | 零捕获 `fn(...)`、`new gc fn[copy k, copy h](...)`、`new gc fn[own p](...)`（`¬TreeOnly(p)`，违者 `E0335`）；严禁裸捕获（`E0205`）、栈借用闭包与 `heap fn` | `2P`（64 位 16B）`{ gc_env, call }` |

> **L2 性能目标**：栈轨闭包环境在调用方栈帧构造、传参零堆分配为**目标值（待实测）**。`2P` / `3P` 物理布局为结构性 ABI 事实，不属于性能主张。

```jenny
pub fn for_each_item(xs: []i64, action: fn(i64) -> void) -> void {
    for i in 0..xs.len() { action(xs[i]) }
}

pub fn sum_filtered(xs: []i64, min_val: i64) -> i64 {
    var total: i64 = 0
    for_each_item(xs, fn[min_val, mut total](x: i64) -> void {
        if x >= min_val { total += x }
    })
    return total
}

pub struct ImageBuffer {
    pub bytes: i64,
}

pub fn send_raw(buf: heap ImageBuffer, retry: i64) -> bool {
    return buf.bytes > 0 && retry >= 0
}

pub fn make_uploader(own buf: heap ImageBuffer, retry: i64) -> heap fn() -> bool {
    return new heap fn[own buf, copy retry]() -> bool {
        return send_raw(buf, retry)
    }
}
```

### 5.4 栈闭包禁逃逸（`E0205`）与 `fn` 形参口径

含借用捕获的闭包是栈绑定视图（`IsView` 为真），服从 [`R09`](./09_views_and_origin.md) 全部视图公理：不得 `return`、不得存入容器、不得赋给比源长寿的绑定（违者报 `E0205_STACK_CLOSURE_ESCAPE`）。**类型层 `fn(A) -> B` 一律视为可能含借用捕获（零捕获豁免只在构造点判定）；任何 `fn(A) -> B` 形参只覆盖本次调用，被调方不得将其 `return` 或存入外部位置**（细则见 [`R09 §1.1`](./09_views_and_origin.md)）。

---

## 6. 管道操作符与生成器门禁边界

### 6.1 管道操作符 `|>`

左结合，将嵌套调用转为从左到右的数据流：

1. **第一参数注入**：`x |> foo()` ⟹ `foo(x)`；`x |> bar(a, b)` ⟹ `bar(x, a, b)`；
2. **`_` 占位符**：`x |> write_to(stream, _, timeout)` ⟹ `write_to(stream, x, timeout)`；每个 `|>` 右侧最多一个 `_`（左侧只求值一次），多于一个报 `E0113_PIPE_MULTIPLE_PLACEHOLDERS`；`_` 只在右侧调用的顶层实参位是占位，嵌套调用的实参里或管道之外的 `_` 不是值，报 `E0347_UNDECLARED_NAME`。

`|>` 右侧必须是调用形态（[`R14 附录 A`](./14_grammar_reference.md) `PipeRhs`），实参可带 `_` 占位符或具名标签。

**脱糖后的参数模态**：脱糖之后的模态判定与直接调用遵循同一规则——`own` 不合成；因 `mut` 无法写在管道左端，当目标形参声明为 `mut` 时由检查器合成 `mut`，此为唯一例外。

```jenny
pub struct Entry {
    pub active: bool,
    pub score: i64,
}

pub fn boost(e: Entry, delta: i64) -> Entry {
    return Entry { active: e.active, score: e.score + delta }
}

pub fn add_bonus(bonus: i64, e: Entry) -> Entry {
    return Entry { active: e.active, score: e.score + bonus }
}

pub fn apply_step(e: Entry, f: fn(Entry) -> Entry) -> Entry {
    return f(e)
}

pub fn pipe_demo(raw: Entry) -> i64 {
    val final_entry: Entry = raw
        |> boost(10)
        |> add_bonus(5, _)
        |> apply_step(fn(e: Entry) => Entry { active: e.active, score: e.score * 2 })
    return final_entry.score
}
```

（上例 `fn(e: Entry) => expr` 为单行闭包简写，等价于 `fn(e: Entry) -> T { return expr }`；当闭包直接作已知函数接口形参的实参时亦可省略参数类型，见 §5.1。）

**急切 / 惰性裁定**：

- **`std` 容器的 `map` / `filter` 等为急切求值**：逐层构造中间集合，中间产物为普通局部容器，按词法 LIFO 析构——析构时点可推导、可观察；
- **惰性流由 `iter fn` 管道承担**（§6.2，`iter fn` 调用可作为 `|>` 链的流源原位展开，当前流源位处于 `E0109` 门禁）；
- 中间集合若元素为视图，容器视图传染、缓冲归属与 `Origin` 并集传播规则归 [`R09`](./09_views_and_origin.md)。

### 6.2 生成器 `iter fn` / `yield` 原位展开语义与门禁边界

**现行与门禁边界**：内建容器 / 区间上的 `iterate()`、`enumerate()`、`into_iterate()`（[`R17 §4`](./17_builtins_registry.md) 形态列登记 `iter` 的条目）与用户 `.jn` 自定义的自由 `iter fn`、固有 `impl`（含泛型 `impl<T>`）`iter fn` 及 `yield` 语句均**现行可用**（向官方 `std` 与全部用户包同步开放）；以下子形态按首版门禁继续受控：

- **解析期禁止（报 `E0105_PARSE_ERROR`）**：`trait` 声明与 `impl Trait` 中的 `iter fn`、带 `! ErrorSpec` 错误通道的 `iter fn`（`IterReturnSpec` 不含 `!`；需逐项报错误时令产出元素类型为 `T ! E`）、以及 `@spin iter fn`；
- **首版模态与管道门禁（报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`）**：`iter fn (mut self, ...)`、非接收者 `mut`/`own` 形参（首版仅开放只读 `self`、`own self` 接收者与默认只读形参），以及 `<iter-call> |> ...` 惰性流管道源位。

#### 6.2.1 语法、语境门禁与递归/深度硬上限

`iter fn` 由 `IterFnDecl` 声明（[`R14 附录 A`](./14_grammar_reference.md)），函数体内可使用 `yield expr`（`YieldStmt`）与无值 `return`（提前结束序列；写带值 `return expr` 报 `E0345_TYPE_MISMATCH`）：

```jenny
struct Seq<T: NonView> { data: Vec<T> }

impl<T: NonView> Seq<T> {
    pub iter fn items(self) -> T {
        for i in 0..self.data.len() {
            yield self.data[i]
        }
    }
}
```

- **`yield` 语境门禁（`E0120_YIELD_OUTSIDE_ITER_FN`）**：`yield` 仅允许出现在 `iter fn` 函数体顶层及其常规控制流（`if` / `match` / `while` / `for`）内；出现在普通 `fn`、嵌套闭包体 `fn(...) { ... }` 或契约表达式内一律报 `E0120`；
- **受限块禁 `yield`（`E0229_YIELD_IN_RESTRICTED_BLOCK`）**：严禁 `yield` 词法嵌套于 `mask [...] { ... }`、`uncheck(...) { ... }` 或 `rcheck(...) { ... }` 受限块内部（防原位展开将调用方循环体包入效果消解区或守卫区，另见 [`R04 §5`](./04_errors_and_effects.md)）；
- **禁止递归环与嵌套展开上限（`E0354_ITER_FN_RECURSION_OR_DEPTH`）**：编译器对全部 `iter fn` 建有向调用依赖图 $G_{\text{iter}}$（涵盖直接调用与协议隐式 `iterate` / `into_iterate`）；存在直接自递归或互递归环，或非递归静态嵌套展开深度超过 **`MAX_ITER_INLINE_DEPTH = 16`** 时报 `E0354`。

#### 6.2.2 核心裁定：`iter fn` 调用是原位展开的语法构造，不是值

1. **不可逃逸与位置受限**：`iter fn` 的调用表达式**不产生值、无类型**，不能赋给变量、不能作为参数或返回值、不能存入容器。它只能出现在：(a) 借用 `for ... in <iter-call>`（针对无 `self` 或只读 `self` 的 `iter fn`）与消费 `for own ... in own <iter-call>`（针对 `own self` 消费 `iter fn`）的直接迭代源位置；(b) `|>` 惰性管道左端流源位置（当前受 `E0109` 门禁）。出现在其他任何位置静态拒绝，报 `E0349_ITER_CALL_NOT_VALUE`；禁止将借用 `iter fn` 调用作消费式遍历迭代源、或将消费 `iter fn` 缺 `own` / 配双绑定使用（报 `E0211`）；禁止括号或条件表达式包裹迭代源（报 `E0349`，见 §2.7 例外 2）；
2. **假设-保证双边契约与两档结构化展开**：
   - **定义侧契约**：检查器将每条 `yield` 抽象为一次不透明同步调用并建立 CFG 分叉（正常恢复边 + 提前退出按 LIFO 逆序析构全部活跃局部与消费态 `__iter_self` 残余槽位边），在定义模块独立完成 100% 静态检查（允许 `pub iter fn` 读取本结构体私有字段并调用本模块私有辅助函数）；
   - **调用侧契约与卫生展开**：调用点强制履行借用冻结（本地/独占走 [`R08 §4.4`](./08_ownership_and_borrowing.md)，经 `gc` 共享边走 [`R13 §8.5`](./13_gc_and_managed_heap.md) 整段 `KB` 读守卫，视图产出经 `gc` 路径走 [`R13 §8.1`](./13_gc_and_managed_heap.md) `E0215`）；后端基于已解析唯一符号身份（`SymbolId`）执行卫生展开，零变量名捕获；
   - **两档展开策略**：单 `yield` 站点（$m = 1$）直接原位内联调用方循环体；多 `yield` 站点（$m \ge 2$）将调用方循环体外提为唯一一份不可逃逸局部函数，经无冲突控制码（`0` 继续、`1` 本层 `break`、`2` 外层 `return`/`raise`/`?`、`3 + 2k` 外层 `break :outer`、`4 + 2k` 外层 `continue :outer`）与嵌套逐层转译分派，严禁跨块回跳，取消站点个数人为上限；
3. **跨 `yield` 资源的析构时点**：`iter fn` 体内跨 `yield` 存活的 `NeedsDrop` 局部量，其析构时点等于展开后等价代码的词法作用域出口，保持确定性 RAII；
4. **提前退出与可恢复故障清理序**：消费者在 `for` 体内执行 `continue`、`break`、`break :outer` / `continue :outer`、`return` / `raise` / `?` 或运行期触发可恢复故障时，清理严格按嵌套作用域链 $\text{Scope}_{\text{body}} \to \text{Scope}_{\text{yield\_bind}} \to \text{Scope}_{\text{iter\_inner}} \to \dots \to \text{Scope}_{\text{iter\_root}}$ 逆序 LIFO 执行；消费迭代 `__iter_self` 精确析构剩余未产出槽位且 `DropEff` 自动计入调用方；`iter fn` 体内无值 `return` 仅结束当前序列、不触发外层调用方返回；
5. **一元 vs 二元负载分流与 `for` 协议**：
   - **借用 `iter fn`（无 `self` 或只读 `self`）**：若声明返回类型在泛型代入与别名展开前语法写成顶层二元组 `-> (A, B)`，体内全部 `yield` 须为二元形态 `yield (e1, e2)`（不构造运行期元组对象），调用点须双绑定 `for k, v in ...`（单绑定报 `E0345`）；其余均为一元 `yield e`；
   - **消费 `iter fn (own self)`**：统一按一元载荷处理，返回 `-> (K, V)` 时产出拥有型元组值 `yield (own a, own b)`，调用点写 `for own (k, v) in own c` 或 `for own pair in own c`（亦支持显式 `for own pat in own c.drain(...)`）。

#### 6.2.3 `yield` 与 `yield own` 的绑定规则

- **借用生成器（无 `self` 或只读 `self`）**：`yield expr` 产出的元素在消费者侧按 [`R08 §4.1`](./08_ownership_and_borrowing.md) 四分流接收（`UniqueMove` 为只读借用绑定，三禁忌适用）；**严禁写 `yield own`**（违者报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**）；
- **消费生成器（`own self`）**：
  - 当操作数为拥有型**具名位置**且类型为 `UniqueMove`、`SharedValue` 或未定泛型形参 `T` 时，**必须**显式写 **`yield own item`**（漏写 `own` 报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**）；
  - 当操作数为具体 `TrivialCopy` 具名位置、视图或任意**右值临时量**（如函数返回值 `make()`、结构体构造、元组构造 `(own entry.key, own entry.val)`、字面量）时，**直接写 `yield expr`**，不写外层 `own`（多写外层 `own` 报结构化警告 **`W0203_REDUNDANT_OWN`**）。

---

## 7. 语言铁律速查

| 序号 | 铁律 | 权威章与诊断码 |
| :-: | :--- | :--- |
| 1 | 严禁 `&T` / `&mut T` / `&self` / `&mut self` / `&heap T` / `&gc T`；参数与接收者默认只读借用，原地修改写 `mut`，接管所有权写 `own` | [`R08 §2`](./08_ownership_and_borrowing.md)、[`R14 §1.3`](./14_grammar_reference.md)（`E0101`） |
| 2 | 严禁旧式视图结构体声明与任何 `<'a>` 生命周期 / 品牌标注（无任何例外） | [`R09 §1`](./09_views_and_origin.md)、[`R14 §1.3`](./14_grammar_reference.md)（`E0105`） |
| 3 | 严禁 `? :` 三元运算符（条件取值用 `if` 值表达式）；严禁 `++` / `--`（改写为独立语句 `i += 1`） | §2.1、[`R14 §1.3`](./14_grammar_reference.md)（`E0105`） |
| 4 | 严禁 `let` / `if let`（统一 `val` / `var` / `if x is Pattern`） | §1.1、§4.4、[`R14 §1.3`](./14_grammar_reference.md)（`E0102`） |
| 5 | `if` / `match` 是值表达式；具名函数与多行闭包返回非 `void` 时所有出口必须显式 `return` | §1.2、§2.1（`E0336`） |
| 6 | 编译期条件分支统一使用 `@spin if`（取代预处理器条件编译）；编译期纯值求值归 `const fn` / `const { ... }`，元编程纺纱统一 `@spin` | §2.6、[`R19`](./19_comptime_and_spin.md)、[`R14 §1.3`](./14_grammar_reference.md) |
| 7 | 闭包零隐式捕获；接收方函数接口签名永不写 `[...]` | §5.1、§5.3（`E0212`） |
| 8 | 赋值仅为独立语句，不可嵌套于值表达式 | [`R14 §1.5`](./14_grammar_reference.md)（`E0105`） |
| 9 | 具名错误必须使用 `pub error` 声明，普通 `enum` 严禁用于 `T ! E` / `raise` | [`R02 §5`](./02_type_system.md)、[`R04 §1`](./04_errors_and_effects.md) |
