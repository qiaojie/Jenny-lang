# 声明处类型可见提案：结果类型本行可见，字面量按上下文约束定型

> **状态**：**修订稿 v3**（2026-10-25，v2 按 [`./surface_proposals_revision_plan.md`](./surface_proposals_revision_plan.md) 处置两轮评审，v3 按其 §8 处置复审 Round 2），待用户针对 v3 改动点复核后通过实施闸口。方向与细节已于 2026-10-24 拍板（§10），修订内容见 §11。实施前不改现行规范与编译器。
> **动因**：① 规范没有规定整数 / 浮点字面量的类型（core/01、next/00 只有 `IntLit` / `FloatLit` 的词法），`val x = 42` 的类型无规则可依，属“隐式可以，规则必须写全”（AGENTS.md §3.2 第 1 条）的缺口；② 用户裁定：作为 AI 原生语言，不必为少打几个字设默认类型，**定义变量和创建对象时要写明类型**，以减少模型对类型的臆测。
> **关联**：[`./new_expression_proposal.md`](./new_expression_proposal.md)（`new` 结果类型 §2.2）；[`./dot_path_unification_proposal.md`](./dot_path_unification_proposal.md)（名字解析，规则一判定依赖它）；[`./drop_statement_proposal.md`](./drop_statement_proposal.md)。
> **A/B/C 取舍**（AGENTS.md §4 第 1 条）：偏 A 中“模型少犯错”的一面——多写少量标注，换取声明处类型无需推理；B 中性；C 无关。Token 代价按 L2 纪律为“目标：影响可忽略（待实测）”。
> **诊断码**：只给诊断名称；码号按修订计划 D10 在注册表建立后分配（定型类归 `E03xx`）。

---

## 1. 规则一：结果类型本行可见

`val` / `var` 绑定的类型必须**在声明这一行看得见**：要么写类型标注，要么初始化式是**名义构造**——其结果类型完整写在初始化式里。

**名义构造**（免标注）：

1. struct / 变体记录字面量：`Point { x: 1, y: 2 }`、`NetEvent.Message { sender: s, payload: own b }`；
2. 变体构造：位置变体 `NetEvent.Ping(1)`、单元变体 `NetEvent.Connected`——判据是该路径**经名字解析为枚举 / 错误变体**，不是“首段为类型名”（`Limits.MAX` 这类关联常量、`Type.func()` 静态函数都不算）；
3. 类型构造 `T { 值 }`：`i64 { 42 }`，`T` 限 `ConstructableScalar`（§3）；
4. 数组构造 `[N]T { … }`：`[3]i64 { 1, 2, 3 }`、`[256]u8 { fill: 0 }`（§3）；
5. `new <类型头> <名义构造>`：`new heap Packet { … }`、`new heap i64 { 42 }`、`new stack [n]u8 { fill: 0 }`；`new arena(mut a) …` 仅当 `a` 的声明类型写为不带品牌的 `BumpArena` 时免标注——`a: BumpArena<'a>` 时结果为 `arena('a) V`，`'a` 不在本行，**必须标注**（修订计划 §8.2 E2；new 提案 §3.3）；`a` 为模式或 `for` 绑定、声明处未写类型时同样须标注；
6. 签名完整写出的闭包字面量：`fn(x: i64) -> i64 => x + 1`（形参与返回类型均写明）。

**泛型名义构造须写全泛型实参**（修订计划 §8.2 E3）：第 1、2、5 条的构造头若是泛型 struct / 枚举，免标注的前提是本行写出全部类型实参——`val b = Box<i64> { value: 1 }`、`val h = new heap Box<i64> { value: 1 }`、记录变体 `val m = Msg<i64>.Data { body: 1 }`。泛型枚举的位置变体与单元变体（`Maybe.Some(1)`）是表达式位置路径，在其中写类型实参属附录 B.2 第 6 条（表达式位置泛型实参）的范围，本提案不开放，故这两种须标注：`val e: Maybe<i64> = Maybe.Some(1)`。省略实参（`Box { value: i64 { 1 } }`）时结果类型 `Box<i64>` 不在本行，须标注 `val b: Box<i64> = Box { value: 1 }`；此时实参由标注提供，不从字段推导。

**须标注**：变量引用（含 `own x`）、普通函数调用、静态函数调用、关联常量、运算表达式、`if` / `match` 表达式、裸字面量、`new` 作用于非名义构造（`new heap own p`、`new heap Vec.new()`）。

