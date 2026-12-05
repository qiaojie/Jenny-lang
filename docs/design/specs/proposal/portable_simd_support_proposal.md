# 可移植 SIMD 向量化支持提案：所有权路径 `restrict` 导出 + `std.simd` 一等可移植向量

> **状态**：草案 v2（2026-10-30 根据首轮独立评审意见修订：删除不健全的自动 `ivdep` 注入、收窄 `restrict` 导出条件至纯所有权路径、修正 `SimdN.splat` 表达式位置语法、补齐移位/浮点树形归约/NaN/FMA 确定性语义与防溢出边界证明规则）
> **提出日期**：2026-10-30
> **遵循宪章**：[`AGENTS.md`](../../../../AGENTS.md) §3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-D 不做过度承诺）
> **关联规范**：[`core/01_types.md`](../reference/02_type_system.md) §1 / §2、[`core/02_ownership_and_borrowing.md`](../reference/08_ownership_and_borrowing.md) §2、[`core/04_errors_and_effects.md`](../reference/04_errors_and_effects.md) §5.3、[`next/00_syntax_and_control_flow.md`](../reference/01_declarations_expressions_and_control_flow.md) §2.2、[`surface/03_stdlib_surface.md`](../reference/05_modules_blueprints_and_stdlib_surface.md)
> **互补提案**：[`structured_data_parallelism_proposal.md`](./structured_data_parallelism_proposal.md)（多核分相数据并行 BSP；本提案负责单核指令级数据并行 SIMD，二者正交组合）

---

## 1. 背景与动机

现代系统与应用性能的底层支柱有两个正交维度：
1. **多核线程级数据并行（Multi-Core Data Parallelism）**：由 [`structured_data_parallelism_proposal.md`](./structured_data_parallelism_proposal.md) 的 `std.fiber.parallel`（`par.region` / `par.ping_pong`）承载；
2. **单核指令级数据并行（SIMD Vectorization）**：利用 CPU 的 128-bit（SSE / ARM NEON）、256-bit（AVX2）、512-bit（AVX-512）向量寄存器并行处理 2～64 个数据通道，广泛用于数值/科学计算、AI 算子/向量检索、图像/音频处理，以及高速文本处理（UTF-8 校验、`memchr`、JSON 解析、正则前缀过滤）。

借鉴 **Zig `@Vector`、Swift `SIMD8<T>`、Rust `std::simd`、C++26 `std::simd`** 等现代语言的实践，同时吸取传统 C/C++ 硬件内建函数（Intrinsics，如 `_mm256_permute2x128_si256`）**不可移植、心智负担极高、大模型幻觉率（SHR）极高**的教训，Jenny 采用 **“两层可移植 SIMD 架构”**：
- **第一层（隐式去别名辅助层）**：利用 Jenny L0 借用排他公理 `A3` 在纯所有权路径上为 `mut` 形参指针导出 C99 `restrict` / LLVM `noalias` 信息，配合现有的 `uncheck` 免检围栏（[`core/04 §5.3`](../reference/04_errors_and_effects.md)）消除循环内越界分支，由后端编译器在自身循环依赖分析通过时完成自动向量化；
- **第二层（显式可移植向量层）**：在标准库 `std.simd` 提供跨架构可移植的定宽向量值类型 **`Simd2<T>` / `Simd4<T>` / `Simd8<T>` / `Simd16<T>` / `Simd32<T>` / `Simd64<T>`** 与向量掩码 **`SimdMask2`..`SimdMask64`**，**零 EBNF 文法改动、零 `unsafe` 裸指针、语义跨平台 100% 确定一致**。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../../../AGENTS.md)）

