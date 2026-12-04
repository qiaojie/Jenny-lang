# 并发批量裁定单（阶段 3B）

> **状态**：**已拍板并落地**（2026-10-25）。Q-C1–Q-C4 与其余条目均按建议；增量推演 [11 号](../../design/specs/tests/11_concurrency_decisions_delta_dry_run.md)（D-1 已修）。
> **范围**：[next/02 并发与纤程](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) 推演（[02 号](../../design/specs/tests/02_concurrency_dry_run.md)）未修条目 F-05–F-08、F-11–F-14、F-16、F-17；next/02 附录 B-1、B-2、B-3、B-5；台账 SI-13。B-4（状态爆炸控制）为实测项，不在本单；子任务错误通道（SI-15）与 `ErrorTrace`（ET-1）属 3D。
> **上游**：[vNext 存储域成熟化计划](../vnext_domain_maturation_plan.md) 阶段 3 细化。

---

## 0. 取舍原则

- 三层诊断架构不变：静态能确定的报错，不能确定的交给 `DeterministicSim` 与生产等待图；本单只补“归属未写”与“规则未写全”。
- 与 3A 一致的范围纪律：不为并发新增语言特性，能放标准库的放标准库，能用现有机制承接的不另立机制。
- 每条都写成静态可判的规则，不依赖运行期内部状态（F-07 的教训）。

## 1. 逐项建议

