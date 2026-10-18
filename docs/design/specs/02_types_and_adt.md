# Jenny 语言规范 —— 模块二：基础类型系统与代数数据类型 (Primitive Types & Algebraic Data Types)

> **状态**：已定稿 (v1.0-spec)  
> **核心原则**：内存布局透明、零隐式数值转换、不可变 SSO 字符串底座、以 `struct`（积类型）+ `enum`（和类型）+ `match`/`is`（穷尽与条件模式匹配）构建正交的数据表示层。

---

## 1. 基础标量与复合值类型 (Primitives & Value Compounds)

### 1.1 标量类型表与“无损拓宽自动放行”规则
为了兼顾数值安全与代码清爽度（消除满屏无意义的 `.as<i64>()` 视觉噪音），Jenny 对数值转换实行精准分级：
* **100% 零精度损失的同符号拓宽转换（Lossless Widening）自动完成**：如 `u8 -> u16 -> u32 -> u64`、`i8 -> i16 -> i32 -> i64`、`f32 -> f64`，无需手写转换。
* **有损窄化、浮点转整数、或跨有符号/无符号转换强制显式 `.as<T>()`**：任何可能截断、丢失精度或改变符号位解释的转换，必须显式调用 `.as<T>()`（或带边界检查的 `.try_as<T>()?`）。

| 类别 | 类型关键字 | 物理大小与语义说明 |
| :--- | :--- | :--- |
| **有符号整数** | `i8`, `i16`, `i32`, `i64`, `i128` | 二进制补码有符号整数（Debug 模式默认开启溢出 Trap，Release 模式可通过 `wrapping_add` 等显式控制） |
| **无符号整数** | `u8`, `u16`, `u32`, `u64`, `u128` | 无符号整数；字节数据统一使用 `u8`（废除独立的 `byte` 别名以保持唯一标准写法） |
| **平台字长整数** | `isize`, `usize` | 与目标架构指针等宽（64 位 Native 为 64-bit，Wasm32 为 32-bit），专用于数组索引与内存偏移量 |
| **浮点数** | `f16`, `f32`, `f64` | 遵循 IEEE-754 标准 |
| **布尔与字符** | `bool`, `char` | `bool` 占 1 字节（仅 `true`/`false`）；`char` 占 4 字节，表示单个 Unicode 标量值（Unicode Scalar Value） |
| **单元与永不返回** | `void` (或 `()`), `never` | `void` 表示无返回值；`never`（底类型 $\bot$）用于必然触发 `panic`、无限循环或 `raise` 的分支推导 |

### 1.2 元组与四级连续序列类型（`[N]T`、`[]T`、`Array<T>`、`Vec<T>`）的正交区分
为了消除 C/C++/Go/Rust 中定长数组、切片与动态扩容容器概念混淆的痛点，Jenny 严格区分元组及以下四级连续序列形态：

1. **元组 `(T1, T2, ...)` 与 `std::core::tuple` 白盒底座**：
   * 匿名积类型，按值内联在栈或父结构体中，支持 `.0`、`.1` 下标访问、`val (a, b) = pair` 解构绑定与多返回值。
   * **语法糖与标准库白盒同构**：二元组 `(A, B)`、三元组 `(A, B, C)` 及多元组 `(T1, T2, ...)` 在前端解糖为 `std::core::tuple` 中的 `Pair<A, B>`、`Triple<A, B, C>` 及 `@spin` 编译期变参生成的 `Tuple<...Ts>`，天然具备按位比较（`Eq`）、字典序比较（`Ord` / `lex_cmp`）与复合键哈希（`Hash` / `hash_combine`）契约，可直接作为 `HashMap` 复合键或排序键使用。
2. **编译期定长内联值数组 `[N]T`**（如 `[4]f32`、`[256]u8`）：
   * 编译期已知长度 `N`（`usize` 常量），**100% 内联存储在栈上或结构体内部**（`sizeof([N]T) == N * sizeof(T)`），零堆分配、零额外头信息；支持字面量 `[1, 2, 3, 4]` 与重复初始化 `[0; 256]`。
   * 与 C 语言数组 `T[N]` 的物理内存布局 1:1 完全一致，可直接嵌入 `@repr(C) struct` 零拷贝传给 C 函数，并可零成本借用降级为 `[]T` / `mut []T` 切片视图。
