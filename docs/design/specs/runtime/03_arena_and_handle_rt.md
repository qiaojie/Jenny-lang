# 运行期设计 · 03：全局分段 Arena 表、代际句柄表与运行期借用守卫运行时（Arena, Handle & Runtime Borrow）

> **所属分卷**：`RT-Vol.3`（覆盖 `RT-06` 进程级全局分段 `ArenaTable` 与 `BumpArena`、`RT-07` 统一代际句柄表与 `rcheck` 借用表）
> **状态**：✅ 已拍板冻结（v2.2，2026-12-06 随 [`P-12 v2.1`](../../archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md#81-拍板结论2026-12-06) 整案拍板；**2026-12-07 v2.2 留痕补充**：按用户拍板方案 A 在 §1.2 第 4 条明确零尺寸 Arena 单对象与非空零尺寸元素切片最小步进 `1B` 分配唯一地址及借用区间口径，对齐 [`P-01` §3.1](../../archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md) 与 `jrt` `arena_rt.ts`）
> **适用里程碑**：`v0.2` `M0.2.3`（`C99-1` 单线程同步 `libjenny_rt v1`；Arena 跨线程 `Send` 认领协议随 `v0.4` [`P-21 丙`](../../archive/v0.2-landed-proposals/arena_cross_thread_transfer_and_global_table_proposal.md) 落地）
> **关联语言规范**：[`R11`](./../reference/11_arena_domain.md)、[`R12`](./../reference/12_handle_and_runtime_borrow.md)、[`R07`](./../reference/07_storage_classes.md) §5–§7、[`R15` §4](../reference/15_diagnostics_registry.md)

---

## 1. `RT-06`：分块 `BumpArena`、首块四借用表与进程级全局分段 `ArenaTable`（对齐 [`R11`](../reference/11_arena_domain.md) 与 `arena_rt.ts`）

### 1.1 三层物理结构：可移动句柄 `BumpArena`、地址稳定首块头 `JnArenaHeader` 与全局表 `JnArenaEntry`

严格对齐 [`R11` §1.2–§3.2](../reference/11_arena_domain.md)（已移除早期每载体 8B 表项与已退役的 `ARENA_BORROW_VIOLATION`）：

```c
#define JN_DOMAIN_UNBOUND      0ULL
#define JN_IDX_NONE            0xFFFFFFFFu
#define JN_ARENA_GEN_SATURATED 0xFFFFFFFFu  // R11 §2/§3.2：胖指针以 idx == JN_IDX_NONE 编码 null，gen 满 32 位饱和至 UINT32_MAX 永久退役

// 1. 用户侧胖指针与唯一所有者句柄（64 位 16B / 24B；32 位 12B / 16B）
typedef struct JnArenaRef {
    uint32_t idx;    // 全局分段表项序号（JN_IDX_NONE 表示内建 null）
    uint32_t gen;    // 代际号
    void*    obj;    // 域内对象载荷首地址
} JnArenaRef;

typedef struct JnArenaSliceRef {
    uint32_t idx;
    uint32_t gen;
    void*    ptr;    // 指向切片首元素或字符串首字节
    size_t   len;    // 元素数（arena []T / arena(mut) []T）或 UTF-8 字节数（arena str）
} JnArenaSliceRef;

typedef struct BumpArena {
    struct JnArenaHeader* head; // 指向首块起始处稳定头部（移动 BumpArena 句柄不改变 head 地址与表项 idx）
    uint32_t              idx;
    uint32_t              gen;
} BumpArena;

// 2. 首块起始处稳定头部（内嵌分块游标与四张非原子活跃借用侧表，随块一并释放）
typedef struct JnArenaSliceInterval {
    uintptr_t lo;    // 起始字节地址
    uintptr_t hi;    // 结束字节地址 (lo + byte_len；空切片不入表)
} JnArenaSliceInterval;

typedef struct JnArenaHeader {
    uint8_t*             bump_ptr;
    uint8_t*             bump_limit;
    struct JnArenaChunk* tail_chunk;         // 分块链表尾（销毁时沿 prev 逐块 __jn_free，零元素钩子）
    // 四张活跃借用表（小容量内联，超阈值自动外扩小数组/小哈希表）：
    uint32_t             mut_count;          // active_muts: 单对象/单切片元素活跃可写借用首地址多重集
    void*                mut_inline[4];
    uint32_t             read_count;         // active_reads: 单对象/单切片元素活跃只读借用首地址表
    void*                read_inline[16];
    uint32_t             slice_read_count;   // active_slice_reads: 活跃只读切片/arena str 字节区间表
    JnArenaSliceInterval slice_read_inline[4];
    uint32_t             slice_mut_count;    // active_slice_muts (P-38 Q13): 活跃独占可变切片 s.get_mut()? 字节区间表
    JnArenaSliceInterval slice_mut_inline[4];
} JnArenaHeader;

// 3. 进程级全局分段表项（域销毁后唯一保留的元数据，按固定段懒分配永不搬移既有段；!JENNY_RT_SINGLE_THREADED 时段分配与全局空闲链带并发保护）
typedef struct JnArenaEntry {
    uint64_t       owner_domain; // 当前独占归属域 ID（64 位单调不回绕；v0.2 单线程恒为当前域 ID）
    uint32_t       gen;          // 代际号（销毁时 gen++，达 JN_ARENA_GEN_SATURATED 永久退役不回 freelist）
    uint32_t       borrow;       // 域级活跃借用总计数 KR（上限 UINT32_MAX，再递增报 BORROW_COUNT_OVERFLOW）
    uint32_t       pending;      // 1 = 销毁时 borrow > 0，延迟至 borrow 归零时释放 pending_head 分块链
    uint32_t       prev_owned;   // 当前载体活跃 Arena 侵入式双向链表前驱（供域退出第 7 步 O(残留数) 清理）
    uint32_t       next_owned;
    JnArenaHeader* head;         // 活跃期指向首块头；销毁后置 NULL
    JnArenaHeader* pending_head; // pending == 1 期间暂存待释放首块头
} JnArenaEntry;
```

### 1.2 三轨动态校验、双向区间求交与延迟释放协议（对齐 [`R11` §2/§4](../reference/11_arena_domain.md)）

1. **有效性三条件谓词**：任意访问首先检验 `ref.idx != JN_IDX_NONE && entry->owner_domain == current_domain && entry->gen == ref.gen && entry->head != NULL`。
2. **三轨失败与读写冲突分流（`P-35` + `P-38 Q13`）**：
   * **四表双向求交规则**：任何读入口须与 `active_muts` 及 `active_slice_muts`（字节区间 `[addr, addr + sz)` 求交）无重叠；任何写 / `get_mut` 入口须与全部四张表（`active_muts`、`active_reads`、`active_slice_reads`、`active_slice_muts`）均无重叠；`slice_read_count == 0 && slice_mut_count == 0` 时区间扫描 $O(1)$ 短路跳过；
   * **默认受检轨（`p.get()` / `p.get_mut()` / `p.set()` / `s.at()`）**：有效性失败返回 `err(ArenaError.Invalid)`；四表借用冲突返回 `err(ArenaError.Borrowed)`；
   * **可选轨（`p.get_opt()`）**：有效性失败或借用冲突统一返回 `null`；
   * **`@safe("...")` 直访轨（`*p` / `p.field` / `s[i]`）**：有效性失败立即抛**可恢复级故障 `ARENA_STALE_ACCESS`**（附逻辑点位与 `@safe` 申明位置）；四表借用冲突立即抛**可恢复级故障 `RUNTIME_BORROW_VIOLATION`**。
3. **`__jn_arena_drop(BumpArena* a)` 延迟释放销毁协议（无 panic 销毁）**：
   * **第一步（逻辑失效）**：从本域侵入式链表摘除；若 `entry->gen == JN_ARENA_GEN_SATURATED` 标为永久退役，否则 `entry->gen++`；`entry->head = NULL`（此后一切新访问均按 `gen` 失配立即失效）；
   * **第二步（立即释放 vs 延迟释放）**：
     - 若 **`entry->borrow == 0`**：立即沿 `head->tail_chunk` 逐块调用 `__jn_free`（`ArenaStorable` 保证零元素析构），未退役表项归还载体 LIFO 空闲表；
     - 若 **`entry->borrow > 0`**：置 `entry->pending = 1; entry->pending_head = head;` **暂不释放底层块、暂不归还 freelist**（已存活的派生切片/`str` 继续安全读取有效内存）；当最后一个活跃借用退出使 `entry->borrow` 递减至 `0` 且见 `entry->pending == 1` 时，当场释放 `pending_head` 全部分块并归还表项！
4. **零尺寸类型（ZST）身份与借用区间口径（`v2.2` 对齐 [`P-01` §3.1](../../archive/v0.2-landed-proposals/target_abi_and_32_64_layout_proposal.md) 与 `jrt`）**：
   * 单对象 `__jn_arena_alloc_obj(size == 0)` 与非空零尺寸元素切片 `__jn_arena_alloc_slice(count > 0, elem_size == 0)` 在块内按最小 `1B` 步进分配唯一地址，保证同域内两个零尺寸对象的 C15 身份判等 `z1 == z2` 为 `false`，且单对象/元素借用区间 `[obj, obj + max(sizeof(T), 1))` 与 `jrt`（`arena_rt.ts` 槽位身份）在默认轨 `ArenaError.Borrowed` 及 `@safe` 轨 `RUNTIME_BORROW_VIOLATION` 上完全零分叉（`__jn_arena_enter_borrow` 对 `OBJ_READ`/`OBJ_MUT` 传入的非零地址空区间 `[lo, lo)` 亦防御性归一化为 `[lo, lo + 1)`）；
   * 空切片（`count == 0`）与空串（`len == 0`）继续严格按 [`R11` §6.6](../reference/11_arena_domain.md) 不分配块内存、空区间 `[lo, lo)` 不冲突。

---

## 2. `RT-07`：统一代际句柄表（`HandleTable`）与 `rcheck` 借用表

### 2.1 每域统一 `HandleTable` 状态机（对齐 [`R12` §2.1–§2.2](../reference/12_handle_and_runtime_borrow.md)）

```c
#define JN_HANDLE_GEN_SATURATED   ((uint32_t)0xFFFFFFFFu) // R12 §2.2：空位编码在 idx == UINT32_MAX，gen 满 32 位达 UINT32_MAX 饱和永久退役
#define JN_HANDLE_BORROW_WRITER   ((uint32_t)0xFFFFFFFFu) // R12 §2.1：全 1 (UINT32_MAX) 表示独占写守卫持有中
#define JN_HANDLE_BORROW_READ_MAX ((uint32_t)0xFFFFFFFEu) // R12 §3.1 / R15 §4：读者数上限 u32::MAX - 1，再递增报 BORROW_COUNT_OVERFLOW
```

主柄 `handle(own) T` 与弱柄 `handle T` 同为固定 8 字节 `{ idx: u32, gen: u32 }`（`idx == UINT32_MAX` 表示 `null`；主柄 `UniqueMove ∧ NeedsDrop` 是表项与对象的唯一所有者，弱柄 `TrivialCopy` 只观察）。每个执行域维护一张跨类型共享的单域无锁 `HandleTable`（在启用 `cyclic` GC 时同步登记为第 5 类域级复合根，扫描 `Live` 与 `Deferred` 表项）：

```c
typedef struct jn_handle_entry {
    void*    ptr;       // 指向单独分配的对象（对象释放后为 NULL；Deferred 时仍保留）
    uint32_t gen;       // 代际号（饱和至 JN_HANDLE_GEN_SATURATED 即永久退役槽位，永不归还 freelist）
    uint32_t type_id;   // 低 32 位类型标识（供跨类型槽位复用后的类型安全校验）
    uint32_t borrow;    // 0: 空闲 | 1..0xFFFFFFFEu: 活跃读守卫数 | 0xFFFFFFFFu: 独占写守卫
    uint8_t  state;     // Free | Live | Deferred（P-20：主柄已析构、guard 未归还，gen 已递增，对象保留）
} jn_handle_entry_t;
```

* **`get(h)`（读守卫获取）**：
  1. 校验 `idx < len && entry.state != JN_HANDLE_FREE && entry.gen == h.gen && entry.ptr != NULL && entry.type_id == expected_type_id`（且域未 `Drained`），否则返回 `err(HandleError.Invalid)`；
  2. 校验 `entry.borrow != JN_HANDLE_BORROW_WRITER`，若正在被写锁定则返回 `err(HandleError.Borrowed)`；若 `entry.borrow == JN_HANDLE_BORROW_READ_MAX` 则触发可恢复级故障 `BORROW_COUNT_OVERFLOW`；
  3. `entry.borrow++`，返回指向 `entry.ptr` 的只读借用守卫 `borrow T`（守卫死亡时 `entry.borrow--`）。
* **`get_mut(h)`（写守卫获取）**：
  1. 同上校验有效性；
  2. 校验 `entry.borrow == 0u`，若 `entry.borrow != 0u` 则返回 `err(HandleError.Borrowed)`；
  3. 置 `entry.borrow = JN_HANDLE_BORROW_WRITER`，返回可写守卫 `borrow(mut) T`（守卫死亡时恢复 `entry.borrow = 0u`）。
* **`weak(h_own)`**：只复制 `{ idx, gen }`，不访问表项；`is_borrowed(h)`：主柄返回 `entry.borrow != 0u`，弱柄先按 C15 校验，有效且 `borrow != 0u` 为真，空 / 失效为假。
* **`__jn_handle_drop_owner(h_own)`（主柄析构 / `drop h`，P-20）**：`null`（`idx == UINT32_MAX`）为空操作；否则
  1. **`entry.borrow == 0u`**：先推进 `entry.gen`（若已达 `JN_HANDLE_GEN_SATURATED` 则标永久退役，否则槽位归还 freelist）并取出 `void* p = entry.ptr; entry.ptr = NULL; entry.state = JN_HANDLE_FREE;`（析构钩子内经弱柄副本重入访问同一槽位时因 `gen` 已递增且 `ptr == NULL` 必得 `Invalid`，天然防重入，对齐 `R12 §2.2` 第 7 条），随后调用 `drop_fn(p)` 并释放内存；
  2. **`entry.borrow != 0u`**：推进 `entry.gen`，`entry.state = Deferred`，**不析构、不释放对象、不入 freelist**，记录轻微级事件 `HANDLE_DESTROY_WITH_LIVE_GUARD`（析构点、`{ idx, gen }`、各存活 guard 的加锁点位与 `@safe` 申明；严格模式按可恢复级处理）；
  3. **最后一个 guard 归还**（`entry.borrow` 归零且 `state == Deferred`）：在归还点同步析构 `entry.ptr`、释放对象并（未饱和时）将表项归还 freelist；每个对象恰好析构一次。
  析构不返回错误，没有 `Borrowed` 失败路径。
* **域退出检查**（[`R12` §2.2.1](../reference/12_handle_and_runtime_borrow.md)）：句柄表进入 `Destroying`，所有占用表项（含 `Deferred`）构成工作集，按表项序号升序处理：`borrow == 0u` 则析构并释放；`borrow != 0u`（合法程序中不可达，防御分支）则 `gen++`、移出工作集、**不析构**并记录轻微级事件 `HANDLE_DESTROY_WITH_LIVE_GUARD`，不做延后析构；`Destroying` 中 guard 归还只减计数、不触发析构。工作集清空后进入 `Drained`：`get` / `get_mut` 返回 `HandleError.Invalid`，`==` 判全部弱柄相等，`is_borrowed` 为 `false`，`weak` 只复制 `{ idx, gen }`；表头保留到域结束第 7 步（[`R13` §10](../reference/13_gc_and_managed_heap.md)）。

### 2.2 `rcheck(x) { ... }` 普通对象动态借用计数表与统一 `borrow T` 守卫设计

对应 [`R12` §4–§6](../reference/12_handle_and_runtime_borrow.md) 的规则：
* `rcheck(x, ...) { ... }` 只产生**只读借用守卫 `borrow T`**（写借用 `borrow(mut) T` 仅由句柄（主柄或弱柄）的 `get_mut()` 产生，`rcheck` 内写 `borrow(mut) T` 报 `E0326`）；
* `rcheck` 产出的 `borrow T` **严禁逃逸出围栏块**（报 `E0227_RCHECK_GUARD_ESCAPES_FENCE`）；
* 读者与读者之间绝不冲突；运行期唯一需要拦截的是：**在 `borrow T` 存活期间，通过静态无法判明别名的路径对被借根对象执行了析构（`drop`）、所有权移动（`own`）或可变修改（`mut`）**（触发可恢复级故障 `RUNTIME_BORROW_VIOLATION`）。

#### 2.2.1 `borrow T` 守卫的 $2P$ 三通道同构物理表示（C14）

由于 `h.get()`（Handle 通道）与 `rcheck(x)`（栈槽通道 / 堆侧表通道）返回的是同一个类型 `borrow T`（可传入同一个接收 `borrow T` 的函数），`borrow T` 采用 **$2P$（64 位 16B / 32 位 8B）双字结构**，在 Word 0 存放直接数据指针（保证字段读取 `g.field` 零间接开销），在 Word 1 存放带 2-bit 通道标签的解锁令牌 `unlock_token`：

```c
// unlock_token 低 2 位通道标签：
#define JN_GUARD_TAG_STACK      ((uintptr_t)0x0u) // 0b00: 指向栈帧内编译期 uint32_t 计数槽指针
#define JN_GUARD_TAG_SIDETABLE  ((uintptr_t)0x1u) // 0b01: 指向域级稀疏侧表的 slot 索引 (slot_idx << 2) | 0x1
#define JN_GUARD_TAG_HANDLE_RD  ((uintptr_t)0x2u) // 0b10: HandleTable 读锁 (handle_idx << 2) | 0x2
#define JN_GUARD_TAG_HANDLE_WR  ((uintptr_t)0x3u) // 0b11: HandleTable 写锁 (handle_idx << 2) | 0x3 (仅 borrow(mut) T)

typedef struct jn_borrow_guard {
    void*     ptr;          // Word 0: 被借对象（或子字段）的直接内存地址，解引用零查表开销
    uintptr_t unlock_token; // Word 1: 解锁目标编码（0 表示已 Moved 失效）
} jn_borrow_guard_t;
```

* **解引用快路径**：访问 `g.field` 直接编译为 `((T*)g.ptr)->field`，与普通原生指针完全同速；
* **全出口统一解锁函数 `__jn_borrow_guard_drop(jn_borrow_guard_t* g)`**：
  ```c
  static inline void __jn_borrow_guard_drop(jn_borrow_guard_t* g) {
      uintptr_t tok = g->unlock_token;
      if (tok == 0) return; // 已 Moved 或已提前 drop g
      g->unlock_token = 0;
      switch (tok & 0x3u) {
          case JN_GUARD_TAG_STACK: {
              uint32_t* cnt_ptr = (uint32_t*)tok;
              (*cnt_ptr)--;
              break;
          }
          case JN_GUARD_TAG_SIDETABLE: {
              uint32_t slot_idx = (uint32_t)(tok >> 2);
              __jn_rcheck_sidetable_dec_slot(slot_idx);
              break;
          }
          case JN_GUARD_TAG_HANDLE_RD: {
              uint32_t h_idx = (uint32_t)(tok >> 2);
              __jn_handle_unlock_read(h_idx);
              break;
          }
          case JN_GUARD_TAG_HANDLE_WR: {
              uint32_t h_idx = (uint32_t)(tok >> 2);
              __jn_handle_unlock_write(h_idx);
              break;
          }
      }
  }
  ```

#### 2.2.2 域级稀疏动态借用侧表（`jn_rcheck_side_table_t`）的精确数据结构

对于非纯局部栈槽（如 `heap T` 对象、容器内部缓冲区或经参数传入可能存在别名的根对象），每个执行载体（主线程、`SyncContext`、以及 `WorkStealing` 下的**每个 Worker 线程独立一张**，[`R12` §6.2](../reference/12_handle_and_runtime_borrow.md)）维护一张**单线程无锁开放寻址哈希表（Robin Hood Hashing）**：

```c
#define JN_BORROW_COUNT_MAX ((uint32_t)0xFFFFFFFEu) // 读者数上限，再递增报 BORROW_COUNT_OVERFLOW

typedef struct jn_rcheck_entry {
    uintptr_t root_addr;    // 被借根对象的起始地址（0 表示空桶）
    uint32_t  readers;      // 当前活跃的 borrow T 守卫数（> 0；归 0 时立即从表中移除！）
    uint32_t  psl;          // Robin Hood 探测步长 (Probe Sequence Length)
    const char* first_loc;  // 首个活跃 guard 的源码加锁位置（如 "foo.jn:18:9"，供确定性故障报告）
} jn_rcheck_entry_t;

typedef struct jn_rcheck_side_table {
    uint32_t           active_entries; // 当前正在被借用的不同根对象总数（== 0 时写检查点 O(1) 零查表跳过！）
    uint32_t           cap;            // 桶容量（2 的幂，初始懒分配为 16）
    jn_rcheck_entry_t* buckets;        // 开放寻址桶数组
} jn_rcheck_side_table_t;
```

#### 2.2.3 三步生命周期协议：加锁、写检查点拦截、解锁归零即删

1. **取守卫加锁：`__jn_rcheck_acquire(uintptr_t root_addr, const char* loc) -> uint32_t slot_idx`**
   * 在 `rcheck(x) { val g: borrow T = ... }` 取守卫处调用；
   * 以 `hash_ptr(root_addr)` 在当前载体的 `side_table` 中查找或插入 `root_addr`：
     * 若已存在：检查 `entry->readers == JN_BORROW_COUNT_MAX`，若是则触发可恢复级故障 `BORROW_COUNT_OVERFLOW`；否则 `entry->readers++`；
     * 若不存在：插入新表项 `{ root_addr, readers = 1, psl, first_loc = loc }`，并递增 `side_table->active_entries++`；
   * 返回槽位编号，组装为 `unlock_token = (slot_idx << 2) | JN_GUARD_TAG_SIDETABLE`。
   * *(注：为防止侧表扩容（Rehash）改变 `slot_idx`，当 `active_entries` 触发扩容时，或采用稳定槽池 `entries[]` + 哈希索引数组 `index_buckets[]` 分离结构，使 `slot_idx` 在守卫存活期内恒定不变！)*

2. **写/移动/析构检查点拦截：`__jn_rcheck_assert_unborrowed(uintptr_t root_addr, const char* op_loc)`**
   * 在根对象类型 $T$ 的析构（`drop`）、`own` 移动或 `mut` 借用入口织入；
   * **两级零全民税快速短路（Zero-Tax Fast Path）**：
     ```c
     // 第一级（编译/链接期消除，R12 §6.2）：
     // 若全程序推导元数据表明类型 T 从未出现在任何模块的 rcheck(...) 清单中，
     // 链接期常量 __jn_rcheck_type_used_<TypeId> == 0，整段检查被编译器死代码消除！
     if (!__jn_rcheck_type_used_Foo) return;

     // 第二级（运行期空表 O(1) 短路）：
     // 只要当前执行载体此刻没有活跃的 rcheck 守卫（99.9% 的运行时间），单条判断即返回，不查哈希表！
     jn_rcheck_side_table_t* tbl = &__jn_tls_domain->rcheck_table;
     if (__builtin_expect(tbl->active_entries == 0, 1)) return;

     // 第三级（慢路径哈希探测）：
     jn_rcheck_entry_t* hit = __jn_rcheck_find(tbl, root_addr);
     if (__builtin_expect(hit != NULL && hit->readers > 0, 0)) {
         // 检出冲突！输出确定性源码点位（加锁点 hit->first_loc 与冲突点 op_loc，不用裸地址）
         __jn_fault_recoverable_borrow_violation(hit->first_loc, op_loc);
     }
     ```

3. **守卫析构解锁：`__jn_rcheck_sidetable_dec_slot(uint32_t slot_idx)`**
   * 当 `borrow T` 离开作用域或执行 `drop g` 时，`entry->readers--`；
   * **归零即删（Sparse Invariant）**：一旦 `entry->readers == 0`，立即将该槽位从哈希索引中摘除，并递减 `tbl->active_entries--`；
   * 当最外层 `rcheck` 围栏退出时，`active_entries` 恢复为 `0`，后续所有代码自动回到第二级单指令短路快路径。
