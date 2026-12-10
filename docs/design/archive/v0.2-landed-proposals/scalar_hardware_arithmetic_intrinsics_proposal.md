# P-42：标量不可替代硬件算术内建原语下沉（`scalars.jni`）与 C99 硬件指令真化提案

- **编号**：P-42
- **状态（2026-12-10 实施完成）**：🔎 **实施单 `T-20261210-std-found-2b-p42-hw-intrinsics` 自检通过，待独立验收**（已按拍板 `P42-Q1/Q2/Q3 = A` 同批切流 `scalars.jni`、`R02 §1.3`、`R17`、`builtins*.gen.ts`、中立别名层、`jrt` 与 C99 硬件内建）。 → **已验收（报告 2026-12-10_std_found_2b_p42_hw_intrinsics_acceptance.md）**
- **状态（2026-12-10 已整案拍板待落地）**：✅ **`v1.1` 已整案拍板（2026-12-10 用户按推荐全选 A：`P42-Q1 = A`、`P42-Q2 = A`、`P42-Q3 = A`），待 `Std-Found-2b` 单一切片原子切流落地**——承接 [`2026-12-08_std_foundation_remediation_plan.md`](../../../plan/2026-12-08_std_foundation_remediation_plan.md) §1.3（裁定三）与 §3.3（`Std-Found-2b`），按“硬件不可替代性”唯一准则将 4 组共 76 处标量方法下沉至 [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni)，并同批将 C99 后端既有位运算/受检算术升级为真硬件编译器内建指令。**现行规范卷（`R01`–`R17`）、`scalars.jni` 与编译器由 `Std-Found-2b` 同批切换，本修订仅落拍板结论。**
- **级别**：A 级语言变更（在 `library/builtin/scalars.jni` 既有标量原语上新增 4 组纯值内建方法；0 新关键字、0 新语法产生式、0 新编译期诊断码、0 新运行期故障名、0 新存储构造器）
- **优先级**：**P0（标准库第一批正式版 `std.math` / `std.rand` / `std.hash` / `std.time.Duration` 及二期 `std.str.parse_f64` 前置清障项 `Std-Found-2b`）**
- **建议实施阶段**：在主线 `M0.2.3` `C99-3` 与编译器泛型清障单 `Std-Found-2a` 合入后，由 **`Std-Found-2b` 单一切片原子切流落地**
- **关联规范与设计文档**：
  - 正式参考：[`R02` §1.3](../../specs/reference/02_type_system.md)、[`R03` §3.3（类型集约束）](../../specs/reference/03_traits_and_generics.md)、[`R17`](../../specs/reference/17_builtins_registry.md)
  - 协同计划与归档前序：[`2026-12-08_std_foundation_remediation_plan.md`](../../../plan/2026-12-08_std_foundation_remediation_plan.md) §3.3、[`P-01 v2.2`（32/64 位数据模型）](./target_abi_and_32_64_layout_proposal.md)、[`P-37`（`BG4`/`BG5` 标量底座前序）](../v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)

---

## 1. 背景、动机、“硬件不可替代性”定界准则与基线实测

### 1.1 问题背景与两类历史欠账

在标准库 `Orch-Std-4` 试水复盘（[`2026-12-08_std_pilot_problem_and_production_gap_analysis.md`](../../../tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md)）与编译器后端核查中，确认标量算术底座存在两类必须收口的欠账：

1. **四类真硬件算术能力在纯 `.jn` 安全代码中无法无损表达**：
   - **IEEE 754 单次融合乘加（FMA）与向偶数舍入**：在浮点线性插值 `lerp`、多项式霍纳求值（`expm1`/`ln_1p`）与高精度数值计算中，纯 `.jn` 写 `(self * a) + b` 会发生**两次舍入**，在抵消边界（如 $(1 + \varepsilon)(1 - \varepsilon) - 1$）直接损失全部有效位；而既有 `.round()` 为半整数远离零舍入，缺少 IEEE 754 默认无偏的半整数向偶数舍入（`roundTiesToEven`）；
   - **突破 64 位位宽天花板的全宽双字乘法与进位/借位链**：在 `u128` 仍受 `E0109` 门禁保护期间，纯 `.jn` 无法直接拿到 `u64 × u64 → 128-bit` 的高 64 位积（CPU `MUL r64 → RDX:RAX` / ARM64 `UMULH` 单指令直出），卡住 `std.rand` Lemire 无除法无偏区间采样、`std.hash` 高速乘法散列、`Duration` 纳秒换算以及 `std.str` Eisel-Lemire `parse_f64`；多字大整数加减亦缺进位/借位链原语（`ADC` / `SBB`）；
   - **单指令位序反转 `reverse_bits`**：现行 `scalars.jni` 已有 `swap_bytes`、`rotate_left`/`right`、`leading_zeros`、`trailing_zeros`、`count_ones`，唯独缺失与之对称的 `reverse_bits`（ARM64 单条 `RBIT` 指令 / Clang `__builtin_bitreverse*`，在 CRC、FFT 位逆序置换与位图算法中高频使用）；
   - **溢出标志直出算术族 `overflowing_*`**：现行仅有 `checked_* -> Self?`、`wrapping_* -> Self`、`saturating_* -> Self` 三族，缺少同时返回回绕值与硬件 `CF`/`OF` 溢出布尔位的 `overflowing_* -> (Self, bool)`——导致需要“溢出时记录标志并继续使用回绕低位”的算法被迫先调 `checked_*` 判空再调 `wrapping_*` 重复算两遍。
