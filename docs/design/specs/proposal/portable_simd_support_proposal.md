# 可移植 SIMD 向量化支持提案：`A3` 自动去别名向量化 + `std.simd` 一等可移植向量

> **状态**：草案（待用户评审拍板）
> **提出日期**：2026-10-30
> **遵循宪章**：[`AGENTS.md`](../../../../AGENTS.md) §3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-D 不做过度承诺）
> **关联规范**：[`core/01_types.md`](../core/01_types.md) §1 / §2、[`core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md) §2、[`core/04_errors_and_effects.md`](../core/04_errors_and_effects.md) §5.3、[`surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md)
> **互补提案**：[`structured_data_parallelism_proposal.md`](./structured_data_parallelism_proposal.md)（多核分相数据并行 BSP；本提案负责单核指令级数据并行 SIMD，二者正交组合）

---

## 1. 背景与动机

现代系统与应用性能的底层支柱有两个正交维度：
1. **多核线程级数据并行（Multi-Core Data Parallelism）**：由 [`structured_data_parallelism_proposal.md`](./structured_data_parallelism_proposal.md) 的 `std.fiber.parallel`（`par.region` / `par.ping_pong`）承载；
2. **单核指令级数据并行（SIMD Vectorization）**：利用 CPU 的 128-bit（SSE / ARM NEON）、256-bit（AVX2）、512-bit（AVX-512）向量寄存器，单条指令同时处理 4～64 个数据通道，广泛用于数值/科学计算、AI 算子/向量检索、图像/音频处理，以及高速文本处理（UTF-8 校验、`memchr`、JSON 解析、正则前缀过滤）。

借鉴 **Zig `@Vector`、Swift `SIMD8<T>`、Rust `std::simd`、C++26 `std::simd`** 等现代语言的最佳实践，同时吸取传统 C/C++ 硬件内建函数（Intrinsics，如 `_mm256_permute2x128_si256`）**不可移植、心智负担极高、大模型幻觉率（SHR）极高**的教训，Jenny 采用 **“两层可移植 SIMD 架构”**：
- **第一层（隐式零负担层）**：利用 Jenny L0 借用排他公理 `A3` 在后端**自动生成 `restrict` / `noalias` 无别名证明**，配合现有的 `uncheck` 免检围栏（[`core/04 §5.3`](../core/04_errors_and_effects.md)），让普通标量循环获得远超 C/C++/Go 的自动向量化成功率；
- **第二层（显式可移植层）**：在标准库 `std.simd` 提供跨架构可移植的定宽向量值类型 **`Simd2<T>` / `Simd4<T>` / `Simd8<T>` / `Simd16<T>` / `Simd32<T>` / `Simd64<T>`** 与向量掩码 **`SimdMask2`..`SimdMask64`**，**零文法改动、零 `unsafe` 裸指针、一套代码在 x86 AVX2 与 ARM NEON 上 100% 通用**。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../../../AGENTS.md)）

- **A（编码心智负担与 AI 友好度）**：
  - **零 EBNF 文法改动、零常量泛型（Const Generics）复杂度**：硬件 SIMD 的有效通道数只有 2 的幂次 `2, 4, 8, 16, 32, 64`（同 Swift `SIMD4<T>`..`SIMD64<T>`），直接以具名泛型类型 `Simd4<T>`..`Simd64<T>` 表达，完全复用现行 `TypePath` 文法（[`next/00` 附录 A.4](../next/00_syntax_and_control_flow.md)）；
  - **高 Token 压缩比（TCR）与低幻觉率（SHR）**：用统一的 `v1 + v2`、`mask.select(a, b)`、`v.reduce_add()`、`mask.to_bitmask()` 替代上千个平台专属汇编内建名。
- **B（编译期形式化安全）**：
  - 所有向量类型为纯值类型（`TrivialCopy ∧ Send ∧ Sync ∧ ¬IsView ∧ ¬NeedsDrop`），完全服从现有类型与所有权公理；
  - 切片加载 `Simd8.load(xs, offset)` 与写出 `v.store(mut dst, offset)` **默认 100% 受边界检查保护**（检查 `0 <= offset && offset + N <= len`，越界抛可恢复故障 `INDEX_OUT_OF_BOUNDS`）；放入 `uncheck(xs, dst) { ... }` 围栏内时，由编译期区间证明器静态证明 `offset + N <= len` 后 100% 消除运行期边界检查（证明失败报 `E0711`）。
