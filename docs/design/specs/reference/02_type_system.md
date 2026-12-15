# 第 02 章：类型系统、字面量定型与 ABI 布局（Type System, Literal Typing & ABI Layout）

> **短代号**：`R02` ｜ **所属篇**：第一篇 · 语言基础与模块表面 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：标量类型、字面量上下文定型与自然型兜底、算术故障与转换语义、类型兼容、目标平台数据模型、序列、字符串三态、结构体与枚举布局、可空 `T?`、元组、存储/引用构造器良构与组合矩阵以及语言内建底座映射的权威正文。
> **引用纪律**：本章为类型系统与布局的权威正文；声明与控制流见 [`R01`](./01_declarations_expressions_and_control_flow.md)，Trait 与泛型见 [`R03`](./03_traits_and_generics.md)，所有权与视图见 [`R08`](./08_ownership_and_borrowing.md)–[`R09`](./09_views_and_origin.md)，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 标量类型与数值转换

| 类别 | 类型 | 说明 |
| :--- | :--- | :--- |
| 有符号整数 | `i8` `i16` `i32` `i64` | 二进制补码；溢出为故障，开发与发布构建一致（§1.3） |
| 无符号整数 | `u8` `u16` `u32` `u64` | 字节数据统一 `u8`（无 `byte` 别名）；溢出为故障（§1.3） |
| 平台字长 | `isize` `usize` | 与指针等宽的平台条件透明类型别名（`@builtin(target_alias)`：64 位下展开为 `i64` / `u64`，32 位下展开为 `i32` / `u32`，见 [`R17 §1`](./17_builtins_registry.md)），专用于内存偏移、容器长度与下标 |
| 浮点 | `f32` `f64` | IEEE-754 |
| 布尔 / 字符 | `bool` `char` | `bool` 1B；`char` 4B（Unicode 标量值） |
| 单元 / 底 | `void` `never` | `never` 用于发散分支（`raise` / `return` / 无限循环） |

> **扩展标量门禁边界**：待扩展标量类型 `i128`、`u128` 与 `f16` 当前处于特性门禁保护下（使用报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`），不在 `v0.2` 标量集合内。

**转换铁律**：

- 同符号无损拓宽自动完成（`u8 → u16 → u32 → u64`、`i8 → i16 → i32 → i64`、`f32 → f64`）；
- 窄化、浮点转整、跨符号转换**必须显式**写 `.as<T>()`（或带检查的 `.try_as<T>()?`），两者的结果规则见 §1.3；
- **下标表达式类型规则**：下标位按普通兼容位判定——标量下标的值须**兼容 `isize`**，区间下标两端点同判（`isize` 为透明别名，按 §1.4 第 2 条目标展开比较：64 位目标下 `i64`、`i8`–`i32` 均可直接作下标；**无符号整型须显式 `.as<isize>()`**；`i64` 在 32 位目标上不兼容 `isize` 须转换）。编译期按 `isize` 域注入验证条件（区间代数遇可能溢出的中间运算按证明失败保守处理、回退运行期检查）；运行期边界检查以单条无符号比较同时覆盖负值与超界。

### 1.1 字面量定型：按上下文约束求解，无约束时取自然型

表达式中的整数 / 浮点字面量不写类型，类型先由上下文约束求解得出；**约束求解结束后仍无任何约束的数值字面量取自然型（整数 `i64`、浮点 `f64`）**，标量、元组、数组及其任意嵌套适用同一规则。声明处类型可见（[`R01 §1.1`](./01_declarations_expressions_and_control_flow.md) 规则一，`E0311`）不受影响。

**没有自然型的字面量（封闭清单）**：在没有任何约束时统一报 `E0312_LITERAL_TYPE_UNDETERMINED`：

1. 空值字面量 `null`；
2. 空数组字面量 `[]`；
3. 含上述无约束元素的元组 / 数组字面量及其嵌套（如 `(null, 1)`、`[null]`、`[[]]`、`([], 1)`）；
4. 全部参与方均无约束且无自然型的复合字面量表达式（如 `null == null`、`if c { null } else { null }`、`if c { [] } else { [] }`、`null ?? null`）。

**约束来源、求解与范围规则**：

1. **约束来源（13 种）**：
   - ① 绑定标注 `val x: i32 = 42`；
   - ② 形参类型 `f(42)`；
   - ③ 二元运算的另一操作数 `x + 1`、`n > 0`、`a == [1, 2]`（对侧定向优先于自然型）；
   - ④ 返回类型 `return 0`；
   - ⑤ 字段类型 `Packet { ttl: 64 }`；
   - ⑥ `if` / `match` 分支合流；
   - ⑦ `match` 模式取被匹配值的类型；
   - ⑧ 下标按 §1 上文的 `isize` 域；
   - ⑨ 类型构造 `i64 { 42 }`；
   - ⑩ 数组字面量 / 元组按期望类型、对侧类型或兄弟已定型元素逐元素递归定型（`val a: [3]i64 = [1, 2, 3]`，元素数须等于期望长度），仍无约束的元素取自然型；
   - ⑪ 数组构造的**元素**定型为元素类型（`[3]i64 { 1, 2, 3 }` 的元素为 `i64`，`fill: v` 同）；
   - ⑫ 变体位置载荷取变体声明的位置类型（`NetEvent.Ping(1)`）；
   - ⑬ 区间端点取循环变量标注或另一端点的类型（`for i: i64 in 0..10` 两端皆 `i64`，`for i in 0..n` 取 `n` 的类型；纯字面量区间如 `for i in 0..10` 不标注循环变量时两端取自然型 `i64`）；`for` 迭代源为 `(a..b).iterate()` 或 `(a..=b).iterate()` 时，循环变量类型标注同样经 `.iterate()` 向内层区间端点字面量传递期望类型（`for x: i64 in (0..3).iterate()` 两端皆 `i64`）。
2. **求解规则**：
   - **期望类型向下传播（Top-Down Propagation）**：标注、形参、返回类型、字段类型为下层表达式提供期望类型 $T$；
     - **同质二元算术与位运算**（`+`, `-`, `*`, `/`, `%`, `&`, `|`, `^`）：当外层存在数值期望类型 $T$ 时，$T$ 向下传播为左、右操作数的期望类型（如 `val x: i64 = 1 + 2` 合法，左右字面量均定型为 `i64`）；
     - **移位运算**（`a << b` / `a >> b`）：外层期望整数类型 $T$（或由已定型左操作数 `a` 给出的整数类型 $T$）向下传播为左操作数 `a` 的期望类型，且当右操作数 `b` 含未定型整数字面量时将 $T$ 作为 `b` 的期望类型向下传播（如 `val m: u64 = 1 << k` 中 `1` 定型为 `u64`；`val m: u64 = (1 << 8) - 1` 合法）；若移位量 `b` 为编译期整数字面量常量（含一元负号；外层分组括号透明，`1 << (-1)` 同，见 [`R01 §2.7`](./01_declarations_expressions_and_control_flow.md)），编译期静态校验 $0 \le b < \text{bitwidth}(T)$，越界（如 `u64` 上下文下的 `1 << 64` 或 `1 << -1`）直接报 `E0313_LITERAL_OUT_OF_RANGE`；
     - **比较运算**（`==`, `!=`, `<`, `<=`, `>`, `>=`）：外层期望类型为 `bool`，不向操作数传播数值类型——操作数类型先由另一侧已定型操作数（或对侧对应分量 / 元素）提供（对侧定向优先于自然型，越界只报 `E0313`）；两侧均无约束时按下方“自然型兜底”款定型（如 `1 < 2`、`(1, 2) < (1, 3)`、`[1, 2] == [1, 2]`、`[(1, 2)] == [(1, 2)]` 取 `i64` 族，`1.0 == 2.0` 取 `f64` 标量例外，`(1.0, 2.0) == (1.0, 2.0)` 与 `[1.0, 2.0] == [1.0, 2.0]` 按 [`R03 §1.2`](./03_traits_and_generics.md) 报 `E0339`，`null == null`、`[] == []`、`(null, 1) == (null, 1)` 报 `E0312`）；
   - **同一运算的操作数联合定型**：字面量操作数取已定型操作数的类型；已定型操作数窄于期望类型时按 §1 转换铁律无损拓宽到期望类型（`val small: i8 = 1; val total: i16 = small + 200` 合法：`small` 拓宽为 `i16`，`200` 定型为 `i16`）；
   - **分支合流**：取各已定型分支的**最小公共无损拓宽类型**；`never` 分支不参与；不存在公共拓宽类型（如 `i64` 与 `u64`）报 `E0345_TYPE_MISMATCH`（§1.4）；所有分支都是未定型字面量且无期望类型时，按下方“自然型兜底”款定型（如 `if c { 1 } else { 2 }` 取 `i64`；`if c { null } else { null }` / `if c { [] } else { [] }` 报 `E0312`）；
   - **泛型实参**：同一类型形参的实参联合定型，与实参顺序无关（`max(3, i64 { 5 })` 与 `max(i64 { 3 }, 5)`、`s.mx(1, x)` 与 `s.mx(x, 1)` 等价）；全部实参都是未定型字面量且无期望类型时，按下方“自然型兜底”款定型（如 `eqq(1, 2)` 取 `i64`、`eqq((1, 2), (1, 2))` 取 `(i64, i64)`、`eqq([1, 2], [1, 2])` 取 `[2]i64`；无自然型的 `eqq(null, null)` / `eqq([], [])` 无法推出形参仍报 `E0345`）；
   - **自然型兜底**：上述全部约束求解结束后，仍无任何约束的数值字面量（标量及元组 / 数组 / 嵌套中的每个未约束元素）取自然型——整数取 `i64`、浮点取 `f64`，并照常校验该自然型的范围与精度（`E0313`）；自然型**只作兜底，不参与联合定型的排序**，不抢占对侧、其他实参、兄弟分支或兄弟元素的约束；无自然型的字面量（`null`、`[]` 等）仍报 `E0312`；
   - **顺序无关性**：求解结果不得随分支、实参、操作数的排列改变；实现按约束收集后统一求解，而非自左向右逐个锁定。
3. **整数范围**：一元负号直接作用于整数字面量时（`-(128)` 不算直接作用，是 [`R01 §2.7`](./01_declarations_expressions_and_control_flow.md) 括号透明的例外），先在任意精度整数域组合为负值再检查范围（`val x: i8 = -128`、`i64` 最小值、`u64` 最大值均合法）；超出范围报 `E0313_LITERAL_OUT_OF_RANGE`，不做隐式截断；实现以任意精度整数表示字面量值，不得依赖 53 位安全整数。
4. **浮点**：浮点字面量只能定型为浮点类型，出现在整数上下文报 `E0313`；整数字面量可定型为浮点类型，前提是其值能被目标类型**精确表示**（`val x: f64 = 3`），否则报 `E0313`；定型按 IEEE-754 就近取偶舍入，舍入后溢出为无穷或非零字面量下溢为零报 `E0313`，非规格化数结果合法。

### 1.2 类型构造 `T { v }`

- 构造头限 `ConstructableScalar`：整数、浮点、`bool`、`char`（[`R14 附录 A`](./14_grammar_reference.md)）。`literal` / `str` / `String` / `void` / `never` 不能用 `T { v }`，报 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`：`String` 走既有构造函数（`String.from_str(s)` 等）；`str` / `literal` 是视图，`Origin` 来自源值，没有“构造”；`void` / `never` 没有可构造的值；
- 初始化项恰好一个位置值：`i64 { 42 }`、`i64 { small }`；只允许无损拓宽（同 §1 转换铁律），不允许窄化（窄化写 `.as<T>()`）——类型构造不是类型转换；
- 类型构造是名义构造，声明可免标注（`val a = i64 { 42 }`，见 [`R01 §1.1`](./01_declarations_expressions_and_control_flow.md)）。