2. **现行 C99 后端对既有标量位运算仍发射软件移位循环**：
   - 核查 [`compiler/src/backend/c99/emit_builtin.ts`](../../../../compiler/src/backend/c99/emit_builtin.ts) L1439–L1541：当前 `count_ones`、`count_zeros`、`leading_zeros`、`trailing_zeros`、`leading_ones`、`trailing_ones`、`swap_bytes` 全部生成最多 64 步的 C `while` / `for` 逐位循环，`checked_add`/`sub` 生成多分支比较，尚未兑现真正的硬件指令映射。

### 1.2 “硬件不可替代性”唯一划线准则与明确排除清单

为防止编译器内建表无序膨胀，确立以下**唯一准入判据**：

- **下沉 `library/builtin/scalars.jni` 的充分必要条件**：当且仅当现代主流 CPU（x86-64 / ARM64 / RISC-V / WASM）拥有**单条专用指令、硬件进位/溢出标志寄存器（`CF`/`OF`）、双倍位宽乘积寄存器对（`RDX:RAX` / `UMULH`）或无限精度中间积单次舍入电路（FMA）**，使得纯 Jenny 代码在**数学精度**、**64 位位宽上限**或**稳定单指令代码生成**上无法替代；
- **明确不进 `scalars.jni` 的复合算术清单（留在 `std.math` 纯 `.jn` 类型集泛型层）**：
  - `div_euclid`、`rem_euclid`（CPU 无独立欧几里得除法指令，由 `/`、`%` 与符号修正 3 步构成）；
  - `midpoint`（无溢出公式 `(a & b) + ((a ^ b) >> 1)` 在 `clang -O2` 下已是 4 条无分支算术指令）；
  - `ilog2`、`is_power_of_two`、`next_power_of_two`（在 `leading_zeros` 与 `count_ones` 升级为真 `LZCNT`/`POPCNT` 后，纯 `.jn` 单行表达式即编译为 2～3 条寄存器指令）；
  - `gcd`、`lcm`、`checked_pow`（Binary GCD 基于真 `CTZ` 与快速幂循环，本就无单条 CPU 指令）。

### 1.3 当前 `develop` 基线（`da467a3a`）实测记录

在当前分支运行 `node compiler/src/jenny.ts check / run` 实测如下：

- **探针 B1（双次舍入精度损失实证）**：令 `a: f64 = 1.0 + f64.EPSILON`、`b: f64 = 1.0 - f64.EPSILON`，计算 `(a * b) + (-1.0)`，`jenny run` 实测结果为 **`0.0`**（因 `a * b = 1 - 2^-104` 先被舍入为 `1.0`，再加 `-1.0` 完全丢失尾数；真单次舍入 `a.mul_add(b, -1.0)` 精确结果应为 $-\varepsilon^2 = -2^{-104} \approx -4.930380657631324 \times 10^{-32}$）；
- **探针 B2（4 组方法未定义现状）**：对 `x.mul_add(2.0, 1.0)`、`x.widening_mul(y)`、`x.reverse_bits()`、`x.overflowing_add(y)` 执行 `check`，均报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（`内建类型 f64/u64/u16/i8 没有方法 ...`）。

---

## 2. A/B/C 三角取舍

