# 复验 M 线 · W5：泛型与 `dyn`

> **线 / 阶段**：M / R1。**基线**：`538e391`。不盲推，说明见 [W0](./W0_open_markers.md) 页首。
> **统计**：26 个场景；**0 🔴 / 0 🟠 / 2 🟡**。另有 1 个场景依赖 M-W9/D-4（🟠）。

## 1. 场景

| # | 片段 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `fn duplicate<T>(x: T) -> (T, T) { val y: T = x … }` | K1 保守假设下按 `UniqueMove` 处理 | `E0211` ✅ |
| 2 | `fn identity<T>(own x: T) -> T` | 易主，不计数 | ✅ |
| 3 | `discard<T>(own x: T) { drop x }` 以 `i64` 实例化 | 经字典 `drop_fn`（为 null）→ 空操作，实例化处不报 | ✅ |
| 4 | 具体函数中 `val n: i64 = 1; drop n` | 书写处的静态类型是具体的 `TrivialCopy` | `E0221` ✅ |
| 5 | `append<T>(mut out: Vec<T>, own x: T) { out.push(own x) }`，以 `str` 实例化 | `push` 不 retain；被调方：`x` 是类型形参，可作写入 `mut` 位置的视图源；调用方按 `T := str` 吸收 Origin | ✅ |
| 6 | `fn relay<T>(mut h: Holder<T>, own x: T) { stash(mut h, own x) }`（字典模式，只编译一份） | 内层调用点 `h` 的类型含形参 `T`，“`IsView` 按调用点实例化后的类型判定”在字典模式下没有可用的实例化类型；`relay` 的被调方规则对 `x` 放行；`relay` 的具体调用方按 `T := str` 吸收，最终安全 | ✅ 安全，但“含类型形参的调用点按‘可能是视图’吸收”没写明 → **M-W5/D-1 🟡** |
| 7 | `fn first_open<T>(xs: Vec<T>, i: i64) -> T { return xs[i] }` | 借用绑定（保守 `UniqueMove`）作非拥有消费 | `E0211` ✅ |
| 8 | `first_copy<T: TrivialCopy>` | 按值复制 | ✅ |
| 9 | `fn post<T>(own v: T) { channel_send(own v) }` | 保守 `¬Send` | `E0704` ✅ |
| 10 | `Hook<gc Node>` 带用户钩子 | 实例化后检查 | `E0213` ✅ |
| 11 | `Hook<heap dyn D>` | `MayContainStrongGc` 保守为真 | `E0213` ✅ |
| 12 | `arena_put<T>` 以 `String` 实例化 | 实例化后检查 | `E0327` ✅ |
| 13 | `arena_put<T>` 以 `gc(weak) Node` 实例化 | 结构归纳基例 | ✅ |
| 14 | `gc Wrap<Cell<borrow T>>` | `ContainsGuard` 在实例化后检查（K1 第 4 条） | `E0335` ✅ |
| 15 | `new handle Vec<borrow U>` | 按类型实参归纳 | `E0335` ✅ |
| 16 | 擦除：`val d: heap dyn D = new heap HasGuard {…}` | 擦除点检查具体类型 | `E0335` ✅ |
| 17 | 擦除为 `gc dyn D`，具体类型含 guard | 擦除点 | `E0335` ✅ |
| 18 | `if d is Button(b)`（`d: gc dyn D`） | `b: gc Button`，retain | ✅ |
| 19 | `x.finish()`（`x: heap dyn F`，`finish(own self)`） | 消费 thunk：移出 pointee → 释放壳 → 调用；`x` 为 Moved | ✅ |
| 20 | `e.finish()`（`e: dyn F`，栈 `dyn`） | | `E0211` ✅ |
| 21 | `if x is Button(own b)`（`x: heap dyn D`） | `b: heap Button` 复用原壳 | ✅ |
| 22 | 白对象经 `heap dyn` 指向存活对象 | VTable `detach_fn` | ✅ |
| 23 | `xs.push(own d)`（`xs: Vec<gc dyn D>`） | 净零计数 | ✅ |
| 24 | `fn show_all<T: Show>(x: T) { x.show() }` 以 `gc Holder` 实例化（`impl Show for Holder`） | core/02 §2.5 只在**具体调用点**对接收者自动脱壳一层；`gc Holder` 是否满足 `T: Show`，规范没写。若满足，字典模式的方法体对 `gc` pointee 发起接收者借用却不知道它在 `gc` 存储中，next/03 §8.6 的“借用点登记”无从执行 | 现行条文下判为**不满足**约束（`impl` 只挂在值类型上）→ ✅；须写明 → **M-W5/D-2 🟡** |
| 25 | `struct DynBox { d: heap dyn D }` 进 arena / `shared` | `E0327` / `E0704`；“包一层”的建议已删除 | ✅ |
| 26 | `fn keep<T>(own x: T) -> gc Box<T>` 以携带 guard 的冷 `Fiber` 实例化 | `ContainsGuard(Fiber<…>)` 按类型实参计算为假 | **依赖 M-W9/D-4（🟠）** |

## 2. 缺陷

| 编号 | 级别 | 摘要 | 修复方向（汇总时定） |
| :--- | :-: | :--- | :--- |
| M-W5/D-1 | 🟡 | core/03 §3.3a 调用方规则写“`IsView` 按调用点实例化后的类型判定”。在字典模式下，泛型函数体内调用点的类型含类型形参，没有可用的实例化类型；目前的安全性依赖外层具体调用方的吸收，条文没有写明 | 补一句：调用点类型含类型形参时，按“可能是视图”吸收 |
| M-W5/D-2 | 🟡 | next/01 没有写明 `heap T` / `gc T` 是否满足 `T` 的 trait 约束。若满足，泛型方法体会在不知情的情况下借用 `gc` pointee，绕过 next/03 §8.6 的访问登记 | 写明：接收者自动脱壳只发生在具体调用点，不使 `heap T` / `gc T` 满足 `T` 的 trait 约束；需要多态时用 `gc dyn`（调用点可知是 `gc`） |
