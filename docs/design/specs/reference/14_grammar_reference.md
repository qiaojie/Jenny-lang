# 第 14 章：词法、优先级与完整 ISO EBNF（Grammar Reference）

> **短代号**：`R14` ｜ **所属篇**：第四篇 · 机读真值源与注册表 ｜ **成熟度**：现行（适用版本：`v0.2`，单一真值源）
> **定位**：全语言词法记号、保留/上下文关键字、禁用语法、ASI 续行、14 级运算符优先级与完整 ISO EBNF 产生式的唯一机读真值源。
> **引用纪律**：本章为语法真值源；声明、表达式、控制流、模式与闭包的语义正文见 `R01`，存储/引用构造器良构规则与组合矩阵见 `R02 §8`，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。
> **机器校验**：`cd compiler && node src/jenny.ts grammar-sync / grammar-check`（严禁破坏 §1.2、§1.5 与附录 A 的机读标题、列序及 EBNF 围栏）

---

## 1. 词法结构与运算符优先级

### 1.1 源文件与双平面

每个 Jenny 逻辑模块由同目录 `<mod>.jni`（文学化蓝图，顶层为原生 Markdown，形式化代码分 ```` ```jenny_decl ```` 声明区与 ```` ```jenny_test ```` 测试区）与 `<mod>.jn`（实现）双平面构成；双平面配对规则、盲测剥离与 ABI 哈希不变量见 `R05 §1`–`§2`，本章不重复。源码统一使用 UTF-8 编码。

### 1.2 保留关键字全集（共 49 个）

| 类别 | 关键字 |
| :--- | :--- |
| 模块与可见性（5） | `module` `import` `pub` `pkg` `as` |
| 类型与契约声明（9） | `struct` `enum` `error` `trait` `impl` `type` `const` `delegate` `dyn` |
| 函数与霍尔契约（8） | `fn` `iter` `mask` `requires` `ensures` `invariant` `old` `result` |
| 三态参数与绑定（7） | `val` `var` `mut` `own` `self` `Self` `in` |
| 控制流、错误与边界（15） | `if` `else` `match` `is` `guard` `for` `while` `return` `raise` `catch` `yield` `break` `continue` `test` `uncheck` |
| 字面量与内建名（5） | `true` `false` `null` `void` `never` |

> **空值字面量约定**：`null` 为唯一空值字面量，`some(v)` 为可空构造与模式形式（见 `R02 §6`、`R01 §4`）。

**上下文关键字（不进入上表）**：仅在规定文法位置作为终结符解析，其余位置为普通标识符（可作变量、字段、方法与模块路径名）：

- **存储/引用构造器**：`heap` `gc` `raw` `arena` `handle` `borrow` `shared`——在类型位置一律按构造器解析（类型命名空间保留：不得用作类型名、类型别名与泛型形参名），在 `new` 之后作类型头；值命名空间不保留，可作局部名（见 `R05 §4`）；
- **创建、释放与构造**：`new`（其后紧跟 `NewHead` 首词，或紧跟 `(` 且配对 `)` 之后紧跟 `NewHead` 首词时生效，前瞻不跨语句终结）；`stack`（仅作 `new` 类型头）；`drop`（仅在语句开头、后随表达式起始记号且不是 `(` 时生效）；`fill`（仅 `InitList` 中的 `fill:`）；
- **构造器参数**：`weak`（仅 `gc(weak)` / `shared(..., weak)`）；`readonly` `mutex` `rwlock` `atomic`（仅 `shared(...)`）；`borrow(mut)`、`arena(mut)`、`raw(mut)` 中的 `mut` 仍是保留字；
- **其他**：`c`（仅 `import c "..." as X`）；`to`（`delegate ... to`）；`copy`（闭包捕获）；`await`（`.await` 后缀，随 `v0.4` [`C01 §1`](../candidate/01_concurrency_and_fiber.md) 生效）；`async`（仅 `fn` 之前，随 `v0.4` [`C01 §1`](../candidate/01_concurrency_and_fiber.md) 生效）；`static`（仅顶层声明开头，含属性之后）；`rcheck`（仅语句开头且紧跟 `(`，运行期借用围栏，见 `R12 §5`）；`sizeof` / `alignof` / `typeid`（仅值表达式 `PrimaryExpr` 位置且紧跟 `<TypeExpr>()`，编译期/泛型类型查询算符，见 `R03 §2.2`）；`decreases`（仅在 `while` / `for` 循环头完整条件/迭代源之后的子句位与 `.jn` 函数头契约区生效；其余所有位置均为普通标识符，可作变量、字段、参数与行首赋值目标）；
- **结果与可空构造**：`some` / `ok` / `err` 仅在模式位置与构造表达式位置（其后紧跟 `(`）为终结符；其余位置是普通标识符，可作变量、`catch` 绑定（`catch err { … }`）、字段与参数名。