3. **借用切片视图 `[]T` / `mut []T`**（`std::slice`）：
   * 栈绑定胖指针 `{ ptr: *T, len: usize }`（16 字节），是对任意连续内存（来自栈上 `[N]T`、`Array<T>`、`Vec<T>`、`Arena` 或 C 缓冲区）的局部非拥有视图，受词法作用域二阶借用规则保护，零堆分配开销。
4. **运行期定长堆数组 `Array<T>`**（16 字节 `{ ptr: *T, len: usize }`）：
   * 用于创建**运行期确定长度 `n`、创建后长度固定不再改变**的密集数据块（如矩阵、图像像素缓冲区、音频帧或网络包载荷）。比 `Vec<T>` 省去 8 字节 `cap` 字段与扩容分支开销，支持 `*Array<T>`（Native 唯一所有权）、`*in(arena) Array<T>`（Arena 区域分配）与 `^Array<T>`（Immix GC 托管）。
5. **动态可扩容数组 `Vec<T>`**（`std::collections::Vec`，24 字节 `{ buf: RawBuf, len: i64, cap: i64 }`）：
   * 标准库一等动态顺序容器，支持 `push` / `pop` / 几何级数（$2\times$）动态扩容，并由 `.jni` 形式化契约强制保障 `0 <= self.len && self.len <= self.cap`。

---

## 2. 字符串体系：`String`（SSO 不可变值）与 `str`（借用切片）

在双轨内存架构下，为了避免业务代码中传递字符串时发生烦人的所有权转移（Move 掏空原变量），同时兼顾硬实时环境的性能，Jenny 采用 **“不可变 SSO `String` + 借用视图 `str` + 可变 `StringBuilder`”** 三位一体架构：

### 2.1 `str`（UTF-8 字符串切片视图）
* 物理布局：`{ ptr: *const u8, len: usize }`（16 字节，保证有效 UTF-8 编码）。
* 所有的字符串字面量（如 `"hello"`）静态驻留于只读数据段（`.rodata`），其类型既是 `str`，也可零分配直接构造为 `String`。
* 函数参数若仅需读取文本，**规范标准写法一律使用 `str`**（`String` 可零成本自动隐式降级为 `str`）。

### 2.2 `String`（24 字节 SSO 不可变拥有型字符串）
* **不可变值语义（`TrivialCopy` 级体验）**：`String` 一旦创建内容不可原地修改。赋值给新变量或传参时**绝不触发 Move 失效**，原变量依然可用。
* **24 字节三态内联布局（Small String Optimization, SSO）**：
  1. **小字符串（长度 $\le 23$ 字节）**：直接将 UTF-8 字节与 1 字节长度标记内联存储在 24 字节栈空间内，**零堆分配、零指针跳转、直接按位拷贝**！
  2. **静态字面量（Static Literal）**：存储指向 `.rodata` 的指针与长度，零堆分配、零析构开销。
  3. **长字符串（长度 $> 23$ 字节）**：指向带原子引用计数（或托管堆）的不可变 UTF-8 共享字节块；复制 `String` 仅增加轻量级共享计数或拷贝句柄，零内存复制。
* **高频构建与修改**：当需要循环拼接或原地修改字节时，使用标准库的 `StringBuf` / `FmtBuffer`（位于 `std::str::{string_buf, fmt}`），构建完毕后调用 `.to_sso_string()` 零拷贝或内联转为 24 字节 `String`。

### 2.3 AI 原生零解析、编译期变参展开字符串格式化 (`str::format` & `std::str::fmt`)

在传统编程语言（C 的 `printf("%d %s")`、Go 的 `fmt.Sprintf("%v")`、Rust 的 `format!("{:08x}, {:?}", a, b)`）中，字符串格式化为了迁就人类手写时的视觉紧凑度，普遍将**无类型的格式化微语言（Mini-DSL）塞进字符串字面量内部**。这种妥协带来了三大系统级恶果：
1. **运行时解析与装箱开销**：C/Go 必须在运行时逐字符扫描 `%` 状态机并配合 `va_list` / `interface{}` 装箱；
2. **代码体积爆炸与编译缓慢**：Rust 的 `core::fmt` 依赖过程宏生成复杂的 `Arguments` 与函数指针虚表（vtable），是二进制体积膨胀与编译减速的头号元凶；
3. **LLM 生成幻觉高发**：大模型在生成含 `{` / `}` 的 JSON 或代码模板时，极易因忘记转义 `{{` / `}}` 或混淆格式占位符语法而触发编译错误。