```jenny
val gross: i64 = quantity * unit_cents          // 运算结果：须标注
val resp: Response = http.get(url)?             // 函数返回：须标注
val buf: Vec<u8> = Vec.new()                    // 静态函数：须标注
val p = new heap Packet { id: 1, ttl: 64 }      // 名义构造：免标注
val q: heap Packet = new heap own p             // new 作用于变量：须标注
val e = RingError.BufferFull                    // 变体构造：免标注
val x = 42                                      // ❌ DECL_TYPE_NOT_VISIBLE
```

**判定方式**：语法形态 + 名字解析（区分变体与关联常量、静态函数；泛型构造头是否写全实参；`new arena` 的 `a` 解析到的绑定其声明类型是否写为不带品牌的 `BumpArena`），**不需要类型推导**。名字解析由路径分隔符提案引入的作用域表提供。操作数与标注类型是否匹配是普通类型检查，不属本规则。

**`static`**：规则同样适用，但现行 next/00 附录 A 没有 `static` 声明产生式（只在 next/02 散文中出现），随 `StaticDecl` 产生式补入时一并生效；登记为文法缺口。

### 1.1 不受本规则约束的绑定

这些绑定的类型由被解构 / 被遍历的值决定，而那个值的类型已在它自己的声明处写明：

- 模式绑定：`if x is some(v)`、`match` 分支、`val (a, b) = pair` 解构、`catch e` 绑定；
- `for x in v` 的元素变量；
- 函数形参与字段：本来就必须写类型；
- 闭包形参：随所在签名定型，另由审计第 3 批“无类型闭包参数”一项裁定。

**循环变量标注**：`ForStmt` 扩展为逐变量可选标注——`for i: i64 in 0..10`、`for own k: K, own v: V in own m`。纯字面量区间必须写标注（§2.1 第 13 条），其余情形可选。

## 2. 规则二：字面量按上下文约束定型，不设默认类型

表达式中的字面量不写类型；类型由上下文约束求解得出。**没有任何约束时报错 `LITERAL_TYPE_UNDETERMINED`，不默认 `i64` / `f64`。**

### 2.1 约束来源

1. 绑定标注：`val x: i32 = 42`；
2. 形参类型：`f(42)`；
3. 二元运算的另一操作数：`x + 1`、`n > 0`（联合定型，§2.2）；
4. 返回类型：`return 0`；
5. 字段类型：`Packet { ttl: 64 }`；
6. `if` / `match` 分支合流（§2.2）；
7. `match` 模式：取被匹配值的类型；
8. 下标：按 core/01 §2 的 `i64` 域；
9. 类型构造：`i64 { 42 }`；
10. 数组字面量 / 元组：按期望类型逐元素递归定型，`val a: [3]i64 = [1, 2, 3]`、`val p: (i32, i64) = (1, 2)`；数组元素数须等于期望长度；
11. 数组构造：`[3]i64 { 1, 2, 3 }` 的**元素**定型为 `i64`（不是 `[3]i64`）；`fill: v` 取元素类型；
12. 变体位置载荷：从变体声明取各位置的类型，`NetEvent.Ping(1)`；
13. 区间端点：取循环变量标注，或另一端点的类型；`for i: i64 in 0..10` 两端皆为 `i64`，`for i in 0..n` 取 `n` 的类型。

### 2.2 求解规则（修订计划 D6）

- **期望类型向下传播**：标注、形参、返回类型、字段类型为下层表达式提供期望类型。
- **同一运算的操作数联合定型**：字面量操作数取已定型操作数的类型；已定型操作数窄于期望类型时，按现行同符号无损拓宽（core/01 §2 转换铁律）提升到期望类型。`val small: i8 = 1; val total: i16 = small + 200` 合法：`small` 拓宽为 `i16`，`200` 定型为 `i16`。
- **分支合流**：取各已定型分支的**最小公共无损拓宽类型**；`never` 分支（`raise` / `return` / 无限循环）不参与；不存在公共拓宽类型（如 `i64` 与 `u64`）报现有类型不匹配；所有分支都是未定型字面量且无期望类型 → `LITERAL_TYPE_UNDETERMINED`。
- **泛型实参**：同一类型形参的实参联合定型，字面量取其他实参的类型；**与实参顺序无关**——`max(3, i64 { 5 })` 与 `max(i64 { 3 }, 5)` 等价；所有实参都是未定型字面量 → `LITERAL_TYPE_UNDETERMINED`。
- **类型构造**：`i64 { small }` 允许无损拓宽，不允许窄化（窄化写 `.as<T>()`）；它不是类型转换。
- **顺序无关性**：求解结果不得随分支、实参、操作数的排列改变；实现按约束收集后统一求解，而非自左向右逐个锁定。