### 1.3 算术与转换的故障语义

故障级别定义见 [`R04 §6`](./04_errors_and_effects.md)。

1. **整数溢出**：整数 `+` `-` `*`（有符号与无符号相同）与**有符号整数**的一元 `-` 的结果超出类型范围为可恢复级故障 `INTEGER_OVERFLOW`（**无符号整数不提供一元 `-`**，使用静态报 `E0339`）。**开发与发布构建语义相同**，不回绕；
2. **除法**：`/` `%` 的除数为 `0` 为可恢复级故障 `DIVIDE_BY_ZERO`；有符号 `MIN / -1`、`MIN % -1` 为 `INTEGER_OVERFLOW`；
3. **移位**：移位量为负或不小于位宽为 `INTEGER_OVERFLOW`；移出的位丢弃，不算溢出；有符号 `>>` 为算术右移；
4. **显式变体、位操作与安全绝对值**（不产生故障）：
   - `wrapping_add` / `wrapping_sub` / `wrapping_mul` / `wrapping_neg` / `wrapping_shl` / `wrapping_shr`（按模 $2^n$）；
   - `saturating_add` / `saturating_sub` / `saturating_mul`（饱和到类型边界）；
   - `checked_add` / `checked_sub` / `checked_mul` / `checked_div` / `checked_rem` / `checked_neg` / `checked_shl` / `checked_shr`（返回 `T?`，溢出或除零得 `null`）；
   - `overflowing_add` / `overflowing_sub` / `overflowing_mul` / `overflowing_neg` / `overflowing_shl` / `overflowing_shr`（返回 `(Self, bool)`，`.p0` 恒为对应 `wrapping_*` 回绕结果，`.p1` 为是否溢出或移位量 $\ge \text{BITS}$；无符号 `overflowing_neg` 仅 `0` 不溢出）；
   - 无符号整数（`u8`–`u64`、`usize`）额外提供全宽双字乘法 `widening_mul(self, rhs: Self) -> (Self, Self)`（固定逻辑序 `(low, high)`）与进位/借位链 `carrying_add(self, rhs: Self, carry: bool) -> (Self, bool)`、`borrowing_sub(self, rhs: Self, borrow: bool) -> (Self, bool)`；
   - 全体整数提供位计数 `count_ones` / `count_zeros` / `leading_zeros` / `trailing_zeros` / `leading_ones` / `trailing_ones`（统一返回 `isize`，`0 <= result <= BITS`）、无符号位数循环移位 `rotate_left(self, n: u32) -> Self` / `rotate_right(self, n: u32) -> Self`（按 `n % BITS` 位模式循环移位，零负值故障）与位序镜像反转 `reverse_bits(self) -> Self`；
   - 有符号整数额外提供安全绝对值 `checked_abs(self) -> Self?`、`wrapping_abs(self) -> Self`、`saturating_abs(self) -> Self`、`overflowing_abs(self) -> (Self, bool)` 与 `unsigned_abs(self) -> UnsignedSelf`（`isize.unsigned_abs()` 返回平台对称的 `usize`）。以上均为标量方法，如 `a.wrapping_add(b)`；
5. **静态消除**：证明器（[`R04 §5.3`](./04_errors_and_effects.md) 的区间代数）能证明不溢出、除数非零时省去运行期检查；消除率为**目标值（待实测）**；
6. **浮点与 IEEE-754 数学原语**：IEEE-754 算术运算不产生故障（除零得 `±∞` 或 `NaN`）；`f32` / `f64` 提供 31 个纯确定性数学原语（`is_sign_positive`、`is_sign_negative`、`abs`、`copysign`、`min`、`max`、`clamp`、`floor`、`ceil`、`trunc`、`round`、`round_ties_even`、`mul_add`、`fract`、`sqrt`、`cbrt`、`hypot`、`exp`、`exp2`、`ln`、`log2`、`log10`、`powf`、`powi(self, n: i32)`、`sin`、`cos`、`tan`、`asin`、`acos`、`atan`、`atan2`），锁定五项边界语义：
   - ① `round` 采用 IEEE-754 **`roundTiesToAway`**（半值远离零，如 `(-2.5).round() == -3.0`，且保留 `-0.0` 符号位）；
   - ② `round_ties_even` 采用 IEEE-754 **`roundTiesToEven`**（半值向偶数舍入，如 `2.5 -> 2.0`、`3.5 -> 4.0`，`(-0.5, -0.0)` 与 `-0.5` 保留 `-0.0` 符号位）；
   - ③ `mul_add(self, a: Self, b: Self) -> Self` 采用 IEEE-754 **`fusedMultiplyAdd`**（中间积无限精度、仅加 `b` 后单次 `roundTiesToEven` 舍入；`0 × ±∞ + b` 与 `∞ + (-∞)` 返静默 `NaN`，精确抵消返 `+0.0`，双 `-0.0` 相加返 `-0.0`）；
   - ④ `min` / `max` 采用 IEEE-754 **`minNum` / `maxNum`**（单侧 `NaN` 返另一侧，双侧 `NaN` 返 `NaN`，保留 `-0.0 < +0.0`）；
   - ⑤ `clamp(self, min_val, max_val)` 违反 `requires min_val <= max_val`（含 `min_val` 或 `max_val` 为 `NaN`，即 `!(min_val <= max_val)`）时触发可恢复级故障 `CONTRACT_VIOLATION`，`self` 为 `NaN` 且边界合法时返回 `NaN`；`f32` 全部运算结果窄化到 IEEE-754 binary32；
7. **`.as<T>()` 永不产生故障**：整数 → 整数（窄化或跨符号）取低位截断，按二进制补码重新解释；浮点 → 整数向零取整后饱和到目标类型范围，`NaN` 得 `0`；整数 → 浮点、`f64` → `f32` 按 IEEE-754 就近取偶，超出范围得 `±∞`；
8. **`.try_as<T>() -> T ! CastError`**：结果不在目标类型范围内（含浮点的 `NaN`、`±∞`）时返回 `CastError.OutOfRange`（64 位复合码高 32 位键 `"builtin.CastError"`），不截断、不饱和；
9. **标量关联常量与方法真值源**：标量关联常量（10 个整数的 `MIN`/`MAX`/`BITS`，`f32`/`f64` 的 `MIN`/`MAX`/`MIN_POSITIVE`/`EPSILON`/`INFINITY`/`NEG_INFINITY`/`NAN`/`BITS`，`char` 的 `MIN`/`MAX`/`REPLACEMENT_CHAR`/`BITS`）与标量方法（含定宽整数 `u16`/`i16`/`u32`/`i32`/`u64`/`i64` 的小端 / 大端字节序转换 `to_le_bytes`/`to_be_bytes`/`from_le_bytes`/`from_be_bytes`/`swap_bytes`，`f32`/`f64` 的 `is_nan`/`is_infinite`/`is_finite`、IEEE-754 `totalOrder` 全序比较 `total_cmp`、位模式转换 `to_bits`/`from_bits` 与字节序转换，以及 **`char` UTF-8 编解码与 ASCII 谓词**：`char.from_u32(v: u32) -> char?`［合法 Unicode 标量值 `0x0000..=0xD7FF` 或 `0xE000..=0x10FFFF` 返回 `char`，代理项与超界返 `null`］、`len_utf8(self) -> isize`［`1..=4`］、`encode_utf8(self, dst: mut []u8) -> isize`［`requires dst.len() >= self.len_utf8()`，不足触发可恢复级故障 `INDEX_OUT_OF_BOUNDS`］、`is_ascii`［`<= 0x7F`］、`is_ascii_digit`［`'0'..='9'`］、`is_ascii_alphabetic`［`'A'..='Z'` 或 `'a'..='z'`］、`is_ascii_whitespace`［**仅 `{0x09, 0x0A, 0x0C, 0x0D, 0x20}`，不含 `0x0B` 垂直制表符**；注意与 §3 `str.trim()` 剥离的 `0x09..=0x0D | 0x20` 集合有别］）以 [`R17 §3`](./17_builtins_registry.md)–[`§4`](./17_builtins_registry.md) 及 `library/builtin/scalars.jni` 为唯一真值源。

### 1.4 类型兼容

值进入带声明类型的位置时，值的类型必须与该位置兼容，否则报 `E0345_TYPE_MISMATCH`；调用实参个数与形参个数不符报 `E0346_ARG_COUNT_MISMATCH`。

