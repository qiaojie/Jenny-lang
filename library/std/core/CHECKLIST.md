# `std::core` 子域意图蓝图与四阶段 API 检查清单 (`std/core/CHECKLIST.md`)

> **所属层级**：Layer 0（语言语法糖白盒契约底座与受控动态桥接层，零上层依赖）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：`option.jni`、`result.jni`、`error.jni`、`tuple.jni`、`range.jni`、`cmp.jni`、`any.jni`  
> **自动审计**：`python compiler/spindle/spindle.py std-check --domain core`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::core` 是 Jenny **“拒绝编译器黑盒魔法，实现语法糖、白盒契约与寄存器级空位优化三位一体”** 的核心基石：
1. **语法糖白盒化（White-Box Desugaring）**：`T?`（可空）、`T ! E`（错误传播）、`pub error`（64 位防碰撞具名错误）、`(A, B)`（元组）、`a..b`（区间）与比较运算符全部在 `std::core` 中拥有显式的 `.jni` 霍尔契约蓝图，使 LLM 无需猜测任何隐式内建方法；
2. **全局防碰撞错误与零分配调用栈追踪（`Error` & `ErrorTrace`）**：所有 `pub error` 自动合成 `std::core::error::Error` Trait，采用 `[TypeHash32 (高 32 位) | VariantHash32 (低 32 位)]` 64 位复合编码，并统一绑定 16 槽位线程局部环形缓冲（`ErrorTrace`），使具名错误与 `AnyError` 均具备 $O(1)$ 零堆分配 Callstack 回溯能力；
3. **受控免装箱动态类型（`std::core::any::Any`）**：提供 16 字节栈内联动态值容器（标量零堆装箱 + `AnyKind.Extern` 外部宿主句柄），在支撑 Python `PyObject*` / JS / Wasm `externref` / 动态 JSON 交互的同时，强制通过 `is` 或契约方法 `.as_xxx()?` 窄化，杜绝动态类型污染静态核心。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/反射) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::core::option`** | [`option.jni`](./option.jni) | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **14 / 14** (`100.0%`) |
| **`std::core::result`** | [`result.jni`](./result.jni) | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **14 / 14** (`100.0%`) |
| **`std::core::error`** | [`error.jni`](./error.jni) | `13 / 13` ✅ | `8 / 8` ✅ | `5 / 5` ✅ | `2 / 2` ✅ | **28 / 28** (`100.0%`) |
| **`std::core::tuple`** | [`tuple.jni`](./tuple.jni) | `7 / 7` ✅ | `5 / 5` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **15 / 15** (`100.0%`) |
| **`std::core::range`** | [`range.jni`](./range.jni) | `6 / 6` ✅ | `4 / 4` ✅ | `1 / 1` ✅ | `1 / 1` ✅ | **12 / 12** (`100.0%`) |
| **`std::core::cmp`** | [`cmp.jni`](./cmp.jni) | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **14 / 14** (`100.0%`) |
| **`std::core::any`** | [`any.jni`](./any.jni) | `9 / 9` ✅ | `6 / 6` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **18 / 18** (`100.0%`) |
| **子域合计** | **7 个模块** | **`56 / 56` (100% ✅)** | **`35 / 35` (100% ✅)** | **`16 / 16` (100% ✅)** | **`8 / 8` (100% ✅)** | **`115 / 115` (`100.0%`)** |

---

## 3. `std::core::option` 四阶段 API 清单 (`T?` 可空类型白盒底座 — `14 / 14`)

### 🟢 Stage 1：最小契约骨架 (`7 / 7` 已完成 ✅)
* `[x]` `Option.some(val: i64) -> Option` — *契约：`ensures result.has_val == true && result.raw_val == val`*
* `[x]` `Option.none() -> Option` — *契约：`ensures result.has_val == false`*
* `[x]` `Option.is_some(self) -> bool` — *契约：`ensures result == self.has_val`*
* `[x]` `Option.is_none(self) -> bool` — *契约：`ensures result == !self.has_val`*
* `[x]` `Option.unwrap(self) -> i64 ! OptionError` — *契约：`requires self.has_val else OptionError.UnwrapNone`，`ensures result == self.raw_val`*
* `[x]` `Option.unwrap_or(self, default_val: i64) -> i64` — *契约：`ensures (self.has_val && result == self.raw_val) || (!self.has_val && result == default_val)`*
* `[x]` `Option.ok_or(self, err_code: i64) -> i64 ! OptionError` — *契约：`requires self.has_val else OptionError.UnwrapNone`*

