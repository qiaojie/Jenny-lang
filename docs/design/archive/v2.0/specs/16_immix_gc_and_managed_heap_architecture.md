# Jenny 语言规范 —— 模块十六：全局句柄池确定性根计数 (`JnGcHandlePool`) 与 Immix 托管堆架构设计 (`Jenny-Immix GC`)

> **状态**：已定稿 (`v2.0-gc-arch`)  
> **核心突破**：彻底摒弃传统的“保守式调用栈扫描（Conservative Stack Scanning）”与沉重的“LLVM Shadow Stack”；确立 **“词法根句柄 RC + 2-bit 三态堆入度（`HEAP_NONE / HEAP_UNIQUE / HEAP_SHARED`）+ 8B 代际弱引用（`weak ^T`）+ 跨堆裸指针直连追踪”** 四位一体架构 —— **词法根区域直接持有指向全局句柄池（`JnGcHandlePool`）的 `root_rc` 句柄或双向复合根 `JnGcCompositeRoot`，单父节点树与容器元素（`HEAP_UNIQUE`）及采用 `weak ^T` 回指的双向树/链表在根退出时 100% 当场 $O(1)$ 确定性级联释放（0 GC 介入），仅真正发生多父共享或强引用成环的对象（`HEAP_SHARED`）才留待 Immix 水位线收集**。GC 启动时 **0% 盲目栈扫描**、**0% 弱引用表扫描**，实现 100% 精确图追踪与 100% 无障碍移动整理。

---

## 1. 设计哲学：为什么采用“全局句柄池 RC + 跨堆直连追踪”？

在传统垃圾回收器设计中，如何找到“根集合（Roots）”一直存在两条有严重缺陷的老路：
1. **保守式栈扫描（如 Boehm GC / Nim / D）**：每次 GC 必须用 `setjmp` 倾倒寄存器并全量扫描调用栈 `[sp .. stack_bottom]`，不仅需要复杂的地址范围与魔数校验防伪指针误判，而且被栈指向的对象会被钉死（Pinned）无法移动整理；
2. **全量引用计数（如 Python / Swift ARC / Rust `Rc`）**：如果连堆内部的 `^A -> ^B` 或 `^A -> *B -> ^A` 边也使用引用计数，一旦遇到双向链表、父子互指树、动态邻接表（`^Node -> Vec<^Node> -> ^Node`）或跨堆互指（`^A -> *B -> ^A`），就会发生永久性环引用死锁内存泄漏，且图内部遍历与容器 `push/drop` 每次都要逐元素增减计数。

### Jenny 的正交破局：词法根引用计数（Lexical Root RC） $\times$ 跨堆裸指针精确追踪（Cross-Heap Tracing）

Jenny 洞察到一条铁律：**托管对象 `^A` 绝对不可能拥有一个调用栈帧或 `Arena`（`E0209` 静态禁止 Arena 指针逃逸入堆），因此只有词法栈（`Stack`）、`Arena` 与堆域局部静态变量（`@tls static`）才是真正的单向无环根（True Roots）！相反，原生独占堆 `*B` 与动态容器缓冲区 `Vec<^A>` 虽然在原生堆上，却可以被 `^A` 拥有（形成 `^A -> *B -> ^A` 或 `^A -> Vec<^A> -> ^A` 环路），因此 `*B` 与 `Vec<^A>` 属于堆图内部的可追踪边，绝不能对所含的 `^A` 增加 `root_rc`！**

为此，`Jenny-Immix` 将 `^T` 的物理表示严格按**「词法根 vs 堆内边」**一分为二：

