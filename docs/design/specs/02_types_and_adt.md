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

### 1.3 三级序列下标访问与编译期形式化边界证明器 (`Jenny-BoundsProver` & `E0711`)

为了彻底终结系统编程语言中**“每次下标访问都插分支影响吞吐”**与**“手写 `unsafe get_unchecked` 漏检边界酿成内存越界 CVE”**的两难困境，Jenny 为所有连续序列（`[N]T`、`[]T`、`Array<T>`、`Vec<T>`）确立了 **“默认安全 + 编译期 `QF_LIA` 形式化完备性证明器”** 架构：

#### 1. 三级序列下标访问模型

| 层级与语法 | 函数签名与副作用 | 编译期与运行期行为语义 |
| :--- | :--- | :--- |
| **1. 显式受检访问**<br>`seq.get(i)` / `seq.get_opt(i)` | `-> T ! BoundsError` 或 `-> T?`<br>*(无 `Unsafe` 副作用)* | 100% 边界安全，越界通过值返回错误链或 `null` 显式处理，适合外部不可信索引输入。 |
| **2. 默认安全下标**<br>`seq[i]` / `seq[i] = val` | `-> T` / `-> void`<br>*(无 `Unsafe` 副作用)* | **语义上 100% 受边界保护**；但**若编译期边界证明器（`Jenny-BoundsProver`）证明当前支配路径满足 $0 \le i < \text{seq.len}$，编译器自动消去运行期比较分支（Zero-Cost Bounds Check Elision，直接生成单条寻址指令 `*(seq.ptr + i)`）**；仅当无法静态得证时保留单条无符号比较指令 `cmp i, len; jae trap`。 |
| **3. 底层免检原语**<br>`seq.get_unchecked(i)`<br>`seq.set_unchecked(i, val)` | `-> T effects [Unsafe]`<br>`requires 0 <= i && i < self.len` | 底层零分支寻址原语，携带 `effects [Unsafe]` 与霍尔前置契约。调用方若在外层完成一次性批量边界检查并用 **`mask [Unsafe]`** 阻断 `Unsafe` 传染，**必须通过编译期 `QF_LIA` 完备性证明，否则触发 `E0711_UNPROVEN_BOUNDS_CONTAINMENT` 编译错误！** |

#### 2. 为什么 Jenny 能在编译期 $< 1\text{ms}$ 内自动证明边界完备性？

通用程序验证在图灵完备域上是不可判定的，但**数组下标与长度的边界完备性证明**天然落在 **无量词线性整数算术与位向量域（Quantifier-Free Linear Integer Arithmetic, `QF_LIA` / `QF_BV`，即 Presburger 算术可判定子集）** 内，无需人工手写 Coq/Lean 引理即可 100% 机械判定。

同时，Jenny 的三项语言设计直接消除了 C/C++/Rust 编译器无法跨语句/跨函数消除边界检查的障碍：
1. **`guard ... else` 的线性支配保证（SSA Path Dominance）**：`guard cond else { raise/return }` 的 `else` 分支必为 `never`（发散），因此 `guard` 之后的所有基本块在 SSA 控制流图上 **100% 支配性继承 `cond` 为真这一路径公理（Path Fact）**；
2. **`.jni` 契约的跨函数模块化公理注入（Modular Verification）**：无需内联被调函数体，证明器直接将被调函数 `.jni` 中的 `requires` / `ensures` 以及结构体的 `invariant`（如 `0 <= self.len && self.len <= self.cap`）作为公理注入当前证明上下文；
3. **默认只读借用与 `mut` 独占无别名（Zero Aliasing）**：参数 `buf: []u8` 保证在当前作用域内 `buf.len` 绝不会被任何别名指针或外部调用篡改。

#### 3. 两级编译期形式化边界证明引擎 (`Jenny-BoundsProver`)

