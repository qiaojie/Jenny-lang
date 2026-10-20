# Jenny 语言规范 —— 模块十六：全局句柄池确定性根计数 (`JnGcHandlePool`) 与 Immix 托管堆架构设计 (`Jenny-Immix GC`)

> **状态**：已定稿 (`v2.0-gc-arch`)  
> **核心突破**：彻底摒弃传统的“保守式调用栈扫描（Conservative Stack Scanning）”与沉重的“LLVM Shadow Stack”；确立 **“词法根与动态堆双态表示（Dual-Representation）”** 架构 —— **词法根区域（调用栈、`*in(...)` Arena、`static` 全局变量）直接持有指向全局句柄池（`JnGcHandlePool`）的引用计数根句柄 `root_rc`（或对栈上含 `^U` 的复合容器 `*B` / `Vec<^U>` 挂接零分配栈根链表 `g_composite_roots`），而所有堆内对象与容器缓冲区内部（`^A -> ^B`、`*B -> ^A`、`Vec<^A> -> ^A`）统一使用零引用计数的 8 字节裸对象地址直连并由 `trace_fn` 跨堆穿透追踪**。GC 启动时 **0% 盲目栈扫描**，仅从 `active_head` 与 `g_composite_roots` 出发即可完成 100% 精确图追踪（完美破除 `^A <-> ^B`、`^A <-> *B` 与 `^A <-> Vec<^A>` 全部同堆/跨堆死环）与 100% 无障碍移动整理。

---

## 1. 设计哲学：为什么采用“全局句柄池 RC + 跨堆直连追踪”？

在传统垃圾回收器设计中，如何找到“根集合（Roots）”一直存在两条有严重缺陷的老路：
1. **保守式栈扫描（如 Boehm GC / Nim / D）**：每次 GC 必须用 `setjmp` 倾倒寄存器并全量扫描调用栈 `[sp .. stack_bottom]`，不仅需要复杂的地址范围与魔数校验防伪指针误判，而且被栈指向的对象会被钉死（Pinned）无法移动整理；
2. **全量引用计数（如 Python / Swift ARC / Rust `Rc`）**：如果连堆内部的 `^A -> ^B` 或 `^A -> *B -> ^A` 边也使用引用计数，一旦遇到双向链表、父子互指树、动态邻接表（`^Node -> Vec<^Node> -> ^Node`）或跨堆互指（`^A -> *B -> ^A`），就会发生永久性环引用死锁内存泄漏，且图内部遍历与容器 `push/drop` 每次都要逐元素增减计数。

### Jenny 的正交破局：词法根引用计数（Lexical Root RC） $\times$ 跨堆裸指针精确追踪（Cross-Heap Tracing）

Jenny 洞察到一条铁律：**托管对象 `^A` 绝对不可能拥有一个调用栈帧或 `Arena`（`E0209` 静态禁止 Arena 指针逃逸入堆），因此只有词法栈（`Stack`）、`Arena` 与 `static` 全局变量才是真正的单向无环根（True Roots）！相反，原生独占堆 `*B` 与动态容器缓冲区 `Vec<^A>` 虽然在原生堆上，却可以被 `^A` 拥有（形成 `^A -> *B -> ^A` 或 `^A -> Vec<^A> -> ^A` 环路），因此 `*B` 与 `Vec<^A>` 属于堆图内部的可追踪边，绝不能对所含的 `^A` 增加 `root_rc`！**

为此，`Jenny-Immix` 将 `^T` 的物理表示严格按**「词法根 vs 堆内边」**一分为二：

```mermaid
flowchart LR
    subgraph TrueRoots["词法根区域 (调用栈 / Arena / static —— 绝不可能被 ^T 反向拥有)"]
        S1["栈变量 val n1: ^Node"]
        S2["栈变量 val n2: ^Node"]
        S3["栈上复合变量 var v: Vec<^Node>\n或 var b: *BoxWithGc\n(挂入栈上 g_composite_roots)"]
    end

    subgraph Pool["全局托管对象句柄池 (JnGcHandlePool)"]
        H0["Slot #0\nroot_rc = 2\nobj_ptr ─────────┐"]
    end

    subgraph HeapGraph["动态堆图区域 (Immix ^A 与 Native *B / Vec 内部全部存 8B 裸地址，0 root_rc!)"]
        ObjA["^Node A (handle_idx = 0)\nnext: Node* ──────────►\nbox_b: BoxB* ─────────┐"]
        ObjB["^Node B (handle_idx = NONE)\nprev: Node* ◄──────────"]
        NativeB["Native *BoxB / Vec<^Node>\nowner: NodeA* ────────►"]
        ObjA <--> ObjB
        ObjA --> NativeB
        NativeB --> ObjA
    end

    S1 & S2 --> H0
    H0 --> ObjA
    S3 -. "trace_fn 直连追踪" .-> ObjB
```

