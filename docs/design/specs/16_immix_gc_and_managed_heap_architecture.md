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

| 维度 | **词法根区域 (`Stack` / `Async Frame` / `Arena` / `static`)** | **堆图与容器内部引用 (`^A` 字段、`*B` 字段、`Vec<^B>` / `HashMap` 缓冲区)** |
| :--- | :--- | :--- |
| **物理存储表示** | • 直接 `^T` 绑定：存 **`JnGcHandle`**（32 位槽位索引 `uint32_t`）<br>• 含 `^U` 的复合根宿主（栈局部变量、跨 `.await` 的 `<Fn>_Frame`、`BumpArena`、线程本地 `static`）：挂接双向链表节点 **`JnGcCompositeRoot`** | **全语言唯一统一表示：直接对象地址 `B*`**（8 字节裸指针，直接指向 Immix 块内 `B` 的载荷；无论该 `*B` 或 `Vec<^B>` 位于栈、Arena、`static` 还是 `^A` 内部，其内部槽位与 `push`/`drop` 代码 100% 相同！） |
| **引用计数行为** | 仅直接 `^T` 根句柄维护 **`root_rc`**：<br>• 栈绑定拷贝 `val y = x`：`root_rc++`<br>• 离开栈作用域 `}`：`raii_weaver` 自动织入 `root_rc--`<br>• **默认借用传参 `foo(x)` / `foo(mut x)`：`0` 次加减！** | **0 引用计数、0 句柄槽位占用！**<br>• 写入 `a.next = b`、`box_b.owner = b` 或 `vec.push(b)` 先将 `b` 的 `FLAG_HEAP_ESCAPED` 置 `1`，再直接写入 8B 物理裸地址 |
| **解决的核心问题** | • **0% 盲目调用栈扫描**<br>• 当 `root_rc` 归零且从未执行过堆内/容器写入（`HEAP_ESCAPED == 0`）时，$O(1)$ 当场立即释放 | • **完美破除同堆死环（`^A <-> ^B`）与跨堆死环（`^A -> *B -> ^A`、`^A -> Vec<^A> -> ^A`）**<br>• `Vec<^T>.push` 零 RC 开销，`Vec<^T>.drop` 直接 $O(1)$ `free(buf)` 免百万次循环解引用 |

### 1.2 逻辑堆域私有不变量（`ThreadPinned` / `StrandSerial`）与无条件 `!Send` 铁律 (`E0704`)
* **堆域绑定（`JnGcHeapDomain`）与零原子开销**：`JnGcHandlePool` 与 `JnImmixHeap` 统称为一个 **逻辑堆域实例 (`JnGcHeapDomain`)**，为单个 **`ThreadPinned` OS 线程**或单个 **`SyncContext.StrandSerial` 逻辑串行域**私有（当某条 OS 工作线程恢复执行某个 `StrandSerial` 纤程时，线程本地指针 `tls_gc_domain` 自动切换指向该 `StrandSerial` 的专属 `JnGcHeapDomain`）。因此，`root_rc++ / --`、空闲句柄弹出与 Immix 洞内碰撞分配全部使用**普通非原子指令**，且 `jn_immix_collect()` 仅在当前堆域自身的 `effects [AllocGC]` 分配安全点同步触发，无需跨线程信号中断（Stop-The-World）。
* **所有 `^T` 与 `ContainsManaged(T)` 类型无条件 `!Send`（`E0704`）**：因为 32 位句柄索引与 8B Immix 裸指针均严格绑定于所属的私有 `JnGcHeapDomain`，**所有 `^T` 类型及内部传递性包含 `^U` 的复合类型（无论字段是只读 `val` 还是可变 `var`）一律静态标记为无条件 `!Send`**（禁止跨 `WorkStealing` 多线程池通道发送或被跨线程任务捕获，违者静态报 **`E0704`**）；跨线程传递数据的唯一合法路径是移交不含 `^U` 的独占 `*T`、纯值 `T`（含不可变原子 RC 的 `String`）或深冻结纯值快照。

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
     * **仅在直接栈变量/函数间传递而未写入任何堆字段或容器的 `^T`（`HEAP_ESCAPED == 0`）**：自动表现为 100% 确定性 RC，最后一个栈变量离开 `{}` 使 `root_rc == 0` 的瞬间**当场 $O(1)$ 立即释放**；
     * **一旦写入堆字段或动态容器（`a.next = b`、`box_b.owner = b`、`vec.push(b)`，置 `HEAP_ESCAPED == 1`）**：内部边零 RC 裸指针直连，容器析构 $O(1)$ `free(buf)`，失联对象与死环由 Immix 水位线收集统一执行 `finalize_fn` 与块/行批量回收。

### 1.4 工业界与学术界成熟先例谱系 (`Industry & Academic Lineage`)

本模块的设计并非凭空生造，而是将过去 20 年工业界虚拟机与编程语言顶会（PLDI / OOPSLA）经过大规模生产验证的四大经典机制，针对 Jenny 的 **C99 原生编译后端**与**四级显式内存架构**做了正交组合：