- **A（编码心智负担与 AI 友好度）**：
  - **零 EBNF 文法改动、零常量泛型（Const Generics）复杂度**：硬件 SIMD 的有效通道数只有 2 的幂次 `2, 4, 8, 16, 32, 64`（同 Swift `SIMD4<T>`..`SIMD64<T>`），直接以具名泛型类型 `Simd4<T>`..`Simd64<T>` 表达，完全复用现行 `TypePath` 文法（[`next/00` 附录 A.4](../reference/01_declarations_expressions_and_control_flow.md)），表达式位置调用关联函数遵循 [`next/00 §2.2`](../reference/01_declarations_expressions_and_control_flow.md) 不带类型实参（写 `Simd8.splat(...)`）；
  - **高 Token 压缩比（TCR）与低幻觉率（SHR）**：用统一的 `v1.wrapping_add(v2)`、`mask.select(a, b)`、`v.reduce_add()`、`mask.to_bitmask()` 替代上千个平台专属汇编内建名。
- **B（编译期形式化安全与确定性语义）**：
  - **严格区分“跨参数无别名（`A3`）”与“循环无携带依赖”**：只从纯所有权路径的 `mut` 借用导出 `restrict`，**绝不自动注入 `#pragma GCC ivdep`**（防止含循环携带依赖的 `out[i] = out[i - 1] + x[i]` 被错误向量化）；
  - **防溢出边界证明**：切片加载 `Simd8.load(xs, offset)` 与写出 `v.store(mut dst, offset)` 默认执行防整数溢出的边界检查 `0 <= offset && offset <= len - N`；在 `uncheck(xs, dst)` 围栏内由区间证明器按同一无溢出不等式静态证明（失败报 `E0711`）；
  - **跨平台确定性语义**：明确规定整数移位掩码、浮点成对树形归约（Pairwise Tree Reduction）求值序、`NaN` / `-0.0` 传播与 FMA 单次舍入规则，确保 `jrt`、x86 与 ARM 运行结果逐位一致。
- **C（实现期优化目标，遵循 R-D）**：
  - 在 C99 后端（Stage 4 S4.2）中，`SimdN<T>` 可映射为 Clang / GCC 向量扩展或目标平台指令序列；具体指令条数与吞吐加速比一律作为 **L2 实现期优化目标（待实测，阶段 4 S4.2 C99 后端回填）**，不在规范层承诺“单条指令”。

---

## 3. 核心设计

### 3.1 第一层：基于纯所有权路径 `A3` 排他借用的 `restrict` 导出规则（回应评审 §7.2、§7.3 第 1 条）

在 C / C++ 中，标量循环自动向量化受阻的一大原因是编译器无法证明输出缓冲指针 `out` 与输入指针 `x`、`y` 不重叠。Jenny 在严格守住健全性的前提下，将 `A3` 静态排他证明导出给后端：

1. **`restrict` 导出的严格充分条件（仅限纯所有权路径的 `mut` 形参）**：
   - 当且仅当形参为**纯所有权路径上的独占可变容器或可变切片**（即 `mut out: []T` 或 `mut out: Vec<T>`，其借用源在调用点经 [`core/02 §2`](../reference/08_ownership_and_borrowing.md) 静态借用检查器证明处于 `MutBorrowed` 状态，不穿过 `gc`、`shared`、`arena(mut)`、`handle` 等共享边）时：
   - 根据 [`core/00 §11.1 A3`](../reference/06_memory_model_and_axioms.md)，在被调函数执行期内，经 `out` 访问的目标内存区间与同一函数的**任何其他形参（包括其他 `mut` 形参和只读形参 `x: []T, y: []T`）以及外围捕获变量均 100% 静态不重叠**；
   - 因此，C99 后端仅在该 `mut` 形参的数据指针上生成 `restrict` 限定符（注：**不对只读切片形参 `x: []T, y: []T` 生成 `restrict`**，因为两个只读切片之间允许合法指向同一数组！仅在 `mut out` 上标 `restrict` 已足以向 C/LLVM 证明“写 `out` 绝不会污染读 `x` 或 `y`”）。