### 🟢 Stage 2：生产核心方法面 (`4 / 4` 已完成 ✅)
* `[x]` `Option.filter_ge(self, min_val: i64) -> Option`
* `[x]` `Option.or_else_opt(self, fallback: Option) -> Option`
* `[x]` `Option.zip_pair(self, other: Option) -> (i64, i64) ! OptionError`
* `[x]` `Option.equals(self, other: Option) -> bool`

### 🟢 Stage 3：真泛型 `<T>` 与高阶组合子 (`2 / 2` 已完成 ✅)
* `[x]` `Option.map(self, f: fn(T) -> U) -> Option<U>`
* `[x]` `Option.and_then(self, f: fn(T) -> Option<U>) -> Option<U>`

### 🟢 Stage 4：空位优化 (`Niche Optimization`) 静态布局验证 (`1 / 1` 已完成 ✅)
* `[x]` `Option.niche_sizeof_ptr_opt() -> i64` — *契约：`ensures result == 8`*

---

## 4. `std::core::result` 四阶段 API 清单 (`T ! E` 错误结果白盒底座 — `14 / 14`)

### 🟢 Stage 1：最小契约骨架 (`7 / 7` 已完成 ✅)
* `[x]` `Result.ok(val: i64) -> Result` — *契约：`ensures result.is_ok_flag == true && result.val_slot == val`*
* `[x]` `Result.err(err_code: i64) -> Result` — *契约：`ensures result.is_ok_flag == false && result.err_slot == err_code`*
* `[x]` `Result.is_ok(self) -> bool` — *契约：`ensures result == self.is_ok_flag`*
* `[x]` `Result.is_err(self) -> bool` — *契约：`ensures result == !self.is_ok_flag`*
* `[x]` `Result.unwrap(self) -> i64 ! ResultError` — *契约：`requires self.is_ok_flag else ResultError.UnwrapErr`，`ensures result == self.val_slot`*
* `[x]` `Result.unwrap_err(self) -> i64 ! ResultError` — *契约：`requires !self.is_ok_flag else ResultError.UnwrapOk`，`ensures result == self.err_slot`*
* `[x]` `Result.unwrap_or(self, default_val: i64) -> i64`

### 🟢 Stage 2：生产核心方法面 (`4 / 4` 已完成 ✅)
* `[x]` `Result.ok_val_or_zero(self) -> i64`
* `[x]` `Result.or_else_res(self, fallback: Result) -> Result`
* `[x]` `Result.with_err_code(self, new_err_code: i64) -> Result`
* `[x]` `Result.equals(self, other: Result) -> bool`

### 🟢 Stage 3：真泛型 `<T, E>` 与组合子 (`2 / 2` 已完成 ✅)
* `[x]` `Result.map(self, f: fn(T) -> U) -> Result<U, E>`
* `[x]` `Result.map_err(self, f: fn(E) -> F) -> Result<T, F>`

### 🟢 Stage 4：双寄存器 ABI 对齐校验 (`1 / 1` 已完成 ✅)
* `[x]` `Result.abi_register_words() -> i64` — *契约：`ensures result == 2`*

---

## 5. `std::core::error` 四阶段 API 清单 (`pub error`、64 位复合码、三阶 SPO 载荷、`FmtInto` 多态格式化与 Fiber-Local `ErrorTrace` — `28 / 28`)

### 🟢 Stage 1：最小契约骨架 (`13 / 13` 已完成 ✅)
* `[x]` `compose_error_code(type_hash32: i64, variant_hash32: i64) -> i64` — *契约：`requires type_hash32 > 0 && type_hash32 <= 4294967295 && variant_hash32 > 0 && variant_hash32 <= 4294967295`，`ensures result > 0`*
* `[x]` `extract_type_hash(err_code64: i64) -> i64` — *契约：`requires err_code64 > 0`，`ensures result > 0 && result <= 4294967295`*
* `[x]` `extract_variant_hash(err_code64: i64) -> i64` — *契约：`requires err_code64 > 0`，`ensures result > 0 && result <= 4294967295`*
* `[x]` `pack_payload_u32x2(high32: i64, low32: i64) -> i64` — *Tier-1 SPO 双 32 位参数寄存器位域打包，契约：`requires high32 >= 0 && high32 <= 4294967295 && low32 >= 0 && low32 <= 4294967295`*
* `[x]` `unpack_payload_high32(payload64: i64) -> i64` — *契约：`requires payload64 >= 0`，`ensures result >= 0 && result <= 4294967295`*
* `[x]` `unpack_payload_low32(payload64: i64) -> i64` — *契约：`requires payload64 >= 0`，`ensures result >= 0 && result <= 4294967295`*
* `[x]` `AnyError.from_parts(type_hash32: i64, variant_hash32: i64, payload: i64) -> AnyError ! CoreError`
* `[x]` `AnyError.error_code(self) -> i64`
* `[x]` `AnyError.type_hash(self) -> i64`
* `[x]` `AnyError.variant_hash(self) -> i64`
* `[x]` `AnyError.payload(self) -> i64`
* `[x]` `AnyError.matches_type(self, expected_type_hash32: i64) -> bool`
* `[x]` `AnyError.matches_exact(self, expected_type_hash32: i64, expected_variant_hash32: i64) -> bool`