| 维度 | **词法根区域 (`Stack` / `Arena` / `static`)** | **堆图内部引用 (`^A` 字段、`*B` 字段、`Vec<^B>` 缓冲区)** |
| :--- | :--- | :--- |
| **物理存储表示** | • 直接 `^T` 变量：存 **`JnGcHandle`**（32 位槽位索引 `uint32_t`）<br>• 栈上含 `^U` 的复合变量（如局部 `Vec<^T>` 或局部 `*B`）：挂接栈内联节点 **`JnGcCompositeRoot`** | **直接对象地址 `B*`**（8 字节裸指针，直接指向 Immix 块内 `B` 的载荷） |
| **引用计数行为** | 仅直接 `^T` 根句柄维护 **`root_rc`**：<br>• 栈绑定拷贝 `val y = x`：`root_rc++`<br>• 离开栈作用域 `}`：`raii_weaver` 自动织入 `root_rc--`<br>• **默认借用传参 `foo(x)` / `foo(mut x)`：`0` 次加减！** | **0 引用计数、0 句柄槽位占用！**<br>• 写入 `a.next = b`、`box_b.owner = b` 或 `vec.push(b)` 直接写入 `b` 的 8B 物理裸地址，并将 `b` 的 `FLAG_HEAP_ESCAPED` 置 `1` |
| **解决的核心问题** | • **0% 盲目调用栈扫描**<br>• 当 `root_rc` 归零且未入图时，$O(1)$ 当场立即释放 | • **完美破除同堆死环（`^A <-> ^B`）与跨堆死环（`^A -> *B -> ^A`、`^A -> Vec<^A> -> ^A`）**<br>• `Vec<^T>.push` 零 RC 开销，`Vec<^T>.drop` 直接 $O(1)$ `free(buf)` 免百万次循环解引用 |

### 1.2 线程与逻辑串行域（`ThreadPinned` / `StrandSerial`）私有堆不变量
* **零原子开销与零跨线程 STW**：`JnGcHandlePool` 与 `JnImmixHeap` 实例为 **OS 线程（或 `SyncContext.StrandSerial` 逻辑串行域）私有**。因此，`root_rc++ / --`、空闲句柄弹出与 Immix 洞内碰撞分配全部使用**普通非原子指令**，且 `jn_immix_collect()` 仅在当前线程自身的 `effects [AllocGC]` 分配安全点同步触发，无需跨线程信号中断（Stop-The-World）。
* **跨线程并发边界（`!Send`）**：含可变字段的 `^T` 托管图静态标记为 `!Send`（禁止跨 `WorkStealing` 线程池直接共享，违者报 `E0704`）；跨线程通道发送须移交独占 `*T`、纯值 `T` 或深冻结快照。

### 1.3 为什么 `^T` 语法不拆分为 `rc` 与 `gc`（且不对堆内边维护 `heap_rc`）？

在设计演进中曾评估过：是否应当在创建时区分 `^in(rc) T` 与 `^in(gc) T`，或者对托管堆内部的边 `a.next = b` 也统一维护堆内引用计数 `heap_rc`（辅以周期性破环扫描）？经严格推演，**全量堆内引用计数（`heap_rc`）存在四大本质缺陷**，而通过单比特 `JN_GC_FLAG_HEAP_ESCAPED` 即可用**唯一统一的 `^T`** 同时兼顾 RC 与 GC 的全部优势：

1. **存活树内部节点与死环的局部状态同构性（无法免追踪破环）**：
   * 在一棵含 1,000,000 个节点的存活树/图中，只有根节点被栈变量直接持有（`root_rc == 1`），其余 **999,999 个存活内部节点全部满足 `root_rc == 0 && heap_rc == 1`**；
   * 而两个互相指向的死环节点 `gc1 <-> gc2` 在外部根断开后，其局部计数同样是 **`root_rc == 0 && heap_rc == 1`**！
   * 这意味着仅凭节点的局部引用计数，运行时根本无法区分“存活大树的内部节点”与“死环”，最终仍必须从 `root_rc > 0` 的根出发执行全图可达性追踪（或付出极高昂的 Bacon-Rajan 三色试探删除开销）。既然入图后终归要走可达性追踪，平时在堆内每次修改指针时维护 `heap_rc` 就纯属冗余开销。
2. **堆内写屏障膨胀与多级指针跳转（Pointer-Chasing）惩罚**：
   * 若堆内字段 `a.next` 也维护 `heap_rc`，每次执行 `a.next = b` 都必须先读取旧对象 `old = a.next`、将其 `heap_rc--`、判断是否为零并触发递归释放，再将 `b` 的 `heap_rc++`——原本 1 条机器指令的指针写入膨胀为 15+ 条带分支跳转的指令；若堆内字段存储句柄索引而非裸地址，遍历链表 `p = p.next.next` 每次跳转还会多出一层句柄表查表，缓存未命中率翻倍。
3. **巨型图级联释放（Cascading Drop）导致的延迟毛刺**：
   * 纯引用计数在释放一棵 50 万节点的树根时，会在业务主线程上同步递归触发 50 万次 `free()`，造成数毫秒至数十毫秒的硬卡顿；而 Immix 追踪回收对整块死掉的 64KB Block 仅需 $O(1)$ 位图清零即可瞬间复用。
4. **单一 `^T` 的自适应双路径（零二选一心智负担）**：
   * 程序员与 AI **无需在 `rc` 与 `gc` 之间做任何语法选择**，全语言只有一个 `^T`：
     * **未进图的 `^T`（`HEAP_ESCAPED == 0`）**：自动表现为 100% 确定性 RC，最后一个栈变量离开 `{}` 使 `root_rc == 0` 的瞬间**当场 $O(1)$ 立即释放**；
     * **进图的 `^T`（`HEAP_ESCAPED == 1`）**：堆内边零 RC 直接裸指针连接，失联子图与死环由 Immix 从 `active_head` 根表批量回收。

