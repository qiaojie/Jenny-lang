# `std::slice` 子域意图蓝图与四阶段 API 检查清单 (`std/slice/CHECKLIST.md`)

> **所属层级**：Layer 1（`[]T` 切片的纯函数式操作、排序与搜索层，无副作用）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：`ops.jni`、`sort.jni`、`search.jni`（待建）  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain slice`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::slice` 为原生 `[]T` 胖指针（栈绑定视图）提供对标 Rust `slice` 的最小正交操作集：
1. **`std::slice::ops`**：长度/取元素/首尾/切分/分块与窗口边界/反转/交换/填充/拷贝/旋转；
2. **`std::slice::sort`**：Stage 1 以插入排序为零依赖基线，Stage 2 起提供 `sort` / `sort_unstable` / 比较闭包 `sort_by`，Stage 3 补 `select_nth` 与稳定归并排序；
3. **`std::slice::search`**：`contains` / `position` / `rposition` / `binary_search` / `partition_point` / `min` / `max` / `count` / 前后缀 / 相等判断。

**借用模式铁律（v2.0）**：只读写 `xs: []i64`，原地修改写 `mut xs: []i64`，严禁 `&` 系语法；越界一律经 `requires` 契约或 `T ! SliceError` 返回，由 `Jenny-BoundsProver` 证明。

**单态到泛型演进**：Stage 1~2 仅针对单态 `[]i64`，以避免提前引入泛型与 trait 约束；Stage 3 起以 `<T>` 泛型版本（`T: Eq` / `T: Ord`）补齐。函数以 `slice_` / `sort_` / `search_` 前缀命名，保证跨子域 `fn_key` 不冲突。