1. **检查位置**：`val` / `var` 标注初值、赋值、实参（方法接收者之外）、`return` 值、构造字段与位置初始化项、**字段默认值**（`struct` / `enum` 成员声明处的 `= Expr`，按字段声明类型定向校验，对类型的任意实例化成立才可放行）；**模式类型头**（`match` / `if is` / `guard is` / `val` 解构中的结构与变体模式头按声明身份与被测值静态类型比较，别名先展开，显式泛型实参须一致，`AnyError` 只匹配具名 `error` 变体，`T ! (E1 | E2)` 的 `err(..)` 只匹配联合成员变体，不相容报 `E0345`，见 [`R01 §4.1`](./01_declarations_expressions_and_control_flow.md)）；条件（`if` / `while` / `guard` 须为 `bool`，`is` 测试除外）；`&&` / `||` / `!` 操作数须为 `bool`；算术、位与比较运算的两侧须有公共无损拓宽类型（移位量除外，定义了 `@operator` 的类型按其签名）；下标位置的值须**兼容 `isize`**，区间下标两端点同判（§1 下标规则，读、写与复合赋值的下标位置同一判定）；`for` 迭代源须**可迭代**（区间、`[N]T` / `[]T` / `mut []T` / `Vec<T>` / `InlineBuf<T, N>` 与实现迭代的容器——`String`、`str`、`literal` 均经内建 `iterate(self) -> char` 直接支持 `for ch in s`；`c.enumerate()` 为内建 `iter fn` 产出 `(isize, T)` 二元负载供 `for i, x in …` 双绑定解构，非二元负载配双绑定报 `E0345`；`InlineBuf<T, N>` 仅支持借用遍历 `for x in b` / `b.enumerate()`，不提供 `for own x in own b`，违者报 `E0345`）——可迭代性是肯定条件，推得出且不可迭代的类型（`bool`、数值、可空类型、未实现迭代的具名类型、类型形参 `T`［含类型集约束］直接作迭代源）报 `E0345_TYPE_MISMATCH`，未知名类型与迭代源类型推不出按第 5 款报 `E0348`。
2. **兼容关系** $S \preceq T$（`S` 值可进入 `T` 位置）：
   - 相同类型；`never` 兼容任何类型；`isize` / `usize` 按其目标展开比较；
   - 转换铁律（§1）的同符号无损拓宽；
   - $S \preceq T?$（可空提升），`null` $\preceq T?$，$S? \preceq T?$（当 $S \preceq T$）；$T?$ 不兼容非空 $T$，须先窄化；
   - $S \preceq T\ !\ E$（当 $S \preceq T$），$S\ !\ E \preceq T\ !\ E$（当 $S \preceq T$）；
   - `literal` 兼容 `str` 与 `String`（零成本静态池退化，§3）；`[N]T`、`Vec<T>` 与 `InlineBuf<T, N>` **不**隐式兼容 `[]T` / `mut []T`（须显式写 `.as_slice()`、`.as_mut_slice()` 或区间切片 `a[i..j]`）；`String` 与 `str` **互不**隐式兼容（`String → str` 须显式写 `.as_str()`，`str → String` 须显式写 `String.from_str(s)`）；`str` 与 `String` 均不隐式兼容 `literal`；
   - **切片单向只读降级**：`mut []T` $\preceq$ `[]T`（与 `mut dyn Trait` $\preceq$ `dyn Trait` 同构；反方向 `[]T → mut []T` 严禁，报 `E0345`）；由可空协变自动支持 `mut []? T` $\preceq$ `[]? T`、`mut []T` $\preceq$ `mut []? T`、`null` $\preceq$ `mut []? T`；字符串字面量不兼容 `mut []u8`；
   - 元组逐分量；定长数组须**长度相等且元素类型相同**，元素不按拓宽转换（字面量元素仍按期望类型定向，§1.1 约束来源 ⑩；长度按编译期常量求值比较：`[0x3]T` 与 `[3]T` 相等，`[sizeof<U>()]T` 走 CTFE）；
   - 主柄 `handle(own) T` 与弱柄 `handle T` 是两个类型，**互不兼容**：主柄值进入弱柄位置、弱柄值进入主柄位置都报 `E0345_TYPE_MISMATCH`，修复建议提示写 `owner.weak()`（无隐式退化，`R12 §1`）；
   - 擦除到 `dyn` / `heap dyn` / `gc dyn`、闭包转换由 [`R03 §2.1`](./03_traits_and_generics.md)、[`R01 §5`](./01_declarations_expressions_and_control_flow.md) 判定；**栈 `dyn Trait` / `mut dyn Trait` 值只进 `dyn` 位置**（转发给 `dyn` 形参 / 绑定，`mut dyn` 可降为只读 `dyn`；**`dyn` 之间只有同一个 trait 且泛型实参相同才兼容**，不同 trait 一律报 `E0345`，不支持跨 trait 或超 trait 的 `dyn` 转换），进其余位置（具体类型、标量、`T?`、元组 / 数组 / 切片、`fn`、类型形参 `T` 等）一律报 `E0345`，没有向下转型到具体类型的隐式路径；`heap T` 到 `T` 由 [`R08 §2.3`](./08_ownership_and_borrowing.md)（`E0216`）判定。
3. **字面量**：`bool` 字面量只兼容 `bool`；整数字面量只兼容整数与浮点（范围与精度归 `E0313`）；字符串字面量定型为 `literal`，按第 2 条兼容 `literal`、`str` 与 `String`；位置数组字面量 `[e1, ..., eN]` 定型为 `[N]T`，只兼容长度相等的 `[N]T`（不直接兼容 `[]T`）；`null` 只兼容可空类型；字面量进 `dyn Trait` 位时，其可定型的标量（或字符串字面量可退化的 `str` / `String` / `literal`）须实现该 Trait；字面量不进引用类型位（`heap T`、`heap dyn` 等须走 `new`）。没有自然型的字面量（`null`、空数组字面量 `[]` 等，§1.1）无上下文归 `E0312`。类型集约束形参 `T` 上的字面量对每个候选逐个按本条判，全部成立才接受，越界报 `E0313` 并点名候选（[`R03 §3.3`](./03_traits_and_generics.md)）。
4. **泛型**：函数体按定义处检查：类型形参 `T` 只与 `T` 兼容（字面量进类型集形参位按候选集判定）；裸类型形参 `T` 与类型集约束形参作模式被测值时不得匹配具体结构 / 变体模式，报 `E0345`（[`R01 §4.1`](./01_declarations_expressions_and_control_flow.md)）；调用点先由实参推出实例，再比较其余形参；推不出的形参不比较；写了显式实参（[`R14 §1.5.1`](./14_grammar_reference.md)）时以显式实参为准——显式实参已定，不再与实参推出的实例合一；实参按兼容判定进代换后的形参位置（含 $S \preceq T?$ 的可空提升：`id<i64?>(k)` 的 `k: i64` 合法，`id<i64?>(true)` 仍是 `E0345`）。
5. **类型推不出一律拒绝（fail-closed）**：硬兼容位置的值若其类型在检查器现行建模下推不出，报 `E0348_TYPE_NOT_PROVABLE`。三处例外按归因留痕不叠报：
   - **外部成员**：宿主类型或成员在本编译单元不可见（跨模块类型、导入别名、`dyn` 外部 trait、类型形参的外部约束）——按 [`R05 §4`](./05_modules_blueprints_and_stdlib_surface.md) 不在本单元证明义务内；
   - **门禁内**：表达式依赖未放开特性（如 `raw` / `shared` 等未放开宿主）——特性放开时必须补类型；
   - **已由姊妹门禁覆盖**：值位与类型 / 构造位的未知名归 `E0347`；可见宿主上的未知成员归 `E0339`（用户结构体、枚举、错误类型的方法、字段、关联函数、变体与内建宿主同规）；程序已带其他错误级诊断时不叠报。

   参考执行器 `jrt` 是语义执行裁判，不是静态检查器漏报的运行期兜底：检查器接受的程序必须在其静态模型下可证其形态，不得依赖运行期拦截替代静态判定。

### 1.5 目标平台数据模型

字长参数 $P \in \{4, 8\}$（32 位 / 64 位目标）；目标一律小端。全规范书写的字节数除另有说明外均按 64 位，32 位按下表缩放：

| 类型族 | 尺寸 | 64 位 | 32 位 | 对齐 |
| :--- | :--- | :-: | :-: | :--- |
| `isize` / `usize` | $P$ | 8B | 4B | $P$ |
| `heap T`、`gc T`、`shared T`、`raw T`、函数指针 | $P$ | 8B | 4B | $P$ |
| `[]T`、`mut []T`、`str`、`String`、`literal`、`dyn Trait`、`heap dyn` / `gc dyn`、`fn(...)`、`gc fn` | $2P$ | 16B | 8B | $P$ |
| `Vec<T>`、`SlotBuf<T>`、`heap fn` | $3P$ | 24B | 12B | $P$ |
| `InlineBuf<T, const N>` | $\text{align\_up}(\text{align\_up}(P, \text{alignof}(T)) + N \cdot \text{sizeof}(T),\ \max(P, \text{alignof}(T)))$（$N \ge 0$ 且总尺寸 $\le \texttt{isize.MAX}$，否则 `E0344`） | 如 `InlineBuf<u8, 3>` 16B、`InlineBuf<i64, 0>` 8B | 如 `InlineBuf<u8, 3>` 8B、`InlineBuf<i64, 0>` 8B | $\max(P, \text{alignof}(T))$ |
| `handle(own) T`、`handle T`、`gc(weak) T` | 固定 8B | 8B | 8B | 4B |
| `arena T` | $8 + P$ | 16B | 12B | $P$ |
| `arena str`、`arena []T`、`arena(mut) []T` | $8 + 2P$ | 24B | 16B | $P$ |
| `AnyError` 及具名 `error` | 固定 16B | 16B | 16B | 8B |
| `i64` / `u64` / `f64` | 固定 8B | 8B | 8B | 8B（32 位同样 8B 对齐） |

调用约定（寄存器分配）不属语言语义，归后端 ABI 规范。

**可移植性边界**：`isize` / `usize` 是透明别名，`val x: isize = some_i64` 在 64 位目标通过，在 32 位目标是窄化，报 `E0345`。跨字长的代码应显式写 `.as<isize>()`；编译器不对 64 位目标下的非跨字长写法告警。

---

## 2. 序列类型三级（`[N]T` / `[]T` / `mut []T` / `Vec<T>`）