* **Tier 1：八角形域路径敏感抽象解释（Octagon Abstract Domain，$\pm x \pm y \le c$，耗时 $< 0.1\text{ms}$，覆盖 $\sim 85\%$ 场景）**
  * 在 SSA 控制流图上实时维护每个整型变量的上下界 $[l, u]$ 及任意两变量的差分约束矩阵 $x - y \le c$。
  * 对标准循环 `for i in 0 .. buf.len` 自动注入 $0 \le i \le \text{buf.len} - 1$；对 `guard buf.len >= 16 else { ... }` 自动证明内部 `buf[0]` .. `buf[15]` 恒安全并消除全部 16 次运行期分支检查。
* **Tier 2：内嵌 `QF_LIA` 验证条件生成与反例求解器（SMT-Backed VCG，耗时 $0.5 \sim 2\text{ms}$，覆盖多变量协议解析与分块计算）**
  * 对每个包含下标访问或 `mask [Unsafe]` 的作用域，编译器收集支配路径上的前提集合 $\Gamma = \text{Requires} \land \text{Invariants} \land \text{DominantGuards}$，构造内部所有下标访问 $k \in \{1..m\}$ 的完备性证明义务：
    $$\text{VC}: \quad \Gamma \;\implies\; \bigwedge_{k=1}^{m} \Big(0 \le \text{idx}_k < \text{len}_k \;\land\; \neg\text{Overflow}(\text{idx}_k)\Big)$$
  * 编译器对否定式 $\Gamma \land \neg\Phi$ 求解反例（Counterexample Search）：
    * **求解结果为 `UNSAT`（无反例 = 证明完备 ✅）**：
      1. 普通安全下标 `buf[offset + k]` 自动抹除运行期边界检查（零 `Unsafe` 达到裸指针性能）；
      2. 若使用了 `get_unchecked` + `mask [Unsafe]`，静态准入通过并在 `spindle audit` 中标记为 **`PROVEN_SAFE_BY_VCG`**。
    * **求解结果为 `SAT`（发现越界或溢出反例 ❌）**：
      若在 `mask [Unsafe]` 作用域内调用了 `get_unchecked` / `set_unchecked`，编译器立即拒绝编译，报 **`E0711_UNPROVEN_BOUNDS_CONTAINMENT`**，并**直接输出触发越界的具体数值反例与防溢出修复补丁**！

#### 4. 反例拦截与零 `Unsafe` 证明消除实战示例

```jenny
// ❌ 反例拦截：外层 guard 漏检了 offset >= 0 下界与 offset + 4 溢出，试图用 mask [Unsafe] 阻断传染
pub fn bad_read_u32_le(buf: []u8, offset: i64) -> u32 ! CodecError mask [Unsafe] {
    guard offset + 4 <= buf.len else { raise CodecError.BufferUnderflow }
    // ❌ 编译报错 [E0711_UNPROVEN_BOUNDS_CONTAINMENT]:
    //   Unproven obligation: `0 <= offset + 0 && offset + 3 < buf.len`
    //   Counterexample: `{ buf.len = 4, offset = -2 }` satisfies `offset + 4 <= buf.len` (`2 <= 4`),
    //                   but `offset + 0 = -2 < 0` violates lower bound!
    //   Suggested fix: `guard offset >= 0 && offset <= buf.len - 4 else { raise CodecError.BufferUnderflow }`
    return buf.get_unchecked(offset + 0).as<u32>() | (buf.get_unchecked(offset + 3).as<u32>() << 24)
}

// ✅ 完备守卫 + 零 Unsafe 自动消除：证明器判定 UNSAT 后，自动抹除全部 4 次 buf[...] 运行期边界分支！
pub fn safe_read_u32_le(buf: []u8, offset: i64) -> u32 ! CodecError {
    guard offset >= 0 && offset <= buf.len - 4 else {
        raise CodecError.BufferUnderflow
    }
    val b0 = buf[offset + 0].as<u32>()
    val b1 = buf[offset + 1].as<u32>()
    val b2 = buf[offset + 2].as<u32>()
    val b3 = buf[offset + 3].as<u32>()
    return b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)
}
```