1. **A（编码心智负担）**：**净降低**。方法命名与参数顺序 1:1 对齐 Rust 标准标量原语（`mul_add`、`round_ties_even`、`widening_mul`、`carrying_add`、`borrowing_sub`、`reverse_bits`、`overflowing_*`），与 `scalars.jni` 既有 `wrapping_*` / `saturating_*` / `checked_*` 构成无缺口的正交四件套，零新造概念，直接命中开发者与大模型高频先验。
2. **B（L0 形式化安全与双后端确定性）**：**100% 守恒**。全部新增方法均为无副作用纯值运算（$\varepsilon = \emptyset$，无 `! E`，永不触发运行期 `INTEGER_OVERFLOW` 故障）；C99 `__builtin_clz*`/`ctz*` 强制前置 `v == 0` 短路守卫消除 C 未定义行为；`jrt` 以 `BigInt` 精确实现 IEEE 754 单次舍入 `fma`，保证 `jrt ↔ C99` 32/64 位双后端 0 ULP 逐位一致。
3. **C（实现期零成本，指标为目标值待实测）**：在支持对应扩展的硬件目标上，位计数、字节序/位序反转、旋转、溢出加减乘、64×64 全宽乘法与 FMA 全部由 C 编译器直接折叠为 1～3 条原生寄存器指令（消除 64 步移位循环，具体吞吐提升为**目标值（待实测）**）。

---

## 3. 完整语义与双后端实现规范

### 3.1 组 1：IEEE 754 浮点单次融合乘加与向偶数舍入（`f32`、`f64` → 4 处声明）

在 [`library/builtin/scalars.jni`](../../../../library/builtin/scalars.jni) 的 `impl f32` 与 `impl f64` 中各新增 2 个方法（自动纳入 `Float` 类型集）：

```jenny_decl fragment
// impl f32（impl f64 对应将 f32 换为 f64）
pub fn mul_add(self, a: f32, b: f32) -> f32
pub fn round_ties_even(self) -> f32
```

1. **`mul_add(self, a, b) -> Self`（IEEE 754-2008 `fusedMultiplyAdd`）**：
   - **精确语义**：计算 $(self \times a) + b$，其中中间乘积 $self \times a$ 以**无限精度**计算，仅在加上 $b$ 后按 IEEE 754 默认 `roundTiesToEven` 模式执行 **1 次舍入**；
   - **特殊值契约**（严格对齐 IEEE 754 / C99 `fma` / `fmaf`）：
     - 若 $\{self, a\} = \{0, \pm\infty\}$（即 $0 \times \pm\infty + b$ 或 $\pm\infty \times 0 + b$），不论 $b$ 为何值（含 `NaN`），一律返回静默 `NaN`；
     - 其余任一输入为 `NaN` 时返回静默 `NaN`；
     - 若 $self \times a$ 为 $+\infty$ 且 $b = -\infty$（或相反），返回静默 `NaN`；
     - 精确和为 $0$ 时的符号位按 IEEE 754 加法零符号规则确定（两个 $-0.0$ 相加得 $-0.0$，异号等值抵消在 `roundTiesToEven` 下得 $+0.0$）。
   - **双后端 0 ULP 同构实现**：
     - **C99 后端**：直接调用 `<math.h>` 的 `fma(self, a, b)`（`f64`）与 `fmaf(self, a, b)`（`f32`）；
     - **`jrt` 参考执行器**：严禁使用 `self * a + b` 近似！在 `compiler/runtime/jrt.ts` 中实现精确 `ieeeFma64` / `ieeeFma32`：拆解输入符号、阶码与隐含位尾数为 `BigInt`，将精确乘积尾数与加数 $b$ 对齐至公共二进制阶码后相加，提取目标有效位（53 位 / 24 位）、保护位（guard）、舍入位（round）与粘滞或位（sticky = 低位全或）执行严格 `roundTiesToEven` 与次正规数（subnormal）下溢/上溢封装，确保与 C99 `fma`/`fmaf` 达到 **0 ULP 逐位一致**。
2. **`round_ties_even(self) -> Self`（IEEE 754 `roundToIntegralTiesToEven`）**：
   - **精确语义**：舍入到最接近的浮点整数；当输入恰好处于两个相邻整数正中间（$|x - \lfloor x \rfloor| = 0.5$）时，**舍入到最低有效整数位为偶数的那一侧**（如 `2.5.round_ties_even() == 2.0`、`3.5.round_ties_even() == 4.0`、`(-2.5).round_ties_even() == -2.0`）；
   - **零符号与特殊值**：`NaN`、`±Inf`、`±0.0` 原样返回；处于 $(-0.5, -0.0)$ 区间的负数（含 $-0.5$ 向偶数 $0$ 舍入）保留负号返回 **`-0.0`**（与既有 `.round()` 对 $(-0.5, -0.0)$ 保留 `-0.0` 一致）；
   - **双后端实现**：C99 调用 `<math.h>` `nearbyint` / `nearbyintf`（默认 `FE_TONEAREST` 下单指令向偶数舍入且不污染 `FE_INEXACT`）；`jrt` 按 `|x| >= 2^52`（`f64`）/ `2^23`（`f32`）直返原值、其余区间精确比对 `|x| - floor(|x|)` 与 `0.5` 及奇偶性并 `copysign` 保留符号位。