**未放开（`vnext`）关键字门禁**：表中 `delegate`（见 `R03 §1`）及上下文关键字 `async`、`await`（见 [`C01 §1`](../candidate/01_concurrency_and_fiber.md)）当前受特性门禁保护，在现行版本中使用报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`；`iter` / `yield`（用户定义生成器，见 `R01 §6.2`）现行支持借用（`self` 或自由函数借用形参）与消费（`own self`），仅 `mut self` 及非接收者 `mut` / `own` 形参受 `E0109` 门禁保护。

### 1.3 禁用语法清单

以下写法在语言层面永久禁用（对应编译期诊断码见 [`R15 §2`](./15_diagnostics_registry.md)）：

- `&T` / `&mut T` / `&self` / `&mut self` / `&heap T` / `&gc T` 等取址或引用类型记号（`E0101_FORBIDDEN_REF_SYNTAX`）；
- `let` / `if let` 绑定写法（`E0102_FORBIDDEN_LET_BINDING`）；
- `x as T` C/Rust 风格截断转换（`E0103_FORBIDDEN_RUST_CAST_AS`；数值转换使用显式 `.as<T>()` / `.try_as<T>()` 与类型构造 `T { v }`）；
- `view struct` 与任何 `<'a>` 生命周期或品牌记号（词法层报 `E0105_PARSE_ERROR`）；
- `loop` 与 `defer`（无限循环写 `while true`，资源释放由 RAII 与 `drop` 承担）；
- 三元运算符 `c ? a : b`（`?` 专属于可空后缀 `T?` 与传播后缀 `expr?`；条件取值使用 `if` 值表达式，见 `R01 §2`）；
- 自增/自减运算符 `++` / `--`（修改变量须写独立语句 `i += 1`）；
- `Option<T>` / `Result<T, E>` 显式枚举名（`E0107_FORBIDDEN_RUST_OPTION_RESULT`；统一写 `T?` 与 `T ! E`）；
- `#if` 预处理器指令（条件编译统一使用 `@spin if`，见 `R01 §2`）；
- 路径分隔符 `::`（`E0110_FORBIDDEN_COLONCOLON_PATH`；全语言统一使用 `.`）；
- 函数调用形态的 `drop(x)`（`E0111_FORBIDDEN_FN_STYLE_DROP`；释放语句写 `drop x`；若名字解析命中用户自定义自由函数 `drop` 则按普通函数调用处理）；
- 连续叠用的 `own own`（`E0223_OWN_REPEATED`）。

### 1.4 分号省略与续行（ASI）

语句以换行符 `\n` 自然终结；同一行书写多条语句时须使用 `;` 分隔（非块语句同一行相邻无 `;` 报 `E0105_PARSE_ERROR`；以 `}` 结尾的块语句——`guard` / `for` / `while` / `mask` / `uncheck` / `rcheck` 与顶层 `if` / `match` / `@spin if` 表达式语句——自身以 `}` 终结，同一行后接下一条语句允许省略 `;`）。当且仅当满足以下任一条件时，换行**不触发**语句终结：

1. 当前行最后一个有效 Token 为二元中缀运算符、管道符 `|>`、逗号 `,`、冒号 `:` 或箭头 `->` / `=>`；
2. 当前行处于未闭合的 `(...)`、`[...]` 内部（词法器只跟踪 `(` / `[` 深度，不跟踪 `<...>` 深度；泛型实参列表跨行由第 1 条的逗号续行覆盖）；
3. 下一行第一个有效 Token 为 `.`、`|>` 或契约/分支衔接关键字（`mask`、`requires`、`ensures`、`else`）；
4. 当前行以属性标注（`Attribute`，如 `@safe("...")`）结尾时，换行不断句，该属性附着于下一行的声明或语句。

> **头部子句与块起始 `{` 的解析器层换行吸收**：函数头（`mask` / `requires` / `ensures` / `decreases`）与循环头（`while` / `for` 后的 `invariant` / `decreases`）的各子句之间，以及函数头 / 循环头与块起始 `{` 之间，由解析器层吸收换行（不扩展词法续行集 `LINE_START_CONTINUE`），确保行首普通标识符 `decreases = ...` 永不被吞入上一行语句。

> **前缀 `*` 与续行**：括号内换行不插分号（第 2 条），因此 `foo(a\n *p)` 在上一行漏写逗号时按中缀乘法 `a * p` 解析；多行实参每行应以 `,` 结尾。括号外上一行以标识符、字面量或右括号结尾时自动补分号，下一行开头的 `*b` 解析为独立的前缀解引用语句，丢弃型 `*e` 报 `W0305_UNUSED_VALUE`（见 `R01 §2`），提示检查上一行乘法是否被换行截断或漏写了 `= rhs`。

#### 1.4.1 块尾值与关键解析消歧规则

1. **块尾值与 ASI 交互**：仅显式书写的 `;` 才将块尾表达式贬为语句（此时块值为 `void`）；块尾表达式之后若仅由 ASI 注入隐式分号即遇闭合 `}`，该表达式仍按块尾值解析（见 `R01 §2`）。
2. **条件位一律抑制构造表达式**：在 `if`、`while`、`guard`、`for`、`match` 条件位、`@spin if` 条件位以及规约子句（`requires` / `ensures` / `invariant` / `decreases`）中，`{` 一律视为块起始而不解析为 `ConstructExpr`（覆盖点分路径记录字面量、类型构造、数组构造与 `new ... { ... }`；确需在条件位书写构造表达式时须外加圆括号）。
3. **裸标识符模式消歧**：模式位置的裸 `Ident` 一律按绑定模式消歧；`some` / `ok` / `err` 仅在模式位与紧跟 `(` 的构造表达式位作终结符。
4. **`is TypePath { ... }` 字段模式与块起始消歧**：
   - `guard` 条件位在 `is TypePath` 后出现的 `{ ... }`，凡按字段模式语法成立即无条件采纳为字段模式（`else` 已显式分隔分支块）；
   - `if` / `while` 条件位仅当 `{ ... }` 解析为**非空** `FieldPatternList`、其闭合 `}` 后（跳过可选换行）紧跟 `{`、`&&`、`||`、`)` 或（在 `while` 条件位中）`invariant` / `decreases`，且整体条件最终仍接分支/循环块 `{` 时才采纳为字段模式，否则 `{` 回退解释为分支/循环块起始。

