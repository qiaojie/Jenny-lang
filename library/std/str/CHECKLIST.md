# `std::str` 子域意图蓝图与四阶段 API 检查清单 (`std/str/CHECKLIST.md`)

> **所属层级**：Layer 2（零拷贝文本切片、可变字符串构建与受限变参格式化层）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`str_view.jni`](./str_view.jni)、[`string_buf.jni`](./string_buf.jni)、[`fmt.jni`](./fmt.jni)、[`chars.jni`](./chars.jni)、[`search.jni`](./search.jni)、[`parse.jni`](./parse.jni)、[`cstr.jni`](./cstr.jni)  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain str`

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
| **`std::str::str_view`** | [`str_view.jni`](./str_view.jni) | `8 / 8` ✅ | `8 / 8` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | **22 / 22** (`100%` ✅) |
| **`std::str::string_buf`** | [`string_buf.jni`](./string_buf.jni) | `13 / 13` ✅ | `9 / 9` ✅ | `2 / 2` ✅ | `0 / 0` ✅ | **24 / 24** (`100%` ✅) |
| **`std::str::fmt`** | [`fmt.jni`](./fmt.jni) | `25 / 25` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | `3 / 3` ✅ | **37 / 37** (`100%` ✅) |
| **`std::str::chars`** | [`chars.jni`](./chars.jni) | `8 / 8` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | `2 / 2` ✅ | **19 / 19** (`100%` ✅) |
| **`std::str::search`** | [`search.jni`](./search.jni) | `10 / 10` ✅ | `8 / 8` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | **24 / 24** (`100%` ✅) |
| **`std::str::parse`** | [`parse.jni`](./parse.jni) | `8 / 8` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | `2 / 2` ✅ | **19 / 19** (`100%` ✅) |
| **`std::str::cstr`** | [`cstr.jni`](./cstr.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **16 / 16** (`100%` ✅) |
| **子域合计** | **7 个模块** | **`80 / 80` (`100%` ✅)** | **`48 / 48` (`100%` ✅)** | **`21 / 21` (`100%` ✅)** | **`12 / 12` (`100%` ✅)** | **`161 / 161` (`100%` ✅)** |

---

## 3. `std::str::str_view` 四阶段 API 清单 (`22 / 22`)

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `StrSliceView.from_bounds(start: i64, len: i64, source_cap: i64) -> StrSliceView ! StrError`
* `[x]` `StrSliceView.len(self) -> i64`
* `[x]` `StrSliceView.is_empty(self) -> bool`
* `[x]` `StrSliceView.end_offset(self) -> i64`
* `[x]` `StrSliceView.advance(mut self, count: i64) -> i64 ! StrError`
* `[x]` `StrSliceView.truncate_len(mut self, new_len: i64) -> i64 ! StrError`
* `[x]` `StrSliceView.sub_slice(self, rel_off: i64, sub_len: i64) -> StrSliceView ! StrError`
* `[x]` `StrSliceView.slice_str(self, raw: str) -> str ! StrError`

### 🟢 Stage 2：生产核心方法面补齐 (`8 / 8` 已完成 ✅)
> **意图说明**：剔除 `start`/`source_cap` 等 `pub` 字段的冗余 Getter，聚焦从 `str` 直接构造视图、前后缀匹配（`starts_with`/`ends_with`）、子串相等判断、前后缀剥离（`take_prefix`/`take_suffix`）与一键转 SSO `String`。
* `[x]` `StrSliceView.from_str(s: str) -> StrSliceView` — *契约：`ensures result.start == 0 && result.len == s.len() && result.source_cap == s.len()`*
* `[x]` `StrSliceView.reset_full(mut self) -> i64` — *契约：`ensures self.start == 0 && self.len == self.source_cap`*
* `[x]` `StrSliceView.equals_slice(self, raw: str, target: str) -> bool ! StrError` — *契约：`requires raw.len() == self.source_cap else StrError.SliceOutOfRange`*
* `[x]` `StrSliceView.starts_with(self, raw: str, prefix: str) -> bool ! StrError` — *契约：`requires raw.len() == self.source_cap else StrError.SliceOutOfRange`*
* `[x]` `StrSliceView.ends_with(self, raw: str, suffix: str) -> bool ! StrError` — *契约：`requires raw.len() == self.source_cap else StrError.SliceOutOfRange`*
* `[x]` `StrSliceView.take_prefix(mut self, count: i64) -> StrSliceView ! StrError` — *契约：`requires count >= 0 && count <= self.len else StrError.SliceOutOfRange`，`ensures result.len == count && self.len == old(self.len) - count`*
* `[x]` `StrSliceView.take_suffix(mut self, count: i64) -> StrSliceView ! StrError` — *契约：`requires count >= 0 && count <= self.len else StrError.SliceOutOfRange`，`ensures result.len == count && self.len == old(self.len) - count`*
* `[x]` `StrSliceView.to_sso_string(self, raw: str) -> String ! StrError` — *契约：`requires raw.len() == self.source_cap else StrError.SliceOutOfRange`，`ensures result.len() == self.len`*

### 🟢 Stage 3：空白修剪、分割与数值解析 (`4 / 4` 已完成 ✅)
* `[x]` `StrSliceView.find_byte(self, raw: str, target_byte: i64) -> i64 ! StrError`
* `[x]` `StrSliceView.trim_ascii(mut self, raw: str) -> i64 ! StrError`
* `[x]` `StrSliceView.parse_i64(self, raw: str) -> i64 ! StrError`
* `[x]` `StrSliceView.parse_u64(self, raw: str) -> i64 ! StrError`

### 🟢 Stage 4：UTF-8 边界验证与忽略大小写比较 (`2 / 2` 已完成 ✅)
* `[x]` `StrSliceView.eq_ignore_ascii_case(self, raw: str, other: str) -> bool ! StrError`
* `[x]` `StrSliceView.is_valid_utf8(self, raw: str) -> bool ! StrError`

---

## 4. `std::str::string_buf` 四阶段 API 清单 (`24 / 24`)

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

### 🟢 Stage 2：生产核心方法面补齐 (`9 / 9` 已完成 ✅)
> **意图说明**：补齐空判断、清空、容量预留、尾部弹出、直接追加整数/十六进制、单字节替换以及 ASCII 大小写原地转换（剔除与 `StrSliceView` 重复的 `starts_with_byte`/`ends_with_byte`）。
* `[x]` `StringBuf.is_empty(self) -> bool` — *契约：`ensures result == (self.len == 0)`*
* `[x]` `StringBuf.clear(mut self) -> i64` — *契约：`ensures self.len == 0 && self.buf.cap == old(self.buf.cap)`*
* `[x]` `StringBuf.reserve(mut self, additional: i64) -> i64 ! StringError` — *契约：`requires additional >= 0 && self.len + additional <= 1048576 else StringError.CapacityOverflow`*
* `[x]` `StringBuf.pop_byte(mut self) -> i64 ! StringError` — *契约：`requires self.len > 0 else StringError.IndexOutOfBounds`，`ensures self.len == old(self.len) - 1`*
* `[x]` `StringBuf.push_i64(mut self, val: i64) -> i64 ! StringError` — *契约：`requires self.len + 21 <= 1048576 else StringError.CapacityOverflow`，`ensures self.len > old(self.len)`*
* `[x]` `StringBuf.push_hex_u32(mut self, val: i64, digits: i64) -> i64 ! StringError` — *契约：`requires digits >= 1 && digits <= 8 else StringError.IndexOutOfBounds`*
* `[x]` `StringBuf.replace_byte(mut self, from_byte: i64, to_byte: i64) -> i64 ! StringError` — *契约：`requires from_byte >= 0 && from_byte <= 127 && to_byte >= 0 && to_byte <= 127 else StringError.InvalidAsciiByte`*
* `[x]` `StringBuf.to_ascii_lowercase(mut self) -> i64` — *契约：`ensures self.len == old(self.len)`*
* `[x]` `StringBuf.to_ascii_uppercase(mut self) -> i64` — *契约：`ensures self.len == old(self.len)`*

### 🟢 Stage 3：UTF-8 码点追加与容量收缩 (`2 / 2` 已完成 ✅)
* `[x]` `StringBuf.push_utf8_codepoint(mut self, cp: i64) -> i64 ! StringError`
* `[x]` `StringBuf.shrink_to_fit(mut self) -> i64 ! StringError`

---

## 5. `std::str::fmt` 四阶段 API 清单 (`37 / 37`)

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

### 🟢 Stage 2：生产核心方法面补齐 (`6 / 6` 已完成 ✅)
> **意图说明**：补齐 `FmtBuffer` 空判断、剩余容量查询、左右对齐填充（`put_pad_left_str`/`put_pad_right_str`）与重复字符写入（剔除低频八进制 `put_oct_u32`）。
* `[x]` `FmtBuffer.is_empty(self) -> bool` — *契约：`ensures result == (self.len == 0)`*
* `[x]` `FmtBuffer.remaining_capacity(self) -> i64` — *契约：`ensures result == self.cap - self.len && result >= 0`*
* `[x]` `FmtBuffer.put_ascii_byte(mut self, ch: i64) -> i64 ! FmtError` — *契约：`requires self.len + 1 <= self.cap else FmtError.BufferOverflow`*
* `[x]` `FmtBuffer.put_repeat_byte(mut self, ch: i64, count: i64) -> i64 ! FmtError` — *契约：`requires count >= 0 && self.len + count <= self.cap else FmtError.BufferOverflow`*
* `[x]` `FmtBuffer.put_pad_left_str(mut self, s: str, width: i64, pad_ch: i64) -> i64 ! FmtError` — *契约：`requires width >= 0 && self.len + width <= self.cap && self.len + s.len() <= self.cap else FmtError.BufferOverflow`*
* `[x]` `FmtBuffer.put_pad_right_str(mut self, s: str, width: i64, pad_ch: i64) -> i64 ! FmtError` — *契约：`requires width >= 0 && self.len + width <= self.cap && self.len + s.len() <= self.cap else FmtError.BufferOverflow`*

### 🟢 Stage 3：定点小数格式化与浮点/字符输出 (`3 / 3` 已完成 ✅)
* `[x]` `FmtBuffer.put_fixed_dec(mut self, scaled_val: i64, frac_digits: i64) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_f64_prec(mut self, val: f64, precision: i64) -> i64 ! FmtError` — *契约：`requires precision >= 0 && precision <= 17 else FmtError.InvalidPrecision`，`ensures self.len >= old(self.len) + 1`*
* `[x]` `FmtBuffer.put_char(mut self, cp: i64) -> i64 ! FmtError` — *契约：`requires cp >= 0 && cp <= 1114111 && !(cp >= 55296 && cp <= 57343) else FmtError.InvalidCodepoint`，`ensures self.len > old(self.len)`*

### 🟢 Stage 4：复用缓冲区的变参流式格式化与调试输出 (`3 / 3` 已完成 ✅)
* `[x]` `format_into_buf(mut fb: FmtBuffer, culture: Culture, ...args: Formattable) -> i64 ! FmtError`
* `[x]` `FmtBuffer.put_debug_str(mut self, s: str) -> i64 ! FmtError` — *契约：写入带双引号并转义反斜杠、双引号、控制字符的调试形式，`ensures self.len >= old(self.len) + s.len() + 2`*
* `[x]` `FmtBuffer.put_pad_center_str(mut self, s: str, width: i64, pad_ch: i64) -> i64 ! FmtError` — *契约：`requires width >= 0 && self.len + width <= self.cap && self.len + s.len() <= self.cap else FmtError.BufferOverflow`*

---

## 6. `std::str::chars` 四阶段 API 清单 (`19 / 19`)

> **意图说明**：字符（Unicode 码点，`i64`）分类与 UTF-8 编解码原语；全部为纯函数，无副作用，与 `StringBuf.push_utf8_codepoint` 正交（后者负责追加，本模块负责码点级编解码）。

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `char_is_ascii(cp: i64) -> bool` — *契约：`ensures result == (cp >= 0 && cp <= 127)`*
* `[x]` `char_is_digit(cp: i64) -> bool` — *契约：`ensures result == (cp >= 48 && cp <= 57)`*
* `[x]` `char_is_alpha_ascii(cp: i64) -> bool` — *契约：仅 `A-Z` / `a-z` 返回 `true`*
* `[x]` `char_is_alnum_ascii(cp: i64) -> bool` — *契约：`ensures result == (char_is_digit(cp) || char_is_alpha_ascii(cp))`*
* `[x]` `char_is_whitespace_ascii(cp: i64) -> bool` — *契约：空格、制表、换行、垂直制表、换页、回车返回 `true`*
* `[x]` `char_to_ascii_lower(cp: i64) -> i64` — *契约：非大写 ASCII 原样返回*
* `[x]` `char_to_ascii_upper(cp: i64) -> i64` — *契约：非小写 ASCII 原样返回*
* `[x]` `char_len_utf8(cp: i64) -> i64 ! CharError` — *契约：`requires cp >= 0 && cp <= 1114111 && !(cp >= 55296 && cp <= 57343) else CharError.InvalidCodepoint`，`ensures result >= 1 && result <= 4`*

### 🟢 Stage 2：UTF-8 编解码与边界判定 (`6 / 6` 已完成 ✅)
* `[x]` `char_is_valid_scalar(cp: i64) -> bool` — *契约：排除代理区 `U+D800..U+DFFF` 与超出 `U+10FFFF`*
* `[x]` `utf8_encode_cp(cp: i64, mut out: [4]i64) -> i64 ! CharError` — *契约：`requires char_is_valid_scalar(cp) else CharError.InvalidCodepoint`，`ensures result == char_len_utf8(cp)`*
* `[x]` `utf8_decode_cp(s: str, offset: i64) -> i64 ! CharError` — *契约：`requires offset >= 0 && offset < s.len() else CharError.OutOfRange`，非法序列报 `CharError.InvalidUtf8`*
* `[x]` `utf8_decoded_len(s: str, offset: i64) -> i64 ! CharError` — *契约：返回 `offset` 处码点占用字节数 `1..4`*
* `[x]` `str_is_char_boundary(s: str, idx: i64) -> bool` — *契约：`idx == 0 || idx == s.len()` 为 `true`；`idx < 0 || idx > s.len()` 为 `false`；续字节位置为 `false`*
* `[x]` `str_char_count(s: str) -> i64 ! CharError` — *契约：`ensures result <= s.len()`，非法 UTF-8 报 `CharError.InvalidUtf8`*

### 🟢 Stage 3：UTF-8 校验与基本平面 Unicode 分类 (`3 / 3` 已完成 ✅)
* `[x]` `utf8_validate(s: str) -> bool` — *契约：拒绝过长编码、代理区码点与截断序列*
* `[x]` `str_from_utf8(raw: []u8) -> str ! CharError` — *契约：校验失败报 `CharError.InvalidUtf8`，`ensures result.len() == raw.len()`*
* `[x]` `char_is_alphabetic_bmp(cp: i64) -> bool` — *契约：覆盖基本多文种平面字母类（拉丁/希腊/西里尔/CJK 表意）*

### 🟢 Stage 4：有损解码与大小写折叠 (`2 / 2` 已完成 ✅)
* `[x]` `str_from_utf8_lossy(raw: []u8, mut out: StringBuf) -> i64 ! CharError` — *契约：非法序列替换为 `U+FFFD`，`ensures out.len >= old(out.len)`*
* `[x]` `char_to_lower_bmp(cp: i64) -> i64` — *契约：基本平面简单小写映射，无映射返回原值*

---

## 7. `std::str::search` 四阶段 API 清单 (`24 / 24`)

> **意图说明**：`str` 上的子串搜索、分割、替换与修剪自由函数；结果均为对原 `str` 的零拷贝窗口（`StrSliceView` 或下标），仅 `replace*` / `repeat` / `join` / `concat` 写入 `StringBuf`。已有 `StrSliceView.find_byte` / `trim_ascii` / `eq_ignore_ascii_case`（见 §3）与 `parse_*`（见 §3 与 §8）**保留不动、不在此重复添加**；本模块同类功能一律使用 `str_` / `trim_` 前缀自由函数命名以避免 `fn_key` 冲突。

### 🟢 Stage 1：最小契约骨架 (`10 / 10` 已完成 ✅)
* `[x]` `str_contains(hay: str, needle: str) -> bool` — *契约：`ensures result == (str_find(hay, needle, 0) >= 0)`*
* `[x]` `str_find(hay: str, needle: str, from_idx: i64) -> i64 ! SearchError` — *契约：`requires from_idx >= 0 && from_idx <= hay.len() else SearchError.OutOfRange`，未找到返回 `-1`*
* `[x]` `str_rfind(hay: str, needle: str) -> i64` — *契约：未找到返回 `-1`，空 `needle` 返回 `hay.len()`*
* `[x]` `str_find_char(hay: str, cp: i64, from_idx: i64) -> i64 ! SearchError` — *契约：`requires from_idx >= 0 && from_idx <= hay.len() else SearchError.OutOfRange`*
* `[x]` `str_count_matches(hay: str, needle: str) -> i64` — *契约：非重叠计数，空 `needle` 返回 `0`*
* `[x]` `trim_start(s: str) -> str` — *契约：`ensures result.len() <= s.len()`，去除前导 ASCII 空白*
* `[x]` `trim_end(s: str) -> str` — *契约：`ensures result.len() <= s.len()`，去除尾部 ASCII 空白*
* `[x]` `trim_both(s: str) -> str` — *契约：`ensures result.len() <= s.len()`*
* `[x]` `str_strip_prefix(s: str, prefix: str) -> str ! SearchError` — *契约：不匹配时 `SearchError.NotFound`，`ensures result.len() == s.len() - prefix.len()`*
* `[x]` `str_strip_suffix(s: str, suffix: str) -> str ! SearchError` — *契约：不匹配时 `SearchError.NotFound`，`ensures result.len() == s.len() - suffix.len()`*

### 🟢 Stage 2：分割、迭代与替换 (`8 / 8` 已完成 ✅)
* `[x]` `str_split_once(s: str, delim: str) -> SplitPair ! SearchError` — *契约：`requires delim.len() > 0 else SearchError.EmptyPattern`，未找到报 `SearchError.NotFound`*
* `[x]` `str_split(s: str, delim: str) -> SplitIter ! SearchError` — *契约：`requires delim.len() > 0 else SearchError.EmptyPattern`*
* `[x]` `str_splitn(s: str, delim: str, limit: i64) -> SplitIter ! SearchError` — *契约：`requires limit >= 1 && delim.len() > 0 else SearchError.EmptyPattern`，段数 `<= limit`*
* `[x]` `str_rsplit(s: str, delim: str) -> SplitIter ! SearchError` — *契约：`requires delim.len() > 0 else SearchError.EmptyPattern`，自尾向头产出*
* `[x]` `str_lines(s: str) -> SplitIter` — *契约：按 LF 与 CRLF 切分，不产出尾部空行*
* `[x]` `str_split_whitespace(s: str) -> SplitIter` — *契约：丢弃空段，按 ASCII 空白切分*
* `[x]` `str_replace(s: str, from: str, to: str, mut out: StringBuf) -> i64 ! SearchError` — *契约：`requires from.len() > 0 else SearchError.EmptyPattern`，返回替换次数*
* `[x]` `str_replacen(s: str, from: str, to: str, limit: i64, mut out: StringBuf) -> i64 ! SearchError` — *契约：`requires from.len() > 0 && limit >= 0 else SearchError.EmptyPattern`，替换次数 `<= limit`*

### 🟢 Stage 3：模式修剪、重复与拼接 (`4 / 4` 已完成 ✅)
* `[x]` `trim_matches(s: str, pat: str) -> str ! SearchError` — *契约：`requires pat.len() > 0 else SearchError.EmptyPattern`，两端反复剥离 `pat`*
* `[x]` `trim_start_matches(s: str, pat: str) -> str ! SearchError` — *契约：`requires pat.len() > 0 else SearchError.EmptyPattern`*
* `[x]` `str_repeat(s: str, count: i64, mut out: StringBuf) -> i64 ! SearchError` — *契约：`requires count >= 0 else SearchError.OutOfRange`，`ensures out.len == old(out.len) + s.len() * count`*
* `[x]` `str_join(parts: []str, sep: str, mut out: StringBuf) -> i64 ! SearchError` — *契约：写入长度等于各段长度和加 `sep.len() * (parts.len() - 1)`*

### 🟢 Stage 4：拼接与忽略大小写比较 (`2 / 2` 已完成 ✅)
* `[x]` `str_concat(parts: []str, mut out: StringBuf) -> i64 ! SearchError` — *契约：等价于 `str_join(parts, "", out)`*
* `[x]` `str_eq_ignore_ascii_case(a: str, b: str) -> bool` — *契约：自由函数形式，不依赖 `StrSliceView`；仅折叠 ASCII 字母*

---

## 8. `std::str::parse` 四阶段 API 清单 (`19 / 19`)

> **意图说明**：数值/布尔解析与字符串化自由函数。已有 `StrSliceView.parse_i64` / `parse_u64`（§3 Stage 3）是视图局部辅助（需 `raw` 与边界校验），本模块函数直接作用于 `str` 并支持进制；二者保留并存，不互相替代。`FromStr` / `ToStr` 为契约 trait，分别由 `parse_*` 与 `*_to_str` 实现，并与 `std::str::fmt` 的 `ToStr` 特征对齐。

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `parse_i64(s: str, radix: i64) -> i64 ! ParseError` — *契约：`requires radix >= 2 && radix <= 36 else ParseError.InvalidRadix`，空串报 `ParseError.Empty`，非法字符报 `ParseError.InvalidDigit`，溢出报 `ParseError.Overflow`*
* `[x]` `parse_u64(s: str, radix: i64) -> i64 ! ParseError` — *契约：同 `parse_i64`，拒绝前导 `-`，以 `i64` 位模式承载 `u64`*
* `[x]` `parse_i64_dec(s: str) -> i64 ! ParseError` — *契约：等价于 `parse_i64(s, 10)`*
* `[x]` `parse_bool(s: str) -> bool ! ParseError` — *契约：仅接受 `"true"` / `"false"`，否则 `ParseError.InvalidBool`*
* `[x]` `i64_to_str(val: i64, mut out: StringBuf) -> i64 ! ParseError` — *契约：十进制，`ensures out.len > old(out.len)`*
* `[x]` `u64_to_str(val: i64, mut out: StringBuf) -> i64 ! ParseError` — *契约：按无符号解释十进制输出*
* `[x]` `bool_to_str(flag: bool) -> str` — *契约：返回 `"true"` 或 `"false"`*
* `[x]` `digit_value(cp: i64, radix: i64) -> i64` — *契约：无效数位返回 `-1`，`ensures result == -1 || (result >= 0 && result < radix)`*

### 🟢 Stage 2：浮点与进制输出 (`6 / 6` 已完成 ✅)
* `[x]` `parse_f64(s: str) -> f64 ! ParseError` — *契约：接受十进制与科学计数法，`inf`/`nan` 拒绝并报 `ParseError.InvalidFloat`，空串报 `ParseError.Empty`*
* `[x]` `f64_to_str(val: f64, mut out: StringBuf) -> i64 ! ParseError` — *契约：最短往返表示，`parse_f64(f64_to_str(x)) == x`*
* `[x]` `i64_to_str_radix(val: i64, radix: i64, mut out: StringBuf) -> i64 ! ParseError` — *契约：`requires radix >= 2 && radix <= 36 else ParseError.InvalidRadix`*
* `[x]` `parse_i64_prefix(s: str, radix: i64) -> ParsePrefix ! ParseError` — *契约：解析最长合法数字前缀并返回消耗字节数，无数字报 `ParseError.Empty`*
* `[x]` `parse_i64_auto(s: str) -> i64 ! ParseError` — *契约：识别 `0x` / `0o` / `0b` 前缀并回退十进制*
* `[x]` `parse_u64_dec(s: str) -> i64 ! ParseError` — *契约：等价于 `parse_u64(s, 10)`*

### 🟢 Stage 3：契约 trait 与宽松解析 (`3 / 3` 已完成 ✅)
* `[x]` `FromStr.from_str(s: str) -> Self ! ParseError` — *契约：trait 约定，失败必须返回 `ParseError` 而非 panic*
* `[x]` `ToStr.to_str(self) -> str` — *契约：trait 约定，与 `std::str::fmt` 的 `ToStr` 为同一特征，不重复声明*
* `[x]` `parse_i64_trimmed(s: str, radix: i64) -> i64 ! ParseError` — *契约：先去除两端 ASCII 空白再解析*

### 🟢 Stage 4：f64 精度控制与解析错误定位 (`2 / 2` 已完成 ✅)
* `[x]` `f64_to_str_prec(val: f64, precision: i64, mut out: StringBuf) -> i64 ! ParseError` — *契约：`requires precision >= 0 && precision <= 17 else ParseError.InvalidPrecision`*
* `[x]` `parse_error_offset(s: str, radix: i64) -> i64` — *契约：返回首个非法字节下标，全部合法返回 `-1`*

---

## 9. `std::str::cstr` 四阶段 API 清单 (`16 / 16`)

> **意图说明**：以 NUL 结尾的 FFI 字符串；`CStr` 为借用视图，`CString` 为拥有型缓冲（`own`）。与 `std::ffi::c_abi` 配合，仅在 FFI 边界使用，内部文本一律使用 `str`。

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `CString.from_str_checked(s: str) -> CString ! CStrError` — *契约：`s` 含内部 NUL 报 `CStrError.InteriorNul`，`ensures result.len() == s.len()`*
* `[x]` `CString.new_empty() -> CString` — *契约：`ensures result.len() == 0`，仅含终止 NUL*
* `[x]` `CString.len(self) -> i64` — *契约：不含终止 NUL*
* `[x]` `CString.is_empty(self) -> bool` — *契约：`ensures result == (self.len() == 0)`*
* `[x]` `CString.as_ptr(self) -> *u8` — *契约：返回指针以 NUL 结尾，生命周期受 `self` 约束*
* `[x]` `CString.to_str(self) -> str ! CStrError` — *契约：非法 UTF-8 报 `CStrError.InvalidUtf8`*
* `[x]` `CString.drop_cstring(own self) -> i64` — *契约：释放底层缓冲，所有权终结*
* `[x]` `CStr.interior_nul_pos(s: str) -> i64` — *契约：返回首个 NUL 下标，无则 `-1`*

### 🟢 Stage 2：借用视图与 FFI 互转 (`5 / 5` 已完成 ✅)
* `[x]` `CStr.from_ptr_checked(p: *u8, max_len: i64) -> CStr ! CStrError` — *契约：`requires max_len >= 0 else CStrError.OutOfRange`，`max_len` 内无 NUL 报 `CStrError.MissingNul`*
* `[x]` `CStr.len(self) -> i64` — *契约：不含终止 NUL*
* `[x]` `CStr.to_str(self) -> str ! CStrError` — *契约：非法 UTF-8 报 `CStrError.InvalidUtf8`*
* `[x]` `CStr.to_cstring(self) -> CString` — *契约：深拷贝，`ensures result.len() == self.len()`*
* `[x]` `CString.as_cstr(self) -> CStr` — *契约：零拷贝借用，`ensures result.len() == self.len()`*

### 🟢 Stage 3：比较与 `c_abi` 集成 (`2 / 2` 已完成 ✅)
* `[x]` `CStr.equals(self, other: CStr) -> bool` — *契约：逐字节比较至 NUL*
* `[x]` `CString.into_raw(own self) -> *u8` — *契约：转移所有权给 `std::ffi::c_abi` 调用方，需 `effects [Ffi]` 配对回收*

### 🟢 Stage 4：回收配对 (`1 / 1` 已完成 ✅)
* `[x]` `CString.from_raw(own p: *u8) -> CString ! CStrError` — *契约：仅接受 `into_raw` 产出的指针，否则 `CStrError.ForeignPointer`*

