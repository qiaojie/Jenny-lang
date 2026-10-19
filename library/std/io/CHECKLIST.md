# `std::io` 子域意图蓝图与四阶段 API 检查清单 (`std/io/CHECKLIST.md`)

> **所属层级**：Layer 3（可寻址内存流、缓冲通道与防逃逸规范化路径层，依赖 `std::mem::raw_buf`）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`cursor.jni`](./cursor.jni)、[`buf_io.jni`](./buf_io.jni)、[`path_buf.jni`](./path_buf.jni)  
> **自动审计**：`python compiler/spindle/spindle.py std-check --domain io`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::io` 为上层协议解析器与文件系统提供零越界、零路径逃逸（Path Traversal Escape）的内存流与路径抽象：
1. **`std::io::cursor::IoCursor`**：强制 `0 <= pos <= filled <= buf.cap` 结构不变式，杜绝 Rust `Cursor` 允许游标越过已填充末尾引发的静默零读取漏洞；
2. **`std::io::buf_io::BufChannel`**：统一缓冲读写水位（`0 <= read_pos <= write_pos <= buf.cap`）与原地 `compact()` 帧紧凑化；
3. **`std::io::path_buf::PathBuf`**：在内存中维护规范化的路径组件栈，在 `normalize_parent()` 时静态/运行期阻断越过根节点的 `..` 目录穿越攻击（`PathError.TraversalEscape`）。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/Iter) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::io::cursor`** | [`cursor.jni`](./cursor.jni) | `8 / 8` ✅ | `6 / 6` ✅ | `2 / 2` ✅ | `2 / 2` ✅ | **18 / 18** (`100%`) |
| **`std::io::buf_io`** | [`buf_io.jni`](./buf_io.jni) | `7 / 7` ✅ | `6 / 6` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **16 / 16** (`100%`) |
| **`std::io::path_buf`** | [`path_buf.jni`](./path_buf.jni) | `7 / 7` ✅ | `6 / 6` ✅ | `2 / 2` ✅ | `2 / 2` ✅ | **17 / 17** (`100%`) |
| **子域合计** | **3 个模块** | **`22 / 22` (100%)** | **`18 / 18` (100%)** | **`6 / 6` (100%)** | **`5 / 5` (100%)** | **`51 / 51` (`100%`)** |

---

## 3. `std::io::cursor` 四阶段 API 清单 (`18 / 18`)

### 🟢 Stage 1：最小契约骨架 (`8 / 8` 已完成 ✅)
* `[x]` `IoCursor.new() -> IoCursor`
* `[x]` `IoCursor.with_capacity(cap: i64) -> IoCursor ! CursorError`
* `[x]` `IoCursor.remaining(self) -> i64`
* `[x]` `IoCursor.write_word(mut self, val: i64) -> i64 ! CursorError`
* `[x]` `IoCursor.read_word(mut self) -> i64 ! CursorError`
* `[x]` `IoCursor.seek_to(mut self, target_pos: i64) -> i64 ! CursorError`
* `[x]` `IoCursor.rewind(mut self) -> i64`
* `[x]` `IoCursor.drop_cursor(mut self) -> i64`

### 🟢 Stage 2：生产核心方法面补齐 (`6 / 6` 已完成 ✅)
> **意图说明**：剔除 `pos`/`filled`/`buf.cap` 等 `pub` 字段的平凡 Getter，聚焦 EOF 查询、相对偏移寻址（`seek_relative`）、跳至末尾、非破坏性窥视（`peek_word`）、已填充截断与清空重置。
* `[x]` `IoCursor.is_eof(self) -> bool` — *契约：`ensures result == (self.pos == self.filled)`*
* `[x]` `IoCursor.seek_relative(mut self, delta: i64) -> i64 ! CursorError` — *契约：`requires self.pos + delta >= 0 && self.pos + delta <= self.filled else CursorError.InvalidSeek`，`ensures self.pos == old(self.pos) + delta`*
* `[x]` `IoCursor.seek_to_end(mut self) -> i64` — *契约：`ensures self.pos == self.filled && result == self.pos`*
* `[x]` `IoCursor.peek_word(self) -> i64 ! CursorError` — *契约：`requires self.pos < self.filled else CursorError.UnexpectedEof`*
* `[x]` `IoCursor.truncate_filled(mut self, new_filled: i64) -> i64 ! CursorError` — *契约：`requires new_filled >= 0 && new_filled <= self.filled else CursorError.InvalidSeek`*
* `[x]` `IoCursor.clear(mut self) -> i64` — *契约：`ensures self.pos == 0 && self.filled == 0`*

### 🟢 Stage 3：16 位小端序整数读写 (`2 / 2` 已完成 ✅)
* `[x]` `IoCursor.write_u16_le(mut self, val: i64) -> i64 ! CursorError`
* `[x]` `IoCursor.read_u16_le(mut self) -> i64 ! CursorError`

### 🟢 Stage 4：32 位小端序对称读写 (`2 / 2` 已完成 ✅)
* `[x]` `IoCursor.write_u32_le(mut self, val: i64) -> i64 ! CursorError`
* `[x]` `IoCursor.read_u32_le(mut self) -> i64 ! CursorError`

---