| 核心机制 | 工业界 / 学术界直接对标先例 | 在 Jenny 中的工程落盘与裁剪收益 |
| :--- | :--- | :--- |
| **1. 外部句柄池 (`JnGcHandlePool`) + 堆内直接裸指针** | • **Google V8** (`v8::Local<T>` / `Persistent<T>` HandleScope)<br>• **JVM JNI** (`jobject` Local/Global Reference Table)<br>• **.NET CLR** (`GCHandle` Table) | C99 后端交由 `gcc`/`clang` 编译，硬件调用栈对运行时是黑盒（无 JIT Stack Map）。采用 V8/JNI 同款的“栈拿句柄、堆内拿直接指针”，是在不侵入 C 编译器栈帧的前提下实现 **0% 盲目栈扫描 + 块内对象 100% 可移动整理 + 堆内裸指针全速遍历** 的工业标准解。 |
| **2. 64KB 宏块 + 128B 行碰撞分配与机会主义疏散 (`>65%` 碎片才搬迁)** | • **Immix** (Blackburn & McKinley, ***PLDI 2008***，SIGPLAN 经典论文奖)<br>• **Scala Native** / **PyPy** / **MMTk** (OpenJDK/Ruby/Julia 收集器框架) | 99% 时间对象原地不动，直接在空闲洞（Holes）内以 CPU 碰撞指针（Bump Allocation，3 条指令）极速分配；仅对 `< 1%` 碎片率 $> 65\%$ 的块在标记遍历同时单趟执行机会主义搬迁，吞吐量比传统 `malloc/free` 快 $5 \sim 10\times$。 |
| **3. 默认借用传参消除 80%+ 引用计数操作** | • **Lean 4** (Ullrich & de Moura, *Counting Immutable Beans*, ***IFL 2019***)<br>• **Swift ARC** (`@borrowed` 参数传递约定) | Jenny 函数参数默认即为只读借用（`x: ^T`），父栈帧在子函数调用期间天然保持 `root_rc >= 1`，因此函数传参 **0 次 `retain/release`**。 |
| **4. 边界 RC 当场释放 + `HEAP_ESCAPED` 粘性位 + Immix 追踪兜底** | • **Ulterior Reference Counting** (***OOPSLA 2003***)<br>• **RC-Immix** (Shahriyar et al., ***OOPSLA 2013***)<br>• **LXR** (Zhao, Blackburn & McKinley, ***PLDI 2022***)<br>• **CPython Untracked GC** / **Nim ORC** | 完整版 LXR (PLDI 2022) 需数万行并发写屏障缓冲日志来维护堆内 RC；而 Jenny 中 95% 对象已由 `T`（栈值）、`*T`（独占 Box）与 `*in(arena) T` 确定性消化，`^T` 仅占 `< 5%`。因此 Jenny 裁剪掉复杂的堆内 RC，仅用 **1-bit `HEAP_ESCAPED` 快路径 + 标准 Immix**（不到 800 行标准 C99），即可让未入图对象出作用域当场释放、入图对象零开销精确追踪。 |

---

## 2. 核心数据结构：全局句柄池 (`JnGcHandlePool`) 与 Immix 块-行拓扑

### 2.1 非搬迁分页式托管对象句柄池 (`JnGcHandlePool`) 与双向复合根链表 (`JnGcCompositeRoot`)

为了彻底杜绝句柄池扩容时因 `realloc` 搬迁槽位数组导致外部持有的槽位地址悬垂，句柄池采用 **“纯 32 位槽位索引 (`typedef uint32_t JnGcHandle`) + 非搬迁二级分页表 (`JnGcHandleSlot* pages[1024]`)”** 架构：每页固定分配 `4096` 个槽位（扩容时仅新增页指针，已有页物理地址永不改变），通过 `pages[h >> 12][h & 0xFFF]` 实现 $O(1)$ 无分支定位（注意：永生标志 `JN_GC_RC_IMMORTAL` 存储在槽位内部的 `slot->root_rc` 字段而非句柄索引 `h` 上，确保 `h` 永远是纯净的页表下标），并同时维护**活跃根双向链表（`active_head`）**、**空闲槽位单向链表（`free_head`）**与**活跃复合根双向链表（`composite_roots`）**：

```c
typedef uint32_t JnGcHandle;
#define JN_GC_HANDLE_NONE      0xFFFFFFFFU
#define JN_GC_RC_IMMORTAL      0x80000000U  /* 存于 slot->root_rc 的静态根永生水位，绝不污染 JnGcHandle 索引位! */
#define JN_GC_POOL_PAGE_SHIFT  12U          /* 每页 2^12 = 4096 槽位 */
#define JN_GC_POOL_PAGE_MASK   0xFFFU

typedef struct JnGcHandleSlot {
    void*    obj_ptr;      /* 指向 Immix 托管堆中对象的真实载荷地址 (对象移动时仅需更新此处!) */
    uint32_t root_rc;      /* 词法根持有计数 (直接 ^T 栈/帧变量；static 根置为 JN_GC_RC_IMMORTAL) */
    uint32_t prev_active;  /* 活跃根双向链表前驱 (仅当 root_rc > 0 时有效) */
    uint32_t next_slot;    /* root_rc > 0 时为活跃根后继；root_rc == 0 时为空闲槽 freelist 后继 */
} JnGcHandleSlot;          /* 24 Bytes */

/* 针对栈帧、异步续体帧 <Fn>_Frame、BumpArena 或 static 中传递性包含 ^U 的复合宿主 (ContainsManaged(T) == true)：
 * 采用双向链表 (prev / next)，支持任意顺序 (含非 LIFO 提前 drop 或协程取消 ACTION_CANCEL) O(1) 摘除！ */
typedef void (*JnGcVisitFn)(void** slot_addr);
typedef void (*JnGcTraceFn)(void* obj_or_var, JnGcVisitFn visit);

typedef struct JnGcCompositeRoot {
    void*                     var_addr; /* 指向复合变量/帧/Arena 追踪表地址 (若提前 drop/own 移走则置 NULL) */
    JnGcTraceFn               trace_fn; /* 编译器为该复合宿主生成的精确穿透追踪函数 */
    struct JnGcCompositeRoot* prev;     /* 双向链表前驱 */
    struct JnGcCompositeRoot* next;     /* 双向链表后继 */
} JnGcCompositeRoot;

typedef struct JnGcHandlePool {
    JnGcHandleSlot*    pages[1024];      /* 非搬迁二级分页表 (最多 4,194,304 个并发根，扩容零搬迁) */
    uint32_t           page_count;       /* 已分配页数 */
    uint32_t           active_count;     /* 当前 root_rc > 0 的活跃句柄根总数 */
    uint32_t           active_head;      /* 活跃句柄根链表头索引 (GC 阶段一扫描起点 1) */
    uint32_t           free_head;        /* 空闲槽位链表头索引 (O(1) 分配新句柄) */
    JnGcCompositeRoot* composite_roots;  /* 活跃复合根双向链表头 (GC 阶段一扫描起点 2) */
} JnGcHandlePool;

static inline JnGcHandleSlot* jn_gc_slot(JnGcHandle h) {
    return &tls_gc_domain->handle_pool.pages[h >> JN_GC_POOL_PAGE_SHIFT][h & JN_GC_POOL_PAGE_MASK];
}
```

