# `std::collections` 子域意图蓝图与四阶段 API 检查清单 (`std/collections/CHECKLIST.md`)

> **所属层级**：Layer 2（线性与哈希容器层，依赖 `std::mem::raw_buf`）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`vec.jni`](./vec.jni)、[`vec_deque.jni`](./vec_deque.jni)、[`hash_map.jni`](./hash_map.jni)、[`lru_cache.jni`](./lru_cache.jni)  
> **自动审计**：`python compiler/spindle/spindle.py std-check --domain collections`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::collections` 基于 `std::mem::raw_buf::RawBuf` 构建四大零 `unsafe` 指针算术的基础容器，所有容量扩缩、环形回绕、开放寻址负载因子（$\le 75\%$）与双向链表 MRU 提升均由 `.jni` 结构体 `invariant` 实时守卫。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/Iter) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::collections::vec`** | [`vec.jni`](./vec.jni) | `14 / 14` ✅ | `0 / 12` 🎯 | `0 / 4` ⏳ | `0 / 2` ⏳ | **14 / 32** (`43.8%`) |
| **`std::collections::vec_deque`** | [`vec_deque.jni`](./vec_deque.jni) | `13 / 13` ✅ | `0 / 9` 🎯 | `0 / 3` ⏳ | `0 / 1` ⏳ | **13 / 26** (`50.0%`) |
| **`std::collections::hash_map`** | [`hash_map.jni`](./hash_map.jni) | `11 / 11` ✅ | `0 / 8` 🎯 | `0 / 3` ⏳ | `0 / 2` ⏳ | **11 / 24** (`45.8%`) |
| **`std::collections::lru_cache`** | [`lru_cache.jni`](./lru_cache.jni) | `7 / 7` ✅ | `0 / 9` 🎯 | `0 / 2` ⏳ | `0 / 2` ⏳ | **7 / 20** (`35.0%`) |
| **子域合计** | **4 个模块** | **`45 / 45` (100%)** | **`0 / 38` (0%)** | **`0 / 12` (0%)** | **`0 / 7` (0%)** | **`45 / 102` (`44.1%`)** |

---

## 3. `std::collections::vec` 四阶段 API 清单 (`14 / 32`)

### 🟢 Stage 1：最小契约骨架 (`14 / 14` 已完成 ✅)
* `[x]` `Vec.new() -> Vec`
* `[x]` `Vec.with_capacity(cap: i64) -> Vec ! VecError`
* `[x]` `Vec.len(self) -> i64`
* `[x]` `Vec.capacity(self) -> i64`
* `[x]` `Vec.is_empty(self) -> bool`
* `[x]` `Vec.reserve(mut self, additional: i64) -> i64 ! VecError`
* `[x]` `Vec.push(mut self, val: i64) -> i64 ! VecError`
* `[x]` `Vec.pop(mut self) -> i64 ! VecError`
* `[x]` `Vec.get(self, idx: i64) -> i64 ! VecError`
* `[x]` `Vec.set(mut self, idx: i64, val: i64) -> i64 ! VecError`
* `[x]` `Vec.insert_at(mut self, idx: i64, val: i64) -> i64 ! VecError`
* `[x]` `Vec.remove_at(mut self, idx: i64) -> i64 ! VecError`
* `[x]` `Vec.clear(mut self) -> i64`
* `[x]` `Vec.drop_vec(mut self) -> i64`

