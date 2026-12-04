# vNext 规范 · 00：语法与控制流完整版（Syntax & Control Flow, Full Edition）

> **成熟度**：现行（文法单一真值源；vNext 产生式以 `tier` 区分）（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：vNext 候选规范——评审与纸面推演对象，**不是实现依据**（MVP 准出前编译器不实现本卷任何超出 [`../mvp/specs/`](../) 的特性）；节内标注 L0（安全公理）/ L1（语义表面）/ L2（性能主张）。
> **验证状态**：誊写自旧卷已过推演部分 + GAP 修复重写。已落地 PATCH：**S1-PATCH-5**（`gc fn` 裸捕获裁定，§6.1）、**S1-PATCH-7**（关键字计数统一，§1.2）、**S1-PATCH-10**（`iter fn` 语义补全，§7）、**S1-PATCH-11**（急切/惰性裁定，§8.3）、**S1-PATCH-14**（EBNF 表达式层级补全，附录 A）、**S2-PATCH-7**（块级 `mask`/`catch`/`.await`/`??` 产生式，附录 A 完整版）、**S4-GAP-11**（块尾值产生式，§3.2 + 附录 A `Block`）。**待推演项**：§7 生成器五问闭环、§6 三轨闭包 ABI、附录 A 全量文法均需下一轮推演（产出落 `docs/design/specs/tests/`）。
> **旧卷出处映射**：[`../archive/v2.0/specs/03_syntax_and_control_flow.md`](../../archive/v2.0/specs/03_syntax_and_control_flow.md) 全卷 → §1.1/§1.3/§2/§4/§6/§8；[`../archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md`](../../archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md) §1.1–§1.4（词法/关键字/ASI/优先级）→ §1，§2（CFG）→ 附录 A；[`../archive/v2.0/specs/01_memory_and_ownership.md`](../../archive/v2.0/specs/01_memory_and_ownership.md) §4.2（`iter fn` 示例）→ §7；[`../archive/v2.0/specs/05_errors_and_effects.md`](../../archive/v2.0/specs/05_errors_and_effects.md) §5（错误语法汇总）→ §3.4。
> **回归前置条件**：模式绑定/遍历/捕获的绑定语义以 MVP [`../mvp/specs/core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §4.6 借用绑定演算为唯一权威（本卷只引用、不复制）；`.await` 语义见 [`./02_concurrency_and_fiber.md`](./02_concurrency_and_fiber.md)；`gc T`/`gc fn` 堆域语义见 [`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md)；`dyn`/泛型语义见 [`./01_traits_and_generics.md`](./01_traits_and_generics.md)。
> **与 MVP 的关系**：本卷是 [`../mvp/specs/surface/01_syntax_control_flow.md`](../surface/01_syntax_control_flow.md) 的**超集，零矛盾**；凡与 MVP 不一致的旧设计，已按 MVP 裁定重写并加脚注（"原设计／改写理由"）。MVP deferred 特性（`heap fn`/`gc fn`/`own` 捕获、`iter fn`、`.await`、`dyn`、`gc T`、Arena 轨道）在本卷正文中一律带 **(deferred)** 徽章。

---

## 目录

1. 词法结构（关键字全集 / 禁用语法 / ASI / 14 级优先级）
2. 声明与函数
3. 表达式体系
4. 控制流
5. 模式匹配与 `guard` / `if is`
6. 闭包（三轨完整版）
7. 生成器 `iter fn` / `yield`（deferred，S1-PATCH-10 落地）
8. 管道操作符 `|>`
9. 语言铁律速查（违反即错）
10. 附录 A：完整 ISO EBNF（S1-PATCH-14 + S2-PATCH-7 完整版）
11. 附录 B：PATCH 落地清单、`【待裁定】`清单与 deferred 衔接承诺

---

## 1. 词法结构（L1）

### 1.1 源文件与双平面

每个 Jenny 逻辑模块由同目录 `<mod>.jni`（文学化蓝图，顶层为原生 Markdown，形式化代码分 ```` ```jenny_decl ```` 声明区与 ```` ```jenny_test ```` 测试区）与 `<mod>.jn`（实现）双平面构成；双平面公理、盲测剥离与 ABI 哈希不变量见 [`../mvp/specs/surface/02_modules_and_blueprint.md`](../surface/02_modules_and_blueprint.md)，本卷不重复。源码编码 UTF-8。

### 1.2 保留关键字全集（共 49 个，S1-PATCH-7 落地；2026-10-24 `c` / `weak`、2026-10-25 `some` / `ok` / `err` 降为上下文关键字；2026-11-01 `P-17` 正式收入 `const`；2026-11-02 `P-07` 删去 `try`）

| 类别 | 关键字 |
| :--- | :--- |
| 模块与可见性（5） | `module` `import` `pub` `pkg` `as` |
| 类型与契约声明（9） | `struct` `enum` `error` `trait` `impl` `type` `const` `delegate` `dyn` |
| 函数与霍尔契约（8） | `fn` `iter` `mask` `requires` `ensures` `invariant` `old` `result` |
| 三态参数与绑定（7） | `val` `var` `mut` `own` `self` `Self` `in` |
| 控制流、错误与边界（15） | `if` `else` `match` `is` `guard` `for` `while` `return` `raise` `catch` `yield` `break` `continue` `test` `uncheck` |
| 字面量与内建名（5） | `true` `false` `null` `void` `never` |

> **计数裁定脚注（S1-GAP-7）**：旧形式化规范 §1.2 正文声称"共 42 个"，表内实列 53 个，自相矛盾。本卷裁定链：旧表 53 − `move`（S1-PATCH-7：文法零使用，移出保留字表）− `effects`（effect 推导制删除签名子句，见 §2.2 脚注）− `none`（MVP 各卷已统一为 `null`，见下）＋ `null`（MVP 现行空值字面量，旧表遗漏）＋ `catch`（旧 05 卷长期使用，旧表遗漏）＋ `uncheck`（M0 新增免检围栏）＋ `weak`（类型表达式产生式长期使用，旧表遗漏）= **54**；2026-10-24 命名统一提案 − `c` − `weak`（降为上下文关键字，见下）= **52**。其中 **`try` 为保留待用**：旧优先级表将其列为一元前缀但全规范无任何产生式与语义定义，本卷不为其补产生式，去留见附录 B`【待裁定】`。
> **`null` / `none` 裁定脚注**：原设计以 `some(v)` / `none` 配对表示可空；MVP core/01 §6、core/02 §2.4、surface/03 一致使用 `null`（如 `guard p != null else { ... }`），改写理由是空位优化下 `0x0` 字面量语义更直接。本卷以 MVP 为准：`null` 为唯一空值字面量，`some(v)` 保留为构造/模式形式。MVP core/01 §8 例证中的大写 `Some(v)` 统一为小写 `some(v)`（与关键字表一致）。

**上下文关键字（2026-10-24 命名统一提案 P1 拍板，不进入上表）**：只在规定文法位置是终结符，其余位置是普通标识符（可作变量、字段、方法与模块路径名）。

- **存储/引用构造器**：`heap` `gc` `raw` `arena` `handle` `borrow` `shared`——在类型位置一律按构造器解析（类型命名空间保留：不得用作类型名、类型别名与泛型形参名），在 `new` 之后作类型头；值命名空间不保留，可作局部名（[路径提案](../../../plan/archive/dot_path_unification_proposal.md) §6）；
- **创建、释放与构造**（2026-10-24 拍板，S4 落地）：`new`（其后紧跟 `NewHead` 首词，或紧跟 `(` 且配对 `)` 之后紧跟 `NewHead` 首词时生效，前瞻不跨语句终结）；`stack`（仅作 `new` 类型头）；`drop`（仅在语句开头、后随表达式起始记号且不是 `(` 时生效）；`fill`（仅 `InitList` 中的 `fill:`）；
- **构造器参数**：`weak`（仅 `gc(weak)` / `shared(..., weak)`）、`readonly` `mutex` `rwlock` `atomic`（仅 `shared(...)`）；`borrow(mut)` 中的 `mut` 仍是保留字；
- **其他**：`c`（仅 `import c "..." as X`）、`to`（`delegate ... to`）、`copy`（闭包捕获）、`expr`（`@spin` 之后）、`await`（`.await` 后缀）、`async`（仅 `fn` 之前，deferred，2026-10-25）、`static`（仅顶层声明开头，含属性之后，2026-10-25）、`rcheck`（仅语句开头、其后紧跟 `(`，运行期借用围栏，deferred，2026-10-25）、`sizeof` / `alignof` / `typeid`（仅值表达式 `PrimaryExpr` 位置且紧跟 `<TypeExpr>()`，编译期/泛型类型查询算符，2026-10-31 `S1.4c-2` / `P-15`）。
- **结果与可空构造**（2026-10-25，[错误类型补充提案](../../../plan/archive/error_type_refinements_proposal.md) E1）：`some` / `ok` / `err` 只在模式位置与构造表达式位置（其后紧跟 `(`）是终结符；其余位置是普通标识符，可作变量、`catch` 绑定（`catch err { … }`）、字段与参数名。

**deferred 关键字**（00 推演 🟡-9）：表中 `iter`、`yield`（§7）、`dyn`、`delegate`（next/01）已保留但为 deferred，MVP 编译器遇到即报 `E0109`。

### 1.3 禁用语法清单（静态报错 `E0101`–`E0107`、`E0110`、`E0111`、`E0223`，L0）

严禁出现：`&T` / `&mut T` / `&self` / `&mut self` / `&heap T` / `&gc T`（`E0101`；命名统一前写作 `&*T` / `&^T`）；`let` / `if let`（`E0102`）；`x as T` C/Rust 风格截断转换（`E0103`）；`view struct` 与 `<'a>` 生命周期标注（`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除 Arena 品牌系统：不再设受控例外，任何 `'a` 记号在词法层直接报 `E0105` 并提示删去品牌，原 `E0303` 退役）；`loop` / `defer`；`? :` 三元运算符；`++` / `--`；`Option<T>` / `Result<T, E>` 显式枚举名（`E0107`，统一写 `T?` 与 `T ! E`）；`#if`（统一用 `@spin if`，见 §3.6）；路径分隔符 `::`（`E0110`，统一写 `.`，2026-10-25 S4）；函数调用形态的 `drop(x)`（`E0111`，释放写语句 `drop x`；名字解析命中用户自定义的 `drop` 函数时按普通调用）；连续叠用的 `own own`（`E0223`）。

### 1.4 分号省略与续行（ASI）

语句以换行符 `\n` 自然终结；单行多语句才用 `;` 分隔。当且仅当满足以下任一条件时，换行**不触发**语句终结：

1. 当前行最后一个有效 Token 为二元中缀运算符、管道符 `|>`、逗号 `,`、冒号 `:` 或箭头 `->` / `=>`；
2. 当前行处于未闭合的 `(...)`、`[...]` 内部；
3. 下一行第一个有效 Token 为 `.`、`|>` 或契约子句关键字（`mask`、`requires`、`ensures`、`else`）；
4. 当前行以属性标注（`Attribute`，如 `@safe("...")`）结尾时，换行不断句，该属性附着于下一行的声明或语句（`P-07 §3.4`，2026-11-22 合入）。

> **前缀 `*` 与续行（P-28）**：括号内换行不插分号（规则 2），所以 `foo(a\n *p)` 在上一行漏写逗号时按中缀乘法 `a * p` 解析（与 Go / Rust 的括号内续行同则）；多行实参每行以 `,` 结尾。括号外上一行以标识符 / 字面量 / 右括号结尾时自动补分号，下一行开头的 `*b` 是独立的前缀解引用语句，丢弃型 `*e` 报 `W0305_UNUSED_VALUE`（§3.2），提示检查上一行的乘法是否被换行截断或漏写了 `= rhs`。

> **裁定（2026-10-21，C1.3 前置落锤）**：规则②删去 `<...>`——词法层 `<`（小于号）与泛型实参列表的 `<` 不可区分，跟踪 `<...>` 深度会把 `a < b` 换行误判为续行。泛型实参列表跨行由规则①的逗号续行覆盖（类型实参以 `,` 分隔，实际写法无损）。词法器只跟踪 `(`/`[` 深度。

### 1.5 运算符优先级与结合律全表（14 级，高 → 低）

| 级 | 类别 | 运算符 | 结合律 | 说明 |
| :---: | :--- | :--- | :---: | :--- |
| 1 | 后缀访问与传播 | `.` `()` `[]` `?.` `?` `.await` (deferred) | 左 | 字段/方法调用、下标、可空链式访问、错误/可空传播、异步挂起；显式泛型调用 `f<A>(x)` 同级，与比较 `<` 的消歧见 §1.5.1 |
| 2 | 一元前缀 | `!` `-` `~` `*` | 右 | 逻辑非、取负、按位取反、显式顶层解引用（P-28，`heap T` / `borrow T` 的整值位置；`*p.f` 解析为 `*(p.f)`，`(*p).f` 等价于 `p.f`；中缀位置的 `*` 仍是第 3 级乘法）；`own` 与对象创建 `new <类型头> <值>`（上下文关键字，不属算符）同级结合：`new heap a + b` 解析为 `(new heap a) + b` |
| 3 | 乘除模 | `*` `/` `%` | 左 | 整数溢出、除零为故障，开发与发布构建一致（core/01 §1.3） |
| 4 | 加减 | `+` `-` | 左 | 算术加减、`String + String` 内建拼接（切片 `[]T` 不支持 `+` 拼接）；全语言 14 级算符的四类语义与 `@operator` 可重载边界见 [next/01 §1.2](./01_traits_and_generics.md) |
| 5 | 位移 | `<<` `>>` | 左 | |
| 6 | 按位与 | `&` | 左 | **严禁作为一元取地址运算符** |
| 7 | 按位异或 / 或 | `^` `\|` | 左 | 两者同级、左结合（旧表原样保留） |
| 8 | 区间构造 | `..` `..=` | 无结合 | 左闭右开 / 闭区间 |
| 9 | 比较与模式测试 | `==` `!=` `<` `<=` `>` `>=` `is` | 无结合 | `x is Pattern` 见 §5 |
| 10 | 逻辑与 | `&&` | 左 | 短路；`&&` 支持左侧 `x is P(v)` 向右侧传递绑定 `v`（`own` 绑定在右侧按只读借用，整条为真才移出，见 core/02 §4.3） |
| 11 | 逻辑或 | `\|\|` | 左 | 短路 |
| 12 | 空值合并 | `??` | 左 | `opt ?? def`，右操作数可提前中断（`return`/`break`/`continue`） |
| 13 | 管道 | `\|>` | 左 | `x \|> f(a, _)` |
| 14 | 赋值 | `=` `+=` `-=` `*=` `/=` `%=` | 无结合 | 赋值仅为独立语句，不可嵌套于值表达式 |

> **`catch` 的位置**（00 推演 🟡-1）：`catch` 是作用于其左侧完整表达式的低优先级后缀构造（§3.4），低于第 13 级 `|>`、高于赋值；`x |> f() catch e { … }` 等价于 `(x |> f()) catch e { … }`。不单列表行。

> **旧表移除项**：一元前缀 `try`（2026-11-02 随 `P-07` 删去）；后缀 `!`（旧 07 卷示例中的 `cache.put(...)!` 形式在优先级表与文法中均无定义，本卷不予承认——错误传播唯一后缀为 `?`）。
> **裁定（2026-10-21，编译器重构立项时落锤）**：优先级表与 EBNF 层级矛盾——旧表第 10 级将 `&&` 与 `\|\|` 列为同级、第 11 级将 `??` 与 `\|>` 列为同级，旧 EBNF 分两层。**裁定按 EBNF 分层（`&&` 紧于 `\|\|`、`??` 紧于 `\|>`）**，理由：通行语言惯例（C/JS/Rust 皆然），AI 模型心智模型亦训练于此；附录 A 与语法表以此为准，§1.5 优先级表已按分层修订。