---

## 2. 字符串体系：`literal`（全局唯一字面量）、`String`（16B 四态拥有型值）与 `str`（借用切片）

在双轨内存架构下，为了同时兼顾**解析器/路由器 $O(1)$ 零 `strcmp` 比对**、**业务代码传递字符串零 Move 失效**与**硬实时环境零堆分配**，Jenny 采用 **“全局唯一池化 `literal` + 16B 四态 SSO `String` + 借用视图 `str` + 可变 `StringBuf`”** 四位一体架构，并确立零成本子类型退化格：
$$\texttt{literal} \;<:\; \texttt{String} \;<:\; \texttt{str}$$

### 2.1 `literal`（前置 32-bit Hash 的全局唯一驻留字面量）与 `str`（借用切片视图）

1. **`literal`（一等公民全局唯一字面量类型，16 Bytes）**：
   * **前置 8B 对齐头（`JnLitHdr`）与 `ro_ptr - 4` 预置 32-bit Hash**：无论在编译期 `.rodata` 段还是运行期动态字面量池中，每个字面量的首字节指针 `ro_ptr` 均满足 8 字节对齐，且在其紧邻的前方 8 字节（`ro_ptr - 8`）放置与 `JnStrHeapHdr` 完全同构的头部——其中 **`ro_ptr - 4` 处恒存放已计算好的 32 位非零哈希值（若原始哈希算得 `0` 则归一为 `1`）**，`ro_ptr - 8` 处恒存放永生魔数 `0xFFFFFFFFU`：
     ```c
     #define JN_LIT_IMMORTAL_RC  0xFFFFFFFFU  /* 标识永生字面量（与 JnStrHeapHdr.rc 同偏移） */

     typedef struct JnLitHdr {
         uint32_t immortal_rc;  /* Offset -8 (ro_ptr - 8): 恒为 0xFFFFFFFFU */
         uint32_t hash;         /* Offset -4 (ro_ptr - 4): 32-bit 哈希值 (编译期或入池时一次性算好，恒 != 0) */
         /* Offset 0 (ro_ptr): uint8_t data[len] */
     } JnLitHdr;                /* 8 Bytes */

     typedef struct JnLiteral {
         const uint8_t* ro_ptr;    /* 64 bits: 指向全局字面量池中唯一驻留的首字节 (非空指针 != NULL) */
         uint64_t       len : 62;  /* 62 bits: 字节长度 */
         uint64_t       tag : 2;   /*  2 bits: 恒为 0b00 (JN_STR_TAG_LITERAL) */
     } JnLiteral;                  /* 精确 16 Bytes (与 String 的 0b00 态、以及 str 视图 100% 二进制同构！) */
     ```
   * **“默认纯静态无锁 + 运行期按需开启全局动态池”双模式架构（Zero-Overhead Static-by-Default）**：
     * **默认模式（仅开启编译期静态只读池 `.rodata`，0 线程同步开销）**：
       * 99% 的解析器与业务程序只需匹配编译期已知的关键字/协议头。默认状态下，**全局动态字面量池处于关闭状态**，全局字面量池仅由编译期生成的 `.rodata` 静态只读开地址哈希表 `__jn_static_lit_table` 构成；
       * 由于 `.rodata` 100% 只读不可变，**默认模式下多线程并发调用 `s.get_literal()` 完全不需要任何锁或原子同步（0 竞争、0 缓存行乒乓）**！
     * **按需开启模式（显式调用 `literal::enable_dynamic_pool()` 开启运行期并发池）**：
       * 仅当用户需要在运行期动态新增字面量并显式调用 **`literal::enable_dynamic_pool()`** 后，运行时才激活 64 分片并发永生池（`JnDynamicLiteralPool`，只增不删），严格保证内容相同的字面量在全进程生命周期内拥有唯一的 `ro_ptr` 地址；
       * **相等比较 `lit1 == lit2` 恒为 $O(1)$ 单条指针比较指令**：直接编译为 `lit1.ro_ptr == lit2.ro_ptr`（彻底消灭 `strcmp` / `memcmp`）；
       * **求哈希 `lit.hash()` 恒为 $O(1)$ 单条内存加载指令**：直接编译为 `((const uint32_t*)lit.ro_ptr)[-1]`（即读取 `*(ro_ptr - 4)`，0 循环计算、0 分支）；
       * **内存属性**：`literal` 属于 `TrivialCopy`（永生 `'static`），**0 引用计数、0 析构、0 GC 扫描**，且 `literal?`（可空字面量）利用 `ro_ptr == NULL` 空位优化（Niche Optimization）保持 **16 字节零膨胀**。
   * **运行期只读探测 `get_literal` vs 显式注册 `create_literal`（解析器零 `strcmp` 快路径与零隐式规则）**：
     `String` 与 `str` 均提供两个语义严格正交的字面量池方法：
     1. **`s.get_literal() -> literal?`（只读探测，不存在则返回 `null`，0 分配）**：
        * 若 `s` 已是 `tag == 0b00` 的 `String`，直接 $O(1)$ 返回 `some(s)`；
        * 否则使用 32-bit Hash 先无锁探测 `.rodata` 静态字面量表（若未开启全局动态池，未命中即刻返回 `null`，**100% 无锁**）；若已显式开启全局动态池，则在静态表未命中时继续探测动态字面量池；**若池中不存在该字面量，绝不分配或污染字面量池，直接返回 `null` (`none`)**！
        * **典型高能场景（词法分析/路由/协议解析）**：解析器切出 `val tok: str = input.slice(start, len)` 后，先调 `guard tok.get_literal() is some(lit) else { return err(ParseError.UnknownKey) }`——未知非法输入在首步即被 `null` 拦截（无锁且防止恶意输入撑爆永生池），合法输入拿到 `lit: literal` 后与字典/关键字表比对全程仅需 **64-bit 指针判等与读取 `*(ro_ptr - 4)` 预置 Hash，实现 0 `strcmp` 开销**！
     2. **`s.create_literal() -> literal ! StrError`（查找或动态注册新字面量）**：
        * 若在 `.rodata` 静态表或动态池中已存在，直接返回既有唯一 `literal`；
        * 若静态表中不存在且**用户未显式开启 `literal::enable_dynamic_pool()`**：遵循“零隐式魔法”铁律，直接报错返回 **`StrError.DynamicLiteralPoolDisabled` / `panic`**（绝不静默开启多线程锁）；
        * 若已显式开启全局动态池：在动态永生池的 64KB 线性块中分配 `JnLitHdr + len` 字节、写入 32-bit Hash 与内容并登记入池，返回新创建的唯一 `literal`。
   * **原生动态库 (`Jenny-Dylib`) 加载期字面量表驻留重定位协议（`__jn_dylib_lit_table` —— 根除热卸载 `.rodata` 悬垂与跨 DLL 指针判等分裂，详见[分卷 13 §4.1](./13_dynamic_linking_and_semantic_hotswap.md)）**：
     * 因为一等公民 `literal`、以及 `String` 的 `0b00` 字面量态与 `0b11 (hdr_offset == 0)` 字面量子串态可以合法逃逸出函数并长期驻留在宿主堆中，若动态库（`plugin.dll` / `.so`）直接将 `ro_ptr` 指向自身 `.rodata` 段，一旦该动态库执行 `dlclose` / `FreeLibrary` 热卸载，宿主侧持有的 `ro_ptr` 将立即沦为悬空指针（Use-After-Unload），且不同 DLL 间的同内容字面量会因 `.rodata` 地址不同而破坏 `lit1 == lit2` 单指令指针判等不变量；
     * **加载期一次性驻留重定位**：编译为 `dylib` 的 Jenny 模块将本模块全部字符串字面量汇总至 `.data` 段的可重定位描述符表 `JnLiteral __jn_dylib_lit_table[N]`（代码内通过单条 RIP 相对指令读取该表项）；当 `jenny_rt.dll` 加载该动态库时（在任何导出函数被调用前），遍历 `__jn_dylib_lit_table[0..N]` 并将其统一驻留至主程序 `.rodata`（`__jn_static_lit_table`）或 `jenny_rt.dll` 托管的进程级永生字面量池（`JnProcessLiteralPool`），**原地将 `entry.ro_ptr` 改写为主程序/`jenny_rt.dll` 中的唯一常驻地址**。由此保证运行期热路径 `0` 锁、`0` 计数开销，`lit1 == lit2` 跨任意数量 DLL 恒为单条指针比较，且动态库随时卸载 `.rodata` 绝不导致宿主任何 `literal` 或 `String` 悬垂！
