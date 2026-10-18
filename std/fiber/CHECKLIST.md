# `std::fiber` 子域意图蓝图与四阶段 API 检查清单 (`std/fiber/CHECKLIST.md`)

> **所属层级**：Layer 4（结构化并发、同步调度上下文、主动完成事件槽、有界背压通道与数据并行）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：`task.jni`、`channel.jni`、`sync.jni`、`parallel.jni`  
> **自动审计**：`python compiler/spindle/spindle.py std-check --domain fiber`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::fiber` 是 Jenny **“免 `Pin` 协作式状态机降级 + 铁三角并发架构（`SyncContext` + `CompletionCell` + `FiberScope`）”** 的核心生产并发底座：
1. **免 `Pin` 可重定位 Continuation 状态机（Pin-Free Continuation Lowering）**：得益于 Jenny v2.0 禁止 `&x` 局部栈变量取址，任何含 `effects [Async]` 与 `.await` 挂起点的函数由编译器自动降级为 100% 位置无关（Relocatable）的扁平帧结构 `<Fn>_Frame`，彻底消灭 Rust `Pin<&mut Self>` / `Unpin` 与 C++20 协程每次调度的隐式堆分配；
2. **四大正交调度上下文（`SyncContext`）**：显式提供 `ThreadPinned`（UI/Wasm 单线程绑定）、`StrandSerial`（逻辑串行队列，`invariant active_running <= 1`，允许多个 Fiber 无锁安全共享可写 `^T` 托管图）、`WorkStealing`（多线程工作窃取池，静态要求跨任务载荷满足 `Send`）与 `DeterministicSim`（虚拟时钟沙箱，支撑 `@example` 100% 可复现并发契约验证），并通过 `drain_ready` / `block_on` 原地事件泵根除 C# `ConfigureAwait(false)` 死锁陷阱；
3. **一次性主动异步事件完成槽（`CompletionCell`）**：遵循三态单调状态机 `Pending -> ResolvedOk | ResolvedErr | Abandoned`，供底层 I/O 事件、定时器或外部回调主动回填结果，自动唤醒挂起帧并投递回原 `SyncContext`，且在未完成即销毁时触发 RAII `abandon` 自动保护，彻底杜绝悬挂死等（Forever-Hang）；
4. **结构化并发保育院与级联取消（`FiberScope` & `CancelToken`）**：严格遵守霍尔不变量 `invariant total_spawned == active_count + completed_count + failed_count + cancelled_count` 与退出后置条件 `ensures active_count == 0`，使子任务可直接零拷贝共享父栈切片，无需 `'static` 或 `Arc` 包装。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/组合) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::fiber::task`** | [`task.jni`](./task.jni) | `0 / 12` 🎯 | `0 / 9` ⏳ | `0 / 3` ⏳ | `0 / 1` ⏳ | **0 / 25** (`0.0%`) |
| **`std::fiber::channel`** | [`channel.jni`](./channel.jni) | `0 / 7` 🎯 | `0 / 4` ⏳ | `0 / 2` ⏳ | `0 / 1` ⏳ | **0 / 14** (`0.0%`) |
| **`std::fiber::sync`** | [`sync.jni`](./sync.jni) | `0 / 7` 🎯 | `0 / 4` ⏳ | `0 / 2` ⏳ | `0 / 1` ⏳ | **0 / 14** (`0.0%`) |
| **`std::fiber::parallel`** | [`parallel.jni`](./parallel.jni) | `0 / 5` 🎯 | `0 / 3` ⏳ | `0 / 2` ⏳ | `0 / 1` ⏳ | **0 / 11** (`0.0%`) |
| **子域合计** | **4 个模块** | **`0 / 31` (0%)** | **`0 / 20` (0%)** | **`0 / 9` (0%)** | **`0 / 4` (0%)** | **`0 / 64` (`0.0%`)** |

---

## 3. `std::fiber::task` 四阶段 API 清单 (`SyncContext`、`CompletionCell`、`FiberScope` 与 `CancelToken` — `0 / 25`)