**Jenny 的第一性原理重构（`@spin` 变参模板纯函数 + 元组强类型格式控制 + `Arena` 零堆分配暂存）**：

1. **顶层编译期变参纯函数 `str::format(...args) -> String` 与 `str::format_with(culture: Culture, ...args) -> String`**：
   * 调用方无需手工创建、追加和释放 `FmtBuffer`，直接以一行纯函数表达式完成多类型拼接与格式化：
     ```jenny
     // 普通参数直接按静态类型拼接；元组参数 `(arg, format, ...fmt_args)` 携带强类型格式控制
     val s = str::format("id=", -42, ",hex=0x", (48879, FmtSpec.HexLower, 4), ",ok=", true)
     // 结果: "id=-42,hex=0xbeef,ok=true"

     // 显式传入 Culture（绝不依赖 C 全局可变 setlocale 锁）
     val price = str::format_with(Culture.DeDE, "total=", (1234567, FmtSpec.GroupedInt), " EUR")
     // 结果: "total=1.234.567 EUR"
     ```
   * **编译期展开与 `Arena` 零动态内存分配**：编译器通过 `@spin` 变参模板元编程在编译期静态遍历 `...args` 的每个实参类型，自动在函数栈帧内的临时 `Arena`（Scratch Arena）上分配 `FmtBuffer` 完成直写，随后冻结为 24 字节 SSO `String`（$\le 22$ 字节 100% 栈内联，`> 22` 字节晋升至 Immix 块）并立即自动重置/销毁临时 `Arena`，全程 **零 `malloc`/`free` 堆分配、零格式串扫描、零虚表分派**。

2. **元组化强类型格式描述符 `(arg, format)` 与 `(arg, format, ...fmt_args)`**：
   * 彻底废除嵌在字符串里的 `"%04x"` 或 `"{:#06x}"` 隐式微语言，改用编译期强类型检查的元组：
     * **二元组 `(arg, FmtSpec)`**：如 `(1234567, FmtSpec.GroupedInt)`（按当前 `Culture` 添加千分位分隔符）；
     * **多元组 `(arg, FmtSpec, ...fmt_args)`**：第 1 项为被格式化值，第 2 项为 `FmtSpec` 格式枚举值，后续项为静态类型化的格式参数：
       * `(val, FmtSpec.HexLower, digits)` / `(val, FmtSpec.HexUpper, digits)`：小写/大写十六进制（`1 <= digits <= 8`）；
       * `(val, FmtSpec.PadZero, width)`：前导零填充十进制整数（`1 <= width <= 20`）；
       * `(val, FmtSpec.Bin, bits)`：固定位宽二进制输出（`1 <= bits <= 32`）；
       * *(预留扩展枚举变体)*：`FmtSpec.Fixed(precision)`（定点小数）、`FmtSpec.Scientific(precision)`（科学计数法）、`FmtSpec.AlignLeft(width, pad_char)`、`FmtSpec.Currency`、`FmtSpec.IsoDate` 等复杂区域与排版规则在后续迭代中按相同元组协议渐进扩展。

3. **显式区域文化控制 (`Culture` Enum) 与底层流式 `FmtBuffer`**：
   * `Culture` 一等枚举（`Culture.Invariant`、`Culture.EnUS`、`Culture.DeDE`、`Culture.ZhCN` 等）作为纯参数显式传递，保证确定性可重现格式化；
   * 底层 `FmtBuffer` 对象继续保留，并原生支持 **`FmtBuffer.in_arena(mut arena: Arena, cap: i64)`**（在调用方指定的 `Arena` 区域上分配缓冲区，随 `Arena` 一并释放，无需单独 `drop_fmt`），供跨循环流式构建场景使用。