### 2.2 8 字节紧凑托管对象头 (`JnGcHeader`)、转发指针约定与大对象空间 (`LOS`)

每个分配在 Immix 块内（或大对象空间 `LOS`）的托管对象，其有效载荷 `payload_ptr` 前方 `-8` 字节存放 `JnGcHeader`（所有 Immix 对象的有效载荷最小按 8 字节对齐分配，即 $\text{alloc\_size} = \max(8, \text{align8}(\text{sizeof}(T)))$）：

```c
#define JN_GC_FLAG_MARKED        0x01U  /* GC 追踪存活标记位 (含 LOS 大对象存活标记) */
#define JN_GC_FLAG_HEAP_ESCAPED  0x02U  /* 粘性位：该对象是否曾被写入任何堆字段或容器 (^A / *B / Vec<^U>) */
#define JN_GC_FLAG_FORWARDED     0x04U  /* 碎片整理期间已迁出，旧载荷首 8 字节 *(void**)old_obj 存放 new_addr */
#define JN_GC_LOS_LINE_SPAN      0xFFU  /* 标识该对象位于 >8KB 独立大对象链表 (LOS) */

typedef struct JnGcHeader {
    uint32_t handle_idx;   /* 反向关联的全局句柄池槽位 (若当前仅在图内部存活无外部根，则为 JN_GC_HANDLE_NONE) */
    uint16_t type_idx;     /* 指向编译器生成的静态类型描述符表 g_jn_gc_type_table[type_idx] */
    uint8_t  line_span;    /* 占用的 128B Immix Lines 数量 (0xFF 表示位于 >8KB 大对象空间 LOS) */
    uint8_t  flags;        /* JN_GC_FLAG_* 位域 */
} JnGcHeader;              /* 精确 8 Bytes */
```
* **转发地址存储约定（Forwarding Pointer Storage）**：当高碎片块中的存活对象在单趟标记-疏散过程中被搬迁至 `new_addr` 时，运行时将 `old_obj` 头部的 `JN_GC_FLAG_FORWARDED` 置 `1`，并直接复用**旧载荷的起始 8 字节写入转发地址 `*(void**)old_obj = new_addr`**（被疏散源块在本次 GC 阶段二结束前绝不开放给碰撞分配，确保后续所有指向 `old_obj` 的入边在访问时均可 $O(1)$ 读取 `*(void**)old_obj` 完成自愈刷新）。
* **大对象空间（`LOS`，$> 8\text{KB}$，`line_span == 0xFF`）语义**：遵循标准 Immix / MMTk 工业实践，$> 8\text{KB}$ 的超大托管对象不在 64KB 宏块内切行，而是挂载于 `JnImmixHeap.los_head` 独立块链表。标记阶段直接置位 `hdr->flags |= JN_GC_FLAG_MARKED`（跳过 `line_marks`）；因独立成块不产生块内行碎片且拷贝 $> 8\text{KB}$ 内存收益为负，**LOS 对象按设计不参与 `memcpy` 疏散搬迁**，不可达时在阶段三清扫中直接触发 `finalize_fn` 并整块归还系统。

### 2.3 Immix 64KB 宏块 (`JnImmixBlock`) 与 128B 缓存行 (`Line`)
中小型托管对象（$\le 8\text{KB}$）物理存储采用 **64KB 宏块 $\times$ 512 个 128B 缓存行** 架构：
* 由于不再需要保守式栈扫描，**块头无需维护 `obj_start_bitmap` 位图和 `pinned_count` 锚定计数**，块内 100% 的对象均可在碎片整理时自由搬迁！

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

## 3. 句柄生命周期、四域复合根协议与编译器自动织入法则 (`mir/raii_weaver.ts`)

程序员和 AI 在编写 Jenny 代码时，只需像平时一样写 `^T`，编译器在底层自动区分**词法句柄操作**与**堆内/容器（含 `^A`、`*B`、`*in(arena) B`、`Vec<^T>`、`HashMap<K, ^V>`）直连裸指针操作**：

### 3.1 四大基础操作与四类复合根宿主协议