```mermaid
flowchart LR
    subgraph TrueRoots["词法根区域 (调用栈 / Arena / @tls static —— 绝不可能被 ^T 反向拥有)"]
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

| 维度 | **词法根区域 (`Stack` / `Async Frame` / `Arena` / `@tls static`)** | **堆图与容器内部强引用 (`^A` 字段、`*B` 字段、`Vec<^B>` / `HashMap` 缓冲区)** | **托管弱引用 (`weak ^T` 字段/变量/容器)** |
| :--- | :--- | :--- | :--- |
| **物理存储表示** | • 直接 `^T` 绑定：存 **`JnGcHandle`**（32 位槽位索引 `uint32_t`）<br>• 满足 `GcTrace(T)` 的复合根宿主（栈局部变量、跨 `.await` 的 `<Fn>_Frame`、`BumpArena`、`@tls static`）：挂接双向链表节点 **`JnGcCompositeRoot`**（注：纯弱引用容器如 `Vec<weak ^T>` 满足 $\neg\text{GcTrace}$，**0 复合根登记**） | **全语言唯一统一表示：直接对象地址 `B*`**（8 字节裸指针，直接指向 Immix 块内 `B` 的载荷；无论该 `*B` 或 `Vec<^B>` 位于栈、Arena、`@tls static` 还是 `^A` 内部，其内部槽位与 `push`/`drop` 代码 100% 相同！） | **8 字节代际弱句柄对 `JnWeakGcRef { handle_idx: u32, gen: u32 }`**（满足 `TrivialCopy` 纯值语义，直接指向句柄池槽位与创建时代际号，绝不存裸指针） |
| **引用计数与入度行为** | 仅直接 `^T` 根句柄维护 **`root_rc`**：<br>• 栈绑定拷贝 `val y = x`：`root_rc++`<br>• 离开栈作用域 `}`：`raii_weaver` 自动织入 `root_rc--`<br>• **默认借用传参 `foo(x)` / `foo(mut x)`：`0` 次加减！** | **0 引用计数、2-bit 单调堆入度状态机 (`HEAP_STATE`)！**<br>• 首次写入堆/容器槽位：`HEAP_NONE (0) -> HEAP_UNIQUE (1)`（单父树节点）<br>• 第二次写入堆/容器槽位：`HEAP_UNIQUE (1) -> HEAP_SHARED (2)`（多父/成环粘性态） | **0 引用计数、0 堆入度改变、0 追踪扫描！**<br>• 调用 `x.weak()` 仅置位 `JN_GC_FLAG_HAS_WEAK`，**绝不推进 `HEAP_STATE`**；拷贝与销毁 `weak ^T` 零指令开销 |
| **解决的核心问题** | • **0% 盲目调用栈扫描**<br>• `root_rc == 0` 且处于 `HEAP_NONE` 时 $O(1)$ 当场立即释放 | • **单父树与容器（`HEAP_UNIQUE`）随父节点销毁或覆写 $O(1)$ 当场确定性级联释放，免进 GC**<br>• 多父共享与强引用环（`HEAP_SHARED`）完美破除同堆/跨堆死环 | • **父子双向树（DOM/AST）、双向链表、观察者模式回指边免进 `HEAP_SHARED` 图，整树 100% $O(1)$ 当场释放**<br>• Immix 搬迁对象时 **0% 弱表扫描**，自动同步新址 |

### 1.2 逻辑堆域私有不变量（`ThreadPinned` / `StrandSerial`）、无条件 `!Send` (`E0704`) 与模块级 `static` 线程模型分流
* **堆域绑定（`JnGcHeapDomain`）与零原子开销**：`JnGcHandlePool` 与 `JnImmixHeap` 统称为一个 **逻辑堆域实例 (`JnGcHeapDomain`)**，为单个 **`ThreadPinned` OS 线程**或单个 **`SyncContext.StrandSerial` 逻辑串行域**私有（当某条 OS 工作线程恢复执行某个 `StrandSerial` 纤程时，线程本地指针 `tls_gc_domain` 自动切换指向该 `StrandSerial` 的专属 `JnGcHeapDomain`）。因此，`root_rc++ / --`、空闲句柄弹出与 Immix 洞内碰撞分配全部使用**普通非原子指令**，且 `jn_immix_collect()` 仅在当前堆域自身的 `effects [AllocGC]` 分配安全点（且 `in_finalizer == false`）同步触发，无需跨线程信号中断（Stop-The-World）。
* **所有 `^T`、`weak ^T` 与 `ContainsManaged(T)` 类型无条件 `!Send`（`E0704`）**：因为 32 位句柄索引（含 `weak ^T` 的 `{ handle_idx, gen }`）与 8B Immix 裸指针均严格绑定于所属的私有 `JnGcHeapDomain`，**所有 `^T`、`weak ^T` 类型及内部传递性包含它们的复合类型（无论字段是只读 `val` 还是可变 `var`）一律静态标记为无条件 `!Send`**（禁止跨 `WorkStealing` 多线程池通道发送或被跨线程任务捕获，违者静态报 **`E0704`**）；跨线程传递数据的唯一合法路径是移交不含托管引用的独占 `own *T`、纯值 `T`、不可变原子 RC 的 `String`，或通过 **`Shared<T, Mode = ReadOnly>`（`Shared.new(own *T)` / `Shared.new_rw(own *T)` / `Shared.new_mutex(own *T)` / `Shared.new_atomic(val)`）构建的跨线程四态同步共享句柄**（直接驻留于原生堆并采用 8B `[strong_rc:u32|weak_rc:u32]` 原子计数确定性回收，与任何线程的 `JnGcHeapDomain` 完全解耦）。
* **模块级 `static` 变量的线程模型显式分流（全局 `static` 强制 `Shared` vs `@tls static` 堆域私有）**：
  为彻底堵死不同线程通过环境式访问同一个模块级 `static` 变量跨堆域读写 `^T`（导致线程 W2 拿线程 W1 的句柄索引查询 `W2.tls_gc_domain` 引发 Cross-Domain UAF），模块级静态变量必须按线程模型严格分流：
  1. **全局跨线程共享静态变量（`static`）**：**强制仅允许编译期不可变常量（标量、`literal`、`String` 字面量）或 `Shared<T, Mode>` 跨线程同步共享句柄**！严禁在无 `@tls` 修饰的全局 `static` 中声明任何 `^T`、`weak ^T`、`ContainsManaged(T)`、裸 `*T` 或未包装可变容器（违者编译期直接报错 **`E0704_MANAGED_HEAP_CROSS_THREAD_SEND`**）；
  2. **线程/逻辑堆域局部静态变量（`@tls static`）**：显式标注 `@tls static` 的模块级变量（如 `@tls static g_router: ^Router = ...` 或 `@tls static g_cache: Vec<^Node> = ...`）在每个 `JnGcHeapDomain` 首次访问时懒初始化一份**该堆域专属的独立实例**（其直接句柄 `JN_GC_RC_IMMORTAL` 或复合根 `JnGcCompositeRoot` 严格注册在当前 `tls_gc_domain` 内，不同线程/Strand 之间 100% 物理隔离），并受分卷 07 **`E0706_TLS_BORROW_ACROSS_AWAIT`** 静态保护（禁止在 `WorkStealing` 纤程中持有 `@tls static` 借用跨越 `.await`）。

### 1.3 为什么 `^T` 语法不拆分为 `rc` 与 `gc`（而采用 2-bit `HEAP_STATE` + `weak ^T`）？

在设计演进中曾评估过：是否应当在创建时区分 `^in(rc) T` 与 `^in(gc) T`，或者对托管堆内部的边 `a.next = b` 也统一维护完整堆内引用计数 `heap_rc`（辅以周期性破环扫描）？经严格推演，**全量堆内引用计数（`heap_rc`）存在本质缺陷**，而通过 **2-bit 堆入度状态机（`HEAP_NONE / HEAP_UNIQUE / HEAP_SHARED`）+ 8B 代际弱引用（`weak ^T`）** 即可用**唯一统一的 `^T`** 同时兼顾确定性 RC 与追踪式 GC 的全部优势：

1. **多父共享与强环的局部状态同构性（无法免追踪破环）**：
   * 在多父共享图或强引用死环 `gc1 <-> gc2` 中，仅凭节点的局部引用计数，运行时根本无法区分“存活子图的内部节点”与“脱离外部根的死环”，最终仍必须从 `root_rc > 0` 的根出发执行全图可达性追踪（或付出极高昂的 Bacon-Rajan 三色试探删除开销）。
2. **2-bit 堆入度状态机（`HEAP_NONE -> HEAP_UNIQUE -> HEAP_SHARED`）+ `weak ^T` 覆盖 95% 确定性级联释放**：
   * 绝大多数工程数据结构实质上是**单父树（Tree）**、**容器列表（`Vec<^T>`）**或**带回指边的双向结构（DOM 树 `child.parent`、双向链表 `prev/next`、观察者列表）**；
   * 通过只记录对象全生命周期内的**强堆写入次数上限（`0 -> 1 -> >=2 粘性`）**，凡处于 `HEAP_UNIQUE`（全生命周期仅被强写入过唯一一个堆/容器槽位）的子节点在数学上 **100% 保证构成无环无共享的严格树**；再配合**不推进 `HEAP_STATE` 的弱引用 `weak ^T`** 承载父节点/前驱回指边，整棵双向树、链表或 `Vec<^T>` 在根离开作用域或槽位覆写时均可 **100% 当场 $O(1)$ 确定性级联释放，完全无需等待 GC**！
   * 只有当同一个对象被强引用赋给 $\ge 2$ 个堆槽位（升级为粘性态 `HEAP_SHARED`）时，才真正进入共享图交由 Immix 水位线收集兜底——既免除了维护完整 `heap_rc` 的高昂开销，又彻底消除了单父树与双向树被迫进 GC 的问题。

### 1.4 工业界与学术界成熟先例谱系 (`Industry & Academic Lineage`)

本模块的设计并非凭空生造，而是将过去 20 年工业界虚拟机与编程语言顶会（PLDI / OOPSLA）经过大规模生产验证的五大经典机制，针对 Jenny 的 **C99 原生编译后端**与**四级显式内存架构**做了正交组合：

| 核心机制 | 工业界 / 学术界直接对标先例 | 在 Jenny 中的工程落盘与裁剪收益 |
| :--- | :--- | :--- |
| **1. 外部句柄池 (`JnGcHandlePool`) + 堆内直接裸指针** | • **Google V8** (`v8::Local<T>` / `Persistent<T>` HandleScope)<br>• **JVM JNI** (`jobject` Local/Global Reference Table)<br>• **.NET CLR** (`GCHandle` Table) | C99 后端交由 `gcc`/`clang` 编译，硬件调用栈对运行时是黑盒（无 JIT Stack Map）。采用 V8/JNI 同款的“栈拿句柄、堆内拿直接指针”，是在不侵入 C 编译器栈帧的前提下实现 **0% 盲目栈扫描 + 块内对象 100% 可移动整理 + 堆内裸指针全速遍历** 的工业标准解。 |
| **2. 64KB 宏块 + 128B 行碰撞分配与机会主义疏散 (`>65%` 碎片才搬迁)** | • **Immix** (Blackburn & McKinley, ***PLDI 2008***，SIGPLAN 经典论文奖)<br>• **Scala Native** / **PyPy** / **MMTk** (OpenJDK/Ruby/Julia 收集器框架) | 99% 时间对象原地不动，直接在空闲洞（Holes）内以 CPU 碰撞指针（Bump Allocation，3 条指令）极速分配；仅对 `< 1%` 碎片率 $> 65\%$ 的块在标记遍历同时单趟执行机会主义搬迁，吞吐量比传统 `malloc/free` 快 $5 \sim 10\times$。 |
| **3. 默认借用传参消除 80%+ 引用计数操作** | • **Lean 4** (Ullrich & de Moura, *Counting Immutable Beans*, ***IFL 2019***)<br>• **Swift ARC** (`@borrowed` 参数传递约定) | Jenny 函数参数默认即为只读借用（`x: ^T`），父栈帧在子函数调用期间天然保持 `root_rc >= 1`，因此函数传参 **0 次 `retain/release`**。 |
| **4. 2-bit 单父树级联释放 (`HEAP_UNIQUE`) + `HEAP_SHARED` Immix 追踪兜底** | • **Ulterior Reference Counting** (***OOPSLA 2003***)<br>• **RC-Immix** (Shahriyar et al., ***OOPSLA 2013***)<br>• **LXR** (Zhao, Blackburn & McKinley, ***PLDI 2022***)<br>• **Lobster** (Lifetime/Borrow + 唯一父节点分析) | 用 2-bit 单调堆入度（`NONE -> UNIQUE -> SHARED`）精确识别单父树与容器元素，使其随根/父节点当场 $O(1)$ 确定性级联释放；仅将真正多父共享（`HEAP_SHARED`）的子图交给 Immix 追踪回收。 |
| **5. 句柄槽位代际弱引用 (`weak ^T { handle_idx, gen }`)** | • **Unity DOTS / Flecs ECS** (`Entity { index: u32, generation: u32 }` 代际句柄)<br>• **Vale** (Generational References)<br>• **LuaJIT / JVM Weak Global Refs** | 复用 `JnGcHandleSlot` 尾部的 4B 对齐空隙存储 32 位代际号 `gen`（0 内存膨胀）：`weak ^T` 成为 8B `TrivialCopy` 纯值（拷贝/销毁 0 RC 开销、不触发入图、GC 搬迁对象时 0 弱表扫描、目标销毁时 $O(1)$ 自动失效）。 |

---

## 2. 核心数据结构：全局句柄池 (`JnGcHandlePool`) 与 Immix 块-行拓扑

### 2.1 非搬迁分页式托管对象句柄池 (`JnGcHandlePool`)、代际弱引用 (`JnWeakGcRef`) 与双向复合根链表 (`JnGcCompositeRoot`)

为了彻底杜绝句柄池扩容时因 `realloc` 搬迁槽位数组导致外部持有的槽位地址悬垂，句柄池采用 **“纯 32 位槽位索引 (`typedef uint32_t JnGcHandle`) + 非搬迁二级分页表 (`JnGcHandleSlot* pages[1024]`)”** 架构：每页固定分配 `4096` 个槽位（扩容时仅新增页指针，已有页物理地址永不改变），通过 `pages[h >> 12][h & 0xFFF]` 实现 $O(1)$ 无分支定位（注意：永生标志 `JN_GC_RC_IMMORTAL` 存储在槽位内部的 `slot->root_rc` 字段而非句柄索引 `h` 上，确保 `h` 永远是纯净的页表下标）；同时利用 `JnGcHandleSlot` 原本在 64 位对齐下的最后 4 字节尾填充空隙存放 **32 位 ABA 代际计数器 `gen`**（保持 `sizeof(JnGcHandleSlot) == 24 Bytes` **零额外内存膨胀**），原生支撑 8 字节 `TrivialCopy` 弱引用 **`weak ^T` (`JnWeakGcRef`)**：

```c
typedef uint32_t JnGcHandle;
#define JN_GC_HANDLE_NONE      0xFFFFFFFFU
#define JN_GC_RC_IMMORTAL      0x80000000U  /* 存于 slot->root_rc 的静态根永生水位，绝不污染 JnGcHandle 索引位! */
#define JN_GC_POOL_PAGE_SHIFT  12U          /* 每页 2^12 = 4096 槽位 */
#define JN_GC_POOL_PAGE_MASK   0xFFFU

typedef struct JnGcHandleSlot {
    void*    obj_ptr;      /* 8B (0..8): 指向 Immix 对象载荷；对象销毁或槽位空闲时置为 NULL */
    uint32_t root_rc;      /* 4B (8..12): 强词法根持有计数 (直接 ^T 栈/帧变量；static 根置为 JN_GC_RC_IMMORTAL) */
    uint32_t prev_active;  /* 4B (12..16): 活跃根双向链表前驱 (仅当 root_rc > 0 时有效) */
    uint32_t next_slot;    /* 4B (16..20): root_rc > 0 时为活跃根后继；空闲态时为 free_head 后继 */
    uint32_t gen;          /* 4B (20..24): 32位 ABA 代际号 (曾创建过 weak ^T 的对象在最终销毁时 gen++，零额外字节膨胀!) */
} JnGcHandleSlot;          /* 精确 24 Bytes */