| 类型 | 布局 | 语义 |
| :--- | :--- | :--- |
| `[N]T` | `N * sizeof(T)`，内联于栈 / 结构体 | 编译期定长（内部关联 `Array<T, const N: isize>`，要求编译期常量 $N \ge 0$，`E0344`）；字面量 `[1, 2, 3]`、数组构造 `[3]i64 { 1, 2, 3 }` / `[256]u8 { fill: 0 }`（§2.1）；与 C 数组 1:1；经 `.as_slice()` / `a[i..j]` 显式取只读切片 `[]T`，经 `.as_mut_slice()` 显式取独占可变切片 `mut []T`（不隐式降级；经 `mut []T` 写元素或 `swap` 同步回写原数组），支持 `swap(mut self, i, j)` |
| `[]T` / `mut []T` | $2P$（64 位 16B）`{ data: ptr<T>, len_and_tag: usize }`（二者布局 100% 同构） | `[]T` 为**恒只读共享**借用切片视图（`IsView`，禁写元素 `E0106`），公开 `len`、`is_empty`、`slice`、`get`、`get_opt`、`as_slice`；`mut []T` 为**独占可变**切片视图（`IsView ∧ IsExclusiveView`，`mut []T ⪯ []T`），额外公开 `swap(self, i, j)`、`slice_mut(self, start, len) -> mut []T`、`split_at_mut(self, mid) -> (mut []T, mut []T)`、`as_slice(self) -> []T`；全部区间下标 `m[i..j]` 一律只读返回 `[]T`，规则见 [`R09`](./09_views_and_origin.md) |
| `Vec<T>` | $3P$（64 位 24B）`{ data: ptr<T>, len: isize, cap: isize }`（`len` / `cap` 统一有符号平台字长 `isize`，32/64 位自适应且杜绝 `len - 4` 无符号回绕击穿守卫） | 动态扩容，契约 `0 <= len && len <= cap`；`UniqueMove`；提供 `.as_slice() -> []T` / `.as_mut_slice(mut self) -> mut []T` / `.swap(mut self, i, j)` |
| `InlineBuf<T: NonView, const N: isize>` | `{ len: isize, data: [N]T }`，内联于栈 / 结构体（$N = 0$ 或 ZST 元素时省略 `data` 字段并保对齐 $\max(P, \text{alignof}(T))$，零堆分配） | 编译期定容内联有序缓冲区（$N \ge 0$ 且总尺寸 $\le \texttt{isize.MAX}$，越界报 `E0344`；视图元素实参违 `NonView` / $\lnot\text{IsExclusiveView}$ 约束统一报 `E0515`）；`UniqueMove ∧ NeedsDrop ∧ ¬ArenaStorable`；活前缀 `[0, len)` 精确初始化与 LIFO `[len-1..0]` 析构；支持 `Default` / `Clone`、`.as_slice()` / `.as_mut_slice()` / `b[i..j]` / `for x in b` / `b.enumerate()`，不自动合成 `Eq`/`Ord`/`Hash`，不提供 `for own`（详 [`R05 §7.5`](./05_modules_blueprints_and_stdlib_surface.md)） |

**下标访问三级模型**：

| 形态 | 签名 | 语义 |
| :--- | :--- | :--- |
| `seq.get(i)` / `seq.get_opt(i)` | `-> T ! BoundsError` / `-> T?` | 100% 受检，错误值返回 |
| `seq[i]` | `-> T` | 语义上 100% 受边界保护；证明器得证时消去运行期分支，否则保留单条无符号比较；越界为可恢复级故障 `INDEX_OUT_OF_BOUNDS`（[`R04 §6`](./04_errors_and_effects.md)）。切片 `s[i..j]` 要求 `0 <= i <= j <= len`，否则同名故障 |
| `uncheck(seq1, seq2) { ... }` | 显式免检围栏（语句块） | 围栏内对**列出序列**的下标脱糖为白盒免检原语 `get_unchecked`；编译器必须证明围栏内对列出序列的全部访问在界内，证明失败报 `E0711`（附越界反例），**不回退运行期检查**；细则见 [`R04 §5.3`](./04_errors_and_effects.md) |

**元素所有权三分流**：`seq[i]` / `seq.get(i)` **绑定到变量或按值传递时**，按元素类型分流（签名 `-> T` 不变，差异在绑定状态）；`seq[i]` 作接收者、字段访问前缀或视图源时是位置，不复制（[`R09 §2`](./09_views_and_origin.md)）：

| 元素类型 | 返回语义 |
| :--- | :--- |
| `TrivialCopy` | 按值拷贝 |
| `SharedValue` | 自动 `retain` 拷贝 |
| `UniqueMove` | 返回**借用绑定**（[`R08 §4`](./08_ownership_and_borrowing.md)：宿主 = 容器，三禁忌，锁定至绑定死亡）——`Vec<heap T>` 等独占元素**禁止**经下标 / `get` 按值取出；拿走元素只走 `pop(mut self) -> T?` / `heap? T` 位置的 `.take()` / `for own` 整消费遍历（位置分类见 [`R08 §3.3`](./08_ownership_and_borrowing.md)） |

### 2.1 数组构造 `[N]T { … }`

- **形态**：`[N]T { e1, …, eN }`（逐元素，元素数须恰好等于 `N`）或 `[N]T { fill: v }`（`N` 个元素均为 `v`，`v` 求值一次后按位复制）。
- **`fill:` 元素约束**：要求 `TrivialCopy(T)`——元素需要析构、复制要 `retain`（`String`、`gc` / `shared`），或是没有 `TrivialCopy` 约束的泛型形参时，报 `E0352_FILL_ELEMENT_NOT_TRIVIAL_COPY`（标在 `fill:` 后的值上并点名使元素不平凡的字段或层级）。两项明确例外：
  1. **只读视图元素**（`[]T`、`str`）：按位复制得到同源新视图，不在此限，来源由 [`R09`](./09_views_and_origin.md) 视图规则管理（视图与四特征正交，见 [`R08 §1`](./08_ownership_and_borrowing.md)）；
  2. **`literal` 填充 `String` 元素**：当填充值的静态类型为 `literal`（静态文本、不带计数，如 `fill: "ab"`、`fill: ("ab")`、`fill: if c { "a" } else { "b" }`、`fill: l`［其中 `l: literal`］）时，`String` 元素放行——按填充值的静态类型判定，不按表达式形状判定；`[2]S { fill: S { name: "ab" } }`（填充值类型为 `S`）与 `fill: String.from_str("a")` 仍报 `E0352`。
- `N` 须为编译期常量；运行期长度的栈数组只能写 `new stack [n]T { fill: v }`（`R10 §2`）。
- 初始化项种类与个数不符（字段 / 位置 / `fill` 混用、个数不等、`fill` 用于非数组构造头）报 `E0314_CONSTRUCT_INIT_MISMATCH`；构造头为 `struct` 时 `Brush { fill: c }` 按字段初始化解释。
- 不支持 `[v; N]` 写法，统一写 `[256]u8 { fill: 0 }`；数组构造是名义构造，声明可免标注（`val buf = [256]u8 { fill: 0 }`）。

---

## 3. 字符串：`literal` / `String` / `str`

子类型退化格：`literal <: String` 且 `literal <: str`（`literal` 零成本向上退化为 `String` 或 `str`；`String` 与 `str` 之间不隐式退化，`String` 取视图写 `.as_str()`，`str` 构造拥有串写 `String.from_str(s)`）。

**编码不变式**：

1. `literal`、`String`、`str` 的字节序列恒为合法 UTF-8，`len` 是字节长度；
2. `char` 恒为 Unicode 标量值：`0x0000..=0xD7FF` 或 `0xE000..=0x10FFFF`；
3. 按字节偏移切分（`slice`、`sub_string`、`s[i..j]`）时，两端都须在码点边界，否则 `slice` / `sub_string` 报 `StrError.InvalidUtf8Boundary`，`s[i..j]` 越界或端点不在码点边界触发可恢复级故障 `INDEX_OUT_OF_BOUNDS`；`arena str` 的 `.len()` 与区间切分同样严格按 UTF-8 字节计数与码点边界校验（`R11 §6`）；
4. **只读 UTF-8 字节视图、字节构造与内建零分配高频方法**：
   - `String.from_utf8(bytes: []u8) -> String ! StrError` 按 RFC 3629 严格校验（拒绝过长编码、UTF-16 代理项 `U+D800..=U+DFFF`、超 `U+10FFFF`、截断尾部与孤立续字节，非法返回 `StrError.InvalidUtf8`；保留前导 BOM `0xEF 0xBB 0xBF` 以满足 `ensures result.len() == bytes.len()`）；`String.from_utf8_lossy(bytes: []u8) -> String` 将每段最大非法字节子序列替换为单个 `U+FFFD`（同样保留前导 BOM）；
   - `String`（`ret_view = "selfPlace"`）、`str`（`ret_view = "selfIn"`）、`literal`（`ret_view = "static"`）统一提供只读字节视图 `as_bytes(self) -> []u8`（**`[]u8` 类型本身恒只读**，经 `[]u8` 写元素或传入 `mut []u8` 位置一律静态报 `E0106` / `E0345`，死守 UTF-8 不变式；`String.as_bytes()` 存活期保持 `FrozenByView` 冻结源串报 `E0202`）、`byte_at(self, i: isize) -> u8`（`requires 0 <= i && i < self.len()`，越界抛可恢复级故障 `INDEX_OUT_OF_BOUNDS`）与永不故障的 `is_char_boundary(self, i: isize) -> bool`（`i < 0 || i > self.len()` 返回 `false`）；
   - 三族统一提供 5 项零分配高频方法：`trim(self) -> str`（剥离首尾 ASCII 空白 **`0x09..=0x0D` 与 `0x20`，含 `0x0B` 垂直制表符**，不剥离非 ASCII 空白；注意与 §1.3 `char.is_ascii_whitespace` 不含 `0x0B` 区分；`String` / `str` / `literal` 分别标 `ret_view = "selfPlace"` / `"selfIn"` / `"static"`）、`starts_with(self, prefix: str) -> bool`、`ends_with(self, suffix: str) -> bool`、`contains(self, pat: str) -> bool`、`find(self, pat: str) -> isize?`（返回首处匹配 UTF-8 字节偏移，空模式 `""` 返回 `0`，未命中返回 `null`）。

**第二字位域**：第二字位宽 $W = 8P$，统一为：

```text
[ is_ascii : 1 | is_rc : 1 | byte_len : W-2 ]     byte_len 上限：64 位 2^62-1，32 位 2^30-1
```