- **C（实现期优化目标，遵循 R-D）**：
  - 在 C99 后端（Stage 4 S4.2）中，`SimdN<T>` 直接映射为 Clang / GCC 原生支持的跨平台向量扩展类型 `__attribute__((vector_size(N * sizeof(T))))`（无需手写平台汇编，由 LLVM/GCC 自动生成目标 CPU 最优的 AVX2 / NEON 指令，并在窄寄存器目标上自动拆分为两条指令）；
  - 向量化吞吐加速比为**目标值（待实测，阶段 4 S4.2 C99 后端实测回填）**。

---

## 3. 核心设计

### 3.1 第一层：基于 `A3` 排他借用与 `uncheck` 的自动向量化契约

在 C / C++ 中，标量循环自动向量化失败的头号原因是编译器无法证明输出指针与输入指针不重叠（Pointer Aliasing）。Jenny 将所有权公理直接转化为后端向量化保证：

1. **由 `A3` 自动导出 `restrict` / `noalias`（零用户标注）**：
   - 根据 [`core/00 §11.1 A3`（读写排他）](../core/00_memory_model.md) 与 [`core/02 §2`](../core/02_ownership_and_borrowing.md)，任何以 `mut` 模式传入的容器或可变切片形参（`mut out: Vec<T>` 或 `mut out: []T`）在调用期内独占其目标存储，与同一函数的所有其他只读切片/容器形参（`a: []T`, `b: []T`）及外围捕获变量**静态保证 100% 内存不重叠**；
   - 因此，C99 后端在降低函数签名与 `uncheck` 块内切片指针时，**自动为 `mut` 切片的数据指针生成 C99 `restrict` 限定符**。
2. **`uncheck` 围栏内的循环向量化提示**：
   - 在 `uncheck(out, a, b) { for i: i64 in 0..n { ... } }` 围栏内，证明器完成边界证明并剥离越界分支后，C99 后端自动在无循环携带依赖的内层 `for` 循环前注入 `#pragma clang loop vectorize(enable)`（GCC 对应 `#pragma GCC ivdep`）。