### 2.3 整数范围检查

- **负号与字面量组合后再检查**：一元负号直接作用于整数字面量时，先在任意精度整数域组合为负值，再检查是否落在目标类型范围内。`val x: i8 = -128`、`i64` 最小值、`u64` 最大值均合法。
- 超出范围报 `LITERAL_OUT_OF_RANGE`，不做隐式截断。
- 实现不得依赖 JavaScript `number`（53 位安全整数），字面量值以 `bigint` 表示。

### 2.4 浮点字面量

- 浮点字面量只能定型为浮点类型；出现在整数上下文报类型不匹配。
- 整数字面量可定型为浮点类型，前提是其值能被目标类型**精确表示**（`val x: f64 = 3`），否则报 `LITERAL_OUT_OF_RANGE`。
- 定型时按 IEEE 754 就近取偶舍入到目标类型；舍入后溢出为无穷 → `LITERAL_OUT_OF_RANGE`；非零字面量舍入为零（下溢）→ `LITERAL_OUT_OF_RANGE`；非规格化数结果合法。

## 3. 构造表达式文法（合并 `new` / 类型构造 / 数组构造）

### 3.1 产生式

```ebnf
PrimaryExpr     = … | ConstructExpr | ArrayLit | … ;     (* 删去原 StructInitExpr，并入 ConstructExpr *)
ConstructExpr   = ConstructHead , "{" , [ InitList ] , "}" ;
ConstructHead   = TypePath                               (* struct / 变体记录 / 标量别名；点分路径与每段泛型实参见路径提案 *)
                | ConstructableScalar                    (* i64 { 42 } *)
                | ArrayHead ;
ConstructableScalar
                = "i8" | "i16" | "i32" | "i64" | "i128" | "isize"
                | "u8" | "u16" | "u32" | "u64" | "u128" | "usize"
                | "f16" | "f32" | "f64" | "bool" | "char" ;
ArrayHead       = "[" , Expr , "]" , TypeExpr ;          (* 长度须为编译期常量；仅 new stack 操作数可为运行期表达式 *)
InitList        = FieldInit , { "," , FieldInit }
                | PosInit , { "," , PosInit }
                | "fill" , ":" , Expr ;
FieldInit       = Ident , ":" , Expr | Ident ;           (* Ident 单独出现：字段简写或位置值，见 §3.2 *)
PosInit         = Expr ;
ForStmt         = [ Label ] , "for" , ForBinding , [ "," , ForBinding ] , "in" , [ "own" ] , Expr , Block ;
ForBinding      = [ "own" ] , Ident , [ ":" , TypeExpr ] ;
```

### 3.2 消歧与检查

- **`ConstructableScalar` 与 `ScalarType` 分开**（复审 R5）：类型构造只接受数值标量、`bool`、`char`。`literal`、`str`、`String`、`void`、`never` 不能用 `T { v }`：`String` 继续走 `String.from_str(s)` 等既有构造函数；`str` / `literal` 是视图，Origin 来自源值，没有“构造”；`void` / `never` 没有可构造的值。写出 `str { s }`、`void { 0 }` 等时，构造头不是 `ConstructableScalar`，按 `TypePath` 路线也解析不到可构造的类型，报 `CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`。由此 `new heap never { 0 }` 也不会进入 new 提案 §5 矩阵的“值类型”列。
- **泛型构造头**：`TypePath` 的每段可带泛型实参（路径提案 §4 `PathSeg`），`Box<i64> { … }` 中 `<` 在 `ConstructHead` 内按类型实参试探解析，整条 `TypePath` 之后紧跟 `{` 才成立，否则回退为表达式（`a < b`）。该试探只发生在构造头，不触及表达式位置的泛型调用（next/00 附录 B.2 第 6 条）。
- **数组构造头与数组字面量**：`PrimaryExpr` 遇 `[` 时**试探解析** `"[" Expr "]" TypeExpr "{"`——只有完整匹配才是数组构造；否则按 `ArrayLit` 解析。由此 `[a][0]`（下标单元素数组字面量）、`[x]` 均不受影响；`[3][2]i64 { … }` 按嵌套数组构造解析。
- **初始化项按构造头种类在语义阶段解释**：
  - 构造头为 struct / 变体记录：只接受 `FieldInit`（`Ident` 单独出现为字段简写 `x: x`）；
  - 构造头为标量（含解析为标量的别名）：恰好一个 `PosInit`（`Ident` 单独出现为值）；
  - 构造头为数组：元素数恰好等于长度的 `PosInit` 列表，或恰好一个 `fill:` 项；
  - 违者报 `CONSTRUCT_INIT_MISMATCH`（字段 / 位置 / `fill` 混用、个数不符、`fill` 用于非数组）。struct 有名为 `fill` 的字段时，`Brush { fill: c }` 按字段初始化解释（构造头种类决定）。
