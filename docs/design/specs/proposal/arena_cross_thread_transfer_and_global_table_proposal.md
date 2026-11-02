# 候选特性提案 P-21：全局共享 `ArenaTable`、归属域迁移（`owner_domain`）、Arena 跨线程移交（`Send`）与可写动态数组 `arena(mut) []T` 提案

> **提案编号**：P-21
> **状态**：评审不通过，待修订（v1.1：2026-11-02 起草并增补 §4 `arena(mut) []T` 可写动态数组与 `alloc_slice_fill`；评审见附录 A，4 Blocker / 8 Major / 6 Minor，切片模型与拆分方案待用户裁定）
> **关联规范卷**：
> - [`docs/design/specs/next/04_arena.md`](../next/04_arena.md)（§1.2 物理表示、§3.2 `ArenaTable` 布局、§4.1 访问检查、§4.4 参数品牌声明、§7 线程亲和规则）
> - [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md)（§4.3 类型谓词封闭表 `DomainBound` 与 `Send`/`Sync` 矩阵）
> - [`docs/design/specs/core/00_memory_model.md`](../core/00_memory_model.md)（§7.1 域亲和条款、§11 公理 A9/A11/A15）
> - [`docs/design/specs/core/05_storage_classes.md`](../core/05_storage_classes.md)（§6 Arena 存储类卡片）
> - [`docs/design/specs/runtime/03_arena_and_handle_rt.md`](../runtime/03_arena_and_handle_rt.md)（`ArenaTable` 运行期实现）
> **优先级**：**P0（阶段 2 `S2.3` Arena 落地前置增强）**

---

## 1. 背景、动机与 A/B/C 三角取舍

### 1.1 现行限制与核心工程痛点

在现行 [`next/04_arena.md`](../next/04_arena.md) §3.2 与 §7 中，`ArenaTable` 被设计为“每个执行载体（线程/并发域）私有的一张表”，导致 `BumpArena`、`BumpArena<'a>` 以及所有 `arena T` / `arena('a) T` / `arena str` / `arena []T` 均被硬编码为 **`DomainBound = true, Send = false, Sync = false`**（跨线程移交报 `E0704_CROSS_DOMAIN_SEND`）。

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

本提案采纳**“进程级全局共享 `ArenaTable` + 表项归属域（`owner_domain`）迁移 + 移交时零借用锁定检查（`borrow == 0`）”**方案：

- **A（编码心智负担最低）**：
  - `BumpArena`、`BumpArena<'a>`、`arena T`、`arena(mut) T`、`arena('a) T`、`arena(mut, 'a) T`、`arena str`、`arena []T`、`arena(mut) []T`、`arena(mut, 'a) []T` 全部放开 **`Send = true`**（`DomainBound = false`），保持 **`Sync = false`**（单时刻单线程独占归属，通过 `own` 跨线程移交）；
  - 移交时**无需遍历或改写运行期对象树中的任何 `arena T` 指针**（10 万个 `arena T` 指针随运行期对象树移交的成本恒为 **$O(1)$**，只切换 `ArenaTable[a.idx]` 一个表项的 `owner_domain`）；
  - 顺带补齐外部函数通过 `fn visit(n: arena('a) T)` 直接声明形参品牌 `'a` 的规则（无需强迫暴露并传递 `BumpArena<'a>`），以及在 Arena 中直接按长度分配并原地回填平凡对象数组的能力（`a.alloc_slice_fill(n, fill) -> arena(mut, 'a) []T`）。
- **B（L0 安全公理硬保证）**：
  - **移交前零锁定检查**：线程 $T_A$ 交出 `own arena` 时，运行期强制校验 `table[a.idx].borrow == 0`（无任何活跃的无品牌 `.get()` / `.get_mut()` 借用锁）；若 `borrow != 0`，当场触发可恢复级故障 **`RUNTIME_BORROW_VIOLATION`** 阻断移交；
  - **原线程残留指针确定性失效**：一旦移交成功，`table[a.idx].owner_domain` 切换为目标线程 $T_B$；原线程 $T_A$ 上任何残留的无品牌 `arena T` 副本此后调用 `.get()` / `.get_mut()` 时，因校验 `table[idx].owner_domain == current_domain` 失败，**确定性返回 `Err(ArenaError.Invalid)`**，绝不触碰 `borrow` 计数与底层对象内存。
- **C（实现期常数成本极低）**：
  - 全局 `ArenaTable` 采用两级分段定长页数组（寻址零锁）+ 线程本地空闲 `idx` 缓存（创建/销毁快路径零锁）；
  - 因 `Sync = false` 保证任一时刻至多只有一个线程满足 `owner_domain == current_domain`，故本线程内的 `bump_ptr` 分配、`borrow` 读者计数增减以及 `arena(mut) T` 写入**全部保持非原子指令**，仅在 `.get()` 入口增加一次单指令 `owner_domain` 比较！

