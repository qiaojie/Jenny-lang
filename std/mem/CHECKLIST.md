# `std::mem` 子域意图蓝图与四阶段 API 检查清单 (`std/mem/CHECKLIST.md`)

> **所属层级**：Layer 1（确定性内存与区域分配层，依赖 `std::rt::intrinsics`）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`raw_buf.jni`](./raw_buf.jni)、[`arena.jni`](./arena.jni)  
> **自动审计**：`python compiler/spindle/spindle.py std-check --domain mem`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::mem` 是整个标准库所有容器（`Vec`, `VecDeque`, `HashMap`, `LruCache`）、字符串构建器（`StringBuf`, `FmtBuffer`）与 I/O 流（`IoCursor`, `BufChannel`）的唯一内存底座：
1. **`std::mem::raw_buf::RawBuf`**：封装连续原生堆内存（`*T`），保证零容量零分配（`cap == 0 <=> ptr == 0`）、几何级数 $2\times$ 扩容以及确定性释放；
2. **`std::mem::arena::BumpArena` & `Immix`**：封装 $O(1)$ 8 字节对齐线性区域分配器（支持嵌套 `checkpoint`/`rollback`）与 64KB 块 / 128B 行结构的 Immix 标记-区域回收池。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/RAII) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::mem::raw_buf`** | [`raw_buf.jni`](./raw_buf.jni) | `7 / 7` ✅ | `0 / 8` 🎯 | `0 / 2` ⏳ | `0 / 1` ⏳ | **7 / 18** (`38.9%`) |
| **`std::mem::arena`** | [`arena.jni`](./arena.jni) | `7 / 7` ✅ | `0 / 7` 🎯 | `0 / 2` ⏳ | `0 / 2` ⏳ | **7 / 18** (`38.9%`) |
| **子域合计** | **2 个模块** | **`14 / 14` (100%)** | **`0 / 15` (0%)** | **`0 / 4` (0%)** | **`0 / 3` (0%)** | **`14 / 36` (`38.9%`)** |

---

## 3. `std::mem::raw_buf` 四阶段 API 清单 (`Stage 1 ~ Stage 4`)

### 🟢 Stage 1：最小契约骨架 (`Skeleton` — `7 / 7` 已完成 ✅)
* `[x]` `RawBuf.new(cap: i64) -> RawBuf ! MemError`
* `[x]` `RawBuf.capacity(self) -> i64`
* `[x]` `RawBuf.read_at(self, idx: i64) -> i64 ! MemError`
* `[x]` `RawBuf.write_at(mut self, idx: i64, val: i64) -> i64 ! MemError`
* `[x]` `RawBuf.grow(mut self, min_cap: i64) -> i64 ! MemError`
* `[x]` `RawBuf.copy_within(mut self, src_off: i64, dst_off: i64, count: i64) -> i64 ! MemError`
* `[x]` `RawBuf.release(mut self) -> i64`

### 🎯 Stage 2：生产核心方法面补齐 (`Core Production APIs` — `0 / 8` 待完成)
> **意图说明**：补齐容量收缩（`shrink_to`）、原地元素交换（`swap_at`）、区间填充/清零（`fill_range`/`zero_range`）、跨缓冲区拷贝（`copy_from`）与区间比较（`equals_range`），支撑上层容器的高级批量操作。
* `[ ]` `RawBuf.is_allocated(self) -> bool` — *契约：`ensures result == (self.cap > 0 && self.ptr != 0)`*
* `[ ]` `RawBuf.shrink_to(mut self, new_cap: i64) -> i64 ! MemError` — *契约：`requires new_cap >= 0 && new_cap <= self.cap else MemError.InvalidCopyRange`，`ensures self.cap == new_cap`*
* `[ ]` `RawBuf.swap_at(mut self, idx_a: i64, idx_b: i64) -> i64 ! MemError` — *契约：`requires idx_a >= 0 && idx_a < self.cap && idx_b >= 0 && idx_b < self.cap else MemError.OutOfBounds`，`ensures self.cap == old(self.cap)`*
* `[ ]` `RawBuf.fill_range(mut self, start: i64, count: i64, val: i64) -> i64 ! MemError` — *契约：`requires start >= 0 && count >= 0 else MemError.InvalidCopyRange`，`requires start + count <= self.cap else MemError.OutOfBounds`，`ensures result == count`*
* `[ ]` `RawBuf.zero_range(mut self, start: i64, count: i64) -> i64 ! MemError` — *契约：`requires start >= 0 && count >= 0 else MemError.InvalidCopyRange`，`requires start + count <= self.cap else MemError.OutOfBounds`，`ensures result == count`*
* `[ ]` `RawBuf.copy_from(mut self, dst_off: i64, other: RawBuf, src_off: i64, count: i64) -> i64 ! MemError` — *契约：`requires count >= 0 && dst_off >= 0 && src_off >= 0 else MemError.InvalidCopyRange`，`requires dst_off + count <= self.cap && src_off + count <= other.cap else MemError.OutOfBounds`，`ensures result == count`*
* `[ ]` `RawBuf.equals_range(self, self_off: i64, other: RawBuf, other_off: i64, count: i64) -> bool ! MemError` — *契约：`requires count >= 0 && self_off >= 0 && other_off >= 0 else MemError.InvalidCopyRange`，`requires self_off + count <= self.cap && other_off + count <= other.cap else MemError.OutOfBounds`*
* `[ ]` `RawBuf.as_raw_ptr(self) -> i64` — *契约：`ensures result == self.ptr`*