### 1.5 运算符优先级与结合律全表（14 级，高 → 低）

| 级 | 类别 | 运算符 | 结合律 | 说明 |
| :---: | :--- | :--- | :---: | :--- |
| 1 | 后缀访问与传播 | `.` `()` `[]` `?.` `?` `.await` (deferred) | 左 | 字段/方法调用、下标、可空链式访问、错误/可空传播、异步挂起；显式泛型调用 `f<A>(x)` 同级，与比较 `<` 的消歧见 §1.5.1 |
| 2 | 一元前缀 | `!` `-` `~` `*` | 右 | 逻辑非、取负、按位取反、显式顶层解引用（`heap T` / `borrow T` 的整值位置；`*p.f` 解析为 `*(p.f)`，`(*p).f` 等价于 `p.f`；中缀位置的 `*` 仍是第 3 级乘法）；`own` 与对象创建 `new <类型头> <值>`（上下文关键字，不属算符）同级结合：`new heap a + b` 解析为 `(new heap a) + b` |
| 3 | 乘除模 | `*` `/` `%` | 左 | 整数溢出、除零为故障，开发与发布构建一致（`R02 §1.3`） |
| 4 | 加减 | `+` `-` | 左 | 算术加减、`String + String` 内建拼接（切片 `[]T` 不支持 `+` 拼接）；全语言 14 级算符的四类语义与 `@operator` 可重载边界见 `R03 §1.2` |
| 5 | 位移 | `<<` `>>` | 左 | |
| 6 | 按位与 | `&` | 左 | **严禁作为一元取地址运算符** |
| 7 | 按位异或 / 或 | `^` `\|` | 左 | 两者同级、左结合 |
| 8 | 区间构造 | `..` `..=` | 无结合 | 左闭右开 / 闭区间 |
| 9 | 比较与模式测试 | `==` `!=` `<` `<=` `>` `>=` `is` | 无结合 | `x is Pattern` 见 `R01 §4` |
| 10 | 逻辑与 | `&&` | 左 | 短路；`&&` 支持左侧 `x is P(v)` 向右侧传递绑定 `v`（`own` 绑定在右侧按只读借用，整条为真才移出，见 `R08 §4.3`） |
| 11 | 逻辑或 | `\|\|` | 左 | 短路 |
| 12 | 空值合并 | `??` | 左 | `opt ?? def`，右操作数可提前中断（`return` / `break` / `continue`） |
| 13 | 管道 | `\|>` | 左 | `x \|> f(a, _)` |
| 14 | 赋值 | `=` `+=` `-=` `*=` `/=` `%=` | 无结合 | 赋值仅为独立语句，不可嵌套于值表达式 |

> **`catch` 的结合位置**：`catch` 是作用于其左侧完整表达式的低优先级后缀构造（`R04 §4`），低于第 13 级 `|>`、高于第 14 级赋值；`x |> f() catch e { … }` 等价于 `(x |> f()) catch e { … }`。不单列优先级行。
> **无后缀 `!`**：错误传播唯一后缀为 `?`，文法不承认后缀 `!` 解包算符；蓝图测试断言统一使用 `=>`（见附录 A `BlueprintTest`）。

#### 1.5.1 `<` 的消歧：比较与显式泛型调用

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

**不会静默改变含义**：读作泛型调用时，被调者必须是声明了类型形参或常量形参的函数或方法；读作比较时，左操作数不能是函数（`R02 §1.4`）。两种读法不可能同时合法，因此这种写法只会得到诊断，不会换一种含义运行；诊断须提示上述括号写法。

**语义**：

- 显式实参的个数须等于该函数或方法**自身声明**的类型形参与常量形参总数，不支持只写一部分，也不含 `impl` 头上的形参。个数不符报 `E0346_ARG_COUNT_MISMATCH`，被调者不是泛型函数或方法（含闭包值、普通函数）按形参 0 个处理，同样报 `E0346`；
- 类型位写常量、常量位写类型，或显式实参与实参值不兼容，报 `E0345_TYPE_MISMATCH`；
- 显式实参优先于推导（`R02 §1.4`）：显式实参已定，实参按兼容判定进入代换后的形参位置（含可空提升），不与推导结果合一。

**不走本节的写法**：`.as<T>()` / `.try_as<T>()`、`sizeof<T>()` 等类型查询有独立产生式；构造头 `B<i64> { … }` 与类型路径按 `TypePath` 解析。

### 1.6 注释与字面量细则