---

### 3.2 组 2：无符号全宽双字乘法与进位/借位算术（`u8`、`u16`、`u32`、`u64` → 12 处声明）

在 `impl u8`、`impl u16`、`impl u32`、`impl u64` 中各新增 3 个方法（经 `@builtin(target_alias)` 自动生成 `usize` 对应方法，并纳入 `UnsignedInt` 类型集）：

```jenny_decl fragment
// impl u64（u8 / u16 / u32 同构替换对应定宽类型；usize 经 target_alias 映射为 (usize, usize) / (usize, bool)）
pub fn widening_mul(self, rhs: u64) -> (u64, u64)
pub fn carrying_add(self, rhs: u64, carry: bool) -> (u64, bool)
pub fn borrowing_sub(self, rhs: u64, borrow: bool) -> (u64, bool)
```

1. **`widening_mul(self, rhs: Self) -> (Self, Self)`**：
   - 设类型位宽为 $N \in \{8, 16, 32, 64\}$，精确无符号数学乘积为 $P = self \times rhs \in [0, (2^N - 1)^2]$；
   - 返回二元组 **`(low, high)`**（与目标平台大小端序无关的固定逻辑分量序：`.p0 = P mod 2^N = self.wrapping_mul(rhs)`，`.p1 = \lfloor P / 2^N \rfloor`；对齐 Rust `widening_mul`）；
   - **C99 实现**：`u8`/`u16`/`u32` 分别提升至 `uint16_t`/`uint32_t`/`uint64_t` 单次相乘拆分高低半字；`u64` 在 `#if defined(__SIZEOF_INT128__)` 下直发 `(__uint128_t)a * (__uint128_t)b`（x86-64 单条 `mulq`、ARM64 `mul` + `umulh`），在 32 位目标无 `__int128` 时调用 `runtime/c99` 内联无分支 32×32→64 四乘拼装函数 `__jn_u64_widening_mul(a, b, &hi)`。
2. **`carrying_add(self, rhs: Self, carry: bool) -> (Self, bool)`**：
   - 计算精确数学和 $S = self + rhs + (1 \text{ if } carry \text{ else } 0) \in [0, 2^{N+1} - 1]$；
   - 返回 `(S mod 2^N, S >= 2^N)`（`.p0` 为低 $N$ 位回绕和，`.p1` 为向第 $N$ 位的进位输出 `carry_out`）。
3. **`borrowing_sub(self, rhs: Self, borrow: bool) -> (Self, bool)`**：
   - 计算精确数学差 $D = self - rhs - (1 \text{ if } borrow \text{ else } 0) \in [-2^N, 2^N - 1]$；
   - 返回 `((D + 2^{N+1}) mod 2^N, D < 0)`（`.p0` 为低 $N$ 位模回绕差，`.p1` 为是否发生借位 `borrow_out`）。

---

### 3.3 组 3：全整数位序反转（`i8`..`i64`、`u8`..`u64` → 8 处声明）

在**全部 8 个定宽整数**（含 8 位 `i8`/`u8`，经 `target_alias` 覆盖 `isize`/`usize`，完整闭合 `SignedInt`、`UnsignedInt`、`Int` 三个类型集）中各新增 1 个方法：

```jenny_decl fragment
// impl i8 .. impl u64（共 8 个宿主块）
pub fn reverse_bits(self) -> Self   // 各具体块写对应标量类型如 -> i8, -> u64
```

- **精确语义**：将该 $N$ 位整数的二进制补码位表示首尾完全镜像反转——原第 $k$ 位（$0 \le k < N$）移至第 $N - 1 - k$ 位（如 `u8 { 0b10110000 }.reverse_bits() == u8 { 0b00001101 }`，`i8 { -128 }.reverse_bits() == i8 { 1 }`）；
- **C99 实现**：先转为同宽无符号类型 `uT`，`#if defined(__clang__)` 直发 `__builtin_bitreverse8/16/32/64`（ARM64 映射单条 `RBIT` 指令），GCC / 标准 C99 回退 $O(1)$ 无分支分治位掩码交换，最后转回目标 `cT`。

---