- **条件位置抑制**：next/00 附录 B.2 第 7 条的抑制清单（`if` / `while` / `guard` / `for` / `match` 条件、`@spin if`、契约子句）扩展到全部构造形态——点分路径记录字面量、类型构造、数组构造、`new … { … }`；在这些位置 `{` 一律视为块，需要构造时加括号。
- **删除重复初始化 `[v; N]`**（修订计划 D3）：core/01 §2 表中的 `[0; 256]` 删除（附录 A 本未收录），统一写 `[256]u8 { fill: 0 }`。
- **`new heap fn[...]`**：`NewOperand → UnaryExpr → PostfixExpr → PrimaryExpr → ClosureExpr`，无需额外产生式。

## 4. 对象创建

`new` 的结果类型与操作数规则见 [`./new_expression_proposal.md`](./new_expression_proposal.md) §2；与本提案的关系只有一条：**声明是否免标注只看 §1**——`new` 作用于名义构造时免标注，作用于其他操作数时须标注。`new heap 42` 不合法：裸字面量既非名义构造，`heap` 也不为字面量提供类型（应写 `new heap i64 { 42 }`）。

## 5. 诊断与实施分期

| 诊断名 | 规则 | 首版（合并迁移切片） | 类型检查器就绪后（C3+） |
| :--- | :--- | :--- | :--- |
| `DECL_TYPE_NOT_VISIBLE` | 规则一 | ✅ 报缺标注 | fix_recipe 附推得的类型 |
| `LITERAL_TYPE_UNDETERMINED` | 规则二 | — | ✅ |
| `LITERAL_OUT_OF_RANGE` | 规则二 | 仅“字面量直接对标注 / 字段”的简单情形 | ✅ 全部 |
| `CONSTRUCT_INIT_MISMATCH` | §3 | ✅ | — |
| `CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE` | §3.2 | ✅ | — |

首版只承诺缺标注诊断；带推得类型的 fix_recipe 与完整定型随类型检查器交付。违反规则一 / 二均为**错误**。

## 6. 代价（seed_10 实测）

seed_10 共 24 处 `val`，已有 4 处带标注（纯字面量初始化的 `best_id: i32`、`clip_inc: i64`、`warn_inc: i64` 等本来就已标注）。按规则一，其余约 20 处（运算结果、函数调用、`if` 表达式）须补标注；seed_10 中没有以名义构造初始化的绑定。规范各卷示例需全量复审。迁移计数只统计 `.jn` / `.jni`，排除 Rust 对照文件。

## 7. 影响面

| 对象 | 改动 |
| :--- | :--- |
| core/01 | §2 补字面量定型规则（规则二）与浮点规则；删除 `[v; N]`；新增类型构造与数组构造；声明规则（规则一） |
| core/02、core/03、core/04、surface/01–03 | 示例按规则一复审补标注 |
| next/00 | 附录 A：`ConstructExpr` / `ConstructHead` / `ArrayHead` / `InitList`（取代 `StructInitExpr`）、`ForStmt` / `ForBinding`；附录 B.2 第 7 条抑制清单；§1.7 或新节登记规则与诊断；`StaticDecl` 缺口登记 |
| next/01–07 | 示例复审补标注 |
| 编译器 | 规则一判定（sema，依赖路径提案的作用域表）；构造表达式与 `ForStmt` 文法；`CONSTRUCT_INIT_MISMATCH`；字面量值改 `bigint`；规则二待类型检查器 |
| seed_10 与测试语料 | 补标注 |

## 8. 正反例（随迁移切片落入编译器测试）