2. **`str`（UTF-8 字符串借用切片视图，16 Bytes）**：
   * 物理布局：`{ ptr: *const u8, len: usize }`（16 字节，最高 2 位为 `0b00`）。
   * 函数参数若仅需只读访问文本且无需要求全局驻留，**规范标准写法一律使用 `str`**（`literal` 与 `String` 均可零成本自动退化为 `str`）。

### 2.2 `String`（16 字节四态编码 SSO 不可变拥有型字符串）
* **不可变值语义、16B 缓存行对齐与三态参数传递 ABI**：
  * `String` 一旦创建内容不可原地修改，赋值给新变量或放入结构体时**绝不触发 Move 失效**。物理大小严格压缩为 **16 字节（128-bit，与 `literal`、`str` 完全等宽）**，每条 64B CPU 缓存行精确对齐存放 4 个 `String`（零跨行撕裂）；
  * **参数传递与返回 ABI 铁律**：
    1. **默认只读借用 `s: String` 传 `const JnString*`（单寄存器 8B 只读指针），可变借用 `mut s: String` 传 `JnString*`**：确保当 `s` 处于 `0b10` SSO 栈内联模式时，在被调函数内执行 `return s.slice(0, 4)` 切出的 `str` 视图始终指向**调用方原栈槽**而非被调函数临时副本，100% 杜绝返回后悬垂；
    2. **所有权移交 `own s: String` 与函数返回值 `-> String`**：在 `x86_64` / `aarch64` 上直接通过**两个 64 位寄存器（或单条 128-bit SIMD 寄存器）按值传递**；
    3. **析构分流**：`0b01` 释放 `((JnStrHeapHdr*)ptr) - 1`，`0b11`（当 `hdr_offset >= 8` 时）释放 `(JnStrHeapHdr*)(ptr - hdr_offset)`，而 `0b00`、`0b10` 与 `0b11 (hdr_offset == 0)` 的 `release` 为空操作。