```jenny
// 零显式 SIMD 代码：A3 自动保证 out 与 a、b 不重叠（生成 restrict），uncheck 剥离边界检查，直接编译为满速 AVX2 / NEON 循环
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

1. **允许的通道标量类型（内建标记约束 `SimdElement`）**：
   - 有符号整数：`i8`、`i16`、`i32`、`i64`
   - 无符号整数：`u8`、`u16`、`u32`、`u64`
   - 浮点数：`f32`、`f64`
2. **六档定宽向量类型與对应掩码类型**：

| 向量类型 | 掩码类型 | 通道数 $N$ | 典型位宽示例 | 主要适用场景 |
| :--- | :--- | :-: | :--- | :--- |
| `Simd2<T>` | `SimdMask2` | 2 | `Simd2<f64>` / `Simd2<i64>` = 128-bit | 双精度复数、2D 几何、128-bit 64 位整数对 |
| `Simd4<T>` | `SimdMask4` | 4 | `Simd4<f32>` = 128-bit；`Simd4<f64>` = 256-bit | 3D/4D 齐次坐标、RGBA 像素、SSE / ARM NEON 标准浮点宽度 |
| `Simd8<T>` | `SimdMask8` | 8 | `Simd8<f32>` = 256-bit；`Simd8<i32>` = 256-bit | AVX2 标准 32 位浮点/整数批处理 |
| `Simd16<T>` | `SimdMask16` | 16 | `Simd16<u8>` = 128-bit；`Simd16<f32>` = 512-bit | 16 字节字符串/UTF-8 块、AVX-512 浮点 |
| `Simd32<T>` | `SimdMask32` | 32 | `Simd32<u8>` = 256-bit | **AVX2 高速文本/UTF-8/正则/JSON 单指令 32 字节扫描** |
| `Simd64<T>` | `SimdMask64` | 64 | `Simd64<u8>` = 512-bit | AVX-512 / 64B 缓存行整行字节扫描 |

3. **类型特征（接入 [`next/01 §4.3`](../next/01_traits_and_generics.md) 与 [`next/02 §5.1`](../next/02_concurrency_and_fiber.md)）**：
   - 所有 `SimdN<T>` 与 `SimdMaskN` 均满足：**`TrivialCopy ∧ Send ∧ Sync`**，且 `IsView = false`、`NeedsDrop = false`、`ArenaStorable = true`、`DomainBound = false`。

---

#### 3.2.2 完备 API 表面（以 `Simd8<T>` / `SimdMask8` 为例，其余通道数完全同构）

##### (1) 构造、切片加载与写出（100% 内存安全，接入 `uncheck` 证明器）

| 方法签名 | 语义与安全规则 |
| :--- | :--- |
| `Simd8.splat(v: T) -> Simd8<T>` | 将标量 `v` 广播复制到全部 8 个通道：`[v, v, ..., v]` |
| `Simd8.from_array(arr: [8]T) -> Simd8<T>` | 从定长数组构造向量（零拷贝寄存器加载） |
| `v.to_array(self) -> [8]T` | 将向量转为定长数组 |
| `Simd8.load(src: []T, offset: i64) -> Simd8<T>` | 从切片 `src[offset .. offset + 8]` 加载向量。<br>• **默认**：校验 `0 <= offset && offset + 8 <= src.len()`，越界抛 `INDEX_OUT_OF_BOUNDS`；<br>• **`uncheck(src)` 围栏内**：证明器验证 `0 <= offset && offset + 8 <= src.len()`（失败报 `E0711`），静态剥离检查 |
| `v.store(self, mut dst: []T, offset: i64) -> void` | 将向量写入可变切片 `dst[offset .. offset + 8]`（边界校验与 `uncheck(dst)` 免检规则同 `load`） |
| `v[i]`（`0 <= i < 8`） | 读取第 `i` 个通道的标量值 |
| `v.with_lane(self, i: i64, val: T) -> Simd8<T>` | 返回将第 `i` 通道替换为 `val` 的新向量 |

##### (2) 逐通道并行算术与位运算（Lane-wise Operations）

> **整数溢出语义说明（重要）**：
> 在硬件 SIMD 寄存器中，单指令整数加法（如 x86 `vpaddd` / ARM `add.4s`）原生为**按模回绕（Wrapping）**或**饱和（Saturating）**指令，不存在不拆包就能抛异常的硬件向量指令。为保持与 [`core/01 §1.3`](../core/01_types.md) 标量算术规则的一致性并兼顾硬件零开销，提供以下清晰方案（见 §5 决策点 Q2）：
> - **浮点向量 `SimdN<f32/f64>`**：直接使用 `+`、`-`、`*`、`/`（IEEE-754 逐通道并行运算，与标量浮点完全一致，永不产生故障），并提供融合乘加 `v.fma(mul: SimdN<T>, add: SimdN<T>) -> SimdN<T>`；
> - **整数向量 `SimdN<i*/u*>`**：提供显式零开销硬件指令方法 `wrapping_add` / `wrapping_sub` / `wrapping_mul` 与 `saturating_add` / `saturating_sub`，以及按位运算 `&`、`|`、`^`、`~`、`<<`、`>>`。

##### (3) 逐通道比较与无分支掩码操作（`SimdMaskN`）

为避免与向量整体判等 `v1 == v2 -> bool` 混淆，逐通道比较生成掩码采用显式方法：

| 方法签名 | 语义与硬件映射 |
| :--- | :--- |
| `v.lanes_eq(other: Simd8<T>) -> SimdMask8`<br>`v.lanes_ne` / `v.lanes_lt` / `v.lanes_le` / `v.lanes_gt` / `v.lanes_ge` | 8 个通道同时比较，生成 8 通道布尔掩码 `SimdMask8`（单条 `vpcmpeqb` / `vcmpps` 指令） |
| `m.select(if_true: Simd8<T>, if_false: Simd8<T>) -> Simd8<T>` | **无分支通道混合（Blend）**：掩码为真的通道取 `if_true`，为假的通道取 `if_false`（单条 `vblendvps` / `vbsl` 指令） |
| `m.any(self) -> bool` / `m.all(self) -> bool` / `m.none(self) -> bool` | 判定掩码是否有任意一通道为真 / 全部为真 / 全假 |
| `m.to_bitmask(self) -> u64` | 将 $N$ 个通道的布尔结果压缩为 `u64` 的低 $N$ 个比特（单条 `vpmovmskb` 指令） |
| `m.count_true(self) -> i64` | 统计为真的通道数（`popcnt(m.to_bitmask())`） |
| `m.first_true_index(self) -> i64?` | 返回首个为真通道的下标 `0..N-1`（全假返回 `null`，`tzcnt(m.to_bitmask())`） |
| `m1 & m2` / `m1 \| m2` / `m1 ^ m2` / `!m1` | 掩码逻辑组合 |

##### (4) 水平归约与重排（Horizontal Reductions & Swizzle）

| 方法签名 | 语义 |
| :--- | :--- |
| `v.reduce_add(self) -> T` | 全部通道求和（整数按模回绕求和，浮点按寄存器树形归约求和） |
| `v.reduce_min(self) -> T` / `v.reduce_max(self) -> T` | 全部通道求最小值 / 最大值 |
| `v.reduce_and(self) -> T` / `v.reduce_or(self) -> T` / `v.reduce_xor(self) -> T` | 整数向量按位水平归约 |
| `v.reverse(self) -> Simd8<T>` / `v.rotate_lanes_left(self, k: i64) -> Simd8<T>` | 通道反转与循环移位 |

---

## 4. 典型应用范例

### 4.1 范例一：用 `Simd32<u8>` 实现 32 字节并行 ASCII 校验与字节搜索（联动字符串提案）

```jenny
import std.simd.{Simd32, SimdMask32}