1. **注释**：`//` 行注释与 `/* ... */` 块注释；块注释**不支持嵌套**（首个 `*/` 即闭合）；
2. **转义全集**：字符串与字符字面量仅支持 `\\` `\"` `\'` `\n` `\t` `\r` `\0` 七种转义，其余 `\x` 序列报词法诊断（产生式见附录 A `EscapeSeq`）；
3. **数字 `_` 视觉分隔**：两侧必须均为数字字符（`1_000` 合法；`1_`、`1__2`、`_1` 非法，报词法诊断）；
4. **进制前缀仅小写** `0x` / `0b` / `0o`（大写形式未定义）；
5. **双引号字符串不支持裸换行**（串内换行按“未闭合字符串”诊断）；**反引号单/多行免转义字符串字面量**（`RawStringLit`，静态类型恒为 `literal`，允许出现在表达式、模式、常量泛型实参与属性实参位；`import c`、`ErrorVariant` 文案与 `BlueprintTest` 描述仍只接受双引号 `StringLit`）：
   - 严格关闭反斜杠转义（`\`、`"`、`'` 均原样保留）；串内遇 `` ` `` 时单字符前瞻，连续双反引号（```` `` ````）转义为 1 个字面 `` ` ``，否则闭合；EOF 未闭合报 `E0105_PARSE_ERROR`；
   - 换行跨平台归一化：`\r\n` 与独立 `\r` 统一归一化为 `\n`；
   - **单行态**（归一化后不含 `\n`）：不做空白裁剪，原样保留全部字节；
   - **多行态**（归一化后按 `\n` 切分为 $[L_0, L_1, \dots, L_m]$，$m \ge 1$）：① 首行 $L_0$ 仅含水平空白（`0x20` / `0x09`）时丢弃 $L_0$，含非空白时保留且不剥缩进；② 强制要求末行 $L_m$ 仅含水平空白（闭合 `` ` `` 独占一行），确立基准前缀 $P_{\text{base}} = L_m$ 并丢弃 $L_m$，末行含非空白字符报 `E0119_MULTILINE_STRING_INDENT`；③ 正文行 $L_1 \dots L_{m-1}$ 中仅含水平空白的行归一为空串 `""`，其余非空正文行须以 $P_{\text{base}}$ 为精确字节前缀并剥离前 $|P_{\text{base}}|$ 字节（缩进不足或 Space/Tab 混用不一致报 `E0119_MULTILINE_STRING_INDENT`）；④ 剥离完成后还原双反引号并按 `\n` 重连；
   - `.jni` 蓝图三反引号围栏内若出现 `>= 3` 个连续反引号独占行会按 CommonMark 提前闭合围栏，须将外层代码围栏加长至 4+ 反引号；
6. **双形态插值字符串表达式**（`InterpStringExpr`，`f"..."` 与 `` f`...` ``，仅限值表达式 `PrimaryExpr` 位，**严禁进入 `Literal`、模式、`import`、属性实参、`ErrorVariant`、`BlueprintTest` 与 `const` 初值**，违者报 `E0105`）：
   - 标识符 `f` 与紧随 `"` 或 `` ` `` 之间零空白间隔时触发（`f "..."` / `f("...")` 仍为普通标识符 `f`；不新增保留字）；
   - 双写 `{{` / `}}` 转义为字面 `{` / `}`；单 `{` 进入嵌套插值槽，槽内禁止物理换行（`\n`/`\r`）与注释（`//`/`/* ... */`），空槽 `{}` / 孤立 `}` / 未闭合 `{` 一律报 `E0105`；
   - 多行 `` f`...` `` 执行四步确定性管线（词法切分 → 换行归一化 → 槽作非空白原子占位符执行闭合 `` ` `` 独占行与 $P_{\text{base}}$ 精确前缀剥离，违者报 `E0119` → 静态文本段反转义）；
7. **`literal` 是内建类型名而非字面量类别**，词法层无对应处理。

---

## 附录 A：完整 ISO EBNF

> 本围栏为全语言 155 条产生式的唯一机读真值源。注释中保留 `deferred` 标记供 `ebnf_sync.ts` 校验与生成 `tier: "mvp" | "vnext"` 门禁表；修改产生式后须运行 `cd compiler && node src/jenny.ts grammar-sync` 并校验 `grammar-check` 零漂移。

```ebnf
(* ==================== A.1 模块与导入 ==================== *)
ModuleFile      = [ ModuleDecl ] , { ImportDecl | TopLevelDecl | BlueprintTest } ;
ModuleDecl      = "module" , ModulePath ;
ModulePath      = Ident , { "." , Ident } ;              (* 路径分隔符统一为 "."；"::" 报 E0110 *)
ImportDecl      = [ "pub" ] , "import" , ModulePath , [ "." , "{" , IdentList , "}" ]
                | "import" , "c" , StringLit , "as" , Ident ;
IdentList       = Ident , { "," , Ident } ;
TopLevelDecl    = ErrorDecl | EnumDecl | StructDecl | TraitDecl | ImplDecl
                | FnDecl | ConstFnDecl | IterFnDecl | ConstDecl | TypeAliasDecl | StaticDecl | SpinDecl ;
ConstFnDecl     = [ AttributeList ] , [ Visibility ] , "const" , "fn" , Ident , [ TypeParams ] ,
                  "(" , [ ParamList ] , ")" , "->" , TypeExpr , { ContractClause } , [ Block ] ;   (* 编译期纯常量函数，.jni 仅声明无体签名、.jn 必带函数体，见 R19 §3 *)
ConstDecl       = [ AttributeList ] , [ Visibility ] , "const" , Ident , ":" , TypeExpr , "=" , Expr ;   (* 编译期常量声明；类型与机器可读初值必写，R01 §1 *)
TypeAliasDecl   = [ AttributeList ] , [ Visibility ] , "type" , Ident , [ TypeParams ] , "=" , ( TypeParamConstraint | TypeExpr ) ;   (* 顶层值类型别名、类型集别名与 Trait 约束别名，右侧归类按名字解析与递归分类判定，R01 §1 *)
StaticDecl      = [ AttributeList ] , [ Visibility ] , "static" , Ident , ":" , TypeExpr , "=" , Expr ;   (* static 为上下文关键字；类型与初始化式必写，R01 §1 *)
AttributeList   = Attribute , { Attribute } ;
Attribute       = "@" , Ident , [ "(" , [ AttrArg , { "," , AttrArg } ] , ")" ] ;   (* 属性名、附着位置与参数由 R16 属性登记表登记；spin 为保留名，走 SpinDecl / SpinExpr *)
AttrArg         = [ Ident , "=" ] , ( Literal | Ident ) ;