* **16 字节四态位域布局（Four-Tag Bit-Field Layout，最高 2 位 `tag : 2` 统一对齐于 Bits `126..127`）**：
  ```c
  #define JN_STR_TAG_LITERAL     0x0U          /* 0b00: 形态 1 —— 全局字面量池唯一驻留字面量 (ro_ptr-4 恒存 32-bit hash) */
  #define JN_STR_TAG_HEAP_FULL   0x1U          /* 0b01: 形态 2 —— 堆共享完整母串 (62-bit len，hdr 恒在 ptr-8，启用 hash_cache) */
  #define JN_STR_TAG_SSO         0x2U          /* 0b10: 形态 3 —— 栈内联小字符串 (0..15 字节) */
  #define JN_STR_TAG_HEAP_SLICE  0x3U          /* 0b11: 形态 4 —— 共享子串 (< 2GiB 零拷贝共享，禁用母串 hash_cache) */
  #define JN_STR_SLICE_LIMIT     0x80000000ULL /* 2^31 = 2GiB：0b11 共享子串的偏移与长度硬上限 (detach=false 超限直接报错/panic，绝不隐式拷贝) */

  typedef struct JnStrHeapHdr {
      _Atomic uint32_t rc;          /* Offset -8: 原子引用计数 (释放时 rc==1 走非原子单所有者快路径；字面量池中恒为 0xFFFFFFFFU) */
      _Atomic uint32_t hash_cache;  /* Offset -4: 32-bit 哈希值 (0b00 字面量恒已预置；0b01 母串按需 relaxed 幂等写；0b11 子串禁用) */
      /* Offset 0: 紧随其后为 UTF-8 字节数组 uint8_t data[...] */
  } JnStrHeapHdr;                   /* 8 Bytes (与 JnLitHdr 100% 偏移同构) */

  typedef union JnString {
      struct { uint64_t word0; uint64_t word1; } raw;

      /* 形态 1 (tag == 0b00)：全局字面量池驻留模式 (与 literal 及 str 二进制位 100% 完全同构，0 指令互转！)
       * - 严格不变量：凡 tag == 0b00 的实例，必为全局字面量池中的完整条目，ro_ptr - 4 处必为有效 32-bit hash！ */
      struct {
          const uint8_t* ro_ptr;          /* 64 bits: 指向全局字面量池首字节 (ro_ptr - 4 为预置 hash) */
          uint64_t       len : 62;        /* 62 bits: 字节长度 */
          uint64_t       tag : 2;         /*  2 bits: 0b00 (JN_STR_TAG_LITERAL) */
      } literal_mode;

      /* 形态 2 (tag == 0b01)：堆共享完整母串模式 (> 15 字节)
       * - 头部恒位于 ((JnStrHeapHdr*)ptr) - 1，且独享 ptr - 4 处的 hdr->hash_cache O(1) 哈希缓存！ */
      struct {
          const uint8_t* ptr;             /* 64 bits: 指向母串首字节 (即 hdr + 1) */
          uint64_t       len : 62;        /* 62 bits: 母串字节长度 */
          uint64_t       tag : 2;         /*  2 bits: 0b01 (JN_STR_TAG_HEAP_FULL) */
      } heap_full_mode;

      /* 形态 3 (tag == 0b10)：栈内联 SSO 小字符串模式 (0..15 字节) */
      struct {
          uint8_t inline_bytes[15];       /* 120 bits (15B): 内联 UTF-8 字节 (未用尾部清零) */
          uint8_t len      : 4;           /*   4 bits:       内联字节长度 (0..15) */
          uint8_t reserved : 2;           /*   2 bits:       恒为 0 */
          uint8_t tag      : 2;           /*   2 bits:       0b10 (JN_STR_TAG_SSO) */
      } sso_mode;

      /* 形态 4 (tag == 0b11)：零拷贝共享子串模式 (sub_string 且 detach == false, > 15 字节)
       * - len (31 bits) 与 hdr_offset (31 bits) 严格对称一致 (均支持最大 2GiB)；
       * - 若母串为堆块 (0b01/0b11)，hdr_offset >= 8 指向母块 JnStrHeapHdr 维护 rc；
       * - 若母串为字面量 (0b00)，hdr_offset 置为哨兵 0 (免 rc 增减，同时避免将未入池子串伪装成 0b00 误读 ro_ptr-4 哈希)；
       * - 求 hash 时因 tag == 0b11 直接计算当前切片哈希，绝不误读 ptr-4 或污染母块 hdr->hash_cache！ */
      struct {
          const uint8_t* ptr;             /* 64 bits: 直接指向当前子串首字节 (读取零偏移加法) */
          uint64_t       len        : 31; /* 31 bits: 当前子串字节长度 (0 .. 2GiB-1) */
          uint64_t       hdr_offset : 31; /* 31 bits: 距母块 JnStrHeapHdr 的字节偏移 (8..2GiB-1；0 表示母串为永生字面量) */
          uint64_t       tag        : 2;  /*  2 bits: 0b11 (JN_STR_TAG_HEAP_SLICE) */
      } heap_slice_mode;
  } JnString; /* 精确 16 Bytes (128 bits) */
  ```