### 1.4 工业界与学术界成熟先例谱系 (`Industry & Academic Lineage`)

本模块的设计并非凭空生造，而是将过去 20 年工业界虚拟机与编程语言顶会（PLDI / OOPSLA）经过大规模生产验证的四大经典机制，针对 Jenny 的 **C99 原生编译后端**与**四级显式内存架构**做了正交组合：

| 核心机制 | 工业界 / 学术界直接对标先例 | 在 Jenny 中的工程落盘与裁剪收益 |
| :--- | :--- | :--- |
| **1. 外部句柄池 (`JnGcHandlePool`) + 堆内直接裸指针** | • **Google V8** (`v8::Local<T>` / `Persistent<T>` HandleScope)<br>• **JVM JNI** (`jobject` Local/Global Reference Table)<br>• **.NET CLR** (`GCHandle` Table) | C99 后端交由 `gcc`/`clang` 编译，硬件调用栈对运行时是黑盒（无 JIT Stack Map）。采用 V8/JNI 同款的“栈拿句柄、堆内拿直接指针”，是在不侵入 C 编译器栈帧的前提下实现 **0% 栈扫描 + 100% 对象可移动整理 + 堆内裸指针全速遍历** 的工业标准解。 |
| **2. 64KB 宏块 + 128B 行碰撞分配与机会主义疏散 (`>65%` 碎片才搬迁)** | • **Immix** (Blackburn & McKinley, ***PLDI 2008***，SIGPLAN 经典论文奖)<br>• **Scala Native** / **PyPy** / **MMTk** (OpenJDK/Ruby/Julia 收集器框架) | 99% 时间对象原地不动，直接在空闲洞（Holes）内以 CPU 碰撞指针（Bump Allocation，3 条指令）极速分配；仅对 `< 1%` 碎片率 $> 65\%$ 的块执行机会主义搬迁，吞吐量比传统 `malloc/free` 快 $5 \sim 10\times$。 |
| **3. 默认借用传参消除 80%+ 引用计数操作** | • **Lean 4** (Ullrich & de Moura, *Counting Immutable Beans*, ***IFL 2019***)<br>• **Swift ARC** (`@borrowed` 参数传递约定) | Jenny 函数参数默认即为只读借用（`x: ^T`），父栈帧在子函数调用期间天然保持 `root_rc >= 1`，因此函数传参 **0 次 `retain/release`**。 |
| **4. 边界 RC 当场释放 + `HEAP_ESCAPED` 粘性位 + Immix 追踪兜底** | • **Ulterior Reference Counting** (***OOPSLA 2003***)<br>• **RC-Immix** (Shahriyar et al., ***OOPSLA 2013***)<br>• **LXR** (Zhao, Blackburn & McKinley, ***PLDI 2022***)<br>• **CPython Untracked GC** / **Nim ORC** | 完整版 LXR (PLDI 2022) 需数万行并发写屏障缓冲日志来维护堆内 RC；而 Jenny 中 95% 对象已由 `T`（栈值）、`*T`（独占 Box）与 `*in(arena) T` 确定性消化，`^T` 仅占 `< 5%`。因此 Jenny 裁剪掉复杂的堆内 RC，仅用 **1-bit `HEAP_ESCAPED` 快路径 + 标准 Immix**（不到 800 行标准 C99），即可让未入图对象出作用域当场释放、入图对象零开销精确追踪。 |

---

## 2. 核心数据结构：全局句柄池 (`JnGcHandlePool`) 与 Immix 块-行拓扑

### 2.1 非搬迁分页式托管对象句柄池 (`JnGcHandlePool`)

为了彻底杜绝句柄池扩容时因 `realloc` 搬迁槽位数组导致外部持有的槽位地址悬垂，句柄池采用 **“32 位句柄索引 (`typedef uint32_t JnGcHandle`) + 非搬迁二级分页表 (`JnGcHandleSlot* pages[1024]`)”** 架构：每页固定分配 `4096` 个槽位（扩容时仅新增页指针，已有页物理地址永不改变），通过 `pages[h >> 12][h & 0xFFF]` 实现 $O(1)$ 无分支定位，并同时维护**活跃根双向链表（`active_head`）**与**空闲槽位单向链表（`free_head`）**：

