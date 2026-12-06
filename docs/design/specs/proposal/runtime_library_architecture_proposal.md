# Jenny 运行期库（`libjenny_rt`）分层架构、按需裁剪与模块拆分提案

> **状态**：待评审（v1，2026-10-30 起草）
> **优先级**：**P0（编译器后端降级与运行期支撑总纲）**
> **建议实施阶段**：**阶段 1–4 贯穿（阶段 1–3 指导 `jrt` 审计运行时扩建；阶段 4 指导 C99 原生运行时 `libjenny_rt` 落地）**
> **关联规范卷**：[`../core/00_memory_model.md`](../reference/06_memory_model_and_axioms.md)、[`../core/04_errors_and_effects.md`](../reference/04_errors_and_effects.md)、[`../core/05_storage_classes.md`](../reference/07_storage_classes.md)、[`../next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md)～[`../next/07_stack_dynamic_alloc.md`](../reference/10_stack_dynamic_alloc.md)

---

## 1. 背景与动机

随着语言规范（`core/00`–`05`、`surface/01`–`03`、`next/00`–`09`）与 P-01～P-11 特性提案的成型，编译器需要一套边界清晰、可按需裁剪的运行期库（**`libjenny_rt`**）：

1. **规范层与实现层的职责解耦（吸取 v2.0 教训 R-B）**：
   * 语言规范卷应当只承诺**L0 安全公理、L1 语义表面与跨模块 ABI 契约**；
   * 而运行期内部的复杂数据结构（如 GC 双遍清扫状态机、等待图死锁环检测算法、`AtomicShared` 差分计数合并慢路径、纤程拆除续点调度、跨平台 I/O 反应器）若塞入语言规范卷，会导致规范臃肿难读；若完全不写设计文档，又极易在实现时破坏公理 `A1`–`A16`。
   * 因此，**有必要将运行期库架构确立为总提案，并为复杂运行期子系统建立独立的模块化设计目录（建议为 `docs/design/specs/runtime/`）**。
2. **双轨运行时同构验证（`jrt` 参考审计运行时 ↔ `libjenny_rt` C99 原生运行时）**：
   * 阶段 1–3 使用 TypeScript 编写的 `jrt` 审计运行时验证抽象机公理与状态转换；
   * 阶段 4 使用 C99（配少量平台汇编/原子内建函数）实现高性能原生 `libjenny_rt`；
   * 两套运行时必须共享同一套符号边界（`__jn_*` 原语接口）与状态机规范。
3. **零膨胀按需裁剪（Pay-for-what-you-use Linking）**：
   * Jenny 支持多存储域（`heap`、`arena`、`handle`、`gc`、`shared`）与纤程并发，但并非每个程序都使用全部特性；
   * 运行期库必须在物理上拆分为正交的静态库/对象层（`rt_core`、`rt_domains`、`rt_fiber`、`rt_host`），由编译器根据全程序特性使用集与 `Tapestry.toml` 配置（如 `gc_policy = "rc_only"`）按需链接。

---

## 2. `libjenny_rt` 四层 12 组件总体架构

```mermaid
flowchart BT
    subgraph L0 ["Layer 0：最小核心底座 (jenny_rt_core —— 必选，目标体积 15~25 KB)"]
        C1["RT-01 基础对齐分配器\n(__jn_alloc / try_alloc / OOM)"]
        C2["RT-02 字符串与字面量池\n(ptr-8 RC头 / hash_cache / 动态池)"]
        C3["RT-03 错误注册表与三级故障引擎\n(__jn_error_registry / ErrorTrace / panic处置)"]
        C4["RT-04 类型描述符与 dyn 虚表运行时\n(__jn_type_desc / O(1) type_id 向下转型)"]
    end

    subgraph L1 ["Layer 1：多存储域管理组件 (jenny_rt_domains —— 按使用存储域裁剪)"]
        C5["RT-05 旁路可扩容帧栈\n(local_arena / new stack [n]T)"]
        C6["RT-06 分块 BumpArena 与 Arena 表\n(8B {gen, readers} / KR 守卫)"]
        C7["RT-07 统一代际句柄表与 rcheck\n(HandleTable / gen 饱和退役 / 借用侧表)"]
        C8["RT-08 托管堆 GC 引擎 (双模式)\n(Tracing D-a 后备追踪 vs rc_only 纯RC)"]
    end

    subgraph L2 ["Layer 2：结构化并发、无锁与并行组件 (jenny_rt_fiber —— 阶段 3)"]
        C9["RT-09 结构化纤程调度器与异步帧\n(Local / SyncContext / WorkPool / 拆除续点)"]
        C10["RT-10 同步原语、死锁检测与双字原子\n(shared 锁中毒 / 等待图环检测 / Split-RC)"]
        C11["RT-11 分层时间轮与分相并行引擎\n(Instant / with_timeout / Faulted-Barrier)"]
    end

    subgraph L3 ["Layer 3：宿主 OS 抽象、FFI 防火墙与自愈遥测 (jenny_rt_host —— 阶段 4)"]
        C12["RT-12 C FFI 防火墙、OS I/O 反应器与自愈遥测\n(@extern C 故障拦截 / epoll·IOCP / Heal@k 诊断)"]
    end

    L0 --> L1
    L1 --> L2
    L2 --> L3
```

---

## 3. 各层级组件边界与编译器降级原语（`__jn_*` ABI）

### 3.1 Layer 0：最小核心底座（`jenny_rt_core`）

| 组件编号 | 组件名称 | 核心职责与状态机不变量 | 关键导出符号（示意） |
| :--- | :--- | :--- | :--- |
| **RT-01** | **基础对齐分配器** | • 提供 8B/16B/32B/64B 对齐堆内存分配与释放<br>• 区分不可恢复默认分配（失败触发 `OUT_OF_MEMORY`）与可恢复分配（返回 `NULL` 供 `try_reserve` 转 `AllocError`） | `__jn_alloc(size, align)`<br>`__jn_try_alloc(size, align)`<br>`__jn_realloc(...)`<br>`__jn_free(ptr, size, align)` |
| **RT-02** | **字符串与字面量池** | • 管理 `ptr - 8` 处的 8B 头 `{ rc: u32, hash_cache: u32 }`（32/64 位统一 8B 对齐）<br>• 原子 `retain`（检出越界时撤回并触发 `REFCOUNT_OVERFLOW`）与 `release`<br>• `hash_cache` relaxed 原子幂等写回、SWAR/SIMD `is_ascii` 扫描、动态 `literal` 驻留池 | `__jn_str_alloc(len, is_ascii)`<br>`__jn_str_retain(ptr)`<br>`__jn_str_release(ptr)`<br>`__jn_str_hash(ptr, meta)`<br>`__jn_lit_intern(ptr, len)` |
| **RT-03** | **错误注册表与三级故障引擎** | • `__jn_error_registry` 只读表二分/哈希查找，分派 `AnyError.message()` / `format()` / `drop_payload_fn`<br>• `ErrorNode`（`parent` 链与字符串载荷）分配与链式释放<br>• 每执行载体定长 `[K][N]` `ErrorTrace` 轨迹槽<br>• 致命级（`abort`）/ 可恢复级（`panic = abort` vs `panic = contain` 隔离单元拆栈）/ 轻微级（诊断回调）分级处置 | `__jn_err_format(code, payload)`<br>`__jn_err_drop(code, payload)`<br>`__jn_trace_push(loc)`<br>`__jn_fault_raise(kind, msg, loc)` |
| **RT-04** | **类型描述符与虚表运行时** | • 静态 `__jn_type_desc_t`（64-bit `type_id`、`size`、`align`、`drop_fn`、`eq_fn`、`hash_fn`、`trace_fn`、`detach_fn`）<br>• 支撑泛型字典传递与 `dyn Trait` 首槽 `type_id` $O(1)$ 向下转型 | `__jn_dyn_downcast(vtable, target_type_id)` |

---

### 3.2 Layer 1：多存储域管理组件（`jenny_rt_domains`）

| 组件编号 | 组件名称 | 核心职责与状态机不变量 | 关键导出符号（示意） |
| :--- | :--- | :--- | :--- |
| **RT-05** | **旁路可扩容帧栈 (`local_arena`)** | • 服务 `new stack [n]T { fill: v }`：每执行载体独立旁路帧栈（64 位虚拟段按需提交 / 32 位按页追加）<br>• 函数入口/挂起点保存水位 mark，出口 $O(1)$ 回拨；超限报 `STACK_ALLOC_FAILED` | `__jn_stack_save()`<br>`__jn_stack_alloc(bytes, align)`<br>`__jn_stack_restore(mark)` |
| **RT-06** | **分块 `BumpArena` 与 Arena 校验表** | • 每载体一张 `ArenaTable`（表项 8B `{ gen: u32, readers: u32 }`，`gen` 饱和至 `u32.MAX-1` 永久退役）<br>• 管理分块链表、无品牌 `arena T` 代际校验、派生视图 `KR` 读者计数增减与三步销毁协议（`readers != 0` 报 `ARENA_BORROW_VIOLATION`） | `__jn_arena_create(init_cap)`<br>`__jn_arena_alloc(idx, gen, size, align)`<br>`__jn_arena_kr_acq(idx, gen)`<br>`__jn_arena_destroy(idx, gen)` |
| **RT-07** | **统一代际句柄表与 `rcheck` 借用表** | • 每执行域一张 `HandleTable`（表项 `{ ptr, gen: u32, type_id: u32, borrow: i32 }`），支持跨类型槽位复用与代际饱和退役<br>• 管理普通对象的 `rcheck` 运行期读借用计数侧表，拦截借用期写/销毁冲突（`RUNTIME_BORROW_VIOLATION`） | `__jn_handle_alloc(type_id, ptr)`<br>`__jn_handle_get(idx, gen, exp_type)`<br>`__jn_handle_free(idx, gen, exp_type)`<br>`__jn_rcheck_enter(addr)` / `exit` |
| **RT-08** | **托管堆 GC 引擎（双模式可裁剪）** | • **公共核**：`gc T` 头部管理、`strong_rc` 增减、`gc(weak)` 墓碑/侧表、隐式守卫 `KA`/`KB`<br>• **`tracing` 模式**：影子栈帧链、`composite_roots` 六类复合根表、非移动标记-两遍清扫（`DEAD` → `detach_edge` → `PENDING_FREE`）与 7 步域退出协议<br>• **`rc_only` 模式**：Debug 版域退出第 5 步扫描 `strong_rc > 0` 残余环报 `W_RT_GC_CYCLE`；Release 版**完全裁剪影子栈与追踪器** | `__jn_gc_alloc(desc)`<br>`__jn_gc_retain(ptr)` / `release(ptr)`<br>`__jn_gc_push_frame(frame)` *(仅 tracing)*<br>`__jn_gc_collect()` *(仅 tracing)*<br>`__jn_gc_domain_teardown()` |

---

### 3.3 Layer 2：并发、纤程、同步与无锁组件（`jenny_rt_fiber`）

| 组件编号 | 组件名称 | 核心职责与状态机不变量 | 关键导出符号（示意） |
| :--- | :--- | :--- | :--- |
| **RT-09** | **结构化纤程调度器与异步帧** | • 管理独立分配且**地址恒定（M-S1）**的无栈异步延续体帧与 `FiberControlBlock`<br>• 实现 `LocalExecutor`、`SyncContext`（独立堆域）、`WorkPool`（无锁工作窃取双端队列）<br>• 实现 `FiberScope` 首个错误胜出、层级取消广播与**拆除续点（Teardown Continuation，保证 A13 子先于父析构）** | `__jn_fiber_spawn_local(frame)`<br>`__jn_fiber_scope_join(scope)`<br>`__jn_fiber_check_alive()` |
| **RT-10** | **同步原语、死锁检测与双字原子** | • `shared(mutex/rwlock)` 控制块与故障拆栈**锁中毒（`Poisoned`）**状态机<br>• `AsyncMutex`、`Channel<T>`、`LocalChannel<T>`<br>• **生产等待图（Wait-For Graph）死锁环检测器**（检出“纤程*—线程*”环即报 `DEADLOCK_DETECTED`）<br>• `AtomicShared<T>` $2P$ 双字 CAS（`cmpxchg16b`/`CASP`/`CMPXCHG8B`）与差分计数合并慢路径 | `__jn_shared_lock_write(ctrl)`<br>`__jn_waitgraph_acquire(waiter, res)`<br>`__jn_atomic_shared_load(slot)`<br>`__jn_atomic_shared_cas(...)` |
| **RT-11** | **分层时间轮与分相并行引擎** | • 封装 OS 单调时钟 `Instant` 与分层时间轮（驱动 `sleep` 与 `with_timeout` 到期自动取消任务树）<br>• 实现 `std.fiber.parallel` 的 `ParRegion` 线程池分发器与带故障传播的相位屏障（`Faulted-Barrier`） | `__jn_time_mono_now()`<br>`__jn_timer_register(deadline, fiber)`<br>`__jn_par_barrier_wait(region)` |

---

### 3.4 Layer 3：宿主 OS 抽象、FFI 防火墙与自愈遥测（`jenny_rt_host`）

| 组件编号 | 组件名称 | 核心职责与状态机不变量 | 关键导出符号（示意） |
| :--- | :--- | :--- | :--- |
| **RT-12** | **FFI 防火墙、OS I/O 反应器与自愈遥测** | • `@extern("C")` 回调外层故障防火墙（拦截内部未捕获故障并转为 `FFI_BOUNDARY_FAULT` `abort`）<br>• 封装 Linux `io_uring`/`epoll`、macOS `kqueue`、Windows `IOCP` 异步 I/O 反应器<br>• 契约违例（`requires`/`ensures`/`invariant`）结构化 JSON/文本诊断输出器（支撑 `Heal@k` 自动修复） | `__jn_ffi_callback_guard(...)`<br>`__jn_io_reactor_submit(...)`<br>`__jn_contract_fail(expr, recipe, ...)` |

---

## 4. 按需编译与链接裁剪矩阵（Zero-Bloat Build Matrix）

编译器根据全程序模块依赖图、Effect 推导结果与 `Tapestry.toml` 构建配置，自动注入对应的 C 预处理器宏与静态库切片：

| 程序特征 / 构建配置 | 链接的运行期层 | 被物理裁剪（0 字节进入二进制）的组件 |
| :--- | :--- | :--- |
| **纯值 / `heap` / `String` 单线程 CLI 工具** | 仅 `L0 (jenny_rt_core)` | 全部 `L1`（Arena/Handle/GC）、`L2`（纤程/线程池/等待图）、`L3`（异步反应器） |
| **使用 `arena` / `handle` 的高性能单线程引擎** | `L0` + `RT-06` + `RT-07` | `RT-08`（GC 引擎）、`L2`（并发纤程） |
| **使用 `gc T` 且开启 `gc_policy = "rc_only"` (Release)** | `L0` + `RT-08 (RC 极简核)` | 影子栈推弹、复合根注册表、`trace_fn` 描述符字段、两遍清扫追踪收集器 |
| **使用 `std.fiber.parallel` 纯计算多核程序** | `L0` + `RT-11 (WorkPool + Barrier)` | `RT-08`（GC）、`RT-12`（网络/文件异步 I/O 反应器） |
| **全功能高并发网络服务** | `L0` + `L1` + `L2` + `L3` | 按实际使用的存储域链接 |

---

## 5. 独立运行期设计文档目录规划（`docs/design/specs/runtime/`）

为避免将复杂的底层 C 数据结构、状态转换图与无锁并发协议塞入语言规范卷，同时确保 `jrt`（阶段 1–3）与 `libjenny_rt`（阶段 4）具备严密的工程蓝图，建议新建独立目录 **[`docs/design/specs/runtime/`](../runtime/README.md)**，将其中最复杂、最关键的 **7 个核心运行期专题** 拆分为独立架构规范文档：

| 专题文档路径 | 覆盖组件 | 重点拆解与形式化设计内容 |
| :--- | :--- | :--- |
| `runtime/01_allocator_and_string_rt.md` | `RT-01`, `RT-02`, `RT-05` | • 对齐分配器接口与可恢复 OOM 通道<br>• `ptr - 8` 字符串 RC 头布局、引用计数溢出撤回协议、`StringBuf` 零拷贝冻结、动态 `literal` 驻留表<br>• 旁路可扩容帧栈 `local_arena` 虚拟内存管理 |
| `runtime/02_error_fault_and_telemetry_rt.md` | `RT-03`, `RT-04`, `RT-12(部分)` | • `__jn_error_registry` 二进制布局、`ErrorNode` 链式释放与定长 `ErrorTrace` 栈槽<br>• 三级故障引擎状态机：`panic = abort` vs `panic = contain` 隔离单元拆栈协议<br>• 契约断言失败的 `Heal@k` 结构化遥测格式 |
| `runtime/03_arena_and_handle_rt.md` | `RT-06`, `RT-07` | • `ArenaTable`（`{gen, readers}`）与 `HandleTable`（`{ptr, gen, type_id, borrow}`）无锁/域局部数组结构<br>• 代际号 `gen` 饱和退役状态机（防 ABA）<br>• `KR` 读者守卫与 `rcheck` 动态借用侧表的精确生命周期与冲突检出 |
| `runtime/04_gc_dual_mode_engine_rt.md` | `RT-08` | • `gc T` 对象头与 `KA`/`KB` 隐式守卫运行期表示<br>• `tracing` 模式：影子栈链表、六类复合根遍历、两遍清扫（`DEAD` → `detach_edge` → `PENDING_FREE`）与 7 步域退出协议<br>• `rc_only` 模式：Debug 残余环扫描器（`W_RT_GC_CYCLE`）与 Release 纯 RC 裁剪宏 |
| `runtime/05_fiber_scheduler_and_teardown_rt.md` | `RT-09`, `RT-11(时间轮)` | • 无栈异步延续体帧（地址恒定 M-S1）与 `FiberControlBlock` 内存布局<br>• `LocalExecutor`、`SyncContext`、`WorkPool`（Chase-Lev 工作窃取双端队列）调度循环<br>• `FiberScope` 取消树广播、分层时间轮 `with_timeout` 与**拆除续点（Teardown Continuation）**状态机 |
| `runtime/06_sync_waitgraph_and_lockfree_rt.md` | `RT-10`, `RT-11(Barrier)` | • `shared(mutex/rwlock)` 控制块与故障拆栈锁中毒（`Poisoned`）协议<br>• **生产等待图（Wait-For Graph）增量环检测算法**（纤程/线程双节点模型）<br>• `AtomicShared<T>` 16B/8B 双字 CAS 汇编封装与 Split-RC 差值合并慢路径<br>• `Faulted-Barrier` 分相数据并行屏障状态机 |
| `runtime/07_ffi_firewall_and_os_pal_rt.md` | `RT-12` | • `@extern("C")` 回调故障拦截防火墙与借用冻结窗口运行期断言（Debug）<br>• Linux `io_uring`/`epoll`、macOS `kqueue`、Windows `IOCP` 异步 I/O 反应器与纤程挂起/唤醒桥接<br>• Windows UTF-16 `WCStr` 转换辅助原语 |
