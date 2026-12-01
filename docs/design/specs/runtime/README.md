# Jenny 运行期库（`libjenny_rt` & `jrt`）模块化架构设计总索引

> **定位**：本目录是 Jenny 运行期库（包含阶段 1–3 的 TypeScript 参考审计运行时 **`jrt`** 与阶段 4 的 C99 原生运行时 **`libjenny_rt`**）的**底层架构与状态机设计专卷目录**。
> **与语言规范（`core/`、`surface/`、`next/`）的职责边界**：
> * 语言规范卷只规定**L0 安全公理、L1 语言表面语义与对外 ABI 契约**（遵循 `AGENTS.md` §4 第 3 条“规范只承诺语义与 ABI，优化留给实现”）；
> * 本目录下的文档负责将语言公理落地为**精确的运行期数据结构、C99 导出符号表（`__jn_*`）、状态机转换图、并发内存序协议与按需裁剪宏**。
> **总纲提案**：[`../proposal/runtime_library_architecture_proposal.md`](../proposal/runtime_library_architecture_proposal.md)（P-12）

---

## 1. 运行期核心模块分卷导航（7 大专题）

我们将 `libjenny_rt` 的四层 12 个组件按内聚度拆分为以下 **7 份独立模块设计文档**：

| 卷号 | 模块设计文档 | 所属层级与组件 | 对应实施阶段 | 核心设计重点 | 当前状态 |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **RT-Vol.1** | **[01：对齐分配器、字符串 RC 头与旁路帧栈运行时](./01_allocator_and_string_rt.md)** | `L0` (`RT-01`, `RT-02`)<br>`L1` (`RT-05`) | 阶段 1 / 阶段 2 (`S2.1`) / 阶段 4 | • `__jn_alloc` / `__jn_try_alloc` 对齐分配与可恢复 OOM<br>• `ptr - 8` 字符串 RC 头、`REFCOUNT_OVERFLOW` 撤回、`hash_cache` 幂等写与 `StringBuf` $O(1)$ 零拷贝冻结<br>• `local_arena` 旁路可扩容帧栈（`new stack [n]T`） | 草案 v1 |
| **RT-Vol.2** | **[02：同构错误注册表、三级故障拆栈与自愈遥测运行时](./02_error_fault_and_telemetry_rt.md)** | `L0` (`RT-03`, `RT-04`)<br>`L3` (`RT-12` 遥测) | 阶段 1 / 阶段 3 / 阶段 4 | • `__jn_error_registry` 描述符表、`ErrorNode` 链式释放与定长 `[K][N]` `ErrorTrace` 栈槽<br>• 三级故障引擎：`panic = abort` vs `panic = contain` 隔离单元拆栈状态机<br>• `__jn_type_desc_t` 虚表转型与 `Heal@k` 契约遥测 JSON 协议 | 草案 v1 |
| **RT-Vol.3** | **[03：分块 Arena、代际句柄表与运行期借用守卫运行时](./03_arena_and_handle_rt.md)** | `L1` (`RT-06`, `RT-07`) | 阶段 2 (`S2.2–S2.3`) / 阶段 4 | • `ArenaTable`（8B `{gen, readers}`）与 `KR` 读者计数守卫三步销毁协议<br>• `HandleTable`（`{ptr, gen, type_id, borrow, state}`；主柄析构 `Deferred` 延迟协议）跨类型复用與 `gen` 饱和退役（防 ABA）<br>• `rcheck` 普通对象运行期借用计数侧表与冲突拦截 | 草案 v1 |
| **RT-Vol.4** | **[04：双模式托管堆 GC 引擎（`cyclic` vs `rc_only`）运行时](./04_gc_dual_mode_engine_rt.md)** | `L1` (`RT-08`) | 阶段 2 (`S2.4`) / 阶段 4 | • `gc T` 对象头（`rc`/`flags`）与 `KA`（保活）/`KB`（访问登记）隐式守卫运行期表示<br>• `cyclic` 模式：影子栈、五类 `composite_roots`、两遍清扫（弱项失效 → `detach_fn` 拆边遍 → 原生 teardown 逐对象提交置 `DEAD` 入 `pending_free`）与 7 步域退出协议<br>• `rc_only` 模式：Debug 第 5 步残余环扫描器（`GC_CYCLE_LEAK_DETECTED`）与 Release 纯 RC 裁剪 | 草案 v2 |
| **RT-Vol.5** | **[05：结构化纤程调度器、地址恒定异步帧与拆除续点运行时](./05_fiber_scheduler_and_teardown_rt.md)** | `L2` (`RT-09`, `RT-11` 时间轮) | 阶段 3 (`S3.1`, `S3.4`) / 阶段 4 | • 地址恒定（M-S1）无栈异步状态机帧与 `FiberControlBlock`<br>• `LocalExecutor`、`SyncContext`、`WorkPool`（Chase-Lev 工作窃取队列）<br>• `FiberScope` 层级取消广播、分层时间轮 `with_timeout` 与 **拆除续点（Teardown Continuation）** | 草案 v1 |
| **RT-Vol.6** | **[06：同步原语、生产等待图死锁检测与双字无锁运行时](./06_sync_waitgraph_and_lockfree_rt.md)** | `L2` (`RT-10`, `RT-11` Barrier) | 阶段 3 (`S3.2–S3.3`) / 阶段 4 | • `shared(mutex/rwlock)` 控制块与故障拆栈锁中毒（`Poisoned`）<br>• **生产等待图（Wait-For Graph）增量环检测算法**（`DEADLOCK_DETECTED`）<br>• `AtomicShared<T>` $2P$ 双字 CAS（`cmpxchg16b`/`CASP`/`CMPXCHG8B`）与 Split-RC 差分计数慢路径<br>• `Faulted-Barrier` 分相数据并行屏障 | 草案 v1 |
| **RT-Vol.7** | **[07：C FFI 边界防火墙、跨平台异步 I/O 反应器与宿主 PAL](./07_ffi_firewall_and_os_pal_rt.md)** | `L3` (`RT-12`) | 阶段 4 (`S4.1–S4.4`) | • `@extern("C")` 回调故障防火墙（`FFI_BOUNDARY_FAULT`）与 Debug 借用冻结窗口断言<br>• Linux `io_uring`/`epoll`、macOS `kqueue`、Windows `IOCP` 异步 I/O 反应器桥接<br>• Windows UTF-16 `WCStr` 栈缓冲转换器 | 草案 v1 |

---

## 2. 双轨运行时协同原则（`jrt` ↔ `libjenny_rt`）

1. **阶段 1–3（`jrt` 先行验证状态机）**：
   * 在进入阶段 4 编写 C99 代码前，`RT-Vol.1`～`RT-Vol.6` 中的所有状态机（如 Arena `KR` 计数、Handle `gen` 饱和、GC 7 步域退出与 `rc_only` 第 5 步环检出、Fiber 拆除续点、等待图死锁环检测）均先在 TypeScript `jrt` 审计运行时中实现，并通过正反例语料与差分 Fuzz 验证。
2. **阶段 4（`libjenny_rt` C99 物理落地）**：
   * C99 后端降级器只调用 `RT-Vol.1`～`RT-Vol.7` 中规范化的 `__jn_*` C ABI 符号；
   * 通过编译期宏（`JENNY_RT_ENABLE_GC_TRACING`、`JENNY_RT_ENABLE_FIBER`、`JENNY_RT_ENABLE_IO_REACTOR`）实现零膨胀按需裁剪。