2. **严禁自动注入 `#pragma GCC ivdep`（回应评审 §7.2 阻断项）**：
   - `A3` 只能证明不同参数间（`out` 与 `x`）不重叠，**不能证明循环体内对同一个 `out` 的迭代间没有循环携带依赖（Loop-Carried Dependence，如 `out[i] = out[i - 1] + x[i]`）**；
   - 因此，后端**严禁**仅凭 `A3` + `uncheck` 自动注入 `#pragma GCC ivdep` 或忽略依赖的编译指示；循环是否可向量化完全交由 C/LLVM 编译器自身的循环依赖分析器在 `restrict` 辅助下安全判定。

```jenny
// A3 证明 mut out 与只读 x、y 不重叠（仅在 out 数据指针导出 restrict），uncheck 剥离越界分支；
// 后端编译器自行分析循环无携带依赖后安全完成向量化：
pub fn saxpy(a_factor: f32, x: []f32, y: []f32, mut out: []f32) -> void {
    val n: i64 = out.len()
    guard x.len() >= n && y.len() >= n else { return }
    uncheck(x, y, out) {
        for i: i64 in 0..n {
            out[i] = a_factor * x[i] + y[i]
        }
    }
}
```

---

### 3.2 第二层：`std.simd` 一等可移植向量值类型

#### 3.2.1 类型家族与约束

1. **允许的通道标量类型（内建封闭约束 `SimdElement`）**：
   - 有符号整数：`i8`、`i16`、`i32`、`i64`
   - 无符号整数：`u8`、`u16`、`u32`、`u64`
   - 浮点数：`f32`、`f64`
2. **六档定宽向量类型与对应掩码类型**：

| 向量类型 | 掩码类型 | 通道数 $N$ | 典型总位宽示例 | 主要适用场景 |
| :--- | :--- | :-: | :--- | :--- |
| `Simd2<T>` | `SimdMask2` | 2 | `Simd2<f64>` / `Simd2<i64>` = 128-bit | 双精度复数、2D 几何、64 位整数对 |
| `Simd4<T>` | `SimdMask4` | 4 | `Simd4<f32>` = 128-bit；`Simd4<f64>` = 256-bit | 3D/4D 齐次坐标、RGBA 像素、128-bit 标准浮点 |
| `Simd8<T>` | `SimdMask8` | 8 | `Simd8<f32>` / `Simd8<i32>` = 256-bit | 8 通道 32 位浮点/整数批处理 |
| `Simd16<T>` | `SimdMask16` | 16 | `Simd16<u8>` = 128-bit；`Simd16<f32>` = 512-bit | 16 字节字符串/UTF-8 块、16 通道浮点 |
| `Simd32<T>` | `SimdMask32` | 32 | `Simd32<u8>` = 256-bit | **高速文本/UTF-8/正则/JSON 32 字节块扫描** |
| `Simd64<T>` | `SimdMask64` | 64 | `Simd64<u8>` = 512-bit | 64B 缓存行整行字节扫描 |

3. **类型谓词（接入 [`next/01 §4.3`](../reference/03_traits_and_generics.md) 与 [`next/02 §5.1`](../candidate/01_concurrency_and_fiber.md)）**：
   - 所有 `SimdN<T>` 与 `SimdMaskN` 均满足：**`TrivialCopy ∧ Send ∧ Sync`**，且 `IsView = false`、`NeedsDrop = false`、`ArenaStorable = true`、`DomainBound = false`、`MayContainStrongGc = false`。

---

#### 3.2.2 完备 API 表面与精确确定性语义（以 `Simd8<T>` / `SimdMask8` 为例，其余通道数同构）

##### (1) 构造、切片加载与写出（防溢出边界校验 + `uncheck` 接入，回应评审 §7.3 第 2、5 条）