### 3.4 组 4：溢出标志直出算术族 `overflowing_*`（全整数 → 52 处声明）

补齐与既有 `wrapping_*`、`saturating_*`、`checked_*` 对称的第四族算术原语：

1. **全体 8 个定宽整数（`i8`..`i64`、`u8`..`u64`，覆盖 `isize`/`usize` 及 `Int` 类型集，共 $8 \times 6 = 48$ 处）**：
   ```jenny_decl fragment
   pub fn overflowing_add(self, rhs: T) -> (T, bool)
   pub fn overflowing_sub(self, rhs: T) -> (T, bool)
   pub fn overflowing_mul(self, rhs: T) -> (T, bool)
   pub fn overflowing_neg(self) -> (T, bool)
   pub fn overflowing_shl(self, rhs: u32) -> (T, bool)
   pub fn overflowing_shr(self, rhs: u32) -> (T, bool)
   ```
   - `overflowing_add` / `sub` / `mul`：`.p0` 恒等于 `self.wrapping_add/sub/mul(rhs)`，`.p1` 为精确数学结果是否越出类型 `T` 可表示范围 `[T.MIN, T.MAX]`（即 `!self.checked_add/sub/mul(rhs).is_some()`）；
   - `overflowing_neg`：
     - 有符号整数：仅 `self == T.MIN` 时溢出返回 `(T.MIN, true)`，其余返回 `(-self, false)`；
     - 无符号整数（与现行 `u8..u64` 的 `wrapping_neg` / `checked_neg` 严格一致）：`self == 0` 返回 `(0, false)`，`self != 0` 返回 `(self.wrapping_neg(), true)`；
   - `overflowing_shl` / `shr`（移位量形参类型维持与现行 `wrapping_shl` / `checked_shl` 一致的定宽 `u32`）：`.p0` 恒等于 `self.wrapping_shl/shr(rhs)`（按 `rhs & (BITS - 1)` 掩码移位，有符号 `shr` 为算术右移、无符号 `shr` 为逻辑右移），`.p1` 当且仅当 `rhs >= T.BITS.as<u32>()` 时为 `true`。
2. **4 个有符号定宽整数专属（`i8`、`i16`、`i32`、`i64`，覆盖 `isize` 及 `SignedInt` 类型集，共 4 处）**：
   ```jenny_decl fragment
   pub fn overflowing_abs(self) -> (T, bool)
   ```
   - 仅当 `self == T.MIN` 时溢出返回 `(T.MIN, true)`，其余返回 `(|self|, false)`（与现行 `checked_abs` / `wrapping_abs` 严格配对）。

---

### 3.5 同批 C99 后端既有标量内建硬件指令真化（零表面变更）

在同一实施切片（`Std-Found-2b`）中，将 [`compiler/src/backend/c99/emit_builtin.ts`](../../../../compiler/src/backend/c99/emit_builtin.ts) L1439–L1541 既有标量方法的软件循环升级为 GCC / Clang 硬件内建（保留 `#else` 标准 C99 无 UB 回退，兼容任意符合 ISO C99 的编译器）：

| 内建方法族 | GCC / Clang 硬件映射（**防 UB 约束**） | 典型目标机器指令 |
| :--- | :--- | :--- |
| `count_ones` / `count_zeros` | `bits <= 32` 用 `__builtin_popcount((uint32_t)(uT)v)`；`64` 位用 `__builtin_popcountll((uint64_t)v)`（`count_zeros = bits - count_ones`） | `POPCNT` / `CNT` |
| `leading_zeros` / `leading_ones` | **必须前置 `v == 0u ? bits : ...` 短路守卫**（因 `__builtin_clz*(0)` 在 C 中是未定义行为！）；`bits < 32` 用 `__builtin_clz((uint32_t)(uT)v) - (32 - bits)`，`32` 位用 `__builtin_clz`，`64` 位用 `__builtin_clzll`；`leading_ones(v) ≡ leading_zeros((uT)~v)` | `LZCNT` / `BSR` / `CLZ` |
| `trailing_zeros` / `trailing_ones` | **同样强制前置 `v == 0u ? bits : ...` 短路守卫**；`<= 32` 位用 `__builtin_ctz((uint32_t)(uT)v)`，`64` 位用 `__builtin_ctzll`；`trailing_ones(v) ≡ trailing_zeros((uT)~v)` | `TZCNT` / `BSF` / `CTZ` |
| `swap_bytes`（16/32/64 位） | `__builtin_bswap16` / `__builtin_bswap32` / `__builtin_bswap64` | `BSWAP` / `REV` |
| `rotate_left` / `rotate_right` | Clang `__builtin_rotateleft{8,16,32,64}` / `right*`；GCC 采用无分支掩码移位 `(uT)((v << (n & (bits-1))) \| (v >> ((-n) & (bits-1))))`（GCC 自动识别折叠为单条旋转指令，消除原 `n == 0u ?` 分支） | `ROL` / `ROR` |
| `checked_{add,sub,mul}` & `overflowing_{add,sub,mul}` | `#if defined(__GNUC__) \|\| defined(__clang__)` 统一走类型泛化 `__builtin_add_overflow(a, b, &__r)` / `sub` / `mul`：一次指令同时拿回绕结果 `__r` 与布尔溢出位 | `ADD`/`SUB`/`IMUL` + `SETO`/`SETC` |