```jenny
val a = i64 { 42 }                       // ✅
val b: i8 = -128                         // ✅ 负号与字面量组合后检查
val c: i8 = 128                          // ❌ LITERAL_OUT_OF_RANGE
val d: u64 = 18446744073709551615        // ✅
val small: i8 = 1
val total: i16 = small + 200             // ✅ small 拓宽，200 定型 i16
val w = i64 { small }                    // ✅ 无损拓宽
val n = i8 { total }                     // ❌ 窄化须 .as<i8>()
val arr: [3]i64 = [1, 2, 3]              // ✅
val arr2 = [3]i64 { 1, 2 }               // ❌ CONSTRUCT_INIT_MISMATCH（个数）
val buf = [256]u8 { fill: 0 }            // ✅
val t: (i32, i64) = (1, 2)               // ✅
val m = max(3, i64 { 5 })                // ❌ DECL_TYPE_NOT_VISIBLE（函数调用须标注）
val m2: i64 = max(3, i64 { 5 })          // ✅ 与 max(i64 { 3 }, 5) 等价
print(42)                                // ❌ LITERAL_TYPE_UNDETERMINED
for i in 0..10 { }                       // ❌ LITERAL_TYPE_UNDETERMINED
for i: i64 in 0..10 { }                  // ✅
val f: f32 = 16777217                    // ❌ f32 不能精确表示
val ev = NetEvent.Ping(1)                // ✅ 变体构造
val lim = Limits.MAX                     // ❌ 关联常量须标注
val bx = Box<i64> { value: 1 }           // ✅ 泛型实参写全
val by = Box { value: i64 { 1 } }        // ❌ DECL_TYPE_NOT_VISIBLE（Box<i64> 不在本行）
val bz: Box<i64> = Box { value: 1 }      // ✅ 实参由标注提供
val s1 = str { line }                    // ❌ CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE
val v1 = void { 0 }                      // ❌ CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE
```

## 9. 关闭与取代

- 填补 core/01 字面量定型缺口；删除 core/01 `[v; N]`；
- 审计 🟠-3 中 `[0; 256]` 文法缺口随删除关闭。

## 10. 拍板结论（2026-10-24，用户裁定）

> 用户原话：“表达式中的字面量没必要写类型，我的意思是定义变量和创建对象的时候要写明类型”；对两种理解：“B 方案可行”。

1. **规则一采纳方案 B**：声明处类型可见——写标注，或初始化式自带类型名；不要求重复书写本行已出现的类型。
2. **表达式中的字面量不写类型**，从上下文定型。
3. **创建对象须写明类型**：`new heap 42` 不合法。
4. **细节按建议采纳**（2026-10-24）：违反规则一 / 二报错误；变体路径算自带类型名；采纳 `for i: i64 in 0..10`；与路径分隔符统一、`new` 表达式、`drop` 语句合并为同一迁移切片。（原“码号 `E0111`–`E0113`”已由 2026-10-25 D10 改为注册表分配。）

## 11. 修订记录

**v2（2026-10-25）**，依据修订计划（D1–D11 用户 2026-10-25 “其他建议都没有问题”）：

- 规则一改述为“结果类型本行可见”，与 `new` 提案合一，删除互相冲突的操作数白名单（评审 B1 / 自评 🟠-1）；
- 变体三种构造形态统一为名义构造，判据改为“解析为变体”，排除关联常量；“纯语法判定”改为“语法 + 名字解析”（M11 / 🟠-2）；
- 签名完整的闭包字面量列为名义构造；
- 规则二重写为约束求解：补区间、数组、元组、数组构造元素、`fill`、变体载荷的约束来源（M5），联合定型、分支合流、`never`、泛型实参、拓宽与顺序无关性（D6 / M6），负数字面量与 `bigint`（M4），浮点规则（D6）；
- 新增 §3 合并构造文法：`ConstructExpr` 取代 `StructInitExpr`，数组构造头试探解析，初始化项按构造头解释，条件位置抑制扩展（M3 / 🔴-1 / 🟡-1）；删除 `[v; N]`（D3）；`ForBinding` 逐变量标注（🟡-8）；
- 诊断分期：首版只承诺缺标注（N5）；`static` 无产生式登记为缺口（N5）；
- 示例按合并规则重写（M12）；诊断只给名称（D10）；迁移计数排除 Rust 对照文件（N6）。

**v3（2026-10-25）**，依据修订计划 §8（复审 Round 2；E2–E4 用户 2026-10-25 “按建议实施”）：

- §3 新增 `ConstructableScalar`，类型构造只接受数值标量、`bool`、`char`；`literal` / `str` / `String` / `void` / `never` 报 `CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`（R5）；
- §1 第 5 条：`new arena` 的品牌化结果须标注，判据为 `a` 的声明类型（R4 / E2）；
- §1 新增“泛型名义构造须写全泛型实参”，省略时须标注、不从字段推导；§3.2 构造头内泛型实参试探解析（R6 / E3）；
- §8 正反例补泛型构造与不可构造标量。