### 🟢 Stage 2：16 槽位 Fiber-Local 零分配因果调用栈环 (`ErrorTrace` Causal Continuation Callstack — `8 / 8` 已完成 ✅)
* `[x]` `ErrorTrace.new() -> ErrorTrace` — *契约：`ensures result.depth == 0`*
* `[x]` `ErrorTrace.record_raise(mut self, err_code64: i64, fn_sym_id: i64, line: i64) -> i64` — *`fn_sym_id` 为 32 位全局函数/模板实例符号 ID (`0..4294967295`)，契约：`requires fn_sym_id >= 0 && fn_sym_id <= 4294967295 && line > 0 && line <= 1048575`，`ensures self.depth == 1 && self.active_code == err_code64`*
* `[x]` `ErrorTrace.push_propagation_frame(mut self, fn_sym_id: i64, line: i64) -> i64` — *契约：`requires fn_sym_id >= 0 && fn_sym_id <= 4294967295 && line > 0 && line <= 1048575`，`ensures self.depth >= 1 && self.depth <= 16`*
* `[x]` `ErrorTrace.push_await_frame(mut self, fn_sym_id: i64, await_state: i64, line: i64) -> i64` — *`await_state` 支持 10-bit (`1..1023`)，契约：`requires await_state > 0 && await_state <= 1023 && line > 0 && line <= 1048575`，`ensures self.depth >= 1 && self.depth <= 16`*
* `[x]` `ErrorTrace.stitch_from_child(mut self, child_trace: ErrorTrace, join_fn_sym_id: i64, join_state: i64, join_line: i64) -> i64` — *跨 Fiber `spawn` 因果调用栈缝合 (`SPAWN_JOIN`)*
* `[x]` `ErrorTrace.stack_depth(self) -> i64` — *契约：`ensures result == self.depth && result >= 0 && result <= 16`*
* `[x]` `ErrorTrace.root_cause_line(self) -> i64 ! CoreError` — *契约：`requires self.depth > 0 else CoreError.EmptyErrorTrace`*
* `[x]` `ErrorTrace.frame_line_at(self, idx: i64) -> i64 ! CoreError` — *契约：`requires idx >= 0 && idx < self.depth else CoreError.TraceIndexOutOfBounds`*

### 🟢 Stage 3：`Error` / `FmtInto` 自动合成、值级多态 `.format()` 与帧反射查询 (`5 / 5` 已完成 ✅)
* `[x]` `AnyError.format(self) -> String` — *按 `self.code` 查 `.rodata` `__jn_error_registry` 解包格式化变体与参数*
* `[x]` `ErrorTrace.frame_fn_sym_at(self, idx: i64) -> i64 ! CoreError` — *返回 32 位全局符号 ID `fn_sym_id` (`0..4294967295`)*
* `[x]` `ErrorTrace.frame_kind_at(self, idx: i64) -> i64 ! CoreError` — *返回 `0=SYNC_RAISE, 1=SYNC_PROP, 2=AWAIT_PROP, 3=SPAWN_JOIN`*
* `[x]` `ErrorTrace.frame_await_state_at(self, idx: i64) -> i64 ! CoreError` — *返回 10-bit 挂起点状态机编号 `__state` (`0..1023`)*
* `[x]` `ErrorTrace.clear(mut self) -> i64`

### 🟢 Stage 4：结构化错误 + 因果调用栈完整报告 (`format_with_trace` — `2 / 2` 已完成 ✅)
* `[x]` `AnyError.format_with_trace(self, trace: ErrorTrace) -> String` — *在同一 Arena `FmtBuffer` 中拼接带参错误消息与 16 槽位因果 Continuation 调用栈*
* `[x]` `AnyError.with_context_tag(self, ctx_tag: i64) -> AnyError`

---

## 6. `std::core::tuple` 四阶段 API 清单 (`Pair`、`Triple` 与变参元组底座 — `15 / 15`)