### 🎯 Stage 1：最小契约骨架 (`0 / 12` 待建)
* `[ ]` `SyncContext.new_strand_serial(max_queue_cap: i64) -> SyncContext ! TaskError` — *契约：`requires max_queue_cap > 0`，`ensures result.mode == DispatchMode.StrandSerial && result.active_running == 0`*
* `[ ]` `SyncContext.new_deterministic_sim(max_queue_cap: i64, start_clock_ms: i64) -> SyncContext ! TaskError` — *契约：`requires max_queue_cap > 0 && start_clock_ms >= 0`，`ensures result.mode == DispatchMode.DeterministicSim && result.virtual_clock_ms == start_clock_ms`*
* `[ ]` `SyncContext.post_continuation(mut self, frame_id: i64) -> i64 ! TaskError` — *契约：`requires !self.is_shutdown else TaskError.ContextClosed`，`requires self.queued_ready < self.max_queue_cap else TaskError.QueueFull`，`ensures self.queued_ready == old(self.queued_ready) + 1`*
* `[ ]` `SyncContext.drain_ready(mut self, max_steps: i64) -> i64 ! TaskError` — *原地泵出就绪 continuation 帧，契约：`requires max_steps > 0`，`ensures self.active_running == 0`*
* `[ ]` `CompletionCell.new(bound_ctx_id: i64) -> CompletionCell ! TaskError` — *契约：`requires bound_ctx_id > 0`，`ensures result.state == CompletionState.Pending && !result.has_waiter`*
* `[ ]` `CompletionCell.register_waiter(mut self, frame_id: i64) -> bool ! TaskError` — *契约：`requires !self.has_waiter else TaskError.DuplicateWaiter`*
* `[ ]` `CompletionCell.complete_ok(mut self, mut sync_ctx: SyncContext, val: i64) -> i64 ! TaskError` — *契约：`requires self.state == CompletionState.Pending else TaskError.AlreadyCompleted`，`ensures self.state == CompletionState.ResolvedOk && self.value_slot == val`*
* `[ ]` `CompletionCell.complete_err(mut self, mut sync_ctx: SyncContext, err_code64: i64) -> i64 ! TaskError` — *契约：`requires self.state == CompletionState.Pending else TaskError.AlreadyCompleted`，`ensures self.state == CompletionState.ResolvedErr && self.err_code64 == err_code64`*
* `[ ]` `CompletionCell.await_result(mut self) -> i64 ! TaskError` — *契约：`requires self.state != CompletionState.Abandoned else TaskError.ProducerAbandoned`*
* `[ ]` `FiberScope.new(max_concurrency: i64, budget_ms: i64) -> FiberScope ! TaskError` — *契约：`requires max_concurrency > 0 && budget_ms >= 0`，`ensures result.total_spawned == 0 && result.active_count == 0`*
* `[ ]` `FiberScope.spawn_val(mut self, simulated_val: i64, simulated_err_code: i64) -> TaskHandle ! TaskError` — *契约：`requires !self.is_closed && !self.cancel_triggered`，`ensures self.total_spawned == old(self.total_spawned) + 1`*
* `[ ]` `FiberScope.join_all(mut self) -> i64 ! TaskError` — *契约：`ensures self.active_count == 0 && self.is_closed == true`*

### ⏳ Stage 2：生产核心方法面 (`0 / 9` 待建)
* `[ ]` `SyncContext.new_thread_pinned(thread_id: i64, max_queue_cap: i64) -> SyncContext ! TaskError`
* `[ ]` `SyncContext.new_work_stealing(worker_threads: i64, max_queue_cap: i64) -> SyncContext ! TaskError`
* `[ ]` `SyncContext.advance_virtual_clock(mut self, delta_ms: i64) -> i64 ! TaskError` — *契约：`requires self.mode == DispatchMode.DeterministicSim && delta_ms >= 0`，`ensures self.virtual_clock_ms == old(self.virtual_clock_ms) + delta_ms`*
* `[ ]` `CompletionCell.try_complete_ok(mut self, mut sync_ctx: SyncContext, val: i64) -> bool` — *幂等完成原语，供超时与正常回调竞态安全调用*
* `[ ]` `CompletionCell.abandon(mut self, mut sync_ctx: SyncContext) -> i64` — *生产者異常销毁时的 RAII 防死锁保护*
* `[ ]` `FiberScope.race_first(mut self) -> i64 ! TaskError` — *首个子任务胜出后自动级联取消其余活跃子任务 (`ensures self.active_count == 0`)*
* `[ ]` `FiberScope.settle_all(mut self) -> (i64, i64)` — *等待全部完成并返回 `(completed_count, failed_count)`*
* `[ ]` `FiberScope.cancel_token(self) -> CancelToken`
* `[ ]` `CancelToken.check_cancelled(self) -> i64 ! TaskError` — *契约：`requires !self.is_cancelled else TaskError.Cancelled`*