#### 1.5.1 `<` 的消歧：比较与显式泛型调用（2026-11-03 用户裁定，P-22 §4 第 9 项，L1）

显式泛型调用写作 `f<A, 3>(x)`，与比较共用 `<` `>`。解析器按本节判定，结果只取决于记号序列，不查名字。

**触发条件**：`<` 出现在中缀位置，且左操作数是标识符或字段访问（`f`、`a.b.m`）。其他左操作数（字面量、调用结果、下标、括号表达式）的 `<` 一律是比较。

**判定**：从 `<` 起试解析 `"<" TypeArgList ">"`，看紧随其后的下一个记号：

1. 试解析成功，且下一个记号是 `(`：**定为显式泛型调用，不再回落**。此后实参列表里的语法错误按调用报告；
2. 其他情况：定为比较，回到 `<` 之后按表达式重新解析。

**试解析不产生诊断，也不改变记号流**。`>>` 可以拆开闭合嵌套实参，回到比较时必须还原。拆开后，闭合最外层的是第一个 `>`，第二个 `>` 就是“下一个记号”，所以 `a < b >> (c)` 走第 2 条。

| 写法 | 读作 | 依据 |
| :--- | :--- | :--- |
| `g<i64>(n)`、`g<3>(b)`、`g<Vec<Vec<i64>>>(n)`、`p.m<i64>(n)` | 显式泛型调用 | 第 1 条 |
| `a < b`、`a < b && c > (d)`、`a < h(), c > (d)`、`a < b + 1, c > (d)` | 比较 | 第 2 条：`<` 之后不是 `TypeArgList >` |
| `i < n >> 1`、`a < b >> (c)` | 比较 | 第 2 条：`>` 之后不是 `(` |
| `(a) < b, c > (d)` | 比较 | 左操作数是括号表达式，不触发 |
| `t(a < b, c > (d))`、`t(a < 1, 2 > (d))` | **一次**显式泛型调用，`t` 收到 **1** 个实参 | 第 1 条 |
| `a < b > (c)` | 显式泛型调用 | 第 1 条；比较无结合（§1.5），这样写本来就不是合法比较 |

**列表里的两个比较**：`t(a < b, c > (d))` 要表示两个比较时，给任意一个比较加括号，或去掉 `(d)` 的括号：`t((a < b), c > (d))`、`t(a < b, (c > (d)))`、`t(a < b, c > d)`。

**不会静默改变含义**：读作泛型调用时，被调者必须是声明了类型形参或常量形参的函数或方法；读作比较时，左操作数不能是函数（core/01 §1.4 第 1 条）。两种读法不可能同时合法，所以这种写法只会得到诊断，不会换一种含义运行。诊断须提示上面的括号写法。

**语义**：

- 显式实参的个数须等于该函数或方法**自身声明**的类型形参与常量形参总数，不支持只写一部分，也不含 `impl` 头上的形参。个数不符报 `E0346`，被调者不是泛型函数或方法（含闭包值、普通函数）按形参 0 个处理，同样报 `E0346`；
- 类型位写常量、常量位写类型，或显式实参与实参值不兼容，报 `E0345`；
- 显式实参优先于推导（core/01 §1.4 第 4 条）：显式实参已定，实参按兼容判定进代换后的形参位置（含可空提升），不与推导结果合一（台账 D81）。

**不走本节的写法**：`.as<T>()` / `.try_as<T>()`、`sizeof<T>()` 等类型查询有独立产生式；构造头 `B<i64> { … }` 与类型路径按 `TypePath` 解析。

### 1.6 注释与字面量细则（C1.2 实现回填，L1）

> 本节为编译器 C1.2 切片实现时检出的规范缺口之回填（两阶段迭代纪律：工具诊断 → 规范追认）。词法器实现与本节逐条对应。

1. **注释**：`//` 行注释与 `/* ... */` 块注释；块注释**不支持嵌套**（首个 `*/` 即闭合）；
2. **转义全集**：字符串与字符字面量仅支持 `\\` `\"` `\'` `\n` `\t` `\r` `\0` 七种转义，其余 `\x` 序列报词法诊断（产生式见附录 A `EscapeSeq`）；
3. **数字 `_` 视觉分隔**：两侧必须均为数字字符（`1_000` 合法；`1_`、`1__2`、`_1` 非法，报词法诊断）；
4. **进制前缀仅小写** `0x` / `0b` / `0o`（大写形式未定义）；
5. **字符串不支持裸换行**（串内换行按"未闭合字符串"诊断；多行字符串语法见附录 B.2 待裁定）；
6. **`literal` 是内建类型名而非字面量类别**，词法层无对应处理。

---

### 1.7 存储/引用构造器的结构良构规则（2026-10-24 命名统一 N2.5，L1）

文法允许构造器递归组合（提案 P7），以下病态组合由语义层拒绝或告警。**`W` 开头的码是结构化警告：照常打印，不计入 `jenny check` 退出码**（与 next/02 `W0708` 同一定位）。

| 码 | 级别 | 触发 | 修复 |
| :--- | :--- | :--- | :--- |
| `E0301_REDUNDANT_HANDLE_NULLABLE` | 错误 | `handle? T`：弱柄已内建 null（next/05 C15），再叠加 Option 冗余（`handle(own)? T` 是合法的可空主柄，不触发本码；P20-R1） | 写 `handle T`；句柄指向可空值经具名 struct 字段表达（`handle T?`、`handle(own) T?` 同属 §1.7.1 第 1 条的 `T?` 内层，报 `E0304`） |
| `E0302_NULLABLE_DYN` | 错误 | `dyn P?` / `heap dyn P?`：不定长 trait 对象不能作 Option 载荷 | 可空的堆上多态写 `heap? dyn P` / `gc? dyn P` |
| `E0331_REDUNDANT_ARENA_NULLABLE` | 错误 | `arena? T` / `arena(mut)? T` / `arena? []T` / `arena(mut)? []T`：arena 指针已内建 `null`（next/04 §4.1；`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除品牌），再叠加 Option 冗余 | 写 `arena T` / `arena(mut) T` / `arena []T` / `arena(mut) []T` |
| `E0353_REDUNDANT_GC_WEAK_NULLABLE` | 错误 | `gc(weak)? T`：托管弱引用已内建 `null`（`entry_idx = u32::MAX`，next/03 §5.1；2026-11-27 Wave 2 `Q5` 拍板），再叠加 Option 冗余（源码与单目标非泛型别名展开报本码；无约束泛型外层 `T?` 代入后报 `E0305`） | 写 `gc(weak) T`（`Default = null`）；弱引用指向可空值经具名 struct 字段表达（`gc(weak) T?` 报 `E0304`） |
| `W0302_NONCANONICAL_SHARED` | 警告 | `shared(readonly) T`、`shared Atomic<T>` 非规范形（提案 §4.2） | 写 `shared T` / `shared(atomic) T` |
| `W0304_AMBIGUOUS_NULLABLE_ELEMENT` | 警告 | 切片（`[]T` / `mut []T`）/ 定长数组 / 数组构造头（含 `new stack` 的操作数）的直接元素由后缀产生式 `TypeExpr = BaseType "?"` 直接产出：`[]u8?`、`mut []u8?`、`[3]i64?`、`[3]i64? { … }`、`[]([]u8)?`、`[]? u8?`、`mut []? u8?`（P-27 NS-4；`P-38` Q1；括号包住 `T?`——`[](u8?)`、`mut [](u8?)`——或由前缀 `?`——`[]? u8`、`mut []? u8`、`heap? T`——产出的不报；别名展开与泛型代入得到的类型不是源码，不报）。含义不变，仍是元素可空；**`@safe` 不可消**（改写法即可消，不属“编译器证不出”） | 元素可空写 `[](T?)` / `mut [](T?)`，可空的切片写 `[]? T` / `mut []? T`（数组同理 `[N](T?)` / `[N]? T`） |

- **构造器参数表**的取值与顺序错误（`heap(weak) T`、`gc(mut) T`、`shared(weak, mutex) T`、`shared(mutex, rwlock) T`）在解析阶段报针对性 `E0105`：`weak` 只用于 `gc` / `shared` 且在 `shared` 中固定尾置。
- **不在本节**：`shared(mode) T` 的前提（next/02 §5.1 判定表第 7 行：按模式要求 `Send(T)` 或 `Send(T) ∧ Sync(T)`）需要具名类型解析与谓词推导，随 C3 之后的类型检查器落地。（`heap gc T` 一类直接嵌套已由 §1.7.1 结构规则禁止。）

#### 1.7.1 构造器组合矩阵（2026-10-25 表面统一 S5，L1；编译器待补，台账 `D126`，① 已回填（`T-20261128-next00-matrix-sync`））

> 拍板：用户 2026-10-25（病态域嵌套须在编译器阻止并列组合矩阵；泛型实例化之后再检查一次）。论证见 [`new` 提案](../../../plan/archive/new_expression_proposal.md) §5。

1. **结构规则：引用构造器不得直接嵌套**。引用构造器（`heap` / `gc` / `gc(weak)` / `raw` / `arena` / `handle` / `borrow` / `shared`）的直接内层只能是值类型（标量、struct、enum、数组、元组、容器）、`dyn P` 或 `fn`（后两者仅限 `heap` / `gc`），不能是另一个引用构造器类型，**也不能是可空类型 `T?`**（含分组形式 `(T?)` 与别名展开后的 `T?`；2026-11-09 R15 台账 D25 用户裁定，取代原 `W0301` 警告）：可空引用写 `heap? T`（`Option<heap T>`，指针本身可空），确需堆上装一个可空值则经具名 struct 字段表达；**引用构造器的外层 `?` 仅对 `heap`、`gc`、`handle(own)`、`raw` 合法**（`P20-R6`，2026-11-11 拍板；`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除 `arena('a)`；2026-11-27 Wave 2 `Q5` 纳入 `gc(weak)` 内建可空）：`borrow? T`、`borrow(mut)? T`（含分组 `(borrow T)?`、`(borrow(mut) T)?` 与别名展开 `G?`）一律不合法，源码写出报 `E0304`，泛型实参代入后出现报 `E0305`（`borrow T` / `borrow(mut) T` 是栈帧内的借用锁，没有“空位”；确需条件持锁，由用户自定义 `TreeOnly` 枚举表达）；弱柄 `handle? T` 报 `E0301`，托管弱引用 `gc(weak)? T` 报 `E0353`（无约束泛型外层 `T?` 代入报 `E0305`），`handle T?` / `handle(own) T?` / `gc(weak) T?` 均报 `E0304`（内层 `T?`，`P20-R1`、`Q5`）；`shared(m)`（锁保护的可空槽位）与 `raw`（阶段 4，随 [next/06](./06_domain_boundary.md)）不受此限。跨域组合一律经**具名类型的字段或容器元素**表达，由 [core/00 §4.1](../core/00_memory_model.md) 持有矩阵与 `Send` / `ContainsManaged` 等谓词裁定。直接嵌套没有一种是经字段表达不了的：`handle heap T` / `shared heap T` / `gc heap T` / `heap heap T` 只是多一层指针；`heap gc(weak) T` / `heap raw T` / `shared handle T` / `heap arena T` 把可平凡复制的引用装盒无意义；`handle gc T` 写成 `handle NodeRef`（`struct NodeRef { node: gc Node }`）语义相同、意图更清楚。
2. **矩阵**（外层 × 直接内层；2026-10-26 全量推演 G10 补全诊断码，`raw` 未决格改为阶段 4 指针）。❌ 格的码由第 1 条推出：内层为视图 → `E0203`；内层为 `dyn P` / `fn` / 另一引用构造器 / `T?` → `E0304`（例外：`handle` / `handle(own)` / `handle(own)?` / `borrow` / `borrow(mut)` 外层下 `dyn P` / `fn` 源码阶段按视图列同报 `E0203`，`D126` ①，2026-11-17；泛型实例化后均为 `E0305`）。各格只写专码与条件：