### 🟢 Stage 1：最小契约骨架 (`7 / 7` 已完成 ✅)
* `[x]` `Pair.new(first: i64, second: i64) -> Pair` — *契约：`ensures result.first == first && result.second == second`*
* `[x]` `Pair.swap(self) -> Pair` — *契约：`ensures result.first == self.second && result.second == self.first`*
* `[x]` `Pair.equals(self, other: Pair) -> bool` — *契约：`ensures result == (self.first == other.first && self.second == other.second)`*
* `[x]` `Pair.lex_cmp(self, other: Pair) -> i64` — *契约：`ensures result >= -1 && result <= 1`*
* `[x]` `Pair.hash_combine(self) -> i64`
* `[x]` `Triple.new(first: i64, second: i64, third: i64) -> Triple`
* `[x]` `Triple.equals(self, other: Triple) -> bool`

### 🟢 Stage 2：生产核心方法面 (`5 / 5` 已完成 ✅)
* `[x]` `Pair.with_first(self, new_first: i64) -> Pair`
* `[x]` `Pair.with_second(self, new_second: i64) -> Pair`
* `[x]` `Triple.lex_cmp(self, other: Triple) -> i64`
* `[x]` `Triple.hash_combine(self) -> i64`
* `[x]` `Triple.into_pair_prefix(self) -> Pair`

### 🟢 Stage 3：真泛型 `Pair<A, B>` 与 `Triple<A, B, C>` (`2 / 2` 已完成 ✅)
* `[x]` `Pair.map_first(self, f: fn(A) -> C) -> Pair<C, B>`
* `[x]` `Pair.map_second(self, f: fn(B) -> D) -> Pair<A, D>`

### 🟢 Stage 4：`@spin` 任意元数 `Tuple<...Ts>` 编译期生成 (`1 / 1` 已完成 ✅)
* `[x]` `Tuple.arity(self) -> i64`

---

## 7. `std::core::range` 四阶段 API 清单 (`a..b` 与 `a..=b` 区间原语 — `12 / 12`)

### 🟢 Stage 1：最小契约骨架 (`6 / 6` 已完成 ✅)
* `[x]` `Range.half_open(start: i64, end_excl: i64) -> Range ! RangeError` — *契约：`requires start <= end_excl else RangeError.InvertedRange`，`ensures result.start == start && result.end_excl == end_excl`*
* `[x]` `Range.inclusive(start: i64, end_incl: i64) -> Range ! RangeError` — *契约：`requires start <= end_incl && end_incl < 9223372036854775807 else RangeError.InvertedRange`，`ensures result.start == start && result.end_excl == end_incl + 1`*
* `[x]` `Range.len(self) -> i64` — *契约：`ensures result == self.end_excl - self.start && result >= 0`*
* `[x]` `Range.is_empty(self) -> bool` — *契约：`ensures result == (self.start == self.end_excl)`*
* `[x]` `Range.contains(self, val: i64) -> bool` — *契约：`ensures result == (val >= self.start && val < self.end_excl)`*
* `[x]` `Range.clamp_val(self, val: i64) -> i64 ! RangeError` — *契约：`requires self.start < self.end_excl else RangeError.EmptyRange`，`ensures result >= self.start && result < self.end_excl`*

### 🟢 Stage 2：生产核心方法面 (`4 / 4` 已完成 ✅)
* `[x]` `Range.contains_subrange(self, sub: Range) -> bool`
* `[x]` `Range.overlaps(self, other: Range) -> bool`
* `[x]` `Range.intersect(self, other: Range) -> Range`
* `[x]` `Range.offset_by(self, delta: i64) -> Range ! RangeError`

### 🟢 Stage 3：步进区间迭代器 (`step_by` — `1 / 1` 已完成 ✅)
* `[x]` `Range.step_count(self, step: i64) -> i64 ! RangeError`

### 🟢 Stage 4：无边界切片区间 (`RangeFrom` / `RangeTo` — `1 / 1` 已完成 ✅)
* `[x]` `Range.split_at_offset(self, rel_off: i64) -> (Range, Range) ! RangeError`

---

## 8. `std::core::cmp` 四阶段 API 清单 (`Ordering` 与比较/哈希基础原语 — `14 / 14`)

