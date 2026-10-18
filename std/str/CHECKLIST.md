# `std::str` 子域意图蓝图与四阶段 API 检查清单 (`std/str/CHECKLIST.md`)

> **所属层级**：Layer 2（零拷贝文本切片、可变字符串构建与受限变参格式化层）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`str_view.jni`](./str_view.jni)、[`string_buf.jni`](./string_buf.jni)、[`fmt.jni`](./fmt.jni)  
> **自动审计**：`python compiler/spindle/spindle.py std-check --domain str`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::str` 构成了 Jenny 三层字符串体系的标准库能力：
1. **`std::str::str_view::StrSliceView`**：在 16 字节原生 `str` 上维护带边界不变式的零拷贝窗口（无 Rust `<'a>` 生命周期传染）；
2. **`std::str::string_buf::StringBuf`**：基于 `RawBuf` 的动态可变字符串构建器，支持一键冻结为 24 字节栈内联 SSO `String`（$\le 22$ 字节零堆分配）；
3. **`std::str::fmt`**：基于三层正交特征 `Formattable = FmtInto | ToStr | (FmtSpecInto, FmtSpec, ...i64)` 与过程式 `@spin` 展开的零花括号 DSL 格式化引擎。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (UTF-8/Iter) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::str::str_view`** | [`str_view.jni`](./str_view.jni) | `8 / 8` ✅ | `0 / 10` 🎯 | `0 / 4` ⏳ | `0 / 2` ⏳ | **8 / 24** (`33.3%`) |
| **`std::str::string_buf`** | [`string_buf.jni`](./string_buf.jni) | `13 / 13` ✅ | `0 / 10` 🎯 | `0 / 2` ⏳ | `0 / 1` ⏳ | **13 / 26** (`50.0%`) |
| **`std::str::fmt`** | [`fmt.jni`](./fmt.jni) | `25 / 25` ✅ | `0 / 6` 🎯 | `0 / 1` ⏳ | `0 / 2` ⏳ | **25 / 34** (`73.5%`) |
| **子域合计** | **3 个模块** | **`46 / 46` (100%)** | **`0 / 26` (0%)** | **`0 / 7` (0%)** | **`0 / 5` (0%)** | **`46 / 84` (`54.8%`)** |

---

## 3. `std::str::str_view` 四阶段 API 清单 (`8 / 24`)

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `StrSliceView.from_bounds(start: i64, len: i64, source_cap: i64) -> StrSliceView ! StrError`
* `[x]` `StrSliceView.len(self) -> i64`
* `[x]` `StrSliceView.is_empty(self) -> bool`
* `[x]` `StrSliceView.end_offset(self) -> i64`
* `[x]` `StrSliceView.advance(mut self, count: i64) -> i64 ! StrError`
* `[x]` `StrSliceView.truncate_len(mut self, new_len: i64) -> i64 ! StrError`
* `[x]` `StrSliceView.sub_slice(self, rel_off: i64, sub_len: i64) -> StrSliceView ! StrError`
* `[x]` `StrSliceView.slice_str(self, raw: str) -> str ! StrError`

### 🎯 Stage 2：生产核心方法面补齐 (`0 / 10` 待完成)
> **意图说明**：补齐从 `str` 直接构造视图、首尾偏移读取、前后缀匹配（`starts_with`/`ends_with`）、子串相等判断、单字节查找与十进制整数解析。
* `[ ]` `StrSliceView.from_str(s: str) -> StrSliceView` — *契约：`ensures result.start == 0 && result.len == s.len() && result.source_cap == s.len()`*
* `[ ]` `StrSliceView.start_offset(self) -> i64` — *契约：`ensures result == self.start`*
* `[ ]` `StrSliceView.capacity(self) -> i64` — *契约：`ensures result == self.source_cap`*
* `[ ]` `StrSliceView.reset_full(mut self) -> i64` — *契约：`ensures self.start == 0 && self.len == self.source_cap`*
* `[ ]` `StrSliceView.equals_slice(self, raw: str, target: str) -> bool ! StrError` — *契约：`requires raw.len() == self.source_cap else StrError.SliceOutOfRange`*
* `[ ]` `StrSliceView.starts_with(self, raw: str, prefix: str) -> bool ! StrError` — *契约：`requires raw.len() == self.source_cap else StrError.SliceOutOfRange`*
* `[ ]` `StrSliceView.ends_with(self, raw: str, suffix: str) -> bool ! StrError` — *契约：`requires raw.len() == self.source_cap else StrError.SliceOutOfRange`*
* `[ ]` `StrSliceView.take_prefix(mut self, count: i64) -> StrSliceView ! StrError` — *契约：`requires count >= 0 && count <= self.len else StrError.SliceOutOfRange`，`ensures result.len == count && self.len == old(self.len) - count`*
* `[ ]` `StrSliceView.take_suffix(mut self, count: i64) -> StrSliceView ! StrError` — *契约：`requires count >= 0 && count <= self.len else StrError.SliceOutOfRange`，`ensures result.len == count && self.len == old(self.len) - count`*
* `[ ]` `StrSliceView.to_sso_string(self, raw: str) -> String ! StrError` — *契约：`requires raw.len() == self.source_cap else StrError.SliceOutOfRange`，`ensures result.len() == self.len`*

### ⏳ Stage 3：空白修剪、分割与数值解析 (`0 / 4` 待完成)
* `[ ]` `StrSliceView.find_byte(self, raw: str, target_byte: i64) -> i64 ! StrError`
* `[ ]` `StrSliceView.trim_ascii(mut self, raw: str) -> i64 ! StrError`
* `[ ]` `StrSliceView.parse_i64(self, raw: str) -> i64 ! StrError`
* `[ ]` `StrSliceView.parse_u64(self, raw: str) -> i64 ! StrError`

### ⏳ Stage 4：UTF-8 边界验证与忽略大小写比较 (`0 / 2` 待完成)
* `[ ]` `StrSliceView.eq_ignore_ascii_case(self, raw: str, other: str) -> bool ! StrError`
* `[ ]` `StrSliceView.is_valid_utf8(self, raw: str) -> bool ! StrError`

---

## 4. `std::str::string_buf` 四阶段 API 清单 (`13 / 26`)

### 🟢 Stage 1：最小契约骨架 (`13 / 13` 已完成 ✅)
* `[x]` `StringBuf.new() -> StringBuf`
* `[x]` `StringBuf.with_capacity(cap: i64) -> StringBuf ! StringError`
* `[x]` `StringBuf.len(self) -> i64`
* `[x]` `StringBuf.capacity(self) -> i64`
* `[x]` `StringBuf.push_byte(mut self, ch: i64) -> i64 ! StringError`
* `[x]` `StringBuf.push_str(mut self, s: str) -> i64 ! StringError`
* `[x]` `StringBuf.push_repeat(mut self, ch: i64, count: i64) -> i64 ! StringError`
* `[x]` `StringBuf.byte_at(self, idx: i64) -> i64 ! StringError`
* `[x]` `StringBuf.truncate(mut self, new_len: i64) -> i64 ! StringError`
* `[x]` `StringBuf.equals_str(self, target: str) -> bool`
* `[x]` `StringBuf.to_sso_string(self) -> String`
* `[x]` `StringBuf.fnv1a_hash(self) -> i64`
* `[x]` `StringBuf.drop_string(mut self) -> i64`

### 🎯 Stage 2：生产核心方法面补齐 (`0 / 10` 待完成)
> **意图说明**：补齐空判断、清空、容量预留、尾部弹出、直接追加整数/十六进制、单字节替换以及 ASCII 大小写原地转换。
* `[ ]` `StringBuf.is_empty(self) -> bool` — *契约：`ensures result == (self.len == 0)`*
* `[ ]` `StringBuf.clear(mut self) -> i64` — *契约：`ensures self.len == 0 && self.buf.cap == old(self.buf.cap)`*
* `[ ]` `StringBuf.reserve(mut self, additional: i64) -> i64 ! StringError` — *契约：`requires additional >= 0 && self.len + additional <= 1048576 else StringError.CapacityOverflow`*
* `[ ]` `StringBuf.pop_byte(mut self) -> i64 ! StringError` — *契约：`requires self.len > 0 else StringError.IndexOutOfBounds`，`ensures self.len == old(self.len) - 1`*
* `[ ]` `StringBuf.push_i64(mut self, val: i64) -> i64 ! StringError` — *契约：`requires self.len + 21 <= 1048576 else StringError.CapacityOverflow`，`ensures self.len > old(self.len)`*
* `[ ]` `StringBuf.push_hex_u32(mut self, val: i64, digits: i64) -> i64 ! StringError` — *契约：`requires digits >= 1 && digits <= 8 else StringError.IndexOutOfBounds`*
* `[ ]` `StringBuf.replace_byte(mut self, from_byte: i64, to_byte: i64) -> i64 ! StringError` — *契约：`requires from_byte >= 0 && from_byte <= 127 && to_byte >= 0 && to_byte <= 127 else StringError.InvalidAsciiByte`*
* `[ ]` `StringBuf.to_ascii_lowercase(mut self) -> i64` — *契约：`ensures self.len == old(self.len)`*
* `[ ]` `StringBuf.to_ascii_uppercase(mut self) -> i64` — *契约：`ensures self.len == old(self.len)`*
* `[ ]` `StringBuf.starts_with_byte(self, ch: i64) -> bool`

### ⏳ Stage 3：UTF-8 码点追加与自动析构 (`0 / 2` 待完成)
* `[ ]` `StringBuf.push_utf8_codepoint(mut self, cp: i64) -> i64 ! StringError`
* `[ ]` `StringBuf.shrink_to_fit(mut self) -> i64 ! StringError`

### ⏳ Stage 4：子串搜索与批量替换 (`0 / 1` 待完成)
* `[ ]` `StringBuf.ends_with_byte(self, ch: i64) -> bool`

---

## 5. `std::str::fmt` 四阶段 API 清单 (`25 / 34`)

### 🟢 Stage 1：最小契约骨架 (`25 / 25` 已完成 ✅)
* `[x]` `format(...args: Formattable) -> String`
* `[x]` `format_with(culture: Culture, ...args: Formattable) -> String`
* `[x]` `RoleBadge.new(name: str) -> RoleBadge`
* `[x]` `RoleBadge.to_str(self) -> str`
* `[x]` `KvTag.new(label: str, code: i64) -> KvTag`
* `[x]` `KvTag.fmt_into(self, mut fb: FmtBuffer, culture: Culture) -> i64 ! FmtError`
* `[x]` `FmtBuffer.in_arena(cap: i64) -> FmtBuffer ! FmtError`
* `[x]` `FmtBuffer.with_capacity(cap: i64) -> FmtBuffer ! FmtError`
* `[x]` `FmtBuffer.len(self) -> i64`
* `[x]` `FmtBuffer.capacity(self) -> i64`
* `[x]` `FmtBuffer.clear(mut self) -> i64`
* `[x]` `FmtBuffer.put_str(mut self, s: str) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_string(mut self, s: String) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_i64(mut self, val: i64) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_hex_u32(mut self, val: i64, digits: i64) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_hex_upper_u32(mut self, val: i64, digits: i64) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_pad_zero(mut self, val: i64, width: i64) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_bin_u32(mut self, val: i64, bits: i64) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_grouped_i64(mut self, val: i64, culture: Culture) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_spec(mut self, culture: Culture, val: i64, spec: FmtSpec, param: i64) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_bool(mut self, flag: bool) -> i64 ! FmtError`
* `[x]` `FmtBuffer.equals_str(self, target: str) -> bool`
* `[x]` `FmtBuffer.to_sso_string(self) -> String`
* `[x]` `FmtBuffer.slice_to_sso(self, start: i64, sub_len: i64) -> String ! FmtError`
* `[x]` `FmtBuffer.drop_fmt(mut self) -> i64`

### 🎯 Stage 2：生产核心方法面补齐 (`0 / 6` 待完成)
> **意图说明**：补齐 `FmtBuffer` 空判断、剩余容量查询、左右对齐填充（`put_pad_left_str`/`put_pad_right_str`）与重复字符写入。
* `[ ]` `FmtBuffer.is_empty(self) -> bool` — *契约：`ensures result == (self.len == 0)`*
* `[ ]` `FmtBuffer.remaining_capacity(self) -> i64` — *契约：`ensures result == self.cap - self.len && result >= 0`*
* `[ ]` `FmtBuffer.put_ascii_byte(mut self, ch: i64) -> i64 ! FmtError` — *契约：`requires self.len + 1 <= self.cap else FmtError.BufferOverflow`*
* `[ ]` `FmtBuffer.put_repeat_byte(mut self, ch: i64, count: i64) -> i64 ! FmtError` — *契约：`requires count >= 0 && self.len + count <= self.cap else FmtError.BufferOverflow`*
* `[ ]` `FmtBuffer.put_pad_left_str(mut self, s: str, width: i64, pad_ch: i64) -> i64 ! FmtError` — *契约：`requires width >= 0 && self.len + width <= self.cap && self.len + s.len() <= self.cap else FmtError.BufferOverflow`*
* `[ ]` `FmtBuffer.put_pad_right_str(mut self, s: str, width: i64, pad_ch: i64) -> i64 ! FmtError` — *契约：`requires width >= 0 && self.len + width <= self.cap && self.len + s.len() <= self.cap else FmtError.BufferOverflow`*

### ⏳ Stage 3：定点小数与流式目标格式化 (`0 / 1` 待完成)
* `[ ]` `FmtBuffer.put_fixed_dec(mut self, scaled_val: i64, frac_digits: i64) -> i64 ! FmtError`

### ⏳ Stage 4：八进制与自动析构 (`0 / 2` 待完成)
* `[ ]` `FmtBuffer.put_oct_u32(mut self, val: i64, digits: i64) -> i64 ! FmtError`
* `[ ]` `format_into_buf(mut fb: FmtBuffer, culture: Culture, ...args: Formattable) -> i64 ! FmtError`