(* ==================== A.2 类型与契约声明 ==================== *)
Visibility      = "pub" | "pkg" ;
ErrorDecl       = [ AttributeList ] , [ Visibility ] , "error" , Ident , "{" , ErrorVariant , { ( "," | "\n" ) , ErrorVariant } , [ "," ] , "}" ;
ErrorVariant    = Ident , [ "(" , TypeList , ")" | "{" , FieldList , "}" ] , [ "=" , StringLit ] ;   (* 变体文案，message() 的默认来源 *)
EnumDecl        = [ AttributeList ] , [ Visibility ] , "enum" , Ident , [ TypeParams ] , "{" , EnumVariant , { ( "," | "\n" ) , EnumVariant } , [ "," ] , "}" ;
EnumVariant     = Ident , [ "(" , TypeList , ")" | "{" , FieldList , "}" ] ;
StructDecl      = [ AttributeList ] , [ Visibility ] , "struct" , Ident , [ TypeParams ] , "{" ,
                  { ( ConstDecl | FieldDecl | InvariantClause | InvariantBlock | DelegateClause ) , [ "," ] } , "}" ;   (* 成员以换行或逗号分隔，允许尾逗号 *)
FieldDecl       = [ Visibility ] , Ident , ":" , TypeExpr , [ "=" , Expr ]
                | [ Visibility ] , "..." , Ident , ":" , Ident ;   (* 仅用于 StructDecl；字段可见性见 R05 §1.1；包字段 pub ...p: T 仅限 @builtin 声明，类型位限本声明的参数包名且不带默认值 *)
VariantField    = Ident , ":" , TypeExpr , [ "=" , Expr ] ;   (* 枚举 / 错误变体记录载荷字段不设可见性修饰符 *)
FieldList       = VariantField , { ( "," | "\n" ) , VariantField } , [ "," ] ;
InvariantClause = "invariant" , Expr ;
InvariantBlock  = "invariant" , "{" , { Expr } , "}" ;   (* 块形式 = 各表达式之合取 *)
DelegateClause  = "delegate" , TypePath , "to" , "self" , "." , Ident ;   (* deferred：委托语法当前受 E0109 门禁，语义见 R03 §1 *)
TraitDecl       = [ AttributeList ] , [ Visibility ] , "trait" , Ident , [ TypeParams ] , [ ":" , TraitBounds ] , "{" ,
                  { AssocTypeDecl | TraitMethodDecl } , "}" ;
                (* 超 trait 子句用于内建蓝图；用户 trait 仅允许声明内建标记 NonView / Boxable，其余组合请用 + 或约束别名 *)
AssocTypeDecl   = "type" , Ident , [ ":" , TraitBounds ] ;
TraitMethodDecl = FnHeader , [ Block ] ;
ImplDecl        = "impl" , [ TypeParams ] , TypePath , "{" ,
                  { DelegateClause | FnDecl | ConstFnDecl | IterFnDecl | SpinFnDecl | AssocTypeBinding | ConstDecl } , "}"
                | "impl" , [ TypeParams ] , TypePath , "for" , TypeExpr , "{" ,
                  { DelegateClause | FnDecl | AssocTypeBinding | ConstDecl } , "}" ;
                (* 注：目标是模式而非类型头——良构/匹配/不相交/提供者次序见 R03 §1.5；trait impl 仅允许普通 FnDecl，不允许 ConstFnDecl、IterFnDecl 与 SpinFnDecl *)
AssocTypeBinding = "type" , Ident , "=" , TypeExpr ;   (* impl 内关联类型绑定 *)

(* ==================== A.3 函数、参数与契约 ==================== *)
FnDecl          = [ AttributeList ] , FnHeader , [ Block ] ;
FnHeader        = [ Visibility ] , [ "async" ] , "fn" , [ Ident ] , [ TypeParams ] ,
                  "(" , [ ParamList ] , ")" , [ "->" , ReturnSpec ] ,
                  [ MaskClause ] , { ContractClause } , [ DecreasesClause ] ;
                (* 函数名只在内建蓝图的 @operator / builtin_op 函数上可省略；用户代码仍必填 *)
                (* 注：签名无 EffectClause（采用效果推导制）；"async"（上下文关键字，C01 §1.1）为 deferred *)
IterFnDecl      = [ AttributeList ] , [ Visibility ] , "iter" , "fn" , Ident , [ TypeParams ] ,
                  "(" , [ ParamList ] , ")" , "->" , IterReturnSpec ,
                  [ MaskClause ] , { ContractClause } , [ DecreasesClause ] , [ Block ] ;
                (* 迭代器生成器声明（R01 §6.2 / P-23b v1.2）：仅允许模块顶层与固有 impl，不可携带 `! E` 错误通道；`mut self` 与非接收者 `mut`/`own` 形参为 deferred，受 E0109 门禁 *)
IterReturnSpec  = TypeExpr ;                                           (* 迭代产出类型，不含 `! ErrorSpec`；借用二元产出写作 `(A, B)` *)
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
DecreasesClause = "decreases" , Expr , { "," , Expr } ;   (* 仅允许写于 .jn 有函数体的函数实现与 while/for 循环头；至多一条，不参与 E0114 配对；decreases 为上下文关键字 *)