### 🟢 Stage 1：最小契约骨架 (`7 / 7` 已完成 ✅)
* `[x]` `cmp_i64(a: i64, b: i64) -> Ordering`
* `[x]` `min_i64(a: i64, b: i64) -> i64` — *契约：`ensures result <= a && result <= b && (result == a || result == b)`*
* `[x]` `max_i64(a: i64, b: i64) -> i64` — *契约：`ensures result >= a && result >= b && (result == a || result == b)`*
* `[x]` `clamp_i64(val: i64, low: i64, high: i64) -> i64 ! CmpError` — *契约：`requires low <= high else CmpError.InvalidBounds`，`ensures result >= low && result <= high`*
* `[x]` `abs_diff_i64(a: i64, b: i64) -> i64` — *契约：`ensures result >= 0`*
* `[x]` `Ordering.is_eq(self) -> bool`
* `[x]` `Ordering.reverse(self) -> Ordering`

### 🟢 Stage 2：生产核心方法面 (`4 / 4` 已完成 ✅)
* `[x]` `Ordering.is_lt(self) -> bool`
* `[x]` `Ordering.is_gt(self) -> bool`
* `[x]` `Ordering.then_with(self, secondary: Ordering) -> Ordering` — *字典序级联比较核心原语*
* `[x]` `hash_mix_i64(seed: i64, val: i64) -> i64` — *SplitMix64 确定性哈希混合原语*

### 🟢 Stage 3：`Eq` / `Ord` / `Hash` / `Clone` / `Drop` 核心 Trait 绑定 (`2 / 2` 已完成 ✅)
* `[x]` `min_by_key(a: T, b: T, key_fn: fn(T) -> i64) -> T`
* `[x]` `max_by_key(a: T, b: T, key_fn: fn(T) -> i64) -> T`

### 🟢 Stage 4：三路比较运算符 `<=>` 对接 (`1 / 1` 已完成 ✅)
* `[x]` `Ordering.to_sign_i64(self) -> i64`

---

## 9. `std::core::any` 四阶段 API 清单 (16 字节免装箱受控动态类型与外部宿主桥接 — `18 / 18`)

### 🟢 Stage 1：最小契约骨架 (`9 / 9` 已完成 ✅)
* `[x]` `Any.null_val() -> Any` — *契约：`ensures result.kind == AnyKind.Null && result.payload == 0`*
* `[x]` `Any.from_bool(b: bool) -> Any` — *契约：`ensures result.kind == AnyKind.Bool`*
* `[x]` `Any.from_i64(n: i64) -> Any` — *契约：`ensures result.kind == AnyKind.Int && result.payload == n`*
* `[x]` `Any.from_extern(runtime_id: i64, handle: i64) -> Any ! TypeError` — *契约：`requires runtime_id > 0 && handle != 0 else TypeError.InvalidExternHandle`，`ensures result.kind == AnyKind.Extern && result.aux == runtime_id && result.payload == handle`*
* `[x]` `Any.kind(self) -> AnyKind`
* `[x]` `Any.is_null(self) -> bool`
* `[x]` `Any.as_bool(self) -> bool ! TypeError` — *契约：`requires self.kind == AnyKind.Bool else TypeError.KindMismatch`*
* `[x]` `Any.as_i64(self) -> i64 ! TypeError` — *契约：`requires self.kind == AnyKind.Int else TypeError.KindMismatch`，`ensures result == self.payload`*
* `[x]` `Any.as_extern_handle(self, expected_runtime_id: i64) -> i64 ! TypeError` — *契约：`requires self.kind == AnyKind.Extern else TypeError.KindMismatch`，`requires self.aux == expected_runtime_id else TypeError.RuntimeDomainMismatch`，`ensures result == self.payload`*

### 🟢 Stage 2：生产核心方法面 (`6 / 6` 已完成 ✅)
* `[x]` `Any.from_fixed_milli(scaled_milli: i64) -> Any` — *定点实数内联封装*
* `[x]` `Any.as_fixed_milli(self) -> i64 ! TypeError`
* `[x]` `Any.is_int(self) -> bool`
* `[x]` `Any.is_bool(self) -> bool`
* `[x]` `Any.is_extern(self) -> bool`
* `[x]` `Any.equals_scalar(self, other: Any) -> bool`

### 🟢 Stage 3：动态容器载荷 (`AnyKind.Str` / `AnyKind.List` / `AnyKind.Map` — `2 / 2` 已完成 ✅)
* `[x]` `Any.from_str_handle(str_slot: i64) -> Any`
* `[x]` `Any.as_str_handle(self) -> i64 ! TypeError`

### 🟢 Stage 4：跨语言宿主引用计数释放钩子 (`Py_DECREF` / `externref` — `1 / 1` 已完成 ✅)
* `[x]` `Any.runtime_id(self) -> i64`