// 单次循环并行检查 32 个字节是否全部 < 0x80（纯 ASCII）
pub fn verify_ascii_simd(bytes: []u8) -> bool {
    val n: i64 = bytes.len()
    val chunks: i64 = n / 32
    val ascii_limit = Simd32<u8>.splat(u8 { 0x80 })
    var i: i64 = 0

    uncheck(bytes) {
        while i < chunks * 32 {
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

`std.simd` 与 [`structured_data_parallelism_proposal.md`](./structured_data_parallelism_proposal.md) 的 `std.fiber.parallel` 完全正交，可以直接组合出工业级高性能算子（多核分块 + 核内 SIMD 无分支 ReLU）：

```jenny
import std.fiber.parallel as par
import std.simd.{Simd8, SimdMask8}

pub fn parallel_simd_relu(input: []f32, mut output: Vec<f32>) -> void ! par.ParallelError {
    guard input.len() == output.len() else { return }
    par.region(fn[input, mut output](mut r: par.ParRegion) -> void {
        r.phase_mut(mut output, fn[input](wid: i64, off: i64, mut out_tile: []f32) -> void {
            val zero = Simd8<f32>.splat(f32 { 0.0 })
            val len: i64 = out_tile.len()
            var i: i64 = 0
            while i + 8 <= len {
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
        })
    })?
    return
}
```

---

## 5. 受影响的规范与规划文件清单

| 类别 | 文件 | 修改内容 |
| :--- | :--- | :--- |
| **L0 类型与证明规范** | [`docs/design/specs/core/01_types.md`](../core/01_types.md)、[`core/04_errors_and_effects.md`](../core/04_errors_and_effects.md) | • 明确 `A3` 排他借用在后端降级时自动导出无别名保证（`restrict` / `noalias`）；<br>• `core/04 §5.3` `uncheck` 围栏除覆盖 `seq[i]` 外，同步覆盖 `SimdN.load(seq, off)` 与 `v.store(mut seq, off)` 的 `off + N <= seq.len()` 区间证明 |
| **vNext 谓词与并发规范** | [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md)、[`next/02_concurrency_and_fiber.md`](../next/02_concurrency_and_fiber.md) | 登记 `Simd2<T>..Simd64<T>` 与 `SimdMask2..SimdMask64` 为 `TrivialCopy ∧ Send ∧ Sync` 值类型，以及内建约束 `SimdElement` |
| **标准库表面** | [`docs/design/specs/surface/03_stdlib_surface.md`](../surface/03_stdlib_surface.md) | 登记 `std.simd` 模块 API 表面 |
| **全量实现规划** | [`docs/plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) | 在 `jrt` 中以定长数组精确模拟 `SimdN<T>` 语义；在阶段 4 S4.2 C99 后端中映射为 `__attribute__((vector_size(...)))` 与 `restrict` |

---

## 6. 待用户拍板的决策点

1. **决策点 Q1（具名定宽类型 `Simd2<T>`..`Simd64<T>` 路线）**：
   - 采用 Swift 式的具名 2 的幂次通道类型 `Simd2<T>`、`Simd4<T>`、`Simd8<T>`、`Simd16<T>`、`Simd32<T>`、`Simd64<T>`（及对应 `SimdMask2..64`），**无需修改 EBNF 文法、无需为 6 个硬件常数引入复杂的常量泛型（Const Generics）系统**——是否同意？
2. **决策点 Q2（整数 SIMD 向量的算术运算符与溢出语义）**：
   - 浮点 `SimdN<f32/f64>` 直接支持 `+ - * /`；对于整数 `SimdN<i*/u*>`，有两个候选方案：
     - **候选 A（推荐，与 `core/01 §1.3` 显式回绕纪律一致）**：整数向量用显式方法 `.wrapping_add()` / `.saturating_add()`（不重载会让人联想到溢出检查的 `+`），保证语义 100% 明确且直映单条硬件指令；
     - **候选 B**：整数向量的 `+ - *` 直接定义为按模回绕（Wrapping），与标量的溢出故障区分开。
     倾向于哪一个？
3. **决策点 Q3（`uncheck` 围栏联动覆盖 `SimdN.load` / `store`）**：
   - 允许在 `uncheck(src, dst) { ... }` 内由区间证明器验证 `0 <= offset && offset + N <= len` 并静态剥离 `SimdN.load` / `store` 的边界检查——是否同意？

---

## 7. 独立评审意见（2026-10-30）

> 本节为评审记录，不是拍板结论。

### 7.1 结论

**显式 `std.simd` 方向可有条件采纳；自动向量化部分必须修改。**

### 7.2 阻断问题：不能用 `ivdep` 代替循环依赖证明

A3 可以证明特定借用路径之间不重叠，但不能证明循环本身没有携带依赖。例如：

```jenny fragment
out[i] = out[i - 1] + x[i]
```

输入输出不重叠并不消除对 `out` 上一轮写值的依赖。

`#pragma GCC ivdep` 是告诉编译器忽略假定向量依赖，不是普通“鼓励向量化”提示。提案在只有 A3＋边界证明时自动注入它，可能改变程序结果。必须删除该自动规则，只有在独立依赖分析证明安全后才能使用。

### 7.3 需要收窄或补齐的内容

1. `restrict` 只能由实际成立的借用证明导出，不能从“任何 `mut` 容器或切片” blanket 推出；A3 在全所有权路径上的静态独占与共享路径的运行期见证必须分开。
2. `Simd32<u8>.splat(...)`、`Simd8<f32>.splat(...)` 违反 [next/00](../next/00_syntax_and_control_flow.md) §2.2“表达式位置不写类型实参”。应改成声明处标注类型，再写 `Simd32.splat(...)`。
3. “单条指令”“100% 通用”应降为实现目标。掩码压缩、水平归约等并非在所有架构都有同构单指令。
4. 移位数量、浮点归约顺序、NaN／有符号零、FMA 舍入等语义还需明确。
5. `offset + N` 的边界证明应沿用现有溢出保守规则，避免先发生整数溢出再判断越界。

### 7.4 决策建议

- **Q1**：具名定宽类型可接受。
- **Q2**：推荐候选 A，整数继续使用显式 `wrapping_*`／`saturating_*`。
- **Q3**：可接受，但只扩展边界证明，不附带自动 `ivdep`。
