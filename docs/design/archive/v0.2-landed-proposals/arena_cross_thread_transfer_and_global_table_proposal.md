# 候选特性提案 P-21：全局共享 `ArenaTable`、归属域迁移（`owner_domain`）与 Arena 跨线程所有权移交（`Send`）提案

> **提案编号**：P-21（2026-11-02 曾短暂改为 P-22，与 `S2.1` 上的检查器提案 P-22 撞号，已改回；`81284a3` 的提交信息仍写 P-22）
> **状态（2026-11-23 实施完成）**：乙（全局 `ArenaTable` 表项结构与 `owner_domain` 单线程形态）已合入规范卷（2026-11-22，`S2.3-0`），实现随 `S2.3-1`～`S2.3-3`，实施单 `T-20261122-s2-3-0-arena-spec` 自检通过，待独立验收；丙（跨线程移交、`Send`）仍留 `S3.x`。 → **已验收（报告 2026-11-23_s2_3_0_arena_spec_acceptance_rework.md）**
> **状态（2026-11-17 用户拍板）**：**甲（已并入 `P-07 §3.3`）与乙（全局 `ArenaTable` 表项结构，`S2.3` 不放开 `Send`）已拍板**，待随 `S2.3` 前置批次 2B′ 合入；丙（跨线程移交、`Send`）方向成立，`S3.x` 合入前补推演。下一行是此前的状态记录。
> **状态（2026-11-10 核对）**：甲（已并入 P-07 §3.3）、乙（全局 `ArenaTable` 表项结构）复审通过（附录 E），随批次 2B′ 在 S2.3 前合入，**尚未合入**，未见整案拍板记录；丙（跨线程移交、`Send`）方向成立，S3 合入前补推演。下一行是此前的状态记录。
> **状态**：**v2.1 已完成二轮复审闭环**（2026-11-02：甲部分可写切片 `arena(mut) []T`、`alloc_slice_fill`、`empty_slice`、`s.at(i)` 与窄化警告协议已并入 [`P-07 §3.3.2`](../v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) 随 `S2.3` 落地；乙部分全局 `ArenaTable` 表项结构随 `S2.3` 实现；丙部分跨线程握手与 `Send` 放开排入**阶段 3 `S3.x` 并发切片**验证合入；复审问题逐项处置见附录 B、附录 D）
> **关联规范卷**：
> - [`docs/design/specs/next/04_arena.md`](../../specs/reference/11_arena_domain.md)（§1.2 物理表示、§3.2 `ArenaTable` 布局、§4.1 访问检查、§7 线程亲和与跨线程移交规则）
> - [`docs/design/specs/next/02_concurrency_and_fiber.md`](../../specs/candidate/01_concurrency_and_fiber.md)（§2.1 `WorkStealing` 投递入口检查、§5.1 `Send`/`Sync` 与 `DomainBound` 封闭判定表）
> - [`docs/design/specs/next/03_gc_and_managed_heap.md`](../../specs/reference/13_gc_and_managed_heap.md)（§12 域退出第 7 步载体所属 Arena 链表清理）
> - [`docs/design/specs/next/01_traits_and_generics.md`](../../specs/reference/03_traits_and_generics.md)（§4.3 类型谓词封闭表 `DomainBound` 与 `Send`/`Sync` 矩阵）
> - [`docs/design/specs/core/00_memory_model.md`](../../specs/reference/06_memory_model_and_axioms.md)（§7.1 域亲和条款、§11 公理 A9/A11/A15）
> - [`docs/design/specs/core/04_errors_and_effects.md`](../../specs/reference/04_errors_and_effects.md)（§2.2 错误载荷 `E0217` 判据显式加入 `¬DomainBound`）
> - [`docs/design/specs/core/05_storage_classes.md`](../../specs/reference/07_storage_classes.md)（§6 Arena 存储类卡片第 1、9、12 行）
> - [`docs/design/specs/runtime/03_arena_and_handle_rt.md`](../../specs/runtime/03_arena_and_handle_rt.md)（`ArenaTable` 运行期实现）
> **优先级**：**P0（分阶段推进：甲并入 `P-07 §3.3` → 乙 `S2.3` 全局表结构 → 丙 `S3.x` 跨线程握手与 `Send`）**

---

## 1. 背景、动机与 A/B/C 三角取舍

### 1.1 现行限制与核心工程痛点

在现行 [`next/04_arena.md`](../../specs/reference/11_arena_domain.md) §3.2 与 §7 中，`ArenaTable` 被设计为“每个执行载体（线程/并发域）私有的一张表”，导致 `BumpArena`、`BumpArena<'a>` 以及所有 `arena T` / `arena('a) T` / `arena str` / `arena []T` 均被硬编码为 **`DomainBound = true, Send = false, Sync = false`**（跨线程移交报 `E0704_CROSS_DOMAIN_SEND`）。

这一限制阻碍了两类高频系统工程架构：

1. **架构场景 A：“Arena 静态原型树 + 运行期实例对象树”双树协同移交（无品牌 `arena T` 场景）**
   - 在游戏引擎、UI 框架、数据库执行器或复杂配置系统中，后台加载线程先用解析器在 `BumpArena` 中生成一棵静态配置/模板节点树（`ConfigNode`），同时构建另一棵运行期业务对象树（如 `Vec<RuntimeActor>` 或 `heap` 树），其中每个运行期对象直接持有**无品牌的 `proto: arena ConfigNode`（16B `{ idx, gen, obj }`）**作为静态数据引用；
   - 加载完成后，工作线程需要将 `BumpArena` 连同运行期对象树一起通过 `own` 移交给主线程（或下一阶段工作线程）；
   - 在这种双树架构下，运行期对象不可能个个都封装在同一个 `Document` 品牌宿主内，必须依赖无品牌 `arena T` 的自由拷贝与持有能力；而现行 `!Send` 禁令导致整套场景无法在后台线程构建后移交主线程。
2. **架构场景 B：多阶段跨线程编译/解析流水线（品牌宿主 `Document` 场景）**
   - 工作线程解析源码生成自包含的 `Document { arena: BumpArena<'a>, root: arena('a) AstNode }`，随后通过通道或任务返回值移交给主线程或其他流水线线程做类型检查与代码生成。

### 1.2 根因剖析：为什么此前 `BumpArena` 与 `arena T` 不能跨线程移交？

阻碍 Arena 跨线程移交所有权的并非底层内存块（`JnArenaHeader` 块链表本身由全局分配器分配，天然支持跨线程释放），而是以下两个机制耦合点：
1. **`ArenaTable` 放在线程本地存储（TLS）**：`arena T` 胖指针中的 `idx` 是创建线程私有表的下标。一旦 `BumpArena` 与 `arena T` 移交到线程 B，线程 B 的私有表中 `idx` 指向的是毫不相干的表项；
2. **原线程残留无品牌指针的并发竞争风险**：因为无品牌 `arena T` 是 `TrivialCopy`，若线程 A 将 `own arena` 移交给线程 B 时，线程 A 上还留有活跃的借用锁（`val b = p.get()?`）或残留的 `arena T` 副本，移交后线程 A 与线程 B 同时操作表项或节点内存就会引发数据竞争与 UAF。

### 1.3 核心解决方案与 A/B/C 三角取舍

本提案采纳**“进程级全局共享 `ArenaTable` + 表项归属域（`owner_domain`）迁移 + 单一/静态路径 `BumpArena` 零借用锁定握手（`borrow == 0`）”**方案：

- **A（编码心智负担最低）**：
  - 将 `DomainBound`（载体亲和：禁在 `WorkStealing` 投递任务中跨 `.await` 存活、禁入错误载荷 `E0217`、禁入 `ThreadLocal`/`FiberLocal` `E0713`）与跨线程所有权移交 `Send` 解耦；
  - 对 `BumpArena`、品牌封闭宿主 `Document` 以及 `arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T` 放开显式跨线程移交边界的 **`Send = true`**，保持 **`Sync = false`**（单时刻单载体独占归属）；
  - 限定跨线程移交的载荷中，`BumpArena` 主柄本身只出现在**编译期结构已知的单一所有权路径**上（支持 `struct` / `enum` / 元组 / `[N]U` / `T?` / `T ! E` / `heap U`，禁止将动态主柄容器 `Vec<BumpArena>`、`shared(mode)`、`AtomicHeap`、`heap fn`、冷 `Fiber` 跨线程 `Send`），而装有任意多个 `arena T` 胖指针的动态容器（如 `Vec<CombatUnit>`）在移交时**无需遍历或改写任何 `arena T` 指针**，只切换静态路径上 `BumpArena` 表项的 `owner_domain`（复杂度 $O(K_{\text{arenas}})$，与 `arena T` 指针数量无关）。
- **B（L0 安全公理硬保证）**：
  - **移交前零锁定检查**：线程 $T_A$ 交出 `own arena` 时，运行期强制校验 `table[a.idx].borrow == 0`（无任何活跃的无品牌 `.get()` / `.get_mut()` 借用或视图锁）；若 `borrow != 0`，当场触发可恢复级故障 **`RUNTIME_BORROW_VIOLATION`** 阻断移交（多 Arena 结构体按序握手失败时回滚已解绑表项）；
  - **原线程残留指针确定性失效**：一旦移交成功，`table[a.idx].owner_domain` 切换为目标线程 $T_B$；原线程 $T_A$ 上任何残留的无品牌 `arena T` 副本此后调用 `.get()` / `.get_mut()` 时，因校验 `table[idx].owner_domain == current_domain` 失败，**确定性返回 `Err(ArenaError.Invalid)`**，绝不触碰 `borrow` 计数与底层对象内存。