| 外层 ↓ \ 内层 → | 值类型 | 容器 `Vec` / `String` | 视图 `str` / `[]T` / `mut []T` | `dyn P` | `fn` | 另一引用构造器 | `T?` |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `heap` / `heap?` | ✅ | ✅（少见） | ❌ `E0203` | ✅ | ✅ | ❌ `E0304` | ❌ `E0304` |
| `gc` / `gc?` | ✅ | ✅ | ❌ `E0203` | ✅ | ✅ | ❌ `E0304` | ❌ `E0304` |
| `gc(weak)`（内建可空，`Q5`） | ✅ 只经 `.weak()` | ✅ | ❌ `E0203` | ❌ `E0304`（第 1 条，2026-10-26 K2；`Q5`） | ❌ `E0304`（`Q5`） | ❌ `E0304` | ❌ `E0304`（`gc(weak)? T` 为 `E0353`，无约束泛型代入后为 `E0305`） |
| `raw` | ✅（C 布局） | 【阶段 4】next/06 | ❌ `E0203` | ❌ `E0304` | 【阶段 4】next/06（C 函数指针） | ❌ `E0304` | 【阶段 4】next/06（可空表示） |
| `arena` | ✅ 须 `ArenaStorable`，否则 `E0327`（P-07 §3.3 起全体 arena 对象均为平凡类型） | ❌ `E0327`（`Vec` 冻结形态已随 P-07 §3.3 裁撤，动态列表用 `arena []T`；`String` 用 `arena str`） | 仅 `arena str`（next/04 §6.5）与 `arena []T`（`T` 须 `ArenaStorable`，next/04 §6.6；P-07 §3.3，2026-11-22 合入）；`arena mut []T` 落入 `IsView` 拒绝（❌ `E0327`）；其余含视图的具体值类型按第 1 列报 ❌ `E0327`（`G-45`，2026-11-28；`P-38`，2026-12-04） | ❌ `E0304`（K2） | ❌ `E0304` | ❌ `E0304` | ❌ `E0304`（`arena T` / `arena []T` 本身内建可空，`arena? T` / `arena? []T` 为 `E0331`，next/04 §4.1；`P-35` 移除品牌） |
| `arena(mut)` | ✅ 须 `ArenaStorable`（即 `TrivialCopy ∧ ¬IsView`，否则 `E0327`） | ❌ `E0327` | 仅 `arena(mut) []T`（`T` 须 `ArenaStorable`，next/04 §6.6；P-07 §3.3，2026-11-22 合入）；`arena(mut) str` ❌ `E0323`（`arena str` 恒只读）；`arena(mut) mut []T` 落入 `IsView` 拒绝（❌ `E0327`）；其余含视图的具体值类型按第 1 列报 ❌ `E0327`（`G-45`，2026-11-28；`P-38`，2026-12-04） | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304`（`arena(mut) T` / `arena(mut) []T` 本身内建可空，`arena(mut)? T` / `arena(mut)? []T` 为 `E0331`，next/04 §4.1、§6.6） |
| `handle`（弱柄） | ✅ | ✅ | ❌ `E0203` | ❌ `E0203`（`D126` ①，2026-11-17） | ❌ `E0203`（`D126` ①，2026-11-17） | ❌ `E0304` | ❌ `E0304`（`handle? T` 为 `E0301`） |
| `handle(own)` / `handle(own)?`（主柄 / 可空主柄，`P20-R2`） | ✅ | ✅ | ❌ `E0203` | ❌ `E0203`（`D126` ①，2026-11-17） | ❌ `E0203`（`D126` ①，2026-11-17） | ❌ `E0304` | ❌ `E0304`（泛型实例化后 `E0305`；外层可空写 `handle(own)? T`，合法，复用 `idx = u32::MAX` 空位） |
| `borrow` / `borrow(mut)` | ✅ 只经 `get()` / `get_mut()` 或围栏（围栏只产生 `borrow`） | ✅ | ❌ `E0203` | ❌ `E0203`（`D126` ①，2026-11-17） | ❌ `E0203`（`D126` ①，2026-11-17） | ❌ `E0304` | ❌ `E0304`（与 `handle` 行一致：`handle T?` 本身已禁，`get()` 不再产出 `borrow (T?)`；外层 `borrow? T` / `borrow(mut)? T` 同报 `E0304`，见第 1 条 `P20-R6`；2026-11-09 D25，原 2026-10-26 C-42） |
| `shared(m)` | ✅ 按模式需 `Send` / `Send ∧ Sync`（next/02 §5.1） | ✅ 同左 | ❌ `E0704`（视图 `¬Send`） | ❌ `E0304`（K2；用具名字段包一层也不满足 `Send` / `Sync`，改用 `enum` 或具体类型，next/01 §2.1） | ❌ `E0304` | ❌ `E0304` | ✅ 锁保护的可空槽位 |
| `shared(m, weak)` | ✅ 只经 `.weak()` | ✅ | ❌ `E0704` | ❌ `E0304`（K2） | ❌ `E0304` | ❌ `E0304` | ✅ |

   **`raw` 的内层**：限 C 布局值类型，由 [next/06](./06_domain_boundary.md) 定义（阶段 4）；容器、C 函数指针与可空表示随 next/06 定稿（2026-10-26 C-40 / C-41）。
   附加约束沿用现行规则：`shared(atomic)` 的内层限原子可用标量；`gc` 的内层须可追踪。
3. **源码检查、定义处 `Boxable` / `ArenaStorable` 约束与实例化期 `E0305` 留用范围（2026-11-22 `P-33` 修订；P-33 §9，2026-11-23 拍板，`S2.3-1a` 落地）**：
   - **源码**：源码写出的具体类型（含单目标非泛型类型别名展开后）在定义处检查，违者报 `E0304_NESTED_REF_CTOR`（内层为具体视图报 `E0203`，其中 `handle` / `handle(own)` / `handle(own)?` / `borrow` / `borrow(mut)` 内层为 `dyn P` / `fn` 同报 `E0203`，`D126` ①；`arena` 族外层下具体非 `ArenaStorable` 类型——含视图字段的结构体 / 元组及 `arena []T` / `arena(mut) []T` 非 `ArenaStorable` 元素——统一报 `E0327`，见 next/04 §6.2、next/08 `E0327`，`G-45`；`arena(mut) str` 报 `E0323`）；**类型别名展开后，`E0301`、`E0304`、`E0331`、`E0353` 同样检查**（`P20-R11`、`Q5`：`type G = handle(own) T` 之后写 `G?` 与直接写 `handle(own) T?` 等价，报 `E0304`；`type W = gc(weak) T` 之后写 `W?` 报 `E0353`；`type B = borrow T` 之后写 `B?` 报 `E0304`）；
   - **泛型定义处 `Boxable` / `ArenaStorable` 检查（`E0515`）**：当泛型形参、用户 trait 的 `Self` 或关联类型投影 `A.Out` 直接出现在引用构造器（`heap` / `handle(own)` / `handle` / `borrow` / `borrow(mut)` / `arena` 及未来放开的 `gc`；`shared` 另按 v0.4 规则单列）内层（含无显式标注的 `new heap own x` / `new handle own x` / `new arena(a) ...`）时，定义处要求内层类型满足内建自动标记 **`Boxable`**（`¬IsView ∧ ¬IsRefCtor ∧ ¬IsNullable`）；对 `arena T` / `arena(mut) T` 同时要求 **`ArenaStorable`**（同一位置双缺时合并报一条 `E0515`），对 `arena []T` / `arena(mut) []T` 豁免 `Boxable`、仅要求元素 `T` 满足 **`ArenaStorable`**（P-33 §9，2026-11-23 拍板，`S2.3-1a` 落地）；缺失即在定义处报 **`E0515_TRAIT_BOUND_UNSATISFIED`**；调用点 / 实例化点按签名校验实参（不满足报 `E0515`），单态化、字典传递、擦除三种编译模式及跨模块纯 `.jni` 蓝图边界统一闭合；
   - **泛型类型别名与外层 `?` 的实例化期检查（`E0305`）**：泛型值类型别名体在定义处豁免 `NonView` / `Boxable` / `ArenaStorable` 检查，在每个展开使用点按替换后类型全检——无约束泛型别名展开触发构造器组合矩阵违例（如 `type Opt<T> = T?` 配 `Opt<borrow S>`、`type HB<T> = heap T` 配 `HB<heap U>` / `HB<S?>` / `HB<str>`、`type AP<T> = arena T` 配 `AP<str>` / `AP<heap U>` / `AP<i64?>`）以及泛型外层 `T?` 代入禁止外层可空的类型（如 `borrow S`）时，在实例化点报 **`E0305_NESTED_REF_CTOR_IN_INSTANTIATION`**；展开为具体非 `ArenaStorable` 类型（如 `AP<String>`、`AS<String>`、`AS<str>`）报 **`E0327`**，展开为无约束泛型形参（如 `AP<U>`）报 **`E0515`**（P-33 §9，2026-11-23 拍板，`S2.3-1a` 落地）。
4. **`new` 的语义按定义处类型**：泛型形参 `T: Boxable` 不解壳、不判重复装盒，`fn boxed<T: Boxable>(own x: T) -> heap T { return new heap own x }` 结果恒为 `heap T`；以 `heap U` / `U?` / `str` 实例化时在调用点因不满足 `Boxable` 报 `E0515`。
5. **~~派生约束公开~~（2026-11-22 `P-33` 废除）**：原“引用构造器派生隐式约束事实进 `.jnsum` / `--ai-json` 并在调用图求不动点”（旧 `D125`）已废除；引用构造器内层与容器元素的约束统一由签名中的显式内建自动标记 **`Boxable` / `NonView`**（及用户 trait 的 `: NonView` / `: Boxable` 超 trait 声明）表达，跨模块纯 `.jni` 蓝图天然自足。
6. **由此关闭**：`handle gc T`、`heap gc T` 等在源码、别名、泛型任一途径都不可产生；经字段组合的等价拓扑（`handle NodeRef`、含 `gc` 字段的 `heap Wrapper`）仍存在，由 [next/05](./05_handle_and_runtime_borrow.md) 附录 A-14 与 [next/03](./03_gc_and_managed_heap.md) 承接。

## 2. 声明与函数（L1）

### 2.1 `val` / `var` 与声明处类型可见（2026-10-25 表面统一 S5；2026-11-01 `P-17` 补齐 `const` 编译期常量分工）

- `val`：局部不可变运行期绑定（默认推荐）；`var`：局部可变运行期绑定；`const`：编译期常量声明与受控常量泛型形参（见 §2.4）。废除 `let`；**函数签名、方法签名、结构体字段、`const` 与 `static` 声明禁止省略类型**（100% 上下文局部性）；
- **规则一：结果类型本行可见**（用户 2026-10-24 裁定方案 B，[类型可见提案](../../../plan/archive/declared_type_visibility_proposal.md) §1）。`val` / `var` 绑定的类型必须在声明这一行看得见：写类型标注，或初始化式是**名义构造**——其结果类型完整写在初始化式里。名义构造（免标注）只有六种：
  1. struct / 变体记录字面量：`Point { x: 1, y: 2 }`、`NetEvent.Message { sender: s, payload: own b }`；
  2. 变体构造：位置变体 `NetEvent.Ping(1)`、单元变体 `NetEvent.Connected`——判据是该路径经名字解析（[surface/02 §7](../surface/02_modules_and_blueprint.md)）为枚举 / 错误变体，`Limits.MAX` 这类关联常量、`Type.func()` 静态函数都不算；
  3. 类型构造 `T { v }`：`i64 { 42 }`（`T` 限 `ConstructableScalar`，[core/01 §1.2](../core/01_types.md)）；
  4. 数组构造 `[N]T { … }`：`[3]i64 { 1, 2, 3 }`、`[256]u8 { fill: 0 }`；
  5. `new <类型头> <名义构造>`：`new heap Packet { … }`、`new heap i64 { 42 }`、`new stack [n]u8 { fill: 0 }`、`new arena(a) Node { … }`（`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除品牌后，`new arena(a)` 产出 `arena(mut) V`，结果类型本行可见，免标注）；
  6. 签名完整写出的闭包字面量：`fn(x: i64) -> i64 => x + 1`。

  名义构造外加分组括号仍是名义构造（`val x = (Pt { a: 1 })`，括号透明，§3.8）。

  上述构造头若是泛型 struct / 枚举，免标注的前提是本行写出全部类型实参（`val b = Box<i64> { value: 1 }`）；省略实参时须标注（`val b: Box<i64> = Box { value: 1 }`），实参由标注提供，不从字段推导。泛型枚举的位置 / 单元变体（`Maybe.Some(1)`）是表达式位置路径，表达式位置不支持类型实参（§2.2），故须标注。其余初始化式——变量引用（含 `own x`）、函数 / 方法 / 静态函数调用、关联常量、运算、`if` / `match` 表达式、裸字面量、`new` 作用于非名义构造（`new heap own p`）——都须标注，违者报 `E0311_DECL_TYPE_NOT_VISIBLE`。判定只用语法形态与名字解析，**不需要类型推导**。
- **不受规则一约束的绑定**：模式绑定（`if x is some(v)`、`match` 分支、`val (a, b) = pair` 解构、`catch e`）、`for` 元素变量、形参与字段、闭包形参——它们的类型由被解构 / 被遍历的值或所在签名决定。`for` 变量可逐个标注（`for i: i64 in 0..10`、`for own k: K, own v: V in own m`）；纯字面量区间不标注时按规则二取自然型 `i64`（`G-41`，用户 2026-11-26 裁定）。
- **规则二：字面量先按上下文约束定型，无约束时数值字面量取自然型（`G-41`，用户 2026-11-26 裁定）**：表达式中的字面量不写类型，先由上下文约束求解；求解结束后仍无约束的数值字面量取自然型（整数 `i64`、浮点 `f64`），标量、元组、数组与任意嵌套同一规则；没有自然型的字面量（`null`、空数组字面量 `[]` 及含此类无约束元素的容器等）无约束时报 `E0312_LITERAL_TYPE_UNDETERMINED`。约束来源与求解规则见 [core/01 §1.1](../core/01_types.md)。
- **`static`**：规则一同样适用，但附录 A 尚无 `StaticDecl` 产生式（附录 B.2 第 10 条），随产生式补入生效；
- `val` 右侧模式（解构绑定）见附录 A `ValStmt`；解构出的绑定语义同 §5 与 [core/02 §4.1 / §4.3](../core/02_ownership_and_borrowing.md)（不带 `own` 按四分流借用，带 `own` 消费宿主并整体置 `Moved`；`P-29` 第一步，2026-11-23 拍板）。

- **`val` 只接受不可反驳模式**（2026-10-25，[所有权细则提案](../../../plan/archive/ownership_details_proposal.md) D5）：标识符、`_`、元组解构、结构体字段解构（子模式也须不可反驳）。字面量、`null`、`some` / `ok` / `err`、枚举 / 错误变体模式写在 `val` 中报 `E0320_REFUTABLE_PATTERN_IN_VAL`，改写为 `guard x is P else { … }` 或 `if x is P { … }`；不采用“匹配失败即 panic”。

### 2.2 函数签名：三态参数、具名/默认参数、显式 `return`

- 参数三态（默认只读借用 / `mut` / `own`）与方法接收者规则（`self` / `mut self` / `own self`，只标意图不标存储域）以 [core/02 §2](../core/02_ownership_and_borrowing.md) 为权威，本卷只给文法（附录 A `Param` / `FnHeader`）；
- **调用处具名参数** `param: expr`：**裸布尔字面量实参与跳过前方默认参数时必须书写参数名标签**；默认参数在声明处给出，调用处可省略尾部默认参数；
- 返回类型非 `void` 的具名函数与多行闭包，**所有控制流出口必须显式 `return expr`**（与 §3.2 的块尾值规则不冲突：`return` 约束的是函数体出口，块尾值约束的是值位置分支块）。出口是否"显式 `return`"按语法级终止性判定（S1-6，2026-10-29）：
  1. **原子终止语句**：`return expr`、`raise expr`、`break`、`continue`、返回 `never` 的调用、handler 块终止的 `?:`/`catch` 语句表达式；
  2. **块终止**：块内含终止语句，或块尾语句本身终止；
  3. **分支终止**：`if-else` 两分支都终止才终止；穷尽 `match` 全部分支终止才终止（未穷尽的 `match` 必有逃逸出口）；`guard` 自身不终止后续语句（`else` 块发散与否只约束 `guard` 本句，见附录 A `GuardStmt` 注记）；
  4. **循环**：`while true { B }` 当 `B` 不含指向本循环的 `break` 时终止（无落出出口）；其余 `while`/`for` 不终止（`while (true)` 同，括号透明，§3.8）；
  5. **透明块**：`mask`、`uncheck`、`rcheck` 透传内块终止性；
  6. **`iter fn` 豁免**：`iter fn` 自然落出 = 迭代结束，不要求显式 `return`。

- **终止语句之后的同层语句是静态不可达代码**（2026-11-12 `S2.1c` T6，决策 `R5b`）：块内上面第 1 条的原子终止语句（`return`、`raise`、`break`、`continue`、返回 `never` 的调用）之后的同层后续语句永远不会执行。它们**照常做名字解析与类型检查**（`E0347`、`E0345` 等照报，保持全树定型），但**所有权与借用状态机不遍历**它们（[core/02 §3](../core/02_ownership_and_borrowing.md)），其中的移动、借用不报 `E0201` / `E0202` / `E0211` 等；**不新设警告码**（不报「死代码」）。块终止、`if-else` 两分支都终止、穷尽 `match` 各臂都终止（上面第 2、3 条）之后的同层语句同样不可达。无落出出口的 `while true`（第 4 条）之后的语句，所有权遍历按现状保守处理（可能多报，不会漏报），不在本条之内。

- **错误类型作泛型参数**（2026-10-25，[文法缺口提案](../../../plan/archive/grammar_gaps_proposal.md) G6）：类型形参不写 `<T ! E>`，错误类型是普通形参 `<T, E: Error>`；类型实参位置可写错误联合 `Fiber<void ! AnyError>`、`CompletionSender<T ! E>`。**绑定类型注解位**（S1-5，2026-10-29）同样允许 `T ! E`：`val r: i32 ! E1 = f(x)`。错误联合仍只出现在返回位置、类型实参位置与绑定注解位置。
- **不支持表达式位置的类型实参**（G5）：`Vec.new<i64>()`、`Vec<i64>.new()` 都不是合法写法；类型由声明处标注或调用上下文给出（`val v: Vec<i64> = Vec.new()`，规则一本就要求此处标注）。构造头 `Box<i64> { value: 1 }` 属类型位置，不受影响。

> **`effects` 子句删除脚注**：原设计 `FnHeader` 含 `EffectClause = "effects" "[" ... "]"`；按 2026-10-21 effect 推导 + 边界授予裁定（全量编译期推导，检查点收敛到模块 `allow_effects`），函数签名不再携带 `effects [...]`，附录 A `FnHeader` 已删除该产生式，关键字 `effects` 同步移出保留字表（§1.2）。块级/函数级 `mask [...]` 保留（`MaskClause` / `MaskStmt`）。
> **接收者存储语法废止脚注**：原设计 `Param` 允许 `[ParamMode] ["*"|"^"] "self"`（`own *self` / `own ^self`）；按 MVP core/02 §2.5 裁定，接收者只标意图、类型恒为 `impl` 目标 `T`，禁止 `impl heap T`，存储标注不产生任何语义（`own self` 作用于 `heap T` 实参 = 消费式解壳），故附录 A `Param` 只保留 `[ParamMode] "self"`。