```c
typedef uint32_t JnGcHandle;
#define JN_GC_HANDLE_NONE      0xFFFFFFFFU
#define JN_GC_HANDLE_IMMORTAL  0x80000000U  /* static 模块级静态根永生标志位 */
#define JN_GC_POOL_PAGE_SHIFT  12U          /* 每页 2^12 = 4096 槽位 */
#define JN_GC_POOL_PAGE_MASK   0xFFFU

typedef struct JnGcHandleSlot {
    void*    obj_ptr;      /* 指向 Immix 托管堆中对象的真实载荷地址 (对象移动时仅需更新此处!) */
    uint32_t root_rc;      /* 词法根持有计数 (仅限栈上直接 ^T 变量、Arena 清理槽位与 static 全局根) */
    uint32_t prev_active;  /* 活跃根双向链表前驱 (仅当 root_rc > 0 时有效) */
    uint32_t next_slot;    /* root_rc > 0 时为活跃根后继；root_rc == 0 时为空闲槽 freelist 后继 */
} JnGcHandleSlot;          /* 24 Bytes */

/* 针对栈上声明且内部传递性包含 ^U 的复合值/独占盒变量 (ContainsManaged(T) == true，如局部 Vec<^Node> 或局部 *BoxB)：
 * 零堆分配直接内联在当前 C 栈帧上，避免 *B / Vec<^Node> 增减 root_rc 引发 ^A <-> *B 跨堆死锁！ */
typedef void (*JnGcVisitFn)(void** slot_addr);
typedef void (*JnGcTraceFn)(void* obj_or_var, JnGcVisitFn visit);

typedef struct JnGcCompositeRoot {
    void*                     var_addr; /* 指向当前栈帧上的复合变量地址 (&v 或 &b) */
    JnGcTraceFn               trace_fn; /* 编译器为该复合类型生成的精确穿透追踪函数 */
    struct JnGcCompositeRoot* prev;     /* 指向外层栈帧的复合根节点 */
} JnGcCompositeRoot;

typedef struct JnGcHandlePool {
    JnGcHandleSlot*    pages[1024];      /* 非搬迁二级分页表 (最多 4,194,304 个并发外部根，扩容零搬迁) */
    uint32_t           page_count;       /* 已分配页数 */
    uint32_t           active_count;     /* 当前 root_rc > 0 的活跃外部根总数 */
    uint32_t           active_head;      /* 活跃根链表头索引 (GC 阶段一扫描起点 1) */
    uint32_t           free_head;        /* 空闲槽位链表头索引 (O(1) 分配新句柄) */
    JnGcCompositeRoot* composite_roots;  /* 栈上活跃复合根链表头 (GC 阶段一扫描起点 2) */
} JnGcHandlePool;

static inline JnGcHandleSlot* jn_gc_slot(JnGcHandle h) {
    return &g_handle_pool.pages[h >> JN_GC_POOL_PAGE_SHIFT][h & JN_GC_POOL_PAGE_MASK];
}
```

### 2.2 8 字节紧凑托管对象头 (`JnGcHeader`)

每个分配在 Immix 块内的托管对象，其有效载荷 `payload_ptr` 前方 `-8` 字节存放 `JnGcHeader`：

```c
#define JN_GC_FLAG_MARKED        0x01U  /* GC 追踪存活标记位 */
#define JN_GC_FLAG_HEAP_ESCAPED  0x02U  /* 该对象地址是否曾被写入任何堆内字段 (^A / *B / Vec<^U>) */
#define JN_GC_FLAG_FORWARDED     0x04U  /* 碎片整理期间已迁出至新地址 */

typedef struct JnGcHeader {
    uint32_t handle_idx;   /* 反向关联的全局句柄池槽位 (若当前仅在图内部存活无外部根，则为 JN_GC_HANDLE_NONE) */
    uint16_t type_idx;     /* 指向编译器生成的静态类型描述符表 g_jn_gc_type_table[type_idx] */
    uint8_t  line_span;    /* 占用的 128B Immix Lines 数量 (0xFF 表示位于 >8KB 大对象空间 LOS) */
    uint8_t  flags;        /* JN_GC_FLAG_* 位域 */
} JnGcHeader;              /* 精确 8 Bytes */
```

### 2.3 Immix 64KB 宏块 (`JnImmixBlock`) 与 128B 缓存行 (`Line`)
托管堆物理存储依然采用高效的 **64KB 宏块 $\times$ 512 个 128B 缓存行** 架构（超大对象 $>8\text{KB}$ 进入独立大对象链表 `LOS`）：
* 注意：由于不再需要保守式栈扫描，**块头不再需要维护 `obj_start_bitmap` 位图和 `pinned_count` 锚定计数**，块元数据进一步精简！

```c
typedef struct JnImmixBlock {
    uint16_t             live_lines;       /* 当前存活行数 (0..510) */
    uint8_t              state;            /* EMPTY / RECYCLABLE / FULL / EVAC_SOURCE */
    uint8_t              reserved;
    uint16_t             hole_line_cursor; /* 当前空闲洞起始行 */
    uint16_t             hole_line_limit;  /* 当前空闲洞结束行 */
    uint8_t*             bump_ptr;         /* 当前洞内字节级碰撞指针 */
    uint8_t*             bump_limit;       /* 当前洞内字节级上限指针 */
    struct JnImmixBlock* next;
    uint8_t              line_marks[512];  /* 每行 1B 标记：0 = Free, 1 = Live */
    /* Line 2..511: 对象存储区 */
} JnImmixBlock;
```

---

## 3. 句柄生命周期与编译器自动织入法则 (`mir/raii_weaver.ts`)

程序员和 AI 在编写 Jenny 代码时，只需像平时一样写 `^T`，编译器在底层自动区分**词法栈句柄操作**与**堆内（含 `^A`、`*B`、`Vec<^T>`）直连指针操作**：

### 3.1 四大基础操作的底层展开