(* ==================== A.4 类型表达式 ==================== *)
TypeParams      = "<" , GenericParam , { "," , GenericParam } , ">" ;
GenericParam    = ConstGenericParam | PackGenericParam | TypeParam ;
PackGenericParam = "..." , Ident ;   (* 类型参数包 <...T>：同列表至多一个、必须是最后一项、不带约束且不与 const 同列表；仅限 @builtin 声明，用户代码报 E0117 *)
ConstGenericParam = "const" , Ident , ":" , TypePath ;   (* 仅限共 12 个允许的离散值类型/别名：i8..u64、isize/usize、bool、char *)
TypeParam       = Ident , [ ":" , TypeParamConstraint ] ;
TypeParamConstraint = TypeUnionBound , [ "+" , TraitBounds ] | TraitBounds ;   (* | 紧于 +，先并集再按 trait 过滤；禁止 Tr + A | B *)
TraitBounds     = TypePath , { "+" , TypePath } ;
TypeUnionBound  = TypeExpr , "|" , TypeExpr , { "|" , TypeExpr } ;
TypeExpr        = BaseType , [ "?" ] ;
BaseType        = ScalarType
                | RefCtor , [ "?" ] , TypeExpr                        (* 存储/引用构造器：内层 TypeExpr 贪婪吸收 ?——heap T? 解析为 heap 套 T?（语义层禁止，E0304，R02 §8），heap? T = Option<heap T>；部分组合与构造器 deferred *)
                | "[" , Expr , "]" , [ "?" ] , TypeExpr               (* 定长栈数组 [N]T：长度位支持编译期常量表达式 Expr，如 [4]i32、[N]T、[2 + 2]i32；[N]? T ≡ ([N]T)? 是可空数组；元素由后缀 ? 直接产出时报 W0304（R02 §8） *)
                | [ "mut" ] , "[" , "]" , [ "?" ] , TypeExpr          (* 切片视图 []T（恒只读共享）与 mut []T（独占可变）；[]? T ≡ ([]T)?，mut []? T ≡ (mut []T)?；[]T? 与 mut []T? 的 ? 属于元素，元素由后缀 ? 直接产出时报 W0304（R02 §8）；new mut []T / new stack mut []T 报 E0105 *)
                | [ "mut" ] , "dyn" , TypePath                        (* 栈借用 dyn / mut dyn：deferred *)
                | "(" , TypeExpr , "," , TypeExpr , { "," , TypeExpr } , ")" (* 元组：至少两项；() 不是类型，解析期报 E0105 提示改用 void *)
                | "(" , TypeExpr , ")"                                (* 分组：单元素圆括号不是一元组 *)
                | "fn" , "(" , [ FnTypeParam , { "," , FnTypeParam } ] , ")" , "->" , ReturnSpec (* 栈闭包接口类型；参数可带模式 fn(mut T) *)
                | TypePath ;                                          (* 具名类型 / 模块限定 / 关联类型投影，统一点分 *)
RefCtor         = "heap"                                              (* 原生独占堆 *)
                | "gc" , [ "(" , "weak" , ")" ]                       (* 托管堆 / 代际弱引用 *)
                | "raw" , [ "(" , "mut" , ")" ]                       (* 原生外来地址：只读 raw T / 可变 raw(mut) T；raw? T / raw(mut)? T 可空 *)
                | "arena" , [ "(" , "mut" , ")" ]                     (* Arena 域内引用；mut 仅限非 str 平凡类型 *)
                | "handle" , [ "(" , "own" , ")" ]                    (* 池槽句柄：handle T 弱柄（内建 null）/ handle(own) T 唯一所有权主柄 *)
                | "borrow" , [ "(" , "mut" , ")" ]                    (* 运行期读 / 写借用 guard *)
                | "shared" , [ "(" , SharedArgs , ")" ] ;             (* 跨线程共享 *)