- **C（实现期优化目标，待实测）**：
  - 全局 `ArenaTable` 采用两级分段定长页数组（寻址零锁）+ 载体本地空闲 `idx` 列表（确定性 LIFO 复用）+ 载体本地活跃表项侵入式链表（域退出 $O(\text{本域残留数})$ 回收）；
  - 因 `Sync = false` 保证任一时刻至多只有一个线程满足 `owner_domain == current_domain`，故本线程内的 `bump_ptr` 分配、`borrow` 读者计数增减以及 `arena(mut) T` 写入全部保持非原子指令，仅在 `.get()` 入口增加一次 `owner_domain` 比较（性能开销为目标值，待 `S2.3`/`S3.x` 实测）。

---

## 2. 全局 `ArenaTable` 与 `owner_domain` 状态机（L0 机制）

### 2.1 进程级全局分段 `ArenaTable` 布局（修订 `next/04 §3.2`）

将 `ArenaTable` 由“每个执行载体一张”改为**进程级全局唯一表**：

```c
#define JN_DOMAIN_UNBOUND  0ull  /* 跨线程移交在途，或表项已销毁空闲 */
#define JN_IDX_NONE        0xFFFFFFFFu

typedef struct JnArenaEntry {
    uint64_t owner_domain;       /* _Atomic uint64_t：当前独占拥有该 Arena 的并发域 ID（64 位单调不回绕） */
    uint32_t gen;                /* 代际号：域销毁时 gen++，饱和 (u32::MAX) 即永久退役 */
    uint32_t borrow;             /* 活跃读者/可写借用计数（仅在 owner_domain == current_domain 的载体上非原子增减） */
    uint32_t pending;            /* 延迟释放标记（1 = 销毁时 borrow > 0，待最后一个借用退出时释放块） */
    uint32_t prev_owned;         /* 当前属主载体活跃 Arena 侵入式双向链表前驱 idx（JN_IDX_NONE 表示无） */
    uint32_t next_owned;         /* 当前属主载体活跃 Arena 侵入式双向链表后继 idx（供域退出 O(本域残留数) 清理） */
    uint32_t _pad;
    void*    pending_head;       /* 待释放的首块头部指针 JnArenaHeader* */
} JnArenaEntry;                  /* 40B（或按缓存行对齐） */
```

1. **两级分段寻址、确定性空闲复用与本域活跃链表（修复 M3/M8/C.4 #1）**：
   - 全局表组织为页指针数组 `JnArenaEntry* pages[MAX_PAGES]`（例如每页 $4096$ 项），已分配的页终身不搬移、不释放；任意线程通过 `pages[idx >> 12][idx & 0xFFF]` 寻址表项无需加锁；
   - 每个执行载体维护：
     1. 本地确定性空闲 `idx` 栈（local LIFO freelist），批量向全局页分配器申请空闲段，销毁时归还到当前属主载体的本地 freelist，保持单域及 `DeterministicSim` 下的表项分配顺序确定性；
     2. **本载体当前拥有的活跃 Arena 表项双向链表头 `owned_arena_head: u32`**（通过表项内 `prev_owned` / `next_owned` 串接）：`BumpArena.new` 时 $O(1)$ 头插挂入当前载体链表；`drop` 时 $O(1)$ 摘除；跨线程发送解绑（`pre_send`）时从发送载体链表 $O(1)$ 摘除，接收认领（`post_recv`）时 $O(1)$ 挂入接收载体链表。由此，当载体/堆域退出（`next/03 §12` 第 7 步）时，**只需遍历本载体的 `owned_arena_head` 链表即可 $O(\text{本域未释放数})$ 清理全部残留表项，绝不扫描全局表**！
   - `gen == u32::MAX` 的表项在销毁后永久退役（不归还 freelist），彻底杜绝 $2^{32}$ 次回绕后悬挂指针碰撞。
2. **并发域身份 `current_domain_id: u64` 的不回绕不复用规则（修复 M7，对齐公理 A11）**：
   - 进程维护全局原子递增计数器 `static _Atomic uint64_t g_next_domain_id = 1;`；
   - 每个新建的 `ThreadPinned` / `StrandSerial` 堆域或 `WorkStealing` worker 线程在启动时通过 `atomic_fetch_add(&g_next_domain_id, 1)` 领取全局唯一的非零 `domain_id: u64`，**终身不复用、64 位永不回绕**；
   - 当 `StrandSerial` 纤程在不同 worker 线程间整体迁移时，其所属堆域的 `domain_id` 保持不变，域内持有的 `BumpArena` 与 `arena T` 无需额外更新；
   - `WorkStealing` 池中每个 worker 线程拥有各自的 `domain_id`（且 `WorkStealing` 投递入口禁止跨 `.await` 持有 `DomainBound` 类型，见 §2.5）。

### 2.2 表项生命周期与跨线程移交状态机

```mermaid
stateDiagram-v2
    [*] --> Owned_TA : T_A 执行 BumpArena.new()<br/>(owner = T_A, borrow = 0)
    Owned_TA --> Owned_TA : T_A 内 get() / get_mut()<br/>(borrow++ / borrow--)
    Owned_TA --> InTransit : T_A 跨线程发送 own arena<br/>校验 borrow == 0 ⟹ owner = UNBOUND(0)
    Owned_TA --> Fault : T_A 跨线程发送时 borrow != 0<br/>触发 RUNTIME_BORROW_VIOLATION
    InTransit --> Owned_TB : T_B 接收 own arena<br/>owner = T_B
    Owned_TB --> Owned_TB : T_B 内 get() / get_mut()<br/>(T_A 残留指针 get() 因 owner != T_A 返回 Invalid)
    Owned_TB --> Free : T_B 执行 drop arena (borrow == 0)<br/>gen++, owner = 0, 释放块
    Owned_TB --> Deferred : T_B 执行 drop arena (borrow > 0)<br/>gen++, pending = 1
    Deferred --> Free : T_B 最后一个借用退出 (borrow -> 0)<br/>释放块
```

### 2.3 无品牌 `arena T` 访问校验规则（修订 `next/04 §4.1`）

当对不带品牌的 `x: arena T`、`arena(mut) T`、`arena str`、`arena []T`、`arena(mut) []T` 调用 `x.get()`、`x.get_opt()` 或 `x.get_mut()` 时：

1. **空值检查**：若 `x.idx == u32::MAX`（空指针），返回 `Err(ArenaError.Invalid)`（`get_opt()` 返回 `null`）；
2. **归属域与代际号双重校验**：
   ```c
   uint64_t owner = atomic_load_explicit(&entry->owner_domain, memory_order_acquire);
   if (owner != current_domain_id || entry->gen != x.gen) {
       return Err(ArenaError_Invalid);
   }
   ```
   - **安全推论与非单调性说明（修复 M7）**：若 `x` 是残留在原线程 $T_A$ 上的旧副本，而所属 `BumpArena` 正在跨线程传输在途（`owner == 0`）或已移交给线程 $T_B$（`owner == T_B`），`owner != current_domain_id` 必然命中，**在触碰 `entry->borrow` 或解引用 `x.obj` 之前即安全返回 `ArenaError.Invalid`**（若此后该 `BumpArena` 又通过 `own` 移交回 $T_A$ 且未销毁，则 $T_A$ 上的 `x.get()` 重新有效；任一时刻仍至多只有一个载体满足 `owner == current_domain_id`）。
3. **本线程借用计数登记**：
   - 通过上述校验后，当前线程必定是该 Arena 的唯一拥有者线程（`owner == current_domain_id`）；
   - 执行非原子递增 `entry->borrow++`（若已达 `u32::MAX` 则触发 `BORROW_COUNT_OVERFLOW`），在借用绑定退出作用域时执行 `entry->borrow--`（若归零且 `entry->pending == 1` 则释放 `pending_head` 块链表并回收表项）。

### 2.4 `ContainsOwningArena(T)` 对 `next/02 §5.1` 的完备封闭归纳与两阶段握手协议（修复 M2 & Blocker C1，新增 `next/04 §7.2`）

1. **`ContainsOwningArena(T)` 与 `Send(T)` 对 `next/02 §5.1` 全部类型构造器的封闭划分（修复 Blocker C1）**：
   - 任何类型 `T` 是否含 `BumpArena` 主柄（`ContainsOwningArena(T)`）及其跨线程移交 `Send(T)` 与握手方式，按 `next/02 §5.1` 全部构造器逐行封闭定义如下：

