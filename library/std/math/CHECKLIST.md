# `std::math` 子域意图蓝图与四阶段 API 检查清单 (`std/math/CHECKLIST.md`)

> **所属层级**：Layer 1（确定性整数与 IEEE 754 `f64` 数学原语层，无副作用）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`int.jni`](./int.jni)、[`float.jni`](./float.jni)  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain math`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::math` 提供跨平台**逐位确定**的数值原语：
1. **`std::math::int`**：`i64` 的 `checked_` / `wrapping_` / `saturating_` 三族算术（溢出行为显式化，杜绝隐式回绕）、`pow` / `gcd` / `lcm` / `isqrt`、欧几里得取余以及位操作（前导 / 尾随零、`popcount`、循环移位）；
2. **`std::math::float`**：IEEE 754 binary64 `f64` 的取整、`sqrt`、NaN / 有限性判断与位模式互转，所有运算仅依赖 IEEE 754 要求正确舍入的操作，不引入平台相关的超越函数。

边界：全部纯函数（无 `effects`）；溢出、除零等前置条件一律通过 `requires` 或 `T?` / `T ! MathError` 暴露，不得 panic。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (进阶) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::math::int`** | [`int.jni`](./int.jni) | `12 / 12` ✅ | `8 / 8` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | **26 / 26** (`100.0%`) |
| **`std::math::float`** | [`float.jni`](./float.jni) | `10 / 10` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **20 / 20** (`100.0%`) |
| **子域合计** | **2 个模块** | **`22 / 22` (100%)** | **`14 / 14` (100% ✅)** | **`7 / 7` (100% ✅)** | **`3 / 3` (100% ✅)** | **`46 / 46` (`100.0%`)** |

---

## 3. `std::math::int` 四阶段 API 清单 (`26 / 26`)

### ✅ Stage 1：最小契约骨架 (`12 / 12` 已完成)
* `[x]` `checked_add(a: i64, b: i64) -> i64?` — *契约：`ensures` 溢出时返回 `none`，否则 `result == a + b`*
* `[x]` `checked_sub(a: i64, b: i64) -> i64?` — *契约：`ensures` 溢出时返回 `none`，否则 `result == a - b`*
* `[x]` `checked_mul(a: i64, b: i64) -> i64?` — *契约：`ensures` 溢出时返回 `none`，否则 `result == a * b`*
* `[x]` `wrapping_add(a: i64, b: i64) -> i64` — *契约：`ensures result == (a + b) mod 2^64`（二补码回绕）*
* `[x]` `wrapping_sub(a: i64, b: i64) -> i64` — *契约：`ensures result == (a - b) mod 2^64`*
* `[x]` `wrapping_mul(a: i64, b: i64) -> i64` — *契约：`ensures result == (a * b) mod 2^64`*
* `[x]` `saturating_add(a: i64, b: i64) -> i64` — *契约：`ensures` 溢出时钳制到 `i64::MIN` / `i64::MAX`*
* `[x]` `saturating_sub(a: i64, b: i64) -> i64` — *契约：`ensures` 溢出时钳制到 `i64::MIN` / `i64::MAX`*
* `[x]` `saturating_mul(a: i64, b: i64) -> i64` — *契约：`ensures` 溢出时钳制到 `i64::MIN` / `i64::MAX`*
* `[x]` `abs(x: i64) -> i64 ! MathError` — *契约：`requires x != i64::MIN else MathError.Overflow`，`ensures result >= 0`*
* `[x]` `signum(x: i64) -> i64` — *契约：`ensures result == -1 || result == 0 || result == 1`*
* `[x]` `min(a: i64, b: i64) -> i64` — *契约：`ensures result <= a && result <= b && (result == a || result == b)`*

### ✅ Stage 2：生产核心方法面补齐 (`8 / 8` 已完成)
* `[x]` `max(a: i64, b: i64) -> i64` — *契约：`ensures result >= a && result >= b && (result == a || result == b)`*
* `[x]` `clamp(x: i64, lo: i64, hi: i64) -> i64 ! MathError` — *契约：`requires lo <= hi else MathError.InvalidRange`，`ensures result >= lo && result <= hi`*
* `[x]` `pow(base: i64, exp: i64) -> i64 ! MathError` — *契约：`requires exp >= 0 else MathError.NegativeExponent`，结果溢出时 `MathError.Overflow`*
* `[x]` `gcd(a: i64, b: i64) -> i64 ! MathError` — *契约：`requires a != i64::MIN && b != i64::MIN else MathError.Overflow`，`ensures result >= 0`*
* `[x]` `lcm(a: i64, b: i64) -> i64 ! MathError` — *契约：结果溢出时 `MathError.Overflow`；`ensures result >= 0`*
* `[x]` `isqrt(x: i64) -> i64 ! MathError` — *契约：`requires x >= 0 else MathError.NegativeInput`，`ensures result * result <= x && (result + 1) * (result + 1) > x`*
* `[x]` `rem_euclid(a: i64, b: i64) -> i64 ! MathError` — *契约：`requires b != 0 else MathError.DivideByZero`，`ensures result >= 0 && result < abs(b)`*
* `[x]` `div_euclid(a: i64, b: i64) -> i64 ! MathError` — *契约：`requires b != 0 else MathError.DivideByZero`，`ensures a == result * b + rem_euclid(a, b)`*

### ✅ Stage 3：位操作 (`4 / 4` 已完成)
* `[x]` `leading_zeros(x: i64) -> i64` — *契约：`ensures result >= 0 && result <= 64`；`leading_zeros(0) == 64`*
* `[x]` `trailing_zeros(x: i64) -> i64` — *契约：`ensures result >= 0 && result <= 64`；`trailing_zeros(0) == 64`*
* `[x]` `popcount(x: i64) -> i64` — *契约：`ensures result >= 0 && result <= 64`*
* `[x]` `rotate_left(x: i64, n: i64) -> i64` — *契约：`ensures` 位模式循环左移 `n mod 64` 位，无信息丢失*

### ✅ Stage 4：对称补全与受检幂 (`2 / 2` 已完成)
* `[x]` `rotate_right(x: i64, n: i64) -> i64` — *契约：`ensures rotate_left(result, n) == x`*
* `[x]` `checked_pow(base: i64, exp: i64) -> i64?` — *契约：`requires exp >= 0`；`ensures` 溢出时返回 `none`*

---

## 4. `std::math::float` 四阶段 API 清单 (`20 / 20`)

### ✅ Stage 1：最小契约骨架 (`10 / 10` 已完成)
* `[x]` `f64_abs(x: f64) -> f64` — *契约：`ensures` 清除符号位，`result >= 0.0 || is_nan(result)`*
* `[x]` `f64_floor(x: f64) -> f64` — *契约：`ensures` 非 NaN 时 `result <= x && x - result < 1.0`*
* `[x]` `f64_ceil(x: f64) -> f64` — *契约：`ensures` 非 NaN 时 `result >= x && result - x < 1.0`*
* `[x]` `f64_round(x: f64) -> f64` — *契约：`ensures` 就近取整、中点远离零（half away from zero）*
* `[x]` `f64_trunc(x: f64) -> f64` — *契约：`ensures` 向零取整，`f64_abs(result) <= f64_abs(x)`*
* `[x]` `f64_sqrt(x: f64) -> f64` — *契约：IEEE 754 正确舍入；`x < 0.0` 时返回 NaN，`ensures` 非 NaN 结果 `>= 0.0`*
* `[x]` `f64_min(a: f64, b: f64) -> f64` — *契约：任一操作数为 NaN 时返回另一个；`ensures` 非 NaN 时 `result <= a && result <= b`*
* `[x]` `f64_max(a: f64, b: f64) -> f64` — *契约：任一操作数为 NaN 时返回另一个；`ensures` 非 NaN 时 `result >= a && result >= b`*
* `[x]` `is_nan(x: f64) -> bool` — *契约：`ensures result == (x != x)`*
* `[x]` `is_finite(x: f64) -> bool` — *契约：`ensures result == (!is_nan(x) && !is_infinite(x))`*

### ✅ Stage 2：位模式与符号操作 (`6 / 6` 已完成)
* `[x]` `to_bits(x: f64) -> u64` — *契约：`ensures` 返回 IEEE 754 binary64 位模式*
* `[x]` `from_bits(bits: u64) -> f64` — *契约：`ensures to_bits(result) == bits`（NaN 载荷保持）*
* `[x]` `is_infinite(x: f64) -> bool` — *契约：`ensures result == (x == INFINITY || x == -INFINITY)`*
* `[x]` `f64_signum(x: f64) -> f64` — *契约：`ensures` 非 NaN 时 `result == 1.0 || result == -1.0`（含 `±0.0`）*
* `[x]` `f64_clamp(x: f64, lo: f64, hi: f64) -> f64 ! MathError` — *契约：`requires lo <= hi && !is_nan(lo) && !is_nan(hi) else MathError.InvalidRange`*
* `[x]` `f64_copysign(mag: f64, sign: f64) -> f64` — *契约：`ensures f64_abs(result) == f64_abs(mag)` 且符号位取自 `sign`*

### ✅ Stage 3：比较与分解 (`3 / 3` 已完成)
* `[x]` `f64_fract(x: f64) -> f64` — *契约：`ensures` 有限输入时 `result == x - f64_trunc(x)`*
* `[x]` `total_cmp(a: f64, b: f64) -> i64` — *契约：IEEE 754 totalOrder；`ensures result == -1 || result == 0 || result == 1`，对 NaN 全序确定*
* `[x]` `f64_eq_bits(a: f64, b: f64) -> bool` — *契约：`ensures result == (to_bits(a) == to_bits(b))`*

### ✅ Stage 4：融合乘加 (`1 / 1` 已完成)
* `[x]` `f64_mul_add(a: f64, b: f64, c: f64) -> f64` — *契约：单次舍入的融合乘加 `a * b + c`，所有平台结果逐位一致*