| # | 问题 | 建议 | 理由 |
| :- | :--- | :--- | :--- |
| **F-05** 🟠 | `AsyncMutex` 混合环三层均无归属：§8.4 第 4 条“持锁禁挂起使此类环无从发生”对 `AsyncMutex` 不成立 | ① `AsyncMutex` 等待进入生产等待图，节点为纤程（见 F-08）；`lock()` 签名定为 `async fn lock(self) -> AsyncMutexGuard<T> ! SyncError`，闭合环返回 `SyncError.DeadlockCycleDetected`；② `DeterministicSim` 中 `AsyncMutex` 争用同样枚举；另加通用判据：**所有纤程都在等待、无就绪任务也无定时器**即报死锁（覆盖经 `join` / 通道 / `CompletionFuture` 形成的环）；③ §8.4 第 4 条改写：生产层只检测锁之间的环（`Mutex` 类与 `AsyncMutex`），经非锁等待的环只在仿真层检测 | 生产层追踪 `join` 出度 > 1，不可表示；仿真层的“全体阻塞”判据零成本且完备 |
| **F-06** 🟠 | `Sync` 推导项的产生条件与残留处置未定义 | **产生**：锁守卫、信号量许可或临界区借用的动态区间未在函数内闭合（返回或外存守卫）；**残留**：按推导诊断事实处理（同 `AllocNative`），不进 grant、不触发 `E0204`；`mask [Sync]` 的 `E0709` 照旧 | 三层诊断的哲学是“诊断而非授权” |
| **F-07** 🟠 | `E0712` 以运行期 SSO 态为判定依据；§10 反例 3 理由与 core/01 矛盾（字面量初始化得 `0b00`，不在帧内） | 改为静态规则：视图的 Origin 含**帧内的 `String` 局部**、局部定长数组或 > 16B 值结构体局部，且跨 `.await` 存活 → `E0712`，不看运行期状态；不设“可证 `0b00`”豁免（需要跨挂起的文本直接用 `literal` / `str`）；反例 3 改用 `String.from("abc")` 并改注释 | 保守但可判；豁免需要全程传递链证明，复杂度不值 |
| **F-08** 🟠 | 等待图节点身份未定义，裸 OS 线程持锁时无处登记 | 节点两类：**OS 线程**（`Mutex` 类阻塞锁；登记槽在线程局部，锁记录持有线程）与**纤程**（`AsyncMutex`；登记在纤程控制块，锁记录持有纤程）。遍历：纤程节点 → 锁的持有纤程；持有纤程正在某线程上运行且该线程阻塞于 `Mutex` 类锁时转入线程节点；线程节点不会再转回纤程节点（持 `Mutex` 类锁的纤程不能挂起，`E0705`） | 与“`shared` 锁只阻塞 OS 线程”一致；链的形态为“纤程* 线程*”，出度仍 ≤ 1 |
| **F-11** 🟡 | `@non_suspendable` 的声明点未点名 | §7.1 补一句：`std.thread.sync` 守卫全集（`SpinLockGuard` / `OsMutexGuard` / `OsRwLockReadGuard` / `OsRwLockWriteGuard`）标 `@non_suspendable`；`AsyncMutexGuard` 不标；`shared(mutex/rwlock)` 走闭包临界区，由 `E0705` ② 覆盖 | 属性已登记于 next/09，只缺落点 |
| **F-12** 🟡 | `DeterministicSim` 投递入口与禁止清单不全 | 入口：sim 上下文的 `spawn_local`；`spawn_parallel` 投到 sim 上下文时按串行交织执行（仍做 `Send` 检查），保持可回放；禁止清单补 `Unsafe`（裸指针与 FFI 破坏可回放性） | — |
| **F-13** 🟡 | CAS 注销失败（完成已投递）的输家路径未写 | §3 契约 4 补：注销 CAS 失败 ⟹ 完成已投递，帧按已完成恢复**一次**、正常取得结果；取消标志在下一个挂起点或 `check_alive` 生效；结果值按普通流程析构 | 语义已可推，写死 |
| **F-14** 🟡 | 通道 `send` 一刀切要求 `Send`，同域通道过严 | 标准库分两种通道（不加语言特性）：`Channel<T>` 要求 `Send(T)`，通道两端 `Send`；`LocalChannel<T>` 不要求 `Send(T)`，通道两端为域绑定类型（`¬Send`，判定表第 3 行），只能在同一域内的纤程间使用 | 类型层面区分，零运行期成本；同域传 `gc` 对象是常见需求 |
| **F-16** 🟡 | `async fn` 的 `mut` 形参“返回时写回”在取消路径未定义 | **所有出口都写回，含取消与错误**：被调方帧销毁前把形参的当前值写回调用方位置，被调方不析构它；调用方随后按自己的路径（含取消）析构一次 | 推演原建议“取消不写回”不成立：形参是按值搬入被调方帧的，不写回则调用方绑定已被移走，调用方析构时重复释放或读已移走的值；全出口写回与同步函数“原地修改、出错保留部分修改”的语义一致 |
| **F-17** 🟡 | `WorkStealing` 中普通访问 `@tls static`（不跨挂起点）的处置未写 | 访问 `@tls static` 产生推导诊断事实 `AccessDomainLocal`，`spawn_parallel` 投递入口与 `AllocGC` / `AllocHandle` 一并拦截（`E0704`）；§7.2 表补“`WorkStealing` 中任何访问均禁止” | worker 无域，`@tls static` 无实例；与 H-1 同一机制 |
| **B-1** | 特征 `Sync` 与 effect 标签 `Sync` 同名 | **effect 标签更名为 `Lock`**（`mask [Lock]`、`E0709_MASKED_LOCK_ESCAPE`、`W0710_EXTERNAL_CALL_UNDER_MASKED_LOCK`）；特征保持 `Sync` | 特征 `Sync` 已在 §5.1 判定表、next/01、next/04/05 大量使用且含义通行；effect 标签出现在 next/02 §8、core/04、core/00、next/01、next/06 与注册表两个码名中，编译器未引用，改名范围可控 |
| **B-2** | 被取消的 `fiber.scope` 等待子任务与 `block_on` 重入禁令 | 关闭：(a′) 的等待发生在已写出的 `.await` 处，属于纤程挂起，不需要泵事件；`block_on` 驱动的顶层任务被取消时，`block_on` 继续在调用线程泵本上下文的事件，直到该任务帧终止（含 (a′) 等待），再返回 `TaskError.Cancelled` | 同步析构公理后已无异步析构 |
| **B-3** | `WorkStealing` 子任务借用父帧的保守禁令能否放宽 | 放宽为**只读借用**：`FiberScope.spawn_parallel` 可接受闭包字面量，捕获须为只读借用、被借类型满足 `Sync`、Origin 在 `fiber.scope` 调用之外（与 `spawn_local` 规则 4 同条件），借用延长到汇合点；`mut` 捕获仍禁止；`own` 捕获照旧 | 帧固定（§1.3）与取消 (a′)（等运行中的子任务结束）已保证源比子任务长寿；并行只读遍历大数据是常见需求 |
| **B-5** | `E0213` 重定 | 分两部分：普通作用域出口的析构不另设限制（同步析构公理已禁挂起）；**终结期**（gc 回收时运行的析构）的限制（禁 `AllocGC` 等）随 next/03 附录 C 回收路线裁定；arena 投影已于 3A 第九轮删除 | gc 路线未定，终结期语义无法先写 |
| **SI-13** 🟡 | `CancelToken`、完成信源对的特征与 `Send` 未写；通道无类型与 `send` 签名 | `CompletionSender<T, E>` / `CompletionFuture<T, E>`：`UniqueMove`，`Send` 当且仅当 `Send(T) ∧ Send(E)`（共享状态块原子计数）；`CancelToken` 不是用户可持有的值，改为自由函数 `fiber.check_alive(elapsed_ms) -> void ! TaskError` 读取当前纤程控制块；通道签名：`channel<T>(cap: i64) -> (Sender<T>, Receiver<T>)`，`async fn send(mut self, own v: T) -> void ! ChannelError`、`async fn recv(mut self) -> T ! ChannelError`，`LocalChannel` 同形 | 补齐 §5.1 判定所需的类型事实 |

## 2. 需要用户确认的项

- **Q-C1（F-14）**：分 `Channel` / `LocalChannel` 两种通道（建议），还是保留一种通道、注明“有意过严”。
- **Q-C2（F-16）**：取消路径也写回（建议，推翻推演原建议，理由见上表）。
- **Q-C3（B-1）**：effect 标签更名为 `Lock`（建议），还是特征更名。
- **Q-C4（B-3）**：放宽为只读借用（建议），还是维持禁令。

其余条目按建议落地。

## 3. 落地范围（拍板后同一切片）

next/02（§1.3、§1.4 / §3 契约 4、§2.1、§2.3、§4、§6.3、§7.1、§7.2、§8.1–§8.4、§9 诊断表、§10 反例 3、附录 B）；core/04 §5.1（`AccessDomainLocal`）与 §5.2 标签表（`Lock`）；next/01（`mask [Sync]` 引用处）；next/08（`E0709` / `W0710` 改名）；台账 A.3、C.4、SI-13；增量推演 11 号。