### 🎯 Stage 2：生产核心方法面补齐 (`0 / 12` 待完成)
> **意图说明**：补齐首尾访问、$O(1)$ 尾部交换删除（`swap_remove`）、原地截断/填充/翻转/排序、线性查找与二分查找。
* `[ ]` `Vec.first(self) -> i64 ! VecError` — *契约：`requires self.len > 0 else VecError.EmptyVec`*
* `[ ]` `Vec.last(self) -> i64 ! VecError` — *契约：`requires self.len > 0 else VecError.EmptyVec`*
* `[ ]` `Vec.swap_remove(mut self, idx: i64) -> i64 ! VecError` — *契约：`requires idx >= 0 && idx < self.len else VecError.IndexOutOfBounds`，`ensures self.len == old(self.len) - 1`*
* `[ ]` `Vec.swap(mut self, idx_a: i64, idx_b: i64) -> i64 ! VecError` — *契约：`requires idx_a >= 0 && idx_a < self.len && idx_b >= 0 && idx_b < self.len else VecError.IndexOutOfBounds`，`ensures self.len == old(self.len)`*
* `[ ]` `Vec.truncate(mut self, new_len: i64) -> i64 ! VecError` — *契约：`requires new_len >= 0 && new_len <= self.len else VecError.IndexOutOfBounds`，`ensures self.len == new_len`*
* `[ ]` `Vec.resize(mut self, new_len: i64, fill_val: i64) -> i64 ! VecError` — *契约：`requires new_len >= 0 && new_len <= 1048576 else VecError.CapacityOverflow`，`ensures self.len == new_len`*
* `[ ]` `Vec.fill(mut self, val: i64) -> i64` — *契约：`ensures self.len == old(self.len) && result == self.len`*
* `[ ]` `Vec.contains(self, target: i64) -> bool`
* `[ ]` `Vec.index_of(self, target: i64) -> i64` — *契约：`ensures result >= -1 && result < self.len`*
* `[ ]` `Vec.reverse(mut self) -> i64` — *契约：`ensures self.len == old(self.len)`*
* `[ ]` `Vec.sort_asc(mut self) -> i64` — *契约：`ensures self.len == old(self.len)`*
* `[ ]` `Vec.binary_search(self, target: i64) -> i64` — *契约：`ensures result >= -1 && result < self.len`*

### ⏳ Stage 3：泛型 `<T>`、批量拼接与自动 RAII (`0 / 4` 待完成)
* `[ ]` `Vec.shrink_to_fit(mut self) -> i64 ! VecError`
* `[ ]` `Vec.extend_from(mut self, other: Vec) -> i64 ! VecError`
* `[ ]` `Vec.equals(self, other: Vec) -> bool`
* `[ ]` `Vec.iter(self) -> i64` (`iter fn`)

### ⏳ Stage 4：去重与重复构造 (`0 / 2` 待完成)
* `[ ]` `Vec.from_repeat(val: i64, count: i64) -> Vec ! VecError`
* `[ ]` `Vec.dedup_sorted(mut self) -> i64`

---

## 4. `std::collections::vec_deque` 四阶段 API 清单 (`13 / 26`)

### 🟢 Stage 1：最小契约骨架 (`13 / 13` 已完成 ✅)
* `[x]` `VecDeque.new() -> VecDeque`
* `[x]` `VecDeque.with_capacity(cap: i64) -> VecDeque ! DequeError`
* `[x]` `VecDeque.len(self) -> i64`
* `[x]` `VecDeque.capacity(self) -> i64`
* `[x]` `VecDeque.is_empty(self) -> bool`
* `[x]` `VecDeque.grow_ring(mut self) -> i64 ! DequeError`
* `[x]` `VecDeque.push_back(mut self, val: i64) -> i64 ! DequeError`
* `[x]` `VecDeque.push_front(mut self, val: i64) -> i64 ! DequeError`
* `[x]` `VecDeque.pop_front(mut self) -> i64 ! DequeError`
* `[x]` `VecDeque.pop_back(mut self) -> i64 ! DequeError`
* `[x]` `VecDeque.get(self, logical_idx: i64) -> i64 ! DequeError`
* `[x]` `VecDeque.clear(mut self) -> i64`
* `[x]` `VecDeque.drop_deque(mut self) -> i64`