/* 弱引用 weak ^T 的底层 8 字节纯值表示 (满足 TrivialCopy，拷贝/销毁 0 指令开销，不触发入图，无需 trace_fn 扫描!) */
typedef struct JnWeakGcRef {
    uint32_t handle_idx;   /* 目标对象的句柄池槽位索引 (空弱引用为 JN_GC_HANDLE_NONE) */
    uint32_t gen;          /* 调用 x.weak() 时快照捕获的 slot->gen 代际号 */
} JnWeakGcRef;             /* 精确 8 Bytes */

/* 针对栈帧、异步续体帧 <Fn>_Frame、BumpArena 或 @tls static 中传递性包含强托管引用的复合宿主 (GcTrace(T) == true)：
 * 采用双向链表 (prev / next)，支持任意顺序 (含非 LIFO 提前 drop、续体帧按值搬迁改嫁或协程取消 ACTION_CANCEL) O(1) 维护！
 * 注：仅含 weak ^U 的复合体 (如 Vec<weak ^Observer>) 满足 GcTrace(T) == false，无需登记复合根！ */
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
    uint8_t            in_finalizer;     /* 终结/级联释放期重入守卫：为 1 时抑制触发 jn_immix_collect 防半销毁子树双释放 */
} JnGcHandlePool;

static inline JnGcHandleSlot* jn_gc_slot(JnGcHandle h) {
    return &tls_gc_domain->handle_pool.pages[h >> JN_GC_POOL_PAGE_SHIFT][h & JN_GC_POOL_PAGE_MASK];
}

static inline void jn_gc_handle_retain(JnGcHandle h) {
    JnGcHandleSlot* slot = jn_gc_slot(h);
    if (slot->root_rc >= JN_GC_RC_IMMORTAL) return; /* @tls static 永生根对称短路，防止配对 release 不递减导致计数上漂 */
    slot->root_rc++;
}

/* 当内嵌 JnGcCompositeRoot 的宿主 (如 <Fn>_Frame) 按值 memcpy 搬迁至新地址时，O(1) 原地修补双链表邻接指针 */
static inline void jn_gc_relocate_composite_root(JnGcCompositeRoot* new_node, void* new_var_addr) {
    new_node->var_addr = new_var_addr;
    if (new_node->prev != NULL) {
        new_node->prev->next = new_node;
    } else if (tls_gc_domain->handle_pool.composite_roots != NULL) {
        tls_gc_domain->handle_pool.composite_roots = new_node;
    }
    if (new_node->next != NULL) {
        new_node->next->prev = new_node;
    }
}
```

### 2.2 8 字节紧凑托管对象头 (`JnGcHeader`)、2-bit 堆入度状态机 (`HEAP_STATE`) 与大对象空间 (`LOS`)

每个分配在 Immix 块内（或大对象空间 `LOS`）的托管对象，其有效载荷 `payload_ptr` 前方 `-8` 字节存放 `JnGcHeader`（所有 Immix 对象的有效载荷最小按 8 字节对齐分配，即 $\text{alloc\_size} = \max(8, \text{align8}(\text{sizeof}(T)))$）：

```c
#define JN_GC_FLAG_MARKED        0x01U  /* bit 0: GC 追踪存活标记位 (含 LOS 大对象存活标记) */
#define JN_GC_HEAP_STATE_MASK    0x06U  /* bits 1..2: 强引用堆写入次数单调状态机 (NONE -> UNIQUE -> SHARED) */
#define JN_GC_HEAP_NONE          0x00U  /* 00: 从未被强引用写入任何堆字段或容器 (仅栈根持有) */
#define JN_GC_HEAP_UNIQUE        0x02U  /* 01: 全生命周期内仅被强引用写入过唯一一个堆/容器槽位 (严格单父树节点) */
#define JN_GC_HEAP_SHARED        0x04U  /* 10: 粘性态：曾被强引用写入 >= 2 次 (多父共享 DAG 或强引用环，交由 GC 回收) */
#define JN_GC_FLAG_FORWARDED     0x08U  /* bit 3: 碎片整理期间已迁出，旧载荷首 8 字节 *(void**)old_obj 存放 new_addr */
#define JN_GC_FLAG_HAS_WEAK      0x10U  /* bit 4: 曾通过 .weak() 创建过弱引用 (存活期保留 handle_idx 槽位，销毁时 gen++) */
#define JN_GC_LOS_LINE_SPAN      0xFFU  /* 标识该对象位于 >8KB 独立大对象链表 (LOS) */

