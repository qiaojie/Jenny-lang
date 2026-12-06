# 运行期设计 · 05：结构化纤程调度器、地址恒定异步帧与拆除续点运行时

> **所属分卷**：`RT-Vol.5`（覆盖 `RT-09` 结构化纤程调度器与异步帧、`RT-11` 分层时间轮）
> **状态**：远期架构草案 v1（2026-10-30 起草；**归属 `v0.4` `libjenny_rt v2`，不纳入 `v0.2` `M0.2.3` 首版同步 C99 评审拍板范围**，待 [`C01`](../candidate/01_concurrency_and_fiber.md) 经 `jrt` `DeterministicSim` 推熟后再审）
> **关联语言规范**：[`C01`](./../candidate/01_concurrency_and_fiber.md)、[`R06`](./../reference/06_memory_model_and_axioms.md) §8–§9（`A7` 地址恒定、`A13` 终止次序）、[`P-09`](../proposal/time_clock_and_fiber_timeout_proposal.md)

---

## 1. 地址恒定无栈异步帧（Stackless Async Frame，M-S1 落地）

### 1.1 物理布局与地址恒定不变量

根据 2026-10-30 M-S1 内存简化裁定，所有 `async fn` 状态机帧与 `FiberControlBlock` 在堆上独立分配且**自创建至销毁绝不搬移（Address-Constant）**，从而使 `async mut` 形参可直接采用原地借用指针，无需出入帧复制与写回：

```c
typedef enum jn_poll_status {
    JN_POLL_PENDING   = 0, // 在挂起点挂起，等待唤醒器（Waker）恢复
    JN_POLL_READY_OK  = 1, // 正常完成，返回值已写入 result 槽
    JN_POLL_READY_ERR = 2, // 抛出错误（含 CancelError），错误已写入 err 槽
    JN_POLL_FAULTED   = 3  // 发生可恢复级故障且已完成帧内 LIFO 拆除
} jn_poll_status_t;

typedef struct jn_async_frame {
    uint32_t state;                        // 状态机恢复点标号（0 = Cold 未启动，UINT32_MAX = 已完成/已销毁）
    uint32_t flags;                        // 取消位、拆除态标志
    jn_poll_status_t (*resume_fn)(struct jn_async_frame* self); // 状态机推进函数
    void             (*drop_frame_fn)(struct jn_async_frame* self); // 按当前 state 精确析构存活局部变量的拆除函数
    struct jn_async_frame* caller_frame;   // 同步/异步等待链父帧指针
    struct jn_fiber_ctrl*  owner_fiber;    // 所属纤程控制块
    // 紧随其后为编译器按函数生成的形参槽、跨 .await 局部变量槽与跨挂起点临时值槽
} jn_async_frame_t;
```

### 1.2 冷帧丢弃（Cold Frame Drop）与已启动帧拆除

* 若 `frame->state == 0`（从未步进或尚未跨越首个挂起点即被丢弃）：`drop_frame_fn(frame)` 按逆序析构所有已搬入帧内的 `own` 实参并释放帧内存；
* 若 `frame->state > 0`：每次挂起前，编译器将当前挂起点编号写入 `frame->state`；若在挂起期间因取消或故障需要拆除，`drop_frame_fn` 依据 `frame->state` 跳转至对应的活跃变量位掩码分支，逆序析构当前存活的跨挂起点变量。

---

## 2. 三类执行调度器架构（`LocalExecutor` / `SyncContext` / `WorkPool`）