---

## 3. 积类型：`struct`（结构体、默认字段与三态接收者）

### 3.1 声明与字段默认值
Jenny 废除繁琐的构造函数（`constructor`）重载机制，支持在字段声明处直接指定默认值，配合结构体字面量完成清晰的无歧义初始化：

```rust
@repr(C) // 可选：强制按 C ABI 规则对齐与排列字段；默认允许编译器自动重排字段以消除内存对齐空洞
pub struct HttpClientConfig {
    pub host: String = "localhost",
    pub port: u16 = 443,
    pub timeout_ms: u32 = 5000,
    pub api_key: String, // 无默认值：构造时强制必填
}

// 构造实例：未指定默认值的字段必填，其余字段自动填充默认值
val cfg = HttpClientConfig {
    api_key: "sk-jenny-01",
    port: 8080, // 覆盖默认端口
}
```

### 3.2 方法绑定与三态接收者自动适配 (`impl Type`)
配合模块一 v2.0 的参数传递模式，在 `impl Type` 块中定义方法时**彻底废除 `&self` 与 `&mut self` 符号**，直接使用三态意图接收者：

| 接收者语法 | 传递意图 | 调用方适配规则（全轨道自动解引用适配） |
| :--- | :--- | :--- |
| **`self`** *(默认)* | **只读借用模式** | **全轨道通用**：无论调用方持有的是栈值 `v`、原生指针 `*v` 还是托管句柄 `^v`，均可直接调用 `v.method()`，不夺走所有权 |
| **`mut self`** | **原地修改模式** | **全轨道通用**：调用方持有可变栈值 `var v`、可变 `*v` 或 `^v` 时可调用，原地修改字段状态 |
| **`own self`** | **所有权移交/销毁模式** | 消费并接管对象所有权（用于 `drop(own self)`、`into_xxx(own self)` 转换器或 `@scoped` 资源的显式关闭） |

---

## 4. 和类型：`enum`（代数数据类型、空位优化与 `error` 职责解耦）

### 4.1 统一和类型定义与 `enum` / `error` 严格解耦
Jenny 的 `enum` 既是传统的 C 风格枚举，也是完整的代数和类型（Tagged Union），每个变体（Variant）可携带无负载、元组负载或具名结构体负载：

```jenny
pub enum NetEvent {
    Connected,                                      // 单元变体
    Ping(u64),                                      // 元组负载变体
    Message { sender: String, payload: *Buffer },   // 具名结构体负载变体（内部可含 *T 或 ^T）
}
```

> **核心语义边界：`pub enum`（纯数据状态）vs `pub error`（具名错误域）**
> * **`pub enum`** 专用于表达业务状态、AST 节点与代数数据变体，编译器使用紧凑连续序号（`0, 1, 2...`）作为局部判别式以支持极速跳转表（Jump Table）；
> * **`pub error`**（详见[模块五 §2.3](./05_errors_and_effects.md)）专用于声明具名错误类型（如 `pub error ParseError { EmptyInput, Overflow }`）。编译器为 `pub error` 自动生成全局防冲突的 **64 位复合错误码 `[TypeHash32 | VariantHash32]`**、自动合成 `std::core::error::Error` Trait 并绑定 16 槽位线程局部调用栈轨迹（`ErrorTrace`）。**严禁将普通 `enum` 用于 `T ! E` 错误签名或 `raise` 语句！**

### 4.2 递归数据类型与三层可空架构 (`T?` + `std::core::option::Option<T>` + 空位优化)
1. **直观的递归定义**：得益于显式的 `*T` 与 `^T`，定义 AST 或树结构时无需像 Rust 那样套一层 `Box<T>`，直接用 `*Expr`（原生堆树，可配合 `*in(arena)`）或 `^Expr`（GC 托管树）：
   ```jenny
   pub enum Expr {
       Number(f64),
       Add { left: ^Expr, right: ^Expr },
   }
   ```
