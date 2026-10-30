# vNext 纸面推演 · 25：W4 并发 × 存储（2026-10-26）

> **推演对象**：next/02 §1–§8、§11 与各存储域的交叉：三个投递入口 × 存储域；`Send` / `Sync` 判定表逐行；`fiber.scope` 借用与帧固定；取消与 `mut` 写回；`shared` 锁与中毒；跨线程 RC。[全量纸面推演计划](../../../plan/archive/full_dry_run_plan.md) W4。
> **规范基线**：提交 `85f31e2`。只登记、不修复（计划 §5 第 0 条）。
> **结论**：**0 🔴 / 2 🟠 / 0 🟡**；另有 2 个场景依赖 21/D-2、22/D-2。
> **更正**（[29 号汇总](./29_dry_run_consolidation.md)，2026-10-26）：第 22 场景的 ✅ 不成立——条文允许先检查、再递增的实现，改判 C-12 🔴（独立线 IW4/D-2）。

---

## 1. 投递入口 × 存储域

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `ctx.spawn(own f(own s))`，`s: String` | 帧含 `String`（`Send`，原子 RC）→ 放行 | ✅ |
| 2 | `ctx.spawn` 帧含 `gc` / `handle` / `arena` 局部 | 判定表第 3 行 → `E0704` | ✅ |
| 3 | `pool.spawn_parallel` 帧推导集含 `AllocGC` / `AllocHandle` / `AccessDomainLocal` | `E0704` | ✅ |
| 4 | WorkStealing 任务内创建 arena | worker 自有 arena 表；`BumpArena` 跨 `.await` 使帧 `!Send`，不可能 | ✅ |
| 5 | **WorkStealing 任务内 `rcheck(v) { … }`（`v: heap Vec<Item>` 为任务局部）** | 堆对象侧计数载体 (a) 是“域级侧表”（next/05 §7），worker 没有堆域；推导集里的“运行期借用类型集”只是诊断事实，不是投递入口的拦截项。侧表放在哪里、任务结束 / 故障拆除时如何清理，均无条文 | **25/D-1 🟠** |
| 6 | `fiber.spawn_local` 在 worker 上调用 | `TaskError.NoContext` | ✅ |
| 7 | `fiber.spawn_local(own serve(own r))`，`r` 含视图字段 | 依赖 **21/D-2**（视图类型 `own` 实参） | ⏸ 依赖 21/D-2 |
| 8 | `ctx.spawn` 投到 sim，推导集含 `Net` | `SimForbiddenEffect`，冷 `Fiber` 按所有权析构 | ✅ |

## 2. `Send` / `Sync` 判定表逐行

| 行 | 抽查 | 结论 |
| :-: | :--- | :--- |
| 1 | `String` 跨线程 retain / release 与饱和 | 原子增减；饱和区留余量 | ✅ |
| 2 | 栈闭包、栈 `dyn` 跨线程 | 否定 | ✅ |
| 3 | `arena(mut) T`、`arena str` 跨线程 | 否定（2026-10-26 补行） | ✅ |
| 5 | `heap Holder`，`Holder` 含 `shared(mutex) X` | `Send(Holder)` 按字段归纳 → `Send` | ✅ |
| 6 | 具名错误含 `String` 字段 | 节点 `heap ErrorNode` 字段均 `Send` | ✅ |
| 7 / 7′ | `shared(rwlock) Vec<String>` | 需 `Send ∧ Sync`，满足 | ✅ |
| 8 | `Channel<gc T>` | `channel<T: Send>` 实例化处 `E0704` | ✅ |
| 9 | `heap fn` 捕获 `gc` 投给 `ctx.spawn` | 构造点逐项检查捕获 → 拒 | ✅ |
| 10 | `Fiber` 零借用豁免 | 依赖 21/D-2 | ⏸ |
| 12 | `fn post<T>(own v: T)` 投递 | 保守 `¬Send`；`<T: Send>` 放行 | ✅ |