---

## 2. 全局 `ArenaTable` 与 `owner_domain` 状态机（L0 机制）

### 2.1 进程级全局分段 `ArenaTable` 布局（修订 `next/04 §3.2`）

将 `ArenaTable` 由“每个执行载体一张”改为**进程级全局唯一表**：

```c
#define JN_DOMAIN_UNBOUND  0u   /* 跨线程移交在途，或表项已销毁空闲 */

typedef struct JnArenaEntry {
    uint32_t gen;               /* 代际号：域销毁时 gen++，饱和 (u32::MAX) 即永久退役 */
    uint32_t owner_domain;      /* _Atomic uint32_t：当前独占拥有该 Arena 的并发域 ID */
    uint32_t borrow;            /* 活跃读者/可写借用计数（仅在 owner_domain == current_domain 的线程内非原子增减） */
    uint32_t pending;           /* 延迟释放标记（1 = 销毁时 borrow > 0，待最后一个借用退出时释放块） */
    void*    pending_head;      /* 待释放的首块头部指针 JnArenaHeader* */
} JnArenaEntry;
```

1. **两级分段寻址与线程本地空闲缓存**：
   - 全局表组织为页指针数组 `JnArenaEntry* pages[MAX_PAGES]`（例如每页 $4096$ 项），已分配的页终身不搬移、不释放；任意线程通过 `pages[idx >> 12][idx & 0xFFF]` 寻址表项无需加锁；
   - 每个执行载体维护本地空闲 `idx` 小缓存（local freelist），`BumpArena.new(cap)` 从本地缓存取 `idx`，写入当前 `gen`、`borrow = 0`、`owner_domain = current_domain_id`；
   - `gen == u32::MAX` 的表项在销毁后永久退役（不归还 freelist），彻底杜绝 $2^{32}$ 次回绕后悬挂指针碰撞。
2. **并发域身份 `current_domain_id`（对齐 `next/02`）**：
   - 每个 `ThreadPinned` / `StrandSerial` 堆域或独立 OS 线程拥有进程内全局唯一的非零 `domain_id: u32`；
   - 当 `StrandSerial` 纤程在不同 worker 线程间整体迁移时，其所属堆域的 `domain_id` 保持不变，域内持有的 `BumpArena` 与 `arena T` 无需额外更新；
   - `WorkStealing` 池中每个 worker 线程拥有各自的 `domain_id`。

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

当对不带品牌的 `x: arena T`、`arena(mut) T`、`arena str`、`arena []T` 调用 `x.get()`、`x.get_opt()` 或 `x.get_mut()` 时：

1. **空值检查**：若 `x.idx == u32::MAX`，返回 `Err(ArenaError.Invalid)`（`get_opt()` 返回 `null`）；
2. **归属域与代际号双重校验**：
   ```c
   uint32_t owner = atomic_load_explicit(&entry->owner_domain, memory_order_acquire);
   if (owner != current_domain_id || entry->gen != x.gen) {
       return Err(ArenaError_Invalid);
   }
   ```
   - **安全推论**：若 `x` 是残留在原线程 $T_A$ 上的旧副本，而所属 `BumpArena` 正在跨线程传输在途（`owner == 0`）或已移交给线程 $T_B$（`owner == T_B`），`owner != current_domain_id` 必然命中，**在触碰 `entry->borrow` 或解引用 `x.obj` 之前即安全返回 `ArenaError.Invalid`**！
3. **本线程借用计数登记**：
   - 通过上述校验后，当前线程必定是该 Arena 的唯一拥有者线程（`owner == current_domain_id`）；
   - 执行非原子递增 `entry->borrow++`（若已达 `u32::MAX` 则触发 `BORROW_COUNT_OVERFLOW`），在借用绑定退出作用域时执行 `entry->borrow--`（若归零且 `entry->pending == 1` 则释放 `pending_head` 块链表并回收表项）。

### 2.4 跨线程移交 `BumpArena` 的两阶段握手协议（新增 `next/04 §7.2`）

当 `BumpArena`（或递归包含 `BumpArena` / `BumpArena<'a>` 字段的复合类型，如 `GameScene`、`Document`）通过跨线程边界（`WorkPool.spawn_parallel`、`SyncContext` 投递、`Channel.send/recv`、`shared(mutex)` 临界区进出）移交所有权时：