2. **三层可空架构（语法糖优先 + 白盒契约底座 + 后端空位优化）**：
   * **第 1 层（一等语法糖）**：日常代码一律书写 `T?`、字面量 `null`、空值合并 `x ?? default` 与模式窄化 `if x is Some(v)`，拒绝冗长的 `std::optional<T>` 模板噪音；
   * **第 2 层（`std::core::option` 白盒契约底座）**：拒绝编译器黑盒魔法！`T?` 在前端确定性解糖为 `std::core::option::Option<T>`（其 `.jni` 蓝图完整定义了 `is_some`、`is_none`、`unwrap_or`、`map`、`and_then`、`ok_or` 等霍尔契约方法，对 LLM 100% 白盒可见）；
   * **第 3 层（后端 Niche Optimization 空位填充）**：
     * 当 `T` 为非空指针/句柄（`*U`、`^U`、函数指针）时，编译器利用全零地址 `0x0` 表示 `None`（`null`），保证 **`(*U)?` 与 `*U` 物理大小严格相等（64 位下均为 8 字节，零额外 Tag 开销）**；
     * 当 `T` 为 `bool` 或有限枚举时，利用非法位模式（如 `0x02`）表示 `None`（大小仍为 1 字节）；
     * 当 `T` 为普通满位宽值类型（如 `i64`）时，降级为 `{ tag: u8, val: T }` 带标签联合体。

---

## 5. 模式匹配系统：`match`、`is` 与 `guard`

为了同时满足函数式模式解构的表达力与过程式控制流的扁平可读性，Jenny 规定了三种正交且无歧义的模式匹配语法（**彻底废除语义晦涩的 `if let` 与 `let ... else`**）：

### 5.1 全分支穷尽匹配：`match` 表达式
* **强制穷尽性（Exhaustiveness）**：编译器静态验证 `match` 必须覆盖所有可能的变体或数值区间，遗漏分支将直接报错（AI 诊断器自动生成缺失分支骨架）。
* **支持嵌套解构、守卫条件（`if`）与区间匹配**：

```jenny
pub fn describe_event(ev: NetEvent) -> String {
    return match ev {
        NetEvent.Connected => "已连接",
        NetEvent.Ping(ms) if ms > 1000 => "高延迟心跳: " + ms.to_string(),
        NetEvent.Ping(ms) => "正常心跳: " + ms.to_string(),
        NetEvent.Message { sender, payload } => "来自 " + sender + " 的消息",
    }
}
```

### 5.2 条件测试与绑定运算符：`is`
当仅需在 `if` 或 `while` 中判断单个分支并提取内部变量时，使用符合自然语言直觉的 **`is` 运算符**。
* **核心优势**：`x is Pattern` 本身是一个返回 `bool` 的表达式，**可以直接与 `&&` 逻辑与运算符串联组合**，提取出的绑定变量在右侧 `&&` 条件及后续 `{ ... }` 块中直接生效！

```jenny
// 自然流畅：模式解构与布尔条件无缝串联（无需像 Rust 那样受困于 if let 链）
if ev is NetEvent.Message { sender, payload } && payload.len > 0 {
    process_payload(sender, payload)
}

// 同样适用于可空类型 T? 的解包
if user.email is Some(addr) && addr.ends_with("@jenny.dev") {
    send_welcome(addr)
}
```

### 5.3 线性提前返回守卫：`guard ... else`
为了保持函数主干逻辑处于最外层缩进（黄金路径不缩进），提供 Swift 风格的 **`guard` 语句**：
* `else` 块内**必须以改变控制流的语句结尾**（`return`、`raise`、`break`、`continue` 或返回 `never` 的函数），编译器强制校验。
* 解构绑定的变量在 `guard` 语句之后的**整个当前外层作用域内直接可用**。

```jenny
pub fn handle_packet(ev: NetEvent) -> usize ! NetError {
    // 若不匹配 Message，立即在 else 中提前中断；若匹配，sender 与 payload 直接在下方主干作用域生效！
    guard ev is NetEvent.Message { sender, payload } else {
        raise NetError.UnexpectedEvent
    }

    guard payload.len >= 4 else {
        return 0
    }

    return payload.len
}
```

---

## 6. 语言语法糖白盒底座与跨语言动态桥接 (`std::core` & `Any`)