> **调用语法提醒（[`next/00 §2.2`](../reference/01_declarations_expressions_and_control_flow.md)）**：Jenny 表达式位置不写类型实参，静态关联方法一律写 `Simd8.splat(v)` / `Simd8.load(src, off)`，具体通道类型 `T` 由实参类型或绑定处的类型标注推导。

| 方法签名 | 语义与防溢出边界证明规则 |
| :--- | :--- |
| `Simd8.splat(v: T) -> Simd8<T>` | 将标量 `v` 广播复制到全部 8 个通道：`[v, v, ..., v]` |
| `Simd8.from_array(arr: [8]T) -> Simd8<T>` | 从定长数组构造向量 |
| `v.to_array(self) -> [8]T` | 将向量转为定长数组 |
| `Simd8.load(src: []T, offset: i64) -> Simd8<T>` | 从切片加载 8 个连续元素。<br>• **防溢出边界条件**：因 `offset + 8` 在 `offset > i64::MAX - 8` 时会发生有符号 64 位整数溢出，运行期默认检查与 `uncheck(src)` 编译期区间证明器统一采用等价的无溢出形式：<br>**`0 <= offset && offset <= src.len() - 8`**（因 `src.len() >= 0`，`src.len() - 8` 在 `i64` 内绝不下溢）；<br>• 默认不满足时抛可恢复故障 `INDEX_OUT_OF_BOUNDS`；`uncheck(src)` 内静态证明失败报 `E0711` |
| `v.store(self, mut dst: []T, offset: i64) -> void` | 将向量写入可变切片 `dst[offset .. offset + 8]`（同样校验或由 `uncheck(dst)` 证明 **`0 <= offset && offset <= dst.len() - 8`**） |
| `v[i]`（`0 <= i < 8`） | 读取第 `i` 个通道的标量值（越界抛 `INDEX_OUT_OF_BOUNDS`） |
| `v.with_lane(self, i: i64, val: T) -> Simd8<T>` | 返回将第 `i` 通道替换为 `val` 的新向量（`i < 0 \|\| i >= 8` 抛 `INDEX_OUT_OF_BOUNDS`） |

##### (2) 逐通道算术、位运算与移位确定性语义（回应评审 §7.3 第 4 条与 §7.4 Q2）

1. **整数向量 `SimdN<i*/u*>`（采纳候选 A：显式 `wrapping_*` / `saturating_*`，不重载 `+ - *`）**：
   - 与 [`core/01 §1.3`](../reference/02_type_system.md) 标量整数溢出铁律保持一致，整数向量不重载默认带溢出故障语义的 `+`、`-`、`*`，而是提供零歧义的显式方法：
     - 按模回绕：`v.wrapping_add(other)`、`v.wrapping_sub(other)`、`v.wrapping_mul(other)`、`v.wrapping_neg()`；
     - 饱和算术：`v.saturating_add(other)`、`v.saturating_sub(other)`；
   - 按位运算：`v1 & v2`、`v1 | v2`、`v1 ^ v2`、`~v1`；
   - **确定性移位语义（消除 x86 与 ARM 硬件超界移位差异）**：
     - 提供 `v.wrapping_shl(bits: u32) -> SimdN<T>` 与 `v.wrapping_shr(bits: u32) -> SimdN<T>`（以及逐通道移位 `v.wrapping_shl_lanes(counts: SimdN<u32>)`）；
     - 移位位数统一按通道位宽 $W \in \{8, 16, 32, 64\}$ 执行掩码归一化 **`effective_shift = bits & (W - 1)`**（与 [`core/01 §1.3`](../reference/02_type_system.md) 标量 `wrapping_shl/shr` 完全一致）；`wrapping_shr` 对有符号 `i*` 执行算术右移、对无符号 `u*` 执行逻辑右移。