#### 操作 1：在外部创建托管对象 (`val node = ^Node { id: 1, next: none }`) 与四类复合根登记协议
1. 调用 `jn_immix_alloc(sizeof(Node), TYPE_IDX_Node)` 在当前空闲洞碰撞分配对象 `raw_ptr`；
2. 调用 `jn_gc_handle_alloc(raw_ptr)` 从 `JnGcHandlePool.free_head` 弹出槽位 `h`，设置 `jn_gc_slot(h)->obj_ptr = raw_ptr`、`jn_gc_slot(h)->root_rc = 1`、`hdr->handle_idx = h`，并将 `h` 插入 `active_head` 活跃根链表；
3. 在当前函数词法作用域退出处（`}`、`return`、`?` 分支），由 `mir/raii_weaver.ts` 自动织入 `jn_gc_handle_release(h)`。
* **四类复合根宿主 (`ContainsManaged(T) == true`) 的双向链表登记协议**：
  凡内部传递性包含 `^U` 的非直接句柄复合类型（如 `Vec<^Node>`、`HashMap<K, ^Node>`、`*BoxWithGc`），其内部 `^U` 槽位在全语言**任何宿主下均统一存 8B 裸指针 `U*`**，并按所处根宿主执行双向链表 `JnGcCompositeRoot` 登记：
  1. **同步 C 栈帧局部变量（如 `var v: Vec<^Node>`）**：
     * 声明时通过 `jn_gc_link_composite_root(&__root_v, &v, Vec_gc_ptr_trace)` 头插进入双向链表 `composite_roots`；
     * **支持非 LIFO 提前销毁与安全覆写**：若在中途执行 `v.drop()` 或 `own v` 移交，先把变量内部缓冲指针清零（`v.buf.ptr = NULL`）或调用双向链表摘除 `jn_gc_unlink_composite_root(&__root_v)`（通过 `prev/next` $O(1)$ 独立摘除当前节点，绝不误剪内层仍在活跃的其他复合根！）；在执行覆写 `v = rhs_expr` 期间，按三步协议在 `rhs_expr` 完全求值完毕后才清零并析构 `v` 的旧缓冲区，确保 `rhs_expr` 内部触发 GC 时旧缓冲区仍受追踪保护。
  2. **跨 `.await` 的可重定位异步续体帧 (`<Fn>_Frame`，见分卷 07)**：
     * 跨越 `.await` 挂起点的 `ContainsManaged` 局部变量存储在扁平状态机帧 `<Fn>_Frame` 内部（绝不指向挂起后即失效的 C 栈槽）；
     * `<Fn>_Frame` 自身内嵌一个 `JnGcCompositeRoot __frame_gc_root` 节点，绑定状态感知追踪函数 `<Fn>_Frame_trace(frame_ptr, visit)`（内部按 `switch (frame->__state)` 仅追踪当前挂起状态下存活的复合字段）；
     * 当 `<Fn>_Frame` 发生重定位搬迁时，同步更新 `__frame_gc_root.var_addr = new_frame_ptr`；当纤程正常结束或触发 `ACTION_CANCEL` 取消释放时，**必须先调用 `jn_gc_unlink_composite_root(&frame->__frame_gc_root)` 摘除根节点，再 `free` 内部缓冲区与续体帧**（且 `ContainsManaged` 局部变量作为 `!Send` 仅允许在 `ThreadPinned` 或同一 `StrandSerial` 堆域内恢复）。
  3. **`BumpArena` 区域宿主 (`*in(arena) T` / `Vec<^Node>.in_arena`)**：
     * 当在 `arena` 中分配满足 `ContainsManaged(T) == true` 的对象或容器时，编译器自动在 `arena` 内部碰撞分配一个 24B 追踪节点 `JnArenaGcTraceNode { obj_ptr, trace_fn, next }` 挂入 `arena.gc_trace_head`；
     * `BumpArena` 自身在首次挂载 `gc_trace_head` 时通过内嵌的 `JnGcCompositeRoot` 链入当前堆域的 `composite_roots`，并在 `arena.reset()` 或 `BumpArena_drop(&arena)` 时先 $O(1)$ 从 `composite_roots` 摘除再整块回拨/释放 Arena！
  4. **堆域级 `static` 复合变量**：在模块初始化时将静态 `JnGcCompositeRoot` 节点永久挂入当前堆域的 `composite_roots`。

#### 操作 2：函数传参借用优化、间接调用 ABI 与 `effects [AllocGC]` 安全点协同
* **利用 Jenny 默认只读借用与 `mut` 借用铁律**：
  * 当父函数调用 `inspect(node)` 时，父函数栈帧上的 `node` 句柄 `h` 在 `inspect` 执行全过程中必定保持 `root_rc >= 1`；
  * 因此，传参给默认借用形参 `n: ^Node` 或 `mut n: ^Node` 时，**完全不需要调用 `retain` / `release` 修改 `root_rc`**！
  * **按调用形态与被调函数 `effects` 静态分级传参**：
    1. **直接静态调用且被调函数不含 `effects [AllocGC]`**（纯计算/无 GC 安全点）：调用期间绝不可能触发 Immix 搬迁，编译器直接在调用点解引用 `jn_gc_slot(h)->obj_ptr` 将裸指针 `Node* __restrict` 传入子函数，实现 0 间接寻址；
    2. **直接静态调用且被调函数含有 `effects [AllocGC]`**：调用期间可能触发 GC 碎片整理搬迁对象，因此形参传递 32 位句柄索引 `JnGcHandle h`（依然 **0 次 `root_rc` 加减**；若中途发生搬迁，`jn_gc_slot(h)->obj_ptr` 被 GC 自动更新，子函数访问 100% 免疫地址失效！）；
    3. **间接调用（`fn` 函数指针）、`dyn Trait` 虚表调用与跨动态库热插拔边界（见分卷 13）保守句柄准则**：凡调用点无法在编译期静态锁定唯一具体函数体的调用（或特征方法契约上界未排除 `AllocGC`），**一律统一按传递 32 位 `JnGcHandle` 句柄索引生成 ABI**（若实参来自堆内裸指针字段，则在调用点织入语句级临时 `acquire/release`），杜绝热替换或动态分派实现触发 GC 导致裸指针悬垂。
  * 只有当发生以下 **3 种词法句柄根所有权扩增/转移** 时，才操作句柄槽位：
    1. **新建直接栈变量别名（`val n2 = node`）**：调用 `jn_gc_handle_retain(h)` 执行 `jn_gc_slot(h)->root_rc++`；
    2. **显式移交（`consume(own node)` 或 `return node`）**：直接移交句柄索引 `h`，原变量置为 `Moved`（跳过当前作用域末尾的 `release`），**`root_rc` 不变（0 开销）**；
    3. **模块级直接 `static` 根初始化**：将 `jn_gc_slot(h)->root_rc` 置为 `JN_GC_RC_IMMORTAL`（`0x80000000U`，保存在槽位内而非句柄索引 `h` 上），常驻 `active_head` 永不 `release`。

#### 操作 3：写入堆内字段或动态容器 (`parent.next = child` / `box_b.owner = child` / `vec.push(child)`)
* 托管对象 `^Node`、原生独占盒 `*BoxB`（含 `*in(arena) BoxB`）以及标准库容器 `Vec<^Node>` / `HashMap<K, ^Node>` 在 C99 中的内部 `^U` 字段/元素槽位，**全语言统一声明为 8 字节裸指针 `struct Node*`（而非 `JnGcHandle`，绝不增减 `root_rc`）**！
* **写屏障严格先后序铁律（先置粘性位、后释放临时源句柄）**：当执行赋值或容器写入（如 `v.push(^Node { ... })` 或 `v.push(own n)`）时，编译器生成的写屏障**必须在语句末尾释放源/临时句柄 `child_h` 之前**完成 `JN_GC_FLAG_HEAP_ESCAPED` 置位与裸指针写入：
  ```c
  Node* child_raw = (Node*)jn_gc_slot(child_h)->obj_ptr;
  jn_gc_hdr(child_raw)->flags |= JN_GC_FLAG_HEAP_ESCAPED; /* 1. 必须在 release(child_h) 前先置粘性位! */
  *target_field_or_elem_slot = child_raw;                 /* 2. 直接存 8B 裸地址，root_rc 绝不增加! */
  /* 3. 若 child_h 为右值临时对象或 own 移交句柄，在语句末尾安全调用 jn_gc_handle_release(child_h) */
  ```