---

### 3.6 `target_alias` 与类型集泛型元组返回 `(Self, Self)` / `(Self, bool)` 三端闭环要求

本次是 `scalars.jni` 首次在标量方法上引入**含宿主自身类型的二元组返回** `(uN, uN)` 与 `(T, bool)`。代码核查已提前定位出 **4 处必须同步打通的联动点**（实施时须逐项核验并通过 32/64 位双后端测试）：

1. **`compiler/src/sema/builtin_target_alias.ts`（`mapTargetAliasType` 递归扩展）**：
   - 现行 [`builtin_target_alias.ts:51-59`](../../../../compiler/src/sema/builtin_target_alias.ts) 仅处理裸类型名 `u64` 与可空 `u64?`，不递归展开元组字符串 `"(u64, u64)"` / `"(i64, bool)"`！
   - 必须扩展 `mapTargetAliasType`（及 `builtin_index.ts` 的预解析 AST 类型映射）递归映射元组各分量类型，使 `usize.widening_mul` 在 64 位与 32 位下均精确映射为 **`(usize, usize)`**，`isize`/`usize` 的 `overflowing_*` / `carrying_add` / `borrowing_sub` 精确映射为 **`(isize, bool)`** / **`(usize, bool)`**。
2. **`compiler/src/verify/decl_check/`（类型集候选签名一致性还原）**：
   - 在 `<T: UnsignedInt>` / `<T: Int>` / `<T: SignedInt>` 内调用 `x.widening_mul(y)` 或 `x.overflowing_add(y)` 时，候选方法签名比对须递归将返回元组分量中的候选类型 $\tau_i$ 还原为类型形参 `T`，推导结果类型为 `(T, T)` 或 `(T, bool)`，零误报 `E0345`。
3. **`compiler/src/backend/js/gen.ts`（字典传递模式下元组槽位动态定型）**：
   - 类型集接收者 `x: T` 调用返回 `(T, T)` / `(T, bool)` 的内建方法时，按真实返回元组结构结合运行期候选见证/字典类型构造 `jrt` 元组值（避免将整颗元组误 `coerce` 为标量 `__td.T`）。
4. **`compiler/src/backend/lower/mono.ts` & `backend/c99/emit_builtin.ts`（单态化元组返回发射）**：
   - 单态化后将 `(T, T)` / `(T, bool)` 按 `ctx.lowerLayout(resTy)` 发射为标准 C99 二元组结构体赋值 `{ .p0 = ..., .p1 = ... }`，支持直接字段访问 `.p0`/`.p1` 与 `val (lo, hi) = a.widening_mul(b)` 元组模式解构。

---

## 4. 正反例实测对照表（现状 vs 落地后）

