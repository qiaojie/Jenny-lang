# `std::rt` 子域意图蓝图与四阶段 API 检查清单 (`std/rt/CHECKLIST.md`)

> **所属层级**：Layer 0（底座原语层，零上层依赖）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`intrinsics.jni`](./intrinsics.jni) / [`intrinsics.jn`](./intrinsics.jn)  
> **自动审计**：`python compiler/spindle/spindle.py std-check --domain rt`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::rt::intrinsics` 是整个 Jenny 标准库唯一允许直接桥接底层 `jenny_rt.h` C99 运行时原语的白盒契约门户（由 `Spindle` 静态规则 `E0510_UNDECLARED_RT_INTRINSIC` 强制守卫）：
* **核心意图**：将原本隐式的 C 宏操作（内存分配、块拷贝、Scratch Arena 水位、格式化字节写入、Immix GC 标记清扫）全部封装为带 `effects`、`requires` 与 `ensures` 的一等公民函数，供上层 `std::mem`、`std::str` 在零黑盒假设下安全调用。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/并发) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::rt::intrinsics`** | [`intrinsics.jni`](./intrinsics.jni) | `22 / 22` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `2 / 2` ✅ | **32 / 32** (`100%`) |

---

## 3. `std::rt::intrinsics` 四阶段 API 清单 (`Stage 1 ~ Stage 4`)

### 🟢 Stage 1：最小契约骨架 (`Skeleton` — `22 / 22` 已完成 ✅)
* `[x]` `rt_raw_alloc(cap: i64) -> i64`
* `[x]` `rt_raw_realloc(old_ptr: i64, old_cap: i64, new_cap: i64) -> i64`
* `[x]` `rt_raw_free(raw_ptr: i64) -> i64`
* `[x]` `rt_raw_get(raw_ptr: i64, idx: i64) -> i64`
* `[x]` `rt_raw_set(raw_ptr: i64, idx: i64, val: i64) -> i64`
* `[x]` `rt_raw_copy(dst_ptr: i64, dst_off: i64, src_ptr: i64, src_off: i64, count: i64) -> i64`
* `[x]` `rt_scratch_mark() -> i64`
* `[x]` `rt_scratch_alloc(cap: i64) -> i64`
* `[x]` `rt_scratch_release(mark: i64) -> i64`
* `[x]` `rt_raw_put_str(raw_ptr: i64, write_off: i64, s: str) -> i64`
* `[x]` `rt_raw_put_string(raw_ptr: i64, write_off: i64, s: String) -> i64`
* `[x]` `rt_raw_put_i64(raw_ptr: i64, write_off: i64, val: i64) -> i64`
* `[x]` `rt_raw_put_hex_u32(raw_ptr: i64, write_off: i64, val: i64, digits: i64) -> i64`
* `[x]` `rt_raw_put_hex_upper_u32(raw_ptr: i64, write_off: i64, val: i64, digits: i64) -> i64`
* `[x]` `rt_raw_put_pad_zero(raw_ptr: i64, write_off: i64, val: i64, width: i64) -> i64`
* `[x]` `rt_raw_put_bin_u32(raw_ptr: i64, write_off: i64, val: i64, bits: i64) -> i64`
* `[x]` `rt_raw_put_grouped_i64(raw_ptr: i64, write_off: i64, val: i64, sep_byte: i64) -> i64`
* `[x]` `rt_raw_put_bool(raw_ptr: i64, write_off: i64, flag: bool) -> i64`
* `[x]` `rt_raw_eq_str(raw_ptr: i64, len: i64, target: str) -> bool`
* `[x]` `rt_raw_to_sso_string(raw_ptr: i64, start: i64, len: i64) -> String`
* `[x]` `rt_gc_begin_mark() -> i64`
* `[x]` `rt_gc_sweep_epoch() -> i64`

### 🟢 Stage 2：生产核心方法面补齐 (`Core Production APIs` — `5 / 5` 已完成 ✅)
> **意图说明**：支撑上层 `RawBuf` 的批量填充/字典序块比较，以及 `StrSliceView` / `FmtBuffer` 的按字节索引与定点小数格式化。
* `[x]` `rt_raw_fill(raw_ptr: i64, dst_off: i64, count: i64, val: i64) -> i64` — *契约：`requires raw_ptr != 0 && dst_off >= 0 && count >= 0`，`ensures result == count`*
* `[x]` `rt_raw_cmp(p1: i64, off1: i64, p2: i64, off2: i64, count: i64) -> i64` — *契约：`requires count >= 0 && off1 >= 0 && off2 >= 0`，`ensures result >= -1 && result <= 1`*
* `[x]` `rt_str_byte_at(s: str, idx: i64) -> i64` — *契约：`requires idx >= 0 && idx < s.len()`，`ensures result >= 0 && result <= 255`*
* `[x]` `rt_raw_put_ascii_byte(raw_ptr: i64, write_off: i64, ch: i64) -> i64` — *契约：`requires raw_ptr != 0 && write_off >= 0 && ch >= 0 && ch <= 127`，`ensures result == write_off + 1`*
* `[x]` `rt_raw_put_fixed_dec(raw_ptr: i64, write_off: i64, scaled_val: i64, frac_digits: i64) -> i64` — *契约：`requires raw_ptr != 0 && write_off >= 0 && frac_digits >= 1 && frac_digits <= 6`，`ensures result > write_off`*

### 🟢 Stage 3：UTF-8 码点与原子同步原语 (`UTF-8 & Atomics` — `3 / 3` 已完成 ✅)
* `[x]` `rt_utf8_validate(s: str) -> bool`
* `[x]` `rt_atomic_cas_i64(raw_ptr: i64, idx: i64, expected: i64, desired: i64) -> bool`
* `[x]` `rt_atomic_fetch_add_i64(raw_ptr: i64, idx: i64, delta: i64) -> i64`

### 🟢 Stage 4：硬件加速与单调时钟原语 (`SIMD & Clock` — `2 / 2` 已完成 ✅)
* `[x]` `rt_monotonic_nanos() -> i64`
* `[x]` `rt_simd_memchr_byte(raw_ptr: i64, start: i64, len: i64, target_byte: i64) -> i64`

---

## 4. 子 Agent 闭环执行 SOP (`Intent -> .jni -> .jn -> Verify`)
1. **先写 `.jni`**：在 [`intrinsics.jni`](./intrinsics.jni) 中追加目标 Stage 的 `pub fn` 签名、`effects`、`requires`、`ensures` 及 `@example` 断言；
2. **再写 `.jn` & `.rs`**：在 [`intrinsics.jn`](./intrinsics.jn)（及必要时 `compiler/jenny-flow/jenny_rt.h`）与 [`intrinsics.rs`](./intrinsics.rs) 中实现对应原语；
3. **验证与勾选**：运行 `python compiler/jenny-flow/jenny_flow.py std/rt/intrinsics.jni` 与 `python compiler/spindle/spindle.py std-check --domain rt`，全部通过后勾选本清单对应 `[x]`。