* **重大收益与释放时机边界**：
  1. **彻底根除 `^A -> *B -> ^A` 与 `^Node -> Vec<^Node> -> ^Node` 跨堆环死锁**：因为 `*B` 和 `Vec<^Node>` 不持有 `root_rc`，一旦外部栈变量 `a` 离开作用域，`a` 的 `root_rc` 立即归零；
  2. **`Vec<^Node>` 全域统一代码与 $O(1)$ 瞬时销毁**：无论 `Vec<^Node>` 位于栈、Arena 还是 `^A` 内部，`vec.push(child)` 均无需 `retain`，`vec.drop()` 销毁含 100 万个 `^Node` 的数组时无需循环 100 万次递减计数，直接 1 条指令 `free(vec.buf)`（代价是已推入容器的 `^Node` 元素已置 `HEAP_ESCAPED = 1`，在 `vec.drop()` 后其自身的 `finalize_fn` 与行内存将在下一次 Immix 水位线收集时批量回收）。

#### 操作 4：从堆内字段或容器提取至外部栈变量（`jn_gc_handle_acquire_raw` 四大提升点全集）
* **纯链式只读穿透（如 `val x = parent.next.id` 或直接静态传给无 `AllocGC` 的纯函数）**：直接通过裸指针连续解引用 `parent_raw->next->id`，**0 句柄操作**；
* **跨越安全点的四大外部提取位置**：当堆内裸指针字段/元素（`parent.next`、`box_b.owner`、`vec.get(i)`）出现在以下任一位置时，编译器自动插入 `JnGcHandle h = jn_gc_handle_acquire_raw(raw_ptr)`：
  1. **绑定为局部栈变量**：`val cur = parent.next`；
  2. **模式匹配解构提取**：`if parent.next is some(child)` 或 `guard parent.next is some(child)`；
  3. **作为函数返回值**：`return parent.next`；
  4. **作为含 `effects [AllocGC]` 调用或间接调用的接收者/实参**（如 `parent.next.realloc_and_count()`，调用返回后在语句末尾自动 `release`）。
* **严格保持 1:1 `handle_idx` 唯一槽位不变量**：`jn_gc_handle_acquire_raw` 首先检查 `hdr->handle_idx`：
  * 若 `!= JN_GC_HANDLE_NONE`，说明该对象已在句柄池中有唯一槽位，直接令 `jn_gc_slot(hdr->handle_idx)->root_rc++` 并复用返回该槽位；
  * 若 `== JN_GC_HANDLE_NONE`（说明它是外部根早已释放、仅靠图内部裸指针存活的节点），立即从 `free_head` $O(1)$ 分配新槽位并写回 `hdr->handle_idx = h`（`root_rc = 1`）！因此任何时刻**一个托管对象最多对应唯一一个 `handle_idx`**，疏散搬迁时仅需 $O(1)$ 单点回写！

---

### 3.2 关键快路径：从未入图的孤立对象 $O(1)$ 当场确定性释放 (`Immediate Deterministic Reclaim`)

当外部栈变量离开作用域调用 `jn_gc_handle_release(h)` 使得 `jn_gc_slot(h)->root_rc` 减为 `0` 时，运行时执行以下极速判断：

```c
static inline void jn_gc_handle_release(JnGcHandle h) {
    JnGcHandleSlot* slot = jn_gc_slot(h);
    if (slot->root_rc >= JN_GC_RC_IMMORTAL) return; /* 静态永生根不递减 */
    if (--slot->root_rc > 0) return;

    /* root_rc 已归零：首先将该槽位从 active_head 活跃根链表 O(1) 摘除并归还 free_head */
    void* obj = slot->obj_ptr;
    jn_gc_pool_unlink_active_and_free(h);

    JnGcHeader* hdr = jn_gc_hdr(obj);
    hdr->handle_idx = JN_GC_HANDLE_NONE;

    /* ⚡ 快路径：如果该对象从未执行过操作 3 写入任何堆字段或容器 (!(flags & HEAP_ESCAPED))，
     * 说明此时全宇宙 100% 没有任何裸指针指向它！无需等待 GC，当场立即终结并释放！ */
    if ((hdr->flags & JN_GC_FLAG_HEAP_ESCAPED) == 0) {
        const JnGcTypeDesc* desc = &g_jn_gc_type_table[hdr->type_idx];
        if (desc->finalize_fn != NULL) {
            desc->finalize_fn(obj); /* 立即释放内部持有的 *B 原生资源 */
        }
        jn_immix_free_immediate(obj, hdr->line_span);
    }
    /* 若 flags & HEAP_ESCAPED != 0，说明它曾进入堆字段或容器，留在 Immix 堆中由后续水位线 GC 批量处理 */
}
```
> **架构收益边界**：这意味着凡是仅通过直接栈变量在函数间共享传递、从未执行过操作 3（未写入 `^A` 字段、`*B` 字段或 `Vec<^T>` 等容器）的孤立 `^T` 对象，在离开函数作用域的瞬间均会像 `*T` 一样 **100% 当场确定性执行 `finalize_fn` 并释放，完全不产生 GC 垃圾**；而一旦进入堆字段或容器（`HEAP_ESCAPED = 1`），则交由 Immix 水位线收集统一回收。

### 3.3 入图判定边界与对象全生命周期状态机 (`HEAP_ESCAPED` Lifecycle State Machine)