#### 操作 1：在外部创建托管对象 (`val node = ^Node { id: 1, next: none }`)
1. 调用 `jn_immix_alloc(sizeof(Node), TYPE_IDX_Node)` 在当前空闲洞碰撞分配对象 `raw_ptr`；
2. 调用 `jn_gc_handle_alloc(raw_ptr)` 从 `JnGcHandlePool.free_head` 弹出槽位 `h`，设置 `slot[h].obj_ptr = raw_ptr`、`slot[h].root_rc = 1`、`hdr->handle_idx = h`，并将 `h` 插入 `active_head` 活跃根链表；
3. 在当前函数词法作用域退出处（`}`、`return`、`?` 分支），由 `mir/raii_weaver.ts` 自动织入 `jn_gc_handle_release(h)`。
* **栈上复合变量 (`ContainsManaged(T) == true`) 的零分配根注册**：若在栈上声明了内部传递性包含 `^U` 的非句柄复合变量（如 `var v: Vec<^Node>` 或 `var b: *BoxWithGc`，编译器静态判定 `ContainsManaged(T) == true`），`mir/raii_weaver.ts` 在声明处自动在栈上内联织入 `JnGcCompositeRoot __root_v = { &v, Vec_gc_ptr_trace, g_handle_pool.composite_roots }; g_handle_pool.composite_roots = &__root_v;`，并在作用域退出处织入 `g_handle_pool.composite_roots = __root_v.prev;`（若中途 `v` 或 `b` 通过 `own` 被移入堆对象，原栈槽清零，`trace_fn` 自动跳过空指针）。

#### 操作 2：函数传参借用优化与 `effects [AllocGC]` 安全点协同（`foo(node)` 零引用计数开销！）
* **利用 Jenny 默认只读借用与 `mut` 借用铁律**：
  * 当父函数调用 `inspect(node)` 时，父函数栈帧上的 `node` 句柄 `h` 在 `inspect` 执行全过程中必定保持 `root_rc >= 1`；
  * 因此，传参给默认借用形参 `n: ^Node` 或 `mut n: ^Node` 时，**完全不需要调用 `retain` / `release` 修改 `root_rc`**！
  * **按被调函数 `effects` 静态分级传参**：
    1. 若被调函数**不含 `effects [AllocGC]`**（纯计算/无 GC 安全点）：调用期间绝不可能触发 Immix 搬迁，编译器可直接在调用点解引用 `jn_gc_slot(h)->obj_ptr` 将裸指针 `Node* __restrict` 传入子函数，实现 0 间接寻址；
    2. 若被调函数**含有 `effects [AllocGC]`**：调用期间可能触发 GC 碎片整理搬迁对象，因此形参直接传递 32 位句柄索引 `JnGcHandle h`（依然 **0 次 `root_rc` 加减**；若中途发生搬迁，`jn_gc_slot(h)->obj_ptr` 被 GC 自动更新，子函数访问 100% 免疫地址失效！）。
  * 只有当发生以下 **3 种词法根所有权扩增/转移** 时，才操作句柄：
    1. **新建栈变量别名（`val n2 = node`）或存入 `*in(arena)` 区域**：调用 `jn_gc_handle_retain(h)` 执行 `jn_gc_slot(h)->root_rc++`；
    2. **显式移交（`consume(own node)` 或 `return node`）**：直接移交句柄索引 `h`，原变量置为 `Moved`（跳过当前作用域末尾的 `release`），**`root_rc` 不变（0 开销）**；
    3. **模块级 `static` 静态根初始化**：置位 `JN_GC_HANDLE_IMMORTAL` 常驻活跃根表，永不 `release`。

#### 操作 3：写入堆内字段或动态容器 (`parent.next = child` / `box_b.owner = child` / `vec.push(child)`)
* 托管对象 `^Node`、原生独占盒 `*BoxB` 以及动态容器 `Vec<^Node>` 在 C99 中的内部 `^U` 字段/元素槽位，**统一直接声明为 8 字节裸指针 `struct Node*`（而非 `JnGcHandle`，绝不增减 `root_rc`）**！
* 当执行 `parent.next = child`、`box_b.owner = child` 或 `vec.push(child)` 时，编译器生成：
  ```c
  Node* child_raw = (Node*)jn_gc_slot(child_h)->obj_ptr;
  jn_gc_hdr(child_raw)->flags |= JN_GC_FLAG_HEAP_ESCAPED; /* 粘性标记：该对象已进入堆图内部 */
  *target_field_or_elem_slot = child_raw;                 /* 直接存 8B 裸地址，root_rc 绝不增加! */
  ```
* **重大收益**：
  1. **彻底根除 `^A -> *B -> ^A` 与 `^Node -> Vec<^Node> -> ^Node` 跨堆环死锁**：因为 `*B` 和 `Vec<^Node>` 不持有 `root_rc`，一旦外部栈变量 `a` 离开作用域，`a` 的 `root_rc` 立即归零；
  2. **`Vec<^Node>` 零 RC 推入与 $O(1)$ 瞬时销毁**：`vec.push(child)` 无需 `retain`，`vec.drop()` 销毁含 100 万个 `^Node` 的数组时无需循环 100 万次递减计数，直接 1 条指令 `free(vec.buf)`！