* **双轨切片语义（借用视图 `slice` vs 拥有型子串 `sub_string`）**：
  1. **零拷贝借用视图 `s.slice(start: i64, len: i64) -> str ! StrError`**：返回 16B `str` 视图（0 分配、0 RC），在视图存活期静态冻结源变量 `s`（`E0202`），默认只读借用形参 `s: String` 在 C ABI 下传只读指针 `const JnString*` 以保证 SSO 栈内地址在调用期与返回期有效，并禁止从局部/临时/`own` 的 `String` 返回逃逸视图（`E0207`）。
  2. **拥有型子串 `s.sub_string(start: i64, len: i64, detach: bool = false) -> String ! StrError`**：
     * 若 `start == 0 && len == s.len` 且 `detach == false`：直接返回 `s` 自身副本（若 `s` 为 `0b00` 则仍保持 `0b00` 完整字面量态）；
     * 若 `len <= 15`：自动拷入返回的 `String` 内部 `sso_mode` (`0b10`)（0 堆分配，天然与母串脱钩）；
     * 若 `len > 15`：
       * 当 **`detach == false`（默认）** 时：**严格执行零拷贝语义，绝不隐式分配拷贝**——若 `new_hdr_offset >= 2GiB || len >= 2GiB` 超出 31-bit 表示上限，直接触发契约违例 `panic` / 返回 `StrError.SliceLimitExceeded`；未超限时：
         * 若母串为 `literal_mode` (`0b00`)（或 `hdr_offset == 0` 的字面量子串）：返回 **`heap_slice_mode` (`tag = 0b11, hdr_offset = 0`)**（0 RC 开销，且防止将未入池子串标为 `0b00` 破坏 `ro_ptr - 4` 哈希与全局唯一性）；
         * 若母串为堆块 (`0b01` 或 `hdr_offset >= 8` 的 `0b11`)：定位母块 `hdr` 令 `hdr->rc++`，零拷贝返回 **`heap_slice_mode` (`tag = 0b11, hdr_offset = new_hdr_offset`)**；
       * 仅当调用者**显式传入 `detach == true`** 时：分配独立紧凑的新堆块并拷贝 `len` 字节，返回全新的完整母串 **`heap_full_mode` (`tag = 0b01`，支持 62-bit 长度并独享新块 `hdr->hash_cache`)**！