1. **阶段 1：发送端解绑检查（`__jn_arena_pre_send(&arena)`，在发送方线程 $T_A$ 执行）**
   - 检查 `entry->owner_domain == current_domain_id`；
   - **检查无品牌借用锁定计数 `entry->borrow == 0`**：
     - 若 **`entry->borrow != 0`**：说明发送方线程 $T_A$ 上仍有通过 `p.get()` / `p.get_mut()` 获得的活跃借用（或从 `arena str` / `arena []T` 派生的活跃视图）正在锁定该 Arena，此时移交所有权会导致接收线程与发送线程的活跃借用并发冲突；**当场触发可恢复级故障 `RUNTIME_BORROW_VIOLATION`**（携带 Arena 逻辑身份 `(idx, gen)`），阻止跨线程发送！
     - 若 **`entry->borrow == 0`**：执行 `atomic_store_explicit(&entry->owner_domain, JN_DOMAIN_UNBOUND, memory_order_release)`。
2. **阶段 2：接收端认领绑定（`__jn_arena_post_recv(&arena)`，在接收方线程 $T_B$ 执行）**
   - 接收方线程获得该 `BumpArena`（或含 `BumpArena` 的外层结构体）时，执行：
     `atomic_store_explicit(&entry->owner_domain, current_domain_id, memory_order_release)`；
   - **在途销毁兜底**：若含 `BumpArena` 的值在通道缓冲队列中未被接收即因通道关闭而直接析构（此时 `owner_domain == JN_DOMAIN_UNBOUND` 且 `borrow == 0`），`BumpArena_drop` 直接递增 `entry->gen++` 并释放底层内存块链表，完全安全。
3. **为什么移交复杂度恒为 $O(1)$？**
   - 编译器仅对 `NeedsDrop` 树中實際含 `BumpArena` 的字段织入 `__jn_arena_pre_send` / `__jn_arena_post_recv`；
   - 无品牌胖指针 `arena T`（`16B { idx, gen, obj }`）与 `arena str` / `arena []T`（`24B`）均为 `TrivialCopy ∧ ¬NeedsDrop`，其内部不存储线程 ID，随 `Vec<RuntimeActor>` 等容器跨线程移动时**零遍历、零改写**，到达线程 $T_B$ 后直接凭原有的 `{ idx, gen }` 访问全局表项 `ArenaTable[idx]` 即可通过 `owner_domain == T_B` 校验！

---

## 3. 品牌轨（`BumpArena<'a>` & `arena('a) T`）的跨线程安全性与外部访问增强

### 3.1 为什么免检的品牌指针 `arena('a) T` 不会留在原线程造成跨线程悬垂？

带品牌的 `arena('a) T` 在品牌存活期内允许免 `.get()` 直接访问字段（不查 `ArenaTable`）。当开放 `Send` 后，以下两条静态规则（现行规范已具备第 1 条，本提案明确第 2 条）保证**免检的品牌指针绝对不可能与它的 `BumpArena<'a>` 分居两个线程**：

1. **移动 `own arena` / `own doc` 即编译期 Kill 点（现行 `next/04 §0.1 #25 F-04`）**：
   - 在线程 $T_A$ 的函数内，一旦将 `own a: BumpArena<'a>` 装入宿主或将 `own doc: Document` 发送给其他线程，原线程上的 `a` / `doc` 立即到达 kill 点（`Moved`）；
   - 原线程上此前从 `a` 或 `doc` 取出的任何同品牌局部指针 `p: arena('a) Node` 的静态存活证明即时切断，后续在原线程上直接访问 `p.kind` 在编译期直接报 **`E0329_ARENA_ACCESS_UNPROVEN`**！
   - 若原线程在发送前将 `p` 擦除品牌展宽为无品牌 `u: arena Node`（或改为调用 `p.get()?`），则自动落入 §2.3 的运行期全局表检查，因 `owner_domain` 已切换为 $T_B$ 而确定性返回 `Err(ArenaError.Invalid)`！
2. **禁止跨线程闭包/通道单独捕获或传输自由品牌参数 `'a`（新增 `next/04 §7.3`）**：
   - 跨线程投递边界（如 `WorkPool.spawn_parallel` 的闭包捕获集、`Channel<T>` 的元素类型）要求被传输类型 `T` 是**品牌闭合的（Brand-Closed）**：
     - 要么 `T` 不含品牌参数 `'a`（如 `BumpArena`、无品牌 `arena Node`、`GameScene`）；
     - 要么 `'a` 已由品牌宿主结构体（如 `struct Document { arena: BumpArena<'a>, root: arena('a) AstNode }`）在结构体内部存在性封闭（受 `F-02` 写一次 `E0333` 与 `F-05` 禁部分解构 `E0334` 保护，`BumpArena<'a>` 与 `arena('a) AstNode` 永远作为原子整体一起跨线程移动）！
   - 禁止在函数内保持 `a: BumpArena<'a>` 留在父线程的同时，在 `spawn_parallel` 子线程闭包中单独捕获带自由品牌 `'a` 的 `p: arena('a) Node`（或反之，单独捕获 `own a: BumpArena<'a>` 而把 `p: arena('a) Node` 留在外层被并发使用），违者报 **`E0704_CROSS_DOMAIN_SEND`**（提示封装为品牌宿主结构体整体移交，或展宽为无品牌 `arena T` 连同 `BumpArena` 一起移交）。