#### 操作 4：从堆内字段或容器提取至外部栈变量（`jn_gc_handle_acquire_raw` 四大提升点全集）
* **纯链式只读穿透（如 `val x = parent.next.id` 或传给无 `AllocGC` 的纯函数）**：直接通过裸指针连续解引用 `parent_raw->next->id`，**0 句柄操作**；
* **跨越安全点的四大外部提取位置**：当堆内裸指针字段/元素（`parent.next`、`box_b.owner`、`vec.get(i)`）出现在以下任一位置时，编译器自动插入 `JnGcHandle h = jn_gc_handle_acquire_raw(raw_ptr)`：
  1. **绑定为局部栈变量**：`val cur = parent.next`；
  2. **模式匹配解构提取**：`if parent.next is some(child)` 或 `guard parent.next is some(child)`；
  3. **作为函数返回值**：`return parent.next`；
  4. **作为含 `effects [AllocGC]` 调用的接收者或实参**（如 `parent.next.realloc_and_count()`，调用返回后在语句末尾自动 `release`）。
* **严格保持 1:1 `handle_idx` 唯一槽位不变量**：`jn_gc_handle_acquire_raw` 首先检查 `hdr->handle_idx`：
  * 若 `!= JN_GC_HANDLE_NONE`，说明该对象已在句柄池中有唯一槽位，直接令 `jn_gc_slot(hdr->handle_idx)->root_rc++` 并复用返回该槽位；
  * 若 `== JN_GC_HANDLE_NONE`（说明它是外部根早已释放、仅靠图内部裸指针存活的节点），立即从 `free_head` $O(1)$ 分配新槽位并写回 `hdr->handle_idx = h`（`root_rc = 1`）！因此任何时刻**一个托管对象最多对应唯一一个 `handle_idx`**，疏散搬迁时仅需 $O(1)$ 单点回写！

---

### 3.2 关键快路径：未入图孤立对象的 $O(1)$ 当场确定性释放 (`Immediate Deterministic Reclaim`)

当外部变量离开作用域调用 `jn_gc_handle_release(h)` 使得 `slot[h].root_rc` 减为 `0` 时，运行时执行以下极速判断：

```c
static inline void jn_gc_handle_release(uint32_t h) {
    JnGcHandleSlot* slot = &g_handle_pool.slots[h];
    if (--slot->root_rc > 0) return;

    /* root_rc 已归零：首先将该槽位从 active_head 活跃根链表 O(1) 摘除并归还 free_head */
    void* obj = slot->obj_ptr;
    jn_gc_pool_unlink_active_and_free(h);

    JnGcHeader* hdr = jn_gc_hdr(obj);
    hdr->handle_idx = JN_GC_HANDLE_NONE;

    /* ⚡ 快路径：如果该对象从未被赋给任何堆内字段 (!(flags & HEAP_ESCAPED))，
     * 说明此时全宇宙 100% 没有任何指针指向它！无需等待 GC，当场立即终结并释放！ */
    if ((hdr->flags & JN_GC_FLAG_HEAP_ESCAPED) == 0) {
        const JnGcTypeDesc* desc = &g_jn_gc_type_table[hdr->type_idx];
        if (desc->finalize_fn != NULL) {
            desc->finalize_fn(obj); /* 立即释放内部持有的 *B 原生资源 */
        }
        jn_immix_free_immediate(obj, hdr->line_span);
    }
    /* 若 flags & HEAP_ESCAPED != 0，说明它曾进入堆图，留在 Immix 堆中由后续追踪 GC 处理 */
}
```
> **架构收益**：这意味着在 Jenny 中，即使程序员用 `^T` 分配了一个局部共享对象（只用栈变量传给几个子函数读了一下，没塞进复杂图结构），它在离开函数作用域的瞬间也会像 `*T` 一样 **100% 当场确定性释放，完全不产生 GC 垃圾**！

### 3.3 入图判定边界与对象全生命周期状态机 (`HEAP_ESCAPED` Lifecycle State Machine)

1. **编译期 100% 静态确定的入图判定准则**：
   * **不算入图（`HEAP_ESCAPED` 保持为 `0`）**：创建对象 `val b = ^Node { ... }`、赋给其他栈变量 `val b2 = b`（仅 `root_rc++`）、或借用传参 `foo(b)`（`0` 计数操作）。
   * **判定入图的唯一时刻（触发写屏障置 `HEAP_ESCAPED = 1`）**：当 `b` 被写入堆内字段或动态容器缓冲区（包括托管对象字段 `a.next = b`、原生独占盒字段 `box_b.owner = b`、或容器 `vec.push(b)`）时，编译器织入写屏障将 `b` 的 `JN_GC_FLAG_HEAP_ESCAPED` 粘性位置为 `1`，并直接写入 8 字节裸地址 `b_raw`（**绝不增加 `root_rc`**）。
2. **入图后词法栈句柄与堆内裸指针（含跨堆 `^A <-> *B`）的协同全生命周期流转表**：