## 3. `fiber.scope`、取消与写回

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 9 | `spawn_parallel(fn[data] …)`，`data: Vec<heap Packet>` 只读借用捕获 | 需 `Sync(Vec<heap Packet>)` ⟸ `Sync(Packet)`；Origin 在作用域外；父帧固定 | ✅ |
| 10 | 同上捕获 `gc` 值 | `¬Sync` → 拒 | ✅ |
| 11 | 子任务 `[mut w]` 与作用域体读 `w` | 借用冲突 | ✅ |
| 12 | 父帧在 `.await g(mut v)` 处被取消 | (a) → (a′) 等子帧 → 子帧 (b)(b′) 写回 → 父帧 (b) 析构 v 一次 | ✅ |
| 13 | 首步前被取消的冷帧 | 执行 (b′) 写回 | ✅ |
| 14 | 父单元故障展开经过活跃 `fiber.scope` | 先取消并等待子任务，再析构父帧局部（17/D-1） | ✅ |
| 15 | 子任务（投到 WorkStealing）故障 | 只拆该任务；父作用域按“首个错误胜出”收到 `TaskError.Faulted` | ✅ |
| 16 | guard 跨 `.await` 存于 StrandSerial 帧，帧被取消 | (b) 析构 guard、解锁 | ✅ |
| 17 | `String` 局部的视图跨 `.await` | `E0712` | ✅ |
| 18 | `ThreadLocal<T>` 借用跨 `.await`（StrandSerial） | `E0706` | ✅ |

## 4. `shared`、锁与中毒

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 19 | `shared(mutex)` 写闭包内可恢复故障（WorkStealing 任务） | 展开中释放写锁 → 置中毒；后续 `lock` 得 `Poisoned` | ✅ |
| 20 | `shared(readonly)`、读锁、`Atomic<F>` 持有方故障 | 不中毒 | ✅ |
| 21 | `AsyncMutexGuard` 跨 `.await` | 允许（不标 `@non_suspendable`）；`OsMutexGuard` 跨 `.await` → `E0705` | ✅ |
| 22 | `w.upgrade()` 与另一线程最后一次 `drop s` 竞态 | “`strong_rc > 0` 时原子 +1”须为条件递增（CAS 循环），读到 0 即失败；最后一次 `drop` 归零后 `T` 析构，块待 `weak_rc` 归零释放。按条文的条件语义成立；若实现为无条件 `fetch_add` 再检查则会复活 | ✅（措辞宜写明“条件递增”） |
| 23 | `shared(mutex) T` 最后一个引用在另一线程释放，`T` 的钩子在该线程运行 | `T: Send`，钩子不依赖原线程 | ✅ |
| 24 | sim 中锁争用 | `DeadlockCycleDetected` | ✅ |
| 25 | `transfer(a, a, …)` | `AliasedSameLock` | ✅ |

## 5. 跨域与 GC 的交叉

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 26 | **`spawn_local` 得到的 `CompletionFuture<gc Node, E>` 被丢弃（分离），任务完成把 `gc Node` 写入共享状态块；或 `LocalChannel<gc Node>` 的环形缓冲中暂存元素** | 统一引用计数下这些位置照常计数（next/03 §2.2），但后备追踪只从根出发标记：W = 未标记 ∧ 未 `DEAD`。next/03 §7 规则 5 的“标准库动态容器”是封闭清单（`Vec` / `VecDeque` / `HashMap` / `LruCache`，另有 `SlotBuf`），不含 `CompletionFuture` / `CompletionSender` 的结果槽、`LocalChannel` 缓冲等同样以原始缓冲存 `T` 的白盒类型。按条文实现，只经这些位置可达的存活对象不会被标记，会被当作 W 清扫——之后取出即 UAF；不限于环 | **25/D-2 🟠** |
| 27 | 域 A 拆除时域 B 持有 A 中任务的等待端 | `TaskError.Faulted` | ✅ |
| 28 | `Channel<String>` 发送端随拆除析构 | 接收方按关闭处理 | ✅ |
| 29 | `@tls static` 在 WorkStealing 中访问 | `AccessDomainLocal` → `E0704` | ✅ |
| 30 | 经 `gc` 路径借用非 `gc` 字段并在借用期间 `.await` | 同步情形已是 22/D-2；跨 `.await` 时别名改写窗口更大 | ⏸ 依赖 22/D-2 |

## 6. 发现汇总

| 编号 | 级别 | 摘要 | 修复方向（汇总时裁定） |
| :--- | :-: | :--- | :--- |
| 25/D-1 | 🟠 | WorkStealing worker 上的运行期借用（`rcheck`）没有侧表载体，也不被投递入口拦截 | 候选：(a) worker 各有一张侧表（同 arena 表），任务结束 / 拆除时须为空；(b) 把“对堆对象执行运行期借用”加入 `spawn_parallel` 的拦截事实 |
| 25/D-2 | 🟠 | next/03 §7 规则 5 的白盒容器清单是封闭的，漏掉 `CompletionFuture` / `LocalChannel` 等以原始缓冲存 `T` 的白盒类型；照条文实现会让后备追踪清扫存活对象 | 规则 5 改为义务：凡以原始缓冲保存 `T` 的白盒类型，`MayContainStrongGc(T)` 时必须提供覆盖全部活槽的 `trace_fn` / `detach_fn`；清单只作举例 |