### 3.2 外部函数形参直接声明品牌 `'a`（修订 `next/04 §0.1 #23` & `§4.4`）

为解决“外部代码拿到品牌宿主 `doc: Document`（其中 `doc.arena` 为私有字段）时，如何不退化为无品牌 `arena T` 即可编写外部递归/辅助函数访问节点”的问题：

- **放宽参数品牌声明规则**：
  - 原规则：仅当函数形参写出 `a: BumpArena<'a>` 时才引入签名品牌参数 `'a`；
  - **新规则**：函数形参列表中出现 **`BumpArena<'a>`、`arena('a) T`、`arena(mut, 'a) T`、`arena('a) str`、`arena('a) []T` 或 `arena(mut, 'a) []T`**（及其可空形式 `arena('a)? T`）时，均合法引入该函数的全称品牌参数 `'a`！
- **调用期宿主借用锁定**：
  - 当调用方以品牌宿主的字段或方法返回值作为实参调用该函数（如 `eval_tree(doc.root)`）时，编译器将 `'a` 实例化为 `doc` 的实例品牌，并在该次函数调用期间对宿主 `doc` 施加普通只读词法借用锁（确保调用期间 `doc` 不会被销毁或移走）；
  - 被调函数内部及后续递归调用可全程免 `.get()` 直接访问所有同品牌 `'a` 节点字段！

---

## 4. Arena 平凡对象数组分配与可写动态切片 `arena(mut) []T`（L0 不变式 I 闭合）

### 4.1 痛点背景：为什么需要 `arena(mut) []T` 与 `alloc_slice_fill`？

在 [`37_p20_v3_arena_slice_delta_dry_run.md`](../tests/37_p20_v3_arena_slice_delta_dry_run.md) 与 [`P-07 §3.3.2`](./compile_time_spin_and_syntax_tail_proposal.md) 中，动态长度的 Arena 切片被设计为**只读 `arena []T` / `arena('a) []T`**（`E0323` 禁止 `arena(mut) []T`），且仅提供从已有切片拷贝创建的 `a.alloc_slice(src: []T)`。这带来两个工程不便：
1. **无法在 Arena 中按运行期长度直接分配数组**：若想在 Arena 中分配 `n` 个 `AstNode` 或 `Vertex` 组成的动态数组，必须先在普通堆上构造一个 `Vec<T>` 填满元素，再调 `a.alloc_slice(vec.as_slice())` 拷贝进 Arena，再销毁临时 `Vec<T>`，凭空多出一次堆分配与整块拷贝；
2. **无法对 Arena 动态数组元素做多阶段原地回填**：在编译器（如二阶段回填 AST 节点数组中的 `inferred_type`）或仿真场景中，即便 `AstNode` 是平凡对象（`ArenaStorable`），只要放进 `arena('a) []AstNode` 就变成了只读，迫使用户退回“切片里再套一层指针 `arena('a) []arena(mut, 'a) AstNode`”的二次间接寻址。

### 4.2 根因复盘：为何 `37 号` 曾禁止 `arena(mut) []T`？如何零妥协闭合 L0 不变式 I？

回看 [`37_p20_v3_arena_slice_delta_dry_run.md`](../tests/37_p20_v3_arena_slice_delta_dry_run.md) §1.1 的 **核心不变式 I（无指向可写 Arena 内部的窄化引用）**：
- Jenny 的安全基石是：**任何函数的 `self`、非平凡 `mut` 形参、或普通 `[]T` 视图，其底层内存地址绝不落入可写 `arena(mut)` 对象内部**（否则被调函数拿到普通 `[]T` 视图后不知道它来自 Arena，可能在 `if v[0] is P.Ptr(leaf)` 分支借用载荷期间，通过别名 `arena(mut)` 覆写 `v[0]` 造成标签撕裂）；
- 在 `37 号 §2.2` 中，因为允许了 `arena []T` **转换/窄化为普通 `[]T` 视图**（`val v: []T = s.get()?`），为了不让普通 `[]T` 视图指向可写 Arena 内存，才被迫禁止了 `arena(mut) []T`。