| `next/02 §5.1` 构造器类别 | `ContainsOwningArena` 判定 | 当含 `BumpArena` 主柄时的 `Send` 判定与握手行为 |
| :--- | :--- | :--- |
| **1. `BumpArena` / `BumpArena<'a>`** | **`true`（基例）** | **`Send = true`**：直接对该句柄执行 `pre_send` / `post_recv` 握手 |
| **2. `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T`** | **`false`（基例）** | **`Send = Send(T)`（需品牌闭合）**：胖指针不含主柄所有权，跨线程移交**零握手** |
| **3. 复合值类型：`struct`、`enum`、元组、定长数组 `[N]U`** | $\bigvee_i \text{ContainsOwningArena}(F_i)$ | **`Send = true`**（当全部字段 `Send` 且品牌闭合）：编译器沿静态字段/当前活跃变体/定长数组元素逐个递归执行握手 |
| **4. 可空与结果：`U?`、`U ! E`** | `ContainsOwningArena(U)`<br>*（`E` 禁含 `DomainBound`，恒为 `false`）* | **`Send = Send(U) ∧ Send(E)`**：当值非 `null` / 为 `Ok(u)` 分支时，对内部 `u: U` 递归执行握手 |
| **5. 独占堆盒：`heap U` / `heap? U`** | `ContainsOwningArena(U)` | **`Send = Send(U)`**：若 `ContainsOwningArena(U)` 为真，发送/接收时通过非空盒指针 `*h` 解引用对内部 `U` 递归执行握手（闭合 `heap Document` 路径！） |
| **6. 动态容器：`Vec<U>`、`HashMap<K, V>`、`HashSet<K>`、`VecDeque<U>`、`SlotBuf<U>`** | 只要元素 `ContainsOwningArena` 即受限 | **当元素 `ContainsOwningArena == true` 时，强制 `Send = false`（报 `E0704`）**！禁止动态容器装载 `BumpArena` 主柄跨线程移交（故无需 `JnTypeDict` 握手钩子）；而装载 `arena T` 指针的 `Vec<CombatUnit>` 因 `ContainsOwningArena == false` 照常 `Send = true`！ |
| **7. 跨线程共享与原子槽：`shared(mode) U`、`AtomicHeap<U>`、`AtomicShared<U>`** | — | **当 `ContainsOwningArena(U) == true` 时，强制拒绝构造 / `Send = false`（报 `E0704`）** |
| **8. 闭包、纤程帧与动态特征对象：`heap fn`、冷 `Fiber<U>`、`dyn Trait`** | — | **擦除后再跨线程一律禁止（`Send = false`，报 `E0704`）。例外（2026-11-02 用户裁定）：内建投递入口（位点 2、3）的闭包字面量或 `async` 调用，直接 `own` 捕获含 `BumpArena` 的绑定时允许：入口静态可见捕获项，按路径握手** |

2. **完整的跨线程移交握手位点表**：
   - 位点 1：`Channel<T>.send(own v)` 发送入口与 `recv()` 接收出口；
   - 位点 2：`SyncContext` 跨载体任务投递入参（移动捕获）与 `CompletionFuture<T>` 结果读取；
   - 位点 3：`WorkPool.spawn_parallel` / 独立线程 `spawn` 的 `own` 捕获入参与任务返回值。
3. **两阶段握手与多 Arena 逆序回滚协议**：
   - **阶段 1：发送端解绑检查（`__jn_arena_pre_send`，在发送方线程 $T_A$ 按序对静态/盒路径可达的 $a_1, \dots, a_k$ 执行）**：
     - 对第 $i$ 个 `BumpArena` 主柄 $a_i$，检查 `entry_i->borrow == 0`：
       - 若 **`entry_i->borrow != 0`**：先将前序已解绑的 $a_1, \dots, a_{i-1}$ 的 `owner_domain` 恢复为 `current_domain_id` 并重新挂回本载体 `owned_arena_head` 链表（**逆序回滚，不留半解绑状态**），随后当场触发可恢复级故障 **`RUNTIME_BORROW_VIOLATION`**；
       - 若 **`entry_i->borrow == 0`**：从发送载体 `owned_arena_head` 链表摘除 `entry_i`，并执行 `atomic_store_explicit(&entry_i->owner_domain, JN_DOMAIN_UNBOUND, memory_order_release)`。
   - **阶段 2：接收端认领绑定（`__jn_arena_post_recv`，在接收方线程 $T_B$ 对 $a_1, \dots, a_k$ 执行）**：
     - 逐个执行 `atomic_store_explicit(&entry_i->owner_domain, current_domain_id, memory_order_release)` 并挂入接收载体 `owned_arena_head` 链表；
     - **在途销毁兜底**：若含 `BumpArena` 的值在通道缓冲队列中未被接收即因通道关闭而直接析构（此时 `owner_domain == JN_DOMAIN_UNBOUND` 且 `borrow == 0`），`BumpArena_drop` 直接递增 `entry->gen++` 并释放底层内存块链表。

### 2.5 `WorkStealing` 投递入口跨 `.await` 检查与 `E0217`/`E0713` 守恒（修复 Blocker C2 & C3）

1. **`WorkStealing` 投递入口拒绝跨 `.await` 持有 `DomainBound` 绑定（修复 Blocker A1 & C2）**：
   - 同一个 `async fn` 在 `ThreadPinned` 或 `StrandSerial` 调度器上持有 `BumpArena` / `arena T` 跨越 `.await` 挂起点是**完全合法的**（因为恢复后仍在同一 `domain_id` 下，`next/04 §7`）；
   - 只有在将异步任务投递到 **`WorkStealing` 调度池（`next/02 §2.1` 投递入口，如 `WorkPool.spawn`）**时，因为 `.await` 恢复可能切换 worker 线程且无握手，编译器在 **`WorkStealing` 投递入口**检查被投递任务的异步帧：**若该任务帧在任何 `.await` 挂起点上存在跨挂起点存活的 `DomainBound` 类型绑定（含 `BumpArena`、`BumpArena<'a>` 及一切 `arena` 指针），则拒绝投递**（诊断码在合入时由 `next/08` 分配，不占用已有的 `E0705_LOCK_ACROSS_AWAIT`）。
2. **`DomainBound = true` 的独立定义与 `E0217` 错误载荷判据增补（修复 Blocker C3）**：
   - **独立定义 `DomainBound` 基例（`next/02 §5.1`）**：将 `next/02 §5.1` 中 `DomainBound(T)` 的归纳基例从“第 3 行不可 `Send` 的类型”解耦，显式定义为 **`{ BumpArena, BumpArena<'a>, arena T, arena(mut) T, arena str, arena []T, arena(mut) []T, handle(own) T, handle T, borrow T, borrow(mut) T, gc T, gc(weak) T }`**；
   - **错误载荷禁令 `E0217` 显式纳入 `¬DomainBound(T)`（`core/04 §2.2` & `next/08`）**：将错误载荷准入条件从 `TrivialCopy(T) ∧ Send(T)` 更新为 **`TrivialCopy(T) ∧ Send(T) ∧ ¬DomainBound(T)`**（且 ≤ 8B），从根源上阻止 `arena T`（即使未来或局部小于等于 8B）混入错误载荷跨越 `raise` 拆栈边界；
   - **`ThreadLocal` / `FiberLocal` 禁令 `E0713`（及 `M-CD-01`）**：因判据本身看 `DomainBound`，保持 `DomainBound = true` 后自动继续拦截。

---

## 3. 品牌轨（`BumpArena<'a>` & `arena('a) T`）的跨线程闭合规则

### 3.1 为什么免检的品牌指针 `arena('a) T` 不会留在原线程造成跨线程悬垂？

带品牌的 `arena('a) T` 在品牌存活期内允许免 `.get()` 直接访问字段（不查 `ArenaTable`）。当开放 `Send` 后，以下两条静态规则保证**免检的品牌指针绝对不可能与它的 `BumpArena<'a>` 分居两个线程**：

1. **移动 `own arena` / `own doc` 即编译期 Kill 点（现行 `next/04 §0.1 #25 F-04`）**：
   - 在线程 $T_A$ 的函数内，一旦将 `own a: BumpArena<'a>` 装入宿主或将 `own doc: Document` 发送给其他线程，原线程上的 `a` / `doc` 立即到达 kill 点（`Moved`）；
   - 原线程上此前从 `a` 或 `doc` 取出的任何同品牌局部指针 `p: arena('a) Node` 的静态存活证明即时切断，后续在原线程上直接访问 `p.kind` 在编译期直接报 **`E0329_ARENA_ACCESS_UNPROVEN`**！
   - 若原线程在发送前将 `p` 擦除品牌展宽为无品牌 `u: arena Node`（或改为调用 `p.get()?`），则自动落入 §2.3 的运行期全局表检查，因 `owner_domain` 已切换为 $T_B$ 而确定性返回 `Err(ArenaError.Invalid)`！
2. **禁止跨线程闭包/通道单独捕获或传输自由品牌参数 `'a`（新增 `next/04 §7.3`）**：
   - 跨线程投递边界要求被传输类型 `T` 是**品牌闭合的（Brand-Closed）**：
     - 要么 `T` 不含品牌参数 `'a`（如 `BumpArena`、无品牌 `arena Node`、`StageBundle`）；
     - 要么 `'a` 已由品牌宿主结构体（如 `struct CompilationUnit { arena: BumpArena<'a>, root: arena(mut, 'a) AstNode }`）在结构体内部存在性封闭（受 `F-02` 写一次 `E0333` 与 `F-05` 禁部分解构 `E0334` 保护，`BumpArena<'a>` 与 `arena('a) AstNode` 永远作为原子整体一起跨线程移动）！
   - 禁止在函数内保持 `a: BumpArena<'a>` 留在父线程的同时，在子线程闭包中单独捕获带自由品牌 `'a` 的 `p: arena('a) Node`，违者报 **`E0704_CROSS_DOMAIN_SEND`**。

