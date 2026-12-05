# 运行期设计 · 03：分块 Arena、代际句柄表与运行期借用守卫运行时（Arena, Handle & Runtime Borrow）

> **所属分卷**：`RT-Vol.3`（覆盖 `RT-06` 分块 `BumpArena` 与 Arena 校验表、`RT-07` 统一代际句柄表与 `rcheck` 借用表）
> **状态**：草案 v1（2026-10-30）
> **关联语言规范**：[`../next/04_arena.md`](../reference/11_arena_domain.md)、[`../next/05_handle_and_runtime_borrow.md`](../reference/12_handle_and_runtime_borrow.md)、[`../core/05_storage_classes.md`](../reference/07_storage_classes.md) §5–§7

---

## 1. `RT-06`：分块 `BumpArena` 与每载体 `ArenaTable` 运行时

### 1.1 数据结构设计（无独立堆控制块，8B 表项）

对应 [`next/04_arena.md`](../reference/11_arena_domain.md) 拍板设计：Arena 元数据内嵌于首块（First Chunk）头部，域销毁后仅在当前执行载体的 `ArenaTable` 中保留 8 字节槽位 `{ gen: u32, readers: u32 }`：

```c
#define JN_GEN_SATURATED ((uint32_t)0xFFFFFFFEu) // 饱和退役水位（0xFFFFFFFF 留作 null 空位）

typedef struct jn_arena_slot {
    uint32_t gen;             // 当前代际号（销毁时 gen++；达 JN_GEN_SATURATED 永久退役该槽位）
    uint32_t readers;         // KR 派生视图读者计数（销毁前必须为 0）
    struct jn_arena_chunk* head_chunk; // 指向当前活跃块（已销毁时为 NULL）
} jn_arena_slot_t;

typedef struct jn_arena_chunk {
    struct jn_arena_chunk* prev; // 指向前一块（供销毁时链式归还）
    size_t cap;                  // 本块总容量
    size_t offset;               // 当前 bump 分配偏移
    // 紧随其后为 8B/16B 对齐的数据区 uint8_t data[]
} jn_arena_chunk_t;
```

### 1.2 `arena T` 解引用校验与 `KR` 读者计数守卫（对应 [`core/05`](../reference/07_storage_classes.md)）

1. **`arena T` 动态校验**（`P-35`，2026-11-24 拍板，`S2.3-1b` 落地移除品牌）：
   * 物理表示为 `{ idx: u32, gen: u32, obj: T* }`（64 位 16B / 32 位 12B；`idx == UINT32_MAX` 为 `null`）；`arena str` / `arena []T` / `arena(mut) []T` 为 `{ idx: u32, gen: u32, ptr, len }`（64 位 24B / 32 位 16B）；
   * 在 `p.get()` 或解引用点：检验 `idx < table.len && table.slots[idx].gen == p.gen && table.slots[idx].head_chunk != NULL`，失配返回空/错误（`ArenaError.Invalid`）。
2. **`KR` 读者计数守卫与三步销毁协议**：
   * 当从非平凡 `arena T` 对象派生局部视图（如 `arena str` 借出 `str`）时，入口执行 `slot->readers++`（检出达到 `UINT32_MAX` 时触发 `REFCOUNT_OVERFLOW`），视图借用区间结束（或拆栈）时执行 `slot->readers--`；
   * **`__jn_arena_destroy(idx, gen)` 三步协议**：
     1. **第一步（校验无残留借用）**：若 `slot->readers != 0`，立即触发致命/可恢复故障 `ARENA_BORROW_VIOLATION`；
     2. **第二步（代际推进或饱和退役）**：若 `slot->gen < JN_GEN_SATURATED`，`slot->gen++` 并可将 `idx` 推入空闲槽链表复用；若 `slot->gen == JN_GEN_SATURATED`，该槽位永久退役（不再进空闲链表，彻底阻断代际回绕 ABA！）；
     3. **第三步（批量释放块）**：沿 `head_chunk->prev` 链表逐块调用 `__jn_free`（因 `ArenaStorable` 强制 `¬NeedsDrop ∧ ¬GcTrace`，无需运行任何元素析构函数！）。

---

## 2. `RT-07`：统一代际句柄表（`HandleTable`）与 `rcheck` 借用表

### 2.1 每域统一 `HandleTable` 状态机（对应 [`next/05`](../reference/12_handle_and_runtime_borrow.md)）

主柄 `handle(own) T` 与弱柄 `handle T` 同为固定 8 字节 `{ idx: u32, gen: u32 }`（`idx == UINT32_MAX` 表示 `null`；2026-11-12 P-20 并入：主柄 `UniqueMove ∧ NeedsDrop` 是表项与对象的唯一所有者，弱柄 `TrivialCopy` 只观察；`invalidate()` 已删除，销毁走主柄析构，见下）。每个执行域维护一张跨类型共享的 `HandleTable`：