### ⏳ Stage 3：泛型 `<T>` 与自动 RAII 析构 (`Generics & Auto-Drop` — `0 / 2` 待完成)
* `[ ]` `RawBuf.with_zeroed(cap: i64) -> RawBuf ! MemError`
* `[ ]` `RawBuf.drop(own self)` *(替代手工 `release`)*

### ⏳ Stage 4：字典序比较与对齐重分配 (`Production v1.0` — `0 / 1` 待完成)
* `[ ]` `RawBuf.compare_range(self, self_off: i64, other: RawBuf, other_off: i64, count: i64) -> i64 ! MemError`

---

## 4. `std::mem::arena` 四阶段 API 清单 (`Stage 1 ~ Stage 4`)

### 🟢 Stage 1：最小契约骨架 (`Skeleton` — `7 / 7` 已完成 ✅)
* `[x]` `BumpArena.new(capacity: i64) -> BumpArena ! ArenaError`
* `[x]` `BumpArena.alloc_aligned(mut self, size_bytes: i64) -> i64 ! ArenaError`
* `[x]` `BumpArena.checkpoint(self) -> i64`
* `[x]` `BumpArena.rollback(mut self, watermark: i64) -> i64 ! ArenaError`
* `[x]` `BumpArena.reset(mut self) -> i64`
* `[x]` `immix_spawn_node(id: i64, payload: i64, next: ^ImmixNode?) -> ^ImmixNode`
* `[x]` `immix_collect_keep_two(r1: ^ImmixNode, r2: ^ImmixNode) -> i64`

### 🎯 Stage 2：生产核心方法面补齐 (`Core Production APIs` — `0 / 7` 待完成)
> **意图说明**：补齐 `BumpArena` 容量/已用/剩余/峰值查询、容量预检（`can_alloc`）与数组块分配（`alloc_array`），方便编译器 AST 与格式化器精确监控区域内存水位。
* `[ ]` `BumpArena.capacity(self) -> i64` — *契约：`ensures result == self.capacity`*
* `[ ]` `BumpArena.used_bytes(self) -> i64` — *契约：`ensures result == self.used`*
* `[ ]` `BumpArena.remaining_bytes(self) -> i64` — *契约：`ensures result == self.capacity - self.used && result >= 0`*
* `[ ]` `BumpArena.peak_bytes(self) -> i64` — *契约：`ensures result == self.peak_used`*
* `[ ]` `BumpArena.alloc_count(self) -> i64` — *契约：`ensures result == self.allocs`*
* `[ ]` `BumpArena.can_alloc(self, size_bytes: i64) -> bool` — *契约：`requires size_bytes >= 0`*
* `[ ]` `BumpArena.alloc_array(mut self, elem_size: i64, count: i64) -> i64 ! ArenaError` — *契约：`requires elem_size > 0 && count > 0 else ArenaError.InvalidRequest`，`ensures self.used > old(self.used) && self.allocs == old(self.allocs) + 1`*

### ⏳ Stage 3：类型化区域分配 (`*in(arena) T` & Reset Peak — `0 / 2` 待完成)
* `[ ]` `BumpArena.reset_peak(mut self) -> i64`
* `[ ]` `immix_active_blocks() -> i64`

### ⏳ Stage 4：Immix 增量清扫与统计 (`Production v1.0` — `0 / 2` 待完成)
* `[ ]` `immix_live_lines() -> i64`
* `[ ]` `immix_collect_all() -> i64`

---

## 5. 子 Agent 闭环执行 SOP (`Intent -> .jni -> .jn -> Verify`)
1. 先在 [`raw_buf.jni`](./raw_buf.jni) / [`arena.jni`](./arena.jni) 中补齐目标 Stage 的函数签名与霍尔契约；
2. 再在 [`raw_buf.jn`](./raw_buf.jn) / [`arena.jn`](./arena.jn) 与 `.rs` 中实现；
3. 运行 `python compiler/jenny-flow/jenny_flow.py std/mem/raw_buf.jni`、`python compiler/jenny-flow/jenny_flow.py std/mem/arena.jni` 及 `python compiler/spindle/spindle.py std-check --domain mem` 验收并勾选 `[x]`。