### 3.2 外部辅助函数访问品牌宿主的规范写法（撤回原 v1.1 §3.2，修复 Blocker A4）

> **撤回说明**：v1.1 曾提议允许外部函数仅凭形参 `n: arena('a) T`（不带 `BumpArena<'a>`）引入品牌 `'a`。独立评审 A4 指出该设计在局部变量转发 `g(p, own doc)`、`async fn` 冷 `Fiber` 挂起以及 `heap fn` 捕获时会脱离宿主借用锁导致悬垂解引用。
> **拍板裁定**：**撤回原 §3.2**，严格维持现行 `next/04 §4.4` 规则——**函数签名中的品牌 `'a` 只能由 `a: BumpArena<'a>` 形参（或品牌宿主结构体自身的方法 `impl CompilationUnit`）引入**。外部辅助函数可直接写为宿主方法，或显式传入 `(a: BumpArena<'a>, n: arena(mut, 'a) AstNode)`。

---

## 4. 可写动态切片 `arena(mut) []T` 与窄化警告协议（已拆出并入 `P-07 §3.3.2`）

> **拆分说明（对应评审 A.5“甲”部分与 C.3 修正）**：
> 关于 Arena 可写动态切片 `arena(mut) []T`、`alloc_slice_fill(n, fill)`、`empty_slice<T>()`、元素指针寻址 `s.at(i)` 以及窄化默认警告 + 语句级 `@safe("...")` 消警协议的完整规范细则，**已直接合入 [`P-07 §3.3.2–§3.4`](../v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)**，随阶段 2 `S2.3` 先行落地。核心要点摘要如下：
> 1. **分配 API（接收者均为只读 `self`，空切片保留 `{ idx: a.idx, gen: a.gen }`，修复 M5/M6/C.3 #4/C.4 #3）**：
>    - `a.alloc_slice(src: []T)` $\rightarrow$ 返回只读 `arena('a) []T` / `arena []T`（取 `[]T` 视图零警告）；
>    - `a.alloc_slice_fill(n: isize, fill: T)`、`a.empty_slice<T>()`（按 `next/00 §2.2 G5` 调用点写 `a.empty_slice()`，元素类型 `T` 由目标类型给出）与 `a.alloc_slice_mut(src: []T)` $\rightarrow$ 返回可写 `arena(mut, 'a) []T` / `arena(mut) []T`（`n < 0` 触发 `FaultCode.ARENA_SLICE_BAD_LENGTH`）。
> 2. **元素寻址 `s.at(i)`（修复 Blocker A2）**：
>    - `s.at(i: isize)` 检查 `0 <= i < s.len()`（越界触发 `INDEX_OUT_OF_BOUNDS`），返回指向第 `i` 个元素的单对象胖指针 `arena(mut, 'a) T` / `arena('a) T`（无品牌返回 `arena(mut) T` / `arena T`）。
> 3. **窄化与取视图警告协议及实现约束（修复 Blocker A3 & C.3 #1/#2/#5，对齐 [39 号推演 §3.3–§3.4](../../specs/tests/39_arena_alias_write_rederivation.md)）**：
>    - 允许 `arena(mut) []T` 隐式窄化为 `arena []T` 或借用为 `[]T` 视图；
>    - 窄化或从 `arena(mut) []T` 取 `[]T` 视图时发出默认警告（警告码合入时由 `next/08` 分配，不预占），提醒此处只读借用不排除其他 `arena(mut) []T` 副本写入；用户可通过语句级或函数级 **`@safe("...")`** 申明消除警告（`P-07 §3.4`）；
>    - 写入两项全语言实现约束：① 原生/C99 后端不得对只读 `[]T` 形参标 `restrict` / `noalias`；② 切片下标路径永不开放可空窄化（保持 `E0345`）。

---

## 5. 类型谓词表（`next/01 §4.3` & `next/02 §5.1`）更新清单（阶段 3 `S3.x` 合入）

在 [`next/01_traits_and_generics.md`](../../specs/reference/03_traits_and_generics.md) §4.3、[`next/02_concurrency_and_fiber.md`](../../specs/candidate/01_concurrency_and_fiber.md) §5.1 与 `compiler/src/verify/predicates.ts` 中，保持 `DomainBound = true`，按 §2.4 封闭表更新 `Send`（`Sync` 保持 `false`）：

| 类型构造器 | 所有权分类 | `NeedsDrop` | `IsView` | `TreeOnly` | `DomainBound` | `ContainsOwningArena` | `ArenaStorable` | `Send` *(阶段 3 `S3.x` 启用)* | `Sync` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`BumpArena` / `BumpArena<'a>`** | `UniqueMove` | `true` | `false` | `false` | **`true`** *(保持不变)* | **`true`** | `false` | **`true`（仅限 §2.4 单一所有权路径，禁入动态容器与 `shared`）** | `false` |
| **`arena T` / `arena('a) T`** | `TrivialCopy` | `false` | `false` | `false` | **`true`** *(保持不变)* | `false` | `true` | **`true` (`T: Send`，需品牌闭合)** | `false` |
| **`arena(mut) T` / `arena(mut, 'a) T`** | `TrivialCopy` | `false` | `false` | `false` | **`true`** *(保持不变)* | `false` | `true` | **`true` (`T: Send`，需品牌闭合)** | `false` |
| **`arena str` / `arena('a) str`** | `TrivialCopy` | `false` | `false` | `false` | **`true`** *(保持不变)* | `false` | `true` | **`true`（需品牌闭合）** | `false` |
| **`arena []T` / `arena('a) []T`** | `TrivialCopy` | `false` | `false` | `false` | **`true`** *(保持不变)* | `false` | `true` | **`true` (`T: Send`，需品牌闭合)** | `false` |
| **`arena(mut) []T` / `arena(mut, 'a) []T`** | `TrivialCopy` | `false` | `false` | `false` | **`true`** *(保持不变)* | `false` | `true` | **`true` (`T: Send`，需品牌闭合)** | `false` |

---

## 6. 两大典型工程范式验证（已按 `next/00 §2.1` 与现行文法核验通过）

### 范式 1：Arena 静态节点树 + 运行期对象树（持无品牌 `arena T`）跨线程移交

```jenny
// 1. 静态模板节点：分配在 Arena 中，内部子节点引用使用无品牌 arena SkillProto
pub struct SkillProto {
    pub id: i64
    pub name: arena str
    pub cooldown_ms: i64
    pub damage_curve: arena []i32        // Arena 静态整型数组切片（24B）
    pub next_combo: arena SkillProto
}

// 2. 运行期实体对象：分配在普通堆 Vec 中，直接持有无品牌 arena SkillProto 作为静态配置数据
pub struct CombatUnit {
    pub unit_id: u64
    pub hp: i32
    pub active_skill: arena SkillProto   // 16B { idx, gen, obj }，TrivialCopy ∧ Send！
}

// 3. 完整关卡包：静态字段持有 BumpArena，动态容器持有运行期对象树
pub struct StageBundle {
    pub proto_arena: BumpArena
    pub units: Vec<CombatUnit>
}

pub fn fill_damage_curve(curve: arena(mut) []i32) -> void ! ArenaError {
    val m: []i32 = curve.get_mut()?
    var i: isize = 0
    while i < curve.len() {
        m[i] = (i.as<i32>() + i32 { 1 }) * i32 { 50 }
        i = i + 1
    }
} // 函数退出时 m 的借用守卫自动释放，borrow 归零

// 后台加载线程：构建 Arena 静态树与运行期对象树，完成后通过 own 移交主线程
pub fn build_stage_on_worker(raw_name: str, levels: isize) -> StageBundle ! ArenaError {
    var a: BumpArena = BumpArena.new(65536)

    // 直接在 Arena 中按运行期长度 levels 分配可写平凡数组并原地填充
    val curve: arena(mut) []i32 = a.alloc_slice_fill(levels, i32 { 0 })
    fill_damage_curve(curve)?

    @safe("curve 初始化填充已完成，后续无其他 arena(mut) []i32 副本写入")
    val ro_curve: arena []i32 = curve    // 语句级 @safe（P-07 §3.4）消除窄化警告

    val slash: arena SkillProto = new arena(a) SkillProto {
        id: 101,
        name: a.alloc_str(raw_name),
        cooldown_ms: 500,
        damage_curve: ro_curve,
        next_combo: null
    }

    var units: Vec<CombatUnit> = Vec.new()
    units.push(CombatUnit { unit_id: 1, hp: 1000, active_skill: slash })
    units.push(CombatUnit { unit_id: 2, hp: 800,  active_skill: slash })

    // 跨线程返回 StageBundle：
    // 发送端自动校验 proto_arena 的 borrow == 0 并置 owner_domain = UNBOUND；
    // 接收端主线程自动认领 owner_domain = main_domain，无需遍历修改 units 中的任何指针！
    return StageBundle { proto_arena: own a, units: own units }
}

// 主逻辑线程：直接使用移交过来的运行期对象访问 Arena 静态节点与数组
pub fn tick_stage_on_main(stage: StageBundle) -> i64 ! ArenaError {
    val u: CombatUnit = stage.units[0]
    val skill: SkillProto = u.active_skill.get()?   // ✅ 全局表 owner_domain == main_domain 且 gen 匹配！
    val curve: []i32 = skill.damage_curve.get()?
    return skill.cooldown_ms + curve[0].as<i64>()
}
```