### 2.3 `pub error` / `pub enum` / `pub struct` / `pub trait` / `impl` 声明

文法见附录 A §A.2。语义分属：`error` 三层签名与 `AnyError` 见 [core/04](../core/04_errors_and_effects.md)（vNext Tier-2/3 deferred）；`trait`/泛型/`delegate` 见 [`./01_traits_and_generics.md`](./01_traits_and_generics.md)。`pub error` 载荷绑定双态（借用 / `own` 消费）见 §5.3。

### 2.4 `const`、`type`、`static` 声明与属性（2026-10-25 G3 / G4；2026-11-01 `P-17` 落地）

- **`const`（编译期常量）**：`[属性] [可见性] const 名: 类型 = 编译期常量表达式`。允许出现在模块顶层、`struct` 体内与 `impl` 块内；类型标注 `: T` 与机器可读初值 `= Expr` 在所有位置（含 `library/builtin/*.jni`）一律必写，初值须满足 CTFE 子集（循环依赖报 `E0342_CYCLIC_TYPE_OR_CONST`，非常量表达式或整数常量除零/溢出报 `E0344_NON_CONST_EXPR`）。
- **`type`（顶层值类型别名、类型集别名与 Trait 约束别名，2026-11-20 `P-32` 落地）**：`[属性] [可见性] type 名[<泛型形参>] = ( TypeParamConstraint | TypeExpr )`。文法上 `TypeParamConstraint` 与 `TypeExpr` 在单名形式（如 `type E = Eq`、`type MyInt = SignedInt`）上重叠，**右侧属于哪一类按名字解析与递归分类结果判定，文法不区分**：
  1. **`ValueTypeAlias`（普通透明值类型别名）**：递归展开后既非类型集也非约束别名（含 `isize`/`usize` 平台字长透明别名），可用于任何值类型位置，允许带 `<泛型形参>`；
  2. **`TypeSetAlias`（类型集别名）**：语法上带 `|` 且无 `+`，或单目标递归指向另一 `TypeSetAlias`（如 `SignedInt`、`Numeric`、`type MyInt = SignedInt`），不允许带泛型形参（`E0343`），仅允许用于泛型约束 `<T: ...>`、关联类型约束或另一 `type` 右侧（误用于值位 / `dyn` / `impl` / 类型查询报 `E0343_TYPE_SET_IN_VALUE_POSITION`）；
  3. **`BoundAlias`（Trait 约束别名，P-32）**：语法上带 `+`（含 2B 允许的 `TypeUnionBound + TraitBounds`，`|` 紧于 `+`；禁止反向混写 `Tr + A | B` 与非 `TypePath` 接 `+`，报 `E0105`），或单目标递归指向 trait 或另一 `BoundAlias`（3A，如 `type E = Eq`、`type Key = EH`），不允许带泛型形参（4A，声明处报 `E0343`），循环依赖报 `E0342_CYCLIC_TYPE_OR_CONST`，完整语义见 [next/01 §1.1](./01_traits_and_generics.md)。
- **`static`（运行期静态存储槽 / 局部存储键描述符）**：`[属性] [可见性] static 名: 类型 = 初始化式`。`static` 是上下文关键字（只在顶层声明开头生效），类型标注与初始化式都必写，绑定不可重赋值。不带 `@tls` 的全局 `static` 只允许 `shared(mode) T`、`FiberLocal<T>` 或 `ThreadLocal<T>`（其中 `ThreadLocal<T>` 须满足 `¬DomainBound(T)`，违者报 `E0713`）；`@tls static` 为 `JnGcHeapDomain` 域局部存储槽（[next/02 §5.2 & §7.2](./02_concurrency_and_fiber.md)）。编译期常量一律使用 `const`，不再由 `static` 兼任。
- **属性**：`@名字` 或 `@名字(参数, …)`（支持键值属性参数 `key = val`），可附着于函数、结构体、枚举、错误类型、特征、类型别名、`const` 与 `static` 声明之前。文法只定外形；**有哪些属性、能附着在哪里、参数是什么，以 [next/09 属性登记表](./09_attributes_registry.md) 为单一真值源**，各属性的语义写在其所属专卷。未登记的属性名、放错位置或参数不符报 `E0112_UNKNOWN_ATTRIBUTE`。`@spin` 是保留名，走自己的产生式（§3.6、附录 A.7）。

---

## 3. 表达式体系（L1）

### 3.1 `if` / `match` 是一等值表达式

`if / else` 与 `match` 可直接参与赋值或 `return`，取代三元运算符：

```jenny
pub fn clamp_score(raw: i32) -> i32 {
    val normalized: i32 = if raw < 0 { 0 } else if raw > 100 { 100 } else { raw }
    return normalized
}
```

### 3.2 块尾值规则（S4-GAP-11 落地）

`Block = "{" { Stmt } [ Expr ] "}"`：块的**尾表达式**（无 `;`、无 `return`）即该块的值。约束：

- 尾表达式仅在**值位置**的块中有意义：`if`/`match` 分支块、`fn(...) => expr` 的多行等价块；
- **具名函数体与多行闭包体不受尾值规则豁免**：返回非 `void` 时所有出口仍须显式 `return`（§2.2）；函数体尾部的裸表达式不产生返回值（报"未使用的值"警告，不写 `return` 即视为丢弃）；**丢弃型 `*e`**（独立成行的表达式语句，含语句位 `if c { *p1 } else { *p2 }` 的块尾）报 `W0305_UNUSED_VALUE`（P-28 附录 C `R1`：是否处于丢弃位依赖外层上下文，属语义检查而非语法错误；`@safe` 不消警），提示检查上一行是否因自动分号截断了二元乘法 `*` 或漏写了 `= rhs`；
- `@apply(...)` 块切面已退役（2026-11-02 `P-07`），不进入 v1.0；需要按字段结构生成代码的场景留待 `P-16` 重新设计。

### 3.3 字面量与构造表达式

- 标量字面量：整数（含 `0x`/`0b`/`0o` 前缀与 `_` 分隔）、浮点、字符、字符串、`true` / `false` / `null`；
- 数组字面量 `[e1, e2, ...]`、元组 `(e1, e2, ...)`；
- **构造表达式** `ConstructExpr`：struct / 变体记录字面量 `TypePath { field: expr, ... }`（支持字段名简写 `{ field }`）、类型构造 `i64 { 42 }`、数组构造 `[3]i64 { 1, 2, 3 }` / `[256]u8 { fill: 0 }`；初始化项按构造头种类解释，规则见[声明处类型可见提案](../../../plan/archive/declared_type_visibility_proposal.md) §3。数组构造头与数组字面量撞形时试探解析 `"[" Expr "]" TypeExpr "{"`，完整匹配才是数组构造；
- **对象创建** `new <类型头> <值>`：`new heap Packet { … }`（MVP）；`new stack [n]T { fill: v }` 与 `new(...)` 选项括注已实现（S2.1，`next/07`；选项白名单按类型头校验，未知选项报 `E0308`）；`new gc` / `new shared[(mode)]` / `new handle` / `new arena(a)` 为 deferred；结果类型与操作数规则见 [`new` 提案](../../../plan/archive/new_expression_proposal.md) §2。堆闭包写 `new heap fn[...]`。

### 3.4 错误与可空操作符：`?` / `??` / `catch`

语义权威为 [core/04 §4](../core/04_errors_and_effects.md)，本卷给出文法与优先级位置（附录 A `PostfixOp` / `NullCoalesceExpr` / `CatchExpr`）：

| 形式 | 语义 |
| :--- | :--- |
| `expr?` | 传播：`T ! E` 出错时以当前函数错误类型返回；`T?` 为 `null` 时提前返回 `null` |
| `opt ?? fallback` | `T?` 默认值回退；右操作数可为 `return [expr]` / `break` / `continue` 提前中断（S2-PATCH-7） |
| `res catch [err] { ... }` | `T ! E` / `T!` 就地拦截恢复；简写 `val port = parse(s) catch 8080` |
| `p?.field` | 左侧是 `T?`：可空链式访问，`p == null` 时整体求值为 `null`；左侧是 `T ! E`（含 `T!`）：先 `?` 传播、再访问成员；左侧是 `T? ! E`：先传播、再接可空链（见下“`?.` 按左侧类型分派”） |

**`?.` 按左侧静态类型分派**（2026-11-12 用户裁定选项 ①，台账 D96）：
- **左侧是 `T ! E`（含 `T!`）：** `x?.f`、`x?.m(...)` 的含义是“先按 `?` 传播错误（通道相容按 [core/04 §4](../core/04_errors_and_effects.md) / `R5a`，当前函数没有错误通道或通道不相容报 `E0345`），再访问成员”，字段与方法都可以，等价于 `(x?).f`、`(x?).m(...)`。`x.get()?.f`、`h.get_mut()?.f = v` 这类写法按此成立。
- **左侧是 `T?`：** 仍是可空链，下面的 `R5c` 只针对可空链（左侧是 `T?`，或 `T? ! E` 传播之后得到的 `T?`）。
- **左侧是 `T? ! E`（2026-11-14 用户裁定）：** 先 `?` 传播（通道相容同上）得到 `T?`，**之后接可空链**：`x?.f` 等价于 `(x?)?.f`，结果是成员类型的可空包（`p == null` 时整体为 `null`）；`x?.m(...)` 因为接在可空链上，同 `T?` 的 `R5c` 报 `E0351`。
- **左侧类型推不出：** `E0348`，不猜。
- 分派由类型决定，解析保持 `OptChainExpr` 不变；检查器在定型和检查之前把左侧是 `T ! E` 的 `?.` 由内向外去糖成“传播后访问成员”（`T? ! E` 去糖成“传播后的可空链”），所以连续多个 `?.`（`a()?.b()?.c`）与逐层加括号的写法等价，语句位置、实参、绑定初值、条件等一切位置同判；下游（借用控制流、生成）按去糖后的树处理。

**`R5c`：`T?` 上的 `?.` 只支持字段访问**（2026-11-12 `S2.1c` T6，决策 `R5c`，台账 D54）：可选链后面不能接调用——`p?.m(...)`、`p?.f(x)`（`f` 是函数值字段）一律报 `E0351_OPT_CHAIN_METHOD_CALL`（此前落入笼统的 `E0348`），文法不变。改写成先判空再调：`if p != null { p.m(...) }`、`match p { null -> … some(q) -> q.m(...) }`，或给默认值 `(p ?? default).m(...)`。

**求值顺序**：一律从左到右，接收者先于实参，实参与复合字面量初始化式按书写顺序，二元运算先左后右；调用中各实参在求值完成时即进入借用 / 移交状态。规则本体见 [core/02 §2.1](../core/02_ownership_and_borrowing.md)（L0，2026-10-26）。

`catch` 是低优先级后缀构造，作用于其左侧完整表达式（含 `.await` 链）：`provider.authenticate(token).await catch err { ... }` 解析为 `(provider.authenticate(token).await) catch err { ... }`。

### 3.5 下标与调用

- 下标 `seq[i]`：下标表达式允许任意整型，语义三级模型（`get` / `get_opt` / `seq[i]` / `uncheck` 围栏免检）见 [core/01 §2](../core/01_types.md)；
- 调用 `f(a, b)`、方法 `x.m(a)`、具名实参 `f(ratio: 0.5)`（§2.2 强制具名规则）；
- `old(expr)` 与 `result` 仅出现在 `ensures` / `invariant` 契约上下文中。

### 3.6 `@spin` 编译期表达式

`@spin if cond { ... } else { ... }`（编译期条件分支，**取代旧 `#if`**）、`@spin expr { ... }`、`@spin fn` 声明；落盘目录 `.spun/`。文法见附录 A §A.7，语义见 [`./01_traits_and_generics.md`](./01_traits_and_generics.md) 与元编程卷。

### 3.7 挂起表达式 `.await`（deferred）

`Expr.await` 产生式见附录 A `PostfixOp`；语义（挂起点、帧编号、取消协议）全部见 [`./02_concurrency_and_fiber.md`](./02_concurrency_and_fiber.md)，本卷不展开。

### 3.8 分组括号透明（2026-11-06 用户裁定，R15 台账 D12；2026-11-09 S5e 落地）

**一般规则**：分组括号 `( e )`（附录 A `PrimaryExpr` 的括号分支）只决定优先级与结合，**不改变判定**——凡按表达式形态判定的规则（名义构造、语法区间、`while true` 发散、`new` 的操作数形态、负号字面量的移位量、堆闭包捕获、类型兼容、视图溯源、契约比较等），`(e)` 与 `e` 结论相同。

**例外（条文明写了括号的作用，保持不变）**：

1. **负号字面量**：`-(128)` 不是“一元负号直接作用于整数字面量”（[core/01 §1.1](../core/01_types.md) 第 3 条），按对字面量 `128` 取负的运算处理；外层括号 `(-128)` 透明。
2. **`iter fn` 调用作迭代源**：`for x in (v.iterate())` 的迭代源不是直接的 `iter fn` 调用（§7.2，报 `E0349`）。
3. **`iter fn` 调用作管道流源**：加括号的流源按普通实参（§8.3、§7.2）。

**本规则改判的写法**（各有语料正例或反例）：`val x = (Pt { a: 1 })` 是名义构造（§2.1 规则一，`E0311-P3`）；`for i in (0..3)` 是语法区间（§4.1，`E0312-P4`）；`while (true) { … }` 与 `while true` 同样发散（§2.2 第 4 条，`E0336-P3`）；`new stack ([n]T { fill: v })` 是合法操作数（[next/07 §2](./07_stack_dynamic_alloc.md) 第 5 条，`E0309-P2`）；`1 << (-1)` 的移位量是编译期负常量（[core/01 §1.1](../core/01_types.md) 移位款，`E0313-N5`）；`new heap (fn[k]() => k)` 同样检查堆闭包捕获（§6.4，`E0205-N4`）；impl 契约 `requires (k) > -1` 与 trait 契约 `requires k > -1` 相同（[next/01 §1.4](./01_traits_and_generics.md)，`E0507`）。

---

## 4. 控制流（L1）

### 4.1 循环原语：`for .. in` 与 `while`

废除三段式 `for`、`do-while`、`loop`：

1. **区间迭代**：`for i in 0..n`（左闭右开）、`for i in 0..=n`（闭区间）；`for i in (0..n)` 同（括号透明，§3.8）；
2. **容器遍历**：`for item in c`（元素借用绑定）、`for own item in own c`（消费式遍历）、`for i, item in c.enumerate()`（双绑定，见 §7.2 与 `iter fn` 的关系）；
3. **条件循环**：`while cond { ... }`；无限循环统一写 `while true { ... }`（编译器静态识别并享有与专用 `loop` 等同的到达性分析与 `never` 推导——其 MIR 等价性的**性能主张为目标值，待实测回填**）；
4. **标签跳转**：循环标签写为 `:outer for ...` / `:outer while ...`，跳出写 `break :outer` / `continue :outer`。

**迭代冻结与三态遍历的语义权威**（冻结公理、`for own` 消费移交、提前 `break` 的剩余元素析构）为 [core/02 §4.4–§4.5](../core/02_ownership_and_borrowing.md)，本卷不复制条文。

### 4.2 `guard` 提前返回