1. **编译期 100% 静态确定的入图判定准则**：
   * **不算入图（`HEAP_ESCAPED` 保持为 `0`）**：创建对象 `val b = ^Node { ... }`、赋给其他直接栈变量 `val b2 = b`（仅 `root_rc++`）、或借用传参 `foo(b)`（`0` 计数操作）。
   * **判定入图的全部触发点（触发写屏障置 `HEAP_ESCAPED = 1`）**：当 `b` 通过以下任一方式写入堆对象或复合容器时，编译器织入写屏障将 `b` 的 `JN_GC_FLAG_HEAP_ESCAPED` 粘性位置为 `1`，并直接写入 8 字节裸地址 `b_raw`（**绝不增加 `root_rc`**）：
     1. 结构体字面量字段初始化：`^Node { next: b }` 或 `*BoxB { owner: b }`；
     2. 结构体字段赋值：`a.next = b` 或 `box_b.owner = b`；
     3. 标准库容器写入：`vec.push(b)`、`vec.set(i, b)`、`deque.push_back(b)`、`map.insert(k, b)`；
     4. 数组/容器下标赋值与 `std::mem::replace` 置换。
2. **入图后词法栈句柄与堆内裸指针（含跨堆 `^A <-> *B`）的协同全生命周期流转表**：

| 阶段与事件 | `root_rc`<br>*(仅直接栈根)* | `hdr->handle_idx` | 堆/容器入边<br>*(如 `a.next` / `box_b.owner` / `vec[i]`)* | `HEAP_ESCAPED` | 运行时精确处理行为 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **1. 刚创建并在直接栈变量间传递** | $> 0$ | `#h` | 无 | `0` | 栈变量通过句柄 `#h` 访问，借用传参 `0` RC 波动 |
| **2. 未入图，最后栈变量离开 `{}`** | $\to 0$ | `NONE` | 无 | `0` | ⚡ **快路径：回收句柄 `#h` 并当场 $O(1)$ 执行 `finalize_fn` + 释放对象内存，无需等 GC** |
| **3. 写入 `a.next = b`、`box_b.owner = b` 或 `vec.push(b)` 进图** | $> 0$ | `#h` | 有 (`b_raw`) | 置为 `1` | 栈变量仍通过 `#h` 访问；堆字段/容器存 8B 裸指针 `b_raw` 全速直连（**`root_rc` 不增加**） |
| **4. 进图后，所有直接栈变量离开 `{}`** | $\to 0$ | 置为 `NONE` | 有 (`b_raw`) | `1` | 仅将句柄 `#h` 从 `active_head` 摘除归还空闲池；**因 `HEAP_ESCAPED == 1` 不释放对象**，`b` 由存活根或 `composite_roots` 顺着 `trace_fn` 继续保活 |
| **5. 从图/容器内重新读回栈变量 (`val s = a.next` / `vec.get(i)`)** | $\to 1$ (或 `++`) | 复用 `#h` 或新分 `#h2` | 有 (`b_raw`) | `1` | `jn_gc_handle_acquire_raw` 检查 `hdr->handle_idx`：若已有槽位则 `root_rc++` 复用；若为 `NONE` 则 $O(1)$ 新分槽位并写回 `hdr->handle_idx`，重新受根表保护 |
| **6. 跨堆环 `^A <-> *B` 或容器死环脱离全部词法根** | $0$ | `NONE` | 仅死环内部互指 | `1` | 下次 Immix GC 从 `active_head` 与 `composite_roots` 均追踪不到 `^A`，调用 `NodeA_finalize` 当场 `free(*B)`，随后批量回收 `^A`（**0 跨堆死锁泄漏**） |

### 3.4 全类型递归 `trace_fn` 合成法则与 `E0215` 容器索引式 `for` 遍历脱糖

1. **全类型构造器 `trace_fn` 自动合成完备性规则**：
   编译器对所有满足 `GcTrace(T)`（即 `ContainsManaged(T) == true`）的类型按以下五条归纳规则自动生成 `T_trace(void* ptr, JnGcVisitFn visit)`：
   * **直接托管引用（`^U` 与可空 `^U?`）**：仅当槽位非空（`*(void**)slot_addr != NULL`，对应 `^U?` 的 `0x0` 空位优化）时调用 `visit((void**)slot_addr)`（注意：**只有真正指向 Immix 对象的 `^U*` 槽位才能传给 `visit`**！）；
   * **独占原生盒指针（`*B` 与可空 `*B?`）**：先判空 `if (self->b != NULL)`，随后**调用 `B_trace(self->b, visit)` 穿透进入 `*B` 内部**（绝不对 `malloc` 分配的 `self->b` 本体地址调用 `visit`！）；
   * **内联结构体、元组与定长数组（`struct` / `(T1, T2)` / `[N]T`）**：对内部所有满足 `GcTrace` 的成员字段或数组元素依次递归调用各自的 `trace_fn`；
   * **带标签和类型枚举（`pub enum` / `Option<T>` / `Result<T, E>`）**：先读取判别式标签 `switch (self->tag)`，**仅对当前活跃变体（Active Variant）中包含 `GcTrace` 的载荷字段执行追踪**；
   * **标准库动态容器（`Vec<T>`、`VecDeque<T>`、`HashMap<K, V>`、`LruCache<K, V>`）**：遍历容器内当前处于活跃状态的 `[0..len)` 元素（或哈希表已占用桶位）：
     * 若元素类型本身是直接托管引用 `^U`，对元素槽位调用 `visit((void**)&buf[i])`；
     * 若元素类型是嵌套复合类型（如 `Vec<Vec<^Node>>`、`Vec<Pair<i64, ^Node>>`），则**对元素槽位递归调用 `ElemType_trace(&buf[i], visit)`**，严禁把内层容器结构体头当成 Immix 对象指针传给 `visit`！