* **跨线程并发安全（`Send + Sync`）、`Retain-Before-Publish` 发布序与 C11 健全的单所有者释放快路径**：
  * `String` 一等支持跨 OS 线程与 Fiber 通道自由传递（`Send + Sync`）。
  * **跨线程发布序公理（Retain-Before-Publish Invariant）**：当按拷贝方式将 `String` 跨线程或推入并发通道时，发送方必须**先在本地持有活跃所有权期间执行 `jn_str_retain`（`atomic_fetch_add_explicit(&hdr->rc, 1, memory_order_relaxed)`），随后以 `release` 语义发布 16B 描述符**（或通过 `own` 零 RC 整份移交），接收方以 `acquire` 语义取得；严禁“先发布指针、对端取出后再补 `rc++`”。
  * **C11 健全的单所有者快路径（`acquire` 读取 + `acq_rel` 递减）**：在 `Retain-Before-Publish` 不变量下，一旦观察到 `rc == 1`，必不存在其他线程并发递增 `rc`；为确保在“曾被共享、前一持有者刚刚通过 `fetch_sub(acq_rel)` 将 `rc` 从 `2` 减为 `1`”的场景下与前持有者释放前的 `hash_cache` 写入及字节读取建立 `synchronizes-with`（happens-before `free`），`jn_str_release` 采用 **`memory_order_acquire`** 加载判断单所有者：
    ```c
    if (atomic_load_explicit(&hdr->rc, memory_order_acquire) == 1u) {
        free(hdr); /* x86_64 下为普通 mov 指令（0 lock xadd 总线锁），ARM64 下为 ldar，与前持有者 release 完全同步！ */
        return;
    }
    if (atomic_fetch_sub_explicit(&hdr->rc, 1u, memory_order_acq_rel) == 1u) {
        free(hdr);
    }
    ```