### 6.1 `std::core` 七大语言原语白盒蓝图映射表
Jenny 坚持 **“编译器前端语法糖 + `std::core` 白盒 `.jni` 契约 + 后端寄存器级布局优化”** 的统一架构，绝不将基础类型原语藏入不可见的编译器黑盒：

| 语言语法糖 / 原语 | `std::core` 白盒模块 | 核心类型与契约能力 |
| :--- | :--- | :--- |
| `T?`, `null`, `??` | `std::core::option` | `Option<T>`（`Some(T)` / `None`），空位优化（Niche Optimization） |
| `T ! E`, `?`, `!` | `std::core::result` | `Result<T, E>`（`Ok(T)` / `Err(E)`），双寄存器返回 ABI |
| `pub error`, `T!` | `std::core::error` | `Error` Trait、64 位 `[TypeHash32 \| VariantHash32]`、16 字节 `AnyError`、16 槽位 `ErrorTrace` 调用栈环 |
| `(A, B)`, `(A, B, C)` | `std::core::tuple` | `Pair<A, B>`、`Triple<A, B, C>`、`@spin` 变参 `Tuple<...Ts>`、字典序比较 `lex_cmp` 与复合哈希 `hash_combine` |
| `a..b`, `a..=b` | `std::core::range` | `Range`（半开/闭区间转换、`len`、`contains`、`clamp`、`overlap`） |
| `==`, `<`, `<=`, `>` | `std::core::cmp` | `Ordering`（`Less`/`Equal`/`Greater`）、`Eq`/`Ord`/`Hash`/`Clone`/`Drop` Trait、`min`/`max`/`clamp` |
| 动态语言/异构值交互 | `std::core::any` | 16 字节免装箱强校验动态值容器 `Any`（含 `AnyKind.Extern` 外部宿主句柄） |

### 6.2 受控动态类型 `std::core::any::Any`（零装箱 16 字节值 + 外部动态句柄桥接）
在与 Python（`PyObject*`）、JavaScript / TypeScript（Wasm `externref` / `napi_value`）、Lua 或无 Schema 的 JSON / MessagePack / LLM Tool-Calling 参数交互时，静态结构体无法预先穷尽动态树结构。但若像 TypeScript `any` 那样允许静默跳过类型检查，又会彻底摧毁静态类型安全。

为此，Jenny 在 `std::core::any` 中提供**受控、零隐式污染、免堆装箱的 16 字节 `Any` 值类型**（注意：`Any` 是标准库显式类型而非泛滥关键字）：

1. **16 字节栈内联物理布局（标量 100% 零堆分配）**：
   * `{ kind: AnyKind (u32), aux: u32, payload: u64 }`（共 16 字节，2 个 64 位寄存器直接传值）：
     * `AnyKind.Null (0)`：空值；
     * `AnyKind.Bool (1)` / `AnyKind.Int (2)` / `AnyKind.Float (3)`：`bool`、`i64`、`f64` 直接内联存储在 `payload` 64 位槽中，**绝不像 Java/Python 那样为整数分配堆对象（Zero Boxing）**；
     * `AnyKind.Str (4)` / `AnyKind.List (5)` / `AnyKind.Map (6)`：引用 SSO 字符串、托管动态列表或键值字典；
     * `AnyKind.Extern (7)`：携带 `runtime_id: u32`（标识宿主引擎：如 `1 = CPython`、`2 = WasmExternRef`、`3 = QuickJS/V8`）与 64 位不透明宿主句柄 `handle: u64`。
2. **三大安全铁律（防止动态类型污染静态核心）**：
   * **禁止隐式赋予静态类型**：`val x: i64 = dyn_val` 直接触发编译期类型错误，彻底杜绝 TypeScript `any` 的传染性失控；
   * **强制显式模式窄化或契约解包**：必须通过 `if dyn_val is Any.Int(n)`、`match dyn_val` 或带前置契约的 `dyn_val.as_i64()?`（失败返回 `TypeError.KindMismatch`，自动记录 `ErrorTrace` 调用栈）才能进入静态代码域；
   * **零拷贝跨语言宿主桥接**：Python C-API 返回的 `PyObject*` 或 Wasm 传入的 `externref` 可直接封装为 `Any.from_extern(runtime_id, handle)` 在管道中流转，仅在提取具體字段时按需窄化。