2. **`E0215` 禁创视图下的容器合规遍历范式（索引式 `for` 循环自动脱糖）**：
   * 依据 `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`，任何托管对象 `^T` 或含 `^U` 的容器（`Vec<^Node>`、`gc_obj.items`）均静态禁止创建 `[]^Node` 切片视图或借用迭代视图（防止指向容器缓冲区的裸指针在多别名 `b.items.push(...)` 扩容重分配或 GC 疏散时悬垂）。
   * 为了让开发者与 AI 能够完全自然地编写 `for child in gc_obj.items { ... }` 与 `for child in kids { ... }`，编译器在 `SurfaceAST -> CoreAST` 降级阶段对所有满足 `GcTrace` 的容器或 `^T` 成员路径上的 `for` 循环，**自动执行免视图的索引式脱糖（Index-Based Loop Lowering）**：
     ```jenny
     // 源码写法：
     for child in gc_obj.items {
         process(child)
     }
     // CoreAST 自动脱糖展开（0 视图创建，100% 符合 E0215）：
     var __idx: i64 = 0
     while __idx < gc_obj.items.len() {
         val child: ^Node = gc_obj.items.get(__idx)! // 操作 4：每步提取并绑定局部根句柄 h
         process(child)
         __idx += 1
     } // 本轮迭代末尾自动释放 child 句柄 h
     ```
   * **双重安全收益**：该脱糖全程不产生任何 `IsView` 切片或悬垂裸指针；即便循环体内部通过另一共享别名 `b = gc_obj` 调用了 `b.items.push(...)` 导致底层 `Vec` 缓冲区 `realloc` 搬迁，或触发了 Immix GC 碎片整理搬迁所有 `^Node`，下一次迭代依然通过最新 `gc_obj.items.len()` 与 `get(__idx)` 安全读取，且当前迭代的 `child` 受局部句柄 `h` 保护，**100% 内存安全且零语法心智负担**！

---

## 4. 单趟标记-机会主义疏散与精确清扫流水线 (`Single-Pass Mark-Evacuate & Sweep Pipeline`)

当托管图内部产生同堆死环（`^A <-> ^B`）、跨堆死环（`^A -> *B -> ^A` 或 `^A -> Vec<^A> -> ^A`）或脱离词法根的子图，使 Immix 分配达到水位线触发 `jn_immix_collect()` 时，收集器采用经典的 **PLDI 2008 Immix 单趟标记与机会主义疏散（Single-Pass Mark & Opportunistic Evacuation）** 流水线：

```mermaid
sequenceDiagram
    participant Pool as 词法根池 (active_head + composite_roots)
    participant Visit as 单趟标记与疏散器 (jn_gc_visit_slot & MarkStack)
    participant Immix as Immix 托管堆与终结器

    Note over Pool,Visit: [阶段一：精确词法根种子化 — 0% 盲目调用栈扫描]
    Pool->>Visit: 1. 对 active_head 中每个活跃槽位调用 jn_gc_visit_slot(&slot->obj_ptr)<br/>2. 对 composite_roots 中每个复合根调用 trace_fn(var_addr, jn_gc_visit_slot)
    Note over Visit,Immix: [阶段二：显式工作栈 MarkStack 单趟穿透追踪与按需疏散 — O(live_graph)]
    Visit->>Immix: 循环从 MarkStack 弹出存活对象 obj，调用 trace_fn(obj, jn_gc_visit_slot)<br/>• 若目标位于 EVAC_SOURCE 高碎片块：当场 memcpy 至新址、写旧址首 8B 转发指针、更新 *slot_addr 与 handle_idx<br/>• 若目标已被转发 (FLAG_FORWARDED)：当场读取 *(void**)old_obj 自愈刷新 *slot_addr!
    Note over Pool,Immix: [阶段三：不可达白对象级联终结 (破除 ^A<->*B 环) 与块/行位图复位]
    Immix->>Immix: 1. 对未标记白对象调用 finalize_fn(obj)，当场 free 其独占的 *B / Vec 缓冲区<br/>2. 回收死行与疏散完毕的 EVAC_SOURCE 源块，重置分配游标
```

### 4.1 阶段一：从词法根池直接种子化 (`Exact Lexical Root Seeding`)
在收集开始前，先根据上一轮统计的块碎片率直方图将碎片率 $> 65\%$ 的块标记为候选疏散源 `JN_BLOCK_EVAC_SOURCE`，随后直接从 `active_head` 与 `composite_roots` 种子化 `MarkStack`：

```c
static void jn_gc_seed_roots_from_pool(void) {
    JnGcHandlePool* pool = &tls_gc_domain->handle_pool;
    /* 1. 扫描所有直接 ^T 栈/帧/全局句柄根 */
    uint32_t curr = pool->active_head;
    while (curr != JN_GC_HANDLE_NONE) {
        JnGcHandleSlot* slot = jn_gc_slot(curr);
        if (slot->obj_ptr != NULL) {
            jn_gc_visit_slot(&slot->obj_ptr); /* 标记或疏散根对象并压入 MarkStack */
        }
        curr = slot->next_slot;
    }
    /* 2. 扫描当前活跃的 ContainsManaged(T) 复合根 (栈局部容器、续体帧、BumpArena、static) */
    JnGcCompositeRoot* comp = pool->composite_roots;
    while (comp != NULL) {
        if (comp->var_addr != NULL) {
            comp->trace_fn(comp->var_addr, jn_gc_visit_slot);
        }
        comp = comp->next;
    }
}
```
* **复杂度保证**：阶段一严格与 C 调用栈总深度及非 GC 原生堆大小（如 10GB 的 `Vec<i64>` 或 `*Packet`）无关，其时间复杂度仅为 $O(|\text{active\_head}| + \sum_{r \in \text{composite\_roots}} \text{DirectSlots}(r))$，且所有待深入追踪的 `^U` 子节点均压入显式堆工作栈 `MarkStack`，绝不会在 C 调用栈上产生无界递归爆栈！

### 4.2 阶段二：单趟跨堆追踪与机会主义疏散 (`jn_gc_visit_slot` & `MarkStack` Drain)
每一条指向 Immix 对象的引用槽位 `void** slot_addr`（无论来自 `active_head`、`composite_roots`、`^A` 字段、`*B` 字段还是 `Vec<^U>` 缓冲区）统一经过 `jn_gc_visit_slot`，在**单趟遍历**中同时完成标记、按需搬迁与转发指针自愈刷新：