* **C FFI 零隐式 `\0` 边界与异构外部动态库（C/C++/Rust DLL）字符串物理隔离铁律**：
  1. `String`（满载 15B SSO 态或 `0b11` 共享子串态）与 `str` 均按显式 `len` 定界，**不保证末尾隐含 `\0` 字节**；向 C FFI（`*const c_char`）传参时必须显式通过 `std::str::cstr::{CStr, CString}` 校验内部无 NUL 并追加 `\0`；
  2. **异构外部 DLL（返回 `*u8` / `const char*`）的零污染与防悬垂隔离**：
     * **零拷贝视图 `CStr` 强制局部帧溯源（禁止跨函数逃逸 `E0207`）**：`CStr` 属于二等公民栈绑定视图（$\text{IsView}(\texttt{CStr}) = \text{true}$，禁止存入堆或跨 `.await`，违反报 `E0203`）；当通过外部裸指针构造 `CStr.from_ptr_checked(p: *u8, max_len)` 时，编译器将其溯源集合强制标记为当前函数帧局部临时溯源 $\text{Origin}(\text{cstr}) = \{\texttt{Temp}_{\text{ffi}}\} \subseteq \text{Locals}(f)$（绝不视为 `'static`），故 `cstr` 与 `cstr.to_str()` 仅限在当前函数内临时只读消费，严禁 `return` 向上逃逸（违反报 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`**）；
     * **转为 `String` 或 `literal` 强制深拷贝字节（100% 脱离外部 DLL 内存）**：将外部 `*u8` / `CStr` 转为拥有型 `String`（`rt_str_from_raw(p, len)` / `String.from_cstr(cstr)`）时，**严禁构造 `0b00 (JN_STR_TAG_LITERAL)` 或 `hdr_offset = 0` 的子串**，必须按长度将字节完整拷入 `0b10` SSO 栈槽（$\le 15\text{B}$）或 `jenny_rt` 共享堆 `0b01` 母块（$> 15\text{B}$）；同理调用 `cstr.to_str().create_literal()` 亦将字节完整拷入 `jenny_rt` 的 `JnDynamicLiteralPool`，从而确保即便外部 C/C++/Rust DLL 后续被 `dlclose` / `FreeLibrary` 卸载，Jenny 侧持有的任何 `String` 与 `literal` 均 100% 安全无悬垂。
* **高频构建与修改**：当需要循环拼接或原地修改字节时，使用标准库的 `StringBuf` / `FmtBuffer`（位于 `std::str::{string_buf, fmt}`），构建完毕后调用 `.to_sso_string()` 零拷贝或内联转为 16 字节 `String`。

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
   * **编译期展开与 `Arena` 暂存**：编译器通过 `@spin` 变参模板元编程在编译期静态遍历 `...args` 的每个实参类型，自动在函数栈帧内的临时 `local_arena` 上分配 `FmtBuffer` 完成直写，随后冻结为 **16 字节四态 SSO `String`**（$\le 15$ 字节 100% 栈内联，`> 15` 字节分配为 `0b01` 完整母串堆块）并立即自动回拨临时 `local_arena`，全程 **零格式串扫描、零虚表分派**。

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