SharedArgs      = SharedMode , [ "," , "weak" ] | "weak" ;            (* weak 固定尾置；仅经 shared 构造器可达，门禁随 RefCtor *)
SharedMode      = "readonly" | "mutex" | "rwlock" | "atomic" ;        (* readonly 为默认，规范形省略；门禁随 RefCtor *)
TypePath        = PathHead , { "." , PathSeg } ;                      (* 逐段由名字解析分类，R05 §4 *)
PathHead        = "Self" | PathSeg ;
PathSeg         = Ident , [ "<" , TypeArgList , ">" ] ;               (* 实参只许附着于泛型类型 / 关联类型段，模块段报 E0318 *)
TypeArgList     = TypeArg , { "," , TypeArg } ;
TypeArg         = TypeExpr , [ "!" , ErrorSpec ] | ConstArgExpr ;     (* 类型实参可为错误联合 Fiber<void ! AnyError> 或常量泛型实参 ConstArgExpr *)
ConstArgExpr    = Literal | "(" , Expr , ")" ;                        (* 单一标识符 N、点分常量 Limits.MAX 与类型查询 sizeof<U>() 在语法上由 TypeExpr 分支承载，在 <...> 内写算术表达式须加括号如 SmallBuf<i32, (2 + 2)> *)
FnTypeParam     = [ ParamMode ] , TypeExpr ;                            (* LL(3) 区分：mut [ ] 为类型 mut []T、mut [ Expr 为 ParamMode mut + [N]T、mut dyn 为类型 mut dyn Tr；可重绑切片写 fn(mut ([]T)) / fn(mut mut []T) *)
TypeList        = TypeExpr , { "," , TypeExpr } ;
ScalarType      = "i8" | "i16" | "i32" | "i64" | "i128" | "isize"
                | "u8" | "u16" | "u32" | "u64" | "u128" | "usize"
                | "f16" | "f32" | "f64" | "bool" | "char"
                | "literal" | "str" | "String" | "void" | "never" ;
                (* i128 / u128 / f16 deferred：保留于文法，受 E0109 门禁 *)

(* ==================== A.5 语句与控制流 ==================== *)
Block           = "{" , { Stmt , [ ";" | "\n" ] } , [ Expr , [ ";" ] ] , "}" ;   (* 尾表达式即块值，仅值位置有意义，R01 §2；非块语句同一行相邻须以 ";" 分隔，块结尾 "}" 语句同行可省 ";"；缺分隔报 E0105 *)
Stmt            = ValStmt | VarStmt | AssignStmt | GuardStmt
                | ForStmt | WhileStmt | ReturnStmt | RaiseStmt | YieldStmt
                | BreakStmt | ContinueStmt | MaskStmt | UncheckStmt | RcheckStmt | DropStmt | SpinErrorStmt | AnnotatedStmt | ExprStmt ;
AnnotatedStmt   = Attribute , ( ValStmt | VarStmt | AssignStmt | ReturnStmt | DropStmt | ExprStmt ) ;   (* 语句级属性，如 @safe、@trusted *)
ValStmt         = "val" , Pattern , [ ":" , TypeArg ] , "=" , Expr ;   (* 标注位复用 TypeArg：TypeExpr ("!" ErrorSpec)?，允许 val r: T ! E *)
VarStmt         = "var" , Ident , [ ":" , TypeArg ] , "=" , Expr ;
AssignStmt      = LValue , AssignOp , Expr ;
AssignOp        = "=" | "+=" | "-=" | "*=" | "/=" | "%=" ;
LValue          = "*" , LValue
                | ( "self" | Ident | "(" , LValue , ")" ) , { "." , Ident | "[" , Expr , "]" | PlaceCall } ;   (* 前缀 "*" 是显式顶层解引用：*p = v、*p.next = v（即 *(p.next)）、*arr[i] = v、(*p).f = v、*h.get_mut()? = v、*p += v；DropStmt 不接受（drop *p 是 E0105） *)
PlaceCall       = "." , Ident , "(" , ")" , "?" ;        (* 内建位置调用前缀（如 a.get_mut()?.succ = rhs），仅内建白名单，语义与白名单见 R08 §3.5 *)
GuardStmt       = "guard" , Expr , "else" , Block ;      (* else 块必须发散：return/raise/break/continue；不发散报 E0338 *)
ForStmt         = [ Label ] , "for" , ( ForBinding , [ "," , ForBinding ] | [ "own" ] , TuplePattern ) , "in" , [ "own" ] , Expr , { InvariantClause } , [ DecreasesClause ] , Block ;
ForBinding      = [ "own" ] , Ident , [ ":" , TypeExpr ] ;   (* 元素与源的 own 须同时出现或同时省略；消费式遍历为单绑定或单组 `own (k, v)` 元组解构，借用双绑定 `for k, v in ...` 任何绑定位均不带 own：语义层判定 E0211，R08 §4.5 *)
WhileStmt       = [ Label ] , "while" , Expr , { InvariantClause } , [ DecreasesClause ] , Block ;
Label           = ":" , Ident ;                          (* :outer for ... / break :outer *)
ReturnStmt      = "return" , [ Expr ] ;
RaiseStmt       = "raise" , Expr ;
YieldStmt       = "yield" , Expr ;                       (* 仅 iter fn 体内合法，R01 §6.2 / P-23b v1.2 *)
BreakStmt       = "break" , [ ":" , Ident ] ;
ContinueStmt    = "continue" , [ ":" , Ident ] ;
MaskStmt        = "mask" , "[" , IdentList , "]" , Block ;
UncheckStmt     = "uncheck" , "(" , IdentList , ")" , Block ;       (* 免检围栏，R04 §5.3 *)
RcheckStmt      = "rcheck" , "(" , IdentList , ")" , Block ;        (* 运行期借用围栏，R12 §5；rcheck 为上下文关键字 *)
DropStmt        = "drop" , PostfixExpr ;                 (* 提前执行作用域出口动作；语义阶段只接受局部绑定名与 self *)
ExprStmt        = Expr ;

(* ==================== A.6 表达式、模式与闭包 ==================== *)
Expr            = CatchExpr ;
CatchExpr       = PipeExpr , [ "catch" , [ Ident ] , ( Block | Expr ) ] ;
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
UnaryExpr       = ( "!" | "-" | "~" | "*" | "own" ) , UnaryExpr (* own expr：R08 §2.2。mut 不是表达式前缀；前缀 "*" 是显式顶层解引用（R08 §2.3、§3.5）：*p.f 是 *(p.f)，(*p).f 与 p.f 等价；*mut p 是 E0105，*own p 解析为 *(own p) 由语义层拒绝（应写 own *p） *)
                | NewExpr
                | PostfixExpr ;
NewExpr         = "new" , [ "(" , NewOption , { "," , NewOption } , ")" ] , NewHead , NewOperand ;
NewOption       = Ident , ":" , Expr ;                   (* 具名运行期选项，当前仅 shared 接受 level；白名单与取值检查归 E0308 *)
NewHead         = "heap"                                 (* 部分构造器 deferred *)
                | "gc"
                | "shared" , [ "(" , SharedMode , ")" ]
                | "handle"
                | "arena" , "(" , Ident , ")"            (* 分配是对 arena 绑定的只读借用，不写 mut；写 new arena(mut a) 报 E0105 *)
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
                | "." , ( "as" | "try_as" ) , "<" , TypeExpr , ">" , "(" , ")"  (* 显式标量转换，R02 §1 *)
                | "." , "await" ;                        (* deferred，见 C01 §1 *)
ArgList         = Arg , { "," , Arg } ;
Arg             = [ Ident , ":" ] , [ "mut" | "own" ] , Expr ; (* 调用点三态 f(mut x) / f(own x)，R08 §2.1；实参中的 own 按本修饰符解析，UnaryExpr 的前缀 own 只用于值位置 *)
PrimaryExpr     = Literal | InterpStringExpr | Ident | MetaIdent | "self" | "result" | "null"
                | "old" , "(" , Expr , ")"
                | TypeQueryExpr
                | IfExpr | MatchExpr | ClosureExpr | ConstructExpr | SpinExpr | ConstBlockExpr
                | "(" , Expr , { "," , Expr } , ")"      (* 分组 / 元组 *)
                | ArrayLit ;
InterpStringExpr = ( 'f"' , { InterpTextChar | "{{" | "}}" | "{" , Expr , "}" } , '"' )
                 | ( "f`" , { InterpRawChar | "``" | "{{" | "}}" | "{" , Expr , "}" } , "`" ) ;   (* 仅限 PrimaryExpr，禁入 Literal / Pattern / AttrArg / Const；槽内禁换行与注释，R01 §2.3 *)
ConstBlockExpr  = "const" , Block ;   (* 内联编译期求值块，取代已退役 @spin expr，见 R19 §3 *)
TypeQueryExpr   = ( "sizeof" | "alignof" | "typeid" ) , "<" , TypeExpr , [ "!" , ErrorSpec ] , ">" , "(" , ")" ;
Literal         = IntLit | FloatLit | StringLit | RawStringLit | CharLit | "true" | "false" ;
ArrayLit        = "[" , Expr , { "," , Expr } , "]" ;
ConstructExpr   = ConstructHead , "{" , [ InitList ] , "}" ;   (* 条件位置不解析为构造，见 §1.4.1 *)
ConstructHead   = TypePath                               (* struct / 变体记录 *)
                | ConstructableScalar                    (* 类型构造 i64 { 42 } *)
                | ArrayHead ;
ConstructableScalar = "i8" | "i16" | "i32" | "i64" | "i128" | "isize"
                | "u8" | "u16" | "u32" | "u64" | "u128" | "usize"
                | "f16" | "f32" | "f64" | "bool" | "char" ;   (* 不含 literal / str / String / void / never，E0315 *)
ArrayHead       = "[" , Expr , "]" , TypeExpr ;          (* 长度须为编译期常量；仅 new stack 操作数可为运行期值；构造头命名被构造的值，不接受 ?——[N]? T { … } 解析器报 E0105 *)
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
ClosureParam    = [ ParamMode ] , Ident , [ ":" , TypeExpr ] ;   (* 省略类型仅当闭包字面量直接作实参且对应形参为已知函数接口类型，R01 §5 *)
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
SpinDecl        = TopSpinIf | SpinFnDecl ;
SpinFnDecl      = [ AttributeList ] , [ Visibility ] , "@spin" , "fn" , Ident , [ TypeParams ] ,
                  "(" , [ ParamList ] , ")" , [ "->" , ReturnSpec ] , { ContractClause } , [ Block ] ;   (* 无约束编译期模板函数，.jni 仅声明无体签名、.jn 必带函数体，见 R19 §5 *)
TopSpinIf       = "@spin" , "if" , Expr , TopDeclBlock , [ "else" , ( TopSpinIf | TopDeclBlock ) ] ;   (* 顶层条件裁剪，不引入模块作用域，语义见 R19 §2 *)
TopDeclBlock    = "{" , { ImportDecl | TopLevelDecl } , "}" ;
SpinExpr        = SpinIfExpr
                | "@spin" , "for" , MetaIdent , "in" , Expr , Block ;   (* 编译期循环展开，每轮独立块作用域，见 R19 §5 *)
SpinIfExpr      = "@spin" , "if" , Expr , Block , [ "else" , ( SpinIfExpr | Block ) ] ;   (* 第一类静态/平台条件与第二类泛型内建谓词见 R19 §2；模板内支持具体类型与任意 Trait 谓词见 R19 §5 *)
SpinErrorStmt   = "@spin" , "error" , "(" , StringLit , ")" ;   (* 编译期主动报错语句，选中分支命中报 E0356 并附三段回指，见 R19 §5.5 *)
BlueprintTest   = Expr , "=>" , ( "err" , "(" , TypePath , ")" | Expr )
                | "test" , StringLit , Block ;

(* ==================== A.8 词法元素（示意） ==================== *)
IntLit          = DecDigits | "0x" , HexDigits | "0b" , BinDigits | "0o" , OctDigits ;
                (* 各进制均允许 "_" 视觉分隔 *)
FloatLit        = DecDigits , "." , DecDigits , [ ( "e" | "E" ) , [ "+" | "-" ] , DecDigits ] ;
StringLit       = '"' , { CharNoQuote | EscapeSeq } , '"' ;
RawStringLit    = "`" , { CharNoBacktick | "``" } , "`" ;   (* 单/多行免转义反引号串，缩进剥离与 E0119 见 §1.6 *)
CharLit         = "'" , ( CharNoQuote | EscapeSeq ) , "'" ;
EscapeSeq       = "\" , ( "\" | '"' | "'" | "n" | "t" | "r" | "0" ) ;   (* 转义全集见 §1.6 *)
Ident           = ( Letter | "_" ) , { Letter | Digit | "_" } ;
MetaIdent       = "$" , Ident ;   (* 编译期元变量标识符，仅用于 @spin for 绑定与体内引用，见 R19 §5.2 *)
```