| 编号 | 用例代码摘要 | 现行基线实测（`develop @ da467a3a`） | 本提案落地后预期行为（检查器 / `jrt` & C99 64/32 位） |
| :-: | :--- | :--- | :--- |
| **C-01** | `val a = 1.0 + f64.EPSILON; val b = 1.0 - f64.EPSILON; a.mul_add(b, -1.0)` | ❌ `check` 报 `E0339`（手写 `(a * b) + (-1.0)` 双次舍入得 `0.0`） | ✅ 零诊断通过，`jrt` 与 C99 双后端逐位相等返回精确 $-\varepsilon^2 = -2^{-104}$（`!= 0.0`） |
| **C-02** | `(2.5).round_ties_even()` vs `(3.5).round_ties_even()` vs `(-0.4).round_ties_even()` | ❌ `check` 报 `E0339` | ✅ 零诊断通过，依次返回 `2.0`、`4.0` 与负零 `-0.0`（`is_sign_negative() == true`） |
| **C-03** | `val (lo, hi) = u64.MAX.widening_mul(u64.MAX)` | ❌ `check` 报 `E0339` | ✅ 零诊断通过，`lo == 1`、`hi == u64.MAX - 1`（`0xFFFFFFFFFFFFFFFE`），64 位与 `--target-bits=32` 结果逐位一致 |
| **C-04** | `u8.MAX.carrying_add(u8 { 1 }, true)` 与 `u8 { 0 }.borrowing_sub(u8 { 0 }, true)` | ❌ `check` 报 `E0339` | ✅ 零诊断通过，前者返回 `(u8 { 1 }, true)`，后者返回 `(u8 { 255 }, true)` |
| **C-05** | `fn rev_any<T: Int>(x: T) -> T { return x.reverse_bits() }`，传 `u8 { 0b10110000 }` 与 `isize { 1 }` | ❌ `check` 报 `E0339` | ✅ 泛型定义处与 10 种整数实例化全绿，`u8` 得 `0b00001101`，64 位 `isize { 1 }` 得 `isize.MIN`（32 位得 `-2147483648`） |
| **C-06** | `i8.MAX.overflowing_add(i8 { 1 })`、`u8 { 5 }.overflowing_neg()`、`i8.MIN.overflowing_abs()` | ❌ `check` 报 `E0339` | ✅ 零诊断通过，依次返回 `(i8.MIN, true)`、`(u8 { 251 }, true)`、`(i8.MIN, true)`，不触发 `INTEGER_OVERFLOW` 故障 |
| **C-07** | 对有符号整数调 `i64 { 3 }.widening_mul(i64 { 4 })` 或对无符号调 `u32 { 5 }.overflowing_abs()` | ❌ `check` 报 `E0339` | ❌ 仍静态报 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（`widening_mul` 严格限 `UnsignedInt`，`overflowing_abs` 严格限 `SignedInt`） |
| **C-08** | 在 `<T: UnsignedInt>` 泛型内调 `val (lo, hi): (T, T) = a.widening_mul(b)` 并以 `usize` 实例化（64 位 + 32 位） | ❌ `check` 报 `E0339` | ✅ `builtin_target_alias.ts` 元组映射生效，`check`、`jrt`、C99 64 位与 32 位四端全绿 |

---

## 5. 落地触点清单

| 类别 | 触点文件 / 目录 | 变更内容说明 |
| :--- | :--- | :--- |
| **内建蓝图真值源与生成物** | `library/builtin/scalars.jni`<br>`compiler/src/sema/builtin_target_alias.ts`<br>`compiler/src/sema/builtin_index.ts`<br>`compiler/src/sema/builtins.gen.ts` *(生成)*<br>`compiler/src/sema/builtins_ast.gen.ts` *(生成)*<br>[`R17`（`17_builtins_registry.md`）](../../specs/reference/17_builtins_registry.md) *(生成表)* | 1. `scalars.jni` 方法文档表与声明区新增 4 组共 **76** 处方法声明（`E26` 方法总数 `564 → 640`）；<br>2. 扩展 `builtin_target_alias.ts` 与 `builtin_index.ts` 支持元组返回类型 `(T0, T1)` 的 `isize`/`usize` 32/64 位递归映射并补齐对称性单测；<br>3. 运行 `node src/jenny.ts builtin-sync` 刷新生成物与 `R17` 表。 |
| **正式规范正文** | [`R02` §1.3](../../specs/reference/02_type_system.md) | 同步补齐标量算术四族（`wrapping_*` / `saturating_*` / `checked_*` / `overflowing_*`）、无符号全宽/进借位算术（`widening_mul` / `carrying_add` / `borrowing_sub`）、`reverse_bits` 及浮点 `mul_add` / `round_ties_even` 的语义说明。 |
| **检查器与 `jrt` 参考后端** | `compiler/src/verify/decl_check/`<br>`compiler/src/backend/js/gen.ts`<br>`compiler/runtime/jrt.ts` | 1. 核验并打通类型集 `<T: Int>` / `<T: UnsignedInt>` / `<T: SignedInt>` / `<T: Float>` 下元组返回含 `Self` 分量的候选签名归一与 `gen.ts` 动态字典定型；<br>2. `jrt.ts` 实现 `BigInt` 精确单次舍入 `fma`（`f32`/`f64`）、`round_ties_even`、`widening_mul`、`carrying_add`、`borrowing_sub`、`reverse_bits` 与 `overflowing_*`。 |
| **C99 降级与原生后端** | `compiler/src/backend/lower/mono.ts`<br>`compiler/src/backend/c99/emit_builtin.ts`<br>`runtime/c99/` | 1. `emit_builtin.ts` 将既有位计数/字节反转/旋转/受检加减乘升级为 GCC/Clang `__builtin_*`（含 `v == 0` 防 UB 守卫 + 标准 C99 回退）；<br>2. 发射新增 4 组原语 C99 代码（含 `runtime/c99` 32 位目标 `__jn_u64_widening_mul` 内联辅助函数）。 |
| **测试、差分与知识包** | `compiler/tests/sema/`、`compiler/tests/c99/`<br>`compiler/tests/spec_corpus/`<br>`.agents/skills/jenny-coding/` | 新增全 10 整数 + 2 浮点极值网格、FMA 双舍入鉴别探针、类型集泛型实例化与 `jrt ↔ C99`（64 位 + 32 位）差分测试；同步在 `Std-Found-5` 刷新 `jenny-coding` Skill。 |