- `guard cond else { ... }`：`else` 块必须以 `return` / `break` / `continue` / `raise` 发散（`never` 收口）；发散性按 §2.2 S1-6 语法级终止性判定，不发散报 `E0338`；
- `guard x is Pattern else { ... }`：解构绑定延续到 `guard` 之后的整个剩余作用域，绑定语义见 §5.3。

### 4.3 不设 `defer`

一切资源清理收口于 `fn drop(own self)` 的 RAII 级联析构（[core/02 §3.2](../core/02_ownership_and_borrowing.md)）——同一语义只保留一种写法，且避免 `defer` 在循环体内的误用陷阱。

---

## 5. 模式匹配与 `guard` / `if is`（语法 L1；绑定语义引用 L0）

### 5.1 模式语法全集

产生式见附录 A `Pattern` / `PatternList` / `FieldPatternList`（单一真值源；2026-10-25 删除本节重抄的副本，审计 🟠-8）。

- 通配 `_`、字面量模式（含字符串字面量，求值序见 [core/01 §3.2](../core/01_types.md)）、`null` 模式；
- 绑定模式：裸标识符 `v`、显式 `val v`、消费 `own v`（§5.3）；
- 变体模式：`E.A(v)`（位置负载）、`E.A { field, other: p }`（具名负载，字段名简写或 `名: 子模式`）；路径为点分 `TypePath`，**单个裸标识符恒为绑定模式**，含 `.` 的才是路径；
- 元组模式与分组模式（`P-29` 第一步，2026-11-23 拍板）：`(p0, p1, …)`（至少两项，按分量位置递归匹配元组类型 `(T0, T1, …)`，元数不符报 `E0319`，非元组 / 引用壳分别报 `E0345` / `E0216`）与单元素分组模式 `(p)`（透明分组，不构一元组）；空 `()` 不是模式，解析期报 `E0105`；
- 可空/结果构造模式：`some(p)` / `ok(p)` / `err(p)`。

**判空的前置类型（2026-11-12 `S2.1c` T6，决策 `R5d`；2026-11-26 `G-40` 明确内建可空边界）：** `some(...)` 模式与 `null` 模式（`x is null`、`match` 的 `null` 臂）严格要求被测表达式的静态类型是可空类型 `U?`（含可空引用 `heap? U`、`handle(own)? U` 等）；`== null` / `!= null` 另允许用于内建可空胖指针（`arena` 族与弱柄 `handle U`，C15 布尔判等、不做类型窄化），但对内建可空指针写 `is null` / `match ... { null -> ... }` 报 `E0345_TYPE_MISMATCH`（提示改用 `== null` / `!= null`）；被测表达式是非空类型，或裸类型形参 `T`，统一报 `E0345_TYPE_MISMATCH`（要判空的泛型写 `T?`）。类型层规则见 [core/01 §6](../core/01_types.md)。

**模式类型头相容（2026-11-26 台账 `D242`，用户裁定）：** `match`、`if is`、`guard is` 与 `val` 解构中的结构 / 变体模式，其类型头须与被测位置的静态类型相容（先展开双方类型别名，按声明身份比较，跨包同名异源类型不相容，见 [core/01 §1.4](../core/01_types.md) 第 1 条），不相容报 `E0345_TYPE_MISMATCH`（语料 `E0345-N323`～`N345`、`E0345-P95`～`P97`）：
- **显式泛型实参**：模式头显式写出泛型实参（如 `Box<bool> { v }`、`Opt<bool>.V(k)`）时，实参须与被测类型的泛型实参一致，否则报 `E0345`（`E0345-N342`、`E0345-N343`）；省略泛型实参按被测类型实例推导；
- **错误与错误联合**：被测类型为 `AnyError` 时只允许匹配具名 `error` 变体，匹配结构体或普通枚举报 `E0345`（`E0345-N333`）；`T ! (E1 | E2)` 的 `err(...)` 子模式只允许匹配该联合内的成员错误变体（含 `AnyError` 成员放行具名 `error` 变体），其余报 `E0345`（`E0345-N331`、`E0345-N332`）；
- **泛型形参（Q3）**：裸类型形参 `T` 与类型集约束形参（如 `T: Ints`）按定义处检查，作被测值直接匹配具体结构 / 变体模式报 `E0345`（`E0345-N334`、`E0345-N335`；[core/01 §1.4](../core/01_types.md) 第 4 条）；
- **引用壳与 `dyn`**：`heap` / `arena` / `borrow` / `handle` 等存储与借用壳的模式匹配见 [core/02 §2.3.1](../core/02_ownership_and_borrowing.md) 第 5 条与 [next/05 §2.3](./05_handle_and_runtime_borrow.md)；`dyn Trait` 向下转型与限定变体拒绝见 [next/01 §2.3](./01_traits_and_generics.md)。

> **`val` 绑定标记脚注**：MVP core/02 §4.3 示例写 `E.A(val v)`，core/04 §2.3 示例写裸标识符 `IoError.SyntaxError(line, col)`。本卷统一：**裸标识符与 `val v` 完全等价**，均引入借用绑定（`val` 为可选的显式标记，与局部绑定声明镜像）；`own v` 才是语义不同的消费绑定。

**结构体的恒真类型测试（2026-11-16 台账 `D82`，用户裁定 ②）：** 被匹配位置的静态类型就是结构体 `R` 时，`is` / `match` / `guard` 里的裸 `R`（`r is R`；文法里单个裸标识符恒为绑定模式，这里是名字恰为类型名的绑定）与空记录 `R {}` 是恒成立的类型测试，没有可解构的内容，报 `E0319_PATTERN_SHAPE_MISMATCH`，提示去掉这次测试，或写出字段 `R { a }` 解构。嵌套位置（字段模式 `inner: R {}`、变体载荷 `E.P(R {})`）按该位置的静态类型同判。`match` 臂顶层单独写的 `R` 仍按绑定名，与类型同名报 `E0316`；`dyn` 向下转型只收 `R(v)`（`D92`）；被匹配值是泛型 `T`、枚举或 `dyn` 时静态类型不是 `R`，不在此列。

**模式形状规则**（2026-10-25 D4）：具名字段变体（`Rejected { reason, parent }`）只能用字段模式解构，元组变体只能用位置模式；形状不符（位置模式套具名变体、字段模式套元组变体、位置模式个数与声明不符）报 `E0319_PATTERN_SHAPE_MISMATCH`。

### 5.2 `match`：穷尽性与值表达式

- `match` 必须**穷尽**（编译期检查 `E0337`，S1-4，2026-10-29；`_` 通配或**不可反驳绑定臂** `n -> …` 收口）；严禁 `if let` 旧语法。**带 `if` 守卫的臂一律不计入穷尽**——穷尽判定只看未加守卫的臂。按被匹配值类型分域判定：
  - **有限域可枚举**：枚举须覆盖全部变体；`T?` 须 `some(…)` + `null` 两臂；`T ! E` 须 `ok(…)` + `err(…)` 两臂；`bool` 须 `true` + `false` 两臂；结构体为单构造域，未加守卫的同型解构臂即穷尽；
  - **非有限域或已知不可枚举**（标量整型/浮点/字符、`str`/`String`/`literal`、切片/元组/数组/函数/`dyn`/引用构造器、内建名义类型）：必须 `_`、裸绑定臂或**全不可反驳子模式的无守卫元组臂**（如 `(a, b) -> …`、`(_, _) -> …`，`P-29` 附录 E 第 6 项，第一步保守不做乘积域穷尽性）收口；
  - **被匹配值类型在本处不可见**（未解析/导入类型）：按 Q4 免报。
- `match` 臂形式为 `Pattern [if guard_expr] -> (Expr | Block)`（作为值表达式时各臂类型必须一致）：

```jenny fragment
val desc = match ev {
    NetEvent.Ping(ms) if ms > 1000 -> "slow"
    NetEvent.Ping(_) -> "ok"
    _ -> "other"
}
```

> **裁定（2026-10-21，编译器重构立项时落锤）**：`match` 臂分隔符采用 **`->`**（MVP core/02 现行示例），与闭包单行体 `=>` 形成视觉区分；旧形式化 §2.6 的 `=>` 废止。附录 A `MatchArm` 终结符与全卷示例已统一为 `->`。

### 5.3 绑定语义（引用 L0，不复制条文）

`match` / `if x is P` / `guard x is P else` 三处引入的解构绑定，其所有权语义**统一由 [core/02 §4.6 借用绑定演算](../core/02_ownership_and_borrowing.md) 规定**：

- 默认（裸标识符 / `val` 标记）按载荷特征四分流（core/02 §4.1，2026-10-26）：`UniqueMove` 载荷为**借用绑定**，类型不变、状态 `Borrowed(host)`、三禁忌（禁 `own` / 禁 `mut` / 禁逃逸），宿主在对应分支/表达式求值期间锁定；`TrivialCopy` 载荷按值拷贝、`SharedValue` 载荷自动 retain，二者是独立新值，不锁宿主；视图载荷按位复制，Origin 继承宿主；
- **`own` 标记 = 消费型模式绑定**（如 `if msg is Message.Data(own buf)`）：获得完整所有权，合法前提是该位置的值本身可消费；
- `&&` 链中 `x is P(v) && v.field > 0`：左侧绑定向右侧传递（优先级表第 10 级）。左侧是 `own` 绑定（`x is P(own v) && …`）时，右侧只按只读借用使用 `v`，整个条件为真才移出（[core/02 §4.3](../core/02_ownership_and_borrowing.md)，2026-11-17 裁定，台账 `D158`）。`own` 绑定只能写在有作用域的位置：写在 `||` 的操作数里、`!` 下面、值位置或 `match` 臂守卫里的 `is` 没有作用域，报 `E0211`（同节，台账 `D159`）。

### 5.4 `if is` / `guard is`

```jenny fragment
if node.next is some(p) { visit(p) }           // p 为借用绑定，分支体内锁定 node.next
guard pkt is Packet.Data(payload) else { raise NetError.Malformed }
// payload 绑定延续至 guard 之后的剩余作用域
```

---

## 6. 闭包（三轨完整版；`heap fn` / `gc fn` / `own` 捕获 deferred）

### 6.1 零隐式捕获铁律（`E0212`）与捕获项全集

闭包统一用 `fn` 关键字（避免 `|x|` 与 `|` / `||` / `|>` 冲突）。**未写 `[...]` 的闭包强制零捕获**（纯函数，`env_ptr = NULL`）；引用外层变量而未声明即报 `E0212`，`fix_recipe` 提示补齐 `fn[k](...)`。捕获项全集（含栈轨以外，标注 deferred）：

**闭包参数类型可省略的唯一情形**（2026-10-25 G7）：闭包字面量**直接作为实参**、且对应形参（含 `|>` 注入后的形参）是已知的函数接口类型时，参数类型由该接口类型逐位给出，可以省略；其余位置（绑定到变量、作返回值、存入字段）必须写全。期望类型只来自被调函数的形参类型，不来自返回值或后续使用。

| 捕获语法 | 语义 | 外层变量状态 | 允许轨道 |
| :--- | :--- | :--- | :--- |
| 无 `[...]` | 零捕获纯函数 | 无 | `fn` / `heap fn` / `gc fn`（后两者 deferred） |
| `fn[v](...)` / `fn[k = expr](...)` | 只读借用捕获 | `v` 在闭包存活期锁定为借用（[core/02 §4.6](../core/02_ownership_and_borrowing.md)） | 仅栈轨 `fn`（禁逃逸，`E0205`） |
| `fn[mut w](...)` | 可变借用捕获 | 要求 `var w` 且 `σ(w) = Alive`，闭包存活期独占锁定 | 仅栈轨 `fn`（禁逃逸，`E0205`） |
| `fn[copy k](...)` / `fn[copy alias = expr](...)` | 按值拷贝捕获，要求 `TrivialCopy(k) ∨ SharedValue(k)`（后者织入 `retain`，S1-PATCH-12）；不满足（含视图）报 `E0225`；只读借用捕获 `fn[k = expr]` 的初始化器为右值时按语句级临时封锁处理（core/03 §3.4，`E0207`） | 与外层彻底解耦，不构成借用绑定 | 全部轨道 |
| `fn[own p](...)` (deferred) | 所有权移入捕获（要求 `UniqueMove` 或值结构体；`gc fn` 下须满足 `¬TreeOnly(p)`，违者报 `E0335`，随闭包环境销毁合成析构、体内视同成员禁再次移出，2026-11-27 Wave 2 `Q10`） | `p` 立即置 `Moved`；闭包销毁时级联 `drop` | `heap fn` / `gc fn`（`arena × fn` 已于 §1.7.1 统一拒报 `E0304`）；**受控例外**（2026-10-26 全量推演 C-36）：直接作为实参传给 `FiberScope.spawn_local` / `spawn_parallel` 的闭包字面量可以 `own` 捕获（vNext），环境随投递移入子任务帧（next/02 §4 规则 4.3），`spawn_parallel` 要求 `own` 捕获项 `Send`；其他位置维持 deferred |

> **`gc fn` 捕获显式化裁定脚注（2026-11-27 Wave 2 `Q10` 取代旧 `S1-GAP-5 / S1-PATCH-5` 裸捕获重载）**：与 `new heap fn` 完全对齐——`new gc fn[...]` **只收 `[copy x]`（`TrivialCopy ∨ SharedValue`，含 `gc T` 与 `gc(weak) T`，其中 `gc T` 捕获即 `rc++`、闭包销毁时 `rc--`）与 `[own v]`（`¬TreeOnly(v)`，违者报 `E0335`）**；在 `new gc fn` 上裸写 `[x]`（即使 `x: gc T`）一律按栈借用捕获报 **`E0205_STACK_CLOSURE_ESCAPE`**，废止旧 `GC-25` / `S1-PATCH-5` 允许裸写 `new gc fn[h]` 的特例，消除与 `new heap fn` 的语法分裂。
> **`[copy v]` 特征裁定脚注（S1-PATCH-12）**：原设计 03 §4.1 称 `[copy v]` "要求 `TrivialCopy`（标量、`String` 等）"——`String` 实为 `SharedValue`（按位拷贝不 `retain` 即双释放）。已按 MVP core/02 §1 修正为 `TrivialCopy ∨ SharedValue`。
> **捕获借用绑定时环境存什么（2026-10-25 S1 推演 S-13，S5 落地）**：被捕获的名字本身是借用绑定（`for` 元素、模式绑定）时，闭包环境存的是该绑定**所借位置**的地址（对被借元素再借用），不是绑定槽的地址——绑定槽可能在更短命的帧上且每轮迭代被覆盖。此规则对全部栈闭包成立，与 [core/02 §4.3](../core/02_ownership_and_borrowing.md) “借用绑定的 Origin 追溯到宿主”一致。

### 6.2 多级嵌套捕获四公理

1. **逐层显式接力**：内层闭包只能捕获直接外层作用域已有的变量；需要更外层变量时，中间层必须在自己的 `[...]` 中接力——每层闭包头部的 `[...]` 都是其环境结构体字段的完整清单；
2. **权限单调递减与重借用**：`Perm(L2, v) ≤ Perm(L1, v)`；`[v]`/`[copy v]` 之内不能再 `[mut v]`（违者 `E0106`）；`[mut v]` 之内 `[mut v]` 构成栈上重借用，内层存活期冻结外层直接访问；
3. **`[own p]` 宿主成员绑定（消灭 `FnOnce` 分裂）**（deferred，随 `heap fn` 回归）：`own p` 绑定在闭包对象自身生命周期上（随闭包销毁而 `drop`）；在闭包体内 `p` 视同成员字段，允许内层栈闭包按 `[p]` / `[mut p]` 借用，但**静态禁止在可重入闭包体内 `own p` 将其单独移出（`drop p` 同理，drop 提案 v3.1 §2）**；单次消费范式 = 捕获可空槽位 `heap? T` 并在体内 `if slot.take() is some(p) { ... }`；
4. **字段捕获初始化器**：方法内捕获 `self` 的字段用 `[copy limit = self.limit]` 显式别名，不冻结整个 `self`。