2. **浮点向量 `SimdN<f32/f64>`**：
   - 直接支持逐通道 `+`、`-`、`*`、`/` 与一元 `-`（遵循 IEEE-754 二进制浮点标准，不抛整数溢出故障）；
   - **融合乘加 `v.fma(mul: SimdN<T>, add: SimdN<T>) -> SimdN<T>`**：严格定义为每通道执行 IEEE-754 单次舍入融合乘加 $\text{round}(\text{self}[k] \times \text{mul}[k] + \text{add}[k])$（在无硬件 FMA 的目标上降级为标准库 `fmaf`/`fma` 以保证跨平台精度一致）。

##### (3) 逐通道比较、IEEE-754 `NaN`/`-0.0` 规则与掩码操作（`SimdMaskN`）

| 方法签名 | 确定性语义 |
| :--- | :--- |
| `v.lanes_eq(other: Simd8<T>) -> SimdMask8`<br>`v.lanes_ne` / `v.lanes_lt` / `v.lanes_le` / `v.lanes_gt` / `v.lanes_ge` | 8 个通道并行比较生成掩码。<br>• **浮点 `NaN` 与 `-0.0` 规则**：遵循 IEEE-754 有序比较——任一操作数为 `NaN` 时，`lanes_eq` / `lt` / `le` / `gt` / `ge` 该通道恒为 `false`，`lanes_ne` 恒为 `true`；`-0.0` 与 `+0.0` 在 `lanes_eq` 下为 `true` |
| `m.select(if_true: Simd8<T>, if_false: Simd8<T>) -> Simd8<T>` | 无分支通道选择：掩码第 $k$ 通道为真取 `if_true[k]`，为假取 `if_false[k]` |
| `m.any(self) -> bool` / `m.all(self) -> bool` / `m.none(self) -> bool` | 判定掩码是否有任意通道为真 / 全部为真 / 全假 |
| `m.to_bitmask(self) -> u64` | 将 $N$ 个通道的布尔值压缩为 `u64` 的低 $N$ 位（第 $k$ 通道对应 bit $k$，高 $64 - N$ 位恒为 `0`） |
| `m.count_true(self) -> i64` | 统计为真的通道数（`0..=N`） |
| `m.first_true_index(self) -> i64?` | 返回最小为真通道下标 `0..N-1`（全假返回 `null`） |
| `m1 & m2` / `m1 \| m2` / `m1 ^ m2` / `!m1` | 掩码逐通道逻辑组合 |

##### (4) 水平归约与重排（确定性成对树形求值序，回应评审 §7.3 第 4 条）

由于浮点加法不满足结合律（`(a + b) + c != a + (b + c)`），为防止不同 CPU 架构生成不同归约顺序导致结果漂移，规范强制锁定**成对二叉树归约序（Pairwise Binary Tree Order）**：

| 方法签名 | 确定性语义 |
| :--- | :--- |
| `v.reduce_add(self) -> T` | • 整数向量：全部通道按模回绕求和（满足结合律）；<br>• **浮点向量**：严格按**成对二叉树顺序**递归求和——对 $N = 2$ 为 `v[0] + v[1]`；对 $N = 2^k$ 为 `low_half.reduce_add() + high_half.reduce_add()`（例如 $N=4$ 恒为 `(v[0] + v[1]) + (v[2] + v[3])`），确保 `jrt`、x86、ARM 结果 100% 逐位一致 |
| `v.reduce_min(self) -> T` / `v.reduce_max(self) -> T` | 按相同成对二叉树顺序归约；**浮点 `NaN` 与 `-0.0` 规则**：若任一通道含 `NaN`，结果传播静默 `NaN`；比较 `-0.0` 与 `+0.0` 时规定 `-0.0 < +0.0` |
| `v.reduce_and(self) -> T` / `v.reduce_or(self) -> T` / `v.reduce_xor(self) -> T` | 整数向量按位水平归约 |
| `v.reverse(self) -> Simd8<T>` / `v.rotate_lanes_left(self, k: i64) -> Simd8<T>` | 通道反转与按 `((k % N) + N) % N` 循环左移 |

---