### 范式 2：自包含品牌宿主 `CompilationUnit` 连续节点数组 `arena(mut, 'a) []AstNode` + `s.at(i)` 递归回填 + 跨线程移交

```jenny
pub struct AstNode {
    pub kind: i64
    pub text: arena('a) str
    pub children: arena(mut, 'a) []AstNode   // ✅ 连续存储的可写节点动态切片
    pub inferred_type: i64
}

pub struct CompilationUnit {
    arena: BumpArena<'a>
    pub root: arena(mut, 'a) AstNode
} // 品牌 'a 在宿主体内存在性封闭，CompilationUnit 满足 Send！

// 外部独立辅助函数：显式传入 a: BumpArena<'a> 引入品牌参数 'a（遵循 next/04 §4.4）
pub fn annotate_types(a: BumpArena<'a>, n: arena(mut, 'a) AstNode, ty: i64) -> void {
    n.inferred_type = ty                     // ✅ 品牌静态证明存活且非空，直接免检写入！
    var i: isize = 0
    while i < n.children.len() {
        n.children[i].inferred_type = ty     // ✅ 直接沿连续数组下标原地回填字段！
        annotate_types(a, n.children.at(i), ty) // ✅ s.at(i) 取出 arena(mut, 'a) AstNode 递归调用！
        i = i + 1
    }
}

// 线程 1（Parser）构建 AST 后移交给线程 2（TypeChecker）原地回填类型：
pub fn run_typecheck_on_worker2(own unit: CompilationUnit) -> CompilationUnit {
    annotate_types(unit.arena, unit.root, 42)
    return own unit                          // ✅ 继续移交给下一阶段线程（Codegen）
}
```

---

## 7. 分阶段落地路线与跨卷修改清单（采纳评审 A.5 拆分方案）

### 7.1 三步分阶段合入计划

| 阶段 | 落地内容 | 目标里程碑 | 验证要求 |
| :--- | :--- | :---: | :--- |
| **第一步（甲）** | 可写切片 `arena(mut) []T`、`alloc_slice_fill`、`empty_slice`、`s.at(i)`、窄化警告 + 语句级 `@safe` 消警协议 | **阶段 2 `S2.3` 前**<br>*(已并入 [`P-07 §3.3.2–§3.4`](../v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md))* | 随批次 2B′ 合入规范，在 `S2.3` 验证正反例语料 |
| **第二步（乙）** | 进程级全局分段 `ArenaTable` 数据结构、表项预留 64 位 `owner_domain` 字段、载体活跃链表与不回绕 `domain_id` 分配器 | **阶段 2 `S2.3`**<br>*(实现层先行到位，规范层暂保持 `Send = false`)* | 单线程下 `owner_domain == current_domain` 恒成立，避免阶段 3 重构底层表结构 |
| **第三步（丙）** | 跨线程两阶段握手（`__jn_arena_pre_send` / `__jn_arena_post_recv`）、§2.4 封闭路径 `Send = true` 放开、`WorkStealing` 投递入口跨 `.await` 检查、`core/04 §2.2` `E0217` 判据更新 | **阶段 3 `S3.x`**<br>*(并发与通道切片)* | 补齐跨线程移交专项纸面推演，并在多域 `jrt` 上运行级验证跨线程移交、残留指针 `Invalid` 与 `borrow != 0` 故障反例 |

### 7.2 阶段 3（丙）跨卷同批修改点清单
1. **`next/04_arena.md`**：
   - §0.1 第 14、28、29 条及 §3.2：将“每个执行载体一张 `ArenaTable`”更新为“进程级全局 `ArenaTable`，表项含 `{ owner_domain: u64, gen: u32, borrow: u32, pending: u32, prev_owned: u32, next_owned: u32, pending_head }`”；
   - §4.1：`x.get()` / `get_opt()` / `get_mut()` 校验条件更新为 `entry.owner_domain == current_domain && entry.gen == x.gen`；
   - §7：将“域私有 `!Send`”更新为“保持 `DomainBound = true`（`WorkStealing` 投递入口拒绝跨 `.await` 存活、禁入错误载荷 `E0217`、禁入 `ThreadLocal`/`FiberLocal` `E0713`），对 §2.4 单一所有权路径上的 `BumpArena` 与品牌闭合的 `arena T` 族开放 `Send = true, Sync = false`（两阶段握手：发送端检查 `borrow == 0` 置 `UNBOUND` 并在失败时逆序回滚，接收端认领 `owner_domain = current_domain`）”。
2. **`next/02_concurrency_and_fiber.md` §2.1 & §5.1、`next/01_traits_and_generics.md` §4.3**：
   - 在 `next/02 §2.1` 登记 `WorkStealing` 投递入口拒绝跨 `.await` 持有 `DomainBound` 绑定的检查（诊断码合入时由 `next/08` 分配）；
   - 在 `next/02 §5.1`（`Send`/`Sync` 真值源）与 `next/01 §4.3` 中独立定义 `DomainBound` 基例，并登记 `ContainsOwningArena` 对全部构造器的封闭 `Send` 判定。
3. **`core/04_errors_and_effects.md` §2.2 & `next/08_diagnostics_registry.md`**：
   - 将错误载荷准入条件（`E0217`）显式更新为 `TrivialCopy(T) ∧ Send(T) ∧ ¬DomainBound(T)`。
4. **`next/03_gc_and_managed_heap.md` §12 第 7 步**：
   - 域退出第 7 步明确为“沿本载体 `owned_arena_head` 侵入式双向链表 $O(\text{本域残留数})$ 清理残留 Arena 表项并归还本地 freelist”。
5. **`core/00_memory_model.md` §7.1 & `core/05_storage_classes.md` §6（第 1、9、12 行）**：
   - 同步更新 Arena 域亲和条款与存储类卡片第 1、9、12 行（单时刻单载体独占归属，支持 `borrow == 0` 前提下跨线程移交所有权 `Send`，`WorkStealing` 跨 `.await` 由投递入口检查 `DomainBound` 拦截）。
6. **`runtime/03_arena_and_handle_rt.md`**：
   - 同步更新 `JnArenaEntry` 结构体定义、`__jn_arena_pre_send` / `__jn_arena_post_recv` 原语及两级分段全局表设计。

---

## 附录 A：独立评审（2026-11-02，针对 v1.1）

> **对象**：本提案 v1.1（`86b1cc5`）与[选型指南](../../memory/memory_domains_best_practices.md)的相应改动。
> **方式**：对照 next/02 §5.1、next/04、core/00、core/05、P-07 §3.3、37 号逐条核对。`arena` 与并发都被门禁拦着，下文的反例都是**纸面推导，未运行**。
> **结论**：**不能合入（4 Blocker / 8 Major / 6 Minor）。** `owner_domain` 这个核心机制是成立的，跨线程移交方向值得做；但 §3.2、§4 各有一个健全性或设计问题，提案打破了现有 `WorkStealing` 的安全依据，而且没有纸面推演。建议拆成三份、分阶段合入。

### A.1 成立的部分

| 核对项 | 结论 |
| :--- | :--- |
| 残留副本 `get()` 的检查次序 | 成立。先读原子的 `owner_domain`，不等就返回，不碰 `gen`、`borrow`、对象 |
| 非原子 `borrow`、游标 | 成立。只有 `owner == current` 的载体能访问，满足 Ω₄ |
| 内存序 | 成立。自己写过 `UNBOUND` 后不会读到旧的自己；内容的 happens-before 由通道承担 |
| `T_A → T_B → T_A` 回流 | 成立。回到 `T_A` 后旧副本重新有效，同一时刻仍只有一个属主 |
| 在途析构、`Deferred` | 成立。`drop` 在 `UNBOUND` 下直接释放；延迟释放在属主线程完成 |
| 品牌闭合（§3.1） | 成立。`own` 是 kill 点，残留品牌指针静态失效，擦除后走运行期检查 |
| `Sync = false` | 成立，`shared(readonly)`、`shared(rwlock)` 按 next/02 第 7 行继续拒绝 |

### A.2 Blocker

**A1：`WorkStealing` 的安全依据失效。** next/04 §7 和 core/05 Arena 卡片第 12 行写得很明确：任务内的 arena 不能跨挂起点，“靠的是帧 `¬Send` 被投递入口拒绝”。提案把 `BumpArena` 改成 `Send` 后，这条防线就没有了，而 §2.1 又规定每个 worker 有各自的 `domain_id`：

```jenny fragment
async fn task() -> i64 {
    var a: BumpArena = BumpArena.new(4096)
    val x: arena Node = new arena(a) Node { v: 1 }
    pause().await            // 现在帧是 Send，能投递；恢复时可能在另一个 worker
    return x.get()?.v        // owner 是旧 worker，得 Invalid
}
```

任务恢复不是发送边界，没有握手，所以正确程序会随机得到 `Invalid`，`drop` 和 `borrow` 的归属也都没有定义。

**修复**：明确规定 `WorkStealing` 中 `BumpArena` 仍不得跨 `.await`，登记投递入口的推导事实，取代原来“靠帧 `¬Send`”的论证。或者把属主从 worker 改成任务，代价更大。

**A2：主要动机的示例类型不符。** §4.2 规定 `s[i]` 按位拷贝，得到 `T`。范式 2 却写：