---

## 6. 实施拆分

本提案范围高度内聚、零语法/诊断码变更，**不拆分多步，由 `Std-Found-2b` 单一切片一次性同批落地**（前置依赖：主线 `C99-3` 收官与 `Std-Found-2a` 类型集泛型基础缺口清零）。

---

## 7. 回测反查（对照 [`regression_catalog.md`](../../specs/tests/regression_catalog.md) §2）

- 触及 [`library/builtin/scalars.jni` / `R17`](../../specs/reference/17_builtins_registry.md) 与 [`R02` §1.3](../../specs/reference/02_type_system.md)：反查公理 **`A1`、`A4`、`A12`**，必跑 **`E9`（`builtins` 与 `target_alias` 单测）、`E15`（`spec_audit` `R02`/`R17` 零债核验）、`E16`（规范语料）、`E23`、`E25`、`E26`（`builtin-check`）、`E28`（类型矩阵）、`E42`（`formal_check.ts`）**；
- 触及 C99 后端 `emit_builtin.ts` 与 `runtime/c99/`：必跑 **`E48`（C99 runtime 64/32 位）、`E49`（ABI 布局）、`E50`（`jrt ↔ C99` 64/32 位黄金事件流与数值逐位差分，重点核验 `v == 0` 的 `clz`/`ctz` UBSan 零报警及 FMA 0 ULP 一致性）**。

---

## 8. 拍板结论总表（2026-12-10 用户按推荐全选 A，已定案）

| 编号 | 议题 | 备选方案与推荐建议 | 拍板结论（2026-12-10） |
| :-: | :--- | :--- | :--- |
| **`P42-Q1`** | **`widening_mul` 返回元组的低/高位分量顺序** | • **方案 A（推荐）**：返回 **`(low, high)`**（`.p0` 为低 $N$ 位回绕积，`.p1` 为高 $N$ 位进位积），与平台字节序解耦，1:1 对齐 Rust `u64::widening_mul -> (u64, u64)` 与清障计划 §3.3。<br>• **方案 B**：返回 `(high, low)`。 | **✅ 选 A**：返回 `(low, high)` |
| **`P42-Q2`** | **有符号整数是否同步增加 `widening_mul` / `carrying_add` / `borrowing_sub`** | • **方案 A（推荐）**：**仅在无符号整数（`u8`..`u64`、`usize`、`UnsignedInt`）上提供**（与 Rust 现行稳定设计和硬件多字大整数习惯一致：多字算术的低字与借位链本质为无符号字，有符号全宽乘在需要时可通过 `.unsigned_abs()` + 符号异或无损合成，保持内建表精简）。<br>• **方案 B**：有符号整数也增加返回 `(iN, uN)` 或 `(iN, iN)` 的有符号全宽乘。 | **✅ 选 A**：仅在无符号整数（`u8`..`u64`、`usize`、`UnsignedInt`）上提供 |
| **`P42-Q3`** | **`reverse_bits` 是否覆盖 `i8` / `u8` 单字节整数** | • **方案 A（推荐）**：**覆盖全部 8 个定宽整数（含 `i8`、`u8`，共 10 个整数类型）**——虽然单字节无需 `swap_bytes`，但 8 比特内部镜像反转（`0b10110000 → 0b00001101`）是真实位运算，且全覆盖能保证 `<T: Int>` / `<T: UnsignedInt>` 泛型内可直接统一调用 `x.reverse_bits()` 不因 `u8`/`i8` 缺方法报 `E0339`。<br>• **方案 B**：像 `swap_bytes` 一样排除 `i8`/`u8`。 | **✅ 选 A**：覆盖含 `i8`/`u8` 的全部 10 个整数类型（4 组总计 76 处方法声明） |