**与其他子域的关系**：`std::collections::vec` 的排序与搜索应复用本子域；`std::hash` 不依赖本子域。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/闭包) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::slice::ops`** | [`ops.jni`](./ops.jni) | `10 / 10` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | `2 / 2` ✅ | **21 / 21** (`100.0%`) |
| **`std::slice::sort`** | [`sort.jni`](./sort.jni) | `8 / 8` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **17 / 17** (`100.0%`) |
| **`std::slice::search`** | [`search.jni`](./search.jni) | `10 / 10` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `1 / 1` ✅ | **19 / 19** (`100.0%`) |
| **子域合计** | **3 个模块** | **`28 / 28` (100%)** | **`16 / 16` (100% ✅)** | **`9 / 9` (100% ✅)** | **`4 / 4` (100% ✅)** | **`57 / 57` (`100.0%`)** |

---

## 3. `std::slice::ops` 四阶段 API 清单 (`21 / 21`)

### ✅ Stage 1：最小契约骨架 (`10 / 10` 已完成)
* `[x]` `slice_len(xs: []i64) -> i64` — *契约：`ensures result >= 0`*
* `[x]` `slice_is_empty(xs: []i64) -> bool` — *契约：`ensures result == (slice_len(xs) == 0)`*
* `[x]` `slice_get(xs: []i64, idx: i64) -> i64 ! SliceError` — *契约：`requires idx >= 0 && idx < xs.len() else SliceError.IndexOutOfRange`*
* `[x]` `slice_first(xs: []i64) -> i64 ! SliceError` — *契约：`requires xs.len() > 0 else SliceError.Empty`*
* `[x]` `slice_last(xs: []i64) -> i64 ! SliceError` — *契约：`requires xs.len() > 0 else SliceError.Empty`*
* `[x]` `slice_split_at(xs: []i64, mid: i64) -> ([]i64, []i64) ! SliceError` — *契约：`requires mid >= 0 && mid <= xs.len() else SliceError.IndexOutOfRange`，`ensures result.0.len() == mid`*
* `[x]` `slice_swap(mut xs: []i64, i: i64, j: i64) -> void ! SliceError` — *契约：`requires 0 <= i < xs.len() && 0 <= j < xs.len() else SliceError.IndexOutOfRange`*
* `[x]` `slice_reverse(mut xs: []i64) -> void` — *契约：`ensures xs.len() == old(xs.len())`，元素顺序严格反转*
* `[x]` `slice_fill(mut xs: []i64, value: i64) -> void` — *契约：`ensures forall i in 0..xs.len(): xs[i] == value`*
* `[x]` `slice_copy_from(mut dst: []i64, src: []i64) -> void ! SliceError` — *契约：`requires dst.len() == src.len() else SliceError.LenMismatch`*

### ✅ Stage 2：分块、窗口与旋转 (`6 / 6` 已完成)
> **意图说明**：不分配迭代器对象，仅提供 `chunks` / `windows` 的边界与计数原语，由 Stage 3 迭代器统一消费。
* `[x]` `slice_chunk_count(xs: []i64, size: i64) -> i64 ! SliceError` — *契约：`requires size > 0 else SliceError.ZeroSize`，`ensures result == ceil(xs.len() / size)`*
* `[x]` `slice_chunk_bounds(xs: []i64, size: i64, chunk_idx: i64) -> (i64, i64) ! SliceError` — *契约：`requires size > 0 && chunk_idx >= 0 else SliceError.ZeroSize`，`ensures result.1 <= xs.len()`*
* `[x]` `slice_window_count(xs: []i64, size: i64) -> i64 ! SliceError` — *契约：`requires size > 0 else SliceError.ZeroSize`，`ensures result == max(0, xs.len() - size + 1)`*
* `[x]` `slice_window_at(xs: []i64, size: i64, start: i64) -> []i64 ! SliceError` — *契约：`requires start >= 0 && start + size <= xs.len() else SliceError.IndexOutOfRange`*
* `[x]` `slice_rotate_left(mut xs: []i64, k: i64) -> void ! SliceError` — *契约：`requires k >= 0 && k <= xs.len() else SliceError.IndexOutOfRange`*
* `[x]` `slice_rotate_right(mut xs: []i64, k: i64) -> void ! SliceError` — *契约：`requires k >= 0 && k <= xs.len() else SliceError.IndexOutOfRange`*

### ✅ Stage 3：泛型 `<T>` 版本 (`3 / 3` 已完成)
* `[x]` `slice_len_of<T>(xs: []T) -> i64` — *契约：与 `slice_len` 语义一致，单态化后零开销*
* `[x]` `slice_swap_of<T>(mut xs: []T, i: i64, j: i64) -> void ! SliceError` — *契约：同 `slice_swap`*
* `[x]` `slice_reverse_of<T>(mut xs: []T) -> void` — *契约：同 `slice_reverse`，不要求 `T: Clone`（仅交换）*

### ✅ Stage 4：免检访问与边界证明 (`2 / 2` 已完成)
* `[x]` `slice_get_unchecked(xs: []i64, idx: i64) -> i64` — *契约：`effects [Unsafe]`，调用方须自行满足 `idx` 边界*
* `[x]` `slice_get_masked(xs: []i64, idx: i64) -> i64 ! SliceError` — *契约：内部 `guard` 完成边界检查后以 `mask [Unsafe]` 消化，通过 `E0711` 边界完备性证明*

---

## 4. `std::slice::sort` 四阶段 API 清单 (`17 / 17`)

### ✅ Stage 1：最小契约骨架 (`8 / 8` 已完成)
* `[x]` `sort_insertion(mut xs: []i64) -> void` — *契约：`ensures sort_is_sorted(xs)` 且为原输入的排列，稳定*
* `[x]` `sort_insertion_desc(mut xs: []i64) -> void` — *契约：`ensures sort_is_sorted_desc(xs)`*
* `[x]` `sort_insertion_range(mut xs: []i64, lo: i64, hi: i64) -> void ! SliceError` — *契约：`requires 0 <= lo <= hi <= xs.len() else SliceError.IndexOutOfRange`*
* `[x]` `sort_shift_insert(mut xs: []i64, idx: i64) -> void ! SliceError` — *契约：`requires idx >= 0 && idx < xs.len() else SliceError.IndexOutOfRange`，前缀 `[0, idx)` 有序则 `[0, idx]` 有序*
* `[x]` `sort_is_sorted(xs: []i64) -> bool` — *契约：`ensures result == forall i: xs[i] <= xs[i+1]`*
* `[x]` `sort_is_sorted_desc(xs: []i64) -> bool` — *契约：`ensures result == forall i: xs[i] >= xs[i+1]`*
* `[x]` `sort_is_sorted_range(xs: []i64, lo: i64, hi: i64) -> bool ! SliceError` — *契约：`requires 0 <= lo <= hi <= xs.len() else SliceError.IndexOutOfRange`*
* `[x]` `sort_median_of_three(xs: []i64, a: i64, b: i64, c: i64) -> i64 ! SliceError` — *契约：`requires` 三个下标均在界内；返回中位数元素的下标*

### ✅ Stage 2：通用排序与比较闭包 (`5 / 5` 已完成)
* `[x]` `sort_ascending(mut xs: []i64) -> void` — *契约：`ensures sort_is_sorted(xs)`，稳定，最坏 `O(n log n)`（对应 Rust `sort`）*
* `[x]` `sort_unstable(mut xs: []i64) -> void` — *契约：`ensures sort_is_sorted(xs)`，不保证稳定，原地 `O(1)` 额外空间*
* `[x]` `sort_descending(mut xs: []i64) -> void` — *契约：`ensures sort_is_sorted_desc(xs)`*
* `[x]` `sort_by(mut xs: []i64, cmp: fn(i64, i64) -> i64) -> void` — *契约：`cmp` 必须为全序比较（负/零/正）；比较闭包无副作用，`effects []`*
* `[x]` `sort_is_sorted_by(xs: []i64, cmp: fn(i64, i64) -> i64) -> bool` — *契约：`effects []`，仅读*

### ✅ Stage 3：选择与稳定归并 (`3 / 3` 已完成)
* `[x]` `sort_select_nth(mut xs: []i64, n: i64) -> i64 ! SliceError` — *契约：`requires n >= 0 && n < xs.len() else SliceError.IndexOutOfRange`，`ensures` 第 `n` 位为有序后的第 `n` 小元素，平均 `O(n)`*
* `[x]` `sort_merge_stable<T>(mut xs: []T, scratch: mut []T) -> void ! SliceError` — *契约：`requires scratch.len() >= xs.len() else SliceError.LenMismatch`，稳定*
* `[x]` `sort_by_key<T>(mut xs: []T, key: fn(T) -> i64) -> void` — *契约：`key` 无副作用，稳定*

### ✅ Stage 4：自适应加固 (`1 / 1` 已完成)
* `[x]` `sort_unstable_by<T>(mut xs: []T, cmp: fn(T, T) -> i64) -> void` — *契约：pdq 风格自适应；防退化到 `O(n^2)`，`ensures` 有序*

---

## 5. `std::slice::search` 四阶段 API 清单 (`19 / 19`)

### ✅ Stage 1：最小契约骨架 (`10 / 10` 已完成)
* `[x]` `search_contains(xs: []i64, value: i64) -> bool` — *契约：`ensures result == exists i: xs[i] == value`*
* `[x]` `search_position(xs: []i64, value: i64) -> i64?` — *契约：返回首个匹配下标，无匹配为 `none`*
* `[x]` `search_rposition(xs: []i64, value: i64) -> i64?` — *契约：返回最后一个匹配下标，无匹配为 `none`*
* `[x]` `search_count(xs: []i64, value: i64) -> i64` — *契约：`ensures result >= 0 && result <= xs.len()`*
* `[x]` `search_min(xs: []i64) -> i64 ! SliceError` — *契约：`requires xs.len() > 0 else SliceError.Empty`*
* `[x]` `search_max(xs: []i64) -> i64 ! SliceError` — *契约：`requires xs.len() > 0 else SliceError.Empty`*
* `[x]` `search_starts_with(xs: []i64, prefix: []i64) -> bool` — *契约：`prefix` 较长时返回 `false`*
* `[x]` `search_ends_with(xs: []i64, suffix: []i64) -> bool` — *契约：`suffix` 较长时返回 `false`*
* `[x]` `search_equal(a: []i64, b: []i64) -> bool` — *契约：`ensures result == (a.len() == b.len() && forall i: a[i] == b[i])`*
* `[x]` `search_min_index(xs: []i64) -> i64 ! SliceError` — *契约：`requires xs.len() > 0 else SliceError.Empty`，并列取最小下标*

### ✅ Stage 2：有序搜索与谓词 (`5 / 5` 已完成)
* `[x]` `search_binary(xs: []i64, value: i64) -> i64 ! SliceError` — *契约：`requires sort_is_sorted(xs)`；找到返回下标，否则 `SliceError.NotFound`*
* `[x]` `search_lower_bound(xs: []i64, value: i64) -> i64` — *契约：`requires sorted`，`ensures` 首个 `>= value` 的下标（可为 `xs.len()`）*
* `[x]` `search_upper_bound(xs: []i64, value: i64) -> i64` — *契约：`requires sorted`，`ensures` 首个 `> value` 的下标*
* `[x]` `search_partition_point(xs: []i64, pred: fn(i64) -> bool) -> i64` — *契约：`requires` 谓词在切片上单调（先真后假），`effects []`*
* `[x]` `search_position_by(xs: []i64, pred: fn(i64) -> bool) -> i64?` — *契约：首个满足谓词的下标，`effects []`*

### ✅ Stage 3：泛型与比较闭包 (`3 / 3` 已完成)
* `[x]` `search_contains_of<T>(xs: []T, value: T) -> bool` — *契约：`T: Eq`*
* `[x]` `search_binary_by<T>(xs: []T, cmp: fn(T) -> i64) -> i64 ! SliceError` — *契约：`requires` 按 `cmp` 有序，`effects []`*
* `[x]` `search_max_by_key<T>(xs: []T, key: fn(T) -> i64) -> i64 ! SliceError` — *契约：`requires xs.len() > 0 else SliceError.Empty`*

### ✅ Stage 4：范围搜索加固 (`1 / 1` 已完成)
* `[x]` `search_equal_range(xs: []i64, value: i64) -> (i64, i64)` — *契约：`requires sorted`，`ensures result == (lower_bound, upper_bound)`，两次二分 `O(log n)`*
