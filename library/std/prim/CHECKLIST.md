# `std::prim` 子域意图蓝图与四阶段 API 检查清单 (`std/prim/CHECKLIST.md`)

> **所属层级**：Layer 0（基础标量类型 `i8..i128` / `u8..u128` / `isize` / `usize` / `f16` / `f32` / `f64` / `bool` / `char` 的边界常量、窄化转换、字节序与标量方法底座，零上层依赖）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：`limits.jni`、`cast.jni`、`endian.jni`、`scalar.jni`  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain prim`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::prim` 将《模块二：基础类型系统与代数数据类型》（[`02_types_and_adt.md`](../../../docs/design/specs/02_types_and_adt.md) §1.1）中的 **19 种基础标量类型** 白盒化为可审计、可证明的标准库契约底座，并与 `std::math`（纯数值算法）及 `std::str::chars`（UTF-8 文本字符流）严格正交：
1. **位宽边界与范围判定（`std::prim::limits`）**：提供 `i8`/`u8`/`i16`/`u16`/`i32`/`u32`/`i64`/`u64`/`isize`/`usize`/`f32`/`f64` 的精确极值常量、位宽查询与区间包含谓词（`in_range_u8` 等），消除 LLM 在编写 `requires` 契约时手写魔法十六进制数导致的越界幻觉；
2. **受检窄化与跨符号转换（`std::prim::cast`）**：Jenny 编译期自动放行 **100% 零精度损失的同符号拓宽转换**（如 `u8 -> u16 -> u32 -> u64`、`i8 -> i16 -> i32 -> i64`、`f32 -> f64`），而所有存在截断或符号翻转风险的窄化转换（Narrowing / Sign Cast）统一收口至 `std::prim::cast` 的 `try_*`（溢出返回 `CastError`）、`sat_*`（饱和钳制）与 `trunc_*`（显式低位截断）；
3. **端序与字节数组互转（`std::prim::endian`）**：提供 `u16`/`u32`/`u64`/`i16`/`i32`/`i64`/`f32`/`f64` 的字节序翻转（`bswap_*`）与小端/大端定长字节数组（`[2]u8` / `[4]u8` / `[8]u8`）零拷贝互转；
4. **布尔、字节与标量位级原语（`std::prim::scalar`）**：提供 `bool` 代数组合、`u8` 半字节（Nibble）十六进制编解码、`char` 与 `u32` Unicode 标量值（排除 `0xD800..0xDFFF` 代理区）互转以及位反转原语。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/Trait) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::prim::limits`** | [`limits.jni`](./limits.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **17 / 17** (`100.0%`) |
| **`std::prim::cast`** | [`cast.jni`](./cast.jni) | `10 / 10` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **20 / 20** (`100.0%`) |
| **`std::prim::endian`** | [`endian.jni`](./endian.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **17 / 17** (`100.0%`) |
| **`std::prim::scalar`** | [`scalar.jni`](./scalar.jni) | `8 / 8` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **15 / 15** (`100.0%`) |
| **子域合计** | **4 个模块** | **`34 / 34` (100% ✅)** | **`20 / 20` (100% ✅)** | **`11 / 11` (100% ✅)** | **`4 / 4` (100% ✅)** | **`69 / 69` (`100.0%`)** |

---

## 3. `std::prim::limits` 四阶段 API 清单 (`17 / 17`)

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `i8_min() -> i64` — *契约：`ensures result == -128`（纯函数）*
* `[x]` `i8_max() -> i64` — *契约：`ensures result == 127`（纯函数）*
* `[x]` `u8_max() -> i64` — *契约：`ensures result == 255`（纯函数）*
* `[x]` `i16_min() -> i64` — *契约：`ensures result == -32768`（纯函数）*
* `[x]` `i16_max() -> i64` — *契约：`ensures result == 32767`（纯函数）*
* `[x]` `u16_max() -> i64` — *契约：`ensures result == 65535`（纯函数）*
* `[x]` `i32_min() -> i64` — *契约：`ensures result == -2147483648`（纯函数）*
* `[x]` `i32_max() -> i64` — *契约：`ensures result == 2147483647`（纯函数）*

### 🟢 Stage 2：32/64 位无符号上限与位宽范围判定 (`5 / 5` 已完成 ✅)
* `[x]` `u32_max() -> i64` — *契约：`ensures result == 4294967295`（纯函数）*
* `[x]` `in_range_i8(x: i64) -> bool` — *契约：`ensures result == (x >= -128 && x <= 127)`*
* `[x]` `in_range_u8(x: i64) -> bool` — *契约：`ensures result == (x >= 0 && x <= 255)`*
* `[x]` `in_range_i16(x: i64) -> bool` — *契约：`ensures result == (x >= -32768 && x <= 32767)`*
* `[x]` `in_range_i32(x: i64) -> bool` — *契约：`ensures result == (x >= -2147483648 && x <= 2147483647)`*

### 🟢 Stage 3：64 位极值与 IEEE 754 浮点机器精度常量 (`3 / 3` 已完成 ✅)
* `[x]` `in_range_u16(x: i64) -> bool` — *契约：`ensures result == (x >= 0 && x <= 65535)`*
* `[x]` `in_range_u32(x: i64) -> bool` — *契约：`ensures result == (x >= 0 && x <= 4294967295)`*
* `[x]` `f64_epsilon() -> f64` — *契约：返回 IEEE 754 binary64 `2^-52` 机器精度常量，`ensures result > 0.0 && 1.0 + result != 1.0`*

### 🟢 Stage 4：平台字长位宽与 128 位边界描述符 (`1 / 1` 已完成 ✅)
* `[x]` `target_usize_bits() -> i64` — *契约：Native 64 位目标返回 `64`，Wasm32 目标返回 `32`；`ensures result == 32 || result == 64`*

---

## 4. `std::prim::cast` 四阶段 API 清单 (`20 / 20`)

### 🟢 Stage 1：最小契约骨架 (`10 / 10` 已完成 ✅)
* `[x]` `try_i64_to_i8(x: i64) -> i8 ! CastError` — *契约：`requires x >= -128 && x <= 127 else CastError.OutOfRange`，`ensures result == x`*
* `[x]` `try_i64_to_u8(x: i64) -> u8 ! CastError` — *契约：`requires x >= 0 && x <= 255 else CastError.OutOfRange`，`ensures result == x`*
* `[x]` `try_i64_to_i16(x: i64) -> i16 ! CastError` — *契约：`requires x >= -32768 && x <= 32767 else CastError.OutOfRange`，`ensures result == x`*
* `[x]` `try_i64_to_u16(x: i64) -> u16 ! CastError` — *契约：`requires x >= 0 && x <= 65535 else CastError.OutOfRange`，`ensures result == x`*
* `[x]` `try_i64_to_i32(x: i64) -> i32 ! CastError` — *契约：`requires x >= -2147483648 && x <= 2147483647 else CastError.OutOfRange`，`ensures result == x`*
* `[x]` `try_i64_to_u32(x: i64) -> u32 ! CastError` — *契约：`requires x >= 0 && x <= 4294967295 else CastError.OutOfRange`，`ensures result == x`*
* `[x]` `try_i64_to_usize(x: i64) -> usize ! CastError` — *契约：`requires x >= 0 else CastError.NegativeToUnsigned`*
* `[x]` `sat_i64_to_u8(x: i64) -> u8` — *契约：小于 `0` 钳制为 `0`，大于 `255` 钳制为 `255`；`ensures result >= 0 && result <= 255`*
* `[x]` `sat_i64_to_i32(x: i64) -> i32` — *契约：超出 `i32` 范围时钳制到 `i32_min()` / `i32_max()`*
* `[x]` `trunc_i64_to_u8(x: i64) -> u8` — *契约：显式保留最低 8 位 `x & 0xFF`，`ensures result >= 0 && result <= 255`*

### 🟢 Stage 2：低位截断与浮点-整数受检互转 (`6 / 6` 已完成 ✅)
* `[x]` `trunc_i64_to_u16(x: i64) -> u16` — *契约：显式保留最低 16 位 `x & 0xFFFF`*
* `[x]` `trunc_i64_to_u32(x: i64) -> u32` — *契约：显式保留最低 32 位 `x & 0xFFFFFFFF`*
* `[x]` `try_u64_to_i64(x: u64) -> i64 ! CastError` — *契约：最高位为 `1` 时报 `CastError.OutOfRange`，`ensures result >= 0`*
* `[x]` `try_f64_to_i64(x: f64) -> i64 ! CastError` — *契约：NaN / 无穷大或向零取整后超出 `i64` 范围时报 `CastError.FloatOverflow`*
* `[x]` `i64_to_f64_lossy(x: i64) -> f64` — *契约：按 IEEE 754 roundTiesToEven 舍入为 `f64`*
* `[x]` `f64_to_f32_lossy(x: f64) -> f32` — *契约：按 IEEE 754 单精度舍入，上溢变为 `±inf`*

### 🟢 Stage 3：`f32` / `f16` 位模式转换与 `TryFrom` 特征 (`3 / 3` 已完成 ✅)
* `[x]` `f32_to_bits_u32(x: f32) -> u32` — *契约：返回 IEEE 754 binary32 原始 32 位模式*
* `[x]` `f32_from_bits_u32(bits: u32) -> f32` — *契约：`ensures f32_to_bits_u32(result) == bits`*
* `[x]` `TryFrom.try_from(src: S) -> Self ! CastError` — *契约：跨类型受检窄化标准 Trait，失败必返 `CastError`*

### 🟢 Stage 4：IEEE 754 半精度 `f16` 软硬兼容转换 (`1 / 1` 已完成 ✅)
* `[x]` `f16_bits_to_f32(bits_u16: u16) -> f32` — *契约：将 IEEE 754 binary16 16 位编码无损拓宽为 `f32`（保持正规数、次正规数、零与 NaN/Inf）*

---

## 5. `std::prim::endian` 四阶段 API 清单 (`17 / 17`)

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `bswap_u16(val: u16) -> u16` — *契约：高低字节互换，`ensures bswap_u16(result) == val`*
* `[x]` `bswap_u32(val: u32) -> u32` — *契约：4 字节逆序翻转，`ensures bswap_u32(result) == val`*
* `[x]` `bswap_u64(val: u64) -> u64` — *契约：8 字节逆序翻转，`ensures bswap_u64(result) == val`*
* `[x]` `u16_to_le_bytes(val: u16) -> (u8, u8)` — *契约：返回 `(低字节, 高字节)`*
* `[x]` `u16_from_le_bytes(b0: u8, b1: u8) -> u16` — *契约：`ensures result == b0 + (b1 << 8)`*
* `[x]` `u16_to_be_bytes(val: u16) -> (u8, u8)` — *契约：返回 `(高字节, 低字节)`*
* `[x]` `u16_from_be_bytes(b0: u8, b1: u8) -> u16` — *契约：`ensures result == (b0 << 8) + b1`*
* `[x]` `u32_to_le_bytes(val: u32) -> [4]u8` — *契约：小端序写入 4 字节定长值数组*

### 🟢 Stage 2：32/64 位定长字节数组互转 (`5 / 5` 已完成 ✅)
* `[x]` `u32_from_le_bytes(bytes: [4]u8) -> u32` — *契约：`ensures u32_to_le_bytes(result) == bytes`*
* `[x]` `u32_to_be_bytes(val: u32) -> [4]u8` — *契约：大端序（网络字节序）写入 4 字节定长值数组*
* `[x]` `u32_from_be_bytes(bytes: [4]u8) -> u32` — *契约：`ensures u32_to_be_bytes(result) == bytes`*
* `[x]` `u64_to_le_bytes(val: u64) -> [8]u8` — *契约：小端序写入 8 字节定长值数组*
* `[x]` `u64_from_le_bytes(bytes: [8]u8) -> u64` — *契约：`ensures u64_to_le_bytes(result) == bytes`*

### 🟢 Stage 3：64 位大端与浮点数端序序列化 (`3 / 3` 已完成 ✅)
* `[x]` `u64_to_be_bytes(val: u64) -> [8]u8` — *契约：大端序写入 8 字节定长值数组*
* `[x]` `u64_from_be_bytes(bytes: [8]u8) -> u64` — *契约：`ensures u64_to_be_bytes(result) == bytes`*
* `[x]` `f64_to_le_bytes(val: f64) -> [8]u8` — *契约：等价于 `u64_to_le_bytes(to_bits(val))`*

### 🟢 Stage 4：浮点反序列化与平台原生端序判定 (`1 / 1` 已完成 ✅)
* `[x]` `f64_from_le_bytes(bytes: [8]u8) -> f64` — *契约：等价于 `from_bits(u64_from_le_bytes(bytes))`*

---

## 6. `std::prim::scalar` 四阶段 API 清单 (`15 / 15`)

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `bool_to_i64(flag: bool) -> i64` — *契约：`ensures (flag && result == 1) || (!flag && result == 0)`*
* `[x]` `bool_from_i64(val: i64) -> bool ! ScalarError` — *契约：`requires val == 0 || val == 1 else ScalarError.InvalidBoolBit`，`ensures result == (val == 1)`*
* `[x]` `bool_xor(a: bool, b: bool) -> bool` — *契约：`ensures result == (a != b)`*
* `[x]` `u8_is_ascii(b: u8) -> bool` — *契约：`ensures result == (b <= 127)`*
* `[x]` `u8_is_ascii_hexdigit(b: u8) -> bool` — *契约：仅 `0-9`、`a-f`、`A-F` 返回 `true`*
* `[x]` `u8_hex_nibble_value(b: u8) -> u8 ! ScalarError` — *契约：`requires u8_is_ascii_hexdigit(b) else ScalarError.InvalidHexByte`，`ensures result <= 15`*
* `[x]` `u8_to_hex_lower(nibble: u8) -> u8 ! ScalarError` — *契约：`requires nibble <= 15 else ScalarError.InvalidNibble`*
* `[x]` `u8_to_hex_upper(nibble: u8) -> u8 ! ScalarError` — *契约：`requires nibble <= 15 else ScalarError.InvalidNibble`*

### 🟢 Stage 2：双十六进制字节合成与 `char` 标量互转 (`4 / 4` 已完成 ✅)
* `[x]` `u8_from_hex_pair(hi_ascii: u8, lo_ascii: u8) -> u8 ! ScalarError` — *契约：将两个 ASCII 十六进制字符合成 1 个 `u8` 字节*
* `[x]` `char_from_u32_checked(cp: u32) -> char ! ScalarError` — *契约：`requires cp <= 1114111 && !(cp >= 55296 && cp <= 57343) else ScalarError.InvalidScalarValue`*
* `[x]` `char_to_u32_scalar(c: char) -> u32` — *契约：`ensures result <= 1114111 && !(result >= 55296 && result <= 57343)`*
* `[x]` `char_from_digit_radix(num: u32, radix: u32) -> char ! ScalarError` — *契约：`requires radix >= 2 && radix <= 36 && num < radix else ScalarError.InvalidDigitRadix`*

### 🟢 Stage 3：位级逆序原语 (`2 / 2` 已完成 ✅)
* `[x]` `u8_reverse_bits(b: u8) -> u8` — *契约：8 位镜像翻转，`ensures result <= 255 && (result & 1) == ((b >> 7) & 1)`*
* `[x]` `u64_reverse_bits(x: u64) -> u64` — *契约：64 位镜像翻转，`ensures (result & 1) == ((x >> 63) & 1)`*

### 🟢 Stage 4：ASCII 控制字符可视化转义 (`1 / 1` 已完成 ✅)
* `[x]` `u8_escape_ascii_code(b: u8) -> i64` — *契约：对 `\n`/`\r`/`\t`/`\\`/`\"` 返回对应转义后缀字符码，可打印 ASCII 原样返回，其余返回 `-1`（需 `\xHH` 编码）*
