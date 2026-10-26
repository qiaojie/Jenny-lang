# 复验 M 线 · W7：guard 与非树存储（next/05 §5.3）

> **线 / 阶段**：M / R1。**基线**：`538e391`。不盲推，说明见 [W0](./W0_open_markers.md) 页首。
> **统计**：17 个场景；**0 🔴 / 0 🟠 / 0 🟡**。另有 2 个场景依赖 M-W9/D-4（🟠）。

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `new handle Holder { saved: some(own g) }` | `ContainsGuard(Holder)` | `E0335` ✅ |
| 2 | `new gc GNode { saved: some(own g) }` | | `E0335` ✅ |
| 3 | `@tls static S: Vec<borrow T>` | | `E0335` ✅ |
| 4 | `new shared(mutex) own p`，`p` 含 guard | `¬Send` | `E0704` ✅ |
| 5 | `gc Outer { cell: heap Cell<borrow T> }` | 按类型实参归纳 | `E0335` ✅ |
| 6 | 泛型 `Box<T>` 以 `borrow U` 实例化后放入 `gc` | 实例化后检查 | `E0335` ✅ |
| 7 | 句柄载荷含 `Option<borrow T>` | 按成员归纳 | `E0335` ✅ |
| 8 | 从含 guard 的类型擦除为 `heap dyn` / `gc dyn` | 擦除点 | `E0335` ✅ |
| 9 | `fn[copy g]` 捕获 guard | guard 为 `UniqueMove` | `E0225` ✅ |
| 10 | `new heap fn[own g]` | `own` 捕获仍为 deferred；回归后由擦除点 `E0335` 拦截 | ✅ |
| 11 | `s.spawn_local(fn[own g]() {…})` | 环境移入子任务帧，属树形存储 | ✅ |
| 12 | `s.spawn_parallel(fn[own g]() {…})` | guard 为 `¬Send` | `E0704` ✅ |
| 13 | `FiberLocal<borrow T>` | 允许；第 1 步随纤程析构，早于句柄表 | ✅ |
| 14 | `gc Holder { f: CompletionFuture<borrow T, E> }` | 按类型实参归纳 | `E0335` ✅ |
| 15 | 帧内 `heap GuardBox`，`@safe` 申明后返回给调用方 | 树形存储；调用方仍在帧内 | ✅ |
| 16 | 冷 `Fiber`（`own` 实参为 guard）存入句柄载荷或 `gc` 对象 | `ContainsGuard(Fiber<T ! E>)` 只看类型实参，看不到帧内的实参 | **依赖 M-W9/D-4（🟠）** |
| 17 | 域结束时句柄表项计数非零 | 除第 16 场景的绕过外不可达 | **依赖 M-W9/D-4（🟠）** |