```c
typedef struct jn_handle_entry {
    void*    ptr;       // 指向单独分配的对象（对象释放后为 NULL；Deferred 时仍保留）
    uint32_t gen;       // 代际号（饱和至 JN_GEN_SATURATED 即退役槽位）
    uint32_t type_id;   // 低 32 位类型标识（供跨类型槽位复用后的类型安全校验）
    int32_t  borrow;    // 0: 空闲 | >0: 活跃读守卫数 | -1: 活跃写守卫独占 | INT32_MIN: Drained/正在销毁
    uint8_t  state;     // Free | Live | Deferred（P-20：主柄已析构、guard 未归还，gen 已递增，对象保留）
} jn_handle_entry_t;
```

* **`get(h)`（读守卫获取）**：
  1. 校验 `idx < len && entry.gen == h.gen && entry.ptr != NULL && entry.type_id == expected_type_id`，否则返回 `err(HandleError.Invalid)`；
  2. 校验 `entry.borrow >= 0`，若 `entry.borrow < 0`（正被写锁定）则返回 `err(HandleError.Borrowed)`；
  3. `entry.borrow++`，返回指向 `entry.ptr` 的只读借用守卫 `borrow T`（守卫死亡时 `entry.borrow--`）。
* **`get_mut(h)`（写守卫获取）**：
  1. 同上校验有效性；
  2. 校验 `entry.borrow == 0`，若 `entry.borrow != 0` 则返回 `err(HandleError.Borrowed)`；
  3. 置 `entry.borrow = -1`，返回可写守卫 `borrow(mut) T`（守卫死亡时恢复 `entry.borrow = 0`）。
* **`weak(h_own)`**：只复制 `{ idx, gen }`，不访问表项；`is_borrowed(h)`：主柄返回 `entry.borrow != 0`，弱柄先按 C15 校验，有效且 `borrow != 0` 为真，空 / 失效为假。
* **`release_owner(h_own)`（主柄析构 / `drop h`，P-20 取代 `invalidate(h)`）**：`null`（`idx == UINT32_MAX`）为空操作；否则
  1. **`entry.borrow == 0`**：置 `entry.borrow = INT32_MIN`（防止析构函数重入访问同一句柄），取出 `void* p = entry.ptr; entry.ptr = NULL`，推进 `entry.gen`（饱和则永久退役，否则槽位归还 freelist），随后调用 `drop_fn(p)` 并释放内存；
  2. **`entry.borrow != 0`**：推进 `entry.gen`，`entry.state = Deferred`，**不析构、不释放对象、不入 freelist**，记录轻微级事件 `HANDLE_DESTROY_WITH_LIVE_GUARD`（析构点、`{ idx, gen }`、各存活 guard 的加锁点位与 `@safe` 申明；严格模式按可恢复级处理）；
  3. **最后一个 guard 归还**（`entry.borrow` 归零，`state == Deferred`）：在归还点同步执行第 1 款的析构与释放；每个对象恰好析构一次。
  析构不返回错误，没有 `Borrowed` 失败路径。
* **域退出检查**（next/05 §2.2.1）：句柄表进入 `Destroying`，所有占用表项（含 `Deferred`）构成工作集，按表项序号升序处理：`borrow == 0` 则析构并释放；`borrow != 0`（合法程序中不可达，防御分支）则 `gen++`、移出工作集、**不析构**并记录轻微级事件 `HANDLE_DESTROY_WITH_LIVE_GUARD`，不做延后析构；`Destroying` 中 guard 归还只减计数、不触发析构。工作集清空后进入 `Drained`：`get` / `get_mut` 返回 `HandleError.Invalid`，`==` 判全部弱柄相等，`is_borrowed` 为 `false`，`weak` 只复制 `{ idx, gen }`；表头保留到域结束第 7 步（next/03 §12）。

### 2.2 `rcheck(x) { ... }` 普通对象动态借用计数表与统一 `borrow T` 守卫设计

对应 [`next/05_handle_and_runtime_borrow.md`](../reference/12_handle_and_runtime_borrow.md) §4–§7 的拍板规则：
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

对于非纯局部栈槽（如 `heap T` 对象、容器内部缓冲区或经参数传入可能存在别名的根对象），每个执行载体（主线程、`SyncContext`、以及 `WorkStealing` 下的**每个 Worker 线程独立一张**，[`next/05`](../reference/12_handle_and_runtime_borrow.md) §7 C-34）维护一张**单线程无锁开放寻址哈希表（Robin Hood Hashing）**：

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
     // 第一级（编译/链接期消除，next/05 §7 D-1）：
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
         __jn_fault_recoverable_ borrow_violation(hit->first_loc, op_loc);
     }
     ```

3. **守卫析构解锁：`__jn_rcheck_sidetable_dec_slot(uint32_t slot_idx)`**
   * 当 `borrow T` 离开作用域或执行 `drop g` 时，`entry->readers--`；
   * **归零即删（Sparse Invariant）**：一旦 `entry->readers == 0`，立即将该槽位从哈希索引中摘除，并递减 `tbl->active_entries--`；
   * 当最外层 `rcheck` 围栏退出时，`active_entries` 恢复为 `0`，后续所有代码自动回到第二级单指令短路快路径。