```c
static void jn_gc_visit_slot(void** slot_addr) {
    void* obj = *slot_addr;
    if (obj == NULL) return;
    JnGcHeader* hdr = jn_gc_hdr(obj);

    /* 情况 1：目标对象在本轮 GC 中已被疏散搬迁，直接读取旧载荷首 8 字节转发地址自愈刷新当前入边！ */
    if (hdr->flags & JN_GC_FLAG_FORWARDED) {
        *slot_addr = *(void**)obj;
        return;
    }
    /* 情况 2：目标对象已标记存活且未搬迁，直接返回 */
    if (hdr->flags & JN_GC_FLAG_MARKED) {
        return;
    }
    /* 情况 3：首次访问该存活对象 —— 检查是否位于高碎片疏散源块 (LOS 大对象 line_span == 0xFF 绝不疏散) */
    if (hdr->line_span != JN_GC_LOS_LINE_SPAN && jn_immix_should_evacuate(obj)) {
        const JnGcTypeDesc* desc = &g_jn_gc_type_table[hdr->type_idx];
        void* new_addr = jn_immix_evac_alloc(desc->obj_size, hdr); /* 拷贝头与载荷 (含 16B String 原样按位搬移) */
        if (new_addr != NULL) {
            JnGcHeader* new_hdr = jn_gc_hdr(new_addr);
            new_hdr->flags |= JN_GC_FLAG_MARKED;
            jn_immix_mark_lines(new_addr, new_hdr->line_span);
            /* 若该对象绑定了外部句柄槽位，O(1) 单点同步更新句柄池 */
            if (new_hdr->handle_idx != JN_GC_HANDLE_NONE) {
                jn_gc_slot(new_hdr->handle_idx)->obj_ptr = new_addr;
            }
            /* 在旧载荷首 8 字节写入转发地址，并置位 FLAG_FORWARDED 供后续入边自愈刷新 */
            *(void**)obj = new_addr;
            hdr->flags |= JN_GC_FLAG_FORWARDED;
            *slot_addr = new_addr;
            jn_gc_mark_stack_push(new_addr);
            return;
        }
    }
    /* 情况 4：原地标记存活 (含常规块对象与 LOS 大对象) 并压入显式 MarkStack 工作栈 */
    hdr->flags |= JN_GC_FLAG_MARKED;
    if (hdr->line_span != JN_GC_LOS_LINE_SPAN) {
        jn_immix_mark_lines(obj, hdr->line_span);
    }
    jn_gc_mark_stack_push(obj);
}
```
随后主循环不断从 `MarkStack` 弹出 `obj` 并调用 `g_jn_gc_type_table[hdr->type_idx].trace_fn(obj, jn_gc_visit_slot)`，直到 `MarkStack` 清空。

### 4.3 阶段三：级联终结（破除 `^A <-> *B` 跨堆环）与块/行清扫 (`Sweep & Finalize`)
1. **跨堆级联终结（`finalize_fn`）**：阶段二结束后，遍历所有未置位 `JN_GC_FLAG_MARKED` 且未置位 `JN_GC_FLAG_FORWARDED` 的死对象（包括同堆死环 `^A <-> ^B`、**跨堆死环 `^A -> *B -> ^A` / `^A -> Vec<^A> -> ^A`** 以及死掉的 `LOS` 大对象），同步调用 `type_desc->finalize_fn(obj)`，按逆序自动释放其内部持有的所有非 GC 外部资源字段——包括对 `*B` 与 `Vec<^A>` 调用 `__B_destroy` / `Vec_drop` 归还原生堆内存，以及对 `String` 字段调用 `jn_str_release`（注意：已被疏散的旧址副本带有 `JN_GC_FLAG_FORWARDED`，**绝不对其调用 `finalize_fn`**！）；
2. **源块释放与行游标复位**：在所有入边已在阶段二 100% 完成转发地址刷新后，将 `JN_BLOCK_EVAC_SOURCE` 源块及全空块整块归还空闲块池，实现**64KB Immix 块内全部中小型托管对象（$\le 8\text{KB}$）100% 零锚定（Zero-Pinning）自由移动整理**！

---

## 5. 编译期静态防线与运行时协同总结

| 编号 | 规则名称 | 编译器/运行时机制 | 解决的安全与性能问题 |
| :---: | :--- | :--- | :--- |
| **1** | **词法根 RC + 跨堆直连指针** | 词法根 `JnGcHandle` / `JnGcCompositeRoot` + 堆/容器内 `T*` 裸指针 | 免除盲目调用栈扫描，同时破除 `^A <-> ^B` 同堆环与 `^A <-> *B` / `^A <-> Vec<^A>` 跨堆死锁 |
| **2** | **借用传参零 RC 波动与间接调用句柄 ABI** | 直接调用纯函数传 `T*`，含 `AllocGC` 或间接/`dyn`/热插拔调用传 `JnGcHandle`（`0` RC 加减） | 90% 函数调用 `0` 引用计数操作，且动态分派/热插拔 100% 免疫 GC 搬迁悬垂 |
| **3** | **未入图孤立对象当场释放** | `root_rc == 0 && !(flags & HEAP_ESCAPED)` 立即回收 | 从未写入堆字段或容器的局部共享 `^T` 离开作用域瞬间 $O(1)$ 释放 |
| **4** | **跨堆所有权隔离 (`E0208`)** | 禁止对 `^T` 内部的 `*U` 字段执行 `own` 移出 | 确保 `finalize_fn` 级联释放 `*U` 时 100% 无 Double-Free |
| **5** | **禁止阻塞资源进 GC (`E0213`)** | 含 `IO/Fs/Net/Sync` 副作用的 `drop` 禁止装入 `^T` | 确保 GC `finalize_fn` 100% 为纯内存操作，绝不阻塞或死锁 |
| **6** | **托管对象禁创视图与索引式 `for` 脱糖 (`E0215`)** | 禁止从 `^T` / `GcTrace` 创建 `IsView`；`for x in c` 自动脱糖为 `len() + get(i)` | 彻底杜绝多别名扩容与 GC 压缩导致视图悬垂，同时保持 `for` 循环遍历自然可用 |
| **7** | **显式参数存储类型 (`E0216`) & 无条件 `!Send` (`E0704`)** | 签名显式区分 `T`/`*T`/`^T`；所有 `^T` 与 `ContainsManaged` 无条件 `!Send` | 死守 `.jni` 编译防火墙零模板膨胀，杜绝跨线程踩穿私有句柄池与非原子 `root_rc` |
