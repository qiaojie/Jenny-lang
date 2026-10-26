# 复验 M 线 · W4：并发 × 存储

> **线 / 阶段**：M / R1。**基线**：`538e391`。不盲推，说明见 [W0](./W0_open_markers.md) 页首。
> **统计**：30 个场景；**0 🔴 / 0 🟠 / 0 🟡**。

## 1. 场景

| # | 片段 / 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `ctx.spawn(own f(own s))`（`s: String`） | 帧 `Send` | ✅ |
| 2 | `ctx.spawn` 的帧含 `gc` / `handle` / arena | | `E0704` ✅ |
| 3 | `pool.spawn_parallel` 的帧推导集含 `AllocGC` / `AllocHandle` / `AccessDomainLocal` | | `E0704` ✅ |
| 4 | worker 任务内 `fiber.scope { s.spawn_local(…) }` | 产生 `AccessDomainLocal` | `E0704` ✅ |
| 5 | worker 任务内 `fiber.scope { s.spawn_parallel(…) }` | 允许 | ✅ |
| 6 | worker 任务内 `rcheck(v)` | 用该 worker 的侧表；guard 为 `¬Send`，不跨 `.await`；任务结束时条目为空 | ✅ |
| 7 | 两个 `spawn_parallel` 子任务对父帧同一只读对象各自 `rcheck` | 各 worker 侧表各自计数；父帧对象在作用域期间固定且被借用，不会被析构或 `mut`，不需要跨表汇总 | ✅ |
| 8 | `s.spawn_parallel(fn[own p]() { finish(own p) })` | 捕获表的受控例外；`p` 须 `Send` | ✅ |
| 9 | `s.spawn_local(fn[own g]() { … })`（`g: gc Node`） | 同域，不要求 `Send` | ✅ |
| 10 | 普通栈闭包 `val c = fn[own p]() {…}` | | deferred（`E0109`）✅ |
| 11 | `fiber.spawn_local(own serve(own r))`，`r` 含局部视图 | | `E0205` ✅ |
| 12 | 两个子任务首次 `hash()` 同一 `String` | relaxed 原子 | ✅ |
| 13 | `w.upgrade()` 与最后一次释放交错（4 种次序） | CAS 读到 0 即失败；CAS 先成功则释放只减到 1 | ✅ |
| 14 | 饱和的 `strong_rc` 上 `upgrade` | 恒成功、不递增 | ✅ |
| 15 | `is_alive()` 为真后 `upgrade()` 失败 | 规范明写探测结果不作保证 | ✅ |
| 16 | `shared(mutex)` 写闭包内可恢复故障 | 中毒 | ✅ |
| 17 | 读锁 / `shared(atomic)` 故障 | 不中毒 | ✅ |
| 18 | `AsyncMutexGuard` / `OsMutexGuard` 跨 `.await` | 前者允许，后者 `E0705` | ✅ |
| 19 | 父帧在 `.await g(mut v)` 处被取消 | (a)、(a′)、(b)、(b′) 依序执行，写回一次 | ✅ |
| 20 | 父单元故障展开经过活跃的 `fiber.scope` | 先取消并等待子任务 | ✅ |
| 21 | 纤程 A 跨 `.await` 持有对 `g` 的读访问登记；同域纤程 B 写 `g.x` | 冲突 → `RUNTIME_BORROW_VIOLATION`，整个上下文被拆除 | 安全 ✅（代价：同域交错写可能拆除整个上下文，next/03 §8.6 取舍） |
| 22 | `fiber.scope` 中子任务借用捕获 `g.items`，作用域体写 `g.other` | 登记粒度是整个对象，作用域体的写入冲突 | 安全 ✅（不相交字段也会冲突，属粒度代价） |
| 23 | 取消一个持有访问登记的纤程 | 登记随借用结束注销；登记是否在全部出口注销，见 M-W9/D-6 | ✅ |
| 24 | `Channel<gc T>` | 实例化处检查 | `E0704` ✅ |
| 25 | `heap fn` 捕获 `gc` 后投给 `ctx.spawn` | | `E0704` ✅ |
| 26 | `CompletionFuture<gc Node, E>` 结果槽分离后写入 | 结果槽有追踪器，对象存活 | ✅ |
| 27 | `LocalChannel<gc Node>` 缓冲 | 有追踪器 | ✅ |
| 28 | `@tls static` 在 WorkStealing 中访问 | | `E0704` ✅ |
| 29 | `ThreadLocal<T>` 借用跨 `.await` | | `E0706` ✅ |
| 30 | 子任务投到 WorkStealing 后故障 | 只拆该任务；父作用域收到 `TaskError.Faulted` | ✅ |

## 2. 缺陷

无。第 21、22 场景的故障面属 next/03 §8.6 已写明的取舍，不计缺陷。是否在调试构建中提供“不相交字段冲突”的提示，留给实现。