typedef struct JnGcHeader {
    uint32_t handle_idx;   /* 反向关联的全局句柄池槽位 (若无外部栈根且未置 HAS_WEAK，则为 JN_GC_HANDLE_NONE) */
    uint16_t type_idx;     /* 指向编译器生成的静态类型描述符表 g_jn_gc_type_table[type_idx] */
    uint8_t  line_span;    /* 占用的 128B Immix Lines 数量 (0xFF 表示位于 >8KB 大对象空间 LOS) */
    uint8_t  flags;        /* JN_GC_FLAG_* 与 JN_GC_HEAP_* 位域 */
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

程序员和 AI 在编写 Jenny 代码时，只需像平时一样写 `^T`（以及按需使用弱引用 `weak ^T`），编译器在底层自动区分**词法句柄操作**与**堆内/容器（含 `^A`、`*B`、`*in(arena) B`、`Vec<^T>`、`HashMap<K, ^V>`）直连裸指针操作**：

### 3.1 四大基础操作与四类复合根宿主协议

#### 操作 1：在外部创建托管对象 (`val node = ^Node { id: 1, next: none }`) 与四类复合根登记协议
1. 调用 `jn_immix_alloc(sizeof(Node), TYPE_IDX_Node)` 在当前空闲洞碰撞分配对象 `raw_ptr`（初始 `flags = JN_GC_HEAP_NONE`）；
2. 调用 `jn_gc_handle_alloc(raw_ptr)` 从 `JnGcHandlePool.free_head` 弹出槽位 `h`，设置 `jn_gc_slot(h)->obj_ptr = raw_ptr`、`jn_gc_slot(h)->root_rc = 1`、`hdr->handle_idx = h`，并将 `h` 插入 `active_head` 活跃根链表；
3. 在当前函数词法作用域退出处（`}`、`return`、`?` 分支），由 `mir/raii_weaver.ts` 自动织入 `jn_gc_handle_release(h)`。
* **四类复合根宿主 (`GcTrace(T) == true`) 的双向链表登记协议**：
  凡内部传递性包含强托管引用 `^U` 的非直接句柄复合类型（满足 `GcTrace(T) == true`，如 `Vec<^Node>`、`HashMap<K, ^Node>`、`*BoxWithGc`；注：仅含 `weak ^U` 的复合类型如 `Vec<weak ^Observer>` 满足 `GcTrace(T) == false`，**无需登记复合根**），其内部 `^U` 槽位在全语言**任何宿主下均统一存 8B 裸指针 `U*`**，并按所处根宿主执行双向链表 `JnGcCompositeRoot` 登记：
  1. **同步 C 栈帧局部变量（如 `var v: Vec<^Node>`）**：
     * 声明时通过 `jn_gc_link_composite_root(&__root_v, &v, Vec_gc_ptr_trace)` 头插进入双向链表 `composite_roots`；
     * **词法槽位全程驻留与 `own` 原地清零 + 写回自动复联协议**：`__root_v` 绑定的是栈帧局部槽位 `&v` 的完整词法生命周期，**在整个词法作用域内保持链入 `composite_roots`**，仅在词法作用域退出边（`}`、`return`、`?`、`break`、`continue`）或后续无重赋值的终态 `v.drop()` 处调用 `jn_gc_unlink_composite_root(&__root_v)`（通过 `prev/next` $O(1)$ 独立摘除当前节点，绝不误剪内层仍在活跃的其他复合根！）。当在中途执行 `own v` 移交（包括 `v = identity(own v)` 自消费重赋值）时，**绝不摘除 `&__root_v`**，而是将 `v` 的内部缓冲指针原地清零（如 `v.buf.ptr = NULL; v.len = 0`），使 `Vec_gc_ptr_trace(&v, visit)` 在 `v` 处于 `Moved` 窗口期内安全变为空操作（此时缓冲区由被调函数形参的复合根接力保护）；一旦三步覆写协议的第 3 步将新返回值写回 `v = __rhs_tmp`，仍链在 `composite_roots` 中的 `__root_v` 即刻自动恢复对新缓冲区的追踪保护！而在普通覆写 `v = rhs_expr`（右值未消费 `v`）期间，按三步协议在 `rhs_expr` 完全求值完毕后才析构 `v` 的旧缓冲区并写入新值，确保 `rhs_expr` 内部触发 GC 时旧缓冲区全程受保护。
  2. **跨 `.await` 的可重定位异步续体帧 (`<Fn>_Frame`，见分卷 07)**：
     * 跨越 `.await` 挂起点的 `GcTrace` 局部变量存储在扁平状态机帧 `<Fn>_Frame` 内部（绝不指向挂起后即失效的 C 栈槽）；
     * `<Fn>_Frame` 自身内嵌一个 `JnGcCompositeRoot __frame_gc_root` 节点，绑定状态感知追踪函数 `<Fn>_Frame_trace(frame_ptr, visit)`（内部按 `switch (frame->__state)` 仅追踪当前挂起状态下存活的复合字段）；
     * **续体帧按值搬迁双链表原地改嫁协议**：因为 `__frame_gc_root` 内嵌于 `<Fn>_Frame` 体内，当 `<Fn>_Frame` 在队列扩容或槽位间按值 `memcpy` 搬迁至 `new_frame` 时，节点自身物理地址随之改变，**必须调用 `jn_gc_relocate_composite_root(&new_frame->__frame_gc_root, new_frame)` 同时将邻居指针 `prev->next`、`next->prev`（或链表头 `composite_roots`）$O(1)$ 改嫁至 `&new_frame->__frame_gc_root` 并更新 `var_addr`**；当纤程正常结束或触发 `ACTION_CANCEL` 取消释放时，**必须先调用 `jn_gc_unlink_composite_root(&frame->__frame_gc_root)` 摘除根节点，再 `free` 内部缓冲区与续体帧**（且 `ContainsManaged` 局部变量作为 `!Send` 仅允许在 `ThreadPinned` 或同一 `StrandSerial` 堆域内恢复）。
  3. **`BumpArena` 区域宿主 (`*in(arena) T` / `Vec<^Node>.in_arena`)**：
     * 当在 `arena` 中分配满足 `GcTrace(T) == true` 的对象或容器时，编译器自动在 `arena` 内部碰撞分配一个 24B 追踪节点 `JnArenaGcTraceNode { obj_ptr, trace_fn, next }` 挂入 `arena.gc_trace_head`；
     * `BumpArena` 自身在首次挂载 `gc_trace_head` 时通过内嵌的 `JnGcCompositeRoot` 链入当前堆域的 `composite_roots`；
     * **`arena.reset()` 与 `BumpArena_drop(&arena)` 的三步严格析构序（严防悬垂追踪）**：为防止 `cleanup_head` 释放已 Spill 到全局堆的 `Vec<^Node>` 缓冲区后 `gc_trace_head` 仍残留指向已 `free` 缓冲区的悬垂节点，重置或销毁 Arena 时**必须严格按以下三步顺序执行**：（1）**第一步：先摘除 GC 复合根**——调用 `jn_gc_unlink_composite_root(&arena.__gc_root)` 从 `composite_roots` 摘除并将 `arena.gc_trace_head = NULL`（$O(1)$ 切断 GC 扫描入口；孤立子节点留待下次 GC 回收）；（2）**第二步：逆序执行 `arena.cleanup_head`**——逐一释放已 Spill 的容器堆块、`String` 与 `*B` 外部资源（因 `E0213` 静态禁止 Arena 内的 `drop` 含 `effects [AllocGC]` 且运行时处于 `in_finalizer` 守卫下，清理期间绝不触发 GC）；（3）**第三步：回拨 `bump_ptr` 游标或释放 Arena 底层内存块**！
  4. **堆域局部静态复合变量 (`@tls static`)**：在当前 `JnGcHeapDomain` 首次初始化该 `@tls static` 变量时，将其专属的 `JnGcCompositeRoot` 节点永久挂入当前 `tls_gc_domain->handle_pool.composite_roots`（无 `@tls` 的全局 `static` 静态禁止包含任何 `ContainsManaged` 类型，`E0704`）。

#### 操作 2：函数传参借用优化、间接调用 ABI 与 `effects [AllocGC]` 安全点协同
* **利用 Jenny 默认只读借用与 `mut` 借用铁律**：
  * 当父函数调用 `inspect(node)` 或 `mutate(mut node)` 时，父函数栈帧上的 `node` 句柄 `h` 在被调函数执行全过程中必定保持 `root_rc >= 1`；
  * 因此，传参给默认只读借用形参 `n: ^Node`（`^self`）或原地修改形参 `mut n: ^Node`（`mut ^self`）时，**两者共享完全一致的三级物理传参 ABI，且全程 `0` 次 `retain` / `release` 引用计数操作**：
  * **按调用形态与被调函数传递闭包 `effects` 静态分级传参（3-Tier `^T` Parameter ABI）**：
    1. **Tier 1 —— 直接静态调用且被调函数传递闭包不含 `effects [AllocGC]`**（纯计算/无 GC 安全点）：调用期间绝不可能触发 Immix 搬迁，编译器直接在调用点解引用 `jn_gc_slot(h)->obj_ptr` 将 8B 裸指针 `const Node*`（只读）或 `Node*`（`mut`）传入子函数，实现 0 间接寻址；
    2. **Tier 2 —— 直接静态调用且被调函数传递闭包含有 `effects [AllocGC]`**：调用期间可能触发 GC 碎片整理搬迁对象，因此形参传递 4B 句柄索引 `JnGcHandle h`（依然 **0 次 `root_rc` 加减**；若中途发生搬迁，`jn_gc_slot(h)->obj_ptr` 被 GC 自动更新，子函数每次在安全点后通过 `jn_gc_slot(h)->obj_ptr` 访问最新地址，100% 免疫地址失效！）；
    3. **Tier 3 —— 间接调用（`fn` 函数指针）、`dyn Trait` 虚表调用与跨动态库热插拔边界（见分卷 13）保守句柄准则**：凡调用点无法在编译期静态锁定唯一具体函数体的调用（或特征方法契约上界未排除 `AllocGC`），**一律统一按传递 4B `JnGcHandle` 句柄索引生成 ABI**（若实参来自堆内裸指针字段，则在调用点织入语句级临时 `acquire/release`），杜绝热替换或动态分派实现触发 GC 导致裸指针悬垂。
  * **跨 `AllocGC` 安全点零裸指针驻留铁律（No Raw Pointer Across Safepoint）与内嵌容器原地方法降级**：
    1. **先求值右值、后解引用左值槽位**：在编译字段赋值 `a.next = rhs_expr`（其中 `rhs_expr` 可能含 `AllocGC` 分配或函数调用）时，编译器**严禁在 `rhs_expr` 求值前预先计算并缓存 `&jn_gc_deref(a_h)->next` 裸槽位地址**；必须严格按 `val __new_h = rhs_expr; Node* __a_raw = (Node*)jn_gc_slot(a_h)->obj_ptr; jn_gc_write_barrier((void**)&__a_raw->next, jn_gc_slot(__new_h)->obj_ptr)` 顺序发射指令，确保传给写屏障的 `target_slot` 永远是安全点之后的最新对象地址！
    2. **托管对象内嵌容器字段的原地方法调用（如 `self.kids.push(own n)`）**：虽然 `E0216` 禁止将 `^T` 内部的 `UniqueMove` 字段移出或借出给任意外部函数/跨语句绑定，但**直接对 `^T` 字段调用标准库容器原地方法（`self.kids.push(own n)`、`insert`、`remove`、`clear`）完全合法**；当容器方法内部含 `AllocGC` 安全点或宿主为 `JnGcHandle self_h` 时，编译器传递 `(self_h, offsetof(Graph, kids))` 并在任何安全点后通过 `(Vec*)((char*)jn_gc_slot(self_h)->obj_ptr + offset)` 动态重算容器头地址，100% 免疫宿主对象搬迁！
  * 只有当发生以下 **3 种词法句柄根所有权扩增/转移** 时，才操作句柄槽位：
    1. **新建直接栈变量别名（`val n2 = node`）**：调用 `jn_gc_handle_retain(h)` 执行 `jn_gc_slot(h)->root_rc++`；
    2. **显式移交（`consume(own node)` 或 `return node`）**：直接移交句柄索引 `h`，原变量置为 `Moved`（跳过当前作用域末尾的 `release`），**`root_rc` 不变（0 开销）**；
    3. **堆域级 `@tls static` 直接根初始化**：将当前 `tls_gc_domain` 下该槽位的 `jn_gc_slot(h)->root_rc` 置为 `JN_GC_RC_IMMORTAL`（`0x80000000U`，保存在槽位内而非句柄索引 `h` 上），常驻 `active_head`（`jn_gc_handle_retain` 与 `jn_gc_handle_release` 均对 `root_rc >= JN_GC_RC_IMMORTAL` 对称短路返回，绝不发生计数漂移）。

#### 操作 3：写入/移除堆内字段或动态容器 (`^Node { next: child }` / `parent.next = child` / `vec.push(child)` / `vec.pop()`) 与 2-bit 入度写屏障
* 托管对象 `^Node`、原生独占盒 `*BoxB`（含 `*in(arena) BoxB`）以及标准库容器 `Vec<^Node>` / `HashMap<K, ^Node>` 在 C99 中的内部 `^U` 字段/元素槽位，**全语言统一声明为 8 字节裸指针 `struct Node*`（而非 `JnGcHandle`，绝不增减 `root_rc`）**！
  * **特例说明 —— `pub error` 错误变体载荷中的 `^T` 字段保持 4B 直接词法句柄 `JnGcHandle`（不走操作 3 裸指针降级）**：因为 `T ! E` 错误值通过 CPU 寄存器（Tier-1，$\le 8\text{B}$）或线程本地 `ErrorPayloadScratch` 槽位（Tier-2，$9\sim 64\text{B}$）按 `own` 移动语义冒泡传播，并非登记在 `composite_roots` 中的堆/栈结构体，因此 **`pub error` 载荷内的 `^T` 字段（以及 Tier-3 $>64\text{B}$ 自动装箱的外层 `^PayloadStruct`）统一保持为 4B 直接句柄 `JnGcHandle`（在 8B 寄存器槽内零扩展存储）**。在 `raise` 构造与 `?` 冒泡全过程中以 `own` 转移句柄索引（`0` 次 `root_rc` 加减，槽位保持 `root_rc >= 1` 驻留于 `active_head` 供 GC 精确追踪更新），直至 `catch`/`match` 分支消费完毕时由 `__jn_error_registry[code].drop_payload_fn` 调用 `jn_gc_handle_release(h)` 释放！
* **单调 2-bit 入度提升与旧值唯一子树当场回收写屏障（`jn_gc_write_barrier`）**：
  当执行以下任一**槽位写入操作**——**（a）结构体/枚举构造字面量中的 `^U` 字段初始化（如 `^Node { next: child }` 或 `*BoxB { owner: child }`）**、**（b）结构体字段赋值（`parent.next = child`）**、**（c）`mem::replace`**、或 **（d）容器元素插入/覆写（`vec.push(child)`、`vec.set(i, child)`、`map.insert(k, child)`）**（注意：容器内部 `realloc` 搬移既有元素缓冲区属于原槽位物理平移，直接 `memcpy` **不触发**写屏障，保持元素的 `HEAP_UNIQUE` 状态不变）时，编译器统一织入写屏障：
  1. **同址自赋值短路（`if (new_raw == old_raw) return;`）**：若新写入地址与目标槽位原地址相同（如 `a.next = a.next`），直接短路返回，避免自赋值误将 `HEAP_UNIQUE` 晋升为 `HEAP_SHARED`（注：`HEAP_STATE` 按历史写入事件单调计数，像跨槽位 `swap` 或“从容器移除再重新插入”导致的保守晋升 `HEAP_SHARED` 属于已接受的静态近似，仅将该对象转为下次 GC 回收，**100% 内存安全**）；
  2. **严格先推进新写入对象 `new_raw` 的 `HEAP_STATE`**（必须在释放右值临时句柄 `child_h` 之前，且在检查旧值 `old_raw` 之前执行）：
     * 若 `new_raw` 处于 `JN_GC_HEAP_NONE (0)` $\implies$ 升级为 **`JN_GC_HEAP_UNIQUE (1)`**（标记该对象全生命周期内首次进入堆/容器槽位）；
     * 若 `new_raw` 已处于 `JN_GC_HEAP_UNIQUE (1)` $\implies$ 升级为粘性态 **`JN_GC_HEAP_SHARED (2)`**（标记该对象被赋给第二个堆槽位或形成环路，正式进入共享 GC 图）。
  3. **若被覆写的旧槽位 `old_raw != NULL` 仍处于 `JN_GC_HEAP_UNIQUE` 且无活跃栈根（`root_rc == 0`）**：说明被覆写的这个槽位就是全宇宙唯一指向 `old_raw` 的引用，当场调用 `jn_gc_reclaim_unique_cascade(old_raw)` 确定性释放 `old_raw` 及其单父子树！
* **容器槽位移除操作族（`pop` / `remove` / `swap_remove` / `truncate` / `clear`）的对称回收协议**：
  1. **直接丢弃型移除（`vec.clear()`、`vec.truncate(n)`、`map.clear()`，以及返回值未被调用方绑定的 `vec.pop()` / `vec.remove(i)` / `map.remove(k)`）**：对每一个从活跃槽位抹除的元素指针 `elem_raw`，立即调用 `jn_gc_try_reclaim_unique_subtree(elem_raw)`（若 `elem_raw` 处于 `HEAP_UNIQUE` 且 `root_rc == 0`，当场 $O(1)$ 级联释放，绝不留作浮动垃圾）；
  2. **提取返回型移除（返回值被调用方绑定的 `val x = vec.pop()` / `val x = map.remove(k)`）**：在将元素从容器槽位抹除前，先通过操作 4 调用 `JnGcHandle h = jn_gc_handle_acquire_raw(elem_raw)` 将其绑定为调用方栈句柄（`root_rc >= 1`）；当后续 `x` 离开调用方栈作用域触发 `jn_gc_handle_release(h)` 使 `root_rc` 归零时，若该元素未再被写入其他槽位，也可直接回收。
  ```c
  static inline void jn_gc_promote_heap_state(void* obj) {
      if (obj == NULL) return;
      JnGcHeader* hdr = jn_gc_hdr(obj);
      uint8_t state = hdr->flags & JN_GC_HEAP_STATE_MASK;
      if (state == JN_GC_HEAP_NONE) {
          hdr->flags = (hdr->flags & ~JN_GC_HEAP_STATE_MASK) | JN_GC_HEAP_UNIQUE;
      } else if (state == JN_GC_HEAP_UNIQUE) {
          hdr->flags = (hdr->flags & ~JN_GC_HEAP_STATE_MASK) | JN_GC_HEAP_SHARED;
      }
  }

  static inline void jn_gc_try_reclaim_unique_subtree(void* old_raw);

  static inline void jn_gc_write_barrier(void** target_slot, void* new_raw) {
      void* old_raw = *target_slot;
      if (new_raw == old_raw) return;    /* 0. 同址自赋值 (a.next = a.next) 短路：保持 HEAP_UNIQUE 不误升且不自毁! */
      jn_gc_promote_heap_state(new_raw); /* 1. 先推进 new_raw 的 2-bit 入度状态 (严防临时句柄提前释放) */
      *target_slot = new_raw;            /* 2. 直接写入 8B 裸地址，root_rc 绝不增加! */
      if (old_raw != NULL) {             /* 3. 若旧对象为 HEAP_UNIQUE 且 root_rc == 0，当场级联释放旧子树! */
          jn_gc_try_reclaim_unique_subtree(old_raw);
      }
  }
  ```

#### 操作 4：从堆内字段或容器提取至外部栈变量（`jn_gc_handle_acquire_raw` 五大提升点全集）
* **纯链式只读穿透（如 `val x = parent.next.id` 或直接静态传给无 `AllocGC` 的纯函数）**：直接通过裸指针连续解引用 `parent_raw->next->id`，**0 句柄操作**；
* **跨越安全点的五大外部提取位置**：当堆内裸指针字段/元素（`parent.next`、`box_b.owner`、`vec.get(i)`、`vec.pop()`）出现在以下任一位置时，编译器自动插入 `JnGcHandle h = jn_gc_handle_acquire_raw(raw_ptr)`：
  1. **绑定为局部栈变量**：`val cur = parent.next` 或 `val item = vec.pop()!`；
  2. **模式匹配解构提取**：`if parent.next is some(child)` 或 `guard parent.next is some(child)`；
  3. **作为函数返回值**：`return parent.next`；
  4. **作为含 `effects [AllocGC]` 调用或间接调用的接收者/实参**（如 `parent.next.realloc_and_count()`，调用返回后在语句末尾自动 `release`）；
  5. **对堆内裸指针路径调用 `.weak()` 降级（如 `val w = parent.child.weak()`）**：先临时调用 `h = jn_gc_handle_acquire_raw(parent_raw->child)` 分配/获取句柄槽位，再调用 `jn_gc_downgrade_weak(h)` 置位 `HAS_WEAK` 并快照 `{ handle_idx: h, gen: slot->gen }`，最后在语句末尾调用 `jn_gc_handle_release(h)`（此时因 `HAS_WEAK` 已置位，槽位以 `root_rc = 0` 继续驻留绑定直至目标对象销毁）。
* **严格保持 1:1 `handle_idx` 唯一槽位不变量**：`jn_gc_handle_acquire_raw` 首先检查 `hdr->handle_idx`：
  * 若 `!= JN_GC_HANDLE_NONE`，说明该对象已在句柄池中有唯一槽位（若此前 `root_rc == 0` 因 `HAS_WEAK` 驻留，则将其重新链入 `active_head`），直接令 `jn_gc_slot(hdr->handle_idx)->root_rc++` 并复用返回该槽位；
  * 若 `== JN_GC_HANDLE_NONE`（说明它是外部根早已释放、仅靠图内部裸指针存活的节点），立即从 `free_head` $O(1)$ 分配新槽位并写回 `hdr->handle_idx = h`（`root_rc = 1`）！因此任何时刻**一个托管对象最多对应唯一一个 `handle_idx`**，疏散搬迁时仅需 $O(1)$ 单点回写！

---

### 3.2 关键快路径：孤立对象 (`HEAP_NONE`) 与单父树 (`HEAP_UNIQUE`) 的 $O(1)$ 当场确定性级联释放

当外部栈变量离开作用域使 `root_rc` 减为 `0`（或父节点销毁/槽位覆写/`Vec<^T>` 析构）时，只要节点处于 **`JN_GC_HEAP_NONE`（从未进堆）** 或 **`JN_GC_HEAP_UNIQUE`（严格单父树节点且 `root_rc == 0`）**，无需等待 GC，当场利用显式工作栈确定性级联释放整棵子树：

```c
/* 销毁单个已确定无任何存活引用的对象：失效其弱引用槽位 (gen++)、终结非 GC 资源并归还 Immix 行 */
static inline void jn_gc_destroy_single_obj(void* obj, JnGcHeader* hdr) {
    if (hdr->handle_idx != JN_GC_HANDLE_NONE) {
        JnGcHandleSlot* slot = jn_gc_slot(hdr->handle_idx);
        slot->obj_ptr = NULL;
        if (hdr->flags & JN_GC_FLAG_HAS_WEAK) {
            slot->gen++; /* 递增 32位 ABA 代际号，使所有指向该对象的 weak ^T 瞬间 O(1) 失效 */
        }
        jn_gc_pool_free_slot(hdr->handle_idx);
        hdr->handle_idx = JN_GC_HANDLE_NONE;
    }
    const JnGcTypeDesc* desc = &g_jn_gc_type_table[hdr->type_idx];
    if (desc->finalize_fn != NULL) {
        desc->finalize_fn(obj); /* 释放内部独占的 *B / Vec 缓冲区 / String */
    }
    jn_immix_free_immediate(obj, hdr->line_span);
}

/* 对脱离唯一父槽位的子节点，若其处于 HEAP_UNIQUE 且无栈根持有 (root_rc == 0)，压入工作栈当场级联释放整棵单父树 */
static void jn_gc_reclaim_visit_child(void** child_slot) {
    void* child = *child_slot;
    if (child == NULL) return;
    JnGcHeader* chdr = jn_gc_hdr(child);
    if ((chdr->flags & JN_GC_HEAP_STATE_MASK) == JN_GC_HEAP_UNIQUE &&
        (chdr->handle_idx == JN_GC_HANDLE_NONE || jn_gc_slot(chdr->handle_idx)->root_rc == 0)) {
        jn_gc_mark_stack_push(child);
    }
}

static void jn_gc_reclaim_unique_cascade(void* root_obj) {
    uint8_t prev_in_fin = tls_gc_domain->handle_pool.in_finalizer;
    tls_gc_domain->handle_pool.in_finalizer = 1; /* 终结期重入守卫：期间抑制触发 jn_immix_collect，防半销毁子树被二次释放 */
    jn_gc_mark_stack_push(root_obj);
    while (!jn_gc_mark_stack_empty()) {
        void* curr = jn_gc_mark_stack_pop();
        JnGcHeader* hdr = jn_gc_hdr(curr);
        const JnGcTypeDesc* desc = &g_jn_gc_type_table[hdr->type_idx];
        if (desc->trace_fn != NULL) {
            desc->trace_fn(curr, jn_gc_reclaim_visit_child); /* 收集所有 HEAP_UNIQUE 单父子节点 */
        }
        jn_gc_destroy_single_obj(curr, hdr);
    }
    tls_gc_domain->handle_pool.in_finalizer = prev_in_fin;
}

static inline void jn_gc_try_reclaim_unique_subtree(void* old_raw) {
    JnGcHeader* hdr = jn_gc_hdr(old_raw);
    if ((hdr->flags & JN_GC_HEAP_STATE_MASK) == JN_GC_HEAP_UNIQUE &&
        (hdr->handle_idx == JN_GC_HANDLE_NONE || jn_gc_slot(hdr->handle_idx)->root_rc == 0)) {
        jn_gc_reclaim_unique_cascade(old_raw);
    }
}

static inline void jn_gc_handle_release(JnGcHandle h) {
    JnGcHandleSlot* slot = jn_gc_slot(h);
    if (slot->root_rc >= JN_GC_RC_IMMORTAL) return; /* 静态永生根不递减 */
    if (--slot->root_rc > 0) return;

    /* root_rc 已归零：将该槽位从 active_head 活跃根链表 O(1) 摘除 */
    void* obj = slot->obj_ptr;
    jn_gc_pool_unlink_active(h);
    JnGcHeader* hdr = jn_gc_hdr(obj);

    /* ⚡ 快路径：若该对象处于 HEAP_NONE (从未被强引用写入任何堆槽位)，当场级联释放它及其单父子树 (HEAP_UNIQUE)！ */
    if ((hdr->flags & JN_GC_HEAP_STATE_MASK) == JN_GC_HEAP_NONE) {
        jn_gc_reclaim_unique_cascade(obj);
        return;
    }

    /* 若对象处于 HEAP_UNIQUE 或 HEAP_SHARED (仍被堆内父节点或共享图持有)：
     * - 若未曾创建过弱引用 (!(flags & HAS_WEAK))，立即归还句柄槽位并置 handle_idx = NONE；
     * - 若曾创建过弱引用 (flags & HAS_WEAK)，保留 handle_idx 槽位绑定 (root_rc = 0) 直至对象真正销毁！ */
    if ((hdr->flags & JN_GC_FLAG_HAS_WEAK) == 0) {
        slot->obj_ptr = NULL;
        jn_gc_pool_free_slot(h);
        hdr->handle_idx = JN_GC_HANDLE_NONE;
    }
}
```
> **单父树无环性定理（Tree Invariant of `HEAP_UNIQUE`）**：任何从 `HEAP_NONE` 根节点（或刚失去唯一父槽位的 `HEAP_UNIQUE` 节点）沿着 `HEAP_UNIQUE` 且 `root_rc == 0` 的边可达的子图，在数学上 **100% 是一棵有限无环的严格树（Tree）**。
> * **证明**：若该子图内存在环路，则环路入口节点 $u$ 要么是根节点本身（接收了一条来自后代的回边，使其从 `HEAP_NONE` 变为 `HEAP_UNIQUE`，或从 `HEAP_UNIQUE` 变为 `HEAP_SHARED`），要么是某个内部后代节点（同时接收了树父边与后代回边共 2 次写入，必已升级为粘性态 `HEAP_SHARED`）。因此在 `jn_gc_reclaim_unique_cascade` 中沿着 `HEAP_UNIQUE` 边级联释放**绝不可能陷入死循环，也绝不可能误释放被其他路径共享的节点**！

### 3.3 2-bit 堆入度判定边界与对象全生命周期状态机 (`HEAP_STATE` Lifecycle State Machine)

1. **编译期 100% 静态确定的三态流转准则**：
   * **保持 `HEAP_NONE (0)`**：创建对象 `val b = ^Node { ... }`、赋给其他直接栈变量 `val b2 = b`（仅 `root_rc++`）、借用传参 `foo(b)`（`0` 计数操作）、或**创建弱引用 `val w = b.weak()` 并存入任何堆结构**（仅置 `JN_GC_FLAG_HAS_WEAK`，`HEAP_STATE` 保持 `HEAP_NONE` 不变！）；
   * **首次强写入堆/容器槽位（`HEAP_NONE (0) -> HEAP_UNIQUE (1)`）**：当处于 `HEAP_NONE` 的对象 `b` 首次被写入结构体字段（`a.next = b`、`box_b.owner = b`）或推入容器（`vec.push(b)`）时，状态升为 `HEAP_UNIQUE`（单父树节点，父节点销毁或覆写时当场级联释放）；
   * **二次强写入堆/容器槽位（`HEAP_UNIQUE (1) -> HEAP_SHARED (2, 粘性)`）**：当已处于 `HEAP_UNIQUE` 的对象再次被强写入另一个堆槽位（如多父节点 DAG `other.child = b` 或强引用成环 `b.next = a`）时，状态永久升为粘性态 `HEAP_SHARED`，交由 Immix 水位线收集统一回收。
2. **词法栈句柄、`weak ^T` 与 2-bit 堆入度的协同全生命周期流转表**：

| 阶段与事件 | `root_rc`<br>*(直接栈根)* | `hdr->handle_idx` | 堆/容器强入边 | `HEAP_STATE` | 运行时精确处理行为 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **1. 刚创建或仅被栈变量 + `weak ^T` 持有** | $> 0$ | `#h` | `0` 次写入 | `HEAP_NONE (0)` | 栈变量通过 `#h` 访问；哪怕有任意多个 `weak ^T` 回指它，依然保持 `HEAP_NONE` |
| **2. `HEAP_NONE` 根节点最后栈变量离开 `{}`** | $\to 0$ | 归还空闲池 (`gen++`) | `0` 次写入 | `HEAP_NONE (0)` | ⚡ **快路径 1：当场 $O(1)$ 释放该根节点，并顺着内部 `HEAP_UNIQUE` 子边级联释放整棵单父树，0 GC！** |
| **3. 首次强写入父节点或容器 (`p.child = b` / `vec.push(b)`)** | $\ge 0$ | `#h` 或 `NONE` | 唯一父槽位 (`1` 次写入) | 升为 `HEAP_UNIQUE (1)` | 堆字段/容器存 8B 裸指针 `b_raw`；`b` 标记为严格单父树节点 |
| **4. 父节点销毁、槽位覆写或 `Vec<^T>.drop` 时 `b` 处于 `HEAP_UNIQUE` 且 `root_rc == 0`** | $0$ | 归还空闲池 (`gen++`) | 唯一父槽位被移除 | `HEAP_UNIQUE (1)` | ⚡ **快路径 2：父节点销毁或覆写瞬间，当场 $O(1)$ 级联释放 `b` 及其 `HEAP_UNIQUE` 子树，0 GC！** |
| **5. 第二次强写入堆槽位 (`other.ref = b` 或强环 `b.next = a`)** | $\ge 0$ | `#h` 或 `NONE` | $\ge 2$ 次写入 | 升为 `HEAP_SHARED (2)` | 正式进入多父/强环共享图；后续父节点覆写不再当场释放 `b`，由 `trace_fn` 追踪保活 |
| **6. `HEAP_SHARED` 子图或跨堆环 `^A <-> *B` 脱离全部词法根** | $0$ | `NONE` (或 `HAS_WEAK` 驻留) | 仅死环内部互指 | `HEAP_SHARED (2)` | 下次 Immix GC 从 `active_head` 与 `composite_roots` 均追踪不到，调用 `finalize_fn` 释放 `*B`、置空弱槽位 (`gen++`) 并批量回收行内存 |

### 3.4 全类型递归 `trace_fn` 合成法则与 `E0215` 容器索引式 `for` 遍历脱糖

1. **全类型构造器 `trace_fn` 自动合成完备性规则与显式 `MarkStack` 防 C 栈溢出公理**：
   编译器对所有满足 `GcTrace(T)`（即包含强托管引用 `^U`）的类型按以下五条归纳规则自动生成 `T_trace(void* ptr, JnGcVisitFn visit)`（且 **`trace_fn` 与 `visit` 均为纯只读/原地刷新内存遍历器，绝不分配新托管对象、绝不修改/摘除 `composite_roots` 链表节点、绝不重入触发 GC**）：
   * **直接托管引用（`^U` 与可空 `^U?`）**：仅当槽位非空（`*(void**)slot_addr != NULL`，对应 `^U?` 的 `0x0` 空位优化）时调用 `visit((void**)slot_addr)`（注意：**只有真正指向 Immix 对象的 `^U*` 槽位才能传给 `visit`**！）；
   * **独占原生盒指针（`*B` 与可空 `*B?`）—— 压入显式堆工作栈 `MarkStack` 免 C 栈递归**：为防止深度为 $N$（如 $N = 10^5$）的 `*BoxNode` 原生链表在 `trace_fn` 中引发 C 硬件调用栈溢出（Stack Overflow），当 `self->b != NULL` 时，**严禁在 C 调用栈上直接递归调用 `B_trace(self->b, visit)`**，而是调用 `jn_gc_mark_stack_push_custom(self->b, B_trace)` 将非 GC 复合节点工作项 `{ void* ptr, JnGcTraceFn trace_fn }` 压入显式堆工作栈 `MarkStack` 并立即返回（绝不对 `malloc` 分配的 `self->b` 本体地址调用 `visit`！）；
   * **内联结构体、元组与定长数组（`struct` / `(T1, T2)` / `[N]T`）**：对内部所有满足 `GcTrace` 的内联成员字段或数组元素依次调用各自的 `trace_fn`（因内联嵌套层数在编译期静态有限且无递归，C 栈深度严格为编译期常数 $O(1)$）；
   * **带标签和类型枚举（`pub enum` / `Option<T>` / `Result<T, E>`）**：先读取判别式标签 `switch (self->tag)`，**仅对当前活跃变体（Active Variant）中包含 `GcTrace` 的载荷字段执行追踪**；
   * **标准库动态容器（`Vec<T>`、`VecDeque<T>`、`HashMap<K, V>`、`LruCache<K, V>`）**：遍历容器内当前处于活跃状态的 `[0..len)` 元素（或哈希表已占用桶位）：
     * 若元素类型本身是直接托管引用 `^U`，对元素槽位调用 `visit((void**)&buf[i])`；
     * 若元素类型是嵌套复合类型（如 `Vec<Vec<^Node>>`、`Vec<*BoxWithGc>`），则**将元素工作项 `jn_gc_mark_stack_push_custom(&buf[i], ElemType_trace)` 压入显式 `MarkStack`**（或对扁平内联 `Pair<i64, ^Node>` 直接内联展开），严禁把内层容器结构体头当成 Immix 对象指针传给 `visit`，并确保任意深度嵌套容器/盒链的 C 调用栈消耗恒定为 $O(1)$！
2. **`E0215` 禁创视图下的容器合规遍历范式（线性与关联容器无错误通道 `for` 自动脱糖）**：
   * 依据 `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`，任何托管对象 `^T` 或含 `^U` 的容器（`Vec<^Node>`、`HashMap<K, ^Node>`、`gc_obj.items`）均静态禁止创建 `[]^Node` 切片视图或借用迭代视图（防止指向容器缓冲区的裸指针在多别名 `b.items.push(...)` 扩容重分配或 GC 疏散时悬垂）。
   * 为了让开发者与 AI 能够完全自然地编写 `for child in gc_obj.items { ... }` 与 `for (k, v) in gc_obj.table { ... }`（且**无需强迫宿主函数声明 `! Err` 错误返回通道**），编译器在 `SurfaceAST -> CoreAST` 降级阶段对所有满足 `GcTrace` 的容器或 `^T` 成员路径上的 `for` 循环，**自动执行免视图、免 `!` 错误通道的槽位索引脱糖（Infallible Slot-Index Loop Lowering）**：
     ```jenny
     // 1. 线性序列容器 (Vec<^Node> / Array<^Node> / VecDeque<^Node>) 脱糖：
     //    因为单堆域串行下 while 条件 __idx < c.len() 与紧随其后的 __get_unchecked(__idx) 之间绝无挂起点或外部插入，
     //    0 <= __idx < c.len() 在数学上 100% 恒成立，故直接调用内部不可失败访问器 __get_unchecked(__idx)（无需 ! 错误通道）：
     var __idx: i64 = 0
     while __idx < gc_obj.items.len() {
         val child: ^Node = gc_obj.items.__get_unchecked(__idx) // 操作 4：提取并绑定局部根句柄 h
         process(child)
         __idx += 1
     } // 本轮迭代末尾自动释放 child 句柄 h

     // 2. 非线性关联容器 (HashMap<K, ^Node> / LruCache<K, ^Node>) 脱糖：
     //    按底层物理桶槽位 [0 .. __slot_cap()) 扫描已占用槽位，同样 0 视图创建、0 临时堆分配、0 错误通道：
     var __slot: i64 = 0
     while __slot < gc_obj.table.__slot_cap() {
         if gc_obj.table.__is_slot_occupied(__slot) {
             val k: K     = gc_obj.table.__slot_key_unchecked(__slot)
             val v: ^Node = gc_obj.table.__slot_val_unchecked(__slot) // 操作 4：绑定局部根句柄 h
             process_kv(k, v)
         }
         __slot += 1
     }
     ```
   * **双重安全收益**：该脱糖全程不产生任何 `IsView` 切片或悬垂裸指针，也不向宿主函数注入虚假的 `! Error` 签名传染；即便循环体内部通过另一共享别名 `b = gc_obj` 修改了容器导致底层缓冲区 `realloc` 搬迁，或触发了 Immix GC 碎片整理搬迁所有 `^Node`，下一次迭代依然通过最新 `len()` / `__slot_cap()` 安全读取，且当前迭代的 `child` / `v` 受局部句柄 `h` 保护，**100% 内存安全且零语法心智负担**！

### 3.5 零追踪成本代际弱引用 (`weak ^T`) 与双向树/观察者模式免入图架构

在父子双向树（DOM/UI 树、带 `parent` 的 AST）、双向链表（`prev`/`next`）以及事件观察者/缓存（`Vec<weak ^Observer>`）等经典场景中，如果反向回指边也使用强引用 `^T`，会直接触发 `HEAP_UNIQUE -> HEAP_SHARED`，迫使原本层次分明的树退化为强引用环进入 GC。为此，Jenny 提供一等公民类型 **`weak ^T`（托管代际弱引用）**：

1. **语法与核心内建方法**：
   * **类型表示**：`weak ^T`（8 字节纯值 `JnWeakGcRef { handle_idx: u32, gen: u32 }`；支持可空语法 `weak ^T?`，以 `handle_idx == JN_GC_HANDLE_NONE` 空位优化保持 8 字节）；
   * **降级获取弱引用（`node.weak() -> weak ^T`）**：从强引用 `node: ^T` 零分配生成弱引用（置位目标对象头 `JN_GC_FLAG_HAS_WEAK`，**绝不修改 `HEAP_STATE`**）；
   * **安全升级为强引用（`w.upgrade() -> ^T?`）**：$O(1)$ 校验目标对象是否仍然存活；若存活则递增 `root_rc++`（若此前 `root_rc == 0` 则重新挂入 `active_head`）并返回 `some(node)`，若已释放则返回 `none`；
   * **活性只读探测（`w.is_alive() -> bool`）**：$O(1)$ 检查 `slot->gen == w.gen && slot->obj_ptr != NULL`，不修改 `root_rc`。
2. **四大核心架构性质**：
   * **满足 `TrivialCopy`（拷贝与销毁 `0` 开销，无需 `trace_fn` 扫描）**：`weak ^T` 不维护任何 `weak_rc` 引用计数，栈拷贝、结构体赋值与 `Vec<weak ^T>.drop()` 均为纯标量操作；且由于弱引用不保活目标对象，编译器的 `trace_fn` **完全跳过 `weak ^T` 字段**；
   * **绝对不触发入图（保持父节点 `HEAP_NONE` / `HEAP_UNIQUE`）**：将 `parent.weak()` 存入 `child.parent` 时，由于存的是 `{ handle_idx, gen }` 而非裸指针且不调用 `jn_gc_promote_heap_state`，父节点 `parent` 保持 `HEAP_NONE`、子节点 `child` 保持 `HEAP_UNIQUE`——**当树根离开作用域时，整棵双向树/双向链表 100% 走 `jn_gc_reclaim_unique_cascade` 当场 $O(1)$ 级联释放，完全无需进 GC 图**！
   * **Immix GC 搬迁对象时 `0%` 弱引用表扫描**：当目标对象被 Immix 疏散搬迁至 `new_addr` 时，阶段二原本就会执行 `jn_gc_slot(hdr->handle_idx)->obj_ptr = new_addr`；全堆哪怕有 10,000 个 `weak ^T` 指向该对象，也**无需扫描修正任何一个 `weak ^T`**，下次 `.upgrade()` 自动读取新地址！
   * **同域绑定（`!Send` — `E0704`）**：`weak ^T` 索引当前 `JnGcHeapDomain` 的私有句柄池，因此与 `^T` 一样标记为 `ContainsManaged`（无条件 `!Send`），确保 `.upgrade()` 全程无锁、零原子开销；
   * **32 位代际号 `gen` 按需递增不变量与 $2^{32}$ 回绕边界说明**：仅当对象头置有 `JN_GC_FLAG_HAS_WEAK` 时，销毁对象才执行 `slot->gen++`（若对象全生命周期从未调用过 `.weak()`，则世上绝不存在持有旧 `gen` 的 `weak ^T`，复用该槽位时保持原 `gen` 100% 安全）；对标 Unity DOTS / Flecs ECS 代际句柄工业惯例，同一槽位经历整整 $2^{32}$（42.9 亿）次带弱引用对象的完整“创建 $\to$ `.weak()` $\to$ 销毁”周期后发生 32 位无符号回绕属于已接受的理论边界。

```c
/* 从强句柄 h (或堆内对象指针) 生成 8B 弱引用：O(1)，绝不改变 HEAP_STATE！ */
static inline JnWeakGcRef jn_gc_downgrade_weak(JnGcHandle h) {
    JnGcHandleSlot* slot = jn_gc_slot(h);
    JnGcHeader* hdr = jn_gc_hdr(slot->obj_ptr);
    hdr->flags |= JN_GC_FLAG_HAS_WEAK; /* 标记曾创建弱引用：对象存活期间保留 handle_idx 槽位，销毁时 gen++ */
    return (JnWeakGcRef){ .handle_idx = h, .gen = slot->gen };
}

/* 尝试将 8B 弱引用升级为强句柄 ^T? (返回 JN_GC_HANDLE_NONE 表示 none) */
static inline JnGcHandle jn_gc_upgrade_weak(JnWeakGcRef w) {
    if (w.handle_idx == JN_GC_HANDLE_NONE) return JN_GC_HANDLE_NONE;
    JnGcHandleSlot* slot = jn_gc_slot(w.handle_idx);
    /* O(1) ABA 代际校验：若对象已销毁 (无论是被 RC 级联释放还是被 Immix GC 清扫)，gen 已递增或 obj_ptr 为 NULL */
    if (slot->gen != w.gen || slot->obj_ptr == NULL) {
        return JN_GC_HANDLE_NONE;
    }
    if (slot->root_rc == 0) {
        jn_gc_pool_relink_active(w.handle_idx); /* 从仅驻留态重新挂入 active_head 活跃根链表 */
    }
    if (slot->root_rc < JN_GC_RC_IMMORTAL) {
        slot->root_rc++;
    }
    return w.handle_idx;
}
```

```jenny
// 典型范式：带 parent 弱回指的 DOM / AST 树（100% 走 HEAP_UNIQUE 当场级联释放，0 GC 介入！）
pub struct DomNode {
    pub id: i64
    pub parent: weak ^DomNode? = none // 弱引用回指父节点：不推进父节点 HEAP_STATE！
    pub children: Vec<^DomNode>       // 强引用持有子节点：每个子节点仅写入 1 次，处于 HEAP_UNIQUE！
}

pub fn build_and_drop_dom() -> i64 effects [AllocGC, AllocNative] {
    val root = ^DomNode { id: 1, parent: none, children: Vec.new() }
    val child = ^DomNode { id: 2, parent: some(root.weak()), children: Vec.new() }
    root.children.push(own child) // child 升为 HEAP_UNIQUE；root 仍为 HEAP_NONE
    return root.children.len()
} // 函数退出：root (HEAP_NONE, root_rc->0) 当场释放 -> 级联当场释放 child (HEAP_UNIQUE)，0 字节留给 GC！
```

---

## 4. 单趟标记-机会主义疏散与精确清扫流水线 (`Single-Pass Mark-Evacuate & Sweep Pipeline`)

当托管图内部产生多父共享子图、同堆强死环（`^A <-> ^B`，处于 `HEAP_SHARED`）或跨堆强死环（`^A -> *B -> ^A` 或 `^A -> Vec<^A> -> ^A`），使 Immix 分配达到水位线触发 `jn_immix_collect()` 时，收集器采用经典的 **PLDI 2008 Immix 单趟标记与机会主义疏散（Single-Pass Mark & Opportunistic Evacuation）** 流水线：

```mermaid
sequenceDiagram
    participant Pool as 词法根池 (active_head + composite_roots)
    participant Visit as 单趟标记与疏散器 (jn_gc_visit_slot & MarkStack)
    participant Immix as Immix 托管堆与终结器

    Note over Pool,Visit: [阶段一：精确词法根种子化 — 0% 盲目调用栈扫描]
    Pool->>Visit: 1. 对 active_head 中每个活跃槽位调用 jn_gc_visit_slot(&slot->obj_ptr)<br/>2. 对 composite_roots 中每个复合根调用 trace_fn(var_addr, jn_gc_visit_slot)
    Note over Visit,Immix: [阶段二：显式工作栈 MarkStack 单趟穿透追踪与按需疏散 — O(live_graph)]
    Visit->>Immix: 循环从 MarkStack 弹出存活对象 obj，调用 trace_fn(obj, jn_gc_visit_slot)<br/>• 若目标位于 EVAC_SOURCE 高碎片块：当场 memcpy 至新址、写旧址首 8B 转发指针、更新 *slot_addr 与 handle_idx<br/>• 若目标已被转发 (FLAG_FORWARDED)：当场读取 *(void**)old_obj 自愈刷新 *slot_addr!
    Note over Pool,Immix: [阶段三：不可达白对象级联终结 (破除 ^A<->*B 环、失效 weak ^T) 与块/行位图复位]
    Immix->>Immix: 1. 对未标记白对象：若带 HAS_WEAK 则置 slot->obj_ptr=NULL 并 gen++；调用 finalize_fn(obj) 释放 *B<br/>2. 回收死行与疏散完毕的 EVAC_SOURCE 源块，重置分配游标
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
* **复杂度与 $O(1)$ C 栈深度保证**：阶段一严格与 C 调用栈总深度及非 GC 原生堆大小（如 10GB 的 `Vec<i64>` 或 `*Packet`）无关，其时间复杂度仅为 $O(|\text{active\_head}| + \sum_{r \in \text{composite\_roots}} \text{DirectSlots}(r))$；且所有待深入追踪的 `^U` 子节点、含 `GcTrace` 的 `*B` 原生盒链以及嵌套容器工作项 `{ void* ptr, JnGcTraceFn trace_fn }` 均压入显式堆工作栈 `MarkStack`，绝不会在 C 调用栈上产生无界递归爆栈（且遍历期间绝不分配对象、绝不修改 `composite_roots` 链表结构）！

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
            /* 若该对象绑定了句柄槽位 (含 active_head 强根或 root_rc==0 的 HAS_WEAK 弱引用槽位)，O(1) 同步更新新址！ */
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
随后主循环不断从 `MarkStack` 弹出工作项 `{ ptr, trace_fn }`：若 `trace_fn != NULL`（由 `*B` 独占盒或嵌套容器通过 `jn_gc_mark_stack_push_custom(ptr, trace_fn)` 压入的非 GC 复合节点），直接调用 `trace_fn(ptr, jn_gc_visit_slot)`；若 `trace_fn == NULL`（标准 Immix 对象），调用 `g_jn_gc_type_table[jn_gc_hdr(ptr)->type_idx].trace_fn(ptr, jn_gc_visit_slot)`，直到 `MarkStack` 清空（注：`jn_gc_reclaim_unique_cascade` 同样支持弹出 `{ ptr, trace_fn }` 穿透单父子树内部的 `*B` 与容器以收集下层 `HEAP_UNIQUE` 节点）。

### 4.3 阶段三：级联终结（破除 `^A <-> *B` 跨堆环、失效 `weak ^T`、禁止终结期 `AllocGC` 重入）与块/行清扫 (`Sweep & Finalize`)
1. **终结期禁止 `AllocGC` 重入双防线（`E0213` + `in_finalizer`）**：
   * **编译期静态防线（`E0213_SCOPED_RESOURCE_IN_GC_HEAP`）**：任何被分配为 `^T` 或包含在 `^T` 内部的类型，其自定义 `pub fn drop(own self)` **静态禁止声明 `effects [AllocGC]`**（连同 `IO | FileSystem | Net | Process | Sync` 一并禁止），从源头阻止在 `finalize_fn` 中分配新托管对象触发重入 GC；
   * **运行期纵深守卫（`in_finalizer`）**：阶段三清扫循环开始前设置 `tls_gc_domain->handle_pool.in_finalizer = 1`（清扫结束后恢复 `0`）；`jn_immix_alloc` 检测到 `in_finalizer != 0` 时绝不触发 `jn_immix_collect()`，彻底杜绝终结期 GC 重入与半销毁子树二次释放。
2. **弱引用槽位失效与跨堆级联终结（`finalize_fn`）**：阶段二结束后，遍历所有未置位 `JN_GC_FLAG_MARKED` 且未置位 `JN_GC_FLAG_FORWARDED` 的死对象（包括同堆死环 `^A <-> ^B`、**跨堆死环 `^A -> *B -> ^A` / `^A -> Vec<^A> -> ^A`** 以及死掉的 `LOS` 大对象）：
   * 若死对象带有 `hdr->handle_idx != JN_GC_HANDLE_NONE`（因 `JN_GC_FLAG_HAS_WEAK` 驻留的弱引用槽位），当场将 `slot->obj_ptr = NULL`、递增 `slot->gen++` 并将槽位归还 `free_head`；
   * 同步调用 `type_desc->finalize_fn(obj)`，按逆序自动释放其内部持有的所有非 GC 外部资源字段——包括对 `*B` 与 `Vec<^A>` 调用 `__B_destroy` / `Vec_drop_buf` 归还原生堆内存，以及对 `String` 字段调用 `jn_str_release`（注意：阶段三清扫已直接覆盖所有未标记白对象，故 GC 清扫期间 `finalize_fn` 不再重复调用 `jn_gc_reclaim_unique_cascade`；且已被疏散的旧址副本带有 `JN_GC_FLAG_FORWARDED`，**绝不对其调用 `finalize_fn`**！）；
3. **源块释放与行游标复位**：在所有入边已在阶段二 100% 完成转发地址刷新后，将 `JN_BLOCK_EVAC_SOURCE` 源块及全空块整块归还空闲块池，实现**64KB Immix 块内全部中小型托管对象（$\le 8\text{KB}$）100% 零锚定（Zero-Pinning）自由移动整理**！

---

## 5. 编译期静态防线与运行时协同总结

| 编号 | 规则名称 | 编译器/运行时机制 | 解决的安全与性能问题 |
| :---: | :--- | :--- | :--- |
| **1** | **词法根 RC + 跨堆直连指针** | 词法根 `JnGcHandle` / `JnGcCompositeRoot`（仅针对 `GcTrace`）+ 堆/容器内 `T*` 裸指针 | 免除盲目调用栈扫描，同时破除 `^A <-> ^B` 同堆环与 `^A <-> *B` / `^A <-> Vec<^A>` 跨堆死锁 |
| **2** | **借用传参零 RC 波动与间接调用句柄 ABI** | 直接调用纯函数传 `T*`，含 `AllocGC` 或间接/`dyn`/热插拔调用传 `JnGcHandle`（`0` RC 加减） | 90% 函数调用 `0` 引用计数操作，且动态分派/热插拔 100% 免疫 GC 搬迁悬垂 |
| **3** | **2-bit 堆入度单父树当场级联释放** | `HEAP_NONE (0) -> HEAP_UNIQUE (1) -> HEAP_SHARED (2)`（覆盖构造初始化、赋值与容器 `pop/remove/clear`） | 孤立对象与单父树/容器元素在根离开作用域、槽位覆写或容器移除时**当场 $O(1)$ 级联释放，免进 GC** |
| **4** | **8B 代际弱引用 (`weak ^T`)** | `JnWeakGcRef { handle_idx, gen }` + `slot->gen` ABA 校验（`Vec<weak ^T>` 免登记复合根） | 双向树/链表/观察者回指边**不推进 `HEAP_STATE`**（整树当场释放），拷贝 0 开销，GC 搬迁 0 弱表扫描 |
| **5** | **跨堆所有权隔离 (`E0208`)** | 禁止对 `^T` 内部的 `*U` 字段执行 `own` 移出 | 确保 `finalize_fn` 级联释放 `*U` 时 100% 无 Double-Free |
| **6** | **禁止阻塞与 `AllocGC` 析构进 GC (`E0213`)** | 含 `IO/Fs/Net/Process/Sync/AllocGC` 副作用的 `drop` 禁止装入 `^T` + `in_finalizer` 守卫 | 确保 `finalize_fn` 100% 为纯非重入内存释放，绝不阻塞、死锁或重入 GC 导致半销毁子树双释放 |
| **7** | **托管对象禁创视图与无 `!` 槽位 `for` 脱糖 (`E0215`)** | 禁止从 `^T` / `GcTrace` 创建 `IsView`；`for` 自动按线性 `__get_unchecked` 或哈希桶槽位扫描脱糖 | 彻底杜绝多别名扩容与 GC 压缩导致视图悬垂，且遍历线性/关联容器无需宿主函数声明 `! Err` |
| **8** | **显式存储 (`E0216`)、无条件 `!Send` 与 `static` 线程模型分流 (`E0704`)** | 签名显式区分 `T`/`*T`/`^T`/`weak ^T`；全局 `static` 强制仅限常量或 `Shared<T, Mode>`，托管静态根强制标 `@tls static` | 死守 `.jni` 编译防火墙，彻底封死跨线程通道传递与全局 `static` 环境式跨堆域穿透 |