| 阶段与事件 | `root_rc`<br>*(仅词法栈根)* | `hdr->handle_idx` | 堆内入边<br>*(如 `a.next` / `box_b.owner` / `vec[i]`)* | `HEAP_ESCAPED` | 运行时精确处理行为 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **1. 刚创建并在栈变量间传递** | $> 0$ | `#h` | 无 | `0` | 栈变量通过句柄 `#h` 访问，借用传参 `0` RC 波动 |
| **2. 未入图，最后栈变量离开 `{}`** | $\to 0$ | `NONE` | 无 | `0` | ⚡ **快路径：回收句柄 `#h` 并当场 $O(1)$ 执行 `finalize_fn` + 释放对象内存，无需等 GC** |
| **3. 写入 `a.next = b`、`box_b.owner = b` 或 `vec.push(b)` 进图** | $> 0$ | `#h` | 有 (`b_raw`) | 置为 `1` | 栈变量仍通过 `#h` 访问；堆内字段/容器存 8B 裸指针 `b_raw` 全速直连（**`root_rc` 不增加**） |
| **4. 进图后，所有直接栈变量离开 `{}`** | $\to 0$ | 置为 `NONE` | 有 (`b_raw`) | `1` | 仅将句柄 `#h` 从 `active_head` 摘除归还空闲池；**因 `HEAP_ESCAPED == 1` 不释放对象**，`b` 由存活根顺着 `trace_fn`（含穿透 `*B` / `Vec`）继续保活 |
| **5. 从图内重新读回栈变量 (`val s = a.next`)** | $\to 1$ (或 `++`) | 复用 `#h` 或新分 `#h2` | 有 (`b_raw`) | `1` | `jn_gc_handle_acquire_raw` 检查 `hdr->handle_idx`：若已有槽位则 `root_rc++` 复用；若为 `NONE` 则 $O(1)$ 新分槽位并写回 `hdr->handle_idx`，重新受根表保护 |
| **6. 跨堆环 `^A <-> *B` 或同堆环脱离栈根** | $0$ | `NONE` | 仅死环内部互指 | `1` | 下次 Immix GC 从 `active_head` 与 `composite_roots` 均追踪不到 `^A`，调用 `NodeA_finalize` 当场 `free(*B)`，随后批量回收 `^A`（**0 跨堆死锁泄漏**） |

---

## 4. 三阶段精确回收与 100% 无障碍碎片整理流水线 (`Collection & Compaction Pipeline`)

当托管图内部产生同堆死环（`^A <-> ^B`）、跨堆死环（`^A -> *B -> ^A` 或 `^A -> Vec<^A> -> ^A`）或脱离词法根的子图，使 Immix 分配达到水位线触发 `jn_immix_collect()` 时，收集流程变得空前简单高效：

```mermaid
sequenceDiagram
    participant Pool as 词法根池 (active_head + composite_roots)
    participant Mark as 跨堆精确标记器 (MarkStack)
    participant Immix as Immix 托管堆与终结器

    Note over Pool,Mark: [阶段一：精确词法根枚举 — O(active_roots)]<br/>0% 盲目调用栈扫描！
    Pool->>Mark: 1. 遍历 active_head 中 root_rc > 0 的直接 ^T 根槽位<br/>2. 遍历 composite_roots 中栈上活跃的 Vec<^T> / *B 复合根
    Note over Mark,Immix: [阶段二：跨堆直连裸指针穿透追踪 — O(live_graph)]
    Mark->>Immix: 弹出对象 obj，调用 trace_fn(obj, visit)<br/>顺着内部 ^B 裸指针及拥有的 *B / Vec<^B> 穿透递归标记可达节点与 128B Lines
    Note over Pool,Immix: [阶段三：死对象级联终结 (含破除 ^A<->*B 环) 与 100% 自由移动整理]
    Immix->>Immix: 1. 对未标记白对象 ^A 调用 finalize_fn(obj)，当场 free 其独占的 *B / Vec 缓冲区<br/>2. 若高碎片块需整理，将存活对象移至新地址 new_addr
    Immix->>Pool: 3. 若移动的对象 hdr->handle_idx != NONE，更新 slots[handle_idx].obj_ptr = new_addr；<br/>同时通过 visit(void** slot) 原地刷新 ^A / *B / Vec 内部的裸指针！
```

### 4.1 阶段一：从词法根池直接提取根集合 (`Exact Lexical Root Seeding`)
```c
static void jn_gc_seed_roots_from_pool(void) {
    /* 1. 扫描所有直接 ^T 栈/全局句柄根 */
    uint32_t curr = g_handle_pool.active_head;
    while (curr != JN_GC_HANDLE_NONE) {
        JnGcHandleSlot* slot = &g_handle_pool.slots[curr];
        if (slot->obj_ptr != NULL) {
            jn_gc_mark_object(slot->obj_ptr);
        }
        curr = slot->next_slot;
    }
    /* 2. 扫描当前栈帧上直接持有的 ContainsManaged(T) 复合根 (如栈局部变量 Vec<^Node> 或 *BoxB) */
    JnGcCompositeRoot* comp = g_handle_pool.composite_roots;
    while (comp != NULL) {
        if (comp->var_addr != NULL) {
            comp->trace_fn(comp->var_addr, jn_gc_visit_slot);
        }
        comp = comp->prev;
    }
}
```
* **性能对比**：无论调用栈有 100 层深、无论原生堆分配了 10GB 纯数据（`Vec<i64>`、`*Packet` 等 `ContainsManaged(T) == false` 的对象完全不入链）、无论有 10,000 个挂起协程，阶段一**只遍历 `active_head` 与 `composite_roots` 两条紧凑链表**（耗时 $< 100\text{ns}$）！