**闭合方案：让动态长度的 `arena []T` / `arena(mut) []T` 与编译期定长数组 `arena [N]T` / `arena(mut) [N]T` 遵循完全统一的内建索引与值拷贝规则！**
1. **禁止 `arena []T` / `arena(mut) []T` 转换为普通 `[]T` 视图（复用 `E0325_ARENA_SLICE_VIEW`）**：
   - 正如 `37 号 §1.1` 对 Arena 内嵌定长数组 `[N]T` 禁止取 `[]T` 视图（报 `E0325`）而直接支持下标读写一样，`arena []T`、`arena(mut) []T`、`arena('a) []T`、`arena(mut, 'a) []T` **本身就是一等公民切片类型，不向普通 `[]T` 视图窄化**（只有不含枚举且永不可写的 `arena str` / `arena('a) str` 可窄化为只读 `str` 视图）；
   - 如此一来，**不变式 I 100% 自动成立**：全程序依然没有任何普通 `[]T` 视图能指向可写 Arena 内存！
2. **一等公民下标读取、路径写入、子切片与 `for` 迭代（完全满足 `37 号` 引理 L）**：
   - **元素类型准入**：`T: ArenaStorable`（即 `TrivialCopy`、不含堆容器与资源句柄，可为标量、`struct`、`enum`、定长数组或嵌套 `arena` 指针）；
   - **物理布局（24B）**：`{ idx: u32, gen: u32, ptr: *T, len: isize }`（与 `arena str` 完全同构，非空不变量，空切片用 `{ idx: 0, gen: 0, ptr: dangling_aligned<T>(), len: 0 }` 表示，禁止 `?` 可空包装）；
   - **子类型隐式降级**：`arena(mut, 'a) []T <: arena('a) []T <: arena []T`，且 `arena(mut, 'a) []T <: arena(mut) []T <: arena []T`；
   - **直接下标与固定偏移路径访问**：
     - 对品牌版 `s: arena('a) []T` 或 `s: arena(mut, 'a) []T`（以及无品牌版经 `val b = s.get()?` / `var m = s.get_mut()?` 校验绑定后的局部切片访问器）：
       - **读取（`s[i]` / `s[i].field`）**：运行期做 `0 <= i < s.len()` 边界检查后，**按位拷贝（`TrivialCopy`）**读取元素或字段值；若在 `if` / `match` 枚举模式匹配判别式位置出现 `s[i]`（如 `if s[i] is Expr.Add(l, r)`），按 `37 号 R6` 先将 `s[i]` 整值按位拷贝到栈上隐藏匿名临时量再匹配，分支内絕不持有指向 Arena 槽位的内部引用；
       - **写入（仅限 `arena(mut, 'a) []T` 或 `s.get_mut()?`）**：允许沿固定布局偏移路径直接写入元素或字段：`s[i] = val_t`、`s[i].field = val_f`、`s[i].arr[j] = val_e`！若路径中间跨越枚举载荷或调用需借用槽位的方法，仍由 `E0324_ARENA_MUT_BORROW` 拦截；
       - **子切片（`s[i..j]`）**：$O(1)$ 零拷贝返回同域同品牌的 `arena('a) []T` 或 `arena(mut, 'a) []T`（携带原 `idx, gen` 与偏移后的 `ptr + i, j - i`）；
       - **`for x in s` 迭代**：编译期展开为按索引下标遍历（每次迭代按位拷贝 `val x: T = s[__idx]`），不生成普通 `[]T` 迭代器视图。

### 4.3 Arena 数组分配的三种正交方式与内建方法表

| 需求场景 | 分配语法 / 内建 API | 返回类型（品牌池 `a: BumpArena<'a>` / 无品牌池 `a: BumpArena`） | 物理大小 | 说明 |
| :--- | :--- | :--- | :---: | :--- |
| **1. 编译期已知常数长度 `N` 的定长数组** | `new arena(a) [N]T { fill: v }` 或 `{ e1, e2, ... }` | `arena(mut, 'a) [N]T` / `arena(mut) [N]T` | **16B** | 编译期已知大小，直接返回定长数组指针，可隐式降级为只读 `arena('a) [N]T` |
| **2. 运行期已知长度 `n`、直接分配并原地填充** | **`a.alloc_slice_fill<T>(n: isize, fill: T)`** | **`arena(mut, 'a) []T` / `arena(mut) []T`** | **24B** | **无需临时 `Vec<T>`**！检查 `0 <= n <= MAX_SLICE_LEN`（负数触发 `STACK_ALLOC_BAD_LENGTH`），在 Arena 连续分配 `n` 个 `T` 并初始化为 `fill`，返回可写动态切片（可原地修改 `s[i] = ...`，也可隐式降级为只读 `arena('a) []T`） |
| **3. 从已有切片 `[]T` 拷贝进 Arena** | **`a.alloc_slice<T>(src: []T)`** | **`arena(mut, 'a) []T` / `arena(mut) []T`** | **24B** | 将 `src` 的 `len` 个元素按位拷贝至 Arena 连续内存，返回可写动态切片（可隐式降级为只读 `arena('a) []T` / `arena []T`） |