### ⏳ Stage 3：真泛型 `TaskHandle<T ! E>`、`CompletionCell<T ! E>` 与因果栈缝合 (`0 / 3` 待建)
* `[ ]` `FiberScope.await_handle(mut self, mut handle: TaskHandle) -> i64 ! TaskError` — *契约：`requires handle.scope_id == self.scope_id && !handle.is_joined`，异常时自动调用 `ErrorTrace.stitch_from_child`*
* `[ ]` `SyncContext.block_on(mut self, root_frame_id: i64) -> i64 ! TaskError` — *自适应事件泵，杜绝 sync-over-async 死锁*
* `[ ]` `CancelToken.is_cancelled(self) -> bool`

### ⏳ Stage 4：RAII `drop(own self)` 结构化保育院兜底收敛验证 (`0 / 1` 待建)
* `[ ]` `FiberScope.drop(own self) -> void` — *离开 `@scoped` 块时强制级联取消并回收全部子 Fiber*

---

## 4. `std::fiber::channel` 四阶段 API 清单 (有界背压 MPSC 通道与单次触发通道 — `0 / 14`)

### 🎯 Stage 1：最小契约骨架 (`0 / 7` 待建)
* `[ ]` `BoundedChannel.with_capacity(cap: i64) -> BoundedChannel ! ChannelError` — *契约：`requires cap > 0 else ChannelError.InvalidCapacity`，`ensures result.cap == cap && result.len == 0 && !result.is_closed`*
* `[ ]` `BoundedChannel.send(mut self, val: i64) -> i64 ! ChannelError` — *契约：`requires !self.is_closed else ChannelError.Closed`，`requires self.len < self.cap else ChannelError.Full`，`ensures self.len == old(self.len) + 1`*
* `[ ]` `BoundedChannel.recv(mut self) -> i64 ! ChannelError` — *契约：`requires self.len > 0 else ChannelError.Empty`，`ensures self.len == old(self.len) - 1`*
* `[ ]` `BoundedChannel.try_send(mut self, val: i64) -> bool`
* `[ ]` `BoundedChannel.try_recv(mut self) -> i64?`
* `[ ]` `BoundedChannel.close(mut self) -> i64` — *契约：`ensures self.is_closed == true`*
* `[ ]` `BoundedChannel.len(self) -> i64` — *契约：`ensures result == self.len && result >= 0 && result <= self.cap`*

### ⏳ Stage 2：生产核心方法面 (`0 / 4` 待建)
* `[ ]` `BoundedChannel.is_empty(self) -> bool`
* `[ ]` `BoundedChannel.is_full(self) -> bool`
* `[ ]` `OneshotChannel.new() -> OneshotChannel`
* `[ ]` `OneshotChannel.send_once(mut self, val: i64) -> i64 ! ChannelError`

### ⏳ Stage 3：零拷贝独占所有权传输 (`BoundedChannel<*T>`) 与 `iter fn drain` (`0 / 2` 待建)
* `[ ]` `OneshotChannel.recv_once(mut self) -> i64 ! ChannelError`
* `[ ]` `BoundedChannel.remaining_capacity(self) -> i64`

### ⏳ Stage 4：RAII 关闭唤醒与缓冲释放 (`0 / 1` 待建)
* `[ ]` `BoundedChannel.drop(own self) -> void`

---

## 5. `std::fiber::sync` 四阶段 API 清单 (纤程感知的异步互斥锁、信号量与等待组 — `0 / 14`)

### 🎯 Stage 1：最小契约骨架 (`0 / 7` 待建)
* `[ ]` `AsyncMutex.new(initial_val: i64) -> AsyncMutex` — *契约：`ensures !result.is_locked && result.protected_val == initial_val`*
* `[ ]` `AsyncMutex.lock_acquire(mut self) -> i64 ! SyncError` — *契约：`requires !self.is_locked else SyncError.WouldDeadlock`，`ensures self.is_locked == true`*
* `[ ]` `AsyncMutex.unlock_release(mut self, new_val: i64) -> i64 ! SyncError` — *契约：`requires self.is_locked else SyncError.NotLocked`，`ensures !self.is_locked && self.protected_val == new_val`*
* `[ ]` `AsyncSemaphore.new(max_permits: i64) -> AsyncSemaphore ! SyncError` — *契约：`requires max_permits > 0 else SyncError.InvalidPermits`，`ensures result.available == max_permits && result.max_permits == max_permits`*
* `[ ]` `AsyncSemaphore.acquire(mut self, count: i64) -> i64 ! SyncError` — *契约：`requires count > 0 && count <= self.available else SyncError.InsufficientPermits`，`ensures self.available == old(self.available) - count`*
* `[ ]` `AsyncSemaphore.release(mut self, count: i64) -> i64 ! SyncError` — *契约：`requires count > 0 && self.available + count <= self.max_permits else SyncError.PermitOverflow`，`ensures self.available == old(self.available) + count`*
* `[ ]` `AsyncSemaphore.available_permits(self) -> i64`