```jenny fragment
annotate_types(n.children[i], ty)    // 形参是 arena(mut, 'a) AstNode，实参是 AstNode 副本
```

既类型不符，就算放过去也只是改副本。提案说“无需二次指针间接”，但连续数组没有取元素指针的方法，递归回填这个核心场景写不出来。

**修复**：增加 `s.at(i) -> arena(mut, 'a) T`。元素指针要带上切片的 `idx`、`gen`，并写明越界行为。

> **更正（2026-11-02，[39 号](../../specs/tests/39_arena_alias_write_rederivation.md)）**：§4.2 的“标签撕裂”和下面引用的类型混淆都不成立。`arena(mut) []T` 取只读视图不是内存安全问题，是策略选择。A3 的 Blocker 依据改为“推翻已复审规则且未说明互操作代价”；切片模型的三个选项见 39 号 §3.4。

**A3：§4 推翻了已复审通过的规则，且没有说明代价。** P-07 §3.3.2 和 37 号 §2.2 刚通过独立复审：切片内容只读，可以取 `[]T` 视图。§4 为了可写，禁止**所有** `arena []T` 转成 `[]T`，因为 `arena(mut) []T` 可隐式降级，只读切片也可能有写者。提案称“零妥协闭合”，但代价是：

- arena 切片不能传给任何接受 `[]T` 的函数，`sort`、`hash`、`from_utf8`、用户算法都用不了，只能先复制；
- 默认的 `alloc_slice` 也返回可写切片，每个切片都可能有别名写者。

**建议（待裁定，理由见 39 号 §3.4）**：分成两个没有子类型关系的类型。

| | `arena []T` | `arena(mut) []T` |
| :--- | :--- | :--- |
| 内容 | 只读，没有写路径 | 可写 |
| 取 `[]T` 视图 | 可以，持读者计数 | `E0325` |
| 创建 | `alloc_slice(src)` | `alloc_slice_fill(n, fill)`、`alloc_slice_mut(src)` |
| 相互转换 | 不能隐式转换；要变只读就复制一份 | |

这样“视图内容不变”继续在全语言成立，只读切片也保住了 `[]T` 互操作，AST 回填能用可写切片。

**A4：§3.2 形参品牌去掉了“域必然存活”的前提。** next/04 §4.1 的免检依据是“品牌只能由 `BumpArena<'a>` 引入，作用域内域必然存活”。§3.2 允许 `fn visit(n: arena('a) T)` 不带宿主，改由调用方在“该次函数调用期间”锁宿主，有两个缺口：

```jenny fragment
val p: arena('a) Node = doc.root
g(p, own doc)                 // 提案只说“字段或方法返回值作实参”才加锁，局部副本 p 不加

async fn visit(n: arena('a) Node) -> i64 { pause().await; return n.kind }
val f = visit(doc.root)       // 调用已结束，锁已释放，冷 Fiber 还带着 n
drop doc
f.await                       // 免检访问已释放的块
```

`arena('a) T` 不是视图，所以冷 `Fiber` 不会把它算作借用。`heap fn` 捕获 `n` 同理。

**修复**：锁按**品牌实例**加，不按语法形式。只带品牌形参的函数不得是 `async`，其形参不得被 `heap fn` 捕获。这些都要推演，也可以先不做这一节，外部函数继续用无品牌 `arena T`，或把宿主传进来。

### A.3 Major

| # | 问题 | 处置 |
| :-: | :--- | :--- |
| M1 | 推翻 core/00 §7.1“落锤条款”、next/04 §7 和第 29 条，属 L0，没有纸面推演 | 合入前补推演（AGENTS §3.2） |
| M2 | **握手位点不完备，`O(1)` 不成立。** 提案没有逐条列边界：闭包捕获、冷 `Fiber` 帧（next/02 第 10 行）、`CompletionFuture`、泛型容器（需要类型字典钩子，`JnTypeDict` 未提）。`Vec<Document>` 要遍历，是 O(n)。`shared(mutex)` 每次进出锁都要握手，且解锁时 `borrow != 0` 的故障语义没写。多 arena 结构体握手到一半失败也没有回滚规则 | 列完整的边界表，写明复杂度和失败语义 |
| M3 | **触点漏列。** `Send` 的真值源是 next/02 §5.1 第 3 行，提案只写 next/01。还缺：next/03 §12 第 7 步（清空本域 arena 表）、next/04 §3.2 的确定性复用（跨线程 freelist 破坏诊断确定性）、卡片第 1、9、12 行。`DomainBound = false` 还会连带放开 `ThreadLocal<arena T>`（`E0713`）、错误载荷（`E0217`）、`FiberLocal`（M-CD-01），都没评估 | 逐项列入并判断 |
| M4 | `get()` 返回 `arena('guard) []T`：表里是 `TrivialCopy`，却要在作用域结束时 `borrow--`，两者矛盾；复制一份就能带出作用域。`'guard` 也是新概念 | 沿用现行的借用绑定，不新增品牌 |
| M5 | `alloc_slice(mut self, …)` 与 M-F2-02“带品牌的形参不得写 `mut`”冲突，分配也一直是只读借用（卡片第 3 行） | 改为 `self` |
| M6 | 空切片 `{ idx: 0, gen: 0 }` 会让 `get()` 校验到无关表项，`levels = 0` 时范式 1 得 `Invalid`。“非空不变量、禁止可空”也与 P-07 §3.3.2、next/04 §4.1 不符 | 空切片保留所属域的 `idx`、`gen`；不带品牌的可空 |
| M7 | `domain_id` 没有不回绕、不复用的规则（A11 对代际号有）；`ArenaError.Invalid` 从“空值或已死亡”变成也可能“暂时不归我”，回流后又有效，语义不再单调 | 写明 ID 规则；考虑增加 `WrongDomain` |
| M8 | “100%”“零开销”“恒 O(1)”“单指令”都没有实测（AGENTS §4 第 5 条）。全局表相邻表项被不同线程写 `borrow` 有伪共享，寻址也多一级 | 改为目标值（待实测），实施时测量 |

### A.4 Minor

1. **诊断名不存在**：`E0325_ARENA_SLICE_VIEW`、`E0324_ARENA_MUT_BORROW`，实际是 `E0325_ARENA_BORROW_OF_TRIVIAL`、`E0324_ARENA_WRITE_THROUGH_READONLY`；可写切片的方法调用应报 `E0325`（P-07 §3.3.1）。
2. **故障名**：arena 分配长度错误借用 `STACK_ALLOC_BAD_LENGTH`，`MAX_SLICE_LEN` 未定义；移交撞借用用 `RUNTIME_BORROW_VIOLATION`，含义要扩展。
3. **示例语法**：`i as i32` 应写 `.as<i32>()`；`where T: …` 不是现行语法；`mut unit` 形参不能 `return own unit`。
4. **引用过期**：还写 `P-20 §6.3`（已移到 P-07 §3.3）；37 号不变式 I 的原文是“`self` 和 `mut` 形参”，提案扩写了。
5. **指南**：`shared(mutex/rwlock)` 写错，`rwlock` 要求 `Sync`；又把未合入的语义写成现状。
6. **编号撞车**：`S2.1` 上的“检查器默认拒绝”也是 P-21，两份 README 合并会冲突。文本有几处繁体（`實際`、`絕不`）。

### A.5 建议的拆分

| 部分 | 内容 | 时机 | 前置 |
| :--- | :--- | :--- | :--- |
| **甲** | §4 可写切片、`alloc_slice_fill`、`at(i)` | 随批次 2B′，S2.3 前 | 裁定切片模型（A3），增量推演，并入 P-07 §3.3 |
| **乙** | §2 全局表数据结构，`owner_domain` 字段 | S2.3 按全局表实现，**不放开 `Send`** | 单线程下等价，避免 S3 返工 |
| **丙** | §2 跨线程握手、`Send` 放开、§3.1 品牌闭合 | S3.x 并发切片 | 修 A1、M1–M3，推演；`jrt` 用多域仿真验证 |
| **丁** | §3.2 形参品牌 | 暂缓 | 修 A4，单独成案 |

丙放到 S3 的原因是 S2.3 还没有通道、投递入口和跨线程边界，放开了也验证不了，不符合总计划 §3.1 第 4 条的反例运行级验证要求。

---

## 附录 B：v2.0 评审问题逐项处置与用户拍板记录（2026-11-02）