同步更新 [`next/10_builtins_registry.md`](../next/10_builtins_registry.md) 中 `BumpArena` 与 `arena []T` / `arena(mut) []T` 的内建方法表：

| 宿主类型 | 方法名 | 签名 | 语义说明 |
| :--- | :--- | :--- | :--- |
| `BumpArena` | `alloc_slice` | `fn(mut self, src: []T) -> arena(mut) []T where T: ArenaStorable` | 在无品牌 Arena 中拷贝分配可写切片（可隐式降级为 `arena []T`） |
| `BumpArena` | `alloc_slice_fill` | `fn(mut self, n: isize, fill: T) -> arena(mut) []T where T: ArenaStorable` | 在无品牌 Arena 中按运行期长度 `n` 直接分配并以 `fill` 初始化可写切片 |
| `BumpArena<'a>` | `alloc_slice` | `fn(mut self, src: []T) -> arena(mut, 'a) []T where T: ArenaStorable` | 在品牌 Arena 中拷贝分配同品牌可写切片（可隐式降级为 `arena('a) []T`） |
| `BumpArena<'a>` | `alloc_slice_fill` | `fn(mut self, n: isize, fill: T) -> arena(mut, 'a) []T where T: ArenaStorable` | 在品牌 Arena 中按运行期长度 `n` 直接分配并以 `fill` 初始化同品牌可写切片 |
| `arena []T` / `arena(mut) []T` | `len` | `fn(self) -> isize` | 直接读取 24B 胖切片的 `len` 字段（无需校验 `ArenaTable`） |
| `arena []T` / `arena(mut) []T` | `get` | `fn(self) -> arena('guard) []T ! ArenaError` | 校验 `owner_domain == current_domain && gen == self.gen` 并加借用锁 `borrow++`，返回作用域内可直接 `b[i]` 读取的受保护切片绑定 |
| `arena(mut) []T` | `get_mut` | `fn(self) -> arena(mut, 'guard) []T ! ArenaError` | 校验 `owner_domain == current_domain && gen == self.gen` 并加借用锁 `borrow++`，返回作用域内可直接 `m[i] = v` / `m[i].f = v` 读写的受保护切片绑定 |
| `arena('a) []T` / `arena(mut, 'a) []T` | `len` | `fn(self) -> isize` | 直接返回切片长度；品牌切片无需 `.get()` 即可直接 `s[i]`、`s[i..j]`、`for x in s`（及 `arena(mut, 'a) []T` 的 `s[i] = v` / `s[i].f = v`） |

---

## 5. 类型谓词表（`next/01 §4.3`）更新清单

