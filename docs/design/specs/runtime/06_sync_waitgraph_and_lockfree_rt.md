# 运行期设计 · 06：同步原语、生产等待图死锁检测与双字无锁运行时

> **所属分卷**：`RT-Vol.6`（覆盖 `RT-10` 同步原语、死锁检测与双字无锁槽，`RT-11b` 分相数据并行屏障）
> **状态**：远期架构草案 v1（2026-10-30 起草；**归属 `v0.4` `libjenny_rt v2`，不纳入 `v0.2` `M0.2.3` 首版同步 C99 评审拍板范围**，待 [`C01`](../candidate/01_concurrency_and_fiber.md) 经 `jrt` `DeterministicSim` 推熟后再审）
> **关联语言规范**：[`C01`](./../candidate/01_concurrency_and_fiber.md) §4–§11、[`P-08`](../proposal/lock_free_atomic_pointers_proposal.md)、[`P-10`](../proposal/structured_data_parallelism_proposal.md)

---

## 1. `shared(mode) T` 控制块与写锁故障中毒（Poisoning）状态机

### 1.1 控制块物理结构

```c
typedef struct jn_shared_ctrl {
    _Atomic uint32_t strong_rc;      // 强引用计数（含 Split-RC 基准票）
    _Atomic uint32_t weak_rc;        // 弱引用计数（+1 本体保活票）
    const jn_type_desc_t* desc;      // 类型描述符（含 drop_fn）
    uint8_t  mode;                   // 0: readonly | 1: mutex | 2: rwlock | 3: atomic
    _Atomic uint8_t  poisoned;       // 1 表示持有写锁的任务在临界区内发生了故障拆栈！
    // 紧随其后为同步锁头（mutex / rwlock，readonly 模式下无锁头）与对齐的 T payload
} jn_shared_ctrl_t;
```

### 1.2 写锁故障拆栈自动中毒协议（对应 [`next/02`](../candidate/01_concurrency_and_fiber.md) §11）

1. 当任务调用 `s.lock()`（对 `shared(mutex)`）或 `s.write()`（对 `shared(rwlock)`）成功获得可写借用守卫时：
   * 若 `ctrl->poisoned == 1`，立即释放底层锁并返回 `err(SyncError.Poisoned)`；
   * 若正常获取，将写锁守卫压入当前任务的拆栈清理链（Cleanup Stack）；
2. 若在写锁守卫存活期间，正常离开作用域，则正常解锁；
3. **若在写锁守卫存活期间触发了可恢复级故障并启动拆栈（`panic = contain`）**：
   * 拆栈清理函数在释放底层互斥锁/读写锁之前，**原子设置 `ctrl->poisoned = 1`**，并唤醒正在等待该锁的其他纤程/线程（使其立即收到 `SyncError.Poisoned`，防止观察到半修改的破损不变量！）。

---

## 2. 生产等待图（Wait-For Graph）增量死锁检测器