## 4. `std::io::buf_io` 四阶段 API 清单 (`16 / 16`)

### 🟢 Stage 1：最小契约骨架 (`7 / 7` 已完成 ✅)
* `[x]` `BufChannel.with_capacity(cap: i64) -> BufChannel ! BufIoError`
* `[x]` `BufChannel.unread_len(self) -> i64`
* `[x]` `BufChannel.write_frame(mut self, payload: i64) -> i64 ! BufIoError`
* `[x]` `BufChannel.read_frame(mut self) -> i64 ! BufIoError`
* `[x]` `BufChannel.compact(mut self) -> i64 ! BufIoError`
* `[x]` `BufChannel.flush_all(mut self) -> i64`
* `[x]` `BufChannel.drop_channel(mut self) -> i64`

### 🟢 Stage 2：生产核心方法面补齐 (`6 / 6` 已完成 ✅)
> **意图说明**：剔除 `buf.cap`/`flushed_count` 等 `pub` 字段 Getter，聚焦零容量构造、空判断、剩余可写水位、首帧窥视（`peek_frame`）、批量跳过（`skip_frames`）与清空重置。
* `[x]` `BufChannel.new() -> BufChannel` — *契约：`ensures result.read_pos == 0 && result.write_pos == 0 && result.buf.cap == 0`*
* `[x]` `BufChannel.is_empty(self) -> bool` — *契约：`ensures result == (self.read_pos == self.write_pos)`*
* `[x]` `BufChannel.available_write_cap(self) -> i64` — *契约：`ensures result == self.buf.cap - self.write_pos && result >= 0`*
* `[x]` `BufChannel.peek_frame(self) -> i64 ! BufIoError` — *契约：`requires self.read_pos < self.write_pos else BufIoError.BufferUnderflow`*
* `[x]` `BufChannel.skip_frames(mut self, count: i64) -> i64 ! BufIoError` — *契约：`requires count >= 0 && self.read_pos + count <= self.write_pos else BufIoError.BufferUnderflow`，`ensures self.read_pos == old(self.read_pos) + count`*
* `[x]` `BufChannel.clear_reset(mut self) -> i64` — *契约：`ensures self.read_pos == 0 && self.write_pos == 0`*

### 🟢 Stage 3：批量重复写入与预留 (`2 / 2` 已完成 ✅)
* `[x]` `BufChannel.reserve(mut self, additional: i64) -> i64 ! BufIoError`
* `[x]` `BufChannel.write_repeat_frame(mut self, payload: i64, count: i64) -> i64 ! BufIoError`

### 🟢 Stage 4：批量抽干与自动析构 (`1 / 1` 已完成 ✅)
* `[x]` `BufChannel.drain_count(mut self, count: i64) -> i64 ! BufIoError`

---

## 5. `std::io::path_buf` 四阶段 API 清单 (`17 / 17`)

### 🟢 Stage 1：最小契约骨架 (`7 / 7` 已完成 ✅)
* `[x]` `PathBuf.new(is_abs: i64) -> PathBuf ! PathError`
* `[x]` `PathBuf.depth(self) -> i64`
* `[x]` `PathBuf.push_segment(mut self, seg_id: i64) -> i64 ! PathError`
* `[x]` `PathBuf.pop_segment(mut self) -> i64 ! PathError`
* `[x]` `PathBuf.normalize_parent(mut self) -> i64 ! PathError`
* `[x]` `PathBuf.leaf_segment(self) -> i64 ! PathError`
* `[x]` `PathBuf.drop_path(mut self) -> i64`

### 🟢 Stage 2：生产核心方法面补齐 (`6 / 6` 已完成 ✅)
> **意图说明**：补齐绝对路径判断（剔除与 `!is_absolute()` 等价的 `is_relative`）、空路径判断、根段/父段/任意层级段读取以及清空重置。
* `[x]` `PathBuf.is_absolute(self) -> bool` — *契约：`ensures result == (self.is_abs == 1)`*
* `[x]` `PathBuf.is_empty(self) -> bool` — *契约：`ensures result == (self.depth == 0)`*
* `[x]` `PathBuf.root_segment(self) -> i64 ! PathError` — *契约：`requires self.depth > 0 else PathError.EmptyPath`*
* `[x]` `PathBuf.segment_at(self, idx: i64) -> i64 ! PathError` — *契约：`requires idx >= 0 && idx < self.depth else PathError.EmptyPath`*
* `[x]` `PathBuf.parent_segment(self) -> i64 ! PathError` — *契约：`requires self.depth >= 2 else PathError.EmptyPath`*
* `[x]` `PathBuf.clear(mut self) -> i64` — *契约：`ensures self.depth == 0`*

### 🟢 Stage 3：前缀匹配与路径拼接 (`2 / 2` 已完成 ✅)
* `[x]` `PathBuf.has_prefix(self, prefix: PathBuf) -> bool`
* `[x]` `PathBuf.join_from(mut self, child: PathBuf) -> i64 ! PathError`

### 🟢 Stage 4：路径相等比较与段迭代器 (`2 / 2` 已完成 ✅)
* `[x]` `PathBuf.equals_path(self, other: PathBuf) -> bool`
* `[x]` `PathBuf.iter_segments(self) -> i64` (`iter fn`)