### 🎯 Stage 2：生产核心方法面补齐 (`0 / 9` 待完成)
> **意图说明**：补齐双端队列的首尾窥视（`front`/`back`）、按逻辑下标覆写与交换、截断、旋转以及环形连续化（`make_contiguous`）。
* `[ ]` `VecDeque.front(self) -> i64 ! DequeError` — *契约：`requires self.len > 0 else DequeError.EmptyDeque`*
* `[ ]` `VecDeque.back(self) -> i64 ! DequeError` — *契约：`requires self.len > 0 else DequeError.EmptyDeque`*
* `[ ]` `VecDeque.set(mut self, logical_idx: i64, val: i64) -> i64 ! DequeError` — *契约：`requires logical_idx >= 0 && logical_idx < self.len else DequeError.IndexOutOfBounds`*
* `[ ]` `VecDeque.swap(mut self, idx_a: i64, idx_b: i64) -> i64 ! DequeError` — *契约：`requires idx_a >= 0 && idx_a < self.len && idx_b >= 0 && idx_b < self.len else DequeError.IndexOutOfBounds`*
* `[ ]` `VecDeque.truncate(mut self, new_len: i64) -> i64 ! DequeError` — *契约：`requires new_len >= 0 && new_len <= self.len else DequeError.IndexOutOfBounds`，`ensures self.len == new_len`*
* `[ ]` `VecDeque.contains(self, target: i64) -> bool`
* `[ ]` `VecDeque.make_contiguous(mut self) -> i64 ! DequeError` — *契约：`ensures self.head == 0 && self.len == old(self.len)`*
* `[ ]` `VecDeque.rotate_left(mut self, k: i64) -> i64 ! DequeError` — *契约：`requires k >= 0 && k <= self.len else DequeError.IndexOutOfBounds`*
* `[ ]` `VecDeque.rotate_right(mut self, k: i64) -> i64 ! DequeError` — *契约：`requires k >= 0 && k <= self.len else DequeError.IndexOutOfBounds`*

### ⏳ Stage 3：容量预留、批量追加与迭代器 (`0 / 3` 待完成)
* `[ ]` `VecDeque.reserve(mut self, additional: i64) -> i64 ! DequeError`
* `[ ]` `VecDeque.extend_back(mut self, other: VecDeque) -> i64 ! DequeError`
* `[ ]` `VecDeque.iter(self) -> i64` (`iter fn`)

### ⏳ Stage 4：容量收缩与切片视图 (`0 / 1` 待完成)
* `[ ]` `VecDeque.shrink_to_fit(mut self) -> i64 ! DequeError`

---

## 5. `std::collections::hash_map` 四阶段 API 清单 (`11 / 24`)

### 🟢 Stage 1：最小契约骨架 (`11 / 11` 已完成 ✅)
* `[x]` `HashMap.new() -> HashMap`
* `[x]` `HashMap.with_capacity(initial_cap: i64) -> HashMap ! MapError`
* `[x]` `HashMap.len(self) -> i64`
* `[x]` `HashMap.capacity(self) -> i64`
* `[x]` `HashMap.is_empty(self) -> bool`
* `[x]` `HashMap.rehash_to(mut self, new_cap: i64) -> i64 ! MapError`
* `[x]` `HashMap.insert(mut self, key: i64, val: i64) -> i64 ! MapError`
* `[x]` `HashMap.get(self, key: i64) -> i64 ! MapError`
* `[x]` `HashMap.contains_key(self, key: i64) -> bool`
* `[x]` `HashMap.remove(mut self, key: i64) -> i64 ! MapError`
* `[x]` `HashMap.drop_map(mut self) -> i64`