## 4. 典型应用范例（已修正表达式位置类型实参语法）

### 4.1 范例一：用 `Simd32<u8>` 实现 32 字节并行 ASCII 校验（联动字符串提案）

```jenny
import std.simd.{Simd32, SimdMask32}

// 单次循环并行检查 32 个字节是否全部 < 0x80（纯 ASCII）
pub fn verify_ascii_simd(bytes: []u8) -> bool {
    val n: i64 = bytes.len()
    val ascii_limit: Simd32<u8> = Simd32.splat(u8 { 0x80 })
    var i: i64 = 0

    uncheck(bytes) {
        // 满足防溢出证明形式：0 <= i && i <= bytes.len() - 32
        while i <= n - 32 {
            val block: Simd32<u8> = Simd32.load(bytes, i)
            val non_ascii: SimdMask32 = block.lanes_ge(ascii_limit)
            if non_ascii.any() {
                return false
            }
            i += 32
        }
    }
    while i < n {
        if bytes[i] >= 0x80 { return false }
        i += 1
    }
    return true
}
```

### 4.2 范例二：“多核数据并行 `par.phase_mut` + 单核 `Simd8<f32>`”双层加速

`std.simd` 与 [`structured_data_parallelism_proposal.md`](./structured_data_parallelism_proposal.md) 的 `std.fiber.parallel` 完全正交，可直接组合出多核分块 + 核内 SIMD 无分支 ReLU 算子：

```jenny
import std.fiber.parallel as par
import std.simd.{Simd8, SimdMask8}

pub fn parallel_simd_relu(input: []f32, mut output: Vec<f32>) -> void ! par.ParallelError {
    guard input.len() == output.len() else { return }
    par.region(fn[input, mut output](mut r: par.ParRegion) -> void ! par.ParallelError {
        r.phase_mut(mut output, fn[input](wid: i64, off: i64, mut out_tile: []f32) -> void {
            val zero: Simd8<f32> = Simd8.splat(f32 { 0.0 })
            val len: i64 = out_tile.len()
            var i: i64 = 0
            while i <= len - 8 {
                val x: Simd8<f32> = Simd8.load(input, off + i)
                val mask: SimdMask8 = x.lanes_gt(zero)
                val y: Simd8<f32> = mask.select(x, zero)
                y.store(mut out_tile, i)
                i += 8
            }
            while i < len {
                val v: f32 = input[off + i]
                out_tile[i] = if v > 0.0 { v } else { 0.0 }
                i += 1
            }
        })?
    })?
    return
}
```

---

## 5. 受影响的规范与规划文件清单

| 类别 | 文件 | 修改内容 |
| :--- | :--- | :--- |
| **L0 类型与证明规范** | [`docs/design/specs/core/01_types.md`](../reference/02_type_system.md)、[`core/04_errors_and_effects.md`](../reference/04_errors_and_effects.md) | • 明确仅在纯所有权路径的 `mut` 切片/容器形参数据指针上由 `A3` 导出 `restrict`（不自动注入 `ivdep`）；<br>• `core/04 §5.3` `uncheck` 围栏同步覆盖 `SimdN.load(seq, off)` 与 `v.store(mut seq, off)` 的防溢出区间证明 `0 <= off && off <= seq.len() - N` |
| **vNext 谓词与并发规范** | [`docs/design/specs/next/01_traits_and_generics.md`](../reference/03_traits_and_generics.md)、[`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) | 登记 `Simd2<T>..Simd64<T>` 与 `SimdMask2..SimdMask64` 为 `TrivialCopy ∧ Send ∧ Sync` 值类型，以及内建约束 `SimdElement` |
| **标准库表面** | [`docs/design/specs/surface/03_stdlib_surface.md`](../reference/05_modules_blueprints_and_stdlib_surface.md) | 登记 `std.simd` 模块 API 表面与移位/浮点成对归约/NaN/FMA 确定性规则 |
| **全量实现规划** | [`docs/plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) | 在 `jrt` 中按确定性语义模拟 `SimdN<T>`；在阶段 4 S4.2 C99 后端中降级为平台向量指令与纯所有权路径 `restrict` |