对应 [`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) §8 的防死锁运行期保障：

### 2.1 双类节点有向等待图模型
等待图包含两类执行体节点（Actor Node：纤程 `FiberId` 或 OS 线程 `ThreadId`）与两类锁资源节点（Resource Node：`shared(mutex/rwlock)` 控制块地址或 `AsyncMutex` 地址）：
* **持有边（Held Edge）**：$\text{Resource } R \to \text{Actor } A$（表示 $A$ 当前持有 $R$ 的独占锁或读锁）；
* **等待边（Wait Edge）**：$\text{Actor } A_w \to \text{Resource } R$（表示 $A_w$ 正在阻塞等待获取 $R$）。

### 2.2 慢路径阻塞前的 $O(D)$ 增量环检测算法
* **快路径零开销**：当 `try_lock` 无竞争直接成功时，仅在锁头记录 `owner_actor = self`，**不访问全局等待图分片锁**；
* **慢路径（发生锁竞争即将挂起前）**：
  1. 在将当前执行体 $A_w$ 挂起前，登记等待边 $A_w \to R$；
  2. 从资源 $R$ 的当前持有者集合出发，沿有向路径 $A_{\text{owner}} \to R_{\text{next}} \to \dots$ 执行有界深度优先/指针追逐扫描（通常锁嵌套深度 $D \le 8$）；
  3. **一旦发现路径回到 $A_w$（形成等待环）**：立即撤回等待边 $A_w \to R$，不进入阻塞，直接对当前任务触发可恢复级故障 **`DEADLOCK_DETECTED`**（附带环路中各锁的获取位置信息）！

---

## 3. `AtomicShared<T>` 双字 CAS 与 Split-RC 差分计数慢路径（对应提案 P-08）

### 3.1 64 位与 32 位平台的双字原子原语映射

```c
#if UINTPTR_MAX == UINT64_MAX
// 64 位平台：16B 对齐双字槽（x86_64 cmpxchg16b / AArch64 CASP / LDXP+STXP）
typedef struct __attribute__((aligned(16))) jn_atomic_shared_slot {
    uintptr_t ctrl_ptr;      // 指向 jn_shared_ctrl_t（null 为 0）
    uint64_t  local_borrow;  // 槽内局部借出票数差值
} jn_atomic_shared_slot_t;
#else
// 32 位平台：8B 对齐双字槽（i686 CMPXCHG8B / ARMv7 LDREXD+STREXD / Wasm32 i64.atomic.rmw.cmpxchg）
typedef struct __attribute__((aligned(8))) jn_atomic_shared_slot {
    uintptr_t ctrl_ptr;
    uint32_t  local_borrow;
} jn_atomic_shared_slot_t;
#endif
```

### 3.2 核心协议实现要点
1. **`load` 无锁快路径**：通过双字原子 CAS 将 `{ p, b }` 原地递增为 `{ p, b + 1 }`；随后立即对 `p->strong_rc` 执行 `fetch_add(1)`，再尝试将槽位 `{ p, b' }` 递减回 `{ p, b' - 1 }`；
2. **`store` / `swap` / `compare_exchange` 差值结算慢路径**：
   * 当旧指针 `old_p` 被从槽位换出，且换出瞬间的 `old_b > 0`（说明仍有并发 `load` 线程尚未完成 `strong_rc` 补齐），换出方对 `old_p->strong_rc` 执行原子净结算：
     $$\text{fetch\_add}\big(\text{old\_p}\to\text{strong\_rc},\; \text{old\_b} - 1\big)$$
   * 正在途中的 `load` 线程后续发现槽内指针已不等于 `old_p` 时，改为直接对 `old_p->strong_rc` 执行 `fetch_sub(1)` 归还其预支票数，保证引用计数在任意并发交错下 **100% 守恒**。

---

## 4. `RT-11b`：带故障感知的数据并行相位屏障（`Faulted-Barrier`，对应提案 P-10）

服务 `std.fiber.parallel` 的 `par.region` 与 `par.ping_pong`：

```c
typedef struct jn_par_barrier {
    uint32_t         num_workers;     // 参与本并行区的 Worker 总数 P
    _Atomic uint32_t arrived_count;   // 当前相已到达屏障的 Worker 数
    _Atomic uint32_t phase_gen;       // 相位代际号（每跨过一相 +1）
    _Atomic uint8_t  faulted;         // 任一 Worker 发生故障或取消时置为 1
} jn_par_barrier_t;
```

* **正常到达（`__jn_par_barrier_wait`）**：
  * Worker 到达 `r.barrier()` 时，若检测到 `barrier->faulted == 1`，立即提前退出当前相，跳过后续相计算；
  * 否则递增 `arrived_count`；最后一个到达的 Worker（`arrived_count == num_workers`）重置 `arrived_count = 0`、递增 `phase_gen++` 并唤醒其余 $P - 1$ 个 Worker；
* **故障到达（`__jn_par_barrier_fault_notify`）**：
  * 若某个 Worker 在计算分块时发生越界/除零等故障，拆栈清理钩子立即将 `barrier->faulted` 置为 `1`，递增 `arrived_count` 并无条件推进 `phase_gen++` 唤醒所有已在屏障处等待的同伴 Worker，**彻底杜绝因单个 Worker 故障导致其余 $P - 1$ 个 Worker 在 Barrier 上永久死锁**！
