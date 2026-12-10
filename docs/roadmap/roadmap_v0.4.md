# Spinning Jenny `v0.4` 演进路线图 (`Jenny-Fiber & Concurrency`：多线程同步、结构化异步纤程与并发运行时/标准库闭环)

> **版本代号**：`v0.4.0` (`Jenny-Fiber & Concurrency`: Multi-Threading, Structured Async Fibers, `libjenny_rt v2` & Concurrent Standard Library)
> **版本状态**：**待启动（前置条件：`v0.3` 第一版官方标准库与同步 C99 后端优化独立复验准出）**
> **对齐规划与提案**：承接 [`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) 中后置至此版本的 **异步与并发域（原阶段 3 `M6`：`S3.1`–`S3.5`）**，汇合 [`next/02`](../design/specs/candidate/01_concurrency_and_fiber.md)、[`next/03`](../design/specs/reference/13_gc_and_managed_heap.md)（并发与域结束全闭环）、并发与并行提案批次（[`P-08`](../design/specs/proposal/lock_free_atomic_pointers_proposal.md) 无锁原子指针、[`P-09`](../design/specs/proposal/time_clock_and_fiber_timeout_proposal.md) 超时取消联动、[`P-10`](../design/specs/proposal/structured_data_parallelism_proposal.md) 分相数据并行、[`P-21 丙`](../design/archive/v0.2-landed-proposals/arena_cross_thread_transfer_and_global_table_proposal.md) Arena 跨线程移交）及运行期专卷 [`runtime/05`–`07`](../design/specs/runtime/README.md)。
> **核心定位**：在同步语言规范、C99 原生后端与第一版标准库均已成熟稳固的基石上，集中攻克 **OS 多线程共享安全（`Send`/`Sync`、`shared`、无锁原子）与免 `Pin` 结构化异步纤程（`async fn`、`Fiber`、`fiber.scope`）**——先在默认拒绝检查器与 `jrt` 确定性调度模拟器（`DeterministicSim`）中将 `next/02`、`next/03` 推至现行（达成 **全套 19 卷语言规范 100% 现行**），再落地 C99 无栈异步帧降级、`libjenny_rt v2` 多核工作窃取与异步 I/O 反应器运行时，以及并发与异步标准库。
> **上级总索引**：[`ROADMAP.md`](../../ROADMAP.md) · **上一版本**：[`roadmap_v0.3.md`](./roadmap_v0.3.md) · **下一版本**：[`roadmap_v1.0.md`](./roadmap_v1.0.md)

---

## 1. 为什么将多线程与异步工作整体安排在 `v0.4`？

1. **在稳固的同步原生底座上引入并发，彻底解耦两类正交复杂度**：
   * 多线程与异步协程同时涉及静态跨线程许可（`Send`/`Sync` 封闭表）、跨 `.await` 挂起点借用冻结、父子纤程结构化取消析构序（公理 `A13`）、托管堆异步帧根枚举以及硬件级原子内存序。
   * 将其置于 `v0.2`（同步 C99 后端）和 `v0.3`（第一版同步标准库）之后，意味着底层值语义、五类存储域的生命周期与基础容器早已通过原生消毒器与万步 Fuzz 验真，`v0.4` 能够全神贯注解决并发交错、取消拆除与多核调度问题。
2. **复用“先 `jrt` 确定性模拟，再 C99 原生 + TSan”的双重验证闭环**：
   * 在直接编写复杂的多线程 C11 原子与工作窃取队列之前，先在 `jrt` 单线程确定性模拟器（`DeterministicSim`）中枚举挂起交错序列与 `A13-R1`～`R13` 拆除期故障注入，把规范细节打磨至零漏洞并升格为现行；随后再落入 `libjenny_rt v2` 原生多线程并用 `ThreadSanitizer (TSan)` 检验硬件级内存序。
3. **直击 AI 编写并发与异步系统代码的最大痛点**：
   * 传统系统语言中，AI 在异步与多线程场景极易撞上 Rust 的 `Pin<&mut Self>` / 跨 `.await` 生命周期爆炸，或 Go 的静默数据竞争与协程泄漏。Jenny 通过地址恒定异步帧、结构化 `fiber.scope` 隐式取消树与三层死锁诊断提供高安全、低心智负担的解法，在 `v0.4` 完成端到端验证。

---

## 2. `v0.4` 双轨演进架构图 (`M0.4.1` $\rightarrow$ `M0.4.3`)

```mermaid
flowchart TB
    subgraph Track1["第一轨：并发/异步规范转正、C99 异步后端/libjenny_rt v2 与并发标准库轨"]
        direction LR
        C1["M0.4.1\n并发与异步规范 + jrt 闭环 (原 M6)\n【async/Fiber + shared + P-08/P-09/P-21丙\nFiberLocal/ThreadLocal -> next/02,03 升现行】"]
        C2["M0.4.2\nC99 并发后端与 libjenny_rt v2\n【地址恒定异步状态机 C99 降级\nruntime/05-07 工作窃取/等待图/异步反应器】"]
        C3["M0.4.3\n并发/异步标准库与多核数据并行\n【std.sync / std.fiber / Channel\n异步 fs/net 流 + P-10 std.fiber.parallel】"]
        C1 ==> C2 ==> C3
    end

    subgraph Track2["第二轨：确定性交错模拟、硬件 TSan 消毒门禁与并发跨语言实证轨"]
        direction LR
        T1["V0.4.1\nDeterministicSim 与拆除故障注入\n【多交错种子枚举 + 35 号并发语料\n+ A13-R1..R13 七步域退出故障全通】"]
        T2["V0.4.2\njrt vs C99 并发差分与 TSan 门禁\n【多线程真交错 TSan 零数据竞争\n+ 等待图死锁检出与双字 CAS 压力验证】"]
        T3["V0.4.3\n异步高并发实证与多核扩展性对标\n【Jenny vs Rust async / Go goroutine 对照\n+ 多核吞吐 / I/O 尾延迟基准实测】"]
        T1 ==> T2 ==> T3
    end

    C1 -.-> T1
    C2 -.-> T2
    C3 -.-> T3
```

---

## 3. `v0.4` 核心里程碑拆解

### 3.1 `M0.4.1`：多线程与异步规范闭环及 `jrt` 确定性模拟验证（承接 `S3.1`–`S3.5`）

先在静态检查器与 `jrt` 模拟器中走完完整的语义验证与规范升格：

* **异步状态机与冷 `Fiber` 生命周期（`S3.1`–`S3.2`）**：
  * 放开 `async fn` 与 `.await`（`E0701`、`E0222`），利用帧地址恒定公理支持跨挂起点的视图与借用绑定；
  * 实现冷 `Fiber` 树形资源、`FrameBorrows`（含 `gc` 见证锚定根 `{w}` 与 `arena` 守卫 `{b}`）、`async mut` 原地借用独占区间、父子取消展开逆序协议（先等子帧终止再 LIFO 析构父帧局部），并将异步续体帧接入 GC 根枚举四项审计。
* **结构化并发、同步原语与跨线程边界（`S3.3` + `P-08` / `P-09` / `P-21 丙`）**：
  * 实现 `fiber.scope` 结构化并发（首错胜出、自动取消兄弟纤程并等待析构）与三类投递入口静态分流（`spawn_local` / `SyncContext.spawn` / `WorkPool.spawn_parallel`，`E0704`）；
  * 落地 `shared(mutex/rwlock/atomic) T`、写锁故障拆栈中毒（`SyncError.Poisoned`）、编译期持锁跨 `.await` 拦截（`E0705`）与运行期等待图死锁检测；
  * 评审拍板并同批合入无锁原子指针 `AtomicHeap<T>` / `AtomicShared<T>`（`P-08`）、`fiber.with_timeout` / `with_deadline` 超时取消守恒联动（`P-09`），以及进程级全局 `ArenaTable` 归属域迁移与 `BumpArena` 跨线程 `Send` 所有权移交（`P-21 丙`）。
* **域局部槽与域结束七步全闭环（`S3.4`–`S3.5`）**：
  * 落地 `FiberLocal<T>` 与 `ThreadLocal<T>` / `@tls static` 槽状态机、同键重入静态与运行期拦截（`E0713`、`E0714`），跑通域结束第 1–7 步完整拆除续点协议；
  * **规范封顶里程碑**：通过独立复验，**将 `next/02`（并发与纤程）与 `next/03`（GC 与托管堆全集）正式升格为现行——至此，`core/00–05`、`surface/01–03`、`next/00–10` 全套 19 卷规范 100% 现行**。

### 3.2 `M0.4.2`：C99 并发/异步后端扩展与 `libjenny_rt v2`（`runtime/05`–`07`）

在 `v0.2` 已建成的 `libjenny_rt v1`（`L0/L1`）之上，拼合 `L2` 并发调度层与 `L3` 异步 I/O 反应器（继续保持按需裁剪宏，纯同步程序零额外负担）：

| 运行期专卷 | `libjenny_rt v2` 原生交付内容 |
| :--- | :--- |
| **C99 异步代码生成** | 将 `async fn` 与异步闭包编译为地址恒定的 C99 Continuation 状态机结构体，精确生成跨 `.await` 存活局部槽位、取消检查点、拆除续点及异步帧 GC 影子槽描述表 |
| **`runtime/05` 纤程调度器** | 单线程 `LocalExecutor`、带堆域 `SyncContext`、多核 Chase-Lev 工作窃取线程池 `WorkPool`、分层时间轮定时器（驱动 `sleep` 与 `with_timeout`）及七步域退出屏障 |
| **`runtime/06` 同步与无锁运行时** | 原生 OS 互斥/读写锁与异步 `AsyncMutex`、故障拆栈锁中毒状态机、生产环境增量等待图（Wait-For Graph）环检测、硬件双字 CAS（`cmpxchg16b` / `CASP`）`AtomicShared` Split-RC 运行时与 `Faulted-Barrier` |
| **`runtime/07` 异步 I/O 反应器** | 跨平台内核事件多路复用桥接（Linux `io_uring` / `epoll`、macOS `kqueue`、Windows `IOCP`），将套接字、管道与定时器挂起无缝对接至纤程唤醒机制 |

### 3.3 `M0.4.3`：并发/异步标准库（`std v2`）与结构化多核数据并行

按四阶闭环扩展 `library/std/` 的并发与异步能力：

* **并发同步与纤程编排（`std.sync`, `std.fiber`, `std.thread`）**：交付有界/无界跨线程 `Channel<T: Send>`、域内零锁 `LocalChannel<T>`、`CompletionFuture`、`lock_pair` / `lock_all` 确定性锁序辅助器、信号量与屏障；
* **异步流式网络与文件 I/O（`std.net`, `std.fs`, `std.io` 异步扩展）**：基于 `runtime/07` 反应器提供与同步 API 风格统一、天然支持 `fiber.with_timeout` 取消传播的异步 TCP/UDP 与流读写接口；
* **结构化多核分相数据并行（`P-10`：`std.fiber.parallel`）**：落地 `par.for_each`、`par.reduce`、`par.ping_pong` 双缓冲 $O(1)$ 头指针交换与不相交切片分块并行原语。

---

## 4. 第二轨：并发形式化验真、TSan 消毒门禁与异步跨语言实证

1. **确定性交错枚举 + 硬件级 TSan 双防线**：
   * 在 `jrt` `DeterministicSim` 下使用多组随机交错种子覆盖挂起唤醒、超时取消、锁争用与 `A13-R1`～`R13` 拆除期二次故障注入；
   * 在 C99 原生多核构建下全量运行 **ThreadSanitizer (TSan) + ASan / UBSan**，验证工作窃取队列、全局 `ArenaTable` 跨线程移交与 `AtomicShared` 双字原子操作 **0 数据竞争、0 内存违例、0 纤程/资源泄漏（目标值，待实测）**。
2. **异步与并发场景跨语言大模型反事实对照实验**：
   * 聚焦并发网关、超时扇出聚合、并发缓存与流水线任务取消等高难考题，开展同模型 **Jenny `Fiber` vs Rust `tokio` (`async`/`Pin`/`Send`) vs Go `goroutine`/`context`** 生成通过率、自愈轮数及死锁/泄漏缺陷拦截率实测（目标值：待实测）。
3. **多核并行与异步网络性能基准对标**：
   * 实测纤程创建/切换开销、百万级并发连接/任务调度吞吐与尾延迟，以及 `std.fiber.parallel` 多核加速比，对比 Rust `tokio`/`rayon` 与 Go 运行时并回填 `next/02` L2 指标（目标值：待实测）。

---

## 5. `v0.4` 准出门禁

1. **全套 19 卷语言规范 100% 现行**：`next/02`、`next/03` 完成升格，全语言诊断码与 35 号公理语料（含全部并发与拆除注入项）100% `run` 通过。
2. **双后端并发一致性与 TSan 全绿**：C99 并发运行时 `libjenny_rt v2` 在 Linux / Windows 多核环境下通过 TSan / ASan / UBSan 压力门禁，按需裁剪机制保持对纯同步程序零侵入。
3. **并发标准库与实证收官**：并发/异步 `library/std` 模块全部通过契约与模糊测试，产出异步跨语言实证与多核性能报告，经独立验收线复验通过后进入 **`v1.0` 封版与自举阶段**。