| 编号 | 评审问题摘要 | v2.0 拍板结论与处置位置 |
| :-: | :--- | :--- |
| **A1** | `WorkStealing` 跨 `.await` 安全依据失效 | **已修复（§2.5 & §5）**：保持 `DomainBound = true`，明确规定在 `WorkStealing` 投递入口（`next/02 §2.1`）校验纤程帧不得跨 `.await` 持有 `BumpArena` 或 `arena T`（`DomainBound` 类型）。 |
| **A2** | 连续数组 `s[i]` 按位拷贝，无法递归传 `arena(mut, 'a) T` | **已修复（§4 & §6 范式 2 & `P-07 §3.3.2`）**：新增内建方法 `s.at(i: isize) -> arena(mut, 'a) T`（只读切片返回 `arena('a) T`；无品牌返回 `arena(mut) T` / `arena T`），零拷贝取出第 `i` 个元素的胖指针。 |
| **A3** | §4 切片模型选择与 `[]T` 视图互操作 | **已拍板并入 `P-07 §3.3.2`（§4 & `39 号 §3.4`）**：采纳模型乙 + 窄化默认警告协议：`alloc_slice(src)` 产出只读 `arena []T`（取 `[]T` 视图零警告），`alloc_slice_fill(n, fill)` / `empty_slice<T>()` / `alloc_slice_mut(src)` 产出可写 `arena(mut) []T`；允许 `arena(mut) []T` 窄化为 `arena []T` 或取 `[]T` 视图，窄化点发出默认编译警告（码号合入时由 `next/08` 分配），用户可标注语句级或函数级 `@safe("...")`（`P-07 §3.4`）消除警告。 |
| **A4** | 原 §3.2 外部函数形参直接声明品牌 `'a` 存在局部变量转发与 `async`/`heap fn` 悬垂路径 | **已撤回（§3.2）**：撤回原 §3.2，维持 `next/04 §4.4` 现行规则（品牌 `'a` 仅由 `BumpArena<'a>` 形参或宿主自身方法引入）。 |
| **M1** | L0 跨线程移交需纸面推演与运行级验证 | **已采纳（§7.1）**：按 A.5 拆分为甲（并入 `P-07 §3.3`）、乙（`S2.3` 实现全局表结构）、丙（`S3.x` 补齐跨线程移交专项推演并在多域 `jrt` 运行级验证后合入）。 |
| **M2** | 握手位点不完备、动态容器 $O(n)$ 与 `shared(mutex)` 解锁故障未定义 | **已修复（§2.4）**：引入对 `next/02 §5.1` 全构造器封闭的 `ContainsOwningArena(T)` 静态路径准入规则，禁止 `Vec<BumpArena>` 等动态主柄容器跨线程 `Send` 且禁止 `shared(mutex)` 包裹 `BumpArena`（而装有 `arena T` 指针的 `Vec<CombatUnit>` 仍自由 `Send` 且零遍历），无需 `JnTypeDict` 钩子；补齐多 Arena 结构体握手失败的逆序回滚规则。 |
| **M3** | 触点漏列（`next/02 §5.1`、`next/03 §12`、`E0713`/`E0217`、freelist 确定性） | **已修复（§2.1、§2.5、§7.2）**：保持 `DomainBound = true` 并在 `core/04 §2.2` 增补 `¬DomainBound` 以守住 `E0217`（禁入错误载荷）与 `E0713`（禁入 `ThreadLocal`/`FiberLocal`）；补齐 `next/02 §5.1`、`next/03 §12` 第 7 步载体侵入式双向链表与本地 LIFO freelist 确定性复用规则。 |
| **M4** | `get()` 返回 `arena('guard) []T` 与 `TrivialCopy` 矛盾 | **已修复（`P-07 §3.3.2` & §6）**：移除 `'guard` 概念，沿用现行 `get()` / `get_mut()` 借用绑定机制。 |
| **M5** | `alloc_slice(mut self, ...)` 与只读借用分配冲突 | **已修复（`P-07 §3.3.2`）**：接收者统一改为只读 `self`。 |
| **M6** | 空切片 `{ idx: 0, gen: 0 }` 误检表项 0，且禁可空与 `P-07` 不符 | **已修复（`P-07 §3.3.2`）**：空切片保留所属域真实 `{ idx: a.idx, gen: a.gen, ptr: dangling_aligned<T>(), len: 0 }`；不带品牌切片本身可空，带品牌可空写 `arena('a)? []T` / `arena(mut, 'a)? []T`。 |
| **M7** | `domain_id` 无不回绕规则，`Invalid` 非单调性未说明 | **已修复（§2.1 & §2.3）**：`domain_id` 改为 64 位单调递增原子分配（`u64`，终身不复用、永不回绕）；在 §2.3 写明跨线程回流后重新有效的非单调语义。 |
| **M8** | 性能措辞含未实测断言 | **已修复（§1.3）**：统一改为“实现期优化目标（待 `S2.3`/`S3.x` 实测）”。 |
| **Minor 1–6** | 诊断名、故障名、示例 `.as<T>()`/`own unit`、过期引用、指南未合入标注、P-21 编号撞车与繁体字 | **已全部修复（含 v2.1 复审修正）**：提案编号恢复为 P-21（附录 C.5）；遵循裁定 8 不在提案中预占未分配码号；修正 `E0325_ARENA_BORROW_OF_TRIVIAL` / `E0324_ARENA_WRITE_THROUGH_READONLY` / `FaultCode.ARENA_SLICE_BAD_LENGTH`、示例语法（`i32 { 0 }`、局部 `val` 显式类型标注、独立辅助函数）、选型指南标注，并清理全文繁体字。 |

---

## 附录 C：v2.0 复审（2026-11-02）

> **对象**：`81284a3` 的本提案 v2.0 与 P-07 §3.3 的增补部分。
> **方式**：对照 next/02 §5.1、next/08、next/09、39 号核对；示例用编译器解析。`arena` 与并发被门禁拦着，C.2 的反例是**纸面推导，未运行**。
> **结论**：附录 A 的 4 个 Blocker 方向上都已处理，分阶段方案也合理。**乙可以按计划做；甲修完 C.3 后可合入；丙在 S3 前还有 3 个 Blocker。** 另有一处编号冲突要先解决。

### C.1 已关闭

| 项 | 结论 |
| :--- | :--- |
| A2 元素指针 | 关闭。`s.at(i)` 的类型、越界、品牌都写清了，范式 2 的类型对了 |
| A3 切片模型 | 关闭。用户裁定模型乙，39 号 §3.3 支持其内存安全 |
| A4 形参品牌 | 关闭。撤回后 §4.1 的“域必然存活”前提不变 |
| M1 分阶段 | 关闭。S2.3 只做表结构，`Send` 留到有通道和投递入口的 S3 |
| M4–M8 | 关闭。`'guard` 已删除，接收者改 `self`，空切片保留所属域，`domain_id` 不回绕，性能写成目标值 |

### C.2 丙（S3 前）的 Blocker

**C1：`ContainsOwningArena` 不闭合，存在没有握手的 `Send` 路径。** 定义只列了 `struct`、`enum`、元组、`[N]U`，只禁止了容器、擦除类型和 `shared`。但 next/02 §5.1 第 5 行规定 `Send(heap U) ⟺ Send(U)`：

```jenny fragment
val h: heap Document = new heap own doc
tx.send(own h)     // Send 为真，ContainsOwningArena 为假，于是不握手
```

`owner_domain` 还是 `T_A`，`T_B` 已经拿到所有权：`T_A` 的残留副本 `x.get()` 能通过校验，`T_B` 同时直接访问或 `drop`，这是数据竞争和 UAF。冷 `Fiber` 帧（第 10 行）、`AtomicHeap<T>`（P-08）也要归类。

**修复**：定义改成对 §5.1 **全部**构造器封闭，每一行要么是静态路径（`heap U`、`T?`、`T ! E` 算路径，要写清握手），要么 `Send = false`。

**C2：`.await` 禁令放错了位置，码也被占用。** `E0705` 现在是 `E0705_LOCK_ACROSS_AWAIT`。而且 `async fn` 不知道自己会投到哪里：同一个函数在 `ThreadPinned` / `StrandSerial` 上持有 arena 跨 `.await` 是合法的（next/04 §7）。在函数内按活跃变量报错，会误伤这些程序。

**修复**：和现有规则一样放在 `WorkStealing` **投递入口**（next/02 §2.1）：检查跨 `.await` 的活跃变量不含 `DomainBound`。

**C3：`E0217` 防线不会“保持原样”。** §2.5 说保持 `DomainBound = true` 就能守住错误载荷，但 `E0217` 的判据是 `TrivialCopy ∧ Send`（core/04 §2.2、next/08），不看 `DomainBound`。`Send` 改为真后，`arena T` 就能进错误载荷。

**修复**：core/04 §2.2 判据增加 `¬DomainBound`，列入 §7.2。另外 next/02 §5.1 把 `DomainBound` 的基例定义为“第 3 行的类型”，arena 移出第 3 行后要重写这个定义。

### C.3 甲（S2.3 前）要修的 Major

| # | 问题 | 处置 |
| :-: | :--- | :--- |
| 1 | **`W0302` 已被占用**，现在是 `W0302_NONCANONICAL_SHARED`。裁定 8 也规定提案不预占码号 | 改为“合入时由 next/08 分配” |
| 2 | **`@safe` 不能这样用。** next/09 登记的目标只有 `FnDecl`，语句上写 `@safe` 现在解析不了（范式 1 第 42 行报 `E0105`）。“与 next/04 §4.7 同一协议”不准确 | **已拍板（2026-11-02）**：`@safe` 扩展到语句级，只消第三类警告，见 P-07 §3.4 |
| 3 | **示例解析不了（实测）。** `0i32` 不是字面量，编译器读成 `0` 和名字 `i32`；裸块 `{ … }` 报 `E0105`；`val m = curve.get_mut()?`、`val u = …`、`val skill = …` 违反 next/00 §2.1 本行可见规则 | 按 AGENTS §4 第 9 条改掉 |
| 4 | **可写切片写不出空值。** P-07 §3.3.4 写了 `alloc_slice_fill(0, ...)`，`...` 不是语法。`fill` 要一个 `T`，而叶子节点本身就需要空的 `children`，这是循环依赖 | 增加无需填充值的 `a.empty_slice<T>()`，或把字段改成可空 |
| 5 | **39 号的代价没有写进规范。** 选模型乙时 39 号要求写明：只读 `[]T` 形参不能标 `restrict` / `noalias`；下标路径永远不能开放窄化。P-07 §3.3 里都没有。39 号也还没有复审记录，而 §3.3.2 已写成“已证” | 写入 §3.3.2 和实现约束；下标窄化加进 S2.1b 矩阵；39 号复审后再引用 |