- `is_rc`（bit $W-2$）是所有权位，判定 `retain` / `release` 只看这一位；
- `is_ascii`（bit $W-1$）是单向保守提示：`1` 表示已证明全字节 `< 0x80`，`0` 表示未证明，不是“含非 ASCII”。它不属于值语义：`==` 与 `hash()` 只读 `byte_len` 与字节内容，抽象机与参考执行器不感知这一位；
- 传播只做 $O(1)$ 操作：字面量编译期判定；`from_utf8` 在校验时一并得出；切片继承母串，绝不重扫字节；拼接取两侧的与；
- 不提供“ASCII 时 $O(1)$、否则静默 $O(N)$”的字符下标方法；`String` / `str` / `literal` **不提供单点下标 `s[i]`**（静态报 `E0339`，请用区间切片 `s[i..j]`、`.slice(...)` 或 `for ch in s` 迭代）。

切片 `[]T` 的第二字保留 2 位 `tag = 0b00`，`len` 占低 $W-2$ 位。

### 3.1 `literal`（$2P$ 全局唯一驻留字面量，`TrivialCopy`）

- 布局：`{ ro_ptr, meta }`（`is_rc = 0`，第二字见本节开头），`ro_ptr - 4` 预置 32-bit 非零全雪崩哈希 `h32: u32`（对 UTF-8 字节序列按基值 `0x811c9dc5u`、质数 `0x01000193u` 计算 32 位 FNV-1a 后，立即经 MurmurHash3 终混器 `__jn_fmix32` 全位雪崩，若算得 `0u` 则归一化为 `1u`）；
- `lit1 == lit2` 恒为单条指针比较；公开 `lit.hash() -> u32` 恒为单条 32 位加载指令直接返回 `[ro_ptr - 4]` 中的 `h32`（无需运行期额外混淆或位扩展）；
- 默认仅编译期 `.rodata` 静态池（只读无锁）；运行期动态池须显式 `literal.enable_dynamic_pool()` 开启；
- `s.get_literal() -> literal?` 只读探测（不存在返回 `null`，0 分配）；`s.create_literal() -> literal ! StrError` 查找或注册（动态池未开启时报 `StrError.DynamicLiteralPoolDisabled`）；
- `literal?` 以 `ro_ptr == 0x0` 空位优化，保持 $2P$（64 位 16B）。

### 3.2 `String`（$2P$ 不可变拥有型字符串，`SharedValue`）

两态布局（下表 `tag` 为 `is_ascii = 0` 时的取值，`is_ascii` 独立叠加）：

| tag | 形态 | 释放语义 |
| :--- | :--- | :--- |
| `0b00` | 字面量态（与 `literal` / `str` 二进制同构，零指令互转），头 `{ immortal_rc, hash }` 恒在 `ptr - 8` | 空操作 |
| `0b01` | 原生 RC 堆串（任意长度），头 `{ rc: u32, hash_cache: u32 }` 恒在 `ptr - 8` | `rc` 减至 `0` 时释放 |

- **同构与地址恒定**：两态布局均为 `{ ptr, meta }`，`ptr` 恒为非空首字节地址；`as_str()` 只清 `is_rc`、保留 `is_ascii`，`len()` 屏蔽高 2 位，均无分支。字符只位于静态池或 RC 堆块上，地址自分配至释放不变，不随 `String` 值的复制、`own` 移动或所在帧变化而改变（[`R06 §8.1`](./06_memory_model_and_axioms.md)、[`§9.1`](./06_memory_model_and_axioms.md) `A7`）；
- 运行期产生的空串可直接返回静态池中的空串（`0b00`），不分配；运行期产生的其余短串各需一次堆分配与原子计数，分配次数与吞吐变化为**目标值（待实测）**；
- **`SharedValue` 语义**：赋值 `val b = a` 自动 `retain`（`0b01` 态 `rc++`，`0b00` 态为空操作），`own` 为零计数移动，**绝不隐式 Move 失效**；
- **计数溢出**：递增将越过上限时撤回本次递增，报可恢复级故障 `REFCOUNT_OVERFLOW`（[`R06 §9.2`](./06_memory_model_and_axioms.md) `A16`、[`R04 §6`](./04_errors_and_effects.md)），新的强持有位置不产生；计数原子增减，并发递增在撤回前可能暂时多出，但只会多、不会少，不导致提前释放；计数永不停止、永不回绕（上限与余量属实现）；
- **跨线程前提**：`0b01` 态 `rc` 的增减是原子操作；`hash_cache` 的读写是 relaxed 原子操作——值幂等，多个线程首次同时调用 `hash()` 时的同值写入由此成为有定义行为。`String` 因此满足 `Send ∧ Sync`（[`R06 §6.1`](./06_memory_model_and_axioms.md)）；原子指令成本归**目标值（待实测）**；
- **`==` 与 `hash` 求值序及跨形态 `h32: u32` 全雪崩恒等**：`==` 先比 `len`，两侧均为 `0b00` 态时指针判等短路，其余按 UTF-8 字节内容比较；`literal`、`str`、`String` 的 `.hash(self) -> u32` 统一基于 UTF-8 字节序列的非零全雪崩 32 位哈希 `h32: u32`（先算 32 位 FNV-1a，再立即执行 `__jn_fmix32` 终混，若结果为 `0u` 归约为 `1u`）：`0b00` 态直接单条 32 位加载读 `[ptr - 4]` 预置 `h32`，`0b01` 态以 relaxed 原子读写 `[ptr - 4]` 的 `hash_cache: u32`（`0` 表示尚未计算，算得非零 `h32` 后缓存，命中路径同样为单条 32 位加载指令），`str` 切片直接扫描 `[ptr .. ptr + len]` 计算 `h32`，三者公开返回值统一为 `h32: u32`（且因 `u32 ⪯ u64` 自动无损拓宽可零改动进入 `u64` 位置），保证相同文本的 `literal`、`str` 与 `String` 产出完全相等的全位雪崩 `u32` 哈希值；
- **物理传参约定**：默认借用传参 `s: String` 按 $2P$ 双寄存器传值（零计数借用：调用方实参在调用期冻结并保活底层块）；`own` 与返回同样按 $2P$ 传值；视图来源与逃逸规则见 [`R09 §3.3`](./09_views_and_origin.md)–[`§3.5`](./09_views_and_origin.md)；
- **拼接与子串**：`String` 支持 `String + String -> String` 内建拼接运算符（`@operator("+")`）；字符串 `+` 等操作产生堆分配，属推导型诊断事实（[`R04 §5.1`](./04_errors_and_effects.md)），不进签名；`sub_string` 为独立拥有型子串：`len == 0` 返回静态空串，取全串时 `retain` 返回原串，其余分配新的 `0b01` 块并拷贝（零拷贝切片由 `str` 视图 `slice` 承载，Arena 文本由 `arena str` 承载）；
- **`drop s`**：按上表两态执行释放语义——`0b01` 态计数减 1、归零释放；`0b00` 字面量态为空操作；之后 $\sigma(s) = \texttt{Moved}$（[`R08 §3.4`](./08_ownership_and_borrowing.md)）。

### 3.3 `str`（$2P$ 借用切片视图）

`{ ptr: *const u8, len: 62bit, tag: 2bit = 0b00 }`（32 位为 30bit `len`）；`literal` 可隐式零成本退化为 `str`，`String` 经 `.as_str()` 零成本取 `str` 借用视图（不隐式退化）；`IsView(str)` 为真，溯源与逃逸规则见 [`R09`](./09_views_and_origin.md)。只读文本参数的规范写法一律是 `str`。

### 3.4 `StringBuf`（$3P$ 预置 RC 头的可变 UTF-8 字符串构建器）

- **物理布局与标记特征**：$3P$ 值类型 `{ data: raw(mut) u8, len_and_flags: usize, cap: isize }`（64 位 24B / 对齐 8B，32 位 12B / 对齐 4B；`len_and_flags` 位编码 `[ is_ascii : 1 (bit W-1) | 0 : 1 | byte_len : W-2 ]` 与 `String`/`str` 同构），满足 `UniqueMove ∧ NeedsDrop ∧ ¬IsView ∧ Boxable ∧ Send ∧ Sync ∧ ¬ArenaStorable ∧ ¬FfiSafe`；底层非空缓冲区按 `8 + cap` 字节（`align = 8`）分配，`data` 指向 `raw_block + 8` 预置 8B `String` 头空间；`cap == 0` 指向静态空串不分配堆块；
- **`is_ascii` 增量维护**：初始为 `1`，`push_str`/`push_char` 增量按位与维护，`clear()` 与 `truncate(0)` 重置为 `1`，其余 `truncate(new_len)` 单向保守保留原位（绝不重扫字节）；
- **零拷贝视图与强制尺寸对齐冻结**：`as_str(self) -> str` 与 `as_bytes(self) -> []u8` 标 `ret_view = "selfPlace"`，存活期冻结 `self`（修改或消费报 `E0202`）；`into_string(own self) -> String` 在 `len == 0` 时释放旧块返回静态空串，在 `len > 0 && cap == len` 时 $O(1)$ 原地写头 `{ rc = 1, hash_cache = 0 }` 冻结为 `0b01` RC `String`，在 `len > 0 && cap > len` 时强制收缩至精确 `8 + byte_len` 字节（`__jn_try_realloc`，失败回退精确分配拷贝并释放旧块，与 [`RT-Vol.1 §2.2–§2.3`](../runtime/01_allocator_and_string_rt.md) `__jn_str_release` 释放尺寸 100% 闭合）；`StringBuf.hash` 与同字节序列的 `String`/`str`/`literal` 产出完全相等的 32 位非零全雪崩哈希。

---

## 4. `struct`：字段默认值、内存布局与三态接收者

```jenny
pub struct HttpClientConfig {
    pub host: String = "localhost",
    pub port: u16 = 443,
    pub api_key: String,
}

pub fn make_config() -> HttpClientConfig {
    val cfg = HttpClientConfig { api_key: "sk-01", port: 8080 }
    return cfg
}
```

**默认布局**：未标 `@repr` 的 `struct` 按 $(-\text{alignof}(F_i),\ \text{gcrank}(F_i),\ i)$ 升序排列字段，算法确定、无随机化；`gcrank` 对直接强指针 `gc T` / `gc? T` 取 `0`，其余取 `1`，$i$ 是声明序。总对齐取字段最大对齐，总大小向上取整。`@repr(C)` 保持声明序（供 FFI）。