在 [`next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §4.3 与 `compiler/src/verify/predicates.ts` 中，更新 Arena 相关类型的 `DomainBound`、`Send` 与 `Sync` 列：

| 类型构造器 | 所有权分类 | `NeedsDrop` | `IsView` | `TreeOnly` | `DomainBound` | `ArenaStorable` | `MayContainStrongGc` | `Send` | `Sync` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`BumpArena` / `BumpArena<'a>`** | `UniqueMove` | `true` | `false` | `false` | **`false`** *(原 `true`)* | `false` | `false` | **`true`** *(原 `false`)* | `false` |
| **`arena T` / `arena('a) T`** | `TrivialCopy` | `false` | `false` | `false` | **`false`** *(原 `true`)* | `true` | `false` | **`true` (`T: Send`)** *(原 `false`)* | `false` |
| **`arena(mut) T` / `arena(mut, 'a) T`** | `TrivialCopy` | `false` | `false` | `false` | **`false`** *(原 `true`)* | `true` | `false` | **`true` (`T: Send`)** *(原 `false`)* | `false` |
| **`arena str` / `arena('a) str`** | `TrivialCopy` | `false` | `false` | `false` | **`false`** *(原 `true`)* | `true` | `false` | **`true`** *(原 `false`)* | `false` |
| **`arena []T` / `arena('a) []T`** | `TrivialCopy` | `false` | `false` | `false` | **`false`** *(原 `true`)* | `true` | `false` | **`true` (`T: Send`)** *(原 `false`)* | `false` |
| **`arena(mut) []T` / `arena(mut, 'a) []T`** | `TrivialCopy` | `false` | `false` | `false` | **`false`** | `true` | `false` | **`true` (`T: Send`)** | `false` |

> **为什么统一保持 `Sync = false`？**
> 因为 `BumpArena` 的游标推进（`new arena(a)`）、无品牌 `.get()` 的 `entry->borrow` 计数增减、以及 `arena(mut) T` / `arena(mut) []T` 的字段与槽位写入均为非原子操作。保持 **`Send = true, Sync = false`** 意味着：
> - Arena 及其关联对象树可以通过 `own` 在不同线程之间**自由移交所有权**（以及装入 `shared(mutex) T` 跨线程互斥访问）；
> - 在任意时刻，至多只有一个线程拥有该 Arena 的访问权（`owner_domain == current_domain`），从而使单线程内的所有分配与读写保持 **100% 零原子指令开销与零数据竞争**！

---

## 6. 两大典型工程范式验证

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

// 3. 完整关卡包：同时持有 BumpArena 与运行期对象树
pub struct StageBundle {
    pub proto_arena: BumpArena
    pub units: Vec<CombatUnit>
}

// 后台加载线程：构建 Arena 静态树与运行期对象树，完成后通过 own 移交主线程
pub fn build_stage_on_worker(raw_name: str, levels: isize) -> StageBundle ! ArenaError {
    var a: BumpArena = BumpArena.new(65536)

    // 直接在 Arena 中按运行期长度 levels 分配平凡数组并原地填充，无需先建 Vec<i32>！
    val curve: arena(mut) []i32 = a.alloc_slice_fill(levels, 0)
    {
        var m = curve.get_mut()?
        var i: isize = 0
        while i < m.len() {
            m[i] = (i as i32 + 1) * 50
            i = i + 1
        }
    } // m 作用域结束，borrow 归零

    val slash: arena SkillProto = new arena(a) SkillProto {
        id: 101,
        name: a.alloc_str(raw_name),
        cooldown_ms: 500,
        damage_curve: curve,             // arena(mut) []i32 隐式降级为只读 arena []i32
        next_combo: null
    }

    var units: Vec<CombatUnit> = Vec.new()
    units.push(CombatUnit { unit_id: 1, hp: 1000, active_skill: slash })
    units.push(CombatUnit { unit_id: 2, hp: 800,  active_skill: slash })

    // 跨线程返回 StageBundle：
    // 发送端自动校验 a 的 borrow == 0 并置 owner_domain = UNBOUND；
    // 接收端主线程自动认领 owner_domain = main_domain，无需遍历修改 units 中的任何指针！
    return StageBundle { proto_arena: own a, units: own units }
}

// 主逻辑线程：直接使用移交过来的运行期对象访问 Arena 静态节点与数组
pub fn tick_stage_on_main(stage: StageBundle) -> i64 ! ArenaError {
    val u = stage.units[0]
    val skill = u.active_skill.get()?    // ✅ 全局表 owner_domain == main_domain 且 gen 匹配！
    val curve = skill.damage_curve.get()?
    return skill.cooldown_ms + (curve[0] as i64)
}
```

### 范式 2：自包含品牌宿主 `CompilationUnit` 连续节点数组 `arena(mut, 'a) []AstNode` + 跨线程流水线移交

```jenny
pub struct AstNode {
    pub kind: i64
    pub text: arena('a) str
    pub children: arena(mut, 'a) []AstNode   // ✅ 连续存储的平凡 AstNode 可写动态数组（无需二次指针间接！）
    pub inferred_type: i64
}

pub struct CompilationUnit {
    arena: BumpArena<'a>
    pub root: arena(mut, 'a) AstNode
} // 品牌 'a 在宿主体内存在性封闭，CompilationUnit 满足 Send！

// 外部独立辅助函数：直接通过形参 arena(mut, 'a) AstNode 声明品牌参数 'a，无需传 BumpArena<'a>
pub fn annotate_types(n: arena(mut, 'a) AstNode, ty: i64) -> void {
    n.inferred_type = ty                     // ✅ 品牌静态证明存活且非空，直接免检写入！
    var i: isize = 0
    while i < n.children.len() {
        n.children[i].inferred_type = ty     // ✅ 直接沿连续数组下标原地回填字段！
        annotate_types(n.children[i], ty)
        i = i + 1
    }
}

// 线程 1（Parser）构建 AST 后移交给线程 2（TypeChecker）原地回填类型：
pub fn run_typecheck_on_worker2(mut unit: CompilationUnit) -> CompilationUnit {
    annotate_types(unit.root, 42)
    return own unit                          // ✅ 继续移交给下一阶段线程（Codegen）
}
```

---

## 7. 跨卷落地清单与实施阶段评估

### 7.1 建议合入时机：**阶段 2 `S2.3`（Arena 实现）开工前**
- 目前编译器与 `jrt` 尚未实现 `S2.3`（`next/04` Arena 与 `ArenaTable`）。在 `S2.3` 开工前将本提案与 `P-07 §3.3` / `P-20 §6.3` 同批并入规范，可使 `S2.3` 直接按全局 `ArenaTable` + `owner_domain` 状态机 + `arena(mut) []T` 一次实现到位，零返工。

### 7.2 跨卷同批修改点清单
1. **`next/04_arena.md`**：
   - §0.1 第 14、28、29 条及 §3.2：将“每个执行载体一张 `ArenaTable`”更新为“进程级全局 `ArenaTable`，表项含 `{ gen, owner_domain, borrow, pending, pending_head }`”；
   - §1.2 & §5.1：补充 `arena(mut) []T` / `arena(mut, 'a) []T`（24B）以及 `a.alloc_slice_fill(n, fill)` / `a.alloc_slice(src)`，明确 `arena []T` / `arena(mut) []T` 直接支持下标读写、`s[i..j]` 子切片与 `for x in s` 值拷贝迭代，禁止窄化为普通 `[]T` 视图（`E0325`），保持不变式 I 与引理 L；
   - §4.1：`x.get()` / `get_opt()` / `get_mut()` 校验条件更新为 `entry.owner_domain == current_domain && entry.gen == x.gen`；
   - §4.4 & §0.1 第 23 条：放宽函数形参品牌声明，允许 `arena('a) T` / `arena(mut, 'a) T` / `arena('a) str` / `arena('a) []T` / `arena(mut, 'a) []T` 直接引入函数品牌参数 `'a`；
   - §7：将“域私有 `!Send`”更新为“`Send ∧ ¬Sync`：支持跨线程 `own` 移交所有权（两阶段握手：发送端检查 `borrow == 0` 置 `UNBOUND`，接收端认领 `owner_domain = current_domain`；禁止跨线程边界单独捕获未封闭的自由品牌 `'a`）”。
2. **`next/01_traits_and_generics.md` §4.3 & `compiler/src/verify/predicates.ts`**：
   - 将 `BumpArena`、`BumpArena<'a>`、`arena T`、`arena(mut) T`、`arena('a) T`、`arena(mut, 'a) T`、`arena str`、`arena []T`、`arena(mut) []T`、`arena(mut, 'a) []T` 的 `DomainBound` 改为 `false`，`Send` 改为 `true`（容器/指针元素递归要求 `T: Send`），`Sync` 保持 `false`。
3. **`next/10_builtins_registry.md`**：
   - 登记 `BumpArena` / `BumpArena<'a>` 的 `alloc_slice`、`alloc_slice_fill` 以及 `arena []T` / `arena(mut) []T` 的 `len`、`get`、`get_mut`。
4. **`core/00_memory_model.md` §7.1 & `core/05_storage_classes.md` §6**：
   - 同步更新 Arena 域亲和描述（从“终身绑定创建载体 `!Send`”更新为“单时刻单载体独占归属，支持 `borrow == 0` 前提下跨线程移交所有权 `Send`”）。
5. **`runtime/03_arena_and_handle_rt.md`**：
   - 同步更新 `JnArenaEntry` 结构体定义、`__jn_arena_pre_send` / `__jn_arena_post_recv` 原语及两级分段全局表设计。
6. **回测语料**：
   - 更新 `W3_cross_domain_composition.md` / `W4_concurrency_storage.md` 中涉及 `BumpArena` `Send` 判定的期望（`shared(mutex)` 持 `Document` / `BumpArena` 放行，`shared(readonly)` 因 `¬Sync` 仍报 `E0704`），并新增跨线程移交成功、移交后原线程残留 `arena T` 调 `get()` 得 `Invalid`、移交时 `borrow != 0` 报 `RUNTIME_BORROW_VIOLATION`、以及 `alloc_slice_fill` + `arena(mut) []T` 原地回填的正反例。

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

> **更正（2026-11-02，[39 号](../tests/39_arena_alias_write_rederivation.md)）**：§4.2 的“标签撕裂”和下面引用的类型混淆都不成立。`arena(mut) []T` 取只读视图不是内存安全问题，是策略选择。A3 的 Blocker 依据改为“推翻已复审规则且未说明互操作代价”；切片模型的三个选项见 39 号 §3.4。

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