### 4.2 阶段二：跨堆直连裸指针穿透追踪 (`Exact Cross-Heap Tracing`)
从 `MarkStack` 弹出对象 `obj`，查表调用编译器自动生成的 `JnGcTypeDesc.trace_fn(obj, jn_gc_visit_slot)`：
* 若 `^A` 的字段是直接托管指针 `pub next: ^B?`，直接调用 `visit((void**)&self->next)`；
* 若 `^A` 的字段是内部含有 `^U` 的独占原生盒 `pub b: *BoxB` 或动态容器 `pub children: Vec<^Node>`（`ContainsManaged` 为真），编译器生成的 `NodeA_trace` **自动穿透调用 `BoxB_trace(self->b, visit)` 或 `Vec_gc_ptr_trace(&self->children, visit)`**，将所有可达 `^U` 对应的 `JnImmixBlock.line_marks[line .. line + span]` 置为 `1`。

### 4.3 阶段三：级联终结（破除 `^A <-> *B` 跨堆环）、行回收与 100% 无障碍移动整理 (`Sweep & Zero-Pinning Evacuation`)
1. **跨堆级联终结（`finalize_fn`）**：对所有未标记的死对象（包括同堆死环 `^A <-> ^B` 以及**跨堆死环 `^A -> *B -> ^A`、`^A -> Vec<^A> -> ^A`**），在回收其 Immix 行之前同步调用 `type_desc->finalize_fn(obj)`，按逆序自动释放其内部持有的所有非 GC 外部资源字段——包括对 `*B` 与 `Vec<^A>` 调用 `__B_destroy` / `Vec_drop` 归还原生堆内存，以及对 `String` 字段调用 `jn_str_release`（注：`*B` 与 `Vec<^A>` 内部存储的 `^U` 是零 RC 的 8B 裸指针，因此销毁 `*B` 和 `Vec<^A>` 时无需做任何句柄释放，直接 $O(1)$ `free` 原生内存块即可！）；
2. **100% 无障碍碎片整理（Zero-Pinning Defragmentation）**：
   * 在传统保守式 GC 中，被栈或原生容器指向的对象无法移动（Pinned）；
   * 而在本架构下，栈上直接变量持有 `JnGcHandle`，栈上复合变量与堆内 `*B` / `Vec<^U>` 的裸指针槽位 `void** slot_addr` 均由精确的 `trace_fn` 100% 掌握！
   * 因此，当某个高碎片块 `JN_BLOCK_EVAC_SOURCE` 中的存活对象 `obj` 需要被迁移到新地址 `new_addr` 时：
     1. **纯按位搬迁（0 RC 波动、旧址不触发 `finalize_fn`）**：直接 `memcpy(new_addr, obj, desc->obj_size)` 按位拷贝对象至目标块 `new_addr`（对象内部的 `String` 字段直接按 16B 原样搬移，**绝不调用 `jn_str_retain`，也不对旧地址 `obj` 调用 `finalize_fn`**）；
     2. 若 `hdr->handle_idx != JN_GC_HANDLE_NONE`，直接执行 **`g_handle_pool.slots[hdr->handle_idx].obj_ptr = new_addr`**；
     3. 通过 `visit(void** slot_addr)` 自动将堆内父对象 `^A`、独占盒 `*B` 或 `Vec<^U>` 数组内部的直接裸指针更新为 `*slot_addr = new_addr`！
     * **全堆 100% 的托管对象均可随时被移动整理，彻底消除内存碎片！**

---

## 5. 编译期静态防线与运行时协同总结

| 编号 | 规则名称 | 编译器/运行时机制 | 解决的安全与性能问题 |
| :---: | :--- | :--- | :--- |
| **1** | **外部句柄 RC + 内部直连指针** | 外部 `JnGcHandle` (`root_rc`) + 内部 `T*` 裸指针 | 彻底免除调用栈与原生堆扫描，同时免除图内部引用计数与环泄漏 |
| **2** | **借用传参零 RC 波动** | 默认传参 `x: T` / `mut x: T` 不触发 `retain/release` | 90% 函数调用 `0` 引用计数操作，性能与裸指针完全一致 |
| **3** | **未入图孤立对象当场释放** | `root_rc == 0 && !(flags & HEAP_ESCAPED)` 立即回收 | 非逃逸入图的 `^T` 离开作用域瞬间 $O(1)$ 释放，不产生 GC 负担 |
| **4** | **跨堆所有权隔离 (`E0208`)** | 禁止对 `^T` 内部的 `*U` 字段执行 `own` 移出 | 确保 `finalize_fn` 级联释放 `*U` 时 100% 无 Double-Free |
| **5** | **禁止阻塞资源进 GC (`E0213`)** | 含 `IO/Fs/Net/Sync` 副作用的 `drop` 禁止装入 `^T` | 确保 GC `finalize_fn` 100% 为纯内存操作，绝不阻塞或死锁 |
| **6** | **托管对象禁创视图 (`E0215`)** | 静态禁止从 `^T`（或含 `^U` 的结构体路径）直接创建任何 `IsView` 视图 | 彻底杜绝多别名 `b = a` 扩容修改绕过局部视图冻结，以及指向 Immix 堆内的裸指针跨越 GC 压缩安全点 |
