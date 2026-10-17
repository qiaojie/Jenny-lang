# Jenny 标准库 (`stdlib/`)

本目录存放 Jenny 语言核心标准库的 `.jni` 文学化架构蓝图与 `.jn` 幕后实现：

* **`std/core`**：基础特征（`Equatable`, `Comparable`, `Numeric`）、`AnyError` 与切片视图原语
* **`std/collections`**：通吃双轨内存的通用泛型容器 `Array<T>`、`Map<K, V>`、`Set<T>`
* **`std/mem`**：`Arena` 区域内存分配器与 `*c_raw<T>` 显式边界操作
* **`std/fiber`**：结构化并发作用域 `FiberScope`、`Fiber<T>`、`fiber::all` 与 `fiber::race`
* **`std/sync` & `std/parallel`**：`Channel<T>`、`^Mutex<T>` 与数据并行算子 `par_map` / `par_filter`