### 🎯 Stage 2：生产核心方法面补齐 (`0 / 8` 待完成)
> **意图说明**：补齐清空重置、墓碑统计、容量预留、带默认值读取（`get_or_default`）、仅缺省插入（`try_insert`）与原位累加（`upsert_add`）。
* `[ ]` `HashMap.clear(mut self) -> i64` — *契约：`ensures self.len == 0 && self.tombstones == 0`*
* `[ ]` `HashMap.tombstone_count(self) -> i64` — *契约：`ensures result == self.tombstones`*
* `[ ]` `HashMap.reserve(mut self, additional: i64) -> i64 ! MapError` — *契约：`requires additional >= 0 && self.len + additional <= 196608 else MapError.CapacityOverflow`*
* `[ ]` `HashMap.get_or_default(self, key: i64, default_val: i64) -> i64`
* `[ ]` `HashMap.try_insert(mut self, key: i64, val: i64) -> bool ! MapError` — *契约：`requires self.len < 196608 else MapError.CapacityOverflow`，`ensures self.len >= old(self.len)`*
* `[ ]` `HashMap.upsert_add(mut self, key: i64, delta: i64) -> i64 ! MapError` — *契约：`requires self.len < 196608 else MapError.CapacityOverflow`*
* `[ ]` `HashMap.shrink_to_fit(mut self) -> i64 ! MapError`
* `[ ]` `HashMap.equals(self, other: HashMap) -> bool`

### ⏳ Stage 3：泛型 `<K: Hash + Eq, V>` 与键值迭代器 (`0 / 3` 待完成)
* `[ ]` `HashMap.keys(self) -> i64` (`iter fn`)
* `[ ]` `HashMap.values(self) -> i64` (`iter fn`)
* `[ ]` `HashMap.iter(self) -> (i64, i64)` (`iter fn`)

### ⏳ Stage 4：批量合并与自动析构 (`0 / 2` 待完成)
* `[ ]` `HashMap.extend_from(mut self, other: HashMap) -> i64 ! MapError`
* `[ ]` `HashMap.drop(own self)`

---

## 6. `std::collections::lru_cache` 四阶段 API 清单 (`7 / 20`)

### 🟢 Stage 1：最小契约骨架 (`7 / 7` 已完成 ✅)
* `[x]` `LruCache.new(capacity: i64) -> LruCache ! LruError`
* `[x]` `LruCache.len(self) -> i64`
* `[x]` `LruCache.promote_slot(mut self, slot: i64) -> i64 ! LruError`
* `[x]` `LruCache.put(mut self, key: i64, val: i64) -> i64 ! LruError`
* `[x]` `LruCache.get_promote(mut self, key: i64) -> i64 ! LruError`
* `[x]` `LruCache.peek(self, key: i64) -> i64 ! LruError`
* `[x]` `LruCache.drop_cache(mut self) -> i64`

### 🎯 Stage 2：生产核心方法面补齐 (`0 / 9` 待完成)
> **意图说明**：补齐容量/空满查询、存在性测试、MRU/LRU 键窥视、清空重置以及命中率/淘汰计数器读取。
* `[ ]` `LruCache.capacity(self) -> i64` — *契约：`ensures result == self.capacity`*
* `[ ]` `LruCache.is_empty(self) -> bool` — *契约：`ensures result == (self.len == 0)`*
* `[ ]` `LruCache.is_full(self) -> bool` — *契约：`ensures result == (self.len == self.capacity)`*
* `[ ]` `LruCache.contains_key(self, key: i64) -> bool`
* `[ ]` `LruCache.peek_mru_key(self) -> i64 ! LruError` — *契约：`requires self.len > 0 else LruError.KeyNotFound`*
* `[ ]` `LruCache.peek_lru_key(self) -> i64 ! LruError` — *契约：`requires self.len > 0 else LruError.KeyNotFound`*
* `[ ]` `LruCache.hit_count(self) -> i64` — *契约：`ensures result == self.hits`*
* `[ ]` `LruCache.miss_count(self) -> i64` — *契约：`ensures result == self.misses`*
* `[ ]` `LruCache.eviction_count(self) -> i64` — *契约：`ensures result == self.evictions`*

### ⏳ Stage 3：主动删除与 LRU 淘汰弹出 (`0 / 2` 待完成)
* `[ ]` `LruCache.clear(mut self) -> i64`
* `[ ]` `LruCache.reset_stats(mut self) -> i64`

### ⏳ Stage 4：单点链表摘除与自动 RAII (`0 / 2` 待完成)
* `[ ]` `LruCache.remove(mut self, key: i64) -> i64 ! LruError`
* `[ ]` `LruCache.pop_lru(mut self) -> i64 ! LruError`