### ⏳ Stage 2：生产核心方法面 (`0 / 4` 待建)
* `[ ]` `AsyncMutex.try_lock(mut self) -> bool`
* `[ ]` `AsyncSemaphore.try_acquire(mut self, count: i64) -> bool`
* `[ ]` `WaitGroup.new() -> WaitGroup` — *契约：`ensures result.pending == 0`*
* `[ ]` `WaitGroup.add_delta(mut self, delta: i64) -> i64 ! SyncError`

### ⏳ Stage 3：RAII 作用域锁守卫 (`MutexGuard<T>`) 与 `WaitGroup` 汇合 (`0 / 2` 待建)
* `[ ]` `WaitGroup.done_one(mut self) -> i64 ! SyncError`
* `[ ]` `WaitGroup.wait_zero(self) -> i64 ! SyncError` — *契约：`requires self.pending == 0 else SyncError.PendingTasksRemain`*

### ⏳ Stage 4：死锁拓扑检测与确定性调度验证 (`0 / 1` 待建)
* `[ ]` `AsyncMutex.read_locked_val(self) -> i64 ! SyncError`

---

## 6. `std::fiber::parallel` 四阶段 API 清单 (无数据竞争结构化分治并行 — `0 / 11`)

### 🎯 Stage 1：最小契约骨架 (`0 / 5` 待建)
* `[ ]` `par_chunk_bounds(total_len: i64, num_chunks: i64, chunk_idx: i64) -> (i64, i64) ! ParallelError` — *契约：`requires total_len >= 0 && num_chunks > 0 && chunk_idx >= 0 && chunk_idx < num_chunks else ParallelError.InvalidChunkBounds`*
* `[ ]` `par_reduce_sum(xs: []i64, grain_size: i64) -> i64 ! ParallelError` — *契约：`requires grain_size > 0 else ParallelError.InvalidGrainSize`*
* `[ ]` `par_reduce_min(xs: []i64, grain_size: i64) -> i64 ! ParallelError` — *契约：`requires xs.len > 0 && grain_size > 0`*
* `[ ]` `par_reduce_max(xs: []i64, grain_size: i64) -> i64 ! ParallelError` — *契约：`requires xs.len > 0 && grain_size > 0`*
* `[ ]` `par_count_ge(xs: []i64, threshold: i64, grain_size: i64) -> i64 ! ParallelError` — *契约：`requires grain_size > 0`，`ensures result >= 0 && result <= xs.len`*

### ⏳ Stage 2：生产核心方法面 (`0 / 3` 待建)
* `[ ]` `par_map_scale_inplace(mut xs: []i64, factor: i64, grain_size: i64) -> i64 ! ParallelError` — *不交叠可变子切片 (`Disjoint Mutable Sub-Slices`) 原地并行映射*
* `[ ]` `par_all_ge(xs: []i64, min_val: i64, grain_size: i64) -> bool ! ParallelError`
* `[ ]` `par_any_ge(xs: []i64, min_val: i64, grain_size: i64) -> bool ! ParallelError`

### ⏳ Stage 3：真泛型高阶并行算子 (`par_map` / `par_reduce` / `par_sort` — `0 / 2` 待建)
* `[ ]` `par_dot_product(a: []i64, b: []i64, grain_size: i64) -> i64 ! ParallelError` — *契约：`requires a.len == b.len && grain_size > 0`*
* `[ ]` `par_prefix_scan_sum(mut xs: []i64, grain_size: i64) -> i64 ! ParallelError`

### ⏳ Stage 4：Work-Stealing 线程池自适应粒度切分 (`0 / 1` 待建)
* `[ ]` `optimal_grain_size(total_len: i64, worker_threads: i64) -> i64 ! ParallelError`