### 6.3 签名擦除与三轨 ABI

- `fn[...](...)` 是**值构造语法**；`fn(A) -> B` 是**函数接口类型**。接收方高阶函数的形参签名**永远不写 `[...]`**；接口类型的参数可带模式、不写名字：`fn(mut FiberScope) -> void ! TaskError`（2026-10-25 G2）。函数接口类型必须完全一致（2026-11-05 R12 补充裁定第 1 条、R13 补充裁定第 3 条）：元数、形参类型、模式、返回类型、错误规格都要相同，嵌套的 `fn` 同样适用。`fn(T)` 与 `fn(own T)`、`fn(mut T)` 互不相同，赋值、传参、返回、`if` 和 `??` 各臂都不做转换，不符报 `E0345`。`heap fn` 与栈 `fn` 用同一条规则。
- 子类型适配：`heap fn(A)->B <: fn(A)->B`（独占堆闭包可自动借用上行为栈接口）；`gc fn(A) -> B` 保持托管类型传递，禁止脱壳或经 `*f` 借出擦除为栈接口 `fn(A) -> B`（一律报 **`E0215`**，2026-11-27 Wave 2 `Q3`，规则衔接 [`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) 与 [`./01_traits_and_generics.md`](./01_traits_and_generics.md) §2.1）；

| 接收方形参类型 | 意图 | 可传入的闭包值 | 物理布局（结构性事实） |
| :--- | :--- | :--- | :--- |
| `f: fn(A) -> B` | 仅调用期同步执行，绝不逃逸存储 | 零捕获 `fn(...)`、栈借用 `fn[a, mut b](...)`、`new heap fn[...]`（自动借用，deferred）；严禁 `gc fn` 及 `*gc_fn`（`E0215`，`Q3`） | 16B `{ env, call }` |
| `own f: heap fn(A) -> B` (deferred) | 接管唯一所有权，跨线程发送或延后销毁 | 零捕获 `fn(...)`、`new heap fn[own p, copy k](...)`；严禁栈借用闭包（`E0205`） | 24B `{ env, call, drop_fn }` |
| `f: gc fn(A) -> B` (deferred) | 多所有者共享保存回调 | 零捕获 `fn(...)`、`new gc fn[copy k, copy h](...)`、`new gc fn[own p](...)`（`¬TreeOnly(p)`，违者 `E0335`）；严禁裸捕获（`E0205`，`Q10`）、栈借用闭包与 `heap fn` | 16B `{ gc_env, call }` |

> **L2 措辞降级**：原设计称栈闭包传参"100% 零堆分配"——该主张改写为**目标值（待实测）**：栈轨环境在调用方栈帧构造、不触发堆分配是设计意图，实际指令级证据待 M4 基准回填。16B/24B 布局为结构性 ABI 事实，不属于性能主张。

```jenny fragment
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

// (deferred) 逃逸闭包：heap fn + [own]/[copy] 自包含捕获
pub fn make_uploader(own buf: heap ImageBuffer, retry: i64) -> heap fn() -> bool {
    return new heap fn[own buf, copy retry]() -> bool {
        return send_raw(buf, retry)
    }
}
```

### 6.4 栈闭包禁逃逸（`E0205`）

含借用捕获的闭包是栈绑定视图（`IsView` 为真），服从 [core/03](../core/03_views_and_origin.md) 全部视图公理：不得 `return`、不得存入容器、不得赋给比源长寿的绑定。

---

## 7. 生成器 `iter fn` / `yield`（deferred；S1-PATCH-10 落地）

> **deferred 回归前置条件**：(a) [core/02 §4.6](../core/02_ownership_and_borrowing.md) 借用绑定演算（已落地，是元素绑定语义载体）；(b) MVP M2 控制流编译器切片完成；(c) 本节五问闭环经 vNext 纸面推演（落 `docs/design/specs/tests/`）复审通过后才进入实现。

### 7.1 语法

`iter fn` 在 `FnHeader` 上以 `iter` 前缀标记（附录 A），函数体内可使用 `yield expr`（`YieldStmt`）：

```jenny
struct Seq<T> { data: Vec<T> }

impl<T> Seq<T> {
    pub iter fn items(self) -> T {
        for i in 0..self.data.len() {
            yield self.data[i]
        }
    }
}
```

### 7.2 核心裁定：`iter fn` 调用是原位展开的语法构造，**不是值**

针对 S1-GAP-10 的五个开放问题，逐问裁定：

1. **可逃逸性**：`iter fn` 的调用表达式**不产生值、无类型**，不能赋给变量、不能作为参数/返回值、不能存入容器。它只能出现在两个语法位置：(a) `for ... in <iter-call>` 的迭代源位置；(b) `|>` 惰性管道的流源位置（§8.3）。出现在其他任何位置静态拒绝（语法位置约束，报 **`E0349_ITER_CALL_NOT_VALUE`**；MVP 位面 `|>` 流源属 deferred，报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`）。内建 `iter fn` 为 `现行`（`next/10` 表 4 形态列），用户 `iter fn` 声明与 `yield` 体仍为 `deferred`（`iter`/`yield` 前缀在 MVP 报 `E0109`）。禁止 `iter fn` 调用作消费式遍历迭代源（`own` 迭代源或 `own` 绑定位，报 `E0211`）；禁止括号或条件表达式包裹迭代源（同位 E0349）。
2. **非融合降级路径**：**不存在**。"流融合"不是优化而是**定义**：`for x in c.items() { body }` 的语义恒等于将 `items` 体原位展开为循环骨架、将 `body` 代入 `yield` 点的代码。不存在"融合不成立时的备选语义"，因此程序语义不依赖优化层级。
3. **跨 `yield` 资源的析构时点**：由定义直接确定——`iter fn` 体内跨 `yield` 存活的 `NeedsDrop` 局部量，其析构时点 = 原位展开后等价代码的词法作用域出口，与手写循环完全一致；确定性 RAII 不被破坏。
4. **提前退出清理序**：消费者在 `for` 体内 `break` / `return` / `raise` / `?` 时，清理按展开后代码的词法嵌套序执行：迭代体局部量（内层）先按声明逆序析构，生成器跨 `yield` 局部量（外层）随后按声明逆序析构，整体严格 LIFO。
5. **`for x in c` 与 `iter fn` 的脱糖关系**：两条路径按迭代源形态分流——
   - `for x in c`（`c` 为容器值/借用）：元素借用绑定遍历（[core/02 §4.6](../core/02_ownership_and_borrowing.md)），循环期容器结构冻结；
   - `for x in c.items()`（`iter fn` 调用）：原位展开；
   - `for i, item in c.enumerate()`：`enumerate()` 本身即 `iter fn`，每次 `yield` 产出二元负载，`for` 的双绑定形态对其进行解构。

### 7.3 `yield` 的绑定规则

- `yield expr` 产出的元素在消费者侧以**借用绑定**接收（三禁忌适用）；`TrivialCopy` / `SharedValue` 元素按 §5.3 的拷贝/retain 规则绑定；
- **严禁 `yield own <元素>`**（把容器元素的 `UniqueMove` 所有权移出会造成二次迭代的双释放）——`UniqueMove` 元素容器经 `iter fn` 遍历时，元素投影为只读借用绑定；消费式移交的唯一合法形态是 `for own x in own c`（core/02 §4.5）。

---

## 8. 管道操作符 `|>`（L1）

### 8.1 脱糖规则

左结合，将嵌套调用转为从左到右的数据流：

1. **第一参数注入**：`x |> foo()` ⟹ `foo(x)`；`x |> bar(a, b)` ⟹ `bar(x, a, b)`；
2. **`_` 占位符**：`x |> write_to(stream, _, timeout)` ⟹ `write_to(stream, x, timeout)`；每个 `|>` 右侧最多一个 `_`（左侧只求值一次），多于一个报 `E0113`；`_` 只在右侧调用的顶层实参位是占位，嵌套调用的实参里、管道之外的 `_` 不是值，报 `E0347`（2026-11-09 R15 台账 D34）。

`|>` 右侧必须是调用形态（附录 A `PipeRhs`），实参可带 `_` 占位符或具名标签。

脱糖之后的模态与直接调用是同一条规则（2026-11-05 R4-A，与 R3-B 配套）：`own` 不合成。`mut` 写不出在管道左端，形参是 `mut` 时由检查器合成 `mut`，这是唯一例外。`?.` 目前只支持字段访问 `p?.field`；`p?.m()` 保持拒绝（`E0348`），方法链暂缓（R8-A）。

### 8.2 示例

```jenny fragment
val report = raw_text
    |> trim()
    |> split('\n')
    |> map(fn(line) => parse_entry(line))
    |> filter(fn(entry) => entry.is_active)
```

（`fn(x) => expr` 为单行闭包简写，等价于 `fn(x) -> T { return expr }`；此处参数省略类型，依据 §6.1：闭包直接作实参，形参类型由 `map` 的签名给出。）

### 8.3 急切 / 惰性裁定（S1-PATCH-11 落地）

- **`std` 容器的 `map` / `filter` 等为急切求值**：逐层构造中间集合，中间产物为普通局部容器，按词法 LIFO 析构——析构时点可推导、可观察；
- **惰性流由 `iter fn` 管道承担**（§7，`iter fn` 调用可作为 `|>` 链的流源原位展开）；
- 中间集合若元素为视图（如 `split` 产出 `str` 的集合），其容器整体传染为视图、缓冲归属与 `Origin` 并集传播的规则属视图演算范畴，以 [core/03](../core/03_views_and_origin.md) 及 [`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) 为权威，本卷不展开（S1-PATCH-6 的落点在类型/视图卷）。

---

## 9. 语言铁律速查（违反即错）

1. 严禁 `&T` / `&mut T` / `&self` / `&mut self` / `&heap T` / `&gc T`；参数与接收者默认只读借用，原地修改写 `mut`、接管所有权写 `own`；
2. 严禁 `view struct` 与 `<'a>` 生命周期标注（`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除 Arena 品牌系统，无任何受控例外）；
3. 严禁 `? :` 三元运算符（条件取值用 `if` 值表达式）；严禁 `++` / `--`；
4. 严禁 `if let` / `let`（统一 `val` / `var` / `if x is Pattern`）；
5. `if` / `match` 是值表达式；具名函数与多行闭包返回非 `void` 时所有出口必须显式 `return`；
6. `@spin if` 取代 `#if`；编译期元编程统一 `@spin`，落盘 `.spun/`；
7. 闭包零隐式捕获（`E0212`）；接收方签名永不写 `[...]`；
8. 赋值仅为语句，不可嵌套于值表达式；
9. 具名错误必须 `pub error` 声明，普通 `enum` 严禁用于 `T ! E` / `raise`。

---

## 附录 A：完整 ISO EBNF（S1-PATCH-14 + S2-PATCH-7 完整版落地）

> 相对旧形式化 §2 的补全：表达式层级全链（`BitAnd`/`BitOr`/`Shift`/`Add`/`Mul`/`Unary`/`Postfix`/`Call`）、`CatchExpr`、`MaskStmt`、`UncheckStmt`、`??` 提前中断右操作数、`AwaitOp`、`ConstructExpr`/`NewExpr`/`SpinExpr` 产生式、`PatternList`/`FieldPatternList`、字面量展开、`Label`、`TypeArgs`。删除项：`EffectClause`（推导制裁定）、接收者存储前缀（core/02 §2.5 裁定）。`iter`/`.await`/`dyn` 以及 `heap` 以外的存储/引用构造器（`gc`/`raw`/`arena`/`handle`/`borrow`/`shared`）、`heap dyn`/`heap fn` 相关产生式与 `new` 的 `gc`/`shared`/`handle`/`arena` 类型头为 **deferred 特性**的文法预留，实现以对应 vNext 卷推演通过为准。`new stack` 类型头与 `new(...)` 选项括注已随 S2.1 落地（`next/07`）。

```ebnf
(* ==================== A.1 模块与导入 ==================== *)
ModuleFile      = [ ModuleDecl ] , { ImportDecl | TopLevelDecl | BlueprintTest } ;
ModuleDecl      = "module" , ModulePath ;
ModulePath      = Ident , { "." , Ident } ;              (* 路径分隔符统一为 "."（2026-10-24 拍板）；"::" 报 E0110 *)
ImportDecl      = [ "pub" ] , "import" , ModulePath , [ "." , "{" , IdentList , "}" ]
                | "import" , "c" , StringLit , "as" , Ident ;
IdentList       = Ident , { "," , Ident } ;
TopLevelDecl    = ErrorDecl | EnumDecl | StructDecl | TraitDecl | ImplDecl
                | FnDecl | ConstDecl | TypeAliasDecl | StaticDecl | SpinDecl ;
ConstDecl       = [ AttributeList ] , [ Visibility ] , "const" , Ident , ":" , TypeExpr , "=" , Expr ;   (* 编译期常量声明；类型与机器可读初值必写，§2.4 *)
TypeAliasDecl   = [ AttributeList ] , [ Visibility ] , "type" , Ident , [ TypeParams ] , "=" , ( TypeParamConstraint | TypeExpr ) ;   (* 顶层值类型别名、类型集别名与 Trait 约束别名，右侧归类按名字解析与递归分类判定，§2.4 / P-32 *)
StaticDecl      = [ AttributeList ] , [ Visibility ] , "static" , Ident , ":" , TypeExpr , "=" , Expr ;   (* static 为上下文关键字；类型与初始化式必写，§2.4 *)
AttributeList   = Attribute , { Attribute } ;
Attribute       = "@" , Ident , [ "(" , [ AttrArg , { "," , AttrArg } ] , ")" ] ;   (* 属性名、附着位置与参数由 next/09 属性登记表登记；spin 为保留名，走 SpinDecl / SpinExpr *)
AttrArg         = [ Ident , "=" ] , ( Literal | Ident ) ;

(* ==================== A.2 类型与契约声明 ==================== *)
Visibility      = "pub" | "pkg" ;
ErrorDecl       = [ AttributeList ] , [ Visibility ] , "error" , Ident , "{" , ErrorVariant , { ( "," | "\n" ) , ErrorVariant } , [ "," ] , "}" ;
ErrorVariant    = Ident , [ "(" , TypeList , ")" | "{" , FieldList , "}" ] , [ "=" , StringLit ] ;   (* 变体文案，message() 的默认来源（2026-10-25 E3） *)
EnumDecl        = [ AttributeList ] , [ Visibility ] , "enum" , Ident , [ TypeParams ] , "{" , EnumVariant , { ( "," | "\n" ) , EnumVariant } , [ "," ] , "}" ;
EnumVariant     = Ident , [ "(" , TypeList , ")" | "{" , FieldList , "}" ] ;
StructDecl      = [ AttributeList ] , [ Visibility ] , "struct" , Ident , [ TypeParams ] , "{" ,
                  { ( ConstDecl | FieldDecl | InvariantClause | InvariantBlock | DelegateClause ) , [ "," ] } , "}" ;   (* 成员以换行或逗号分隔，允许尾逗号（2026-10-25 1C G9） *)
FieldDecl       = [ Visibility ] , Ident , ":" , TypeExpr , [ "=" , Expr ]
                | [ Visibility ] , "..." , Ident , ":" , Ident ;   (* 仅用于 StructDecl；字段可见性见 surface/02 §1.1，P-26；包字段 pub ...p: T 仅限 @builtin 声明，类型位限本声明的参数包名且不带默认值，P-29 *)
VariantField    = Ident , ":" , TypeExpr , [ "=" , Expr ] ;   (* 枚举 / 错误变体记录载荷字段不设可见性修饰符，P-26 #2 / FV-10 *)
FieldList       = VariantField , { ( "," | "\n" ) , VariantField } , [ "," ] ;
InvariantClause = "invariant" , Expr ;
InvariantBlock  = "invariant" , "{" , { Expr } , "}" ;   (* 块形式 = 各表达式之合取；C1.4 前置裁定：seed_10 实扫 10/20 文件使用块形式，为自然创作形态 *)
DelegateClause  = "delegate" , TypePath , "to" , "self" , "." , Ident ;   (* deferred：随 next/01 卷回归，见附录 B.3 *)
TraitDecl       = [ AttributeList ] , [ Visibility ] , "trait" , Ident , [ TypeParams ] , [ ":" , TraitBounds ] , "{" ,
                  { AssocTypeDecl | TraitMethodDecl } , "}" ;
                (* 超 trait 子句用于内建蓝图；用户 trait 仅允许声明内建标记 NonView / Boxable（P-33 Q7-B′），其余组合请用 + 或约束别名 *)
AssocTypeDecl   = "type" , Ident , [ ":" , TraitBounds ] ;
TraitMethodDecl = FnHeader , [ Block ] ;
ImplDecl        = "impl" , [ TypeParams ] , TypePath , [ "for" , TypeExpr ] , "{" ,
                  { DelegateClause | FnDecl | AssocTypeBinding | ConstDecl } , "}" ;
                (* 注：目标是模式而非类型头——良构/匹配/不相交/提供者次序见 next/01 §1.5（P-24） *)
AssocTypeBinding = "type" , Ident , "=" , TypeExpr ;   (* S1-10 裁定 2026-10-30：impl 内关联类型绑定 *)

(* ==================== A.3 函数、参数与契约 ==================== *)
FnDecl          = [ AttributeList ] , FnHeader , [ Block ] ;
FnHeader        = [ Visibility ] , [ "async" | "iter" ] , "fn" , [ Ident ] , [ TypeParams ] ,
                  "(" , [ ParamList ] , ")" , [ "->" , ReturnSpec ] ,
                  [ MaskClause ] , { ContractClause } ;
                (* 函数名只在内建蓝图的 @operator / builtin_op 函数上可省略（P-31 #19）；用户代码仍必填 *)
                (* 注：原 EffectClause 已按推导制裁定删除；"iter" 与 "async"（上下文关键字，next/02 §1.1）为 deferred *)
ParamList       = Param , { "," , Param } , [ "," , VariadicParam ] | VariadicParam ;
Param           = [ ParamMode ] , "self"
                | [ ParamMode ] , Ident , ":" , TypeExpr , [ "=" , Expr ] ;
ParamMode       = "mut" | "own" ;
VariadicParam   = "..." , Ident , ":" , TypeExpr ;
ReturnSpec      = TypeExpr , [ "!" , ErrorSpec ] ;
ErrorSpec       = TypePath | "(" , TypePath , { "|" , TypePath } , ")" | (* 空：T! ≡ T ! AnyError *) ;
MaskClause      = "mask" , "[" , IdentList , "]" ;
ContractClause  = "requires" , Expr , [ "else" , Expr ]
                | "ensures" , Expr ;

(* ==================== A.4 类型表达式 ==================== *)
TypeParams      = "<" , GenericParam , { "," , GenericParam } , ">" ;
GenericParam    = ConstGenericParam | PackGenericParam | TypeParam ;
PackGenericParam = "..." , Ident ;   (* 类型参数包 <...T>：同列表至多一个、必须是最后一项、不带约束且不与 const 同列表；第一步仅限 @builtin 声明，用户代码报 E0117，P-29 *)
ConstGenericParam = "const" , Ident , ":" , TypePath ;   (* 仅限共 12 个允许的离散值类型/别名：i8..u64、isize/usize、bool、char，P-17 §2.5 *)
TypeParam       = Ident , [ ":" , TypeParamConstraint ] ;
TypeParamConstraint = TypeUnionBound , [ "+" , TraitBounds ] | TraitBounds ;   (* P-32 #2B / D225：| 紧于 +，先并集再按 trait 过滤；禁止 Tr + A | B *)
TraitBounds     = TypePath , { "+" , TypePath } ;
TypeUnionBound  = TypeExpr , "|" , TypeExpr , { "|" , TypeExpr } ;
TypeExpr        = BaseType , [ "?" ] ;
BaseType        = ScalarType
                | RefCtor , [ "?" ] , TypeExpr                        (* 存储/引用构造器（命名统一提案）：内层 TypeExpr 贪婪吸收 ?——heap T? 解析为 heap 套 T?（语义层禁止，E0304，§1.7.1 第 1 条），heap? T = Option<heap T>；heap dyn / heap fn 与 heap 以外的构造器 deferred *)
                | "[" , Expr , "]" , [ "?" ] , TypeExpr               (* 定长栈数组 [N]T：长度位支持编译期常量表达式 Expr，如 [4]i32、[N]T、[2 + 2]i32；[N]? T ≡ ([N]T)? 是可空数组（P-27 NS-2）；元素由后缀 ? 直接产出时报 W0304（NS-4，§1.7） *)
                | [ "mut" ] , "[" , "]" , [ "?" ] , TypeExpr          (* 切片视图 []T（恒只读共享）与 mut []T（独占可变，P-38 Q1）；[]? T ≡ ([]T)?，mut []? T ≡ (mut []T)?（P-27 NS-1 / P-38 Q1）；[]T? 与 mut []T? 的 ? 属于元素，元素由后缀 ? 直接产出时报 W0304（NS-4，§1.7）；new mut []T / new stack mut []T 报 E0105 *)
                | [ "mut" ] , "dyn" , TypePath                        (* 栈借用 dyn / mut dyn：deferred *)
                | "(" , TypeExpr , "," , TypeExpr , { "," , TypeExpr } , ")" (* 元组：至少两项；() 不是类型，解析期报 E0105 提示改用 void，P-29 *)
                | "(" , TypeExpr , ")"                                (* 分组：单元素圆括号不是一元组 *)
                | "fn" , "(" , [ FnTypeParam , { "," , FnTypeParam } ] , ")" , "->" , ReturnSpec (* 栈闭包接口类型；参数可带模式 fn(mut T)（2026-10-25 1C G2） *)
                | TypePath ;                                          (* 具名类型 / 模块限定 / 关联类型投影，统一点分 *)
RefCtor         = "heap"                                              (* 原生独占堆 *)
                | "gc" , [ "(" , "weak" , ")" ]                       (* 托管堆 / 代际弱引用 *)
                | "raw"                                               (* 外来地址 *)
                | "arena" , [ "(" , "mut" , ")" ]                     (* Arena 域内引用；mut 仅限非 str 平凡类型，P-35，2026-11-24 拍板，S2.3-1b 落地移除品牌 *)
                | "handle" , [ "(" , "own" , ")" ]                    (* 池槽句柄：handle T 弱柄（内建 null）/ handle(own) T 唯一所有权主柄（P-20，2026-11-11 拍板） *)
                | "borrow" , [ "(" , "mut" , ")" ]                    (* 运行期读 / 写借用 guard *)
                | "shared" , [ "(" , SharedArgs , ")" ] ;             (* 跨线程共享 *)
SharedArgs      = SharedMode , [ "," , "weak" ] | "weak" ;            (* weak 固定尾置；仅经 shared 构造器可达，门禁随 RefCtor *)
SharedMode      = "readonly" | "mutex" | "rwlock" | "atomic" ;        (* readonly 为默认，规范形省略；门禁随 RefCtor *)
TypePath        = PathHead , { "." , PathSeg } ;                      (* 逐段由名字解析分类（surface/02 §7）*)
PathHead        = "Self" | PathSeg ;
PathSeg         = Ident , [ "<" , TypeArgList , ">" ] ;               (* 实参只许附着于泛型类型 / 关联类型段，模块段报 E0318 *)
TypeArgList     = TypeArg , { "," , TypeArg } ;
TypeArg         = TypeExpr , [ "!" , ErrorSpec ] | ConstArgExpr ;     (* 类型实参可为错误联合 Fiber<void ! AnyError>（1C G6）或常量泛型实参 ConstArgExpr（P-17 §2.5）；Brand 实参已随 P-35 S2.3-1b 移除 *)
ConstArgExpr    = Literal | "(" , Expr , ")" ;                        (* 单一标识符 N、点分常量 Limits.MAX 与类型查询 sizeof<U>() 在语法上由 TypeExpr 分支承载，在 <...> 内写算术表达式须加括号如 SmallBuf<i32, (2 + 2)> *)
FnTypeParam     = [ ParamMode ] , TypeExpr ;                            (* LL(3) 区分：mut [ ] 为类型 mut []T、mut [ Expr 为 ParamMode mut + [N]T、mut dyn 为类型 mut dyn Tr；可重绑切片写 fn(mut ([]T)) / fn(mut mut []T)（P-38 Q1） *)
TypeList        = TypeExpr , { "," , TypeExpr } ;
ScalarType      = "i8" | "i16" | "i32" | "i64" | "i128" | "isize"
                | "u8" | "u16" | "u32" | "u64" | "u128" | "usize"
                | "f16" | "f32" | "f64" | "bool" | "char"
                | "literal" | "str" | "String" | "void" | "never" ;
                (* i128 / u128 / f16 deferred：MVP 移出，vNext 全量保留 *)

(* ==================== A.5 语句与控制流 ==================== *)
Block           = "{" , { Stmt } , [ Expr ] , "}" ;      (* 尾表达式即块值，仅值位置有意义，§3.2 *)
Stmt            = ValStmt | VarStmt | AssignStmt | GuardStmt
                | ForStmt | WhileStmt | ReturnStmt | RaiseStmt | YieldStmt
                | BreakStmt | ContinueStmt | MaskStmt | UncheckStmt | RcheckStmt | DropStmt | AnnotatedStmt | ExprStmt ;
AnnotatedStmt   = Attribute , ( ValStmt | VarStmt | AssignStmt | ReturnStmt | DropStmt | ExprStmt ) ;   (* 语句级 @safe，P-07 §3.4，S2.3-1a 放开 *)
ValStmt         = "val" , Pattern , [ ":" , TypeArg ] , "=" , Expr ;   (* 标注位复用 TypeArg：TypeExpr ("!" ErrorSpec)?，允许 val r: T ! E（2026-10-29 S1-5） *)
VarStmt         = "var" , Ident , [ ":" , TypeArg ] , "=" , Expr ;
AssignStmt      = LValue , AssignOp , Expr ;
AssignOp        = "=" | "+=" | "-=" | "*=" | "/=" | "%=" ;
LValue          = "*" , LValue
                | ( "self" | Ident | "(" , LValue , ")" ) , { "." , Ident | "[" , Expr , "]" | PlaceCall } ;   (* self 基部：C1.4 回填，seed_10 实扫 25+ 处 self.x = v；前缀 "*" 是显式顶层解引用（P-28）：*p = v、*p.next = v（即 *(p.next)）、*arr[i] = v、(*p).f = v、*h.get_mut()? = v、*p += v；DropStmt 不接受（drop *p 是 E0105） *)
PlaceCall       = "." , Ident , "(" , ")" , "?" ;        (* 2026-10-28 M-K6-01 / M-K8-02：内建位置调用前缀（如 a.get_mut()?.succ = rhs），仅内建白名单，语义见 core/02 §3.5；随 handle / arena 回归；2026-11-12 S2.2-1 放开门禁，2026-11-14 S2.2-2 落地检查规则（白名单见 core/02 §3.5） *)
GuardStmt       = "guard" , Expr , "else" , Block ;      (* else 块必须发散：return/raise/break/continue；不发散报 E0338（2026-10-30 补充裁定 S1-6 第 2 条） *)
ForStmt         = [ Label ] , "for" , ( ForBinding , [ "," , ForBinding ] | [ "own" ] , TuplePattern ) , "in" , [ "own" ] , Expr , Block ;
ForBinding      = [ "own" ] , Ident , [ ":" , TypeExpr ] ;   (* 元素与源的 own 须同时出现或同时省略；消费式遍历仅限单绑定，双绑定任何绑定位均不带 own：语义层判定 E0211，core/02 §4.5 *)
WhileStmt       = [ Label ] , "while" , Expr , Block ;
Label           = ":" , Ident ;                          (* :outer for ... / break :outer *)
ReturnStmt      = "return" , [ Expr ] ;
RaiseStmt       = "raise" , Expr ;
YieldStmt       = "yield" , Expr ;                       (* 仅 iter fn 体内合法，deferred，§7 *)
BreakStmt       = "break" , [ ":" , Ident ] ;
ContinueStmt    = "continue" , [ ":" , Ident ] ;
MaskStmt        = "mask" , "[" , IdentList , "]" , Block ;          (* S2-PATCH-7 *)
UncheckStmt     = "uncheck" , "(" , IdentList , ")" , Block ;       (* MVP 免检围栏，core/04 §5.3 *)
RcheckStmt      = "rcheck" , "(" , IdentList , ")" , Block ;        (* 运行期借用围栏（next/05 §5.1）；2026-11-12 S2.2-1 放开门禁，2026-11-14 S2.2-2 落地检查规则（next/05 §5.1、§5.2）；rcheck 为上下文关键字，2026-10-25 *)
DropStmt        = "drop" , PostfixExpr ;                 (* 提前执行作用域出口动作；语义阶段只接受局部绑定名与 self *)
ExprStmt        = Expr ;

(* ==================== A.6 表达式、模式与闭包 ==================== *)
Expr            = CatchExpr ;
CatchExpr       = PipeExpr , [ "catch" , [ Ident ] , ( Block | Expr ) ] ;   (* S2-PATCH-7 *)
PipeExpr        = NullCoalesceExpr , { "|>" , PipeRhs } ;
PipeRhs         = PrimaryExpr , "(" , [ PipeArg , { "," , PipeArg } ] , ")" ;
PipeArg         = [ Ident , ":" ] , ( Expr | "_" ) ;     (* "_" 至多一个，仅 |> 右侧 *)
NullCoalesceExpr= LogicOrExpr , { "??" , CoalesceRhs } ;
CoalesceRhs     = LogicOrExpr
                | "return" , [ Expr ] | "break" , [ ":" , Ident ] | "continue" , [ ":" , Ident ] ;
LogicOrExpr     = LogicAndExpr , { "||" , LogicAndExpr } ;
LogicAndExpr    = CompareExpr , { "&&" , CompareExpr } ; (* 左侧 is 绑定向右侧传递 *)
CompareExpr     = RangeExpr , [ ( "==" | "!=" | "<" | "<=" | ">" | ">=" ) , RangeExpr
                              | "is" , Pattern ] ;                       (* 无结合 *)
RangeExpr       = BitOrExpr , [ ( ".." | "..=" ) , BitOrExpr ] ;         (* 无结合 *)
BitOrExpr       = BitAndExpr , { ( "|" | "^" ) , BitAndExpr } ;          (* 第 7 级同级左结合 *)
BitAndExpr      = ShiftExpr , { "&" , ShiftExpr } ;
ShiftExpr       = AddExpr , { ( "<<" | ">>" ) , AddExpr } ;
AddExpr         = MulExpr , { ( "+" | "-" ) , MulExpr } ;
MulExpr         = UnaryExpr , { ( "*" | "/" | "%" ) , UnaryExpr } ;
UnaryExpr       = ( "!" | "-" | "~" | "*" | "own" ) , UnaryExpr (* own expr：core/02 §2.2；C2.1 回填。mut 不是表达式前缀；前缀 "*" 是显式顶层解引用（P-28，core/02 §2.3、§3.5）：*p.f 是 *(p.f)，(*p).f 与 p.f 等价；*mut p 是 E0105，*own p 解析为 *(own p) 由语义层拒绝（应写 own *p） *)
                | NewExpr
                | PostfixExpr ;
NewExpr         = "new" , [ "(" , NewOption , { "," , NewOption } , ")" ] , NewHead , NewOperand ;
NewOption       = Ident , ":" , Expr ;                   (* 具名运行期选项（当前只有 shared 的 level）；S2.1 放开，白名单与取值检查归 E0308 *)
NewHead         = "heap"                                 (* heap / stack 已实现；gc / shared / handle / arena deferred *)
                | "gc"
                | "shared" , [ "(" , SharedMode , ")" ]
                | "handle"
                | "arena" , "(" , Ident , ")"            (* 2026-10-28 M-F2-01：分配是对 arena 绑定的只读借用，不写 mut；旧写法 new arena(mut a) 报 E0105 *)
                | "stack"
                | NewHeadRecovery ;
NewHeadRecovery = "gc" , "(" , "weak" , ")"              (* 仅为错误恢复：弱引用 / guard / 外来指针不可经 new 创建，deferred *)
                | "shared" , "(" , [ SharedMode , "," ] , "weak" , ")"
                | "borrow" , [ "(" , "mut" , ")" ]
                | "raw" ;
NewOperand      = UnaryExpr ;                            (* own 由 UnaryExpr 提供；连续 own 报 E0223 *)
PostfixExpr     = PrimaryExpr , { PostfixOp } ;
PostfixOp       = "(" , [ ArgList ] , ")"                (* 调用，含具名实参 *)
                | "<" , TypeArgList , ">" , "(" , [ ArgList ] , ")"  (* 显式泛型调用 f<A, 3>(x)：左操作数限 Ident / FieldExpr，与比较 `<` 的消歧见 §1.5.1 *)
                | "[" , Expr , "]"                       (* 下标 *)
                | "." , Ident                            (* 字段 / 方法名 *)
                | "?." , Ident                           (* 可空链式访问 *)
                | "?"                                    (* 错误 / 可空传播 *)
                | "." , ( "as" | "try_as" ) , "<" , TypeExpr , ">" , "(" , ")"  (* 显式标量转换，MVP core/01 §2 强制；C1.4 回填 *)
                | "." , "await" ;                        (* S2-PATCH-7；deferred，见 next/02 *)
ArgList         = Arg , { "," , Arg } ;
Arg             = [ Ident , ":" ] , [ "mut" | "own" ] , Expr ; (* 调用点三态 f(mut x) / f(own x)：core/02 §2.1；C2.1 回填。实参中的 own 按本修饰符解析，UnaryExpr 的前缀 own 只用于值位置（00 推演 🟡-2） *)
PrimaryExpr     = Literal | Ident | "self" | "result" | "null"
                | "old" , "(" , Expr , ")"
                | TypeQueryExpr
                | IfExpr | MatchExpr | ClosureExpr | ConstructExpr | SpinExpr
                | "(" , Expr , { "," , Expr } , ")"      (* 分组 / 元组 *)
                | ArrayLit ;
TypeQueryExpr   = ( "sizeof" | "alignof" | "typeid" ) , "<" , TypeExpr , [ "!" , ErrorSpec ] , ">" , "(" , ")" ;   (* 2026-10-31 S1.4c-2 / P-15；2026-11-01 P17-4 补 ["!" ErrorSpec] *)
Literal         = IntLit | FloatLit | StringLit | CharLit | "true" | "false" ;
ArrayLit        = "[" , Expr , { "," , Expr } , "]" ;
ConstructExpr   = ConstructHead , "{" , [ InitList ] , "}" ;   (* 条件位置不解析为构造，附录 B.2 第 7 条 *)
ConstructHead   = TypePath                               (* struct / 变体记录 *)
                | ConstructableScalar                    (* 类型构造 i64 { 42 } *)
                | ArrayHead ;
ConstructableScalar = "i8" | "i16" | "i32" | "i64" | "i128" | "isize"
                | "u8" | "u16" | "u32" | "u64" | "u128" | "usize"
                | "f16" | "f32" | "f64" | "bool" | "char" ;   (* 不含 literal / str / String / void / never，E0315 *)
ArrayHead       = "[" , Expr , "]" , TypeExpr ;          (* 长度须为编译期常量；仅 new stack 操作数可为运行期值；构造头命名被构造的值，不接受 ?——[N]? T { … } 不是构造头，解析器报 E0105（P-27 NS-6） *)
InitList        = FieldInit , { "," , FieldInit }
                | PosInit , { "," , PosInit }
                | "fill" , ":" , Expr ;                  (* 按构造头种类在语义阶段解释 *)
FieldInit       = Ident , [ ":" , Expr ] ;               (* 支持 { field } 简写 *)
PosInit         = Expr ;
IfExpr          = "if" , Expr , Block , [ "else" , ( IfExpr | Block ) ] ;
MatchExpr       = "match" , Expr , "{" , MatchArm , { MatchArm } , "}" ;
MatchArm        = Pattern , [ "if" , Expr ] , "->" , ( Expr | Block ) ;
ClosureExpr     = "fn" , [ "[" , CaptureList , "]" ] ,
                  "(" , [ ClosureParamList ] , ")" , [ "->" , ReturnSpec ] ,
                  ( "=>" , Expr | Block ) ;              (* 堆闭包写 new heap fn[...]，经 NewOperand 到达 *)
ClosureParamList = ClosureParam , { "," , ClosureParam } ;
ClosureParam    = [ ParamMode ] , Ident , [ ":" , TypeExpr ] ;   (* 省略类型仅当闭包字面量直接作实参且对应形参为已知函数接口类型，§6.1（1C G7） *)
CaptureList     = CaptureItem , { "," , CaptureItem } ;
CaptureItem     = [ "mut" | "own" | "copy" ] , Ident , [ "=" , Expr ] ;
Pattern         = "_" | Literal | "null"
                | [ "val" | "own" ] , Ident
                | TypePath , [ "(" , PatternList , ")" | "{" , FieldPatternList , "}" ]
                | "some" , "(" , Pattern , ")"
                | "ok" , "(" , Pattern , ")" | "err" , "(" , Pattern , ")"
                | TuplePattern
                | "(" , Pattern , ")" ;
TuplePattern    = "(" , Pattern , "," , Pattern , { "," , Pattern } , ")" ;
PatternList     = Pattern , { "," , Pattern } ;
FieldPatternList= FieldPattern , { "," , FieldPattern } ;
FieldPattern    = [ "val" | "own" ] , Ident              (* { field } 简写，可带绑定标记 *)
                | Ident , ":" , Pattern ;

(* ==================== A.7 @spin 元编程与 .jni 验收测试 ==================== *)
SpinDecl        = "@spin" , "fn" , Ident , "(" , [ ParamList ] , ")" , "->" , TypeExpr , Block ;
SpinExpr        = "@spin" , "if" , Expr , Block , [ "else" , Block ]
                | "@spin" , "expr" , Block ;
BlueprintTest   = Expr , "=>" , ( "err" , "(" , TypePath , ")" | Expr )
                | "test" , StringLit , Block ;

(* ==================== A.8 词法元素（示意） ==================== *)
IntLit          = DecDigits | "0x" , HexDigits | "0b" , BinDigits | "0o" , OctDigits ;
                (* 各进制均允许 "_" 视觉分隔 *)
FloatLit        = DecDigits , "." , DecDigits , [ ( "e" | "E" ) , [ "+" | "-" ] , DecDigits ] ;
StringLit       = '"' , { CharNoQuote | EscapeSeq } , '"' ;
CharLit         = "'" , ( CharNoQuote | EscapeSeq ) , "'" ;
EscapeSeq       = "\" , ( "\" | '"' | "'" | "n" | "t" | "r" | "0" ) ;   (* C1.2 回填：转义全集见 §1.6 *)
Ident           = ( Letter | "_" ) , { Letter | Digit | "_" } ;
```

---

## 附录 B：PATCH 落地清单、待裁定清单与 deferred 衔接

### B.1 本卷落地的 PATCH

| PATCH | 落点 | 内容 |
| :--- | :--- | :--- |
| S1-PATCH-5 | §6.1 脚注 | `gc fn` 裸捕获 = 托管句柄拷贝捕获的显式重载裁定 |
| S1-PATCH-7 | §1.2 | 关键字全集统一为 54 个（裁定链见脚注；2026-10-24 命名统一降 `c` / `weak` 后为 52 个）；2026-10-25 降 `some` / `ok` / `err` 后为 49 |
| S1-PATCH-10 | §7 | `iter fn` = 原位展开语法构造（非值），五问闭环 |
| S1-PATCH-11 | §8.3 | `map`/`filter` 急切 + 惰性流归 `iter fn` 管道 |
| S1-PATCH-12 | §6.1 脚注 | `[copy v]` 要求 `TrivialCopy ∨ SharedValue`（对齐 MVP） |
| S1-PATCH-14 | 附录 A | 表达式层级全链与缺失产生式补全 |
| S2-PATCH-7 | 附录 A | `MaskStmt` / `CatchExpr` / `AwaitOp` / `??` 提前中断产生式（完整版；MVP surface/01 附录 A 为子集版） |
| S4-GAP-11 | §3.2 + `Block` | 块尾值产生式；L5 块切面限语句 |

（S1-PATCH-3 / S1-PATCH-15 的实体内容在 MVP core/02 §4.6，本卷按纪律只引用不复制。）

### B.2 `【待裁定】`清单

1. ~~**`try` 关键字去留**~~ **已裁定（2026-11-02，`P-07`）**：删除；错误传播用后缀 `?`，捕获用 `catch`，`try` 释放为普通标识符；
2. ~~**`Self` 关键字的引用点**（C1.1 `ebnf_sync` 检出的规范缺口）~~ **已裁定（2026-10-25，路径提案 v3 R10，S4 落地）**：`TypePath` 首段 `PathHead = "Self" | PathSeg`，`Self.Frame` 等由同一产生式表达；
3. ~~**上下文关键字的规范登记**（C1.1 检出）~~ **已裁定（2026-10-24，命名统一提案 P1 与 §9 第 12 条）**：上下文关键字设计确认，§1.2 增设“上下文关键字”段落登记全集（含 `c` / `weak` 降级与七个存储/引用构造器）；`local` 随栈动态分配蒸发为 `stack.alloc` 移出文法；
4. ~~ASI 规则②的 `<...>` 与小于号词法不可区分~~ **已裁定（2026-10-21）**：规则②删去 `<...>`，泛型跨行靠逗号续行，词法只跟踪 `(`/`[` 深度——§1.4 已修订；
5. **多行字符串语法**（C1.2 检出）：全规范未定义。候选方向：① 不支持（现状）；② 反引号模板串；③ 三引号串。涉及 Token 经济学实测，随 vNext 推演裁定；
6. ~~**EBNF 产生式缺口族**~~ **部分裁定（2026-10-25，[文法缺口提案](../../../plan/archive/grammar_gaps_proposal.md)）**：`AttributeList` 已补产生式并由 next/09 登记属性（G4）；表达式位置类型实参裁定为不支持（G5）；`DslRule` **已裁定（2026-11-02，`P-07`）**：裁撤 `@spin dsl`，不设自定义 DSL。
7. **模式/表达式消歧规则的规范追认**（2026-10-25 部分追认：`some` / `ok` / `err` 已降为上下文关键字，见 §1.2，[错误类型补充提案](../../../plan/archive/error_type_refinements_proposal.md) E1；构造表达式在条件位置抑制等其余条目仍待追认）（C1.3 实现决策，保守解读待追认）：`some`/`ok`/`err` 按模式位置上下文关键字处理；构造表达式在条件位置一律抑制（`if`/`while`/`guard`/`for`/`match` 条件、`@spin if`、契约子句，`{` 一律视为块；2026-10-25 S4 起覆盖全部构造形态：点分路径记录字面量、类型构造、数组构造、`new … { … }`，需要构造时加括号）；裸 `Ident` 模式按绑定消歧；§3.2 块尾值 × ASI 交互按"显式 `;` 才贬为语句"解读（块尾表达式后仅 ASI 注入分号即遇 `}` 者为尾值）；**`is T {…}` 字段模式与块起始的消歧**（S1-1，2026-10-29 裁定）：`guard` 条件位在 `is TypePath` 后出现的 `{…}` 凡按字段模式语法成立即无条件采纳为字段模式（`else` 已显式分隔分支块）；`if`/`while` 条件位仅当 `{…}` 解析为**非空** `FieldPatternList`、其闭合 `}` 后紧跟 `{`、`&&`、`||` 或 `)`，且整体条件最终仍接分支块 `{` 时才采纳为字段模式，否则 `{` 回退解释为分支块起始；其余条件位不在本条裁定范围；
8. ~~**蓝图测试的"失败即 panic 解包"惯用法载体**~~ **已裁定（2026-10-25，G8）**：不提供后缀 `!`；蓝图测试用 `表达式 => 期望值` / `=> err(E)` 断言（附录 A `BlueprintTest`）。
9. ~~**枚举变体记录载荷的尾逗号宽容度**~~ **已裁定（2026-10-25，G9）**：结构体成员、枚举 / 错误变体、变体记录载荷统一为逗号或换行分隔、允许尾逗号。
10. ~~**`static` 声明无产生式**~~ **已裁定（2026-10-25，G3）**：附录 A 补 `StaticDecl`，见 §2.4。
11. ~~**函数接口类型不能写形参模式**~~ **已裁定（2026-10-25，G2）**：接口类型参数写 `[ParamMode] TypeExpr`，如 `fn(mut FiberScope)`。
12. ~~**显式泛型调用与比较 `<` 的歧义**~~ **已裁定（2026-11-03，P-22 §4 第 9 项）**：保留 `f<A>(x)`，规则见 §1.5.1。

（已裁定销项（C1.4 回填）：`self` 作 `LValue` 基部——`LValue = ("self" | Ident), {...}` 已修订；`.as<T>()`/`.try_as<T>()` 显式转换——`PostfixOp` 已增补产生式，对接 MVP core/01 §2；模式/表达式位置的 `XxxError.Variant` 点路径——C1.4 曾统一迁移为 `::` 路径；2026-10-24 路径提案拍板改为 `.` 唯一分隔符、`::` 删除，2026-10-25 S4 落地，点分路径由名字解析阶段分类（surface/02 §7）。）

（已裁定销项（C2.1 回填）：调用点三态与表达式 `own`——`Arg` 增补 `[ "mut" | "own" ]`，`UnaryExpr` 增补 `"own"`，对接 MVP core/02 §2.1/§2.2。`mut` 不是表达式前缀，`val y = mut x` 仍是语法错误。）

（已裁定销项：`match` 臂分隔符 = `->`；优先级层级矛盾 = 按 EBNF 分层——均为 2026-10-21 编译器重构立项时落锤，见 §5.2 / §1.5 脚注。）

### B.3 deferred 特性衔接承诺

- **`heap fn` / `gc fn` / `own` 捕获**：回归时恢复 §6.1 捕获表后两行、§6.2 公理三与 §6.3 ABI 行，语义衔接 [`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md)；
- **`iter fn` / `yield`**：回归前置条件见 §7 节首；
- **`.await`**：语义随 [`./02_concurrency_and_fiber.md`](./02_concurrency_and_fiber.md) 回归；
- **`dyn` 三态 / 泛型 / `delegate`**：见 [`./01_traits_and_generics.md`](./01_traits_and_generics.md)；
- **L2 性能主张**（栈闭包零堆分配、`while true` MIR 等价等）：一律以"目标值（待实测）"措辞，实测数据回填后方可升格。
