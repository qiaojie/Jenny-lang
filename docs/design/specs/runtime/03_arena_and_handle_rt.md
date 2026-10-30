# 运行期设计 · 03：分块 Arena、代际句柄表与运行期借用守卫运行时（Arena, Handle & Runtime Borrow）

> **所属分卷**：`RT-Vol.3`（覆盖 `RT-06` 分块 `BumpArena` 与 Arena 校验表、`RT-07` 统一代际句柄表与 `rcheck` 借用表）
> **状态**：草案 v1（2026-10-30）
> **关联语言规范**：[`../next/04_arena.md`](../next/04_arena.md)、[`../next/05_handle_and_runtime_borrow.md`](../next/05_handle_and_runtime_borrow.md)、[`../core/05_storage_classes.md`](../core/05_storage_classes.md) §5–§7

---

## 1. `RT-06`：分块 `BumpArena` 与每载体 `ArenaTable` 运行时

### 1.1 数据结构设计（无独立堆控制块，8B 表项）

对应 [`next/04_arena.md`](../next/04_arena.md) 拍板设计：Arena 元数据内嵌于首块（First Chunk）头部，域销毁后仅在当前执行载体的 `ArenaTable` 中保留 8 字节槽位 `{ gen: u32, readers: u32 }`：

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

### 1.2 `arena T` 解引用校验与 `KR` 读者计数守卫（对应 [`core/05`](../core/05_storage_classes.md)）

1. **无品牌 `arena T` 动态校验**：
   * 物理表示为 `{ idx: u32, gen: u32, obj: T* }`（64 位 16B / 32 位 12B；`idx == UINT32_MAX` 为 `null`）；
   * 在 `p.get()` 或解引用点：检验 `idx < table.len && table.slots[idx].gen == p.gen && table.slots[idx].head_chunk != NULL`，失配立即触发 `ARENA_STALE_ACCESS`（或返回空/错误）；
   * 带品牌 `arena('a) T` 在品牌作用域内由静态类型系统保证 `table.slots[idx].gen == p.gen`，免除运行期代际比对，但物理布局与 `arena T` 100% 位恒等（M-S2）。
2. **`KR` 读者计数守卫与三步销毁协议**：
   * 当从非平凡 `arena T` 对象派生局部视图（如 `arena str` 借出 `str`）时，入口执行 `slot->readers++`（检出达到 `UINT32_MAX` 时触发 `REFCOUNT_OVERFLOW`），视图借用区间结束（或拆栈）时执行 `slot->readers--`；
   * **`__jn_arena_destroy(idx, gen)` 三步协议**：
     1. **第一步（校验无残留借用）**：若 `slot->readers != 0`，立即触发致命/可恢复故障 `ARENA_BORROW_VIOLATION`；
     2. **第二步（代际推进或饱和退役）**：若 `slot->gen < JN_GEN_SATURATED`，`slot->gen++` 并可将 `idx` 推入空闲槽链表复用；若 `slot->gen == JN_GEN_SATURATED`，该槽位永久退役（不再进空闲链表，彻底阻断代际回绕 ABA！）；
     3. **第三步（批量释放块）**：沿 `head_chunk->prev` 链表逐块调用 `__jn_free`（因 `ArenaStorable` 强制 `¬NeedsDrop ∧ ¬GcTrace`，无需运行任何元素析构函数！）。

---

## 2. `RT-07`：统一代际句柄表（`HandleTable`）与 `rcheck` 借用表

### 2.1 每域统一 `HandleTable` 状态机（对应 [`next/05`](../next/05_handle_and_runtime_borrow.md)）

`handle T` 为固定 8 字节 `{ idx: u32, gen: u32 }`（`idx == UINT32_MAX` 表示 `null`）。每个执行域维护一张跨类型共享的 `HandleTable`：

```c
typedef struct jn_handle_entry {
    void*    ptr;       // 指向单独分配的对象（已 invalidate 时为 NULL）
    uint32_t gen;       // 代际号（饱和至 JN_GEN_SATURATED 即退役槽位）
    uint32_t type_id;   // 低 32 位类型标识（供跨类型槽位复用后的类型安全校验）
    int32_t  borrow;    // 0: 空闲 | >0: 活跃读守卫数 | -1: 活跃写守卫独占 | INT32_MIN: Drained/正在销毁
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
* **`invalidate(h)`（即时回收）**：
  1. 校验有效性与 `entry.borrow == 0`（若有活跃守卫则返回 `err(HandleError.Borrowed)`）；
  2. 置 `entry.borrow = INT32_MIN`（防止析构函数重入访问同一句柄！），取出 `void* p = entry.ptr; entry.ptr = NULL`；
  3. 推进 `entry.gen`（未饱和则回收槽位），随后调用对象的 `drop_fn(p)` 并释放内存。
* **域退出检查**：执行域销毁句柄表时，若发现任何槽位 `entry.borrow != 0`，立即 `abort`（`HANDLE_DOMAIN_TEARDOWN_VIOLATION`）。

### 2.2 `rcheck(x) { ... }` 普通对象动态借用计数表

对应 [`next/05`](../next/05_handle_and_runtime_borrow.md) 的 `rcheck` 围栏（已知 guard 不得逃逸出围栏块 `E0227`）：
* 在 `rcheck(x)` 入口，以根对象地址 `addr` 在当前域的轻量级开放寻址借用表 `BorrowSideTable` 中登记读计数 `count++`；
* 在围栏活跃期间，若通过别名路径触发了对 `addr` 的移动、析构或可变改写检查点，查表发现 `count > 0` 即触发故障 `RUNTIME_BORROW_VIOLATION`；
* 离开 `rcheck` 围栏块（含正常退出与拆栈）时递减计数，归零即移除表项。