| 调度器种类 | 线程模型与存储域权限 | 任务队列结构 | 适用入口 |
| :--- | :--- | :--- | :--- |
| **`LocalExecutor`** | 单线程协作式，共享当前线程的 `gc` / `handle` / `arena` 域 | 本地 FIFO 双端队列 `local_runq` | `fiber.spawn_local` |
| **`SyncContext`** | 绑定单个专属逻辑执行域（含独立 `gc`/`handle` 域），可挂靠线程池调度（同一时刻至多一个 OS 线程进入该上下文） | 带互斥/原子门的上下文专属运行队列 | `SyncContext.spawn` |
| **`WorkPool` (`WorkStealing`)** | $N$ 个常驻 OS Worker 线程，**静态禁止 `AllocGC` / `AllocHandle` / `AccessDomainLocal`** | 每 Worker 一个 Chase-Lev 无锁工作窃取双端队列 + 全局注入队列 | `FiberScope.spawn_parallel` / `WorkPool.spawn_parallel` |

---

## 3. 结构化并发 `FiberScope` 与拆除续点（Teardown Continuation）状态机

对应 [`core/00_memory_model.md`](../reference/06_memory_model_and_axioms.md) A13（子任务必须先于父帧终止）与 [`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) §3：

```c
typedef struct jn_fiber_scope {
    _Atomic uint32_t active_children;   // 活跃子纤程计数（含本体作用域未退出的一票）
    _Atomic uint8_t  cancel_requested;  // 0: 正常 | 1: 首个错误取消 | 2: 超时取消 | 3: 父作用域取消
    _Atomic uint8_t  has_winner_error;  // CAS 竞争首个胜出错误槽
    jn_error_t       winner_error;      // 首个胜出的子任务错误或 TaskError.Faulted
    uint64_t         deadline_ns;       // 层级化截止期（0 表示无截止期；嵌套取 min）
    jn_async_frame_t* parent_continuation; // 当 active_children 归零时恢复的父帧续点！
    // 作用域内子纤程控制块侵入式链表（供广播取消信号）
    jn_spinlock_t    children_lock;
    struct jn_fiber_ctrl* children_head;
} jn_fiber_scope_t;
```

### 3.1 首个错误胜出与结构化取消广播

1. 当任一子纤程返回 `err(e)` 或触发可恢复故障（转为 `TaskError.Faulted`）时：
   * 通过 `atomic_compare_exchange_strong(&scope->has_winner_error, 0, 1)` 抢占 `winner_error` 槽；
   * 抢占成功者写入 `scope->winner_error = e`，并将 `scope->cancel_requested` 置为 `1`，遍历 `children_head` 唤醒所有正在休眠、等待 Channel 或等待定时器的兄弟纤程；
   * 后续失败的子纤程错误作为次生错误写入诊断事件通道，不覆盖 `winner_error`。
2. **拆除续点屏障（Teardown Continuation Barrier）**：
   * 父纤程在离开 `fiber.scope` 块尾（无论是正常完成、自身报错、还是超时触发）时，将自身挂起在 `scope->parent_continuation` 上，并递减自己持有的那一票 `active_children`；
   * **只要 `active_children > 0`，父纤程的栈帧与异步帧绝不析构、绝不向调用方返回**！
   * 每一个子纤程在完成其全部栈帧的 LIFO `drop` 析构、彻底退出执行体后，执行 `if (atomic_fetch_sub(&scope->active_children, 1) == 1)`；
   * 最后一个退出的子纤程负责将 `scope->parent_continuation` 重新推入调度器就绪队列，唤醒父纤程完成后续清理并返回。这在物理上 **100% 保证了子纤程借用的父帧内存绝不会在子纤程死亡前被释放**。

---

## 4. `RT-11a`：分层时间轮（Hierarchical Timer Wheel）与 `with_timeout`

* 每个调度器实例内置一个 4 级 64 槽分层时间轮（精度 `1 ms`，最大跨度 `> 49 天`）及基于 `Instant.now()` 的最小堆超长定时器后备队列；
* `fiber.sleep(d)` 与 `fiber.with_timeout(d, ...)` 将定时器节点挂入时间轮；
* 当到期或被父作用域取消时，立即从时间轮摘除节点并唤醒目标纤程（若为 `with_timeout` 到期，则触发 `scope` 的取消广播并进入 §3.1 的拆除续点等待）。