---

## 6. 待用户拍板的决策点（v2）

1. **决策点 Q1（具名定宽类型 `Simd2<T>`..`Simd64<T>` + 表达式位置写 `SimdN.splat`）**：
   - 采用具名 2 的幂次通道类型 `Simd2<T>`..`Simd64<T>`（及 `SimdMask2..64`），严格遵守 `next/00 §2.2` 在声明处写类型标注、表达式位置写 `Simd8.splat(...)`——是否同意？
2. **决策点 Q2（整数 SIMD 显式 `wrapping_*` / `saturating_*` + 浮点确定性成对树形归约）**：
   - 采纳首轮评审建议：整数向量使用显式 `wrapping_*` / `saturating_*`（移位按 `bits & (W - 1)` 掩码），浮点 `reduce_add` / `reduce_min` / `reduce_max` 锁定成对二叉树归约序与 IEEE-754 `NaN` 传播——是否同意？
3. **决策点 Q3（纯所有权路径 `mut` 形参导出 `restrict` + `uncheck` 防溢出边界证明，不自动注入 `ivdep`）**：
   - 删除自动 `ivdep`，仅在纯所有权路径 `mut` 形参数据指针导出 `restrict`，并在 `uncheck` 中按无溢出形式 `0 <= offset && offset <= len - N` 证明 `SimdN.load` / `store`——是否同意？

---

## 7. 历史独立评审记录（首轮，针对 v1 初稿，2026-10-30）

> 本节保留首轮对 v1 初稿的评审记录以备溯源；其中指出的问题均已在 v2（§1–§6）中逐条修正。

### 7.1 结论（针对 v1）

**显式 `std.simd` 方向可有条件采纳；自动向量化部分必须修改。**

### 7.2 阻断问题：不能用 `ivdep` 代替循环依赖证明（已在 v2 §3.1 删除自动 `ivdep` 解决）

A3 可以证明特定借用路径之间不重叠，但不能证明循环本身没有携带依赖。例如：

```jenny fragment
out[i] = out[i - 1] + x[i]
```

输入输出不重叠并不消除对 `out` 上一轮写值的依赖。

`#pragma GCC ivdep` 是告诉编译器忽略假定向量依赖，不是普通“鼓励向量化”提示。提案在只有 A3＋边界证明时自动注入它，可能改变程序结果。必须删除该自动规则，只有在独立依赖分析证明安全后才能使用。

### 7.3 需要收窄或补齐的内容（已在 v2 §2、§3.1、§3.2.2、§4 全部修正）

1. `restrict` 只能由实际成立的借用证明导出，不能从“任何 `mut` 容器或切片” blanket 推出；A3 在全所有权路径上的静态独占与共享路径的运行期见证必须分开。
2. `Simd32<u8>.splat(...)`、`Simd8<f32>.splat(...)` 违反 [next/00](../reference/01_declarations_expressions_and_control_flow.md) §2.2“表达式位置不写类型实参”。应改成声明处标注类型，再写 `Simd32.splat(...)`。
3. “单条指令”“100% 通用”应降为实现目标。掩码压缩、水平归约等并非在所有架构都有同构单指令。
4. 移位数量、浮点归约顺序、NaN／有符号零、FMA 舍入等语义还需明确。
5. `offset + N` 的边界证明应沿用现有溢出保守规则，避免先发生整数溢出再判断越界。

### 7.4 决策建议（针对 v1）

- **Q1**：具名定宽类型可接受。
- **Q2**：推荐候选 A，整数继续使用显式 `wrapping_*`／`saturating_*`。
- **Q3**：可接受，但只扩展边界证明，不附带自动 `ivdep`。
