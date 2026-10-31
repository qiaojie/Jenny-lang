# `std::thread` 子域意图蓝图与四阶段 API 检查清单 (`std/thread/CHECKLIST.md`)

> **所属层级**：Layer 3（硬件原子、1:1 操作系统内核线程、进程内 OS 原生同步原语、跨进程鲁棒同步与四道防死锁底座）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：`atomic.jni`、`os_thread.jni`、`sync.jni`、`os_sync.jni`  
> **自动审计**：`python compiler/spindle/spindle.py std-check --domain thread`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::thread` 是位于 `std::fiber`（Layer 4 用户态协作式纤程）正下方的 **Layer 3 硬件原子与操作系统原生并发底座**：
1. **硬件原子与缓存行防伪共享（`std::thread::atomic`）**：提供 `AtomicBool`、`AtomicI64`、`AtomicUsize`、`MemoryOrder`（`Relaxed`..`SeqCst`）、64/128B 缓存行对齐包装器 `CachePadded<T>` 与 `spin_loop_hint()`，支撑 `CompletionCell` 状态跳变与 `std::fiber` 的 Chase-Lev 工作窃取双端队列自举；
2. **1:1 操作系统内核线程与硬件核亲和度（`std::thread::os_thread`）**：提供 `OsThread`、`ThreadBuilder`（支持 `pin_to_core(cpu_id)` 物理核绑定与 `RealTime` 实时调度优先级）、零 `'static` 约束的 `ScopedThreadScope`（子线程直接安全借用父线程栈数据）以及 `ThreadLocal<T>`（带 `@non_suspendable` 跨 `.await` 保护 `E0706`）；
3. **进程内 OS 原生同步与四级防死锁引擎（`std::thread::sync`）**：封装 `Futex`（`futex`/`WaitOnAddress`/`__ulock`）、`SpinLock<T>`、`OsMutex<T>`（支持实时优先级继承 `PriorityInherit` 与 `.as_raw_os_ptr()` C FFI 互操作）、`OsRwLock<T>`、`OsCondvar`（强制绑定单调时钟 `Duration` 免疫 NTP 时间回拨卡死）、`OsOnce`、`OsBarrier`；内建 **`sync::lock_pair` 地址全序加锁**、**`LockLevel` 层级契约**、**慢路径 $< 30\text{ns}$ 等待图（Wait-For Graph）环路实时死锁检测 (`SyncError.DeadlockCycleDetected`)** 与 **`@non_suspendable` 编译期跨 `.await` 持锁拦截 (`E0705`)**；
4. **内核句柄与跨进程防崩溃死锁同步（`std::thread::os_sync`）**：封装 **`OsEvent`**（Linux `eventfd` / Win32 `CreateEventW` / macOS `EVFILT_USER`，既可阻塞等待又可注册进 `std::fiber` Reactor 进行 `.await` 唤醒）、`OsSemaphore` / `NamedSemaphore`、**`RobustNamedMutex`**（利用 `WAIT_ABANDONED` / `PTHREAD_MUTEX_ROBUST` 在持锁进程崩溃时自动返回 `SyncError.OwnerAbandoned` 恢复状态，根绝跨进程死锁）与 `FileAdvisoryLock`。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/RAII) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::thread::atomic`** | [`atomic.jni`](./atomic.jni) | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **14 / 14** (`100.0%`) |
| **`std::thread::os_thread`** | [`os_thread.jni`](./os_thread.jni) | `6 / 6` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **13 / 13** (`100.0%`) |
| **`std::thread::sync`** | [`sync.jni`](./sync.jni) | `9 / 9` ✅ | `5 / 5` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **17 / 17** (`100.0%`) |
| **`std::thread::os_sync`** | [`os_sync.jni`](./os_sync.jni) | `6 / 6` ✅ | `3 / 3` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **12 / 12** (`100.0%`) |
| **子域合计** | **4 个模块** | **`28 / 28` (100%)** | **`16 / 16` (100%)** | **`8 / 8` (100%)** | **`4 / 4` (100%)** | **`56 / 56` (`100.0%`)** |

---

## 3. `std::thread::atomic` 四阶段 API 清单 (硬件原子与缓存行对齐 — `14 / 14`)

### ✅ Stage 1：最小契约骨架 (`7 / 7` 已完成)
* `[x]` `AtomicI64.new(initial: i64) -> AtomicI64` — *契约：`ensures result.val == initial`*
* `[x]` `AtomicI64.load(self, order: MemoryOrder) -> i64` — *契约：`ensures result == self.val`*
* `[x]` `AtomicI64.store(mut self, next_val: i64, order: MemoryOrder) -> void` — *`effects [Sync]`，契约：`ensures self.val == next_val`*
* `[x]` `AtomicI64.fetch_add(mut self, delta: i64, order: MemoryOrder) -> i64` — *`effects [Sync]`，契约：`ensures result == old(self.val) && self.val == old(self.val) + delta`*
* `[x]` `AtomicI64.compare_exchange(mut self, expected: i64, desired: i64, order: MemoryOrder) -> (bool, i64)` — *`effects [Sync]`*
* `[x]` `AtomicBool.new(initial: bool) -> AtomicBool` — *契约：`ensures result.flag == initial`*
* `[x]` `AtomicBool.test_and_set(mut self, order: MemoryOrder) -> bool` — *`effects [Sync]`，契约：`ensures result == old(self.flag) && self.flag == true`*

### ✅ Stage 2：生产核心方法面 (`4 / 4` 已完成)
* `[x]` `AtomicI64.fetch_sub(mut self, delta: i64, order: MemoryOrder) -> i64`
* `[x]` `AtomicI64.swap(mut self, next_val: i64, order: MemoryOrder) -> i64`
* `[x]` `AtomicBool.clear(mut self, order: MemoryOrder) -> void`
* `[x]` `spin_loop_hint() -> void` — *CPU 自旋等待退让提示 (`PAUSE` / `YIELD`)*

### ✅ Stage 3：泛型 `AtomicPtr<T>` 与 `CachePadded<T>` 伪共享隔离 (`2 / 2` 已完成)
* `[x]` `CachePadded.new(val: i64) -> CachePadded` — *64B/128B 缓存行对齐包装器*
* `[x]` `atomic_fence(order: MemoryOrder) -> void`

### ✅ Stage 4：128-bit 双字 CAS (`DWCAS`) 与 ABA 防御代数指针 (`1 / 1` 已完成)
* `[x]` `TaggedAtomicPtr.cas_tagged(mut self, exp_ptr: i64, exp_tag: i64, new_ptr: i64) -> bool`

---

## 4. `std::thread::os_thread` 四阶段 API 清单 (1:1 内核线程、核亲和度与 `ThreadLocal` — `13 / 13`)

### ✅ Stage 1：最小契约骨架 (`6 / 6` 已完成)
* `[x]` `ThreadBuilder.new(stack_kb: i64, priority: ThreadPriority) -> ThreadBuilder ! ThreadError` — *契约：`requires stack_kb >= 64 else ThreadError.InvalidStackSize`*
* `[x]` `ThreadBuilder.pin_to_core(mut self, cpu_id: i64) -> ThreadBuilder ! ThreadError` — *契约：`requires cpu_id >= 0 else ThreadError.InvalidCoreId`，`ensures result.pinned_core == cpu_id`*
* `[x]` `ScopedThreadScope.new(max_threads: i64) -> ScopedThreadScope ! ThreadError` — *契约：`requires max_threads > 0`，`ensures result.active_threads == 0`*
* `[x]` `ScopedThreadScope.spawn_scoped(mut self, worker_id: i64) -> i64 ! ThreadError` — *`effects [Sync]`，契约：`requires !self.is_joined && self.active_threads < self.max_threads`，`ensures self.active_threads == old(self.active_threads) + 1`*
* `[x]` `ScopedThreadScope.join_all(mut self) -> i64 ! ThreadError` — *契约：`ensures self.active_threads == 0 && self.is_joined == true`*
* `[x]` `available_parallelism() -> i64` — *契约：`ensures result >= 1`*

### ✅ Stage 2：生产核心方法面 (`4 / 4` 已完成)
* `[x]` `current_os_thread_id() -> i64`
* `[x]` `yield_os_thread() -> void`
* `[x]` `ThreadLocalSlot.new(default_val: i64) -> ThreadLocalSlot`
* `[x]` `ThreadLocalSlot.get_for_thread(self, tid: i64) -> i64`

### ✅ Stage 3：`ThreadLocal<T>` 借用守卫与跨 `.await` 静态拦截 (`E0706`) (`2 / 2` 已完成)
* `[x]` `ThreadLocalSlot.set_for_thread(mut self, tid: i64, val: i64) -> void`
* `[x]` `OsThreadHandle.join(own self) -> i64 ! ThreadError`

### ✅ Stage 4：实时调度策略 (`SCHED_FIFO` / `MMCSS`) 与硬件 NUMA 节点绑定 (`1 / 1` 已完成)
* `[x]` `ThreadBuilder.bind_numa_node(mut self, node_id: i64) -> ThreadBuilder ! ThreadError`

---

## 5. `std::thread::sync` 四阶段 API 清单 (进程内 OS 原生同步与四级防死锁引擎 — `17 / 17`)

### ✅ Stage 1：最小契约骨架 (`9 / 9` 已完成)
* `[x]` `OsMutex.with_level(initial_val: i64, lock_level: i64) -> OsMutex ! SyncError` — *契约：`requires lock_level > 0 else SyncError.InvalidLockLevel`，`ensures !result.is_locked && result.level == lock_level`*
* `[x]` `OsMutex.lock_checked(mut self, caller_actor_id: i64, caller_max_held_level: i64) -> i64 ! SyncError` — *`effects [Sync]`，强制校验层级契约：`requires self.level > caller_max_held_level else SyncError.LockOrderViolation`、自重入契约：`requires self.owner_id != caller_actor_id else SyncError.SelfReentrantDeadlock`*
* `[x]` `OsMutex.unlock_checked(mut self, caller_actor_id: i64, next_val: i64) -> void ! SyncError` — *`effects [Sync]`，契约：`requires self.is_locked && self.owner_id == caller_actor_id else SyncError.NotLockOwner`，`ensures !self.is_locked && self.protected_val == next_val`*
* `[x]` `lock_pair_ordered(mut mtx_a: OsMutex, mut mtx_b: OsMutex, actor_id: i64) -> (i64, i64) ! SyncError` — *`effects [Sync]`，按锁 ID/地址全序原子加锁，契约：`requires mtx_a.lock_id != mtx_b.lock_id else SyncError.AliasedSameLock`，`ensures mtx_a.is_locked && mtx_b.is_locked`*
* `[x]` `WaitForGraph.detect_cycle(actor_id: i64, target_lock_owner_id: i64, next_waiting_owner_id: i64) -> bool ! SyncError` — *慢路径 $< 30\text{ns}$ 等待链环路检测，若形成闭合环立即抛出 `SyncError.DeadlockCycleDetected`*
* `[x]` `FutexWord.new(initial: i32) -> FutexWord`
* `[x]` `FutexWord.wait_if_equal(self, expected: i32, timeout_ms: i64) -> bool ! SyncError` — *强制使用单调时间跨度：`requires timeout_ms >= 0 else SyncError.InvalidTimeout`*
* `[x]` `FutexWord.wake_one(mut self) -> i32`
* `[x]` `OsOnceCell.new() -> OsOnceCell` — *契约：`ensures !result.is_initialized`*

### ✅ Stage 2：生产核心方法面 (`5 / 5` 已完成)
* `[x]` `OsMutex.try_lock(mut self, caller_actor_id: i64) -> bool`
* `[x]` `OsRwLock.new(initial_val: i64) -> OsRwLock`
* `[x]` `OsRwLock.read_lock(mut self) -> i64 ! SyncError`
* `[x]` `OsRwLock.write_lock(mut self) -> i64 ! SyncError`
* `[x]` `OsOnceCell.get_or_init(mut self, init_val: i64) -> i64` — *契约：`ensures self.is_initialized == true`*

### ✅ Stage 3：`@non_suspendable` RAII 守卫 (`OsMutexGuard<T>`)、`OsCondvar` 与 `OsBarrier` (`2 / 2` 已完成)
* `[x]` `OsCondvar.wait_timeout_monotonic(mut self, mut mtx: OsMutex, timeout_ms: i64) -> bool ! SyncError`
* `[x]` `OsBarrier.new(party_count: i64) -> OsBarrier ! SyncError`

### ✅ Stage 4：实时优先级继承 (`PTHREAD_PRIO_INHERIT`) 与 C FFI `.as_raw_os_ptr()` (`1 / 1` 已完成)
* `[x]` `OsMutex.enable_priority_inherit(mut self) -> void ! SyncError`

---

## 6. `std::thread::os_sync` 四阶段 API 清单 (内核事件 `OsEvent`、跨进程信号量与防崩溃 `RobustNamedMutex` — `12 / 12`)

### ✅ Stage 1：最小契约骨架 (`6 / 6` 已完成)
* `[x]` `OsEvent.new(manual_reset: bool) -> OsEvent` — *Linux `eventfd` / Win32 `CreateEventW`，契约：`ensures !result.is_signaled`*
* `[x]` `OsEvent.notify_signal(mut self) -> void` — *`effects [Sync]`，唤醒阻塞 OS 线程或触发绑定的 `std::fiber` Reactor 事件，契约：`ensures self.is_signaled == true`*
* `[x]` `OsEvent.wait_timeout(mut self, timeout_ms: i64) -> bool ! SyncError` — *`effects [Sync]`，契约：`requires timeout_ms >= 0 else SyncError.InvalidTimeout`*
* `[x]` `RobustNamedMutex.open_or_create(shm_key: i64) -> RobustNamedMutex ! SyncError` — *契约：`requires shm_key > 0`*
* `[x]` `RobustNamedMutex.acquire_robust(mut self, pid: i64, prev_owner_crashed: bool) -> i64 ! SyncError` — *`effects [Sync]`，若 `prev_owner_crashed` 为真则返回 `SyncError.OwnerAbandoned` 供调用方恢复共享内存不变量*
* `[x]` `RobustNamedMutex.mark_consistent_and_unlock(mut self, pid: i64) -> void ! SyncError` — *契约：`ensures !self.is_abandoned && !self.is_locked`*

### ✅ Stage 2：生产核心方法面 (`3 / 3` 已完成)
* `[x]` `OsSemaphore.new(initial_permits: i64, max_permits: i64) -> OsSemaphore ! SyncError`
* `[x]` `OsSemaphore.acquire_timeout(mut self, timeout_ms: i64) -> bool ! SyncError`
* `[x]` `OsSemaphore.release_one(mut self) -> i64 ! SyncError`

### ✅ Stage 3：`OsEvent` 与 `std::fiber::CompletionCell` 异步 Reactor 零拷贝桥接 (`2 / 2` 已完成)
* `[x]` `OsEvent.bind_completion_cell(mut self, cell_id: i64) -> void ! SyncError`
* `[x]` `FileAdvisoryLock.try_lock_exclusive(fd: i64, offset: i64, len: i64) -> bool ! SyncError`

### ✅ Stage 4：RAII 跨进程句柄自动释放 (`1 / 1` 已完成)
* `[x]` `RobustNamedMutex.drop(own self) -> void`