- 元组按声明序 `p0, p1, …` 的结构体默认布局处理，与枚举变体载荷同规则；定长数组不重排；内建类型布局由 [`R17`](./17_builtins_registry.md) 固定；
- 重排只改物理偏移：构造初始化求值、字段析构、自动合成的 `Eq` / `Ord` / `Hash` 一律按**声明序**；
- 泛型按实例化后的类型计算，单态化与字典传递两种模式结果必须一致（[`R03 §3.2`](./03_traits_and_generics.md)）；
- 排序键属 ABI，改动按破坏性变更处理。同对齐组内直接 `gc` 指针相邻，后备追踪可用 `{ 起始偏移, 数量 }` 走快路径，其余强 `gc` 边仍由 `trace_fn` / `detach_fn` 覆盖（`R13 §7`）。

**默认值约束与构造事务**：构造时省略字段即走默认值；无默认值字段必填，省略或重复 / 多余字段报 `E0314_CONSTRUCT_INIT_MISMATCH`。**非空 `heap T` 字段不可能有合法默认值**（[`R08 §2.4`](./08_ownership_and_borrowing.md) 禁 `null`，堆对象非编译期常量），故必须显式 `own` 传入（`Pair { a: own p }`）；`heap? T` 字段可写 `= null` 默认，省略即空槽；`Vec` 等 `UniqueMove` 值字段要么给出编译期可构造默认值，要么必填且显式 `own`；`String`（`SharedValue`）可写 `= ""`，传现存绑定按 `retain` 拷贝，无需 `own`。书写初始化式按书写序先求值，省略字段的默认值随后按声明序求值（构造事务与字面量字段初始化 `own` 规则见 [`R08 §3.1`](./08_ownership_and_borrowing.md) 第 4 条、[`§3.2`](./08_ownership_and_borrowing.md)）。

**方法接收者三态**（废除 `&self` / `&mut self`），与 [`R08 §2`](./08_ownership_and_borrowing.md) 参数三态一致；接收者只标意图、**不标存储域**（方法只挂在值类型 `T` 上，禁止 `impl heap T`；调用点自动脱壳一层的完整规则与语义矩阵见 [`R08 §2.5`](./08_ownership_and_borrowing.md)）：

| 接收者 | 意图 | 调用方适配 |
| :--- | :--- | :--- |
| `self`（默认） | 只读借用 | 栈值 `v`、`v: heap T` 均可直接 `v.method()` |
| `mut self` | 原地修改 | 要求调用方持有可变绑定；`v: heap T` 调用时原地改 pointee，壳不可重指向 |
| `own self` | 消费 / 销毁 | `drop(own self)`、`into_xxx(own self)`；`v: heap T` 调用时为消费式解壳（移出 pointee 并释放堆壳） |

---

## 5. `enum`：代数和类型、ABI 与 `error` 职责解耦

```jenny
pub struct Buffer {
    pub len: i64,
}

pub enum NetEvent {
    Connected,
    Ping(u64),
    Message { sender: String, payload: heap Buffer },
}
```

- **变体记录载荷的字段默认值**（`V { x: i64 = 1, y: i64 }`）与 §4 的 `struct` 同一规则：构造时省略的字段走默认式，按声明序在书写式之后求值（构造事务，[`R08 §3.2`](./08_ownership_and_borrowing.md)）；无默认值的字段必填，省略报 `E0314`；
- 纯数据 `pub enum` 使用紧凑连续序号判别式（跳转表）；**严禁**用于 `T ! E` / `raise`——具名错误专属 `pub error`（见 [`R04 §1`](./04_errors_and_effects.md)）；
- **ABI**：`enum` 布局为 `{ tag, payload union }`，判别式取能容纳变体数的最小位宽（`u8` / `u16` / `u32`），负载按最大变体对齐。

---

## 6. 可空 `T?` 三层架构与空位表

1. **语法层**：`T?`、`null`、`x ?? default`、`if x is some(v)`；
2. **语言内建层（`builtin`）**：`T?` 为语言内建可空类型构造器（登记于 [`R17 §1`](./17_builtins_registry.md)，所有权按 `Structural(T)` 递归判定；禁止书写 `Option<T>`，违者报 `E0107_FORBIDDEN_RUST_OPTION_RESULT`）；
3. **后端空位优化**（空位统一表见 [`R06 §7`](./06_memory_model_and_axioms.md)）：

| `T` | `T?` 表示 | 大小 |
| :--- | :--- | :--- |
| `heap U` / `gc U` / `raw U` / `raw(mut) U` / 函数指针 | 全零地址 `0x0` = `null` | $P$（64 位 8B，零膨胀） |
| `heap dyn Trait` / `gc dyn Trait`（书写 `heap? dyn Trait` / `gc? dyn Trait`） | `{ data_ptr: 0, vtable_ptr: 0 }`（`vtable_ptr == 0` 哨兵 = `null`，见 [`R03 §2.1`](./03_traits_and_generics.md)） | $2P$（64 位 16B，零膨胀） |
| `handle(own) T`（书写 `handle(own)? T`） | `idx == u32::MAX` = `null` | 8B（零膨胀） |
| `bool` / 有限 `enum` | 非法位模式（`0x02` / 判别式空值） | 与原类型等大 |
| `String` / `str` / `literal` / `[]T` / `mut []T`（可空切片写 `[]? T` / `mut []? T`） | `ptr == 0x0` = `null`（`ptr` 恒非空，空串指向静态池，空切片取非空悬垂地址） | $2P$（零膨胀） |
| `char` | `0x110000` = `null` | 4B（零膨胀） |
| `i64` 等满位宽值、无空位 `struct` | `{ tag, val: T }` 宽带标签 | 按对齐拓宽 |

4. **判空要求可空类型**：`null` 模式（`x is null`、`match` 的 `null` 臂）与 `some(...)` 模式严格要求被测表达式的静态类型是可空类型 `U?`（含可空引用 `heap? U`、`gc? U`、`handle(own)? U` 等）；`x == null` / `x != null` 除 `U?` 外，亦允许用于三类内建可空指针（`arena` 族、弱柄 `handle U` 与托管弱引用 `gc(weak) U`，C15 布尔判等、不做类型窄化），但对内建可空指针写 `x is null` / `match x { null -> ... }` 仍报 `E0345_TYPE_MISMATCH`（提示改用 `== null` / `!= null`）。作用于非空类型或裸类型形参 `T`（`T` 可能是任何类型，不能当可空）报 `E0345_TYPE_MISMATCH`；需要判空的泛型写 `T?`（[`R01 §4.1`](./01_declarations_expressions_and_control_flow.md)；`T?` 的 `==` / `<` 与 `Hash` 规则见 [`R03 §1.2`](./03_traits_and_generics.md)）。
5. **解包三分流**：`x ?? default` 与 `expr?` 的 `some` 路径对载荷按类型分流——`UniqueMove` 载荷为**消费**（须显式 `own`，消费后宿主整体置 `Moved`，出口只析构新根）；`TrivialCopy` 拷贝；`SharedValue` 自动 `retain`——与 [`R08 §3.1`](./08_ownership_and_borrowing.md) 第 5 条同一条三分流的延伸。`x ?? default` 作用于 `heap? T` 与 `handle(own)? T`（二者同构）位置时同样按普通 `UniqueMove` 消费处理（须显式 `own`，消费后宿主整体 `Moved`），不做空位特例；“取出载荷并原地置 `null`、保持宿主 `Alive`”的空位特例仅限 `is some(own ...)` 消费型模式（[`R08 §4.3`](./08_ownership_and_borrowing.md)）与 `.take()` 方法（[`R08 §5.1`](./08_ownership_and_borrowing.md)）。
6. **引用构造器上的可空挂载与直接嵌套禁令**：`?` 挂在紧邻的完整引用构造器上——`heap? T` = 可空堆指针（享受上表空位优化）；`heap T?` = 堆上装一个可空值。**非 `raw` 引用构造器的直接内层不得为 `T?`**（含分组形式 `heap (T?)` 与别名展开后的 `T?`），源码写出报 `E0304_NESTED_REF_CTOR`，泛型实参代入后出现报 `E0305_NESTED_REF_CTOR_IN_INSTANTIATION`；确需堆上装一个可空值时经具名 `struct` 字段表达。`raw` / `raw(mut)` 的直接内层放宽为 `NonView ∨ void`（允许另一引用构造器与加括号 `(U?)`，源码裸写 `raw U?` / `raw(mut) U?` / `raw? U?` / `raw(mut)? U?` 发 `W0304` 警告，规范形写 `raw (U?)`）。引用构造器外层 `?` 仅对 `heap`、`gc`、`handle(own)`、`raw`、`raw(mut)` 合法（`handle? T` 报 `E0301`，`arena? T` / `arena(mut)? T` 报 `E0331`，`gc(weak)? T` 报 `E0353`，`borrow? T` / `borrow(mut)? T` 报 `E0304` / `E0305`）。非 `raw` 引用构造器亦不得直接嵌套（如 `heap heap T` 报 `E0304`），视图装盒或 `raw` 指向视图均报 `E0203`。完整结构良构规则与组合矩阵见 §8。
7. **切片与定长数组上的可空挂载**：`[]? T` ≡ `([]T)?`、`mut []? T` ≡ `(mut []T)?`（可空切片，沿用上表空位优化，64 位 16B），`[N]? T` ≡ `([N]T)?`（可空数组，无空位、宽带标签，`[3]? i64` 为 32B）；这只是同一类型的另一种拼写，类型、兼容、所有权分类与布局均不变。裸写的 `[]T?` / `mut []T?` / `[N]T?` 的 `?` 属于元素（等价 `[](T?)`、`mut [](T?)`、`[3](i64?)`，后者 48B），元素由后缀 `?` 直接产出时报 `W0304_AMBIGUOUS_NULLABLE_ELEMENT`（详规则见 §8.1）。

---

## 7. 元组

匿名积类型 `(T0, T1, ...)`（至少两项，无分量个数上限；**单元素圆括号 `(T)` 是分组，不是一元组**，与表达式 `(e)` 一致；**空圆括号 `()` 不是类型也不是表达式，无值写 `void`**，解析期报 `E0105`），栈内联，其语言内建声明为 `library/builtin/scalars.jni` 中非公开的 `struct Tuple<...T> { pub ...p: T, }`（登记于 [`R17 §1`](./17_builtins_registry.md)，用户源码直接写内部名 `Tuple` 报 `E0339`，同名声明报 `E0317`），以 `(T0, T1, ...)` 实例化时展开为公开字段 `p0: T0, p1: T1, ...`：