### C.4 Minor

1. §2.5 第 3 条“回收 `owner_domain == exiting_domain_id` 的表项”：全局表上怎么找没写，全表扫描是 O(n)。
2. 附录 B 写 Minor“已全部修复”，但诊断名又新出现了上面两处冲突。
3. `ARENA_SLICE_BAD_LENGTH` 要进 `FaultCode`（next/08 §4 与内建枚举 1:1），next/10 也要列。

### C.5 编号冲突（已处理）

v2.0 把本提案改成 P-22 的同时，`S2.1` 上的检查器提案也按裁定改成了 P-22（`ae86a7c`）。用户 2026-11-02 裁定本提案改回 P-21，检查器提案保持 P-22。

---

## 附录 D：v2.1 复审问题（附录 C）逐项处置清单（2026-11-02）

| 复审项 | 处置结论与修订位置 |
| :--- | :--- |
| **C.2 / C1**：`ContainsOwningArena` 不闭合（`heap U`、冷 `Fiber`、`AtomicHeap<T>` 缺口） | **已修复（§2.4 & §7.2）**：将 `ContainsOwningArena(T)` 改为对 `next/02 §5.1` 全部类型构造器封闭的分类表：`heap U`、`U?`、`U ! E` 纳入单主静态路径（解引用/解包递归握手与逆序回滚）；动态容器（`Vec`/`HashMap`/`SlotBuf`）、`shared(mode)`、无锁原子槽（`AtomicHeap`/`AtomicShared`）、闭包（`heap fn`）、冷 `Fiber<R>` 帧、动态擦除类型（`dyn Trait`）只要含 `BumpArena` 主柄则一律 `Send = false`。 |
| **C.2 / C2**：`.await` 禁令位置与 `E0705` 码号冲突 | **已修复（§2.5、§5、§7.2）**：与现行规则一致，将检查放在 **`WorkStealing` 投递入口**（`next/02 §2.1`：校验任务帧跨 `.await` 的活跃变量不含 `DomainBound` 类型），不限制 `ThreadPinned`/`StrandSerial` 纤程合法跨 `.await` 持有 Arena；移除预占的 `E0705` 码号，合入时由 `next/08` 分配。 |
| **C.2 / C3**：`E0217` 判据未看 `DomainBound` 及 `next/02 §5.1` 基例定义 | **已修复（§2.5 & §7.2）**：在 `core/04 §2.2` 错误载荷准入判据中显式增补 `¬DomainBound(T)`（即 `TrivialCopy(T) ∧ Send(T) ∧ ¬DomainBound(T)`）；在 `next/02 §5.1` 中将 `DomainBound` 基例独立定义为各存储域局部类型（`gc T`、`handle(own) T`、`handle T`、`BumpArena`、`arena T` 族等），不再依赖“第 3 行的类型”。 |
| **C.3 / #1**：`W0302` 已被 `W0302_NONCANONICAL_SHARED` 占用 | **已修复（§4、§6、附录 B & `P-07 §3.3`）**：遵循裁定 8 移除 `W0302` 硬编码码号，统一表述为“窄化默认警告（具体警告码在合入规范时由 `next/08` 分配）”。 |
| **C.3 / #2**：语句级 `@safe` 语法与消警范围 | **已对齐 `P-07 §3.4`（§4 & `P-07 §3.3.2`）**：明确引用已拍板的 `P-07 §3.4`（`@safe("reason")` 扩展至 `Stmt` 与 `FnDecl`，仅抑制第三类“静态只作提醒、由用户代码保证”的默认警告）。 |
| **C.3 / #3**：§6 与 `P-07 §3.3.4` 示例语法问题 | **已修复（§6 范式 1/2 & `P-07 §3.3.4`）**：`0i32` 改为类型化字面量 `i32 { 0 }`；局部 `val` 绑定补齐显式类型标注以遵守 `next/00 §2.1` 声明点本行可见规则；移除裸块 `{ ... }`，抽离为独立辅助函数 `fill_damage_curve(curve)` 以自然界定 `get_mut()` 借用作用域。 |
| **C.3 / #4**：可写空切片无法无 dummy 值构造 | **已修复（§4.2、§6 & `P-07 §3.3.2/§3.3.3/§3.3.4`）**：新增无需填充初值的内建方法 `a.empty_slice<T>() -> arena(mut, 'a) []T`（无品牌为 `arena(mut) []T`），不分配块内存、直接返回 `{ idx: a.idx, gen: a.gen, ptr: dangling_aligned<T>(), len: 0 }`。 |
| **C.3 / #5**：`39 号` 模型的两项实现代价未写入规范及状态措辞 | **已修复（`P-07 §3.3.2` & §4.3）**：将两项实现约束（① C99 后端对只读 `[]T` 视图形参不得导出 `restrict` / LLVM `noalias`；② 切片下标路径 `c[i]` 永远不得开放窄化，并纳入 `S2.1b` 检查器矩阵）写入 `P-07 §3.3.2` 规范正文；将 `39 号` 引用措辞校准为“详见 `39 号 §3.3–§3.4` 形式化论证（已通过独立复审）”。 |
| **C.4 / #1**：域退出第 7 步全局表扫描 $O(n)$ 问题 | **已修复（§2.1、§2.4、§2.5）**：在 `JnArenaEntry` 中增设载体私有侵入式双向链表指针（`prev_owned` / `next_owned`），载体头维护 `owned_arena_head`；分配、销毁、发送解绑与接收认领均为 $O(1)$ 链表操作，域退出第 7 步仅遍历 `owned_arena_head` 链表（与全局表总容量无关）。 |
| **C.4 / #2**：附录 B 诊断码叙述更新 | **已修复（附录 B）**：同步清理附录 B 中已被替换的 `E0705` / `W0302` 硬编码引用。 |
| **C.4 / #3**：`ARENA_SLICE_BAD_LENGTH` 同步 `FaultCode`（`next/10`） | **已修复（`P-07 §3.3.3` & `§3.3.5`）**：明确 `ARENA_SLICE_BAD_LENGTH` 同时登记至 `next/08 §4` 故障码表与 `next/10` 的 `FaultCode` 内建枚举，保持 1:1 映射。 |

---

## 附录 E：v2.1 复审（2026-11-02）

> **对象**：`c064822` 的本提案 v2.1 与 P-07 §3.3 的修订。
> **方式**：对照附录 C 逐项核对，示例用编译器解析。丙的内容仍是纸面，未运行。
> **结论**：**甲、乙通过，可按批次 2B′ 在 S2.3 前合入，前提是 39 号通过独立复审。丙方向成立，E.2 的矛盾已裁定，S3 合入前补推演。**

### E.1 附录 C 的状态

| 项 | 状态 | 说明 |
| :--- | :--- | :--- |
| C1 `Send` 路径 | **关闭** | §2.4 改成对判定表全部构造器的封闭分类，`heap U`、`U?` 走路径握手，容器、`shared`、擦除类型拒绝 |
| C2 `.await` 禁令 | **关闭** | 放到 `WorkStealing` 投递入口，不再占 `E0705`，不影响 `ThreadPinned` |
| C3 `E0217` | **关闭** | core/04 §2.2 判据加 `¬DomainBound`，`DomainBound` 基例独立定义 |
| C.3 #1 码号 | **关闭** | 不再预占 |
| C.3 #2 `@safe` | **关闭** | 引用 P-07 §3.4 |
| C.3 #3 示例 | **关闭** | 实测：范式 2 和 P-07 §3.3.4 除门禁外只剩 `E0106`（`arena(mut)` 字段写，S2.3 实现点）；范式 1 只剩语句级 `@safe` 未实现 |
| C.3 #4 空切片 | **关闭** | 增加 `a.empty_slice<T>()` |
| C.3 #5 39 号代价 | **关闭** | 两项约束已写入，39 号标为待复审 |
| C.4 | **关闭** | 载体链表使域退出不用扫全表，`FaultCode` 同步 |

### E.2 Major（丙，S3 前）

**位点表和判定表矛盾。** §2.4 判定表第 8 行禁止闭包和冷 `Fiber` 捕获含 `BumpArena` 的绑定跨线程投递；但位点 2、3 写的是“任务投递入参（移动捕获）”“`spawn` 的 `own` 捕获入参”。按第 8 行，这两个入参握手走不到。范式 2 的注释“线程 1 构建后移交给线程 2”也只能走通道。

**处置（2026-11-02 用户裁定）**：允许投递入口的直接 `own` 捕获（入口静态可见，可以握手），第 8 行限定在“擦除后再跨线程”，已改。S3 合入前按此补推演。

### E.3 Minor

附录 D 的 `&mut c[i]` 是 Rust 写法（AGENTS §3.1），改成“切片下标路径”；提案正文 §4.3 的措辞是对的。（2026-11-02 已按此修正附录 D，且 `39 号` 已完成独立复审。）