- 用 `.p0` / `.p1` 访问（复用结构体字段的全部读 / 写 / `mut` / `own` / `?.` / `heap` / 视图分量只读规则；误写 `.0` / `.0.1` 报 `E0116_NUMERIC_MEMBER_ACCESS` 并提示改用 `.p0` 或数组 / 切片 `[0]`）；
- 用元组模式 `val (a, b) = pair` / `match` / `is` / `for` 解构，作为多返回值载体；
- 所有权按 `Structural(T0, T1, ...)` 递归归纳，按分量归纳满足 `Eq` / `Ord` / `Hash` / `Default` / `Clone`（无个数上限，见 [`R03 §1.2`](./03_traits_and_generics.md)）；不提供元组方法（`t.eq(u)` 报 `E0339`）；诊断显示一律为 `(A, B)`。

---

## 8. 存储 / 引用构造器良构规则与组合矩阵

### 8.1 结构良构诊断规则

文法允许构造器递归组合，以下病态组合由语义层拒绝或告警。**`W` 开头的码是结构化警告：照常打印，不计入 `jenny check` 退出码**。

| 码 | 级别 | 触发 | 修复 |
| :--- | :--- | :--- | :--- |
| `E0301_REDUNDANT_HANDLE_NULLABLE` | 错误 | `handle? T`：弱柄已内建 `null`（`R12 §1` C15），再叠加可空冗余（`handle(own)? T` 是合法的可空主柄，不触发本码） | 写 `handle T`；句柄指向可空值经具名 `struct` 字段表达（`handle T?`、`handle(own) T?` 属 §8.2 第 1 条的 `T?` 内层，报 `E0304`） |
| `E0302_NULLABLE_DYN` | 错误 | `dyn P?` / `heap dyn P?`：不定长 trait 对象不能作可空载荷 | 可空的堆上多态写 `heap? dyn P` / `gc? dyn P` |
| `E0331_REDUNDANT_ARENA_NULLABLE` | 错误 | `arena? T` / `arena(mut)? T` / `arena? []T` / `arena(mut)? []T`：Arena 指针已内建 `null`（`R11 §4`），再叠加可空冗余 | 写 `arena T` / `arena(mut) T` / `arena []T` / `arena(mut) []T` |
| `E0353_REDUNDANT_GC_WEAK_NULLABLE` | 错误 | `gc(weak)? T`：托管弱引用已内建 `null`（`entry_idx = u32::MAX`，`R13 §5`），再叠加可空冗余（源码与单目标非泛型别名展开报本码；无约束泛型外层 `T?` 代入后报 `E0305`） | 写 `gc(weak) T`（`Default = null`）；弱引用指向可空值经具名 `struct` 字段表达（`gc(weak) T?` 报 `E0304`） |
| `W0302_NONCANONICAL_SHARED` | 警告 | `shared(readonly) T`、`shared Atomic<T>` 非规范形（[`C01 §6`](../candidate/01_concurrency_and_fiber.md)） | 写 `shared T` / `shared(atomic) T` |
| `W0304_AMBIGUOUS_NULLABLE_ELEMENT` | 警告 | 切片（`[]T` / `mut []T`）/ 定长数组 / 数组构造头（含 `new stack` 的操作数）的直接元素，或原生指针（`raw T` / `raw(mut) T` / `raw? T` / `raw(mut)? T`）的直接内层目标由后缀产生式 `TypeExpr = BaseType "?"` 直接产出：`[]u8?`、`mut []u8?`、`[3]i64?`、`[3]i64? { … }`、`[]([]u8)?`、`[]? u8?`、`mut []? u8?`、`raw u8?`、`raw(mut) u8?`、`raw? u8?`、`raw(mut)? u8?`（括号包住 `T?`——`[](u8?)`、`mut [](u8?)`、`raw (u8?)`、`raw(mut) (u8?)`——或由前缀 `?`——`[]? u8`、`mut []? u8`、`heap? T`、`raw? u8`——产出的不报；别名展开与泛型代入得到的类型不是源码，不报）。含义不变，仍是元素/内层目标可空；**`@safe` 不可消**（改写法即可消，不属“编译器证不出”） | 元素/内层可空写 `[](T?)` / `mut [](T?)` / `raw (T?)` / `raw(mut) (T?)`，可空的切片或原生指针写 `[]? T` / `mut []? T` / `raw? T` / `raw(mut)? T`（数组同理 `[N](T?)` / `[N]? T`） |

- **构造器参数表**：取值与顺序错误（`heap(weak) T`、`gc(mut) T`、`shared(weak, mutex) T`、`shared(mutex, rwlock) T`）在解析阶段报针对性 `E0105`：`weak` 只用于 `gc` / `shared` 且在 `shared` 中固定尾置；
- **`shared(mode) T` 并发前提**：按模式要求 `Send(T)` 或 `Send(T) ∧ Sync(T)`（随 `v0.4` 并发与纤程生效，见 [`C01 §5.1`](../candidate/01_concurrency_and_fiber.md)）。

### 8.2 引用构造器组合矩阵与实例化期检查

1. **结构规则：非 `raw` 引用构造器不得直接嵌套**。除 `raw` / `raw(mut)` 外，引用构造器（`heap` / `gc` / `gc(weak)` / `arena` / `handle` / `borrow` / `shared`）的直接内层只能是值类型（标量、`struct`、`enum`、数组、元组、容器）、`dyn P` 或 `fn`（后两者仅限 `heap` / `gc`），不能是另一个引用构造器类型，**也不能是可空类型 `T?`**（含分组形式 `(T?)` 与别名展开后的 `T?`）：可空引用写 `heap? T`（指针本身可空），确需堆上装一个可空值则经具名 `struct` 字段表达。`raw` / `raw(mut)` 只是原生地址、不引入所有权壳，其直接内层放宽为 **`NonView ∨ void`**（支持 `raw(mut) raw? T` C 多级指针与 `raw (U?)`；视图报 `E0203`，`dyn P` / 栈 `fn` 报 `E0304`，开放泛型形参缺 `NonView` 报 `E0515`，无约束泛型别名展开违例报 `E0305`）。
   - **引用构造器的外层 `?` 仅对 `heap`、`gc`、`handle(own)`、`raw`、`raw(mut)` 合法**：`borrow? T`、`borrow(mut)? T`（含分组 `(borrow T)?`、`(borrow(mut) T)?` 与别名展开 `G?`）一律不合法，源码写出报 `E0304`，泛型实参代入后出现报 `E0305`（`borrow T` / `borrow(mut) T` 是栈帧内的借用锁，没有“空位”；确需条件持锁，由用户自定义 `TreeOnly` 枚举表达）；弱柄 `handle? T` 报 `E0301`，托管弱引用 `gc(weak)? T` 报 `E0353`（无约束泛型外层 `T?` 代入报 `E0305`），`handle T?` / `handle(own) T?` / `gc(weak) T?` 均报 `E0304`（内层 `T?`）；`shared(m)`（锁保护的可空槽位，[`C01 §6`](../candidate/01_concurrency_and_fiber.md)）另按对应卷规则处理。
   - 跨域组合一律经**具名类型的字段或容器元素**表达，由 [`R06 §4.1`](./06_memory_model_and_axioms.md) 持有矩阵与 `Send` / `GcTrace` 等谓词裁定。
2. **组合矩阵（外层 × 直接内层）**：拒绝格的默认诊断码由第 1 条推出：内层为视图 → `E0203`；内层为 `dyn P` / `fn` / 另一引用构造器 / `T?` → `E0304`（例外：`handle` / `handle(own)` / `handle(own)?` / `borrow` / `borrow(mut)` 外层下 `dyn P` / `fn` 源码阶段按视图列同报 `E0203`；泛型实例化后均为 `E0305`）。各格详列专码与条件如下：

| 外层 ↓ \ 内层 → | 值类型 | 容器 `Vec` / `String` | 视图 `str` / `[]T` / `mut []T` | `dyn P` | `fn` | 另一引用构造器 | `T?` |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| `heap` / `heap?` | ✅ | ✅（少见） | ❌ `E0203` | ✅ | ✅ | ❌ `E0304` | ❌ `E0304` |
| `gc` / `gc?` | ✅ | ✅ | ❌ `E0203` | ✅ | ✅ | ❌ `E0304` | ❌ `E0304` |
| `gc(weak)`（内建可空） | ✅ 只经 `.weak()` | ✅ | ❌ `E0203` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304`（`gc(weak)? T` 为 `E0353`，无约束泛型代入后为 `E0305`） |
| `raw` / `raw(mut)` / `raw?` / `raw(mut)?` | ✅（含 `void`；`NonView ∨ void`，泛型要求 `T: NonView` 否则 `E0515`） | ✅（`NonView`） | ❌ `E0203`（泛型别名代入 `E0305`） | ❌ `E0304`（泛型别名代入 `E0305`） | ❌ `E0304`（C 函数指针用 `extern("C") fn`，待 `C02 Part B`） | ✅（如 `raw(mut) raw? T`、`raw heap T`） | ✅（规范形写 `raw (U?)`；源码裸写 `raw U?` / `raw? U?` 告警 `W0304`；外层可空 `raw? T` / `raw(mut)? T` 走 `0x0` 空位 `1P`） |
| `arena` | ✅ 须 `ArenaStorable`，否则 `E0327` | ❌ `E0327`（动态列表用 `arena []T`；文本用 `arena str`） | 仅 `arena str`（`R11 §6`）与 `arena []T`（`T` 须 `ArenaStorable`）；`arena mut []T` 落入 `IsView` 拒绝（❌ `E0327`）；其余含视图的具体值类型按第 1 列报 ❌ `E0327` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304`（`arena T` / `arena []T` 内建可空，`arena? T` / `arena? []T` 为 `E0331`） |
| `arena(mut)` | ✅ 须 `ArenaStorable`（即 `TrivialCopy ∧ ¬IsView`，否则 `E0327`） | ❌ `E0327` | 仅 `arena(mut) []T`（`T` 须 `ArenaStorable`，`R11 §6`）；`arena(mut) str` ❌ `E0323`（`arena str` 恒只读）；`arena(mut) mut []T` 落入 `IsView` 拒绝（❌ `E0327`）；其余含视图的具体值类型按第 1 列报 ❌ `E0327` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304`（`arena(mut) T` / `arena(mut) []T` 内建可空，`arena(mut)? T` / `arena(mut)? []T` 为 `E0331`） |
| `handle`（弱柄） | ✅ | ✅ | ❌ `E0203` | ❌ `E0203` | ❌ `E0203` | ❌ `E0304` | ❌ `E0304`（`handle? T` 为 `E0301`） |
| `handle(own)` / `handle(own)?`（主柄 / 可空主柄） | ✅ | ✅ | ❌ `E0203` | ❌ `E0203` | ❌ `E0203` | ❌ `E0304` | ❌ `E0304`（泛型实例化后 `E0305`；外层可空写 `handle(own)? T`，合法，复用 `idx = u32::MAX` 空位） |
| `borrow` / `borrow(mut)` | ✅ 只经 `get()` / `get_mut()` 或围栏（围栏只产生 `borrow`） | ✅ | ❌ `E0203` | ❌ `E0203` | ❌ `E0203` | ❌ `E0304` | ❌ `E0304`（外层 `borrow? T` / `borrow(mut)? T` 同报 `E0304`，泛型实例化后 `E0305`） |
| `shared(m)`（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*） | ✅ 按模式需 `Send` / `Send ∧ Sync`（[`C01 §5.1`](../candidate/01_concurrency_and_fiber.md)） | ✅ 同左 | ❌ `E0704`（视图 `¬Send`） | ❌ `E0304`（用具名字段包一层也不满足 `Send` / `Sync`，改用 `enum` 或具体类型，[`R03 §2.1`](./03_traits_and_generics.md)） | ❌ `E0304` | ❌ `E0304` | ✅ 锁保护的可空槽位 |
| `shared(m, weak)`（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*） | ✅ 只经 `.weak()` | ✅ | ❌ `E0704` | ❌ `E0304` | ❌ `E0304` | ❌ `E0304` | ✅ |

   **附加约束**：`raw` / `raw(mut)` 通用内层要求 `NonView ∨ void`（FFI 签名中额外要求 `FfiSafe ∨ void`，细则归 [`C02 Part B`](../candidate/02_domain_boundary_and_ffi.md)）；`shared(atomic)` 内层限原子可用标量；`gc` 内层须可追踪（`R13 §7`）。
3. **源码检查、定义处 `Boxable` / `NonView` / `ArenaStorable` 约束与实例化期 `E0305` 范围**：
   - **源码检查**：源码写出的具体类型（含单目标非泛型类型别名展开后）在定义处检查，违者报 `E0304_NESTED_REF_CTOR`（内层为具体视图报 `E0203`，其中 `handle` / `handle(own)` / `handle(own)?` / `borrow` / `borrow(mut)` 内层为 `dyn P` / `fn` 同报 `E0203`，`raw` / `raw(mut)` 内层为视图报 `E0203`、为 `dyn P` / `fn` 报 `E0304`；`arena` 族外层下具体非 `ArenaStorable` 类型——含视图字段的结构体 / 元组及 `arena []T` / `arena(mut) []T` 非 `ArenaStorable` 元素——统一报 `E0327`，见 `R11 §6`；`arena(mut) str` 报 `E0323`）；**类型别名展开后，`E0301`、`E0304`、`E0331`、`E0353` 同样检查**（如 `type G = handle(own) T` 之后写 `G?` 与 `handle(own) T?` 等价、报 `E0304`；`type W = gc(weak) T` 之后写 `W?` 报 `E0353`；`type B = borrow T` 之后写 `B?` 报 `E0304`）；
   - **泛型定义处 `Boxable` / `NonView` / `ArenaStorable` 检查（`E0515`）**：当泛型形参、用户 trait 的 `Self` 或关联类型投影 `A.Out` 直接出现在非 `raw` 引用构造器（`heap` / `handle(own)` / `handle` / `borrow` / `borrow(mut)` / `arena` / `gc`；`shared` 另按 `v0.4` 规则单列）内层（含无显式标注的 `new heap own x` / `new handle own x` / `new arena(a) ...`）时，定义处要求内层类型满足内建自动标记 **`Boxable`**（`¬IsView ∧ ¬IsRefCtor ∧ ¬IsNullable`）；直接出现在 `raw T` / `raw(mut) T` 内层时，定义处要求内层类型满足 **`NonView`**（缺约束报 `E0515`）；对 `arena T` / `arena(mut) T` 同时要求 **`ArenaStorable`**（同一位置双缺时合并报一条 `E0515`），对 `arena []T` / `arena(mut) []T` 豁免 `Boxable`、仅要求元素 `T` 满足 **`ArenaStorable`**；缺失即在定义处报 `E0515_TRAIT_BOUND_UNSATISFIED`；调用点 / 实例化点按签名校验实参（不满足报 `E0515`），单态化、字典传递、擦除三种编译模式及跨模块纯 `.jni` 蓝图边界统一闭合；
   - **泛型类型别名与外层 `?` 的实例化期检查（`E0305`）**：泛型值类型别名体在定义处豁免 `NonView` / `Boxable` / `ArenaStorable` 检查，在每个展开使用点按替换后类型全检——无约束泛型别名展开触发构造器组合矩阵违例（如 `type Opt<T> = T?` 配 `Opt<borrow S>`、`type HB<T> = heap T` 配 `HB<heap U>` / `HB<S?>` / `HB<str>`、`type AP<T> = arena T` 配 `AP<str>` / `AP<heap U>` / `AP<i64?>`、`type CP<T> = raw T` 配 `CP<str>` / `CP<dyn P>` / `CP<fn() -> void>`）以及泛型外层 `T?` 代入禁止外层可空的类型（如 `borrow S`）时，在实例化点报 `E0305_NESTED_REF_CTOR_IN_INSTANTIATION`；展开为具体非 `ArenaStorable` 类型（如 `AP<String>`、`AS<String>`、`AS<str>`）报 `E0327`，展开为无约束泛型形参（如 `AP<U>`）报 `E0515`。
4. **`new` 语义按定义处类型**：泛型形参 `T: Boxable` 不解壳、不判重复装盒，`fn boxed<T: Boxable>(own x: T) -> heap T { return new heap own x }` 结果恒为 `heap T`；以 `heap U` / `U?` / `str` 实例化时在调用点因不满足 `Boxable` 报 `E0515`。
5. **显式标记闭合**：引用构造器内层与容器元素的约束统一由签名中的显式内建自动标记 `Boxable` / `NonView`（及用户 trait 的 `: NonView` / `: Boxable` 超 trait 声明）表达，跨模块纯 `.jni` 蓝图天然自足。`handle gc T`、`heap gc T` 等在源码、别名、泛型任一途径均不可产生；经字段组合的等价拓扑（如 `handle NodeRef`、含 `gc` 字段的 `heap Wrapper`）由 `R12` 与 `R13` 承接。

---

## 9. 语言内建底座映射

语言内建类型、构造器、标记契约与内建错误统一归属第 0 层 `builtin`（内部属主 `ownerPkg = "<builtin>"`，全局预置免 `import`，权威蓝图位于 `library/builtin/*.jni`，汇总真值源为 [`R17`](./17_builtins_registry.md)）：

| 语法 / 内建类型 | 内建类别（[`R17`](./17_builtins_registry.md)） | 所有权与约束说明 |
| :--- | :--- | :--- |
| `T?` / `null` / `??` | `type_ctor`（`scalars.jni`） | `Structural(T)`，空位优化；提供 `.take(mut self) -> T?` |
| `T ! E` / `?` / `catch` | `type_ctor`（`marker.jni`） | `Structural(T, E)`，双寄存器 ABI（[`R04 §1`](./04_errors_and_effects.md)–[`§4`](./04_errors_and_effects.md)） |
| `(A, B, ...)` | `type_ctor`（`scalars.jni`） | `Structural(A, B, ...)` 栈内联积类型 |
| `a..b`（`Range<T>`）/ `a..=b`（`RangeInclusive<T>`） | `builtin_struct`（`scalars.jni`） | 布局 `{ start: T, end: T }`，所有权分类为 `Structural(T)`（按 `T` 递归推导 `TrivialCopy` / `SharedValue` / `UniqueMove` / `NeedsDrop`）；构造与方法（`is_empty` / `contains`）要求端点满足 `T: Ord`，不满足报 `E0515_TRAIT_BOUND_UNSATISFIED` |
| `NonView` / `Boxable` / `ArenaStorable` / `TrivialCopy` / `SharedValue` / `UniqueMove` / `Send` / `Sync` / `FfiSafe` | `marker_trait`（`marker.jni`） | 编译器自动结构归纳，禁止用户手写 `impl`（违者报 `E0513_ORPHAN_IMPL`），禁止作 `dyn`（报 `E0343`）；`Boxable` / `ArenaStorable` / `TrivialCopy` / `SharedValue` / `Send` / `Sync` / `FfiSafe` 均经超特征蕴含 `NonView`（`FfiSafe: TrivialCopy`） |
| `Phantom<T: NonView>` | `builtin_struct`（`marker.jni`） | 零尺寸静态类型标记（`sizeof == 0`、`alignof == 1`）；全谓词透明穿透 `T`（`IsView = false`、`FfiSafe = false`），向宿主传导 `TreeOnly` / `DomainBound` / `MayContainStrongGc` / `NeedsDrop` / `ArenaStorable` / `Send` / `Sync` / `DropEff`；实现 `Eq`、`Hash` 与条件 `Clone`（`T: Clone`），不实现 `Default`；禁止用户固有 `impl`（`E0513`） |
| `Eq` / `Ord` / `Hash` / `Default` / `Clone` / `Ordering` | `builtin_trait` / `builtin_enum`（`marker.jni`） | 基础相等、全序、哈希、默认值与显式克隆契约（[`R03 §1.2`](./03_traits_and_generics.md)） |
| `AnyError` / `BoundsError` / `CastError` / `StrError` | `error_root` / `builtin_error` | `AnyError` 为 `UniqueMove ∧ NeedsDrop`；内建具名错误为 `TrivialCopy`，64 位错误码高 32 位键为 `"builtin.<ErrorName>"`（[`R04 §1.1`](./04_errors_and_effects.md)） |
